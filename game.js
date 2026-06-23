/* ============================================================
   DRIFT ONE-TAP — motor
   Coche cenital a velocidad constante. MANTENER PULSADO = derrapa
   (gira siguiendo la curva); SOLTAR = endereza. Encadenar derrapes
   limpios da combo, humo y velocidad. Modo Circuito (vueltas a
   contrarreloj) y Endless (pista procedural).
   Vanilla JS · un canvas · sin dependencias · control de 1 dedo.
   ============================================================ */
(() => {
"use strict";

// Altura de mundo visible base (con zoom dinámico). El ancho (W) se adapta a la
// relación de aspecto del dispositivo, así no hay bandas negras ni recortes.
const VH = 760;
let W = 1080, H = VH;
let scale = 1, DPR = 1, pxW = 1, pxH = 1, zoom = 1;

// ---------- Constantes de juego ----------
const BASE_SPEED = 4.7;    // unidades de mundo por paso (más rápido = más emoción)
const STEER      = 0.0408; // rad/paso de giro base (se escala con la velocidad → radio ≈115 constante)
const GRIP       = 0.165;  // cuánto persigue la velocidad al morro (menos = más derrape)
const CARR       = 15;     // radio del coche
const SLIP_MIN   = 0.10;   // ángulo de deslizamiento que cuenta como derrape
const MINDRIFT   = 20;     // frames mínimos para validar un derrape (≈0.33 s)
const CURV_EPS   = 0.0016; // curvatura mínima para considerar "curva"
const LOOK_MIN   = 2, LOOK_MAX = 11;   // ventana de anticipación de curva (en muestras)
const SAMPLE_DS  = 16;     // separación objetivo entre muestras de la línea central
const RESPAWN    = 30;     // frames de pausa tras estrellarse
const OFFER_FRAMES = 300;  // 5 s para decidir si revivir
const MAXREVIVE  = 1;
// turbo: encadenar derrape llena la barra → más velocidad, llamas y zoom-out
let boost = 0;             // 0..1
let hitstop = 0;           // frames de congelación dramática tras un combo grande

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
// lienzo offscreen para el bloom (glow cinematográfico)
const bloomC = document.createElement("canvas");
const bctx = bloomC.getContext("2d");

// ---------- Skins (colores neón del coche) ----------
const SKINS = [
  { c: "#36e0a0", g: "#7cffd0" },  // Esmeralda (gratis)
  { c: "#ffcf5c", g: "#ffe9a6" },  // Oro
  { c: "#ff5d6c", g: "#ff9aa4" },  // Brasa
  { c: "#b078ff", g: "#d7baff" },  // Violeta
  { c: "#5cd6ff", g: "#b3edff" },  // Hielo
  { c: "#e8eef8", g: "#ffffff" },  // Fantasma
];

// ---------- Adaptación de pantalla ----------
function resize() {
  const stage = canvas.parentElement;
  const r = stage.getBoundingClientRect();
  pxW = Math.max(1, r.width); pxH = Math.max(1, r.height);
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  scale = pxH / VH; H = VH; W = pxW / scale;
  canvas.width = Math.round(pxW * DPR);
  canvas.height = Math.round(pxH * DPR);
  // lienzo de bloom a 1/3 de resolución (suficiente para el glow, muy barato)
  bloomC.width = Math.max(2, Math.round(pxW * DPR / 3));
  bloomC.height = Math.max(2, Math.round(pxH * DPR / 3));
  ctx.setTransform(DPR * scale, 0, 0, DPR * scale, 0, 0);
}
// aplica zoom dinámico (cámara que se aleja al acelerar) y recalcula el viewport
function applyView() {
  const targetZoom = 1 + clamp(boost * 0.16 + Math.min(combo, 16) * 0.004, 0, 0.26);
  zoom += (targetZoom - zoom) * 0.05;
  scale = pxH / (VH * zoom);
  H = pxH / scale; W = pxW / scale;
  ctx.setTransform(DPR * scale, 0, 0, DPR * scale, 0, 0);
}
window.addEventListener("resize", resize);
window.addEventListener("orientationchange", resize);
document.addEventListener("fullscreenchange", resize);

// ---------- Estado ----------
let state = "menu";   // menu | how | select | skins | playing | end
let mode = "circuit"; // circuit | endless
let ci = 0;           // índice de circuito
let frame = 0, runFrames = 0;
let holding = false;
let camX = 0, camY = 0, shake = 0;
let combo = 0, score = 0, dist = 0;
let drifting = false, driftFrames = 0, slipNow = 0;
let lap = 1, lapArmed = false, lapStartFrame = 0, bestLapThis = Infinity, currentPar = 0;
let deadTimer = 0, prevPi = 0, pi = 0, lastSign = 1;
let offering = false, offerTimer = 0, reviveUsed = 0, invuln = 0, adInProgress = false;
let pendingRevive = false, checkpoint = null, adMute = false, lastAdFrame = -99999;
let x2Used = false;

const car = { x: 0, y: 0, dir: 0, vdir: 0, speed: BASE_SPEED, alive: true };

let track = null;
let particles = [], smoke = [], trail = [], skidL = [], skidR = [], embers = [];
let orbs = [];        // {x,y,got,i} — orbes de neón a recoger (guían la trazada)
let orbGetFx = 0, orbCursor = 0;
// estado del generador endless
let eg = null;

// ---------- Guardado ----------
const KEY = "drift1tap_save_v1";
function defSave() {
  return { bestTime: {}, bestLap: {}, stars: {}, unlocked: 0,
           endlessScore: 0, endlessDist: 0, muted: false, skin: 0, skinUnlocked: [0] };
}
function loadSave() { let s; try { s = JSON.parse(localStorage.getItem(KEY)); } catch {} return Object.assign(defSave(), s || {}); }
function persist() { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch {} }
let save = loadSave();
function skinUnlocked(i) { return save.skinUnlocked.includes(i); }

// ---------- Utilidades ----------
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function angNorm(a) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; }
function angDiff(a, b) { return angNorm(a - b); }
function rnd(a, b) { return a + Math.random() * (b - a); }
function hash2(x, y) { let n = (x * 374761393 + y * 668265263) | 0; n = (n ^ (n >> 13)) * 1274126177 | 0; return ((n ^ (n >> 16)) >>> 0) / 4294967295; }

// ---------- Audio (WebAudio sintetizado, sin archivos) ----------
let actx = null, master = null;
let engOsc = null, engOsc2 = null, engGain = null;
let driftNoise = null, driftFilter = null, driftGain = null;
function audio() {
  if (!actx) {
    try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; }
    master = actx.createGain(); master.gain.value = 1; master.connect(actx.destination);
    // motor: dos osciladores graves
    engGain = actx.createGain(); engGain.gain.value = 0; engGain.connect(master);
    engOsc = actx.createOscillator(); engOsc.type = "sawtooth"; engOsc.frequency.value = 70;
    engOsc2 = actx.createOscillator(); engOsc2.type = "square"; engOsc2.frequency.value = 47;
    const eg2 = actx.createGain(); eg2.gain.value = 0.4; engOsc2.connect(eg2); eg2.connect(engGain);
    engOsc.connect(engGain); engOsc.start(); engOsc2.start();
    // derrape: ruido filtrado
    const buf = actx.createBuffer(1, actx.sampleRate * 1, actx.sampleRate);
    const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    driftNoise = actx.createBufferSource(); driftNoise.buffer = buf; driftNoise.loop = true;
    driftFilter = actx.createBiquadFilter(); driftFilter.type = "bandpass"; driftFilter.frequency.value = 1600; driftFilter.Q.value = 4;
    driftGain = actx.createGain(); driftGain.gain.value = 0;
    driftNoise.connect(driftFilter); driftFilter.connect(driftGain); driftGain.connect(master);
    driftNoise.start();
    music.start();
  }
  if (actx.state === "suspended") actx.resume();
  return actx;
}
function muteOn() { return save.muted || adMute; }
function tone(f, d, type = "square", vol = 0.14, to = null) {
  if (muteOn()) return; const a = audio(); if (!a) return;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.value = f; if (to) o.frequency.exponentialRampToValueAtTime(to, a.currentTime + d);
  g.gain.value = 0; g.gain.linearRampToValueAtTime(vol, a.currentTime + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + d);
  o.connect(g); g.connect(master); o.start(); o.stop(a.currentTime + d);
}
const sfx = {
  combo: (c) => { const base = 540 + Math.min(c, 12) * 40; tone(base, 0.07, "square", 0.12, base * 1.5); setTimeout(() => tone(base * 1.5, 0.09, "square", 0.11), 55); },
  crash: () => { tone(180, 0.4, "sawtooth", 0.2, 50); tone(90, 0.5, "square", 0.15, 40); },
  win: () => { [660, 880, 1100, 1320].forEach((f, i) => setTimeout(() => tone(f, 0.15, "square", 0.14), i * 90)); },
  ui: () => tone(440, 0.05, "sine", 0.08, 620),
  orb: () => { tone(1040, 0.05, "sine", 0.09, 1560); setTimeout(() => tone(1560, 0.06, "sine", 0.08), 40); },
  revive: () => { [440, 660, 990].forEach((f, i) => setTimeout(() => tone(f, 0.12, "sine", 0.13), i * 70)); },
};
// motor + screech actualizados cada frame
function audioFrame() {
  if (!actx) return;
  const playing = state === "playing" && car.alive && deadTimer === 0;
  const v = (muteOn() || !playing) ? 0 : 0.05;
  engGain.gain.setTargetAtTime(v, actx.currentTime, 0.08);
  const f = 62 + car.speed * 9 + combo * 2.5;
  engOsc.frequency.setTargetAtTime(f, actx.currentTime, 0.05);
  engOsc2.frequency.setTargetAtTime(f * 0.66, actx.currentTime, 0.05);
  const dv = (muteOn() || !drifting || !playing) ? 0 : clamp(Math.abs(slipNow) * 0.14, 0, 0.06);
  driftGain.gain.setTargetAtTime(dv, actx.currentTime, 0.04);
  driftFilter.frequency.setTargetAtTime(1200 + Math.abs(slipNow) * 1400, actx.currentTime, 0.05);
}

