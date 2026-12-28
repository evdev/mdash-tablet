// mDash Tablet: the side menu, the stage with its two panes, the room view and the
// whole-house drawer. Loads after app-post.js. The dashboard calls the functions
// exported at the bottom by name.
(() => {
  "use strict";
  const M = globalThis.__MLD;
  if (!M?.buildDom) {
    console.error("mDash Tablet: upload mdt-app-post.js before mdt-tablet.js");
    return;
  }
  const { stageLayout: layout, VIEW_LABELS, DRAWER_VIEWS, viewOn } = M;
  const byId = (id) => document.getElementById(id);
  const APP = byId("app");
  const STAGE = byId("stage");
  const DIVIDER = byId("stage-divider");
  const SWAP_BTN = byId("stage-swap");
  const PANE_MENU = byId("pane-menu");
  const DRAWER = byId("house-drawer");
  const BACKDROP = byId("drawer-backdrop");
  const HANDLE = byId("house-handle");
  const HOUSE_BTN = byId("house-btn");
  const CLOCK_EL = byId("desk-clock");
  const DATE_EL = byId("desk-date");
  const LAYOUT_KEY = "mdt_layout";
  const HOLD_MS = 500;
  const NARROW_PX = 720; // below this the stage shows one pane at a time

  const ICON = {
    more: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="12" cy="19" r="1.9"/></svg>',
    wide: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 15v5h-5M4 4l6 6M20 20l-6-6"/></svg>',
    split: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M12 5v14"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  };
  const LOST_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 8.5v5M12 17.2v.1M10.3 4.2 2.8 17.4A2 2 0 0 0 4.5 20.4h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z"/></svg>';
  const CENTRAL = {
    thermostats: "tstat-central-btn", music: "music-central-btn", blinds: "blinds-central-btn", fans: "fan-central-btn",
  };
  const HAS_MENU = new Set([
    "rooms", "room", "lights", "favorites", "outlets", "thermostats", "blinds", "fans", "locks", "sensors", "music", "cameras",
  ]);

  let restored = false;
  let split = 0.5;
  let autoWide = false; // full width was chosen for a narrow screen, not by the person

  const busy = () => APP.classList.contains("reorder-mode") || M.isRenameMode();

  function iconBtn(cls, label, svg, onClick) {
    const b = ce("button", "ghost-btn icon-btn " + cls);
    b.type = "button";
    b.innerHTML = svg;
    b.setAttribute("aria-label", label);
    M.applyTip(b, label);
    b.addEventListener("click", (e) => { e.stopPropagation(); M.hapticTap(); onClick(b); });
    return b;
  }

  // ---------- views ----------
  const panes = new Map(); // view id -> { el, head, body, titleEl, metaEl, wideBtn, closeBtn, extra }

  function buildHead(id, head) {
    head.replaceChildren();
    const titles = ce("div", "pane-titles");
    const titleEl = ce("h2", "quick-title");
    titleEl.textContent = VIEW_LABELS[id];
    const metaEl = ce("div", "room-meta");
    metaEl.hidden = true;
    titles.append(titleEl, metaEl);
    const extra = ce("div", "pane-extra");
    if (CENTRAL[id]) extra.appendChild(byId(CENTRAL[id]));
    const tools = ce("div", "pane-tools");
    if (HAS_MENU.has(id)) {
      const more = iconBtn("pane-more", VIEW_LABELS[id] + " options", ICON.more, (b) => togglePaneMenu(id, b));
      more.setAttribute("aria-haspopup", "menu");
      tools.appendChild(more);
    }
    const wideBtn = iconBtn("pane-wide", "Full width", ICON.wide, () => toggleWide(id));
    const closeBtn = iconBtn("pane-close", "Close " + VIEW_LABELS[id], ICON.close, () => closeView(id));
    tools.append(wideBtn, closeBtn);
    head.classList.add("quick-head");
    head.append(titles, extra, tools);
    return { titleEl, metaEl, extra, wideBtn, closeBtn };
  }

  function pane(id) {
    let p = panes.get(id);
    if (p) return p;
    let el = STAGE.querySelector('.pane[data-view="' + id + '"]');
    if (!el) {
      el = ce("section", "pane");
      el.dataset.view = id;
      el.setAttribute("aria-label", VIEW_LABELS[id]);
      el.hidden = true;
      el.append(ce("header", "pane-head"), ce("div", "pane-body"));
      STAGE.insertBefore(el, DIVIDER);
    }
    const head = el.querySelector(".pane-head");
    p = { el, head, body: el.querySelector(".pane-body"), ...buildHead(id, head) };
    panes.set(id, p);
    return p;
  }

  const drawerSections = new Map(); // view id -> { el, body }

  function viewHost(id) {
    if (DRAWER_VIEWS.includes(id)) return drawerSection(id).body;
    return pane(id).body;
  }

  function hasContent(id) {
    if (id === "rooms") return true;
    if (id === "room") return layout.room != null && roomHasDevices(layout.room);
    return M.viewHasContent(id);
  }

  // ---------- which views are on the stage ----------
  function visibleViews() {
    if (layout.wide) return [layout[layout.wide]];
    return [layout.left, layout.right].filter(Boolean);
  }

  function isNarrow() { return STAGE.clientWidth > 0 && STAGE.clientWidth < NARROW_PX && !isStacked(); }
  function isStacked() { return window.innerHeight > window.innerWidth; }

  let shown = ["rooms"];

  function applyLayout(options) {
    if (!layout.left) { layout.left = layout.right || "rooms"; layout.right = null; }
    if (!layout.right || layout.left === layout.right) {
      layout.right = null;
      layout.wide = null;
    }
    if (layout.right && isNarrow()) {
      if (!layout.wide) { layout.wide = "right"; autoWide = true; }
    } else if (autoWide) {
      layout.wide = null;
      autoWide = false;
    }
    const now = visibleViews();
    const leaving = shown.filter((id) => !now.includes(id));
    const entering = now.filter((id) => !shown.includes(id));
    if (leaving.length || entering.length) {
      closePaneMenu();
      M.closeFloatingPanels();
    }
    shown = now;
    for (const id of leaving) M.hideView(id);
    for (const id of now) pane(id);
    for (const [id, p] of panes) {
      const on = now.includes(id);
      p.el.hidden = !on;
      p.el.classList.toggle("is-left", on && id === layout.left);
      p.el.classList.toggle("is-right", on && id === layout.right);
      const isWide = !!layout.wide && layout[layout.wide] === id;
      p.wideBtn.hidden = !layout.right || (isWide && autoWide);
      p.wideBtn.innerHTML = isWide ? ICON.split : ICON.wide;
      p.wideBtn.setAttribute("aria-label", isWide ? "Show both" : "Full width");
      p.wideBtn.setAttribute("data-tip", isWide ? "Show both" : "Full width");
      p.closeBtn.hidden = id === "rooms" && !layout.right;
    }
    STAGE.classList.toggle("is-split", now.length === 2);
    DIVIDER.hidden = now.length !== 2;
    paintSplit();
    for (const id of entering) if (id !== "rooms") M.showView(id);
    if (entering.includes("cameras") || leaving.length || entering.length) M.applySearch();
    paintRail();
    paintOpenRoom();
    if (!options?.restoring) saveLayout();
  }

  function paintSplit() {
    STAGE.style.setProperty("--first", split + "fr");
    STAGE.style.setProperty("--second", 1 - split + "fr");
  }

  function paintRail() {
    for (const [key, rec] of M.navEls) {
      const on = viewOn(key);
      rec.btn.classList.toggle("is-tab-active", on);
      if (on) rec.btn.setAttribute("aria-current", "true");
      else rec.btn.removeAttribute("aria-current");
    }
  }

  function saveLayout() {
    if (!restored) return;
    try {
      localStorage.setItem(LAYOUT_KEY, JSON.stringify({
        v: 2, left: layout.left, right: layout.right, wide: autoWide ? null : layout.wide, room: layout.room, split,
      }));
    } catch {}
  }

  function sideOf(id) {
    return layout.left === id ? "left" : layout.right === id ? "right" : null;
  }

  // Open a view beside the one that is already there. "beside" names the view to keep.
  function openView(id, beside) {
    const side = sideOf(id);
    if (side) {
      if (layout.wide && layout.wide !== side) layout.wide = side;
      applyLayout();
      return;
    }
    const target = beside && layout.right === beside ? "left" : "right";
    layout[target] = id;
    layout.wide = null;
    if (isNarrow()) { layout.wide = target; autoWide = true; }
    applyLayout();
  }

  function closeView(id) {
    if (busy()) return;
    const side = sideOf(id);
    if (!side) return;
    layout[side] = null;
    if (!layout.left && !layout.right) layout.left = "rooms";
    layout.wide = null;
    applyLayout();
  }

  // Put a view in the main place. The one beside it stays, or trades places if it was that one.
  function openMain(id) {
    if (layout.left === id && viewOn(id)) {
      pane(id).body.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (layout.right === id) {
      layout.right = layout.left;
      split = 1 - split;
    }
    layout.left = id;
    if (layout.wide) layout.wide = "left";
    applyLayout();
  }

  // A press on the side menu changes the main view. Holding opens the view beside it, or
  // closes it there.
  function railTap(id) {
    if (APP.classList.contains("reorder-mode")) return;
    if (M.isRenameMode()) M.exitRenameMode();
    openMain(id);
  }

  function railHold(id) {
    if (busy()) return;
    if (layout.right === id && viewOn(id)) closeView(id);
    else if (layout.left === id) M.flash(VIEW_LABELS[id] + " is already the main view");
    else openView(id);
  }

  function setupRailHold() {
    const nav = document.querySelector(".quick-nav");
    let timer = null;
    let from = null;
    let held = false;
    const viewOf = (target) => {
      for (const [id, rec] of M.navEls) if (rec.btn?.contains(target)) return id;
      return null;
    };
    const cancel = () => { clearTimeout(timer); from = null; };
    const hold = (id) => { held = true; M.hapticTap(); railHold(id); };
    nav.addEventListener("pointerdown", (e) => {
      cancel();
      held = false;
      const id = viewOf(e.target);
      if (!id || e.button || busy()) return;
      from = { x: e.clientX, y: e.clientY };
      timer = setTimeout(() => { from = null; hold(id); }, HOLD_MS);
    });
    nav.addEventListener("pointermove", (e) => {
      if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 10) cancel();
    });
    for (const type of ["pointerup", "pointercancel", "pointerleave"]) nav.addEventListener(type, cancel);
    nav.addEventListener("contextmenu", (e) => e.preventDefault());
    nav.addEventListener("keydown", (e) => {
      const id = e.key === "Enter" && e.shiftKey ? viewOf(e.target) : null;
      if (!id) return;
      e.preventDefault();
      railHold(id);
    });
    // The click that ends a hold is not a press.
    nav.addEventListener("click", (e) => {
      if (!held) return;
      held = false;
      e.preventDefault();
      e.stopPropagation();
    }, true);
    for (const [id, rec] of M.navEls) if (rec.btn) rec.btn.title = VIEW_LABELS[id] + ". Hold to open it beside the main view";
  }

  function toggleWide(id) {
    if (busy()) return;
    const side = sideOf(id);
    layout.wide = layout.wide === side ? null : side;
    autoWide = false;
    applyLayout();
  }

  function swapPanes() {
    if (busy() || !layout.right) return;
    [layout.left, layout.right] = [layout.right, layout.left];
    split = 1 - split;
    applyLayout();
  }

  function restoreLayout(defaultTab) {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(LAYOUT_KEY) || "null"); } catch {}
    const known = (id) => (VIEW_LABELS[id] && !DRAWER_VIEWS.includes(id) ? id : null);
    // Before version 2 the room list was the view called "lights".
    if (saved && !saved.v) for (const side of ["left", "right"]) if (saved[side] === "lights") saved[side] = "rooms";
    if (saved && known(saved.left)) {
      layout.room = saved.room ?? null;
      layout.left = known(saved.left);
      layout.right = known(saved.right);
      layout.wide = saved.wide === "left" || saved.wide === "right" ? saved.wide : null;
      if (saved.split > 0.2 && saved.split < 0.8) split = saved.split;
    } else {
      layout.left = "rooms";
      const first = known(defaultTab);
      if (first && first !== "rooms" && first !== "room") layout.right = first;
      else if (M.favorites.length) layout.right = "favorites";
    }
    for (const side of ["left", "right"]) if (layout[side] && !hasContent(layout[side])) layout[side] = null;
    applyLayout({ restoring: true });
    restored = true;
    APP.classList.add("is-ready");
    // Holding a control to change it for a while. Nothing waits for it.
    setTimeout(() => loadLate("now", () => M.drawNow).catch((e) => console.error("mDash Tablet:", e.message)), 300);
    M.refreshOpenViews();
    M.applySearch();
  }

  // A view whose last device was removed in the app settings closes itself.
  function dropEmptyViews() {
    if (restored) {
      let changed = false;
      for (const side of ["left", "right"]) {
        if (layout[side] && !hasContent(layout[side])) { layout[side] = null; changed = true; }
      }
      if (changed) applyLayout();
    }
    refreshHouse();
  }

  // ---------- divider ----------
  function setupDivider() {
    let start = null;
    const at = (e) => (isStacked() ? e.clientY : e.clientX);
    DIVIDER.addEventListener("pointerdown", (e) => {
      if (e.button) return;
      start = { pos: at(e), moved: false };
      try { DIVIDER.setPointerCapture(e.pointerId); } catch {}
    });
    DIVIDER.addEventListener("pointermove", (e) => {
      if (!start) return;
      if (!start.moved && Math.abs(at(e) - start.pos) < 8) return;
      start.moved = true;
      APP.classList.add("is-resizing");
      const r = STAGE.getBoundingClientRect();
      const f = isStacked() ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
      split = Math.min(0.68, Math.max(0.32, Math.abs(f - 0.5) < 0.025 ? 0.5 : f));
      paintSplit();
    });
    const end = (e) => {
      if (!start) return;
      const moved = start.moved;
      start = null;
      APP.classList.remove("is-resizing");
      if (e.type === "pointercancel") return;
      if (moved) saveLayout();
      else if (SWAP_BTN.contains(document.elementFromPoint(e.clientX, e.clientY))) {
        M.hapticTap();
        swapPanes();
      }
    };
    DIVIDER.addEventListener("pointerup", end);
    DIVIDER.addEventListener("pointercancel", end);
    SWAP_BTN.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); swapPanes(); }
    });
  }

  // ---------- the menu ----------
  // It opens on a short page. Sounds and the connection have pages of their own, and their
  // rows say how things are set now.
  const MAIN_MENU = byId("topbar-overflow-menu");

  function paintMainMenu() {
    const saver = M.saverKit?.config();
    const on = (id) => (byId(id).checked ? "on" : "off");
    byId("menu-saver-sub").textContent = !saver ? "" : !saver.on ? "Off" : "Starts after " + saver.after + (saver.after === 1 ? " minute" : " minutes");
    byId("menu-sound-sub").textContent = "Sounds " + on("menu-notif-sound") + ", vibration " + on("menu-haptics");
    const cloud = M.isCloudOrigin();
    byId("menu-link-sub").textContent = cloud ? "Cloud link" : "Local link";
    byId("menu-link-note").textContent = cloud
      ? "You are on the cloud link. It works anywhere. The local link is faster at home."
      : "You are on the local link. It is fast, and works only on your home network.";
  }

  function showMenuPage(name) {
    // A page keeps the height of the first one, so that the back button stays in reach.
    MAIN_MENU.style.minHeight = name === "home" ? "" : MAIN_MENU.offsetHeight + "px";
    for (const p of MAIN_MENU.querySelectorAll(".mm-page")) p.hidden = p.dataset.page !== name;
    MAIN_MENU.scrollTop = 0;
    paintMainMenu();
  }

  function setupMainMenu() {
    for (const row of MAIN_MENU.querySelectorAll("[data-to]")) {
      const page = MAIN_MENU.querySelector('[data-page="' + row.dataset.to + '"]');
      const back = page.querySelector(".mm-back");
      row.addEventListener("click", () => { M.hapticTap(); showMenuPage(row.dataset.to); back.focus({ preventScroll: true }); });
      back.addEventListener("click", () => { M.hapticTap(); showMenuPage("home"); row.focus({ preventScroll: true }); });
    }
  }

  // ---------- pane menu ----------
  let paneMenuAnchor = null;

  function closePaneMenu() {
    if (PANE_MENU.hidden) return;
    PANE_MENU.hidden = true;
    layout.menu = null;
    paneMenuAnchor?.setAttribute("aria-expanded", "false");
    paneMenuAnchor = null;
  }

  function togglePaneMenu(id, btn) {
    if (layout.menu === id) { closePaneMenu(); return; }
    if (busy()) return;
    closePaneMenu();
    M.closeTopbarOverflowMenu();
    layout.menu = id;
    M.updateCamerasLayoutMenuVisibility();
    M.updateSensorsOrgMenuVisibility();
    M.updateAddWidgetMenuVisibility();
    M.updateReorderMenuLabel();
    M.updateRenameMenuVisibility();
    M.updateExpandAllBtn();
    PANE_MENU.hidden = false;
    paneMenuAnchor = btn;
    btn.setAttribute("aria-expanded", "true");
    const r = btn.getBoundingClientRect();
    PANE_MENU.style.top = r.bottom + 6 + "px";
    PANE_MENU.style.left = Math.max(8, Math.min(window.innerWidth - PANE_MENU.offsetWidth - 8, r.right - PANE_MENU.offsetWidth)) + "px";
  }

  document.addEventListener("pointerdown", (e) => {
    if (!PANE_MENU.hidden && !PANE_MENU.contains(e.target) && !paneMenuAnchor?.contains(e.target)) closePaneMenu();
  }, true);

  // ---------- rooms ----------
  const inRoom = (list, rid) => (list || []).filter((d) => normalizeRoomId(d.r) === rid);

  function roomDevices(rid) {
    const name = M.roomMap.get(rid) || "";
    const sort = (list) => sortDevicesInRoom(list, name);
    const merged = M.mergedSensorList ? M.mergedSensorList() : [...M.tempSensors, ...M.sensors, ...M.valves];
    return {
      lights: sort(inRoom(M.devices, rid)),
      outlets: sort(inRoom(M.outlets, rid)),
      thermostats: inRoom(M.sortThermostatsByOrder(M.thermostats, M.cfg.thermostatOrder), rid),
      shades: sort(inRoom(M.windowShades, rid)),
      fans: sort(inRoom(M.ceilingFans, rid)),
      locks: sort(inRoom(M.locks, rid)),
      garages: sort(inRoom(M.garageDoors, rid)),
      music: sort(inRoom(M.music, rid)),
      sensors: inRoom(merged, rid),
    };
  }

  function roomHasDevices(rid) {
    const id = normalizeRoomId(rid);
    return [M.devices, M.outlets, M.thermostats, M.tempSensors, M.sensors, M.valves, M.windowShades,
      M.ceilingFans, M.locks, M.garageDoors, M.music].some((list) => (list || []).some((d) => normalizeRoomId(d.r) === id));
  }

  function roomDeviceMatches(rid, q) {
    return Object.values(roomDevices(normalizeRoomId(rid))).some((list) =>
      list.some((d) => String(d.n || "").toLowerCase().includes(q)));
  }

  function openRoom(rid) {
    if (layout.room === rid && viewOn("room")) closeView("room");
    else showRoom(rid);
  }

  function showRoom(rid) {
    layout.room = rid;
    if (viewOn("room")) {
      renderRoomView();
      pane("room").body.scrollTop = 0;
      M.applySearch();
      paintOpenRoom();
      saveLayout();
      return;
    }
    openView("room", "rooms");
  }

  function paintOpenRoom() {
    const open = viewOn("room") ? layout.room : null;
    for (const [rid, rec] of M.roomEls) rec.card.classList.toggle("is-open", rid === open);
  }

  // The whole room card opens the room, apart from its own buttons.
  function attachRoomOpen(card, rid) {
    const title = card.querySelector(".room-title");
    title.setAttribute("role", "button");
    title.tabIndex = 0;
    title.setAttribute("aria-label", "Open " + (M.roomMap.get(rid) || "Unassigned"));
    const go = () => { M.hapticTap(); openRoom(rid); };
    card.addEventListener("click", (e) => {
      if (busy() || e.target.closest("button, .room-toggle")) return;
      go();
    });
    title.addEventListener("keydown", (e) => {
      if (busy() || (e.key !== "Enter" && e.key !== " ")) return;
      e.preventDefault();
      go();
    });
  }

  function chip(text, svg, tone) {
    const el = ce("span", "room-chip" + (tone ? " is-" + tone : ""));
    if (svg) {
      const i = ce("span", "room-chip-icon");
      i.innerHTML = svg;
      el.appendChild(i);
    }
    el.appendChild(document.createTextNode(text));
    return el;
  }

  // What else is going on in the room, besides its lights.
  function roomFacts(rid) {
    const d = roomDevices(rid);
    const out = [];
    const many = (n, one, more) => (n === 1 ? one : n + " " + more);
    const meta = SENSOR_TYPE_META;
    const type = (t) => d.sensors.filter((s) => s.t === t && sensorDisplay(s).alert);
    const danger = new Map(d.sensors.flatMap(hazards));
    if (danger.has("leak")) out.push(["Water", meta.leak.svg, "danger"]);
    if (danger.has("smoke")) out.push([danger.get("smoke") === "CO" ? "CO" : "Smoke", meta.smoke.svg, "danger"]);
    const unlocked = d.locks.filter((l) => !M.effectiveLock(l)).length;
    if (d.locks.length) out.push(unlocked ? [many(unlocked, "Unlocked", "unlocked"), LOCK_OPEN_SVG, "warn"] : ["Locked", LOCK_CLOSED_SVG, ""]);
    const openDoors = d.garages.filter((g) => M.garageIsOpen(g)).length;
    if (openDoors) out.push([many(openDoors, "Garage open", "garages open"), meta.contact.svg, "warn"]);
    const contacts = type("contact").length;
    if (contacts) out.push([many(contacts, "Open", "open"), meta.contact.svg, "warn"]);
    if (type("motion").length) out.push(["Motion", meta.motion.svg, "warn"]);
    const fans = d.fans.filter((f) => M.effectiveFanOn(f)).length;
    if (fans) out.push([many(fans, "Fan on", "fans on"), FAN_BTN_SVG, "on"]);
    const shades = d.shades.filter((s) => M.effectiveShadeState(s) !== "closed").length;
    if (d.shades.length) out.push([shades ? many(shades, "Blind open", "blinds open") : "Blinds closed", SHADE_OPEN_SVG, ""]);
    const playing = d.music.find((m) => M.isMusicPlaying(M.effectiveMusicStatus(m)));
    if (playing) out.push([playing.tr || "Playing", MUSIC_PLAY_SVG, "on"]);
    const hum = d.sensors.map(humidityOf).find((v) => v != null);
    if (hum != null) out.push([hum + "%", meta.humidity.svg, ""]);
    return out;
  }

  function humidityOf(s) {
    const raw = s.t === "humidity" ? s.v : (s.ex || []).find((e) => e.k === "humidity")?.v;
    const n = Math.round(Number(raw));
    return raw == null || raw === "" || isNaN(n) ? null : n;
  }

  function paintRoomCard(rid, rec, text) {
    if (rec.meta.textContent !== text) rec.meta.textContent = text;
    const facts = roomFacts(rid);
    const sig = JSON.stringify(facts.map((f) => [f[0], f[2]]));
    if (rec.factSig === sig) return;
    rec.factSig = sig;
    rec.foot.replaceChildren(...facts.map((f) => chip(...f)));
    rec.foot.hidden = !facts.length;
  }

  // ---------- room view ----------
  // The cards themselves, their sizes and their order are in cards.js.
  let roomSig = "";
  const roomSignature = (d) => layout.room + "|" + (M.roomMap.get(layout.room) || "") + "|"
    + JSON.stringify(M.cfg.roomCards?.[layout.room] || null) + "|"
    + Object.entries(d).map(([k, list]) => k + ":" + list.map((x) => x.i + (x.t || "")).join(",")).join("|");

  function renderRoomView() {
    const p = pane("room");
    const d = roomDevices(layout.room);
    roomSig = roomSignature(d);
    M.setViewClass(p.body, "quick-body room-view");
    paintRoomHead(p, d);
    M.renderRoomCards(p.body, layout.room, d);
    M.updateStates();
  }

  function paintRoomHead(p, d) {
    const rid = layout.room;
    p.titleEl.textContent = rid === -1 ? "Unassigned" : (M.roomMap.get(rid) || "Room");
    p.metaEl.hidden = false;
    if (!p.extra.firstChild) {
      const wrap = ce("div", "room-toggle");
      for (const cmd of ["off", "on"]) {
        const b = ce("button", "btn-" + cmd);
        b.type = "button";
        b.textContent = cmd === "on" ? "On" : "Off";
        b.addEventListener("click", () => M.roomAll(layout.room, cmd));
        wrap.appendChild(b);
      }
      p.extra.appendChild(wrap);
    }
    p.extra.firstChild.dataset.roomId = rid;
    p.extra.hidden = !d.lights.length;
    paintRoomState();
  }

  function paintRoomState() {
    const p = panes.get("room");
    if (!p || !viewOn("room")) return;
    const rec = M.roomEls.get(layout.room);
    if (!rec) return;
    p.metaEl.textContent = rec.meta.textContent;
    p.titleEl.textContent = rec.nameEl.textContent;
    for (const s of ["room-all-on", "room-all-off", "room-mixed"]) p.head.classList.toggle(s, rec.card.classList.contains(s));
  }

  function refreshRoomView() {
    if (!viewOn("room")) return;
    if (!roomHasDevices(layout.room)) return;
    const d = roomDevices(layout.room);
    if (!M.isCardEditActive() && roomSignature(d) !== roomSig) {
      const top = pane("room").body.scrollTop;
      renderRoomView();
      pane("room").body.scrollTop = top;
      M.applySearch();
      return;
    }
    for (const x of d.thermostats) M.updateQuickTstatCard(x);
    for (const x of d.shades) M.updateFavoriteShadeTile(x);
    for (const x of d.fans) M.updateFanTile(x);
    for (const x of d.locks) M.updateFavoriteLockRow(x);
    for (const x of d.garages) M.updateFavoriteGarageRow(x);
    for (const x of d.music) M.updateFavoriteMusicRow(x);
    for (const x of d.sensors) M.updateSensorCard(x);
    paintRoomState();
  }

  // Water, smoke and CO a sensor reports now, as [type, word]. A device chosen as another kind of
  // sensor reports them among its other readings.
  function hazards(s) {
    const out = [];
    const shows = s.t === "leak" || s.t === "smoke" ? sensorDisplay(s) : null;
    if (shows?.alert) out.push([s.t, shows.pill || shows.hero]);
    for (const e of s.ex || []) {
      const v = String(e.v || "").toLowerCase();
      const hit = e.k === "water" && v === "wet" ? ["leak", "Wet"]
        : e.k === "smoke" && v === "detected" ? ["smoke", "Smoke detected"]
        : e.k === "carbonmonoxide" && v === "detected" ? ["smoke", "CO"] : null;
      if (hit && !out.some((o) => o[0] === hit[0])) out.push(hit);
    }
    return out;
  }

  // ---------- what needs attention ----------
  // Shared by the drawer and the screensaver. urgent: shown over everything.
  function attention() {
    const out = [];
    const where = (d) => M.roomLabel(d.r);
    const add = (urgent, text, d, svg, view, kind) => out.push({ urgent, text, kind, meta: d ? where(d) : "Security", svg, view, room: d ? normalizeRoomId(d.r) : null });
    if (M.hsmEnabled && hsmHasActiveAlert(M.hsmAlert)) {
      add(true, hsmAlertLabel(M.hsmAlert, M.hsmAlertDesc), null, SECURITY_SVG, "security");
    }
    // Everything below is only as new as the hub's last answer.
    if (layout.lost) {
      const since = new Date(layout.heardAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      out.push({ lost: true, text: "Cannot reach the hub", meta: "Showing how things were at " + since, svg: LOST_SVG });
    }
    const list = M.mergedSensorList ? M.mergedSensorList() : [];
    for (const s of list) {
      for (const [t, word] of hazards(s)) add(true, s.n + ": " + word, s, SENSOR_TYPE_META[t].svg, "sensors");
    }
    for (const l of M.locks) {
      if (M.effectiveLock(l)) continue;
      add(false, (l.n || "Lock") + " is " + M.lockStatusLabel(l).toLowerCase(), l, LOCK_OPEN_SVG, "locks", "locks");
    }
    for (const g of M.garageDoors) {
      if (M.garageIsOpen(g)) add(false, (g.n || "Garage") + " is " + M.garageStatusLabel(g).toLowerCase(), g, SENSOR_TYPE_META.contact.svg, "locks", "doors");
    }
    for (const s of list) {
      if (s.t === "contact" && sensorDisplay(s).alert) add(false, s.n + " is open", s, SENSOR_TYPE_META.contact.svg, "sensors", "doors");
    }
    const low = list.filter((s) => { const b = M.sensorBatteryPct(s); return b != null && b <= 15; });
    for (const s of low) add(false, s.n + " battery is at " + M.sensorBatteryPct(s) + "%", s, SENSOR_TYPE_META[s.t]?.svg || SENSORS_SVG, "sensors", "batteries");
    return out;
  }

  function attentionRow(a, onTap) {
    const row = ce(onTap ? "button" : "div", "attention-row" + (a.urgent ? " is-urgent" : ""));
    if (onTap) { row.type = "button"; row.addEventListener("click", onTap); }
    const icon = ce("span", "attention-icon");
    icon.innerHTML = a.svg;
    const info = ce("span", "quick-lock-info");
    const t = ce("span", "quick-fav-name");
    t.textContent = a.text;
    const m = ce("span", "quick-fav-meta");
    m.textContent = a.meta;
    info.append(t, m);
    row.append(icon, info);
    return row;
  }

  // ---------- whole-house drawer ----------
  let attentionBox = null;

  function buildDrawer() {
    const head = ce("div", "quick-head drawer-head");
    const title = ce("h2", "quick-title");
    title.textContent = "Whole house";
    head.append(title, iconBtn("drawer-close", "Close", ICON.close, closeDrawer));
    const scroll = ce("div", "drawer-scroll");
    attentionBox = ce("div", "drawer-attention");
    scroll.appendChild(attentionBox);
    DRAWER.append(head, scroll);
    for (const id of DRAWER_VIEWS) drawerSection(id);
    dragToClose(head);
  }

  function drawerSection(id) {
    let s = drawerSections.get(id);
    if (s) return s;
    const el = ce("section", "drawer-section");
    el.dataset.view = id;
    const t = ce("h3", "sensor-type-label");
    t.textContent = VIEW_LABELS[id];
    const body = ce("div", "pane-body");
    el.append(t, body);
    DRAWER.querySelector(".drawer-scroll").appendChild(el);
    s = { el, body };
    drawerSections.set(id, s);
    return s;
  }

  function openDrawer() {
    if (busy() || layout.drawer) return;
    M.closeFloatingPanels();
    closePaneMenu();
    M.closeTopbarOverflowMenu();
    layout.drawer = true;
    houseSig = "";
    for (const id of DRAWER_VIEWS) if (M.viewHasContent(id)) M.showView(id);
    refreshHouse();
    DRAWER.hidden = BACKDROP.hidden = false;
    void DRAWER.offsetWidth; // start the slide from the closed position
    DRAWER.style.transform = "";
    DRAWER.classList.add("open");
    BACKDROP.classList.add("open");
    HOUSE_BTN.setAttribute("aria-expanded", "true");
  }

  let drawerHideTimer = null;

  function closeDrawer() {
    if (!layout.drawer) return;
    layout.drawer = false;
    DRAWER.style.transform = "";
    DRAWER.classList.remove("open");
    BACKDROP.classList.remove("open");
    HOUSE_BTN.setAttribute("aria-expanded", "false");
    clearTimeout(drawerHideTimer);
    drawerHideTimer = setTimeout(() => {
      if (!layout.drawer) DRAWER.hidden = BACKDROP.hidden = true;
    }, 260);
  }

  function dragToClose(head) {
    let from = null;
    head.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      from = e.clientX;
      try { head.setPointerCapture(e.pointerId); } catch {}
    });
    head.addEventListener("pointermove", (e) => {
      if (from != null) DRAWER.style.transform = "translateX(" + Math.max(0, e.clientX - from) + "px)";
    });
    const end = (e) => {
      if (from == null) return;
      const dx = e.clientX - from;
      from = null;
      DRAWER.style.transform = "";
      if (dx > 70) closeDrawer();
    };
    head.addEventListener("pointerup", end);
    head.addEventListener("pointercancel", end);
  }

  // Pull the handle on the right edge, or tap it.
  function setupHandle() {
    let from = null;
    let opened = false;
    HANDLE.addEventListener("pointerdown", (e) => {
      from = e.clientX;
      opened = false;
      try { HANDLE.setPointerCapture(e.pointerId); } catch {}
    });
    HANDLE.addEventListener("pointermove", (e) => {
      if (from == null || opened || from - e.clientX < 24) return;
      opened = true;
      openDrawer();
    });
    HANDLE.addEventListener("pointerup", () => { from = null; });
    HANDLE.addEventListener("pointercancel", () => { from = null; });
    HANDLE.addEventListener("click", () => { if (!opened) openDrawer(); opened = false; });
  }

  let houseSig = "";

  function refreshHouse() {
    if (!M.viewHasContent) return;
    const hasMode = M.viewHasContent("hub-mode");
    const hasSecurity = M.viewHasContent("security");
    const items = attention();
    const alert = items.some((a) => a.urgent);
    const sig = JSON.stringify([hasMode, hasSecurity, M.viewHasContent("scenes"), M.currentHubMode, M.hsmStatus, M.hsmAlert,
      items.map((a) => a.text), layout.drawer]);
    if (sig === houseSig) return;
    houseSig = sig;
    const any = hasMode || hasSecurity || M.viewHasContent("scenes") || items.length > 0;
    HOUSE_BTN.hidden = HANDLE.hidden = !any;
    if (!any && layout.drawer) closeDrawer();
    for (const id of DRAWER_VIEWS) drawerSection(id).el.hidden = !M.viewHasContent(id);

    HOUSE_BTN.classList.toggle("is-alert", alert);
    HOUSE_BTN.replaceChildren();
    const icon = ce("span", "house-btn-icon");
    icon.innerHTML = alert || !hasMode ? SECURITY_SVG : hubModeMeta(M.currentHubMode).svg;
    const label = ce("span", "house-btn-label");
    label.textContent = alert ? items[0].text
      : [hasMode ? M.currentHubMode : "", hasSecurity ? hsmStatusLabel(M.hsmStatus) : ""].filter(Boolean).join(" · ") || "House";
    HOUSE_BTN.append(icon, label);
    HOUSE_BTN.setAttribute("aria-label", "Whole house: " + label.textContent + (items.length ? ", " + items.length + " to look at" : ""));
    if (items.length && !alert) {
      const n = ce("span", "sensor-filter-btn-badge");
      n.textContent = String(items.length);
      HOUSE_BTN.appendChild(n);
    }

    attentionBox.replaceChildren();
    if (!items.length) {
      const calm = ce("div", "drawer-calm");
      calm.textContent = "Nothing needs attention";
      attentionBox.appendChild(calm);
    } else {
      for (const a of items) {
        // Without a tab for it, the room the device is in shows it.
        const inTab = hasContent(a.view);
        attentionBox.appendChild(attentionRow(a, DRAWER_VIEWS.includes(a.view) || (!inTab && a.room == null) ? null : () => {
          M.hapticTap();
          closeDrawer();
          if (!inTab) showRoom(a.room);
          else if (!viewOn(a.view)) openMain(a.view);
        }));
      }
    }
  }

  // ---------- clock ----------
  let clockText = "";

  function tick() {
    if (!M.formatTimeCardParts) return; // the rest of the dashboard is still loading
    refreshHouse();
    if (!MAIN_MENU.hidden) paintMainMenu();
    const p = M.formatTimeCardParts("time_date");
    const text = p.time + (p.ampm ? " " + p.ampm : "");
    if (text + p.date === clockText) return;
    clockText = text + p.date;
    CLOCK_EL.textContent = text;
    DATE_EL.textContent = p.date;
  }

  // ---------- what a door, lock or thermostat did ----------
  // One pair of listeners for the whole stage. The window itself is history.js, a file that is
  // read at the first tap here, so the dashboard does not load or run any of it before.
  const HISTORY_HOLD_MS = 550; // longer than the longest tap of a small card (TAP_MAX_MS)
  const lateFiles = {};

  // Reads app-<name>.js once. ready tells whether it ran.
  function loadLate(name, ready) {
    lateFiles[name] ??= new Promise((resolve, reject) => {
      const src = document.querySelector(`meta[name="mdt-${name}"]`)?.content || `app-${name}.js`;
      const script = ce("script");
      script.src = /^(https?:)?\/\//.test(src) ? src : M.withToken(src);
      const done = () => (ready() ? resolve() : reject(new Error(`mdt-${name}.js did not load`)));
      script.onload = done;
      script.onerror = done;
      document.head.appendChild(script);
    }).catch((e) => { lateFiles[name] = null; throw e; });
    return lateFiles[name];
  }

  async function openHistory(kind, id) {
    try {
      await loadLate("history", () => M.showHistory);
    } catch (e) {
      console.error("mDash Tablet:", e.message);
      M.flash("The history could not open. Try again, or update mDash Tablet on the hub", true);
      return;
    }
    if (!layout.saver) M.showHistory(kind, Number(id));
  }

  function setupHistory() {
    // A small lock or thermostat already does something at a tap, so there it takes a hold.
    const cardAt = (e) => {
      const card = e.target.closest?.("[data-history]");
      return !card || busy() || e.target.closest("button, a, input, .card-cover, .quick-fav-tstat-controls") ? null : card;
    };
    const isSmall = (card) => card.matches(".fav-size-compact:not(.sensor-card)");
    const open = (card) => { M.hapticTap(); openHistory(...card.dataset.history.split(":")); };
    let timer = 0;
    let from = null;
    const cancel = () => { clearTimeout(timer); from = null; };
    STAGE.addEventListener("click", (e) => {
      const card = cardAt(e);
      if (card && !isSmall(card)) open(card);
    });
    STAGE.addEventListener("pointerdown", (e) => {
      cancel();
      const card = e.button ? null : cardAt(e);
      if (!card || !isSmall(card)) return;
      from = { x: e.clientX, y: e.clientY };
      timer = setTimeout(() => { from = null; open(card); }, HISTORY_HOLD_MS);
    }, { passive: true });
    STAGE.addEventListener("pointermove", (e) => {
      if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 10) cancel();
    }, { passive: true });
    for (const type of ["pointerup", "pointercancel", "pointerleave"]) STAGE.addEventListener(type, cancel, { passive: true });
    STAGE.addEventListener("contextmenu", (e) => { if (cardAt(e)) e.preventDefault(); });
  }

  // ---------- announcements ----------
  // The card keeps its element, so that a recording goes on when Favorites is drawn again.
  let announceCard = null;

  function makeAnnounceCard() {
    if (!announceCard) {
      announceCard = ce("div", "ann-wrap");
      announceCard.dataset.name = "announce";
    }
    const card = announceCard;
    card.classList.remove("fav-reorder-content");
    // After the dashboard itself has been drawn.
    setTimeout(() => {
      if (!card.isConnected) return;
      loadLate("announce", () => M.fillAnnounce).then(() => M.fillAnnounce(card)).catch((e) => {
        console.error("mDash Tablet:", e.message);
        if (!card.firstElementChild) card.textContent = "Announcements could not load. Reload the page, or update mDash Tablet on the hub.";
      });
    }, 50);
    return card;
  }

  // ---------- wiring ----------
  buildDrawer();
  pane("rooms");
  setupDivider();
  setupHandle();
  setupRailHold();
  setupMainMenu();
  setupHistory();
  HOUSE_BTN.addEventListener("click", () => { M.hapticTap(); layout.drawer ? closeDrawer() : openDrawer(); });
  BACKDROP.addEventListener("click", closeDrawer);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!PANE_MENU.hidden) closePaneMenu();
    else if (layout.drawer && !document.querySelector(".pin-pad-popup.open, .confirm-popup.open")) closeDrawer();
  });
  byId("menu-nav-order").addEventListener("click", () => M.enterReorderMode("nav"));
  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { closePaneMenu(); if (restored) applyLayout(); }, 120);
  });
  applyLayout({ restoring: true });
  setInterval(tick, 1000);

  Object.assign(M, {
    viewHost, railTap, restoreLayout, dropEmptyViews, renderRoomView, refreshRoomView, roomDevices, roomHasDevices, roomDeviceMatches,
    closePaneMenu, showMenuPage, attachRoomOpen, paintRoomCard, attention, attentionRow, openView, closeDrawer, openHistory, makeAnnounceCard,
  });
})();
