// The widgets of Favorites: the list to add them from, the menu on each card, and the calendar card.
// Needs `npm run build` first and Playwright with Chromium.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.VERIFY_PORT || 5399);
const { chromium } = createRequire(import.meta.url)("playwright");
let failures = 0;
function check(ok, what) {
  if (ok) console.log("ok:", what);
  else { failures++; console.error("FAIL:", what); }
}
const base = `http://localhost:${PORT}/`;
const server = spawn("node", ["preview/server.mjs"], { cwd: root, env: { ...process.env, PORT: String(PORT), PREVIEW_ANNOUNCE: "1" }, stdio: "ignore" });
for (let i = 0; i < 40; i++) {
  if (await fetch(base).then((r) => r.ok, () => false)) break;
  await new Promise((r) => setTimeout(r, 150));
}
const browser = await chromium.launch();
const post = (path, body) => fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

async function open(width = 1280, height = 800) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, locale: "en-US" });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  await context.route("**/api.open-meteo.com/**", (r) => r.abort());
  await context.route("https://example.com/**", (r) => r.fulfill({ contentType: "text/html", body: "embedded" }));
  await page.addInitScript(() => top === self && localStorage.setItem("mdt_layout", JSON.stringify({ v: 2, wide: null, split: 0.5, left: "favorites", right: "sensors" })));
  await load(page);
  return page;
}
async function load(page) {
  await page.goto(base);
  await page.waitForSelector("#app.is-ready .quick-fav-grid");
  await page.locator(".notification-popup.open button", { hasText: "Mark as Read" }).click({ timeout: 1500 }).catch(() => {});
}
async function list(page) {
  await page.click('.pane[data-view="favorites"] button[aria-label="Favorites options"]');
  await page.click("#menu-add-widget");
  await page.waitForSelector(".fav-widget-panel");
}
const widget = (page, name) => page.locator(`.fav-widget:has(.fav-widget-name:text-is("${name}"))`);
const keys = (page) => page.evaluate(() => globalThis.__MLD.favoritesLayout.slice());
const confirm = (page) => page.click(".confirm-popup.open .confirm-btn.danger");

// Every option of a card's menu is on the screen and on top, wherever the card is.
async function menuShows(page, card, options) {
  const btn = page.locator(card + " .fav-menu-btn");
  for (const block of ["start", "end"]) {
    await btn.evaluate((el, b) => el.scrollIntoView({ block: b }), block);
    await page.waitForTimeout(80);
    await btn.click();
    const seen = await page.evaluate(() => [...document.querySelectorAll(".fav-menu-item")].map((el) => {
      const r = el.getBoundingClientRect();
      const inside = r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
      const on = [[r.left + 6, r.top + 6], [r.right - 6, r.bottom - 6]].every(([x, y]) => document.elementFromPoint(x, y) === el);
      return inside && on ? el.textContent : "hidden " + el.textContent;
    }).join());
    if (seen !== options) return seen || "nothing";
    await page.keyboard.press("Escape");
    if (await page.locator(".fav-menu").count()) return "does not close";
  }
  return true;
}

