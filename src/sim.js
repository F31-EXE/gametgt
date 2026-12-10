'use strict';
// =====================================================================
//  TGT: Страйкбол — симуляция матча: правила, оружие, способности, ИИ
//  На хосте (или в одиночной игре) ведёт мир; у клиентов мир приходит по сети
// =====================================================================

const REVIVE_TIME = 1.5;
const NEAR_SENSE = 85;      // «чувствуем» противника вплотную даже спиной
const HEAR_SHOT = 450;      // на таком расстоянии слышим выстрел
const F = u => u.st;          // итоговые характеристики: боец + оружие + тюнинг

// ---------------------------------------------------------------------
//  Состояние игры
// ---------------------------------------------------------------------
let G = null;
let MY_PID = 'local';       // id этого игрока (в кооперативе — id подключения)

function makeUnit(team, fid, loadout, name, idx, n, pid) {
  const st = computeStats(fid, loadout);
  const sp = SPAWNS[team];
  return {
    id: team * 100 + idx, team, fid, kit: st.kit, st, loadout, name, idx,
    pid: pid || null, ctrl: pid ? 'human' : 'ai', isPlayer: false,
    input: { mx: 0, my: 0, ax: 0, ay: 0, fire: false, reload: false, ability: false, giveUp: false },
    x: sp.x + rand(-20, 20), y: sp.y + (idx - (n - 1) / 2) * 36, angle: team === 0 ? 0 : Math.PI,
    vx: 0, vy: 0, walk: rand(0, 6),
    state: 'alive', downT: 0, outT: 0, reviveP: 0,
    ammo: st.mag, reloadT: 0, fireCD: 0, abilityCD: rand(1, 4), buffT: 0, dashT: 0, dashDir: 0,
    revealT: 0, stillT: 0, suppressT: 0, camoT: 0, leadT: 0, alertT: 0, alertAng: 0, flashT: 0,
    // ИИ
    path: [], pathT: 0, goal: null, goalT: 0, target: null, reactT: 0, strafe: Math.random() < 0.5 ? 1 : -1, strafeT: 0, bias: rand(0, 400),
    hits: 0, outs: 0, revives: 0,
  };
}

// Снаряжение для бойца под управлением ИИ: своё по умолчанию, но в рамках лимитов команды
function autoLoadout(fid, counts, cfg) {
  let lo = defaultLoadout(fid);
  const cls = WEAPONS[lo.weapon].cls;
  if ((counts[cls] || 0) >= classLimit(cfg.limits, cls)) {
    const alt = ['m4', 'ak74', 'hk416', 'aks74u', 'mp5'].find(w => (counts[WEAPONS[w].cls] || 0) < classLimit(cfg.limits, WEAPONS[w].cls)) || 'm4';
    lo = { weapon: alt, upgrades: lo.upgrades };
  }
  return sanitizeLoadout(lo, cfg.budget);
}

// Проверка состава команды: каждый боец TGT один раз, типы оружия в лимите, тюнинг в бюджете
function validateRoster(humans, cfg) {
  const used = new Set(), counts = {}, errors = [];
  for (const h of humans) {
    if (used.has(h.fid)) errors.push(`«${FIGHTERS[h.fid].callsign}» уже выбран`);
    used.add(h.fid);
    const cls = WEAPONS[h.loadout.weapon].cls;
    counts[cls] = (counts[cls] || 0) + 1;
    if (counts[cls] > classLimit(cfg.limits, cls)) errors.push(`${WEAPON_CLASSES[cls].name}: лимит ${classLimit(cfg.limits, cls)} на команду`);
    if (loadoutCost(h.loadout) > cfg.budget) errors.push(`${h.name}: снаряжение дороже бюджета`);
  }
  return errors;
}

