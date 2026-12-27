// mDash Tablet screensaver designer: screens, widgets, conditions, and a preview that runs
// through a day. Shipped in mdt-tablet.js, after src/saver.js.
(() => {
  "use strict";
  const M = globalThis.__MLD;
  const S = M?.saverKit;
  if (!S) return;
  const { COLS, ROWS, WIDGETS, el, clamp } = S;
  const DAY_MIN = 24 * 60;
  const UNDO_STEPS = 60;
  const PREVIEW_STEP = 5; // minutes
  const line = (d) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + "</svg>";
  const ICON = {
    undo: line('<path d="M9 7 4.5 11.5 9 16M5 11.5h9a5 5 0 0 1 0 10h-2"/>'),
    redo: line('<path d="m15 7 4.5 4.5L15 16M19 11.5h-9a5 5 0 0 0 0 10h2"/>'),
    play: MUSIC_PLAY_SVG,
    pause: MUSIC_PAUSE_SVG,
    plus: line('<path d="M12 5v14M5 12h14"/>'),
    when: line('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  };

  let ed = null;

  // ---------- small controls ----------
  const button = (cls, text, onClick) => {
    const b = el("button", cls, text);
    b.type = "button";
    b.addEventListener("click", (e) => { e.stopPropagation(); M.hapticTap(); onClick(b); });
    return b;
  };
  const iconButton = (label, icon, onClick) => {
    const b = button("ghost-btn icon-btn saver-tool", null, onClick);
    b.innerHTML = icon;
    b.setAttribute("aria-label", label);
    b.title = label;
    return b;
  };
  const help = (text) => el("p", "fav-embed-editor-help", text);

  function field(label, ...kids) {
    const f = el("div", "saver-field");
    f.append(el("div", "topbar-overflow-label", label), ...kids);
    return f;
  }

  function segmentBar(label, choices, value, onPick) {
    const seg = el("div", "topbar-overflow-segment");
    seg.setAttribute("role", "radiogroup");
    seg.setAttribute("aria-label", label);
    for (const [key, text] of choices) {
      const b = button("topbar-overflow-seg", text, () => {
        for (const x of seg.children) x.setAttribute("aria-checked", x === b ? "true" : "false");
        onPick(key);
      });
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", key === value ? "true" : "false");
      seg.appendChild(b);
    }
    return seg;
  }
  const segment = (label, choices, value, onPick) => field(label, segmentBar(label, choices, value, onPick));

  function check(label, on, onChange) {
    const l = el("label", "topbar-overflow-check");
    const i = el("input");
    i.type = "checkbox";
    i.checked = on;
    i.addEventListener("change", () => onChange(i.checked));
    l.append(i, el("span", "", label));
    return l;
  }

  function choose(label, choices, value, onPick) {
    const s = el("select", "topbar-overflow-input saver-select");
    s.setAttribute("aria-label", label);
    for (const [key, text] of choices) {
      const o = el("option", "", text);
      o.value = String(key);
      o.selected = key === value;
      s.appendChild(o);
    }
    s.addEventListener("change", () => onPick(choices[s.selectedIndex][0]));
    return field(label, s);
  }

  // Tap to switch each one on or off.
  function chips(label, choices, isOn, onToggle) {
    const row = el("div", "saver-chips");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", label);
    for (const [key, text] of choices) {
      const b = button("saver-chip", text, () => {
        const on = b.getAttribute("aria-pressed") !== "true";
        b.setAttribute("aria-pressed", String(on));
        onToggle(key, on);
      });
      b.setAttribute("aria-pressed", String(isOn(key)));
      row.appendChild(b);
    }
    return field(label, row);
  }

  function slider(label, min, max, step, value, text, onInput, onDone) {
    const i = el("input", "saver-range");
    i.type = "range";
    Object.assign(i, { min, max, step });
    i.value = String(value);
    i.setAttribute("aria-label", label);
    const f = field(label, i);
    const out = el("span", "saver-field-value", text(value));
    f.firstChild.appendChild(out);
    i.addEventListener("input", () => { out.textContent = text(Number(i.value)); onInput(Number(i.value)); });
    i.addEventListener("change", onDone);
    return f;
  }

  function textInput(label, value, onInput, onDone, props) {
    const i = el("input", "topbar-overflow-input");
    i.type = "text";
    Object.assign(i, props);
    i.value = value;
    i.setAttribute("aria-label", label);
    i.addEventListener("input", () => onInput(i.value));
    i.addEventListener("change", onDone);
    return i;
  }

  function group(title, ...kids) {
    const g = el("div", "saver-group");
    if (title) g.appendChild(el("h3", "sensor-type-label", title));
    g.append(...kids);
    return g;
  }

  // ---------- conditions ----------
  const EVENTS = [
    ["any", "Anything"], ["alerts", "Something needs attention"], ["calm", "Nothing needs attention"], ["lights", "A light is on"],
    ["dark", "All lights are off"], ["music", "Music is playing"], ["sensor", "A sensor…"],
  ];
  const SENSOR_WORDS = {
    motion: ["Motion", "No motion"], contact: ["Open", "Closed"], presence: ["Home", "Away"], leak: ["Wet", "Dry"], valve: ["Open", "Closed"], smoke: ["Detected", "Clear"],
  };
  const sensorWords = (s) => SENSOR_WORDS[s?.t] || ["Active", "Quiet"];
  const switching = () => S.sensors().filter((s) => !["temp", "humidity", "illuminance"].includes(s.t)).sort((a, b) => M.compareByRoomThenFullName(a, b));
  const clockText = (hhmm) => S.hourText(msAt(Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))), !hhmm.endsWith(":00"));

  function whenText(when) {
    const w = S.normalizeWhen(when);
    if (!w) return "Always";
    const out = [];
    if (w.time === "day") out.push("Daytime");
    if (w.time === "night") out.push("Night");
    if (w.time === "hours") out.push(clockText(w.from) + " to " + clockText(w.to));
    if (w.modes.length) out.push(w.modes.join(" or ") + " mode");
    if (w.event === "sensor") {
      const s = S.sensors().find((x) => Number(x.i) === w.sensor);
      out.push(s ? s.n + ": " + sensorWords(s)[w.active ? 0 : 1].toLowerCase() : "A sensor that was removed");
    } else if (w.event !== "any") out.push(EVENTS.find((e) => e[0] === w.event)[1]);
    return out.join(" · ") || "Always";
  }

  // thing is a screen or a widget. Its conditions must all be true.
  function whenGroup(title, thing, note) {
    const w = thing.when;
    const kids = [segmentBar(title, [["always", "Always"], ["some", "Sometimes"]], w ? "some" : "always", (v) => {
      thing.when = v === "some" ? S.normalizeWhen({ time: "day" }) : null;
      changed();
      paintSide(true);
    })];
    if (w) {
      kids.push(segment("Time of day", [["any", "Any"], ["day", "Day"], ["night", "Night"], ["hours", "Hours"]], w.time, (v) => { w.time = v; changed(); paintSide(true); }));
      if (w.time === "hours") {
        const row = el("div", "saver-hours");
        for (const key of ["from", "to"]) row.append(textInput(key === "from" ? "From" : "To", w[key], (v) => { if (v) w[key] = v; }, () => changed(), { type: "time" }));
        row.insertBefore(el("span", "", "to"), row.lastChild);
        kids.push(row);
      } else if (w.time !== "any") {
        const s = S.sunAt(Date.now());
        if (s.rise) kids.push(help("Day is from sunrise (" + S.hourText(s.rise, true) + " today) to sunset (" + S.hourText(s.set, true) + ")."));
      }
      if (M.hubModes.length) {
        kids.push(chips("Hub mode", M.hubModes.map((m) => [m, m]), (m) => w.modes.includes(m), (m, on) => {
          w.modes = on ? [...w.modes, m] : w.modes.filter((x) => x !== m);
          changed();
        }));
      }
      const list = switching();
      kids.push(choose("While", list.length ? EVENTS : EVENTS.slice(0, -1), w.event, (v) => {
        w.event = v;
        if (v === "sensor" && w.sensor == null) w.sensor = Number(list[0].i);
        changed();
        paintSide(true);
      }));
      if (w.event === "sensor" && list.length) {
        const words = sensorWords(list.find((s) => Number(s.i) === w.sensor));
        kids.push(choose("Sensor", list.map((s) => [Number(s.i), s.n || "Sensor " + s.i]), w.sensor, (v) => { w.sensor = v; changed(); paintSide(true); }),
          segmentBar("Sensor state", [[true, words[0]], [false, words[1]]], w.active, (v) => { w.active = v; changed(); }));
      }
    }
    if (note) kids.push(help(note));
    return group(title, ...kids);
  }

  // ---------- ready-made screens ----------
  // Each widget: type, then its box lying down and its box upright, then the rest.
  const READY = [
    { name: "Photos", bg: "photos", motion: true, widgets: [
      ["clock", [1, 11, 9, 4], [2, 10, 20, 3], { opts: { align: "left" } }], ["weather", [17, 11, 6, 4], [6, 13, 12, 2], { look: "plain" }]] },
    { name: "Morning", bg: "sky", when: { time: "hours", from: "05:30", to: "10:00" }, widgets: [
      ["text", [1, 1, 14, 3], [2, 1, 20, 2], { opts: { text: "{greeting}", align: "left" } }], ["clock", [1, 4, 11, 6], [2, 3, 20, 4], { opts: { align: "left" } }],
      ["weather", [15, 1, 8, 5], [2, 7, 20, 3], {}], ["sun", [15, 6, 8, 4], [2, 10, 20, 3], {}], ["forecast", [1, 11, 22, 4], [2, 13, 20, 2], { opts: { by: "hour", days: 6 } }]] },
    { name: "House", bg: "dashboard", widgets: [
      ["clock", [1, 1, 9, 5], [2, 1, 20, 3], {}], ["house", [1, 7, 9, 3], [2, 4, 20, 2], { opts: { facts: ["lights", "mode", "security", "locks", "doors"] } }],
      ["alerts", [11, 1, 12, 9], [2, 7, 20, 4], {}], ["sensors", [1, 11, 22, 4], [2, 12, 20, 3], {}]] },
    { name: "Calendar", bg: "dashboard", widgets: [
      ["clock", [0, 1, 7, 5], [2, 1, 20, 3], {}], ["house", [0, 6, 7, 3], [2, 4, 20, 2], {}], ["alerts", [0, 9, 7, 6], [2, 13, 20, 3], {}],
      ["calendar", [7, 1, 16, 14], [1, 6, 22, 7], { opts: { view: "week" } }]] },
    { name: "Night", bg: "black", bright: 40, when: { time: "hours", from: "22:00", to: "05:30" }, widgets: [
      ["clock", [5, 4, 14, 7], [2, 5, 20, 5], { color: "warm", opts: { weight: "light" } }], ["alerts", [8, 12, 8, 3], [4, 11, 16, 3], { look: "plain", opts: { hideEmpty: true } }]] },
    { name: "Music", bg: "photos", when: { event: "music" }, widgets: [
      ["music", [2, 9, 20, 5], [2, 9, 20, 3], { look: "glass" }], ["clock", [15, 1, 8, 4], [6, 1, 12, 3], { opts: { style: "time", align: "right" } }]] },
  ];

  function readyScreen(t) {
    const upright = window.innerHeight > window.innerWidth;
    return S.normalizeScreen({
      ...t,
      widgets: t.widgets.filter(([type]) => type !== "sensors" || S.sensors().length).map(([type, lying, standing, more]) => {
        const [x, y, w, h] = upright ? standing : lying;
        return { type, x, y, w, h, ...more };
      }),
    }, ed.draft.screens, ed.draft.photos.albums);
  }

  // ---------- open, save, close ----------
  const screen = () => ed.draft.screens[ed.cur];
  const snapshot = () => JSON.stringify({ draft: ed.draft, cur: ed.cur });

  function openEditor() {
    if (ed || !S.config()) return;
    M.closeTopbarOverflowMenu();
    M.closeFloatingPanels();
    const draft = S.normalize(JSON.parse(JSON.stringify(S.forHub(S.config()))));
    const now = S.fittingScreens(draft, {})[0];
    const root = el("div", "saver-editor");
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", "Design screensaver");
    const head = el("div", "quick-head saver-editor-head");
    const undo = iconButton("Undo", ICON.undo, () => step("undo", "redo"));
    const redo = iconButton("Redo", ICON.redo, () => step("redo", "undo"));
    const save = button("confirm-btn", "Save", () => void saveEditor());
    const actions = el("div", "saver-editor-actions");
    actions.append(undo, redo, button("ghost-btn", "Cancel", () => void cancelEditor()), save);
    const tabs = segmentBar("Mode", [["design", "Design"], ["try", "Preview"]], "design", setTab);
    tabs.classList.add("saver-editor-tabs");
    head.append(el("h2", "quick-title", "Screensaver"), tabs, actions);
    const canvas = el("div", "saver-canvas");
    const strip = el("div", "saver-strip");
    const side = el("div", "saver-side");
    root.append(head, canvas, strip, side);
    M.appendPopup(root);
    ed = {
      root, canvas, strip, side, draft, save, undoBtn: undo, redoBtn: redo, cur: Math.max(0, draft.screens.indexOf(now)), picked: null, tab: "design", pane: "add",
      board: null, player: null, skip: S.skipped(), undo: [], redo: [], sim: null, playing: 0, thumbs: [],
    };
    ed.last = ed.first = snapshot();
    root.addEventListener("keydown", (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "z" || e.target.matches("input, textarea")) return;
      e.preventDefault();
      if (e.shiftKey) step("redo", "undo");
      else step("undo", "redo");
    });
    paintAll();
  }

  const skipText = (set) => JSON.stringify([...set].sort());
  const unsaved = () => JSON.stringify(ed.draft) !== JSON.stringify(JSON.parse(ed.first).draft) || skipText(ed.skip) !== skipText(S.skipped());

  async function cancelEditor() {
    if (unsaved() && !(await M.confirmAction({ message: "Leave without saving this design?", confirmLabel: "Leave", danger: true }))) return;
    closeEditor();
  }

  function closeEditor() {
    if (!ed) return;
    stopPlaying();
    dropBoards();
    ed.root.remove();
    ed = null;
    S.touch();
  }

  async function saveEditor() {
    const draft = ed.draft;
    if (draft.photos.albums.some((a) => a.url && !S.ALBUM_LINK.test(a.url))) {
      M.flash("That is not a shared Google Photos album link", true, true);
      return;
    }
    ed.save.disabled = true;
    const body = S.forHub(S.normalize({ ...draft, photos: { ...draft.photos, albums: draft.photos.albums.filter((a) => a.url) } }));
    const skip = body.screens.map((s) => s.id).filter((id) => ed.skip.has(id));
    const r = await M.postJsonSilent("saver", { saver: body });
    if (!ed) return;
    ed.save.disabled = false;
    if (!r.ok) {
      M.flash(r.error || "Could not save the screensaver", true, true);
      return;
    }
    try { localStorage.setItem(S.SKIP_KEY, JSON.stringify(skip)); } catch {}
    S.saved(body);
    closeEditor();
    M.flash("Screensaver saved", false, true);
  }

  // ---------- changes ----------
  // Call after every finished change: it makes one undo step.
  function changed() {
    const now = snapshot();
    if (now === ed.last) return;
    ed.undo.push(ed.last);
    if (ed.undo.length > UNDO_STEPS) ed.undo.shift();
    ed.redo = [];
    ed.last = now;
    paintUndo();
    paintStrip();
  }

  function step(from, to) {
    if (!ed[from].length || ed.tab !== "design") return;
    ed[to].push(ed.last);
    ed.last = ed[from].pop();
    Object.assign(ed, JSON.parse(ed.last));
    if (!screen().widgets.some((w) => w.id === ed.picked)) ed.picked = null;
    ed.adding = false;
    paintAll();
  }

  function paintUndo() {
    ed.undoBtn.disabled = !ed.undo.length || ed.tab !== "design";
    ed.redoBtn.disabled = !ed.redo.length || ed.tab !== "design";
  }

  // ---------- canvas ----------
  function dropBoards() {
    S.dropBoard(ed.board);
    ed.player?.stop();
    for (const t of ed.thumbs) S.dropBoard(t);
    ed.board = ed.player = null;
    ed.thumbs = [];
  }

  function paintAll() {
    dropBoards();
    ed.root.classList.toggle("is-trying", ed.tab === "try");
    paintUndo();
    // The strip comes first because it decides how much room the canvas has.
    paintStrip();
    if (ed.tab === "try") startTry();
    else redraw();
    paintSide();
  }

  // The canvas has the shape of this tablet. The design is drawn at the size of the canvas.
  function redraw() {
    S.dropBoard(ed.board);
    const board = ed.board = S.makeBoard(ed.draft, screen(), "edit");
    board.shown = true;
    board.el.classList.add("is-editing");
    ed.canvas.replaceChildren(board.el);
    ed.guides = ["x", "y"].map((axis) => el("div", "saver-guide is-" + axis));
    board.stage.append(...ed.guides);
    sizeEditor();
    for (const part of board.parts) {
      const { w, box } = part;
      box.classList.toggle("is-picked", w.id === ed.picked);
      box.tabIndex = 0;
      box.setAttribute("aria-label", WIDGETS[w.type].label);
      if (S.normalizeWhen(w.when)) {
        const badge = el("span", "saver-badge");
        badge.innerHTML = ICON.when;
        badge.title = whenText(w.when);
        box.appendChild(badge);
      }
      for (const corner of ["nw", "ne", "sw", "se"]) {
        const grip = el("span", "saver-grip is-" + corner);
        grip.dataset.corner = corner;
        box.appendChild(grip);
      }
      dragWidget(part);
    }
    board.el.addEventListener("pointerdown", (e) => { if (!e.target.closest(".saver-widget")) pick(null); });
    board.update();
    board.tick();
  }

  function sizeEditor() {
    const { canvas } = ed;
    const pad = 28;
    const f = Math.min((canvas.clientWidth - pad) / window.innerWidth, (canvas.clientHeight - pad) / window.innerHeight);
    const box = ed.tab === "try" ? ed.stageBox : ed.board.el;
    box.style.width = Math.floor(window.innerWidth * f) + "px";
    box.style.height = Math.floor(window.innerHeight * f) + "px";
    (ed.player?.board || ed.board)?.place();
  }

  function pick(id) {
    if (ed.picked === id && !ed.adding) return;
    ed.picked = id;
    ed.adding = false;
    for (const p of ed.board.parts) p.box.classList.toggle("is-picked", p.w.id === id);
    paintSide();
  }

  // Lines up with the middle of the screen and with the edges and middles of other widgets.
  function paintGuides(w) {
    const others = w ? screen().widgets.filter((o) => o !== w) : [];
    [["x", "w", COLS, "left"], ["y", "h", ROWS, "top"]].forEach(([pos, size, all, css], i) => {
      const marks = (o) => [o[pos] + o[size] / 2, o[pos], o[pos] + o[size]];
      const targets = new Set([all / 2, ...others.flatMap(marks)]);
      const hit = w && marks(w).find((m) => targets.has(m));
      ed.guides[i].classList.toggle("is-on", hit != null);
      if (hit != null) ed.guides[i].style[css] = (hit / all) * 100 + "%";
    });
  }

  function dragWidget({ w, box }) {
    let from = null;
    box.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      box.focus({ preventScroll: true });
      pick(w.id);
      from = { x: e.clientX, y: e.clientY, w: { ...w }, corner: e.target.closest(".saver-grip")?.dataset.corner || "" };
      try { box.setPointerCapture(e.pointerId); } catch {}
    });
    box.addEventListener("pointermove", (e) => {
      if (!from) return;
      const s = ed.board.stage;
      const dx = Math.round(((e.clientX - from.x) / s.clientWidth) * COLS);
      const dy = Math.round(((e.clientY - from.y) / s.clientHeight) * ROWS);
      const o = from.w;
      if (from.corner) {
        const left = from.corner.endsWith("w") ? clamp(o.x + dx, 0, o.x + o.w - 2) : o.x;
        const right = from.corner.endsWith("e") ? clamp(o.x + o.w + dx, o.x + 2, COLS) : o.x + o.w;
        const top = from.corner.startsWith("n") ? clamp(o.y + dy, 0, o.y + o.h - 2) : o.y;
        const bottom = from.corner.startsWith("s") ? clamp(o.y + o.h + dy, o.y + 2, ROWS) : o.y + o.h;
        Object.assign(w, { x: left, y: top, w: right - left, h: bottom - top });
      } else {
        w.x = clamp(o.x + dx, 0, COLS - w.w);
        w.y = clamp(o.y + dy, 0, ROWS - w.h);
      }
      ed.board.el.classList.add("is-dragging");
      paintGuides(w);
      ed.board.place();
    });
    const end = () => {
      if (!from) return;
      from = null;
      ed.board.el.classList.remove("is-dragging");
      paintGuides(null);
      changed();
    };
    box.addEventListener("pointerup", end);
    box.addEventListener("pointercancel", end);
    box.addEventListener("focus", () => pick(w.id));
    box.addEventListener("keydown", (e) => {
      const go = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (go) {
        e.preventDefault();
        if (e.shiftKey) {
          w.w = clamp(w.w + go[0], 2, COLS - w.x);
          w.h = clamp(w.h + go[1], 2, ROWS - w.y);
        } else {
          w.x = clamp(w.x + go[0], 0, COLS - w.w);
          w.y = clamp(w.y + go[1], 0, ROWS - w.h);
        }
        ed.board.place();
        changed();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        removeWidget(w.id);
      }
    });
  }

  // ---------- widgets ----------
  function removeWidget(id) {
    screen().widgets = screen().widgets.filter((x) => x.id !== id);
    ed.picked = null;
    changed();
    redraw();
    paintSide();
  }

  // The first free spot, smaller if the usual size does not fit, or the middle when the screen is full.
  function freeSpot(w, h) {
    const taken = (x, y, tw, th) => screen().widgets.some((o) => x < o.x + o.w && o.x < x + tw && y < o.y + o.h && o.y < y + th);
    for (const f of [1, 0.8, 0.6]) {
      const tw = Math.max(2, Math.round(w * f));
      const th = Math.max(2, Math.round(h * f));
      // Away from the edges first.
      for (const edge of [1, 0]) {
        for (let y = edge; y <= ROWS - th - edge; y++) for (let x = edge; x <= COLS - tw - edge; x++) if (!taken(x, y, tw, th)) return { x, y, w: tw, h: th };
      }
    }
    return { x: Math.floor((COLS - w) / 2), y: Math.floor((ROWS - h) / 2), w, h };
  }

  function addWidget(raw) {
    const s = screen();
    if (s.widgets.length >= S.MAX_WIDGETS) { M.flash("This screen is full", true, true); return; }
    const def = WIDGETS[raw.type];
    const w = S.normalizeScreen({ widgets: [{ ...raw, ...freeSpot(raw.w || def.w, raw.h || def.h) }] }, [], ed.draft.photos.albums).widgets[0];
    s.widgets.push(w);
    ed.picked = w.id;
    changed();
    redraw();
    paintSide();
  }

  // Later widgets are drawn over earlier ones.
  function restack(w, front) {
    const rest = screen().widgets.filter((x) => x !== w);
    screen().widgets = front ? [...rest, w] : [w, ...rest];
    changed();
    redraw();
  }

  // ---------- screens ----------
  function showScreen(i) {
    ed.cur = i;
    ed.picked = null;
    ed.adding = false;
    ed.last = snapshot(); // looking at another screen is not a change
    if (ed.pane === "all") ed.pane = "screen";
    redraw();
    paintStrip();
    paintSide();
  }

  function addScreen(s) {
    const list = ed.draft.screens;
    // Never an id used before: a tablet may still leave out a removed screen by its id.
    s.id = "s" + Date.now();
    list.push(s);
    ed.cur = list.length - 1;
    ed.picked = null;
    ed.adding = false;
    ed.pane = "screen";
    changed();
    redraw();
    paintSide();
  }

  function copyScreen() {
    const s = JSON.parse(JSON.stringify(screen()));
    addScreen(S.normalizeScreen({ ...s, id: null, name: s.name + " copy" }, ed.draft.screens, ed.draft.photos.albums));
  }

  function removeScreen() {
    const list = ed.draft.screens;
    list.splice(ed.cur, 1);
    ed.cur = Math.min(ed.cur, list.length - 1);
    ed.picked = null;
    changed();
    redraw();
    paintSide();
  }

  function moveScreen(by) {
    const list = ed.draft.screens;
    const [s] = list.splice(ed.cur, 1);
    ed.cur += by;
    list.splice(ed.cur, 0, s);
    changed();
    paintSide(true);
  }

  // A real board, drawn at full size and shrunk.
  function thumb(s, width, ctx) {
    const f = width / window.innerWidth;
    const box = el("span", "saver-thumb");
    box.style.width = width + "px";
    box.style.height = Math.round(window.innerHeight * f) + "px";
    const board = S.makeBoard(ed.draft, s, "thumb", ctx);
    board.shown = true;
    Object.assign(board.el.style, { width: window.innerWidth + "px", height: window.innerHeight + "px", transform: "scale(" + f + ")" });
    board.el.inert = true;
    box.appendChild(board.el);
    ed.thumbs.push(board);
    return { box, draw() { board.place(); board.update(); board.tick(); } };
  }

  function paintStrip() {
    if (ed.tab === "try") return;
    for (const t of ed.thumbs) S.dropBoard(t);
    ed.thumbs = [];
    const width = window.innerHeight > window.innerWidth ? 66 : 118;
    const draws = [];
    const items = ed.draft.screens.map((s, i) => {
      const b = button("saver-screen", null, () => showScreen(i));
      const t = thumb(s, width);
      draws.push(t.draw);
      const info = el("span", "saver-screen-info");
      info.append(el("span", "quick-fav-name", s.name), el("span", "quick-fav-meta", ed.skip.has(s.id) ? "Not on this tablet" : whenText(s.when)));
      b.append(t.box, info);
      b.setAttribute("aria-label", s.name + ". " + whenText(s.when));
      if (i === ed.cur && !ed.adding) b.setAttribute("aria-current", "true");
      return b;
    });
    if (ed.draft.screens.length < S.MAX_SCREENS) {
      const add = button("saver-screen is-add", null, () => { ed.adding = true; ed.picked = null; redraw(); paintStrip(); paintSide(); });
      add.innerHTML = ICON.plus;
      add.append(el("span", "quick-fav-name", "Add screen"));
      if (ed.adding) add.setAttribute("aria-current", "true");
      items.push(add);
    }
    const at = ed.strip.scrollLeft;
    ed.strip.replaceChildren(...items);
    ed.strip.scrollLeft = at;
    for (const draw of draws) draw();
  }

  // ---------- preview of a day ----------
  const msAt = (minutes) => {
    const now = Math.floor(Date.now() / 60000) * 60000;
    return now + (minutes - S.wallMinutes(now)) * 60000;
  };

  function setTab(tab) {
    if (tab === ed.tab) return;
    stopPlaying();
    ed.tab = tab;
    ed.adding = false;
    paintAll();
  }

  function startTry() {
    ed.sim ??= { minutes: S.wallMinutes(Date.now()), ctx: {} };
    ed.sim.ctx.ms = msAt(ed.sim.minutes);
    ed.stageBox = el("div", "saver-try");
    ed.canvas.replaceChildren(ed.stageBox);
    buildTimeline();
    sizeEditor();
    ed.player = S.screenPlayer(ed.stageBox, ed.draft, "try", ed.sim.ctx, () => ed.skip);
    sizeEditor();
    showTime();
  }

  function buildTimeline() {
    const bar = el("div", "saver-day-bar");
    const range = el("input", "saver-day-range-input");
    range.type = "range";
    Object.assign(range, { min: 0, max: DAY_MIN - PREVIEW_STEP, step: PREVIEW_STEP });
    range.setAttribute("aria-label", "Time of day");
    range.addEventListener("input", () => { stopPlaying(); setTime(Number(range.value)); });
    const head = el("div", "saver-day-head");
    const play = iconButton("Play the day", ICON.play, () => (ed.playing ? stopPlaying() : startPlaying()));
    const time = el("span", "saver-day-time");
    const what = el("span", "saver-day-what");
    head.append(play, time, what);
    const hours = el("div", "saver-day-hours");
    for (const h of [0, 6, 12, 18]) hours.append(el("span", "", S.hourText(msAt(h * 60))));
    const track = el("div", "saver-day-track");
    track.append(bar, range);
    ed.strip.replaceChildren(head, track, hours);
    ed.day = { bar, range, play, time, what };
    paintDay();
  }

  // Which screen shows at each time, with the hub mode and events chosen beside it.
  function paintDay() {
    const parts = [];
    for (let m = 0; m < DAY_MIN; m += 15) {
      const list = S.fittingScreens(ed.draft, { ...ed.sim.ctx, ms: msAt(m) }, ed.skip);
      const key = list.map((s) => s.id).join();
      if (parts.at(-1)?.key === key) parts.at(-1).n++;
      else parts.push({ key, n: 1, first: ed.draft.screens.indexOf(list[0]), text: list.map((s) => s.name).join(" + ") });
    }
    ed.day.bar.replaceChildren(...parts.map((p) => {
      const s = el("span", "saver-day-part", p.text);
      s.style.flexGrow = String(p.n);
      s.dataset.tone = String(p.first);
      s.title = p.text;
      return s;
    }));
  }

  function setTime(minutes) {
    ed.sim.minutes = minutes;
    ed.sim.ctx.ms = msAt(minutes);
    updatePreview();
  }

  function updatePreview() {
    ed.player.update();
    ed.player.board.tick();
    showTime();
  }

  function showTime() {
    const { range, time, what } = ed.day;
    range.value = String(ed.sim.minutes);
    time.textContent = S.hourText(ed.sim.ctx.ms, true);
    const s = ed.player.board.screen;
    what.textContent = s.name + (s.when ? " · " + whenText(s.when) : "");
  }

  function startPlaying() {
    ed.day.play.innerHTML = ICON.pause;
    ed.day.play.setAttribute("aria-label", "Pause");
    ed.playing = setInterval(() => setTime((ed.sim.minutes + PREVIEW_STEP) % DAY_MIN), 70);
  }

  function stopPlaying() {
    if (!ed.playing) return;
    clearInterval(ed.playing);
    ed.playing = 0;
    ed.day.play.innerHTML = ICON.play;
    ed.day.play.setAttribute("aria-label", "Play the day");
  }

  function trySettings() {
    const { ctx } = ed.sim;
    const set = (key) => (v) => { ctx[key] = v; paintDay(); updatePreview(); };
    const three = (label, key, yes, no) => segment(label, [[undefined, "As now"], [true, yes], [false, no]], ctx[key], set(key));
    const kids = [];
    if (M.hubModes.length) kids.push(choose("Hub mode", [[undefined, "As now (" + M.currentHubMode + ")"], ...M.hubModes.map((m) => [m, m])], ctx.mode, set("mode")));
    kids.push(three("Something needs attention", "alerts", "Yes", "No"), three("Lights", "lights", "Some on", "All off"));
    if (M.music.length) kids.push(three("Music", "music", "Playing", "Quiet"));
    return [
      group("What if", help("Drag the time below, or press play to watch a whole day. Nothing here changes your house."), ...kids),
    ];
  }

  // ---------- side panel ----------
  function paintSide(stay) {
    const at = ed.side.scrollTop;
    const w = screen().widgets.find((x) => x.id === ed.picked);
    let kids;
    if (ed.tab === "try") kids = trySettings();
    else if (ed.adding) kids = newScreenSettings();
    else if (w) kids = widgetSettings(w);
    else {
      const tabs = segmentBar("Settings", [["add", "Widgets"], ["screen", "This screen"], ["all", "All screens"]], ed.pane, (v) => { ed.pane = v; paintSide(); });
      tabs.classList.add("saver-side-tabs");
      kids = [tabs, ...{ add: addSettings, screen: screenSettings, all: allSettings }[ed.pane]()];
    }
    ed.side.replaceChildren(...kids);
    ed.side.scrollTop = stay ? at : 0;
    for (const draw of ed.sideDraws || []) draw();
    ed.sideDraws = null;
  }

  function newScreenSettings() {
    const list = el("div", "saver-ready");
    ed.sideDraws = [];
    for (const t of READY) {
      if ((t.name === "Music" && !M.music.length) || (t.name === "Calendar" && !M.calendarCount)) continue;
      const s = readyScreen(t);
      const b = button("saver-screen", null, () => addScreen(readyScreen(t)));
      const pic = thumb(s, 138, { sample: true });
      ed.sideDraws.push(pic.draw);
      const info = el("span", "saver-screen-info");
      info.append(el("span", "quick-fav-name", t.name), el("span", "quick-fav-meta", whenText(s.when)));
      b.append(pic.box, info);
      list.appendChild(b);
    }
    const own = el("div", "saver-add");
    own.append(button("quick-list-btn", "Empty screen", () => addScreen(S.normalizeScreen({ bg: "black" }, ed.draft.screens, []))),
      button("quick-list-btn", "Copy of " + screen().name, copyScreen));
    return [group("New screen", help("Start from one of these and change anything. You choose when each screen shows."), list, own),
      footer(button("ghost-btn", "Cancel", () => { ed.adding = false; paintStrip(); paintSide(); }))];
  }

  function footer(...kids) {
    const f = el("div", "saver-widget-actions");
    f.append(...kids);
    return f;
  }

  function addSettings() {
    const add = el("div", "saver-add");
    for (const [type, def] of Object.entries(WIDGETS)) {
      if (type === "thermostat" && !M.thermostats.length) continue;
      if (type === "music" && !M.music.length) continue;
      add.appendChild(button("quick-list-btn", def.label, () => addWidget({ type })));
    }
    return [group("Add to " + screen().name, add, help("Drag to move. Drag a corner to resize. Tap one for its settings."))];
  }

  const albumChoices = () => [["", "All photos"], ...ed.draft.photos.albums.map((a) => [a.id, a.name]), ["links", "Other pictures"]];

  function screenSettings() {
    const s = screen();
    const count = ed.draft.screens.length;
    const again = () => { changed(); redraw(); };
    const look = [segment("Background", [["dashboard", "mDash"], ["black", "Black"], ["sky", "Sky"], ["photos", "Photos"]], s.bg, (v) => { s.bg = v; again(); paintSide(true); })];
    if (s.bg === "sky") look.push(help("The sky follows the sun where your hub is: dawn, day, dusk and night."));
    if (s.bg === "photos") {
      if (!hasPhotos()) look.push(photosMissing());
      look.push(choose("Photos from", albumChoices(), s.album, (v) => { s.album = v; again(); }), check("Slow zoom", s.motion, (v) => { s.motion = v; again(); }));
    }
    look.push(slider("Brightness", 10, 100, 5, s.bright, (v) => v + "%", (v) => { s.bright = v; redraw(); }, () => changed()));
    const kids = [
      group("This screen", field("Name", textInput("Name", s.name, (v) => { s.name = v.slice(0, 30); }, () => { s.name = s.name.trim() || "Screen"; changed(); }, { maxLength: 30 })), ...look),
      whenGroup("When it shows", s, "Screens with a condition that fits go before the ones that always show."),
      group("Tablets", check("Show it on this tablet", !ed.skip.has(s.id), (on) => {
        if (on) ed.skip.delete(s.id);
        else ed.skip.add(s.id);
        paintStrip();
      }), help("The design is shared by every tablet. This choice is only for the one in your hands. Leave out every screen to turn the screensaver off here.")),
    ];
    const foot = footer();
    if (count > 1) {
      const move = el("div", "saver-move");
      const first = button("ghost-btn", "Earlier", () => moveScreen(-1));
      const last = button("ghost-btn", "Later", () => moveScreen(1));
      first.disabled = ed.cur === 0;
      last.disabled = ed.cur === count - 1;
      move.append(first, last);
      foot.append(move, button("ghost-btn saver-remove", "Remove", removeScreen));
    }
    return [...kids, foot];
  }

  const hasPhotos = () => ed.draft.photos.links.length > 0 || ed.draft.photos.albums.some((a) => a.url);
  function photosMissing() {
    const box = el("div", "saver-add is-one");
    box.append(button("quick-list-btn", "Add photos first", () => { ed.picked = null; for (const p of ed.board.parts) p.box.classList.remove("is-picked"); ed.pane = "all"; paintSide(); }));
    return box;
  }

  function albumSettings(a) {
    const box = el("div", "saver-album");
    const status = el("div", "quick-fav-meta");
    const say = () => {
      const got = S.albumPhotos.get(a.url);
      status.textContent = !a.url ? "" : !S.ALBUM_LINK.test(a.url) ? "This is not a shared Google Photos album link" : !got || got.busy ? "Looking for photos…"
        : got.list.length ? got.list.length + " photos" : "No photos found. Check that the album is shared by link.";
    };
    const top = el("div", "saver-album-top");
    top.append(textInput("Album name", a.name, (v) => { a.name = v.slice(0, 40); }, () => { a.name = a.name.trim() || "Album"; changed(); }, { maxLength: 40 }),
      button("ghost-btn saver-remove", "Remove", () => {
        ed.draft.photos.albums = ed.draft.photos.albums.filter((x) => x !== a);
        // What showed this album shows all photos now, and not the next album that gets its id.
        for (const s of ed.draft.screens) for (const x of [s, ...s.widgets.map((w) => w.opts)]) if (x.album === a.id) x.album = "";
        changed();
        redraw();
        paintSide(true);
      }));
    box.append(top, textInput("Album link", a.url, (v) => { a.url = v.trim(); }, async () => {
      changed();
      say();
      if (!S.ALBUM_LINK.test(a.url)) return;
      const load = S.loadAlbum(a.url, true);
      say();
      await load;
      if (!ed || ed.tab !== "design") return;
      say();
      redraw();
      paintStrip();
    }, { type: "url", placeholder: "https://photos.app.goo.gl/…" }), status);
    say();
    return box;
  }

  function allSettings() {
    const d = ed.draft;
    const links = el("textarea", "fav-embed-url-input");
    links.placeholder = "One picture address per line";
    links.value = d.photos.links.join("\n");
    links.setAttribute("aria-label", "Other pictures");
    links.addEventListener("change", () => {
      d.photos.links = links.value.split(/\s+/).filter((s) => /^https?:\/\//i.test(s)).slice(0, 40);
      changed();
      redraw();
    });
    const more = el("div", "saver-add is-one");
    if (d.photos.albums.length < S.MAX_ALBUMS) {
      more.append(button("quick-list-btn", "Add a Google Photos album", () => {
        d.photos.albums.push({ id: S.newKey("a", d.photos.albums), name: "Album " + (d.photos.albums.length + 1), url: "" });
        changed();
        paintSide(true);
      }));
    }
    const duration = (n) => (n < 60 ? n + " s" : n / 60 + " min");
    return [
      group("When",
        check("Show the screensaver", d.on, (v) => { d.on = v; changed(); }),
        segment("After minutes without a touch", S.IDLE_CHOICES.map((n) => [n, String(n)]), d.after, (n) => { d.after = n; changed(); }),
        segment("When several screens fit, take turns", S.TURN_SECONDS.map((n) => [n, n ? duration(n) : "No"]), d.turn, (n) => { d.turn = n; changed(); })),
      group("Photos",
        ...d.photos.albums.map(albumSettings), more,
        help("In Google Photos, open an album, tap Share and create a link. Anyone who has that link can see the album."),
        field("Other pictures", links),
        segment("Change photo every", S.PHOTO_SECONDS.map((n) => [n, duration(n)]), d.photos.every, (n) => { d.photos.every = n; changed(); redraw(); })),
    ];
  }

  function widgetSettings(w) {
    const o = w.opts;
    const kids = [];
    const again = () => { changed(); redraw(); };
    const set = (key) => (v) => { o[key] = v; again(); };
    const ALIGN = [["left", "Left"], ["center", "Center"], ["right", "Right"]];
    const WEIGHT = [["bold", "Bold"], ["light", "Light"]];
    if (w.type === "clock") {
      kids.push(segment("Face", [["digital", "Digital"], ["analog", "Analog"]], o.face, (v) => { o.face = v; again(); paintSide(true); }),
        segment("Show", [["time", "Time"], ["time_date", "Time and date"], ["time_seconds", "Seconds"]], o.style, set("style")));
      if (o.face === "digital") kids.push(segment("Numbers", WEIGHT, o.weight, set("weight")));
      kids.push(segment("Align", ALIGN, o.align, set("align")));
    } else if (w.type === "text") {
      const t = el("textarea", "fav-embed-url-input saver-words");
      t.value = o.text;
      t.maxLength = 240;
      t.setAttribute("aria-label", "Text");
      t.addEventListener("input", () => { o.text = t.value; ed.board.place(); ed.board.update(); });
      t.addEventListener("change", () => changed());
      const parts = el("div", "saver-chips");
      for (const [key, label] of S.TEXT_PARTS) {
        parts.appendChild(button("saver-chip", label, () => {
          t.setRangeText("{" + key + "}", t.selectionStart, t.selectionEnd, "end");
          o.text = t.value;
          again();
          if (key === "outside") paintSide(true); // says where the weather comes from
        }));
      }
      kids.push(field("Text", t), field("Put in something that changes", parts), segment("Letters", WEIGHT, o.weight, set("weight")), segment("Align", ALIGN, o.align, set("align")));
    } else if (w.type === "weather") {
      kids.push(segment("Second line", [["range", "High and low"], ["feels", "Feels like"], ["none", "None"]], o.detail, set("detail")));
    } else if (w.type === "forecast") {
      kids.push(segment("For the next", [["day", "Days"], ["hour", "Hours"]], o.by, set("by")), segment("How many", [3, 4, 5, 6].map((n) => [n, String(n)]), o.days, set("days")));
    } else if (w.type === "calendar") {
      const list = M.calendarKit.calendars();
      if (!M.calendarCount) kids.push(help("Connect your Google Calendar first, in Hubitat: Apps → mDash Tablet → Google Calendar. Then it shows here."));
      kids.push(choose("Start with", M.calendarKit.VIEWS, o.view, set("view")));
      if (list.length > 1) {
        const all = list.map((c) => c.id);
        kids.push(chips("Calendars", list.map((c) => [c.id, c.name]), (id) => !o.cals.length || o.cals.includes(id), (id, on) => {
          const now = all.filter((x) => (x === id ? on : !o.cals.length || o.cals.includes(x)));
          o.cals = now.length === all.length ? [] : now;
          again();
          if (!now.length) paintSide(true); // none means all
        }));
      }
      kids.push(help("Tap Day, Week, Month or another view on the calendar itself to change it. That tablet remembers it. A tap anywhere else closes the screensaver."));
    } else if (w.type === "alerts") {
      kids.push(chips("List", S.ALERT_KINDS, (k) => o.kinds.includes(k), (k, on) => { o.kinds = S.ALERT_KINDS.map((x) => x[0]).filter((x) => (x === k ? on : o.kinds.includes(x))); again(); }),
        check("Hide it when there is nothing", o.hideEmpty, set("hideEmpty")),
        help("Water, smoke and security alarms always show, over any screen, even without this."));
    } else if (w.type === "house") {
      kids.push(chips("Show", S.HOUSE_FACTS, (k) => o.facts.includes(k), (k, on) => { o.facts = S.HOUSE_FACTS.map((x) => x[0]).filter((x) => (x === k ? on : o.facts.includes(x))); again(); }));
    } else if (w.type === "notifications") {
      kids.push(check("Hide it when there is nothing", o.hideEmpty, set("hideEmpty")), help("Lists messages from the notification devices chosen for tiles in the Hubitat app."));
    } else if (w.type === "photo") {
      if (!hasPhotos()) kids.push(photosMissing());
      kids.push(choose("Photos from", albumChoices(), o.album, set("album")),
        segment("Change photo every", [[0, "Usual"], ...S.PHOTO_SECONDS.map((n) => [n, n < 60 ? n + " s" : n / 60 + " min"])], o.every, set("every")),
        segment("Photo", [["fill", "Fill the frame"], ["whole", "Show all of it"]], o.fit, set("fit")), check("Slow zoom", o.motion, set("motion")));
    } else if (w.type === "sensors") {
      const list = el("div", "saver-picks");
      for (const s of S.sensors().slice().sort((a, b) => M.compareByRoomThenFullName(a, b))) {
        const id = Number(s.i);
        const row = check(s.n || "Sensor " + id, o.ids.includes(id), (on) => {
          if (on && o.ids.length >= 12) { M.flash("Up to 12 sensors in one group", true, true); paintSide(true); return; }
          o.ids = on ? [...o.ids, id] : o.ids.filter((x) => x !== id);
          again();
        });
        row.appendChild(el("span", "quick-fav-meta", sensorTypeLabel(s.t)));
        list.appendChild(row);
      }
      kids.push(list);
    } else if (w.type === "thermostat") {
      const list = el("div", "saver-picks");
      for (const t of M.thermostats) {
        const row = check(t.n || "Thermostat " + t.i, Number(t.i) === o.id, () => { o.id = Number(t.i); again(); });
        row.firstChild.type = "radio";
        row.firstChild.name = "saver-tstat";
        list.appendChild(row);
      }
      kids.push(list);
    }
    if (w.type === "weather" || w.type === "forecast" || (w.type === "text" && o.text.includes("{outside}"))) {
      kids.push(help("Weather comes from Open-Meteo. The tablet sends it your hub's location, rounded to about a kilometer."));
    }
    const look = [];
    if (w.type !== "photo") look.push(segment("Card", [["card", "Card"], ["glass", "See-through"], ["plain", "None"]], w.look, (v) => { w.look = v; again(); }));
    if (["clock", "text", "weather", "sun"].includes(w.type)) look.push(segment("Color", [["text", "Normal"], ["dim", "Soft"], ["warm", "Warm"], ["blue", "Blue"]], w.color, (v) => { w.color = v; again(); }));
    const order = el("div", "saver-add");
    order.append(button("quick-list-btn", "Duplicate", () => addWidget(JSON.parse(JSON.stringify(w)))));
    if (screen().widgets.length > 1) order.append(button("quick-list-btn", "Bring to front", () => restack(w, true)), button("quick-list-btn", "Send to back", () => restack(w, false)));
    return [
      footer(button("ghost-btn", "Done", () => pick(null)), button("ghost-btn saver-remove", "Remove", () => removeWidget(w.id))),
      group(WIDGETS[w.type].label, ...kids),
      ...(look.length ? [group("Look", ...look)] : []),
      whenGroup("When it shows", w),
      group("Arrange", order),
    ];
  }

  // ---------- wiring ----------
  Object.assign(S, {
    editing: () => !!ed,
    tickEditor() {
      if (ed.tab === "design") ed.board.tick();
      else ed.player.board.tick();
      for (const t of ed.thumbs) t.tick();
    },
    updateEditor() {
      if (ed.tab === "design") ed.board.update();
      else if (!ed.playing) updatePreview();
    },
    sizeEditor() {
      if (ed.tab === "design") paintStrip();
      sizeEditor();
    },
  });
  byId("menu-saver").addEventListener("click", openEditor);
  function byId(id) { return document.getElementById(id); }
})();
