// The announcement card in Favorites: hold to record, then play the recording on the checked speakers.
// It is a file of its own that is read when the card is first shown. The MP3 encoder is another
// (vendor/lamejs), read at the first press of the button.
(() => {
  "use strict";
  const M = globalThis.__MLD;
  const MAX = 60; // seconds
  const LOCK_AT = 76, CANCEL_AT = 84; // how far the finger goes, in pixels
  const KEY = "mdt_announce";
  const PIECE = 72000; // letters of base64 in one message; Hubitat's cloud stops at 128 KB
  const LOCAL_AGAIN_MS = 10 * 60 * 1000;

  const check = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const dash = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12" stroke="currentColor" stroke-width="3.6" stroke-linecap="round"/></svg>';
  const mic = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8.6" y="2.6" width="6.8" height="11.6" rx="3.4" fill="currentColor"/><path d="M5.4 11.2a6.6 6.6 0 0 0 13.2 0M12 17.8v3.4M8.8 21.2h6.4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>';
  const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const pause = icon('<rect x="6.5" y="5" width="4" height="14" rx="1.4" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1.4" fill="currentColor"/>');
  const playIcon = icon('<path d="M8 5.2v13.6L19 12z" fill="currentColor"/>');
  const trash = icon('<path d="M5 7h14M10 7V4.8h4V7M7 7l.9 12.2h8.2L17 7M10.4 10.6v5M13.6 10.6v5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>');
  const sendIcon = icon('<path d="M4 4.6 21 12 4 19.4l2.2-6.2L14 12l-7.8-1.2z" fill="currentColor"/>');
  const lock = icon('<rect x="5.5" y="10.6" width="13" height="9.4" rx="2.4" fill="currentColor"/><path d="M8.4 10.4V7.6a3.6 3.6 0 0 1 7.2 0v2.8" fill="none" stroke="currentColor" stroke-width="2"/>');
  const up = icon('<path d="M6 15l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>');

  // ---------- recording ----------
  // Runs in the audio thread: hands over what the microphone hears.
  function tapCode() {
    registerProcessor("mdt-tap", class extends AudioWorkletProcessor {
      constructor() { super(); this.buf = new Float32Array(2048); this.n = 0; }
      process(inputs) {
        const from = inputs[0][0];
        if (!from) return true;
        this.buf.set(from, this.n);
        this.n += from.length;
        if (this.n + from.length > this.buf.length) { this.port.postMessage(this.buf.slice(0, this.n)); this.n = 0; }
        return true;
      }
    });
  }

  // Runs in a worker, while the person still talks, so that sending does not wait for it and the page stays smooth.
  function encoderCode() {
    const OUT = 16000;
    let enc, step, reach, kept, at, out;
    const encode = (pcm) => { const mp3 = enc.encodeBuffer(pcm); if (mp3.length) out.push(new Uint8Array(mp3)); };
    const silence = (secs) => { if (secs) encode(new Int16Array(Math.round(secs * OUT))); };
    // From the microphone's rate to 16 kHz, with a low-pass so that high sounds do not fold back.
    function resample(input) {
      const all = new Float32Array(kept.length + input.length);
      all.set(kept); all.set(input, kept.length);
      const made = new Int16Array(Math.max(0, Math.ceil((all.length - reach - at) / step)));
      let n = 0;
      for (; at + reach < all.length && n < made.length; at += step) {
        let sum = 0, weight = 0;
        for (let i = Math.max(0, Math.ceil(at - reach)); i <= at + reach; i++) {
          const x = (i - at) / step * 0.94, p = Math.PI * x;
          const w = (x ? Math.sin(p) / p : 1) * (0.5 + 0.5 * Math.cos(Math.PI * (i - at) / reach));
          sum += all[i] * w; weight += w;
        }
        made[n++] = Math.max(-1, Math.min(1, sum / weight)) * 32767;
      }
      const drop = Math.max(0, Math.floor(at - reach));
      kept = all.slice(drop); at -= drop;
      if (n) encode(made.subarray(0, n));
    }
    onmessage = ({ data: m }) => {
      if (m.rate) {
        enc = new lamejs.Mp3Encoder(1, OUT, 32);
        step = m.rate / OUT; reach = 8 * step; kept = new Float32Array(0); at = 0; out = [];
        silence(m.lead);
      } else if (m.pcm) resample(m.pcm);
      else if (m.end) {
        resample(new Float32Array(Math.ceil(reach) + 1));
        silence(0.4); // some speakers drop the last moment
        const mp3 = enc.flush();
        if (mp3.length) out.push(new Uint8Array(mp3));
        const all = new Uint8Array(out.reduce((n, p) => n + p.length, 0));
        let n = 0;
        for (const p of out) { all.set(p, n); n += p.length; }
        postMessage(all, [all.buffer]);
      }
    };
  }

  const blobUrl = (...parts) => URL.createObjectURL(new Blob(parts, { type: "text/javascript" }));
  const codeOf = (fn) => `(${fn})();`;
  let encoderUrl = null;

  function encoder() {
    const version = (document.querySelector('meta[name="mdt-announce"]')?.content || "").match(/[?&](v=[^&]+)/)?.[1] || "";
    encoderUrl ??= Promise.all([1, 2].map(async (n) => {
      const r = await M.fetchWithTimeout(M.withToken(`app-mp3-${n}.js?${version}`), {}, 60000);
      if (!r.ok) throw new Error("the recorder did not load");
      return r.text();
    })).then((parts) => blobUrl(...parts, "\n", codeOf(encoderCode))).catch((e) => { encoderUrl = null; throw e; });
    return encoderUrl;
  }

  // One recording. onSound gets the loudness of each bit, 0 to 1.
  class Recording {
    constructor(lead, onSound, onLost) { Object.assign(this, { lead, onSound, onLost, pcm: [], samples: 0, live: false, closed: false }); }
    get secs() { return this.ctx ? this.samples / this.ctx.sampleRate : 0; }
    async open() {
      // Made here, during the press, because Safari only lets sound start from one.
      this.ctx = new (globalThis.AudioContext || globalThis.webkitAudioContext)();
      this.ctx.resume();
      this.encoding = encoder().then((url) => {
        if (this.closed) return null;
        const w = this.worker = new Worker(url);
        w.postMessage({ rate: this.ctx.sampleRate, lead: this.lead });
        for (const pcm of this.pcm) w.postMessage({ pcm });
        return w;
      });
      this.encoding.catch(() => {}); // told when sending
      const tap = blobUrl(codeOf(tapCode));
      const [stream] = await Promise.all([
        navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }),
        this.ctx.audioWorklet.addModule(tap),
      ]).finally(() => URL.revokeObjectURL(tap));
      this.stream = stream;
      if (this.closed) return this.close();
      stream.getAudioTracks()[0].addEventListener("ended", () => { this.lost = true; if (!this.closed) this.onLost(); });
      const node = new AudioWorkletNode(this.ctx, "mdt-tap");
      node.port.onmessage = ({ data }) => this.hear(data);
      this.ctx.createMediaStreamSource(stream).connect(node);
      // Browsers only run what leads to the output. The tap itself puts out silence.
      node.connect(this.ctx.destination);
    }
    hear(pcm) {
      if (!this.live || this.closed) return;
      const room = Math.round(MAX * this.ctx.sampleRate) - this.samples;
      if (pcm.length > room) pcm = pcm.slice(0, room);
      this.pcm.push(pcm);
      this.samples += pcm.length;
      this.worker?.postMessage({ pcm });
      let sum = 0;
      for (const v of pcm) sum += v * v;
      this.onSound(Math.min(1, Math.sqrt(sum / (pcm.length || 1)) * 5));
    }
    // What was recorded so far, here on the tablet.
    listen(onEnd) {
      this.unlisten();
      const buffer = this.ctx.createBuffer(1, Math.max(1, this.samples), this.ctx.sampleRate);
      let n = 0;
      for (const p of this.pcm) { buffer.copyToChannel(p, 0, n); n += p.length; }
      const src = this.playing = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.ctx.destination);
      src.onended = onEnd;
      this.ctx.resume();
      src.start();
    }
    unlisten() { if (this.playing) { this.playing.onended = null; try { this.playing.stop(); } catch {} this.playing = null; } }
    // The microphone is off from here on.
    async finish() {
      this.live = false;
      this.hush();
      const worker = await this.encoding;
      if (!worker) throw new Error("canceled");
      const mp3 = await new Promise((resolve, reject) => {
        worker.onmessage = (e) => resolve(e.data);
        worker.onerror = () => reject(new Error("the recording could not be made"));
        worker.postMessage({ end: true });
      });
      this.close();
      return mp3;
    }
    hush() { this.unlisten(); this.stream?.getTracks().forEach((t) => t.stop()); }
    close() {
      this.closed = true; this.live = false;
      this.hush();
      this.worker?.terminate();
      if (this.ctx && this.ctx.state !== "closed") this.ctx.close().catch(() => {});
    }
  }

  // ---------- to the hub ----------
  let localFailedAt = 0;

  // The address of the hub at home, when this page came through the cloud and the hub is on the same network.
  function localPartUrl() {
    try {
      const u = new URL(M.loadStoredLocalUrl() || M.cfg.localUrl);
      if (!M.isCloudOrigin() || u.protocol !== "http:" || !M.isPrivateLanHostname(u.hostname) || !u.pathname.endsWith("/dashboard")) return "";
      const session = new URL(M.withToken("x"), location.href).searchParams.get("dash_session");
      u.pathname = u.pathname.replace(/dashboard$/, "announce/part");
      if (session) u.searchParams.set("dash_session", session);
      return u.href;
    } catch { return ""; }
  }

  async function localPermission() {
    for (const name of ["local-network", "local-network-access"]) {
      try { return (await navigator.permissions.query({ name })).state; } catch {}
    }
    return "";
  }

  // Straight to the hub first. Browsers that do not allow that refuse at once, and then it goes through the cloud.
  async function upload(mp3, { cloudOnly = false, onAsk } = {}) {
    let text = "";
    for (let i = 0; i < mp3.length; i += 0x8000) text += String.fromCharCode(...mp3.subarray(i, i + 0x8000));
    text = btoa(text);
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
    const of = Math.ceil(text.length / PIECE);
    let local = cloudOnly || Date.now() - localFailedAt < LOCAL_AGAIN_MS ? "" : localPartUrl();
    let wait = 5000;
    if (local) {
      const allowed = await localPermission();
      if (allowed === "denied") local = "";
      else if (allowed === "prompt") { wait = 20000; onAsk(); }
    }
    for (let part = 0; part < of; part++) {
      const body = JSON.stringify({ id, part, of, data: text.slice(part * PIECE, (part + 1) * PIECE) });
      if (local) {
        try {
          const r = await M.fetchWithTimeout(local, { method: "POST", body, cache: "no-store", credentials: "omit", targetAddressSpace: "local" }, wait);
          if (!(await r.json()).ok) throw new Error("not taken");
          wait = 8000;
          continue;
        } catch {
          local = "";
          localFailedAt = Date.now();
        }
      }
      const post = () => M.postJsonSilent("announce/part", JSON.parse(body));
      let r = await post();
      if (!r.ok && !(r.status >= 400 && r.status < 500)) r = await post();
      if (!r.ok) throw new Error(r.error === "Request failed" ? "The hub did not answer" : r.error || "The hub did not answer");
    }
    return { id, local: !!local };
  }

  // ---------- the card ----------
  const clock = (s) => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
  const count = (n) => n + (n === 1 ? " speaker" : " speakers");

  function build(wrap) {
    wrap.innerHTML = `
    <section class="ann" aria-label="Announce">
      <div class="ann-talk"><div class="ann-title"><h3>Announce</h3></div>
        <div class="ann-stage">
          <div class="ann-lock" aria-hidden="true">${lock}${up}</div>
          <button class="ann-mic" type="button" aria-label="Hold to record an announcement. While holding, press the up arrow to keep recording hands-free.">${mic}</button>
          <div class="ann-hands">
            <div class="ann-wave"><button class="ann-listen" type="button"></button><div class="ann-bars" aria-hidden="true">${"<i></i>".repeat(26)}</div></div>
            <div class="ann-keys"><button class="ann-key ann-trash" type="button" aria-label="Delete recording">${trash}</button><button class="ann-key ann-pause" type="button"></button><button class="ann-key ann-send" type="button" aria-label="Send">${sendIcon}</button></div>
          </div>
        </div>
        <div class="ann-line" role="status"><b></b><span></span></div>
        <button class="ann-act" type="button" hidden></button>
      </div>
      <div class="ann-to">
        <div class="ann-head"><span></span><button class="ann-all" type="button" role="checkbox">All<i class="ann-box"></i></button></div>
        <div class="ann-list"></div>
      </div>
      <label class="ann-vol">Announcement volume<input class="music-volume-slider" type="range" min="5" max="100" step="5" aria-label="Announcement volume"><output></output></label>
    </section>`;
    const $ = (q) => wrap.querySelector(q);
    const card = $(".ann"), btn = $(".ann-mic"), act = $(".ann-act"), vol = $(".music-volume-slider"), list = $(".ann-list");
    $(".ann-title").append(M.makeFavMenuButton("Announce options", [["Remove", async () => {
      if (await M.removeFavoriteWidget(M.ANNOUNCE_KEY, "Announce")) { reset(); paint(); } // the microphone is off then
    }, "danger"]]));
    let speakers = null, lead = 1, ready = true, loadedAt = 0, loading = false, loadFailed = false;
    let picked = new Set(), volume = 50;
    try { const s = JSON.parse(localStorage.getItem(KEY)); if (s) { picked = new Set(s.picked.map(String)); volume = Math.max(5, Math.min(100, Number(s.volume) || 50)); } } catch {}
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ picked: [...picked], volume })); } catch {} };

    // phase: idle, hold (finger down), locked (recording hands-free), paused, play (on the speakers)
    let phase = "idle", note = null, from = null, rec = null, timers = [], status = {}, onAct = null, levels = [], heardAt = 0, heard = 0, refused = false, job = 0;
    const mine = () => (speakers || []).filter((s) => picked.has(s.id));
    const usable = () => (speakers || []).filter((s) => !s.offline);
    const secs = () => (rec ? rec.secs : 0);
    const canRecord = () => !!(globalThis.isSecureContext && navigator.mediaDevices?.getUserMedia && globalThis.AudioWorkletNode);

    // Why the button cannot be used, or null.
    function trouble() {
      if (!globalThis.isSecureContext) return ["Microphone is blocked", "Open mDash from its cloud link to record."];
      if (!canRecord()) return ["This browser cannot record", "Try Chrome or Safari, up to date."];
      if (refused) return ["Microphone is blocked", "Allow it for this page in the browser, then tap the button."];
      if (loadFailed) return ["The speakers did not load", "Check the connection to the hub."];
      if (!ready) return ["Not installed completely", "In Hubitat Package Manager, choose Repair for mDash Tablet."];
      return null;
    }

    function paint() {
      const n = mine().length, bad = trouble(), hands = phase === "locked" || phase === "paused", wait = phase === "hold" && !rec?.samples;
      card.classList.toggle("is-rec", phase === "hold" && !wait);
      card.classList.toggle("is-wait", wait);
      card.classList.toggle("is-hands", hands);
      card.classList.toggle("is-live", phase === "locked");
      card.classList.toggle("is-busy", phase === "play");
      card.classList.toggle("is-off", !hands && phase !== "hold" && (!!bad || !n || phase === "play"));
      let a = "Hold to talk", b = "Slide up to lock";
      if (phase === "hold") { a = wait ? "One moment" : clock(secs()); b = wait ? "Starting the microphone" : "Slide up to lock, left to cancel"; }
      else if (phase === "locked") { a = clock(secs()); b = n ? "Recording hands-free" : "Choose a speaker to send"; }
      else if (phase === "paused") { a = clock(heardAt ? heard : secs()); b = !n ? "Choose a speaker to send" : heardAt ? "Playing it back here" : secs() >= MAX ? "That's the longest message" : "Paused"; }
      else if (note) [a, b] = note;
      else if (bad) [a, b] = bad;
      else if (!speakers) { a = "One moment"; b = "Loading the speakers"; }
      else if (!n) { a = "Choose a speaker"; b = "Then hold the button to talk"; }
      $(".ann-line b").textContent = a; $(".ann-line span").textContent = b;
      const fix = !bad || hands || phase !== "idle" || note ? null
        : !globalThis.isSecureContext ? { label: "Open the cloud link", run: () => { if (!M.navigateToCloud()) say("No cloud link", "Turn on OAuth for mDash Tablet on the hub", 4000); } }
        : loadFailed ? { label: "Try again", run: load } : null;
      const does = onAct || fix;
      act.hidden = hands || phase === "hold" || !does;
      act.textContent = does?.label || "";
      act.onclick = () => { does?.run(); paint(); };
      const p = $(".ann-pause"), full = secs() >= MAX, pk = phase === "locked" ? "pause" : "mic";
      if (p.dataset.k !== pk) { p.dataset.k = pk; p.innerHTML = pk === "pause" ? pause : mic; p.setAttribute("aria-label", pk === "pause" ? "Pause recording" : "Continue recording"); }
      p.disabled = phase === "paused" && (full || !!rec?.lost);
      $(".ann-send").disabled = !n;
      const l = $(".ann-listen"), lk = heardAt ? "stop" : "play";
      l.hidden = phase !== "paused";
      if (l.dataset.k !== lk) { l.dataset.k = lk; l.innerHTML = lk === "play" ? playIcon : pause; l.setAttribute("aria-label", lk === "play" ? "Listen before sending" : "Stop listening"); }
      if (hands) {
        const bars = wrap.querySelectorAll(".ann-bars i"), m = bars.length;
        // While recording the newest sound is on the right; when paused the whole message is squeezed into view.
        const view = phase === "locked" ? levels.slice(-m) : Array.from({ length: m }, (_, i) => levels[Math.floor(i * levels.length / m)] || 0);
        while (view.length < m) view.unshift(0);
        bars.forEach((el, i) => { el.style.height = Math.round(4 + view[i] * 26) + "px"; el.classList.toggle("on", !!heardAt && i / m <= heard / secs()); });
      }
      $(".ann-head span").textContent = n ? "Plays on " + count(n) : speakers ? "No speakers chosen" : "";
      const all = $(".ann-all"), can = usable();
      const st = n && can.every((s) => picked.has(s.id)) ? "true" : n ? "mixed" : "false";
      all.hidden = !can.length;
      all.setAttribute("aria-checked", st); all.querySelector("i").innerHTML = st === "mixed" ? dash : check;
      for (const s of speakers || []) {
        const x = status[s.id];
        s.el.setAttribute("aria-checked", String(picked.has(s.id)));
        s.el.classList.toggle("is-away", !!s.offline);
        s.el.classList.toggle("is-now", x === "Playing"); s.el.classList.toggle("is-bad", x === "Didn't play");
        s.el.querySelector("small").textContent = x || (s.offline ? "Offline" : s.kind);
      }
      vol.value = volume; vol.style.setProperty("--vol", volume + "%"); $("output").textContent = volume + "%";
    }

    async function load() {
      if (loading) return;
      loading = true;
      try {
        const d = await M.getJson("announce");
        // An answer that comes while someone records or listens must not change the list under them.
        if (speakers && phase !== "idle") return;
        lead = Number(d.lead) || 0; ready = d.ready !== false; loadFailed = false; loadedAt = Date.now();
        speakers = (d.speakers || []).map((s) => {
          const el = ce("button", "ann-sp");
          el.type = "button"; el.dataset.sp = s.id; el.setAttribute("role", "checkbox");
          el.innerHTML = `<div><b></b><small></small></div><i class="ann-box">${check}</i>`;
          el.querySelector("b").textContent = s.name;
          return { ...s, id: String(s.id), el };
        });
        list.replaceChildren(...speakers.map((s) => s.el));
      } catch (e) {
        if (!speakers) loadFailed = true;
      } finally { loading = false; paint(); }
    }

    const later = (ms, f) => timers.push(setTimeout(() => { f(); paint(); }, ms));
    const drag = (x, y) => { card.style.setProperty("--dx", x + "px"); card.style.setProperty("--dy", y + "px"); card.style.setProperty("--near", Math.min(1, -y / LOCK_AT).toFixed(2)); };
    function reset() {
      timers.forEach(clearTimeout); timers = [];
      rec?.close(); rec = null; job++;
      phase = "idle"; note = null; onAct = null; status = {}; levels = []; heardAt = heard = 0; from = null;
      drag(0, 0); card.style.removeProperty("--lvl");
    }
    function say(a, b, ms = 2400) { reset(); note = [a, b]; later(ms, () => { note = null; }); paint(); }

    async function start(x, y, pointer = null) {
      if (phase !== "idle" || !speakers || !mine().length) return;
      refused = false;
      if (trouble()) return paint();
      reset();
      phase = "hold"; from = { x, y, pointer };
      const r = rec = new Recording(lead, (v) => {
        levels.push(v); card.style.setProperty("--lvl", v.toFixed(2));
        if (secs() >= MAX) hold(); else paint();
      }, () => { if (phase === "hold" || phase === "locked") secs() ? hold() : say("The microphone stopped", "Try it again"); });
      r.live = true;
      paint();
      try {
        await r.open();
        // The browser asked for the microphone, and the finger had to go there.
        if (r.waiting && phase === "idle") say("The microphone is ready", "Hold the button while you talk", 5000);
      } catch (e) {
        r.close();
        if (rec !== r && !(r.waiting && phase === "idle")) return;
        refused = e?.name === "NotAllowedError" || e?.name === "SecurityError";
        if (refused) { reset(); paint(); }
        else say(e?.name === "NotFoundError" ? "No microphone found" : "The microphone did not start", e?.name === "NotReadableError" ? "Another app may be using it" : "Try it again", 4000);
      }
    }
    // Stop the clock and keep what was recorded.
    function hold() { rec.live = false; heardAt = 0; phase = "paused"; from = null; drag(0, 0); paint(); }
    function lockIt() { if (phase !== "hold") return; phase = "locked"; from = null; drag(0, 0); M.hapticTap(); paint(); }
    function release() {
      if (phase !== "hold") return;
      if (!rec.stream) {
        // It closes by itself once the browser has answered.
        rec.waiting = rec.closed = true; rec = null;
        reset(); note = ["Starting the microphone", "Allow it if the browser asks"]; paint();
      } else if (secs() < 0.7) say("Keep holding", "Hold the button while you talk", 2600);
      else send();
    }
    function listen() {
      if (heardAt) { rec.unlisten(); heardAt = 0; return paint(); }
      heardAt = Date.now(); heard = 0;
      const mark = heardAt;
      rec.listen(() => { if (heardAt === mark) { heardAt = 0; paint(); } });
      const tick = () => { if (heardAt !== mark) return; heard = Math.min(secs(), (Date.now() - mark) / 1000); paint(); timers.push(setTimeout(tick, 90)); };
      tick();
    }

    async function send() {
      const to = mine();
      if (!to.length) return paint();
      const r = rec;
      rec = null; // so that reset() leaves it alone
      const made = r.finish();
      await play(to, made);
      r.close();
    }

    async function play(to, made) {
      reset();
      const me = job, ids = to.map((s) => s.id), gone = () => job !== me;
      phase = "play"; note = ["Sending", "To " + count(ids.length)];
      ids.forEach((id) => { status[id] = "Sending"; });
      let started = null; // its id on the hub
      onAct = { label: "Stop", run() {
        reset();
        if (started) M.postJsonSilent("announce/stop", { job: started }).then((r) => { if (!r.ok) say("It did not stop", "The hub did not answer", 4000); });
        say("Stopped", started ? "The speakers stop now" : "Nothing was sent");
      } };
      paint();
      const failed = (title, why, left) => {
        const again = left || to;
        const old = status;
        reset();
        status = left ? old : {};
        note = [title, why];
        if (made) onAct = { label: "Try it again", run: () => play(again, made) };
        paint();
      };
      try {
        const mp3 = await made;
        if (gone()) return;
        let sent = null;
        const go = async (cloudOnly) => {
          sent = await upload(mp3, { cloudOnly, onAsk() { if (!gone()) { note = ["Sending", "Allow the local network if asked"]; paint(); } } });
          return gone() ? null : M.postJsonSilent("announce/play", { id: sent.id, speakers: ids, volume });
        };
        let r = await go(false);
        // The pieces went to the local address, but this hub does not have them.
        if (r?.status === 409 && !gone() && sent.local) { localFailedAt = Date.now(); r = await go(true); }
        if (!r) return;
        if (gone()) { if (r.ok) M.postJsonSilent("announce/stop", { job: r.data.job }); return; }
        if (!r.ok) return failed("Not sent", r.error === "Request failed" ? "The hub did not answer" : r.error || "The hub did not answer");
        started = r.data.job;
        await follow(r.data, to, gone, failed);
      } catch (e) {
        if (!gone()) failed("Not sent", /^[A-Z]/.test(e?.message || "") ? e.message : "Check the connection and try again");
      }
    }

    // The hub only knows what it told the speakers, so this says "Sent", not "Played".
    async function follow({ job: id, ms }, to, gone, failed) {
      const until = Date.now() + ms + 30000;
      const words = { waiting: "Sending", starting: "Sending", playing: "Playing", done: "Sent", failed: "Didn't play", replaced: "New message" };
      let misses = 0;
      while (!gone()) {
        await new Promise((r) => setTimeout(r, 700));
        let d = null;
        try { d = await M.getJson("announce/status?job=" + encodeURIComponent(id)); misses = 0; } catch { if (++misses < 4) continue; }
        if (gone()) return;
        const now = to.map((s) => d?.speakers?.[s.id]?.state || "done");
        to.forEach((s, i) => { status[s.id] = words[now[i]] || ""; });
        if (now.includes("stopped") || now.every((v) => v === "replaced") || d?.gone) return say("Stopped", "From another tablet, or by a new message");
        const over = now.every((v) => v === "done" || v === "failed" || v === "replaced");
        if (over || Date.now() > until) {
          const bad = to.filter((_, i) => now[i] === "failed"), good = to.length - bad.length;
          if (!bad.length) { const s = status; reset(); status = s; note = ["Sent", "To " + count(to.length)]; later(3200, () => { note = null; status = {}; }); return paint(); }
          const why = bad.every((s) => s.kind === "AirPlay") ? "In Apple Home, allow Anyone on the same network" : bad.length === 1 ? bad[0].name + " didn't answer" : count(bad.length) + " didn't answer";
          return failed(good ? "Sent to " + good + " of " + to.length : "Didn't play", why, bad);
        }
        if (now.includes("playing")) note = ["Playing", clock(ms / 1000) + " message"];
        paint();
      }
    }

    btn.addEventListener("pointerdown", (e) => {
      if (e.button) return;
      e.preventDefault(); btn.focus({ preventScroll: true });
      // Favorites can be redrawn while the finger is down, so the rest is heard from the window.
      try { btn.releasePointerCapture(e.pointerId); } catch {}
      start(e.clientX, e.clientY, e.pointerId);
    });
    const ours = (e) => phase === "hold" && from && from.pointer === e.pointerId;
    addEventListener("pointermove", (e) => {
      if (!ours(e)) return;
      const x = Math.min(0, e.clientX - from.x), y = Math.min(0, e.clientY - from.y);
      if (-y >= LOCK_AT) return lockIt();
      if (-x >= CANCEL_AT) return say("Canceled", "Nothing was sent");
      // The button follows one direction at a time, whichever the finger has moved further in.
      if (-y > -x) drag(0, y); else drag(x, 0);
    }, { passive: true });
    addEventListener("pointerup", (e) => { if (ours(e)) release(); });
    addEventListener("pointercancel", (e) => { if (ours(e)) rec?.samples ? say("Canceled", "Nothing was sent") : release(); });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) return;
      if (phase === "locked") hold();
      else if (phase === "hold") rec?.samples ? say("Canceled", "Nothing was sent") : release();
    });
    btn.addEventListener("contextmenu", (e) => e.preventDefault());
    btn.addEventListener("keydown", (e) => {
      if (e.key === " " || e.key === "Enter") { e.preventDefault(); if (!e.repeat) start(0, 0); }
      else if (e.key === "ArrowUp" && phase === "hold") { e.preventDefault(); lockIt(); $(".ann-pause").focus(); }
      else if (e.key === "Escape" && phase === "hold") { e.stopPropagation(); say("Canceled", "Nothing was sent"); }
    });
    btn.addEventListener("keyup", (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); release(); } });
    $(".ann-trash").addEventListener("click", () => say("Deleted", "Nothing was sent"));
    $(".ann-pause").addEventListener("click", () => {
      if (phase === "locked") hold();
      else if (phase === "paused" && secs() < MAX) { rec.unlisten(); heardAt = 0; phase = "locked"; rec.ctx.resume(); rec.live = true; paint(); }
    });
    $(".ann-send").addEventListener("click", send);
    $(".ann-listen").addEventListener("click", listen);
    wrap.addEventListener("click", (e) => {
      const sp = e.target.closest("[data-sp]");
      if (phase === "play" || phase === "hold") return;
      if (sp) { if (phase === "idle") reset(); picked.has(sp.dataset.sp) ? picked.delete(sp.dataset.sp) : picked.add(sp.dataset.sp); }
      else if (e.target.closest(".ann-all")) {
        if (phase === "idle") reset();
        const all = usable();
        picked = all.every((s) => picked.has(s.id)) ? new Set() : new Set(all.map((s) => s.id));
      } else return;
      save(); paint();
    });
    vol.addEventListener("input", () => { volume = +vol.value; save(); paint(); });

    paint();
    // Called each time Favorites is drawn. Who is offline is asked again after a minute.
    return () => { if (phase === "idle" && Date.now() - loadedAt > 60000) load(); };
  }

  const shown = new WeakMap();
  function fillAnnounce(wrap) {
    if (!shown.has(wrap)) {
      if (!document.getElementById("announce-css")) {
        const style = ce("style");
        style.id = "announce-css";
        style.textContent = "__ANNOUNCE_CSS__";
        document.head.appendChild(style);
      }
      shown.set(wrap, build(wrap));
    }
    shown.get(wrap)();
  }
  Object.assign(M, { fillAnnounce });
})();
