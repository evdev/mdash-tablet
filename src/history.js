// What a door, lock or thermostat did today and yesterday. Not part of the page: tablet.js reads
// this file at the first tap that opens a history, and historyGet() in the app reads the hub's
// own event log for that one device. Nothing here runs while the window is closed.
(() => {
  "use strict";
  const M = globalThis.__MLD;
  if (!M?.getJson) return;
  const MINUTE = 60000;
  const HOUR = 60 * MINUTE;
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
  const BAR_PX = 10; // the narrowest bar, so that a door open for a minute can still be seen and tapped
  const NEAR_PX = 24; // how far from a bar a tap still counts
  const TALL_PX = 124; // a plot of doors and locks, and the same on a low screen
  const LOW_PX = 84;
  const GUTTER_PX = 38; // beside a temperature plot, for its degrees

  // Today ends at the next mark after now, so the day so far has the width.
  function axisOf(win, day) {
    const hours = win.day === "today" ? Math.min((day.b - day.a) / HOUR, Math.max(6, Math.ceil((day.to - day.a) / HOUR / 3) * 3)) : (day.b - day.a) / HOUR;
    return { hours, step: hours <= 8 ? 1 : hours <= 12 ? 2 : 3 };
  }

  function chart(win, day) {
    const box = el("div", "hist-chart");
    box.setAttribute("aria-hidden", "true"); // the list says the same
    const { hours, step } = axisOf(win, day);
    const warm = day.temps.length > 0;
    const width = Math.max(200, win.body.clientWidth - (warm ? GUTTER_PX : 0));
    const x = (ms) => ((ms - day.a) / (hours * HOUR)) * width;
    const key = el("div", "hist-key");
    const read = el("div", "hist-read");
    read.hidden = true;
    const plot = el("div", "hist-plot" + (warm ? " is-warm" : ""));
    plot.style.width = width + "px";
    if (window.innerHeight <= 620) plot.classList.add("is-low");
    if (!warm) plot.style.height = (window.innerHeight <= 620 ? LOW_PX : TALL_PX) + "px";
    const axis = el("div", "hist-axis");
    axis.style.width = width + "px";
    for (let h = 0; h <= hours; h += step) {
      const left = x(day.a + h * HOUR) + "px";
      const mark = el("i", "hist-hour");
      mark.style.left = left;
      plot.appendChild(mark);
      const text = win.clock(day.a + h * HOUR);
      const label = el("span", "", text === "12:00 PM" ? "Noon" : text.replace(":00 ", " "));
      label.style.left = left;
      if (h && h + step > hours) label.className = "is-last";
      axis.appendChild(label);
    }
    // What the graph says about one moment or bar, in place of the key.
    const say = (strong, more) => {
      read.replaceChildren(el("b", "", strong), el("span", "", more));
      read.hidden = false;
      key.hidden = true;
    };
    const quiet = () => { read.hidden = true; key.hidden = false; };
    win.pick = (warm ? temperatures : bars)(win, day, { plot, key, x, width, say, quiet });
    box.append(key, read, plot, axis);
    return box;
  }

  const place = (node, left, width) => { node.style.left = left + "px"; node.style.width = width + "px"; return node; };
  function addKey(key, cls, text) {
    const k = el("span", "", text);
    k.prepend(el("i", cls));
    key.appendChild(k);
  }

  // Doors and locks: a line for the day that rises to a bar whenever it was open or unlocked.
  function bars(win, day, { plot, key, x, width, say, quiet }) {
    const { kind } = win;
    const list = [];
    for (const r of day.runs) {
      const shown = kind.shown[r.v];
      if (!shown) continue;
      const real = [x(r.at), x(r.end)];
      const small = real[1] - real[0] < BAR_PX;
      const mid = Math.max(BAR_PX / 2, Math.min(width - BAR_PX / 2, (real[0] + real[1]) / 2));
      const [left, right] = small ? [mid - BAR_PX / 2, mid + BAR_PX / 2] : real;
      const last = list[list.length - 1];
      // Too close to draw apart: one bar for all of them, and a tap says how many.
      if (last && left < last.right + 2 && (small || last.small)) {
        last.right = Math.max(last.right, right);
        last.runs.push(r);
        if (shown[1] === "bad") last.tone = "bad";
      } else list.push({ left, right, small, tone: shown[1], runs: [r] });
    }
    for (const [v, [label, tone]] of Object.entries(kind.shown)) if (day.runs.some((r) => r.v === v)) addKey(key, "hist-dot is-" + tone, label);
    addKey(key, "hist-dot", Object.entries(kind.now).find(([v]) => !kind.shown[v])[1]);

    plot.appendChild(place(el("div", "hist-track"), x(day.from), x(day.to) - x(day.from)));
    const total = (b) => b.runs.reduce((sum, r) => sum + r.end - r.at, 0);
    for (const b of list) plot.appendChild(b.el = place(el("div", "hist-bar is-" + b.tone), b.left, b.right - b.left));
    // A taller bar was open for longer. The root keeps a minute visible beside a whole night.
    const room = (plot.classList.contains("is-low") ? LOW_PX : TALL_PX) - 22; // the time goes above the bar
    const most = Math.max(...list.map(total), MINUTE);
    for (const b of list) b.el.style.height = (b.height = Math.max(14, Math.sqrt(total(b) / most) * room)) + "px";
    // Its time is written above it, the longest first, where there is room.
    const taken = [];
    for (const b of [...list].sort((m, n) => total(n) - total(m))) {
      const text = duration(total(b)).replace("under a minute", "<1 min");
      const half = text.length * 3.6 + 3;
      const mid = Math.max(half, Math.min(width - half, (b.left + b.right) / 2));
      const [low, high] = [b.height + 2, b.height + 20];
      if (taken.some((t) => Math.abs(t.mid - mid) < t.half + half && low < t.high && high > t.low)) continue;
      if (list.some((o) => o !== b && o.right > mid - half && o.left < mid + half && o.height > low)) continue;
      taken.push({ mid, half, low, high });
      const label = el("span", "hist-long", text);
      label.style.left = mid + "px";
      label.style.bottom = low + "px";
      plot.appendChild(label);
    }

    const pick = (b, fromList) => {
      for (const o of list) o.el.classList.toggle("is-picked", o === b);
      plot.classList.toggle("has-pick", !!b);
      markRows(win, b ? b.runs.map((r) => r.started) : [], !fromList);
      if (!b) return quiet();
      const [first, last] = [b.runs[0], b.runs[b.runs.length - 1]];
      const start = first.started >= day.a ? win.clock(first.started) : "Before " + win.clock(day.a);
      const end = last.ended >= win.data.nowMs ? "now" : last.ended > day.b ? "after midnight" : win.clock(last.ended);
      const who = b.runs.length === 1 ? whoText(first.text) : "";
      say(start + " – " + end, (b.runs.length > 1 ? b.runs.length + " times, " : "") + duration(total(b)) + (who ? ", " + who : ""));
    };
    plot.addEventListener("click", (e) => {
      const at = e.clientX - plot.getBoundingClientRect().left;
      const far = (b) => Math.max(b.left - at, at - b.right, 0);
      const near = [...list].sort((m, n) => far(m) - far(n))[0];
      pick(near && far(near) <= NEAR_PX && !near.el.classList.contains("is-picked") ? near : null);
    });
    return (ms) => pick(list.find((b) => b.runs.some((r) => r.started === ms || r.ended === ms)), true);
  }

  // The target that held at each time of the day, as [from, to, degrees].
  function targetsOf(win, day, name, now) {
    const list = win.data.changes.filter((c) => c.name === name && !isNaN(parseFloat(c.value)));
    const steps = list.map((c, i) => [c.at, list[i + 1]?.at ?? win.data.nowMs, Number(c.value)]);
    if (!steps.length && now != null && !isNaN(Number(now))) steps.push([day.from, day.to, Number(now)]);
    return steps.map(([a, b, v]) => [Math.max(a, day.from), Math.min(b, day.to), v]).filter(([a, b]) => b > a);
  }

  // Thermostats: the temperature, its target, and behind them when it heated or cooled.
  function temperatures(win, day, { plot, key, x, width, say, quiet }) {
    const { kind, dev } = win;
    const height = window.innerHeight <= 620 ? 110 : 150;
    plot.style.height = height + "px";
    const ran = (v) => day.runs.some((r) => r.v === v);
    const mode = String(dev.tm || "").toLowerCase();
    const targets = [
      ...(ran("heating") || (!ran("cooling") && mode === "heat") ? targetsOf(win, day, "heatingSetpoint", dev.hsp) : []),
      ...(ran("cooling") || (!ran("heating") && mode === "cool") ? targetsOf(win, day, "coolingSetpoint", dev.csp) : []),
    ];
    const all = [...day.temps.map((t) => t[1]), ...targets.map((t) => t[2])];
    const span = Math.max(3, Math.max(...all) - Math.min(...all));
    const step = [1, 2, 5, 10, 20].find((n) => span / n <= 4) || 50;
    const low = Math.floor(Math.min(...all) / step) * step;
    const high = Math.max(low + 2 * step, Math.ceil(Math.max(...all) / step) * step);
    const y = (v) => 8 + (1 - (v - low) / (high - low)) * (height - 26);
    for (let v = low; v <= high; v += step) {
      const g = el("div", "hist-grid");
      g.style.top = y(v) + "px";
      g.appendChild(el("span", "", degrees(v)));
      plot.appendChild(g);
    }
    for (const r of day.runs) {
      const shown = kind.shown[r.v];
      if (shown) plot.appendChild(place(el("div", "hist-run is-" + shown[1]), x(r.at), Math.max(3, x(r.end) - x(r.at))));
    }
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", "0 0 " + width + " " + height);
    const draw = (cls, d) => {
      const path = document.createElementNS(SVG, "path");
      path.setAttribute("class", cls);
      path.setAttribute("d", d);
      svg.appendChild(path);
    };
    const at = (ms, v) => x(ms).toFixed(1) + " " + y(v).toFixed(1);
    if (targets.length) draw("hist-target", targets.map(([a, b, v]) => "M" + at(a, v) + "L" + at(b, v)).join(""));
    draw("hist-line", day.temps.map(([ms, v], i) => (i ? "L" : "M") + at(ms, v)).join(""));
    plot.appendChild(svg);
    const cross = el("div", "hist-cross");
    const dot = el("i", "hist-point");
    plot.append(cross, dot);

    addKey(key, "hist-stroke", "Temperature");
    if (targets.length) addKey(key, "hist-stroke is-dashed", "Target");
    for (const [v, [label, tone]] of Object.entries(kind.shown)) if (ran(v)) addKey(key, "hist-dot is-" + tone, label);

    const rest = () => {
      const [ms, v] = day.temps[day.temps.length - 1];
      cross.hidden = true;
      dot.style.left = x(ms) + "px";
      dot.style.top = y(v) + "px";
      quiet();
    };
    const show = (ms) => {
      if (ms < day.from || ms > day.to) return rest();
      const temp = day.temps.filter((t) => t[0] <= ms).pop() || day.temps[0];
      const next = day.temps.find((t) => t[0] > ms);
      const run = day.runs.filter((r) => r.at <= ms).pop();
      const goals = targets.filter(([a, b]) => a <= ms && ms <= b).map((t) => degrees(t[2]));
      // The dot rides on the line, which is drawn straight between two readings.
      const v = next && ms > temp[0] ? temp[1] + ((next[1] - temp[1]) * (ms - temp[0])) / (next[0] - temp[0]) : temp[1];
      cross.style.left = dot.style.left = x(ms) + "px";
      dot.style.top = y(v) + "px";
      cross.hidden = false;
      say(degrees(temp[1]), [run ? kind.now[run.v] : "", goals.length ? "target " + [...new Set(goals)].join(" and ") : "", win.clock(ms)].filter(Boolean).join(" · "));
    };
    const point = (e) => { markRows(win, []); show(day.a + ((e.clientX - plot.getBoundingClientRect().left) / width) * (hoursOf(win, day) * HOUR)); };
    plot.addEventListener("pointerdown", point);
    plot.addEventListener("pointermove", point);
    // A finger leaves its reading on the graph. A mouse takes it along.
    plot.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") rest(); });
    rest();
    return (ms) => (ms == null ? rest() : show(ms));
  }
  const hoursOf = (win, day) => axisOf(win, day).hours;

  // The rows of the list that belong to what is picked in the graph.
  function markRows(win, starts, scroll) {
    let first = null;
    for (const li of win.body.querySelectorAll(".hist-list li")) {
      const on = starts.includes(Number(li.dataset.at));
      li.classList.toggle("is-picked", on);
      if (on) first ??= li;
    }
    if (scroll && first) first.parentNode.scrollTop = first.offsetTop - first.parentNode.offsetTop - 44;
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
      li.dataset.at = r.at;
      // A row shows its place in the graph.
      li.addEventListener("click", () => {
        const again = li.classList.contains("is-picked");
        markRows(win, again ? [] : [r.at]);
        win.pick(again ? null : r.at);
        if (!again) li.classList.add("is-picked");
      });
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
