'use strict';
// =====================================================================
//  TGT: Страйкбол — мир: камуфляж, карты, навигация
// =====================================================================
const WORLD = { w: 2400, h: 1500 }; // размеры меняются при загрузке карты
const UNIT_R = 14;
const CELL = 20;
const FLAG_R = 75;
const TEAM_COLORS = ['#ff8a1f', '#3fa0ff'];
const TEAM_NAMES = ['TGT', 'Противник'];

// ---------------------------------------------------------------------
//  Камуфляж: мох (TGT) и мультикам (противник)
// ---------------------------------------------------------------------
function makeCamo(base, blots, seed) {
  const S = 64, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  g.fillStyle = base; g.fillRect(0, 0, S, S);
  for (const [color, count, size, stretch] of blots) {
    g.fillStyle = color;
    for (let i = 0; i < count; i++) {
      const x = rnd() * S, y = rnd() * S, r = size * (0.5 + rnd()), a = rnd() * Math.PI;
      // рисуем с переносом через края, чтобы узор был бесшовным
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        g.beginPath();
        for (let k = 0; k < 9; k++) {
          const t = k / 9 * Math.PI * 2, rr = r * (0.6 + 0.4 * Math.sin(k * 2.3 + i));
          const px = Math.cos(t) * rr * stretch, py = Math.sin(t) * rr;
          g.lineTo(x + ox + px * Math.cos(a) - py * Math.sin(a), y + oy + px * Math.sin(a) + py * Math.cos(a));
        }
        g.fill();
      }
    }
  }
  return cv;
}
// «Мох»: оливково-серая основа с мелкими пятнами мха и тёмными прожилками
const CAMO_MOSS = makeCamo('#5c6646', [
  ['#4a5236', 38, 3.2, 1.6], ['#6f7a52', 30, 2.6, 1.4], ['#3b3f2a', 26, 1.6, 2.2], ['#7d7b58', 14, 1.8, 1.2], ['#2f3322', 18, 0.9, 3],
], 7);
// «Мультикам»: песочная основа, коричневые и зелёные пятна, тёмные «ветки»
const CAMO_MULTI = makeCamo('#b9a882', [
  ['#8c7553', 14, 6, 1.5], ['#6e7553', 12, 5, 1.7], ['#d8cba6', 10, 4, 1.3], ['#9a8a62', 12, 4, 1.4], ['#4b3a26', 22, 1.2, 4],
], 13);


// ---------------------------------------------------------------------
//  Карты. Строится левая половина, правая — зеркало (честный баланс)
// ---------------------------------------------------------------------
const SPAWNS = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
const OBST = [];
const BUSHES = [];
let FLAG_DEFS = [];
let MAP = null;
function addRect(x, y, w, h, type = 'wall') {
  OBST.push({ x, y, w, h, type });
  if (Math.abs(x + w / 2 - WORLD.w / 2) > 1) OBST.push({ x: WORLD.w - x - w, y, w, h, type });
}
function addBush(x, y, r) {
  BUSHES.push({ x, y, r });
  if (Math.abs(x - WORLD.w / 2) > 1) BUSHES.push({ x: WORLD.w - x, y, r });
}
// стены с дверными проёмами: doors = [[от, до], ...]
const WT = 16;
function wallV(x, y1, y2, doors = []) {
  let y = y1;
  for (const [a, b] of [...doors, [y2, y2]]) { if (a > y) addRect(x, y, WT, a - y); y = b; }
}
function wallH(y, x1, x2, doors = []) {
  let x = x1;
  for (const [a, b] of [...doors, [x2, x2]]) { if (a > x) addRect(x, y, a - x, WT); x = b; }
}

