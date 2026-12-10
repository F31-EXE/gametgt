'use strict';
// =====================================================================
//  TGT: Страйкбол — отрисовка: мир, бойцы, свет, туман, HUD
// =====================================================================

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

// ---------------------------------------------------------------------
//  Ввод: клавиатура и мышь → объект input бойца (локально или по сети)
// ---------------------------------------------------------------------
const keys = {};
const mouse = { x: 0, y: 0, down: false, aim: false };
const oneShot = { reload: false, ability: false, giveUp: false, swap: false, nadeFlash: false, nadeSmoke: false, light: false };
function inGame() { return G && !G.demo && !G.over && document.getElementById('menu').classList.contains('hidden'); }
window.addEventListener('keydown', e => {
  keys[e.code] = true;
  if (!inGame()) return;
  if (e.code === 'Escape') togglePause();
  if (e.code === 'KeyR') oneShot.reload = true;
  if (e.code === 'KeyQ') oneShot.ability = true;
  if (e.code === 'KeyX' || e.code === 'Digit1' || e.code === 'Digit2') oneShot.swap = e.code === 'KeyX' || (e.code === 'Digit1') === (G.player && G.player.slot === 1);
  if (e.code === 'KeyG') oneShot.nadeFlash = true;
  if (e.code === 'KeyV') oneShot.nadeSmoke = true;
  if (e.code === 'KeyF') oneShot.light = true;
  if (e.code === 'Space') { e.preventDefault(); oneShot.giveUp = true; }
  if (e.code === 'KeyM' && (G.paused || G.pauseView)) quitToMenu();
});
window.addEventListener('keyup', e => { keys[e.code] = false; });
canvas.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
canvas.addEventListener('mousedown', e => { if (e.button === 0) mouse.down = true; if (e.button === 2) mouse.aim = true; audioUnlock(); });
window.addEventListener('mouseup', e => { if (e.button === 0) mouse.down = false; if (e.button === 2) mouse.aim = false; });
window.addEventListener('blur', () => { mouse.down = mouse.aim = false; for (const k in keys) keys[k] = false; });
canvas.addEventListener('contextmenu', e => e.preventDefault());
// текущий ввод игрока на этом компьютере
function readLocalInput() {
  let mx = 0, my = 0;
  if (keys.KeyW || keys.ArrowUp) my -= 1;
  if (keys.KeyS || keys.ArrowDown) my += 1;
  if (keys.KeyA || keys.ArrowLeft) mx -= 1;
  if (keys.KeyD || keys.ArrowRight) mx += 1;
  let w = toWorld(mouse.x, mouse.y), fire = mouse.down, use = !!keys.KeyE;
  // сенсорное управление: левый стик — ход, правый — прицел и огонь
  if (TOUCH.active && G && G.player) {
    const m = TOUCH.move, a = TOUCH.aim, P = G.player;
    if (m) { mx = clamp((m.x - m.ox) / 55, -1, 1); my = clamp((m.y - m.oy) / 55, -1, 1); }
    if (a) {
      const dx = a.x - a.ox, dy = a.y - a.oy, l = Math.hypot(dx, dy);
      if (l > 8) TOUCH.aimAng = Math.atan2(dy, dx);
      fire = l > 32;
    } else fire = false;
    const reach = Math.min(F(P).range * 0.8, 420);
    w = { x: P.x + Math.cos(TOUCH.aimAng) * reach, y: P.y + Math.sin(TOUCH.aimAng) * reach };
    use = use || TOUCH.use;
  }
  const paused = G && G.paused;
  const inp = { mx: paused ? 0 : mx, my: paused ? 0 : my, ax: Math.round(w.x), ay: Math.round(w.y), fire: fire && !paused, use: use && !paused, ...oneShot };
  for (const k in oneShot) oneShot[k] = false;
  return inp;
}

