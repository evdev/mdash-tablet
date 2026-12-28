// The history of a door, lock or thermostat: which taps open it, what it says, and that the
// dashboard neither loads nor asks for any of it before. Needs `npm run build` and Playwright.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.VERIFY_PORT || 5393);
const { chromium } = createRequire(import.meta.url)("playwright");
let failures = 0;
function check(ok, what) {
  if (ok) console.log("ok:", what);
  else { failures++; console.error("FAIL:", what); }
}
const server = spawn("node", ["preview/server.mjs"], { cwd: root, env: { ...process.env, PORT: String(PORT) }, stdio: "ignore" });
const base = `http://localhost:${PORT}/`;
for (let i = 0; i < 40; i++) {
  if (await fetch(base).then((r) => r.ok, () => false)) break;
  await new Promise((r) => setTimeout(r, 150));
}
const browser = await chromium.launch();

async function open(views, setup) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true, locale: "en-US", timezoneId: "America/New_York" });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.errors = [];
  page.asked = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("request", (r) => page.asked.push(new URL(r.url()).pathname));
  await page.route("**/api.open-meteo.com/**", (r) => r.abort());
  await page.route("**127.0.0.1:1984/**", (r) => r.fulfill({ contentType: "text/html", body: "" }));
  await page.addInitScript((v) => localStorage.setItem("mdt_layout", JSON.stringify({ v: 2, wide: null, split: 0.5, ...v })), views);
  await setup?.(page);
  await page.goto(base);
  await page.waitForSelector("#app.is-ready");
  const b = page.locator(".notification-popup.open button", { hasText: "Mark as Read" });
  await b.click({ timeout: 2500 }).catch(() => {});
  return page;
}
const count = (page, path) => page.asked.filter((p) => p === path).length;
const popup = (page) => page.locator(".hist-popup");
const shut = async (page) => { await page.click(".hist-popup .tstat-close"); await popup(page).waitFor({ state: "detached" }); };
async function press(page, locator, ms) {
  const b = await locator.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

async function taps() {
  const page = await open({ left: "locks", right: "sensors" });
  await page.waitForTimeout(4000);
  check(!count(page, "/app-history.js") && !count(page, "/history"), "the dashboard loads and refreshes without the history");
  const row = (name) => page.locator('.pane[data-view="locks"] .quick-lock-row', { hasText: name }).first();
  await row("Front Door").locator(".quick-fav-name").click();
  await page.waitForSelector(".hist-day");
  check(count(page, "/app-history.js") === 1 && count(page, "/history") === 1, "a tap on a lock reads its history once");
  check((await popup(page).innerText()).includes("Front Door"), "and names the lock");
  await page.waitForTimeout(3000);
  check(count(page, "/history") === 1, "an open history asks nothing more");
  await page.mouse.click(20, 20);
  check(!(await popup(page).count()), "a tap outside closes it");
  await row("Main Garage").locator(".quick-fav-name").click();
  await page.waitForSelector(".hist-day");
  check(count(page, "/app-history.js") === 1 && /^(Once|Twice|\d+ times|Open|Not opened)/.test(await page.locator(".hist-day-head span").first().innerText()), "a garage door has one too, and the file is read once");
  await page.keyboard.press("Escape");
  check(!(await popup(page).count()), "Escape closes it");
  const sent = page.asked.filter((p) => p.startsWith("/cmd")).length;
  await row("Garage Entry").locator('button:has-text("Lock")').first().click();
  await page.waitForTimeout(300);
  check(page.asked.filter((p) => p.startsWith("/cmd")).length === sent + 1 && !(await popup(page).count()), "the buttons on a card still only do their own job");
  await page.locator('.sensor-card--contact .sensor-card-name').first().click();
  await page.waitForSelector(".hist-day");
  check(true, "a door sensor opens its history");
  await shut(page);
  await page.locator('.sensor-card--motion .sensor-card-name').first().click();
  await page.waitForTimeout(200);
  check(!(await popup(page).count()), "other sensors do not");
  await page.locator(".sensor-card--contact .sensor-card-name").first().click();
  await page.waitForSelector(".hist-day");
  await page.evaluate(() => __MLD.closeFloatingPanels());
  check(!(await popup(page).count()), "it closes with the other windows when the screensaver starts");
  check(!page.errors.length, "no page errors: " + page.errors.join("; "));
  await page.context().close();
}

async function smallCards() {
  // Room 11 with its lock as a small card, and room 1 with its thermostat.
  const page = await open({ left: "rooms", right: "room", room: 11 }, async (page) => {
    await page.route(/\/data(\?|$)/, async (r) => {
      const res = await r.fetch();
      const d = await res.json();
      d.config.roomCards = { 11: ["k3001:1x1"], 1: ["t1001:1x1"] };
      await r.fulfill({ response: res, json: d });
    });
  });
  const cmds = () => page.asked.filter((p) => p.startsWith("/cmd")).length;
  const lock = page.locator(".room-view .quick-lock-row.fav-size-compact");
  await page.waitForFunction(() => globalThis.__MLD.drawNow);
  await press(page, lock, 800);
  await page.locator(".jfn-panel button", { hasText: "History" }).click();
  await page.waitForSelector(".hist-day");
  check(cmds() === 0, "holding a small lock leads to its history and does not unlock it");
  await shut(page);
  await press(page, lock, 60);
  await page.waitForSelector(".pin-pad-popup.open");
  check(!(await popup(page).count()), "a tap on a small lock still unlocks it, after the PIN");
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelector(".pin-pad-popup.open")?.classList.remove("open"));
  await page.locator(".rooms .room .room-title", { hasText: "Living Room" }).first().click();
  const tstat = page.locator(".room-view .quick-fav-tstat.fav-size-compact");
  await press(page, tstat, 60);
  await page.click(".tstat-popup.open .tstat-history");
  await page.waitForSelector(".hist-line");
  check(!(await page.locator(".tstat-popup.open").count()), "a tap on a small thermostat opens its controls, which lead to the history");
  await shut(page);
  await press(page, tstat, 800);
  await page.locator(".jfn-panel button", { hasText: "History" }).click();
  await page.waitForSelector(".hist-line");
  check(!(await page.locator(".tstat-popup.open").count()), "and so does a hold");
  await shut(page);
  check(!page.errors.length, "no page errors on small cards: " + page.errors.join("; "));
  await page.context().close();
}