const MAPS = {
  forest: {
    name: 'Лес', desc: 'Открытый полигон: кусты, руины, длинные линии для снайпера.',
    w: 2400, h: 1500, theme: 'forest',
    build() {
      // база
      addRect(260, 560, 30, 120); addRect(260, 820, 30, 120);
      addRect(80, 520, 140, 24); addRect(80, 956, 140, 24);
      // подходы
      addRect(420, 300, 160, 30); addRect(420, 1170, 160, 30);
      addRect(500, 650, 50, 50, 'crate'); addRect(470, 800, 50, 50, 'crate');
      addRect(650, 160, 40, 220); addRect(650, 1120, 40, 220);
      addRect(700, 560, 120, 40); addRect(700, 900, 120, 40);
      // руины у A и C
      addRect(880, 120, 40, 140); addRect(880, 1240, 40, 140);
      addRect(980, 330, 60, 60, 'crate'); addRect(980, 1110, 60, 60, 'crate');
      // центр
      addRect(1000, 620, 50, 50, 'crate'); addRect(1000, 830, 50, 50, 'crate');
      addRect(1120, 520, 80, 30); addRect(1120, 950, 80, 30);
      addRect(1170, 700, 30, 100, 'crate');
      // кусты
      addBush(380, 480, 55); addBush(380, 1020, 55);
      addBush(600, 470, 45); addBush(600, 1030, 45);
      addBush(820, 300, 60); addBush(820, 1200, 60);
      addBush(780, 750, 70);
      addBush(1080, 220, 50); addBush(1080, 1280, 50);
      addBush(950, 520, 40); addBush(950, 980, 40);
      addBush(300, 200, 70); addBush(300, 1300, 70);
      return { spawnX: 140, flags: [{ name: 'A', x: 1200, y: 230 }, { name: 'B', x: 1200, y: 750 }, { name: 'C', x: 1200, y: 1270 }] };
    },
  },
  cqb: {
    name: 'CQB-полигон', desc: 'Здание: комнаты, коридоры, двери. Бой на короткой дистанции.',
    w: 1800, h: 1100, theme: 'cqb',
    build() {
      const C = 900;
      // наружные стены здания, двери на улицу со стороны баз
      wallV(200, 80, 1020, [[230, 310], [510, 590], [790, 870]]);
      wallH(80, 200, C);
      wallH(1004, 200, C);
      // внутренние стены
      wallV(440, 96, 1004, [[170, 250], [500, 600], [850, 930]]);
      wallV(680, 96, 1004, [[250, 330], [510, 590], [770, 850]]);
      wallH(380, 216, 850, [[290, 370], [540, 620]]);
      wallH(720, 216, 850, [[290, 370], [540, 620]]);
      // укрытия: ящики и бочки
      addRect(300, 150, 40, 40, 'crate'); addRect(300, 860, 40, 40, 'crate');
      addRect(540, 440, 40, 40, 'crate'); addRect(540, 620, 40, 40, 'crate');
      addRect(560, 180, 60, 30, 'crate'); addRect(560, 890, 60, 30, 'crate');
      addRect(780, 470, 40, 40, 'crate'); addRect(780, 590, 40, 40, 'crate');
      addRect(880, 530, 40, 40, 'crate');
      addRect(760, 160, 30, 60, 'crate'); addRect(760, 880, 30, 60, 'crate');
      addRect(880, 200, 40, 40, 'crate'); addRect(880, 860, 40, 40, 'crate');
      addRect(330, 520, 30, 60, 'crate');
      // улица у базы
      addRect(90, 380, 40, 40, 'crate'); addRect(90, 680, 40, 40, 'crate');
      return { spawnX: 90, flags: [{ name: 'A', x: C, y: 250 }, { name: 'B', x: C, y: 550 }, { name: 'C', x: C, y: 860 }] };
    },
  },
};


