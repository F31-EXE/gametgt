'use strict';
// =====================================================================
//  TGT: Страйкбол — игровой движок, ИИ, отрисовка, меню
//  Зависит от src/config.js и src/world.js (подключаются раньше)
// =====================================================================

const REVIVE_TIME = 1.5;
const NEAR_SENSE = 85;      // «чувствуем» противника вплотную даже спиной
const HEAR_SHOT = 450;      // на таком расстоянии слышим выстрел
const F = u => FIGHTERS[u.fid];

// ---------------------------------------------------------------------
//  Звук (синтез, без файлов)
// ---------------------------------------------------------------------
let actx = null;
function sfx(type, vol = 0.15) {
  if (G && G.demo) return;
  try {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    const t = actx.currentTime;
    const o = actx.createOscillator(), g = actx.createGain();
    o.connect(g); g.connect(actx.destination);
    const env = (f0, f1, len, type0) => {
      o.type = type0; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len + 0.01); o.stop(t + len + 0.02);
    };
    if (type === 'shot') { vol *= 0.4; env(320, 90, 0.05, 'square'); }
    else if (type === 'silent') { vol *= 0.25; env(180, 80, 0.03, 'triangle'); }
    else if (type === 'bolt') env(600, 120, 0.12, 'sawtooth');
    else if (type === 'hit') env(900, 500, 0.25, 'triangle');
    else if (type === 'ability') env(300, 900, 0.3, 'sine');
    else if (type === 'flag') env(520, 780, 0.35, 'sine');
    else if (type === 'boom') env(160, 40, 0.3, 'sawtooth');
    o.start(t);
  } catch (e) { /* без звука */ }
}

// ---------------------------------------------------------------------
//  Состояние игры
// ---------------------------------------------------------------------
let G = null;

function makeUnit(team, fid, name, isPlayer, idx, n) {
  const f = FIGHTERS[fid];
  const sp = SPAWNS[team];
  return {
    team, fid, kit: f.kit, name, isPlayer, idx,
    x: sp.x + rand(-20, 20), y: sp.y + (idx - (n - 1) / 2) * 36, angle: team === 0 ? 0 : Math.PI,
    vx: 0, vy: 0, walk: rand(0, 6),
    state: 'alive', downT: 0, outT: 0, reviveP: 0,
    ammo: f.mag, reloadT: 0, fireCD: 0, abilityCD: rand(1, 4), buffT: 0, dashT: 0, dashDir: 0,
    revealT: 0, stillT: 0, suppressT: 0, camoT: 0, leadT: 0, alertT: 0, alertAng: 0,
    // ИИ
    path: [], pathT: 0, goal: null, goalT: 0, target: null, reactT: 0, strafe: Math.random() < 0.5 ? 1 : -1, strafeT: 0, bias: rand(0, 400),
    hits: 0, outs: 0, revives: 0,
  };
}

function newGame(playerFid, demo = false) {
  const cfg = { ...SETTINGS };
  if (demo) Object.assign(cfg, { mode: 'points', fog: 0, matchTime: 0, teamSize: 5, winScore: 100000, downTime: 6, respawnTime: 3, friendlyFire: 0 });
  const mode = MODES[cfg.mode] || MODES.points;
  cfg.target = cfg.winScore || mode.defScore;
  loadMap(cfg.map);
  const n = cfg.teamSize;
  // состав: игрок + случайные бойцы TGT; у противника те же роли
  const others = FIGHTER_ORDER.filter(k => k !== playerFid).sort(() => Math.random() - 0.5);
  const roster = [playerFid, ...others].slice(0, n);
  const units = roster.map((k, i) => makeUnit(0, k, FIGHTERS[k].callsign, i === 0, i, n));
  roster.forEach((k, j) => units.push(makeUnit(1, k, `Синий-${j + 1}`, false, j, n)));
  G = {
    cfg, mode, units, player: units[0], bullets: [], smokes: [], grenades: [], decoys: [], fx: [], texts: [], feed: [],
    flags: FLAG_DEFS.filter(f => mode.flags.includes(f.name)).map(f => ({ ...f, prog: 0, owner: -1 })),
    score: [0, 0], scoreAcc: 0, time: cfg.matchTime || Infinity, reveal: [0, 0], visible: [new Set(), new Set()],
    paused: false, over: false, shake: 0,
  };
  if (cfg.mode === 'milsim') G.score = [n, n];
  if (demo) { G.demo = true; G.player.isPlayer = false; }
}
function startDemo() {
  newGame(FIGHTER_ORDER[Math.random() * FIGHTER_ORDER.length | 0], true);
  const f = G.flags[1] || { x: WORLD.w / 2, y: WORLD.h / 2 };
  cam.x = f.x - VW / 2; cam.y = f.y - VH / 2;
  for (let i = 0; i < 60 * 12; i++) update(1 / 60); // промотаем начало, чтобы сразу был бой
}

// ---------------------------------------------------------------------
//  Ввод и экран
// ---------------------------------------------------------------------
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
const fogC = document.createElement('canvas');
const fctx = fogC.getContext('2d');
let VW = 0, VH = 0, DPR = 1;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  VW = window.innerWidth; VH = window.innerHeight;
  canvas.width = VW * DPR; canvas.height = VH * DPR;
  canvas.style.width = VW + 'px'; canvas.style.height = VH + 'px';
}
window.addEventListener('resize', resize); resize();

// камуфляжные паттерны, уменьшенные под размер человечка
const PAT = [CAMO_MOSS, CAMO_MULTI].map(cv => {
  const p = ctx.createPattern(cv, 'repeat');
  if (p.setTransform && window.DOMMatrix) p.setTransform(new DOMMatrix().scale(0.45));
  return p;
});
const VEST = ['#55573c', '#a8946a'];
const SKIN = '#d9a882';

const keys = {};
const mouse = { x: 0, y: 0, down: false };
window.addEventListener('keydown', e => {
  keys[e.code] = true;
  if (!G || G.over || G.demo) return;
  if (e.code === 'Escape') G.paused = !G.paused;
  if (e.code === 'KeyR') startReload(G.player);
  if (e.code === 'KeyQ') useAbility(G.player, toWorld(mouse.x, mouse.y));
  if (e.code === 'Space') { e.preventDefault(); if (G.player.state === 'down') goOut(G.player); }
});
window.addEventListener('keyup', e => { keys[e.code] = false; });
canvas.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
canvas.addEventListener('mousedown', e => { if (e.button === 0) mouse.down = true; });
window.addEventListener('mouseup', e => { if (e.button === 0) mouse.down = false; });
canvas.addEventListener('contextmenu', e => e.preventDefault());

const cam = { x: 0, y: 0 };
// приближение камеры: в здании ближе, в лесу дальше
let ZOOM = 1.3;
function toWorld(sx, sy) { return { x: sx / ZOOM + cam.x, y: sy / ZOOM + cam.y }; }

// ---------------------------------------------------------------------
//  Видимость: конус взгляда, стены, дым, кусты
// ---------------------------------------------------------------------
function lineClear(x1, y1, x2, y2, ignoreSmoke = false) {
  for (const o of OBST) if (segRect(x1, y1, x2, y2, o)) return false;
  if (!ignoreSmoke) for (const s of G.smokes) if (s.r > 20 && segCircle(x1, y1, x2, y2, s.x, s.y, s.r * 0.8)) return false;
  return true;
}
function inViewCone(obs, x, y) {
  const f = F(obs), d = Math.hypot(x - obs.x, y - obs.y);
  if (d < NEAR_SENSE) return true;
  if (!G.cfg.fog) return d < 1100;
  return d <= f.view && Math.abs(angDiff(obs.angle, Math.atan2(y - obs.y, x - obs.x))) <= f.fov * Math.PI / 360;
}
function concealed(t) { return t.camoT > 0 || inBush(t); }
function canSee(obs, t) {
  if (t.state === 'out') return false;
  if (G.reveal[obs.team] > 0) return true;
  const d = dist(obs, t);
  const heard = t.revealT > 0 && d < HEAR_SHOT;
  if (!heard && !inViewCone(obs, t.x, t.y)) return false;
  if (!lineClear(obs.x, obs.y, t.x, t.y)) return false;
  if (t.state !== 'alive' || t.revealT > 0) return true;
  if (concealed(t)) {
    const still = t.stillT > 0.6 && (F(t).ghillie || t.camoT > 0);
    return d < (still ? 35 : 110);
  }
  return true;
}
function updateVisibility() {
  for (let team = 0; team < 2; team++) {
    const set = G.visible[team]; set.clear();
    const mine = G.units.filter(u => u.team === team && u.state === 'alive');
    for (const e of G.units) {
      if (e.team === team || e.state === 'out') continue;
      if (mine.some(m => canSee(m, e))) set.add(e);
    }
  }
}
// многоугольник обзора игрока: лучи до стен и дыма
function castRay(x, y, a, len) {
  const dx = Math.cos(a), dy = Math.sin(a);
  let t = len;
  for (const o of OBST) { const h = rayRect(x, y, dx, dy, o); if (h < t) t = h; }
  for (const s of G.smokes) if (s.r > 20) { const h = rayCircle(x, y, dx, dy, s.x, s.y, s.r * 0.8); if (h < t) t = h; }
  return [x + dx * t, y + dy * t];
}
function viewPolygon(u) {
  const f = F(u), half = f.fov * Math.PI / 360, pts = [];
  const push = (rel, len) => pts.push(castRay(u.x, u.y, u.angle + rel, len));
  for (let a = -Math.PI; a < -half; a += 0.12) push(a, NEAR_SENSE);
  push(-half, NEAR_SENSE);
  for (let a = -half; a < half; a += 0.007) push(a, f.view);
  push(half, f.view); push(half, NEAR_SENSE);
  for (let a = half + 0.12; a < Math.PI; a += 0.12) push(a, NEAR_SENSE);
  return pts;
}

