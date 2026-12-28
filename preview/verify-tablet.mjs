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
  await page.click("#quick-rooms");
  await hold("locks");
  check(await titles() === "Rooms,", "holding the second view closes it: " + await titles());
  await hold("music");
  check(await titles() === "Rooms,Music", "holding opens a view beside the main one: " + await titles());
  await hold("rooms");
  check(await titles() === "Rooms,Music", "holding the main view changes nothing: " + await titles());
  for (const id of ["lights", "thermostats", "blinds", "fans", "locks", "sensors", "music", "cameras", "scheduling", "favorites"]) {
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

async function mainMenu() {
  const page = await open(1280, 800);
  await dismissNotice(page);
  const home = page.locator('.mm-page[data-page="home"]');
  const M = "#topbar-overflow-menu";
  await page.click("#topbar-overflow-btn");
  const rows = await home.locator(".mm-row:visible").count();
  check(rows <= 6, "the menu opens on a short list: " + rows + " rows");
  // The first design waits for the sensors, and the row fills in by itself.
  await page.waitForFunction(() => document.getElementById("menu-saver-sub").textContent, null, { timeout: 15000 });
  check(/^(Off|Starts after \d+ minutes?)$/.test(await page.locator("#menu-saver-sub").innerText()), "the screensaver row says when it starts");
  const before = await box(page, M);
  await page.click('[data-to="sound"]');
  const after = await box(page, M);
  check(!(await home.isVisible()) && await page.locator("#menu-notif-sound").isVisible(), "sounds open on a page of their own");
  check(before.y === after.y && before.height === after.height, "the menu keeps its place and height");
  const was = await page.locator("#menu-sound-sub").textContent();
  await page.click("#menu-haptics");
  await page.click('[data-page="sound"] .mm-back');
  const now = await page.locator("#menu-sound-sub").innerText();
  check(await home.isVisible() && was !== now, "back shows the list with the new setting: " + now);
  await page.click('[data-to="link"]');
  check(await page.locator("#menu-local-url").isVisible(), "the connection has a page of its own");
  await page.fill("#menu-local-url", "http://192.168.1.5/apps/api/1/dashboard");
  await page.click("#topbar-overflow-btn");
  check(!(await page.locator(M).isVisible()), "the menu button closes the menu");
  await page.click("#topbar-overflow-btn");
  check(await home.isVisible(), "the menu opens on its first page again");
  await page.click('[data-to="link"]');
  check(await page.locator("#menu-local-url").inputValue() === "http://192.168.1.5/apps/api/1/dashboard", "and the address was kept");
  await page.keyboard.press("Escape");
  check(!(await page.locator(M).isVisible()), "Escape closes the menu");
  await page.click(".pane.is-left .pane-more");
  await page.click("#topbar-overflow-btn");
  check(!(await page.locator("#pane-menu").isVisible()), "only one menu is open at a time");
  await page.click('[data-theme="light"].topbar-overflow-seg');
  check(await page.evaluate(() => document.documentElement.dataset.theme) === "light", "the theme changes from the first page");
  await page.click("#menu-nav-order");
  check(await page.locator("#app.nav-reorder-mode").count() === 1 && !(await page.locator(M).isVisible()), "reordering the side menu closes the menu");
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

// The Rooms and Lights tabs, tabs turned off in the Hubitat app, and what older versions saved.
async function tabs() {
  let change = null;
  const page = await open(1280, 800, async (page) => {
    await page.addInitScript(() => {
      if (!localStorage.getItem("mdt_layout")) localStorage.setItem("mdt_layout", JSON.stringify({ left: "lights", right: "locks", wide: null, room: null, split: 0.5 }));
    });
    await page.route(/\/data(\?|$)/, async (r) => {
      const res = await r.fetch();
      const d = await res.json();
      change?.(d);
      await r.fulfill({ response: res, json: d });
    });
  });
  await dismissNotice(page);
  const titles = () => page.evaluate(() => ["is-left", "is-right"].map((c) => document.querySelector(".pane." + c + " .quick-title")?.textContent || null).join());
  const rail = () => page.evaluate(() => [...document.querySelectorAll(".quick-nav .rail-btn")].filter((b) => b.offsetParent).map((b) => b.id.slice(6)).join());
  check(await titles() === "Rooms,Locks", "the room list an older version saved is still open: " + await titles());
  check((await rail()).startsWith("rooms,lights,"), "Rooms and Lights are separate tabs: " + await rail());

  await page.click("#quick-lights");
  const seen = await page.evaluate(() => {
    const ids = [...document.querySelectorAll(".light-rooms .tile")].map((t) => Number(t.dataset.id));
    return { ids: ids.length, all: __MLD.devices.length, only: ids.every((id) => __MLD.devices.some((d) => d.i === id)) };
  });
  check(seen.ids === seen.all && seen.only, "Lights shows every light and nothing else: " + JSON.stringify(seen));
  const first = page.locator(".light-room").first();
  const names = await first.evaluate((e) => [e.dataset.roomName, ...[...e.querySelectorAll(".tile-name")].map((n) => n.textContent.toLowerCase())]);
  check(names.slice(1).every((n) => !n.startsWith(names[0])), "names leave out the room above them: " + names.slice(0, 3));
  const numbers = (sel) => page.locator(sel).allInnerTexts().then((t) => t.map((n) => Number(/^Track (\d+)$/.exec(n)?.[1])).filter(Boolean));
  const inOrder = (n) => n.length > 9 && n.every((x, i) => !i || x > n[i - 1]);
  const tracks = await numbers(".light-room:has(.room-name:text-is('Backyard')) .tile-name");
  check(inOrder(tracks), "Track 10 comes after Track 9: " + tracks);
  const on = () => first.locator(".tile.on").count();
  await first.locator(".btn-on").click();
  await page.waitForTimeout(500);
  check(await on() === await first.locator(".tile").count() && await first.evaluate((e) => e.classList.contains("room-all-on")), "On switches the lights of one room on");
  await first.locator(".btn-off").click();
  await page.waitForTimeout(500);
  check(await on() === 0, "Off switches them off");
  await first.locator(".room-name").click();
  check(!(await first.locator(".room-body").isVisible()), "a tap on a room's name closes it");
  const roomName = await first.locator(".room-name").innerText();
  const light = await page.evaluate(() => document.querySelector(".light-room .tile").dataset.name);
  await page.fill("#search", light);
  const found = await first.locator(".tile:visible").evaluateAll((t) => t.map((e) => e.dataset.name));
  check(found.length && found.every((n) => n.includes(light)) && found.length < await first.locator(".tile").count(), "search finds a light in a closed room: " + found);
  await page.fill("#search", "");
  await page.reload();
  await page.waitForSelector("#app.is-ready .light-room");
  check(await titles() === "Lights,Locks", "Lights comes back after a reload: " + await titles());
  check(await page.locator(".light-room.collapsed .room-name").allInnerTexts().then((t) => t.join()) === roomName, "and the closed room stays closed");
  await page.click('.pane[data-view="lights"] .pane-more');
  await page.click("#expand-all");
  check(await page.locator(".light-room.collapsed").count() === await page.locator(".light-room").count(), "every room can be closed at once");

  const six = ["lights", "thermostats", "blinds", "fans", "locks", "sensors"];
  change = (d) => { d.hiddenTabs = six; };
  await page.waitForFunction(() => document.querySelector("#quick-lights").offsetParent === null, null, { timeout: 15000 });
  const left = (await rail()).split(",");
  check(left[0] === "rooms" && left.includes("favorites") && left.includes("music") && !six.some((id) => left.includes(id)), "tabs that are turned off leave the side menu: " + left);
  check(await titles() === "Rooms,", "and close where they were open: " + await titles());
  await page.locator(".rooms .room", { hasText: "Living Room" }).locator(".room-title").click();
  check(await page.locator(".room-view .tile").first().isVisible(), "the room page still opens");
  await page.click('.pane[data-view="room"] .pane-close');
  await page.click("#house-btn");
  await page.locator("button.attention-row").first().click();
  await page.waitForTimeout(400);
  check(/^Rooms,.+/.test(await titles()), "a warning opens its room when its tab is off: " + await titles());

  change = (d) => { d.config.navOrder = ["favorites", "lights", "locks"]; };
  await page.reload();
  await page.waitForSelector("#app.is-ready .rooms .room");
  check((await rail()).startsWith("favorites,rooms,lights,locks"), "in an older menu order, Rooms goes before Lights: " + await rail());
  check(!page.errors.length, "no page errors: " + page.errors.join("; "));
  await page.context().close();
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
  await page.waitForTimeout(300); // turning the tablet closes an open menu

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
      d.devices.reverse();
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
  answer.json.schedules[0] = { ...answer.json.schedules[0], name: "Tracks", action: { target: "lights", states: [] } };
  await page.reload();
  await page.locator(".sched-row", { hasText: "Tracks" }).locator("button", { hasText: "Edit" }).click();
  for (let i = 0; i < 2; i++) await page.locator(".sched-nav button", { hasText: "Next" }).click();
  const picker = (await page.locator(".sched-light-picker .sched-light-name").allInnerTexts()).map((n) => Number(/^Backyard Track (\d+)$/.exec(n)?.[1])).filter(Boolean);
  check(picker.length > 9 && picker.every((n, i) => !i || n > picker[i - 1]), "a schedule lists lights in number order: " + picker);
  answer = { status: 409, json: { ok: false, error: "The phone dashboard has a different password." } };
  await page.reload();
  await page.locator(".sched-empty", { hasText: "different password" }).waitFor({ timeout: 12000 });
  check(!page.errors.length, "a refusal says why");
  await page.context().close();
}

const hubSaver = (page) => page.evaluate(() => fetch("data").then((r) => r.json()).then((d) => d.config.saver));
const giveSaver = (page, saver) => page.evaluate((s) => fetch("saver", { method: "POST", body: JSON.stringify({ saver: s }) }).then((r) => r.ok), saver);

// Runs after saver(), because every page of the preview server shares one design.
async function saverScreens() {
  const page = await open(1280, 800, (p) => p.clock.install({ time: new Date(2026, 5, 10, 12, 0) }));
  await dismissNotice(page);
  await page.clock.runFor(2000);
  const show = async (design) => {
    await giveSaver(page, design);
    await page.reload();
    await page.waitForSelector("#app.is-ready .rooms .room");
    await page.clock.runFor(3000);
    await dismissNotice(page);
    await menu(page, "#menu-saver-now");
    await page.clock.runFor(2500);
  };
  const live = (sel) => page.locator(".saver .saver-board:not(.is-gone) " + sel);

  // As 0.1 and 0.2 saved it.
  await show({ on: true, after: 5, bg: "black", photos: { album: "https://photos.app.goo.gl/old1", links: [], every: 60 }, widgets: [
    { type: "clock", x: 1, y: 1, w: 9, h: 5, opts: { style: "time", card: true } }, { type: "clock", x: 12, y: 1, w: 9, h: 5, opts: { style: "time_date", card: false } },
    { type: "alerts", x: 1, y: 8, w: 8, h: 6 }] });
  check(await live(".saver-widget").count() === 3 && await page.locator('.saver-board[data-bg="black"]').count() === 1, "a design from an older version still shows");
  check(await live(".saver-look-card.saver-widget--clock").count() === 1 && await live(".saver-look-plain.saver-widget--clock").count() === 1, "its clocks keep their card or no card");
  await page.mouse.click(400, 400);
  await page.clock.runFor(1000);
  await menu(page, "#menu-saver");
  await page.click('.saver-side-tabs button:text-is("All screens")');
  check(await page.locator('[aria-label="Album link"]').inputValue() === "https://photos.app.goo.gl/old1", "and its album is kept");

  const clock = [{ type: "clock", x: 1, y: 1, w: 9, h: 5 }];
  await show({ turn: 0, screens: [
    { id: "s1", name: "Main", bg: "black", widgets: [...clock, { type: "text", x: 1, y: 8, w: 9, h: 3, when: { time: "night" }, opts: { text: "{greeting}" } }, { type: "text", x: 12, y: 8, w: 9, h: 3, when: { time: "day" }, opts: { text: "{mode} mode" } }] },
    { id: "s2", name: "Evening", bg: "sky", when: { modes: ["Evening"] }, widgets: clock },
    { id: "s3", name: "Late", bg: "dashboard", when: { time: "hours", from: "23:00", to: "05:00" }, widgets: clock }] });
  const texts = live(".saver-widget--text:not(.is-away)");
  check(await texts.count() === 1 && await texts.innerText() === "Day mode", "widgets show only while their condition fits");
  await page.evaluate(() => { globalThis.__MLD.currentHubMode = "Evening"; });
  await page.route((u) => u.pathname === "/data", async (r) => {
    const d = await (await r.fetch()).json();
    d.currentHubMode = "Evening";
    await r.fulfill({ json: d });
  });
  for (let i = 0; i < 3; i++) { await page.clock.runFor(16000); await page.waitForTimeout(80); }
  await page.clock.runFor(3000);
  check(await page.locator('.saver .saver-board[data-bg="sky"]').count() === 1 && await page.locator(".saver .saver-board").count() === 1, "a hub mode brings its screen up while the screensaver is on");
  await page.unrouteAll();
  await page.clock.setSystemTime(new Date(2026, 5, 11, 0, 30));
  for (let i = 0; i < 3; i++) { await page.clock.runFor(16000); await page.waitForTimeout(80); }
  check(await page.locator('.saver .saver-board[data-bg="dashboard"]').count() === 1, "so do hours that pass midnight");

  // Around the clock, removed screens and tablets that leave screens out.
  await show({ turn: 0, screens: [{ id: "s1", name: "Main", bg: "black", widgets: clock }, { id: "s2", name: "All day", bg: "sky", when: { time: "hours", from: "08:00", to: "08:00" }, widgets: clock }] });
  check(await page.locator('.saver .saver-board[data-bg="sky"]').count() === 1, "hours that start and end at the same time last all day");
  await page.mouse.click(400, 400);
  await page.clock.runFor(1000);
  await page.evaluate(() => localStorage.setItem("mdt_saver_skip", '["s2"]'));
  await menu(page, "#menu-saver");
  await page.click(".saver-screen:nth-child(2)");
  await page.click('.saver-side-tabs button:text-is("This screen")');
  await page.click('.saver-widget-actions button:text-is("Remove")');
  const weather = [];
  page.on("request", (q) => { if (q.url().includes("open-meteo")) weather.push(q.url()); });
  await page.click(".saver-screen.is-add");
  await page.clock.runFor(3000);
  check(await page.locator(".saver-ready .saver-widget--weather").count() > 0 && !weather.length, "ready-made screens do not ask for the weather");
  await page.click('.saver-ready .saver-screen:has-text("House")');
  const strip = () => page.locator(".saver-strip .saver-screen-info .quick-fav-meta").allInnerTexts();
  check((await strip()).join() === "Always,Always", "a new screen is not left out because of a removed one: " + await strip());
  await page.click('.saver-side-tabs button:text-is("All screens")');
  const addAlbum = async (link) => {
    await page.click('button:text-is("Add a Google Photos album")');
    await page.fill('[aria-label="Album link"]', link);
    await page.keyboard.press("Tab");
  };
  await addAlbum("https://photos.app.goo.gl/one1");
  await page.click(".saver-screen:nth-child(1)");
  await page.click('.saver-side-tabs button:text-is("This screen")');
  await page.click('.saver-side button:text-is("Photos")');
  await page.selectOption('[aria-label="Photos from"]', { label: "Album 1" });
  await page.click('.saver-side-tabs button:text-is("All screens")');
  await page.click('.saver-album-top button:text-is("Remove")');
  await addAlbum("https://photos.app.goo.gl/two2");
  for (const n of [1, 2]) {
    await page.click(`.saver-screen:nth-child(${n})`);
    await page.click('.saver-side-tabs button:text-is("This screen")');
    await page.click('label:has-text("Show it on this tablet")');
  }
  await page.click(".saver-editor-actions .confirm-btn");
  await page.clock.runFor(1000);
  await page.waitForFunction(() => !document.querySelector(".saver-editor"));
  check((await hubSaver(page)).screens[0].album === "", "a removed album is not replaced by the next one");
  await page.clock.runFor(6 * 60000);
  check(!(await page.locator(".saver").count()), "a tablet that leaves out every screen has no screensaver");
  await page.evaluate(() => localStorage.removeItem("mdt_saver_skip"));
  await page.clock.runFor(3000);
  check(await page.locator(".saver").count() === 1, "and has it again with a screen");
  check(!page.errors.length, "screens have no page errors " + page.errors.join("; "));
  await page.context().close();
}

async function saver() {
  const page = await open(1280, 800, (p) => p.clock.install({ time: new Date(2026, 5, 10, 12, 0) }));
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
  const canvas = page.locator(".saver-board.is-editing");
  const widgets = canvas.locator(".saver-widget");
  const start = await widgets.count();
  await page.click('.saver-add button:text-is("Forecast")');
  await page.click('.saver-widget-actions button:text-is("Done")');
  check(await widgets.count() === start + 1, "a widget can be added");
  const w = canvas.locator(".saver-widget--clock");
  const a = await w.boundingBox();
  await page.mouse.move(a.x + 40, a.y + 40);
  await page.mouse.down();
  await page.mouse.move(a.x + 40, a.y - 60, { steps: 4 });
  await page.mouse.up();
  const b = await w.boundingBox();
  check(b.y < a.y - 20, "a widget can be dragged");
  await page.mouse.move(b.x + 1, b.y + 1);
  await page.mouse.down();
  await page.mouse.move(b.x + 90, b.y + 60, { steps: 4 });
  await page.mouse.up();
  const c = await w.boundingBox();
  check(c.x > b.x + 40 && Math.abs(c.x + c.width - b.x - b.width) < 2, "the top left corner resizes too");
  await page.click('.saver-tool[aria-label="Undo"]');
  check(Math.abs((await w.boundingBox()).x - b.x) < 2, "undo takes back one step");
  await page.click('.saver-tool[aria-label="Redo"]');
  check(Math.abs((await w.boundingBox()).x - c.x) < 2, "redo brings it back");
  await page.click('.saver-tool[aria-label="Undo"]');

  await page.click(".saver-screen.is-add");
  await page.click('.saver-ready .saver-screen:has-text("Night")');
  await page.click('.saver-editor-tabs button:text-is("Preview")');
  const screenAt = async (minutes) => {
    await page.locator(".saver-day-range-input").evaluate((r, m) => { r.value = m; r.dispatchEvent(new Event("input")); }, minutes);
    return page.locator(".saver-day-what").innerText();
  };
  check((await screenAt(23 * 60)).startsWith("Night") && (await screenAt(4 * 60)).startsWith("Night") && (await screenAt(12 * 60)) === "Main", "a screen with hours takes over during them");
  await page.click('.saver-editor-tabs button:text-is("Design")');
  await page.click(".saver-editor-actions .confirm-btn");
  await page.clock.runFor(1000);
  await page.waitForFunction(() => !document.querySelector(".saver-editor"));
  const saved = await hubSaver(page);
  check(saved?.screens.length === 2 && saved.screens[0].widgets.length === start + 1 && saved.screens[1].when.from === "22:00", "the design is saved on the hub");
  check(!page.errors.length, "screensaver has no page errors " + page.errors.join("; "));
  await page.context().close();
}

try {
  await Promise.all([panes(), mainMenu(), tabs(), sizes(), slowScript(), sharedSchedules()]);
  await Promise.all([saver().then(saverScreens), cards(), cardSizes()]);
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
