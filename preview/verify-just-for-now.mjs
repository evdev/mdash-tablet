// "Just for now" on the tablet: which presses open it, what it asks of the hub, and what it shows
// while something is temporary. The endings themselves are the hub's, and are checked by
// verify-hub-regressions.groovy. Needs `npm run build` and Playwright.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.VERIFY_PORT || 5397);
const TZ = "America/New_York";
const PIN = "5678";
const { chromium } = createRequire(import.meta.url)("playwright");
let failures = 0;
function check(ok, what) {
  if (ok) console.log("ok:", what);
  else { failures++; console.error("FAIL:", what); }
}
const server = spawn("node", ["preview/server.mjs"], { cwd: root, env: { ...process.env, TZ, PREVIEW_STILL: "1", PORT: String(PORT) }, stdio: "ignore" });
const base = `http://localhost:${PORT}/`;
for (let i = 0; i < 40; i++) {
  if (await fetch(base).then((r) => r.ok, () => false)) break;
  await new Promise((r) => setTimeout(r, 150));
}
const browser = await chromium.launch();
const hub = (path, body) => fetch(base + path, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.text()).then((t) => (t ? JSON.parse(t) : null));
const data = () => hub("data");
const device = async (list, id) => (await data())[list].find((d) => d.i === id);
const jump = (ms) => hub("preview/now?ms=" + ms);

async function open(views, { tip } = {}) {
  await hub("now", { do: "all" });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "en-US", timezoneId: TZ });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.errors = [];
  page.sent = [];
  page.asked = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("request", (r) => {
    page.asked.push(new URL(r.url()).pathname);
    if (r.url().endsWith("/now")) page.sent.push(r.postDataJSON());
  });
  await page.route("**/api.open-meteo.com/**", (r) => r.abort());
  await page.route("**127.0.0.1:1984/**", (r) => r.fulfill({ contentType: "text/html", body: "" }));
  await page.addInitScript(([v, t]) => {
    localStorage.setItem("mdt_layout", JSON.stringify({ v: 2, wide: null, split: 0.5, ...v }));
    if (!t && !localStorage.getItem("mdt_now_tip")) localStorage.setItem("mdt_now_tip", "1");
  }, [views, tip]);
  await page.goto(base);
  await page.waitForSelector("#app.is-ready");
  await page.locator(".notification-popup.open button", { hasText: "Mark as Read" }).click({ timeout: 2500 }).catch(() => {});
  await page.waitForFunction(() => globalThis.__MLD.drawNow);
  return page;
}
// Presses, waits, slides and lets go.
async function hold(page, locator, { slide = 0, down = 0, release = true } = {}) {
  await locator.scrollIntoViewIfNeeded();
  const b = await locator.boundingBox();
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(550);
  if (slide || down) await page.mouse.move(x + slide, y + down, { steps: 8 });
  if (release) await page.mouse.up();
}
const panel = (page) => page.locator(".jfn-panel.on");
const big = (page) => panel(page).locator(".jfn-big").innerText();
const last = (page) => page.sent[page.sent.length - 1];
async function pin(page, digits = PIN) {
  await page.waitForSelector(".pin-pad-popup.open");
  for (const d of digits) await page.locator(".pin-pad-popup .pin-key", { hasText: new RegExp(`^${d}$`) }).click();
  await page.keyboard.press("Enter");
}
const settle = (page) => page.waitForTimeout(700);
const near = (a, b, slack = 3000) => Math.abs(a - b) < slack;

async function quiet() {
  const page = await open({ left: "rooms", right: "favorites" }, { tip: true });
  check(page.asked.filter((p) => p === "/app-now.js").length === 1, "the file is read once, after the dashboard is ready");
  check(!page.sent.length && !(await page.locator(".jfn-dock.show").count()), "nothing is asked, and no bar shows, while nothing is temporary");
  await page.waitForSelector(".jfn-tip");
  check(true, "a tip shows on a tablet that has not seen it");
  await page.mouse.click(640, 95);
  check(!(await page.locator(".jfn-tip").count()), "and goes at the first touch");
  await page.reload();
  await page.waitForFunction(() => globalThis.__MLD?.drawNow);
  await page.waitForTimeout(3200);
  check(!(await page.locator(".jfn-tip").count()), "and does not come back");
  check(!page.errors.length, "no page errors: " + page.errors.join("; "));
  await page.context().close();
}