// ---------------------------------------------------------------------
//  Оружие и способности
// ---------------------------------------------------------------------
function startReload(u) {
  if (u.state !== 'alive' || u.reloadT > 0 || u.ammo === F(u).mag) return;
  u.reloadT = F(u).reload * (u.leadT > 0 ? 0.5 : 1);
}
function spawnBB(u, x, y, a, speed, range) {
  const b = { x, y, px: x, py: y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, travel: 0, range, team: u.team, owner: u, suppress: false };
  G.bullets.push(b);
  return b;
}
function tryFire(u) {
  const f = F(u);
  if (u.state !== 'alive' || u.fireCD > 0 || u.reloadT > 0 || u.dashT > 0) return;
  if (u.ammo <= 0) { startReload(u); return; }
  const fast = u.buffT > 0 && (u.kit === 'dash' || u.kit === 'suppress');
  u.fireCD = f.rof * (fast ? 0.55 : 1);
  u.ammo--;
  const sup = u.suppressT > 0 ? 0.08 : 0;
  const moving = Math.hypot(u.vx, u.vy) > 20 ? (f.rof > 0.3 ? 0.05 : 0.02) : 0;
  const spread = (f.spread + sup + moving) * (u.leadT > 0 ? 0.6 : 1);
  const mx = u.x + Math.cos(u.angle) * (UNIT_R + 8), my = u.y + Math.sin(u.angle) * (UNIT_R + 8);
  for (let i = 0; i < (f.pellets || 1); i++) {
    const a = u.angle + (Math.random() - 0.5) * 2 * spread;
    const b = spawnBB(u, mx, my, a, f.bbSpeed * rand(0.95, 1.05), f.range * rand(0.9, 1.05));
    b.px = u.x; b.py = u.y;
    b.suppress = u.kit === 'suppress' && u.buffT > 0;
  }
  if (!f.silent) G.fx.push({ kind: 'flash', x: mx, y: my, a: u.angle, t: 0, life: 0.06, big: (f.pellets || 1) > 1 || f.rof > 0.3 });
  G.fx.push({ kind: 'puff', x: mx, y: my, vx: Math.cos(u.angle) * 40, vy: Math.sin(u.angle) * 40, t: 0, life: 0.35, r: 4 });
  u.revealT = f.silent ? 0.12 : 1.2; // вспышка и звук выдают позицию, глушитель почти нет
  u.camoT = 0;                       // выстрел снимает маскировку «Живой куст»
  if (u.ammo <= 0) startReload(u);
  const snd = f.silent ? 'silent' : f.rof > 0.3 ? 'bolt' : 'shot';
  if (u.isPlayer) sfx(snd, 0.12);
  else if (dist(u, G.player) < 600) sfx(snd, 0.03);
}

function throwTo(u, aimPt, max) {
  let tx = aimPt.x, ty = aimPt.y;
  const d = Math.hypot(tx - u.x, ty - u.y);
  if (d > max) { tx = u.x + (tx - u.x) / d * max; ty = u.y + (ty - u.y) / d * max; }
  return [clamp(tx, 20, WORLD.w - 20), clamp(ty, 20, WORLD.h - 20)];
}
function useAbility(u, aimPt) {
  if (u.state !== 'alive' || u.abilityCD > 0) return false;
  const f = F(u);
  aimPt = aimPt || { x: u.x + Math.cos(u.angle) * 200, y: u.y + Math.sin(u.angle) * 200 };
  switch (u.kit) {
    case 'dash': {
      let mx = u.vx, my = u.vy;
      if (Math.hypot(mx, my) < 10) { mx = Math.cos(u.angle); my = Math.sin(u.angle); }
      u.dashDir = Math.atan2(my, mx); u.dashT = 0.2; u.buffT = 3;
      for (let i = 0; i < 12; i++) G.fx.push({ kind: 'puff', x: u.x + rand(-8, 8), y: u.y + rand(-8, 8), vx: -Math.cos(u.dashDir) * rand(40, 120) + rand(-30, 30), vy: -Math.sin(u.dashDir) * rand(40, 120) + rand(-30, 30), t: 0, life: rand(0.4, 0.7), r: rand(5, 9) });
      break;
    }
    case 'recon':
      G.reveal[u.team] = 6;
      G.fx.push({ kind: 'ping', x: u.x, y: u.y, t: 0, life: 1.2 });
      break;
    case 'suppress': u.buffT = 4; break;
    case 'bush': u.camoT = 8; break;
    case 'smoke': {
      const [tx, ty] = throwTo(u, aimPt, 380);
      G.grenades.push({ kind: 'smoke', owner: u, sx: u.x, sy: u.y, x: u.x, y: u.y, tx, ty, t: 0, life: 0.6 });
      break;
    }
    case 'grenade': {
      const [tx, ty] = throwTo(u, aimPt, 340);
      G.grenades.push({ kind: 'bb', owner: u, sx: u.x, sy: u.y, x: u.x, y: u.y, tx, ty, t: 0, life: 0.75 });
      break;
    }
    case 'clown': {
      const [tx, ty] = throwTo(u, aimPt, 160);
      const d = { x: tx, y: ty, team: u.team, owner: u, t: 7, hp: 4, isDecoy: true, state: 'alive', vx: 0, vy: 0, angle: u.angle };
      if (OBST.some(o => pointInRect(d.x, d.y, o, 12))) { d.x = u.x; d.y = u.y; }
      G.decoys.push(d);
      break;
    }
    case 'lead':
      for (const m of G.units) if (m.team === u.team && m.state === 'alive' && dist(m, u) < 280) { m.leadT = 6; m.suppressT = 0; }
      G.fx.push({ kind: 'ring', x: u.x, y: u.y, t: 0, life: 0.6, r: 280 });
      break;
    case 'radio': {
      let n = 0;
      for (const m of G.units) if (m.team === u.team && m !== u) {
        if (m.state === 'out' && m.outT !== Infinity) { m.outT = 0; n++; }
        else if (m.state === 'down') { m.downT += 6; n++; }
      }
      if (u.team === 0) addFeed(`${u.name}: «База, приём!» (${n})`, TEAM_COLORS[0]);
      break;
    }
  }
  u.abilityCD = f.cd;
  if (u.team === 0 && u.kit !== 'radio') addFeed(`${u.name}: «${f.ability}»`, TEAM_COLORS[0]);
  if (u.isPlayer || dist(u, G.player) < 500) sfx('ability', u.isPlayer ? 0.12 : 0.04);
  return true;
}

function hitUnit(victim, shooter) {
  const friendly = victim.team === shooter.team;
  victim.state = 'down'; victim.downT = G.cfg.downTime; victim.reviveP = 0; victim.reloadT = 0;
  victim.vx = victim.vy = 0; victim.camoT = 0; victim.buffT = 0; victim.dashT = 0;
  victim.outs++;
  if (!friendly) { shooter.hits++; if (G.cfg.mode !== 'milsim') G.score[shooter.team] += G.mode.hitScore; }
  G.texts.push({ x: victim.x, y: victim.y - 26, text: friendly ? 'ХИТ (свой)!' : 'ХИТ!', t: 0, life: 1.3, color: '#fff' });
  addFeed(`${shooter.name} ⟶ ${victim.name}${friendly ? ' (по своим)' : ''}`, friendly ? '#ff5b5b' : TEAM_COLORS[shooter.team]);
  for (let i = 0; i < 14; i++) G.fx.push({ kind: 'spark', x: victim.x, y: victim.y, vx: rand(-160, 160), vy: rand(-160, 160), t: 0, life: rand(0.3, 0.5) });
  G.fx.push({ kind: 'ring', x: victim.x, y: victim.y, t: 0, life: 0.4, r: 40 });
  victim.flashT = 0.25;
  if (shooter.isPlayer) G.hitMark = 0.25;
  if (victim.isPlayer) { G.shake = 8; sfx('hit', 0.2); }
  else if (shooter.isPlayer) sfx('hit', 0.12);
  if (G.cfg.downTime <= 0) goOut(victim);
}
function goOut(u) {
  u.state = 'out'; u.path = []; u.downT = 0;
  if (G.cfg.mode === 'milsim') { u.outT = Infinity; addFeed(`${u.name} выбыл`, '#aaa'); }
  else u.outT = G.cfg.respawnTime;
}
function respawn(u) {
  const sp = SPAWNS[u.team];
  u.x = sp.x + rand(-30, 30); u.y = sp.y + rand(-150, 150);
  u.state = 'alive'; u.ammo = F(u).mag; u.reloadT = 0; u.path = []; u.target = null; u.buffT = 0; u.goal = null;
  collide(u);
}
function addFeed(text, color) { G.feed.unshift({ text, color, t: 6 }); if (G.feed.length > 7) G.feed.pop(); }

// ---------------------------------------------------------------------
//  Движение и коллизии
// ---------------------------------------------------------------------
function moveUnit(u, dx, dy, dt) {
  let speed = F(u).speed;
  if (u.suppressT > 0) speed *= 0.6;
  if (u.reloadT > 0) speed *= 0.85;
  if (u.dashT > 0) { dx = Math.cos(u.dashDir); dy = Math.sin(u.dashDir); speed = 1100; }
  const l = Math.hypot(dx, dy);
  if (l > 0) { dx /= l; dy /= l; }
  const k = u.dashT > 0 ? 1 : Math.min(1, dt * 14);
  u.vx += (dx * speed - u.vx) * k; u.vy += (dy * speed - u.vy) * k;
  u.x += u.vx * dt; u.y += u.vy * dt;
  collide(u);
  const sp = Math.hypot(u.vx, u.vy);
  u.walk += sp * dt * 0.08;
  if (sp < 15) u.stillT += dt; else u.stillT = 0;
}
function collide(u) {
  u.x = clamp(u.x, UNIT_R, WORLD.w - UNIT_R); u.y = clamp(u.y, UNIT_R, WORLD.h - UNIT_R);
  for (const o of OBST) {
    const cx = clamp(u.x, o.x, o.x + o.w), cy = clamp(u.y, o.y, o.y + o.h);
    const dx = u.x - cx, dy = u.y - cy, d2 = dx * dx + dy * dy;
    if (d2 < UNIT_R * UNIT_R) {
      if (d2 === 0) { u.x -= u.vx * 0.02; u.y -= u.vy * 0.02; continue; }
      const d = Math.sqrt(d2), push = UNIT_R - d;
      u.x += dx / d * push; u.y += dy / d * push;
    }
  }
}

