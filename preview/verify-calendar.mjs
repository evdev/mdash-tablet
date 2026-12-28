// The calendar: repeats and time zones on their own, then the tab and the screensaver in a real
// browser. Needs `npm run build` first and Playwright with Chromium for the second part.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let failures = 0;
function check(ok, what) {
  if (ok) console.log("ok:", what);
  else { failures++; console.error("FAIL:", what); }
}

// ---------- repeats and time zones ----------
const C = new Function(readFileSync(join(root, "src", "calendar-core.js"), "utf8") + ";return calendarCore")();
const day = (text) => { const [y, m, d] = text.split("-").map(Number); return C.dayOf(y, m, d); };
const text = (n) => { const { y, m, d } = C.dateOf(n); return `${m}/${d}${y === 2027 ? "" : "/" + y}`; };
const NY = "America/New_York";
const list = (events, from, to, home = NY) => C.open({ c1: [].concat(events) }, home)(day(from), day(to));
const same = (events, from, to, want, what) => {
  const got = list(events, from, to).map((e) => text(e.first)).join(" ");
  check(got === want, what + (got === want ? "" : `: ${got} instead of ${want}`));
};
const at = (e, zone) => new Date(e.start).toLocaleString("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit" });
const daily = (r, s = "20270104T090000") => ({ s, z: NY, d: "PT1H", t: "x", r });

same(daily("FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4"), "2027-01-01", "2027-02-28", "1/4 1/6 1/11 1/13", "a count stops a series");
same(daily("FREQ=WEEKLY;INTERVAL=2;UNTIL=20270201T140000Z"), "2027-01-01", "2027-03-01", "1/4 1/18 2/1", "the last time of a series is included");
same(daily("FREQ=MONTHLY;BYDAY=-1FR"), "2027-01-01", "2027-03-31", "1/29 2/26 3/26", "the last Friday of a month");
same(daily("FREQ=MONTHLY;BYDAY=2TU"), "2027-01-01", "2027-03-31", "1/12 2/9 3/9", "the second Tuesday of a month");
same(daily("FREQ=MONTHLY", "20270131T090000"), "2027-01-01", "2027-05-31", "1/31 3/31 5/31", "months without a 31st are left out");
same({ s: "20240229", e: "20240301", t: "x", r: "FREQ=YEARLY" }, "2025-01-01", "2028-12-31", "2/29/2028", "February 29 comes back every four years");
same({ s: "20150301", e: "20150302", t: "x", r: "FREQ=DAILY" }, "2027-06-01", "2027-06-03", "6/1 6/2 6/3", "a series from years ago still shows");
same({ ...daily("FREQ=DAILY;COUNT=5"), x: ["20270105T090000", "20270106T140000Z"] }, "2027-01-01", "2027-01-31", "1/4 1/7 1/8", "days taken out of a series stay out");
same([{ ...daily("FREQ=WEEKLY;COUNT=3"), u: 1 }, { s: "20270113T150000", z: NY, d: "PT1H", t: "moved", u: 1, i: "20270111T090000" }, { u: 1, i: "20270118T090000", iz: NY, k: 1 }],
  "2027-01-01", "2027-01-31", "1/4 1/13", "a moved time replaces the usual one, and a cancelled one is gone");
same({ s: "20261230", e: "20270103", t: "x" }, "2027-01-02", "2027-01-05", "12/30/2026", "an event that began before the first day shows");