// ---------------------------------------------------------------------
//  Утилиты и навигация (A*)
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
let COLS = 0, ROWS = 0, blocked = new Uint8Array(0);
function buildNav() {
  COLS = Math.ceil(WORLD.w / CELL); ROWS = Math.ceil(WORLD.h / CELL);
  blocked = new Uint8Array(COLS * ROWS);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const x = c * CELL + CELL / 2, y = r * CELL + CELL / 2;
    if (OBST.some(o => pointInRect(x, y, o, UNIT_R + 2))) blocked[r * COLS + c] = 1;
  }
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
  while (heap.length && iter++ < 20000) {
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
//  Земля и загрузка карты
// ---------------------------------------------------------------------
const ground = document.createElement('canvas');
function paintGround() {
  ground.width = WORLD.w; ground.height = WORLD.h;
  const g = ground.getContext('2d');
  const W = WORLD.w, H = WORLD.h, cy = H / 2;
  if (MAP.theme === 'forest') {
    g.fillStyle = '#3c4a2b'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = `rgba(${rand(40, 90) | 0},${rand(60, 100) | 0},${rand(25, 50) | 0},${rand(0.15, 0.4)})`;
      g.beginPath(); g.arc(rand(0, W), rand(0, H), rand(4, 26), 0, Math.PI * 2); g.fill();
    }
    // тропинки
    g.strokeStyle = 'rgba(120,100,70,.35)'; g.lineWidth = 40; g.lineCap = 'round';
    const sx = SPAWNS[0].x, ex = SPAWNS[1].x, mx = W / 2;
    g.beginPath(); g.moveTo(sx, cy); g.bezierCurveTo(600, cy, 800, 250, mx, 230); g.bezierCurveTo(W - 800, 250, W - 600, cy, ex, cy); g.stroke();
    g.beginPath(); g.moveTo(sx, cy); g.bezierCurveTo(600, cy, 800, H - 250, mx, H - 230); g.bezierCurveTo(W - 800, H - 250, W - 600, cy, ex, cy); g.stroke();
    g.beginPath(); g.moveTo(sx, cy); g.lineTo(ex, cy); g.stroke();
  } else {
    // улица — асфальт
    g.fillStyle = '#2d2f30'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(255,255,255,${rand(0.01, 0.05)})`; g.fillRect(rand(0, W), rand(0, H), rand(1, 4), rand(1, 4)); }
    // пол здания — бетонная плитка
    const bx = 200, by = 80, bw = W - 400, bh = H - 160;
    g.fillStyle = '#5f5e58'; g.fillRect(bx, by, bw, bh);
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${rand(0.03, 0.1)})`; g.beginPath(); g.arc(rand(bx, bx + bw), rand(by, by + bh), rand(2, 14), 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 1;
    for (let x = bx; x <= bx + bw; x += 40) { g.beginPath(); g.moveTo(x, by); g.lineTo(x, by + bh); g.stroke(); }
    for (let y = by; y <= by + bh; y += 40) { g.beginPath(); g.moveTo(bx, y); g.lineTo(bx + bw, y); g.stroke(); }
    // разметка-стрелки на полу
    g.fillStyle = 'rgba(230,200,60,.25)'; g.font = 'bold 40px system-ui'; g.textAlign = 'center';
    g.fillText('▶', 320, cy + 14); g.fillText('◀', W - 320, cy + 14);
  }
  // базы (мертвятники)
  const bw = MAP.baseW;
  SPAWNS.forEach((sp, t) => {
    g.fillStyle = t === 0 ? 'rgba(255,138,31,.14)' : 'rgba(63,160,255,.14)';
    g.fillRect(t === 0 ? 0 : W - bw, cy - 220, bw, 440);
    g.fillStyle = 'rgba(255,255,255,.28)'; g.font = 'bold 18px system-ui'; g.textAlign = 'center';
    g.fillText(t === 0 ? 'БАЗА TGT' : 'БАЗА ПРОТ.', t === 0 ? bw / 2 : W - bw / 2, cy + 245);
  });
}
function loadMap(id) {
  const m = MAPS[id] || MAPS.forest;
  MAP = m;
  WORLD.w = m.w; WORLD.h = m.h;
  OBST.length = 0; BUSHES.length = 0;
  const info = m.build();
  m.baseW = info.spawnX * 2 + (m.theme === 'cqb' ? 0 : -20);
  SPAWNS[0].x = info.spawnX; SPAWNS[1].x = WORLD.w - info.spawnX;
  SPAWNS[0].y = SPAWNS[1].y = WORLD.h / 2;
  FLAG_DEFS = info.flags;
  buildNav();
  paintGround();
}

// Луч из (ox,oy) в направлении (dx,dy) единичной длины: расстояние до прямоугольника или Infinity
function rayRect(ox, oy, dx, dy, r) {
  let t0 = -Infinity, t1 = Infinity;
  if (dx !== 0) { const a = (r.x - ox) / dx, b = (r.x + r.w - ox) / dx; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
  else if (ox < r.x || ox > r.x + r.w) return Infinity;
  if (dy !== 0) { const a = (r.y - oy) / dy, b = (r.y + r.h - oy) / dy; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
  else if (oy < r.y || oy > r.y + r.h) return Infinity;
  if (t1 < Math.max(t0, 0)) return Infinity;
  return Math.max(t0, 0);
}
function rayCircle(ox, oy, dx, dy, cx, cy, r) {
  const fx = ox - cx, fy = oy - cy;
  const b = fx * dx + fy * dy, c = fx * fx + fy * fy - r * r;
  if (c < 0) return 0;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : Infinity;
}
