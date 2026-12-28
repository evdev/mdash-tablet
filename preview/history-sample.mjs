// A made-up day and a half for one device of the preview, in the form historyGet() sends.
const MINUTE = 60000;
const KINDS = {
  lock: { list: "locks", state: "lock", value: (d) => d.st },
  garage: { list: "garageDoors", state: "door", value: (d) => d.st },
  contact: { list: "sensors", state: "contact", value: (d) => d.v },
  tstat: { list: "thermostats", state: "thermostatOperatingState", value: (d) => d.os },
};
// When something was open or unlocked, in minutes after midnight, and who unlocked it.
const OPEN = [[432, 3, "Dana"], [487, 6, "Sam"], [742, 14, ""], [965, 2, "Dana"], [1032, 41, "keypad code 3"], [1190, 5, ""]];

// The temperature outside in the preview: coldest before sunrise, warmest in the afternoon.
export function sampleOutside(ms) {
  const d = new Date(ms);
  const h = d.getHours() + d.getMinutes() / 60;
  return Math.round((34 - 10 * Math.cos(((h - 5) / 24) * 2 * Math.PI) + 1.5 * Math.sin(h * 1.3)) * 10) / 10;
}

// A house that leaks its warmth, so that the heating runs longer when it is cold outside.
function sampleRuns(dev, state, from, events, temps) {
  const cool = String(dev.tm) === "cool";
  const goal = Number(cool ? dev.csp : dev.hsp);
  let t = goal;
  let on = false;
  let last = null;
  for (let m = 0; m < 2880; m += 5) {
    const at = from + m * MINUTE;
    const target = m % 1440 < 380 || m % 1440 >= 1320 ? goal + (cool ? 3 : -3) : goal;
    if (target !== last) events.push([at, cool ? "coolingSetpoint" : "heatingSetpoint", String(target)]);
    last = target;
    const off = cool ? t - target : target - t;
    if (on ? off < -0.3 : off > 0.3) { on = !on; events.push([at, state, on ? (cool ? "cooling" : "heating") : "idle"]); }
    const gain = 0.06 * (sampleOutside(at) + (cool ? 50 : 0) - t);
    t += (gain + (on ? (cool ? -4 : 4) : 0)) / 12;
    temps.push([at, Math.round(t * 10) / 10]);
  }
}

export function sampleHistory(state, kind, id, now = Date.now()) {
  const spec = KINDS[kind];
  const dev = state[spec?.list]?.find((d) => d.i === id);
  if (!dev) return null;
  const day = (n) => new Date(new Date(now).getFullYear(), new Date(now).getMonth(), new Date(now).getDate() + n).getTime();
  const [yesterday, today, tomorrow] = [day(-1), day(0), day(1)];
  const current = spec.value(dev);
  const events = [];
  const temps = [];
  for (const start of [yesterday, today]) {
    if (kind === "tstat") {
      if (start === yesterday) sampleRuns(dev, spec.state, yesterday, events, temps);
    } else {
      const [on, off] = kind === "lock" ? ["unlocked", "locked"] : ["open", "closed"];
      const text = (v, who) => (kind === "lock" ? [`${dev.n} was ${v}${who ? " by " + who : " [physical]"}`] : []);
      for (const [m, minutes, who] of OPEN) {
        events.push([start + m * MINUTE, spec.state, on, ...text(on, who)]);
        events.push([start + (m + minutes) * MINUTE, spec.state, off, ...text(off, "")]);
      }
    }
  }
  const past = (list) => list.filter((e) => e[0] < now - 4 * MINUTE).sort((a, b) => a[0] - b[0]);
  const before = past(events);
  const last = before.filter((e) => e[1] === spec.state).pop();
  if (last && last[2] !== current) before.push([now - 4 * MINUTE, spec.state, current]);
  return { ok: true, now, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, yesterday, today, tomorrow, from: yesterday, rise: today + 440 * MINUTE, set: today + 995 * MINUTE, state: spec.state, current, before: { lock: "locked", tstat: "idle" }[kind] || "closed", events: before, temps: past(temps), took: 20 };
}