// ---------------------------------------------------------------------
//  ИИ
// ---------------------------------------------------------------------
function freePoint(x, y) { const [c, r] = cellOf(x, y); return !blocked[r * COLS + c]; }
function chooseGoal(u) {
  // Медик: в приоритете «хитованные» союзники
  if (F(u).medic) {
    const down = G.units.filter(o => o.team === u.team && o.state === 'down' && o.downT > 2 && dist(o, u) < 650);
    if (down.length) { down.sort((a, b) => dist(a, u) - dist(b, u)); return { x: down[0].x, y: down[0].y, revive: down[0] }; }
  }
  const longRange = F(u).range > 750;
  // Режимы без точек: идём на замеченного противника или прочёсываем карту
  if (!G.flags.length) {
    const seen = [...G.visible[u.team]].filter(e => e.state === 'alive');
    for (let tries = 0; tries < 8; tries++) {
      let g;
      if (seen.length) {
        seen.sort((a, b) => dist(a, u) - dist(b, u));
        const e = seen[0], off = longRange ? 350 : 120, a = Math.atan2(u.y - e.y, u.x - e.x) + rand(-0.6, 0.6);
        g = { x: clamp(e.x + Math.cos(a) * off, 40, WORLD.w - 40), y: clamp(e.y + Math.sin(a) * off, 40, WORLD.h - 40) };
      } else {
        const toward = u.team === 0 ? 1 : -1;
        g = { x: clamp(WORLD.w / 2 + toward * rand(-300, longRange ? 150 : WORLD.w * 0.38), 60, WORLD.w - 60), y: rand(100, WORLD.h - 100) };
      }
      if (freePoint(g.x, g.y)) return g;
    }
    return { x: WORLD.w / 2, y: WORLD.h / 2 };
  }
  // Точки: не наши в приоритете, плюс личное смещение, чтобы бойцы расходились
  let best = null, bestS = Infinity;
  G.flags.forEach((f, i) => {
    let s = Math.hypot(f.x - u.x, f.y - u.y);
    if (f.owner === u.team && Math.abs(f.prog) >= 100) s += 700;
    s += ((u.idx + i) % 3) * 150 + (u.bias * ((i + u.idx) % 2));
    if (longRange && G.flags.length > 1 && f.name === 'B') s += 250;
    if (s < bestS) { bestS = s; best = f; }
  });
  const off = longRange && MAP.theme === 'forest' ? 260 : 45;
  const side = u.team === 0 ? -1 : 1;
  for (let tries = 0; tries < 8; tries++) {
    const g = { x: best.x + side * rand(off * 0.6, off) + rand(-25, 25), y: best.y + rand(-off * 0.6, off * 0.6) };
    if (freePoint(g.x, g.y)) return g;
  }
  return { x: best.x, y: best.y };
}

function aiAbility(u, target, td) {
  if (u.abilityCD > 0) return;
  const allies = G.units.filter(m => m.team === u.team && m !== u);
  switch (u.kit) {
    case 'dash':
      if (target && td < 380) { const a = Math.atan2(target.y - u.y, target.x - u.x) + u.strafe * 1.2; u.vx = Math.cos(a) * 100; u.vy = Math.sin(a) * 100; useAbility(u); }
      break;
    case 'suppress': if (target) useAbility(u); break;
    case 'bush': if (target && td > 350) useAbility(u); break;
    case 'recon': if (!target && !G.visible[u.team].size && G.reveal[u.team] <= 0) useAbility(u); break;
    case 'smoke': if (target && ((u.goal && u.goal.revive) || td < 300)) useAbility(u, { x: (u.x + target.x) / 2, y: (u.y + target.y) / 2 }); break;
    case 'grenade': if (target && td > 120 && td < 360) useAbility(u, target); break;
    case 'clown': if (target && !target.isDecoy && td < 450) useAbility(u, { x: u.x + Math.cos(u.angle + 1.2 * u.strafe) * 120, y: u.y + Math.sin(u.angle + 1.2 * u.strafe) * 120 }); break;
    case 'lead': if (target && allies.filter(m => m.state === 'alive' && dist(m, u) < 280).length >= 2) useAbility(u); break;
    case 'radio': if (allies.filter(m => m.state !== 'alive' && m.outT !== Infinity).length >= 2) useAbility(u); break;
  }
}

function updateAI(u, dt) {
  const f = F(u);
  const skill = u.team === 1 ? DIFFICULTY[G.cfg.difficulty] || DIFFICULTY.normal : { aim: 1, react: 1 };
  // цель: противники, которых видит команда (переговоры по рации), и клоуны-манекены
  let target = null, td = Infinity;
  for (const e of G.visible[u.team]) {
    if (e.state !== 'alive') continue;
    const d = dist(u, e);
    if (d > f.range * 1.05 || d >= td) continue;
    if (!lineClear(u.x, u.y, e.x, e.y)) continue;
    td = d; target = e;
  }
  for (const dc of G.decoys) {
    if (dc.team === u.team) continue;
    const d = dist(u, dc);
    if (d > Math.min(f.range, 700) || d * 0.7 >= td) continue;
    if (!lineClear(u.x, u.y, dc.x, dc.y)) continue;
    td = d; target = dc;
  }
  if (target !== u.target) { u.target = target; u.reactT = (rand(0.3, 0.6) + (u.suppressT > 0 ? 0.3 : 0)) * skill.react; }

  // куда идти
  u.goalT -= dt;
  if (!u.goal || u.goalT <= 0 || (u.goal.revive && u.goal.revive.state !== 'down')) {
    u.goal = chooseGoal(u); u.goalT = rand(3, 5); u.path = [];
  }
  if (u.goal.revive) { u.goal.x = u.goal.revive.x; u.goal.y = u.goal.revive.y; }
  u.pathT -= dt;
  if (u.pathT <= 0 || !u.path.length) { u.path = findPath(u.x, u.y, u.goal.x, u.goal.y); u.pathT = rand(1.2, 1.8); }

  let mx = 0, my = 0;
  while (u.path.length && Math.hypot(u.path[0].x - u.x, u.path[0].y - u.y) < 12) u.path.shift();
  const atGoal = Math.hypot(u.goal.x - u.x, u.goal.y - u.y) < 30;
  if (u.path.length && !atGoal) { mx = u.path[0].x - u.x; my = u.path[0].y - u.y; }

  if (target) {
    const lead = td / f.bbSpeed;
    const ax = target.x + target.vx * lead * 0.6, ay = target.y + target.vy * lead * 0.6;
    const want = Math.atan2(ay - u.y, ax - u.x);
    const err = (u.suppressT > 0 ? 0.2 : 0.07) * skill.aim * (u.leadT > 0 ? 0.6 : 1);
    u.angle += angDiff(u.angle, want + Math.sin(performance.now() / 300 + u.bias) * err) * Math.min(1, dt * 8);
    u.strafeT -= dt;
    if (u.strafeT <= 0) { u.strafe = -u.strafe; u.strafeT = rand(0.6, 1.4); }
    if (f.range > 750 || u.camoT > 0) { mx = 0; my = 0; } // снайперы замирают для точного выстрела
    else if (!u.goal.revive) {
      const px = -Math.sin(want) * u.strafe, py = Math.cos(want) * u.strafe;
      const keep = td < f.range * 0.45 ? -0.6 : 0.2;
      mx = mx * 0.3 + px + Math.cos(want) * keep; my = my * 0.3 + py + Math.sin(want) * keep;
    }
    u.reactT -= dt;
    if (u.reactT <= 0 && Math.abs(angDiff(u.angle, want)) < 0.25) tryFire(u);
  } else {
    // куда смотреть: на шар/звук рядом → на замеченного командой врага → по ходу движения → осматриваемся
    let look = null;
    if (u.alertT > 0) look = u.alertAng;
    else {
      let best = 900;
      for (const e of G.visible[u.team]) { const d = dist(u, e); if (d < best) { best = d; look = Math.atan2(e.y - u.y, e.x - u.x); } }
    }
    if (look === null) look = Math.hypot(mx, my) > 1 ? Math.atan2(my, mx) : u.angle + Math.sin(performance.now() / 900 + u.bias) * 0.03;
    u.angle += angDiff(u.angle, look) * Math.min(1, dt * 6);
    if (u.ammo < f.mag * 0.5) startReload(u);
  }
  aiAbility(u, target, td);
  moveUnit(u, mx, my, dt);
}