// humans: [{ pid, fid, loadout, name }] — люди за TGT; остальные места занимает ИИ
function demoCfg(cfgIn) {
  return Object.assign({ ...cfgIn }, { mode: 'points', fog: 0, matchTime: 0, teamSize: 5, winScore: 100000, downTime: 6, respawnTime: 3, friendlyFire: 0 });
}
function buildRoster(humans, cfg) {
  const n = Math.max(cfg.teamSize, humans.length);
  const used = new Set(humans.map(h => h.fid));
  const counts = {};
  const add = lo => { counts[WEAPONS[lo.weapon].cls] = (counts[WEAPONS[lo.weapon].cls] || 0) + 1; };
  const roster = humans.map(h => { const lo = sanitizeLoadout(h.loadout, cfg.budget); add(lo); return { fid: h.fid, loadout: lo, name: h.name || FIGHTERS[h.fid].callsign, pid: h.pid }; });
  for (const fid of FIGHTER_ORDER.filter(k => !used.has(k)).sort(() => Math.random() - 0.5)) {
    if (roster.length >= n) break;
    const lo = autoLoadout(fid, counts, cfg);
    add(lo);
    roster.push({ fid, loadout: lo, name: FIGHTERS[fid].callsign, pid: null });
  }
  return roster;
}
function newGame(humans, cfgIn, demo = false) {
  const cfg = demo ? demoCfg(cfgIn) : { ...cfgIn };
  createGame(buildRoster(humans, cfg), cfg, demo);
}
// мир по готовому составу (так же его строит клиент в кооперативе)
function createGame(roster, cfg, demo = false) {
  const mode = MODES[cfg.mode] || MODES.points;
  cfg.target = cfg.winScore || mode.defScore;
  loadMap(cfg.map);
  const n = roster.length;
  const units = roster.map((r, i) => makeUnit(0, r.fid, r.loadout, r.name, i, n, r.pid));
  // противник — зеркальный состав: те же роли и снаряжение, управляет ИИ
  roster.forEach((r, j) => units.push(makeUnit(1, r.fid, r.loadout, `Синий-${j + 1}`, j, n, null)));
  G = {
    cfg, mode, roster, units, player: null, bullets: [], smokes: [], grenades: [], decoys: [], fx: [], texts: [], feed: [],
    flags: FLAG_DEFS.filter(f => mode.flags.includes(f.name)).map(f => ({ ...f, prog: 0, owner: -1 })),
    score: [0, 0], scoreAcc: 0, time: cfg.matchTime || Infinity, reveal: [0, 0], visible: [new Set(), new Set()],
    paused: false, over: false, shake: 0, events: [], host: true, demo, smokeId: 0,
  };
  if (cfg.mode === 'milsim') G.score = [n, n];
  bindPlayer();
}
// какой боец — «я» на этом компьютере
function bindPlayer() {
  G.player = G.units.find(u => u.pid === MY_PID) || G.units[0];
  for (const u of G.units) u.isPlayer = !G.demo && u === G.player && u.pid === MY_PID;
}
function startDemo() {
  newGame([], SETTINGS, true);
  const f = G.flags[1] || { x: WORLD.w / 2, y: WORLD.h / 2 };
  cam.x = f.x - VW / 2; cam.y = f.y - VH / 2;
  for (let i = 0; i < 60 * 12; i++) update(1 / 60); // промотаем начало, чтобы сразу был бой
}
// событие для звука и эффектов: на хосте обрабатывается сразу, клиентам уходит по сети
function emit(type, x, y, extra) {
  const e = Object.assign({ type, x, y }, extra || {});
  if (G.events) G.events.push(e);
  onGameEvent(e);
}