async function words() {
  const H = 3600000;
  const today = Date.parse("2026-12-27T05:00:00Z"); // midnight in New York
  const at = (h, m = 0) => today + h * H + m * 60000;
  const frame = { ok: true, now: at(16), tz: "America/New_York", yesterday: today - 24 * H, today, tomorrow: today + 24 * H, from: today - 24 * H, temps: [] };
  let answer = null;
  // The weather: 30 degrees at midnight and one more every hour.
  const asked = [];
  let sky = { time: Array.from({ length: 96 }, (_, i) => today / 1000 + (i - 24) * 3600), temperature_2m: Array.from({ length: 96 }, (_, i) => 30 + ((i + 24) % 48) % 24) };
  const page = await open({ left: "locks", right: "thermostats" }, async (page) => {
    await page.route(/\/history\?/, (r) => (answer ? r.fulfill({ json: answer }) : r.fulfill({ status: 500, json: { ok: false } })));
    await page.route("**/api.open-meteo.com/**", (r) => { asked.push(new URL(r.request().url()).searchParams); return sky ? r.fulfill({ json: { hourly: sky } }) : r.abort(); });
  });
  const lock = page.locator('.pane[data-view="locks"] .quick-lock-row', { hasText: "Front Door" }).first().locator(".quick-fav-name");
  const lines = () => page.locator(".hist-list li").evaluateAll((l) => l.filter((x) => x.dataset.at).map((x) => [...x.children].map((c) => c.textContent).filter(Boolean).join("|")));

  await lock.click();
  await page.waitForSelector(".hist-body .ghost-btn");
  check((await popup(page).innerText()).includes("could not give"), "a failed read says so");
  answer = { ...frame, state: "lock", current: "locked", before: "locked", events: [
    [at(-2), "lock", "unlocked", "Front Door was unlocked by Sam"], [at(1), "lock", "locked", "Front Door was locked"],
    [at(8), "lock", "unlocked", "Front Door was unlocked by Dana [physical]"], [at(8, 1), "lock", "unlocked"], [at(8, 12), "lock", "locked", "Front Door was locked [digital]"],
  ] };
  await page.click(".hist-body .ghost-btn");
  await page.waitForSelector(".hist-day");
  const heads = () => page.locator(".hist-day-head span").allInnerTexts();
  const flat = async (sel) => (await page.locator(sel).evaluate((n) => [...n.children].map((c) => c.textContent).join("|")));
  const boxes = (q) => page.locator(q).evaluateAll((l) => l.map((n) => { const [b, r] = [n, n.closest(".hist-ribbon")].map((e) => e.getBoundingClientRect()); return [(b.left - r.left) / r.width, b.width / r.width]; }));
  check(await flat(".hist-hero") === "Locked|for 7 h 48 min, last unlocked by Dana", "the top says how it is now, for how long, and who was last: " + await flat(".hist-hero"));
  check((await heads()).join(" / ") === "Once, 1 h 12 min in all / Once, 2 h in all", "each day adds up its own time: " + (await heads()).join(" / "));
  check((await lines()).join(" / ") === "8:12 AM|Locked from an app or automation / 8:00 AM|Unlocked by Dana|12 min / 1:00 AM|Locked / 10:00 PM|Unlocked by Sam|3 h", "the list is newest first, says who, and skips repeats: " + (await lines()).join(" / "));
  const [night, , late] = await boxes(".hist-piece");
  check(Math.abs(night[0]) < 0.003 && Math.abs(night[1] - 1 / 24) < 0.005 && Math.abs(late[0] - 22 / 24) < 0.005, "a door left unlocked overnight runs to the end of one day and from the start of the next: " + [night, late]);
  check(Math.abs((await boxes(".hist-known"))[0][1] - 16 / 24) < 0.005, "today is filled up to now");
  await page.locator(".hist-piece").nth(1).click();
  check(await flat(".hist-tip") === "8:00 AM – 8:12 AM|12 min, by Dana", "a tap on an opening reads it: " + await flat(".hist-tip"));
  check((await page.locator(".hist-list li.is-picked").innerText()).startsWith("8:00 AM"), "and marks its row");
  await page.locator(".hist-piece").nth(1).click();
  check(!(await page.locator(".hist-tip").isVisible()) && !(await page.locator(".is-picked").count()), "a second tap lets go of it");
  await page.locator(".hist-list li").last().click();
  check(await page.locator(".hist-piece").nth(2).evaluate((b) => b.classList.contains("is-picked")), "a tap on a row marks its place");
  await shut(page);

  answer = { ...frame, state: "lock", current: "locked", events: [] };
  await lock.click();
  await page.waitForSelector(".hist-day");
  check((await page.locator(".hist-side").innerText()).includes("Nothing happened yet") && !(await page.locator(".hist-piece").count()), "a quiet day says so");
  await shut(page);

  answer = { ...frame, state: "lock", current: "locked", before: null, events: [[at(15), "lock", "locked"], [at(15, 20), "lock", "unlocked"], [at(15, 25), "lock", "locked"]] };
  await lock.click();
  await page.waitForSelector(".hist-piece");
  check((await heads()).join(" / ") === "Once, 5 min in all / The hub has nothing from this day" && (await page.locator(".hist-side").innerText()).includes("nothing about this device from before 3:00 PM"), "where the hub's events begin later, nothing is claimed about the time before: " + (await heads()).join(" / "));
  await shut(page);
  answer = { ...answer, before: "locked", events: answer.events.slice(0, 1) };
  await lock.click();
  await page.waitForSelector(".hist-day");
  check((await heads()).join(" / ") === "Not unlocked / Not unlocked" && !(await page.locator(".hist-piece").count()), "a state reported again is not a change: " + (await heads()).join(" / "));
  await shut(page);

  answer = { ...frame, rise: at(7, 20), set: at(16, 35), state: "lock", current: "locked", before: "locked", events: [600, 603, 606].flatMap((m) => [[at(0, m), "lock", "unlocked"], [at(0, m + 1), "lock", "locked"]]) };
  await lock.click();
  await page.waitForSelector(".hist-piece");
  await page.locator(".hist-piece").first().click();
  check(await page.locator(".hist-piece").count() === 1 && (await flat(".hist-tip")).includes("3 times, 3 min"), "openings too close to draw apart share a piece that counts them");
  const bands = await page.locator(".hist-known").evaluateAll((l) => l.map((n) => [parseFloat(getComputedStyle(n).backgroundSize), n.closest(".hist-ribbon").clientWidth, getComputedStyle(n).backgroundImage.includes("gradient")]));
  check(bands.length === 2 && bands.every(([a, b, c]) => c && Math.abs(a - b) <= 1), "night and day are drawn over the whole clock, also for a day that is not over: " + bands);
  await page.setViewportSize({ width: 800, height: 1100 });
  await page.waitForFunction(() => { const [g, s] = [".hist-graph", ".hist-side"].map((q) => document.querySelector(q).getBoundingClientRect()); return s.top >= g.bottom; });
  check(await page.locator(".hist-panel").evaluate((n) => n.scrollWidth <= n.clientWidth), "an upright tablet gets the list under the graph");
  await page.setViewportSize({ width: 1280, height: 800 });
  await shut(page);

  answer = { ...frame, from: at(2), state: "thermostatOperatingState", current: "heating", temps: [[at(2), 66], [at(6), 65.5], [at(9), 70]], events: [
    [at(6), "heatingSetpoint", "67"], [at(6, 1), "heatingSetpoint", "70.0"], [at(6, 2), "thermostatOperatingState", "heating"], [at(9), "thermostatOperatingState", "idle"],
    [at(12), "thermostatMode", "auto"], [at(15, 30), "thermostatOperatingState", "heating"],
  ] };
  await page.locator(".quick-fav-tstat .quick-fav-tstat-state-txt").first().click();
  await page.waitForSelector(".hist-line");
  const titles = async () => (await page.locator(".hist-title").allTextContents()).join(" / ");
  await page.waitForSelector(".hist-air");
  check(await titles() === "Inside / Heating 3 h 28 min today, none yesterday / Outside", "a thermostat shows inside, its heating and outside: " + await titles());
  check(asked.length === 1 && asked[0].get("latitude") === "40.71" && asked[0].get("temperature_unit") === "fahrenheit", "the weather is asked for once, only for a thermostat");
  check((await page.locator(".hist-word").allInnerTexts()).sort().join() === "30°,53°,65.5°,70°,Forecast,Target 70°", "the graphs name their highs and lows, the target and the forecast: " + (await page.locator(".hist-word").allInnerTexts()).sort());
  const hours = await page.locator(".hist-hours").evaluateAll((l) => l.map((n) => Number(n.getAttribute("height"))));
  check(hours.length === 4 && Math.abs(hours[0] / hours[1] - 58 / 60) < 0.01 && Math.abs(hours[3] / hours[1] - 0.5) < 0.01, "each hour's bar is as tall as the time it ran: " + hours);
  check((await lines()).slice(0, 4).join(" / ") === "3:30 PM|Heating|30 min so far / 12:00 PM|Mode set to auto / 6:02 AM|Heating|2 h 58 min / 6:01 AM|Heat set to 70°", "setpoint steps are one change: " + (await lines()).join(" / "));
  check((await page.locator(".hist-side").innerText()).includes("only the time from 2:00 AM"), "a history cut short says where it starts");
  const plot = await page.locator(".hist-plot").boundingBox();
  await page.mouse.move(plot.x + plot.width * (7 / 24), plot.y + 40);
  const read = await flat(".hist-tip");
  check(/^(6:5\d|7:0\d) AM\|Inside 67(\.\d)?°, heating, target 70°\|Outside 37°$/.test(read), "pointing at the day reads all three at that moment: " + read);
  await page.mouse.move(plot.x + plot.width * (20 / 24), plot.y + 40);
  check(/^(7:5\d|8:0\d) PM\|Outside 50° expected$/.test(await flat(".hist-tip")), "and later today only what is expected outside: " + await flat(".hist-tip"));
  check((await page.locator(".hist-list .hist-none").last().innerText()).includes("has nothing from this day"), "a day that was not read says so");
  await shut(page);
  await page.locator(".quick-fav-tstat .quick-fav-tstat-state-txt").first().click();
  await page.waitForSelector(".hist-air");
  check(asked.length === 1, "a second look uses the same weather");
  await shut(page);
  await page.evaluate(() => { __MLD.housePlace().lat = null; });
  await page.locator(".quick-fav-tstat .quick-fav-tstat-state-txt").first().click();
  await page.waitForSelector(".hist-line");
  check((await titles()).endsWith("set the hub's location in Hubitat.") && !(await page.locator(".hist-air").count()) && asked.length === 1, "without a location the other graphs stay: " + await titles());
  await shut(page);
  sky = null;
  await page.evaluate(() => { __MLD.housePlace().lat = 1; });
  await page.locator(".quick-fav-tstat .quick-fav-tstat-state-txt").first().click();
  await page.waitForFunction(() => /not available/.test(document.querySelector(".hist-popup")?.textContent));
  check(await page.locator(".hist-line").count() > 0, "nor does a weather service that fails take them away");
  check(!page.errors.length, "no page errors in the window: " + page.errors.join("; "));
  await page.context().close();
}

try {
  const runs = await Promise.allSettled([taps(), smallCards(), words()]);
  for (const r of runs) if (r.reason) { failures++; console.error("FAIL:", r.reason.message); }
} finally {
  await browser.close();
  server.kill();
}
if (failures) { console.error(`\n${failures} history check(s) failed.`); process.exit(1); }
console.log("\nAll history checks passed.");