const spring = list(daily("FREQ=DAILY", "20270312T090000"), "2027-03-13", "2027-03-15");
check(spring.map((e) => at(e, NY)).join() === "09:00,09:00,09:00", "9 AM stays 9 AM when the clocks change");
const london = list({ s: "20270318T090000", z: "Europe/London", d: "PT1H", t: "x", r: "FREQ=WEEKLY" }, "2027-03-18", "2027-04-01");
check(london.map((e) => at(e, NY)).join() === "05:00,05:00,04:00", "a series in London follows London's clocks: " + london.map((e) => at(e, NY)));
same([{ s: "20270111T090000", z: "America/Los_Angeles", d: "PT1H", t: "x", r: "FREQ=WEEKLY;COUNT=3", u: 1 }, { u: 1, i: "20270118T090000", z: "America/Los_Angeles", k: 1 }], "2027-01-01", "2027-01-31", "1/11 1/25", "a declined date of a series in another time zone is left out");
check(text(list({ s: "20270110T230000", z: "America/Los_Angeles", d: "PT30M", t: "x" }, "2027-01-01", "2027-01-31")[0].first) === "1/11", "a late event in another time zone is on the hub's day");
const midnight = list({ s: "20270110T220000", z: NY, e: "20270111T000000", t: "x" }, "2027-01-01", "2027-01-31")[0];
check(midnight.first === midnight.last, "an event that ends at midnight is on one day");
check(list({ s: "20270110T090000", z: "Not/AZone", d: "PT1H", t: "x" }, "2027-01-10", "2027-01-10").length === 1, "an unknown time zone counts as the hub's");

const block = (top, bottom) => ({ top, bottom });
const [under] = C.columns([block(0, 10), block(40, 60)]);
check(C.around(under, C.columns([under.item, block(40, 60)]), 100).room === 40, "a title can go on down to the next event");
const pair = C.columns([block(0, 60), block(30, 50)], () => true, 20);
check(pair.every((p) => p.of === 1) && pair[1].depth === 1 && C.around(pair[0], pair, 100).clear === 30, "in a narrow day a later event lies on an earlier one, below its name");
check(C.columns([block(0, 60), block(10, 50)], () => true, 20).every((p) => p.of === 2), "events that start together stay side by side");

// ---------- in the browser ----------
const PORT = Number(process.env.VERIFY_PORT || 5393);
let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)("playwright"));
} catch {
  console.error("Playwright is not installed. Run: npm install --no-save playwright && npx playwright install chromium");
  process.exit(1);
}
const server = spawn("node", ["preview/server.mjs"], { cwd: root, env: { ...process.env, TZ: NY, PORT: String(PORT) }, stdio: "ignore" });
const base = `http://localhost:${PORT}/`;
for (let i = 0; i < 40; i++) {
  if (await fetch(base).then((r) => r.ok, () => false)) break;
  await new Promise((r) => setTimeout(r, 150));
}
const browser = await chromium.launch();
const VIEWS = ["Day", "4 days", "Week", "Month", "Year", "Agenda"];

async function open(width, height, timezoneId = NY) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, timezoneId, locale: "en-US" });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.route("**/api.open-meteo.com/**", (r) => r.abort());
  await page.goto(base);
  await page.waitForSelector("#app.is-ready");
  const b = page.locator(".notification-popup.open button", { hasText: "Mark as Read" });
  if (await b.count()) await b.click();
  return page;
}
const checked = (box) => box.locator('.cal-views [aria-checked="true"]').innerText();
// Nothing may stick out of the calendar, in any view.
const sticksOut = (box) => box.locator(".cal").evaluate((cal) => {
  const c = cal.getBoundingClientRect();
  return [...cal.querySelectorAll(".cal-head *, .cal-names *, .cal-month, .cal-year, .cal-allday *, .cal-scroll")].filter((n) => {
    const r = n.getBoundingClientRect();
    return r.width && (r.left < c.left - 1.5 || r.right > c.right + 1.5);
  }).map((n) => n.className).slice(0, 3).join();
});

// Titles that are cut off although nothing is below them.
const cutTitles = (box) => box.locator(".cal").evaluate((cal) => {
  const blocks = [...cal.querySelectorAll(".cal-event.is-block")];
  return blocks.filter((n) => {
    const t = n.querySelector(".cal-event-title");
    if (t.scrollHeight <= t.clientHeight + 1 && t.scrollWidth <= t.clientWidth + 1) return false;
    const r = n.getBoundingClientRect();
    return !blocks.some((o) => {
      const b = o.getBoundingClientRect();
      return o !== n && b.left < r.right && b.right > r.left && b.top > r.top && b.top < r.bottom + 20;
    });
  }).map((n) => n.innerText).join("; ");
});