async function rooms() {
  const page = await open({ left: "rooms", right: "locks" });
  const { devices } = await data();
  const card = page.locator('.room[data-room-id="7"]');
  const mine = devices.filter((d) => d.r === 7);
  const allIs = async (s) => (await data()).devices.filter((d) => d.r === 7).every((d) => d.s === s);
  await card.locator(".btn-on").click();
  await settle(page);
  check(await allIs(1) && !page.sent.length && !(await panel(page).count()), "a tap on a room's On works as before");
  await card.locator(".btn-off").click();
  await settle(page);
  await hold(page, card.locator(".btn-on"));
  check((await big(page)) === "30 min" && (await panel(page).innerText()).includes("then all off"), "holding it without sliding leaves the panel open, at half an hour");
  await page.keyboard.press("Escape");
  check(!(await panel(page).count()) && !page.sent.length, "Escape closes it, and nothing was sent");
  await hold(page, card.locator(".btn-on"), { slide: 34, release: false });
  check((await big(page)) === "45 min", "sliding right makes it longer");
  await page.mouse.up();
  await settle(page);
  check(last(page)?.kind === "room" && last(page).set === "on" && near(last(page).ms, 45 * 60000), "letting go sends it");
  check(await allIs(1) && (await card.locator(".jfn-pill").innerText()).includes("45 min"), "the lights are on, and the card says for how long");
  check((await page.locator(".jfn-chip").innerText()).includes("Backyard lights"), "the bar lists it");
  const sent = page.sent.length;
  await hold(page, card.locator(".btn-off"), { slide: 60, down: -125 });
  await hold(page, card.locator(".jfn-pill"), { release: true }).catch(() => {});
  await settle(page);
  check(page.sent.length === sent, "pulling away cancels");
  await page.keyboard.press("Escape");
  await jump(46 * 60000);
  await page.evaluate(() => globalThis.__MLD.refresh());
  await settle(page);
  check(await allIs(0) && !(await card.locator(".jfn-pill").count()) && !(await page.locator(".jfn-dock.show").count()), "at the end everything about it goes away");
  await hub("cmd?id=" + mine[0].i + "&c=on");
  await page.evaluate(() => globalThis.__MLD.refresh());
  await settle(page);
  await hold(page, card.locator(".btn-off"));
  const text = await panel(page).innerText();
  check(text.includes("Save current state") && text.includes("back to how it was"), "a room's lights go back one by one, and their state can be saved from the panel");
  check(await panel(page).locator("button", { hasText: "Restore saved state" }).isDisabled(), "with nothing saved there is nothing to restore");
  await page.route("**/now", (r) => r.abort());
  await panel(page).locator(".jfn-go").click();
  await page.waitForTimeout(900);
  check((await page.locator("#status").innerText()).includes("The hub did not answer") && !(await card.locator(".jfn-pill").count()) && !(await allIs(0)), "without an answer the card goes back, and a message stays to say so");
  await page.unroute("**/now");
  await hold(page, card.locator(".btn-off"));
  await panel(page).locator("button", { hasText: "Save current state" }).click();
  await settle(page);
  check(!!(await data()).snapshots["room:7"], "saving a room's state works");
  check(!page.errors.length, "no page errors: " + page.errors.join("; "));
  await page.context().close();
}

