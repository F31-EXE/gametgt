'use strict';
// =====================================================================
//  TGT: Страйкбол — прототип тактического шутера с видом сверху
// =====================================================================

// ---------------------------------------------------------------------
//  Бойцы команды TGT. Позывные можно заменить на реальные.
// ---------------------------------------------------------------------
const CLASSES = {
  assault: {
    callsign: 'Рысь', role: 'Штурмовик', weapon: 'M4 (AEG), авто',
    speed: 175, rof: 0.095, spread: 0.06, bbSpeed: 560, range: 520, mag: 30, reload: 1.7,
    ability: 'Рывок', abilityDesc: 'Резкий бросок вперёд + ускоренный огонь на 3 с.', cd: 7,
    passive: 'Быстрая перезарядка, лучшая мобильность.', color: '#6f7d4f',
  },
  sniper: {
    callsign: 'Сова', role: 'Снайпер', weapon: 'VSR-10, болтовка',
    speed: 150, rof: 0.85, spread: 0.008, bbSpeed: 900, range: 950, mag: 10, reload: 2.4,
    ability: 'Разведка', abilityDesc: 'Подсвечивает всех противников для команды на 6 с.', cd: 16,
    passive: 'Гилли: неподвижный в кустах почти невидим.', color: '#5d6b3a',
  },
  mg: {
    callsign: 'Гром', role: 'Пулемётчик', weapon: 'M249, бункер 150',
    speed: 135, rof: 0.07, spread: 0.11, bbSpeed: 520, range: 580, mag: 150, reload: 3.8,
    ability: 'Шквал', abilityDesc: '4 с двойного темпа; шары рядом с врагом подавляют его.', cd: 14,
    passive: 'Огромный бункер, подавление огнём.', color: '#7a6f4c',
  },
  medic: {
    callsign: 'Док', role: 'Медик', weapon: 'MP5, авто',
    speed: 165, rof: 0.11, spread: 0.08, bbSpeed: 500, range: 460, mag: 40, reload: 1.5,
    ability: 'Дым', abilityDesc: 'Дымовая граната: блокирует обзор на 8 с.', cd: 12,
    passive: 'Возвращает «хитованных» союзников в игру (подойти вплотную).', color: '#556b55',
  },
};
const CLASS_ORDER = ['assault', 'sniper', 'mg', 'medic'];

// ---------------------------------------------------------------------
//  Константы
// ---------------------------------------------------------------------
const WORLD = { w: 2400, h: 1500 };
const UNIT_R = 14;
const CELL = 30;
const DOWN_TIME = 10;      // сколько ждём медика после хита
const RESPAWN_TIME = 3;    // сколько «сидим» в мертвятнике
const REVIVE_TIME = 1.5;
const FLAG_R = 75;
const WIN_SCORE = 300;
const MATCH_TIME = 6 * 60;
const TEAM_COLORS = ['#ff8a1f', '#3fa0ff'];
const TEAM_NAMES = ['TGT', 'Противник'];
const SPAWNS = [{ x: 140, y: 750 }, { x: WORLD.w - 140, y: 750 }];

// ---------------------------------------------------------------------
//  Карта: левая половина, правая — зеркало (честный баланс)
// ---------------------------------------------------------------------
const OBST = [];
const BUSHES = [];
function addRect(x, y, w, h, type) {
  OBST.push({ x, y, w, h, type });
  OBST.push({ x: WORLD.w - x - w, y, w, h, type });
}
function addBush(x, y, r) {
  BUSHES.push({ x, y, r });
  BUSHES.push({ x: WORLD.w - x, y, r });
}
(function buildMap() {
  // база
  addRect(260, 560, 30, 120, 'wall'); addRect(260, 820, 30, 120, 'wall');
  addRect(80, 520, 140, 24, 'wall'); addRect(80, 956, 140, 24, 'wall');
  // подходы
  addRect(420, 300, 160, 30, 'wall'); addRect(420, 1170, 160, 30, 'wall');
  addRect(500, 650, 50, 50, 'crate'); addRect(470, 800, 50, 50, 'crate');
  addRect(650, 160, 40, 220, 'wall'); addRect(650, 1120, 40, 220, 'wall');
  addRect(700, 560, 120, 40, 'wall'); addRect(700, 900, 120, 40, 'wall');
  // точка A/C — руины
  addRect(880, 120, 40, 140, 'wall'); addRect(880, 1240, 40, 140, 'wall');
  addRect(980, 330, 60, 60, 'crate'); addRect(980, 1110, 60, 60, 'crate');
  // центр
  addRect(1000, 620, 50, 50, 'crate'); addRect(1000, 830, 50, 50, 'crate');
  addRect(1120, 520, 80, 30, 'wall'); addRect(1120, 950, 80, 30, 'wall');
  addRect(1170, 700, 30, 100, 'crate');
  // граница-лес
  addBush(380, 480, 55); addBush(380, 1020, 55);
  addBush(600, 470, 45); addBush(600, 1030, 45);
  addBush(820, 300, 60); addBush(820, 1200, 60);
  addBush(780, 750, 70);
  addBush(1080, 220, 50); addBush(1080, 1280, 50);
  addBush(950, 520, 40); addBush(950, 980, 40);
  addBush(300, 200, 70); addBush(300, 1300, 70);
})();
const FLAG_DEFS = [
  { name: 'A', x: 1200, y: 230 },
  { name: 'B', x: 1200, y: 750 },
  { name: 'C', x: 1200, y: 1270 },
];

// ---------------------------------------------------------------------
//  Утилиты
// ---------------------------------------------------------------------
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

function segRect(x1, y1, x2, y2, r) {
  // Liang–Barsky
  let t0 = 0, t1 = 1;
  const dx = x2 - x1, dy = y2 - y1;
  const p = [-dx, dx, -dy, dy];
  const q = [x1 - r.x, r.x + r.w - x1, y1 - r.y, r.y + r.h - y1];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return false; }
    else {
      const t = q[i] / p[i];
      if (p[i] < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
      else { if (t < t0) return false; if (t < t1) t1 = t; }
    }
  }
  return true;
}
function segCircle(x1, y1, x2, y2, cx, cy, r) {
  const dx = x2 - x1, dy = y2 - y1;
  const l2 = dx * dx + dy * dy || 1;
  const t = clamp(((cx - x1) * dx + (cy - y1) * dy) / l2, 0, 1);
  const px = x1 + t * dx, py = y1 + t * dy;
  return (px - cx) ** 2 + (py - cy) ** 2 < r * r;
}
function pointInRect(x, y, r, pad = 0) {
  return x > r.x - pad && x < r.x + r.w + pad && y > r.y - pad && y < r.y + r.h + pad;
}
function inBush(u) { return BUSHES.some(b => (u.x - b.x) ** 2 + (u.y - b.y) ** 2 < (b.r * 0.85) ** 2); }

