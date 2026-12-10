'use strict';
// =====================================================================
//  TGT: Страйкбол — звук. Всё синтезируется Web Audio, без файлов.
//  Позиционный звук: громкость падает с расстоянием, панорама — по стороне.
// =====================================================================

const AUDIO = { ctx: null, master: null, sfx: null, amb: null, noise: null, brown: null, ambNodes: null, ambTheme: '', birdT: 0 };

function audioUnlock() {
  if (AUDIO.ctx) { if (AUDIO.ctx.state === 'suspended') AUDIO.ctx.resume(); return; }
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    AUDIO.ctx = ac;
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    comp.connect(ac.destination);
    AUDIO.master = ac.createGain(); AUDIO.master.gain.value = PROFILE.volume; AUDIO.master.connect(comp);
    AUDIO.sfx = ac.createGain(); AUDIO.sfx.connect(AUDIO.master);
    AUDIO.amb = ac.createGain(); AUDIO.amb.gain.value = 0.5; AUDIO.amb.connect(AUDIO.master);
    // белый и «коричневый» шум — сырьё для выстрелов, ветра, шипения
    const len = ac.sampleRate * 2;
    AUDIO.noise = ac.createBuffer(1, len, ac.sampleRate);
    AUDIO.brown = ac.createBuffer(1, len, ac.sampleRate);
    const w = AUDIO.noise.getChannelData(0), br = AUDIO.brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      w[i] = Math.random() * 2 - 1;
      last = (last + 0.02 * w[i]) / 1.02; br[i] = last * 3.5;
    }
  } catch (e) { AUDIO.ctx = null; }
}
window.addEventListener('pointerdown', audioUnlock);
window.addEventListener('keydown', audioUnlock);
function setVolume(v) { PROFILE.volume = v; if (AUDIO.master) AUDIO.master.gain.value = v; }

