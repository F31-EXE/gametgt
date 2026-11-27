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
const TREES = [];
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
// дерево: ствол — препятствие, крона рисуется сверху и ничего не блокирует
function addTree(x, y, r) {
  addRect(x - 11, y - 11, 22, 22, 'tree');
  TREES.push({ x, y, r, h: 130 });
  if (Math.abs(x - WORLD.w / 2) > 1) TREES.push({ x: WORLD.w - x, y, r: r * rand(0.9, 1.1), h: 130 });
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
      // деревья
      addTree(90, 180, 80); addTree(90, 1320, 80);
      addTree(560, 90, 75); addTree(560, 1410, 75);
      addTree(370, 640, 60); addTree(370, 860, 60);
      addTree(860, 430, 65); addTree(860, 1070, 65);
      addTree(1020, 120, 70); addTree(1020, 1380, 70);
      addTree(250, 420, 55); addTree(250, 1080, 55);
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
// ---------------------------------------------------------------------
//  Высоты объектов (для объёма и теней) и солнце
// ---------------------------------------------------------------------
const SUN = { x: 0.5, y: 0.7 };
function heightOf(o) {
  if (o.type === 'crate') return 34;
  if (o.type === 'tree') return 0;
  return MAP && MAP.theme === 'cqb' ? 90 : 60;
}
function hull(pts) {
  pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of pts.reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

// ---------------------------------------------------------------------
//  Спрайты листвы (кусты и кроны) — рисуются один раз при загрузке
// ---------------------------------------------------------------------
function foliageSprite(r, palette, leaves, seed) {
  const S = Math.ceil(r * 2 + 24), c = S / 2, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  let sd = seed * 9301 + 49297;
  const rnd = () => { sd = (sd * 9301 + 49297) % 233280; return sd / 233280; };
  // тёмная основа
  g.fillStyle = palette[0];
  g.beginPath();
  for (let i = 0; i <= 18; i++) { const a = i / 18 * Math.PI * 2, rr = r * (0.82 + 0.18 * rnd()); g.lineTo(c + Math.cos(a) * rr, c + Math.sin(a) * rr); }
  g.fill();
  // кластеры листьев: тёмные снизу-справа, светлые сверху-слева
  for (let i = 0; i < leaves; i++) {
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * r * 0.85;
    const x = c + Math.cos(a) * d, y = c + Math.sin(a) * d;
    const lit = clamp(0.5 - ((x - c) * SUN.x + (y - c) * SUN.y) / (r * 1.6) + (rnd() - 0.5) * 0.4, 0, 0.999);
    g.fillStyle = palette[1 + Math.floor(lit * (palette.length - 1))];
    const lr = r * (0.12 + rnd() * 0.14);
    g.beginPath(); g.ellipse(x, y, lr, lr * 0.8, rnd() * 3, 0, Math.PI * 2); g.fill();
  }
  // мелкие блики
  g.fillStyle = 'rgba(220,240,160,.18)';
  for (let i = 0; i < leaves / 3; i++) {
    const a = rnd() * Math.PI * 2, d = rnd() * r * 0.7;
    g.beginPath(); g.arc(c - r * 0.2 + Math.cos(a) * d * 0.6, c - r * 0.25 + Math.sin(a) * d * 0.6, 1.5 + rnd() * 2.5, 0, Math.PI * 2); g.fill();
  }
  return cv;
}
const BUSH_PAL = ['#1f3518', '#22391a', '#2c4a20', '#365a26', '#41692c', '#4f7a34', '#5f8b3c'];
const TREE_PAL = ['#16260f', '#1c3013', '#243d18', '#2d4a1d', '#385a24', '#456b2b', '#557d33', '#6a9040'];

// ---------------------------------------------------------------------
//  Земля: текстуры, тропы, запечённые тени
// ---------------------------------------------------------------------
const ground = document.createElement('canvas');
let groundCtx = null;
function scatter(g, n, x0, y0, w, h, fn) { for (let i = 0; i < n; i++) fn(x0 + Math.random() * w, y0 + Math.random() * h); }
function paintGround() {
  ground.width = WORLD.w; ground.height = WORLD.h;
  const g = groundCtx = ground.getContext('2d');
  const W = WORLD.w, H = WORLD.h, cy = H / 2;
  if (MAP.theme === 'forest') {
    g.fillStyle = '#3b4829'; g.fillRect(0, 0, W, H);
    // крупные пятна: неровность цвета поляны
    scatter(g, 380, 0, 0, W, H, (x, y) => {
      const r = rand(40, 160), c = [[70, 88, 44], [52, 66, 34], [84, 86, 50], [44, 58, 30], [90, 80, 52]][Math.random() * 5 | 0];
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(${c},.35)`); gr.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    });
    // тропы: несколько слоёв утоптанной земли
    const sx = SPAWNS[0].x, ex = SPAWNS[1].x, mx = W / 2;
    const paths = () => {
      g.beginPath(); g.moveTo(sx, cy); g.bezierCurveTo(600, cy, 800, 250, mx, 230); g.bezierCurveTo(W - 800, 250, W - 600, cy, ex, cy);
      g.moveTo(sx, cy); g.bezierCurveTo(600, cy, 800, H - 250, mx, H - 230); g.bezierCurveTo(W - 800, H - 250, W - 600, cy, ex, cy);
      g.moveTo(sx, cy); g.lineTo(ex, cy);
    };
    g.lineCap = 'round'; g.lineJoin = 'round';
    [[58, 'rgba(96,82,56,.25)'], [40, 'rgba(112,94,64,.35)'], [22, 'rgba(126,106,72,.35)']].forEach(([lw, c]) => { g.lineWidth = lw; g.strokeStyle = c; paths(); g.stroke(); });
    // трава: пучки травинок
    scatter(g, 14000, 0, 0, W, H, (x, y) => {
      const n = 2 + (Math.random() * 3 | 0), l = rand(3, 8), hue = Math.random();
      g.strokeStyle = hue < 0.5 ? `rgba(${rand(80, 120) | 0},${rand(105, 140) | 0},${rand(50, 70) | 0},.55)` : `rgba(${rand(40, 60) | 0},${rand(60, 80) | 0},${rand(28, 40) | 0},.6)`;
      g.lineWidth = 1; g.beginPath();
      for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + rand(-0.6, 0.6); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); }
      g.stroke();
    });
    // опавшие листья, шишки, камни, цветы
    scatter(g, 3000, 0, 0, W, H, (x, y) => {
      g.fillStyle = ['rgba(150,110,50,.55)', 'rgba(120,80,40,.5)', 'rgba(170,140,60,.45)', 'rgba(90,70,40,.5)'][Math.random() * 4 | 0];
      g.beginPath(); g.ellipse(x, y, rand(1.5, 3.5), rand(1, 2), rand(0, 3), 0, Math.PI * 2); g.fill();
    });
    scatter(g, 160, 0, 0, W, H, (x, y) => {
      const r = rand(3, 9);
      g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.ellipse(x + 2, y + 2, r, r * 0.75, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = `rgb(${rand(110, 140) | 0},${rand(110, 135) | 0},${rand(100, 120) | 0})`; g.beginPath(); g.ellipse(x, y, r, r * 0.75, rand(0, 3), 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(255,255,255,.18)'; g.beginPath(); g.ellipse(x - r * 0.3, y - r * 0.3, r * 0.4, r * 0.25, 0, 0, Math.PI * 2); g.fill();
    });
    scatter(g, 400, 0, 0, W, H, (x, y) => { g.fillStyle = Math.random() < 0.5 ? 'rgba(240,240,220,.8)' : 'rgba(240,210,80,.8)'; g.beginPath(); g.arc(x, y, 1.3, 0, Math.PI * 2); g.fill(); });
  } else {
    // улица: асфальт с разметкой
    g.fillStyle = '#2a2c2e'; g.fillRect(0, 0, W, H);
    scatter(g, 6000, 0, 0, W, H, (x, y) => { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${rand(0.03, 0.08)})`; g.fillRect(x, y, rand(1, 3), rand(1, 3)); });
    g.strokeStyle = 'rgba(230,200,70,.35)'; g.lineWidth = 4; g.setLineDash([26, 18]);
    for (const x of [40, W - 40]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    g.setLineDash([]);
    // пол здания: бетон
    const bx = 200, by = 80, bw = W - 400, bh = H - 160;
    g.fillStyle = '#67655d'; g.fillRect(bx, by, bw, bh);
    scatter(g, 220, bx, by, bw, bh, (x, y) => {
      const r = rand(30, 120), gr = g.createRadialGradient(x, y, 0, x, y, r);
      const dark = Math.random() < 0.6;
      gr.addColorStop(0, dark ? 'rgba(30,28,24,.16)' : 'rgba(255,250,235,.07)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    });
    scatter(g, 9000, bx, by, bw, bh, (x, y) => { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${rand(0.03, 0.09)})`; g.fillRect(x, y, 1.5, 1.5); });
    // швы плит
    g.strokeStyle = 'rgba(0,0,0,.22)'; g.lineWidth = 1.5;
    for (let x = bx; x <= bx + bw; x += 80) { g.beginPath(); g.moveTo(x, by); g.lineTo(x, by + bh); g.stroke(); }
    for (let y = by; y <= by + bh; y += 80) { g.beginPath(); g.moveTo(bx, y); g.lineTo(bx + bw, y); g.stroke(); }
    // трещины
    g.strokeStyle = 'rgba(20,18,15,.45)'; g.lineWidth = 1;
    scatter(g, 70, bx, by, bw, bh, (x, y) => {
      g.beginPath(); g.moveTo(x, y); let a = rand(0, 6);
      for (let i = 0; i < 6; i++) { a += rand(-0.7, 0.7); x += Math.cos(a) * rand(6, 16); y += Math.sin(a) * rand(6, 16); g.lineTo(x, y); }
      g.stroke();
    });
    // мусор и пятна масла
    scatter(g, 40, bx, by, bw, bh, (x, y) => { g.fillStyle = 'rgba(10,10,12,.25)'; g.beginPath(); g.ellipse(x, y, rand(8, 26), rand(5, 14), rand(0, 3), 0, Math.PI * 2); g.fill(); });
    scatter(g, 500, bx, by, bw, bh, (x, y) => { g.fillStyle = `rgba(${rand(90, 140) | 0},${rand(85, 125) | 0},${rand(70, 100) | 0},.7)`; g.fillRect(x, y, rand(1, 4), rand(1, 3)); });
    // разметка на полу
    g.fillStyle = 'rgba(230,200,60,.3)'; g.font = 'bold 40px system-ui'; g.textAlign = 'center';
    g.fillText('▶', 320, cy + 14); g.fillText('◀', W - 320, cy + 14);
    g.font = 'bold 54px system-ui'; g.fillStyle = 'rgba(255,255,255,.07)';
    [['1', 320, 240], ['2', 560, 240], ['3', 320, 900], ['4', 560, 900]].forEach(([t, x, y]) => { g.fillText(t, x, y); g.fillText(t, W - x, y); });
  }
  // базы (мертвятники)
  const bw = MAP.baseW;
  SPAWNS.forEach((sp, t) => {
    const x0 = t === 0 ? 0 : W - bw;
    g.fillStyle = t === 0 ? 'rgba(255,138,31,.12)' : 'rgba(63,160,255,.12)';
    g.fillRect(x0, cy - 220, bw, 440);
    g.strokeStyle = t === 0 ? 'rgba(255,138,31,.5)' : 'rgba(63,160,255,.5)'; g.lineWidth = 3; g.setLineDash([12, 8]);
    g.strokeRect(x0 + 2, cy - 220, bw - 4, 440); g.setLineDash([]);
    g.fillStyle = 'rgba(255,255,255,.3)'; g.font = 'bold 18px system-ui'; g.textAlign = 'center';
    g.fillText(t === 0 ? 'БАЗА TGT' : 'БАЗА ПРОТ.', t === 0 ? bw / 2 : W - bw / 2, cy + 245);
  });
  // запечённые мягкие тени от стен, ящиков и крон
  g.save();
  if ('filter' in g) g.filter = 'blur(5px)';
  g.fillStyle = 'rgba(0,0,0,.36)';
  for (const o of OBST) {
    const h = heightOf(o); if (!h) continue;
    const dx = SUN.x * h, dy = SUN.y * h;
    const pts = [[o.x, o.y], [o.x + o.w, o.y], [o.x, o.y + o.h], [o.x + o.w, o.y + o.h]];
    const hp = hull(pts.concat(pts.map(([x, y]) => [x + dx, y + dy])));
    g.beginPath(); hp.forEach(([x, y]) => g.lineTo(x, y)); g.closePath(); g.fill();
  }
  if ('filter' in g) g.filter = 'blur(14px)';
  g.fillStyle = 'rgba(0,0,0,.32)';
  for (const t of TREES) { g.beginPath(); g.arc(t.x + SUN.x * t.h * 0.75, t.y + SUN.y * t.h * 0.75, t.r * 0.95, 0, Math.PI * 2); g.fill(); }
  if ('filter' in g) g.filter = 'blur(6px)';
  g.fillStyle = 'rgba(0,0,0,.28)';
  for (const b of BUSHES) { g.beginPath(); g.ellipse(b.x + 12, b.y + 16, b.r, b.r * 0.9, 0, 0, Math.PI * 2); g.fill(); }
  g.restore();
  // стволы деревьев (видны, когда крона прозрачна)
  for (const t of TREES) {
    g.fillStyle = '#3b2a1a'; g.beginPath(); g.arc(t.x, t.y, 11, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#4e3824'; g.beginPath(); g.arc(t.x - 2, t.y - 2, 7, 0, Math.PI * 2); g.fill();
  }
}
// следы на земле: рассыпанные шары, отметины гранат
function bbDecal(x, y) {
  if (!groundCtx) return;
  groundCtx.fillStyle = 'rgba(245,245,235,.85)';
  groundCtx.beginPath(); groundCtx.arc(x + rand(-3, 3), y + rand(-3, 3), 1.3, 0, Math.PI * 2); groundCtx.fill();
}
function scorchDecal(x, y, r) {
  if (!groundCtx) return;
  const gr = groundCtx.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, 'rgba(30,25,15,.35)'); gr.addColorStop(1, 'rgba(30,25,15,0)');
  groundCtx.fillStyle = gr; groundCtx.fillRect(x - r, y - r, r * 2, r * 2);
}
function loadMap(id) {
  const m = MAPS[id] || MAPS.forest;
  MAP = m;
  WORLD.w = m.w; WORLD.h = m.h;
  OBST.length = 0; BUSHES.length = 0; TREES.length = 0;
  const info = m.build();
  m.baseW = info.spawnX * 2 + (m.theme === 'cqb' ? 0 : -20);
  SPAWNS[0].x = info.spawnX; SPAWNS[1].x = WORLD.w - info.spawnX;
  SPAWNS[0].y = SPAWNS[1].y = WORLD.h / 2;
  FLAG_DEFS = info.flags;
  BUSHES.forEach((b, i) => { b.sprite = foliageSprite(b.r, BUSH_PAL, Math.round(b.r * 1.4), i + 1); b.rustle = 0; });
  TREES.forEach((t, i) => { t.sprite = foliageSprite(t.r, TREE_PAL, Math.round(t.r * 2), i + 40); t.alpha = 1; });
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
