// mDash Tablet screensaver: shown when nobody has touched the tablet for a while.
// A design is a list of screens. Each screen and each widget can have conditions (time of
// day, hub mode, what is happening), so what shows changes by itself. The designer is in
// saver-editor.js. Both ship in mdt-tablet.js, after src/tablet.js.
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
  const MAX_SCREENS = 6;
  const MAX_ALBUMS = 5;
  const IDLE_CHOICES = [1, 2, 5, 10, 15, 30];
  const PHOTO_SECONDS = [15, 30, 60, 300];
  const TURN_SECONDS = [0, 30, 60, 300, 900];
  const WEATHER_KEEP_MS = 30 * 60 * 1000;
  const PHOTOS_KEEP_MS = 6 * 60 * 60 * 1000;
  const HOLD_SCREEN_MS = 60 * 1000;
  const SKIP_KEY = "mdt_saver_skip"; // screens this tablet leaves out
  const ALBUM_LINK = /^https:\/\/(photos\.app\.goo\.gl\/[\w-]+|photos\.google\.com\/share\/[\w?=&%-]+)$/;

  // Shared by the hub with every tablet: see saverJsonFragment() in the app.
  let config = null;
  let configSig = "";
  let place = { lat: null, lon: null, scale: "F" };

  const el = (tag, cls, text) => {
    const n = ce(tag, cls);
    if (text != null) n.textContent = text;
    return n;
  };
  const sensors = () => (M.mergedSensorList ? M.mergedSensorList() : []);

  // ---------- widgets ----------
  // size: the space the widget is drawn for, in pixels. It is scaled to the box it gets.
  const WIDGETS = {
    clock: { label: "Clock", w: 10, h: 6, size: (o) => (o.face === "analog" ? [150, o.style === "time_date" ? 186 : 150] : [270, 130]) },
    text: { label: "Text", w: 12, h: 3, size: (o) => textSize(o) },
    weather: { label: "Weather now", w: 7, h: 5, size: () => [230, 120] },
    forecast: { label: "Forecast", w: 10, h: 5, size: (o) => [Math.max(3, o.days) * 72, 128] },
    sun: { label: "Sunrise and sunset", w: 7, h: 4, size: () => [240, 124] },
    calendar: { label: "Google Calendar", w: 14, h: 11, size: (o, bw, bh, scale) => calendarSize(bw, bh, scale) },
    alerts: { label: "Alerts", w: 8, h: 6, size: () => [300, 190] },
    sensors: { label: "Sensors", w: 10, h: 5, size: (o, bw, bh) => sensorGrid(o, bw, bh).size },
    thermostat: { label: "Thermostat", w: 8, h: 4, size: () => [330, 120] },
    house: { label: "House status", w: 8, h: 3, size: (o) => [Math.max(3, o.facts.length) * 110, 84] },
    music: { label: "Now playing", w: 8, h: 4, size: () => [330, 96] },
    notifications: { label: "Notifications", w: 8, h: 6, size: () => [300, 190] },
    photo: { label: "Photo frame", w: 8, h: 8, size: null },
  };

  const ALERT_KINDS = [["locks", "Unlocked locks"], ["doors", "Open doors and garages"], ["batteries", "Low batteries"]];
  const HOUSE_FACTS = [["lights", "Lights on"], ["mode", "Hub mode"], ["security", "Security"], ["locks", "Locks"], ["doors", "Doors and garages"]];
  const PLAIN_TYPES = ["clock", "text", "sun"]; // these start without a card

  function pickSensors() {
    const all = sensors();
    const favs = all.filter((s) => M.favorites.includes(Number(s.i)));
    const temps = all.filter((s) => s.t === "temp");
    return [...new Set([...favs, ...temps, ...all].map((s) => Number(s.i)))].slice(0, 4);
  }

  // ---------- the design ----------
  let nextId = 1;
  const clamp = (v, min, max, or) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : or;
  };
  const oneOf = (v, choices, or) => (choices.includes(v) ? v : or);
  const some = (v, choices, or) => (Array.isArray(v) ? choices.filter((c) => v.includes(c)) : or);
  const clock24 = (v, or) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : or);
  const newKey = (prefix, list) => {
    let n = 1;
    while (list.some((x) => x.id === prefix + n)) n++;
    return prefix + n;
  };

  // Designs from before screens existed have their widgets and background at the top.
  function normalize(raw) {
    const albums = [];
    const photos = raw.photos && typeof raw.photos === "object" ? raw.photos : {};
    const rawAlbums = Array.isArray(photos.albums) ? photos.albums : photos.album ? [{ url: photos.album }] : [];
    for (const a of rawAlbums.slice(0, MAX_ALBUMS)) {
      const url = String(a?.url || "").trim();
      albums.push({
        id: /^a\d+$/.test(a?.id) && !albums.some((x) => x.id === a.id) ? a.id : newKey("a", albums),
        name: String(a?.name || "").trim().slice(0, 40) || "Album " + (albums.length + 1), url,
      });
    }
    const screens = [];
    const rawScreens = Array.isArray(raw.screens) && raw.screens.length ? raw.screens : [{ name: "Main", bg: raw.bg, widgets: raw.widgets }];
    for (const s of rawScreens.slice(0, MAX_SCREENS)) screens.push(normalizeScreen(s || {}, screens, albums));
    return {
      on: raw.on !== false,
      after: oneOf(Number(raw.after), IDLE_CHOICES, 5),
      turn: oneOf(Number(raw.turn), TURN_SECONDS, 60),
      photos: {
        albums,
        links: (Array.isArray(photos.links) ? photos.links : []).map((s) => String(s).trim())
          .filter((s) => /^https?:\/\//i.test(s)).slice(0, 40),
        every: oneOf(Number(photos.every), PHOTO_SECONDS, 30),
      },
      screens,
    };
  }

  const fromAlbum = (v, albums) => (v === "links" || albums.some((a) => a.id === v) ? v : "");

  function normalizeScreen(s, others, albums) {
    const widgets = [];
    for (const w of Array.isArray(s.widgets) ? s.widgets : []) {
      const def = WIDGETS[w?.type];
      if (!def || widgets.length >= MAX_WIDGETS) continue;
      const width = clamp(w.w, 2, COLS, def.w);
      const height = clamp(w.h, 2, ROWS, def.h);
      const o = w.opts || {};
      widgets.push({
        id: "w" + nextId++,
        type: w.type,
        x: clamp(w.x, 0, COLS - width, 0),
        y: clamp(w.y, 0, ROWS - height, 0),
        w: width,
        h: height,
        look: oneOf(w.look, ["card", "glass", "plain"], PLAIN_TYPES.includes(w.type) && !o.card ? "plain" : "card"),
        color: oneOf(w.color, ["text", "dim", "warm", "blue"], "text"),
        when: normalizeWhen(w.when),
        opts: normalizeOpts(w.type, o, albums),
      });
    }
    return {
      id: /^s\d+$/.test(s.id) && !others.some((x) => x.id === s.id) ? s.id : newKey("s", others),
      name: String(s.name || "").trim().slice(0, 30) || "Screen " + (others.length + 1),
      bg: oneOf(s.bg, ["dashboard", "black", "sky", "photos"], "dashboard"),
      album: fromAlbum(s.album, albums),
      motion: !!s.motion,
      bright: clamp(s.bright, 10, 100, 100),
      when: normalizeWhen(s.when),
      widgets,
    };
  }

  function normalizeOpts(type, o, albums) {
    if (type === "clock") {
      return {
        face: oneOf(o.face, ["digital", "analog"], "digital"), style: oneOf(o.style, ["time", "time_seconds", "time_date"], "time_date"),
        weight: oneOf(o.weight, ["bold", "light"], "bold"), align: oneOf(o.align, ["left", "center", "right"], "center"),
      };
    }
    if (type === "text") return { text: String(o.text ?? "{greeting}").slice(0, 240), align: oneOf(o.align, ["left", "center", "right"], "center"), weight: oneOf(o.weight, ["bold", "light"], "bold") };
    if (type === "weather") return { detail: oneOf(o.detail, ["range", "feels", "none"], "range") };
    if (type === "forecast") return { by: oneOf(o.by, ["day", "hour"], "day"), days: clamp(o.days, 3, 6, 5) };
    if (type === "alerts") return { kinds: some(o.kinds, ALERT_KINDS.map((k) => k[0]), ALERT_KINDS.map((k) => k[0])), hideEmpty: !!o.hideEmpty };
    if (type === "notifications") return { hideEmpty: !!o.hideEmpty };
    if (type === "sensors") return { ids: (Array.isArray(o.ids) ? o.ids : pickSensors()).map(Number).filter(Number.isFinite).slice(0, 12) };
    if (type === "thermostat") return { id: o.id === undefined ? Number(M.thermostats[0]?.i ?? 0) || null : o.id == null ? null : Number(o.id) };
    if (type === "house") return { facts: some(o.facts, HOUSE_FACTS.map((f) => f[0]), ["lights", "mode", "security"]) };
    if (type === "calendar") return { view: oneOf(o.view, M.calendarKit.VIEWS.map((v) => v[0]), "week"), cals: (Array.isArray(o.cals) ? o.cals : []).map(String).slice(0, 8) };
    if (type === "photo") return { album: fromAlbum(o.album, albums), every: oneOf(Number(o.every), PHOTO_SECONDS, 0), fit: oneOf(o.fit, ["fill", "whole"], "fill"), motion: !!o.motion };
    return {};
  }

  // null means always.
  function normalizeWhen(w) {
    if (!w || typeof w !== "object") return null;
    const out = {
      time: oneOf(w.time, ["any", "day", "night", "hours"], "any"),
      from: clock24(w.from, "22:00"), to: clock24(w.to, "07:00"),
      modes: (Array.isArray(w.modes) ? w.modes : []).map(String).slice(0, 20),
      event: oneOf(w.event, ["any", "alerts", "calm", "lights", "dark", "music", "sensor"], "any"),
      sensor: Number(w.sensor) || null, active: w.active !== false,
    };
    return out.time === "any" && !out.modes.length && out.event === "any" ? null : out;
  }

  function defaultConfig() {
    const upright = window.innerHeight > window.innerWidth;
    const widgets = upright
      ? [{ type: "clock", x: 2, y: 1, w: 20, h: 5 }, { type: "alerts", x: 2, y: 7, w: 20, h: 4 }]
      : [{ type: "clock", x: 1, y: 3, w: 13, h: 7 }, { type: "alerts", x: 15, y: 3, w: 8, h: 7 }];
    if (pickSensors().length) widgets.push(upright ? { type: "sensors", x: 2, y: 12, w: 20, h: 3 } : { type: "sensors", x: 1, y: 11, w: 22, h: 4 });
    return normalize({ screens: [{ name: "Main", widgets }] });
  }

  // Widget ids are only for this page, so they are not saved. Neither are settings that change nothing.
  const forHub = (c) => ({
    ...c,
    screens: c.screens.map((s) => ({
      ...s,
      widgets: s.widgets.map(({ id, look, color, when, ...w }) => ({
        ...w, look, ...(color === "text" ? {} : { color }), ...(when ? { when } : {}),
      })),
    })),
  });

  // ---------- when things show ----------
  // ctx is empty on the real screensaver. The designer's preview puts a time, a mode or
  // "music is playing" in it to show what would happen then.
  const nowMs = (ctx) => ctx.ms ?? Date.now();
  const modeNow = (ctx) => ctx.mode ?? M.currentHubMode;

  // Minutes since midnight, on the hub's clock.
  function wallMinutes(ms) {
    const bag = hubWallBag(ms, hubClockZone(), false);
    if (bag) return Number(bag.hour24) * 60 + Number(bag.minute);
    const d = new Date(ms);
    return d.getHours() * 60 + d.getMinutes();
  }
  const minutesOf = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

  // Worked out here, so conditions need neither the internet nor the hub. Good to a minute or two.
  function sunAt(ms) {
    if (place.lat == null || place.lon == null) {
      const m = wallMinutes(ms);
      const start = ms - m * 60000;
      return { rise: start + 7 * 3600000, set: start + 19 * 3600000, up: m >= 420 && m < 1140, height: 60 * Math.sin(((m - 420) / 720) * Math.PI) };
    }
    const rad = Math.PI / 180;
    const lat = Number(place.lat) * rad;
    const j = ms / 86400000 + 2440587.5;
    const n = Math.round(j - 2451545.0009 + place.lon / 360);
    const noonish = 2451545.0009 - place.lon / 360 + n;
    const m = ((357.5291 + 0.98560028 * (noonish - 2451545)) % 360) * rad;
    const l = m + (1.9148 * Math.sin(m) + 0.02 * Math.sin(2 * m) + 0.0003 * Math.sin(3 * m) + 282.9372) * rad;
    const noon = noonish + 0.0053 * Math.sin(m) - 0.0069 * Math.sin(2 * l);
    const tilt = Math.asin(Math.sin(l) * Math.sin(23.44 * rad));
    const height = Math.asin(Math.sin(lat) * Math.sin(tilt) + Math.cos(lat) * Math.cos(tilt) * Math.cos((j - noon) * 2 * Math.PI)) / rad;
    const cos = (Math.sin(-0.833 * rad) - Math.sin(lat) * Math.sin(tilt)) / (Math.cos(lat) * Math.cos(tilt));
    const up = height > -0.833;
    if (Math.abs(cos) > 1) return { rise: null, set: null, up, height }; // no sunrise that far north or south today
    const half = Math.acos(cos) / (2 * Math.PI);
    const at = (x) => (x - 2440587.5) * 86400000;
    return { rise: at(noon - half), set: at(noon + half), up, height };
  }

  const sensorOn = (id) => sensors().some((s) => Number(s.i) === id && sensorDisplay(s).alert);
  const HAPPENING = {
    alerts: (ctx) => ctx.alerts ?? M.attention().length > 0,
    calm: (ctx) => !HAPPENING.alerts(ctx),
    lights: (ctx) => ctx.lights ?? M.devices.some((d) => M.effectiveSwitch(d)),
    dark: (ctx) => !HAPPENING.lights(ctx),
    music: (ctx) => ctx.music ?? M.music.some((m) => M.isMusicPlaying(M.effectiveMusicStatus(m))),
  };

  function fits(when, ctx) {
    if (!when) return true;
    if (when.time === "day" || when.time === "night") {
      if (sunAt(nowMs(ctx)).up !== (when.time === "day")) return false;
    } else if (when.time === "hours") {
      const m = wallMinutes(nowMs(ctx));
      const from = minutesOf(when.from);
      const to = minutesOf(when.to);
      // The same time twice means the whole day.
      if (from !== to && (from < to ? m < from || m >= to : m < from && m >= to)) return false;
    }
    if (when.modes.length && !when.modes.includes(modeNow(ctx))) return false;
    if (when.event === "sensor") return when.sensor == null || sensorOn(when.sensor) === when.active;
    return when.event === "any" || HAPPENING[when.event](ctx);
  }

  function skipped() {
    try { return new Set(JSON.parse(localStorage.getItem(SKIP_KEY) || "[]")); } catch { return new Set(); }
  }

  // A tablet that leaves out every screen has no screensaver.
  function wanted() {
    const skip = skipped();
    return config.on && config.screens.some((s) => !skip.has(s.id));
  }

  // Screens with a condition that fits go before the ones without conditions.
  function fittingScreens(c, ctx, skip = skipped()) {
    const here = c.screens.filter((s) => !skip.has(s.id));
    const pool = here.length ? here : c.screens;
    const match = pool.filter((s) => fits(s.when, ctx));
    const special = match.filter((s) => normalizeWhen(s.when));
    const list = special.length ? special : match.length ? match : [pool[0]];
    return c.turn ? list : list.slice(0, 1);
  }

  function currentScreen(c, ctx, skip) {
    const list = fittingScreens(c, ctx, skip);
    return list[c.turn ? Math.floor(Date.now() / (c.turn * 1000)) % list.length : 0];
  }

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

  // ctx.sample: a ready-made screen nobody added yet, so it must not send the hub's location.
  function weatherNow(ctx) {
    const key = [place.lat, place.lon, place.scale, "h"].join();
    if (weather?.key !== key) {
      weather = null;
      try {
        const saved = JSON.parse(localStorage.getItem("mdt_weather") || "null");
        if (saved?.key === key) weather = saved;
      } catch {}
    }
    if ((!weather || Date.now() - weather.at > WEATHER_KEEP_MS) && Date.now() > weatherRetryAt && !ctx.sample) void loadWeather(key);
    // Hours-old weather is worse than none.
    return weather && Date.now() - weather.at < 6 * WEATHER_KEEP_MS ? weather.data : null;
  }

  async function loadWeather(key) {
    if (weatherBusy || place.lat == null) return;
    weatherBusy = true;
    weatherRetryAt = Date.now() + 5 * 60 * 1000;
    try {
      const url = "https://api.open-meteo.com/v1/forecast?latitude=" + place.lat + "&longitude=" + place.lon
        + "&current=temperature_2m,apparent_temperature,weather_code,is_day&hourly=temperature_2m,weather_code,is_day&forecast_hours=24"
        + "&daily=weather_code,temperature_2m_max,temperature_2m_min&timeformat=unixtime"
        + "&forecast_days=6&timezone=auto&temperature_unit=" + (place.scale === "C" ? "celsius" : "fahrenheit");
      const r = await fetch(url, { referrerPolicy: "no-referrer", credentials: "omit" });
      const d = await r.json();
      if (r.ok && d?.current && d?.daily) {
        weather = { at: Date.now(), key, data: { now: d.current, daily: d.daily, hourly: d.hourly || null } };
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
  const albumPhotos = new Map(); // album link -> { at, list, busy: the request under way }

  function loadAlbum(url, fresh) {
    const a = albumPhotos.get(url) || { at: 0, list: [], busy: null };
    albumPhotos.set(url, a);
    a.busy ??= M.getJson("saver/photos?url=" + encodeURIComponent(url) + (fresh ? "&fresh=1" : ""), 0, 40000).then((d) => {
      a.list = Array.isArray(d?.photos) ? d.photos : [];
      a.at = Date.now();
    }, () => {
      a.at = Date.now() - PHOTOS_KEEP_MS + 10 * 60 * 1000; // the next try is in ten minutes
    }).finally(() => { a.busy = null; });
    return a.busy;
  }

  // from: an album's id, "links" for single pictures, or "" for everything.
  function photoList(c, from) {
    const out = from === "" || from === "links" ? [...c.photos.links] : [];
    for (const album of c.photos.albums) {
      if ((from !== "" && from !== album.id) || !ALBUM_LINK.test(album.url)) continue;
      const a = albumPhotos.get(album.url);
      if (!a || Date.now() - a.at > PHOTOS_KEEP_MS) void loadAlbum(album.url, false);
      if (a) out.push(...a.list);
    }
    return out;
  }

  function photoFrame(c, o) {
    const root = el("div", "saver-photo" + (o.fit === "whole" ? " is-whole" : ""));
    const note = el("div", "saver-photo-note");
    root.appendChild(note);
    const every = o.every || c.photos.every;
    let order = [];
    let sig = "";
    let at = o.startAt || 0;
    let front = null;
    let nextAt = 0;
    let loading = false;

    function next() {
      const list = photoList(c, o.album);
      const s = list.length + "|" + list[0] + "|" + list[list.length - 1];
      if (s !== sig) {
        sig = s;
        order = list.slice();
        // Small previews always show the same photo.
        for (let i = o.thumb ? 0 : order.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [order[i], order[j]] = [order[j], order[i]];
        }
      }
      note.hidden = list.length > 0;
      note.textContent = c.photos.albums.some((a) => a.url) ? "No photos from the album yet" : "Add photos under All screens";
      if (!order.length || loading || !root.clientWidth || (front && order.length === 1)) return;
      loading = true;
      let src = order[at++ % order.length];
      // Google sizes the picture for us, so a tablet never downloads the original.
      if (src.startsWith("https://lh3.googleusercontent.com/")) {
        const px = o.thumb ? 0.25 : Math.min(2, window.devicePixelRatio || 1);
        src += "=w" + Math.round(root.clientWidth * px) + "-h" + Math.round(root.clientHeight * px) + (o.fit === "whole" ? "" : "-c");
      }
      const img = el("img", o.motion && !o.thumb ? "is-drifting" : "");
      img.alt = "";
      img.decoding = "async";
      img.referrerPolicy = "no-referrer";
      img.style.setProperty("--drift", every + 3 + "s");
      img.onload = () => {
        loading = false;
        if (!root.isConnected) return;
        root.appendChild(img);
        void img.offsetWidth;
        img.classList.add("is-on");
        const old = front;
        front = img;
        nextAt = Date.now() + every * 1000;
        if (old) {
          old.classList.remove("is-on");
          setTimeout(() => old.remove(), 1300);
        }
      };
      img.onerror = () => { loading = false; nextAt = Date.now() + 5000; };
      img.src = src;
    }
    return { el: root, tick() { if (Date.now() >= nextAt && !(o.thumb && front)) next(); } };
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

  const TEXT_PARTS = [
    ["greeting", "Greeting", (ctx) => {
      const h = Math.floor(wallMinutes(nowMs(ctx)) / 60);
      return h >= 5 && h < 12 ? "Good morning" : h >= 12 && h < 18 ? "Good afternoon" : h >= 18 && h < 22 ? "Good evening" : "Good night";
    }],
    ["day", "Day", (ctx) => new Date(nowMs(ctx)).toLocaleDateString([], { weekday: "long", timeZone: hubClockZone() || undefined })],
    ["date", "Date", (ctx) => new Date(nowMs(ctx)).toLocaleDateString([], { month: "long", day: "numeric", timeZone: hubClockZone() || undefined })],
    ["mode", "Hub mode", (ctx) => modeNow(ctx) || ""],
    ["outside", "Outside temperature", (ctx) => degrees(weatherNow(ctx)?.now.temperature_2m)],
    ["lights", "Lights on", () => lightsText(M.devices.filter((d) => M.effectiveSwitch(d)).length)],
  ];
  const fillText = (text, ctx) => text.replace(/\{(\w+)\}/g, (all, key) => {
    const p = TEXT_PARTS.find((x) => x[0] === key);
    return p ? p[2](ctx) : all;
  });
  const lightsText = (n) => (n ? n + (n === 1 ? " light on" : " lights on") : "All lights off");

  let ruler = null;
  function textSize(o) {
    ruler ??= document.createElement("canvas").getContext("2d");
    ruler.font = (o.weight === "light" ? "300" : "700") + " 24px " + getComputedStyle(document.documentElement).getPropertyValue("--font-sans");
    // Room for the longest greeting, so the size does not jump when the words change.
    const lines = (o.text || " ").replaceAll("{greeting}", "Good afternoon").replaceAll("{day}", "Wednesday").replaceAll("{date}", "September 30")
      .replaceAll("{outside}", "100°").replaceAll("{lights}", "10 lights on").replaceAll("{mode}", M.currentHubMode || "Evening").split("\n");
    return [Math.max(60, ...lines.map((l) => ruler.measureText(l).width)) * 1.04 + 24, lines.length * 31 + 16];
  }

  // A calendar shows more in a bigger box. scale: how large the board is drawn, 1 on the real screen.
  function calendarSize(bw, bh, scale) {
    const zoom = scale * Math.max(1, Math.min(bw / scale / 640, bh / scale / 430));
    return [bw / zoom, bh / zoom];
  }

  const empty = (text) => el("div", "saver-card saver-empty", text);
  const hourText = (ms, minutes) => new Date(ms).toLocaleTimeString([], {
    hour: "numeric", ...(minutes ? { minute: "2-digit" } : {}), timeZone: hubClockZone() || undefined, ...(browserHour24() ? { hourCycle: "h23", minute: "2-digit" } : { hour12: true }),
  });
  const SVG_NS = "http://www.w3.org/2000/svg";

  function analogFace() {
    const s = document.createElementNS(SVG_NS, "svg");
    s.setAttribute("viewBox", "0 0 100 100");
    s.setAttribute("class", "saver-face");
    let ticks = "";
    for (let i = 0; i < 12; i++) ticks += '<path d="M50 5v' + (i % 3 ? 4 : 8) + '" transform="rotate(' + i * 30 + ' 50 50)"' + (i % 3 ? ' class="is-minor"' : "") + "/>";
    s.innerHTML = ticks + '<path class="saver-hand" stroke-width="4" d="M50 54V27"/><path class="saver-hand" stroke-width="2.6" d="M50 55V13"/>'
      + '<path class="saver-hand is-second" stroke-width="1.1" d="M50 58V11"/><circle cx="50" cy="50" r="2.6"/>';
    return s;
  }

  const DRAW = {
    clock(w, ctx) {
      const card = el("div", "fav-time-card saver-align-" + w.opts.align + (w.opts.weight === "light" ? " is-light" : ""));
      const body = el("div", "fav-time-body");
      const analog = w.opts.face === "analog";
      const face = analog ? analogFace() : el("div", "fav-time-clock");
      body.append(face, el("div", "fav-time-date"));
      card.appendChild(body);
      const hands = analog ? face.querySelectorAll(".saver-hand") : [];
      if (analog && w.opts.style !== "time_seconds") hands[2].remove();
      return { el: card, tick() {
        const ms = nowMs(ctx);
        M.paintTimeCardElements(card, w.opts.style, new Date(ms));
        if (!analog) return;
        const m = wallMinutes(ms);
        const sec = Math.floor(ms / 1000) % 60;
        [m / 2, m * 6 + sec / 10, sec * 6].forEach((deg, i) => hands[i]?.setAttribute("transform", "rotate(" + (deg % 360) + " 50 50)"));
      } };
    },
    text(w, ctx) {
      const card = el("div", "saver-card saver-text saver-align-" + w.opts.align + (w.opts.weight === "light" ? " is-light" : ""));
      return { el: card, update() {
        const now = fillText(w.opts.text, ctx) || " ";
        if (card.textContent !== now) card.textContent = now;
      } };
    },
    weather(w, ctx) {
      const card = el("div", "saver-card saver-weather");
      return { el: card, update() {
        const d = weatherNow(ctx);
        if (!d) { card.replaceChildren(el("div", "saver-note", place.lat == null ? "Set the hub's location in Hubitat to see the weather" : ctx.sample ? "Weather" : "Getting the weather…")); return; }
        const [label, icon] = weatherLook(d.now.weather_code, d.now.is_day);
        const i = el("span", "saver-wx-icon");
        i.innerHTML = icon;
        const info = el("div", "saver-wx-info");
        info.append(el("div", "saver-wx-temp", degrees(d.now.temperature_2m)), el("div", "saver-wx-label", label));
        if (w.opts.detail === "range") info.append(el("div", "saver-wx-range", "High " + degrees(d.daily.temperature_2m_max[0]) + " · Low " + degrees(d.daily.temperature_2m_min[0])));
        if (w.opts.detail === "feels") info.append(el("div", "saver-wx-range", "Feels like " + degrees(d.now.apparent_temperature)));
        card.replaceChildren(i, info);
      } };
    },
    forecast(w, ctx) {
      const card = el("div", "saver-card saver-forecast");
      const cell = (name, icon, ...range) => {
        const c = el("div", "saver-day");
        const i = el("span", "saver-day-icon");
        i.innerHTML = icon;
        const r = el("div", "saver-day-range");
        r.append(...range);
        c.append(el("div", "saver-day-name", name), i, r);
        return c;
      };
      return { el: card, update() {
        const d = weatherNow(ctx);
        if (!d) { card.replaceChildren(el("div", "saver-note", place.lat == null ? "Set the hub's location in Hubitat to see the forecast" : ctx.sample ? "Forecast" : "Getting the forecast…")); return; }
        if (w.opts.by === "hour" && d.hourly) {
          // Every second hour, from the next one on.
          const first = Math.max(0, d.hourly.time.findIndex((t) => t * 1000 > Date.now()));
          card.replaceChildren(...Array.from({ length: w.opts.days }, (_, k) => first + k * 2).filter((k) => k < d.hourly.time.length)
            .map((k) => cell(hourText(d.hourly.time[k] * 1000), weatherLook(d.hourly.weather_code[k], d.hourly.is_day[k])[1], el("b", "", degrees(d.hourly.temperature_2m[k])))));
          return;
        }
        card.replaceChildren(...d.daily.time.slice(0, w.opts.days).map((day, k) => cell(
          k === 0 ? "Today" : new Date(day * 1000 + 12 * 3600000).toLocaleDateString([], { weekday: "short", timeZone: hubClockZone() || undefined }),
          weatherLook(d.daily.weather_code[k], true)[1],
          el("b", "", degrees(d.daily.temperature_2m_max[k])), el("span", "", degrees(d.daily.temperature_2m_min[k])),
        )));
      } };
    },
    sun(w, ctx) {
      const card = el("div", "saver-card saver-sun");
      return { el: card, update() {
        const ms = nowMs(ctx);
        const s = sunAt(ms);
        if (s.rise == null) { card.replaceChildren(el("div", "saver-note", s.up ? "The sun is up all day" : "The sun is down all day")); return; }
        const f = Math.min(1, Math.max(0, (ms - s.rise) / (s.set - s.rise)));
        const arc = el("div", "saver-sun-arc");
        const x = 100 - 84 * Math.cos(f * Math.PI);
        const y = 78 - 66 * Math.sin(f * Math.PI);
        arc.innerHTML = '<svg viewBox="0 0 200 88" aria-hidden="true"><path class="is-path" d="M16 78A84 66 0 0 1 184 78"/><path class="is-ground" d="M4 78h192"/>'
          + (s.up ? '<g transform="translate(' + (x - 14) + " " + (y - 14) + ') scale(1.17)">' + WX.sun.replace(/<\/?svg[^>]*>/g, "") + "</g>" : "") + "</svg>";
        const times = el("div", "saver-sun-times");
        times.append(el("span", "", "↑ " + hourText(s.rise, true)), el("span", "", "↓ " + hourText(s.set, true)));
        card.replaceChildren(arc, times);
      } };
    },
    calendar(w, ctx, { screen, kind }) {
      const live = kind === "live";
      const card = el("div", "saver-card saver-calendar");
      const calendar = M.calendarKit.makeCalendar({
        key: live ? screen.id + "." + screen.widgets.filter((x) => x.type === "calendar").indexOf(w) : null,
        view: w.opts.view, cals: w.opts.cals, now: () => nowMs(ctx),
        onTouch: live ? () => { holdUntil = Date.now() + HOLD_SCREEN_MS; } : null,
      });
      card.appendChild(calendar.el);
      return { el: card, idle: () => !M.calendarCount, update: calendar.update, place: (bw, bh, size) => calendar.place(size[0] - 24, size[1] - 20) };
    },
    alerts(w, ctx) {
      const card = el("div", "saver-card saver-list");
      let sig = null;
      const list = () => {
        if (ctx.alerts === false) return [];
        const items = M.attention().filter((a) => a.urgent || a.lost || w.opts.kinds.includes(a.kind));
        return items.length || !ctx.alerts ? items : [{ text: "Back Door is open", meta: "Example", svg: SENSOR_TYPE_META.contact.svg }];
      };
      return { el: card, idle: () => w.opts.hideEmpty && !list().length, update() {
        const items = list();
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
    house(w, ctx) {
      const card = el("div", "saver-card saver-house");
      const fact = (icon, text) => {
        const f = el("span", "saver-fact");
        const i = el("span", "saver-fact-icon");
        i.innerHTML = icon;
        f.append(i, el("span", "", text));
        return f;
      };
      const FACTS = {
        lights: () => M.devices.length && fact(LIGHTS_SVG, lightsText(M.devices.filter((d) => M.effectiveSwitch(d)).length)),
        mode: () => modeNow(ctx) && M.viewHasContent("hub-mode") && fact(hubModeMeta(modeNow(ctx)).svg, modeNow(ctx)),
        security: () => M.hsmEnabled && fact(SECURITY_SVG, hsmStatusLabel(M.hsmStatus)),
        locks: () => {
          const open = M.locks.filter((l) => !M.effectiveLock(l)).length;
          return M.locks.length && fact(open ? LOCK_OPEN_SVG : LOCK_CLOSED_SVG, open ? open + " unlocked" : "All locked");
        },
        doors: () => {
          const contacts = sensors().filter((s) => s.t === "contact");
          const open = contacts.filter((s) => sensorDisplay(s).alert).length + M.garageDoors.filter((g) => M.garageIsOpen(g)).length;
          return contacts.length + M.garageDoors.length && fact(SENSOR_TYPE_META.contact.svg, open ? open + " open" : "All closed");
        },
      };
      return { el: card, update() { card.replaceChildren(...w.opts.facts.map((k) => FACTS[k]()).filter(Boolean)); } };
    },
    music(w, ctx) {
      const box = el("div", "saver-one");
      let playing;
      const player = () => M.music.find((m) => M.isMusicPlaying(M.effectiveMusicStatus(m)));
      // Nothing playing leaves the space empty, except while designing.
      return { el: box, idle: () => !ctx.music && !player(), update() {
        const p = player();
        if (p && playing === p.i) { M.updateFavoriteMusicRow(p); return; }
        playing = p ? p.i : null;
        box.replaceChildren(p ? M.makeMusicRow(p, "saver") : empty("Nothing is playing"));
      } };
    },
    notifications(w) {
      const card = M.makeNotificationsFavoriteCard({ id: "saver" });
      let sig = "";
      return { el: card, idle: () => w.opts.hideEmpty && !M.hubTileNotifications.length, update() {
        const now = M.hubTileNotifications.map((n) => n.id).join();
        if (now === sig) return;
        sig = now;
        M.paintNotificationTileCard(card);
      } };
    },
  };

  // Sky colors by how high the sun is, in degrees: [height, top, horizon].
  const SKY = [
    [-16, [6, 9, 22], [18, 24, 52]], [-7, [16, 25, 62], [74, 58, 104]], [-1, [32, 56, 110], [214, 122, 88]],
    [6, [46, 96, 158], [206, 160, 122]], [20, [38, 104, 178], [122, 172, 208]],
  ];
  function skyColors(ms) {
    const h = sunAt(ms).height;
    let i = SKY.findIndex((s) => s[0] > h);
    if (i === 0) i = 1;
    if (i < 0) i = SKY.length - 1;
    const [a, b] = [SKY[i - 1], SKY[i]];
    const f = Math.min(1, Math.max(0, (h - a[0]) / (b[0] - a[0])));
    const mix = (k) => "rgb(" + a[k].map((v, n) => Math.round(v + (b[k][n] - v) * f)).join() + ")";
    return "linear-gradient(180deg, " + mix(1) + ", " + mix(2) + ")";
  }

  // A board shows one screen of a design. kind: "live", "edit" (everything visible),
  // "try" (live, but for the time and events in ctx) or "thumb" (small and still).
  const boards = new Set();
  let holdUntil = 0; // someone is using the calendar on this screen, so the next one waits

  function makeBoard(c, screen, kind, ctx = {}) {
    const root = el("div", "saver-board" + (kind === "live" || kind === "try" ? " is-live" : ""));
    const live = kind === "live" || kind === "try";
    root.dataset.bg = screen.bg;
    root.toggleAttribute("data-dark", screen.bg !== "dashboard");
    root.toggleAttribute("data-scenic", screen.bg === "photos" || screen.bg === "sky");
    const parts = [];
    const thumb = kind === "thumb";
    let bg = null;
    if (screen.bg === "photos") {
      bg = photoFrame(c, { album: screen.album, motion: screen.motion, thumb });
      bg.el.classList.add("saver-bg");
      root.append(bg.el, el("div", "saver-shade"));
    }
    const stage = el("div", "saver-stage");
    root.appendChild(stage);
    if (screen.bright < 100) {
      const dim = el("div", "saver-dim");
      dim.style.opacity = String(1 - screen.bright / 100);
      root.appendChild(dim);
    }
    for (const w of screen.widgets) {
      const box = el("div", "saver-widget saver-widget--" + w.type + " saver-look-" + w.look + " saver-color-" + w.color);
      box.dataset.id = w.id;
      const part = w.type === "photo" ? photoFrame(c, { ...w.opts, startAt: parts.length * 7 + 7, thumb }) : DRAW[w.type](w, ctx, { screen, kind });
      const fit = el("div", "saver-fit");
      fit.appendChild(part.el);
      box.appendChild(fit);
      stage.appendChild(box);
      parts.push({ w, box, fit, part });
    }
    let minute = -1;
    const board = {
      el: root, stage, parts, screen,
      place() {
        for (const { w, box, fit, part } of parts) {
          box.style.left = (w.x / COLS) * 100 + "%";
          box.style.top = (w.y / ROWS) * 100 + "%";
          box.style.width = (w.w / COLS) * 100 + "%";
          box.style.height = (w.h / ROWS) * 100 + "%";
          if (!WIDGETS[w.type].size || !stage.clientWidth) continue;
          const bw = (w.w / COLS) * stage.clientWidth - 12;
          const bh = (w.h / ROWS) * stage.clientHeight - 12;
          const size = WIDGETS[w.type].size(w.opts, bw, bh, stage.clientWidth / window.innerWidth);
          fit.style.zoom = String(Math.max(0.2, Math.min(bw / size[0], bh / size[1])));
          part.place?.(bw, bh, size);
        }
      },
      update() {
        for (const { w, box, part } of parts) {
          part.update?.();
          if (live) box.classList.toggle("is-away", !fits(w.when, ctx) || !!part.idle?.());
        }
      },
      tick() {
        for (const { part } of parts) part.tick?.();
        bg?.tick();
        const m = Math.floor(nowMs(ctx) / 60000);
        if (screen.bg === "sky" && m !== minute) root.style.background = skyColors(nowMs(ctx));
        minute = m;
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

  // Shows the board of the screen that fits now in host, and fades when that changes.
  function screenPlayer(host, c, kind, ctx, skip = skipped) {
    let board = null;
    const player = {
      get board() { return board; },
      choose() {
        const screen = currentScreen(c, ctx, skip());
        if (board?.screen === screen || (board && kind === "live" && Date.now() < holdUntil)) return;
        const old = board;
        board = makeBoard(c, screen, kind, ctx);
        board.el.classList.add("saver-layer");
        host.prepend(board.el);
        board.shown = true;
        board.place();
        board.update();
        board.tick();
        if (!old) return;
        // The new one waits underneath while the old one fades away.
        host.append(old.el);
        boards.delete(old);
        void old.el.offsetWidth;
        old.el.classList.add("is-gone");
        setTimeout(() => old.el.remove(), 1300);
      },
      update() { player.choose(); board.update(); },
      stop() { boards.delete(board); },
    };
    player.choose();
    return player;
  }

  // ---------- on screen ----------
  let saver = null; // { el, player, urgent, minute }
  let lastTouch = Date.now();

  function blocked() {
    return !APP.classList.contains("is-ready") || document.hidden || saverKit.editing?.() || APP.classList.contains("reorder-mode") || M.isRenameMode()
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
    const layers = el("div", "saver-layers");
    const urgent = el("div", "saver-urgent");
    root.append(layers, urgent);
    M.appendPopup(root);
    saver = { el: root, player: screenPlayer(layers, config, "live", {}), urgent };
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
    const { el: root, player } = saver;
    saver = null;
    holdUntil = 0;
    layout.saver = false;
    document.documentElement.classList.remove("saver-on");
    // It keeps catching touches while it fades, so the second tap of a double tap does not
    // switch something underneath.
    root.classList.replace("is-on", "is-leaving");
    player.stop();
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
    saver.player.board.tick();
    const minute = Math.floor(Date.now() / 60000);
    // Move everything a little each minute so nothing stays burned into the screen.
    const a = minute * 2.4;
    saver.player.board.stage.style.transform = "translate(" + Math.round(Math.cos(a) * 6) + "px," + Math.round(Math.sin(a) * 6) + "px)";
  }

  // ---------- wiring ----------
  let received = null;
  function housePlace() { return place; }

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
    if (saverKit.editing?.()) { saverKit.tickEditor(); return; }
    if (saver) { tickSaver(); return; }
    if (config && Date.now() - lastTouch > config.after * 60000 && wanted() && !blocked()) showSaver();
  }, 1000);
  setInterval(() => {
    if (document.hidden) return;
    if (saverKit.editing?.()) saverKit.updateEditor();
    if (saver) { saver.player.update(); paintUrgent(); }
  }, 2000);
  window.addEventListener("resize", () => {
    if (saverKit.editing?.()) saverKit.sizeEditor();
    if (saver) saver.player.board.place();
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) lastTouch = Date.now(); });
  byId("menu-saver-now").addEventListener("click", () => { M.closeTopbarOverflowMenu(); showSaver(); });

  // What the designer needs from here. It adds editing, tickEditor, updateEditor and sizeEditor.
  const saverKit = {
    COLS, ROWS, MAX_WIDGETS, MAX_SCREENS, MAX_ALBUMS, IDLE_CHOICES, PHOTO_SECONDS, TURN_SECONDS, SKIP_KEY, ALBUM_LINK,
    WIDGETS, ALERT_KINDS, HOUSE_FACTS, TEXT_PARTS,
    el, clamp, sensors, normalize, normalizeScreen, normalizeWhen, forHub, newKey, skipped, fittingScreens, wallMinutes, hourText, sunAt,
    makeBoard, dropBoard: (b) => boards.delete(b), screenPlayer, loadAlbum, albumPhotos,
    config: () => config,
    saved(body) { config = normalize(body); configSig = JSON.stringify(body); },
    touch() { lastTouch = Date.now(); },
  };
  Object.assign(M, { applySaverConfig, saverKit, housePlace });
})();