// ---------------------------------------------------------------------
//  Навигационная сетка + A*
// ---------------------------------------------------------------------
const COLS = Math.ceil(WORLD.w / CELL), ROWS = Math.ceil(WORLD.h / CELL);
const blocked = new Uint8Array(COLS * ROWS);
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
  const x = c * CELL + CELL / 2, y = r * CELL + CELL / 2;
  if (OBST.some(o => pointInRect(x, y, o, UNIT_R + 4))) blocked[r * COLS + c] = 1;
}
function cellOf(x, y) { return [clamp(Math.floor(x / CELL), 0, COLS - 1), clamp(Math.floor(y / CELL), 0, ROWS - 1)]; }
function nearestFree(c, r) {
  if (!blocked[r * COLS + c]) return [c, r];
  for (let rad = 1; rad < 6; rad++)
    for (let dr = -rad; dr <= rad; dr++) for (let dc = -rad; dc <= rad; dc++) {
      const cc = c + dc, rr = r + dr;
      if (cc >= 0 && rr >= 0 && cc < COLS && rr < ROWS && !blocked[rr * COLS + cc]) return [cc, rr];
    }
  return [c, r];
}
function findPath(sx, sy, tx, ty) {
  let [sc, sr] = nearestFree(...cellOf(sx, sy));
  let [tc, tr] = nearestFree(...cellOf(tx, ty));
  const start = sr * COLS + sc, goal = tr * COLS + tc;
  const g = new Float32Array(COLS * ROWS).fill(Infinity);
  const came = new Int32Array(COLS * ROWS).fill(-1);
  const closed = new Uint8Array(COLS * ROWS);
  const heap = []; // [f, idx]
  const push = (f, i) => { heap.push([f, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  const h = i => { const c = i % COLS, r = (i / COLS) | 0; const dx = Math.abs(c - tc), dy = Math.abs(r - tr); return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy); };
  g[start] = 0; push(h(start), start);
  let iter = 0;
  while (heap.length && iter++ < 6000) {
    const [, cur] = pop();
    if (cur === goal) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    const c = cur % COLS, r = (cur / COLS) | 0;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const nc = c + dc, nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue;
      const ni = nr * COLS + nc;
      if (blocked[ni]) continue;
      if (dr && dc && (blocked[r * COLS + nc] || blocked[nr * COLS + c])) continue;
      const ng = g[cur] + (dr && dc ? Math.SQRT2 : 1);
      if (ng < g[ni]) { g[ni] = ng; came[ni] = cur; push(ng + h(ni), ni); }
    }
  }
  if (came[goal] === -1 && goal !== start) return [{ x: tx, y: ty }];
  const path = [];
  for (let i = goal; i !== -1 && i !== start; i = came[i]) path.push({ x: (i % COLS) * CELL + CELL / 2, y: ((i / COLS) | 0) * CELL + CELL / 2 });
  path.reverse();
  return path;
}

// ---------------------------------------------------------------------
//  Звук (синтез, без файлов)
// ---------------------------------------------------------------------
let actx = null;
function sfx(type, vol = 0.15) {
  try {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    const t = actx.currentTime;
    const o = actx.createOscillator(), g = actx.createGain();
    o.connect(g); g.connect(actx.destination);
    if (type === 'shot') { o.type = 'square'; o.frequency.setValueAtTime(320, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.05); g.gain.setValueAtTime(vol * 0.4, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.06); o.stop(t + 0.07); }
    else if (type === 'bolt') { o.type = 'sawtooth'; o.frequency.setValueAtTime(600, t); o.frequency.exponentialRampToValueAtTime(120, t + 0.12); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.13); o.stop(t + 0.14); }
    else if (type === 'hit') { o.type = 'triangle'; o.frequency.setValueAtTime(900, t); o.frequency.setValueAtTime(600, t + 0.08); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25); o.stop(t + 0.26); }
    else if (type === 'ability') { o.type = 'sine'; o.frequency.setValueAtTime(300, t); o.frequency.exponentialRampToValueAtTime(900, t + 0.2); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3); o.stop(t + 0.31); }
    else if (type === 'flag') { o.type = 'sine'; o.frequency.setValueAtTime(520, t); o.frequency.setValueAtTime(780, t + 0.12); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35); o.stop(t + 0.36); }
    o.start(t);
  } catch (e) { /* без звука */ }
}

// ---------------------------------------------------------------------
//  Состояние игры
// ---------------------------------------------------------------------
let G = null;

function makeUnit(team, cls, name, isPlayer, idx) {
  const c = CLASSES[cls];
  const sp = SPAWNS[team];
  return {
    team, cls, name, isPlayer, idx,
    x: sp.x + rand(-30, 30), y: sp.y + (idx - 1.5) * 50, angle: team === 0 ? 0 : Math.PI,
    vx: 0, vy: 0,
    state: 'alive', downT: 0, outT: 0, reviveP: 0,
    ammo: c.mag, reloadT: 0, fireCD: 0, abilityCD: rand(1, 4), buffT: 0, dashT: 0, dashDir: 0,
    revealT: 0, stillT: 0, suppressT: 0,
    // ИИ
    path: [], pathT: 0, goal: null, goalT: 0, target: null, reactT: 0, strafe: rand(-1, 1) > 0 ? 1 : -1, strafeT: 0, bias: rand(0, 400),
    hits: 0, outs: 0, revives: 0,
  };
}

function newGame(playerCls) {
  const units = [];
  // TGT: игрок + остальные бойцы
  units.push(makeUnit(0, playerCls, CLASSES[playerCls].callsign, true, 0));
  let i = 1;
  for (const k of CLASS_ORDER) if (k !== playerCls) units.push(makeUnit(0, k, CLASSES[k].callsign, false, i++));
  // Противник: тот же состав, чтобы было честно
  const enemyNames = ['Синий-1', 'Синий-2', 'Синий-3', 'Синий-4'];
  CLASS_ORDER.forEach((k, j) => units.push(makeUnit(1, k, enemyNames[j], false, j)));
  G = {
    units, player: units[0], bullets: [], smokes: [], grenades: [], fx: [], texts: [], feed: [],
    flags: FLAG_DEFS.map(f => ({ ...f, prog: 0, owner: -1 })),
    score: [0, 0], scoreAcc: 0, time: MATCH_TIME, reveal: [0, 0], visible: [new Set(), new Set()],
    paused: false, over: false, shake: 0,
  };
}