// --- кирпичики ---
function nz(t, dur, { vol = 0.3, type = 'bandpass', freq = 1800, q = 1, freq2 = null, attack = 0.002, out, brown = false } = {}) {
  const ac = AUDIO.ctx, src = ac.createBufferSource();
  src.buffer = brown ? AUDIO.brown : AUDIO.noise;
  src.playbackRate.value = 0.9 + Math.random() * 0.2;
  const f = ac.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(freq, t);
  if (freq2) f.frequency.exponentialRampToValueAtTime(freq2, t + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(out);
  src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
}
function tone(t, dur, { vol = 0.2, type = 'sine', f1 = 440, f2 = null, attack = 0.003, out } = {}) {
  const ac = AUDIO.ctx, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f1, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
}
// выход с громкостью и панорамой по положению источника относительно слушателя
function spot(x, y, vol) {
  const ac = AUDIO.ctx;
  let gain = vol, pan = 0;
  if (x !== undefined && G && G.player) {
    const dx = x - G.player.x, dy = y - G.player.y, d = Math.hypot(dx, dy);
    if (d > 1500) return null;
    gain *= 1 / (1 + (d / 280) ** 2);
    pan = Math.max(-0.85, Math.min(0.85, dx / 700));
  }
  if (gain < 0.004) return null;
  const g = ac.createGain(); g.gain.value = gain;
  let node = g;
  if (ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(AUDIO.sfx); }
  else g.connect(AUDIO.sfx);
  return node;
}

// сухой щелчок-хитмаркер (как в Call of Duty): без звона, два слоя щелчка
function hitmarker(t, out, vol) {
  nz(t, 0.022, { vol: 0.9 * vol, type: 'bandpass', freq: 3000, q: 2.5, attack: 0.001, out });
  tone(t, 0.018, { vol: 0.35 * vol, type: 'square', f1: 1900, f2: 1500, attack: 0.001, out });
  nz(t + 0.011, 0.015, { vol: 0.5 * vol, type: 'bandpass', freq: 4800, q: 3, attack: 0.001, out });
}
// --- библиотека звуков ---
const SOUNDS = {
  // AEG: шипение воздуха + щелчок гирбокса + глухой «тук»
  aeg(t, o, p) {
    const pitch = p.cls === 'smg' ? 1.25 : p.cls === 'lmg' ? 0.85 : p.cls === 'dmr' ? 0.9 : 1;
    nz(t, 0.05, { vol: 0.5, freq: 2200 * pitch, q: 0.8, out: o });
    tone(t, 0.045, { vol: 0.35, type: 'triangle', f1: 170 * pitch, f2: 70, out: o });
    tone(t + 0.004, 0.012, { vol: 0.18, type: 'square', f1: 2600 * pitch, out: o });
  },
  silent(t, o) {
    nz(t, 0.04, { vol: 0.22, type: 'lowpass', freq: 900, out: o });
    tone(t, 0.01, { vol: 0.08, type: 'square', f1: 1800, out: o });
  },
  bolt(t, o) {
    nz(t, 0.08, { vol: 0.75, freq: 2600, q: 0.7, out: o });
    tone(t, 0.07, { vol: 0.45, type: 'triangle', f1: 220, f2: 60, out: o });
    // передёргивание затвора
    nz(t + 0.38, 0.03, { vol: 0.25, type: 'highpass', freq: 3500, out: o });
    nz(t + 0.5, 0.035, { vol: 0.3, type: 'highpass', freq: 2800, out: o });
  },
  shotgun(t, o) {
    nz(t, 0.11, { vol: 0.8, type: 'lowpass', freq: 1500, out: o });
    tone(t, 0.1, { vol: 0.5, type: 'triangle', f1: 140, f2: 50, out: o });
    nz(t + 0.28, 0.04, { vol: 0.3, freq: 1600, q: 2, out: o });   // «чик»
    nz(t + 0.4, 0.05, { vol: 0.35, freq: 1200, q: 2, out: o });   // «чак»
  },
  impact(t, o, p) { nz(t, 0.015, { vol: 0.25, freq: p.wood ? 2400 : 4800, q: 3, out: o }); },
  // попадание — как «хедшот» в шутерах: щелчок + металлический звон с негармоничными обертонами + глухой удар
  hit(t, o) { hitmarker(t, o, 0.6); },
  hitConfirm(t, o) { hitmarker(t, o, 1); },
  // попали в меня: глухой удар и щелчок
  hitMe(t, o) {
    nz(t, 0.03, { vol: 0.6, type: 'lowpass', freq: 2500, out: o });
    tone(t, 0.18, { vol: 0.8, type: 'sine', f1: 150, f2: 45, out: o });
    nz(t, 0.22, { vol: 0.3, type: 'lowpass', freq: 500, out: o });
    hitmarker(t + 0.01, o, 0.5);
  },
  reload(t, o, p) {
    nz(t, 0.025, { vol: 0.25, type: 'highpass', freq: 3000, out: o });
    const late = p.cls === 'lmg' ? 0.9 : p.cls === 'shotgun' ? 0.3 : 0.45;
    nz(t + late, 0.03, { vol: 0.32, freq: 1800, q: 1.5, out: o });
    tone(t + late, 0.03, { vol: 0.15, type: 'triangle', f1: 300, f2: 150, out: o });
  },
  boom(t, o) {
    nz(t, 0.5, { vol: 0.9, type: 'lowpass', freq: 900, freq2: 200, out: o, brown: true });
    tone(t, 0.35, { vol: 0.6, f1: 90, f2: 35, out: o });
    nz(t, 0.06, { vol: 0.5, freq: 3000, out: o });
  },
  smoke(t, o) { nz(t, 1.8, { vol: 0.35, type: 'highpass', freq: 3500, attack: 0.05, out: o }); },
  dash(t, o) { nz(t, 0.25, { vol: 0.35, freq: 400, freq2: 1600, q: 1, attack: 0.03, out: o }); },
  ping(t, o) { for (let i = 0; i < 3; i++) tone(t + i * 0.18, 0.3, { vol: 0.25 / (i + 1), f1: 1320, out: o }); },
  lead(t, o) { tone(t, 0.22, { vol: 0.22, type: 'sawtooth', f1: 392, out: o }); tone(t + 0.18, 0.3, { vol: 0.22, type: 'sawtooth', f1: 523, out: o }); },
  radio(t, o) { nz(t, 0.15, { vol: 0.3, freq: 2000, q: 0.5, out: o }); tone(t + 0.15, 0.12, { vol: 0.18, type: 'square', f1: 1000, out: o }); nz(t + 0.3, 0.1, { vol: 0.25, freq: 2000, q: 0.5, out: o }); },
  clown(t, o) { tone(t, 0.4, { vol: 0.3, f1: 300, f2: 700, out: o }); tone(t + 0.15, 0.3, { vol: 0.2, f1: 600, f2: 250, out: o }); },
  bush(t, o) { nz(t, 0.5, { vol: 0.25, type: 'lowpass', freq: 1200, attack: 0.08, out: o }); },
  pop(t, o) { nz(t, 0.06, { vol: 0.5, freq: 1000, q: 0.7, out: o }); tone(t, 0.15, { vol: 0.2, f1: 900, f2: 200, out: o }); },
  revive(t, o) { [523, 659, 784].forEach((f, i) => tone(t + i * 0.09, 0.2, { vol: 0.2, type: 'triangle', f1: f, out: o })); },
  flagUs(t, o) { [523, 659, 784, 1047].forEach((f, i) => tone(t + i * 0.1, 0.3, { vol: 0.18, f1: f, out: o })); },
  flagThem(t, o) { [659, 587, 494, 392].forEach((f, i) => tone(t + i * 0.12, 0.3, { vol: 0.18, f1: f, out: o })); },
  step(t, o, p) { nz(t, 0.06, { vol: 0.12, type: p.hard ? 'bandpass' : 'lowpass', freq: p.hard ? 1400 : 700, q: 1, out: o }); },
  swap(t, o) { nz(t, 0.03, { vol: 0.25, type: 'highpass', freq: 2500, out: o }); nz(t + 0.12, 0.03, { vol: 0.3, freq: 1600, q: 2, out: o }); },
  throw(t, o) { nz(t, 0.2, { vol: 0.25, freq: 700, freq2: 1800, q: 1, attack: 0.03, out: o }); },
  click(t, o) { tone(t, 0.015, { vol: 0.2, type: 'square', f1: 2400, out: o }); },
  flashbang(t, o) {
    nz(t, 0.35, { vol: 1, type: 'lowpass', freq: 3000, freq2: 400, out: o });
    tone(t, 0.25, { vol: 0.7, f1: 110, f2: 40, out: o });
  },
  tinnitus(t, o) { tone(t, 2.2, { vol: 0.12, f1: 4200, f2: 4100, attack: 0.02, out: o }); },
  beep(t, o, p) { tone(t, 0.09, { vol: 0.35, type: 'square', f1: p.fast ? 1600 : 1300, out: o }); },
  plant(t, o) { [0, 0.12, 0.24].forEach((d, i) => tone(t + d, 0.08, { vol: 0.3, type: 'square', f1: 900 + i * 300, out: o })); },
  defuse(t, o) { [1200, 900, 600].forEach((f, i) => tone(t + i * 0.1, 0.12, { vol: 0.3, type: 'triangle', f1: f, out: o })); },
  bigBoom(t, o) {
    nz(t, 1.4, { vol: 1, type: 'lowpass', freq: 1200, freq2: 120, out: o, brown: true });
    tone(t, 1.1, { vol: 0.9, f1: 70, f2: 25, out: o });
    nz(t, 0.15, { vol: 0.8, freq: 2500, out: o });
  },
  pickup(t, o) { tone(t, 0.08, { vol: 0.25, type: 'triangle', f1: 660, out: o }); tone(t + 0.08, 0.1, { vol: 0.25, type: 'triangle', f1: 990, out: o }); },
  capture(t, o) { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(t + i * 0.08, 0.35, { vol: 0.2, f1: f, out: o })); },
  stairs(t, o) { for (let i = 0; i < 4; i++) nz(t + i * 0.08, 0.05, { vol: 0.15, freq: 900, q: 1, out: o }); },
  popup(t, o) { nz(t, 0.06, { vol: 0.2, freq: 800, q: 2, out: o }); tone(t, 0.05, { vol: 0.1, type: 'square', f1: 300, out: o }); },
  targetHit(t, o) { tone(t, 0.12, { vol: 0.3, type: 'triangle', f1: 1800, out: o }); tone(t + 0.05, 0.15, { vol: 0.2, type: 'triangle', f1: 2400, out: o }); },
  ui(t, o) { tone(t, 0.06, { vol: 0.15, type: 'triangle', f1: 900, out: o }); },
};