// ---------- Música de fondo (synthwave, lookahead sobre el reloj WebAudio) ----------
const music = {
  on: false, m: null, next: 0, step: 0, timer: null,
  chords: [[55, 110, 164.81], [49, 98, 146.83], [41.2, 82.4, 123.47], [43.65, 87.31, 130.81]],
  start() {
    const a = audio(); if (!a) return;
    if (!this.m) { this.m = a.createGain(); this.m.gain.value = 0; this.m.connect(master); }
    this.setVol();
    if (this.on) return;
    this.on = true; this.next = a.currentTime + 0.1; this.step = 0;
    this.timer = setInterval(() => this.sched(), 25);
  },
  setVol() { if (this.m && actx) this.m.gain.setTargetAtTime(muteOn() ? 0 : 0.5, actx.currentTime, 0.1); },
  voice(type, freq, t, dur, vol, to) {
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.m); o.start(t); o.stop(t + dur + 0.03);
  },
  sched() {
    if (!actx || !this.on) return; this.setVol();
    const sx = 60 / 104 / 4;
    while (this.next < actx.currentTime + 0.12) {
      const st = this.step, bar = Math.floor(st / 16) % 4, ch = this.chords[bar], inb = st % 16;
      if (inb % 4 === 0) this.voice("triangle", ch[0], this.next, sx * 3.6, 0.16);   // bajo
      if (inb % 8 === 0) this.voice("sine", 60, this.next, 0.16, 0.18, 40);          // bombo
      if (st % 2 === 0) this.voice("sawtooth", ch[2] * (st % 4 ? 1 : 1.5), this.next, sx * 1.2, 0.03); // arpegio velado
      if (inb % 4 === 2) this.voice("square", 9000, this.next, 0.02, 0.01);          // charles
      this.next += sx; this.step = (this.step + 1) % 64;
    }
  },
};

// ---------- SDK de CrazyGames (envoltorio seguro: con o sin SDK) ----------
const CG = {
  ready: false, sdk: null,
  async init() {
    try {
      if (window.CrazyGames && window.CrazyGames.SDK) {
        this.sdk = window.CrazyGames.SDK;
        await this.sdk.init();
        this.ready = true;
      }
    } catch (e) { this.ready = false; }
  },
  gameplayStart() { try { if (this.ready) this.sdk.game.gameplayStart(); } catch {} },
  gameplayStop()  { try { if (this.ready) this.sdk.game.gameplayStop(); } catch {} },
  happytime()     { try { if (this.ready) this.sdk.game.happytime(); } catch {} },
  // intersticial con tope de frecuencia; SIEMPRE acaba llamando a done() una vez
  midgame(done) {
    if (!this.ready || frame - lastAdFrame < 60 * 45) { done && done(); return; }
    lastAdFrame = frame;
    let started = false;
    const fin = () => { if (done) { const d = done; done = null; d(); } };
    try {
      this.sdk.ad.requestAd("midgame", {
        adStarted: () => { started = true; adMute = true; },
        adFinished: () => { adMute = false; fin(); },
        adError: () => { adMute = false; fin(); },
      });
      setTimeout(() => { if (!started) { adMute = false; fin(); } }, 6000);  // anti-soft-lock
    } catch { adMute = false; fin(); }
  },
  // recompensado: onReward() solo si se completa; onDone(ok) siempre (una vez)
  rewarded(onReward, onDone) {
    if (!this.ready) { onDone && onDone(false); return; }
    let started = false, done = false;
    const fin = (ok) => {
      if (done) return; done = true; adMute = false;
      if (ok && onReward) onReward();
      if (onDone) onDone(ok);
    };
    try {
      this.sdk.ad.requestAd("rewarded", {
        adStarted: () => { started = true; adMute = true; },
        adFinished: () => fin(true),
        adError: () => fin(false),   // adblock / sin inventario / adsDisabledBasicLaunch → no recompensa
      });
      setTimeout(() => { if (!started) fin(false); }, 8000);   // anti-cuelgue
    } catch { fin(false); }
  },
};

// ---------- DOM ----------
const $ = id => document.getElementById(id);
const elMenu = $("menu"), elHow = $("how"), elSelect = $("levelselect"), elSkins = $("skins"),
      elEnd = $("endcard"), elHud = $("hud"), elRevive = $("revive"), elHint = $("touchhint"),
      elScore = $("statScore"), elMain = $("statMain"), elTime = $("statTime"), elName = $("lvlName"),
      elCombo = $("comboPop");

function show(scr) {
  [elMenu, elHow, elSelect, elSkins, elEnd, elRevive].forEach(e => e.classList.add("hidden"));
  elHud.classList.add("hidden"); elHint.classList.add("hidden");
  if (scr === elHud) elHud.classList.remove("hidden");
  else if (scr) scr.classList.remove("hidden");
  document.body.classList.toggle("playing", state === "playing");
}

