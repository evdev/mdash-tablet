// Android apps in Favorites: adding, opening, moving and removing them.
// Needs `npm run build` first and Playwright with Chromium. SHOTS=folder saves pictures.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.VERIFY_PORT || 5437);
const SHOTS = process.env.SHOTS;
const { chromium } = createRequire(import.meta.url)("playwright");
let failures = 0;
function check(ok, what) {
  if (ok) console.log("ok:", what);
  else { failures++; console.error("FAIL:", what); }
}
const base = `http://localhost:${PORT}/`;
const server = spawn("node", ["preview/server.mjs"], { cwd: root, env: { ...process.env, PORT: String(PORT) }, stdio: "ignore" });
for (let i = 0; i < 40; i++) {
  if (await fetch(base).then((r) => r.ok, () => false)) break;
  await new Promise((r) => setTimeout(r, 150));
}
const browser = await chromium.launch();

const ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-X210) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

async function open(agent) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true, locale: "en-US", ...(agent ? { userAgent: agent } : {}) });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  await context.route("**/api.open-meteo.com/**", (r) => r.abort());
  await page.addInitScript(() => top === self && localStorage.setItem("mdt_layout", JSON.stringify({ v: 2, wide: null, split: 0.5, left: "favorites", right: "sensors" })));
  await load(page);
  return page;
}
async function load(page) {
  await page.goto(base);
  await page.waitForSelector("#app.is-ready .quick-fav-grid");
  await page.locator(".notification-popup.open button", { hasText: "Mark as Read" }).click({ timeout: 1500 }).catch(() => {});
}
async function add(page) {
  await page.click('.pane[data-view="favorites"] button[aria-label="Favorites options"]');
  await page.click("#menu-add-widget");
  await page.click('.fav-widget:has(.fav-widget-name:text-is("Android app"))');
}
const keys = (page) => page.evaluate(() => globalThis.__MLD.favoritesLayout.filter((k) => k.startsWith("p:")).join());
const card = (page, name) => page.locator(".fav-app-card", { hasText: name });

const fields = (page) => page.locator(".fav-app-input");
const href = (page, name) => card(page, name).locator(".fav-app-open").getAttribute("href");
const submit = (page) => page.click(".fav-app-editor .confirm-btn");
const error = (page) => page.locator(".fav-app-editor .fav-embed-editor-error").innerText();

try {
  const page = await open(ANDROID);
  await add(page);
  await page.click('.fav-app-choice:has-text("Spotify")');
  if (SHOTS) await page.screenshot({ path: join(SHOTS, "add.png") });
  await submit(page);
  await page.waitForSelector(".fav-app-card");
  check(await href(page, "Spotify") === "intent:#Intent;scheme=spotify;package=com.spotify.music;end", "a common app is added with its link");

  await add(page);
  check(!(await page.locator('.fav-app-choice:has-text("Spotify")').count()), "and not offered again");
  await submit(page);
  check((await error(page)).includes("name"), "it needs a name");
  await fields(page).nth(0).fill("Zmanim & Times");
  await fields(page).nth(1).fill("https://play.google.com/store/apps/details");
  await submit(page);
  check((await error(page)).includes("Play Store link"), "and an app");
  await fields(page).nth(1).fill("https://play.google.com/store/apps/details?id=com.zmanim.a_b&hl=en");
  await fields(page).nth(2).fill("javascript:alert(1)");
  await submit(page);
  check((await error(page)).includes("link has to start"), "a link that runs code is refused");
  await fields(page).nth(2).fill("");
  await submit(page);
  await card(page, "Zmanim").waitFor();
  check(await href(page, "Zmanim") === "intent:#Intent;package=com.zmanim.a_b;end", "a Play Store link is enough");
  await add(page);
  await fields(page).nth(0).fill("Again");
  await fields(page).nth(1).fill("com.zmanim.a_b");
  await submit(page);
  check((await error(page)).includes("already"), "the same app cannot be there twice");
  await page.keyboard.press("Escape");

  await card(page, "Zmanim").locator(".fav-menu-btn").click();
  await page.click('.fav-menu-item:text-is("Edit")');
  await fields(page).nth(0).fill("Zmanim");
  await fields(page).nth(2).fill("https://example.com/today?a=1");
  await submit(page);
  await page.waitForFunction(() => !document.querySelector(".fav-app-editor"));
  check(await card(page, "Zmanim").innerText().then((t) => t.includes("Zmanim") && !t.includes("Times")), "a name can be changed");
  check(await href(page, "Zmanim") === "intent://example.com/today?a=1#Intent;scheme=https;package=com.zmanim.a_b;end", "and the link");

  await page.click('.pane[data-view="favorites"] button[aria-label="Favorites options"]');
  await page.click("#menu-reorder");
  for (const [id, size] of [["com.spotify.music", "square"], ["com.zmanim.a_b", "compact"]]) {
    await page.click(`[data-fav-key="p:${id}"] .fav-size-btn`);
    await page.click(`.fav-size-option[data-size="${size}"]`);
  }
  await page.click('[data-fav-key="p:com.spotify.music"] [aria-label="Move favorite earlier"]');
  await page.click("#reorder-done");
  await page.waitForSelector(".fav-app-card.fav-size-square");
  await load(page);
  const order = await page.evaluate(() => globalThis.__MLD.favoritesLayout.slice());
  check(order.indexOf("p:com.spotify.music") === order.length - 3, "a new place is kept");
  check(await page.locator(".fav-app-card.fav-size-square").count() === 1 && await page.locator(".fav-app-card.fav-size-compact").count() === 1, "and the sizes");
  check((await href(page, "Zmanim")).includes("example.com"), "and the link, after resizing");
  await card(page, "Spotify").scrollIntoViewIfNeeded();
  if (SHOTS) await page.screenshot({ path: join(SHOTS, "favorites.png") });

  await card(page, "Spotify").locator(".fav-menu-btn").click();
  await page.click('.fav-menu-item:text-is("Remove")');
  await page.click(".confirm-popup.open .confirm-btn.danger");
  await page.waitForFunction(() => document.querySelectorAll(".fav-app-card").length === 1);
  await load(page);
  check(await keys(page) === "p:com.zmanim.a_b", "a removed one stays away");
  check(!page.errors.length, "no errors: " + page.errors.join("; "));

  const desk = await open();
  await card(desk, "Zmanim").locator(".fav-app-open").click();
  check(await desk.waitForFunction(() => document.body.innerText.includes("Zmanim opens on an Android tablet")).then(() => true, () => false), "elsewhere a tap says where it opens");
  check(!desk.errors.length, "no errors: " + desk.errors.join("; "));
} catch (e) {
  failures++;
  console.error("FAIL:", e.message);
} finally {
  await browser.close();
  server.kill();
}
console.log(failures ? failures + " failed" : "apps ok");
process.exit(failures ? 1 : 0);