// ---------------------------------------------------------------------
//  Видимость: конус взгляда, стены, дым, кусты
// ---------------------------------------------------------------------
function lineClear(x1, y1, x2, y2, ignoreSmoke = false) {
  for (const o of OBST) if (o.type !== 'log' && segRect(x1, y1, x2, y2, o)) return false;  // через брёвна видно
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
  for (const o of OBST) { if (o.type === 'log') continue; const h = rayRect(x, y, dx, dy, o); if (h < t) t = h; }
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
  emit('reload', u.x, u.y, { uid: u.id, cls: F(u).cls });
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
  const spread = (f.spread + sup + moving) * (u.leadT > 0 ? 0.6 : 1) * (f.closeQuarters ? 0.7 : 1);
  const mx = u.x + Math.cos(u.angle) * (UNIT_R + 8), my = u.y + Math.sin(u.angle) * (UNIT_R + 8);
  for (let i = 0; i < (f.pellets || 1); i++) {
    const a = u.angle + (Math.random() - 0.5) * 2 * spread;
    const b = spawnBB(u, mx, my, a, f.bbSpeed * rand(0.95, 1.05), f.range * rand(0.9, 1.05));
    b.px = u.x; b.py = u.y;
    b.suppress = u.kit === 'suppress' && u.buffT > 0;
  }
  emit('shot', mx, my, { a: u.angle, uid: u.id, silent: f.silent, cls: f.cls, big: f.pellets > 1 || f.rof > 0.3 });
  u.revealT = f.silent ? 0.12 : f.quiet ? 0.6 : 1.2; // вспышка и звук выдают позицию
  u.camoT = 0;                       // выстрел снимает маскировку «Живой куст»
  if (u.ammo <= 0) startReload(u);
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
      emit('dash', u.x, u.y, { a: u.dashDir });
      break;
    }
    case 'recon':
      G.reveal[u.team] = 6;
      emit('ping', u.x, u.y, { team: u.team });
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
      emit('ring', u.x, u.y, { r: 280 });
      break;
    case 'radio': {
      let n = 0;
      for (const m of G.units) if (m.team === u.team && m !== u) {
        if (m.state === 'out' && m.outT !== Infinity) { m.outT = 0; n++; }
        else if (m.state === 'down') { m.downT += 6; n++; }
      }
      if (u.team === 0) addFeed(`${u.name}: «База, приём!» (${n})`, TEAM_COLORS[0]);
      emit('radio', u.x, u.y, { uid: u.id });
      break;
    }
  }
  u.abilityCD = f.cd;
  if (u.team === 0 && u.kit !== 'radio') addFeed(`${u.name}: «${f.ability}»`, TEAM_COLORS[0]);
  emit('ability', u.x, u.y, { uid: u.id, kit: u.kit });
  return true;
}