// ============================================================
//  CONSTRUCCIÓN DE PISTA
// ============================================================
// Muestrea el polígono (rectas nítidas) y luego lo suaviza: las rectas quedan
// rectas (curvatura ≈0 → soltar) y las esquinas se redondean en arcos del radio
// deseado (curva → mantener pulsado). Da el ritmo claro recta/curva.
function polySample(wp) {
  const n = wp.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = wp[i], b = wp[(i + 1) % n];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.round(L / SAMPLE_DS));
    for (let s = 0; s < steps; s++) { const t = s / steps; out.push({ x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t }); }
  }
  return out;
}
function smoothClosed(cl, passes, Wd) {
  const n = cl.length; let cur = cl;
  for (let p = 0; p < passes; p++) {
    const nx = new Array(n);
    for (let i = 0; i < n; i++) {
      let sx = 0, sy = 0, c = 0;
      for (let k = -Wd; k <= Wd; k++) { const idx = ((i + k) % n + n) % n; sx += cur[idx].x; sy += cur[idx].y; c++; }
      nx[i] = { x: sx / c, y: sy / c };
    }
    cur = nx;
  }
  return cur;
}
// calcula tangente, curvatura (con signo) y longitud para una línea central
function computeMeta(t) {
  const cl = t.cl, n = cl.length, closed = t.closed;
  const tang = new Array(n), curv = new Array(n), cum = new Array(n);
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = cl[i], b = cl[(i + 1) % n];
    cum[i] = total;
    if (i < n - 1 || closed) total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  for (let i = 0; i < n; i++) {
    const p = cl[closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
    const q = cl[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    tang[i] = Math.atan2(q.y - p.y, q.x - p.x);
  }
  const raw = new Array(n);
  for (let i = 0; i < n; i++) {
    const j = closed ? (i + 1) % n : Math.min(n - 1, i + 1);
    const a = cl[i], b = cl[j];
    const ds = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    raw[i] = angDiff(tang[j], tang[i]) / ds;
  }
  for (let i = 0; i < n; i++) {
    let s = 0, c = 0;
    for (let k = -2; k <= 2; k++) {
      const idx = closed ? ((i + k) % n + n) % n : clamp(i + k, 0, n - 1);
      s += raw[idx]; c++;
    }
    curv[i] = s / c;
  }
  t.tang = tang; t.curv = curv; t.cum = cum; t.len = total; t.n = n;
}
// gira el array para que el índice 0 (salida/meta) caiga en una recta
function rotateToStraight(t) {
  const n = t.n, curv = t.curv;
  let bestStart = 0, bestLen = 0, curStart = -1, curLen = 0;
  for (let i = 0; i < 2 * n; i++) {
    if (Math.abs(curv[i % n]) < CURV_EPS) { if (curStart < 0) { curStart = i; curLen = 0; } curLen++; if (curLen > bestLen) { bestLen = curLen; bestStart = curStart; } }
    else { curStart = -1; curLen = 0; }
  }
  const off = (bestStart + Math.floor(bestLen * 0.35)) % n;
  if (off === 0) return;
  t.cl = t.cl.slice(off).concat(t.cl.slice(0, off));
  computeMeta(t);
}
function buildCircuit(idx) {
  const C = CIRCUITS[idx];
  const sm = C.smooth || [6, 4];
  const cl = smoothClosed(polySample(C.waypoints), sm[0], sm[1]);
  track = { cl, closed: true, halfW: C.halfW, laps: C.laps };
  computeMeta(track);
  rotateToStraight(track);
  buildOrbs(true);
}
// orbes de neón sobre la trazada (hacia el ápice) — guían la línea y dan juice
const ORB_STEP = 18;
function buildOrbs(reset) {
  if (reset) { orbs = []; orbCursor = 0; track.orbNext = 10; }
  const n = track.n;
  for (let i = track.orbNext; i < n - 2; i += ORB_STEP) {
    const p = track.cl[i], a = track.tang[i];
    const off = clamp(track.curv[i] / 0.011, -1, 1) * track.halfW * 0.42;
    orbs.push({ x: p.x + Math.cos(a + Math.PI / 2) * off, y: p.y + Math.sin(a + Math.PI / 2) * off, got: false, i });
    track.orbNext = i + ORB_STEP;
  }
}
// ---- Endless: integración con esquema de curvatura ----
function genStep() {
  if (eg.left <= 0) {
    if (Math.random() < 0.4) { eg.k = 0; eg.left = rnd(150, 360); }       // recta
    else {
      const R = rnd(125, 240), dir = (Math.random() < (eg.bias > 0 ? 0.32 : 0.68)) ? 1 : -1;
      eg.k = dir / R; eg.left = rnd(0.55, 1.6) * R; eg.bias += dir;        // curva (mean-revert)
    }
  }
  eg.h += eg.k * SAMPLE_DS;
  eg.x += Math.cos(eg.h) * SAMPLE_DS;
  eg.y += Math.sin(eg.h) * SAMPLE_DS;
  eg.left -= SAMPLE_DS;
  return { x: eg.x, y: eg.y };
}
function buildEndless() {
  eg = { x: 0, y: 0, h: 0, k: 0, left: 240, bias: 0 };
  const cl = [{ x: 0, y: 0 }];
  for (let i = 0; i < 900; i++) cl.push(genStep());
  track = { cl, closed: false, halfW: 100, laps: 0 };
  computeMeta(track);
  buildOrbs(true);
}
function appendEndless() {
  for (let i = 0; i < 700; i++) track.cl.push(genStep());
  computeMeta(track);
  buildOrbs(false);
}
function initSign() {
  const n = track.n;
  for (let k = 1; k < n; k++) {
    const idx = track.closed ? k % n : k;
    if (Math.abs(track.curv[idx]) > CURV_EPS) return Math.sign(track.curv[idx]);
  }
  return 1;
}

// ============================================================
//  PARTIDA
// ============================================================
function startGame() {
  if (mode === "circuit") buildCircuit(ci); else buildEndless();
  pi = mode === "circuit" ? 0 : 4; prevPi = pi;
  const s = track.cl[pi];
  car.x = s.x; car.y = s.y; car.dir = track.tang[pi]; car.vdir = car.dir; car.speed = BASE_SPEED; car.alive = true;
  runFrames = 0; lap = 1; lapArmed = false; lapStartFrame = 0; bestLapThis = Infinity;
  combo = 0; score = 0; dist = 0; drifting = false; driftFrames = 0; slipNow = 0;
  particles = []; smoke = []; trail = []; skidL = []; skidR = []; embers = [];
  boost = 0; hitstop = 0; zoom = 1; orbGetFx = 0;
  deadTimer = 0; offering = false; adInProgress = false; invuln = 30; reviveUsed = 0; x2Used = false;
  lastSign = initSign();
  currentPar = (track.len * (track.laps || 1)) / (BASE_SPEED * 1.16 * 60) * 1.05;
  camX = car.x - W / 2; camY = car.y - H / 2;
  state = "playing";
  elName.textContent = mode === "circuit" ? ((T.levels && T.levels[ci]) || T.circuitName) : T.endlessName;
  show(elHud); hideRevive(); elHint.classList.remove("hidden");
  setTimeout(() => elHint.classList.add("hidden"), 3400);
  CG.gameplayStart();
}

function cornerSignAhead() {
  const n = track.n;
  for (let k = LOOK_MIN; k <= LOOK_MAX; k++) {
    let idx = pi + k;
    if (track.closed) idx = ((idx % n) + n) % n; else if (idx >= n) idx = n - 1;
    if (Math.abs(track.curv[idx]) > CURV_EPS) { lastSign = Math.sign(track.curv[idx]); return lastSign; }
  }
  return lastSign;   // en recta mantiene el último signo → mantener pulsado te saca (hay que soltar)
}
function nearest() {
  const n = track.n; let best = pi, bd = Infinity;
  for (let k = -3; k <= 26; k++) {
    let idx = pi + k;
    if (track.closed) idx = ((idx % n) + n) % n; else { if (idx < 0 || idx >= n) continue; }
    const p = track.cl[idx], dx = p.x - car.x, dy = p.y - car.y, d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = idx; }
  }
  if (track.closed) {
    if (!lapArmed && best > n * 0.45) lapArmed = true;
    if (lapArmed && prevPi > n * 0.7 && best < n * 0.25) { lapArmed = false; onLap(); }
  }
  prevPi = best; pi = best;
  return Math.sqrt(bd);
}
function onLap() {
  const lt = (runFrames - lapStartFrame) / 60;
  if (lt < bestLapThis) bestLapThis = lt;
  lapStartFrame = runFrames; lap++;
  orbs.forEach(o => o.got = false); orbCursor = 0;   // recoge orbes otra vez cada vuelta
  if (lap > track.laps) { finish(); return; }
  shake = Math.max(shake, 6); boost = Math.min(1, boost + 0.3);
  comboPop(`${T.lapWord} ${lap}/${track.laps}`, "", "#ffcf5c"); CG.happytime();
}

// multiplicador de velocidad: combo + turbo (más derrape = más rápido = más riesgo)
function speedMul() { return 1 + Math.min(combo, 18) * 0.013 + boost * 0.55; }

function update() {
  frame++;
  if (state !== "playing") return;
  if (hitstop > 0) { hitstop--; updateFx(); return; }   // micro-congelación dramática

  if (deadTimer > 0) { deadTimer--; updateFx(); if (deadTimer === 0) afterDeath(); return; }
  if (offering) { if (!adInProgress) { offerTimer--; updateReviveBar(); if (offerTimer <= 0) declineRevive(); } updateFx(); return; }
  if (!car.alive) return;

  runFrames++;
  if (invuln > 0) invuln--;
  if (orbGetFx > 0) orbGetFx--;

  // ---- dirección (1 dedo) — el giro escala con la velocidad → radio constante ----
  const cs = cornerSignAhead();
  let turning = false;
  const steerNow = STEER * (car.speed / BASE_SPEED);
  if (holding && cs !== 0) { car.dir += steerNow * cs; turning = true; }
  car.vdir += angDiff(car.dir, car.vdir) * GRIP;
  slipNow = angDiff(car.dir, car.vdir);

  // velocidad objetivo (combo + turbo)
  const tgt = BASE_SPEED * speedMul();
  car.speed += (tgt - car.speed) * 0.05;
  car.x += Math.cos(car.vdir) * car.speed;
  car.y += Math.sin(car.vdir) * car.speed;

  trail.push({ x: car.x, y: car.y }); if (trail.length > 18) trail.shift();

  const d = nearest();
  dist += car.speed;
  score += (drifting ? 0.22 : 0.06) * car.speed * (1 + combo * 0.4);

  // ---- derrape / combo / turbo ----
  const isDrift = holding && turning && Math.abs(slipNow) > SLIP_MIN && d < track.halfW;
  if (isDrift) {
    drifting = true; driftFrames++;
    boost = Math.min(1, boost + 0.011);          // derrapar limpio carga el turbo
    addSkid();
    if (frame % 2 === 0) addSmoke();
    shake = Math.max(shake, Math.min(3, Math.abs(slipNow) * 3.5));
  } else {
    if (drifting) endDrift();
    drifting = false; driftFrames = 0;
    breakSkid();
    boost = Math.max(0, boost - 0.0045);
  }
  // embers/llamas de escape a alta velocidad o con turbo
  if ((boost > 0.45 || combo >= 4) && frame % 2 === 0) addEmber();

  // ---- recoger orbes (con cursor → barato aunque la pista sea enorme) ----
  collectOrbs(d);

  // ---- fuera de pista = se acabó ----
  if (d > track.halfW + CARR * 0.2) { crash(); return; }

  // ---- endless: extiende la pista ----
  if (!track.closed && pi > track.n - 240) appendEndless();

  // ---- cámara con anticipación según velocidad ----
  const lead = 120 + car.speed * 10;
  const tx = car.x - W * 0.5 + Math.cos(car.vdir) * lead;
  const ty = car.y - H * 0.5 + Math.sin(car.vdir) * lead;
  camX += (tx - camX) * 0.09; camY += (ty - camY) * 0.09;
  if (shake > 0.3) shake *= 0.86; else shake = 0;

  updateFx();
}

function collectOrbs(d) {
  while (orbCursor < orbs.length && orbs[orbCursor].i < pi - 4) orbCursor++;
  for (let k = orbCursor; k < orbs.length && orbs[k].i < pi + 34; k++) {
    const o = orbs[k];
    if (o.got) continue;
    const dx = o.x - car.x, dy = o.y - car.y;
    if (dx * dx + dy * dy < (CARR + 22) * (CARR + 22)) {
      o.got = true; orbGetFx = 8;
      score += 40 * (1 + combo * 0.5);
      boost = Math.min(1, boost + 0.05);
      shake = Math.max(shake, 1.6);
      for (let i = 0; i < 9; i++) particles.push(spark(o.x, o.y, "#ffcf5c", 4));
      sfx.orb();
    }
  }
}

function endDrift() {
  if (driftFrames >= MINDRIFT && car.alive) {
    combo++;
    const bonus = Math.round(driftFrames * 0.85 * combo);
    score += bonus;
    boost = Math.min(1, boost + 0.18);          // soltar un derrape largo dispara el turbo
    const word = combo >= 8 ? T.perfect : combo >= 5 ? T.insane : combo >= 3 ? T.great : T.clean;
    comboPop(word, `+${bonus}  ×${combo}`, SKINS[save.skin].c);
    sfx.combo(combo); shake = Math.max(shake, 4.5);
    if (combo >= 3) hitstop = Math.min(6, 2 + combo / 4 | 0);   // punch dramático
    const burst = 10 + Math.min(20, combo * 2);
    for (let i = 0; i < burst; i++) particles.push(spark(car.x, car.y, combo >= 5 ? "#ffcf5c" : SKINS[save.skin].c, 5));
  }
}

function crash() {
  car.alive = false; deadTimer = RESPAWN; combo = 0; boost = 0; shake = 14; drifting = false; breakSkid(); sfx.crash();
  for (let i = 0; i < 26; i++) particles.push(spark(car.x, car.y, "#ff5d6c", 6));
  checkpoint = { pi, x: track.cl[pi].x, y: track.cl[pi].y, dir: track.tang[pi] };
  pendingRevive = reviveUsed < MAXREVIVE && runFrames > 60;
}
function afterDeath() {
  if (pendingRevive) { offering = true; offerTimer = OFFER_FRAMES; adInProgress = false; showRevive(); CG.gameplayStop(); }
  else endRun(false);
}

// ---------- Revivir (recompensado) ----------
function showRevive() { updateReviveBar(); elRevive.classList.remove("hidden"); const b = $("btnRevive"); b.disabled = false; b.textContent = T.reviveBtn; }
function hideRevive() { elRevive.classList.add("hidden"); }
function updateReviveBar() { $("reviveFill").style.width = Math.max(0, offerTimer / OFFER_FRAMES * 100) + "%"; }
function declineRevive() { offering = false; adInProgress = false; hideRevive(); endRun(false); }
function doRevive() {
  if (!offering || adInProgress) return;
  if (!CG.ready) { applyRevive(); return; }
  const btn = $("btnRevive");
  adInProgress = true; btn.disabled = true; btn.textContent = T.adLoading;
  CG.rewarded(applyRevive, ok => {
    adInProgress = false;
    if (!ok) {
      btn.disabled = false; btn.textContent = T.adUnavailable;
      setTimeout(() => { if (offering) btn.textContent = T.reviveBtn; }, 1900);
    }
  });
}
function applyRevive() {
  reviveUsed++; offering = false; adInProgress = false; hideRevive();
  pi = checkpoint.pi; prevPi = pi;
  car.x = checkpoint.x; car.y = checkpoint.y; car.dir = checkpoint.dir; car.vdir = car.dir;
  car.speed = BASE_SPEED; car.alive = true; deadTimer = 0; invuln = 90; shake = 6;
  for (let i = 0; i < 14; i++) particles.push(spark(car.x, car.y, SKINS[save.skin].c, 4));
  sfx.revive(); CG.gameplayStart();
}

// ---------- Fin de partida ----------
function finish() { endRun(true); }
function endRun(finished) {
  state = "end"; drifting = false; CG.gameplayStop();
  let stars = 0, isRecord = false;
  if (mode === "circuit") {
    const t = runFrames / 60;
    if (finished) {
      stars = 1;
      if (t <= currentPar * 1.18) stars++;
      if (t <= currentPar) stars++;
      const prevBest = save.bestTime[ci];
      isRecord = prevBest === undefined || t < prevBest;
      if (isRecord) save.bestTime[ci] = +t.toFixed(2);
      if (bestLapThis < (save.bestLap[ci] ?? Infinity)) save.bestLap[ci] = +bestLapThis.toFixed(2);
      if (stars > (save.stars[ci] || 0)) save.stars[ci] = stars;
      if (ci + 1 > save.unlocked && ci + 1 < CIRCUITS.length) save.unlocked = ci + 1;
      sfx.win();
    } else sfx.crash();
  } else {
    const sc = Math.floor(score), dm = Math.floor(dist / 10);
    isRecord = sc > (save.endlessScore || 0);
    if (isRecord) save.endlessScore = sc;
    if (dm > (save.endlessDist || 0)) save.endlessDist = dm;
  }
  persist();
  showEnd(finished, stars, isRecord);
}
function showEnd(finished, stars, isRecord) {
  show(elEnd);
  const sc = Math.floor(score);
  if (mode === "circuit") {
    const t = runFrames / 60;
    $("endTitle").textContent = finished ? (stars === 3 ? T.perfect : T.finished) : T.crashed;
    $("endStars").textContent = finished ? "★".repeat(stars) + "☆".repeat(3 - stars) : "";
    let msg = `${T.total}: ${t.toFixed(2)}s · ${T.par}: ${currentPar.toFixed(1)}s · ${T.score}: ${sc}`;
    if (finished && bestLapThis < Infinity) msg += ` · ${T.bestLap}: ${bestLapThis.toFixed(2)}s`;
    $("endMsg").textContent = msg;
    $("endRecord").textContent = isRecord && finished ? T.newRecord : (save.bestTime[ci] != null ? `${T.yourRecord}: ${save.bestTime[ci]}s` : "");
  } else {
    $("endTitle").textContent = T.crashed;
    $("endStars").textContent = "";
    $("endMsg").textContent = `${T.score}: ${sc} · ${T.dist}: ${Math.floor(dist / 10)} m`;
    $("endRecord").textContent = isRecord ? T.newRecord : `${T.yourRecord}: ${save.endlessScore}`;
  }
  const bx2 = $("btnX2"); bx2.style.display = sc > 0 ? "" : "none";
  bx2.disabled = false; bx2.textContent = T.btnX2;
}
function doX2() {
  if (x2Used) return;
  const bx2 = $("btnX2");
  const apply = () => {
    x2Used = true; score *= 2;
    const sc = Math.floor(score);
    if (mode === "endless" && sc > (save.endlessScore || 0)) { save.endlessScore = sc; persist(); }
    // refresca solo el texto de puntos y oculta el botón
    const msg = $("endMsg");
    msg.textContent = msg.textContent.replace(new RegExp(`${T.score}: \\d+`), `${T.score}: ${sc}`);
    bx2.disabled = true; bx2.textContent = T.x2Done; bx2.style.display = "none";
    for (let i = 0; i < 22; i++) particles.push(spark(camX + W / 2, camY + H / 2, "#ffcf5c", 5));
  };
  if (!CG.ready) { apply(); return; }
  bx2.disabled = true; bx2.textContent = T.adLoading;
  CG.rewarded(apply, ok => { if (!ok) { bx2.disabled = false; bx2.textContent = T.adUnavailable; setTimeout(() => bx2.textContent = T.btnX2, 1700); } });
}

// ============================================================
//  PARTÍCULAS / MARCAS
// ============================================================
function spark(x, y, color, spd = 3) {
  const a = Math.random() * Math.PI * 2, v = Math.random() * spd + 1;
  return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1, life: 1, color };
}
function addSmoke() {
  const bx = car.x - Math.cos(car.vdir) * 12, by = car.y - Math.sin(car.vdir) * 12;
  const col = combo >= 4 ? "rgba(120,255,200," : combo >= 2 ? "rgba(180,230,255," : "rgba(200,206,228,";
  smoke.push({
    x: bx + rnd(-4, 4), y: by + rnd(-4, 4),
    vx: -Math.cos(car.vdir) * rnd(0.4, 1.2) + rnd(-0.5, 0.5),
    vy: -Math.sin(car.vdir) * rnd(0.4, 1.2) + rnd(-0.5, 0.5),
    r: rnd(5, 9), g: rnd(0.5, 1.0), life: 1, decay: rnd(0.016, 0.028), col,
  });
}
function addSkid() {
  const bx = car.x - Math.cos(car.vdir) * 13, by = car.y - Math.sin(car.vdir) * 13;
  const px = Math.cos(car.vdir + Math.PI / 2), py = Math.sin(car.vdir + Math.PI / 2);
  skidL.push({ x: bx + px * 8, y: by + py * 8 });
  skidR.push({ x: bx - px * 8, y: by - py * 8 });
  if (skidL.length > 1300) { skidL.shift(); skidR.shift(); }
}
function breakSkid() {
  if (skidL.length && skidL[skidL.length - 1] !== null) { skidL.push(null); skidR.push(null); }
}
function addEmber() {
  const bx = car.x - Math.cos(car.vdir) * 16, by = car.y - Math.sin(car.vdir) * 16;
  const hot = boost > 0.6;
  embers.push({
    x: bx, y: by,
    vx: -Math.cos(car.vdir) * rnd(1.5, 3.2) + rnd(-0.6, 0.6),
    vy: -Math.sin(car.vdir) * rnd(1.5, 3.2) + rnd(-0.6, 0.6),
    r: rnd(2.5, 5), life: 1, decay: rnd(0.04, 0.07),
    col: hot ? "#7cd9ff" : "#ffcf5c",
  });
  if (embers.length > 90) embers.shift();
}
function updateFx() {
  for (const p of particles) { p.x += p.vx; p.y += p.vy; p.vy += 0.16; p.life -= 0.028; }
  particles = particles.filter(p => p.life > 0);
  for (const s of smoke) { s.x += s.vx; s.y += s.vy; s.vx *= 0.94; s.vy *= 0.94; s.r += s.g; s.life -= s.decay; }
  smoke = smoke.filter(s => s.life > 0);
  for (const e of embers) { e.x += e.vx; e.y += e.vy; e.vx *= 0.9; e.vy *= 0.9; e.life -= e.decay; }
  embers = embers.filter(e => e.life > 0);
}

