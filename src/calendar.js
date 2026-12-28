// Google Calendar: its tab, and the calendar the screensaver shows. The hub reads the calendars
// (see calendarGet() in the app) and calendar-core.js works out when things happen.
(() => {
  "use strict";
  const M = globalThis.__MLD;
  if (!M?.viewHost) return;
  const C = calendarCore;
  const { DAY_MS } = C;
  const VIEWS = [["day", "Day"], ["days4", "4 days"], ["week", "Week"], ["month", "Month"], ["year", "Year"], ["agenda", "Agenda"]];
  const COLORS = ["#5b8cff", "#f0a04b", "#2fb89a", "#f06a8a", "#a78bfa", "#d9b32f", "#3fb4e8", "#7bc950"];
  const VIEW_KEY = "mdt_cal_views"; // the view last tapped, for each calendar on this tablet
  const OFF_KEY = "mdt_cal_off"; // calendars left out of the tab on this tablet
  const CHECK_MS = 5 * 60 * 1000;
  const BACK_MS = 5 * 60 * 1000; // back to today after this long without a touch
  const AGENDA_DAYS = 60;
  const DETAIL_MS = 60 * 1000; // an event opened on the screensaver closes again
  const NEAR_PX = 12;
  const STEP_PX = 9; // how far an event on top of another is moved in
  const LINE_PX = 21; // a line of the month, and of the all-day events
  const arrow = (d) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>';

  const el = (tag, cls, text) => {
    const n = ce(tag, cls);
    if (text != null) n.textContent = text;
    return n;
  };
  const stored = (key, or) => { try { return JSON.parse(localStorage.getItem(key)) || or; } catch { return or; } };
  const store = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };

  // ---------- events ----------
  let data = null; // { rev, tz, first, last, calendars, between }
  let failed = false;
  let busy = false;
  let nextAt = 0;
  let waits = 0;
  let count = 0;

  const dayFrom = (n) => C.dayOf(Math.floor(n / 10000), Math.floor(n / 100) % 100, n % 100);
  const colorOf = (id) => COLORS[(Math.max(1, parseInt(id.slice(1), 10) || 1) - 1) % COLORS.length];

  async function fetchAll() {
    // The calendars can change between two parts. Then it starts again.
    for (let round = 0; round < 3; round++) {
      const events = {};
      let first = null;
      let part = 0;
      do {
        const d = await M.getJson("calendar?rev=" + encodeURIComponent(data?.rev || "") + (part ? "&part=" + part : ""), 0, 30000);
        if (d.same) return d;
        first ??= d;
        if (d.rev !== first.rev) { first = null; break; }
        for (const id of Object.keys(d.events)) (events[id] ??= []).push(...d.events[id]);
        part = d.next || 0;
      } while (part);
      if (first) return { ...first, events };
    }
    throw new Error("the calendars kept changing");
  }

  async function load() {
    if (busy) return;
    busy = true;
    try {
      const d = await fetchAll();
      if (!d.same) {
        const tz = usableTimeZone(d.tz) || "";
        data = { rev: d.rev, tz, first: dayFrom(d.from), last: dayFrom(d.to), calendars: d.calendars, between: C.open(d.events, tz) };
      }
      failed = false;
      // The hub is asking Google now, so look again soon.
      waits = d.wait ? waits + 1 : 0;
      nextAt = Date.now() + (d.wait ? (waits < 8 ? 3000 : 30000) : CHECK_MS);
    } catch {
      failed = true;
      nextAt = Date.now() + 60000;
    } finally {
      busy = false;
    }
    paintAll();
  }

  // ---------- words ----------
  const dates = new Map();
  function dayText(day, options) {
    const key = JSON.stringify(options);
    if (!dates.has(key)) dates.set(key, new Intl.DateTimeFormat(undefined, { ...options, timeZone: "UTC" }));
    return dates.get(key).format(day * DAY_MS);
  }
  const wall = (ms) => C.wallMs(ms, data?.tz || "");
  const dayAt = (ms) => Math.floor(wall(ms) / DAY_MS);
  function timeText(ms) {
    const minutes = Math.floor((wall(ms) % DAY_MS) / 60000);
    return formatHubHm(Math.floor(minutes / 60) + ":" + String(minutes % 60).padStart(2, "0"), browserHour24()).replace(":00 ", " ");
  }
  const hourText = (h) => (browserHour24() ? String(h).padStart(2, "0") + ":00" : (h % 12 || 12) + (h % 24 < 12 ? " AM" : " PM"));
  function timesText(e) {
    if (e.allDay) return "All day";
    const [a, b] = [timeText(e.start), timeText(e.end)];
    if (a === b) return a;
    return (a.slice(-3) === b.slice(-3) && a.endsWith("M") ? a.slice(0, -3) : a) + " – " + b; // 3 – 3:30 PM
  }
  function whenText(e) {
    const long = { weekday: "long", month: "long", day: "numeric" };
    if (e.first === e.last) return dayText(e.first, long) + ", " + timesText(e).replace("All", "all");
    const short = { weekday: "short", month: "short", day: "numeric" };
    const side = (day, ms) => dayText(day, short) + (e.allDay ? "" : ", " + timeText(ms));
    return side(e.first, e.start) + " – " + side(e.last, e.end);
  }

  function weekStart() {
    try {
      const l = new Intl.Locale(navigator.language);
      return ((l.getWeekInfo?.() || l.weekInfo)?.firstDay ?? 7) % 7;
    } catch { return 0; }
  }
  const startOfWeek = (day) => day - ((C.weekday(day) - weekStart() + 7) % 7);

  // ---------- one calendar on screen ----------
  const shown = new Set();
  const paintAll = () => { for (const c of shown) { if (c.el.isConnected) c.update(); else if (c.placed) shown.delete(c); } };

  // key: where its view is remembered, or null. view: the one it starts with. touch: it is in the
  // tab, where it scrolls and days can be tapped. onTouch: called for each use on the screensaver.
  // bar: the heading of the tab, which then has the title and arrows. now: the time, which the
  // screensaver's preview can change. more: a button for the end of the heading.
  function makeCalendar({ key, view: usual, cals, touch, bar, more, now = Date.now, onTouch }) {
    const root = el("div", "cal");
    const kept = key && stored(VIEW_KEY, {})[key];
    let view = kept && kept.usual === usual && VIEWS.some((v) => v[0] === kept.view) ? kept.view : usual;
    let anchor = null; // the day it was moved to, or null for today
    let size = [0, 0];
    let sig = "";
    let touchedAt = 0;
    let held = false;
    let detail = null;
    let detailTimer = 0;
    let hits = []; // [element, event] for each event on screen

    const today = () => dayAt(now());
    const at = () => anchor ?? today();

    const head = el("div", "cal-head");
    const title = bar?.querySelector(".quick-title") || el("div", "cal-title");
    const tools = el("div", "cal-tools");
    const legend = el("div", "cal-legend");
    const body = el("div", "cal-body");
    const button = (cls, text, label, act) => {
      const b = el("button", cls, text);
      b.type = "button";
      if (label) b.setAttribute("aria-label", label);
      b.addEventListener("click", () => { M.hapticTap(); act(); });
      return b;
    };
    const back = button("ghost-btn icon-btn cal-step", null, "Earlier", () => step(-1));
    const next = button("ghost-btn icon-btn cal-step", null, "Later", () => step(1));
    back.innerHTML = arrow("m14.5 6-6 6 6 6");
    next.innerHTML = arrow("m9.5 6 6 6-6 6");
    const todayBtn = button("ghost-btn cal-today", "Today", null, () => { anchor = null; scrollTo = "now"; closeDetail(); update(); });
    const steps = el("div", "cal-steps");
    steps.append(back, todayBtn, next);
    const seg = el("div", "topbar-overflow-segment cal-views");
    seg.setAttribute("role", "radiogroup");
    seg.setAttribute("aria-label", "Calendar view");
    for (const [id, label] of VIEWS) {
      const b = button("topbar-overflow-seg", label, null, () => show(id, at()));
      b.dataset.view = id;
      b.setAttribute("role", "radio");
      seg.appendChild(b);
    }
    if (bar) {
      bar.querySelector(".pane-extra").append(steps);
      head.append(seg, legend);
    } else {
      tools.append(steps, seg, ...(more ? [more] : []));
      head.append(title, tools);
    }
    // On the screensaver, a tap beside these and the events goes back to the dashboard.
    tools.addEventListener("click", (e) => { e.stopPropagation(); onTouch?.(); });
    root.append(head, body);
    for (const box of bar ? [root, steps] : [root]) box.addEventListener("pointerdown", () => { touchedAt = Date.now(); held = true; });
    // A tap must not land on something that was just drawn again.
    for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, () => { held = false; });

    let scrollTo = "now";
    // What is taken off the page and put back starts at its top again.
    const scrolling = () => [body, body.querySelector(".cal-scroll")].filter(Boolean);
    function keepScroll() { for (const box of scrolling()) box.kept = box.scrollTop; }
    function scrollBack() {
      for (const box of scrolling()) if (!box.scrollTop) box.scrollTop = box.kept ?? (Number(box.dataset.start) || 0);
    }

    function show(id, day) {
      view = id;
      anchor = day === today() ? null : day;
      scrollTo = "now";
      if (key) store(VIEW_KEY, { ...stored(VIEW_KEY, {}), [key]: { usual, view } });
      closeDetail();
      update();
      body.scrollTop = 0;
    }

    function moved(by) {
      const day = at();
      const { y, m, d } = C.dateOf(day);
      if (view === "month" || view === "year") {
        const to = C.monthOf(y, m + by * (view === "year" ? 12 : 1));
        return C.dayOf(to.y, to.m, Math.min(d, C.monthDays(to.y, to.m)));
      }
      return day + by * { day: 1, days4: 4, week: 7, agenda: 7 }[view];
    }

    // The first and last day of what a view shows around a day.
    function range(day) {
      const { y, m } = C.dateOf(day);
      if (view === "day") return [day, day];
      if (view === "days4") return [day, day + 3];
      if (view === "week") return [startOfWeek(day), startOfWeek(day) + 6];
      if (view === "month") return [C.dayOf(y, m, 1), C.dayOf(y, m, C.monthDays(y, m))];
      if (view === "year") return [C.dayOf(y, 1, 1), C.dayOf(y, 12, 31)];
      return [day, day + AGENDA_DAYS];
    }

    // Only last year to next year is read, so there is nothing to see beyond.
    function canMove(by) {
      if (!data) return false;
      const [a, b] = range(moved(by));
      return b >= data.first && a <= data.last;
    }

    function step(by) {
      if (!canMove(by)) return;
      const day = moved(by);
      anchor = day === today() ? null : day;
      closeDetail();
      update();
    }

    function titleText() {
      const day = at();
      const [a, b] = range(day);
      const { y } = C.dateOf(day);
      const year = y === C.dateOf(today()).y ? {} : { year: "numeric" };
      const narrow = size[0] < 480;
      if (view === "day") return dayText(day, { weekday: narrow ? "short" : "long", month: narrow ? "short" : "long", day: "numeric", ...year });
      if (view === "month") return dayText(day, { month: "long", year: "numeric" });
      if (view === "year") return String(y);
      if (view === "agenda") return anchor == null ? "Coming up" : "From " + dayText(day, { month: "long", day: "numeric", ...year });
      const same = C.dateOf(a).m === C.dateOf(b).m;
      return dayText(a, { month: same && !narrow ? "long" : "short", day: "numeric" }) + " – " + dayText(b, same ? { day: "numeric" } : { month: "short", day: "numeric" }) + (year.year ? ", " + C.dateOf(b).y : "");
    }

    // ---------- state ----------
    const off = () => (touch ? stored(OFF_KEY, []) : []);
    function calendarIds() {
      const all = (data?.calendars || []).map((c) => c.id);
      const some = all.filter((id) => (cals?.length ? cals.includes(id) : true) && !off().includes(id));
      return cals?.length && !some.length ? all : some; // those chosen for the screensaver were removed
    }
    const events = (a, b) => {
      const ids = new Set(calendarIds());
      return data.between(a, b).filter((e) => ids.has(e.cal));
    };

    function update() {
      const ms = now();
      if (anchor != null && touchedAt && Date.now() - touchedAt > BACK_MS) { anchor = null; scrollTo = "now"; }
      if (held || !size[0]) return;
      const minute = Math.floor(ms / 60000);
      const s = JSON.stringify([view, at(), today(), data?.rev, failed, size, calendarIds(), M.calendarCount, view === "month" || view === "year" ? 0 : minute]);
      if (s === sig) return;
      sig = s;
      root.dataset.size = size[0] < 480 ? "s" : size[0] < 800 ? "m" : "l";
      root.dataset.view = view;
      paint(ms);
    }

    function paint(ms) {
      for (const b of seg.children) b.setAttribute("aria-checked", String(b.dataset.view === view));
      todayBtn.disabled = anchor == null;
      back.disabled = !canMove(-1);
      next.disabled = !canMove(1);
      paintLegend();
      const read = data?.calendars.some((c) => c.at);
      steps.hidden = seg.hidden = !M.calendarCount;
      title.textContent = M.calendarCount ? titleText() : "Calendar";
      if (!M.calendarCount) return note("Connect your Google Calendar in Hubitat: Apps → mDash Tablet → Google Calendar.");
      if (!read) {
        const problem = data?.calendars.find((c) => c.error)?.error;
        return note(problem || (failed ? "Cannot get the calendar from the hub" : "Getting your calendar…"));
      }
      const top = body.scrollTop;
      const scroll = body.querySelector(".cal-scroll")?.scrollTop;
      body.replaceChildren();
      hits = [];
      ({ day: paintGrid, days4: paintGrid, week: paintGrid, month: paintMonth, year: paintYear, agenda: paintAgenda })[view](ms);
      body.scrollTop = top;
      const hours = body.querySelector(".cal-scroll");
      if (hours) hours.scrollTop = scrollTo === "now" || scroll == null ? Number(hours.dataset.start) : scroll;
      scrollTo = "";
    }

    const note = (text) => { hits = []; closeDetail(); body.replaceChildren(el("div", "cal-note", text)); scrollTo = "now"; };

    function paintLegend() {
      const list = data?.calendars || [];
      const problems = touch ? list.filter((c) => c.error && c.at) : [];
      legend.hidden = !touch || (list.length < 2 && !problems.length);
      if (legend.hidden) return;
      const hidden = off();
      legend.replaceChildren(...(list.length < 2 ? [] : list.map((c) => {
        const b = button("saver-chip cal-chip", c.name, null, () => {
          store(OFF_KEY, hidden.includes(c.id) ? hidden.filter((x) => x !== c.id) : [...hidden, c.id]);
          paintAll(); // the tab and the card in Favorites can be next to each other
        });
        b.style.setProperty("--cal", colorOf(c.id));
        b.setAttribute("aria-pressed", String(!hidden.includes(c.id)));
        return b;
      })), ...problems.map((c) => el("span", "cal-problem", c.name + " is not up to date. " + c.error)));
    }

    // ---------- pieces ----------
    // In the tab. The screensaver has tapNear() instead.
    function onTap(node, label, act) {
      if (!touch) return node;
      node.setAttribute("role", "button");
      node.tabIndex = 0;
      if (label) node.setAttribute("aria-label", label);
      node.classList.add("is-tappable");
      const go = (e) => { e.stopPropagation(); M.hapticTap(); act(); };
      node.addEventListener("click", go);
      node.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(e); } });
      return node;
    }
    const longDay = (day) => dayText(day, { weekday: "long", month: "long", day: "numeric" });

    function eventEl(cls, e, ...kids) {
      const n = el("div", "cal-event " + cls);
      n.style.setProperty("--cal", colorOf(e.cal));
      n.append(...kids);
      hits.push([n, e]);
      return onTap(n, e.title + ", " + whenText(e), () => openDetail(e));
    }

    function openDetail(e) {
      closeDetail();
      const card = el("div", "cal-detail");
      card.style.setProperty("--cal", colorOf(e.cal));
      const close = button("ghost-btn icon-btn", null, "Close", closeDetail);
      close.innerHTML = arrow("M6 6l12 12M18 6 6 18");
      const info = el("div", "cal-detail-info");
      info.append(el("div", "cal-detail-title", e.title), el("div", "", whenText(e)));
      if (e.place) info.append(el("div", "cal-dim", e.place));
      if (data.calendars.length > 1) info.append(el("div", "cal-dim", data.calendars.find((c) => c.id === e.cal)?.name || ""));
      card.append(info, close);
      detail = card;
      root.append(card);
      if (touch) return;
      card.addEventListener("click", (ev) => { ev.stopPropagation(); closeDetail(); });
      detailTimer = setTimeout(closeDetail, DETAIL_MS);
    }
    function closeDetail() { clearTimeout(detailTimer); detail?.remove(); detail = null; }
    if (touch) body.addEventListener("click", closeDetail);
    else if (onTouch) body.addEventListener("click", tapNear);

    // On the screensaver events can be too small to hit exactly, so the nearest one counts.
    function tapNear(ev) {
      let best = null;
      let least = NEAR_PX;
      for (const [n, e] of hits) {
        const b = n.getBoundingClientRect();
        const away = Math.hypot(Math.max(b.left - ev.clientX, 0, ev.clientX - b.right), Math.max(b.top - ev.clientY, 0, ev.clientY - b.bottom));
        if (away < least) { least = away; best = e; }
      }
      if (!best) return;
      ev.stopPropagation();
      M.hapticTap();
      onTouch();
      openDetail(best);
    }

    const isBar = (e) => e.allDay || e.last > e.first;

    // Events of some days in a row, in lines under each other. Days with more than fit get "+2 more".
    // box is on screen already. grow: the height of the lines
    // in pixels, for titles that take more than one line where there is room.
    function rows(box, items, first, days, limit, row0, grow) {
      const list = items.filter((e) => e.first < first + days && e.last >= first)
        .sort((a, b) => Math.max(a.first, first) - Math.max(b.first, first) || isBar(b) - isBar(a) || (isBar(a) ? b.last - a.last : a.start - b.start));
      const from = (e) => Math.max(e.first, first);
      const to = (e) => Math.min(e.last, first + days - 1) + 1;
      const [lane, used] = C.lanes(list, from, to);
      const more = Array(days).fill(0);
      const hide = list.map((_, i) => lane[i] >= limit);
      const each = (e, act) => { for (let d = from(e); d < to(e); d++) act(d - first); };
      const recount = () => { more.fill(0); list.forEach((e, i) => { if (hide[i]) each(e, (d) => more[d]++); }); };
      recount();
      // The last line is for "more" on days that have some.
      const full = more.map((n) => n > 0);
      list.forEach((e, i) => { if (lane[i] === limit - 1) each(e, (d) => { if (full[d]) hide[i] = true; }); });
      recount();
      const put = [];
      list.forEach((e, i) => {
        if (hide[i]) return;
        const bar = isBar(e);
        const text = el("span", "cal-event-title");
        if (!bar) text.append(el("span", "cal-event-time", timeText(e.start)), " ");
        text.append(e.title);
        const n = eventEl(bar ? "is-bar" : "is-line", e, text);
        if (bar && e.first < first) n.classList.add("is-from-before");
        if (bar && e.last >= first + days) n.classList.add("goes-on");
        const p = { n, a: from(e) - first, b: to(e) - first, at: lane[i], lines: 1 };
        n.style.gridArea = `${row0 + p.at} / ${p.a + 1} / auto / ${p.b + 1}`;
        box.append(n);
        put.push(p);
      });
      more.forEach((n, d) => {
        if (!n) return;
        const m = onTap(el("div", "cal-more", "+" + n + (size[0] / days > 90 ? " more" : "")), n + " more on " + longDay(first + d), () => show("day", first + d));
        m.style.gridArea = grow ? `${row0 + grow - LINE_PX} / ${d + 1} / span ${LINE_PX}` : `${row0 + limit - 1} / ${d + 1}`;
        box.append(m);
      });
      if (grow) growTitles(put, more.map((n) => grow - (n ? LINE_PX : 0)), row0);
      return Math.min(used, limit);
    }

    // Gives titles the lines they need, as long as everything on their days still fits. From here
    // on, the rows of the box are pixels. room: how many each day has.
    function growTitles(put, room, row0) {
      const tall = (p) => p.lines * 16 + 5;
      const need = put.map((p) => Math.round(p.n.firstChild.scrollHeight / 16));
      const pack = () => {
        const taken = room.map(() => []);
        return put.map((p) => {
          const mine = taken.slice(p.a, p.b).flat();
          const at = [0, ...mine.map((t) => t[1])].sort((x, y) => x - y).find((y) => mine.every(([from, to]) => to <= y || from >= y + tall(p)));
          for (let d = p.a; d < p.b; d++) {
            if (at + tall(p) > room[d]) return -1;
            taken[d].push([at, at + tall(p)]);
          }
          return at;
        });
      };
      let best = pack();
      put.forEach((p, i) => {
        for (p.lines = need[i]; p.lines > 1; p.lines--) {
          const at = pack();
          if (!at.includes(-1)) { best = at; break; }
        }
      });
      put.forEach((p, i) => {
        p.n.style.gridRow = `${row0 + Math.max(0, best[i])} / span ${tall(p)}`;
        p.n.style.height = tall(p) - 2 + "px";
        p.n.firstChild.classList.toggle("is-one", p.lines < 2);
        p.n.firstChild.style.webkitLineClamp = String(p.lines);
      });
    }

    // ---------- month ----------
    function paintMonth() {
      const [a, b] = range(at());
      const first = startOfWeek(a);
      const weeks = Math.ceil((b - first + 1) / 7);
      const list = events(first, first + weeks * 7 - 1);
      const names = el("div", "cal-names");
      for (let d = 0; d < 7; d++) names.append(el("span", "", dayText(first + d, { weekday: size[0] < 480 ? "narrow" : "short" })));
      const grid = el("div", "cal-month" + (size[0] / 7 < 90 ? " is-narrow" : ""));
      body.append(names, grid);
      const height = (space() - 24) / weeks;
      const limit = Math.floor((height - 31) / LINE_PX);
      const small = size[0] / 7 < 58 || limit < 1;
      for (let w = 0; w < weeks; w++) {
        const row = el("div", "cal-week");
        for (let d = 0; d < 7; d++) {
          const day = first + w * 7 + d;
          const cell = el("div", "cal-cell" + (day === today() ? " is-today" : "") + (day < a || day > b ? " is-other" : ""));
          cell.style.gridArea = `1 / ${d + 1} / -1 / auto`;
          cell.append(el("span", "cal-date", String(C.dateOf(day).d)));
          if (small) cell.append(dots(list, day));
          row.append(onTap(cell, longDay(day), () => show("day", day)));
        }
        grid.append(row);
        if (small) continue;
        const free = Math.floor(height - 31);
        row.style.gridTemplateRows = `28px repeat(${free}, 1px) minmax(0, 1fr)`;
        rows(row, list, first + w * 7, 7, limit, 2, free);
      }
    }

    function dots(list, day) {
      const box = el("span", "cal-dots");
      const ids = [...new Set(list.filter((e) => e.first <= day && e.last >= day).map((e) => e.cal))];
      for (const id of ids.slice(0, 4)) {
        const dot = el("i");
        dot.style.setProperty("--cal", colorOf(id));
        box.append(dot);
      }
      return box;
    }

    // ---------- year ----------
    function paintYear() {
      const [a, b] = range(at());
      const { y } = C.dateOf(a);
      const busyDays = new Map();
      for (const e of events(a, b)) for (let d = Math.max(a, e.first); d <= Math.min(b, e.last); d++) if (!busyDays.has(d)) busyDays.set(d, colorOf(e.cal));
      // As many months side by side as makes them largest.
      const w = size[0];
      const h = space();
      let best = [0, 4];
      for (const cols of [2, 3, 4, 6]) {
        const cell = Math.min((w - (cols - 1) * 18) / cols / 7, (h - (12 / cols - 1) * 10) / (12 / cols) / 7.6);
        if (cell > best[0]) best = [cell, cols];
      }
      // In the tab it scrolls instead of getting too small to tap.
      if (touch && best[0] < 15) best = [0, w < 480 ? 2 : w < 760 ? 3 : 4];
      const cell = best[0] || (w - (best[1] - 1) * 18) / best[1] / 7;
      const grid = el("div", "cal-year");
      grid.style.setProperty("--cols", String(best[1]));
      grid.style.setProperty("--cell", Math.floor(cell * 10) / 10 + "px");
      for (let m = 1; m <= 12; m++) {
        const first = C.dayOf(y, m, 1);
        const box = el("div", "cal-mini");
        const lead = first - startOfWeek(first);
        const name = el("div", "cal-mini-name", dayText(first, { month: "long" }));
        if (first <= today() && today() < first + C.monthDays(y, m)) name.classList.add("is-now");
        const days = el("div", "cal-mini-days");
        for (let d = 0; d < 7; d++) days.append(el("span", "is-name", dayText(startOfWeek(first) + d, { weekday: "narrow" })));
        for (let d = 0; d < C.monthDays(y, m); d++) {
          const n = el("span", "", String(d + 1));
          if (!d) n.style.gridColumn = String(lead + 1);
          const color = busyDays.get(first + d);
          if (color) { n.classList.add("is-busy"); n.style.setProperty("--cal", color); }
          if (first + d === today()) n.classList.add("is-today");
          days.append(n);
        }
        box.append(name, days);
        grid.append(onTap(box, dayText(first, { month: "long", year: "numeric" }), () => show("month", first <= today() && today() < first + C.monthDays(y, m) ? today() : first)));
      }
      body.append(grid);
    }

    // ---------- day, 4 days, week ----------
    // tail: room below the last hour, for a title that goes on there.
    function paintGrid(ms, tail = 0) {
      const [a, b] = range(at());
      const days = b - a + 1;
      const list = events(a, b);
      const long = (e) => e.allDay || e.end - e.start >= DAY_MS;
      const timed = list.filter((e) => !long(e));
      const gutter = browserHour24() ? 46 : 52;
      const names = el("div", "cal-names cal-days");
      for (let day = a; day <= b; day++) {
        const n = el("div", "cal-day-name" + (day === today() ? " is-today" : ""));
        n.append(el("span", "", dayText(day, { weekday: (size[0] - gutter) / days > 44 ? "short" : "narrow" })), el("b", "", String(C.dateOf(day).d)));
        names.append(days > 1 ? onTap(n, longDay(day), () => show("day", day)) : n);
      }
      const top = el("div", "cal-allday");
      for (const n of [names, top]) { n.style.setProperty("--days", String(days)); n.style.setProperty("--gutter", gutter + "px"); }
      if (days > 1) body.append(names);
      body.append(top);
      const lines = rows(top, list.filter(long), a, days, touch ? 4 : 3, 1);
      top.hidden = !lines;

      const nowWall = C.wallMs(ms, data.tz);
      const hasNow = today() >= a && today() <= b;
      const nowHour = (nowWall % DAY_MS) / 3600000;
      const spans = [];
      for (const e of timed) {
        for (let day = Math.max(a, e.first); day <= Math.min(b, e.last); day++) {
          const from = Math.max(0, (C.wallMs(e.start, data.tz) - day * DAY_MS) / 3600000);
          const to = Math.min(24, (C.wallMs(e.end, data.tz) - day * DAY_MS) / 3600000);
          spans.push({ e, day, from, to: Math.max(to, from) });
        }
      }
      // The tab scrolls through the whole day. The screensaver fits the hours that matter.
      let [h0, h1] = [0, 24];
      const room = space() - (days > 1 ? names.offsetHeight : 0) - top.offsetHeight - 2;
      if (!touch) {
        const seen = hasNow && nowHour >= 6 ? nowHour : 8; // before dawn, the line for now is left out
        h0 = Math.floor(Math.min(8, seen, ...spans.map((s) => s.from)));
        h1 = Math.ceil(Math.max(20, seen + 1, ...spans.map((s) => s.to)));
        h1 = Math.min(24, h1);
      }
      const dayWidth = (size[0] - gutter) / days;
      const hour = touch ? Math.max(dayWidth < 90 ? 76 : 56, room / 24) : (room - tail) / (h1 - h0);
      const scroll = el("div", "cal-scroll" + (touch ? "" : " is-still"));
      const grid = el("div", "cal-grid");
      grid.style.height = hour * (h1 - h0) + tail + "px";
      const every = hour < 13 ? 4 : hour < 24 ? 2 : 1;
      for (let h = h0; h < h1; h++) {
        if ((h - h0) % every) continue;
        const l = el("div", "cal-hour");
        l.style.top = (h - h0) * hour + "px";
        if (h > h0) l.append(el("span", "", hourText(h)));
        grid.append(l);
      }
      const blocks = [];
      for (let day = a; day <= b; day++) {
        const col = el("div", "cal-col" + (day === today() && days > 1 ? " is-today" : ""));
        const least = hour < 40 ? 14 : 20; // a very short event still has room for its name
        const items = spans.filter((s) => s.day === day).map((s) => ({ ...s, top: (s.from - h0) * hour, bottom: Math.max((s.to - h0) * hour, (s.from - h0) * hour + Math.min(least, hour / 2)) })).sort((x, y) => x.top - y.top || y.bottom - x.bottom);
        const put = C.columns(items, (of) => dayWidth / of < 62, 20);
        for (const p of put) {
          const { e, top, bottom } = p.item;
          const { room, clear, wide } = C.around(p, put, hour * (h1 - h0) + tail);
          const n = eventEl("is-block", e, el("span", "cal-event-title", e.title));
          const width = (dayWidth * wide) / p.of - p.depth * STEP_PX;
          n.classList.toggle("is-past", e.end <= ms);
          n.classList.toggle("is-narrow", width < 92);
          n.classList.toggle("is-thin", width < 76);
          n.classList.toggle("is-on-top", p.depth > 0);
          Object.assign(n.style, { top: top + "px", left: `calc(${(p.lane / p.of) * 100}% + ${p.depth * STEP_PX}px)`, width: `calc(${(100 * wide) / p.of}% - ${3 + p.depth * STEP_PX}px)` });
          col.append(n);
          blocks.push({ n, e, tall: Math.min(room, Math.max(least, bottom - top)), room, clear, last: top + room > hour * (h1 - h0) + tail - 1 });
        }
        if (day === today() && nowHour >= h0) {
          const line = el("div", "cal-now");
          line.style.top = (nowHour - h0) * hour + "px";
          col.append(line);
        }
        grid.append(col);
      }
      grid.style.setProperty("--days", String(days));
      grid.style.setProperty("--gutter", gutter + "px");
      // Before the day starts, the morning is of more use than the night.
      const morning = Math.min(9, ...spans.map((s) => s.from).filter((h) => h >= 6));
      const firstHour = hasNow && nowHour > morning ? nowHour : morning;
      scroll.dataset.start = String(Math.max(0, (firstHour - 1) * hour));
      scroll.append(grid);
      body.append(scroll);
      const missing = fitTitles(blocks);
      if (!missing || tail) return;
      body.replaceChildren();
      hits = [];
      paintGrid(ms, Math.min(missing + 8, room / 4));
    }

    // A title that needs more room than the event has goes on below it, down to the next event.
    // The time and place are only shown where the event itself has room for them.
    // Gives how much is missing below the last hour.
    function fitTitles(blocks) {
      let missing = 0;
      for (const b of blocks) {
        b.more = [timesText(b.e), b.e.place].filter(Boolean).map((text) => el("span", "cal-event-time", text));
        b.n.append(...b.more);
      }
      for (const b of blocks) {
        b.title = b.n.firstChild.offsetHeight;
        b.line = parseFloat(getComputedStyle(b.n).lineHeight) || 16;
        b.heights = b.more.map((m) => m.offsetHeight);
      }
      for (const { n, more, tall, room, clear, last, title, line, heights } of blocks) {
        const pad = 6;
        const one = title < line * 1.5;
        let left = Math.min(tall, clear) - pad - title;
        let fits = true;
        more.forEach((m, i) => {
          fits = fits && heights[i] <= left;
          left -= heights[i];
          if (!fits) m.remove();
        });
        const height = one ? tall : Math.max(tall, Math.min(room, title + pad));
        const lines = Math.floor((Math.min(height, clear) - pad + 1) / line);
        n.classList.toggle("is-short", lines < 1 || (one && tall < 24));
        n.classList.toggle("is-tiny", tall < 14);
        n.classList.toggle("is-over", height > tall);
        n.firstChild.classList.toggle("is-one", lines < 2);
        n.firstChild.style.webkitLineClamp = String(Math.max(1, lines));
        n.style.setProperty("--tall", tall - 2 + "px");
        n.style.height = height - 2 + "px";
        if (last && !one && clear === room) missing = Math.max(missing, title + pad - room);
      }
      return missing;
    }

    // ---------- agenda ----------
    function paintAgenda(ms) {
      const first = at();
      const last = Math.min(first + AGENDA_DAYS, data.last);
      // What is over today is only in the way.
      const list = events(first, last).filter((e) => e.allDay || e.end > ms || anchor != null);
      const box = el("div", "cal-agenda");
      let room = touch ? Infinity : space();
      const rowHeight = 46;
      const least = 66; // the date beside a single row is taller than the row
      for (let day = first; day <= last && room >= least; day++) {
        // Something that lasts several days is listed on the first day shown, with its end.
        const mine = list.filter((e) => Math.max(e.first, first) === day);
        if (!mine.length && day !== today()) continue;
        const group = el("div", "cal-agenda-day" + (day === today() ? " is-today" : ""));
        const name = el("div", "cal-day-name");
        name.append(el("span", "", dayText(day, { weekday: "short" })), el("b", "", String(C.dateOf(day).d)), el("span", "", dayText(day, { month: "short" })));
        const items = el("div", "cal-agenda-items");
        const fit = mine.slice(0, Math.max(1, Math.floor((room - 14) / rowHeight)));
        room -= Math.max(least, 14 + fit.length * rowHeight);
        if (!mine.length) items.append(el("div", "cal-agenda-none", anchor == null ? "Nothing more today" : "Nothing planned"));
        for (const e of fit) {
          const text = el("div", "cal-agenda-text");
          const where = [e.last > e.first ? "Until " + dayText(e.last, { weekday: "short", month: "short", day: "numeric" }) + (e.allDay ? "" : ", " + timeText(e.end)) : "", e.place].filter(Boolean).join(" · ");
          text.append(el("span", "cal-event-title", e.title));
          if (where) text.append(el("span", "cal-event-time", where));
          const n = eventEl("is-row", e, el("span", "cal-agenda-time", e.first < day ? "" : e.allDay || size[0] >= 480 ? timesText(e) : timeText(e.start)), text);
          if (!e.allDay && e.start <= ms && e.end > ms) n.classList.add("is-now");
          items.append(n);
        }
        group.append(name, items);
        box.append(group);
      }
      if (!list.length && first !== today()) box.append(el("div", "cal-note", "Nothing planned"));
      body.append(box);
      // Long titles take more lines than counted above.
      while (!touch && box.scrollHeight > body.clientHeight + 1 && box.querySelectorAll(".cal-event").length > 1) {
        const items = box.lastChild.lastChild;
        if (items.children.length > 1) items.lastChild.remove();
        else box.lastChild.remove();
      }
    }

    // What is left under the heading.
    const space = () => body.clientHeight || size[1] - 60;

    const calendar = {
      el: root, update, keepScroll, scrollBack,
      place(w, h) {
        if (w === size[0] && h === size[1]) return;
        size = [w, h];
        calendar.placed = true;
        update();
      },
    };
    shown.add(calendar);
    return calendar;
  }

  // ---------- the tab ----------
  let tab = null;

  function renderCalendarView() {
    const host = M.viewHost("calendar");
    if (!tab) {
      M.setViewClass(host, "calendar-view");
      tab = makeCalendar({ key: "tab", view: "week", touch: true, bar: host.closest(".pane").querySelector(".pane-head") });
      host.replaceChildren(tab.el);
      new ResizeObserver(() => { if (tab.el.clientWidth) tab.place(tab.el.clientWidth, tab.el.clientHeight); }).observe(tab.el);
    }
    keepUp(tab);
  }

  // Again after it was off the page, where it is no longer kept up to date.
  function keepUp(calendar) {
    shown.add(calendar);
    const { el } = calendar;
    if (el.clientWidth) calendar.place(el.clientWidth, el.clientHeight);
    calendar.update();
    calendar.scrollBack();
  }

  // ---------- the card in Favorites ----------
  let card = null; // keeps its element, so that it stays where it was when Favorites is drawn again

  // Called before Favorites is drawn again.
  function keepCalendarCard() { if (card?.el.isConnected) card.calendar.keepScroll(); }

  function makeCalendarCard() {
    if (!card) {
      const more = M.makeFavMenuButton("Calendar options", [["Remove", () => M.removeFavoriteWidget(M.CALENDAR_KEY, "Calendar"), "danger"]]);
      const calendar = makeCalendar({ key: "favorites", view: "week", touch: true, more });
      card = { calendar, el: el("article", "fav-cal-card") };
      card.el.dataset.name = "google calendar";
      card.el.setAttribute("aria-label", "Calendar");
      card.el.append(calendar.el);
      new ResizeObserver(() => { if (calendar.el.clientWidth) calendar.place(calendar.el.clientWidth, calendar.el.clientHeight); }).observe(calendar.el);
    }
    card.el.classList.remove("fav-reorder-content");
    requestAnimationFrame(() => { if (card.el.isConnected) keepUp(card.calendar); });
    return card.el;
  }

  // ---------- keeping up ----------
  let minute = 0;
  setInterval(() => {
    if (document.hidden) return;
    if (M.calendarCount !== count) { // one was added or removed in the Hubitat app
      count = M.calendarCount;
      nextAt = 0;
      paintAll();
    }
    const on = [...shown].some((c) => c.el.isConnected && c.el.getClientRects().length);
    if (!on) return;
    if (count && Date.now() >= nextAt) void load();
    const m = Math.floor(Date.now() / 60000);
    if (m !== minute) { minute = m; paintAll(); }
  }, 1000);

  // What the screensaver and its designer need from here.
  const calendarKit = { VIEWS, makeCalendar, calendars: () => data?.calendars || [] };
  Object.assign(M, { calendarKit, renderCalendarView, makeCalendarCard, keepCalendarCard });
})();