async function tab() {
  const page = await open(1280, 800);
  await page.click("#quick-calendar");
  const pane = page.locator('.pane[data-view="calendar"]');
  await pane.locator(".cal-event").first().waitFor();
  check(await checked(pane) === "Week", "the tab starts with the week");
  for (const v of VIEWS) {
    await pane.locator(`.cal-views button:text-is("${v}")`).tap();
    const out = await sticksOut(pane);
    check(await checked(pane) === v && !out, `one tap shows ${v} ${out}`);
    if (["Day", "4 days", "Week"].includes(v)) { const cut = await cutTitles(pane); check(!cut, `${v} shows whole titles where there is room ${cut}`); }
  }
  check(await pane.locator(".cal-agenda-day").first().evaluate((d) => d.classList.contains("is-today")), "the agenda starts today");
  await pane.locator('.cal-views button:text-is("Month")').tap();
  const month = () => pane.locator(".quick-title").innerText();
  const now = await month();
  await page.click(".cal-step >> nth=1");
  check(await month() !== now, "the arrow goes to the next month");
  await page.click(".cal-today");
  check(await month() === now, "Today goes back");
  await pane.locator(".cal-cell.is-today .cal-date").click();
  check(await checked(pane) === "Day", "a tap on a day opens it");
  await pane.locator(".cal-event", { hasText: "Movie night" }).click();
  check((await pane.locator(".cal-detail").innerText()).includes("7:30 – 9:45 PM"), "a tap on an event shows its details");
  await pane.locator(".cal-chip", { hasText: "Family" }).click();
  check(!(await pane.locator(".cal-event", { hasText: "Movie night" }).count()), "a calendar can be hidden");
  await pane.locator(".cal-chip", { hasText: "Family" }).click();
  await pane.locator('.cal-views button:text-is("Agenda")').tap();
  await page.reload();
  await pane.locator(".cal-event").first().waitFor();
  check(await checked(pane) === "Agenda", "the tablet remembers the view");
  check(!page.errors.length, "no page errors " + page.errors.join("; "));
  await page.context().close();
}

async function small() {
  const page = await open(800, 1280, "Asia/Jerusalem");
  await page.click("#quick-calendar");
  const pane = page.locator('.pane[data-view="calendar"]');
  await pane.locator(".cal-event").first().waitFor();
  for (const v of VIEWS) {
    await pane.locator(`.cal-views button:text-is("${v}")`).tap();
    const out = await sticksOut(pane);
    check(!out, `${v} fits an upright tablet ${out}`);
  }
  await pane.locator('.cal-views button:text-is("Agenda")').tap();
  check((await pane.locator(".cal-agenda").innerText()).includes("9 – 9:30 AM"), "times are the hub's, on a tablet in another time zone");
  await page.context().close();
}

