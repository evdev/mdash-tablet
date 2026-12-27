// Calendar events: time zones, repeats, and what falls between two days. No page needed, so
// preview/verify-calendar.mjs tests it on its own. Days are counted from 1970-01-01.
const calendarCore = (() => {
  "use strict";
  const DAY_MS = 86400000;
  const DAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
  const dayOf = (y, m, d) => Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);
  const dateOf = (day) => {
    const d = new Date(day * DAY_MS);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
  };
  const weekday = (day) => (((day + 4) % 7) + 7) % 7; // 0 is Sunday
  const monthDays = (y, m) => dayOf(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1, 1) - dayOf(y, m, 1);
  const monthOf = (y, m) => { const n = y * 12 + m - 1; return { y: Math.floor(n / 12), m: (n % 12) + 1 }; };

  const formats = new Map();
  // null for a zone this browser does not know.
  function zoneFormat(zone) {
    if (!formats.has(zone)) {
      let f = null;
      try {
        f = new Intl.DateTimeFormat("en-US", {
          timeZone: zone || undefined, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
        });
      } catch {}
      formats.set(zone, f);
    }
    return formats.get(zone);
  }

  // The clock in a zone at a moment, as if it were UTC.
  function wallMs(ms, zone) {
    if (zone === "UTC") return ms;
    const p = {};
    for (const x of (zoneFormat(zone) || zoneFormat("")).formatToParts(ms)) p[x.type] = Number(x.value);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
  }

  // The moment a zone's clock shows a time. A time skipped in spring moves on by the hour.
  function fromWall(wall, zone) {
    if (zone === "UTC") return wall;
    const first = wall - (wallMs(wall, zone) - wall);
    const again = wall - (wallMs(first, zone) - first);
    return wallMs(again, zone) === wall ? again : Math.max(first, again);
  }

  // "20261227", "20261227T150000" or "20261227T150000Z"
  function stamp(text, zone, home) {
    const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(text || "");
    if (!m) return null;
    const day = dayOf(+m[1], +m[2], +m[3]);
    if (!m[4]) return { day, allDay: true };
    const inZone = m[7] ? "UTC" : zone && zoneFormat(zone) ? zone : home;
    const secs = m[4] * 3600 + m[5] * 60 + Number(m[6] || 0);
    return { day, secs, zone: inZone, ms: fromWall(day * DAY_MS + secs * 1000, inZone) };
  }

  function duration(text) {
    const m = /^([+-]?)P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(text || "");
    if (!m || m[1] === "-") return 0;
    return ((((m[2] || 0) * 7 + Number(m[3] || 0)) * 24 + Number(m[4] || 0)) * 60 + Number(m[5] || 0)) * 60000 + (m[6] || 0) * 1000;
  }

  function readRule(text) {
    const r = {};
    for (const part of text.split(";")) {
      const [k, v] = part.split("=");
      if (v) r[k.toUpperCase()] = v.toUpperCase();
    }
    const nums = (v) => (v ? v.split(",").map(Number).filter(Number.isFinite) : null);
    return {
      freq: r.FREQ, every: Math.max(1, Number(r.INTERVAL) || 1), count: Number(r.COUNT) || 0, until: r.UNTIL || "",
      days: r.BYDAY ? r.BYDAY.split(",").map((s) => ({ n: parseInt(s, 10) || 0, w: DAYS.indexOf(s.slice(-2)) })).filter((x) => x.w >= 0) : null,
      dates: nums(r.BYMONTHDAY), months: nums(r.BYMONTH), pick: nums(r.BYSETPOS), weekStart: Math.max(0, DAYS.indexOf(r.WKST || "MO")),
    };
  }

  // The days from first to last that a rule's BYDAY and BYMONTHDAY choose.
  function chosen(rule, first, last) {
    const out = [];
    for (let day = first; day <= last; day++) {
      if (rule.dates) {
        const { y, m, d } = dateOf(day);
        if (!rule.dates.includes(d) && !rule.dates.includes(d - monthDays(y, m) - 1)) continue;
      }
      if (rule.days) {
        const w = weekday(day);
        const nth = Math.floor((day - first) / 7) + 1;
        const fromEnd = -Math.floor((last - day) / 7) - 1;
        if (!rule.days.some((x) => x.w === w && (!x.n || x.n === nth || x.n === fromEnd))) continue;
      }
      out.push(day);
    }
    return out;
  }

  // Calls visit(day) for each day of the rule until it returns false. from only saves time:
  // days before it may be left out when the rule does not count.
  function eachDay(rule, start, from, visit) {
    const s = dateOf(start);
    const w = weekday(start);
    const inMonth = (day) => !rule.months || rule.months.includes(dateOf(day).m);
    const ofMonth = (y, m) => {
      const first = dayOf(y, m, 1);
      if (rule.days || rule.dates) return chosen(rule, first, first + monthDays(y, m) - 1);
      return s.d <= monthDays(y, m) ? [first + s.d - 1] : [];
    };
    const week = start - ((w - rule.weekStart + 7) % 7);
    const PERIODS = {
      DAILY: [1, (k) => [start + k].filter((d) => inMonth(d) && chosen({ days: rule.days?.map((x) => ({ n: 0, w: x.w })), dates: rule.dates }, d, d).length)],
      WEEKLY: [7, (k) => (rule.days || [{ w }]).map((x) => week + k * 7 + ((x.w - rule.weekStart + 7) % 7)).filter(inMonth).sort((a, b) => a - b)],
      MONTHLY: [28, (k) => { const { y, m } = monthOf(s.y, s.m + k); return rule.months && !rule.months.includes(m) ? [] : ofMonth(y, m); }],
      YEARLY: [365, (k) => {
        const y = s.y + k;
        if (rule.months) return [...rule.months].sort((a, b) => a - b).flatMap((m) => ofMonth(y, m));
        if (rule.dates) return Array.from({ length: 12 }, (_, i) => ofMonth(y, i + 1)).flat();
        return rule.days ? chosen(rule, dayOf(y, 1, 1), dayOf(y, 12, 31)) : ofMonth(y, s.m);
      }],
    };
    const [length, days] = PERIODS[rule.freq] || [0, null];
    if (!days) { visit(start); return; } // finer than a day, or unknown: only the first
    const ahead = Math.floor((from - start) / (length === 28 ? 31 : length === 365 ? 366 : length)) - 1;
    let k = rule.count ? 0 : Math.max(0, Math.floor(ahead / rule.every) * rule.every);
    let quiet = 0;
    for (; quiet < 1000; k += rule.every) {
      let list = days(k);
      if (rule.pick) list = [...new Set(rule.pick.map((n) => list[n > 0 ? n - 1 : list.length + n]).filter((d) => d != null))].sort((a, b) => a - b);
      quiet = list.length ? 0 : quiet + 1;
      for (const day of list) if (day >= start && visit(day) === false) return;
    }
  }

  // An event as the hub sends it, ready to use. home is the hub's time zone.
  function read(raw, cal, home) {
    const s = stamp(raw.s, raw.z, home);
    if (!s) return null;
    const e = { cal, title: raw.t || "(No title)", place: raw.l || "", start: s, rule: raw.r ? readRule(raw.r) : null, added: raw.a || [], left: raw.x || [], series: raw.u || 0, zone: raw.z };
    const end = stamp(raw.e, raw.ez || raw.z, home);
    if (s.allDay) e.length = Math.max(1, end ? end.day - s.day : Math.round(duration(raw.d) / DAY_MS)); // in days
    else e.length = Math.max(0, end?.ms != null ? end.ms - s.ms : duration(raw.d)); // in milliseconds
    return e;
  }

  // Every time an event happens between two days, both included, in the hub's time zone.
  // lists: { calendar id: [event as the hub sends it] }
  function between(events, replaced, home, first, last) {
    const out = [];
    const add = (e, day, ms) => {
      let from = day;
      let to = day + e.length - 1;
      if (!e.start.allDay) {
        from = Math.floor(wallMs(ms, home) / DAY_MS);
        to = Math.max(from, Math.floor(wallMs(ms + e.length - 1, home) / DAY_MS));
      }
      if (from > last || to < first) return;
      out.push({ cal: e.cal, title: e.title, place: e.place, allDay: !!e.start.allDay, start: e.start.allDay ? null : ms, end: e.start.allDay ? null : ms + e.length, first: from, last: to });
    };
    for (const e of events) {
      const s = e.start;
      if (!e.rule && !e.added.length) { add(e, s.day, s.ms); continue; }
      const span = s.allDay ? e.length : Math.ceil(e.length / DAY_MS) + 1;
      const gone = replaced.get(e.cal + "|" + e.series) || new Set();
      const keyOf = (t) => (t.allDay ? "d" + t.day : "m" + t.ms);
      const left = new Set(e.left.map((x) => stamp(x, e.zone, home)).filter(Boolean).map(keyOf));
      const put = (day, ms) => {
        const keys = s.allDay ? ["d" + day] : ["m" + ms, "d" + day];
        if (!keys.some((k) => gone.has(k) || left.has(k))) add(e, day, ms);
      };
      const timeOn = (day) => (s.allDay ? undefined : fromWall(day * DAY_MS + s.secs * 1000, s.zone));
      if (e.rule) {
        const until = e.rule.until ? stamp(e.rule.until, s.zone, home) : null;
        let n = 0;
        eachDay(e.rule, s.day, first - span - 1, (day) => {
          if (day > last + 1 || (e.rule.count && n >= e.rule.count)) return false;
          n++;
          const near = day >= first - span - 1;
          const ms = until && !until.allDay && !s.allDay && day >= until.day - 1 ? timeOn(day) : near ? timeOn(day) : 0;
          if (until && (until.allDay || s.allDay ? day > until.day : day >= until.day - 1 && ms > until.ms)) return false;
          if (near) put(day, ms);
          return true;
        });
      } else put(s.day, s.ms);
      for (const x of e.added) {
        const t = stamp(x, e.zone, home);
        if (t && !!t.allDay === !!s.allDay) put(t.day, t.ms);
      }
    }
    // Longer ones first on the same day, then by time, as calendars do.
    return out.sort((a, b) => a.first - b.first || Number(b.allDay) - Number(a.allDay) || (b.allDay ? b.last - a.last : a.start - b.start || b.end - a.end) || a.title.localeCompare(b.title));
  }

  // lists: { calendar id: [event as the hub sends it] }. Gives between(first, last).
  function open(lists, home) {
    const events = [];
    const replaced = new Map();
    for (const cal of Object.keys(lists)) {
      for (const raw of lists[cal]) {
        if (raw.i) {
          const t = stamp(raw.i, raw.iz || raw.z, home);
          const key = cal + "|" + raw.u;
          if (!replaced.has(key)) replaced.set(key, new Set());
          if (t) replaced.get(key).add(t.allDay ? "d" + t.day : "m" + t.ms);
          if (raw.k) continue;
        }
        const e = read(raw, cal, home);
        if (e) events.push(e);
      }
    }
    return (first, last) => between(events, replaced, home, first, last);
  }

  // Puts events that overlap in lanes: gives [lane for each item, number of lanes].
  function lanes(items, from, to) {
    const ends = [];
    const at = items.map((it) => {
      let n = ends.findIndex((end) => end <= from(it));
      if (n < 0) n = ends.length;
      ends[n] = to(it);
      return n;
    });
    return [at, ends.length];
  }

  // Side by side where they overlap: [{ item, lane, of, depth }], items in order of start.
  // Where that is too narrow, a later one lies over the lower part of an earlier one instead,
  // moved in by its depth, if it starts at least a step later so that both names can be read.
  function columns(items, tooNarrow = () => false, step = 0) {
    const out = [];
    let group = [];
    let end = -Infinity;
    const close = () => {
      const [at, of] = lanes(group, (i) => i.top, (i) => i.bottom);
      const over = tooNarrow(of) && group.every((g, k) => !k || g.top - group[k - 1].top >= step);
      group.forEach((item, k) => out.push(over ? { item, lane: 0, of: 1, depth: at[k] } : { item, lane: at[k], of, depth: 0 }));
      group = [];
      end = -Infinity;
    };
    for (const it of items) {
      if (group.length && it.top >= end) close();
      group.push(it);
      end = Math.max(end, it.bottom);
    }
    if (group.length) close();
    return out;
  }

  // What is free around one of those: how many lanes wide it can be, its height down to the next
  // event below it, or to the end, and the height that no later event lies over.
  function around({ item, lane, of }, all, end) {
    const meets = (o) => o.item.top < item.bottom && o.item.bottom > item.top;
    let wide = 1;
    while (lane + wide < of && !all.some((o) => o.lane === lane + wide && o.of === of && meets(o))) wide++;
    const below = all.filter((o) => o.item !== item && o.item.top >= item.bottom && o.lane / o.of < (lane + wide) / of && (o.lane + 1) / o.of > lane / of);
    const over = all.slice(all.findIndex((o) => o.item === item) + 1).filter((o) => o.of === 1 && meets(o));
    const down = (list) => Math.min(end, ...list.map((o) => o.item.top)) - item.top;
    return { wide, room: down(below), clear: down([...below, ...over]) };
  }

  return { DAY_MS, dayOf, dateOf, weekday, monthDays, monthOf, wallMs, fromWall, open, lanes, columns, around };
})();