// ============================================================
//  RENDER
// ============================================================
function draw() {
  applyView();   // zoom dinámico (cámara que se aleja con el turbo)
  // fondo (espacio de pantalla)
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#060912"); sky.addColorStop(0.55, "#08080f"); sky.addColorStop(1, "#040509");
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  drawFarLights();

  // mundo (espacio de mundo, con cámara + temblor)
  ctx.save();
  const ox = shake ? Math.sin(frame * 1.7) * shake : 0, oy = shake ? Math.cos(frame * 2.3) * shake : 0;
  ctx.translate(-camX + ox, -camY + oy);
  if (track) {
    drawGround();
    drawRooftops();
    drawSkids();
    drawRoad();
    if (track.closed) drawStartLine();
    drawOrbs();
    drawSmoke();
    drawEmbers();
    drawParticles();
    drawCar();
  }
  ctx.restore();

  if (state === "playing") drawSpeedLines();
  applyBloom();     // glow cinematográfico
  drawVignette();
  drawBoostBar();
}

// bloom: copia la escena a 1/3, la desenfoca y la suma encima → todo brilla
function applyBloom() {
  const cw = canvas.width, ch = canvas.height, bw = bloomC.width, bh = bloomC.height;
  bctx.setTransform(1, 0, 0, 1, 0, 0);
  bctx.clearRect(0, 0, bw, bh);
  bctx.filter = "blur(2.5px)";
  bctx.drawImage(canvas, 0, 0, cw, ch, 0, 0, bw, bh);
  bctx.filter = "none";
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = 0.6;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(bloomC, 0, 0, bw, bh, 0, 0, cw, ch);
  ctx.restore();
}

