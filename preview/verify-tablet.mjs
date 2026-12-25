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

// Moving and resizing the cards of a room, with a mouse, a finger and the keyboard.
async function cards() {
  const page = await open(1280, 800);
  await dismissNotice(page);
  const sent = [];
  page.on("request", (r) => { if (/\/(cmd|all|room\/|bulk|lock|music|fan|shade)/.test(new URL(r.url()).pathname)) sent.push(r.url()); });
  await page.locator(".rooms .room", { hasText: "Living Room" }).locator(".room-title").click();
  const room = await page.evaluate(() => __MLD.stageLayout.room);
  const saved = () => page.evaluate((rid) => fetch("data").then((r) => r.json()).then((d) => d.config.roomCards[rid] || null), room);
  const order = () => page.evaluate(() => [...document.querySelectorAll(".room-view .card-grid > [data-kind]")]
    .sort((a, b) => a.style.order - b.style.order).map((e) => e.dataset.kind + (e.dataset.id || e.dataset.tstatId || "")));
  const edit = async () => {
    await page.click('.pane[data-view="room"] .pane-more');
    await page.click("#menu-reorder");
  };
  const headings = () => page.locator(".room-view .sensor-type-label").count();
  const mid = async (loc) => { await loc.scrollIntoViewIfNeeded(); const b = await loc.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2, b]; };
  const card = (kind, n = 0) => page.locator('.card-grid > [data-kind="' + kind + '"]').nth(n);
  check(await headings() > 3, "a room starts with its devices by kind");

  await edit();
  check(await headings() === 0 && await page.locator("#house-btn").isHidden(), "arranging puts every card on one grid");
  await page.click("#reorder-done");
  check(await saved() === null && await headings() > 3, "Done without a change keeps the headings");

  await edit();
  const usual = await order();
  // A fan next to the lights: drag it up past the edge of the pane, which scrolls on its own.
  const [fx, fy] = await mid(card("fans"));
  await page.mouse.move(fx, fy);
  await page.mouse.down();
  await page.mouse.move(fx, 165, { steps: 8 });
  await page.waitForFunction(() => document.querySelector(".room-view").scrollTop === 0);
  const [lx, ly] = await mid(card("lights", 0));
  await page.mouse.move(lx, ly, { steps: 6 });
  await page.mouse.up();
  const moved = await order();
  check(moved[0].startsWith("fans") && moved.length === usual.length, "a fan can go before the first light: " + moved.slice(0, 3));
  await page.waitForTimeout(250);
  const grip = page.locator('[data-kind="fans"] .saver-grip');
  const [gx, gy] = await mid(grip);
  await page.mouse.move(gx, gy);
  await page.mouse.down();
  await page.mouse.move(gx - 150, gy + 90, { steps: 6 });
  await page.mouse.up();
  check(await card("fans").evaluate((e) => e.dataset.w + e.dataset.h) === "13", "its corner makes it narrower and taller");

  // With a finger: a swipe scrolls, holding picks the card up.
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  const before = (await order()).join();
  const [sx, sy] = await mid(card("lights", 4));
  await touch("touchStart", sx, sy);
  for (let i = 1; i <= 8; i++) await touch("touchMove", sx, sy - i * 20);
  await touch("touchEnd");
  await page.waitForTimeout(100);
  check((await order()).join() === before && await page.evaluate(() => document.querySelector(".room-view").scrollTop) > 40, "a swipe over the cards scrolls the room");
  await page.evaluate(() => { document.querySelector(".room-view").scrollTop = 0; });
  await page.waitForTimeout(700);
  const [ax, ay] = await mid(card("lights", 0));
  const [bx, by] = await mid(card("lights", 3));
  const first = (await order())[1];
  await touch("touchStart", ax, ay);
  await page.waitForTimeout(350);
  for (let i = 1; i <= 8; i++) { await touch("touchMove", ax + (bx - ax) * i / 8, ay + (by - ay) * i / 8); await page.waitForTimeout(20); }
  await touch("touchEnd");
  check((await order()).indexOf(first) > 1, "holding a card and dragging moves it");

  await page.locator('[data-kind="music"] .card-cover').first().focus();
  const at = (await order()).findIndex((k) => k.startsWith("music"));
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Shift+ArrowDown");
  check((await order()).findIndex((k) => k.startsWith("music")) === at - 1 && await card("music").getAttribute("data-h") === "3", "the arrow keys move and resize too");
  await page.locator('[data-kind="lights"] .card-cover').first().click();
  check(!sent.length, "nothing is switched while cards are arranged: " + sent.join(" "));
  const want = await order();
  await page.click("#reorder-done");
  await page.locator(".card-cover").first().waitFor({ state: "detached" });
  check((await saved())?.length === want.length && (await saved())[0].endsWith(":1x3"), "the arrangement is saved on the hub");
  await page.reload();
  await page.waitForSelector("#app.is-ready .room-view .card-grid");
  await dismissNotice(page);
  check((await order()).join() === want.join() && await headings() === 0, "it comes back after a reload");

  // A narrower pane shows the same cards, no wider than it is.
  await page.setViewportSize({ width: 800, height: 1280 });
  await page.waitForTimeout(300);
  check(await page.evaluate(() => [...document.querySelectorAll(".pane-body")].every((b) => b.scrollWidth <= b.clientWidth + 1)), "the cards fit after the tablet is turned");
  check((await order()).join() === want.join(), "and keep their order");
  await page.setViewportSize({ width: 1280, height: 800 });

  await edit();
  await page.locator(".card-cover").first().focus();
  await page.keyboard.press("ArrowRight");
  await page.click("#reorder-cancel");
  check((await order()).join() === want.join(), "Cancel leaves the room as it was");
  await edit();
  await page.click(".card-edit-bar button");
  await page.click("#reorder-done");
  await page.locator(".card-cover").first().waitFor({ state: "detached" });
  check(await saved() === null && await headings() > 3, "Start over brings back the usual page");
  check(!page.errors.length, "arranging has no page errors " + page.errors.join("; "));
  await page.context().close();
}

