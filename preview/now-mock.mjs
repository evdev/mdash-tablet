// What the hub does for "Just for now", for the preview server: the list of temporary changes and
// their endings. The real one is in the Hubitat app and is checked by verify-hub-regressions.groovy.
const MIN = 60000;

export function makeTemporary({ state, applyCmd, lightsInScope, capture, restore, notify, pin: PIN }) {
  let times = { bed: "22:30", morning: "07:00" };
  let items = [];
  let seq = 1;
  const doors = { 3001: 2101, 3003: 2102 }; // lock -> its door sensor
  const lists = { light: "devices", outlet: "outlets", fan: "ceilingFans", shade: "windowShades", tstat: "thermostats", lock: "locks", garage: "garageDoors" };
  const device = (kind, id) => state[lists[kind]]?.find((d) => d.i === id);
  const secure = (kind) => kind === "lock" || kind === "garage";
  const doorOpen = (id) => state.sensors.find((s) => s.i === doors[id])?.v === "open";
  const drop = (it) => { items = items.filter((x) => x !== it); state.notifications = state.notifications.filter((n) => n.id !== it.note); };

  function clockMs(hm) {
    const [h, m] = hm.split(":").map(Number);
    const d = new Date();
    d.setHours(h, m, 0, 0);
    if (d <= Date.now()) d.setDate(d.getDate() + 1);
    return d.getTime();
  }
  function end(kind, id, b) {
    const now = Date.now();
    if (b.entry) return kind === "lock" && doors[id] ? { end: now + 10 * MIN, entry: true } : { error: "One entry needs a door sensor for this lock" };
    if (b.until) return secure(kind) ? { error: "An hour at most" } : { end: clockMs(times[b.until]), until: b.until };
    if (!(b.ms >= 30000)) return { error: "The time is too short" };
    return b.ms > (secure(kind) ? 61 : 1441) * MIN ? { error: "An hour at most" } : { end: now + b.ms };
  }
  function plan(kind, d, b) {
    if (kind === "tstat") {
      const key = { heat: "hsp", cool: "csp" }[d.tm];
      return key ? { back: { v: d[key] }, run: [key === "hsp" ? "setHeat" : "setCool", b.temp] } : { error: "Choose Heat or Cool first" };
    }
    if (kind === "shade") return { back: b.set === "open" && d.st === "open" ? { st: "closed" } : { pos: d.pos }, run: [b.set === "open" ? "open" : "close"] };
    if (secure(kind)) return { back: {}, run: [kind === "lock" ? "unlock" : "open", null, PIN] };
    const was = kind === "fan" ? { s: d.s, sp: d.sp } : capture(d);
    return { back: b.set === "on" ? { s: 0 } : was, run: d.s === (b.set === "on" ? 1 : 0) ? null : [b.set] };
  }
  function putBack(it) {
    const { kind, id, back } = it;
    if (kind === "lock" && doorOpen(id)) return void Object.assign(it, { phase: "door", entry: false });
    if (kind === "room") for (const l of it.lights) restore(device("light", l.id), l.back);
    else if (kind === "tstat") applyCmd(id, device(kind, id).tm === "cool" ? "setCool" : "setHeat", back.v);
    else if (kind === "shade") back.pos != null ? applyCmd(id, "setPosition", back.pos) : applyCmd(id, "close");
    else if (kind === "lock") applyCmd(id, "lock");
    else if (kind === "garage") applyCmd(id, "close");
    else if (kind === "fan") back.s ? applyCmd(id, "setSpeed", back.sp) : applyCmd(id, "off");
    else restore(device("light", id), back) || applyCmd(id, back.s ? "on" : "off");
    drop(it);
  }

  function post(b) {
    const fail = (error) => ({ status: error === "wrong pin" ? 403 : 422, ok: false, error });
    let it = b.key ? items.find((x) => x.key === b.key) : items.find((x) => x.kind === b.kind && x.id === b.id);
    if (b.do === "times") {
      times = { bed: b.bed, morning: b.morning };
      for (const x of items) if (x.until) x.end = clockMs(times[x.until]);
    } else if (b.do === "all") for (const x of [...items]) putBack(x);
    else if (b.do === "end") { if (it) putBack(it); }
    else if (b.do === "keep") { if (it) drop(it); }
    else if (b.do === "start" || b.do === "change") {
      const fresh = !it;
      if (fresh && b.do === "change") return fail("It has ended already");
      const kind = it?.kind || b.kind;
      const id = it?.id ?? b.id;
      const time = end(kind, id, b);
      if (time.error) return fail(time.error);
      if (secure(kind) && (fresh || it.phase || time.end > it.end + 1000) && b.pin !== PIN) return fail("wrong pin");
      if (fresh) {
        it = { key: seq++, kind, id, set: b.set };
        if (kind === "room") {
          const all = lightsInScope("room", id);
          const on = all.filter((l) => l.s).length;
          it.then = b.set === "on" ? (!on || on === all.length ? "off" : "was") : on ? "was" : "on";
          it.lights = all.map((l) => ({ id: l.i, back: it.then === "was" ? capture(l) : { s: it.then === "on" ? 1 : 0 } }));
          items = items.filter((x) => x.kind !== "light" || !all.some((l) => l.i === x.id));
          for (const l of all) if (!!l.s !== (b.set === "on")) applyCmd(l.i, b.set);
        } else {
          const d = device(kind, id);
          if (!d) return { status: 404, ok: false, error: "device not found" };
          const p = plan(kind, d, b);
          if (p.error) return fail(p.error);
          it.back = p.back;
          if (p.run) applyCmd(id, ...p.run);
        }
        items.push(it);
      } else if (kind === "tstat" && b.temp != null) applyCmd(id, device(kind, id).tm === "cool" ? "setCool" : "setHeat", b.temp);
      if (kind === "tstat") it.temp = b.temp ?? it.temp;
      state.notifications = state.notifications.filter((n) => n.id !== it.note);
      Object.assign(it, { start: Date.now(), end: time.end, until: time.until, entry: time.entry, phase: "", note: undefined });
    } else return fail("unknown action");
    return { status: 200, ok: true, jfn: json() };
  }

  function tick() {
    const now = Date.now();
    for (const it of [...items]) {
      const d = device(it.kind, it.id);
      if (it.kind === "lock" ? d.lk : it.kind === "garage" ? d.st === "closed" : ["light", "outlet", "fan"].includes(it.kind) && !!d.s !== (it.set === "on")) { drop(it); continue; }
      if (it.kind === "lock" && doors[it.id]) {
        if (it.entry && doorOpen(it.id)) it.phase = "in";
        else if (it.phase && !doorOpen(it.id)) Object.assign(it, { phase: "", entry: false, start: now, end: now + 5000 });
      }
      if (it.phase || it.end > now) continue;
      if (it.kind === "garage") {
        it.phase = "ask";
        it.note = "jfn-" + it.key;
        notify({ id: it.note, text: d.n + " is still open.", ts: now });
      } else putBack(it);
    }
  }
  function json() {
    tick();
    return { at: Date.now(), ...times, doors: Object.keys(doors).map(Number), closes: [], items: items.map((it) => ({ ...it, lights: it.lights?.map((l) => l.id) })) };
  }
  // As if this much time had passed.
  function jump(ms) {
    for (const it of items) { it.start -= ms; it.end -= ms; }
    tick();
  }
  setInterval(tick, 1000).unref();
  return { post, json, jump, tick };
}
