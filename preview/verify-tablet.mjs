// Drives the built dashboard in a real browser at tablet sizes: panes, drawer, room view,
// screensaver and its designer. Needs `npm run build` first and Playwright with Chromium.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.VERIFY_PORT || 5391);
let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)("playwright"));
} catch {
  console.error("Playwright is not installed. Run: npm install --no-save playwright && npx playwright install chromium");
  process.exit(1);
}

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

async function open(width, height, setup) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true });
  const page = await context.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  // Weather and cameras stay off the network.
  await page.route("**/api.open-meteo.com/**", (r) => r.abort());
  await page.route("**127.0.0.1:1984/**", (r) => r.fulfill({ contentType: "text/html", body: "<body style='background:#234'>" }));
  if (setup) await setup(page);
  await page.goto(base);
  await page.waitForSelector("#app.is-ready .rooms .room");
  page.setDefaultTimeout(5000);
  return page;
}
const box = (page, sel) => page.locator(sel).first().boundingBox();
async function dismissNotice(page) {
  const b = page.locator(".notification-popup.open button", { hasText: "Mark as Read" });
  if (await b.count()) await b.click();
}
async function menu(page, id) {
  await page.click("#topbar-overflow-btn");
  await page.click(id);
}

async function panes() {
  const page = await open(1280, 800);
  await dismissNotice(page);
  let left = await box(page, ".pane.is-left");
  let right = await box(page, ".pane.is-right");
  check(left && right && Math.abs(left.width - right.width) < 4, "two views share the width equally");
  const hold = async (id) => {
    const b = await box(page, "#quick-" + id);
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(650);
    await page.mouse.up();
  };
  const titles = () => page.evaluate(() => ["is-left", "is-right"].map((c) => document.querySelector(".pane." + c + " .quick-title")?.textContent || null).join());
  await page.click("#quick-locks");
  check(await titles() === "Locks,Favorites", "a press on the side menu changes the main view: " + await titles());
  await page.click("#quick-favorites");
  check(await titles() === "Favorites,Locks", "a press on the second view makes it the main one: " + await titles());
  await page.click("#quick-lights");
  await hold("locks");
  check(await titles() === "Lights,", "holding the second view closes it: " + await titles());
  await hold("music");
  check(await titles() === "Lights,Music", "holding opens a view beside the main one: " + await titles());
  await hold("lights");
  check(await titles() === "Lights,Music", "holding the main view changes nothing: " + await titles());
  for (const id of ["thermostats", "blinds", "fans", "locks", "sensors", "music", "cameras", "scheduling", "favorites"]) {
    await hold(id);
    await page.waitForTimeout(150);
    const open = await page.locator(".pane.is-right .pane-body > *").count();
    const over = await page.evaluate(() => [...document.querySelectorAll(".pane-body")].some((b) => b.scrollWidth > b.clientWidth + 1));
    check(open > 0 && !over, id + " opens on the right without sideways overflow");
  }
  await page.click("#stage-swap");
  check((await page.locator(".pane.is-left .quick-title").innerText()) === "Favorites", "the two views can trade places");
  await page.click("#stage-swap");
  await page.fill("#search", "kitchen");
  await page.waitForTimeout(150);
  check((await page.locator(".rooms .room:visible").count()) === 1, "search leaves one room");
  await page.fill("#search", "");
  await page.locator(".rooms .room .room-title").first().click();
  check(await page.locator(".room-view .tile").first().isVisible(), "tapping a room shows its devices beside the rooms");
  await page.click("#house-btn");
  await page.waitForTimeout(400);
  check(await page.locator("#house-drawer").isVisible(), "the drawer opens");
  await page.mouse.click(300, 400);
  await page.waitForTimeout(500);
  check(!(await page.locator("#house-drawer").isVisible()), "a tap outside closes the drawer");
  await page.reload();
  await page.waitForSelector("#app.is-ready .rooms .room");
  check(await page.locator(".pane.is-left").count() === 1, "the layout comes back after a reload");
  check(!page.errors.length, "no page errors: " + page.errors.join("; "));
  await page.context().close();
}

async function sizes() {
  await Promise.all([[1024, 600], [1024, 768], [800, 1280], [1366, 1024], [600, 960]].map(async ([w, h]) => {
    const page = await open(w, h);
    const r = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, down: document.documentElement.scrollHeight - innerHeight,
      menu: document.getElementById("topbar-overflow-btn").getBoundingClientRect().bottom <= innerHeight }));
    check(r.over <= 0 && r.down <= 0 && r.menu, `${w} by ${h} fits the screen`);
    check(!page.errors.length, `${w} by ${h} has no page errors ` + page.errors.join("; "));
    await page.context().close();
  }));
}

async function slowScript() {
  const page = await open(1280, 800, (p) => p.route("**/app-post3.js*", async (r) => {
    await new Promise((done) => setTimeout(done, 1200));
    await r.continue();
  }));
  check(await page.locator(".pane.is-right .pane-body > *").count() > 0 && !page.errors.length, "starts when the last script is slower than the hub");
  await page.context().close();
}

