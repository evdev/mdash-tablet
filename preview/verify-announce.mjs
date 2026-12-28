// The announcement card with a real (made-up) microphone: hold, lock, pause, cancel, send, both ways to
// the hub, and that a dashboard without speakers loads none of it. Needs `npm run build` and Playwright.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.VERIFY_PORT || 5397);
const { chromium } = createRequire(import.meta.url)("playwright");
const CLOUD = "https://cloud.hubitat.com/api/hub/apps/1/";
const LAN = `http://192.168.0.2:${PORT}/`;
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
// The sample hub answers at a home network address, so that the browser applies its real rules for one.
const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP 192.168.0.2 127.0.0.1", `--ip-address-space-overrides=127.0.0.1:${PORT}=local`, "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=user-gesture-required"] });
const hub = (body = {}) => fetch(base + "announce/test", { method: "POST", body: JSON.stringify(body) }).then((r) => r.json());

// The page as it is behind Hubitat's cloud: an https address, and the hub on the home network next to it.
async function open({ from = "cloud", lan = "allowed", size = { width: 1280, height: 800 }, picked = ["9101", "9103"], setup } = {}) {
  const context = await browser.newContext({ viewport: size, hasTouch: true, locale: "en-US" });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.errors = []; page.asked = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("request", (r) => page.asked.push({ url: r.url(), size: (r.postData() || "").length }));
  await context.route("**/api.open-meteo.com/**", (r) => r.abort());
  await context.route("**127.0.0.1:1984/**", (r) => r.fulfill({ contentType: "text/html", body: "" }));
  const pass = (prefix) => async (route) => {
    const q = route.request();
    const r = await fetch(base + q.url().slice(prefix.length), { method: q.method(), body: q.postData() || undefined, headers: { "Content-Type": q.headers()["content-type"] || "" } });
    await route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: Buffer.from(await r.arrayBuffer()) });
  };
  if (from === "cloud") await context.route(CLOUD + "**", pass(CLOUD));
  if (lan === "allowed") await context.grantPermissions(["local-network-access"], { origin: "https://cloud.hubitat.com" });
  await page.addInitScript(([p, lanUrl]) => {
    localStorage.setItem("mdt_layout", JSON.stringify({ v: 2, wide: null, split: 0.5, left: "favorites", right: "sensors" }));
    if (p && !localStorage.getItem("mdt_announce")) localStorage.setItem("mdt_announce", JSON.stringify({ picked: p, volume: 45 }));
    globalThis.lanUrl = lanUrl;
  }, [picked, LAN + "dashboard?access_token=x"]);
  await setup?.(page);
  await page.goto(from === "cloud" ? CLOUD : base);
  await page.waitForSelector("#app.is-ready");
  await page.locator(".notification-popup.open button", { hasText: "Mark as Read" }).click({ timeout: 2000 }).catch(() => {});
  await page.waitForSelector(".ann-sp");
  // The address the hub sends in its settings; the sample hub has none.
  await page.evaluate(() => { globalThis.__MLD.cfg.localUrl = globalThis.lanUrl; localStorage.removeItem("mdt_local_url"); });
  return page;
}
const line = (page) => page.locator(".ann-line").innerText();
const says = (page, text, timeout = 8000) => page.waitForFunction((t) => document.querySelector(".ann-line")?.innerText.includes(t), text, { timeout }).then(() => true, async () => { console.error("  it says:", await line(page)); return false; });
const centre = async (page) => { const l = page.locator(".ann-mic"); await l.scrollIntoViewIfNeeded(); const b = await l.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
async function down(page) { const [x, y] = await centre(page); await page.mouse.move(x, y); await page.mouse.down(); await page.waitForSelector(".ann.is-rec"); return [x, y]; }
const pieces = (page, prefix) => page.asked.filter((r) => r.url.startsWith(prefix + "announce/part"));
// The length and loudness of what the hub got, as a browser hears it.
const hear = (page, mp3) => page.evaluate(async (b64) => {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const a = await new OfflineAudioContext(1, 16000, 16000).decodeAudioData(bytes.buffer);
  const pcm = a.getChannelData(0), peak = (s, e) => pcm.slice(s * a.sampleRate, e * a.sampleRate).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return { secs: a.duration, lead: peak(0, 0.9), voice: peak(1, a.duration) };
}, mp3);

async function holdAndSend() {
  const page = await open();
  check(!page.asked.some((r) => /app-mp3/.test(r.url)), "the encoder is not loaded before the button is pressed");
  check((await page.locator('.ann-sp[aria-checked="true"]').count()) === 2 && (await page.locator(".ann-head").innerText()).includes("2 speakers"), "the speakers chosen last time are checked");
  await down(page);
  await page.waitForTimeout(2500);
  check(/^0:0[12]/.test(await line(page)), "it counts while it records");
  await page.mouse.up();
  check(await says(page, "Playing"), "letting go sends it");
  const { jobs } = await hub(), job = jobs.at(-1);
  check(job.speakers.join() === "9101,9103" && job.volume === 45, "to the checked speakers, at the volume of the card");
  const sound = await hear(page, job.mp3);
  check(sound.secs > 3 && sound.secs < 5 && sound.lead < 0.02 && sound.voice > 0.05, "the hub has an MP3 of the recording, after a second of silence: " + JSON.stringify(sound));
  check(pieces(page, LAN).length === 1 && !pieces(page, CLOUD).length, "on the home network it goes straight to the hub");
  check(await says(page, "Sent"), "and it says when it is over");
  check(!page.errors.length, "no errors: " + page.errors.join("; "));
  await page.context().close();
}

async function lockAndCloud() {
  const page = await open({ lan: "refused" });
  let [x, y] = await down(page);
  await page.mouse.move(x, y - 90, { steps: 5 });
  await page.waitForSelector(".ann.is-live");
  await page.mouse.up();
  await page.waitForTimeout(1500);
  check((await line(page)).includes("hands-free"), "sliding up keeps recording without the finger");
  await page.click(".ann-pause");
  const at = await line(page);
  await page.waitForTimeout(700);
  check((await line(page)) === at && at.includes("Paused"), "a tap pauses, and the clock stands still");
  await page.click(".ann-listen");
  check((await line(page)).includes("Playing it back"), "it can be heard before sending");
  await page.click(".ann-pause");
  // Favorites is drawn again while recording.
  await page.evaluate(() => globalThis.__MLD.renderFavoritesView());
  await page.waitForTimeout(22000);
  check(await page.locator(".ann.is-live").count() === 1 && /^0:2/.test(await line(page)), "it goes on when Favorites is drawn again");
  await page.click('[data-sp="9102"]');
  await page.click(".ann-send");
  check(await says(page, "Playing"), "it is sent when the browser does not allow the home network");
  const parts = pieces(page, CLOUD);
  check(pieces(page, LAN).length === 1 && parts.length >= 2 && parts.every((p) => p.size < 100000), "then through the cloud, in pieces under its limit: " + parts.map((p) => p.size));
  const { jobs } = await hub();
  const sound = await hear(page, jobs.at(-1).mp3);
  check(sound.secs > 23 && sound.secs < 28 && jobs.at(-1).speakers.length === 3, "nothing is missing from it, and the speaker checked meanwhile gets it too: " + sound.secs);
  await page.click(".ann-act");
  check(await says(page, "Stopped") && (await hub()).jobs.at(-1).stopped, "Stop stops the speakers");
  check(!page.errors.length, "no errors: " + page.errors.join("; "));
  await page.context().close();
}

async function notSent() {
  const page = await open();
  const before = (await hub()).jobs.length;
  let [x, y] = await down(page);
  await page.waitForTimeout(900);
  await page.mouse.move(x - 95, y, { steps: 5 });
  check(await says(page, "Canceled"), "sliding left cancels");
  await page.mouse.up();
  await page.waitForTimeout(2600);
  await down(page);
  await page.mouse.up();
  check(await says(page, "Keep holding"), "a tap is too short");
  await page.waitForTimeout(2700);
  await page.locator(".ann-mic").focus();
  await page.keyboard.down(" ");
  await page.waitForSelector(".ann.is-rec");
  await page.keyboard.press("ArrowUp");
  await page.waitForSelector(".ann.is-live");
  await page.keyboard.up(" ");
  await page.click(".ann-trash");
  check(await says(page, "Deleted"), "and the bin deletes");
  check((await hub()).jobs.length === before, "nothing of that is sent");
  await page.click(".ann-all");
  check((await page.locator('.ann-sp[aria-checked="true"]').count()) === 4 && (await page.locator('[data-sp="9105"]').getAttribute("aria-checked")) === "false", "All checks every speaker that is there");
  await page.click(".ann-all");
  check(await says(page, "Choose a speaker"), "and a second time none");
  await page.click('[data-sp="9103"]');
  await page.reload();
  await page.waitForSelector(".ann-sp");
  check((await page.locator('.ann-sp[aria-checked="true"]').getAttribute("data-sp")) === "9103", "the choice is still there after a reload");
  // Moving it: it is one of the favorites, with one size.
  await page.evaluate(() => globalThis.__MLD.enterFavoritesReorderMode());
  await page.locator('.fav-reorder-item[data-fav-key="a:announce"] [aria-label="Move favorite later"]').click();
  await page.click("#reorder-done");
  await page.waitForSelector("#app:not(.reorder-mode)");
  const order = (await fetch(base + "data").then((r) => r.json())).config.favoritesLayout;
  check(order.indexOf("a:announce") === 1, "it can be moved like any favorite: " + order.slice(0, 3));
  await down(page);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  check(await page.locator(".quick-fav-grid > .ann-wrap").count() === 1, "and works as before afterwards");
  check(!page.errors.length, "no errors: " + page.errors.join("; "));
  await page.context().close();
}

async function plain() {
  // The page over http, as on the home network: browsers give it no microphone.
  const page = await open({ setup: (p) => p.addInitScript(() => Object.defineProperty(globalThis, "isSecureContext", { value: false })), from: "lan" });
  check(await says(page, "Microphone is blocked"), "without https it says that the microphone is blocked");
  check((await page.locator(".ann-act").innerText()) === "Open the cloud link", "and offers the cloud link");
  await page.context().close();
  const no = await open({ setup: (p) => p.addInitScript(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("no", "NotAllowedError"); }; }) });
  const [x, y] = await centre(no);
  await no.mouse.move(x, y); await no.mouse.down();
  check(await says(no, "Allow it for this page"), "a refused microphone says what to do");
  await no.mouse.up();
  check(!no.errors.length, "no errors: " + no.errors.join("; "));
  await no.context().close();
}