// ---------------------------------------------------------------------
//  Обновление мира
// ---------------------------------------------------------------------
const TIMERS = ['buffT', 'dashT', 'revealT', 'suppressT', 'camoT', 'leadT', 'alertT', 'flashT'];
function update(dt) {
  if (G.paused || G.over) return;
  G.time -= dt;
  G.reveal[0] = Math.max(0, G.reveal[0] - dt); G.reveal[1] = Math.max(0, G.reveal[1] - dt);
  updateVisibility();

  for (const u of G.units) {
    u.fireCD -= dt; u.abilityCD = Math.max(0, u.abilityCD - dt);
    for (const k of TIMERS) u[k] = Math.max(0, u[k] - dt);
    if (u.camoT > 0 && Math.hypot(u.vx, u.vy) > 120) u.camoT = Math.max(0, u.camoT - dt * 2); // бег сбивает маскировку
    if (u.reloadT > 0) { u.reloadT -= dt; if (u.reloadT <= 0) { u.reloadT = 0; u.ammo = F(u).mag; } }

    if (u.state === 'down') {
      u.downT -= dt;
      const medic = G.units.find(m => m.team === u.team && F(m).medic && m.state === 'alive' && m !== u && dist(m, u) < 36);
      if (medic) {
        u.reviveP += dt;
        if (u.reviveP >= REVIVE_TIME) {
          u.state = 'alive'; medic.revives++;
          G.texts.push({ x: u.x, y: u.y - 26, text: 'В ИГРЕ!', t: 0, life: 1.2, color: '#7dff8a' });
          if (u.team === 0) addFeed(`${medic.name} вернул ${u.name}`, '#7dff8a');
        }
      } else u.reviveP = Math.max(0, u.reviveP - dt * 0.5);
      if (u.state === 'down' && u.downT <= 0) goOut(u);
      continue;
    }
    if (u.state === 'out') { u.outT -= dt; if (u.outT <= 0) respawn(u); continue; }

    if (u.isPlayer) {
      let mx = 0, my = 0;
      if (keys.KeyW || keys.ArrowUp) my -= 1;
      if (keys.KeyS || keys.ArrowDown) my += 1;
      if (keys.KeyA || keys.ArrowLeft) mx -= 1;
      if (keys.KeyD || keys.ArrowRight) mx += 1;
      const w = toWorld(mouse.x, mouse.y);
      u.angle = Math.atan2(w.y - u.y, w.x - u.x);
      moveUnit(u, mx, my, dt);
      if (mouse.down) tryFire(u);
    } else updateAI(u, dt);
  }

  // расталкивание
  const alive = G.units.filter(u => u.state === 'alive');
  for (let i = 0; i < alive.length; i++) for (let j = i + 1; j < alive.length; j++) {
    const a = alive[i], b = alive[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    if (d > 0 && d < UNIT_R * 2) { const p = (UNIT_R * 2 - d) / 2; a.x -= dx / d * p; a.y -= dy / d * p; b.x += dx / d * p; b.y += dy / d * p; collide(a); collide(b); }
  }

  // шары
  for (const b of G.bullets) {
    b.px = b.x; b.py = b.y;
    const sx = b.vx * dt, sy = b.vy * dt;
    b.x += sx; b.y += sy; b.travel += Math.hypot(sx, sy);
    if (b.travel > b.range * 0.7) { b.vx *= 1 - dt * 2.5; b.vy *= 1 - dt * 2.5; } // хоп-ап «выдыхается»
    if (b.travel > b.range || Math.hypot(b.vx, b.vy) < 120) { b.dead = true; if (Math.random() < 0.6) bbDecal(b.x, b.y); continue; }
    if (b.x < 0 || b.y < 0 || b.x > WORLD.w || b.y > WORLD.h) { b.dead = true; continue; }
    if (OBST.some(o => segRect(b.px, b.py, b.x, b.y, o))) {
      b.dead = true;
      G.fx.push({ kind: 'spark', x: b.px, y: b.py, vx: rand(-80, 80), vy: rand(-80, 80), t: 0, life: 0.2 });
      if (Math.random() < 0.5) bbDecal(b.px - b.vx * 0.02, b.py - b.vy * 0.02);
      continue;
    }
    for (const dc of G.decoys) {
      if (dc.team === b.team || dc.t <= 0 || !segCircle(b.px, b.py, b.x, b.y, dc.x, dc.y, 13)) continue;
      b.dead = true; dc.hp--;
      if (dc.hp <= 0) { dc.t = 0; G.texts.push({ x: dc.x, y: dc.y - 20, text: 'Клоун лопнул', t: 0, life: 1, color: '#ffb3d1' }); }
      break;
    }
    if (b.dead) continue;
    for (const u of G.units) {
      if (u.state !== 'alive' || u === b.owner || (u.team === b.team && !G.cfg.friendlyFire)) continue;
      if (segCircle(b.px, b.py, b.x, b.y, u.x, u.y, UNIT_R + 1)) { b.dead = true; hitUnit(u, b.owner); break; }
      if (u.team !== b.team && segCircle(b.px, b.py, b.x, b.y, u.x, u.y, b.suppress ? 70 : 35)) {
        if (!F(u).unshakable && u.leadT <= 0) u.suppressT = Math.max(u.suppressT, b.suppress ? 1.6 : 0.5);
        u.alertT = 1.5; u.alertAng = Math.atan2(-b.vy, -b.vx);
      }
    }
  }
  G.bullets = G.bullets.filter(b => !b.dead);

  // гранаты, дым, манекены
  for (const g of G.grenades) {
    g.t += dt; const k = Math.min(1, g.t / g.life);
    g.x = g.sx + (g.tx - g.sx) * k; g.y = g.sy + (g.ty - g.sy) * k;
    if (k < 1) continue;
    g.dead = true;
    if (g.kind === 'smoke') G.smokes.push({ x: g.tx, y: g.ty, r: 0, t: 0, life: 8, puffs: Array.from({ length: 16 }, () => ({ a: rand(0, 6.28), d: rand(0, 1), s: rand(0.5, 1), sp: rand(-0.4, 0.4) })) });
    else {
      scorchDecal(g.tx, g.ty, 40);
      G.shake = Math.max(G.shake, dist(g, G.player) < 400 ? 5 : 0);
      for (let i = 0; i < 30; i++) spawnBB(g.owner, g.tx, g.ty, i / 30 * Math.PI * 2 + rand(-0.05, 0.05), rand(330, 420), rand(140, 190));
      G.fx.push({ kind: 'ring', x: g.tx, y: g.ty, t: 0, life: 0.35, r: 60 });
      if (dist(g, G.player) < 700) sfx('boom', 0.15);
    }
  }
  G.grenades = G.grenades.filter(g => !g.dead);
  for (const s of G.smokes) { s.t += dt; s.r = Math.min(115, s.t * 160) * (s.t > s.life - 1 ? Math.max(0, s.life - s.t) : 1); }
  G.smokes = G.smokes.filter(s => s.t < s.life);
  for (const d of G.decoys) d.t -= dt;
  G.decoys = G.decoys.filter(d => d.t > 0);

  // точки
  for (const f of G.flags) {
    const n = [0, 0];
    for (const u of alive) if (Math.hypot(u.x - f.x, u.y - f.y) < FLAG_R) n[u.team]++;
    if (n[0] && !n[1]) f.prog = Math.min(100, f.prog + 22 * Math.min(n[0], 3) * dt);
    else if (n[1] && !n[0]) f.prog = Math.max(-100, f.prog - 22 * Math.min(n[1], 3) * dt);
    const prev = f.owner;
    if (f.prog >= 100) f.owner = 0; else if (f.prog <= -100) f.owner = 1;
    else if ((f.owner === 0 && f.prog <= 0) || (f.owner === 1 && f.prog >= 0)) f.owner = -1;
    if (prev !== f.owner && f.owner !== -1) { addFeed(`Точка ${f.name}: ${TEAM_NAMES[f.owner]}`, TEAM_COLORS[f.owner]); sfx('flag', 0.1); }
  }
  G.scoreAcc += dt;
  while (G.scoreAcc >= 1) { G.scoreAcc -= 1; for (const f of G.flags) if (f.owner >= 0) G.score[f.owner]++; }

  // кусты шуршат, кроны над своими бойцами становятся прозрачными
  for (const b of BUSHES) {
    b.rustle = Math.max(0, b.rustle - dt * 2);
    for (const u of alive) if (Math.hypot(u.vx, u.vy) > 30 && (u.x - b.x) ** 2 + (u.y - b.y) ** 2 < b.r * b.r) b.rustle = 1;
  }
  for (const t of TREES) {
    const near = G.units.some(u => u.team === G.player.team && u.state !== 'out' && (u.isPlayer || G.demo) && Math.hypot(u.x - t.x, u.y - t.y) < t.r + 20);
    t.alpha += ((near ? 0.3 : 1) - t.alpha) * Math.min(1, dt * 6);
  }
  G.hitMark = Math.max(0, (G.hitMark || 0) - dt);
  G.clock = (G.clock || 0) + dt;
  updateAmbient(dt);

  // эффекты
  for (const f of G.fx) { f.t += dt; if (f.vx) { f.x += f.vx * dt; f.y += f.vy * dt; if (f.kind === 'puff') { f.vx *= 1 - dt * 3; f.vy *= 1 - dt * 3; } } }
  G.fx = G.fx.filter(f => f.t < f.life);
  for (const t of G.texts) t.t += dt;
  G.texts = G.texts.filter(t => t.t < t.life);
  for (const f of G.feed) f.t -= dt;
  G.feed = G.feed.filter(f => f.t > 0);
  G.shake = Math.max(0, G.shake - dt * 30);

  // конец матча
  if (G.cfg.mode === 'milsim') {
    G.score = [0, 1].map(t => G.units.filter(u => u.team === t && u.state !== 'out').length);
    if (!G.score[0] || !G.score[1] || G.time <= 0) endGame();
  } else if (G.score[0] >= G.cfg.target || G.score[1] >= G.cfg.target || G.time <= 0) endGame();
}

function endGame() {
  if (G.demo) { G = null; return; }
  G.over = true;
  const win = G.score[0] > G.score[1] ? 0 : G.score[1] > G.score[0] ? 1 : -1;
  document.getElementById('endTitle').textContent = win === 0 ? 'Победа TGT!' : win === 1 ? 'Поражение' : 'Ничья';
  const rows = G.units.filter(u => u.team === 0).map(u =>
    `<div><b style="color:${TEAM_COLORS[0]}">${u.name}</b> (${F(u).role}): хитов ${u.hits}, выбит ${u.outs}${F(u).medic ? `, поднял ${u.revives}` : ''}</div>`).join('');
  const head = G.cfg.mode === 'milsim' ? `В строю: TGT ${G.score[0]}, противник ${G.score[1]}` : `Счёт ${G.score[0]} : ${G.score[1]}`;
  document.getElementById('endText').innerHTML = `<p>${G.mode.name} · ${MAP.name}<br>${head}</p>${rows}`;
  document.getElementById('end').classList.remove('hidden');
}

// ---------------------------------------------------------------------
//  Человечек сверху (лицом по +X)
// ---------------------------------------------------------------------
function leafy(n, rx, ry, size, seed) {
  const cols = ['#4a5a2e', '#5f6e3a', '#3c4a26', '#6d6a44'];
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2 + seed;
    ctx.fillStyle = cols[i % 4];
    ctx.beginPath(); ctx.arc(Math.cos(a) * rx, Math.sin(a) * ry, size * (0.7 + 0.3 * Math.sin(i * 3.1)), 0, Math.PI * 2); ctx.fill();
  }
}
function drawSoldier(u) {
  const f = F(u), team = u.team, pat = PAT[team];
  const look = team === 0 ? f.look : { head: 'helmet' };
  // ботинки (шаг)
  const step = Math.sin(u.walk) * (Math.hypot(u.vx, u.vy) > 15 ? 5 : 0);
  ctx.fillStyle = '#2a2418';
  ctx.beginPath(); ctx.ellipse(-2 + step, 6, 4.5, 3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(-2 - step, -6, 4.5, 3, 0, 0, Math.PI * 2); ctx.fill();
  // гилли на плечах
  if ((team === 0 && f.ghillie) || u.camoT > 0) leafy(12, 9, 14, 5, u.idx);
  // привод
  const gunLen = f.range > 750 ? 30 : f.mag >= 100 ? 26 : 22;
  ctx.fillStyle = '#1b1b1b'; ctx.fillRect(2, 1, gunLen, 4);
  if (f.mag >= 100) { ctx.fillStyle = '#2b2b2b'; ctx.fillRect(9, 5, 8, 6); }
  if (f.range > 750) { ctx.fillStyle = '#111'; ctx.fillRect(8, 0, 8, 6); }
  if (f.silent) { ctx.fillStyle = '#333'; ctx.fillRect(gunLen - 2, 0.5, 8, 5); }
  // торс в камуфляже
  ctx.fillStyle = pat; ctx.beginPath(); ctx.ellipse(-1, 0, 8, 13, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 1; ctx.stroke();
  // плитник с подсумками
  ctx.fillStyle = VEST[team]; ctx.fillRect(-6, -8, 11, 16);
  ctx.fillStyle = 'rgba(0,0,0,.25)'; for (let i = 0; i < 3; i++) ctx.fillRect(1, -6 + i * 4.5, 3.5, 3.5);
  if (f.medic && team === 0) { ctx.fillStyle = '#e33'; ctx.fillRect(-6, -1, 5, 2); ctx.fillRect(-4.5, -2.5, 2, 5); }
  if (look.antenna) { ctx.strokeStyle = '#111'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(-5, -9); ctx.lineTo(-13, -14); ctx.stroke(); }
  // руки к приводу
  ctx.strokeStyle = pat; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 10); ctx.lineTo(9, 5); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(16, 2); ctx.stroke();
  ctx.lineCap = 'butt';
  ctx.fillStyle = '#3b3828'; ctx.beginPath(); ctx.arc(9, 5, 2.5, 0, Math.PI * 2); ctx.arc(16, 2.5, 2.5, 0, Math.PI * 2); ctx.fill();
  // повязки команды на плечах
  ctx.strokeStyle = TEAM_COLORS[team]; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(-1, 0, 11.5, Math.PI * 1.25, Math.PI * 1.55); ctx.stroke();
  ctx.beginPath(); ctx.arc(-1, 0, 11.5, Math.PI * 0.45, Math.PI * 0.75); ctx.stroke();
  // голова
  if (look.beard) { ctx.fillStyle = look.beard; ctx.beginPath(); ctx.arc(3, 0, 5.5, -0.9, 0.9); ctx.fill(); }
  switch (look.head) {
    case 'helmet':
      ctx.fillStyle = pat; ctx.beginPath(); ctx.arc(0, 0, 7.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = '#222'; ctx.fillRect(4.5, -2, 3, 4); // крепление ПНВ
      break;
    case 'boonie':
      ctx.fillStyle = pat; ctx.beginPath(); ctx.arc(0, 0, 10, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, 6, 0, Math.PI * 2); ctx.stroke();
      leafy(5, 7, 7, 2.5, 1);
      break;
    case 'cap':
      ctx.fillStyle = '#6f6b4e'; ctx.beginPath(); ctx.arc(-0.5, 0, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#5c5940'; ctx.beginPath(); ctx.ellipse(6.5, 0, 4, 6, 0, -Math.PI / 2, Math.PI / 2); ctx.fill();
      break;
    case 'hood':
      leafy(8, 6, 6, 4.5, 0.4);
      ctx.fillStyle = '#4a5a2e'; ctx.beginPath(); ctx.arc(0, 0, 6, 0, Math.PI * 2); ctx.fill();
      break;
    default:
      ctx.fillStyle = SKIN; ctx.beginPath(); ctx.arc(0.5, 0, 6.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = look.hair || '#4a3524'; ctx.beginPath(); ctx.arc(-0.5, 0, 6.5, Math.PI * 0.35, Math.PI * 1.65); ctx.fill();
  }
  if (look.glasses) { ctx.strokeStyle = look.glasses; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0.5, 0, 6.3, -0.8, 0.8); ctx.stroke(); }
  if (look.goggles) { ctx.strokeStyle = '#3a4a3a'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(0, 0, 7.3, -0.9, 0.9); ctx.stroke(); }
  if (look.mask) { ctx.fillStyle = '#3c4634'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 8, -0.7, 0.7); ctx.closePath(); ctx.fill(); }
}

function drawUnit(u, seen) {
  const own = u.team === G.player.team;
  if (u.state === 'out' || (!own && !seen)) return;
  ctx.save();
  ctx.translate(u.x, u.y);
  ctx.globalAlpha = u.state === 'down' ? 0.6 : (own && concealed(u) ? 0.6 : 1);
  const sh = ctx.createRadialGradient(5, 7, 2, 5, 7, 20);
  sh.addColorStop(0, 'rgba(0,0,0,.45)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sh; ctx.beginPath(); ctx.arc(5, 7, 20, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(u.angle);
  ctx.scale(1.25, 1.25);
  drawSoldier(u);
  ctx.rotate(-u.angle);
  // объём: свет сверху-слева, тень снизу-справа
  const lg = ctx.createLinearGradient(-12, -12, 12, 12);
  lg.addColorStop(0, 'rgba(255,245,220,.16)'); lg.addColorStop(0.5, 'rgba(0,0,0,0)'); lg.addColorStop(1, 'rgba(0,0,0,.22)');
  ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.fill();
  if (u.flashT > 0) { ctx.fillStyle = `rgba(255,255,255,${u.flashT * 2.4})`; ctx.beginPath(); ctx.arc(0, 0, 16, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();

  ctx.textAlign = 'center';
  if (u.state === 'down') {
    ctx.fillStyle = '#fff'; ctx.font = 'bold 12px system-ui';
    ctx.fillText('✋ ХИТ', u.x, u.y - 22);
    if (G.cfg.downTime > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(u.x, u.y, UNIT_R + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(u.downT / G.cfg.downTime, 0, 1)); ctx.stroke();
    }
    if (u.reviveP > 0) {
      ctx.strokeStyle = '#7dff8a'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(u.x, u.y, UNIT_R + 10, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (u.reviveP / REVIVE_TIME)); ctx.stroke();
    }
    return;
  }
  ctx.font = '11px system-ui';
  ctx.fillStyle = own ? '#fff' : TEAM_COLORS[u.team];
  if (!u.isPlayer) ctx.fillText(u.name, u.x, u.y - 22);
  if (u.reloadT > 0) { ctx.fillStyle = '#ffd25a'; ctx.fillText('перезарядка', u.x, u.y + 30); }
  else if (u.suppressT > 0 && !own) { ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.fillText('подавлен', u.x, u.y + 30); }
  if (u.buffT > 0 || u.leadT > 0) {
    ctx.strokeStyle = u.leadT > 0 ? 'rgba(125,255,138,.6)' : 'rgba(255,210,90,.7)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(u.x, u.y, UNIT_R + 5, 0, Math.PI * 2); ctx.stroke();
  }
}

function drawDecoy(d) {
  ctx.save(); ctx.translate(d.x, d.y);
  ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.beginPath(); ctx.ellipse(3, 4, 11, 12, 0, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(d.angle);
  ctx.fillStyle = PAT[d.team]; ctx.beginPath(); ctx.ellipse(-1, 0, 8, 13, 0, 0, Math.PI * 2); ctx.fill();
  ['#e33', '#f80', '#fd0', '#3c3', '#39f', '#93f'].forEach((c, i) => {
    const a = Math.PI * 0.5 + i / 5 * Math.PI;
    ctx.fillStyle = c; ctx.beginPath(); ctx.arc(Math.cos(a) * 5.5, Math.sin(a) * 5.5, 3.5, 0, Math.PI * 2); ctx.fill();
  });
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(1, 0, 5.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#e22'; ctx.beginPath(); ctx.arc(6, 0, 2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------------
//  Кадр
// ---------------------------------------------------------------------
function camAxis(target, world, view) {
  return world + 200 <= view ? (world - view) / 2 : clamp(target, -100, world - view + 100);
}

// --- псевдо-3D: точка на высоте h «отклоняется» от центра экрана ---
const CAM_H = 720;
let camCX = 0, camCY = 0;
function proj(x, y, h) { const k = h / CAM_H; return [x + (x - camCX) * k, y + (y - camCY) * k]; }
const BLOCK_COL = {
  forest: { top: '#bdb6a2', side: ['#57524a', '#45413a', '#6a645a', '#3d3a34'], edge: '#ddd6c2' },
  cqb:    { top: '#cfcbc1', side: ['#5d5a54', '#4a4843', '#6e6b64', '#42403b'], edge: '#efebe0' },
};
function drawBlock(o) {
  const h = heightOf(o); if (!h) return;
  const base = [[o.x, o.y], [o.x + o.w, o.y], [o.x + o.w, o.y + o.h], [o.x, o.y + o.h]];
  const top = base.map(([x, y]) => proj(x, y, h));
  const crate = o.type === 'crate';
  const pal = crate ? { top: '#a8814a', side: ['#5e4428', '#4c371f', '#6e5131', '#45321c'], edge: '#c79c66' } : BLOCK_COL[MAP.theme];
  // боковые грани, обращённые к камере; освещённость — по направлению нормали
  const normals = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4, [nx, ny] = normals[i];
    const mx = (base[i][0] + base[j][0]) / 2, my = (base[i][1] + base[j][1]) / 2;
    if (nx * (camCX - mx) + ny * (camCY - my) >= 0) continue;
    // грань темнее у земли (затенение)
    const gr = ctx.createLinearGradient(mx, my, (top[i][0] + top[j][0]) / 2, (top[i][1] + top[j][1]) / 2);
    gr.addColorStop(0, 'rgba(0,0,0,.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.beginPath(); ctx.moveTo(...base[i]); ctx.lineTo(...base[j]); ctx.lineTo(...top[j]); ctx.lineTo(...top[i]); ctx.closePath();
    ctx.fillStyle = pal.side[i]; ctx.fill();
    ctx.fillStyle = gr; ctx.fill();
    if (crate) { // доски
      ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 1;
      for (let k = 1; k < 3; k++) { const t = k / 3; ctx.beginPath(); ctx.moveTo(base[i][0] + (top[i][0] - base[i][0]) * t, base[i][1] + (top[i][1] - base[i][1]) * t); ctx.lineTo(base[j][0] + (top[j][0] - base[j][0]) * t, base[j][1] + (top[j][1] - base[j][1]) * t); ctx.stroke(); }
    }
  }
  // крышка
  ctx.fillStyle = pal.top;
  ctx.beginPath(); top.forEach(p => ctx.lineTo(...p)); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 1; ctx.stroke();
  const [tx, ty] = top[0], tw = top[2][0] - tx, th = top[2][1] - ty;
  if (crate) {
    ctx.strokeStyle = '#5e4524'; ctx.lineWidth = 2.5; ctx.strokeRect(tx + 2, ty + 2, tw - 4, th - 4);
    ctx.beginPath(); ctx.moveTo(tx + 3, ty + 3); ctx.lineTo(tx + tw - 3, ty + th - 3); ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,.15)'; ctx.lineWidth = 1;
    for (let k = 1; k < 4; k++) { ctx.beginPath(); ctx.moveTo(tx, ty + th * k / 4); ctx.lineTo(tx + tw, ty + th * k / 4); ctx.stroke(); }
  } else {
    // кромка-блик и лёгкая фактура бетона
    ctx.strokeStyle = pal.edge; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(tx, ty + th); ctx.lineTo(tx, ty); ctx.lineTo(tx + tw, ty); ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,.25)';
    ctx.beginPath(); ctx.moveTo(tx + tw, ty); ctx.lineTo(tx + tw, ty + th); ctx.lineTo(tx, ty + th); ctx.stroke();
  }
}
function drawSmoke(s) {
  const fade = s.t > s.life - 1.5 ? Math.max(0, (s.life - s.t) / 1.5) : 1;
  for (const p of s.puffs) {
    const a = p.a + s.t * p.sp, d = p.d * s.r * 0.75;
    const x = s.x + Math.cos(a) * d + s.t * 6, y = s.y + Math.sin(a) * d - s.t * 3, r = s.r * (0.45 + 0.35 * p.s);
    const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(222,226,222,${0.42 * fade})`); gr.addColorStop(0.6, `rgba(205,210,205,${0.25 * fade})`); gr.addColorStop(1, 'rgba(200,205,200,0)');
    ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
}

// --- атмосфера: листья в лесу, пыль в здании ---
function updateAmbient(dt) {
  G.amb = G.amb || [];
  const want = MAP.theme === 'forest' ? 26 : 40;
  while (G.amb.length < want) G.amb.push({ x: rand(0, VW), y: rand(-VH, VH), s: rand(0.5, 1.2), ph: rand(0, 6) });
  for (const p of G.amb) {
    if (MAP.theme === 'forest') { p.x += (18 + Math.sin(G.clock + p.ph) * 20) * dt * p.s; p.y += 28 * dt * p.s; }
    else { p.x += Math.sin(G.clock * 0.3 + p.ph) * 6 * dt; p.y += Math.cos(G.clock * 0.2 + p.ph) * 5 * dt; }
    if (p.y > VH + 10) { p.y = -10; p.x = rand(0, VW); }
    if (p.x > VW + 10) p.x = -10;
  }
}
function drawAmbient() {
  for (const p of G.amb || []) {
    if (MAP.theme === 'forest') {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(G.clock * 2 * p.s + p.ph);
      ctx.fillStyle = `rgba(${150 + p.s * 50 | 0},${110 + p.s * 30 | 0},40,.75)`;
      ctx.beginPath(); ctx.ellipse(0, 0, 4 * p.s, 2 * p.s, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    } else {
      ctx.fillStyle = `rgba(255,245,220,${0.12 + 0.1 * Math.sin(G.clock + p.ph)})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, 1.2 * p.s, 0, Math.PI * 2); ctx.fill();
    }
  }
}

// --- пост-обработка: виньетка и зерно (готовим один раз) ---
let vignette = null, vigKey = '';
const grain = document.createElement('canvas');
(function makeGrain() {
  grain.width = grain.height = 160;
  const g = grain.getContext('2d'), d = g.createImageData(160, 160);
  for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 18; }
  g.putImageData(d, 0, 0);
})();
let grainPat = null;
function drawPost() {
  const key = VW + 'x' + VH;
  if (key !== vigKey) {
    vigKey = key; vignette = document.createElement('canvas'); vignette.width = VW; vignette.height = VH;
    const g = vignette.getContext('2d'), r = Math.hypot(VW, VH) / 2;
    const gr = g.createRadialGradient(VW / 2, VH / 2, r * 0.45, VW / 2, VH / 2, r);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,.55)');
    g.fillStyle = gr; g.fillRect(0, 0, VW, VH);
  }
  ctx.drawImage(vignette, 0, 0, VW, VH);
  if (!grainPat) grainPat = ctx.createPattern(grain, 'repeat');
  ctx.save(); ctx.translate(rand(0, 160), rand(0, 160)); ctx.fillStyle = grainPat; ctx.fillRect(-160, -160, VW + 320, VH + 320); ctx.restore();
  // лёгкая цветокоррекция: тёплый свет, холодные тени
  ctx.fillStyle = MAP.theme === 'forest' ? 'rgba(255,200,120,.04)' : 'rgba(120,170,255,.04)'; ctx.fillRect(0, 0, VW, VH);
}

// --- прицел ---
function drawCrosshair() {
  const P = G.player;
  if (G.demo || P.state !== 'alive') { canvas.style.cursor = G.demo ? 'default' : 'crosshair'; return; }
  canvas.style.cursor = 'none';
  const f = F(P), moving = Math.hypot(P.vx, P.vy) > 20 ? 0.03 : 0;
  const spread = (f.spread + moving + (P.suppressT > 0 ? 0.08 : 0)) * (P.leadT > 0 ? 0.6 : 1);
  const d = Math.hypot(mouse.x - (P.x - cam.x) * ZOOM, mouse.y - (P.y - cam.y) * ZOOM);
  const gap = 5 + d * Math.tan(spread);
  const { x, y } = mouse;
  ctx.strokeStyle = P.reloadT > 0 ? '#ffd25a' : 'rgba(255,255,255,.9)'; ctx.lineWidth = 2;
  ctx.shadowColor = 'rgba(0,0,0,.8)'; ctx.shadowBlur = 3;
  ctx.beginPath();
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x + dx * gap, y + dy * gap); ctx.lineTo(x + dx * (gap + 8), y + dy * (gap + 8)); }
  ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.fillRect(x - 1, y - 1, 2, 2);
  if (G.hitMark > 0) {
    ctx.strokeStyle = `rgba(255,90,60,${G.hitMark * 4})`; ctx.lineWidth = 2.5;
    ctx.beginPath(); for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { ctx.moveTo(x + dx * 6, y + dy * 6); ctx.lineTo(x + dx * 13, y + dy * 13); } ctx.stroke();
  }
  if (P.reloadT > 0) { // кольцо перезарядки
    ctx.strokeStyle = '#ffd25a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, y, gap + 14, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - P.reloadT / f.reload)); ctx.stroke();
  }
  ctx.shadowBlur = 0;
}