async function locks() {
  await hub("cmd?id=3001&c=lock");
  const page = await open({ left: "locks", right: "sensors" });
  const row = (id) => page.locator(`.pane [data-history="lock:${id}"]`).first();
  const unlock = row(3001).locator(".quick-lock-btn").nth(1);
  await hold(page, unlock);
  check((await big(page)) === "One entry", "a lock with a door sensor starts at one entry");
  await panel(page).locator(".jfn-go").click();
  await pin(page, "9999");
  await settle(page);
  check((await device("locks", 3001)).lk === 1, "a wrong PIN leaves it locked");
  await pin(page);
  await settle(page);
  check(last(page).entry === true && (await device("locks", 3001)).lk === 0, "with the PIN it unlocks for one entry");
  check((await row(3001).locator(".jfn-pill").innerText()).includes("one entry"), "and says so");
  await hub("preview/now?sensor=2101&v=open");
  await page.evaluate(() => globalThis.__MLD.refresh());
  await settle(page);
  check((await row(3001).locator(".jfn-pill").innerText()).includes("locks when it closes"), "while the door is open it waits");
  await row(3001).locator(".jfn-pill").click();
  await panel(page).locator("button", { hasText: "Lock now" }).click();
  await page.waitForTimeout(500);
  check((await page.locator("#status").innerText()).includes("locks when the door closes") && (await device("locks", 3001)).lk === 0, "Lock now waits for the door too, and says so");
  await hub("preview/now?sensor=2101&v=closed");
  await jump(6000);
  await page.evaluate(() => globalThis.__MLD.refresh());
  await settle(page);
  check((await device("locks", 3001)).lk === 1 && !(await row(3001).locator(".jfn-pill").count()), "after the door has closed it locks");
  await hold(page, row(3002).locator(".quick-lock-btn").nth(1));
  check((await big(page)) === "15 min" && !(await panel(page).innerText()).includes("Morning"), "another lock starts at 15 minutes, with an hour at most");
  await page.keyboard.press("Escape");

  // Pressing while the lock turns.
  await page.route("**/cmd?**", async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue(); });
  const other = row(3002);
  await hub("cmd?id=3002&c=unlock&pin=" + PIN);
  await page.evaluate(() => globalThis.__MLD.refresh());
  await settle(page);
  await other.locator(".quick-lock-btn").nth(0).click();
  await page.waitForTimeout(200);
  await other.locator(".quick-lock-btn").nth(1).click();
  await pin(page);
  await page.waitForTimeout(300);
  check(await other.locator(".quick-lock-btn").nth(1).evaluate((b) => b.classList.contains("active")), "a press while the lock is moving is remembered, and shows");
  await page.waitForFunction(() => !globalThis.__MLD.locks.find((l) => l.i === 3002).lk, null, { timeout: 12000 });
  await page.waitForTimeout(1800);
  const cmds = page.asked.filter((p) => p === "/cmd").length;
  check(cmds === 2 && (await device("locks", 3002)).lk === 0, "and goes out once it is there");
  check(!page.errors.length, "no page errors: " + page.errors.join("; "));
  await page.context().close();
}

async function garage() {
  await hub("cmd?id=3101&c=close");
  const page = await open({ left: "locks", right: null });
  const row = page.locator('.pane [data-history="garage:3101"]').first();
  await hold(page, row.locator(".quick-lock-btn").nth(1));
  check((await big(page)) === "15 min" && (await panel(page).innerText()).includes("reminds you to close it"), "a garage door gets a reminder, and is not closed by itself");
  await panel(page).locator(".jfn-go").click();
  await pin(page);
  await settle(page);
  check((await device("garageDoors", 3101)).st === "open", "it opens with the PIN");
  await jump(16 * 60000);
  await page.evaluate(() => globalThis.__MLD.refresh());
  await page.waitForSelector(".notification-popup.open .jfn-act");
  check((await page.locator(".notification-popup.open").innerText()).includes("Main Garage is still open"), "the reminder says which door");
  await page.locator(".notification-popup.open .jfn-act", { hasText: "Close it" }).click();
  await settle(page);
  check((await device("garageDoors", 3101)).st === "closed" && !(await page.locator(".jfn-dock.show").count()), "and closes it at a press");
  check(!page.errors.length, "no page errors: " + page.errors.join("; "));
  await page.context().close();
}

