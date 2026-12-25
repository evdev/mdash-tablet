// mDash Tablet screensaver: shown when nobody has touched the tablet for a while, and
// designed on the tablet. Shipped in mdt-tablet.js, after src/tablet.js.
(() => {
  "use strict";
  const M = globalThis.__MLD;
  if (!M?.viewHost) return;
  const { stageLayout: layout } = M;
  const byId = (id) => document.getElementById(id);
  const APP = byId("app");
  const COLS = 24;
  const ROWS = 16;
  const MAX_WIDGETS = 16;
  const IDLE_CHOICES = [1, 2, 5, 10, 15, 30];
  const PHOTO_SECONDS = [15, 30, 60, 300];
  const WEATHER_KEEP_MS = 30 * 60 * 1000;
  const PHOTOS_KEEP_MS = 6 * 60 * 60 * 1000;

  // Shared by the hub with every tablet: see saverJsonFragment() in the app.
  let config = null;
  let configSig = "";
  let place = { lat: null, lon: null, scale: "F" };

  const el = (tag, cls, text) => {
    const n = ce(tag, cls);
    if (text != null) n.textContent = text;
    return n;
  };
  const button = (cls, text, onClick) => {
    const b = el("button", cls, text);
    b.type = "button";
    b.addEventListener("click", (e) => { e.stopPropagation(); M.hapticTap(); onClick(b); });
    return b;
  };
  const sensors = () => (M.mergedSensorList ? M.mergedSensorList() : []);

  // ---------- widgets ----------
  // size: the space the widget is drawn for, in pixels. It is scaled to the box it gets.
  const WIDGETS = {
    clock: { label: "Clock", w: 10, h: 6, size: () => [270, 130] },
    weather: { label: "Weather now", w: 7, h: 5, size: () => [230, 120] },
    forecast: { label: "Forecast", w: 10, h: 5, size: (o) => [Math.max(3, o.days) * 72, 128] },
    alerts: { label: "Alerts", w: 8, h: 6, size: () => [300, 190] },
    sensors: { label: "Sensors", w: 10, h: 5, size: (o, bw, bh) => sensorGrid(o, bw, bh).size },
    thermostat: { label: "Thermostat", w: 8, h: 4, size: () => [330, 120] },
    house: { label: "House status", w: 8, h: 3, size: () => [330, 84] },
    music: { label: "Now playing", w: 8, h: 4, size: () => [330, 96] },
    notifications: { label: "Notifications", w: 8, h: 6, size: () => [300, 190] },
    photo: { label: "Photo frame", w: 8, h: 8, size: null },
  };

  function defaultOpts(type) {
    if (type === "clock") return { style: "time_date", card: false };
    if (type === "forecast") return { days: 5 };
    if (type === "sensors") return { ids: pickSensors() };
    if (type === "thermostat") return { id: M.thermostats[0]?.i ?? null };
    return {};
  }

  function pickSensors() {
    const all = sensors();
    const favs = all.filter((s) => M.favorites.includes(Number(s.i)));
    const temps = all.filter((s) => s.t === "temp");
    return [...new Set([...favs, ...temps, ...all].map((s) => Number(s.i)))].slice(0, 4);
  }

  function defaultConfig() {
    const upright = window.innerHeight > window.innerWidth;
    const widgets = upright
      ? [{ type: "clock", x: 2, y: 1, w: 20, h: 5 }, { type: "alerts", x: 2, y: 7, w: 20, h: 4 }]
      : [{ type: "clock", x: 1, y: 3, w: 13, h: 7 }, { type: "alerts", x: 15, y: 3, w: 8, h: 7 }];
    if (pickSensors().length) widgets.push(upright ? { type: "sensors", x: 2, y: 12, w: 20, h: 3 } : { type: "sensors", x: 1, y: 11, w: 22, h: 4 });
    return normalize({ on: true, after: 5, bg: "dashboard", photos: {}, widgets });
  }

  let nextId = 1;
  const clamp = (v, min, max, or) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : or;
  };

  function normalize(raw) {
    const photos = raw.photos && typeof raw.photos === "object" ? raw.photos : {};
    const widgets = [];
    for (const w of Array.isArray(raw.widgets) ? raw.widgets : []) {
      const def = WIDGETS[w?.type];
      if (!def || widgets.length >= MAX_WIDGETS) continue;
      const width = clamp(w.w, 2, COLS, def.w);
      const height = clamp(w.h, 2, ROWS, def.h);
      widgets.push({
        id: "w" + nextId++,
        type: w.type,
        x: clamp(w.x, 0, COLS - width, 0),
        y: clamp(w.y, 0, ROWS - height, 0),
        w: width,
        h: height,
        opts: normalizeOpts(w.type, { ...defaultOpts(w.type), ...(w.opts || {}) }),
      });
    }
    return {
      on: raw.on !== false,
      after: IDLE_CHOICES.includes(Number(raw.after)) ? Number(raw.after) : 5,
      bg: ["dashboard", "black", "photos"].includes(raw.bg) ? raw.bg : "dashboard",
      photos: {
        album: String(photos.album || "").trim(),
        links: (Array.isArray(photos.links) ? photos.links : []).map((s) => String(s).trim())
          .filter((s) => /^https?:\/\//i.test(s)).slice(0, 40),
        every: PHOTO_SECONDS.includes(Number(photos.every)) ? Number(photos.every) : 30,
      },
      widgets,
    };
  }

  function normalizeOpts(type, o) {
    if (type === "clock") return { style: ["time", "time_seconds", "time_date"].includes(o.style) ? o.style : "time_date", card: !!o.card };
    if (type === "forecast") return { days: clamp(o.days, 3, 6, 5) };
    if (type === "sensors") return { ids: (Array.isArray(o.ids) ? o.ids : []).map(Number).filter(Number.isFinite).slice(0, 12) };
    if (type === "thermostat") return { id: o.id == null ? null : Number(o.id) };
    return {};
  }

  // Ids are only for this page, so they are not saved.
  const forHub = (c) => ({ ...c, widgets: c.widgets.map(({ id, ...w }) => w) });

  // ---------- weather ----------
  const G = (id, a, b) => '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + a + '"/><stop offset="1" stop-color="' + b + '"/></linearGradient></defs>';
  const svg = (inner) => '<svg viewBox="0 0 24 24" aria-hidden="true">' + inner + "</svg>";
  const CLOUD = '<path d="M7 17.5a4 4 0 0 1-.4-8 5.6 5.6 0 0 1 10.7 1.2 3.4 3.4 0 0 1-.4 6.8H7Z" fill="url(#wxCloud)" stroke="#8d98b3" stroke-width="0.6"/>';
  const CLOUD_G = G("wxCloud", "#f2f5fb", "#aeb8cf");
  const SUN = (cx, cy, r) => '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="url(#wxSun)" stroke="#d98a1f" stroke-width="0.6"/>';
  const SUN_G = G("wxSun", "#ffe27a", "#f0a93a");
  const WX = {
    sun: svg(SUN_G + SUN(12, 12, 4.8) + '<path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4l1.5 1.5M17.1 17.1l1.5 1.5M18.6 5.4l-1.5 1.5M6.9 17.1l-1.5 1.5" stroke="#f0a93a" stroke-width="1.7" stroke-linecap="round"/>'),
    moon: svg(G("wxMoon", "#dfe6ff", "#8fa4f2") + '<path d="M19.5 14.6A8 8 0 0 1 9.4 4.5a8 8 0 1 0 10.1 10.1Z" fill="url(#wxMoon)" stroke="#6f84d6" stroke-width="0.7" stroke-linejoin="round"/>'),
    partly: svg(SUN_G + SUN(8.4, 8, 3.6) + CLOUD_G + '<g transform="translate(1.6 1.6)">' + CLOUD + "</g>"),
    cloud: svg(CLOUD_G + CLOUD),
    fog: svg(CLOUD_G + '<g transform="translate(0 -3)">' + CLOUD + '</g><path d="M5 17.5h14M7 20.5h10" stroke="#aeb8cf" stroke-width="1.7" stroke-linecap="round"/>'),
    rain: svg(CLOUD_G + '<g transform="translate(0 -3)">' + CLOUD + '</g><path d="M8.5 17l-1 3M12.5 17l-1 3M16.5 17l-1 3" stroke="#5b9cff" stroke-width="1.7" stroke-linecap="round"/>'),
    snow: svg(CLOUD_G + '<g transform="translate(0 -3)">' + CLOUD + '</g><g fill="#9fd0ff"><circle cx="8" cy="18" r="1.1"/><circle cx="12" cy="20" r="1.1"/><circle cx="16" cy="18" r="1.1"/></g>'),
    storm: svg(CLOUD_G + '<g transform="translate(0 -3)">' + CLOUD + '</g><path d="M13 14.5l-3 4h2.6l-1 3.4 3.6-4.6h-2.7l.5-2.8Z" fill="#ffc94d" stroke="#d98a1f" stroke-width="0.5" stroke-linejoin="round"/>'),
  };

  function weatherLook(code, day) {
    const c = Number(code);
    if (c === 0) return ["Clear", day ? WX.sun : WX.moon];
    if (c === 1) return ["Mostly clear", day ? WX.sun : WX.moon];
    if (c === 2) return ["Partly cloudy", day ? WX.partly : WX.cloud];
    if (c === 3) return ["Cloudy", WX.cloud];
    if (c === 45 || c === 48) return ["Fog", WX.fog];
    if (c >= 51 && c <= 57) return ["Drizzle", WX.rain];
    if (c === 66 || c === 67) return ["Freezing rain", WX.rain];
    if (c >= 61 && c <= 65) return ["Rain", WX.rain];
    if (c >= 71 && c <= 77) return ["Snow", WX.snow];
    if (c >= 80 && c <= 82) return ["Showers", WX.rain];
    if (c === 85 || c === 86) return ["Snow showers", WX.snow];
    if (c >= 95) return ["Thunderstorm", WX.storm];
    return ["", WX.cloud];
  }

  let weather = null; // { at, key, data }
  let weatherBusy = false;
  let weatherRetryAt = 0;

  function weatherNow() {
    const key = [place.lat, place.lon, place.scale].join();
    if (weather?.key !== key) {
      weather = null;
      try {
        const saved = JSON.parse(localStorage.getItem("mdt_weather") || "null");
        if (saved?.key === key) weather = saved;
      } catch {}
    }
    if ((!weather || Date.now() - weather.at > WEATHER_KEEP_MS) && Date.now() > weatherRetryAt) void loadWeather(key);
    // Hours-old weather is worse than none.
    return weather && Date.now() - weather.at < 6 * WEATHER_KEEP_MS ? weather.data : null;
  }

  async function loadWeather(key) {
    if (weatherBusy || place.lat == null) return;
    weatherBusy = true;
    weatherRetryAt = Date.now() + 5 * 60 * 1000;
    try {
      const url = "https://api.open-meteo.com/v1/forecast?latitude=" + place.lat + "&longitude=" + place.lon
        + "&current=temperature_2m,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min"
        + "&forecast_days=6&timezone=auto&temperature_unit=" + (place.scale === "C" ? "celsius" : "fahrenheit");
      const r = await fetch(url, { referrerPolicy: "no-referrer", credentials: "omit" });
      const d = await r.json();
      if (r.ok && d?.current && d?.daily) {
        weather = { at: Date.now(), key, data: { now: d.current, daily: d.daily } };
        try { localStorage.setItem("mdt_weather", JSON.stringify(weather)); } catch {}
        updateBoards();
      }
    } catch {
      // Offline or blocked: the widget says so, and the next try is in five minutes.
    } finally {
      weatherBusy = false;
    }
  }

  const degrees = (v) => (v == null || isNaN(v) ? "–" : Math.round(Number(v)) + "°");

  // ---------- photos ----------
  let album = { url: "", at: 0, list: [] };
  let albumBusy = false;

  async function loadAlbum(fresh) {
    const url = config?.photos.album;
    if (!url || albumBusy) return null;
    albumBusy = true;
    try {
      const d = await M.getJson("saver/photos" + (fresh ? "?fresh=1" : ""), 0, 40000);
      album = { url, at: Date.now(), list: Array.isArray(d?.photos) ? d.photos : [] };
    } catch {
      album = { url, at: Date.now() - PHOTOS_KEEP_MS + 10 * 60 * 1000, list: album.url === url ? album.list : [] };
    } finally {
      albumBusy = false;
    }
    return album.list;
  }

  function photoList(c) {
    if (c.photos.album && c.photos.album === config?.photos.album
      && (album.url !== c.photos.album || Date.now() - album.at > PHOTOS_KEEP_MS)) void loadAlbum(false);
    const fromAlbum = album.url && album.url === c.photos.album ? album.list : [];
    return [...c.photos.links, ...fromAlbum];
  }

  function photoFrame(c, startAt) {
    const root = el("div", "saver-photo");
    const note = el("div", "saver-photo-note", "Add photos in the screensaver settings");
    root.appendChild(note);
    let order = [];
    let sig = "";
    let at = startAt || 0;
    let front = null;
    let nextAt = 0;
    let loading = false;

    function next() {
      const list = photoList(c);
      const s = list.length + "|" + list[0] + "|" + list[list.length - 1];
      if (s !== sig) {
        sig = s;
        order = list.slice();
        for (let i = order.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [order[i], order[j]] = [order[j], order[i]];
        }
      }
      note.hidden = list.length > 0;
      note.textContent = c.photos.album && c.photos.album !== config?.photos.album ? "The album's photos appear after you save"
        : c.photos.album ? "No photos from the album yet" : "Add photos in the screensaver settings";
      if (!order.length || loading || !root.clientWidth || (front && order.length === 1)) return;
      loading = true;
      let src = order[at++ % order.length];
      // Google sizes the picture for us, so a tablet never downloads the original.
      if (src.startsWith("https://lh3.googleusercontent.com/")) {
        const px = Math.min(2, window.devicePixelRatio || 1);
        src += "=w" + Math.round(root.clientWidth * px) + "-h" + Math.round(root.clientHeight * px) + "-c";
      }
      const img = el("img");
      img.alt = "";
      img.decoding = "async";
      img.referrerPolicy = "no-referrer";
      img.onload = () => {
        loading = false;
        if (!root.isConnected) return;
        root.appendChild(img);
        void img.offsetWidth;
        img.classList.add("is-on");
        const old = front;
        front = img;
        nextAt = Date.now() + c.photos.every * 1000;
        if (old) setTimeout(() => old.remove(), 1300);
      };
      img.onerror = () => { loading = false; nextAt = Date.now() + 5000; };
      img.src = src;
    }
    return { el: root, tick() { if (Date.now() >= nextAt) next(); } };
  }

  // ---------- drawing ----------
  // As many columns as make the cards largest in the box they get.
  function sensorGrid(o, bw, bh) {
    const n = Math.max(1, o.ids.length);
    let best = null;
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols);
      const size = [cols * 170 - 10, rows * 122 - 10];
      const zoom = Math.min(bw / size[0], bh / size[1]);
      if (!best || zoom > best.zoom) best = { cols, size, zoom };
    }
    return best;
  }

  const empty = (text) => el("div", "saver-card saver-empty", text);

  const DRAW = {
    clock(w) {
      const card = el("div", "fav-time-card" + (w.opts.card ? "" : " saver-plain"));
      const body = el("div", "fav-time-body");
      body.append(el("div", "fav-time-clock"), el("div", "fav-time-date"));
      card.appendChild(body);
      return { el: card, tick() { M.paintTimeCardElements(card, w.opts.style); } };
    },
    weather() {
      const card = el("div", "saver-card saver-weather");
      return { el: card, update() {
        const d = weatherNow();
        if (!d) { card.replaceChildren(el("div", "saver-note", place.lat == null ? "Set the hub's location in Hubitat to see the weather" : "Getting the weather…")); return; }
        const [label, icon] = weatherLook(d.now.weather_code, d.now.is_day);
        const i = el("span", "saver-wx-icon");
        i.innerHTML = icon;
        const info = el("div", "saver-wx-info");
        info.append(el("div", "saver-wx-temp", degrees(d.now.temperature_2m)), el("div", "saver-wx-label", label),
          el("div", "saver-wx-range", "High " + degrees(d.daily.temperature_2m_max[0]) + " · Low " + degrees(d.daily.temperature_2m_min[0])));
        card.replaceChildren(i, info);
      } };
    },
    forecast(w) {
      const card = el("div", "saver-card saver-forecast");
      return { el: card, update() {
        const d = weatherNow();
        if (!d) { card.replaceChildren(el("div", "saver-note", place.lat == null ? "Set the hub's location in Hubitat to see the forecast" : "Getting the forecast…")); return; }
        card.replaceChildren(...d.daily.time.slice(0, w.opts.days).map((day, k) => {
          const cell = el("div", "saver-day");
          const name = k === 0 ? "Today" : new Date(day + "T12:00:00").toLocaleDateString([], { weekday: "short" });
          const icon = el("span", "saver-day-icon");
          icon.innerHTML = weatherLook(d.daily.weather_code[k], true)[1];
          const range = el("div", "saver-day-range");
          range.append(el("b", "", degrees(d.daily.temperature_2m_max[k])), el("span", "", degrees(d.daily.temperature_2m_min[k])));
          cell.append(el("div", "saver-day-name", name), icon, range);
          return cell;
        }));
      } };
    },
    alerts() {
      const card = el("div", "saver-card saver-list");
      let sig = null;
      return { el: card, update() {
        const items = M.attention();
        const now = JSON.stringify(items.map((a) => [a.text, a.meta, a.urgent]));
        if (now === sig) return;
        sig = now;
        card.classList.toggle("is-calm", !items.length);
        if (!items.length) { card.replaceChildren(el("div", "saver-note", "Nothing needs attention")); return; }
        const rows = items.slice(0, 4).map((a) => M.attentionRow(a));
        if (items.length > 4) rows[3] = el("div", "saver-more", "and " + (items.length - 3) + " more");
        card.replaceChildren(...rows);
      } };
    },
    sensors(w) {
      const grid = el("div", "saver-sensors");
      let sig = null;
      return { el: grid, place(bw, bh) { grid.style.setProperty("--cols", String(sensorGrid(w.opts, bw, bh).cols)); }, update() {
        const all = sensors();
        const list = w.opts.ids.map((id) => all.find((s) => Number(s.i) === id)).filter(Boolean);
        const now = list.map((s) => s.i + s.t).join();
        if (now !== sig) {
          sig = now;
          grid.replaceChildren(...(list.length ? list.map((s) => M.makeSensorCard(s, "favorites")) : [empty("Choose sensors to show here")]));
        }
        for (const s of list) M.updateSensorCard(s);
      } };
    },
    thermostat(w) {
      const box = el("div", "saver-one");
      return { el: box, update() {
        const t = M.thermostats.find((x) => Number(x.i) === w.opts.id);
        if (t && box.querySelector(".quick-fav-tstat")) { M.updateQuickTstatCard(t); return; }
        box.replaceChildren(t ? M.makeQuickTstatCard(t, "saver") : empty("Choose a thermostat to show here"));
      } };
    },
    house() {
      const card = el("div", "saver-card saver-house");
      const fact = (icon, text) => {
        const f = el("span", "saver-fact");
        const i = el("span", "saver-fact-icon");
        i.innerHTML = icon;
        f.append(i, el("span", "", text));
        return f;
      };
      return { el: card, update() {
        const on = M.devices.filter((d) => M.effectiveSwitch(d)).length;
        const out = [];
        if (M.devices.length) out.push(fact(LIGHTS_SVG, on ? on + (on === 1 ? " light on" : " lights on") : "All lights off"));
        if (M.currentHubMode && M.viewHasContent("hub-mode")) out.push(fact(hubModeMeta(M.currentHubMode).svg, M.currentHubMode));
        if (M.hsmEnabled) out.push(fact(SECURITY_SVG, hsmStatusLabel(M.hsmStatus)));
        card.replaceChildren(...out);
      } };
    },
    music() {
      const box = el("div", "saver-one");
      let playing = null;
      return { el: box, update() {
        const p = M.music.find((m) => M.isMusicPlaying(M.effectiveMusicStatus(m)));
        if (p && playing === p.i) { M.updateFavoriteMusicRow(p); return; }
        playing = p ? p.i : null;
        // Nothing playing leaves the space empty, except while designing.
        box.replaceChildren(p ? M.makeMusicRow(p, "saver") : empty("Nothing is playing"));
        box.classList.toggle("is-idle", !p);
      } };
    },
    notifications() {
      const card = M.makeNotificationsFavoriteCard({ id: "saver" });
      let sig = "";
      return { el: card, update() {
        const now = M.hubTileNotifications.map((n) => n.id).join();
        if (now === sig) return;
        sig = now;
        M.paintNotificationTileCard(card);
      } };
    },
  };

  // A board shows a design. The screensaver and the editor both use it.
  const boards = new Set();

  function makeBoard(c) {
    const root = el("div", "saver-board");
    root.dataset.bg = c.bg;
    const parts = [];
    const frames = [];
    if (c.bg === "photos") {
      const f = photoFrame(c, 0);
      f.el.classList.add("saver-bg");
      root.append(f.el, el("div", "saver-shade"));
      frames.push(f);
    }
    const stage = el("div", "saver-stage");
    root.appendChild(stage);
    for (const w of c.widgets) {
      const box = el("div", "saver-widget saver-widget--" + w.type);
      box.dataset.id = w.id;
      const part = w.type === "photo" ? photoFrame(c, frames.length * 7) : DRAW[w.type](w);
      if (w.type === "photo") frames.push(part);
      const fit = el("div", "saver-fit");
      fit.appendChild(part.el);
      box.appendChild(fit);
      stage.appendChild(box);
      parts.push({ w, box, fit, part });
    }
    const board = {
      el: root, stage, parts,
      place() {
        for (const { w, box, fit, part } of parts) {
          box.style.left = (w.x / COLS) * 100 + "%";
          box.style.top = (w.y / ROWS) * 100 + "%";
          box.style.width = (w.w / COLS) * 100 + "%";
          box.style.height = (w.h / ROWS) * 100 + "%";
          if (!WIDGETS[w.type].size || !stage.clientWidth) continue;
          const bw = (w.w / COLS) * stage.clientWidth - 12;
          const bh = (w.h / ROWS) * stage.clientHeight - 12;
          const size = WIDGETS[w.type].size(w.opts, bw, bh);
          part.place?.(bw, bh);
          fit.style.zoom = String(Math.max(0.2, Math.min(bw / size[0], bh / size[1])));
        }
      },
      update() { for (const { part } of parts) part.update?.(); },
      tick() {
        for (const { part } of parts) part.tick?.();
        if (c.bg === "photos") frames[0].tick();
      },
    };
    boards.add(board);
    return board;
  }

  function updateBoards() {
    for (const b of boards) {
      if (b.el.isConnected) b.update();
      else if (b.shown) boards.delete(b);
    }
  }

  // ---------- on screen ----------
  let saver = null; // { el, board, urgent, minute }
  let lastTouch = Date.now();

  function blocked() {
    return !APP.classList.contains("is-ready") || document.hidden || editor || APP.classList.contains("reorder-mode") || M.isRenameMode()
      || !!document.querySelector(".confirm-popup.open, .pin-pad-popup.open, .dash-gate-popup.open, .camera-overlay-popup.open, .fav-embed-expanded, .sched-time-sheet.open")
      || !!document.fullscreenElement?.matches("video, iframe");
  }

  function showSaver() {
    if (saver || !config) return;
    M.closeFloatingPanels();
    M.closePaneMenu();
    M.closeTopbarOverflowMenu();
    M.closeDrawer();
    document.activeElement?.blur?.();
    layout.saver = true;
    if (M.viewOn("cameras")) M.hideView("cameras");
    const root = el("div", "saver");
    root.setAttribute("role", "button");
    root.setAttribute("aria-label", "Screensaver. Tap to go back to the dashboard.");
    const board = makeBoard(config);
    const urgent = el("div", "saver-urgent");
    root.append(board.el, urgent);
    M.appendPopup(root);
    saver = { el: root, board, urgent, minute: -1 };
    board.shown = true;
    board.place();
    board.update();
    tickSaver();
    paintUrgent();
    void root.offsetWidth;
    root.classList.add("is-on");
    // The finishing tap must not reach the dashboard, so this waits for the whole click.
    root.addEventListener("click", hideSaver);
    setTimeout(() => { if (saver?.el === root) document.documentElement.classList.add("saver-on"); }, 900);
    M.startPolling();
  }

  function hideSaver() {
    lastTouch = Date.now();
    if (!saver) return;
    const { el: root, board } = saver;
    saver = null;
    layout.saver = false;
    document.documentElement.classList.remove("saver-on");
    // It keeps catching touches while it fades, so the second tap of a double tap does not
    // switch something underneath.
    root.classList.replace("is-on", "is-leaving");
    boards.delete(board);
    setTimeout(() => root.remove(), 450);
    if (M.viewOn("cameras")) M.showView("cameras");
    M.refresh();
    M.startPolling();
  }

  function paintUrgent() {
    if (!saver) return;
    const items = M.attention().filter((a) => a.urgent || a.lost);
    saver.urgent.replaceChildren(...items.slice(0, 3).map((a) => M.attentionRow(a)));
    saver.urgent.classList.toggle("is-on", items.length > 0);
  }

  function tickSaver() {
    saver.board.tick();
    const minute = Math.floor(Date.now() / 60000);
    if (minute === saver.minute) return;
    saver.minute = minute;
    // Move everything a little each minute so nothing stays burned into the screen.
    const a = minute * 2.4;
    saver.board.stage.style.transform = "translate(" + Math.round(Math.cos(a) * 6) + "px," + Math.round(Math.sin(a) * 6) + "px)";
  }

  // ---------- editor ----------
  let editor = null;

  function segment(label, choices, value, onPick) {
    const wrap = el("div", "saver-field");
    wrap.appendChild(el("div", "topbar-overflow-label", label));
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
    wrap.appendChild(seg);
    return wrap;
  }

  function check(label, on, onChange) {
    const l = el("label", "topbar-overflow-check");
    const i = el("input");
    i.type = "checkbox";
    i.checked = on;
    i.addEventListener("change", () => onChange(i.checked));
    l.append(i, el("span", "", label));
    return l;
  }

  function openEditor() {
    if (editor || !config) return;
    M.closeTopbarOverflowMenu();
    M.closeFloatingPanels();
    const draft = normalize(JSON.parse(JSON.stringify(forHub(config))));
    const root = el("div", "saver-editor");
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", "Design screensaver");
    const head = el("div", "quick-head saver-editor-head");
    const actions = el("div", "saver-editor-actions");
    const save = button("confirm-btn", "Save", () => void saveEditor());
    actions.append(button("ghost-btn", "Cancel", () => void cancelEditor()), save);
    head.append(el("h2", "quick-title", "Screensaver"), actions);
    const canvas = el("div", "saver-canvas");
    const side = el("div", "saver-side");
    root.append(head, canvas, side);
    M.appendPopup(root);
    editor = { root, canvas, side, draft, save, picked: null, board: null, before: JSON.stringify(forHub(draft)) };
    redraw();
    paintSide();
  }

  const editorChanged = () => editor && JSON.stringify(forHub(editor.draft)) !== editor.before;

  async function cancelEditor() {
    if (editorChanged() && !(await M.confirmAction({ message: "Leave without saving this design?", confirmLabel: "Leave", danger: true }))) return;
    closeEditor();
  }

  function closeEditor() {
    if (!editor) return;
    boards.delete(editor.board);
    editor.root.remove();
    editor = null;
    lastTouch = Date.now();
  }

  async function saveEditor() {
    const bad = editor.draft.photos.album;
    if (bad && !/^https:\/\/(photos\.app\.goo\.gl|photos\.google\.com\/share)\//.test(bad)) {
      M.flash("That is not a shared Google Photos album link", true, true);
      return;
    }
    editor.save.disabled = true;
    const body = forHub(editor.draft);
    const r = await M.postJsonSilent("saver", { saver: body });
    if (!editor) return;
    editor.save.disabled = false;
    if (!r.ok) {
      M.flash(r.error || "Could not save the screensaver", true, true);
      return;
    }
    const newAlbum = body.photos.album && body.photos.album !== album.url;
    config = normalize(body);
    configSig = JSON.stringify(body);
    closeEditor();
    M.flash("Screensaver saved", false, true);
    if (newAlbum) {
      const list = await loadAlbum(true);
      if (list && !list.length) M.flash("Saved, but no photos were found. Check that the album is shared by link.", true, true);
      else if (list) M.flash(list.length + " photos found in the album", false, true);
    }
  }

  // The canvas has the shape of this screen, and the design is drawn at its real size and shrunk.
  function redraw() {
    const ed = editor;
    if (ed.board) boards.delete(ed.board);
    ed.board = makeBoard(ed.draft);
    ed.board.shown = true;
    ed.canvas.replaceChildren(ed.board.el);
    ed.board.el.classList.add("is-editing");
    sizeCanvas();
    for (const part of ed.board.parts) {
      part.box.classList.toggle("is-picked", part.w.id === ed.picked);
      part.box.tabIndex = 0;
      part.box.setAttribute("aria-label", WIDGETS[part.w.type].label);
      part.box.appendChild(el("span", "saver-grip"));
      dragWidget(part);
    }
    ed.board.el.addEventListener("pointerdown", (e) => { if (!e.target.closest(".saver-widget")) pick(null); });
    ed.board.update();
    ed.board.tick();
  }

  function sizeCanvas() {
    const { canvas, board } = editor;
    const pad = 24;
    const f = Math.min((canvas.clientWidth - pad) / window.innerWidth, (canvas.clientHeight - pad) / window.innerHeight);
    board.el.style.width = Math.floor(window.innerWidth * f) + "px";
    board.el.style.height = Math.floor(window.innerHeight * f) + "px";
    board.place();
  }

  function pick(id) {
    if (editor.picked === id) return;
    editor.picked = id;
    for (const p of editor.board.parts) p.box.classList.toggle("is-picked", p.w.id === id);
    paintSide();
  }

  function dragWidget({ w, box }) {
    let from = null;
    box.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      pick(w.id);
      from = { x: e.clientX, y: e.clientY, w: { ...w }, size: !!e.target.closest(".saver-grip") };
      try { box.setPointerCapture(e.pointerId); } catch {}
    });
    box.addEventListener("pointermove", (e) => {
      if (!from) return;
      const s = editor.board.stage;
      const dx = Math.round(((e.clientX - from.x) / s.clientWidth) * COLS);
      const dy = Math.round(((e.clientY - from.y) / s.clientHeight) * ROWS);
      if (from.size) {
        w.w = clamp(from.w.w + dx, 2, COLS - w.x, w.w);
        w.h = clamp(from.w.h + dy, 2, ROWS - w.y, w.h);
      } else {
        w.x = clamp(from.w.x + dx, 0, COLS - w.w, w.x);
        w.y = clamp(from.w.y + dy, 0, ROWS - w.h, w.y);
      }
      editor.board.place();
    });
    const end = () => { from = null; };
    box.addEventListener("pointerup", end);
    box.addEventListener("pointercancel", end);
    box.addEventListener("focus", () => pick(w.id));
    box.addEventListener("keydown", (e) => {
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (step) {
        e.preventDefault();
        if (e.shiftKey) {
          w.w = clamp(w.w + step[0], 2, COLS - w.x, w.w);
          w.h = clamp(w.h + step[1], 2, ROWS - w.y, w.h);
        } else {
          w.x = clamp(w.x + step[0], 0, COLS - w.w, w.x);
          w.y = clamp(w.y + step[1], 0, ROWS - w.h, w.y);
        }
        editor.board.place();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        removeWidget(w.id);
      }
    });
  }

  function removeWidget(id) {
    editor.draft.widgets = editor.draft.widgets.filter((x) => x.id !== id);
    editor.picked = null;
    redraw();
    paintSide();
  }

  // The first free spot, smaller if the usual size does not fit, or the middle when the screen is full.
  function freeSpot(w, h) {
    const taken = (x, y, tw, th) => editor.draft.widgets.some((o) => x < o.x + o.w && o.x < x + tw && y < o.y + o.h && o.y < y + th);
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

  function addWidget(type) {
    const { draft } = editor;
    if (draft.widgets.length >= MAX_WIDGETS) { M.flash("The screensaver is full", true, true); return; }
    const def = WIDGETS[type];
    const w = normalize({ widgets: [{ type, ...freeSpot(def.w, def.h) }] }).widgets[0];
    draft.widgets.push(w);
    editor.picked = w.id;
    redraw();
    paintSide();
  }

  function paintSide() {
    const { side, draft, picked } = editor;
    const w = draft.widgets.find((x) => x.id === picked);
    side.replaceChildren(...(w ? widgetSettings(w) : boardSettings(draft)));
    side.scrollTop = 0;
  }

  function group(title, ...kids) {
    const g = el("div", "saver-group");
    if (title) g.appendChild(el("h3", "sensor-type-label", title));
    g.append(...kids);
    return g;
  }

  function boardSettings(d) {
    const add = el("div", "saver-add");
    for (const [type, def] of Object.entries(WIDGETS)) {
      if (type === "thermostat" && !M.thermostats.length) continue;
      if (type === "music" && !M.music.length) continue;
      add.appendChild(button("quick-list-btn", def.label, () => addWidget(type)));
    }
    const albumField = el("label", "fav-embed-field");
    const albumInput = el("input", "topbar-overflow-input");
    albumInput.type = "url";
    albumInput.placeholder = "https://photos.app.goo.gl/…";
    albumInput.value = d.photos.album;
    albumInput.addEventListener("input", () => { d.photos.album = albumInput.value.trim(); });
    albumField.append(el("span", "", "Google Photos album link"), albumInput);
    const linksField = el("label", "fav-embed-field");
    const links = el("textarea", "fav-embed-url-input");
    links.placeholder = "One picture address per line";
    links.value = d.photos.links.join("\n");
    links.addEventListener("change", () => {
      d.photos.links = links.value.split(/\s+/).filter((s) => /^https?:\/\//i.test(s)).slice(0, 40);
      redraw();
    });
    linksField.append(el("span", "", "Other pictures"), links);
    return [
      group("Add", add, el("p", "fav-embed-editor-help", "Drag to move. Drag the corner to resize. Tap one for its settings.")),
      group("When",
        check("Show the screensaver", d.on, (v) => { d.on = v; }),
        segment("After minutes without a touch", IDLE_CHOICES.map((n) => [n, String(n)]), d.after, (n) => { d.after = n; })),
      group("Background",
        segment("Behind the widgets", [["dashboard", "Dashboard"], ["black", "Black"], ["photos", "Photos"]], d.bg, (v) => { d.bg = v; redraw(); })),
      group("Photos",
        albumField,
        el("p", "fav-embed-editor-help", "In Google Photos, open an album, tap Share and create a link. Anyone who has that link can see the album."),
        linksField,
        segment("Change photo every", PHOTO_SECONDS.map((n) => [n, n < 60 ? n + " s" : n / 60 + " min"]), d.photos.every, (n) => { d.photos.every = n; })),
    ];
  }

  function widgetSettings(w) {
    const kids = [];
    const again = () => redraw();
    if (w.type === "clock") {
      kids.push(segment("Show", [["time", "Time"], ["time_date", "Time and date"], ["time_seconds", "Seconds"]], w.opts.style, (v) => { w.opts.style = v; again(); }),
        check("Draw it as a card", w.opts.card, (v) => { w.opts.card = v; again(); }));
    } else if (w.type === "forecast") {
      kids.push(segment("Days", [3, 4, 5, 6].map((n) => [n, String(n)]), w.opts.days, (n) => { w.opts.days = n; again(); }));
    } else if (w.type === "sensors") {
      const list = el("div", "saver-picks");
      for (const s of sensors().slice().sort((a, b) => M.compareByRoomThenFullName(a, b))) {
        const id = Number(s.i);
        const row = check(s.n || "Sensor " + id, w.opts.ids.includes(id), (on) => {
          if (on && w.opts.ids.length >= 12) { M.flash("Up to 12 sensors in one group", true, true); paintSide(); return; }
          w.opts.ids = on ? [...w.opts.ids, id] : w.opts.ids.filter((x) => x !== id);
          again();
        });
        row.appendChild(el("span", "quick-fav-meta", sensorTypeLabel(s.t)));
        list.appendChild(row);
      }
      kids.push(list);
    } else if (w.type === "thermostat") {
      const list = el("div", "saver-picks");
      for (const t of M.thermostats) {
        const row = check(t.n || "Thermostat " + t.i, Number(t.i) === w.opts.id, () => { w.opts.id = Number(t.i); again(); });
        row.firstChild.type = "radio";
        row.firstChild.name = "saver-tstat";
        list.appendChild(row);
      }
      kids.push(list);
    } else if (w.type === "photo") {
      kids.push(el("p", "fav-embed-editor-help", "Shows the photos chosen under Photos. Tap an empty spot to go back there."));
    } else if (w.type === "alerts") {
      kids.push(el("p", "fav-embed-editor-help", "Lists open doors, unlocked locks, low batteries and alarms. Water, smoke and security alarms appear over the screensaver even without this."));
    } else if (w.type === "notifications") {
      kids.push(el("p", "fav-embed-editor-help", "Lists messages from the notification devices chosen for tiles in the Hubitat app."));
    }
    if (w.type === "weather" || w.type === "forecast") {
      kids.push(el("p", "fav-embed-editor-help", "Weather comes from Open-Meteo. The tablet sends it your hub's location, rounded to about a kilometer."));
    }
    const foot = el("div", "saver-widget-actions");
    foot.append(button("ghost-btn", "Done", () => pick(null)), button("ghost-btn saver-remove", "Remove", () => removeWidget(w.id)));
    return [group(WIDGETS[w.type].label, ...kids), foot];
  }

  // ---------- wiring ----------
  let received = null;

  function applySaverConfig(c) {
    if (!c || !("saver" in c)) return;
    received = c;
    place = { lat: c.lat ?? null, lon: c.lon ?? null, scale: c.tempScale === "C" ? "C" : "F" };
    const sig = JSON.stringify(c.saver);
    if (config && sig === configSig) return;
    // The first design picks sensors, so it waits until they are known.
    if (!c.saver && !(M.mergedSensorList && APP.classList.contains("is-ready"))) { config = null; return; }
    configSig = sig;
    config = c.saver ? normalize(c.saver) : defaultConfig();
    if (saver) { hideSaver(); showSaver(); }
  }

  function touched(e) {
    if (saver) {
      if (e.type === "keydown" && !e.repeat) { e.preventDefault(); e.stopPropagation(); hideSaver(); }
      return;
    }
    lastTouch = Date.now();
  }
  for (const type of ["pointerdown", "keydown", "wheel", "touchstart"]) {
    window.addEventListener(type, touched, { capture: true, passive: type !== "keydown" });
  }

  setInterval(() => {
    if (document.hidden) return;
    if (!config && received) applySaverConfig(received);
    if (editor) { editor.board.tick(); return; }
    if (saver) { tickSaver(); return; }
    if (config?.on && Date.now() - lastTouch > config.after * 60000 && !blocked()) showSaver();
  }, 1000);
  setInterval(() => {
    if (document.hidden) return;
    if (editor) editor.board.update();
    if (saver) { saver.board.update(); paintUrgent(); }
  }, 2000);
  window.addEventListener("resize", () => {
    if (editor) sizeCanvas();
    if (saver) saver.board.place();
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) lastTouch = Date.now(); });
  byId("menu-saver").addEventListener("click", openEditor);
  byId("menu-saver-now").addEventListener("click", () => { M.closeTopbarOverflowMenu(); showSaver(); });

  Object.assign(M, { applySaverConfig });
})();