// Every kind of card at every size, with nothing cut off.
async function cardSizes() {
  const page = await open(1420, 900, (p) => p.route((u) => u.pathname === "/data", async (r) => {
    const d = await (await r.fetch()).json();
    for (const k of ["devices", "outlets", "thermostats", "windowShades", "ceilingFans", "locks", "garageDoors", "music", "sensors", "tempSensors", "valves"]) {
      d[k] = (d[k] || []).slice(0, 2).map((x) => ({ ...x, r: 1 }));
    }
    await r.fulfill({ json: d });
  }));
  await dismissNotice(page);
  await page.locator(".rooms .room .room-title").first().click();
  await page.click('.pane[data-view="room"] .pane-wide');
  const cut = await page.evaluate(() => {
    const M = __MLD;
    const rid = M.stageLayout.room;
    const keys = { lights: "l", outlets: "o", thermostats: "t", shades: "b", fans: "f", locks: "k", garages: "g", music: "m", sensors: "s" };
    const devices = M.roomDevices(rid);
    const out = [];
    for (let w = 1; w <= 6; w++) for (let h = 1; h <= 4; h++) {
      M.cfg.roomCards = { [rid]: Object.keys(keys).flatMap((k) => devices[k].map((x) => keys[k] + x.i + ":" + w + "x" + h)) };
      M.renderRoomView();
      for (const c of document.querySelectorAll(".card-grid > *")) {
        const r = c.getBoundingClientRect();
        for (const e of c.querySelectorAll("*")) {
          if (e.closest("svg") && e.tagName !== "svg") continue;
          const q = e.getBoundingClientRect();
          if (q.width && q.height && (q.left < r.left - 1 || q.right > r.right + 1 || q.top < r.top - 1 || q.bottom > r.bottom + 1)) out.push(c.dataset.kind + " " + w + "x" + h + " " + e.className);
        }
      }
    }
    return out;
  });
  check(!cut.length, "every card fits at every size " + cut.slice(0, 5).join("; "));
  check(!page.errors.length, "card sizes have no page errors " + page.errors.join("; "));
  await page.context().close();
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
  await Promise.all([saver(), cards(), cardSizes()]);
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