// Schedules kept by the phone dashboard arrive separately from the other data.
async function sharedSchedules() {
  let answer = { json: { ok: true, schedules: [{ id: "a", name: "Porch", enabled: true, summary: "Daily", trigger: { kind: "daily", time: "08:00" }, action: { target: "outlets", states: [{ id: 99901, on: true }, { id: 99902, on: false }] } }] } };
  const page = await open(1280, 800, async (p) => {
    await p.route((u) => u.pathname === "/data", async (r) => {
      const d = await (await r.fetch()).json();
      d.schedules = null;
      d.outlets = [];
      await r.fulfill({ json: d });
    });
    await p.route((u) => u.pathname === "/schedules", (r) => r.fulfill(answer));
  });
  await dismissNotice(page);
  await page.click("#quick-scheduling");
  await page.locator(".sched-row-name", { hasText: "Porch" }).waitFor();
  const row = page.locator(".sched-row", { hasText: "Porch" });
  await page.waitForTimeout(1000);
  const same = await row.elementHandle();
  await page.waitForTimeout(5500);
  check(await same.evaluate((e) => e.isConnected) || new Date().getSeconds() < 7, "a poll without changes leaves the list alone");
  answer.json.schedules[0].name = "Porch, later";
  await page.locator(".sched-row-name", { hasText: "Porch, later" }).waitFor({ timeout: 12000 });
  check(true, "an edit made on the phone dashboard shows up by itself");
  await row.locator("button", { hasText: "Edit" }).click();
  const editor = await page.locator(".sched-nav").first().elementHandle();
  answer.json.schedules[0].name = "Porch, changed meanwhile";
  await page.waitForTimeout(6500);
  check(await editor.evaluate((e) => e.isConnected), "an edit made on the phone does not disturb an open editor");
  for (let i = 0; i < 2; i++) await page.locator(".sched-nav button", { hasText: "Next" }).click();
  check((await page.locator(".sched-elsewhere").innerText()).includes("2 devices"), "devices only the phone dashboard has stay in the schedule");
  const saved = page.waitForRequest((r) => r.url().includes("schedules/save"));
  await page.locator(".sched-nav button", { hasText: "Save" }).click();
  check((await saved).postDataJSON().action.states.length === 2, "saving keeps them");
  answer = { status: 409, json: { ok: false, error: "The phone dashboard has a different password." } };
  await page.reload();
  await page.locator(".sched-empty", { hasText: "different password" }).waitFor({ timeout: 12000 });
  check(!page.errors.length, "a refusal says why");
  await page.context().close();
}

async function saver() {
  const page = await open(1280, 800, (p) => p.clock.install());
  await dismissNotice(page);
  await page.clock.runFor(2000);
  const sent = [];
  page.on("request", (r) => { if (r.method() !== "GET" || /\/(cmd|all|room|bulk)/.test(r.url())) sent.push(r.url()); });
  await page.clock.runFor(4 * 60000);
  check(!(await page.locator(".saver").count()), "no screensaver after four minutes");
  await page.clock.runFor(75000);
  check(await page.locator(".saver .fav-time-clock").count() === 1, "the screensaver shows after five idle minutes");
  const off = page.locator(".rooms .room .btn-off").first();
  const at = await page.evaluate(() => { const r = document.querySelector(".rooms .room .btn-on").getBoundingClientRect(); return [r.x + 10, r.y + 10]; });
  await page.mouse.click(...at);
  await page.clock.runFor(1500);
  check(!(await page.locator(".saver").count()) && await off.isVisible(), "one tap brings the dashboard back");
  check(!sent.length, "that tap switches nothing: " + sent.join(" "));
  await menu(page, "#menu-saver-now");
  await page.clock.runFor(1500);
  await page.mouse.click(...at);
  await page.clock.runFor(200);
  await page.mouse.click(...at);
  await page.clock.runFor(1000);
  check(!sent.length && !(await page.locator(".saver").count()), "neither does a double tap: " + sent.join(" "));
  await page.route((u) => u.pathname === "/data", (r) => r.abort());
  await menu(page, "#menu-saver-now");
  for (let i = 0; i < 5; i++) { await page.clock.runFor(16000); await page.waitForTimeout(60); }
  check((await page.locator(".saver-urgent").innerText()).includes("Cannot reach the hub"), "the screensaver says when the hub stops answering");
  await page.unroute((u) => u.pathname === "/data");
  await page.unrouteAll();
  await page.route("**/api.open-meteo.com/**", (r) => r.abort());
  await page.mouse.click(...at);
  await page.clock.runFor(2000);
  await page.waitForTimeout(150);
  await page.clock.runFor(2000);

  await menu(page, "#menu-saver");
  const start = await page.locator(".saver-widget").count();
  await page.click('.saver-add button:text-is("Forecast")');
  await page.click('.saver-widget-actions button:text-is("Done")');
  check(await page.locator(".saver-widget").count() === start + 1, "a widget can be added");
  const w = page.locator(".saver-widget--clock");
  const a = await w.boundingBox();
  await page.mouse.move(a.x + 40, a.y + 40);
  await page.mouse.down();
  await page.mouse.move(a.x + 40, a.y - 60, { steps: 4 });
  await page.mouse.up();
  const b = await w.boundingBox();
  check(b.y < a.y - 20, "a widget can be dragged");
  await page.click(".saver-editor-actions .confirm-btn");
  await page.clock.runFor(1000);
  await page.waitForFunction(() => !document.querySelector(".saver-editor"));
  const saved = await page.evaluate(() => fetch("data").then((r) => r.json()).then((d) => d.config.saver));
  check(saved?.widgets.length === start + 1, "the design is saved on the hub");
  check(!page.errors.length, "screensaver has no page errors " + page.errors.join("; "));
  await page.context().close();
}

try {
  await Promise.all([panes(), sizes(), slowScript(), sharedSchedules()]);
  await saver();
} catch (e) {
  failures++;
  console.error("FAIL:", e.message);
} finally {
  await browser.close();
  server.kill();
}
if (failures) {
  console.error(`\n${failures} tablet check(s) failed.`);
  process.exit(1);
}
console.log("\nAll tablet checks passed.");