// ---------------------------------------------------------------------
//  Сенсорное управление (телефон, планшет)
// ---------------------------------------------------------------------
const TOUCH = { active: false, move: null, aim: null, aimAng: 0, use: false, useId: null };
function touchButtons() {
  const r = Math.max(26, Math.min(VW, VH) * 0.055), x = VW - r - 14, gap = r * 2 + 10;
  const list = [['R', 'reload'], ['Q', 'ability'], ['X', 'swap'], ['G', 'nadeFlash'], ['V', 'nadeSmoke'], ['F', 'light'], ['E', 'use']];
  const top = VW < 760 ? 14 + Math.min(130, VW * 0.3) * WORLD.h / WORLD.w + r + 24 : VH * 0.22;
  const out = list.map(([label, act], i) => ({ label, act, r, x: x - (i % 2) * gap, y: top + Math.floor(i / 2) * gap }));
  out.push({ label: '⏸', act: 'pause', r: r * 0.8, x: VW / 2 + 240, y: 40 });
  out.push({ label: '✋', act: 'giveUp', r, x: VW / 2, y: VH / 2 + 90, onlyDown: true });
  return out;
}
function touchAt(t) { return { x: t.clientX, y: t.clientY }; }
canvas.addEventListener('touchstart', e => {
  e.preventDefault(); audioUnlock();
  TOUCH.active = true;
  if (!inGame()) return;
  for (const t of e.changedTouches) {
    const p = touchAt(t);
    const btn = touchButtons().find(b => Math.hypot(p.x - b.x, p.y - b.y) < b.r * 1.15 && (!b.onlyDown || (G.player && G.player.state === 'down')));
    if (btn) {
      if (btn.act === 'pause') togglePause();
      else if (btn.act === 'use') { TOUCH.use = true; TOUCH.useId = t.identifier; }
      else oneShot[btn.act] = true;
      continue;
    }
    if (G.paused || G.pauseView) { quitToMenu(); return; }
    if (p.x < VW * 0.45 && !TOUCH.move) TOUCH.move = { id: t.identifier, ox: p.x, oy: p.y, x: p.x, y: p.y };
    else if (!TOUCH.aim) TOUCH.aim = { id: t.identifier, ox: p.x, oy: p.y, x: p.x, y: p.y };
  }
}, { passive: false });
canvas.addEventListener('touchmove', e => {
  e.preventDefault();
  for (const t of e.changedTouches) {
    const p = touchAt(t);
    for (const st of [TOUCH.move, TOUCH.aim]) if (st && st.id === t.identifier) {
      st.x = p.x; st.y = p.y;
      const dx = st.x - st.ox, dy = st.y - st.oy, l = Math.hypot(dx, dy);
      if (l > 70) { st.ox = st.x - dx / l * 70; st.oy = st.y - dy / l * 70; }   // стик «едет» за пальцем
    }
  }
}, { passive: false });
function touchEnd(e) {
  for (const t of e.changedTouches) {
    if (TOUCH.move && TOUCH.move.id === t.identifier) TOUCH.move = null;
    if (TOUCH.aim && TOUCH.aim.id === t.identifier) TOUCH.aim = null;
    if (TOUCH.useId === t.identifier) { TOUCH.use = false; TOUCH.useId = null; }
  }
}
canvas.addEventListener('touchend', touchEnd);
canvas.addEventListener('touchcancel', touchEnd);
function drawTouch() {
  if (!TOUCH.active) return;
  ctx.save();
  for (const [st, col] of [[TOUCH.move, '255,255,255'], [TOUCH.aim, '255,138,31']]) {
    if (!st) continue;
    ctx.strokeStyle = `rgba(${col},.35)`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(st.ox, st.oy, 70, 0, 7); ctx.stroke();
    ctx.fillStyle = `rgba(${col},.45)`; ctx.beginPath(); ctx.arc(st.x, st.y, 28, 0, 7); ctx.fill();
  }
  if (!TOUCH.move) { ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.font = '14px system-ui'; ctx.textAlign = 'center'; ctx.fillText('ход', VW * 0.18, VH * 0.75); }
  if (!TOUCH.aim) { ctx.fillStyle = 'rgba(255,138,31,.25)'; ctx.font = '14px system-ui'; ctx.textAlign = 'center'; ctx.fillText('прицел и огонь', VW * 0.7, VH * 0.75); }
  for (const b of touchButtons()) {
    if (b.onlyDown && !(G.player && G.player.state === 'down')) continue;
    ctx.fillStyle = b.act === 'use' && TOUCH.use ? 'rgba(255,138,31,.6)' : 'rgba(10,12,8,.55)';
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.3)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = `bold ${Math.round(b.r * 0.75)}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(b.label, b.x, b.y + 1);
  }
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
}

const cam = { x: 0, y: 0 };
// приближение камеры: в здании ближе, в лесу дальше
let ZOOM = 1.3;
function toWorld(sx, sy) { return { x: sx / ZOOM + cam.x, y: sy / ZOOM + cam.y }; }
// ---------------------------------------------------------------------
//  Спрайты из папки assets/sprites (если есть). Нет файла — рисуем кодом.
//  <id>.png — боец TGT, enemy_<id>.png или enemy.png — противник, clown.png — манекен.
//  Вид строго сверху, боец смотрит вправо, прозрачный фон, квадрат (лучше 256–512 px).
// ---------------------------------------------------------------------
const SPRITE_SIZE = 48;          // размер спрайта в игре (в пикселях мира, до увеличения 1.25)
const SPRITES = {};
function loadSprite(key, file) {
  const img = new Image();
  img.onload = () => { SPRITES[key] = img; };
  img.src = 'assets/sprites/' + file;
}
for (const fid of FIGHTER_ORDER) { loadSprite(fid, fid + '.png'); loadSprite('enemy_' + fid, 'enemy_' + fid + '.png'); }
loadSprite('enemy', 'enemy.png');
loadSprite('clown', 'clown.png');
function unitSprite(u) {
  return u.team === 0 ? SPRITES[u.fid] : (SPRITES['enemy_' + u.fid] || SPRITES.enemy);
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
  const look = team === 0 || (G && G.cfg.versus) ? f.look : { head: 'helmet' };
  const vip = look.vip;
  // ботинки (шаг)
  const step = Math.sin(u.walk) * (Math.hypot(u.vx, u.vy) > 15 ? 5 : 0);
  ctx.fillStyle = '#2a2418';
  ctx.beginPath(); ctx.ellipse(-2 + step, 6, 4.5, 3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(-2 - step, -6, 4.5, 3, 0, 0, Math.PI * 2); ctx.fill();
  // гилли на плечах
  if ((team === 0 && f.ghillie) || u.camoT > 0) leafy(12, 9, 14, 5, u.idx);
  // привод
  const pistol = f.cls === 'pistol';
  const gunLen = pistol ? 13 : f.range > 750 ? 30 : f.mag >= 100 ? 26 : 22;
  if (!f.unarmed) {
    ctx.fillStyle = '#1b1b1b'; ctx.fillRect(pistol ? 8 : 2, 1, gunLen, 4);
    if (f.mag >= 100) { ctx.fillStyle = '#2b2b2b'; ctx.fillRect(9, 5, 8, 6); }
    if (f.range > 750) { ctx.fillStyle = '#111'; ctx.fillRect(8, 0, 8, 6); }
    if (f.silent) { ctx.fillStyle = '#333'; ctx.fillRect(gunLen - 2, 0.5, 8, 5); }
    if (u.light) { ctx.fillStyle = '#ffe9a8'; ctx.fillRect((pistol ? 8 : 2) + gunLen - 2, 4.5, 3, 2.5); }
  }
  // торс в камуфляже
  ctx.fillStyle = vip ? '#e9e9e4' : pat; ctx.beginPath(); ctx.ellipse(-1, 0, 8, 13, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 1; ctx.stroke();
  // плитник с подсумками (у VIP — галстук)
  if (vip) { ctx.fillStyle = '#a11'; ctx.fillRect(2, -1.5, 7, 3); }
  else ctx.fillStyle = VEST[team], ctx.fillRect(-6, -8, 11, 16);
  ctx.fillStyle = 'rgba(0,0,0,.25)'; for (let i = 0; i < 3; i++) ctx.fillRect(1, -6 + i * 4.5, 3.5, 3.5);
  if (f.medic && team === 0) { ctx.fillStyle = '#e33'; ctx.fillRect(-6, -1, 5, 2); ctx.fillRect(-4.5, -2.5, 2, 5); }
  if (look.antenna) { ctx.strokeStyle = '#111'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(-5, -9); ctx.lineTo(-13, -14); ctx.stroke(); }
  // руки к приводу
  ctx.strokeStyle = pat; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 10); ctx.lineTo(9, 5); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(16, 2); ctx.stroke();
  ctx.lineCap = 'butt';
  ctx.fillStyle = '#3b3828'; ctx.beginPath(); ctx.arc(9, 5, 2.5, 0, Math.PI * 2); ctx.arc(16, 2.5, 2.5, 0, Math.PI * 2); ctx.fill();
  // тактический щит перед собой
  if (f.shield) {
    ctx.fillStyle = '#2b2f33'; ctx.fillRect(15, -15, 6, 30);
    ctx.fillStyle = '#7fb0c8'; ctx.fillRect(16, -5, 4, 10);
    ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 1; ctx.strokeRect(15, -15, 6, 30);
  }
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
  const spr = unitSprite(u);
  if (spr) {
    ctx.drawImage(spr, -SPRITE_SIZE / 2, -SPRITE_SIZE / 2, SPRITE_SIZE, SPRITE_SIZE);
    // повязка команды поверх картинки — чтобы своих и чужих было легко отличить
    ctx.strokeStyle = TEAM_COLORS[u.team]; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(-1, 0, 13, Math.PI * 1.25, Math.PI * 1.55); ctx.stroke();
    ctx.beginPath(); ctx.arc(-1, 0, 13, Math.PI * 0.45, Math.PI * 0.75); ctx.stroke();
  } else drawSoldier(u);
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
  if (SPRITES.clown) { ctx.scale(1.25, 1.25); ctx.drawImage(SPRITES.clown, -SPRITE_SIZE / 2, -SPRITE_SIZE / 2, SPRITE_SIZE, SPRITE_SIZE); ctx.restore(); return; }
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
// камера держит бойца в центре; за край карты уходит не дальше половины экрана
// ---------------------------------------------------------------------
//  Сценарии на карте: точки закладки, бомба, зона эвакуации, флаги, мишени
// ---------------------------------------------------------------------
function drawFlagCloth(x, y, team, time) {
  ctx.fillStyle = '#333'; ctx.fillRect(x - 1.5, y - 30, 3, 32);
  ctx.fillStyle = TEAM_COLORS[team];
  ctx.beginPath(); ctx.moveTo(x + 1, y - 30);
  for (let k = 0; k <= 6; k++) ctx.lineTo(x + 1 + k * 4, y - 30 + Math.sin(time * 6 + k) * 2);
  for (let k = 6; k >= 0; k--) ctx.lineTo(x + 1 + k * 4, y - 18 + Math.sin(time * 6 + k) * 2);
  ctx.closePath(); ctx.fill();
}
function drawObjectiveGround(time) {
  const o = G.obj; if (!o) return;
  if (o.kind === 'bomb') {
    for (const st of o.sites) {
      ctx.fillStyle = 'rgba(255,80,60,.1)'; ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(255,90,70,.6)'; ctx.lineWidth = 3; ctx.setLineDash([12, 8]); ctx.lineDashOffset = -time * 15;
      ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    }
    const b = o.bomb;
    if (b.state !== 'carried') {
      ctx.fillStyle = '#2b2b2b'; ctx.fillRect(b.x - 9, b.y - 6, 18, 12);
      ctx.fillStyle = '#c0392b'; ctx.fillRect(b.x - 7, b.y - 4, 6, 8);
      const blink = b.state === 'planted' ? (Math.sin(time * (b.timer < 10 ? 22 : 9)) > 0) : true;
      if (blink) { ctx.fillStyle = b.state === 'planted' ? '#ff2b1b' : '#ffd25a'; ctx.beginPath(); ctx.arc(b.x + 4, b.y, 2.5, 0, 7); ctx.fill(); }
      if (b.state === 'planted') { ctx.strokeStyle = `rgba(255,40,30,${0.3 + 0.3 * Math.sin(time * 9)})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(b.x, b.y, 22, 0, 7); ctx.stroke(); }
    }
  } else if (o.kind === 'vip') {
    const e = o.ex;
    ctx.fillStyle = 'rgba(80,255,120,.08)'; ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(110,255,140,.65)'; ctx.lineWidth = 3; ctx.setLineDash([14, 8]); ctx.lineDashOffset = -time * 20;
    ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, 7); ctx.stroke(); ctx.setLineDash([]);
  } else if (o.kind === 'ctf') {
    for (const fl of o.flags) {
      ctx.strokeStyle = TEAM_COLORS[fl.team]; ctx.globalAlpha = 0.5; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(fl.hx, fl.hy, 44, 0, 7); ctx.stroke(); ctx.globalAlpha = 1;
    }
  } else if (o.kind === 'range') {
    for (const t of o.targets) {
      ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.fillRect(t.x - 2, t.y + 14, 4, 10);
      if (!t.up) { ctx.fillStyle = '#6b5a3a'; ctx.fillRect(t.x - 14, t.y + 8, 28, 6); continue; }
      for (const [r, c] of [[16, '#f2efe6'], [12, '#c0392b'], [8, '#f2efe6'], [4, '#c0392b']]) { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(t.x, t.y, r, 0, 7); ctx.fill(); }
    }
  }
}
function drawObjectiveTop(time) {
  const o = G.obj; if (!o) return;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = 'bold 30px system-ui';
  if (o.kind === 'bomb') for (const st of o.sites) { ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillText(st.name, st.x + 2, st.y + 2); ctx.fillStyle = '#ff6b5b'; ctx.fillText(st.name, st.x, st.y); }
  if (o.kind === 'vip') { ctx.font = 'bold 18px system-ui'; ctx.fillStyle = '#7dff8a'; ctx.fillText('ЭВАКУАЦИЯ', o.ex.x, o.ex.y); }
  if (o.kind === 'ctf') for (const fl of o.flags) if (fl.state !== 'carried') drawFlagCloth(fl.x, fl.y, fl.team, time);
  ctx.textBaseline = 'alphabetic';
  // флаг и бомба у несущего — над головой
  for (const u of G.units) {
    if (u.state !== 'alive') continue;
    if (o.kind === 'ctf') for (const fl of o.flags) if (fl.state === 'carried' && fl.carrier === u.id) drawFlagCloth(u.x + 10, u.y - 4, fl.team, time);
    if (o.kind === 'bomb' && o.bomb.state === 'carried' && o.bomb.carrier === u.id && (u.team === G.player.team || G.visible[G.player.team].has(u))) { ctx.font = '16px system-ui'; ctx.fillText('💣', u.x, u.y - 34); }
    if (u.vip) { ctx.font = 'bold 13px system-ui'; ctx.fillStyle = '#fff'; ctx.fillText('★ VIP', u.x, u.y - 36); }
  }
}