async function slowPermission() {
  // The browser asks, and the finger leaves the button to answer.
  const page = await open({ setup: (p) => p.addInitScript(() => {
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => { await new Promise((r) => { globalThis.allow = r; }); globalThis.given = await real(c); return globalThis.given; };
  }) });
  const [x, y] = await centre(page);
  await page.mouse.move(x, y); await page.mouse.down();
  await page.waitForSelector(".ann.is-wait");
  await page.mouse.up();
  await page.evaluate(() => globalThis.allow());
  check(await says(page, "The microphone is ready"), "after the browser has asked, nothing is recorded yet");
  check(await page.evaluate(() => globalThis.given.getTracks().every((t) => t.readyState === "ended")), "and the microphone is off again");
  await page.context().close();
}

try {
  const only = process.env.ONLY?.split(",");
  const parts = { holdAndSend, notSent, plain, slowPermission, lockAndCloud, twoTablets, failing, empty };
  for (const [name, run] of Object.entries(parts)) if (!only || only.includes(name)) await run();
} finally {
  await browser.close();
  server.kill();
}

async function failing() {
  await hub({ failing: ["9103"] });
  const page = await open();
  await down(page);
  await page.waitForTimeout(1000);
  await page.mouse.up();
  check(await says(page, "Sent to 1 of 2", 12000), "a speaker that does not play is named");
  check((await page.locator('[data-sp="9103"] small').innerText()) === "Didn't play" && (await line(page)).includes("Apple Home"), "with what to look at for AirPlay");
  await hub({ failing: [] });
  await page.click(".ann-act");
  check(await says(page, "Sent\n", 12000), "it can be tried again");
  check((await hub()).jobs.at(-1).speakers.join() === "9103", "only on that one");
  await hub({ ready: false });
  await page.reload();
  check(await says(page, "Repair"), "a hub without the second app says how to add it");
  await hub({ ready: true });
  check(!page.errors.length, "no errors: " + page.errors.join("; "));
  await page.context().close();
}