function playSound(name, x, y, vol = 1, params = {}) {
  if (!AUDIO.ctx || AUDIO.ctx.state !== 'running' || !SOUNDS[name]) return;
  if (G && G.demo && name !== 'ui') return;
  const out = spot(x, y, vol);
  if (!out) return;
  SOUNDS[name](AUDIO.ctx.currentTime + 0.005, out, params);
}

// --- фон: ветер и птицы в лесу, гул в здании ---
function updateAmbience(dt) {
  if (!AUDIO.ctx || AUDIO.ctx.state !== 'running') return;
  const theme = G && MAP ? (MAP.theme === 'cqb' ? 'cqb' : 'forest') : '';
  if (theme !== AUDIO.ambTheme) {
    if (AUDIO.ambNodes) { try { AUDIO.ambNodes.src.stop(); } catch (e) { /* уже остановлен */ } }
    AUDIO.ambNodes = null; AUDIO.ambTheme = theme;
    if (theme) {
      const ac = AUDIO.ctx, src = ac.createBufferSource();
      src.buffer = AUDIO.brown; src.loop = true;
      const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = theme === 'cqb' ? 180 : 420;
      const g = ac.createGain(); g.gain.value = theme === 'cqb' ? 0.25 : 0.18;
      src.connect(f); f.connect(g); g.connect(AUDIO.amb); src.start();
      AUDIO.ambNodes = { src, f, g };
    }
  }
  if (!AUDIO.ambNodes) return;
  AUDIO.amb.gain.value = G && G.demo ? 0.25 : 0.5;
  // дождь — отдельный шумовой слой
  const rain = G && G.env && G.env.weather === 'rain';
  if (rain && !AUDIO.rain) {
    const ac = AUDIO.ctx, src = ac.createBufferSource(); src.buffer = AUDIO.noise; src.loop = true;
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2500; f.Q.value = 0.4;
    const g = ac.createGain(); g.gain.value = 0.12; src.connect(f); f.connect(g); g.connect(AUDIO.amb); src.start();
    AUDIO.rain = src;
  } else if (!rain && AUDIO.rain) { try { AUDIO.rain.stop(); } catch (e) { /* уже */ } AUDIO.rain = null; }
  const t = performance.now() / 1000;
  if (AUDIO.ambTheme === 'forest') {
    AUDIO.ambNodes.g.gain.value = 0.12 + 0.08 * Math.sin(t * 0.4) + 0.04 * Math.sin(t * 1.3); // порывы ветра
    AUDIO.ambNodes.f.frequency.value = 350 + 150 * Math.sin(t * 0.25);
    AUDIO.birdT -= dt;
    if (AUDIO.birdT <= 0) { AUDIO.birdT = 1.5 + Math.random() * 5; bird(); }
  } else {
    AUDIO.birdT -= dt;
    if (AUDIO.birdT <= 0) { // капли и скрипы в пустом здании
      AUDIO.birdT = 3 + Math.random() * 7;
      const t0 = AUDIO.ctx.currentTime;
      if (Math.random() < 0.6) tone(t0, 0.12, { vol: 0.05, f1: 1800 + Math.random() * 800, f2: 900, out: AUDIO.amb });
      else nz(t0, 0.6, { vol: 0.04, freq: 300, q: 8, freq2: 260, attack: 0.1, out: AUDIO.amb });
    }
  }
}
function bird() {
  const ac = AUDIO.ctx, t = ac.currentTime, base = 2200 + Math.random() * 1800, n = 2 + (Math.random() * 4 | 0);
  const pan = ac.createStereoPanner ? ac.createStereoPanner() : null;
  const g = ac.createGain(); g.gain.value = 0.05 + Math.random() * 0.05;
  if (pan) { pan.pan.value = Math.random() * 1.6 - 0.8; g.connect(pan); pan.connect(AUDIO.amb); } else g.connect(AUDIO.amb);
  for (let i = 0; i < n; i++) tone(t + i * 0.13, 0.09, { vol: 0.6, f1: base * (1 + Math.random() * 0.2), f2: base * (0.7 + Math.random() * 0.6), out: g });
}