async function others() {
  const page = await open({ left: "lights", right: "thermostats" });
  await hub("cmd?id=1&c=setLevel&v=60");
  // An hour from now, so that it falls inside two hours.
  const at = new Date(Date.now() + 60 * 60000).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
  const made = await hub("schedules/save", { name: "Evening test", enabled: true, trigger: { kind: "daily", when: "clock", time: at, days: [] }, action: { target: "lights", states: [{ id: 1, on: true, level: 20 }] } });
  check(made.ok, "a schedule was made for the check");
  await page.evaluate(() => globalThis.__MLD.refresh());
  await settle(page);
  const tile = page.locator('.tile[data-id="1"]').first();
  if (!(await tile.isVisible())) await page.locator(".light-room", { has: page.locator('.tile[data-id="1"]') }).locator(".room-collapse").click();
  await hold(page, tile.locator(".tile-bulb"), { slide: 6 * 30, release: false });
  await page.mouse.up();
  await settle(page);
  check(last(page).kind === "light" && last(page).set === "on" && !(await page.locator(".pop.open, .color-popup.open").count()), "holding a light's bulb asks how long, and nothing else opens");
  await tile.locator(".jfn-pill").click();
  await settle(page);
  const rail = panel(page).locator(".jfn-rail");
  await rail.focus();
  for (let i = 0; i < 12 && !(await big(page)).startsWith("2 h"); i++) await page.keyboard.press((await rail.getAttribute("aria-valuenow")) > 8 ? "ArrowLeft" : "ArrowRight");
  check((await panel(page).innerText()).includes("Evening test changes it at"), "the panel names a schedule that comes in between");
  await panel(page).locator("button", { hasText: "Skip it once" }).click();
  await settle(page);
  check((await data()).schedules.find((s) => s.name === "Evening test").skipAt > 0 && (await panel(page).innerText()).includes("then on at 20%"), "which can be skipped once, and then sets the end");
  await panel(page).locator("button", { hasText: "Undo" }).click();
  await settle(page);
  check(!(await data()).schedules.find((s) => s.name === "Evening test").skipAt, "and that can be undone");
  await panel(page).locator(".jfn-go").click();
  await settle(page);

  await page.locator(".jfn-more").click();
  await settle(page);
  const lane = page.locator(".jfn-dock .jfn-track:not(.axis, .sched)").first();
  check((await lane.innerText()).includes("Evening test takes over"), "the coming hours show who takes over");
  const grip = await lane.locator(".jfn-grip").boundingBox();
  const track = await lane.boundingBox();
  await page.mouse.move(grip.x + 28, grip.y + 20);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width / 8, grip.y + 20, { steps: 6 });
  await page.mouse.up();
  await settle(page);
  check(last(page).do === "change" && near(last(page).ms, 30 * 60000, 3 * 60000), "its end can be dragged");
  await page.locator(".jfn-sched", { hasText: "Evening test" }).click();
  await settle(page);
  check(await page.locator(".jfn-sched.off", { hasText: "Skipped once" }).count() === 1, "and a tap on a schedule skips it once");

  const up = page.locator('[data-history="tstat:1001"] .quick-fav-step').first();
  if (await up.count()) {
    const before = await device("thermostats", 1001);
    const key = { heat: "hsp", cool: "csp" }[before.tm];
    if (key) {
      await hold(page, up);
      check((await panel(page).innerText()).includes("then back to " + before[key] + "°"), "a thermostat goes back to its setpoint");
      await panel(page).locator(".jfn-go").click();
      await settle(page);
      check((await device("thermostats", 1001))[key] !== before[key], "and changes until then");
      await page.locator(".jfn-dock button", { hasText: "Put everything back" }).click();
      await settle(page);
      check((await device("thermostats", 1001))[key] === before[key] && !(await page.locator(".jfn-chip").count()), "everything can be put back at once");
    }
  }
  check(!page.errors.length, "no page errors: " + page.errors.join("; "));
  await page.context().close();
}

async function settings() {
  const page = await open({ left: "blinds", right: "scheduling" });
  const row = page.locator(".sched-row", { hasText: "Evening test" });
  if ((await data()).schedules.find((s) => s.name === "Evening test").skipAt) await row.locator("button", { hasText: "Undo skip" }).click();
  await settle(page);
  await row.locator("button", { hasText: "Skip next time" }).click();
  await settle(page);
  check((await row.innerText()).includes("Then runs as usual"), "the Scheduler can skip the next run, and says so");
  const shade = page.locator('.shade-tile[data-id="5001"]').first();
  await hub("cmd?id=5001&c=setPosition&v=40");
  await page.evaluate(() => globalThis.__MLD.refresh());
  await settle(page);
  await hold(page, shade.locator(".shade-btn", { hasText: "Close" }));
  check((await panel(page).innerText()).includes("then back to 40%"), "a blind goes back to where it was");
  await panel(page).locator(".jfn-go").click();
  await settle(page);
  check((await device("windowShades", 5001)).st === "closed", "and closes until then");
  await page.locator("#topbar-overflow-btn").click();
  await page.click("#menu-times");
  check((await page.locator("#menu-times-rows").innerText()).includes("Bedtime"), "the menu has a page for bedtime and morning");
  await page.locator("#menu-times-rows button[aria-label='Bedtime 15 minutes later']").click();
  await page.waitForTimeout(1100);
  check((await data()).jfn.bed === "22:45" && (await page.locator("#menu-times-sub").textContent()).startsWith("10:45 PM"), "which sets them for every tablet");
  await page.fill("#menu-times-rows input[aria-label='Morning']", "06:20");
  await page.locator("#menu-times-rows input[aria-label='Morning']").dispatchEvent("change");
  await page.waitForTimeout(1100);
  check((await data()).jfn.morning === "06:20", "a time can be typed too");
  check(!page.errors.length, "no page errors: " + page.errors.join("; "));
  await page.context().close();
}

for (const part of [quiet, rooms, locks, garage, others, settings]) {
  try { await part(); } catch (e) { check(false, part.name + " stopped: " + e.message.split("\n").slice(0, 3).join(" ")); }
}
await browser.close();
server.kill();
if (failures) { console.error(failures + " failed"); process.exit(1); }
console.log("just for now ok");
