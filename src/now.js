// Just for now: hold a control, slide right for longer, let go, and the device goes back by itself.
// The hub keeps the list and runs the endings (jfnPost and the rest of "Just for now" in the app),
// so a tablet that sleeps or is unplugged changes nothing. This file draws what the hub says and
// asks it for changes. tablet.js reads it once the dashboard has been drawn. With nothing
// temporary it has no timer and watches nothing but the start of a press.
(() => {
  "use strict";
  const M = globalThis.__MLD;
  if (!M?.postJsonSilent) return;
  const MIN = 60000;
  const DAY = 1440 * MIN;
  const HOLD_MS = 380;
  const SLIDE_PX = 30; // the widest step from one time to the next under the finger
  const CANCEL_PX = 110;
  const TIP_KEY = "mdt_now_tip";
  const DESK = document.querySelector(".desk");
  const STAGE = document.getElementById("stage");

  const style = document.createElement("style");
  style.textContent = "__NOW_CSS__";
  document.head.appendChild(style);

  const h = (tag, cls, ...kids) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (tag === "button") el.type = "button";
    for (const k of kids) if (k != null) el.append(k);
    return el;
  };
  const button = (cls, text, onclick) => { const b = h("button", cls, text); b.onclick = onclick; return b; };
  const icon = (d) => { const s = h("span", "jfn-ico"); s.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`; return s; };
  const GLASS = '<path d="M7 3h10M7 21h10M8 3v3.5c0 2.5 4 3.8 4 5.5s-4 3-4 5.5V21M16 3v3.5c0 2.5-4 3.8-4 5.5s4 3 4 5.5V21"/>';
  const CHEVRON = '<path d="m6 15 6-6 6 6"/>';
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  // ---------- what the hub said ----------
  let state = { bed: "22:30", morning: "07:00", doors: [], closes: [], items: [] };
  let skew = 0; // the hub's clock minus this one
  const now = () => Date.now() + skew;
  const bridge = () => globalThis.__MLD.holidayBridge?.() || {};
  const find = (kind, id) => state.items.find((x) => x.kind === kind && x.id === id);

  function clock(t, hourOnly) {
    const { use24, tz } = bridge();
    const o = { hour: use24 ? "2-digit" : "numeric", hourCycle: use24 ? "h23" : "h12" };
    if (!hourOnly || use24) o.minute = "2-digit";
    if (tz) o.timeZone = tz;
    return new Date(t).toLocaleTimeString("en-US", o);
  }
  const minutes = (hm) => { const [a, b] = hm.split(":").map(Number); return a * 60 + b; };
  // The minute of the day on the hub's own clock.
  function dayMinute(t) {
    const { tz } = bridge();
    const o = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
    if (tz) o.timeZone = tz;
    return minutes(new Date(t).toLocaleTimeString("en-US", o));
  }
  function nextAt(hm) {
    const from = Math.floor(now() / MIN) * MIN;
    const wait = (minutes(hm) - dayMinute(from) + 1440) % 1440 || 1440;
    const at = from + wait * MIN;
    // The clocks change in between: move by what is off.
    const off = (minutes(hm) - dayMinute(at) + 1440 + 720) % 1440 - 720;
    return at + off * MIN;
  }
  const clockOf = (hm) => {
    const [a, b] = hm.split(":").map(Number);
    if (bridge().use24) return hm;
    return (a % 12 || 12) + ":" + String(b).padStart(2, "0") + (a < 12 ? " AM" : " PM");
  };
  function span(ms) {
    if (ms < MIN) return Math.max(0, Math.ceil(ms / 1000)) + " s";
    const m = Math.ceil(ms / MIN - 0.02);
    if (m < 60) return m + " min";
    return Math.floor(m / 60) + " h" + (m % 60 ? " " + (m % 60) + " min" : "");
  }

  // ---------- devices ----------
  const LISTS = {
    light: () => M.devices, outlet: () => M.outlets, fan: () => M.ceilingFans, shade: () => M.windowShades,
    tstat: () => M.thermostats, lock: () => M.locks, garage: () => M.garageDoors,
  };
  const TARGETS = { light: "lights", outlet: "outlets", fan: "fans", shade: "blinds", tstat: "thermostats", lock: "locks" };
  const secure = (kind) => kind === "lock" || kind === "garage";
  const roomLights = (rid) => M.devices.filter((d) => normalizeRoomId(d.r) === rid);
  function device(kind, id) {
    if (kind === "room") return { i: id, n: (id === -1 ? "Unassigned" : M.roomMap.get(id) || "Room") + " lights" };
    return LISTS[kind]().find((d) => d.i === id);
  }
  const nameOf = (it) => device(it.kind, it.id)?.n || "A device";
  const setpoint = (t) => ({ heat: "hsp", cool: "csp" })[t.tm];
  const isOpen = (s) => s.st !== "closed" && s.st !== "closing";

  const wasLight = (b) => (!b.s ? "off" : b.l != null ? "back to " + b.l + "%" : "back on");
  const wasFan = (b) => (!b.s ? "off" : b.sp && b.sp !== "on" ? "back to " + b.sp : "back on");
  function wasShade(b) {
    if (b.pos == null) return b.st === "closed" ? "closed" : "open again";
    return b.pos <= 0 ? "closed" : b.pos >= 100 ? "open again" : "back to " + b.pos + "%";
  }
  const lights = (n) => (n === "was" ? "back to how it was" : "all " + n);

  // What a schedule does to this device, in words, or null.
  function effect(action, kind, id) {
    if (action?.target !== TARGETS[kind]) return null;
    if (kind === "tstat") {
      if (!(action.devices || []).some((x) => Number(x) === id)) return null;
      const t = action.heat ?? action.cool;
      return t != null ? t + "°" : "to its schedule";
    }
    const own = (Array.isArray(action.states) ? action.states : []).find((x) => Number(x.id) === id);
    if (!own) return null;
    if (kind === "lock") return own.locked === false ? "unlocks" : "locks";
    if (kind === "shade") return own.open !== true ? "closed" : own.position != null && own.position < 100 ? "open at " + own.position + "%" : "open";
    if (own.on !== true) return "off";
    const how = kind === "fan" ? own.speed : own.level != null ? own.level + "%" : null;
    return how ? "on at " + how : "on";
  }

  // What holding a control can mean: set is what the hub is asked for.
  function choices(kind, d, dir) {
    if (kind === "room") {
      const all = roomLights(d.i);
      const on = all.filter((l) => l.s).length;
      const onFor = { set: "on", tab: "On", then: lights(!on || on === all.length ? "off" : "was") };
      const offFor = { set: "off", tab: "Off", then: lights(on ? "was" : "on") };
      return !all.length ? [] : dir === "off" ? [offFor, onFor] : [onFor, offFor];
    }
    if (kind === "light" || kind === "outlet" || kind === "fan") {
      const on = { set: "on", tab: "On", then: "off" };
      const off = { set: "off", tab: "Off", then: kind === "fan" ? wasFan({ s: 1, sp: d.sp }) : wasLight({ s: 1, l: d.d ? d.l : null }) };
      return d.s ? [on, off] : [on];
    }
    if (kind === "shade") {
      const was = wasShade(d.hasPos ? { pos: d.pos } : { st: isOpen(d) ? "open" : "closed" });
      const open = { set: "open", tab: "Open", then: d.st === "open" ? "closed" : was };
      const shut = { set: "closed", tab: "Closed", then: was };
      return !isOpen(d) ? [open] : dir === "close" ? [shut, open] : [open, shut];
    }
    if (kind === "lock") return [{ set: "open", then: "locks", go: d.lk ? "Unlock" : "Start" }];
    if (kind === "garage") return [{ set: "open", then: garageThen(d.i), go: isOpen(d) ? "Start" : "Open" }];
    const key = setpoint(d);
    if (!key || d[key] == null) return [];
    return [{ set: "temp", temp: Number(d[key]) + (dir === "down" ? -2 : 2), then: "back to " + d[key] + "°" }];
  }
  const garageThen = (id) => (state.closes.includes(id) ? "closes" : "reminds you to close it");

  // The same words for something the hub already keeps.
  function wordsOf(it) {
    const d = device(it.kind, it.id) || {};
    const on = it.set === "on";
    const w = { set: it.set, temp: it.temp, keep: "Keep it " + (it.set === "closed" ? "closed" : it.set) };
    if (it.kind === "room") return { ...w, what: cap(it.set), then: lights(it.then || "was"), now: "Put it back now" };
    if (it.kind === "light" || it.kind === "outlet") Object.assign(w, { what: on && d.d && d.s ? "On " + d.l + "%" : cap(it.set), then: wasLight(it.back || {}), now: on ? "Turn off now" : "Turn on now" });
    else if (it.kind === "fan") Object.assign(w, { what: on && d.s && d.sp ? cap(String(d.sp)) : cap(it.set), then: wasFan(it.back || {}), now: on ? "Turn off now" : "Turn on now" });
    else if (it.kind === "shade") Object.assign(w, { what: it.set === "open" ? "Open" : "Closed", then: wasShade(it.back || {}), now: "Put it back now" });
    else if (it.kind === "tstat") Object.assign(w, { what: it.temp + "°", then: "back to " + it.back?.v + "°", now: "Back to " + it.back?.v + "°", keep: "Keep this" });
    else return { ...w, what: it.kind === "lock" ? "Unlocked" : "Open", then: it.kind === "lock" ? "locks" : garageThen(it.id), now: it.kind === "lock" ? "Lock now" : "Close now", keep: null };
    const as = it.as && effect(it.as, it.kind, it.id);
    if (as) Object.assign(w, { then: as, now: "Put it back now" });
    return w;
  }

  // Somebody changed it since: then the hub has let go of it, or is about to.
  function changed(it) {
    const d = device(it.kind, it.id);
    if (!d || it.kind === "room") return !d;
    if (it.kind === "lock") return !!d.lk;
    if (it.kind === "garage") return d.st === "closed";
    if (it.kind === "shade") return isOpen(d) !== (it.set === "open");
    if (it.kind === "tstat") return Number(d[setpoint(d)]) !== Number(it.temp);
    return !!d.s !== (it.set === "on");
  }

  // ---------- schedules ----------
  function upcoming() {
    if (M.schedulerEnabled === false) return [];
    const t = now();
    return (bridge().schedules || []).filter((s) => s.enabled && s.nextFire > t && M.schedModeRestrictionState(s) !== "blocked").sort((a, b) => a.nextFire - b.nextFire);
  }
  // A schedule that another app runs has no skipAt, and cannot be skipped from here.
  const canSkip = (s) => "skipAt" in s;
  const isSkipped = (s) => !!s.skipAt && s.skipAt === s.nextFire;
  function touches(s, kind, id) {
    if (kind !== "room") { const then = effect(s.action, kind, id); return then && { then }; }
    const it = find("room", id);
    const own = it?.lights ? it.lights.map((l) => device("light", l)).filter(Boolean) : roomLights(id);
    const hit = own.filter((l) => effect(s.action, "light", l.i));
    return hit.length ? { names: hit.length === 1 ? hit[0].n : hit.length + " of these lights" } : null;
  }
  const clash = (kind, id, end) => upcoming().find((s) => s.nextFire < end && touches(s, kind, id));
  async function setSkip(s, skip) {
    M.hapticTap();
    if (await M.skipSchedule(s, skip)) draw();
  }
  // The last word at the end: a schedule that is skipped meanwhile, or what it was before.
  function thenOf(it, end) {
    const s = it.kind === "room" ? null : clash(it.kind, it.id, end);
    return s && isSkipped(s) ? touches(s, it.kind, it.id).then : wordsOf(it).then;
  }

  // ---------- asking the hub ----------
  let sending = 0;
  const ERRORS = { "pin not configured": "Set unlock PIN in Hubitat app settings", "auth required": "Sign in to the dashboard first", "Request failed": "The hub did not answer" };
  async function send(body, quiet) {
    sending++;
    const r = await M.postJsonSilent("now", body);
    sending--;
    if (r.ok && r.data?.jfn) {
      take(r.data.jfn);
      setTimeout(M.refresh, 300);
      return r;
    }
    if (r.status === 403) M.flash("Wrong PIN. Try again.", true, true);
    else if (!quiet || r.error) M.flash(ERRORS[r.error] || (r.error ? cap(r.error) : "The hub did not answer"), true);
    M.refresh();
    return r;
  }
  // Runs a request that may need the PIN. before shows the change until the hub has answered.
  function ask(body, pinTitle, before) {
    if (pinTitle && M.unlockPinRequired) {
      const pad = M.openPinPad({
        title: pinTitle,
        onCancel: draw,
        onSubmit: async (pin) => {
          const r = await send({ ...body, pin });
          if (r.status === 403) pad.shake(); else pad.close();
        },
      });
      return;
    }
    const undo = before?.();
    void send(body).then((r) => { if (!r.ok) { undo?.(); draw(); } });
  }

  // Shows the device as it will be, the way a tap does.
  function expect(kind, d, o) {
    const all = kind === "room" ? roomLights(d.i).filter((l) => !!l.s !== (o.set === "on")) : [d];
    if (kind === "room") {
      for (const l of all) M.applySwitchCmdOptimistic(l, o.set);
      M.updateStates();
    } else if (kind === "light" || kind === "outlet") {
      if (!!d.s === (o.set === "on")) return null;
      M.applySwitchCmdOptimistic(d, o.set);
      M.updateStates();
    } else if (kind === "fan") {
      if (!!d.s === (o.set === "on")) return null;
      M.setFanOptimistic(d.i, { s: o.set === "on" });
      M.updateFanTile(d);
    } else if (kind === "shade") {
      if (o.set === "open" ? d.st === "open" : d.st === "closed") return null;
      M.setShadeOptimistic(d.i, { st: o.set === "open" ? "opening" : "closing" });
    } else if (kind === "lock") {
      if (!d.lk) return null;
      M.setLockOptimistic(d.i, 0, "unlocking");
    } else if (kind === "garage") {
      if (isOpen(d)) return null;
      M.setGarageOptimistic(d.i, { st: "opening" });
    } else M.setSetpointOptimistic(d.i, { [setpoint(d)]: o.temp });
    const view = { shade: "blinds", lock: "locks", garage: "locks", fan: "fans", tstat: "thermostats" }[kind];
    M.refreshViews(view);
    return () => { for (const x of all) M.abandonOptimistic(x.i); M.updateStates(); M.refreshViews(view); };
  }

  const timeBody = (stop) => (stop.entry ? { entry: true } : stop.until ? { until: stop.until } : { ms: Math.max(MIN / 2, Math.round(endOf(stop) - now())) });
  const pinTitle = (kind, id, more) => (secure(kind) ? "Enter PIN to " + (more ? "add time for " : kind === "lock" ? "unlock " : "open ") + device(kind, id).n : null);

  function start(kind, id, o, stop) {
    const d = device(kind, id);
    const end = endOf(stop);
    ask({ do: "start", kind, id, set: o.set, temp: o.temp, ...timeBody(stop) }, pinTitle(kind, id), () => {
      const it = { key: "new", kind, id, set: o.set, temp: o.temp, start: now(), end, until: stop.until, entry: stop.entry, words: o.then };
      state.items = state.items.filter((x) => x.kind !== kind || x.id !== id).concat(it);
      const undo = expect(kind, d, o);
      draw();
      return () => { state.items = state.items.filter((x) => x !== it); undo?.(); };
    });
  }
  function change(it, stop, temp) {
    const end = endOf(stop);
    const more = it.phase || end > it.end + 1000;
    ask({ do: "change", key: it.key, temp, ...timeBody(stop) }, more ? pinTitle(it.kind, it.id, true) : null, () => {
      const was = { ...it };
      Object.assign(it, { start: now(), end, until: stop.until, entry: stop.entry, phase: "" });
      if (temp != null) it.temp = temp;
      draw();
      return () => Object.assign(it, was);
    });
  }
  const DONE = { lock: "locks now", garage: "is closing", room: "are " };
  function finish(it) {
    const then = thenOf(it, it.end);
    state.items = state.items.filter((x) => x !== it);
    draw();
    void send({ do: "end", key: it.key }).then((r) => {
      const waits = it.kind === "lock" && find("lock", it.id)?.phase === "door";
      if (r.ok) M.flash(nameOf(it) + " " + (waits ? "locks when the door closes" : it.kind === "room" ? "are " + then : DONE[it.kind] || (/^(off|on|back|open|closed)/.test(then) ? "is " : "goes to ") + then));
    });
  }
  function keep(it) {
    state.items = state.items.filter((x) => x !== it);
    draw();
    void send({ do: "keep", key: it.key }).then((r) => { if (r.ok) M.flash(nameOf(it) + (it.kind === "room" ? " stay this way" : " stays this way")); });
  }
  async function finishAll() {
    M.hapticTap();
    if ((await send({ do: "all" })).ok) M.flash("Everything goes back to how it was");
  }
  const addTime = (it, m) => { M.hapticTap(); change(it, { at: (it.phase || it.end < now() ? now() : it.end) + m * MIN }); };

  // ---------- how long: the panel ----------
  let panel = null;
  const endOf = (stop) => (stop.min != null ? now() + stop.min * MIN : stop.at);
  function stopsFor(kind, id) {
    const mins = secure(kind) ? [5, 10, 15, 20, 30, 45, 60] : [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240];
    const out = mins.map((m) => ({ min: m, text: span(m * MIN), tick: { 5: "5", 15: "15", 30: "30", 60: "1 h", 120: "2 h", 240: "4 h" }[m] || "" }));
    if (!secure(kind)) {
      for (const [until, text, tick] of [["bed", "Until bedtime", "Bed"], ["morning", "Until morning", "Morning"]]) {
        const at = nextAt(state[until]);
        if (at - now() > 20 * MIN) out.push({ at, text, tick, until });
      }
      out.sort((a, b) => endOf(a) - endOf(b));
      out.forEach((s, i) => { if (!s.until && [out[i - 1], out[i + 1]].some((x) => x?.until)) s.tick = ""; });
    }
    // The hub locks after ten minutes when nobody comes.
    if (kind === "lock" && state.doors.includes(id)) out.unshift({ min: 10, text: "One entry", tick: "1 entry", entry: true });
    return out;
  }
  const nearest = (stops, t) => stops.reduce((b, s, i) => (!s.entry && Math.abs(endOf(s) - t) < Math.abs(endOf(stops[b]) - t) ? i : b), stops[0].entry ? 1 : 0);

  function openPanel(kind, id, anchor, dir, before) {
    closePanel();
    const d = device(kind, id);
    if (!d) return null;
    const it = find(kind, id);
    if (it?.key === "new") return null;
    const opts = it ? [wordsOf(it)] : choices(kind, d, dir);
    if (!opts.length) { M.flash(kind === "tstat" ? "Choose Heat or Cool first" : "No lights here", true); return null; }
    if (bridge().schedules && !bridge().schedules.length) void M.ensureSchedulesLoaded().then(() => { if (panel === p) paint(); });
    const stops = stopsFor(kind, id);
    if (it && !it.entry && it.end > now() + 90000) { // keep the exact end it has now
      const near = stops.findIndex((s) => !s.entry && (it.until ? s.until === it.until : Math.abs(endOf(s) - it.end) < 3 * MIN));
      if (near >= 0) { stops[near].at = it.end; stops[near].min = null; } else {
        stops.push({ at: it.end, text: span(it.end - now()), tick: "", until: it.until });
        stops.sort((a, b) => (b.entry ? 1 : 0) - (a.entry ? 1 : 0) || endOf(a) - endOf(b));
      }
    }
    const p = { stops, o: opts[0], i: 0, r: anchor.getBoundingClientRect() };
    if (it) p.i = it.entry ? 0 : nearest(stops, it.end);
    else if (kind === "lock") p.i = stops[0].entry ? 0 : 2;
    else p.i = nearest(stops, now() + (kind === "garage" ? 15 : 30) * MIN);
    if (before) { // back from setting the times: the same choices as before
      if (before.temp != null) p.o.temp = before.temp; else p.o = opts[before.opt] || opts[0];
      p.i = Math.max(0, stops.findIndex((s) => s.until === before.until));
    }
    p.i0 = p.i;

    const el = h("div", "jfn-panel");
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", "How long for " + d.n);
    const head = h("div", "jfn-head", h("span", "jfn-name", d.n));
    if (opts.length > 1) {
      const seg = h("div", "jfn-seg");
      for (const o of opts) {
        seg.append(button(o === p.o ? "on" : "", o.tab + " for", (e) => {
          p.o = o;
          for (const x of seg.children) x.classList.toggle("on", x === e.currentTarget);
          paint();
        }));
      }
      head.append(seg);
    } else if (p.o.temp != null) {
      const val = h("b", "", p.o.temp + "°");
      const step = (n, text, label) => {
        const b = button("", text, () => { p.o.temp = Number(p.o.temp) + n; val.textContent = p.o.temp + "°"; M.hapticTap(8); paint(); });
        b.setAttribute("aria-label", label);
        return b;
      };
      head.append(h("div", "jfn-temp", step(-1, "−", "Cooler"), val, step(1, "+", "Warmer")));
    }
    if (secure(kind) || kind === "tstat") head.append(button("jfn-link", "History", () => { closePanel(); M.openHistory(kind, id); }));
    const big = h("div", "jfn-big");
    const subText = h("span");
    const subEdit = button("jfn-link", "", () => {
      const back = { until: stops[p.i].until, temp: p.o.temp, opt: opts.indexOf(p.o) };
      closePanel();
      openTimes(back.until, () => openPanel(kind, id, { getBoundingClientRect: () => p.r }, dir, back)?.settle());
    });
    const fill = h("i", "jfn-fill");
    const knob = h("i", "jfn-knob");
    const rail = h("div", "jfn-rail", fill);
    rail.tabIndex = 0;
    rail.setAttribute("role", "slider");
    rail.setAttribute("aria-label", "How long");
    rail.setAttribute("aria-valuemin", 0);
    rail.setAttribute("aria-valuemax", stops.length - 1);
    const at = (i) => (i / (stops.length - 1)) * 100 + "%";
    stops.forEach((s, i) => {
      const t = h("i", "jfn-tick");
      t.style.left = at(i);
      rail.append(t);
      if (s.tick) { const l = h("span", "jfn-lab", s.tick); l.style.left = at(i); rail.append(l); }
    });
    rail.append(knob);
    const note = h("div", "jfn-note");
    const hint = h("div", "jfn-hint");
    const go = button("jfn-go", "", () => p.commit());
    const foot = h("div", "jfn-foot");
    if (it) {
      foot.append(button("jfn-2nd", p.o.now, () => { closePanel(); M.hapticTap(); finish(it); }));
      if (p.o.keep) foot.append(button("jfn-2nd", p.o.keep, () => { closePanel(); M.hapticTap(); keep(it); }));
    }
    foot.append(go);
    el.append(head, big, h("div", "jfn-sub", subText, subEdit), rail, note, foot, hint);
    if (kind === "room") el.append(roomRow(id, d.n));
    const shade = h("div", "jfn-shade");
    shade.onclick = () => closePanel();
    document.body.append(shade, el);

    function paint() {
      const s = stops[p.i];
      const c = s.entry ? null : clash(kind, id, endOf(s));
      const then = c && kind !== "room" && isSkipped(c) ? touches(c, kind, id).then : p.o.then;
      big.textContent = p.kill ? "Cancel" : s.text;
      subText.textContent = p.kill ? "Let go to leave it as it is"
        : s.entry ? "Locks behind them. If nobody comes, at " + clock(endOf(s)) + "."
        : cap((s.until ? "" : "until ") + clock(endOf(s)) + ", then " + then);
      subEdit.hidden = p.kill || !s.until;
      subEdit.textContent = s.until === "bed" ? "Change bedtime" : "Change morning";
      fill.style.width = knob.style.left = at(p.i);
      rail.setAttribute("aria-valuenow", p.i);
      rail.setAttribute("aria-valuetext", s.text);
      go.textContent = it ? "Save" : p.o.go || (kind === "tstat" ? "Set " + p.o.temp + "°" : "Start");
      el.classList.toggle("kill", !!p.kill);
      const key = c ? c.id + isSkipped(c) : "";
      if (note.dataset.key === key) return;
      note.dataset.key = key;
      note.replaceChildren();
      if (c) {
        note.append(h("span", "", isSkipped(c) ? c.name + " is skipped this once" : c.name + " changes " + (touches(c, kind, id).names || "it") + " at " + clock(c.nextFire)));
        if (canSkip(c)) note.append(button("jfn-link", isSkipped(c) ? "Undo" : "Skip it once", () => setSkip(c, !isSkipped(c)).then(() => { if (panel === p) paint(); })));
      }
      place();
    }
    function place() {
      const { r } = p;
      const w = el.offsetWidth;
      const tall = el.offsetHeight;
      const top = 12;
      const x = Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2));
      p.above = r.top - tall - 16 >= top;
      el.style.left = x + "px";
      el.style.top = Math.max(top, p.above ? r.top - tall - 16 : Math.min(innerHeight - tall - 12, r.bottom + 16)) + "px";
      el.style.transformOrigin = `${r.left + r.width / 2 - x}px ${p.above ? "100%" : "0%"}`;
    }
    const setI = (i) => {
      i = Math.max(0, Math.min(stops.length - 1, i));
      if (i === p.i) return;
      p.i = i;
      M.hapticTap(8);
      paint();
    };
    const fromX = (e) => { const r = rail.getBoundingClientRect(); setI(Math.round(((e.clientX - r.left) / r.width) * (stops.length - 1))); };
    rail.onpointerdown = (e) => { rail.setPointerCapture(e.pointerId); fromX(e); rail.onpointermove = fromX; };
    rail.onpointerup = rail.onpointercancel = () => { rail.onpointermove = null; };
    rail.onkeydown = (e) => { const n = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (n) { e.preventDefault(); setI(p.i + n); } };
    Object.assign(p, {
      el, shade, setI, paint,
      commit() {
        closePanel();
        M.hapticTap([12, 40, 18]);
        if (it) change(it, stops[p.i], it.kind === "tstat" ? p.o.temp : undefined); else start(kind, id, p.o, stops[p.i]);
      },
      settle() { el.classList.remove("sliding"); shade.classList.add("on"); hint.textContent = ""; go.focus({ preventScroll: true }); place(); },
      slide() { el.classList.add("sliding"); place(); hint.textContent = "Slide for longer, let go to set. Pull " + (p.above ? "down" : "up") + " to cancel."; place(); },
    });
    panel = p;
    paint();
    place();
    requestAnimationFrame(() => el.classList.add("on"));
    return p;
  }
  // What sliding a room's buttons did before.
  function roomRow(id, name) {
    const save = button("jfn-link", "Save current state", async () => {
      closePanel();
      M.hapticTap();
      if (!await M.snapshotSaveApi("room", id)) return;
      M.snapshots[M.snapshotRoomKey(id)] = { ts: Date.now(), count: roomLights(id).length };
      M.flash(name + " saved");
    });
    const restore = button("jfn-link", "Restore saved state", async () => {
      closePanel();
      M.hapticTap();
      if (await M.snapshotRestoreApi("room", id)) M.flash("Restoring " + name + "…");
    });
    restore.disabled = !M.snapshots?.[M.snapshotRoomKey(id)];
    return h("div", "jfn-room", save, restore);
  }
  function fadeOut(el, shade) { shade.remove(); el.classList.remove("on"); setTimeout(() => el.remove(), 160); }
  function closePanel() {
    if (!panel) return;
    const { el, shade } = panel;
    panel = null;
    fadeOut(el, shade);
  }
  // Another window opens, or the screensaver starts.
  function closeNow() { release(); closePanel(); times?.close(true); }
  addEventListener("keydown", (e) => { if (e.key === "Escape") times ? times.close() : closePanel(); });

  // ---------- bedtime and morning ----------
  let times = null;
  let timesTimer = 0;
  const ABOUT = "What “Until bedtime” and “Until morning” mean, on every tablet in the house.";
  function saveTimes() {
    clearTimeout(timesTimer);
    timesTimer = 0;
    void send({ do: "times", bed: state.bed, morning: state.morning });
  }
  // A few presses of a step button are one request.
  function saveTimesSoon() { clearTimeout(timesTimer); timesTimer = setTimeout(saveTimes, 700); menuSub(); }
  function timeRow(key, name, focus) {
    const field = h("input");
    field.type = "time";
    field.required = true;
    field.setAttribute("aria-label", name);
    const set = (m) => {
      m = (m + 1440) % 1440;
      state[key] = String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
      field.value = state[key];
      saveTimesSoon();
    };
    const step = (n, text) => {
      const b = button("", text, () => { M.hapticTap(8); const m = minutes(state[key]); set(n < 0 ? Math.ceil(m / 15) * 15 - 15 : Math.floor(m / 15) * 15 + 15); });
      b.setAttribute("aria-label", name + " 15 minutes " + (n < 0 ? "earlier" : "later"));
      return b;
    };
    field.value = state[key];
    field.onchange = () => { if (field.value) set(minutes(field.value)); else field.value = state[key]; };
    return h("div", "jfn-time" + (focus === key ? " now" : ""), h("b", "", name), h("div", "jfn-temp", step(-1, "−"), field, step(1, "+")));
  }
  const timeRows = (focus) => [timeRow("bed", "Bedtime", focus), timeRow("morning", "Morning", focus)];
  function openTimes(focus, done) {
    times?.close(true);
    const ok = button("jfn-go", "Done", () => times?.close());
    const el = h("div", "jfn-panel jfn-times", h("div", "jfn-tt", "Bedtime and morning"), ...timeRows(focus), h("p", "jfn-about", ABOUT), h("div", "jfn-foot", ok));
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", "Bedtime and morning");
    const shade = h("div", "jfn-shade on");
    shade.onclick = ok.onclick;
    document.body.append(shade, el);
    requestAnimationFrame(() => el.classList.add("on"));
    times = {
      close(silent) {
        times = null;
        fadeOut(el, shade);
        if (timesTimer) saveTimes();
        draw();
        if (!silent) done?.();
      },
    };
    ok.focus({ preventScroll: true });
  }
  // The Menu has the same setting: a row, and a page of its own.
  const MENU_ROW = document.getElementById("menu-times");
  const MENU_ROWS = document.getElementById("menu-times-rows");
  function menuSub() { document.getElementById("menu-times-sub").textContent = clockOf(state.bed) + " and " + clockOf(state.morning); }
  function fillMenu() {
    MENU_ROW.hidden = false;
    menuSub();
    if (!timesTimer && !MENU_ROWS.contains(document.activeElement)) MENU_ROWS.replaceChildren(...timeRows());
  }
  document.getElementById("menu-times-note").textContent = ABOUT;

  // ---------- hold any switch ----------
  function targetOf(e) {
    const t = e.target;
    if (!t.closest?.("#stage, #house-drawer") || M.isCardEditActive() || document.querySelector(".reorder-mode, .rename-mode")) return null;
    if (t.closest(".tile-fav, input, .jfn-pill, .card-cover")) return null;
    const bulk = t.closest(".room-toggle .btn-off, .room-toggle .btn-on");
    if (bulk) {
      const box = bulk.closest("[data-room-id]");
      return box && { kind: "room", id: normalizeRoomId(box.dataset.roomId), el: bulk, dir: bulk.matches(".btn-off") ? "off" : "on" };
    }
    const card = t.closest(".tile, .fan-tile, .shade-tile, [data-history]");
    if (!card) return null;
    const small = card.classList.contains("fav-size-compact");
    const btn = t.closest("button");
    const [kind, key] = (card.dataset.history || "").split(":");
    if (kind === "lock" || kind === "garage") return (btn ? btn.matches(".quick-lock-btn") : small) && { kind, id: Number(key), el: btn || card };
    if (kind === "tstat") {
      const step = btn?.matches(".quick-fav-step");
      const sp = t.closest(".quick-fav-tstat-sp");
      return (step || sp || (small && !btn)) && { kind, id: Number(key), el: step ? btn : sp || card, dir: step && btn.textContent.trim() !== "+" ? "down" : "up" };
    }
    if (kind) return null;
    const id = Number(card.dataset.id);
    if (card.matches(".fan-tile")) return btn?.matches(".fan-power") && { kind: "fan", id, el: btn };
    if (card.matches(".shade-tile")) return btn?.matches(".shade-btn:not(.shade-stop-btn)") && { kind: "shade", id, el: btn, dir: /close/i.test(btn.textContent) ? "close" : "open" };
    const light = M.outlets.some((o) => o.i === id) ? "outlet" : M.devices.some((x) => x.i === id) ? "light" : null;
    const face = t.closest(".tile-bulb, .tile-socket");
    // A dimmer's card is its slider, so there only the bulb takes a hold.
    return light && (face || ((small || !card.matches(".dimmer")) && !t.closest(".tile-name"))) && { kind: light, id, el: face || card };
  }
  let hold = null;
  let eatUntil = 0;
  function release() {
    if (!hold) return;
    clearTimeout(hold.timer);
    hold.ring.remove();
    hold = null;
  }
  function onHold(e) {
    const hd = hold;
    hd.ring.classList.add("done");
    // What the dashboard itself does with a tap or a hold here must not also happen.
    e.target.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId: e.pointerId }));
    M.hapticTap(20);
    endTip();
    hd.p = openPanel(hd.kind, hd.id, hd.el, hd.dir);
    if (!hd.p) return release();
    // Each time gets the same distance, less where the edge of the screen is near.
    const { i0, stops } = hd.p;
    const step = (room, n) => Math.min(SLIDE_PX, Math.max(8, room / Math.max(1, n)));
    hd.right = step(innerWidth - 16 - hd.x, stops.length - 1 - i0);
    hd.left = step(hd.x - 16, i0);
    hd.p.slide();
  }
  document.addEventListener("pointerdown", (e) => {
    if (!e.isTrusted || e.button || !e.isPrimary) return;
    eatUntil = 0; // a new press, not the click that follows the last one
    release();
    const t = targetOf(e);
    if (!t) return;
    const ring = h("div", "jfn-ring");
    ring.style.left = e.clientX + "px";
    ring.style.top = e.clientY + "px";
    ring.innerHTML = '<svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="36"/></svg>';
    document.body.append(ring);
    hold = { ...t, x: e.clientX, y: e.clientY, pid: e.pointerId, ring, timer: setTimeout(() => onHold(e), HOLD_MS) };
  }, { capture: true, passive: true });
  addEventListener("pointermove", (e) => {
    if (!hold || e.pointerId !== hold.pid) return;
    const dx = e.clientX - hold.x;
    const dy = e.clientY - hold.y;
    if (!hold.p) { if (Math.hypot(dx, dy) > 10) release(); return; }
    if (Math.abs(dx) > 14 || Math.abs(dy) > 40) hold.moved = true;
    const kill = hold.p.above ? dy > CANCEL_PX : dy < -CANCEL_PX;
    if (kill !== !!hold.p.kill) { hold.p.kill = kill; hold.p.paint(); }
    if (hold.moved) hold.p.setI(hold.p.i0 + Math.round(dx / (dx > 0 ? hold.right : hold.left)));
  }, { passive: true });
  function onUp(e) {
    if (!hold || !e.isTrusted || e.pointerId !== hold.pid) return;
    const hd = hold;
    release();
    if (!hd.p) return;
    eatUntil = performance.now() + 350;
    if (hd.p !== panel) return;
    if (hd.p.kill || (e.type === "pointercancel" && hd.moved)) closePanel();
    else if (hd.moved) hd.p.commit();
    else hd.p.settle();
  }
  addEventListener("pointerup", onUp, true);
  addEventListener("pointercancel", onUp, true);
  addEventListener("click", (e) => { if (e.isTrusted && performance.now() < eatUntil) { e.preventDefault(); e.stopPropagation(); } }, true);
  document.addEventListener("touchmove", (e) => { if (hold?.p) e.preventDefault(); }, { passive: false });
  addEventListener("contextmenu", (e) => { if (hold || targetOf(e)) e.preventDefault(); }, true);

  // ---------- the tip ----------
  // Shown once on each tablet, until the screen is touched.
  let tip = null;
  let tipDone = false;
  try { tipDone = localStorage.getItem(TIP_KEY) === "1"; } catch {}
  function endTip() {
    tipDone = true;
    try { localStorage.setItem(TIP_KEY, "1"); } catch {}
    tip?.remove();
    tip = null;
  }
  function showTip() {
    if (tipDone || tip || M.stageLayout.saver || document.hidden) return;
    const el = [...STAGE.querySelectorAll(".room-toggle .btn-on, .quick-lock-btn, .tile-bulb")].find((x) => {
      const r = x.getBoundingClientRect();
      return r.width && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest("button, .tile") === x.closest("button, .tile");
    });
    if (!el) return;
    const r = el.getBoundingClientRect();
    tip = h("div", "jfn-tip", "Hold me, then slide right");
    document.body.append(tip);
    const x = Math.max(12, Math.min(innerWidth - tip.offsetWidth - 12, r.left + r.width / 2 - tip.offsetWidth / 2));
    tip.style.left = x + "px";
    tip.style.top = r.bottom + 10 + "px";
    tip.style.setProperty("--at", r.left + r.width / 2 - x + "px");
    document.addEventListener("pointerdown", endTip, { once: true, capture: true });
  }
  if (!tipDone) setTimeout(showTip, 2500);

  // ---------- on the cards ----------
  const done = (it) => it.end <= now() && !it.entry && !it.phase && !secure(it.kind);
  const shown = () => state.items.filter((it) => !done(it));
  function left(it) {
    if (it.phase === "in" || it.phase === "door") return "locks when it closes";
    if (it.phase === "ask") return "still open";
    return it.entry ? "one entry" : span(it.end - now());
  }
  const soon = (it) => it.phase === "ask" || (!it.entry && !it.phase && it.end - now() < MIN);
  function cardsOf(it) {
    if (it.kind === "room") return [...document.querySelectorAll(`.room[data-room-id="${it.id}"]`)].filter((c) => c.querySelector(".room-toggle"));
    const tile = { fan: ".fan-tile", shade: ".shade-tile", light: ".tile", outlet: ".tile" }[it.kind];
    return document.querySelectorAll(tile ? `${tile}[data-id="${it.id}"]` : `[data-history="${it.kind}:${it.id}"]`);
  }
  function drawCards() {
    const seen = new Set();
    for (const it of shown()) {
      for (const card of cardsOf(it)) {
        let pill = card.querySelector(":scope > .jfn-pill");
        if (!pill) {
          pill = h("button", "jfn-pill", h("i", "jfn-pie"), h("span"));
          pill.addEventListener("click", (e) => { e.stopPropagation(); if (find(it.kind, it.id)) openPanel(it.kind, it.id, e.currentTarget)?.settle(); });
          card.append(pill);
          card.classList.add("jfn-card");
        }
        paintPill(pill, it);
        seen.add(pill);
      }
    }
    for (const p of document.querySelectorAll(".jfn-card > .jfn-pill")) if (!seen.has(p)) { p.parentElement.classList.remove("jfn-card"); p.remove(); }
  }
  function paintPill(pill, it) {
    const p = Math.max(0, Math.min(1, (it.end - now()) / Math.max(1, it.end - it.start))).toFixed(3);
    if (pill.style.getPropertyValue("--p") !== p) pill.style.setProperty("--p", p);
    const text = left(it);
    if (pill.lastChild.textContent !== text) {
      pill.lastChild.textContent = text;
      pill.setAttribute("aria-label", nameOf(it) + ", " + text + ". Change");
    }
    pill.classList.toggle("soon", soon(it));
  }

  // ---------- the bar: what is temporary, and the coming hours ----------
  const chips = h("div", "jfn-chips");
  const title = h("span", "jfn-count");
  const nextUp = h("span", "jfn-next");
  const more = h("button", "jfn-more", nextUp, icon(CHEVRON));
  const line = h("div", "jfn-line");
  const dock = h("section", "jfn-dock", h("div", "jfn-bar", icon(GLASS), title, chips, more), h("div", "jfn-fold", line));
  dock.setAttribute("aria-label", "Just for now");
  DESK.append(dock);
  let open = false;
  let night = false;
  let drag = null;
  let built = "";
  let live = []; // redraw what moves with the time
  more.onclick = () => { open = !open; M.hapticTap(); draw(); };

  const windowEnd = () => Math.max(night ? nextAt(state.morning) + 30 * MIN : 0, now() + 240 * MIN);
  const place = (t) => Math.max(0, Math.min(100, ((t - now()) / (windowEnd() - now())) * 100));
  function drawDock() {
    const items = shown();
    const show = items.length > 0 || open;
    dock.classList.toggle("show", show);
    dock.classList.toggle("open", open);
    if (!show || drag) return;
    more.setAttribute("aria-expanded", open);
    more.setAttribute("aria-label", open ? "Close the coming hours" : "Open the coming hours");
    const all = upcoming();
    const sig = JSON.stringify([open, night, state.bed, state.morning, Math.floor(now() / (15 * MIN)), items.map((i) => [i.key, nameOf(i), i.phase, i.entry, i.end, i.temp, soon(i), clash(i.kind, i.id, i.end)?.id]), all.map((s) => [s.id, s.name, s.nextFire, s.skipAt])]);
    if (sig !== built) { built = sig; build(items, all.filter((s) => s.nextFire < windowEnd())); }
    for (const f of live) f();
    const n = all.find((s) => !isSkipped(s));
    nextUp.textContent = open ? "Close" : n && n.nextFire - now() < DAY ? n.name + " " + clock(n.nextFire) : "Coming hours";
    title.textContent = items.length ? "Just for now" : "Nothing temporary";
  }
  function build(items, sched) {
    live = [];
    // What needs somebody comes first.
    const urgent = [...items].sort((a, b) => soon(b) - soon(a));
    chips.replaceChildren(...urgent.map((it) => {
      const c = h("div", "jfn-chip" + (soon(it) ? " soon" : ""));
      const main = h("button", "", h("i", "jfn-pie"), h("b", "", nameOf(it)), h("span"));
      main.onclick = () => openPanel(it.kind, it.id, main)?.settle();
      c.append(main);
      if (it.phase === "ask") c.append(button("act", "Close it", () => { M.hapticTap(); finish(it); }));
      if (soon(it) && it.key !== "new") c.append(button("act", "+15 min", () => addTime(it, 15)));
      live.push(() => paintPill(main, it));
      return c;
    }));
    line.replaceChildren();
    if (!open) return;
    const seg = h("div", "jfn-seg");
    for (const [v, t] of [[false, "4 hours"], [true, "All night"]]) seg.append(button(night === v ? "on" : "", t, () => { night = v; M.hapticTap(); draw(); }));
    const head = h("div", "jfn-lhead", h("b", "", "The coming hours"), seg,
      button("jfn-link jfn-set", "Bedtime " + clockOf(state.bed) + " · Morning " + clockOf(state.morning), () => openTimes()));
    if (items.length > 1) head.append(button("jfn-link jfn-all", "Put everything back", finishAll));
    const track = (cls) => h("div", "jfn-track " + cls);
    const axis = track("axis");
    const minute = Math.floor(now() / MIN) * MIN;
    for (let t = minute + (60 - (dayMinute(minute) % 60)) * MIN; t < windowEnd(); t += 60 * MIN) {
      if (night && (dayMinute(t) / 60) % 2) continue;
      const m = h("span", "", clock(t, true));
      live.push(() => { const x = place(t); m.style.left = x + "%"; m.hidden = x < 3 || x > 97; });
      axis.append(m);
    }
    const grid = h("div", "jfn-grid", h("span", "jfn-lbl", "Now"), axis);
    for (const it of items) grid.append(...lane(it));
    if (!items.length) grid.append(h("span"), h("p", "jfn-empty", "Hold any switch to change it just for now."));
    const row = track("sched");
    sched.forEach((s, i) => {
      const off = isSkipped(s);
      const tap = canSkip(s) ? h("em", "", off ? ". Tap to undo" : ". Tap to skip once") : null;
      const b = h("button", "jfn-sched" + (off ? " off" : ""), h("b", "", s.name), h("span", "", off ? "Skipped once" : clock(s.nextFire), tap));
      if (canSkip(s)) b.onclick = () => setSkip(s, !isSkipped(s)); else b.disabled = true;
      live.push(() => { const x = place(s.nextFire); b.style.left = x + "%"; b.classList.toggle("flip", x > 66); });
      b.style.top = (i % 2) * 46 + "px";
      row.append(b);
    });
    row.style.height = (sched.length > 1 ? 92 : 46) + "px";
    if (sched.length) grid.append(h("span", "jfn-lbl", "Schedules"), row);
    line.append(head, grid);
  }
  // One device on the timeline. Its end can be dragged.
  function lane(it) {
    const name = h("button", "jfn-lbl name", nameOf(it));
    name.onclick = () => openPanel(it.kind, it.id, name)?.settle();
    const fill = h("div", "jfn-span" + (it.entry ? " entry" : "") + (it.phase === "ask" ? " ask" : ""), h("span", "", it.words ? cap(it.set) : wordsOf(it).what));
    const grip = h("button", "jfn-grip", h("i"));
    const tag = h("span", "jfn-tag");
    const tr = h("div", "jfn-track", fill, grip, tag);
    grip.setAttribute("aria-label", "End of " + nameOf(it) + ". Drag, or use the arrow keys");
    grip.hidden = !!(it.entry || it.phase || it.key === "new");
    const put = (end) => {
      const x = place(end);
      const s = it.kind === "room" ? null : clash(it.kind, it.id, end);
      const over = s && !isSkipped(s) ? s : null; // it takes over before the end
      const stop = over ? place(over.nextFire) : x;
      fill.style.width = grip.style.left = x + "%";
      fill.style.setProperty("--cut", (over ? (stop / Math.max(x, 0.1)) * 100 : 100) + "%");
      tag.textContent = drag?.now ? "Let go to end it now"
        : it.phase || it.entry ? cap(left(it))
        : (over ? over.name + " takes over at " + clock(over.nextFire)
          : it.kind === "garage" && !state.closes.includes(it.id) ? "Reminds you at " + clock(end)
          : cap(it.words || thenOf(it, end)) + " at " + clock(end)) + (end > windowEnd() ? " (later than shown)" : "");
      // Inside the bar when there is no room after it, or on its pale part when there is none before.
      const width = tr.offsetWidth;
      const pale = !!over && x > 55 && (width * stop) / 100 < tag.offsetWidth + 10;
      const flip = x > 55 && !pale;
      fill.firstChild.hidden = (width * stop) / 100 < (flip ? 330 : 40);
      tag.classList.toggle("flip", flip);
      tag.classList.toggle("warn", !!over);
      tag.classList.toggle("pale", pale);
      tag.style.left = flip ? "auto" : it.phase === "ask" ? "70px" : (pale ? stop : x) + "%";
      tag.style.right = flip ? 100 - stop + "%" : "auto";
    };
    live.push(() => put(it.end));
    const latest = () => (secure(it.kind) ? now() + 60 * MIN : windowEnd());
    grip.onpointerdown = (e) => {
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      drag = { at: 0, now: false };
      tr.classList.add("drag");
      const r = tr.getBoundingClientRect();
      grip.onpointermove = (m) => {
        const t = now() + ((m.clientX - r.left) / r.width) * (windowEnd() - now());
        const end = Math.max(now() + MIN, Math.min(latest(), Math.round(t / (5 * MIN)) * 5 * MIN));
        drag.now = m.clientX - r.left < 14;
        if (end !== drag.at) { drag.at = end; M.hapticTap(6); }
        put(drag.now ? now() : end);
      };
    };
    grip.onpointerup = grip.onpointercancel = (e) => {
      if (!drag) return;
      const g = drag;
      drag = null;
      grip.onpointermove = null;
      tr.classList.remove("drag");
      if (e.type === "pointercancel" || !g.at) return draw();
      if (g.now) finish(it); else change(it, { at: g.at });
      built = "";
      draw();
    };
    let keys = 0;
    grip.onkeydown = (e) => {
      const n = { ArrowRight: 5, ArrowLeft: -5 }[e.key];
      if (!n) return;
      e.preventDefault();
      const end = Math.max(now() + MIN, Math.min(latest(), (drag?.at || it.end) + n * MIN));
      drag = { at: end };
      put(end);
      clearTimeout(keys);
      keys = setTimeout(() => { drag = null; change(it, { at: end }); }, 900);
    };
    return [name, tr];
  }

  // ---------- a garage door that is still open ----------
  // The reminder is one of the dashboard's own notifications. Here it gets the button to act on it.
  function drawReminder() {
    const actions = M.notifPopup?.querySelector(".notification-actions");
    if (!actions) return;
    const it = M.notifShowingId && state.items.find((x) => x.note && String(x.note) === M.notifShowingId);
    const key = it ? String(it.note) : "";
    if ((actions.dataset.jfn || "") === key) return;
    actions.dataset.jfn = key;
    for (const b of actions.querySelectorAll(".jfn-act")) b.remove();
    if (!it) return;
    // The hub takes the reminder away once the time is added.
    actions.prepend(
      button("notification-close jfn-act", "Close it", () => { M.hapticTap(); finish(it); void M.acknowledgeNotification(key); }),
      button("notification-close jfn-act", "15 more minutes", () => addTime(it, 15)));
  }

  // ---------- keeping it current ----------
  let timer = 0;
  let asked = 0;
  function draw() {
    drawCards();
    drawDock();
    drawReminder();
    const busy = state.items.length > 0 || open;
    if (busy && !timer) {
      timer = setInterval(tick, 500);
      watcher.observe(STAGE, { childList: true, subtree: true });
    } else if (!busy && timer) {
      clearInterval(timer);
      timer = 0;
      watcher.disconnect();
    }
  }
  // The hub acts by itself. This only asks it sooner than the usual refresh would.
  function tick() {
    if (document.hidden) return;
    draw();
    const t = now();
    const due = state.items.some((it) => it.key !== "new" && (
      (!it.phase && it.end + 1500 < t) || (t - it.start > 20000 && changed(it)) || ((it.entry || it.phase === "in" || it.phase === "door") && t - it.start > 2000)));
    if (due && Date.now() - asked > 5000) { asked = Date.now(); M.refresh(); }
  }
  // Cards that are drawn again have lost their pill.
  let drawTimer = 0;
  const watcher = new MutationObserver(() => { if (!drawTimer) drawTimer = setTimeout(() => { drawTimer = 0; drawCards(); }, 30); });

  function take(jfn) {
    // A refresh that the hub answered before our last request arrived late.
    const late = state.at - jfn.at;
    if (late > 0 && late < MIN) return;
    const mine = timesTimer ? { bed: state.bed, morning: state.morning } : null;
    state = { ...jfn, ...mine, doors: jfn.doors || [], closes: jfn.closes || [], items: jfn.items || [] };
    fillMenu();
    draw();
  }
  function drawNow(d) {
    if (d.hubNow) skew = d.hubNow - Date.now();
    // An answer to a request that is on its way is newer than this.
    if (d.jfn && !sending) take(d.jfn);
  }

  Object.assign(M, { drawNow, closeNow });
  if (M.hubData) drawNow(M.hubData);
})();
