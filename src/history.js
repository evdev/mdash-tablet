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
  // day and timed. other: for two states, the one it was in before. did: the words in the list.
  // total: the words for how often, for how long without a start that day, and for never.
  const door = {
    read: (v) => (v === "open" || v === "closed" ? v : null),
    shown: { open: ["Open", "on"] },
    other: { open: "closed", closed: "open" },
    did: { open: "Opened", closed: "Closed" },
    now: { open: "Open", closed: "Closed" },
    total: ["Opened", "Open", "Not opened"],
  };
  const KINDS = {
    contact: { ...door, list: () => M.mergedSensorList() },
    garage: { ...door, list: () => M.garageDoors },
    lock: {
      list: () => M.locks,
      read: (v) => (v.startsWith("unlocked") ? "unlocked" : v === "locked" ? "locked" : v === "unknown" ? "unknown" : "jammed"),
      shown: { unlocked: ["Unlocked", "on"], jammed: ["Jammed", "bad"], unknown: ["Unknown", "bad"] },
      other: { locked: "unlocked", unlocked: "locked" },
      did: { locked: "Locked", unlocked: "Unlocked", jammed: "Jammed", unknown: "Did not report its state" },
      now: { locked: "Locked", unlocked: "Unlocked", jammed: "Jammed", unknown: "Unknown" },
      total: ["Unlocked", "Unlocked", "Not unlocked"],
    },
    tstat: {
      list: () => M.thermostats,
      read: (v) => (v === "heating" || v === "cooling" || v === "fan only" ? v : "idle"),
      shown: { heating: ["Heating", "heat"], cooling: ["Cooling", "cool"], "fan only": ["Fan only", "fan"] },
      other: {},
      did: { heating: "Heating", cooling: "Cooling", "fan only": "Fan only" },
      now: { heating: "Heating", cooling: "Cooling", "fan only": "Fan only", idle: "Idle" },
    },
  };
  const times = (n) => (n === 1 ? "once" : n === 2 ? "twice" : n + " times");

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
    const others = [];
    for (const [at, name, value, text] of d.events) {
      if (name !== d.state) { others.push({ at, name, value }); continue; }
      const v = kind.read(String(value ?? "").toLowerCase());
      const last = runs[runs.length - 1];
      if (v == null || last?.v === v) continue;
      if (last) last.end = at;
      runs.push({ at, end: d.now, v, text });
    }
    const now = kind.read(String(d.current ?? "").toLowerCase());
    // Before the first change the hub remembers, it was in the other state, or as it is now.
    const before = runs.length ? kind.other[runs[0].v] : now;
    if (before) runs.unshift({ at: d.from, end: runs[0]?.at ?? d.now, v: before, carried: true });
    // Several steps to one temperature are one change.
    const changes = others.filter((o, i) => {
      if (!/Setpoint$/.test(o.name)) return true;
      const next = others.slice(i + 1).find((n) => n.name === o.name);
      return !next || next.at - o.at > SETTLE_MS;
    }).filter((o, i, list) => {
      const last = list.slice(0, i).reverse().find((n) => n.name === o.name);
      return !last || String(last.value) !== String(o.value);
    });
    return { ...d, runs, changes, now, nowMs: d.now };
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
    const head = el("div", "tstat-head");
    const titles = el("div", "hist-titles");
    const sub = el("div", "hist-sub", M.roomLabel(dev.r));
    titles.append(el("div", "tstat-title", dev.n || "Device"), sub);
    const close = el("button", "tstat-close", "×");
    close.type = "button";
    close.setAttribute("aria-label", "Close history");
    close.addEventListener("click", closeHistory);
    head.append(titles, close);
    const body = el("div", "hist-body");
    panel.append(head, body);
    root.appendChild(panel);
    // Only a press that starts outside closes it, not the end of the hold that opened it.
    let outside = false;
    root.addEventListener("pointerdown", (e) => { outside = e.target === root; });
    root.addEventListener("click", (e) => { if (outside && e.target === root) closeHistory(); });
    open = { root, kindName, kind, id, dev, sub, body, day: "today", back: document.activeElement };
    document.addEventListener("keydown", onKey, true);
    M.appendPopup(root);
    close.focus({ preventScroll: true });
    load(open);
  }

  function closeHistory() {
    if (!open) return;
    const { root, back } = open;
    open = null;
    document.removeEventListener("keydown", onKey, true);
    root.remove();
    if (back?.isConnected) back.focus?.({ preventScroll: true });
  }

  function onKey(e) {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    closeHistory();
  }

  async function load(win) {
    win.body.replaceChildren(el("div", "hist-note", "Reading the history…"));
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
    const { kind, data: d, body, sub } = win;
    const last = d.runs[d.runs.length - 1];
    const state = kind.now[d.now];
    const since = last && !last.carried && last.v === d.now && d.now !== "idle" ? " for " + duration(d.nowMs - last.at) : "";
    sub.textContent = [M.roomLabel(win.dev.r), state ? state + since : ""].filter(Boolean).join(" · ");

    const seg = el("div", "topbar-overflow-segment hist-days");
    seg.setAttribute("role", "radiogroup");
    seg.setAttribute("aria-label", "Day");
    for (const [day, label] of [["today", "Today"], ["yesterday", "Yesterday"]]) {
      const b = el("button", "topbar-overflow-seg", label);
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(win.day === day));
      b.addEventListener("click", () => { M.hapticTap(); win.day = day; paint(win); });
      seg.appendChild(b);
    }

    const a = win.day === "today" ? d.today : d.yesterday;
    const b = win.day === "today" ? d.tomorrow : d.today;
    const day = { a, b, from: Math.max(a, d.from), to: Math.min(b, d.nowMs) };
    day.runs = d.runs.map((r) => ({ ...r, at: Math.max(r.at, day.from), end: Math.min(r.end, day.to), started: r.carried ? 0 : r.at, ended: r.end }))
      .filter((r) => r.end > r.at || (r.started >= a && r.started < b));
    day.temps = tempsOf(d.temps, day);

    const parts = [seg];
    if (d.from >= b) {
      parts.push(el("div", "hist-note", "The hub no longer has this day."));
    } else {
      parts.push(el("div", "hist-total", totalText(win, day)), chart(win, day), list(win, day));
      if (d.from > a) parts.push(el("div", "hist-note", "This device reports so often that only the time from " + win.clock(d.from) + " was read."));
    }
    body.replaceChildren(...parts);
  }

  // The readings of one day. The last one before it holds until the first one in it.
  function tempsOf(temps, day) {
    const before = temps.filter((t) => t[0] < day.from).pop();
    const out = temps.filter((t) => t[0] >= day.from && t[0] < day.to);
    if (before) out.unshift([day.from, before[1]]);
    if (out.length) out.push([day.to, out[out.length - 1][1]]);
    return out;
  }

  const started = (day, v) => day.runs.filter((r) => r.v === v && r.started >= day.a && r.started < day.b).length;
  const spent = (day, v) => day.runs.reduce((sum, r) => sum + (r.v === v ? r.end - r.at : 0), 0);

  function totalText(win, day) {
    const { kind, kindName } = win;
    if (kindName !== "tstat") {
      const main = Object.keys(kind.shown)[0];
      const n = started(day, main);
      const time = spent(day, main);
      const [did, was, not] = kind.total;
      if (n) return did + " " + times(n) + ", " + duration(time) + " in all";
      return time ? was + " for " + duration(time) : not;
    }
    const out = [];
    for (const v of ["heating", "cooling"]) if (spent(day, v)) out.push(words(v) + " for " + duration(spent(day, v)));
    if (day.temps.length) {
      const t = day.temps.map((x) => x[1]);
      const low = degrees(Math.min(...t));
      const high = degrees(Math.max(...t));
      out.push(low === high ? "steady at " + low : low + " to " + high);
    }
    return words(out[0] || "") ? out.join(", ").replace(/^./, (c) => c.toUpperCase()) : "Did not heat or cool";
  }

  // ---------- the day as a picture ----------
  function chart(win, day) {
    const { kind } = win;
    const box = el("div", "hist-chart");
    box.setAttribute("aria-hidden", "true"); // the list says the same
    const at = (ms) => ((ms - day.a) / (day.b - day.a)) * 100;
    const key = el("div", "hist-key");
    const seen = Object.entries(kind.shown).filter(([v]) => day.runs.some((r) => r.v === v));
    for (const [, [label, tone]] of seen) {
      const k = el("span", "", label);
      k.prepend(el("i", "hist-dot is-" + tone));
      key.appendChild(k);
    }
    const plot = el("div", "hist-plot");
    if (day.temps.length) plot.appendChild(line(day, at));
    const strip = el("div", "hist-strip");
    const past = el("div", "hist-past");
    past.style.left = at(day.from) + "%";
    past.style.width = at(day.to) - at(day.from) + "%";
    strip.appendChild(past);
    for (const r of day.runs) {
      if (!kind.shown[r.v]) continue;
      const s = el("div", "hist-run is-" + kind.shown[r.v][1]);
      s.style.left = at(r.at) + "%";
      s.style.width = at(r.end) - at(r.at) + "%";
      strip.appendChild(s);
    }
    const cross = el("div", "hist-cross");
    cross.hidden = true;
    plot.append(strip, cross);
    const axis = el("div", "hist-axis");
    for (let h = 0; h <= 24; h += 6) {
      const mark = el("span", "", h === 12 && !browserHour24() ? "Noon" : win.clock(day.a + (h * (day.b - day.a)) / 24).replace(":00 ", " "));
      mark.style.left = (h / 24) * 100 + "%";
      axis.appendChild(mark);
    }
    box.append(key, plot, axis);

    // Drag or hover to read one moment. The words take the place of the key.
    const read = el("div", "hist-read");
    read.hidden = true;
    key.before(read);
    const show = (e) => {
      const r = plot.getBoundingClientRect();
      const ms = day.a + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (day.b - day.a);
      if (ms < day.from || ms > day.to) return hide();
      const temp = day.temps.filter((t) => t[0] <= ms).pop();
      const run = day.runs.filter((x) => x.at <= ms).pop();
      read.replaceChildren(el("b", "", [temp ? degrees(temp[1]) : "", run ? kind.now[run.v] : ""].filter(Boolean).join(" · ") || "Not known"), " at " + win.clock(ms));
      cross.style.left = at(ms) + "%";
      cross.hidden = read.hidden = false;
      key.hidden = true;
    };
    const hide = () => { cross.hidden = read.hidden = true; key.hidden = false; };
    plot.addEventListener("pointerdown", show);
    plot.addEventListener("pointermove", show);
    for (const type of ["pointerleave", "pointercancel"]) plot.addEventListener(type, hide);
    return box;
  }

  function line(day, at) {
    const wrap = el("div", "hist-temps");
    const t = day.temps.map((x) => x[1]);
    let low = Math.floor(Math.min(...t));
    let high = Math.ceil(Math.max(...t));
    while (high - low < 4) { high++; if (high - low < 4) low--; }
    const y = (v) => 100 - ((v - low) / (high - low)) * 100;
    for (const v of [low, high]) {
      const g = el("div", "hist-grid");
      g.style.top = y(v) + "%";
      g.appendChild(el("span", "", degrees(v)));
      wrap.appendChild(g);
    }
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("preserveAspectRatio", "none");
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", day.temps.map(([ms, v], i) => (i ? "L" : "M") + at(ms).toFixed(2) + " " + y(v).toFixed(2)).join(""));
    svg.appendChild(path);
    wrap.appendChild(svg);
    return wrap;
  }

  // ---------- the day in words ----------
  function list(win, day) {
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
      if (c.at < day.a || c.at >= day.b || !CHANGE_TEXT[c.name]) continue;
      rows.push({ at: c.at, text: CHANGE_TEXT[c.name](c.value) });
    }
    rows.sort((x, y) => y.at - x.at);
    if (!rows.length) return el("div", "hist-note", win.day === "today" ? "Nothing happened yet today." : "Nothing happened yesterday.");
    const ul = el("ul", "hist-list");
    for (const r of rows) {
      const li = el("li");
      const what = el("span", "hist-what", r.text);
      if (r.more) what.appendChild(el("span", "hist-more", " " + r.more));
      li.append(el("span", "hist-time", win.clock(r.at)), el("i", "hist-dot" + (r.tone ? " is-" + r.tone : "")), what, el("span", "hist-for", r.time || ""));
      ul.appendChild(li);
    }
    return ul;
  }

  let styled = false;
  function addStyles() {
    if (styled) return;
    styled = true;
    document.head.appendChild(el("style", "", "__HISTORY_CSS__"));
  }

  Object.assign(M, { showHistory, closeHistory });
})();