// rejilla neón del suelo (synthwave cenital)
function drawGround() {
  const g = 128;
  ctx.save(); ctx.lineWidth = 1; ctx.strokeStyle = "rgba(48,86,150,0.10)";
  const x0 = Math.floor((camX - 40) / g) * g, x1 = camX + W + 40;
  for (let x = x0; x < x1; x += g) { ctx.beginPath(); ctx.moveTo(x, camY - 40); ctx.lineTo(x, camY + H + 40); ctx.stroke(); }
  const y0 = Math.floor((camY - 40) / g) * g, y1 = camY + H + 40;
  for (let y = y0; y < y1; y += g) { ctx.beginPath(); ctx.moveTo(camX - 40, y); ctx.lineTo(camX + W + 40, y); ctx.stroke(); }
  ctx.restore();
}

// luces lejanas (parallax + parpadeo) en pantalla
function drawFarLights() {
  const ox = camX * 0.3, oy = camY * 0.3;
  ctx.save(); ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 54; i++) {
    const gx = ((i * 167.3 - ox) % (W + 80) + W + 80) % (W + 80) - 40;
    const gy = ((i * 113.7 - oy) % (H + 80) + H + 80) % (H + 80) - 40;
    const tw = 0.3 + 0.5 * (0.5 + 0.5 * Math.sin(frame * 0.03 + i));
    const c = i % 5 === 0 ? "rgba(255,207,92," : i % 3 === 0 ? "rgba(176,120,255," : "rgba(90,150,255,";
    ctx.fillStyle = c + (tw * 0.4).toFixed(2) + ")";
    ctx.beginPath(); ctx.arc(gx, gy, 1.7, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

// tejados de la ciudad (entorno cenital; la carretera los tapa)
function drawRooftops() {
  const cs = 240;
  const x0 = Math.floor((camX - 160) / cs), x1 = Math.floor((camX + W + 160) / cs);
  const y0 = Math.floor((camY - 160) / cs), y1 = Math.floor((camY + H + 160) / cs);
  const edges = ["rgba(54,224,160,", "rgba(176,120,255,", "rgba(255,207,92,", "rgba(92,150,255,"];
  for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
    const h = hash2(gx, gy);
    if (h < 0.34) continue;   // huecos = calles
    const bx = gx * cs + 22 + hash2(gx + 9, gy) * 64;
    const by = gy * cs + 22 + hash2(gx, gy + 9) * 64;
    const bw = 86 + hash2(gx + 3, gy + 7) * 116;
    const bh = 86 + hash2(gx + 7, gy + 3) * 116;
    const g = ctx.createLinearGradient(bx, by, bx, by + bh);
    g.addColorStop(0, "#0f1630"); g.addColorStop(1, "#090e20");
    ctx.fillStyle = g; ctx.fillRect(bx, by, bw, bh);
    const ec = edges[(gx * 7 + gy * 13 & 3)];
    ctx.strokeStyle = ec + "0.34)"; ctx.lineWidth = 2; ctx.strokeRect(bx + 1, by + 1, bw - 2, bh - 2);
    ctx.fillStyle = ec + "0.55)";
    for (let wx = bx + 10; wx < bx + bw - 8; wx += 18)
      for (let wy = by + 10; wy < by + bh - 8; wy += 18)
        if (hash2(Math.round(wx) * 3 + 1, Math.round(wy) * 5 + 2) > 0.74)
          ctx.fillRect(wx, wy, 5, 5);
  }
}

function windowIdx() {
  const n = track.n, out = [];
  if (track.closed) { for (let k = -170; k <= 340; k++) out.push(((pi + k) % n + n) % n); }
  else { for (let i = Math.max(0, pi - 170); i <= Math.min(n - 1, pi + 340); i++) out.push(i); }
  return out;
}
function tracePathI(idx) {
  ctx.beginPath(); ctx.moveTo(track.cl[idx[0]].x, track.cl[idx[0]].y);
  for (let i = 1; i < idx.length; i++) ctx.lineTo(track.cl[idx[i]].x, track.cl[idx[i]].y);
}
function tracePath(pts) {
  ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
}
function drawRoad() {
  const idx = windowIdx(), hw = track.halfW;
  ctx.lineJoin = "round"; ctx.lineCap = "round";
  // glow exterior
  ctx.save(); ctx.globalCompositeOperation = "lighter";
  tracePathI(idx); ctx.strokeStyle = "rgba(54,224,160,0.06)"; ctx.lineWidth = hw * 2 + 52; ctx.stroke();
  ctx.restore();
  // base + asfalto con leve degradado
  tracePathI(idx); ctx.strokeStyle = "#0c1322"; ctx.lineWidth = hw * 2 + 8; ctx.stroke();
  const ag = ctx.createLinearGradient(0, camY, 0, camY + H);
  ag.addColorStop(0, "#171d2e"); ag.addColorStop(1, "#0c1018");
  tracePathI(idx); ctx.strokeStyle = ag; ctx.lineWidth = hw * 2; ctx.stroke();
  // brillo central tenue
  ctx.save(); ctx.globalCompositeOperation = "lighter";
  tracePathI(idx); ctx.strokeStyle = "rgba(70,100,150,0.05)"; ctx.lineWidth = hw * 1.1; ctx.stroke();
  ctx.restore();
  // bordes neón + luces que fluyen
  drawEdges(idx, hw);
  // línea central discontinua
  ctx.save();
  tracePathI(idx); ctx.strokeStyle = "rgba(255,207,92,0.4)"; ctx.lineWidth = 3.5;
  ctx.setLineDash([24, 28]); ctx.lineDashOffset = -frame * 2.4; ctx.stroke();
  ctx.setLineDash([]); ctx.restore();
}
function drawEdges(idx, hw) {
  const eL = [], eR = [];
  for (const i of idx) {
    const p = track.cl[i], a = track.tang[i], nx = Math.cos(a + Math.PI / 2), ny = Math.sin(a + Math.PI / 2);
    eL.push({ x: p.x + nx * hw, y: p.y + ny * hw }); eR.push({ x: p.x - nx * hw, y: p.y - ny * hw });
  }
  ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (const e of [eL, eR]) {
    tracePath(e); ctx.strokeStyle = "rgba(54,224,160,0.22)"; ctx.lineWidth = 9; ctx.stroke();
    tracePath(e); ctx.strokeStyle = "rgba(130,255,210,0.9)"; ctx.lineWidth = 3; ctx.stroke();
  }
  // pulsos de luz que recorren los bordes
  const period = 11, ph = (frame >> 1) % period;
  for (const e of [eL, eR]) for (let j = ph; j < e.length; j += period) {
    const p = e[j]; ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.beginPath(); ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}
function drawOrbs() {
  ctx.save(); ctx.globalCompositeOperation = "lighter";
  const lo = Math.max(0, orbCursor - 4), hi = Math.min(orbs.length, orbCursor + 70);
  for (let k = lo; k < hi; k++) {
    const o = orbs[k];
    if (o.got || o.x < camX - 40 || o.x > camX + W + 40 || o.y < camY - 40 || o.y > camY + H + 40) continue;
    const pulse = 0.6 + 0.4 * Math.sin(frame * 0.13 + o.i);
    const g = ctx.createRadialGradient(o.x, o.y, 1, o.x, o.y, 17);
    g.addColorStop(0, `rgba(255,224,140,${0.5 + pulse * 0.4})`); g.addColorStop(1, "rgba(255,200,90,0)");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(o.x, o.y, 17, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(255,242,205,0.95)"; ctx.beginPath(); ctx.arc(o.x, o.y, 4 + pulse * 1.6, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}
function drawEmbers() {
  ctx.save(); ctx.globalCompositeOperation = "lighter";
  for (const e of embers) {
    ctx.globalAlpha = Math.max(0, e.life); ctx.fillStyle = e.col;
    ctx.beginPath(); ctx.arc(e.x, e.y, e.r * (0.4 + e.life * 0.8), 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore(); ctx.globalAlpha = 1;
}
function drawStartLine() {
  const a = track.cl[0], ang = track.tang[0];
  const nx = Math.cos(ang + Math.PI / 2), ny = Math.sin(ang + Math.PI / 2);
  const tx = Math.cos(ang), ty = Math.sin(ang), hw = track.halfW;
  ctx.save();
  const rows = 2, cols = 8, cw = (hw * 2) / cols, ch = 11;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if ((r + c) % 2) continue;
    const off = -hw + c * cw, t0 = (r - 1) * ch;
    const cx = a.x + nx * off + tx * t0, cy = a.y + ny * off + ty * t0;
    ctx.fillStyle = "rgba(235,240,255,0.85)";
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + nx * cw, cy + ny * cw);
    ctx.lineTo(cx + nx * cw + tx * ch, cy + ny * cw + ty * ch);
    ctx.lineTo(cx + tx * ch, cy + ty * ch);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}
function drawSkids() {
  ctx.save(); ctx.lineCap = "round"; ctx.lineWidth = 5.5; ctx.strokeStyle = "rgba(6,7,12,0.5)";
  for (const arr of [skidL, skidR]) {
    ctx.beginPath(); let pen = false;
    for (const p of arr) {
      if (p === null) { pen = false; continue; }
      if (!pen) { ctx.moveTo(p.x, p.y); pen = true; } else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
  }
  ctx.restore();
}
function drawSmoke() {
  for (const s of smoke) {
    ctx.globalAlpha = Math.max(0, s.life) * 0.5;
    ctx.fillStyle = s.col + "1)";
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}
function drawParticles() {
  ctx.save(); ctx.globalCompositeOperation = "lighter";
  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, 2 + p.life * 2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore(); ctx.globalAlpha = 1;
}
function drawCar() {
  const sk = SKINS[save.skin];
  // estela con glow aditivo
  ctx.save(); ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < trail.length; i++) {
    const t = i / trail.length;
    ctx.globalAlpha = t * 0.22; ctx.fillStyle = sk.c;
    ctx.beginPath(); ctx.arc(trail[i].x, trail[i].y, CARR * t * 0.85, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore(); ctx.globalAlpha = 1;
  if (!car.alive) return;

  // bajos iluminados (crece con el turbo)
  ctx.save(); ctx.globalCompositeOperation = "lighter";
  const ur = 24 + boost * 26;
  const ug = ctx.createRadialGradient(car.x, car.y, 4, car.x, car.y, ur);
  ug.addColorStop(0, (boost > 0.6 ? "rgba(124,217,255,0.45)" : hexA(sk.c, 0.4)));
  ug.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = ug; ctx.beginPath(); ctx.arc(car.x, car.y, ur, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  ctx.save(); ctx.translate(car.x, car.y); ctx.rotate(car.dir);
  const L = 36, Wd = 21;
  // llama de escape (turbo / combo)
  if (boost > 0.25 || combo >= 3) {
    const fl = 12 + boost * 30 + (combo >= 3 ? 8 : 0), fw = 6.5 + Math.sin(frame * 0.7) * 2;
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    const fg = ctx.createLinearGradient(-L / 2, 0, -L / 2 - fl, 0);
    fg.addColorStop(0, boost > 0.6 ? "rgba(160,225,255,0.95)" : "rgba(255,210,130,0.95)");
    fg.addColorStop(0.5, "rgba(255,140,70,0.5)"); fg.addColorStop(1, "rgba(255,90,50,0)");
    ctx.fillStyle = fg;
    ctx.beginPath(); ctx.moveTo(-L / 2 + 2, -fw); ctx.lineTo(-L / 2 - fl, 0); ctx.lineTo(-L / 2 + 2, fw); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  // faros
  ctx.save(); ctx.globalCompositeOperation = "lighter";
  const hl = ctx.createLinearGradient(0, 0, 64, 0);
  hl.addColorStop(0, "rgba(255,245,200,0.32)"); hl.addColorStop(1, "rgba(255,245,200,0)");
  ctx.fillStyle = hl; ctx.beginPath(); ctx.moveTo(16, -6); ctx.lineTo(70, -28); ctx.lineTo(70, 28); ctx.lineTo(16, 6); ctx.closePath(); ctx.fill();
  ctx.restore();
  // ruedas
  ctx.fillStyle = "#06080e";
  for (const [wx, wy] of [[-L / 2 + 6, -Wd / 2 - 1], [-L / 2 + 6, Wd / 2 - 4], [L / 2 - 11, -Wd / 2 - 1], [L / 2 - 11, Wd / 2 - 4]])
    roundRect(wx, wy, 7, 5, 2), ctx.fill();
  // carrocería
  const bg = ctx.createLinearGradient(0, -Wd / 2, 0, Wd / 2);
  bg.addColorStop(0, "#313c63"); bg.addColorStop(0.5, "#1c2440"); bg.addColorStop(1, "#10162a");
  ctx.fillStyle = bg; roundRect(-L / 2, -Wd / 2, L, Wd, 7); ctx.fill();
  ctx.strokeStyle = hexA(sk.c, 0.5); ctx.lineWidth = 1.2; ctx.stroke();
  // franja neón (skin)
  ctx.save(); ctx.shadowColor = sk.c; ctx.shadowBlur = 12;
  ctx.fillStyle = sk.c; roundRect(-L / 2 + 5, -3, L - 10, 6, 3); ctx.fill(); ctx.restore();
  // parabrisas
  ctx.fillStyle = "rgba(150,220,255,0.6)"; roundRect(3, -Wd / 2 + 4, 10, Wd - 8, 3); ctx.fill();
  // morro brillante
  ctx.fillStyle = sk.g; ctx.beginPath(); ctx.arc(L / 2 - 4, 0, 3, 0, Math.PI * 2); ctx.fill();
  // pilotos traseros
  ctx.fillStyle = "#ff5d6c"; ctx.fillRect(-L / 2 + 1, -Wd / 2 + 4, 2.5, 4); ctx.fillRect(-L / 2 + 1, Wd / 2 - 8, 2.5, 4);
  ctx.restore();
}
function roundRect(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`;
}

// líneas de velocidad radiales (sensación de velocidad con turbo/combo)
function drawSpeedLines() {
  const sm = car.speed / BASE_SPEED;
  const a = clamp((sm - 1) * 0.45 + boost * 0.3, 0, 0.34);
  if (a < 0.03) return;
  ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.strokeStyle = `rgba(190,235,255,${a})`; ctx.lineWidth = 2;
  const cx = W / 2, cy = H / 2;
  for (let i = 0; i < 16; i++) {
    const ang = hsh(i * 3 + 1) * Math.PI * 2;
    const r0 = H * 0.4 + ((frame * 11 + i * 70) % (H * 0.55));
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
    ctx.lineTo(cx + Math.cos(ang) * (r0 + 34), cy + Math.sin(ang) * (r0 + 34));
    ctx.stroke();
  }
  ctx.restore();
}
function drawVignette() {
  const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.38, W / 2, H / 2, H * 0.92);
  g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,0.58)");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}
// barra de turbo (abajo, espacio de pantalla)
function drawBoostBar() {
  if (state !== "playing") return;
  const bw = Math.min(W * 0.46, 340), bh = 9, bx = (W - bw) / 2, by = H - 26;
  ctx.fillStyle = "rgba(10,14,26,0.6)"; roundRect(bx, by, bw, bh, 5); ctx.fill();
  ctx.strokeStyle = "rgba(120,140,200,0.25)"; ctx.lineWidth = 1; ctx.stroke();
  if (boost > 0.001) {
    const col = boost > 0.6 ? "#7cd9ff" : "#36e0a0";
    ctx.save(); ctx.shadowColor = col; ctx.shadowBlur = 12; ctx.fillStyle = col;
    roundRect(bx, by, bw * boost, bh, 5); ctx.fill(); ctx.restore();
  }
  ctx.fillStyle = boost > 0.6 ? "rgba(180,235,255,0.95)" : "rgba(200,220,255,0.7)";
  ctx.font = "700 11px Poppins, sans-serif"; ctx.textAlign = "center";
  ctx.fillText(boost > 0.6 ? "¡TURBO!" : "TURBO", W / 2, by - 5);
  ctx.textAlign = "left";
}

// ---------- HUD ----------
function syncHud() {
  if (state !== "playing") return;
  elScore.textContent = combo >= 1 ? `⭐ ${Math.floor(score)}  🔥${combo}` : `⭐ ${Math.floor(score)}`;
  if (mode === "circuit") elMain.textContent = `🏁 ${Math.min(lap, track.laps)}/${track.laps}`;
  else elMain.textContent = `📏 ${Math.floor(dist / 10)} m`;
  elTime.textContent = `⏱ ${(runFrames / 60).toFixed(1)}`;
}
let comboTimer = null;
function comboPop(big, small, color) {
  elCombo.innerHTML = big + (small ? `<span class="small">${small}</span>` : "");
  elCombo.style.color = color || "#36e0a0";
  elCombo.classList.remove("hidden", "show"); void elCombo.offsetWidth; elCombo.classList.add("show");
  clearTimeout(comboTimer); comboTimer = setTimeout(() => elCombo.classList.add("hidden"), 1000);
}

// ---------- Selector de circuitos ----------
function buildSelect() {
  const grid = $("levelGrid"); grid.innerHTML = "";
  CIRCUITS.forEach((L, i) => {
    const locked = i > save.unlocked;
    const card = document.createElement("div");
    card.className = "lvlcard" + (locked ? " locked" : "") + (i === ci ? " sel" : "");
    const st = save.stars[i] || 0;
    const nm = (T.levels && T.levels[i]) || `#${i + 1}`;
    card.innerHTML = `<div class="num">${i + 1}</div><div class="nm">${nm}</div>` +
      `<div class="st">${"★".repeat(st)}${"☆".repeat(3 - st)}</div>` +
      (locked ? `<div class="lk">🔒</div>` : "");
    if (!locked) card.onclick = () => { audio(); sfx.ui(); ci = i; mode = "circuit"; startGame(); };
    grid.appendChild(card);
  });
}
// ---------- Garaje / skins ----------
function buildSkins() {
  const grid = $("skinGrid"); grid.innerHTML = "";
  SKINS.forEach((s, i) => {
    const unlocked = skinUnlocked(i);
    const card = document.createElement("div");
    card.className = "lvlcard" + (i === save.skin ? " sel" : "");
    const nm = (T.skinNames && T.skinNames[i]) || `#${i + 1}`;
    card.innerHTML = `<div class="sw" style="background:${s.c};color:${s.c}"></div>` +
      `<div class="nm">${nm}</div>` +
      `<div class="st">${i === save.skin ? "✓ " + T.equipped : unlocked ? T.equip : "🔒"}</div>`;
    card.onclick = () => {
      audio(); sfx.ui();
      if (skinUnlocked(i)) { save.skin = i; persist(); buildSkins(); }
      else unlockSkin(i, card);
    };
    grid.appendChild(card);
  });
}
function unlockSkin(i, card) {
  const st = card.querySelector(".st");
  const grant = () => { if (!skinUnlocked(i)) save.skinUnlocked.push(i); save.skin = i; persist(); buildSkins(); };
  if (!CG.ready) { grant(); return; }
  st.textContent = T.adLoading;
  CG.rewarded(grant, ok => { if (!ok) { st.textContent = T.adUnavailable; setTimeout(buildSkins, 1700); } });
}

// ---------- Bucle (timestep FIJO a 60 pasos/seg, independiente del refresco) ----------
const STEP_MS = 1000 / 60;
let _accMs = 0, _lastMs = 0;
function loop(now) {
  if (!_lastMs) _lastMs = now;
  let dt = now - _lastMs; _lastMs = now;
  if (dt > 250) dt = 250;
  _accMs += dt;
  let steps = 0;
  while (_accMs >= STEP_MS && steps < 5) { update(); _accMs -= STEP_MS; steps++; }
  if (steps === 5) _accMs = 0;
  draw(); syncHud(); audioFrame();
  requestAnimationFrame(loop);
}

// ---------- Input (1 dedo) ----------
function press() { if (state === "playing" && car.alive && deadTimer === 0) holding = true; }
function lift() { holding = false; }
canvas.addEventListener("pointerdown", e => { e.preventDefault(); audio(); press(); });
window.addEventListener("pointerup", () => lift());
window.addEventListener("pointercancel", () => lift());
canvas.addEventListener("touchstart", e => e.preventDefault(), { passive: false });
window.addEventListener("keydown", e => {
  if (e.code === "Space") { e.preventDefault(); audio(); press(); }
  else if (e.key === "r" || e.key === "R") { if (state === "playing") startGame(); }
  // No usamos Escape (en web cierra la pantalla completa). Para salir está "‹ Menú".
});
window.addEventListener("keyup", e => { if (e.code === "Space") lift(); });

// ---------- Botones ----------
$("btnCircuit").onclick = () => { audio(); sfx.ui(); state = "select"; buildSelect(); show(elSelect); };
$("btnEndless").onclick = () => { audio(); sfx.ui(); mode = "endless"; startGame(); };
$("btnSkins").onclick = () => { audio(); sfx.ui(); state = "skins"; buildSkins(); show(elSkins); };
$("btnHow").onclick = () => { sfx.ui(); state = "how"; show(elHow); };
$("btnHowBack").onclick = () => { sfx.ui(); state = "menu"; show(elMenu); };
$("btnLsBack").onclick = () => { sfx.ui(); state = "menu"; show(elMenu); };
$("btnSkinsBack").onclick = () => { sfx.ui(); state = "menu"; show(elMenu); };
$("btnMenu").onclick = () => { CG.gameplayStop(); state = "menu"; show(elMenu); };
$("btnReset").onclick = () => { if (state === "playing" && !offering) startGame(); };
$("btnRevive").onclick = doRevive;
$("btnReviveRetry").onclick = declineRevive;
$("btnX2").onclick = doX2;
$("btnRetry").onclick = () => CG.midgame(() => startGame());
$("btnEndMenu").onclick = () => { sfx.ui(); state = "menu"; show(elMenu); };
$("btnShare").onclick = () => {
  let modeTxt, val, extra;
  if (mode === "circuit") { modeTxt = (T.levels && T.levels[ci]) || T.circuitName; val = `${(runFrames / 60).toFixed(2)}s`; extra = `${"★".repeat(save.stars[ci] || 0)}`; }
  else { modeTxt = T.endlessName; val = `${Math.floor(score)} pts`; extra = `${Math.floor(dist / 10)} m`; }
  const txt = T.shareMsg(modeTxt, val, extra);
  if (navigator.share) navigator.share({ text: txt }).catch(() => {});
  else { navigator.clipboard?.writeText(txt); $("btnShare").textContent = T.shareCopied; setTimeout(() => $("btnShare").textContent = T.share, 1500); }
};
$("btnMute").onclick = () => { save.muted = !save.muted; persist(); $("btnMute").textContent = save.muted ? "🔇" : "🔊"; music.setVol(); };
$("btnFull").onclick = () => { const el = document.documentElement; if (!document.fullscreenElement) el.requestFullscreen?.(); else document.exitFullscreen?.(); };

// ---------- Arranque ----------
$("btnMute").textContent = save.muted ? "🔇" : "🔊";
resize();
show(elMenu);
CG.init();
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { if (state === "playing") CG.gameplayStop(); }
  else { if (actx && actx.state === "suspended") actx.resume(); if (state === "playing") CG.gameplayStart(); }
});
setTimeout(() => { const sp = $("splash"); sp.style.opacity = "0"; setTimeout(() => sp.classList.add("hidden"), 500); }, 1300);
requestAnimationFrame(loop);
})();
