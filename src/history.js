// What a door, lock or thermostat did today and yesterday. Not part of the page: tablet.js reads
// this file at the first tap that opens a history, and historyGet() in the app reads the hub's
// own event log for that one device. Nothing here runs while the window is closed.
(() => {
  "use strict";
  const M = globalThis.__MLD;
  if (!M?.getJson) return;
  const MINUTE = 60000;
  const SETTLE_MS = 2 * MINUTE; // setpoint steps closer together than this are one change
  const SVG = "http://www.w3.org/2000/svg";

  const el = (tag, cls, text) => {
    const n = ce(tag, cls);
    if (text != null) n.textContent = text;
    return n;
  };
  const words = (v) => { const s = String(v || "").replace(/[_-]+/g, " ").toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };

  // ---------- kinds ----------
  // read: what a reported value counts as, or null to leave it out. shown: the states drawn on the
  // day and timed. known: only show it from where its state is known. did: the words in the list.
  // total: the words for how long without a start that day, and for never. icon: of its state now.
  const door = {
    read: (v) => (v === "open" || v === "closed" ? v : null),
    shown: { open: ["Open", "on"] },
    known: true,
    did: { open: "Opened", closed: "Closed" },
    now: { open: "Open", closed: "Closed" },
    total: ["Open", "Not opened"],
    icon: () => SENSOR_TYPE_META.contact.svg,
  };
  const KINDS = {
    contact: { ...door, list: () => M.mergedSensorList() },
    garage: { ...door, list: () => M.garageDoors },
    lock: {
      list: () => M.locks,
      read: (v) => (v.startsWith("unlocked") ? "unlocked" : v === "locked" ? "locked" : v === "unknown" ? "unknown" : "jammed"),
      shown: { unlocked: ["Unlocked", "on"], jammed: ["Jammed", "bad"], unknown: ["Unknown", "bad"] },
      known: true,
      did: { locked: "Locked", unlocked: "Unlocked", jammed: "Jammed", unknown: "Did not report its state" },
      now: { locked: "Locked", unlocked: "Unlocked", jammed: "Jammed", unknown: "Unknown" },
      total: ["Unlocked", "Not unlocked"],
      icon: (now) => (now === "locked" ? LOCK_CLOSED_SVG : LOCK_OPEN_SVG),
    },
    tstat: {
      list: () => M.thermostats,
      read: (v) => (v === "heating" || v === "cooling" || v === "fan only" ? v : "idle"),
      shown: { heating: ["Heating", "heat"], cooling: ["Cooling", "cool"], "fan only": ["Fan only", "fan"] },
      did: { heating: "Heating", cooling: "Cooling", "fan only": "Fan only" },
      now: { heating: "Heating", cooling: "Cooling", "fan only": "Fan only", idle: "Idle" },
      icon: () => TSTAT_SVG,
    },
  };
  const times = (n) => (n === 1 ? "Once" : n === 2 ? "Twice" : n + " times");

  function duration(ms) {
    const m = Math.round(ms / MINUTE);
    if (m < 1) return "under a minute";
    if (m < 60) return m + " min";
    return Math.floor(m / 60) + " h" + (m % 60 ? " " + (m % 60) + " min" : "");
  }

  // Lock drivers put the person or the way into the text: "Front Door was unlocked by Dana [physical]".
  function whoText(text) {
    const by = /\bby\s+(.+?)\s*(?:\[[^\]]*\])?\s*\.?$/i.exec(text || "")?.[1];
    if (by) return "by " + by;
    if (/\[physical\]/i.test(text)) return "by hand";
    return /\[digital\]/i.test(text) ? "from an app or automation" : "";
  }

  // ---------- reading the answer ----------
  function digest(kind, d) {
    const runs = []; // { at, end, v, text }: one state until the next
    // Without a change it was as it is now. Otherwise the hub says how it was before, if it still knows.
    const now = kind.read(String(d.current ?? "").toLowerCase());
    const changed = d.events.some((e) => e[1] === d.state && kind.read(String(e[2] ?? "").toLowerCase()) != null);
    const before = changed ? (d.before == null ? null : kind.read(String(d.before).toLowerCase())) : now;
    if (before) runs.push({ at: d.from, end: d.now, v: before, carried: true });
    const others = [];
    for (const [at, name, value, text] of d.events) {
      if (name !== d.state) { others.push({ at, name, value }); continue; }
      const v = kind.read(String(value ?? "").toLowerCase());
      const last = runs[runs.length - 1];
      if (v == null || last?.v === v) continue;
      if (last) last.end = at;
      runs.push({ at, end: d.now, v, text });
    }
    // A door or lock is only shown from where it is known. A thermostat still has its temperatures.
    const unknown = changed && !before && kind.known;
    const from = unknown ? Math.max(d.from, runs[0].at) : d.from;
    // Several steps to one temperature are one change.
    const changes = others.filter((o, i) => {
      if (!/Setpoint$/.test(o.name)) return true;
      const next = others.slice(i + 1).find((n) => n.name === o.name);
      return !next || next.at - o.at > SETTLE_MS;
    }).filter((o, i, list) => {
      const last = list.slice(0, i).reverse().find((n) => n.name === o.name);
      return !last || String(last.value) !== String(o.value);
    });
    return { ...d, from, unknown, runs, changes, now, nowMs: d.now };
  }

  const CHANGE_TEXT = {
    thermostatMode: (v) => "Mode set to " + words(v).toLowerCase(),
    heatingSetpoint: (v) => "Heat set to " + degrees(v),
    coolingSetpoint: (v) => "Cool set to " + degrees(v),
    thermostatFanMode: (v) => "Fan set to " + words(v).toLowerCase(),
  };
  const degrees = (v) => (isNaN(Number(v)) || v == null || v === "" ? String(v ?? "") : Math.round(Number(v) * 10) / 10 + "°");

  // ---------- the window ----------
  let open = null; // { root, kind, id, dev, data, day, ... }

  function showHistory(kindName, id) {
    closeHistory();
    const kind = KINDS[kindName];
    const dev = kind?.list().find((x) => x.i === id);
    if (!dev) return;
    addStyles();
    const root = el("div", "hist-popup");
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-label", "History of " + (dev.n || "device"));
    const panel = el("div", "hist-panel");
    const head = el("div", "hist-head");
    const badge = el("span", "hist-badge");
    const titles = el("div", "hist-titles");
    const name = el("div", "hist-name", dev.n || "Device");
    name.appendChild(el("span", "", M.roomLabel(dev.r)));
    const hero = el("div", "hist-hero");
    titles.append(name, hero);
    const close = el("button", "tstat-close", "×");
    close.type = "button";
    close.setAttribute("aria-label", "Close history");
    close.addEventListener("click", closeHistory);
    head.append(badge, titles, close);
    const body = el("div", "hist-body");
    panel.append(head, body);
    root.appendChild(panel);
    // Only a press that starts outside closes it, not the end of the hold that opened it.
    let outside = false;
    root.addEventListener("pointerdown", (e) => { outside = e.target === root; });
    root.addEventListener("click", (e) => { if (outside && e.target === root) closeHistory(); });
    open = { root, panel, kindName, kind, id, dev, badge, hero, body, back: document.activeElement };
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onResize);
    M.appendPopup(root);
    close.focus({ preventScroll: true });
    load(open);
  }

  function closeHistory() {
    if (!open) return;
    const { root, back } = open;
    open = null;
    document.removeEventListener("keydown", onKey, true);
    window.removeEventListener("resize", onResize);
    root.remove();
    if (back?.isConnected) back.focus?.({ preventScroll: true });
  }

  const onResize = () => { if (open?.data) paint(open); };

  function onKey(e) {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    closeHistory();
  }

  async function load(win) {
    win.body.replaceChildren(el("div", "hist-note", "Reading the history…"));
    if (win.kindName === "tstat" && !win.outside?.list) void loadOutside(win);
    try {
      const d = await M.getJson("history?kind=" + win.kindName + "&id=" + win.id, 0, 20000);
      if (open !== win) return;
      win.data = digest(win.kind, d);
      const zone = usableTimeZone(d.tz);
      const form = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", ...(zone ? { timeZone: zone } : {}) });
      win.clock = (ms) => formatHubHm(form.format(ms), browserHour24());
      paint(win);
    } catch (e) {
      if (open !== win) return;
      console.warn("mDash Tablet: history", e);
      const again = el("button", "ghost-btn", "Try again");
      again.type = "button";
      again.addEventListener("click", () => load(win));
      const note = el("div", "hist-note", e.code === "network" || e.code === "timeout" ? "The hub did not answer." : "The hub could not give the history of this device.");
      win.body.replaceChildren(note, again);
    }
  }

  function paint(win) {
    const { kind, kindName, data: d, body } = win;
    const warm = kindName === "tstat" && d.temps.length > 0;
    win.days = [[d.yesterday, d.today, "Yesterday"], [d.today, d.tomorrow, "Today"]].map(([a, b, name]) => dayOf(d, a, b, name));
    paintHero(win);
    const graph = el("div", "hist-graph");
    const list = listOf(win);
    const side = el("div", "hist-side");
    side.appendChild(list);
    const since = win.clock(d.from) + (d.from < d.today ? " yesterday" : "");
    if (d.unknown) side.appendChild(el("div", "hist-note", "The hub has nothing about this device from before " + since + "."));
    else if (d.from > d.yesterday) side.appendChild(el("div", "hist-note", "This device reports so often that only the time from " + since + " was read."));
    body.replaceChildren(graph, side);
    win.pick = (warm ? temperatures : ribbons)(win, graph);
  }

  function dayOf(d, a, b, name) {
    const day = { name, a, b, from: Math.max(a, d.from), to: Math.min(b, d.nowMs) };
    day.runs = d.runs.map((r) => ({ ...r, at: Math.max(r.at, day.from), end: Math.min(r.end, day.to), started: r.carried ? 0 : r.at, ended: r.end }))
      .filter((r) => r.end > r.at || (r.started >= a && r.started < b));
    day.temps = day.to > day.from ? tempsOf(d.temps, day) : [];
    return day;
  }

  // The answer most people came for, in words: how it is now, since when, and what came before.
  function paintHero(win) {
    const { kind, data: d, dev, hero, badge } = win;
    const last = d.runs[d.runs.length - 1];
    const since = last && !last.carried && last.v === d.now ? "for " + duration(d.nowMs - last.at) : "";
    const tone = kind.shown[d.now]?.[1] || "";
    badge.className = "hist-badge of-" + win.kindName + (tone ? " is-" + tone : "");
    badge.innerHTML = kind.icon(d.now);
    let big = kind.now[d.now] || "Not known";
    let more = since;
    if (win.kindName === "tstat") {
      const temp = d.temps[d.temps.length - 1]?.[1] ?? dev.temp;
      if (temp != null) [big, more] = [degrees(temp), [big, d.now !== "idle" ? since : ""].filter(Boolean).join(" ")];
    } else if (last && !tone) {
      const before = d.runs[d.runs.length - 2];
      const who = before ? whoText(before.text) : "";
      if (before && !before.carried && kind.shown[before.v] && who) more += (more ? ", " : "") + "last " + kind.now[before.v].toLowerCase() + " " + who;
    }
    hero.replaceChildren(el("b", "", big), el("span", "", more));
  }

  // The readings of one day. The last one before it holds until the first one in it.
  function tempsOf(temps, day) {
    const before = temps.filter((t) => t[0] < day.from).pop();
    const out = temps.filter((t) => t[0] >= day.from && t[0] < day.to);
    if (before && out[0]?.[0] !== day.from) out.unshift([day.from, before[1]]);
    if (out.length) out.push([day.to, out[out.length - 1][1]]);
    return out;
  }

  const started = (day, v) => day.runs.filter((r) => r.v === v && r.started >= day.a && r.started < day.b).length;
  const spent = (day, v) => day.runs.reduce((sum, r) => sum + (r.v === v ? r.end - r.at : 0), 0);

  function totalText(kind, day) {
    const main = Object.keys(kind.shown)[0];
    const n = started(day, main);
    const time = spent(day, main);
    if (n) return times(n) + ", " + duration(time) + " in all";
    return time ? kind.total[0] + " for " + duration(time) : kind.total[1];
  }

  // ---------- the graphs ----------
  // Both days stand on one clock, midnight to midnight, so that the same hour is above the same hour.
  const BAR_PX = 10; // the narrowest opening drawn, so that one minute can still be seen and tapped
  const NEAR_PX = 22; // how far from it a tap still counts
  const place = (node, left, width) => { node.style.left = left + "px"; node.style.width = width + "px"; return node; };
  const across = (day, ms) => Math.max(0, Math.min(1, (ms - day.a) / (day.b - day.a)));

  function clockAxis(win, width) {
    const axis = el("div", "hist-axis");
    const [, today] = win.days;
    const step = width < 420 ? 6 : 3;
    for (let h = 0; h <= 24; h += step) {
      const text = win.clock(today.a + (h / 24) * (today.b - today.a));
      const label = el("span", "", h === 12 && !browserHour24() ? "Noon" : text.replace(/:\d\d /, " "));
      label.style.left = (h / 24) * 100 + "%";
      axis.appendChild(label);
    }
    return axis;
  }

  // A small sign that points at what was tapped.
  function makeTip(host) {
    const tip = el("div", "hist-tip");
    tip.hidden = true;
    host.appendChild(tip);
    return {
      hide() { tip.hidden = true; },
      show(x, y, strong, more) {
        tip.replaceChildren(el("b", "", strong), ...more.map((m) => el("span", "", m)));
        tip.hidden = false;
        const half = tip.offsetWidth / 2;
        const left = Math.max(half, Math.min(host.clientWidth - half, x));
        tip.style.left = left + "px";
        tip.style.top = y + "px";
        tip.style.setProperty("--at", Math.max(14, Math.min(half * 2 - 14, x - left + half)) + "px");
      },
    };
  }

  // Doors and locks: each day is a ribbon, dark at night and light by day, with a lit piece for
  // every time it was open or unlocked.
  function ribbons(win, graph) {
    const { kind, data: d } = win;
    graph.classList.add("is-ribbons");
    const plot = el("div", "hist-days");
    graph.appendChild(plot);
    const width = plot.clientWidth;
    const all = [];
    for (const day of [...win.days].reverse()) {
      const row = el("div", "hist-day");
      const head = el("div", "hist-day-head");
      head.append(el("b", "", day.name), el("span", "", day.to > day.from ? totalText(kind, day) : "The hub has nothing from this day"));
      const names = el("div", "hist-names");
      const ribbon = el("div", "hist-ribbon");
      ribbon.style.setProperty("--full", width + "px");
      const x = (ms) => across(day, ms) * width;
      if (d.rise && d.set) {
        // The sun's times are today's. A day earlier they differ by a minute or two.
        const [rise, set] = [d.rise, d.set].map((ms) => across(win.days[1], ms) * 100);
        ribbon.style.setProperty("--sky", `linear-gradient(90deg, var(--night) ${rise - 4}%, var(--day) ${rise + 4}%, var(--day) ${set - 4}%, var(--night) ${set + 4}%)`);
      }
      if (day.to > day.from) ribbon.appendChild(place(el("div", "hist-known"), x(day.from), x(day.to) - x(day.from)));
      for (let h = 3; h < 24; h += 3) {
        const mark = el("i", "hist-hour");
        mark.style.left = (h / 24) * 100 + "%";
        ribbon.appendChild(mark);
      }
      const list = piecesOf(kind, day, x, width);
      for (const p of list) {
        p.row = row;
        ribbon.appendChild(p.el = place(el("div", "hist-piece is-" + p.tone), p.left, p.right - p.left));
      }
      if (day.b > d.nowMs) {
        const now = el("div", "hist-now");
        now.style.left = x(d.nowMs) + "px";
        ribbon.appendChild(now);
      }
      nameThem(names, list, width);
      all.push(...list);
      row.append(head, names, ribbon);
      plot.appendChild(row);
      row.addEventListener("click", (e) => {
        const at = e.clientX - plot.getBoundingClientRect().left;
        const far = (p) => Math.max(p.left - at, at - p.right, 0);
        const near = [...list].sort((m, n) => far(m) - far(n))[0];
        pick(near && far(near) <= NEAR_PX && !near.el.classList.contains("is-picked") ? near : null);
      });
    }
    plot.appendChild(clockAxis(win, width));
    const tip = makeTip(plot);

    function pick(p, fromList) {
      for (const o of all) o.el.classList.toggle("is-picked", o === p);
      plot.classList.toggle("has-pick", !!p);
      markRows(win, p ? p.runs.map((r) => r.started) : [], !fromList);
      if (!p) return tip.hide();
      const [first, last] = [p.runs[0], p.runs[p.runs.length - 1]];
      const start = first.carried ? "Before " + win.clock(first.at) : win.clock(first.started);
      const end = last.ended >= d.nowMs ? "now" : win.clock(last.ended);
      const who = p.runs.length === 1 ? whoText(first.text) : "";
      const more = [p.runs.length > 1 ? p.runs.length + " times, " + duration(p.time) + " in all" : duration(first.ended - (first.started || first.at)) + (who ? ", " + who : "")];
      tip.show((p.left + p.right) / 2, p.row.offsetTop + p.row.querySelector(".hist-ribbon").offsetTop, start + " – " + end, more);
    }
    return (ms) => pick(all.find((p) => p.runs.some((r) => r.at === ms)) || all.find((p) => p.runs.some((r) => r.ended === ms)), true);
  }

  // Openings too close to draw apart share one piece, and a tap says how many they are.
  function piecesOf(kind, day, x, width) {
    const list = [];
    for (const r of day.runs) {
      const shown = kind.shown[r.v];
      if (!shown) continue;
      const small = x(r.end) - x(r.at) < BAR_PX;
      const mid = Math.max(BAR_PX / 2, Math.min(width - BAR_PX / 2, (x(r.at) + x(r.end)) / 2));
      let [left, right] = small ? [mid - BAR_PX / 2, mid + BAR_PX / 2] : [x(r.at), x(r.end)];
      // One that is still open ends at the line that says now, not under it.
      if (small && r.ended >= day.to && x(r.end) > BAR_PX) [left, right] = [x(r.end) - BAR_PX, x(r.end)];
      const last = list[list.length - 1];
      if (last && left < last.right + 2 && (small || last.small)) {
        last.right = Math.max(last.right, right);
        last.runs.push(r);
        last.time += r.end - r.at;
        if (shown[1] === "bad") last.tone = "bad";
      } else list.push({ left, right, small, tone: shown[1], runs: [r], time: r.end - r.at });
    }
    return list;
  }

  // Who it was, or else how long, above each piece. The longest first, as far as there is room.
  function nameThem(names, list, width) {
    const taken = [];
    for (const p of [...list].sort((m, n) => n.time - m.time)) {
      const who = p.runs.length === 1 ? /^by (?!hand$)(.+)/.exec(whoText(p.runs[0].text))?.[1] : "";
      const label = el("span", "", p.runs.length > 1 ? p.runs.length + " times" : who || duration(p.time).replace("under a minute", "1 min"));
      names.appendChild(label);
      const half = label.offsetWidth / 2 || label.textContent.length * 3.7;
      const mid = Math.max(half, Math.min(width - half, (p.left + p.right) / 2));
      if (taken.some((t) => Math.abs(t.mid - mid) < t.half + half + 8)) { label.remove(); continue; }
      label.style.left = mid + "px";
      taken.push({ mid, half });
    }
  }

  // The target that held at each time of the day, as [from, to, degrees].
  function targetsOf(win, day, name, now) {
    const list = win.data.changes.filter((c) => c.name === name && !isNaN(parseFloat(c.value)));
    const steps = list.map((c, i) => [c.at, list[i + 1]?.at ?? win.data.nowMs, Number(c.value)]);
    if (!steps.length && now != null && !isNaN(Number(now))) steps.push([day.from, day.to, Number(now)]);
    return steps.map(([a, b, v]) => [Math.max(a, day.from), Math.min(b, day.to), v]).filter(([a, b]) => b > a);
  }

  // ---------- the weather outside ----------
  // From Open-Meteo, like the screensaver's, and only when a thermostat's history is opened.
  const OUTSIDE_KEEP_MS = 30 * MINUTE;
  let outside = null; // { key, at, list: [[time, degrees]] }, one for each hour

  async function loadOutside(win) {
    const place = M.housePlace?.() || {};
    if (place.lat == null || place.lon == null) { win.outside = { note: "To see the temperature outside, set the hub's location in Hubitat." }; return; }
    const key = [place.lat, place.lon, place.scale].join();
    if (outside?.key === key && Date.now() - outside.at < OUTSIDE_KEEP_MS) { win.outside = outside; return; }
    win.outside = { note: "Getting the temperature outside…" };
    try {
      const r = await fetch("https://api.open-meteo.com/v1/forecast?latitude=" + place.lat + "&longitude=" + place.lon
        + "&hourly=temperature_2m&past_days=1&forecast_days=3&timeformat=unixtime&temperature_unit=" + (place.scale === "C" ? "celsius" : "fahrenheit"),
      { referrerPolicy: "no-referrer", credentials: "omit", signal: AbortSignal.timeout?.(10000) });
      const { time, temperature_2m: temps } = (await r.json()).hourly;
      const list = time.map((t, i) => [t * 1000, temps[i]]).filter((t) => t[1] != null);
      if (!list.length) throw new Error("no temperatures");
      win.outside = outside = { key, at: Date.now(), list };
    } catch (e) {
      console.warn("mDash Tablet: temperature outside", e);
      win.outside = { note: "The temperature outside is not available right now." };
    }
    if (open === win && win.data) paint(win);
  }

  // The temperature on a line of readings at one moment, straight between two of them.
  function valueAt(list, ms) {
    const i = list.findIndex((t) => t[0] > ms);
    if (i < 1) return i < 0 && list.length && ms - list[list.length - 1][0] < MINUTE ? list[list.length - 1][1] : null;
    const [[a, v], [b, w]] = [list[i - 1], list[i]];
    return v + ((w - v) * (ms - a)) / (b - a);
  }

  // Thermostats: three graphs under each other on one clock. Inside with its target, how long it
  // ran in each hour, and outside. Each has its own scale, as a day moves a room by a few degrees
  // and the air outside by many.
  let clips = 0;
  const HEAD = 26; // above each graph, for its name
  const GAP = 10; // and from the graph before it
  function temperatures(win, graph) {
    const { kind, dev } = win;
    const [before, day] = win.days;
    const ran = (x, v) => spent(x, v) > 0;
    const mode = String(dev.tm || "").toLowerCase();
    const targets = [
      ...(ran(day, "heating") || (!ran(day, "cooling") && mode === "heat") ? targetsOf(win, day, "heatingSetpoint", dev.hsp) : []),
      ...(ran(day, "cooling") || (!ran(day, "heating") && mode === "cool") ? targetsOf(win, day, "coolingSetpoint", dev.csp) : []),
    ];
    const plot = el("div", "hist-plot");
    graph.append(plot);
    const width = plot.clientWidth;
    graph.appendChild(clockAxis(win, width));
    const height = plot.clientHeight;
    const x = (ms) => across(day, ms) * width;
    const nowX = x(day.to);

    // The hours of today outside, so far and still to come.
    let air = [];
    if (win.outside?.list) {
      const { list } = win.outside;
      air = [[day.a, valueAt(list, day.a)], ...list.filter((t) => t[0] > day.a && t[0] < day.b), [day.b, valueAt(list, day.b)]].filter((t) => t[1] != null);
    }
    const kinds = Object.entries(kind.shown).filter(([v]) => ran(day, v) || ran(before, v));
    const active = kinds.some(([v]) => ran(day, v));
    const room = height - HEAD * 3 - GAP * 2 - 4 - (air.length ? 0 : 22);
    const parts = [6, active ? 3 : 0, air.length ? 5 : 0];
    const [insideH, runH, outH] = parts.map((n) => (room * n) / (parts[0] + parts[1] + parts[2]));
    const insideY = HEAD;
    const runY = insideY + insideH + GAP + HEAD;
    const outY = runY + runH + (active ? GAP : 0) + HEAD;

    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", "0 0 " + width + " " + height);
    const add = (tag, attrs, into = svg) => {
      const n = document.createElementNS(SVG, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      into.appendChild(n);
      return n;
    };
    const line = (list, y) => list.map(([ms, v], i) => (i ? "L" : "M") + x(ms).toFixed(1) + " " + y(v).toFixed(1)).join("");
    const grid = (top, text) => {
      const g = el("div", "hist-grid");
      g.style.top = top + "px";
      g.appendChild(el("span", "", text));
      plot.appendChild(g);
    };
    // A scale of round degrees for one graph, with its lines. Gives the place of a temperature.
    const scale = (all, top, tall) => {
      const [least, most] = [Math.min(...all), Math.max(...all)];
      const span = Math.max(3, most - least);
      const lines = Math.max(2, Math.min(4, Math.floor(tall / 34)));
      const step = [1, 2, 5, 10, 20].find((n) => span / n <= lines) || 50;
      const low = Math.floor((least - span * 0.18) / step) * step;
      const high = Math.max(low + step, Math.ceil((most + span * 0.08) / step) * step);
      const y = (v) => top + (1 - (v - low) / (high - low)) * tall;
      for (let v = low; v <= high; v += step) grid(y(v), degrees(v));
      return y;
    };
    const title = (top, ...nodes) => {
      const t = el("div", "hist-title");
      t.style.top = top - HEAD + "px";
      t.append(...nodes);
      plot.appendChild(t);
      return t;
    };

    // Words on the graphs themselves, in place of a key.
    let yOut = null;
    const words = [];
    const write = (cls, text, left, top, side) => {
      const w = el("span", "hist-word " + cls, text);
      plot.appendChild(w);
      const wide = w.offsetWidth;
      const l = Math.max(0, Math.min(width - wide, side === "after" ? left : left - wide / 2));
      if (words.some((o) => l < o.l + o.wide + 6 && l + wide + 6 > o.l && Math.abs(top - o.top) < 18)) { w.remove(); return; }
      w.style.left = l + "px";
      w.style.top = top + "px";
      words.push({ l, wide, top });
    };
    // The highest and the lowest of a line, each with its number.
    const ends = (list, y, top, tall) => {
      const values = list.map((t) => t[1]);
      const [least, most] = [Math.min(...values), Math.max(...values)];
      if (most - least < 1) return;
      for (const [v, dy] of [[most, -22], [least, 7]]) {
        const t = list.find((o) => o[1] === v);
        write("is-strong", degrees(y === yOut ? Math.round(v) : v), x(t[0]), Math.max(top - 14, Math.min(top + tall - 18, y(v) + dy)));
      }
    };

    // Inside
    title(insideY, el("b", "", "Inside"));
    const yIn = scale([...day.temps, ...targets.map((t) => [0, t[2]]), ...(day.temps.length ? [] : before.temps)].map((t) => t[1]), insideY, insideH);
    if (day.temps.length) {
      const d = line(day.temps, yIn);
      const area = d + "V" + (insideY + insideH) + "H" + x(day.temps[0][0]).toFixed(1) + "Z";
      const id = "hist-clip-" + ++clips;
      add("path", { class: "hist-line", d });
      // The same line again, only where it heated or cooled, in that colour.
      for (const [v, [, tone]] of kinds) {
        const runs = day.runs.filter((r) => r.v === v);
        if (!runs.length) continue;
        const clip = add("clipPath", { id: id + tone });
        for (const r of runs) add("rect", { x: x(r.at), y: 0, width: Math.max(3, x(r.end) - x(r.at)), height }, clip);
        const g = add("g", { class: "is-" + tone, "clip-path": "url(#" + id + tone + ")" });
        add("path", { class: "hist-area", d: area }, g);
        add("path", { class: "hist-line", d }, g);
      }
    }
    if (targets.length) add("path", { class: "hist-target", d: targets.map(([a, b, v]) => "M" + x(a).toFixed(1) + " " + yIn(v).toFixed(1) + "H" + x(b).toFixed(1)).join("") });

    // How long it ran in each hour
    const names = kinds.map(([v, [label, tone]]) => {
      const k = el("span", "hist-ran is-" + tone);
      const time = (o) => (ran(o, v) ? duration(spent(o, v)) : "none");
      k.append(el("b", "", label + " " + time(day)), " today, " + time(before) + " yesterday");
      return k;
    });
    title(runY, ...(names.length ? names : [el("span", "", "It did not heat or cool today or yesterday")]));
    if (active) {
      grid(runY, "1 h");
      grid(runY + runH, "0");
      const HOUR = 60 * MINUTE;
      for (let a = day.a; a < day.to; a += HOUR) {
        const b = Math.min(a + HOUR, day.b);
        let top = runY + runH;
        for (const [v, [, tone]] of kinds) {
          const time = day.runs.reduce((sum, r) => sum + (r.v === v ? Math.max(0, Math.min(r.end, b) - Math.max(r.at, a)) : 0), 0);
          if (!time) continue;
          const tall = Math.max(2, (time / HOUR) * runH);
          top -= tall;
          add("rect", { class: "hist-hours is-" + tone, x: x(a) + 1, y: top, width: Math.max(1, x(b) - x(a) - 2), height: tall, rx: Math.min(3, tall / 2) });
        }
      }
    }

    // Outside
    if (air.length) {
      title(outY, el("b", "", "Outside"));
      yOut = scale(air.map((t) => t[1]), outY, outH);
      const now = [day.to, valueAt(air, day.to)];
      const past = [...air.filter((t) => t[0] < day.to), now];
      const later = [now, ...air.filter((t) => t[0] > day.to)];
      add("path", { class: "hist-air-area", d: line(past, yOut) + "V" + (outY + outH) + "H0Z" });
      add("path", { class: "hist-air", d: line(past, yOut) });
      add("path", { class: "hist-air is-later", d: line(later, yOut) });
      ends(air, yOut, outY, outH);
      if (width - nowX > 90) write("", "Forecast", Math.max(nowX + 34, (nowX + width) / 2), outY + outH - 20);
    } else if (win.outside?.note) title(outY, el("span", "", win.outside.note));

    plot.appendChild(svg);
    for (const [a, b, v] of targets) {
      if (b === day.to && width - nowX > 90) write("", "Target " + degrees(v), nowX + 14, yIn(v) - 9, "after");
      else if (x(b) - x(a) > 80) {
        // Above or under its line, whichever the temperature leaves free.
        const near = day.temps.filter((t) => t[0] >= a && x(t[0]) < x(a) + 84).map((t) => yIn(t[1]) - yIn(v));
        const side = [[-24, 0, -21], [0, 24, 3]].find(([from, to]) => !near.some((n) => n > from && n < to));
        if (side) write("", "Target " + degrees(v), x(a) + 2, yIn(v) + side[2], "after");
      }
    }
    if (day.temps.length) ends(day.temps, yIn, insideY, insideH);

    // One line down through all three, to read them at the same moment.
    const cross = el("div", "hist-cross");
    const [dotIn, dotOut] = [el("i", "hist-point"), el("i", "hist-point is-air")];
    plot.append(cross, dotIn, dotOut);
    const tip = makeTip(plot);
    const put = (dot, ms, v, y) => {
      dot.hidden = v == null;
      if (v != null) { dot.style.left = x(ms) + "px"; dot.style.top = y(v) + "px"; }
    };
    const points = (ms) => {
      const v = ms >= day.from && ms <= day.to ? valueAt(day.temps, ms) : null;
      const o = air.length ? valueAt(air, ms) : null;
      put(dotIn, ms, v, yIn);
      put(dotOut, ms, o, yOut);
      return [v, o];
    };
    const rest = () => { cross.hidden = true; tip.hide(); points(day.to); };
    const show = (ms) => {
      const [v, o] = points(ms);
      if (v == null && o == null) return rest();
      const run = v != null && day.runs.filter((r) => r.at <= ms).pop();
      const goals = targets.filter(([a, b]) => a <= ms && ms <= b).map((g) => degrees(g[2]));
      const more = [];
      if (v != null) more.push("Inside " + degrees(v) + (run ? ", " + kind.now[run.v].toLowerCase() : "") + (goals.length ? ", target " + [...new Set(goals)].join(" and ") : ""));
      if (o != null) more.push("Outside " + Math.round(o) + "°" + (ms > day.to ? " expected" : ""));
      cross.style.left = x(ms) + "px";
      cross.hidden = false;
      tip.show(x(ms), Math.max(58, (v != null ? yIn(v) : yOut(o)) - 6), win.clock(ms), more);
    };
    const point = (e) => {
      markRows(win, []);
      show(day.a + Math.max(0, Math.min(1, (e.clientX - plot.getBoundingClientRect().left) / width)) * (day.b - day.a));
    };
    plot.addEventListener("pointerdown", point);
    plot.addEventListener("pointermove", point);
    // A finger leaves its reading on the graph. A mouse takes it along.
    plot.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") rest(); });
    rest();
    return (ms) => (ms == null || ms < day.a ? rest() : show(ms));
  }

  // The rows of the list that belong to what is picked in the graph.
  function markRows(win, starts, scroll) {
    let first = null;
    for (const li of win.body.querySelectorAll(".hist-list li[data-at]")) {
      const on = starts.includes(Number(li.dataset.at));
      li.classList.toggle("is-picked", on);
      if (on) first ??= li;
    }
    if (scroll && first) first.parentNode.scrollTop = first.offsetTop - 76;
  }

  // ---------- both days in words ----------
  function listOf(win) {
    const { data: d } = win;
    const ul = el("ul", "hist-list");
    for (const day of [...win.days].reverse()) {
      ul.appendChild(el("li", "hist-list-day", day.name));
      const rows = rowsOf(win, day);
      if (!rows.length) {
        ul.appendChild(el("li", "hist-none", day.to <= day.from ? "The hub has nothing from this day" : day.b > d.nowMs ? "Nothing happened yet" : "Nothing happened"));
      }
      for (const r of rows) {
        const li = el("li");
        const what = el("span", "hist-what", r.text);
        if (r.more) what.appendChild(el("span", "", " " + r.more));
        li.append(el("span", "hist-time", win.clock(r.at)), el("i", "hist-dot" + (r.tone ? " is-" + r.tone : "")), what, el("span", "hist-for", r.time || ""));
        li.dataset.at = r.at;
        // A row shows its place in the graph.
        li.addEventListener("click", () => {
          const again = li.classList.contains("is-picked");
          win.pick(again ? null : r.at);
          markRows(win, again ? [] : [r.at]);
        });
        ul.appendChild(li);
      }
    }
    return ul;
  }

  function rowsOf(win, day) {
    const { kind, data: d } = win;
    const rows = [];
    for (const r of day.runs) {
      if (!kind.did[r.v] || r.started < day.a || r.started >= day.b) continue;
      const shown = kind.shown[r.v];
      rows.push({
        at: r.started,
        text: kind.did[r.v],
        tone: shown?.[1],
        more: whoText(r.text),
        time: shown ? duration(r.ended - r.started) + (r.ended >= d.nowMs ? " so far" : "") : "",
      });
    }
    for (const c of d.changes) {
      if (c.at >= day.a && c.at < day.b && CHANGE_TEXT[c.name]) rows.push({ at: c.at, text: CHANGE_TEXT[c.name](c.value) });
    }
    return rows.sort((m, n) => n.at - m.at);
  }

  let styled = false;
  function addStyles() {
    if (styled) return;
    styled = true;
    document.head.appendChild(el("style", "", "__HISTORY_CSS__"));
  }

  Object.assign(M, { showHistory, closeHistory });
})();