// ---------------------------------------------------------------------
//  Ввод
// ---------------------------------------------------------------------
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
let VW = 0, VH = 0, DPR = 1;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  VW = window.innerWidth; VH = window.innerHeight;
  canvas.width = VW * DPR; canvas.height = VH * DPR;
  canvas.style.width = VW + 'px'; canvas.style.height = VH + 'px';
}
window.addEventListener('resize', resize); resize();

const keys = {};
const mouse = { x: 0, y: 0, down: false };
window.addEventListener('keydown', e => {
  keys[e.code] = true;
  if (!G || G.over) return;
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
function toWorld(sx, sy) { return { x: sx + cam.x, y: sy + cam.y }; }

// ---------------------------------------------------------------------
//  Видимость
// ---------------------------------------------------------------------
function lineClear(x1, y1, x2, y2, ignoreSmoke = false) {
  for (const o of OBST) if (segRect(x1, y1, x2, y2, o)) return false;
  if (!ignoreSmoke) for (const s of G.smokes) if (s.r > 20 && segCircle(x1, y1, x2, y2, s.x, s.y, s.r * 0.8)) return false;
  return true;
}
function canSee(obs, t) {
  if (t.state === 'out') return false;
  if (G.reveal[obs.team] > 0) return true;
  const d = dist(obs, t);
  if (d > 1100) return false;
  if (!lineClear(obs.x, obs.y, t.x, t.y)) return false;
  if (t.state !== 'alive' || t.revealT > 0) return true;
  if (inBush(t)) {
    const detect = (t.cls === 'sniper' && t.stillT > 0.6) ? 35 : 110;
    return d < detect;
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

// ---------------------------------------------------------------------
//  Оружие и способности
// ---------------------------------------------------------------------
function startReload(u) {
  const c = CLASSES[u.cls];
  if (u.state !== 'alive' || u.reloadT > 0 || u.ammo === c.mag) return;
  u.reloadT = c.reload;
}
function tryFire(u) {
  const c = CLASSES[u.cls];
  if (u.state !== 'alive' || u.fireCD > 0 || u.reloadT > 0 || u.dashT > 0) return;
  if (u.ammo <= 0) { startReload(u); return; }
  const fast = u.buffT > 0;
  u.fireCD = c.rof * (fast ? 0.55 : 1);
  u.ammo--;
  const sup = u.suppressT > 0 ? 0.08 : 0;
  const moving = Math.hypot(u.vx, u.vy) > 20 ? (u.cls === 'sniper' ? 0.05 : 0.02) : 0;
  const a = u.angle + (Math.random() - 0.5) * 2 * (c.spread * (fast && u.cls === 'mg' ? 0.8 : 1) + sup + moving);
  const sp = c.bbSpeed * rand(0.95, 1.05);
  G.bullets.push({
    x: u.x + Math.cos(u.angle) * (UNIT_R + 6), y: u.y + Math.sin(u.angle) * (UNIT_R + 6),
    vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, travel: 0, range: c.range * rand(0.9, 1.05),
    team: u.team, owner: u, suppress: u.cls === 'mg' && fast, px: u.x, py: u.y,
  });
  u.revealT = 1.2; // вспышка/звук выдаёт позицию
  if (u.ammo <= 0) startReload(u);
  if (u.isPlayer) sfx(u.cls === 'sniper' ? 'bolt' : 'shot', 0.12);
  else if (dist(u, G.player) < 600) sfx(u.cls === 'sniper' ? 'bolt' : 'shot', 0.03);
}
function useAbility(u, aimPt) {
  if (u.state !== 'alive' || u.abilityCD > 0) return false;
  const c = CLASSES[u.cls];
  u.abilityCD = c.cd;
  if (u.cls === 'assault') {
    let mx = u.vx, my = u.vy;
    if (Math.hypot(mx, my) < 10) { mx = Math.cos(u.angle); my = Math.sin(u.angle); }
    u.dashDir = Math.atan2(my, mx); u.dashT = 0.2; u.buffT = 3;
  } else if (u.cls === 'sniper') {
    G.reveal[u.team] = 6;
    G.fx.push({ kind: 'ping', x: u.x, y: u.y, t: 0, life: 1.2, team: u.team });
  } else if (u.cls === 'mg') {
    u.buffT = 4;
  } else if (u.cls === 'medic') {
    let tx = aimPt.x, ty = aimPt.y;
    const d = Math.hypot(tx - u.x, ty - u.y), max = 380;
    if (d > max) { tx = u.x + (tx - u.x) / d * max; ty = u.y + (ty - u.y) / d * max; }
    G.grenades.push({ sx: u.x, sy: u.y, x: u.x, y: u.y, tx, ty, t: 0, life: 0.6 });
  }
  if (u.team === 0) addFeed(`${u.name}: «${c.ability}»`, TEAM_COLORS[0]);
  if (u.isPlayer || dist(u, G.player) < 500) sfx('ability', u.isPlayer ? 0.12 : 0.04);
  return true;
}

function hitUnit(victim, shooter) {
  victim.state = 'down'; victim.downT = DOWN_TIME; victim.reviveP = 0; victim.reloadT = 0;
  victim.vx = victim.vy = 0;
  shooter.hits++; victim.outs++;
  G.score[shooter.team] += 3;
  G.texts.push({ x: victim.x, y: victim.y - 26, text: 'ХИТ!', t: 0, life: 1.3, color: '#fff' });
  addFeed(`${shooter.name} ⟶ ${victim.name}`, TEAM_COLORS[shooter.team]);
  for (let i = 0; i < 10; i++) G.fx.push({ kind: 'spark', x: victim.x, y: victim.y, vx: rand(-120, 120), vy: rand(-120, 120), t: 0, life: 0.4 });
  if (victim.isPlayer) { G.shake = 8; sfx('hit', 0.2); }
  else if (shooter.isPlayer) sfx('hit', 0.12);
}
function goOut(u) { u.state = 'out'; u.outT = RESPAWN_TIME; u.path = []; }
function respawn(u) {
  const sp = SPAWNS[u.team];
  u.x = sp.x + rand(-40, 40); u.y = sp.y + rand(-120, 120);
  u.state = 'alive'; u.ammo = CLASSES[u.cls].mag; u.reloadT = 0; u.path = []; u.target = null; u.buffT = 0;
}
function addFeed(text, color) { G.feed.unshift({ text, color, t: 6 }); if (G.feed.length > 6) G.feed.pop(); }

// ---------------------------------------------------------------------
//  Движение и коллизии
// ---------------------------------------------------------------------
function moveUnit(u, dx, dy, dt) {
  let speed = CLASSES[u.cls].speed;
  if (u.suppressT > 0) speed *= 0.6;
  if (u.reloadT > 0) speed *= 0.85;
  if (u.dashT > 0) { dx = Math.cos(u.dashDir); dy = Math.sin(u.dashDir); speed = 1100; }
  const l = Math.hypot(dx, dy);
  if (l > 0) { dx /= l; dy /= l; }
  // плавное ускорение
  const k = u.dashT > 0 ? 1 : Math.min(1, dt * 14);
  u.vx += (dx * speed - u.vx) * k; u.vy += (dy * speed - u.vy) * k;
  u.x += u.vx * dt; u.y += u.vy * dt;
  collide(u);
  if (Math.hypot(u.vx, u.vy) < 15) u.stillT += dt; else u.stillT = 0;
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
function chooseGoal(u) {
  // Медик: в приоритете — «хитованные» союзники
  if (u.cls === 'medic') {
    const down = G.units.filter(o => o.team === u.team && o.state === 'down' && o.downT > 2 && dist(o, u) < 600);
    if (down.length) { down.sort((a, b) => dist(a, u) - dist(b, u)); return { x: down[0].x, y: down[0].y, revive: down[0] }; }
  }
  // Флаги: не наши — приоритет, плюс личное смещение, чтобы бойцы расходились
  let best = null, bestS = Infinity;
  G.flags.forEach((f, i) => {
    let s = Math.hypot(f.x - u.x, f.y - u.y);
    if (f.owner === u.team && Math.abs(f.prog) >= 100) s += 700;
    s += ((u.idx + i) % 3) * 150 + (u.bias * ((i + u.idx) % 2));
    if (u.cls === 'sniper') s += (i === 1 ? 250 : 0); // снайпер любит фланги
    if (s < bestS) { bestS = s; best = f; }
  });
  // Снайпер держит дистанцию у точки, остальные заходят на неё
  const off = u.cls === 'sniper' ? 260 : 45;
  const side = u.team === 0 ? -1 : 1;
  return { x: best.x + side * rand(off * 0.6, off) + rand(-25, 25), y: best.y + rand(-off * 0.6, off * 0.6) };
}

function updateAI(u, dt) {
  const c = CLASSES[u.cls];
  // цель
  const seen = G.visible[u.team];
  let target = null, td = Infinity;
  for (const e of seen) {
    if (e.state !== 'alive') continue;
    const d = dist(u, e);
    if (d > c.range * 1.05) continue;
    if (!lineClear(u.x, u.y, e.x, e.y)) continue;
    if (d < td) { td = d; target = e; }
  }
  if (target !== u.target) { u.target = target; u.reactT = rand(0.3, 0.6) + (u.suppressT > 0 ? 0.3 : 0); }

  // цель движения
  u.goalT -= dt;
  if (!u.goal || u.goalT <= 0 || (u.goal.revive && u.goal.revive.state !== 'down')) {
    u.goal = chooseGoal(u); u.goalT = rand(3, 5); u.path = [];
  }
  if (u.goal.revive) { u.goal.x = u.goal.revive.x; u.goal.y = u.goal.revive.y; }
  u.pathT -= dt;
  if (u.pathT <= 0 || !u.path.length) { u.path = findPath(u.x, u.y, u.goal.x, u.goal.y); u.pathT = rand(1.2, 1.8); }

  let mx = 0, my = 0;
  while (u.path.length && Math.hypot(u.path[0].x - u.x, u.path[0].y - u.y) < 14) u.path.shift();
  const atGoal = Math.hypot(u.goal.x - u.x, u.goal.y - u.y) < 30;
  if (u.path.length && !atGoal) { mx = u.path[0].x - u.x; my = u.path[0].y - u.y; }

  if (target) {
    // в бою: прицел, стрейф, огонь
    const lead = td / c.bbSpeed;
    const ax = target.x + target.vx * lead * 0.6, ay = target.y + target.vy * lead * 0.6;
    const want = Math.atan2(ay - u.y, ax - u.x);
    const err = (u.suppressT > 0 ? 0.2 : 0.07) * (u.team === 1 ? 1.1 : 1);
    u.angle += angDiff(u.angle, want + Math.sin(performance.now() / 300 + u.bias) * err) * Math.min(1, dt * 8);
    u.strafeT -= dt;
    if (u.strafeT <= 0) { u.strafe = -u.strafe; u.strafeT = rand(0.6, 1.4); }
    const goingToRevive = !!u.goal.revive;
    if (u.cls === 'sniper') { mx = 0; my = 0; } // снайпер замирает для точного выстрела
    else if (!goingToRevive) {
      const px = -Math.sin(want) * u.strafe, py = Math.cos(want) * u.strafe;
      const keep = td < c.range * 0.45 ? -0.6 : 0.2;
      mx = mx * 0.3 + px + Math.cos(want) * keep; my = my * 0.3 + py + Math.sin(want) * keep;
    }
    u.reactT -= dt;
    if (u.reactT <= 0 && Math.abs(angDiff(u.angle, want)) < 0.25) tryFire(u);
    // способности в бою
    if (u.abilityCD <= 0) {
      if (u.cls === 'assault' && td < 380) { u.vx = Math.cos(want + u.strafe * 1.2) * 100; u.vy = Math.sin(want + u.strafe * 1.2) * 100; useAbility(u); }
      if (u.cls === 'mg') useAbility(u);
      if (u.cls === 'medic' && (goingToRevive || td < 300)) useAbility(u, { x: (u.x + target.x) / 2, y: (u.y + target.y) / 2 });
    }
  } else {
    if (Math.hypot(mx, my) > 1) u.angle += angDiff(u.angle, Math.atan2(my, mx)) * Math.min(1, dt * 6);
    if (u.ammo < CLASSES[u.cls].mag * 0.5) startReload(u);
    if (u.cls === 'sniper' && u.abilityCD <= 0 && !seen.size) useAbility(u);
  }
  moveUnit(u, mx, my, dt);
}

// ---------------------------------------------------------------------
//  Обновление
// ---------------------------------------------------------------------
function update(dt) {
  if (G.paused || G.over) return;
  G.time -= dt;
  G.reveal[0] = Math.max(0, G.reveal[0] - dt); G.reveal[1] = Math.max(0, G.reveal[1] - dt);
  updateVisibility();

  const P = G.player;
  for (const u of G.units) {
    u.fireCD -= dt; u.abilityCD = Math.max(0, u.abilityCD - dt);
    u.buffT = Math.max(0, u.buffT - dt); u.dashT = Math.max(0, u.dashT - dt);
    u.revealT = Math.max(0, u.revealT - dt); u.suppressT = Math.max(0, u.suppressT - dt);
    if (u.reloadT > 0) { u.reloadT -= dt; if (u.reloadT <= 0) { u.reloadT = 0; u.ammo = CLASSES[u.cls].mag; } }

    if (u.state === 'down') {
      u.downT -= dt;
      const medic = G.units.find(m => m.team === u.team && m.cls === 'medic' && m.state === 'alive' && m !== u && dist(m, u) < 36);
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
    // хоп-ап: к концу дистанции шар теряет скорость
    if (b.travel > b.range * 0.7) { b.vx *= 1 - dt * 2.5; b.vy *= 1 - dt * 2.5; }
    if (b.travel > b.range || Math.hypot(b.vx, b.vy) < 120) { b.dead = true; continue; }
    if (b.x < 0 || b.y < 0 || b.x > WORLD.w || b.y > WORLD.h) { b.dead = true; continue; }
    if (OBST.some(o => segRect(b.px, b.py, b.x, b.y, o))) {
      b.dead = true;
      G.fx.push({ kind: 'spark', x: b.px, y: b.py, vx: rand(-60, 60), vy: rand(-60, 60), t: 0, life: 0.2 });
      continue;
    }
    for (const u of G.units) {
      if (u.team === b.team || u.state !== 'alive') continue;
      if (segCircle(b.px, b.py, b.x, b.y, u.x, u.y, UNIT_R + 1)) { b.dead = true; hitUnit(u, b.owner); break; }
      if (segCircle(b.px, b.py, b.x, b.y, u.x, u.y, b.suppress ? 70 : 35)) u.suppressT = Math.max(u.suppressT, b.suppress ? 1.6 : 0.5);
    }
  }
  G.bullets = G.bullets.filter(b => !b.dead);

  // гранаты и дым
  for (const g of G.grenades) {
    g.t += dt; const k = Math.min(1, g.t / g.life);
    g.x = g.sx + (g.tx - g.sx) * k; g.y = g.sy + (g.ty - g.sy) * k;
    if (k >= 1) { g.dead = true; G.smokes.push({ x: g.tx, y: g.ty, r: 0, t: 0, life: 8 }); }
  }
  G.grenades = G.grenades.filter(g => !g.dead);
  for (const s of G.smokes) { s.t += dt; s.r = Math.min(115, s.t * 160) * (s.t > s.life - 1 ? Math.max(0, s.life - s.t) : 1); }
  G.smokes = G.smokes.filter(s => s.t < s.life);

  // флаги
  for (const f of G.flags) {
    const n = [0, 0];
    for (const u of alive) if (Math.hypot(u.x - f.x, u.y - f.y) < FLAG_R) n[u.team]++;
    if (n[0] && !n[1]) f.prog = Math.min(100, f.prog + 22 * Math.min(n[0], 3) * dt);
    else if (n[1] && !n[0]) f.prog = Math.max(-100, f.prog - 22 * Math.min(n[1], 3) * dt);
    const prev = f.owner;
    if (f.prog >= 100) f.owner = 0; else if (f.prog <= -100) f.owner = 1;
    else if ((f.owner === 0 && f.prog <= 0) || (f.owner === 1 && f.prog >= 0)) f.owner = -1;
    if (prev !== f.owner && f.owner !== -1) {
      addFeed(`Точка ${f.name}: ${TEAM_NAMES[f.owner]}`, TEAM_COLORS[f.owner]);
      sfx('flag', 0.1);
    }
  }
  G.scoreAcc += dt;
  while (G.scoreAcc >= 1) { G.scoreAcc -= 1; for (const f of G.flags) if (f.owner >= 0) G.score[f.owner]++; }

  // эффекты
  for (const f of G.fx) { f.t += dt; if (f.vx) { f.x += f.vx * dt; f.y += f.vy * dt; } }
  G.fx = G.fx.filter(f => f.t < f.life);
  for (const t of G.texts) t.t += dt;
  G.texts = G.texts.filter(t => t.t < t.life);
  for (const f of G.feed) f.t -= dt;
  G.feed = G.feed.filter(f => f.t > 0);
  G.shake = Math.max(0, G.shake - dt * 30);

  // конец матча
  if (G.score[0] >= WIN_SCORE || G.score[1] >= WIN_SCORE || G.time <= 0) endGame();
}

function endGame() {
  G.over = true;
  const win = G.score[0] > G.score[1] ? 0 : G.score[1] > G.score[0] ? 1 : -1;
  document.getElementById('endTitle').textContent = win === 0 ? 'Победа TGT!' : win === 1 ? 'Поражение' : 'Ничья';
  const rows = G.units.filter(u => u.team === 0).map(u =>
    `<div><b style="color:${TEAM_COLORS[0]}">${u.name}</b> (${CLASSES[u.cls].role}) — хитов: ${u.hits}, выбит: ${u.outs}${u.cls === 'medic' ? `, поднял: ${u.revives}` : ''}</div>`).join('');
  document.getElementById('endText').innerHTML = `<p>Счёт ${G.score[0]} : ${G.score[1]}</p>${rows}`;
  document.getElementById('end').classList.remove('hidden');
}

// ---------------------------------------------------------------------
//  Рендер
// ---------------------------------------------------------------------
const ground = document.createElement('canvas');
(function paintGround() {
  ground.width = WORLD.w; ground.height = WORLD.h;
  const g = ground.getContext('2d');
  g.fillStyle = '#3c4a2b'; g.fillRect(0, 0, WORLD.w, WORLD.h);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = `rgba(${rand(40, 90) | 0},${rand(60, 100) | 0},${rand(25, 50) | 0},${rand(0.15, 0.4)})`;
    g.beginPath(); g.arc(rand(0, WORLD.w), rand(0, WORLD.h), rand(4, 26), 0, Math.PI * 2); g.fill();
  }
  // тропинки
  g.strokeStyle = 'rgba(120,100,70,.35)'; g.lineWidth = 40; g.lineCap = 'round';
  g.beginPath(); g.moveTo(140, 750); g.bezierCurveTo(600, 750, 800, 250, 1200, 230); g.bezierCurveTo(1600, 250, 1800, 750, WORLD.w - 140, 750); g.stroke();
  g.beginPath(); g.moveTo(140, 750); g.bezierCurveTo(600, 750, 800, 1250, 1200, 1270); g.bezierCurveTo(1600, 1250, 1800, 750, WORLD.w - 140, 750); g.stroke();
  g.beginPath(); g.moveTo(140, 750); g.lineTo(WORLD.w - 140, 750); g.stroke();
  // базы (мертвятники)
  SPAWNS.forEach((s, t) => {
    g.fillStyle = t === 0 ? 'rgba(255,138,31,.12)' : 'rgba(63,160,255,.12)';
    g.fillRect(t === 0 ? 0 : WORLD.w - 260, 540, 260, 440);
    g.fillStyle = 'rgba(255,255,255,.25)'; g.font = 'bold 22px system-ui'; g.textAlign = 'center';
    g.fillText(t === 0 ? 'БАЗА TGT' : 'БАЗА ПРОТИВНИКА', t === 0 ? 130 : WORLD.w - 130, 1010);
  });
})();

function drawUnit(u, visibleToPlayer) {
  const own = u.team === G.player.team;
  if (u.state === 'out') return;
  if (!own && !visibleToPlayer) return;
  const c = CLASSES[u.cls];
  ctx.save();
  ctx.translate(u.x, u.y);
  const hidden = inBush(u);
  ctx.globalAlpha = u.state === 'down' ? 0.65 : (own && hidden ? 0.55 : 1);
  // тень
  ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(3, 4, UNIT_R, UNIT_R * 0.8, 0, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(u.angle);
  // ствол
  const gunLen = u.cls === 'sniper' ? 30 : u.cls === 'mg' ? 24 : 20;
  ctx.fillStyle = '#1b1b1b'; ctx.fillRect(4, -2.5, gunLen, 5);
  if (u.cls === 'mg') { ctx.fillStyle = '#333'; ctx.fillRect(6, 2, 9, 8); }
  // тело
  ctx.fillStyle = c.color; ctx.beginPath(); ctx.arc(0, 0, UNIT_R, 0, Math.PI * 2); ctx.fill();
  // повязка команды
  ctx.strokeStyle = TEAM_COLORS[u.team]; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(0, 0, UNIT_R - 2, Math.PI * 0.6, Math.PI * 1.4); ctx.stroke();
  // шлем
  ctx.fillStyle = '#2f3524'; ctx.beginPath(); ctx.arc(-1, 0, 7.5, 0, Math.PI * 2); ctx.fill();
  if (u.cls === 'medic') { ctx.fillStyle = '#e33'; ctx.fillRect(-3, -1, 6, 2); ctx.fillRect(-1, -3, 2, 6); }
  ctx.restore();

  if (u.state === 'down') {
    // поднятая рука + таймер
    ctx.fillStyle = '#fff'; ctx.font = 'bold 12px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('✋ ХИТ', u.x, u.y - 22);
    ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(u.x, u.y, UNIT_R + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (u.downT / DOWN_TIME)); ctx.stroke();
    if (u.reviveP > 0) {
      ctx.strokeStyle = '#7dff8a'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(u.x, u.y, UNIT_R + 10, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (u.reviveP / REVIVE_TIME)); ctx.stroke();
    }
  } else {
    ctx.font = '11px system-ui'; ctx.textAlign = 'center';
    ctx.fillStyle = own ? '#fff' : TEAM_COLORS[u.team];
    ctx.fillText(u.isPlayer ? '' : u.name, u.x, u.y - 22);
    if (u.reloadT > 0) { ctx.fillStyle = '#ffd25a'; ctx.fillText('перезарядка', u.x, u.y + 28); }
    if (u.buffT > 0) { ctx.strokeStyle = 'rgba(255,210,90,.7)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(u.x, u.y, UNIT_R + 4, 0, Math.PI * 2); ctx.stroke(); }
    if (u.suppressT > 0 && !own) { ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.fillText('подавлен', u.x, u.y + 28); }
  }
}

function render() {
  const P = G.player;
  // камера
  const w = toWorld(mouse.x, mouse.y);
  const lookX = (w.x - P.x) * 0.25, lookY = (w.y - P.y) * 0.25;
  const tx = clamp(P.x + lookX - VW / 2, -100, WORLD.w - VW + 100), ty = clamp(P.y + lookY - VH / 2, -100, WORLD.h - VH + 100);
  cam.x += (tx - cam.x) * 0.15; cam.y += (ty - cam.y) * 0.15;
  const shx = rand(-G.shake, G.shake), shy = rand(-G.shake, G.shake);

  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = '#0d100b'; ctx.fillRect(0, 0, VW, VH);
  ctx.save();
  ctx.translate(-cam.x + shx, -cam.y + shy);
  ctx.drawImage(ground, 0, 0);

  // точки захвата
  for (const f of G.flags) {
    ctx.fillStyle = f.owner === -1 ? 'rgba(255,255,255,.08)' : f.owner === 0 ? 'rgba(255,138,31,.15)' : 'rgba(63,160,255,.15)';
    ctx.beginPath(); ctx.arc(f.x, f.y, FLAG_R, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = f.prog >= 0 ? TEAM_COLORS[0] : TEAM_COLORS[1]; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(f.x, f.y, FLAG_R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.abs(f.prog) / 100, f.prog < 0); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.font = 'bold 26px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(f.name, f.x, f.y); ctx.textBaseline = 'alphabetic';
  }

  // препятствия
  for (const o of OBST) {
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.fillRect(o.x + 5, o.y + 6, o.w, o.h);
    if (o.type === 'wall') { ctx.fillStyle = '#7a7466'; ctx.fillRect(o.x, o.y, o.w, o.h); ctx.strokeStyle = '#59544a'; ctx.lineWidth = 2; ctx.strokeRect(o.x + 1, o.y + 1, o.w - 2, o.h - 2); }
    else { ctx.fillStyle = '#8a6a3c'; ctx.fillRect(o.x, o.y, o.w, o.h); ctx.strokeStyle = '#5e4524'; ctx.lineWidth = 3; ctx.strokeRect(o.x + 2, o.y + 2, o.w - 4, o.h - 4); ctx.beginPath(); ctx.moveTo(o.x + 2, o.y + 2); ctx.lineTo(o.x + o.w - 2, o.y + o.h - 2); ctx.stroke(); }
  }

  // бойцы
  const vis = G.visible[P.team];
  for (const u of G.units) drawUnit(u, vis.has(u) || u.team === P.team);

  // шары
  for (const b of G.bullets) {
    ctx.strokeStyle = b.team === 0 ? 'rgba(255,220,170,.35)' : 'rgba(180,215,255,.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(b.x - b.vx * 0.02, b.y - b.vy * 0.02); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(b.x, b.y, 2, 0, Math.PI * 2); ctx.fill();
  }

  // кусты поверх
  for (const b of BUSHES) {
    const grd = ctx.createRadialGradient(b.x, b.y, 4, b.x, b.y, b.r);
    grd.addColorStop(0, 'rgba(40,80,30,.95)'); grd.addColorStop(1, 'rgba(30,62,24,.85)');
    ctx.fillStyle = grd; ctx.beginPath();
    for (let i = 0; i <= 14; i++) { const a = i / 14 * Math.PI * 2, r = b.r * (0.88 + 0.12 * Math.sin(i * 2.7 + b.x)); ctx.lineTo(b.x + Math.cos(a) * r, b.y + Math.sin(a) * r); }
    ctx.fill();
  }
  // свои в кустах — контур поверх куста
  for (const u of G.units) if (u.team === P.team && u.state === 'alive' && inBush(u)) {
    ctx.strokeStyle = u.isPlayer ? 'rgba(255,255,255,.7)' : 'rgba(255,138,31,.6)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(u.x, u.y, UNIT_R, 0, Math.PI * 2); ctx.stroke();
  }

  // гранаты, дым
  for (const g of G.grenades) { const k = g.t / g.life, h = Math.sin(k * Math.PI) * 30; ctx.fillStyle = '#ccc'; ctx.beginPath(); ctx.arc(g.x, g.y - h, 5, 0, Math.PI * 2); ctx.fill(); }
  for (const s of G.smokes) {
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * Math.PI * 2 + s.t * 0.3, rr = s.r * 0.45;
      ctx.fillStyle = 'rgba(215,220,215,.33)'; ctx.beginPath(); ctx.arc(s.x + Math.cos(a) * rr, s.y + Math.sin(a) * rr, s.r * 0.6, 0, Math.PI * 2); ctx.fill();
    }
  }

  // эффекты
  for (const f of G.fx) {
    const k = f.t / f.life;
    if (f.kind === 'spark') { ctx.fillStyle = `rgba(255,240,200,${1 - k})`; ctx.fillRect(f.x - 1.5, f.y - 1.5, 3, 3); }
    else if (f.kind === 'ping') { ctx.strokeStyle = `rgba(255,138,31,${1 - k})`; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(f.x, f.y, k * 1400, 0, Math.PI * 2); ctx.stroke(); }
  }
  for (const t of G.texts) {
    const k = t.t / t.life;
    ctx.globalAlpha = 1 - k; ctx.fillStyle = t.color; ctx.font = 'bold 18px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(t.text, t.x, t.y - k * 25); ctx.globalAlpha = 1;
  }
  // разведка — маркеры над врагами
  if (G.reveal[P.team] > 0) for (const u of G.units) if (u.team !== P.team && u.state === 'alive') {
    ctx.strokeStyle = 'rgba(255,60,60,.9)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(u.x - 8, u.y - 36); ctx.lineTo(u.x + 8, u.y - 36); ctx.lineTo(u.x, u.y - 28); ctx.closePath(); ctx.stroke();
  }
  // прицел-линия игрока
  if (P.state === 'alive') {
    const c = CLASSES[P.cls];
    ctx.strokeStyle = 'rgba(255,255,255,.08)'; ctx.lineWidth = 1; ctx.setLineDash([4, 6]);
    ctx.beginPath(); ctx.moveTo(P.x, P.y); ctx.lineTo(P.x + Math.cos(P.angle) * c.range, P.y + Math.sin(P.angle) * c.range); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.restore();

  drawHUD();
}

function drawHUD() {
  const P = G.player, c = CLASSES[P.cls];
  ctx.textBaseline = 'alphabetic';
  // счёт
  const cx = VW / 2;
  ctx.fillStyle = 'rgba(10,12,8,.75)'; roundRect(cx - 190, 10, 380, 58, 8); ctx.fill();
  ctx.font = 'bold 26px system-ui'; ctx.textAlign = 'right'; ctx.fillStyle = TEAM_COLORS[0]; ctx.fillText(`TGT ${G.score[0]}`, cx - 60, 46);
  ctx.textAlign = 'left'; ctx.fillStyle = TEAM_COLORS[1]; ctx.fillText(`${G.score[1]} ПРОТ`, cx + 60, 46);
  ctx.textAlign = 'center'; ctx.fillStyle = '#ddd'; ctx.font = '14px system-ui';
  const t = Math.max(0, G.time); ctx.fillText(`${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`, cx, 30);
  G.flags.forEach((f, i) => {
    const x = cx - 24 + i * 24;
    ctx.fillStyle = f.owner === -1 ? '#666' : TEAM_COLORS[f.owner]; ctx.fillRect(x - 9, 40, 18, 18);
    ctx.fillStyle = '#111'; ctx.font = 'bold 12px system-ui'; ctx.fillText(f.name, x, 54);
  });
  ctx.fillStyle = '#9aa18c'; ctx.font = '11px system-ui'; ctx.fillText(`до ${WIN_SCORE} очков`, cx, 82);

  // панель бойца
  const y0 = VH - 92;
  ctx.fillStyle = 'rgba(10,12,8,.8)'; roundRect(12, y0, 330, 80, 8); ctx.fill();
  ctx.textAlign = 'left'; ctx.fillStyle = TEAM_COLORS[0]; ctx.font = 'bold 18px system-ui';
  ctx.fillText(`${P.name} · ${c.role}`, 24, y0 + 24);
  ctx.fillStyle = '#9aa18c'; ctx.font = '12px system-ui'; ctx.fillText(c.weapon, 24, y0 + 42);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 26px system-ui';
  ctx.fillText(P.reloadT > 0 ? '...' : `${P.ammo}`, 24, y0 + 72);
  ctx.font = '14px system-ui'; ctx.fillStyle = '#9aa18c'; ctx.fillText(`/ ${c.mag}`, 24 + ctx.measureText(P.reloadT > 0 ? '....' : `${P.ammo}`).width * 1.9, y0 + 72);
  // способность
  const ax = 190, ay = y0 + 50, ready = P.abilityCD <= 0;
  ctx.fillStyle = ready ? TEAM_COLORS[0] : '#3a3f33'; roundRect(ax, ay, 140, 24, 5); ctx.fill();
  if (!ready) { ctx.fillStyle = 'rgba(255,138,31,.5)'; roundRect(ax, ay, 140 * (1 - P.abilityCD / c.cd), 24, 5); ctx.fill(); }
  ctx.fillStyle = ready ? '#111' : '#ddd'; ctx.font = 'bold 13px system-ui'; ctx.textAlign = 'center';
  ctx.fillText(`[Q] ${c.ability}${ready ? '' : ' ' + P.abilityCD.toFixed(0)}`, ax + 70, ay + 17);

  // команда
  ctx.textAlign = 'left';
  G.units.filter(u => u.team === 0).forEach((u, i) => {
    const y = 110 + i * 22;
    ctx.fillStyle = 'rgba(10,12,8,.6)'; ctx.fillRect(12, y - 15, 180, 20);
    ctx.fillStyle = u.state === 'alive' ? '#7dff8a' : u.state === 'down' ? '#ffd25a' : '#ff5b5b';
    ctx.beginPath(); ctx.arc(24, y - 5, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ddd'; ctx.font = '12px system-ui';
    const st = u.state === 'alive' ? '' : u.state === 'down' ? ` ✋ ${u.downT.toFixed(0)}с` : ' мертвятник';
    ctx.fillText(`${u.name} (${CLASSES[u.cls].role})${st}`, 34, y);
  });

  // лента событий
  ctx.textAlign = 'right'; ctx.font = '13px system-ui';
  G.feed.forEach((f, i) => { ctx.globalAlpha = Math.min(1, f.t); ctx.fillStyle = f.color; ctx.fillText(f.text, VW - 16, 210 + i * 18); });
  ctx.globalAlpha = 1;

  drawMinimap();

  // состояние игрока
  ctx.textAlign = 'center';
  if (P.state === 'down') {
    ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillRect(0, VH / 2 - 50, VW, 90);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 30px system-ui'; ctx.fillText('ХИТ! Подними руку ✋', VW / 2, VH / 2 - 12);
    ctx.font = '16px system-ui'; ctx.fillText(`Ждите медика: ${P.downT.toFixed(1)} с · [Пробел] — уйти в мертвятник`, VW / 2, VH / 2 + 20);
  } else if (P.state === 'out') {
    ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillRect(0, VH / 2 - 40, VW, 70);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 24px system-ui'; ctx.fillText(`Мертвятник… выход через ${P.outT.toFixed(1)} с`, VW / 2, VH / 2);
  }
  if (G.reveal[0] > 0) { ctx.fillStyle = TEAM_COLORS[0]; ctx.font = 'bold 14px system-ui'; ctx.fillText(`РАЗВЕДКА: противник отмечен (${G.reveal[0].toFixed(0)} с)`, VW / 2, 104); }
  if (G.paused) {
    ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(0, 0, VW, VH);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 36px system-ui'; ctx.fillText('ПАУЗА', VW / 2, VH / 2); ctx.font = '16px system-ui'; ctx.fillText('Esc — продолжить', VW / 2, VH / 2 + 30);
  }
}

function drawMinimap() {
  const mw = 200, mh = mw * WORLD.h / WORLD.w, x0 = VW - mw - 14, y0 = 14, s = mw / WORLD.w;
  ctx.fillStyle = 'rgba(10,12,8,.75)'; ctx.fillRect(x0 - 4, y0 - 4, mw + 8, mh + 8);
  ctx.fillStyle = '#34402a'; ctx.fillRect(x0, y0, mw, mh);
  ctx.fillStyle = '#888'; for (const o of OBST) ctx.fillRect(x0 + o.x * s, y0 + o.y * s, Math.max(1, o.w * s), Math.max(1, o.h * s));
  ctx.fillStyle = '#1f3d18'; for (const b of BUSHES) { ctx.beginPath(); ctx.arc(x0 + b.x * s, y0 + b.y * s, b.r * s, 0, Math.PI * 2); ctx.fill(); }
  for (const f of G.flags) { ctx.strokeStyle = f.owner === -1 ? '#bbb' : TEAM_COLORS[f.owner]; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x0 + f.x * s, y0 + f.y * s, FLAG_R * s, 0, Math.PI * 2); ctx.stroke(); }
  for (const u of G.units) {
    if (u.state === 'out') continue;
    if (u.team !== G.player.team && !G.visible[G.player.team].has(u)) continue;
    ctx.fillStyle = u.isPlayer ? '#fff' : TEAM_COLORS[u.team];
    ctx.beginPath(); ctx.arc(x0 + u.x * s, y0 + u.y * s, u.isPlayer ? 3.5 : 2.5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 1; ctx.strokeRect(x0 + cam.x * s, y0 + cam.y * s, VW * s, VH * s);
}
function roundRect(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }

// ---------------------------------------------------------------------
//  Меню и цикл
// ---------------------------------------------------------------------
const cardsEl = document.getElementById('cards');
CLASS_ORDER.forEach(k => {
  const c = CLASSES[k];
  const el = document.createElement('div');
  el.className = 'card';
  el.innerHTML = `<div class="role">${c.role}</div><h3>«${c.callsign}»</h3><div class="w">${c.weapon}</div>
    <div class="ab"><b>Q · ${c.ability}:</b> ${c.abilityDesc}</div>
    <div class="ab"><b>Пассивно:</b> ${c.passive}</div>
    <div class="stats">Скорость ${c.speed} · Дальность ${c.range} · Магазин ${c.mag}</div>`;
  el.onclick = () => { newGame(k); document.getElementById('menu').classList.add('hidden'); sfx('ability', 0.08); };
  cardsEl.appendChild(el);
});
document.getElementById('again').onclick = () => {
  document.getElementById('end').classList.add('hidden');
  document.getElementById('menu').classList.remove('hidden');
  G = null;
};

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (G) { update(dt); render(); }
  else { ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.fillStyle = '#11140f'; ctx.fillRect(0, 0, VW, VH); }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// для отладки/тестов
window.__tgt = { get G() { return G; }, newGame, update, CLASSES };