function render() {
  const P = G.player;
  ZOOM = MAP.theme === 'cqb' ? 1.45 : 1.25;
  const VWz = VW / ZOOM, VHz = VH / ZOOM;
  let focus;
  if (G.demo) {
    // демо за меню: камера медленно плывёт за случайным бойцом
    G.demoT = (G.demoT || 0) - 1 / 60;
    if (!G.demoFocus || G.demoT <= 0 || G.demoFocus.state !== 'alive') { const al = G.units.filter(u => u.state === 'alive'); G.demoFocus = al[Math.random() * al.length | 0] || P; G.demoT = 8; }
    focus = { x: G.demoFocus.x - VWz / 2, y: G.demoFocus.y - VHz / 2 };
  } else {
    const w = toWorld(mouse.x, mouse.y), look = F(P).range > 750 ? 0.45 : 0.28;
    focus = { x: P.x + (w.x - P.x) * look - VWz / 2, y: P.y + (w.y - P.y) * look - VHz / 2 };
  }
  const tx = camAxis(focus.x, WORLD.w, VWz), ty = camAxis(focus.y, WORLD.h, VHz);
  const k = G.demo ? 0.02 : 0.15;
  cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k;
  const shx = rand(-G.shake, G.shake), shy = rand(-G.shake, G.shake);
  camCX = cam.x + VWz / 2; camCY = cam.y + VHz / 2;
  const seeAll = !G.cfg.fog || G.demo;
  const fogOn = !seeAll && P.state !== 'out';
  const playerSees = e => seeAll || G.reveal[P.team] > 0 || (P.state === 'out' ? G.visible[P.team].has(e) : canSee(P, e));
  const time = G.clock || 0;

  const WT_ = () => ctx.setTransform(DPR * ZOOM, 0, 0, DPR * ZOOM, DPR * ZOOM * (-cam.x + shx), DPR * ZOOM * (-cam.y + shy));
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = '#0d100b'; ctx.fillRect(0, 0, VW, VH);
  ctx.save();
  WT_();
  ctx.drawImage(ground, 0, 0);

  // точки захвата: светящееся кольцо и флагшток
  for (const f of G.flags) {
    const col = f.owner === -1 ? '255,255,255' : f.owner === 0 ? '255,138,31' : '63,160,255';
    const gr = ctx.createRadialGradient(f.x, f.y, FLAG_R * 0.3, f.x, f.y, FLAG_R);
    gr.addColorStop(0, `rgba(${col},.02)`); gr.addColorStop(1, `rgba(${col},.2)`);
    ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(f.x, f.y, FLAG_R, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = `rgba(${col},.35)`; ctx.lineWidth = 2; ctx.setLineDash([10, 8]); ctx.lineDashOffset = -time * 20;
    ctx.beginPath(); ctx.arc(f.x, f.y, FLAG_R, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    ctx.strokeStyle = f.prog >= 0 ? TEAM_COLORS[0] : TEAM_COLORS[1]; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(f.x, f.y, FLAG_R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.abs(f.prog) / 100, f.prog < 0); ctx.stroke();
  }

  // манекены и бойцы
  for (const d of G.decoys) if (d.team === P.team || seeAll || (inViewCone(P, d.x, d.y) && lineClear(P.x, P.y, d.x, d.y))) drawDecoy(d);
  for (const u of G.units) drawUnit(u, u.team === P.team || playerSees(u));

  // шары со светящимся следом
  ctx.globalCompositeOperation = 'lighter';
  for (const b of G.bullets) {
    ctx.strokeStyle = b.team === 0 ? 'rgba(255,200,140,.4)' : 'rgba(150,200,255,.4)'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(b.x - b.vx * 0.035, b.y - b.vy * 0.035); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#fff';
  for (const b of G.bullets) { ctx.beginPath(); ctx.arc(b.x, b.y, 2, 0, Math.PI * 2); ctx.fill(); }

  // эффекты у земли
  for (const f of G.fx) {
    const q = f.t / f.life;
    if (f.kind === 'puff') {
      const r = f.r * (1 + q * 2);
      ctx.fillStyle = MAP.theme === 'cqb' ? `rgba(190,185,170,${0.35 * (1 - q)})` : `rgba(170,160,130,${0.3 * (1 - q)})`;
      ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, Math.PI * 2); ctx.fill();
    } else if (f.kind === 'spark') { ctx.fillStyle = `rgba(255,240,200,${1 - q})`; ctx.fillRect(f.x - 1.5, f.y - 1.5, 3, 3); }
  }

  // кусты поверх бойцов: качаются на ветру и шуршат
  for (const b of BUSHES) {
    const sway = Math.sin(time * 1.3 + b.x * 0.01) * 0.03 + Math.sin(time * 25) * 0.06 * b.rustle;
    ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(sway);
    ctx.drawImage(b.sprite, -b.sprite.width / 2, -b.sprite.height / 2); ctx.restore();
  }
  for (const u of G.units) if (u.team === P.team && u.state === 'alive' && concealed(u)) {
    ctx.strokeStyle = u.isPlayer ? 'rgba(255,255,255,.7)' : 'rgba(255,138,31,.6)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(u.x, u.y, UNIT_R + 2, 0, Math.PI * 2); ctx.stroke();
  }

  // объёмные стены и ящики (ближние к центру экрана — первыми)
  const blocks = OBST.filter(o => o.type !== 'tree' && o.x + o.w > cam.x - 200 && o.x < cam.x + VWz + 200 && o.y + o.h > cam.y - 200 && o.y < cam.y + VHz + 200);
  blocks.sort((a, b) => Math.hypot(a.x + a.w / 2 - camCX, a.y + a.h / 2 - camCY) - Math.hypot(b.x + b.w / 2 - camCX, b.y + b.h / 2 - camCY));
  for (const o of blocks) drawBlock(o);

  // буквы точек — над стенами
  for (const f of G.flags) {
    ctx.font = 'bold 28px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillText(f.name, f.x + 2, f.y + 2);
    ctx.fillStyle = f.owner === -1 ? 'rgba(255,255,255,.9)' : TEAM_COLORS[f.owner]; ctx.fillText(f.name, f.x, f.y);
    ctx.textBaseline = 'alphabetic';
  }

  // гранаты в полёте
  for (const g of G.grenades) {
    const q = g.t / g.life, h = Math.sin(q * Math.PI) * 60;
    const [gx, gy] = proj(g.x, g.y, h);
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.arc(g.x + 3, g.y + 4, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = g.kind === 'smoke' ? '#ccc' : '#556b2f'; ctx.beginPath(); ctx.arc(gx, gy, 5, 0, Math.PI * 2); ctx.fill();
  }

  // кроны деревьев с параллаксом
  for (const t of TREES) {
    if (t.x + t.r < cam.x - 150 || t.x - t.r > cam.x + VWz + 150 || t.y + t.r < cam.y - 150 || t.y - t.r > cam.y + VHz + 150) continue;
    const [cx, cy] = proj(t.x, t.y, t.h);
    const sway = Math.sin(time * 0.8 + t.x) * 0.025;
    ctx.save(); ctx.globalAlpha = t.alpha; ctx.translate(cx, cy); ctx.rotate(sway);
    const sc = 1 + t.h / CAM_H;
    ctx.scale(sc, sc);
    ctx.drawImage(t.sprite, -t.sprite.width / 2, -t.sprite.height / 2);
    ctx.restore();
  }

  // дым и вспышки — поверх всего
  for (const sm of G.smokes) drawSmoke(sm);
  ctx.globalCompositeOperation = 'lighter';
  for (const f of G.fx) {
    const q = f.t / f.life;
    if (f.kind === 'flash') {
      const r = f.big ? 22 : 14, gr = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r);
      gr.addColorStop(0, `rgba(255,240,200,${0.9 * (1 - q)})`); gr.addColorStop(1, 'rgba(255,170,60,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, Math.PI * 2); ctx.fill();
    } else if (f.kind === 'ping') { ctx.strokeStyle = `rgba(255,138,31,${1 - q})`; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(f.x, f.y, q * 1400, 0, Math.PI * 2); ctx.stroke(); }
    else if (f.kind === 'ring') { ctx.strokeStyle = `rgba(255,240,200,${1 - q})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(f.x, f.y, q * f.r, 0, Math.PI * 2); ctx.stroke(); }
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();

  // туман: мягкий, в половинном разрешении, с размытыми краями конуса
  if (fogOn) {
    const poly = viewPolygon(P);
    const FW = Math.ceil(VW / 2), FH = Math.ceil(VH / 2);
    if (fogC.width !== FW || fogC.height !== FH) { fogC.width = FW; fogC.height = FH; }
    fctx.setTransform(0.5 * ZOOM, 0, 0, 0.5 * ZOOM, 0, 0);
    fctx.globalCompositeOperation = 'source-over';
    fctx.filter = 'none';
    fctx.clearRect(0, 0, VWz, VHz);
    fctx.fillStyle = 'rgba(3,6,10,.66)'; fctx.fillRect(0, 0, VWz, VHz);
    fctx.globalCompositeOperation = 'destination-out';
    if ('filter' in fctx) fctx.filter = 'blur(3px)';
    fctx.beginPath();
    for (const [x, y] of poly) fctx.lineTo(x - cam.x + shx, y - cam.y + shy);
    fctx.closePath(); fctx.fill();
    fctx.filter = 'none';
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(fogC, 0, 0, VW, VH);
    // тёплый «свет» в конусе
    ctx.save(); WT_();
    const lg = ctx.createRadialGradient(P.x, P.y, 20, P.x, P.y, F(P).view);
    lg.addColorStop(0, 'rgba(255,230,170,.10)'); lg.addColorStop(1, 'rgba(255,230,170,0)');
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = lg; ctx.beginPath(); for (const [x, y] of poly) ctx.lineTo(x, y); ctx.closePath(); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
  }

  // поверх тумана: «ХИТ!» (его слышно) и метки разведки
  ctx.save();
  WT_();
  for (const t of G.texts) {
    const q = t.t / t.life, sc = q < 0.15 ? 0.6 + q / 0.15 * 0.6 : 1.2 - Math.min(0.2, (q - 0.15));
    ctx.save(); ctx.translate(t.x, t.y - q * 28); ctx.scale(sc, sc);
    ctx.globalAlpha = 1 - q * q; ctx.font = '900 20px system-ui'; ctx.textAlign = 'center';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.strokeText(t.text, 0, 0);
    ctx.fillStyle = t.color; ctx.fillText(t.text, 0, 0); ctx.restore();
  }
  if (G.reveal[P.team] > 0 && !G.demo) for (const u of G.units) if (u.team !== P.team && u.state === 'alive') {
    const bob = Math.sin(time * 6) * 3;
    ctx.fillStyle = 'rgba(255,60,60,.9)';
    ctx.beginPath(); ctx.moveTo(u.x - 8, u.y - 40 + bob); ctx.lineTo(u.x + 8, u.y - 40 + bob); ctx.lineTo(u.x, u.y - 30 + bob); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

  drawAmbient();
  drawPost();
  if (!G.demo) { drawHUD(); drawCrosshair(); }
}

function roundRect(x, y, w, h, r) { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); }

function drawHUD() {
  const P = G.player, f = F(P);
  ctx.textBaseline = 'alphabetic';
  const cx = VW / 2;
  // счёт
  ctx.fillStyle = 'rgba(10,12,8,.75)'; roundRect(cx - 190, 10, 380, 58, 8); ctx.fill();
  ctx.font = 'bold 26px system-ui'; ctx.textAlign = 'right'; ctx.fillStyle = TEAM_COLORS[0]; ctx.fillText(`TGT ${G.score[0]}`, cx - 60, 46);
  ctx.textAlign = 'left'; ctx.fillStyle = TEAM_COLORS[1]; ctx.fillText(`${G.score[1]} ПРОТ`, cx + 60, 46);
  ctx.textAlign = 'center'; ctx.fillStyle = '#ddd'; ctx.font = '14px system-ui';
  const t = Math.max(0, G.time);
  ctx.fillText(t === Infinity ? '∞' : `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`, cx, 30);
  G.flags.forEach((fl, i) => {
    const x = cx + (i - (G.flags.length - 1) / 2) * 24;
    ctx.fillStyle = fl.owner === -1 ? '#666' : TEAM_COLORS[fl.owner]; ctx.fillRect(x - 9, 40, 18, 18);
    ctx.fillStyle = '#111'; ctx.font = 'bold 12px system-ui'; ctx.fillText(fl.name, x, 54);
  });
  ctx.fillStyle = '#9aa18c'; ctx.font = '11px system-ui';
  ctx.fillText(G.cfg.mode === 'milsim' ? `${G.mode.name}: бойцов в строю` : `${G.mode.name} · до ${G.cfg.target} ${G.mode.unit}`, cx, 82);

  // панель бойца
  const y0 = VH - 92;
  ctx.fillStyle = 'rgba(10,12,8,.8)'; roundRect(12, y0, 360, 80, 8); ctx.fill();
  ctx.textAlign = 'left'; ctx.fillStyle = TEAM_COLORS[0]; ctx.font = 'bold 18px system-ui';
  ctx.fillText(`${P.name} · ${f.role}`, 24, y0 + 24);
  ctx.fillStyle = '#9aa18c'; ctx.font = '12px system-ui'; ctx.fillText(f.weapon, 24, y0 + 42);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 26px system-ui';
  const ammoTxt = P.reloadT > 0 ? '…' : `${P.ammo}`;
  ctx.fillText(ammoTxt, 24, y0 + 72);
  const aw = ctx.measureText(ammoTxt).width;
  ctx.font = '14px system-ui'; ctx.fillStyle = '#9aa18c'; ctx.fillText(`/ ${f.mag}`, 30 + aw, y0 + 72);
  const ax = 205, ay = y0 + 50, ready = P.abilityCD <= 0;
  ctx.fillStyle = ready ? TEAM_COLORS[0] : '#3a3f33'; roundRect(ax, ay, 155, 24, 5); ctx.fill();
  if (!ready) { ctx.fillStyle = 'rgba(255,138,31,.5)'; roundRect(ax, ay, 155 * (1 - P.abilityCD / f.cd), 24, 5); ctx.fill(); }
  ctx.fillStyle = ready ? '#111' : '#ddd'; ctx.font = 'bold 13px system-ui'; ctx.textAlign = 'center';
  ctx.fillText(`[Q] ${f.ability}${ready ? '' : ' ' + Math.ceil(P.abilityCD)}`, ax + 77, ay + 17);
  if (P.camoT > 0) { ctx.fillStyle = '#9fd27a'; ctx.font = '12px system-ui'; ctx.fillText(`маскировка ${P.camoT.toFixed(0)} с`, ax + 77, ay - 6); }

  // команда
  ctx.textAlign = 'left';
  G.units.filter(u => u.team === 0).forEach((u, i) => {
    const y = 110 + i * 22;
    ctx.fillStyle = 'rgba(10,12,8,.6)'; ctx.fillRect(12, y - 15, 220, 20);
    ctx.fillStyle = u.state === 'alive' ? '#7dff8a' : u.state === 'down' ? '#ffd25a' : '#ff5b5b';
    ctx.beginPath(); ctx.arc(24, y - 5, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ddd'; ctx.font = '12px system-ui';
    const st = u.state === 'alive' ? '' : u.state === 'down' ? ` ✋ ${Math.ceil(u.downT)}с` : u.outT === Infinity ? ' выбыл' : ' мертвятник';
    ctx.fillText(`${u.name} (${F(u).role})${st}`, 34, y);
  });

  // лента событий
  ctx.textAlign = 'right'; ctx.font = '13px system-ui';
  const feedY = 40 + 200 * WORLD.h / WORLD.w;
  G.feed.forEach((fd, i) => { ctx.globalAlpha = Math.min(1, fd.t); ctx.fillStyle = fd.color; ctx.fillText(fd.text, VW - 16, feedY + i * 18); });
  ctx.globalAlpha = 1;

  drawMinimap();

  ctx.textAlign = 'center';
  if (P.state === 'down') {
    ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillRect(0, VH / 2 - 50, VW, 90);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 30px system-ui'; ctx.fillText('ХИТ! Подними руку ✋', VW / 2, VH / 2 - 12);
    ctx.font = '16px system-ui'; ctx.fillText(`Ждите медика: ${P.downT.toFixed(1)} с · [Пробел] — уйти в мертвятник`, VW / 2, VH / 2 + 20);
  } else if (P.state === 'out') {
    ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillRect(0, VH / 2 - 40, VW, 70);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 24px system-ui';
    ctx.fillText(P.outT === Infinity ? 'Вы выбыли. Команда продолжает бой…' : `Мертвятник… выход через ${P.outT.toFixed(1)} с`, VW / 2, VH / 2);
  }
  if (G.reveal[0] > 0) { ctx.fillStyle = TEAM_COLORS[0]; ctx.font = 'bold 14px system-ui'; ctx.fillText(`РАЗВЕДКА: противник отмечен (${G.reveal[0].toFixed(0)} с)`, VW / 2, 104); }
  if (G.paused) {
    ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(0, 0, VW, VH);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 36px system-ui'; ctx.fillText('ПАУЗА', VW / 2, VH / 2);
    ctx.font = '16px system-ui'; ctx.fillText('Esc — продолжить', VW / 2, VH / 2 + 30);
  }
}

function drawMinimap() {
  const mw = 200, mh = mw * WORLD.h / WORLD.w, x0 = VW - mw - 14, y0 = 14, s = mw / WORLD.w;
  ctx.fillStyle = 'rgba(10,12,8,.75)'; ctx.fillRect(x0 - 4, y0 - 4, mw + 8, mh + 8);
  ctx.fillStyle = MAP.theme === 'cqb' ? '#4a4a46' : '#34402a'; ctx.fillRect(x0, y0, mw, mh);
  ctx.fillStyle = '#999'; for (const o of OBST) ctx.fillRect(x0 + o.x * s, y0 + o.y * s, Math.max(1, o.w * s), Math.max(1, o.h * s));
  ctx.fillStyle = '#1f3d18'; for (const b of BUSHES) { ctx.beginPath(); ctx.arc(x0 + b.x * s, y0 + b.y * s, b.r * s, 0, Math.PI * 2); ctx.fill(); }
  for (const f of G.flags) { ctx.strokeStyle = f.owner === -1 ? '#bbb' : TEAM_COLORS[f.owner]; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x0 + f.x * s, y0 + f.y * s, FLAG_R * s, 0, Math.PI * 2); ctx.stroke(); }
  for (const u of G.units) {
    if (u.state === 'out') continue;
    if (u.team !== G.player.team && !G.visible[G.player.team].has(u)) continue;
    ctx.fillStyle = u.isPlayer ? '#fff' : TEAM_COLORS[u.team];
    ctx.beginPath(); ctx.arc(x0 + u.x * s, y0 + u.y * s, u.isPlayer ? 3.5 : 2.5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 1; ctx.strokeRect(x0 + cam.x * s, y0 + cam.y * s, VW / ZOOM * s, VH / ZOOM * s);
}

// ---------------------------------------------------------------------
//  Меню: настройки матча и выбор бойца
// ---------------------------------------------------------------------
function buildMenu() {
  const settingsEl = document.getElementById('settings');
  const descEl = document.getElementById('modeDesc');
  const showDesc = () => { descEl.textContent = `${MODES[SETTINGS.mode].desc} ${MAPS[SETTINGS.map].name}: ${MAPS[SETTINGS.map].desc}`; };
  for (const [key, [label, opts]] of Object.entries(SETTING_FIELDS)) {
    const wrap = document.createElement('label');
    const span = document.createElement('span'); span.textContent = label; wrap.appendChild(span);
    const sel = document.createElement('select');
    for (const [v, text] of opts) {
      const o = document.createElement('option');
      o.value = String(v); o.textContent = text; o.selected = SETTINGS[key] === v;
      sel.appendChild(o);
    }
    sel.onchange = () => {
      SETTINGS[key] = opts.find(([v]) => String(v) === sel.value)[0]; saveSettings(); showDesc();
      if (key === 'map' && G && G.demo) G = null; // фон меню показывает выбранную карту
    };
    wrap.appendChild(sel);
    settingsEl.appendChild(wrap);
  }
  showDesc();

  const cardsEl = document.getElementById('cards');
  FIGHTER_ORDER.forEach(id => {
    const f = FIGHTERS[id];
    const el = document.createElement('div');
    el.className = 'card';
    el.innerHTML = `<img class="portrait" src="assets/portraits/${id}.png" alt="" onerror="this.remove()">
      <div class="role">${f.role}</div><h3>«${f.callsign}»</h3><div class="w">${f.weapon}</div>
      <div class="ab"><b>Q · ${f.ability}:</b> ${f.abilityDesc}</div>
      <div class="ab"><b>Пассивно:</b> ${f.passive}</div>`;
    el.onclick = () => { newGame(id); document.getElementById('menu').classList.add('hidden'); sfx('ability', 0.08); };
    cardsEl.appendChild(el);
  });
  document.getElementById('again').onclick = () => {
    document.getElementById('end').classList.add('hidden');
    document.getElementById('menu').classList.remove('hidden');
    G = null; // за меню снова пойдёт демо-бой
  };
}
buildMenu();

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!G) startDemo();
  if (G) { update(dt); if (G) render(); }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// для отладки и автотестов
window.__tgt = { get G() { return G; }, newGame, update, render, SETTINGS };
