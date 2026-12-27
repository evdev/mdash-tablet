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
  await page.waitForSelector(".hist-total");
  check(count(page, "/app-history.js") === 1 && count(page, "/history") === 1, "a tap on a lock reads its history once");
  check((await popup(page).innerText()).includes("Front Door"), "and names the lock");
  await page.waitForTimeout(3000);
  check(count(page, "/history") === 1, "an open history asks nothing more");
  await page.mouse.click(20, 20);
  check(!(await popup(page).count()), "a tap outside closes it");
  await row("Main Garage").locator(".quick-fav-name").click();
  await page.waitForSelector(".hist-total");
  check(count(page, "/app-history.js") === 1 && /^(Opened|Not opened)/.test(await page.locator(".hist-total").innerText()), "a garage door has one too, and the file is read once");
  await page.keyboard.press("Escape");
  check(!(await popup(page).count()), "Escape closes it");
  const sent = page.asked.filter((p) => p.startsWith("/cmd")).length;
  await row("Garage Entry").locator('button:has-text("Lock")').first().click();
  await page.waitForTimeout(300);
  check(page.asked.filter((p) => p.startsWith("/cmd")).length === sent + 1 && !(await popup(page).count()), "the buttons on a card still only do their own job");
  await page.locator('.sensor-card--contact .sensor-card-name').first().click();
  await page.waitForSelector(".hist-total");
  check(true, "a door sensor opens its history");
  await shut(page);
  await page.locator('.sensor-card--motion .sensor-card-name').first().click();
  await page.waitForTimeout(200);
  check(!(await popup(page).count()), "other sensors do not");
  await page.locator(".sensor-card--contact .sensor-card-name").first().click();
  await page.waitForSelector(".hist-total");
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
  await press(page, lock, 800);
  await page.waitForSelector(".hist-total");
  check(cmds() === 0, "holding a small lock opens its history and does not unlock it");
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
  await page.waitForSelector(".hist-line");
  check(!(await page.locator(".tstat-popup.open").count()), "and a hold opens it directly");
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
  const page = await open({ left: "locks", right: "thermostats" }, (page) => page.route(/\/history\?/, (r) => (answer ? r.fulfill({ json: answer }) : r.fulfill({ status: 500, json: { ok: false } }))));
  const lock = page.locator('.pane[data-view="locks"] .quick-lock-row', { hasText: "Front Door" }).first().locator(".quick-fav-name");
  const lines = () => page.locator(".hist-list li").evaluateAll((l) => l.map((x) => [...x.children].map((c) => c.textContent).filter(Boolean).join("|")));

  await lock.click();
  await page.waitForSelector(".hist-body .ghost-btn");
  check((await popup(page).innerText()).includes("could not give"), "a failed read says so");
  answer = { ...frame, state: "lock", current: "locked", events: [
    [at(-2), "lock", "unlocked", "Front Door was unlocked by Sam"], [at(1), "lock", "locked", "Front Door was locked"],
    [at(8), "lock", "unlocked", "Front Door was unlocked by Dana [physical]"], [at(8, 1), "lock", "unlocked"], [at(8, 12), "lock", "locked", "Front Door was locked [digital]"],
  ] };
  await page.click(".hist-body .ghost-btn");
  await page.waitForSelector(".hist-total");
  check(await page.locator(".hist-total").innerText() === "Unlocked once, 1 h 12 min in all", "the total counts the time since midnight: " + await page.locator(".hist-total").innerText());
  check((await lines()).join(" / ") === "8:12 AM|Locked from an app or automation / 8:00 AM|Unlocked by Dana|12 min / 1:00 AM|Locked", "the list is newest first, says who, and skips repeats: " + (await lines()).join(" / "));
  const night = await page.evaluate(() => { const [b, t] = [".hist-bar", ".hist-plot"].map((q) => document.querySelector(q).getBoundingClientRect()); return [b.left - t.left, b.width / t.width]; });
  check(Math.abs(night[0]) < 1 && Math.abs(night[1] - 1 / 18) < 0.005, "a door left unlocked overnight is drawn from midnight, and today ends at the next mark: " + night);
  await page.locator(".hist-bar").nth(1).click();
  check(await page.locator(".hist-read").innerText().then((t) => t.replace(/\s+/g, " ")) === "8:00 AM – 8:12 AM 12 min, by Dana", "a tap on a bar reads it: " + await page.locator(".hist-read").innerText());
  check((await page.locator(".hist-list li.is-picked").innerText()).startsWith("8:00 AM"), "and marks its row");
  await page.locator(".hist-list li").last().click();
  check(await page.locator(".hist-bar").first().evaluate((b) => b.classList.contains("is-picked")), "a tap on a row marks its bar");
  await page.click('.hist-days button:text-is("Yesterday")');
  check((await lines()).join() === "10:00 PM|Unlocked by Sam|3 h", "yesterday is one tap away: " + (await lines()).join());
  await shut(page);

  answer = { ...frame, state: "lock", current: "locked", events: [] };
  await lock.click();
  await page.waitForSelector(".hist-total");
  check((await page.locator(".hist-body").innerText()).includes("Nothing happened yet today") && !(await page.locator(".hist-bar").count()), "a quiet day says so");
  await shut(page);

  answer = { ...frame, state: "lock", current: "locked", events: [600, 603, 606].flatMap((m) => [[at(0, m), "lock", "unlocked"], [at(0, m + 1), "lock", "locked"]]) };
  await lock.click();
  await page.waitForSelector(".hist-bar");
  await page.locator(".hist-bar").first().click();
  check(await page.locator(".hist-bar").count() === 1 && (await page.locator(".hist-read").innerText()).includes("3 times, 3 min"), "openings too close to draw apart share a bar that counts them");
  await shut(page);

  answer = { ...frame, from: at(2), state: "thermostatOperatingState", current: "heating", temps: [[at(2), 66], [at(6), 65.5], [at(9), 70]], events: [
    [at(6), "heatingSetpoint", "67"], [at(6, 1), "heatingSetpoint", "70.0"], [at(6, 2), "thermostatOperatingState", "heating"], [at(9), "thermostatOperatingState", "idle"],
    [at(12), "thermostatMode", "auto"], [at(15, 30), "thermostatOperatingState", "heating"],
  ] };
  await page.locator(".quick-fav-tstat .quick-fav-tstat-state-txt").first().click();
  await page.waitForSelector(".hist-total");
  check(await page.locator(".hist-total").innerText() === "Heating for 3 h 28 min, 65.5° to 70°", "a thermostat adds up its heating: " + await page.locator(".hist-total").innerText());
  check((await lines()).join(" / ") === "3:30 PM|Heating|30 min so far / 12:00 PM|Mode set to auto / 6:02 AM|Heating|2 h 58 min / 6:01 AM|Heat set to 70°", "setpoint steps are one change: " + (await lines()).join(" / "));
  check((await page.locator(".hist-body").innerText()).includes("only the time from 2:00 AM"), "a history cut short says where it starts");
  const plot = await page.locator(".hist-plot").boundingBox();
  await page.mouse.move(plot.x + plot.width * (7 / 18), plot.y + 40);
  const read = await page.locator(".hist-read").textContent();
  check(/^65.5°Heating · target 70° · (6:5\d|7:0\d) AM$/.test(read), "pointing at the day reads that moment: " + read);
  await page.click('.hist-days button:text-is("Yesterday")');
  check((await page.locator(".hist-body").innerText()).includes("no longer has this day"), "a day that was not read says so");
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