async function addAndMenus() {
  const page = await open();
  await list(page);
  check((await page.locator(".fav-widget-name").allInnerTexts()).join() === "Google Calendar,Announce,Time,Notifications,Web page,HTML tile,Android app", "the list has every widget");
  check(await widget(page, "Announce").isDisabled() && (await widget(page, "Announce").innerText()).includes("Already in Favorites"), "one that can only be there once says that it is");
  await widget(page, "Google Calendar").click();
  await page.waitForSelector(".fav-cal-card .cal-event");
  check((await keys(page)).at(-1) === "a:calendar", "the calendar is added at the end");
  check(await page.waitForFunction(() => { const r = document.querySelector(".fav-cal-card").getBoundingClientRect(); return r.top < innerHeight - 200; }).then(() => true, () => false), "and scrolled to");
  await page.waitForTimeout(300);
  check(await page.locator(".fav-cal-card .cal-scroll").evaluate((el) => el.scrollTop > 100), "it starts in the morning, not at midnight");
  await page.locator(".fav-cal-card .cal-scroll").evaluate((el) => { el.scrollTop = 900; });
  await page.evaluate(() => globalThis.__MLD.renderFavoritesView());
  await page.waitForTimeout(150);
  check(await page.locator(".fav-cal-card .cal-scroll").evaluate((el) => Math.abs(el.scrollTop - 900) < 2), "and stays where it was when Favorites is drawn again");
  await page.click('.fav-cal-card [data-view="month"]');
  check(await page.locator(".fav-cal-card .cal-month").count() === 1, "one tap changes its view");

  await list(page);
  await widget(page, "Time").click();
  await page.click("#fav-time-editor .confirm-btn");
  await page.waitForSelector(".fav-time-card");
  await list(page);
  await widget(page, "Notifications").click();
  await page.waitForSelector(".fav-notif-card");
  await list(page);
  await widget(page, "Web page").click();
  await page.fill("#fav-embed-editor textarea", "https://example.com/embed");
  await page.click("#fav-embed-editor .confirm-btn");
  await page.waitForSelector(".fav-embed-card");
  await list(page);
  await widget(page, "HTML tile").click();
  await page.locator(".fav-html-picker-option").first().click();
  await page.click('.fav-html-picker-panel .confirm-btn');
  await page.waitForSelector(".fav-html-card");
  for (const key of ["d", "a", "t", "n", "e", "h"]) if (!(await keys(page)).some((k) => k.startsWith(key + ":"))) check(false, "missing " + key);

  // The smallest size of each, which cuts off the most.
  await page.evaluate(async () => {
    const M = globalThis.__MLD;
    for (const l of [M.timeCards, M.notificationCards, M.embedCards, M.htmlTiles]) l.forEach((c) => { c.size = "compact"; });
    M.renderFavoritesView();
    await M.persistFavoriteLayout(M.favoritesLayout);
  });
  const menus = { ".fav-time-card": "Edit,Delete", ".fav-notif-card": "Delete", ".fav-embed-card": "Edit,Delete", ".fav-html-card": "Rename,Remove", ".fav-cal-card": "Remove", ".ann": "Remove" };
  for (const [w, h] of [[1280, 800], [800, 1280]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(300);
    for (const [card, options] of Object.entries(menus)) {
      const seen = await menuShows(page, card, options);
      check(seen === true, `${card} compact shows its whole menu at ${w}x${h}${seen === true ? "" : ": " + seen}`);
    }
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.click(".fav-time-card .fav-menu-btn");
  await page.click('.fav-menu-item:text-is("Delete")');
  await confirm(page);
  await page.waitForFunction(() => !document.querySelector(".fav-time-card"));
  check(!(await keys(page)).some((k) => k.startsWith("t:")), "a compact clock can be deleted");
  check(!page.errors.length, "no errors: " + page.errors.join("; "));
  await page.context().close();
}

async function removeAndKeep() {
  const page = await open();
  await page.click(".ann .fav-menu-btn");
  await page.click(".fav-menu-item");
  await confirm(page);
  await page.waitForFunction(() => !document.querySelector(".ann-wrap"));
  await load(page);
  check(!(await keys(page)).includes("a:announce"), "Announce stays away once removed");
  await list(page);
  await widget(page, "Announce").click();
  await page.waitForSelector(".ann-sp");
  await load(page);
  check((await keys(page)).at(-1) === "a:announce", "and can be added again, where it then stays");

  await page.click('.pane[data-view="favorites"] button[aria-label="Favorites options"]');
  await page.click("#menu-reorder");
  await page.click('[data-fav-key="a:calendar"] .fav-size-btn');
  await page.click('.fav-size-option[data-size="wide"]');
  await page.click("#reorder-done");
  await page.waitForSelector(".fav-cal-card.fav-size-wide");
  await load(page);
  check(await page.locator(".fav-cal-card.fav-size-wide .cal-body > *").count() > 0, "the calendar keeps the size it was given");
  await page.click(".fav-cal-card .fav-menu-btn");
  await page.click(".fav-menu-item");
  await confirm(page);
  await page.waitForFunction(() => !document.querySelector(".fav-cal-card"));
  await load(page);
  check(!(await keys(page)).includes("a:calendar"), "and stays away once removed");

  await post("__preview/calendar", { count: 0 });
  await post("announce/test", { speakers: [] });
  await load(page);
  await list(page);
  for (const [name, where] of [["Google Calendar", "Google Calendar"], ["Announce", "Announcements"]]) {
    const w = widget(page, name);
    check(await w.isDisabled() && (await w.innerText()).includes("mDash Tablet → " + where), name + " says where to set it up first");
  }
  await page.keyboard.press("Escape");
  check(!(await page.locator(".fav-widget-panel").count()), "Escape closes the list");
  check(!page.errors.length, "no errors: " + page.errors.join("; "));
  await page.context().close();
}

try {
  await addAndMenus();
  await removeAndKeep();
} catch (e) {
  failures++;
  console.error("FAIL:", e.message);
} finally {
  await browser.close();
  server.kill();
}
console.log(failures ? failures + " failed" : "widgets ok");
process.exit(failures ? 1 : 0);