function hitUnit(victim, shooter) {
  const friendly = victim.team === shooter.team;
  victim.state = 'down'; victim.downT = G.cfg.downTime; victim.reviveP = 0; victim.reloadT = 0;
  victim.vx = victim.vy = 0; victim.camoT = 0; victim.buffT = 0; victim.dashT = 0;
  victim.outs++;
  if (!friendly) { shooter.hits++; if (G.cfg.mode !== 'milsim') G.score[shooter.team] += G.mode.hitScore; }
  addText(victim.x, victim.y - 26, friendly ? 'ХИТ (свой)!' : 'ХИТ!', '#fff');
  addFeed(`${shooter.name} ⟶ ${victim.name}${friendly ? ' (по своим)' : ''}`, friendly ? '#ff5b5b' : TEAM_COLORS[shooter.team]);
  victim.flashT = 0.25;
  emit('hit', victim.x, victim.y, { victim: victim.id, shooter: shooter.id });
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
function addFeed(text, color) { if (!G.demo) emit('feed', 0, 0, { text, color }); }
function addText(x, y, text, color) { emit('text', x, y, { text, color }); }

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
  for (const o of OBST.length ? OBST.concat(SOFT) : SOFT) {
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
// управление человеком: одинаково для игрока на этом компьютере и для игрока по сети
function applyInput(u, dt) {
  const inp = u.input;
  u.angle = Math.atan2(inp.ay - u.y, inp.ax - u.x);
  moveUnit(u, inp.mx, inp.my, dt);
  if (inp.reload) startReload(u);
  if (inp.ability) useAbility(u, { x: inp.ax, y: inp.ay });
  if (inp.fire) tryFire(u);
  inp.reload = inp.ability = false;
}
function consumeDownInput(u) {
  if (u.ctrl !== 'human') return;
  if (u.input.giveUp && u.state === 'down') goOut(u);
  u.input.giveUp = u.input.reload = u.input.ability = false;
}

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

    if (u.state !== 'alive') consumeDownInput(u);
    if (u.state === 'down') {
      u.downT -= dt;
      const medic = G.units.find(m => m.team === u.team && F(m).medic && m.state === 'alive' && m !== u && dist(m, u) < 36);
      if (medic) {
        u.reviveP += dt;
        if (u.reviveP >= REVIVE_TIME) {
          u.state = 'alive'; medic.revives++;
          addText(u.x, u.y - 26, 'В ИГРЕ!', '#7dff8a');
          emit('revive', u.x, u.y, { uid: u.id });
          if (u.team === 0) addFeed(`${medic.name} вернул ${u.name}`, '#7dff8a');
        }
      } else u.reviveP = Math.max(0, u.reviveP - dt * 0.5);
      if (u.state === 'down' && u.downT <= 0) goOut(u);
      continue;
    }
    if (u.state === 'out') { u.outT -= dt; if (u.outT <= 0) respawn(u); continue; }

    if (u.ctrl === 'human') applyInput(u, dt);
    else updateAI(u, dt);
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
    if (b.travel > b.range || Math.hypot(b.vx, b.vy) < 120) { b.dead = true; if (Math.random() < 0.6) emit('decal', b.x, b.y); continue; }
    if (b.x < 0 || b.y < 0 || b.x > WORLD.w || b.y > WORLD.h) { b.dead = true; continue; }
    if (OBST.some(o => segRect(b.px, b.py, b.x, b.y, o))) {
      b.dead = true;
      emit('impact', b.px, b.py, { wood: OBST.some(o => o.type !== 'wall' && pointInRect(b.x, b.y, o, 2)) });
      if (Math.random() < 0.5) emit('decal', b.px - b.vx * 0.02, b.py - b.vy * 0.02);
      continue;
    }
    for (const dc of G.decoys) {
      if (dc.team === b.team || dc.t <= 0 || !segCircle(b.px, b.py, b.x, b.y, dc.x, dc.y, 13)) continue;
      b.dead = true; dc.hp--;
      if (dc.hp <= 0) { dc.t = 0; addText(dc.x, dc.y - 20, 'Клоун лопнул', '#ffb3d1'); emit('pop', dc.x, dc.y); }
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
    if (g.kind === 'smoke') emit('smoke', g.tx, g.ty);
    if (g.kind === 'smoke') G.smokes.push({ id: ++G.smokeId, x: g.tx, y: g.ty, r: 0, t: 0, life: 8, puffs: Array.from({ length: 16 }, () => ({ a: rand(0, 6.28), d: rand(0, 1), s: rand(0.5, 1), sp: rand(-0.4, 0.4) })) });
    else {
      emit('boom', g.tx, g.ty);
      for (let i = 0; i < 30; i++) spawnBB(g.owner, g.tx, g.ty, i / 30 * Math.PI * 2 + rand(-0.05, 0.05), rand(330, 420), rand(140, 190));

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
    if (prev !== f.owner && f.owner !== -1) { addFeed(`Точка ${f.name}: ${TEAM_NAMES[f.owner]}`, TEAM_COLORS[f.owner]); emit('flag', f.x, f.y, { owner: f.owner }); }
  }
  G.scoreAcc += dt;
  while (G.scoreAcc >= 1) { G.scoreAcc -= 1; for (const f of G.flags) if (f.owner >= 0) G.score[f.owner]++; }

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
  const res = {
    title: win === 0 ? 'Победа TGT!' : win === 1 ? 'Поражение' : 'Ничья',
    head: `${G.mode.name} · ${MAP.name}<br>` + (G.cfg.mode === 'milsim' ? `В строю: TGT ${G.score[0]}, противник ${G.score[1]}` : `Счёт ${G.score[0]} : ${G.score[1]}`),
    rows: G.units.filter(u => u.team === 0).map(u => ({ name: u.name, role: F(u).role, weapon: F(u).weaponName, human: u.ctrl === 'human', hits: u.hits, outs: u.outs, revives: F(u).medic ? u.revives : null })),
  };
  emit('end', 0, 0, { res });
}

