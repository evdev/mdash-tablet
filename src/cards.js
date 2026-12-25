// mDash Tablet: the cards on a room's page. Every card takes a number of columns and rows on
// one grid, so any card can stand next to any other. Loads just before tablet.js.
(() => {
  "use strict";
  const M = globalThis.__MLD;
  if (!M?.buildDom) return; // tablet.js says what is missing
  const GAP = 12;
  const CELL = 140; // a column is at least this wide, unless the pane is too narrow for two
  const MAX_W = 6;
  const MAX_H = 4;
  const HOLD_MS = 220;
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

  // key: the letter it is saved under. w, h: the usual size. small: works as one column by one row.
  const KINDS = {
    lights: { key: "l", label: "Lights", w: 1, h: 2, small: true, make: (x) => M.makeTile(x, "room") },
    outlets: { key: "o", label: "Outlets", w: 1, h: 2, small: true, make: (x) => M.makeOutletTile(x, "room") },
    thermostats: { key: "t", label: "Thermostats", w: 2, h: 2, small: true, make: (x) => M.makeQuickTstatCard(x, "room") },
    shades: { key: "b", label: "Blinds", w: 2, h: 2, small: true, make: (x) => M.makeShadeTile(x, "room") },
    fans: { key: "f", label: "Fans", w: 2, h: 2, small: true, make: (x) => M.makeFanTile(x, "room") },
    locks: { key: "k", label: "Locks and doors", w: 2, h: 2, small: true, make: (x) => M.makeLockRow(x, "room") },
    garages: { key: "g", label: "Locks and doors", w: 2, h: 2, make: (x) => M.makeGarageRow(x, "room") },
    music: { key: "m", label: "Music", w: 2, h: 2, small: true, make: (x) => M.makeMusicRow(x, "room") },
    sensors: { key: "s", label: "Sensors", w: 1, h: 2, small: true, make: (x) => M.makeSensorCard(x, "room") },
  };

  // Every card of the room at its usual size, by kind.
  function usualCards(devices) {
    const out = [];
    for (const [kind, def] of Object.entries(KINDS)) {
      for (const dev of devices[kind] || []) {
        if (kind === "music" && !M.musicHasControls(dev)) continue;
        const valve = dev.t === "valve";
        out.push({ key: def.key + dev.i, kind, dev, w: valve ? 2 : def.w, h: def.h, small: !!def.small && !valve });
      }
    }
    return out;
  }

  // The saved order and sizes. A device added since then goes after the others of its kind.
  function savedCards(devices, saved) {
    const left = new Map(usualCards(devices).map((c) => [c.key, c]));
    const out = [];
    for (const text of saved) {
      const [, key, w, h] = /^([a-z]\d+):(\d)x(\d)$/.exec(text) || [];
      const card = left.get(key);
      if (!card) continue;
      left.delete(key);
      out.push({ ...card, w: clamp(Number(w), 1, MAX_W), h: clamp(Number(h), 1, MAX_H) });
    }
    for (const card of left.values()) {
      const last = out.map((c) => c.kind).lastIndexOf(card.kind);
      out.splice(last < 0 ? out.length : last + 1, 0, card);
    }
    return out;
  }

  // ---------- grids ----------
  let grids = []; // { el, cards }
  let watched = null;

  // Sizes are kept as chosen. A pane with fewer columns shows a card as wide as it can.
  function fitGrid(grid) {
    const width = grid.el.clientWidth;
    if (!width) return;
    const cols = Math.max(2, Math.floor((width + GAP) / (CELL + GAP)));
    grid.cols = cols;
    grid.cell = (width - GAP * (cols - 1)) / cols;
    grid.el.style.setProperty("--cols", cols);
    grid.el.classList.toggle("is-tight", grid.cell < CELL);
    grid.cards.forEach((c, i) => {
      const w = Math.min(c.w, cols);
      const h = w === 1 && c.h === 1 && !c.small ? 2 : c.h;
      c.el.dataset.w = w;
      c.el.dataset.h = h;
      c.el.style.setProperty("--w", w);
      c.el.style.setProperty("--h", h);
      c.el.style.order = i;
      // The class that makes a whole small card work as a button, as in Favorites.
      c.el.classList.toggle("fav-size-compact", w === 1 && h === 1);
    });
  }

  const onResize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => grids.forEach(fitGrid));

  function makeGrid(cards) {
    const el = ce("div", "card-grid");
    for (const c of cards) {
      c.el = KINDS[c.kind].make(c.dev);
      c.el.dataset.kind = c.kind;
      el.appendChild(c.el);
    }
    const grid = { el, cards };
    grids.push(grid);
    return grid;
  }

  function renderRoomCards(body, rid, devices) {
    const saved = M.cfg.roomCards?.[rid];
    grids = [];
    body.replaceChildren();
    if (saved?.length) {
      body.appendChild(makeGrid(savedCards(devices, saved)).el);
    } else {
      const byLabel = new Map();
      for (const c of usualCards(devices)) {
        const { label } = KINDS[c.kind];
        if (!byLabel.has(label)) byLabel.set(label, []);
        byLabel.get(label).push(c);
      }
      for (const [label, cards] of byLabel) {
        const s = ce("div", "room-section");
        const t = ce("div", "sensor-type-label");
        t.textContent = label;
        s.append(t, makeGrid(cards).el);
        body.appendChild(s);
      }
    }
    grids.forEach(fitGrid);
    if (onResize && watched !== body) {
      if (watched) onResize.unobserve(watched);
      onResize.observe(body);
      watched = body;
    }
  }

  // ---------- moving and resizing ----------
  let edit = null; // { rid, body, grid, devices, before, usual, drop }

  function isCardEditActive() { return !!edit; }
  const asText = (cards) => cards.map((c) => c.key + ":" + c.w + "x" + c.h);
  const cardName = (c) => c.dev.n || KINDS[c.kind].label;

  function startCardEdit() {
    const rid = M.stageLayout.room;
    const body = M.viewHost("room");
    const devices = M.roomDevices(rid);
    const saved = M.cfg.roomCards?.[rid];
    edit = { rid, body, devices, usual: !saved?.length };
    const top = body.scrollTop;
    drawEdit(saved?.length ? savedCards(devices, saved) : usualCards(devices));
    edit.before = asText(edit.grid.cards).join();
    body.scrollTop = top;
  }

  function drawEdit(cards) {
    const { body } = edit;
    const bar = ce("div", "card-edit-bar");
    const hint = ce("p", "fav-embed-editor-help");
    hint.textContent = "Hold a card and drag it to move it. Drag its blue corner to resize it.";
    const reset = ce("button", "ghost-btn");
    reset.type = "button";
    reset.textContent = "Start over";
    reset.addEventListener("click", () => {
      M.hapticTap();
      drawEdit(usualCards(edit.devices));
      edit.usual = true;
      body.scrollTop = 0;
    });
    bar.append(hint, reset);
    grids = [];
    const grid = edit.grid = makeGrid(cards);
    for (const c of cards) addCover(c);
    edit.drop = ce("div", "card-drop");
    edit.drop.hidden = true;
    grid.el.appendChild(edit.drop);
    body.replaceChildren(bar, grid.el);
    fitGrid(grid);
    cards.forEach(describe);
    M.updateStates();
  }

  function stopCardEdit() {
    edit?.cancel?.();
    edit = null;
    M.renderRoomView();
  }

  async function saveCardEdit() {
    if (!edit) return true;
    const { rid, usual, before, grid } = edit;
    edit.cancel?.();
    const now = asText(grid.cards);
    const had = !!M.cfg.roomCards?.[rid]?.length;
    // Untouched, or back to the usual page with its headings.
    const cards = usual ? [] : now;
    if (usual ? had : now.join() !== before) {
      const r = await M.postJsonSilent("settings/room-cards", { room: rid, cards });
      if (!r.ok) {
        M.flash(r.error || "Could not save the cards", true);
        return false;
      }
      M.cfg.roomCards = { ...M.cfg.roomCards, [rid]: cards };
      M.flash("Room saved");
    }
    stopCardEdit();
    return true;
  }

  // A sheet over the card takes every touch, so nothing switches while cards are moved.
  function addCover(card) {
    const cover = ce("div", "card-cover");
    cover.tabIndex = 0;
    cover.setAttribute("role", "button");
    const size = ce("span", "card-size");
    const grip = ce("span", "saver-grip");
    cover.append(size, grip);
    card.el.appendChild(cover);
    card.cover = cover;
    card.sizeEl = size;
    cover.addEventListener("pointerdown", (e) => { if (!e.button) press(card, e, grip.contains(e.target)); });
    cover.addEventListener("contextmenu", (e) => e.preventDefault());
    cover.addEventListener("click", (e) => e.stopPropagation());
    cover.addEventListener("keydown", (e) => {
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!step) return;
      e.preventDefault();
      if (e.shiftKey) resize(card, Number(card.el.dataset.w) + step[0], card.h + step[1]);
      else moveTo(card, edit.grid.cards.indexOf(card) + (step[0] || step[1]));
      card.el.scrollIntoView({ block: "nearest" });
    });
  }

  function describe(card) {
    const { w, h } = card.el.dataset;
    card.sizeEl.textContent = w + " × " + h;
    card.cover.setAttribute("aria-label", cardName(card) + ", " + w + " wide and " + h
      + " high. Arrow keys move it, Shift and arrow keys resize it.");
  }

  // Lay the grid out again and let the other cards slide to their new places.
  function relayout(change, held) {
    const { cards } = edit.grid;
    const from = cards.map((c) => [c, c.el.offsetLeft, c.el.offsetTop]);
    change();
    edit.usual = false;
    fitGrid(edit.grid);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const [c, x, y] of from) {
      const dx = x - c.el.offsetLeft;
      const dy = y - c.el.offsetTop;
      if (c === held || (!dx && !dy) || !c.el.animate) continue;
      c.el.animate([{ transform: "translate(" + dx + "px," + dy + "px)" }, { transform: "none" }], { duration: 180, easing: "ease-out" });
    }
  }

  function moveTo(card, index, held) {
    const { cards } = edit.grid;
    const at = cards.indexOf(card);
    const to = clamp(index, 0, cards.length - 1);
    if (to === at) return false;
    relayout(() => { cards.splice(at, 1); cards.splice(to, 0, card); }, held);
    return true;
  }

  function resize(card, w, h, held) {
    const nw = clamp(w, 1, Math.min(MAX_W, edit.grid.cols));
    const nh = clamp(h, nw === 1 && !card.small ? 2 : 1, MAX_H);
    // A card saved wider than this pane keeps its width until the width itself is changed.
    const keepW = nw === Number(card.el.dataset.w);
    if (keepW && nh === card.h) return false;
    relayout(() => { if (!keepW) card.w = nw; card.h = nh; }, held);
    describe(card);
    return true;
  }

  // One finger on a card: hold to move it, or drag the corner. A quick swipe scrolls the page.
  function press(card, down, sizing) {
    if (edit.cancel) return;
    const { grid, body, drop } = edit;
    const touch = down.pointerType === "touch";
    const start = { x: down.clientX, y: down.clientY };
    let at = start;
    let active = false;
    let over = null;
    let grab = null;
    let frame = 0;
    let timer = 0;
    const inGrid = (p) => {
      const r = grid.el.getBoundingClientRect();
      return { x: p.x - r.left, y: p.y - r.top };
    };
    const place = () => {
      const { el } = card;
      Object.assign(drop.style, { left: el.offsetLeft + "px", top: el.offsetTop + "px", width: el.offsetWidth + "px", height: el.offsetHeight + "px" });
      const p = inGrid(at);
      el.style.transform = "translate(" + (p.x - grab.x - el.offsetLeft) + "px," + (p.y - grab.y - el.offsetTop) + "px)";
    };
    const begin = () => {
      if (active) return;
      active = true;
      const p = inGrid(start);
      grab = sizing
        ? { x: p.x, y: p.y, w: Number(card.el.dataset.w), h: Number(card.el.dataset.h) }
        : { x: p.x - card.el.offsetLeft, y: p.y - card.el.offsetTop };
      card.el.classList.add(sizing ? "is-sizing" : "is-moving");
      M.hapticTap();
      if (!sizing) { drop.hidden = false; place(); }
      frame = requestAnimationFrame(scroll);
    };
    const step = () => {
      const p = inGrid(at);
      if (sizing) {
        const row = card.el.offsetHeight / Number(card.el.dataset.h);
        if (resize(card, grab.w + Math.round((p.x - grab.x) / (grid.cell + GAP)), grab.h + Math.round((p.y - grab.y) / row), card)) M.hapticTap();
        return;
      }
      const hit = grid.cards.find(({ el }) => p.x >= el.offsetLeft && p.x <= el.offsetLeft + el.offsetWidth
        && p.y >= el.offsetTop && p.y <= el.offsetTop + el.offsetHeight) || null;
      // Once per card entered, so that two cards of different sizes do not keep trading places.
      if (hit !== over) {
        over = hit;
        if (hit && hit !== card) moveTo(card, grid.cards.indexOf(hit), card);
      }
      if (!hit && p.y > grid.el.offsetHeight) moveTo(card, grid.cards.length - 1, card);
      place();
    };
    const scroll = () => {
      const r = body.getBoundingClientRect();
      const edge = 56;
      const by = at.y < r.top + edge ? at.y - r.top - edge : at.y > r.bottom - edge ? at.y - r.bottom + edge : 0;
      if (by) {
        const top = body.scrollTop;
        body.scrollTop += clamp(by / 4, -14, 14);
        if (body.scrollTop !== top) step();
      }
      frame = requestAnimationFrame(scroll);
    };
    const onMove = (e) => {
      if (e.pointerId !== down.pointerId) return;
      at = { x: e.clientX, y: e.clientY };
      if (!active) {
        const far = Math.hypot(at.x - start.x, at.y - start.y);
        if (touch && !sizing) { if (far > 10) end(); return; }
        if (far < 5) return;
        begin();
      }
      step();
    };
    const holdPage = (e) => { if ((active || sizing) && e.cancelable) e.preventDefault(); };
    const end = () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      card.el.removeEventListener("touchmove", holdPage);
      card.el.classList.remove("is-moving", "is-sizing");
      card.el.style.transform = "";
      drop.hidden = true;
      if (edit) edit.cancel = null;
    };
    const onEnd = (e) => { if (e.pointerId === down.pointerId) end(); };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
    card.el.addEventListener("touchmove", holdPage, { passive: false });
    if (touch && !sizing) timer = setTimeout(begin, HOLD_MS);
    edit.cancel = end;
  }

  Object.assign(M, { renderRoomCards, isCardEditActive, startCardEdit, stopCardEdit, saveCardEdit });
})();
