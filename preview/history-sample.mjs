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
      const [runs, setpoint] = String(dev.tm) === "cool" ? ["cooling", "coolingSetpoint"] : ["heating", "heatingSetpoint"];
      const warm = runs === "heating" ? 1 : -1;
      for (let m = 0; m < 1440; m += 5) {
        const at = ((start - yesterday) / MINUTE + m) % 170; // where it is between two starts
        const on = at < 45;
        const base = Number(dev.temp) - warm * 2 * (1 - Math.max(0, Math.min(1, (m - 380) / 70, (1440 - m) / 120)));
        temps.push([start + m * MINUTE, Math.round((base + warm * (on ? at / 25 : 1.8 - (at - 45) / 70)) * 10) / 10]);
        if (at === 0) events.push([start + m * MINUTE, spec.state, runs]);
        if (at === 45) events.push([start + m * MINUTE, spec.state, "idle"]);
      }
      events.push([start + 381 * MINUTE, setpoint, String(warm > 0 ? dev.hsp : dev.csp)]);
      events.push([start + 1321 * MINUTE, setpoint, String((warm > 0 ? dev.hsp : dev.csp) - warm * 3)]);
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
  // The last reading is the temperature on the card.
  const shown = past(temps);
  const off = shown.length ? Number(dev.temp) - shown[shown.length - 1][1] : 0;
  for (const t of shown) t[1] = Math.round((t[1] + off) * 10) / 10;
  return { ok: true, now, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, yesterday, today, tomorrow, from: yesterday, rise: today + 440 * MINUTE, set: today + 995 * MINUTE, state: spec.state, current, events: before, temps: shown, took: 20 };
}