async function twoTablets() {
  const [one, two] = [await open({ picked: ["9101"] }), await open({ picked: ["9103"] })];
  for (const [page, secs] of [[one, 8000], [two, 1500]]) {
    await down(page);
    await page.waitForTimeout(secs);
    await page.mouse.up();
    check(await says(page, "Playing"), "each tablet plays its own message");
  }
  await one.waitForTimeout(1500);
  check((await line(one)).includes("Playing"), "a message to other speakers does not end the first one");
  await one.click(".ann-act");
  check(await says(one, "Stopped"), "which can still be stopped");
  const [first, second] = (await hub()).jobs.slice(-2);
  check(first.stopped && !second.stopped, "without stopping the other");
  await one.context().close();
  await two.context().close();
}

async function empty() {
  await hub({ speakers: [] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const asked = [];
  page.on("request", (r) => asked.push(r.url()));
  await page.addInitScript(() => localStorage.setItem("mdt_layout", JSON.stringify({ v: 2, wide: null, split: 0.5, left: "favorites", right: "sensors" })));
  await page.goto(base);
  await page.waitForSelector("#app.is-ready");
  await page.waitForTimeout(3000);
  check(!asked.some((u) => /announce|mp3/.test(u)) && !(await page.locator(".ann-wrap").count()), "without speakers there is no card, and none of it is loaded");
  await context.close();
}

if (failures) { console.error(`${failures} announcement check(s) failed`); process.exit(1); }
console.log("announcements ok");