function camAxis(target, world, view) {
  return clamp(target, -view / 2, world - view / 2);
}

// --- псевдо-3D: точка на высоте h «отклоняется» от центра экрана ---
const CAM_H = 720;
let camCX = 0, camCY = 0;
function proj(x, y, h) { const k = h / CAM_H; return [x + (x - camCX) * k, y + (y - camCY) * k]; }
const CONTAINER_PAL = [
  { top: '#9c3a2e', side: ['#5e2019', '#4f1b15', '#6d261d', '#431611'], edge: '#c0574a' },
  { top: '#2f5d8a', side: ['#1b3753', '#162e46', '#21405f', '#12273b'], edge: '#4d82b6' },
  { top: '#4f7a3a', side: ['#2d4721', '#263c1c', '#365226', '#203318'], edge: '#6f9e55' },
  { top: '#b07a24', side: ['#6b4915', '#5a3d11', '#7a5418', '#4c330e'], edge: '#d39c44' },
];
const BLOCK_COL = {
  forest: { top: '#bdb6a2', side: ['#57524a', '#45413a', '#6a645a', '#3d3a34'], edge: '#ddd6c2' },
  cqb:    { top: '#cfcbc1', side: ['#5d5a54', '#4a4843', '#6e6b64', '#42403b'], edge: '#efebe0' },
};
function drawBlock(o) {
  const h = heightOf(o); if (!h) return;
  const base = [[o.x, o.y], [o.x + o.w, o.y], [o.x + o.w, o.y + o.h], [o.x, o.y + o.h]];
  const top = base.map(([x, y]) => proj(x, y, h));
  const crate = o.type === 'crate';
  const pal = crate ? { top: '#a8814a', side: ['#5e4428', '#4c371f', '#6e5131', '#45321c'], edge: '#c79c66' }
    : o.type === 'log' ? { top: '#6b5034', side: ['#3e2c1b', '#33251a', '#4a3520', '#2c2016'], edge: '#8a6a45' }
    : o.type === 'plank' ? { top: '#8b6a44', side: ['#54402a', '#463522', '#614a31', '#3f2f1e'], edge: '#a88458' }
    : o.type === 'tent' ? { top: '#5d6a45', side: ['#3c4530', '#343c29', '#465036', '#2f3625'], edge: '#76845a' }
    : o.type === 'container' ? CONTAINER_PAL[Math.abs(Math.round(o.x * 7 + o.y * 3)) % CONTAINER_PAL.length]
    : o.type === 'machine' ? { top: '#4f5a63', side: ['#2c3338', '#252b2f', '#363e44', '#1f2428'], edge: '#7a8a96' }
    : o.type === 'low' ? (MAP.style === 'construction' ? { top: '#cbb37a', side: ['#8f7a4c', '#7d6a40', '#a08955', '#6f5e38'], edge: '#e0cc98' }
      : MAP.style === 'industrial' ? { top: '#2a2a2a', side: ['#151515', '#111', '#1c1c1c', '#0d0d0d'], edge: '#555' }
      : { top: '#9b8a62', side: ['#5f5338', '#53482f', '#6c5f41', '#4a402a'], edge: '#b8a679' })
    : BLOCK_COL[MAP.theme];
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
  if (MAP.style === 'winter') { ctx.fillStyle = 'rgba(244,249,252,.78)'; ctx.fill(); }
  if (o.type === 'container' || o.type === 'machine') {
    const [qx, qy] = top[0], qw = top[2][0] - qx, qh = top[2][1] - qy, along = qw > qh;
    ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 1;
    for (let k = 6; k < (along ? qw : qh); k += o.type === 'container' ? 7 : 18) { ctx.beginPath(); if (along) { ctx.moveTo(qx + k, qy); ctx.lineTo(qx + k, qy + qh); } else { ctx.moveTo(qx, qy + k); ctx.lineTo(qx + qw, qy + k); } ctx.stroke(); }
    if (o.type === 'machine') { ctx.fillStyle = '#d9b02b'; ctx.fillRect(qx + 3, qy + 3, 6, 6); ctx.fillStyle = '#c0392b'; ctx.beginPath(); ctx.arc(qx + qw - 8, qy + 8, 3, 0, 7); ctx.fill(); }
  }
  const [tx, ty] = top[0], tw = top[2][0] - tx, th = top[2][1] - ty;
  if (o.type === 'log') {
    // кора вдоль бревна и спилы на концах
    const along = tw > th;
    ctx.strokeStyle = 'rgba(30,20,10,.45)'; ctx.lineWidth = 1;
    for (let k = 1; k < 4; k++) {
      ctx.beginPath();
      if (along) { ctx.moveTo(tx + 4, ty + th * k / 4); ctx.lineTo(tx + tw - 4, ty + th * k / 4); }
      else { ctx.moveTo(tx + tw * k / 4, ty + 4); ctx.lineTo(tx + tw * k / 4, ty + th - 4); }
      ctx.stroke();
    }
    ctx.fillStyle = '#c9a46c';
    const er = Math.min(tw, th) / 2 - 1;
    if (along) { ctx.beginPath(); ctx.ellipse(tx + 3, ty + th / 2, 3, er, 0, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.ellipse(tx + tw - 3, ty + th / 2, 3, er, 0, 0, Math.PI * 2); ctx.fill(); }
    else { ctx.beginPath(); ctx.ellipse(tx + tw / 2, ty + 3, er, 3, 0, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.ellipse(tx + tw / 2, ty + th - 3, er, 3, 0, 0, Math.PI * 2); ctx.fill(); }
  } else if (o.type === 'plank') {
    ctx.strokeStyle = 'rgba(40,25,10,.4)'; ctx.lineWidth = 1;
    const along = tw > th;
    for (let k = 14; k < (along ? tw : th); k += 14) { ctx.beginPath(); if (along) { ctx.moveTo(tx + k, ty); ctx.lineTo(tx + k, ty + th); } else { ctx.moveTo(tx, ty + k); ctx.lineTo(tx + tw, ty + k); } ctx.stroke(); }
  } else if (o.type === 'tent') {
    ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(tx, ty + th / 2); ctx.lineTo(tx + tw, ty + th / 2); ctx.stroke();   // конёк
  } else if (crate) {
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
function ambientKind() {
  const w = G.env.weather;
  if (w === 'rain') return 'rain';
  if (w === 'snow' || MAP.style === 'winter') return 'snow';
  if (MAP.theme === 'forest') return 'leaves';
  return 'dust';
}
function updateAmbient(dt) {
  const kind = ambientKind();
  if (G.ambKind !== kind) { G.amb = []; G.ambKind = kind; }
  const want = { rain: 160, snow: 110, leaves: 26, dust: 40 }[kind];
  while (G.amb.length < want) G.amb.push({ x: rand(0, VW), y: rand(-VH, VH), s: rand(0.5, 1.2), ph: rand(0, 6) });
  for (const p of G.amb) {
    if (kind === 'rain') { p.x += -160 * dt * p.s; p.y += 900 * dt * p.s; }
    else if (kind === 'snow') { p.x += (Math.sin(G.clock * 0.8 + p.ph) * 25 + 10) * dt; p.y += 45 * dt * p.s; }
    else if (kind === 'leaves') { p.x += (18 + Math.sin(G.clock + p.ph) * 20) * dt * p.s; p.y += 28 * dt * p.s; }
    else { p.x += Math.sin(G.clock * 0.3 + p.ph) * 6 * dt; p.y += Math.cos(G.clock * 0.2 + p.ph) * 5 * dt; }
    if (p.y > VH + 10) { p.y = -10; p.x = rand(0, VW + 100); }
    if (p.x > VW + 10) p.x = -10;
    if (p.x < -20) p.x = VW + 10;
  }
}
function drawAmbient() {
  const kind = G.ambKind;
  if (kind === 'rain') {
    ctx.strokeStyle = 'rgba(190,210,230,.35)'; ctx.lineWidth = 1.2; ctx.beginPath();
    for (const p of G.amb) { ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + 3 * p.s, p.y - 18 * p.s); }
    ctx.stroke();
    ctx.fillStyle = 'rgba(40,60,80,.12)'; ctx.fillRect(0, 0, VW, VH);
  } else if (kind === 'snow') {
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    for (const p of G.amb) { ctx.beginPath(); ctx.arc(p.x, p.y, 1.6 * p.s, 0, 7); ctx.fill(); }
  } else for (const p of G.amb || []) {
    if (kind === 'leaves') {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(G.clock * 2 * p.s + p.ph);
      ctx.fillStyle = `rgba(${150 + p.s * 50 | 0},${110 + p.s * 30 | 0},40,.75)`;
      ctx.beginPath(); ctx.ellipse(0, 0, 4 * p.s, 2 * p.s, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    } else {
      ctx.fillStyle = `rgba(255,245,220,${0.12 + 0.1 * Math.sin(G.clock + p.ph)})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, 1.2 * p.s, 0, Math.PI * 2); ctx.fill();
    }
  }
  // туман: белёсая дымка, гуще к краям
  if (G.env.weather === 'fog') {
    const r = Math.hypot(VW, VH) / 2, gr = ctx.createRadialGradient(VW / 2, VH / 2, r * 0.15, VW / 2, VH / 2, r);
    gr.addColorStop(0, 'rgba(210,215,215,.05)'); gr.addColorStop(1, 'rgba(210,215,215,.6)');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, VW, VH);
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
  const phone = VW < 760 ? 0.78 : 1;
  ZOOM = phone * ({ cqb: 1.45, bunker: 1.45, industrial: 1.3, construction: 1.3 }[MAP.style || MAP.theme] || (MAP.ground === 'camp' ? 1.35 : 1.25));
  const VWz = VW / ZOOM, VHz = VH / ZOOM;
  let focus;
  if (G.demo) {
    // демо за меню: камера медленно плывёт за случайным бойцом
    G.demoT = (G.demoT || 0) - 1 / 60;
    if (!G.demoFocus || G.demoT <= 0 || G.demoFocus.state !== 'alive') { const al = G.units.filter(u => u.state === 'alive'); G.demoFocus = al[Math.random() * al.length | 0] || P; G.demoT = 8; }
    focus = { x: G.demoFocus.x - VWz / 2, y: G.demoFocus.y - VHz / 2 };
  } else {
    // боец строго по центру; ПКМ — прицеливание: камера смещается к прицелу
    const w = toWorld(mouse.x, mouse.y), look = mouse.aim && P.state === 'alive' ? (F(P).range > 700 ? 0.5 : 0.3) : 0;
    focus = { x: P.x + (w.x - P.x) * look - VWz / 2, y: P.y + (w.y - P.y) * look - VHz / 2 };
  }
  const tx = camAxis(focus.x, WORLD.w, VWz), ty = camAxis(focus.y, WORLD.h, VHz);
  const k = G.demo ? 0.02 : mouse.aim ? 0.12 : 0.5;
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

  drawObjectiveGround(time);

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

  drawObjectiveTop(time);

  // гранаты в полёте
  for (const g of G.grenades) {
    const q = g.t / g.life, h = Math.sin(q * Math.PI) * 60;
    const [gx, gy] = proj(g.x, g.y, h);
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.arc(g.x + 3, g.y + 4, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = g.kind === 'smoke' ? '#ccc' : g.kind === 'flash' ? '#2d3338' : '#556b2f'; ctx.beginPath(); ctx.arc(gx, gy, 5, 0, Math.PI * 2); ctx.fill();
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
  const dark = G.env.dark, nvg = F(P).nvg && dark > 0.3;
  if (fogOn) {
    const poly = viewPolygon(P);
    const beams = dark > 0.3 ? G.units.filter(u => u !== P && u.light && u.state === 'alive' && dist(u, P) < 1500).map(u => beamPolygon(u, 520, 42)) : [];
    const FW = Math.ceil(VW / 2), FH = Math.ceil(VH / 2);
    if (fogC.width !== FW || fogC.height !== FH) { fogC.width = FW; fogC.height = FH; }
    fctx.setTransform(0.5 * ZOOM, 0, 0, 0.5 * ZOOM, 0, 0);
    fctx.globalCompositeOperation = 'source-over';
    fctx.filter = 'none';
    fctx.clearRect(0, 0, VWz, VHz);
    fctx.fillStyle = nvg ? 'rgba(2,10,4,.72)' : `rgba(3,6,10,${Math.min(0.96, 0.66 + 0.3 * dark)})`; fctx.fillRect(0, 0, VWz, VHz);
    fctx.globalCompositeOperation = 'destination-out';
    if ('filter' in fctx) fctx.filter = 'blur(3px)';
    fctx.beginPath();
    for (const [x, y] of poly) fctx.lineTo(x - cam.x + shx, y - cam.y + shy);
    fctx.closePath(); fctx.fill();
    // ночью светят лампы, чужие фонари и вспышки выстрелов
    if (dark > 0) {
      fctx.filter = 'none';
      for (const l of LAMPS) {
        const lx = l.x - cam.x, ly = l.y - cam.y, gr = fctx.createRadialGradient(lx, ly, 0, lx, ly, l.r);
        gr.addColorStop(0, 'rgba(0,0,0,.85)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        fctx.fillStyle = gr; fctx.fillRect(lx - l.r, ly - l.r, l.r * 2, l.r * 2);
      }
      fctx.fillStyle = 'rgba(0,0,0,.55)';
      for (const bp of beams) { fctx.beginPath(); for (const [x, y] of bp) fctx.lineTo(x - cam.x, y - cam.y); fctx.closePath(); fctx.fill(); }
      for (const fx of G.fx) if (fx.kind === 'flash') {
        const lx = fx.x - cam.x, ly = fx.y - cam.y, r = 120, gr = fctx.createRadialGradient(lx, ly, 0, lx, ly, r);
        gr.addColorStop(0, 'rgba(0,0,0,.9)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        fctx.fillStyle = gr; fctx.fillRect(lx - r, ly - r, r * 2, r * 2);
      }
    }
    fctx.filter = 'none';
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(fogC, 0, 0, VW, VH);
    // тёплый «свет» в конусе
    ctx.save(); WT_();
    const lit = P.light && dark > 0.3 && !nvg;
    const lg = ctx.createRadialGradient(P.x, P.y, 20, P.x, P.y, viewLen(P));
    lg.addColorStop(0, lit ? 'rgba(255,235,190,.22)' : 'rgba(255,230,170,.10)'); lg.addColorStop(1, 'rgba(255,230,170,0)');
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = lg; ctx.beginPath(); for (const [x, y] of poly) ctx.lineTo(x, y); ctx.closePath(); ctx.fill();
    // лучи чужих фонарей видно в темноте — они выдают владельца
    for (const bp of beams) {
      const [ox, oy] = bp[Math.floor(bp.length / 2)];
      ctx.fillStyle = 'rgba(255,235,190,.08)'; ctx.beginPath(); for (const [x, y] of bp) ctx.lineTo(x, y); ctx.closePath(); ctx.fill(); void ox; void oy;
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
  }

  if (!fogOn && dark > 0 && !G.demo) { ctx.fillStyle = `rgba(3,6,10,${0.45 * dark})`; ctx.fillRect(0, 0, VW, VH); }
  // ПНВ: зелёная картинка
  if (nvg && !G.demo) {
    ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = 'rgb(90,255,120)'; ctx.fillRect(0, 0, VW, VH);
    ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = 'rgba(20,70,25,.25)'; ctx.fillRect(0, 0, VW, VH);
    ctx.globalCompositeOperation = 'source-over';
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
  if (P.blindT > 0 && !G.demo) { ctx.fillStyle = `rgba(255,255,250,${Math.min(1, P.blindT / 1.6)})`; ctx.fillRect(0, 0, VW, VH); }
  if (!G.demo) { drawHUD(); drawCrosshair(); drawTouch(); }
}

function roundRect(x, y, w, h, r) { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); }

function fmtTime(t) { t = Math.max(0, t); return t === Infinity ? '∞' : `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`; }
// строка цели сценария
function objectiveLine() {
  const o = G.obj, P = G.player;
  if (!o) return G.mode.noRespawn ? `${G.mode.name}: бойцов в строю` : `${G.mode.name} · до ${G.cfg.target} ${G.mode.unit}`;
  if (o.kind === 'bomb') {
    const b = o.bomb, att = P.team === 0;
    if (b.state === 'planted') return `💣 Бомба на ${b.site}: ${Math.ceil(b.timer)} с — ${att ? 'защищайте её!' : 'разминируйте (E)!'}`;
    if (b.state === 'dropped') return att ? 'Бомба упала — подберите её!' : 'Бомба упала — не дайте её поднять!';
    const c = unitById(b.carrier);
    return att ? (c === P ? 'Бомба у вас: заложите на A или C (держать E)' : `Бомба у ${c ? c.name : '—'}: прикройте его`) : 'Не дайте заложить бомбу на A и C';
  }
  if (o.kind === 'vip') return P.team === 0 ? 'Доведите VIP до зоны эвакуации →' : 'Не дайте VIP дойти до эвакуации — он безоружен';
  if (o.kind === 'ctf') return `Захват флага · до ${G.cfg.target}: принеси флаг противника к своему`;
  if (o.kind === 'range') return `Стрельбище: ${o.score} очков · попаданий ${o.hits}/${o.shots}`;
  return '';
}
function panel(x, y, w, h) { ctx.fillStyle = 'rgba(10,12,8,.78)'; roundRect(x, y, w, h, 8); ctx.fill(); }

function drawHUD() {
  const P = G.player, f = F(P), o = G.obj;
  const small = VW < 760;   // телефон: компактный интерфейс
  ctx.textBaseline = 'alphabetic';
  const cx = small ? VW * 0.31 : VW / 2;
  // счёт и время
  if (small) { ctx.save(); ctx.translate(cx, 0); ctx.scale(0.62, 0.62); ctx.translate(-cx, 0); }
  panel(cx - 210, 10, 420, 58);
  ctx.font = 'bold 24px system-ui';
  if (o && o.kind === 'range') {
    ctx.textAlign = 'center'; ctx.fillStyle = TEAM_COLORS[0]; ctx.fillText(`${o.score} очков`, cx, 46);
    ctx.fillStyle = '#ddd'; ctx.font = '14px system-ui'; ctx.fillText(fmtTime(o.time), cx, 28);
  } else if (o && o.kind === 'vip') {
    ctx.textAlign = 'center'; ctx.fillStyle = TEAM_COLORS[0]; ctx.fillText(`Путь VIP: ${G.score[0]}%`, cx, 50);
    ctx.fillStyle = '#ddd'; ctx.font = '14px system-ui'; ctx.fillText(fmtTime(G.time), cx, 28);
  } else {
    const mine = P.team, other = 1 - mine;
    ctx.textAlign = 'right'; ctx.fillStyle = TEAM_COLORS[0]; ctx.fillText(`${teamName(0)} ${G.score[0]}`, cx - 50, 46);
    ctx.textAlign = 'left'; ctx.fillStyle = TEAM_COLORS[1]; ctx.fillText(`${G.score[1]} ${teamName(1)}`, cx + 50, 46);
    ctx.textAlign = 'center'; ctx.fillStyle = '#ddd'; ctx.font = '14px system-ui';
    ctx.fillText(fmtTime(o && o.kind === 'bomb' && o.bomb.state === 'planted' ? o.bomb.timer : G.time), cx, 30);
    G.flags.forEach((fl, i) => {
      const x = cx + (i - (G.flags.length - 1) / 2) * 24;
      ctx.fillStyle = fl.owner === -1 ? '#666' : TEAM_COLORS[fl.owner]; ctx.fillRect(x - 9, 40, 18, 18);
      ctx.fillStyle = '#111'; ctx.font = 'bold 12px system-ui'; ctx.fillText(fl.name, x, 54);
    });
    if (mine !== undefined && G.cfg.versus) { ctx.fillStyle = TEAM_COLORS[mine]; ctx.font = '11px system-ui'; ctx.fillText(`вы: ${teamName(mine).toLowerCase()}`, cx, 64); void other; }
  }
  if (small) ctx.restore();
  ctx.font = `bold ${small ? 11 : 13}px system-ui`; ctx.textAlign = 'center';
  const ol = objectiveLine();
  ctx.fillStyle = o && o.kind === 'bomb' && o.bomb.state === 'planted' ? '#ff6b5b' : '#e8e2c8';
  ctx.fillText(ol, small ? VW / 2 : cx, small ? 62 : 86, VW - 20);
  if (G.reveal[P.team] > 0) { ctx.fillStyle = TEAM_COLORS[0]; ctx.font = 'bold 14px system-ui'; ctx.fillText(`РАЗВЕДКА: противник отмечен (${G.reveal[P.team].toFixed(0)} с)`, cx, 106); }
  // закладка / разминирование
  if (P.useP > 0 && o && o.kind === 'bomb') {
    const tot = P.team === 0 ? PLANT_TIME : DEFUSE_TIME, w = 260;
    panel(cx - w / 2 - 8, VH / 2 + 50, w + 16, 40);
    ctx.fillStyle = '#333'; ctx.fillRect(cx - w / 2, VH / 2 + 72, w, 10);
    ctx.fillStyle = P.team === 0 ? '#ff6b5b' : '#7dff8a'; ctx.fillRect(cx - w / 2, VH / 2 + 72, w * clamp(P.useP / tot, 0, 1), 10);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 13px system-ui'; ctx.fillText(P.team === 0 ? 'Закладываю бомбу…' : 'Разминирую…', cx, VH / 2 + 66);
  }

  // панель бойца
  const y0 = VH - 104;
  if (small) { ctx.save(); const k = (VW - 16) / 412; ctx.translate(8, VH); ctx.scale(Math.min(1, k), Math.min(1, k)); ctx.translate(-12, -VH); }
  panel(12, y0, 400, 92);
  ctx.textAlign = 'left'; ctx.fillStyle = TEAM_COLORS[P.team]; ctx.font = 'bold 18px system-ui';
  ctx.fillText(`${P.name} · ${f.role}`, 24, y0 + 24, 250);
  ctx.fillStyle = '#9aa18c'; ctx.font = '12px system-ui';
  const wline = `${P.slot ? '[X] ' : ''}${f.weaponName}${f.upgrades.length ? ' · ' + f.upgrades.map(k => UPGRADES[k].name).join(', ') : ''}${P.st1 ? `   (X — ${P.slot ? P.st0.weaponName : P.st1.weaponName})` : ''}`;
  ctx.fillText(wline, 24, y0 + 42, 370);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 26px system-ui';
  const ammoTxt = f.unarmed ? '—' : P.reloadT > 0 ? '…' : `${P.ammo}`;
  ctx.fillText(ammoTxt, 24, y0 + 74);
  const aw = ctx.measureText(ammoTxt).width;
  ctx.font = '14px system-ui'; ctx.fillStyle = '#9aa18c';
  const reserve = P.slot === 0 && P.reserve !== Infinity ? `  запас: ${P.reserve} маг.` : '';
  ctx.fillText(f.unarmed ? 'безоружен' : `/ ${f.mag}${reserve}`, 30 + aw, y0 + 74);
  // гранаты, фонарь
  const items = [];
  if (P.nades.flash) items.push(`G свет ×${P.nades.flash}`);
  if (P.nades.smoke) items.push(`V дым ×${P.nades.smoke}`);
  if (G.env.dark > 0.3) items.push(f.nvg ? 'ПНВ' : `F фонарь: ${P.light ? 'вкл' : 'выкл'}`);
  if (f.shield) items.push('щит');
  ctx.font = '12px system-ui'; ctx.fillStyle = '#e8e2c8'; ctx.fillText(items.join(' · '), 24, y0 + 88, 370);
  const ax = 245, ay = y0 + 52, ready = P.abilityCD <= 0;
  if (P.kit !== 'none') {
    ctx.fillStyle = ready ? TEAM_COLORS[0] : '#3a3f33'; roundRect(ax, ay, 155, 24, 5); ctx.fill();
    if (!ready) { ctx.fillStyle = 'rgba(255,138,31,.5)'; roundRect(ax, ay, 155 * (1 - P.abilityCD / f.cd), 24, 5); ctx.fill(); }
    ctx.fillStyle = ready ? '#111' : '#ddd'; ctx.font = 'bold 13px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(`[Q] ${f.ability}${ready ? '' : ' ' + Math.ceil(P.abilityCD)}`, ax + 77, ay + 17);
    if (P.camoT > 0) { ctx.fillStyle = '#9fd27a'; ctx.font = '12px system-ui'; ctx.fillText(`маскировка ${P.camoT.toFixed(0)} с`, ax + 77, ay - 6); }
  }

  if (small) ctx.restore();
  // своя команда (на телефоне — не показываем, места мало)
  ctx.textAlign = 'left';
  if (!small) G.units.filter(u => u.team === P.team).forEach((u, i) => {
    const y = 124 + i * 22;
    ctx.fillStyle = 'rgba(10,12,8,.6)'; ctx.fillRect(12, y - 15, 270, 20);
    ctx.fillStyle = u.state === 'alive' ? '#7dff8a' : u.state === 'down' ? '#ffd25a' : '#ff5b5b';
    ctx.beginPath(); ctx.arc(24, y - 5, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ddd'; ctx.font = '12px system-ui';
    const st = u.state === 'alive' ? '' : u.state === 'down' ? ` ✋ ${Math.ceil(u.downT)}с` : u.outT === Infinity ? ' выбыл' : ' мертвятник';
    ctx.fillText(`${u.ctrl === 'human' ? '👤 ' : ''}${u.name} (${u.st0.role}, ${u.st0.weaponName})${st}`, 34, y, 242);
  });

  // лента событий
  ctx.textAlign = 'right'; ctx.font = small ? '11px system-ui' : '13px system-ui';
  const feedY = small ? VH - 130 : 40 + 200 * WORLD.h / WORLD.w;
  (small ? G.feed.slice(0, 3) : G.feed).forEach((fd, i) => { ctx.globalAlpha = Math.min(1, fd.t); ctx.fillStyle = fd.color; ctx.fillText(fd.text, VW - 16, feedY + i * 18); });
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
  if (G.paused || G.pauseView) {
    ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(0, 0, VW, VH);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 36px system-ui'; ctx.fillText('ПАУЗА', VW / 2, VH / 2);
    ctx.font = '16px system-ui'; ctx.fillText(NET.role === 'solo' ? 'Esc — продолжить · M — выйти в меню' : 'Онлайн: игра идёт дальше. Esc — вернуться · M — выйти в меню', VW / 2, VH / 2 + 30);
  }
}

function drawMinimap() {
  const mw = VW < 760 ? Math.min(130, VW * 0.3) : 200, mh = mw * WORLD.h / WORLD.w, x0 = VW - mw - 14, y0 = 14, s = mw / WORLD.w;
  ctx.fillStyle = 'rgba(10,12,8,.75)'; ctx.fillRect(x0 - 4, y0 - 4, mw + 8, mh + 8);
  ctx.fillStyle = MAP.style === 'winter' ? '#c9d3d8' : MAP.theme === 'cqb' ? '#4a4a46' : '#34402a'; ctx.fillRect(x0, y0, mw, mh);
  for (const r of REGIONS) { ctx.fillStyle = 'rgba(255,255,255,.15)'; ctx.fillRect(x0 + r.x * s, y0 + r.y * s, r.w * s, r.h * s); }
  ctx.fillStyle = '#999'; for (const o of OBST) ctx.fillRect(x0 + o.x * s, y0 + o.y * s, Math.max(1, o.w * s), Math.max(1, o.h * s));
  ctx.fillStyle = '#1f3d18'; for (const b of BUSHES) { ctx.beginPath(); ctx.arc(x0 + b.x * s, y0 + b.y * s, b.r * s, 0, Math.PI * 2); ctx.fill(); }
  for (const f of G.flags) { ctx.strokeStyle = f.owner === -1 ? '#bbb' : TEAM_COLORS[f.owner]; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x0 + f.x * s, y0 + f.y * s, FLAG_R * s, 0, Math.PI * 2); ctx.stroke(); }
  const o = G.obj, mm = (x, y) => [x0 + x * s, y0 + y * s];
  if (o && o.kind === 'bomb') {
    ctx.font = 'bold 10px system-ui'; ctx.textAlign = 'center';
    for (const st of o.sites) { const [x, y] = mm(st.x, st.y); ctx.strokeStyle = '#ff6b5b'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, st.r * s, 0, 7); ctx.stroke(); ctx.fillStyle = '#ff6b5b'; ctx.fillText(st.name, x, y + 3); }
    if (o.bomb.state !== 'carried' || G.player.team === 0) { const [x, y] = mm(o.bomb.x, o.bomb.y); ctx.fillStyle = (G.clock * 3 | 0) % 2 ? '#ff3b2b' : '#ffd25a'; ctx.fillRect(x - 3, y - 3, 6, 6); }
  } else if (o && o.kind === 'vip') {
    const [x, y] = mm(o.ex.x, o.ex.y); ctx.strokeStyle = '#7dff8a'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, o.ex.r * s, 0, 7); ctx.stroke();
  } else if (o && o.kind === 'ctf') {
    for (const fl of o.flags) { const [x, y] = mm(fl.x, fl.y); ctx.fillStyle = TEAM_COLORS[fl.team]; ctx.fillRect(x - 1, y - 6, 2, 8); ctx.fillRect(x, y - 6, 6, 4); }
  }
  for (const u of G.units) {
    if (u.state === 'out') continue;
    if (u.vip && G.obj) { const [x, y] = mm(u.x, u.y); ctx.fillStyle = '#fff'; ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center'; ctx.fillText('★', x, y + 4); continue; }
    if (u.team !== G.player.team && !G.visible[G.player.team].has(u)) continue;
    ctx.fillStyle = u.isPlayer ? '#fff' : TEAM_COLORS[u.team];
    ctx.beginPath(); ctx.arc(x0 + u.x * s, y0 + u.y * s, u.isPlayer ? 3.5 : 2.5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 1; ctx.strokeRect(x0 + cam.x * s, y0 + cam.y * s, VW / ZOOM * s, VH / ZOOM * s);
}


// ---------------------------------------------------------------------
//  События матча → эффекты, звук, надписи (у хоста и у клиентов одинаково)
// ---------------------------------------------------------------------
const ABILITY_SOUND = { bush: 'bush', clown: 'clown', lead: 'lead', suppress: 'lead', smoke: 'dash', grenade: 'dash' };
function onGameEvent(e) {
  if (!G) return;
  const P = G.player;
  const mine = id => P && id === P.id;
  switch (e.type) {
    case 'shot': {
      if (!e.silent) G.fx.push({ kind: 'flash', x: e.x, y: e.y, t: 0, life: 0.06, big: e.big });
      G.fx.push({ kind: 'puff', x: e.x, y: e.y, vx: Math.cos(e.a) * 40, vy: Math.sin(e.a) * 40, t: 0, life: 0.35, r: 4 });
      const snd = e.silent ? 'silent' : e.cls === 'sniper' ? 'bolt' : e.cls === 'shotgun' ? 'shotgun' : 'aeg';
      playSound(snd, mine(e.uid) ? undefined : e.x, e.y, mine(e.uid) ? 0.55 : 0.6, { cls: e.cls });
      break;
    }
    case 'impact':
      G.fx.push({ kind: 'spark', x: e.x, y: e.y, vx: rand(-80, 80), vy: rand(-80, 80), t: 0, life: 0.2 });
      playSound('impact', e.x, e.y, 0.7, { wood: e.wood });
      break;
    case 'decal': bbDecal(e.x, e.y); break;
    case 'hit':
      for (let i = 0; i < 14; i++) G.fx.push({ kind: 'spark', x: e.x, y: e.y, vx: rand(-160, 160), vy: rand(-160, 160), t: 0, life: rand(0.3, 0.5) });
      G.fx.push({ kind: 'ring', x: e.x, y: e.y, t: 0, life: 0.4, r: 40 });
      if (mine(e.victim)) { G.shake = 8; playSound('hitMe', undefined, 0, 1); }
      else if (mine(e.shooter)) { G.hitMark = 0.25; playSound('hitConfirm', undefined, 0, 0.9); }
      else playSound('hit', e.x, e.y, 0.8);
      break;
    case 'dash':
      for (let i = 0; i < 12; i++) G.fx.push({ kind: 'puff', x: e.x + rand(-8, 8), y: e.y + rand(-8, 8), vx: -Math.cos(e.a) * rand(40, 120) + rand(-30, 30), vy: -Math.sin(e.a) * rand(40, 120) + rand(-30, 30), t: 0, life: rand(0.4, 0.7), r: rand(5, 9) });
      playSound('dash', e.x, e.y, 0.8);
      break;
    case 'ping':
      G.fx.push({ kind: 'ping', x: e.x, y: e.y, t: 0, life: 1.2 });
      playSound('ping', P && e.team === P.team ? undefined : e.x, e.y, 0.8);
      break;
    case 'ring': G.fx.push({ kind: 'ring', x: e.x, y: e.y, t: 0, life: 0.6, r: e.r }); break;
    case 'ability': if (ABILITY_SOUND[e.kit]) playSound(ABILITY_SOUND[e.kit], e.x, e.y, 0.8); break;
    case 'radio': playSound('radio', e.x, e.y, 1); break;
    case 'boom':
      scorchDecal(e.x, e.y, 40);
      G.fx.push({ kind: 'ring', x: e.x, y: e.y, t: 0, life: 0.35, r: 60 });
      for (let i = 0; i < 10; i++) G.fx.push({ kind: 'puff', x: e.x, y: e.y, vx: rand(-90, 90), vy: rand(-90, 90), t: 0, life: rand(0.5, 0.9), r: rand(6, 10) });
      if (P && dist(e, P) < 400) G.shake = Math.max(G.shake, 5);
      playSound('boom', e.x, e.y, 1);
      break;
    case 'smoke': playSound('smoke', e.x, e.y, 0.8); break;
    case 'pop': playSound('pop', e.x, e.y, 0.9); break;
    case 'revive': playSound('revive', e.x, e.y, 0.9); break;
    case 'flag': playSound(P && e.owner === P.team ? 'flagUs' : 'flagThem', undefined, 0, 0.7); break;
    case 'reload': playSound('reload', mine(e.uid) ? undefined : e.x, e.y, mine(e.uid) ? 0.8 : 0.5, { cls: e.cls }); break;
    case 'swap': if (mine(e.uid)) playSound('swap', undefined, 0, 0.8); break;
    case 'throw': playSound('throw', mine(e.uid) ? undefined : e.x, e.y, 0.8); break;
    case 'click': if (mine(e.uid)) playSound('click', undefined, 0, 0.8); break;
    case 'flashbang': {
      G.fx.push({ kind: 'ring', x: e.x, y: e.y, t: 0, life: 0.5, r: 120 });
      for (let i = 0; i < 8; i++) G.fx.push({ kind: 'puff', x: e.x, y: e.y, vx: rand(-70, 70), vy: rand(-70, 70), t: 0, life: rand(0.5, 0.9), r: rand(5, 9) });
      playSound('flashbang', e.x, e.y, 1);
      if (P && P.blindT > 1) playSound('tinnitus', undefined, 0, 1);
      break;
    }
    case 'beep': playSound('beep', e.x, e.y, 1, { fast: e.fast }); break;
    case 'bombPlant': playSound('plant', e.x, e.y, 1.2); break;
    case 'defuse': playSound('defuse', e.x, e.y, 1.2); break;
    case 'bigBoom':
      scorchDecal(e.x, e.y, 120);
      G.fx.push({ kind: 'ring', x: e.x, y: e.y, t: 0, life: 0.8, r: 260 });
      for (let i = 0; i < 30; i++) G.fx.push({ kind: 'puff', x: e.x, y: e.y, vx: rand(-220, 220), vy: rand(-220, 220), t: 0, life: rand(0.8, 1.6), r: rand(8, 16) });
      G.shake = 14; playSound('bigBoom', e.x, e.y, 1.3);
      break;
    case 'pickup': playSound('pickup', e.x, e.y, 0.9); break;
    case 'capture': playSound('capture', undefined, 0, 0.8); break;
    case 'flagReturn': playSound('pickup', e.x, e.y, 0.6); break;
    case 'stairs': if (mine(e.uid)) playSound('stairs', undefined, 0, 0.8); break;
    case 'popup': playSound('popup', e.x, e.y, 0.7); break;
    case 'targetHit':
      G.fx.push({ kind: 'ring', x: e.x, y: e.y, t: 0, life: 0.4, r: 30 });
      G.texts.push({ x: e.x, y: e.y - 24, text: '+' + e.pts, color: '#ffd25a', t: 0, life: 0.9 });
      G.hitMark = 0.25; playSound('targetHit', undefined, 0, 0.8);
      break;
    case 'text': G.texts.push({ x: e.x, y: e.y, text: e.text, color: e.color, t: 0, life: 1.3 }); break;
    case 'feed': G.feed.unshift({ text: e.text, color: e.color, t: 6 }); if (G.feed.length > 7) G.feed.pop(); break;
    case 'end': onMatchEnd(e.res); break;
  }
}

// косметика, которая идёт на каждом компьютере: листва, эффекты, шаги
let stepAcc = 0;
function updateCosmetic(dt) {
  const P = G.player;
  // кусты шуршат, кроны над своими бойцами становятся прозрачными
  for (const b of BUSHES) {
    b.rustle = Math.max(0, b.rustle - dt * 2);
    for (const u of G.units) if (u.state === 'alive' && Math.hypot(u.vx, u.vy) > 30 && (u.x - b.x) ** 2 + (u.y - b.y) ** 2 < b.r * b.r) b.rustle = 1;
  }
  for (const t of TREES) {
    const near = G.units.some(u => u.team === P.team && u.state !== 'out' && (u.isPlayer || G.demo) && Math.hypot(u.x - t.x, u.y - t.y) < t.r + 20);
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


  // шаги своего бойца и тех, кто рядом (Молчуна почти не слышно)
  if (P && P.state === 'alive' && !G.demo) {
    stepAcc += Math.hypot(P.vx, P.vy) * dt;
    if (stepAcc > 44) { stepAcc = 0; playSound('step', undefined, 0, 0.5, { hard: MAP.theme === 'cqb' }); }
    for (const u of G.units) {
      if (u === P || u.state !== 'alive') continue;
      u.stepAcc = (u.stepAcc || 0) + Math.hypot(u.vx, u.vy) * dt;
      if (u.stepAcc > 48) { u.stepAcc = 0; if (dist(u, P) < 320) playSound('step', u.x, u.y, F(u).quiet ? 0.15 : 0.5, { hard: MAP.theme === 'cqb' }); }
    }
  }
}