async function saver() {
  const page = await open(1280, 800);
  const design = { on: true, after: 5, turn: 0, photos: { albums: [], links: [] }, screens: [{ id: "s1", name: "Main", bg: "black", widgets: [
    { type: "clock", x: 0, y: 0, w: 8, h: 5 }, { type: "calendar", x: 8, y: 1, w: 15, h: 14, opts: { view: "week" } }, { type: "calendar", x: 0, y: 8, w: 8, h: 7, opts: { view: "agenda", cals: ["c2"] } },
  ] }] };
  await page.evaluate((s) => fetch("saver", { method: "POST", body: JSON.stringify({ saver: s }) }), design);
  await page.reload();
  await page.waitForSelector("#app.is-ready");
  await page.waitForFunction(() => globalThis.__MLD.saverKit.config()?.screens[0].widgets.length === 3);
  const start = async () => { await page.click("#topbar-overflow-btn"); await page.click("#menu-saver-now"); };
  await start();
  const big = page.locator(".saver .saver-widget:nth-child(2)");
  const other = page.locator(".saver .saver-widget:nth-child(3)");
  await big.locator(".cal-event").first().waitFor();
  check(!(await other.innerText()).includes("Movie night") && (await other.innerText()).includes("Team meeting"), "a widget can show only some calendars");
  for (const v of VIEWS) {
    await big.locator(`.cal-views button:text-is("${v}")`).tap();
    // The last hour or month must not be cut off.
    const cut = await big.locator(".cal").evaluate((cal) => {
      const b = cal.querySelector(".cal-body");
      const s = cal.querySelector(".cal-scroll");
      return Math.max(b.scrollHeight - b.clientHeight, s ? s.scrollHeight - s.clientHeight : 0);
    });
    const out = await sticksOut(big);
    check(await checked(big) === v && cut <= 2 && !out, `one tap on the screensaver shows all of ${v} (${cut}) ${out}`);
    if (["Day", "4 days", "Week"].includes(v)) { const less = await cutTitles(big); check(!less, `${v} on the screensaver shows whole titles where there is room ${less}`); }
  }
  check(await checked(other) === "Agenda", "the other calendar keeps its view");
  await big.locator('.cal-views button:text-is("Month")').tap();
  await big.locator(".cal-step").nth(1).tap();
  check(await page.locator(".saver.is-on").count() === 1, "none of these taps closes the screensaver");
  const line = await big.locator(".cal-event").first().boundingBox();
  await page.touchscreen.tap(line.x + line.width / 2, line.y + line.height + 3);
  check((await big.locator(".cal-detail-title").innerText()).length > 0, "a tap on or just beside an event shows all of it");
  await big.locator(".cal-detail").tap();
  check(!(await big.locator(".cal-detail").count()) && await page.locator(".saver.is-on").count() === 1, "a tap on that closes it, and not the screensaver");
  const spot = await big.locator(".cal").evaluate((cal) => {
    const events = [...cal.querySelectorAll(".cal-event")].map((n) => n.getBoundingClientRect());
    const m = cal.querySelector(".cal-month").getBoundingClientRect();
    for (let y = m.top + 8; y < m.bottom; y += 10) for (let x = m.left + 8; x < m.right; x += 10) if (events.every((b) => x < b.left - 20 || x > b.right + 20 || y < b.top - 20 || y > b.bottom + 20)) return [x, y];
  });
  await page.touchscreen.tap(...spot);
  await page.waitForFunction(() => !document.querySelector(".saver"));
  check(true, "a tap on the rest of the calendar does");
  await start();
  await big.locator(".cal-event").first().waitFor();
  check(await checked(big) === "Month", "the screensaver remembers the view on this tablet");
  await page.locator(".saver .saver-widget--clock").click({ force: true });
  await page.waitForFunction(() => !document.querySelector(".saver"));
  check(!page.errors.length, "no page errors " + page.errors.join("; "));
  await page.context().close();
}

// Runs last: every page of the preview server shares the calendars.
async function changes() {
  const page = await open(1280, 800);
  const give = (body) => page.evaluate((b) => fetch("__preview/calendar", { method: "POST", body: JSON.stringify(b) }), body);
  await give({ count: 0 });
  await page.waitForFunction(() => document.getElementById("quick-calendar").hidden, null, { timeout: 12000 });
  check(true, "without a calendar there is no tab");
  await page.click("#topbar-overflow-btn");
  await page.click("#menu-saver");
  await page.click('.saver-add button:text-is("Google Calendar")');
  check((await page.locator(".saver-side").innerText()).includes("Connect your Google Calendar first"), "the designer says how to connect one");
  await page.context().close();
}

try {
  await Promise.all([tab(), small(), saver()]);
  await changes();
} catch (e) {
  failures++;
  console.error("FAIL:", e.message);
} finally {
  await browser.close();
  server.kill();
}
if (failures) {
  console.error(`\n${failures} calendar check(s) failed.`);
  process.exit(1);
}
console.log("\nAll calendar checks passed.");
