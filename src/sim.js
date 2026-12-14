'use strict';
// =====================================================================
//  TGT: Страйкбол — симуляция матча: правила, оружие, способности, ИИ,
//  сценарии (бомба, VIP, флаг, последний живой), ночь и погода, стрельбище.
//  На хосте (или в одиночной игре) ведёт мир; у клиентов мир приходит по сети.
// =====================================================================

const REVIVE_TIME = 1.5;
const NEAR_SENSE = 85;      // «чувствуем» противника вплотную даже спиной
const HEAR_SHOT = 450;      // на таком расстоянии слышим выстрел
const PLANT_TIME = 3, DEFUSE_TIME = 5, BOMB_TIMER = 40;
const F = u => u.st;          // итоговые характеристики: боец + оружие + тюнинг

// ---------------------------------------------------------------------
//  Состояние игры
// ---------------------------------------------------------------------
let G = null;
let MY_PID = 'local';       // id этого игрока (в кооперативе — id подключения)

function teamName(t) { return G && G.cfg.versus ? ['Оранжевые', 'Синие'][t] : TEAM_NAMES[t]; }

function makeUnit(team, fid, loadout, name, idx, n, pid) {
  const st0 = computeStats(fid, loadout, 0);
  const st1 = loadout.secondary && !hasShield(loadout) ? computeStats(fid, loadout, 1) : null;
  const sp = SPAWNS[team];
  const gear = loadout.gear || [];
  return {
    id: team * 100 + idx, team, fid, kit: st0.kit, st: st0, st0, st1, slot: 0, loadout, name, idx,
    pid: pid || null, ctrl: pid ? 'human' : 'ai', isPlayer: false,
    input: { mx: 0, my: 0, ax: 0, ay: 0, fire: false, use: false, reload: false, ability: false, giveUp: false, swap: false, nadeFlash: false, nadeSmoke: false, light: false },
    x: sp.x + rand(-20, 20), y: sp.y + (idx - (n - 1) / 2) * 36, angle: team === 0 ? 0 : Math.PI,
    vx: 0, vy: 0, walk: rand(0, 6),
    state: 'alive', downT: 0, outT: 0, reviveP: 0,
    ammo: st0.mag, ammoS: [st0.mag, st1 ? st1.mag : 0], reserve: Infinity,
    nades: { flash: gear.includes('flash') ? 1 : 0, smoke: gear.includes('smoke') ? 1 : 0 },
    light: false, blindT: 0, stairCD: 0, shieldBlocks: 0,
    reloadT: 0, fireCD: 0, abilityCD: rand(1, 4), buffT: 0, dashT: 0, dashDir: 0,
    revealT: 0, stillT: 0, suppressT: 0, camoT: 0, leadT: 0, alertT: 0, alertAng: 0, flashT: 0, useP: 0,
    // ИИ
    path: [], pathT: 0, goal: null, goalT: 0, target: null, reactT: 0, strafe: Math.random() < 0.5 ? 1 : -1, strafeT: 0, bias: rand(0, 400),
    hits: 0, outs: 0, revives: 0, ach: [], hitTimes: [],
  };
}

// Снаряжение для бойца под управлением ИИ: своё по умолчанию, но в рамках лимитов команды
function autoLoadout(fid, counts, cfg) {
  let lo = defaultLoadout(fid);
  if (lo.gear.includes('shield') && (counts.shield || 0) >= classLimit(cfg.limits, 'shield')) lo.gear = lo.gear.filter(g => g !== 'shield');
  const cls = primaryClass(lo);
  if (cls && (counts[cls] || 0) >= classLimit(cfg.limits, cls)) {
    const alt = ['m4', 'ak74', 'hk416', 'aks74u', 'mp5'].find(w => (counts[WEAPONS[w].cls] || 0) < classLimit(cfg.limits, WEAPONS[w].cls)) || 'm4';
    lo = Object.assign({}, lo, { weapon: alt });
  }
  return sanitizeLoadout(lo, cfg.budget);
}
function countLoadout(counts, lo) {
  const cls = primaryClass(lo);
  if (cls) counts[cls] = (counts[cls] || 0) + 1;
  if ((lo.gear || []).includes('shield')) counts.shield = (counts.shield || 0) + 1;
}

// Проверка состава: в каждой команде боец TGT один раз, типы оружия и щиты в лимите, снаряжение в бюджете
function validateRoster(humans, cfg) {
  const errors = [];
  for (const t of [0, 1]) {
    const team = humans.filter(h => (cfg.versus ? h.team || 0 : 0) === t);
    const used = new Set(), counts = {};
    const label = cfg.versus ? ` (${['оранжевые', 'синие'][t]})` : '';
    for (const h of team) {
      if (used.has(h.fid)) errors.push(`«${FIGHTERS[h.fid].callsign}» уже выбран${label}`);
      used.add(h.fid);
      countLoadout(counts, h.loadout);
      if (loadoutCost(h.loadout) > cfg.budget) errors.push(`${h.name}: снаряжение дороже бюджета`);
    }
    for (const cls in counts) if (counts[cls] > classLimit(cfg.limits, cls)) errors.push(`${cls === 'shield' ? 'Щиты' : WEAPON_CLASSES[cls].name}: лимит ${classLimit(cfg.limits, cls)} на команду${label}`);
  }
  if (cfg.versus && !cfg.fillAI && (!humans.some(h => (h.team || 0) === 0) || !humans.some(h => h.team === 1))) errors.push('В PvP без ИИ в каждой команде нужен хотя бы один игрок');
  return errors;
}

function demoCfg(cfgIn) {
  return Object.assign({ ...cfgIn }, { mode: 'points', versus: 0, fog: 0, matchTime: 0, teamSize: 5, winScore: 100000, downTime: 6, respawnTime: 3, friendlyFire: 0, timeOfDay: 'day', weather: 'clear' });
}
// humans: [{ pid, fid, loadout, name, team }] → состав обеих команд
function buildRoster(humans, cfg) {
  const roster = [];
  const fill = (t, list, n) => {
    const used = new Set(list.map(h => h.fid)), counts = {};
    const team = list.map(h => { const lo = sanitizeLoadout(h.loadout, cfg.budget); countLoadout(counts, lo); return { fid: h.fid, loadout: lo, name: h.name || FIGHTERS[h.fid].callsign, pid: h.pid, team: t }; });
    for (const fid of FIGHTER_ORDER.filter(k => !used.has(k)).sort(() => Math.random() - 0.5)) {
      if (team.length >= n) break;
      const lo = autoLoadout(fid, counts, cfg);
      countLoadout(counts, lo);
      team.push({ fid, loadout: lo, name: FIGHTERS[fid].callsign + (cfg.versus && t === 1 ? ' ⁽ᴵᴵ⁾' : ''), pid: null, team: t });
    }
    roster.push(...team);
  };
  if (cfg.mode === 'range') { roster.push(...humans.slice(0, 1).map(h => ({ fid: h.fid, loadout: sanitizeLoadout(h.loadout, cfg.budget), name: h.name, pid: h.pid, team: 0 }))); return roster; }
  if (cfg.versus) {
    for (const t of [0, 1]) {
      const list = humans.filter(h => (h.team || 0) === t);
      fill(t, list, cfg.fillAI ? Math.max(cfg.teamSize, list.length) : list.length);
    }
  } else {
    fill(0, humans, Math.max(cfg.teamSize, humans.length));
    // противник — зеркальный состав: те же роли и снаряжение, управляет ИИ
    roster.filter(r => r.team === 0).forEach((r, j) => roster.push({ fid: r.fid, loadout: r.loadout, name: `Синий-${j + 1}`, pid: null, team: 1 }));
  }
  if (cfg.mode === 'vip') roster.push({ fid: 'vip', loadout: defaultLoadout('vip'), name: 'VIP', pid: null, team: 0, vip: true });
  return roster;
}
function newGame(humans, cfgIn, demo = false) {
  const cfg = demo ? demoCfg(cfgIn) : { ...cfgIn };
  createGame(buildRoster(humans, cfg), cfg, demo);
}

// условия: время суток и погода → дальность обзора, слух, полёт шара
function makeEnv(cfg) {
  const dark = MAP.dark ? 1 : { day: 0, dusk: 0.55, night: 1 }[cfg.timeOfDay] || 0;
  const w = cfg.weather;
  return {
    dark, weather: w,
    viewMul: w === 'fog' ? 0.55 : w === 'rain' ? 0.85 : w === 'snow' ? 0.8 : 1,
    hearMul: w === 'rain' ? 0.6 : 1,
    rangeMul: w === 'rain' ? 0.92 : 1,
  };
}

// мир по готовому составу (так же его строит клиент в кооперативе)
function createGame(roster, cfg, demo = false) {
  const mode = MODES[cfg.mode] || MODES.points;
  cfg.target = cfg.winScore || mode.defScore;
  loadMap(cfg.mode === 'range' ? 'range' : cfg.map);
  const units = [];
  for (const t of [0, 1]) {
    const list = roster.filter(r => r.team === t);
    list.forEach((r, i) => { const u = makeUnit(t, r.fid, r.loadout, r.name, i, list.length, r.pid); u.vip = !!r.vip; if (u.vip) u.armor = 1; units.push(u); });
  }
  G = {
    cfg, mode, roster, units, player: null, bullets: [], smokes: [], grenades: [], decoys: [], fx: [], texts: [], feed: [],
    flags: FLAG_DEFS.filter(f => mode.flags.includes(f.name)).map(f => ({ ...f, prog: 0, owner: -1 })),
    score: [0, 0], scoreAcc: 0, time: mode.time || cfg.matchTime || Infinity, reveal: [0, 0], visible: [new Set(), new Set()],
    paused: false, over: false, shake: 0, events: [], host: true, demo, smokeId: 0, obj: null,
  };
  G.env = makeEnv(cfg);
  setupObjective();
  for (const u of units) {
    if (mode.oneReload) u.reserve = 1;
    if (G.env.dark > 0.3 && !u.st.nvg) u.light = u.ctrl === 'human' || !(u.st.ghillie || u.st.quiet) || Math.random() < 0.3;
  }
  if (mode.noRespawn) G.score = [0, 1].map(t => units.filter(u => u.team === t && !u.vip).length);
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
function award(u, id) { if (u && u.ctrl === 'human' && !u.ach.includes(id)) u.ach.push(id); }

// ---------------------------------------------------------------------
//  Сценарии: подготовка
// ---------------------------------------------------------------------
function freeNear(x, y) { const [c, r] = nearestFree(...cellOf(x, y)); return { x: c * CELL + CELL / 2, y: r * CELL + CELL / 2 }; }
function setupObjective() {
  const kind = G.cfg.mode, W = WORLD.w, H = WORLD.h;
  if (kind === 'bomb') {
    const sites = FLAG_DEFS.filter(f => f.name === 'A' || f.name === 'C').map(f => ({ name: f.name, x: f.x, y: f.y, r: 85 }));
    const att = G.units.filter(u => u.team === 0);
    const carrier = att.find(u => u.ctrl === 'human') || att[0];
    G.obj = { kind, sites, bomb: { state: 'carried', carrier: carrier ? carrier.id : -1, x: carrier ? carrier.x : 0, y: carrier ? carrier.y : 0, timer: BOMB_TIMER, prog: 0, planter: -1 } };
  } else if (kind === 'vip') {
    const vip = G.units.find(u => u.vip);
    G.obj = { kind, vipId: vip ? vip.id : -1, ex: { x: W - 150, y: H / 2, r: 120 } };
    // защитники выходят не с базы (там зона эвакуации), а с флангов
    G.altSpawns = [freeNear(W * 0.72, 150), freeNear(W * 0.72, H - 150)];
    for (const u of G.units) if (u.team === 1) { const s = G.altSpawns[u.idx % 2]; u.x = s.x + rand(-30, 30); u.y = s.y + rand(-20, 20); collide(u); }
  } else if (kind === 'ctf') {
    G.obj = { kind, flags: [0, 1].map(t => { const hx = SPAWNS[t].x + (t === 0 ? 70 : -70), hy = H / 2; const p = freeNear(hx, hy); return { team: t, hx: p.x, hy: p.y, x: p.x, y: p.y, state: 'home', carrier: -1, dropT: 0 }; }) };
  } else if (kind === 'range') {
    G.obj = { kind, targets: RANGE_TARGETS.map(t => ({ ...t, up: false, t: 0 })), score: 0, shots: 0, hits: 0, time: 60, popT: 0.5 };
    G.time = Infinity;
  }
}
function spawnPoint(u) {
  if (G.altSpawns && u.team === 1) return G.altSpawns[(Math.random() * G.altSpawns.length) | 0];
  return SPAWNS[u.team];
}

// ---------------------------------------------------------------------
//  Видимость: конус взгляда, темнота и фонари, стены, дым, кусты
// ---------------------------------------------------------------------
function lineClear(x1, y1, x2, y2, ignoreSmoke = false) {
  for (const o of OBST) if (!LOW_TYPES.has(o.type) && segRect(x1, y1, x2, y2, o)) return false;  // через низкие укрытия видно
  if (!ignoreSmoke) for (const s of G.smokes) if (s.r > 20 && segCircle(x1, y1, x2, y2, s.x, s.y, s.r * 0.8)) return false;
  return true;
}
// сколько видит боец: днём — свой обзор, ночью без фонаря и ПНВ — почти ничего
function viewLen(u) {
  const base = F(u).view * G.env.viewMul, d = G.env.dark;
  if (!d) return base;
  if (F(u).nvg) return base * (1 - 0.2 * d);
  if (u.light) return base * (1 - 0.15 * d);
  return base + (170 - base) * d;
}
function inLamp(x, y) { return LAMPS.some(l => (x - l.x) ** 2 + (y - l.y) ** 2 < l.r * l.r); }
function inViewCone(obs, x, y) {
  const f = F(obs), d = Math.hypot(x - obs.x, y - obs.y);
  if (d < NEAR_SENSE) return true;
  if (!G.cfg.fog) return d < 1100;
  let len = viewLen(obs);
  if (G.env.dark && inLamp(x, y)) len = Math.max(len, f.view * G.env.viewMul);   // под лампой видно
  return d <= len && Math.abs(angDiff(obs.angle, Math.atan2(y - obs.y, x - obs.x))) <= f.fov * Math.PI / 360;
}
function concealed(t) { return t.camoT > 0 || inBush(t); }
function canSee(obs, t) {
  if (t.state === 'out') return false;
  if (G.reveal[obs.team] > 0) return true;
  const d = dist(obs, t);
  if (obs.blindT > 0) return d < 40;
  const heard = t.revealT > 0 && d < HEAR_SHOT * G.env.hearMul;
  const beacon = G.env.dark > 0.3 && t.light && t.state === 'alive' && d < 1100;   // фонарь видно издалека
  if (!heard && !beacon && !inViewCone(obs, t.x, t.y)) return false;
  if (!lineClear(obs.x, obs.y, t.x, t.y)) return false;
  if (t.state !== 'alive' || t.revealT > 0 || beacon) return true;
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
// многоугольник обзора: лучи до стен и дыма
function castRay(x, y, a, len) {
  const dx = Math.cos(a), dy = Math.sin(a);
  let t = len;
  for (const o of OBST) { if (LOW_TYPES.has(o.type)) continue; const h = rayRect(x, y, dx, dy, o); if (h < t) t = h; }
  for (const s of G.smokes) if (s.r > 20) { const h = rayCircle(x, y, dx, dy, s.x, s.y, s.r * 0.8); if (h < t) t = h; }
  return [x + dx * t, y + dy * t];
}
// луч фонаря: чистый конус от бойца
function beamPolygon(u, len, fov) {
  const half = fov * Math.PI / 360, pts = [[u.x, u.y]];
  for (let a = -half; a <= half + 1e-6; a += 0.06) pts.push(castRay(u.x, u.y, u.angle + a, len));
  return pts;
}
function viewPolygon(u, len, fov, step = 0.007) {
  const f = F(u), half = (fov || f.fov) * Math.PI / 360, pts = [];
  len = len || viewLen(u);
  const push = (rel, l) => pts.push(castRay(u.x, u.y, u.angle + rel, l));
  for (let a = -Math.PI; a < -half; a += 0.12) push(a, NEAR_SENSE);
  push(-half, NEAR_SENSE);
  for (let a = -half; a < half; a += step) push(a, len);
  push(half, len); push(half, NEAR_SENSE);
  for (let a = half + 0.12; a < Math.PI; a += 0.12) push(a, NEAR_SENSE);
  return pts;
}

// ---------------------------------------------------------------------
//  Оружие, гранаты, способности
// ---------------------------------------------------------------------
function startReload(u) {
  if (u.state !== 'alive' || u.reloadT > 0 || u.ammo === F(u).mag || F(u).unarmed) return;
  if (u.slot === 0 && u.reserve <= 0) return;                // «последний живой»: магазины кончились
  u.reloadT = F(u).reload * (u.leadT > 0 ? 0.5 : 1);
  emit('reload', u.x, u.y, { uid: u.id, cls: F(u).cls });
}
function finishReload(u) {
  u.reloadT = 0; u.ammo = F(u).mag;
  if (u.slot === 0 && u.reserve !== Infinity) u.reserve--;
}
function swapWeapon(u) {
  if (!u.st1 || u.state !== 'alive' || u.reloadT > 0) return;
  u.ammoS[u.slot] = u.ammo;
  u.slot ^= 1;
  u.st = u.slot ? u.st1 : u.st0;
  u.ammo = u.ammoS[u.slot];
  u.fireCD = 0.45;
  emit('swap', u.x, u.y, { uid: u.id });
}
function spawnBB(u, x, y, a, speed, range) {
  const b = { x, y, px: x, py: y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, travel: 0, range: range * G.env.rangeMul, team: u.team, owner: u, suppress: false };
  G.bullets.push(b);
  return b;
}
function tryFire(u) {
  const f = F(u);
  if (u.state !== 'alive' || u.fireCD > 0 || u.reloadT > 0 || u.dashT > 0 || f.unarmed) return;
  if (u.ammo <= 0) { startReload(u); return; }
  const fast = u.buffT > 0 && (u.kit === 'dash' || u.kit === 'suppress');
  u.fireCD = f.rof * (fast ? 0.55 : 1);
  u.ammo--;
  const sup = u.suppressT > 0 ? 0.08 : 0;
  const moving = Math.hypot(u.vx, u.vy) > 20 ? (f.rof > 0.3 ? 0.05 : 0.02) : 0;
  const blind = u.blindT > 0 ? 0.25 : 0;
  const spread = (f.spread + sup + moving + blind) * (u.leadT > 0 ? 0.6 : 1) * (f.closeQuarters ? 0.7 : 1);
  const mx = u.x + Math.cos(u.angle) * (UNIT_R + 8), my = u.y + Math.sin(u.angle) * (UNIT_R + 8);
  for (let i = 0; i < (f.pellets || 1); i++) {
    const a = u.angle + (Math.random() - 0.5) * 2 * spread;
    const b = spawnBB(u, mx, my, a, f.bbSpeed * rand(0.95, 1.05), f.range * rand(0.9, 1.05));
    b.px = u.x; b.py = u.y;
    b.suppress = u.kit === 'suppress' && u.buffT > 0;
  }
  if (G.obj && G.obj.kind === 'range' && u.isPlayer) G.obj.shots++;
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
function throwGrenade(u, kind, aimPt, max = 360) {
  const [tx, ty] = throwTo(u, aimPt, max);
  G.grenades.push({ kind, owner: u, sx: u.x, sy: u.y, x: u.x, y: u.y, tx, ty, t: 0, life: kind === 'bb' ? 0.75 : 0.65 });
  emit('throw', u.x, u.y, { uid: u.id });
}
function throwGear(u, kind, aimPt) {
  if (u.state !== 'alive' || !u.nades[kind]) return;
  u.nades[kind]--;
  throwGrenade(u, kind === 'flash' ? 'flash' : 'smoke', aimPt);
  if (u.team === 0 || G.cfg.versus) addFeed(`${u.name}: ${kind === 'flash' ? '«Граната! Свет!»' : '«Дым!»'}`, TEAM_COLORS[u.team]);
}
function useAbility(u, aimPt) {
  if (u.state !== 'alive' || u.abilityCD > 0 || u.kit === 'none') return false;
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
    case 'smoke': throwGrenade(u, 'smoke', aimPt, 380); break;
    case 'grenade': throwGrenade(u, 'bb', aimPt, 340); break;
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
      addFeed(`${u.name}: «База, приём!» (${n})`, TEAM_COLORS[u.team]);
      emit('radio', u.x, u.y, { uid: u.id });
      break;
    }
  }
  u.abilityCD = f.cd;
  if (u.kit !== 'radio' && (u.team === 0 || G.cfg.versus)) addFeed(`${u.name}: «${f.ability}»`, TEAM_COLORS[u.team]);
  emit('ability', u.x, u.y, { uid: u.id, kit: u.kit });
  return true;
}
// свето-шумовая: слепит всех, кто рядом и видит вспышку (своих тоже — как в жизни)
function flashBurst(g) {
  let blindedEnemies = 0;
  for (const u of G.units) {
    if (u.state !== 'alive') continue;
    const d = Math.hypot(u.x - g.tx, u.y - g.ty);
    if (d > 280 || !lineClear(g.tx, g.ty, u.x, u.y, true)) continue;
    const facing = Math.abs(angDiff(u.angle, Math.atan2(g.ty - u.y, g.tx - u.x))) < 1.75;
    const t = facing ? 0.8 + 2.4 * (1 - d / 300) : 0.8;
    u.blindT = Math.max(u.blindT, t);
    if (g.owner && u.team !== g.owner.team) blindedEnemies++;
  }
  if (blindedEnemies >= 3) award(g.owner, 'flashbang');
  emit('flashbang', g.tx, g.ty);
}

function hitUnit(victim, shooter) {
  const friendly = victim.team === shooter.team;
  // VIP в бронежилете: первый хит — «ранен», идёт дальше
  if (victim.vip && victim.armor > 0) {
    victim.armor--; victim.flashT = 0.25;
    addText(victim.x, victim.y - 26, 'VIP РАНЕН!', '#ffd25a');
    addFeed(`${shooter.name} ранил VIP — ещё один хит, и всё`, '#ffd25a');
    emit('hit', victim.x, victim.y, { victim: victim.id, shooter: shooter.id });
    return;
  }
  if (!friendly) {
    if (concealed(victim)) award(shooter, 'bushHit');
    if (dist(victim, shooter) > 700) award(shooter, 'longShot');
    shooter.hitTimes = shooter.hitTimes.filter(t => G.clock0 - t < 5).concat(G.clock0);
    if (shooter.hitTimes.length >= 3) award(shooter, 'burst');
  }
  // при хите бомба и флаг падают
  dropObjective(victim);
  victim.state = 'down'; victim.downT = G.mode.noRevive ? 0 : victim.vip ? Math.max(15, G.cfg.downTime) : G.cfg.downTime; victim.reviveP = 0; victim.reloadT = 0; victim.useP = 0;
  victim.vx = victim.vy = 0; victim.camoT = 0; victim.buffT = 0; victim.dashT = 0;
  victim.outs++;
  if (!friendly) { shooter.hits++; if (shooter.hits >= 8) award(shooter, 'ace'); if (!G.mode.noRespawn) G.score[shooter.team] += G.mode.hitScore; }
  addText(victim.x, victim.y - 26, friendly ? 'ХИТ (свой)!' : 'ХИТ!', '#fff');
  addFeed(`${shooter.name} ⟶ ${victim.name}${friendly ? ' (по своим)' : ''}`, friendly ? '#ff5b5b' : TEAM_COLORS[shooter.team]);
  victim.flashT = 0.25;
  emit('hit', victim.x, victim.y, { victim: victim.id, shooter: shooter.id });
  if (victim.downT <= 0) goOut(victim);
}
function goOut(u) {
  u.state = 'out'; u.path = []; u.downT = 0;
  dropObjective(u);
  if (G.mode.noRespawn || u.vip) { u.outT = Infinity; addFeed(`${u.name} выбыл`, '#aaa'); }
  else u.outT = G.cfg.respawnTime;
}
function respawn(u) {
  const sp = spawnPoint(u);
  u.x = sp.x + rand(-30, 30); u.y = sp.y + rand(-120, 120);
  u.state = 'alive'; u.reloadT = 0; u.path = []; u.target = null; u.buffT = 0; u.goal = null; u.blindT = 0;
  u.ammoS = [u.st0.mag, u.st1 ? u.st1.mag : 0]; u.ammo = u.ammoS[u.slot];
  const gear = u.loadout.gear || [];
  u.nades = { flash: gear.includes('flash') ? 1 : 0, smoke: gear.includes('smoke') ? 1 : 0 };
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
  if (u.blindT > 0) speed *= 0.6;
  if (u.useP > 0) speed = 0;
  if (u.dashT > 0) { dx = Math.cos(u.dashDir); dy = Math.sin(u.dashDir); speed = 1100; }
  const l = Math.hypot(dx, dy);
  if (l > 1) { dx /= l; dy /= l; }   // аналоговый стик даёт и неполный ход
  const ice = ICE.length && onIce(u.x, u.y);
  const k = u.dashT > 0 ? 1 : Math.min(1, dt * (ice ? 2.2 : 14));
  u.vx += (dx * speed - u.vx) * k; u.vy += (dy * speed - u.vy) * k;
  u.x += u.vx * dt; u.y += u.vy * dt;
  collide(u);
  // лестницы между этажами
  if (STAIRS.length) {
    u.stairCD = Math.max(0, u.stairCD - dt);
    if (u.stairCD <= 0) for (const s of STAIRS) {
      for (const [from, to] of [[s.a, s.b], [s.b, s.a]]) {
        if ((u.x - from.x) ** 2 + (u.y - from.y) ** 2 < 18 * 18) {
          u.x = to.x + rand(-6, 6); u.y = to.y + 30; u.stairCD = 1.2; u.path = [];
          emit('stairs', u.x, u.y, { uid: u.id });
          break;
        }
      }
    }
  }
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
//  Сценарии: бомба, VIP, флаг
// ---------------------------------------------------------------------
function unitById(id) { return G.units.find(u => u.id === id); }
function dropObjective(u) {
  const o = G.obj; if (!o) return;
  if (o.kind === 'bomb' && o.bomb.state === 'carried' && o.bomb.carrier === u.id) {
    o.bomb.state = 'dropped'; o.bomb.x = u.x; o.bomb.y = u.y; o.bomb.prog = 0;
    addFeed(`${u.name} уронил бомбу`, '#ffd25a');
  }
  if (o.kind === 'ctf') for (const fl of o.flags) if (fl.state === 'carried' && fl.carrier === u.id) {
    fl.state = 'dropped'; fl.x = u.x; fl.y = u.y; fl.dropT = 20;
    addFeed(`Флаг ${teamName(fl.team).toLowerCase()} упал`, TEAM_COLORS[fl.team]);
  }
}
function updateObjective(dt) {
  const o = G.obj; if (!o) return;
  const alive = G.units.filter(u => u.state === 'alive');
  if (o.kind === 'bomb') {
    const b = o.bomb;
    if (b.state === 'carried') {
      const c = unitById(b.carrier);
      if (!c || c.state !== 'alive') { b.state = 'dropped'; }
      else {
        b.x = c.x; b.y = c.y;
        const site = o.sites.find(s => Math.hypot(c.x - s.x, c.y - s.y) < s.r);
        const wants = c.ctrl === 'human' ? c.input.use : !!site;
        if (site && wants && Math.hypot(c.vx, c.vy) < 40) {
          b.prog += dt; c.useP = b.prog;
          if (b.prog >= PLANT_TIME) {
            b.state = 'planted'; b.timer = BOMB_TIMER; b.prog = 0; b.planter = c.id; b.site = site.name; c.useP = 0;
            addFeed(`Бомба заложена на точке ${site.name}!`, '#ff5b5b');
            emit('bombPlant', b.x, b.y);
          }
        } else { b.prog = 0; c.useP = 0; }
      }
    } else if (b.state === 'dropped') {
      const p = alive.find(u => u.team === 0 && !u.vip && Math.hypot(u.x - b.x, u.y - b.y) < 26);
      if (p) { b.state = 'carried'; b.carrier = p.id; addFeed(`${p.name} подобрал бомбу`, TEAM_COLORS[0]); emit('pickup', p.x, p.y); }
    } else if (b.state === 'planted') {
      const prevSec = Math.ceil(b.timer);
      b.timer -= dt;
      if (Math.ceil(b.timer) !== prevSec) emit('beep', b.x, b.y, { fast: b.timer < 10 });
      const d = alive.find(u => u.team === 1 && Math.hypot(u.x - b.x, u.y - b.y) < 36 && (u.ctrl === 'human' ? u.input.use : true) && Math.hypot(u.vx, u.vy) < 40);
      if (d) {
        b.prog += dt; d.useP = b.prog;
        if (b.prog >= DEFUSE_TIME) { b.state = 'defused'; d.useP = 0; award(d, 'sapper'); addFeed(`${d.name} разминировал бомбу!`, TEAM_COLORS[1]); emit('defuse', b.x, b.y); return endGame(1); }
      } else { b.prog = Math.max(0, b.prog - dt * 2); for (const u of G.units) if (u.team === 1) u.useP = 0; }
      if (b.timer <= 0) {
        b.state = 'exploded'; award(unitById(b.planter), 'bomber');
        emit('bigBoom', b.x, b.y); addFeed('Бомба взорвалась!', '#ff5b5b');
        return endGame(0);
      }
    }
    const att = G.units.filter(u => u.team === 0 && u.state !== 'out').length, def = G.units.filter(u => u.team === 1 && u.state !== 'out').length;
    G.score = [att, def];
    if (!def) return endGame(0);
    if (!att && b.state !== 'planted') return endGame(1);
    if (G.time <= 0 && b.state !== 'planted') return endGame(1);
  } else if (o.kind === 'vip') {
    const v = unitById(o.vipId);
    if (!v || v.state === 'out') { addFeed('VIP выбыл — задание провалено', '#ff5b5b'); return endGame(1); }
    if (v.state === 'alive' && Math.hypot(v.x - o.ex.x, v.y - o.ex.y) < o.ex.r) {
      for (const u of G.units) if (u.team === 0 && u.state === 'alive') award(u, 'bodyguard');
      addFeed('VIP эвакуирован!', TEAM_COLORS[0]); emit('capture', v.x, v.y, { team: 0 });
      return endGame(0);
    }
    G.score = [Math.round(100 * clamp(1 - Math.hypot(v.x - o.ex.x, v.y - o.ex.y) / (WORLD.w - 300), 0, 1)), 0];
    if (G.time <= 0) return endGame(1);
  } else if (o.kind === 'ctf') {
    for (const fl of o.flags) {
      if (fl.state === 'carried') {
        const c = unitById(fl.carrier);
        if (!c || c.state !== 'alive') { fl.state = 'dropped'; fl.dropT = 20; continue; }
        fl.x = c.x; fl.y = c.y;
        const own = o.flags[c.team];
        if (own.state === 'home' && Math.hypot(c.x - own.hx, c.y - own.hy) < 44) {
          G.score[c.team]++; award(c, 'flagman');
          fl.state = 'home'; fl.x = fl.hx; fl.y = fl.hy; fl.carrier = -1;
          addFeed(`${c.name} принёс флаг! ${teamName(c.team)}: ${G.score[c.team]}`, TEAM_COLORS[c.team]);
          emit('capture', c.x, c.y, { team: c.team });
        }
      } else {
        if (fl.state === 'dropped') { fl.dropT -= dt; if (fl.dropT <= 0) { fl.state = 'home'; fl.x = fl.hx; fl.y = fl.hy; emit('flagReturn', fl.x, fl.y); } }
        for (const u of alive) {
          if (u.vip || Math.hypot(u.x - fl.x, u.y - fl.y) > 26) continue;
          if (u.team !== fl.team && !o.flags.some(f2 => f2.state === 'carried' && f2.carrier === u.id)) {
            fl.state = 'carried'; fl.carrier = u.id;
            addFeed(`${u.name} схватил флаг ${teamName(fl.team).toLowerCase()}!`, TEAM_COLORS[u.team]); emit('pickup', u.x, u.y); break;
          }
          if (u.team === fl.team && fl.state === 'dropped') { fl.state = 'home'; fl.x = fl.hx; fl.y = fl.hy; addFeed(`${u.name} вернул флаг`, TEAM_COLORS[u.team]); emit('flagReturn', fl.x, fl.y); break; }
        }
      }
    }
    if (G.score[0] >= G.cfg.target || G.score[1] >= G.cfg.target || G.time <= 0) return endGame(G.score[0] > G.score[1] ? 0 : G.score[1] > G.score[0] ? 1 : -1);
  } else if (o.kind === 'range') {
    o.time -= dt;
    o.popT -= dt;
    for (const t of o.targets) { if (t.up) { t.t -= dt; if (t.move) t.y = t.baseY + Math.sin(G.clock0 * 1.6 + t.x) * t.move; if (t.t <= 0) t.up = false; } }
    if (o.popT <= 0) {
      o.popT = rand(0.6, 1.1);
      const down = o.targets.filter(t => !t.up);
      if (down.length) { const t = down[(Math.random() * down.length) | 0]; t.up = true; t.t = rand(1.8, 3); emit('popup', t.x, t.y); }
    }
    if (o.time <= 0) {
      const P = G.player;
      if (o.score >= 25) award(P, 'marksman');
      return endGame(0);
    }
  }
}
// цели ИИ в сценариях; null — играть как обычно
function objectiveGoal(u) {
  const o = G.obj; if (!o) return null;
  const jitter = r => ({ x: rand(-r, r), y: rand(-r, r) });
  const near = (p, r) => { for (let i = 0; i < 6; i++) { const j = jitter(r), q = { x: clamp(p.x + j.x, 30, WORLD.w - 30), y: clamp(p.y + j.y, 30, WORLD.h - 30) }; if (freePoint(q.x, q.y)) return q; } return { x: p.x, y: p.y }; };
  if (o.kind === 'bomb') {
    const b = o.bomb, site = o.sites[(u.idx + (b.site === 'C' ? 1 : 0)) % o.sites.length];
    if (u.team === 0) {
      if (b.state === 'carried' && b.carrier === u.id) { const s = o.sites[u.bias > 200 ? 1 : 0]; return near(s, 25); }
      if (b.state === 'dropped') return { x: b.x, y: b.y };
      if (b.state === 'planted') return near(b, 170);
      const c = unitById(b.carrier); return c ? near(c, 140) : near(site, 120);
    }
    if (b.state === 'planted') return u.idx % 2 === 0 ? { x: b.x, y: b.y } : near(b, 120);
    return near({ x: site.x + 120, y: site.y }, 110);
  }
  if (o.kind === 'vip') {
    const v = unitById(o.vipId); if (!v) return null;
    const escorts = G.units.filter(m => m.team === 0 && !m.vip && m.state === 'alive');
    const dir = Math.atan2(o.ex.y - v.y, o.ex.x - v.x);
    if (u.vip) {
      // VIP держится за спинами охраны; без охраны — стоит и ждёт
      if (!escorts.length) return { x: v.x, y: v.y };
      const cx = escorts.reduce((a, m) => a + m.x, 0) / escorts.length, cy = escorts.reduce((a, m) => a + m.y, 0) / escorts.length;
      if (Math.hypot(cx - o.ex.x, cy - o.ex.y) < 360) return { x: o.ex.x, y: o.ex.y };
      // догнал охрану — шагаем дальше, отстал — подтягиваемся к ней
      if (Math.hypot(cx - v.x, cy - v.y) < 110) return near({ x: v.x + Math.cos(dir) * 160, y: v.y + Math.sin(dir) * 160 }, 20);
      return near({ x: cx, y: cy }, 20);
    }
    if (u.team === 0) {
      // охрана — веером впереди VIP
      const side = (u.idx % 3 - 1) * 110, ahead = 240 + (u.idx % 2) * 80;
      return near({ x: v.x + Math.cos(dir) * ahead - Math.sin(dir) * side, y: v.y + Math.sin(dir) * ahead + Math.cos(dir) * side }, 30);
    }
    const mid = { x: (v.x + o.ex.x) / 2, y: (v.y + o.ex.y) / 2 };
    return near(u.idx % 3 === 0 ? v : mid, 180);
  }
  if (o.kind === 'ctf') {
    const mine = o.flags[u.team], theirs = o.flags[1 - u.team];
    if (theirs.state === 'carried' && theirs.carrier === u.id) return { x: mine.hx, y: mine.hy };
    if (mine.state !== 'home') return { x: mine.x, y: mine.y };            // вернуть свой флаг
    if (u.idx % 3 === 2) return near({ x: mine.hx, y: mine.hy }, 160);     // охрана
    if (theirs.state === 'carried') { const c = unitById(theirs.carrier); if (c) return near(c, 120); }
    return { x: theirs.x, y: theirs.y };
  }
  return null;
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
  const og = objectiveGoal(u);
  if (og) return og;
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
  if (u.abilityCD > 0 || u.kit === 'none') return;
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
  // снаряжение: свето-шумовая по группе противников, дым — когда тяжело
  if (target && !target.isDecoy && u.nades.flash && td > 120 && td < 320 && Math.random() < 0.01) throwGear(u, 'flash', target);
  if (target && u.nades.smoke && u.suppressT > 0 && Math.random() < 0.02) throwGear(u, 'smoke', { x: (u.x + target.x) / 2, y: (u.y + target.y) / 2 });
}

// путь с учётом этажей: если цель на другом этаже — сначала к лестнице
function aiPath(u, gx, gy) {
  if (STAIRS.length && regionOf(gx, gy) !== regionOf(u.x, u.y)) {
    const myReg = regionOf(u.x, u.y);
    let best = null, bd = Infinity;
    for (const s of STAIRS) for (const p of [s.a, s.b]) {
      if (regionOf(p.x, p.y) !== myReg) continue;
      const d = Math.hypot(p.x - u.x, p.y - u.y); if (d < bd) { bd = d; best = p; }
    }
    if (best) { const path = findPath(u.x, u.y, best.x, best.y); path.push({ x: best.x, y: best.y }); return path; }
  }
  return findPath(u.x, u.y, gx, gy);
}

function updateAI(u, dt) {
  const f = F(u);
  const skill = u.team === 1 && !G.cfg.versus ? DIFFICULTY[G.cfg.difficulty] || DIFFICULTY.normal : { aim: 1, react: 1 };
  // магазины к основному кончились («Последний живой») — берём пистолет
  if (u.slot === 0 && u.ammo === 0 && u.reserve <= 0 && u.reloadT <= 0 && u.st1) swapWeapon(u);
  // ПНВ/фонарь: без ПНВ ночью светим, если не прячемся
  if (G.env.dark > 0.3 && !f.nvg && !u.lightLocked) u.light = !(u.camoT > 0);
  // цель: противники, которых видит команда (переговоры по рации), и клоуны-манекены; VIP — в приоритете
  let target = null, td = Infinity;
  if (!f.unarmed && u.blindT <= 0) {
    for (const e of G.visible[u.team]) {
      if (e.state !== 'alive') continue;
      let d = dist(u, e);
      if (d > f.range * 1.05) continue;
      if (e.vip) d *= 0.5;
      if (d >= td) continue;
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
    if (target) td = dist(u, target);
  }
  if (target !== u.target) { u.target = target; u.reactT = (rand(0.3, 0.6) + (u.suppressT > 0 ? 0.3 : 0)) * skill.react; }

  // куда идти
  u.goalT -= dt;
  if (!u.goal || u.goalT <= 0 || (u.goal.revive && u.goal.revive.state !== 'down')) {
    u.goal = chooseGoal(u); u.goalT = G.obj ? rand(1.2, 2) : rand(3, 5); u.path = [];
  }
  if (u.goal.revive) { u.goal.x = u.goal.revive.x; u.goal.y = u.goal.revive.y; }
  u.pathT -= dt;
  if (u.pathT <= 0 || !u.path.length) { u.path = aiPath(u, u.goal.x, u.goal.y); u.pathT = rand(1.2, 1.8); }

  let mx = 0, my = 0;
  while (u.path.length && Math.hypot(u.path[0].x - u.x, u.path[0].y - u.y) < 12) u.path.shift();
  const atGoal = Math.hypot(u.goal.x - u.x, u.goal.y - u.y) < 20;
  if (u.path.length && !atGoal) { mx = u.path[0].x - u.x; my = u.path[0].y - u.y; }

  // сценарий важнее перестрелки: закладка/разминирование/VIP идут к цели
  const busy = G.obj && ((G.obj.kind === 'bomb' && ((G.obj.bomb.state === 'carried' && G.obj.bomb.carrier === u.id) || (G.obj.bomb.state === 'planted' && u.team === 1 && u.idx % 2 === 0))) || u.vip);

  if (target && !busy) {
    const lead = td / f.bbSpeed;
    const ax = target.x + target.vx * lead * 0.6, ay = target.y + target.vy * lead * 0.6;
    const want = Math.atan2(ay - u.y, ax - u.x);
    const err = (u.suppressT > 0 ? 0.2 : 0.07) * skill.aim * (u.leadT > 0 ? 0.6 : 1);
    turnToward(u, want + Math.sin(performance.now() / 300 + u.bias) * err, dt, 8);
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
    if (target && busy && !f.unarmed) { u.reactT -= dt; const want = Math.atan2(target.y - u.y, target.x - u.x); turnToward(u, want, dt, 6); if (u.reactT <= 0 && Math.abs(angDiff(u.angle, want)) < 0.3) tryFire(u); }
    // куда смотреть: на шар/звук рядом → на замеченного командой врага → по ходу движения → осматриваемся
    let look = null;
    if (u.alertT > 0) look = u.alertAng;
    else {
      let best = 900;
      for (const e of G.visible[u.team]) { const d = dist(u, e); if (d < best) { best = d; look = Math.atan2(e.y - u.y, e.x - u.x); } }
    }
    if (look === null) look = Math.hypot(mx, my) > 1 ? Math.atan2(my, mx) : u.angle + Math.sin(performance.now() / 900 + u.bias) * 0.03;
    if (!target || !busy) turnToward(u, look, dt, 6);
    if (u.ammo < f.mag * 0.5) startReload(u);
  }
  if (u.blindT > 0) { mx = Math.cos(u.bias + G.clock0) * 0.3; my = Math.sin(u.bias + G.clock0) * 0.3; }
  // в ближнем бою со щитом берём пистолет, на дистанции — основное
  aiAbility(u, target, td);
  moveUnit(u, mx, my, dt);
}

// ---------------------------------------------------------------------
//  Обновление мира
// ---------------------------------------------------------------------
// управление человеком: одинаково для игрока на этом компьютере и для игрока по сети
// Плавный поворот: не быстрее F(u).turn рад/с (k — сглаживание для ИИ)
function turnToward(u, want, dt, k) {
  let d = angDiff(u.angle, want);
  if (k) d *= Math.min(1, dt * k);
  const m = (F(u).turn || 4.6) * dt;
  u.angle += Math.max(-m, Math.min(m, d));
}
function applyInput(u, dt) {
  const inp = u.input;
  turnToward(u, Math.atan2(inp.ay - u.y, inp.ax - u.x), dt);
  moveUnit(u, inp.mx, inp.my, dt);
  if (inp.swap) swapWeapon(u);
  if (inp.reload) startReload(u);
  if (inp.ability) useAbility(u, { x: inp.ax, y: inp.ay });
  if (inp.nadeFlash) throwGear(u, 'flash', { x: inp.ax, y: inp.ay });
  if (inp.nadeSmoke) throwGear(u, 'smoke', { x: inp.ax, y: inp.ay });
  if (inp.light && !F(u).nvg) { u.light = !u.light; emit('click', u.x, u.y, { uid: u.id }); }
  if (inp.fire && u.useP <= 0) tryFire(u);
  inp.reload = inp.ability = inp.swap = inp.nadeFlash = inp.nadeSmoke = inp.light = false;
}
function consumeDownInput(u) {
  if (u.ctrl !== 'human') return;
  if (u.input.giveUp && u.state === 'down') goOut(u);
  u.input.giveUp = u.input.reload = u.input.ability = u.input.swap = u.input.nadeFlash = u.input.nadeSmoke = u.input.light = false;
}

const TIMERS = ['buffT', 'dashT', 'revealT', 'suppressT', 'camoT', 'leadT', 'alertT', 'flashT', 'blindT'];
function update(dt) {
  if (G.paused || G.over) return;
  G.time -= dt;
  G.clock0 = (G.clock0 || 0) + dt;
  G.reveal[0] = Math.max(0, G.reveal[0] - dt); G.reveal[1] = Math.max(0, G.reveal[1] - dt);
  updateVisibility();

  for (const u of G.units) {
    u.fireCD -= dt; u.abilityCD = Math.max(0, u.abilityCD - dt);
    for (const k of TIMERS) u[k] = Math.max(0, u[k] - dt);
    if (u.camoT > 0 && Math.hypot(u.vx, u.vy) > 120) u.camoT = Math.max(0, u.camoT - dt * 2); // бег сбивает маскировку
    if (u.reloadT > 0) { u.reloadT -= dt; if (u.reloadT <= 0) finishReload(u); }

    if (u.state !== 'alive') consumeDownInput(u);
    if (u.state === 'down') {
      u.downT -= dt;
      const medic = G.units.find(m => m.team === u.team && F(m).medic && m.state === 'alive' && m !== u && dist(m, u) < 36);
      if (medic) {
        u.reviveP += dt;
        if (u.reviveP >= REVIVE_TIME) {
          u.state = 'alive'; medic.revives++;
          if (medic.revives >= 5) award(medic, 'medic');
          addText(u.x, u.y - 26, 'В ИГРЕ!', '#7dff8a');
          emit('revive', u.x, u.y, { uid: u.id });
          addFeed(`${medic.name} вернул ${u.name}`, '#7dff8a');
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

  updateBullets(dt);

  // гранаты, дым, манекены
  for (const g of G.grenades) {
    g.t += dt; const k = Math.min(1, g.t / g.life);
    g.x = g.sx + (g.tx - g.sx) * k; g.y = g.sy + (g.ty - g.sy) * k;
    if (k < 1) continue;
    g.dead = true;
    if (g.kind === 'smoke') {
      emit('smoke', g.tx, g.ty);
      G.smokes.push({ id: ++G.smokeId, x: g.tx, y: g.ty, r: 0, t: 0, life: 8, puffs: Array.from({ length: 16 }, () => ({ a: rand(0, 6.28), d: rand(0, 1), s: rand(0.5, 1), sp: rand(-0.4, 0.4) })) });
    } else if (g.kind === 'flash') flashBurst(g);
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
    for (const u of alive) if (!u.vip && Math.hypot(u.x - f.x, u.y - f.y) < FLAG_R) n[u.team]++;
    if (n[0] && !n[1]) f.prog = Math.min(100, f.prog + 22 * Math.min(n[0], 3) * dt);
    else if (n[1] && !n[0]) f.prog = Math.max(-100, f.prog - 22 * Math.min(n[1], 3) * dt);
    const prev = f.owner;
    if (f.prog >= 100) f.owner = 0; else if (f.prog <= -100) f.owner = 1;
    else if ((f.owner === 0 && f.prog <= 0) || (f.owner === 1 && f.prog >= 0)) f.owner = -1;
    if (prev !== f.owner && f.owner !== -1) { addFeed(`Точка ${f.name}: ${teamName(f.owner)}`, TEAM_COLORS[f.owner]); emit('flag', f.x, f.y, { owner: f.owner }); }
  }
  G.scoreAcc += dt;
  while (G.scoreAcc >= 1) { G.scoreAcc -= 1; for (const f of G.flags) if (f.owner >= 0) G.score[f.owner]++; }

  updateObjective(dt);
  if (!G || G.over) return;

  // конец матча
  if (G.obj) return;
  if (G.mode.noRespawn) {
    G.score = [0, 1].map(t => G.units.filter(u => u.team === t && u.state !== 'out').length);
    if (!G.score[0] || !G.score[1] || G.time <= 0) endGame(G.score[0] > G.score[1] ? 0 : G.score[1] > G.score[0] ? 1 : -1);
  } else if (G.score[0] >= G.cfg.target || G.score[1] >= G.cfg.target || G.time <= 0) endGame(G.score[0] > G.score[1] ? 0 : G.score[1] > G.score[0] ? 1 : -1);
}

function updateBullets(dt) {
  for (const b of G.bullets) {
    b.px = b.x; b.py = b.y;
    const sx = b.vx * dt, sy = b.vy * dt;
    b.x += sx; b.y += sy; b.travel += Math.hypot(sx, sy);
    if (b.travel > b.range * 0.7) { b.vx *= 1 - dt * 2.5; b.vy *= 1 - dt * 2.5; } // хоп-ап «выдыхается»
    if (b.travel > b.range || Math.hypot(b.vx, b.vy) < 120) { b.dead = true; if (Math.random() < 0.6) emit('decal', b.x, b.y); continue; }
    if (b.x < 0 || b.y < 0 || b.x > WORLD.w || b.y > WORLD.h) { b.dead = true; continue; }
    const wall = OBST.find(o => segRect(b.px, b.py, b.x, b.y, o));
    if (wall) {
      b.dead = true;
      emit('impact', b.px, b.py, { wood: wall.type !== 'wall' && wall.type !== 'machine' && wall.type !== 'container', metal: wall.type === 'machine' || wall.type === 'container' });
      if (Math.random() < 0.5) emit('decal', b.px - b.vx * 0.02, b.py - b.vy * 0.02);
      continue;
    }
    if (G.obj && G.obj.kind === 'range') {
      for (const t of G.obj.targets) {
        if (!t.up || !segCircle(b.px, b.py, b.x, b.y, t.x, t.y, 16)) continue;
        b.dead = true; t.up = false; G.obj.score += t.far ? 2 : 1; G.obj.hits++;
        emit('targetHit', t.x, t.y, { pts: t.far ? 2 : 1 });
        break;
      }
      if (b.dead) continue;
    }
    for (const dc of G.decoys) {
      if (dc.team === b.team || dc.t <= 0 || !segCircle(b.px, b.py, b.x, b.y, dc.x, dc.y, 13)) continue;
      b.dead = true; dc.hp--;
      if (dc.hp <= 0) { dc.t = 0; award(dc.owner, 'clown'); addText(dc.x, dc.y - 20, 'Клоун лопнул', '#ffb3d1'); emit('pop', dc.x, dc.y); }
      break;
    }
    if (b.dead) continue;
    for (const u of G.units) {
      if (u.state !== 'alive' || u === b.owner || (u.team === b.team && !G.cfg.friendlyFire)) continue;
      // щит держит шары спереди
      if (F(u).shield && segCircle(b.px, b.py, b.x, b.y, u.x, u.y, UNIT_R + 6) && Math.abs(angDiff(u.angle, Math.atan2(-b.vy, -b.vx))) < 1.1) {
        b.dead = true; u.shieldBlocks++; if (u.shieldBlocks >= 10) award(u, 'wall');
        emit('impact', b.x, b.y, { metal: true });
        break;
      }
      if (segCircle(b.px, b.py, b.x, b.y, u.x, u.y, UNIT_R + 1)) { b.dead = true; hitUnit(u, b.owner); break; }
      if (u.team !== b.team && segCircle(b.px, b.py, b.x, b.y, u.x, u.y, b.suppress ? 70 : 35)) {
        if (!F(u).unshakable && u.leadT <= 0) u.suppressT = Math.max(u.suppressT, b.suppress ? 1.6 : 0.5);
        u.alertT = 1.5; u.alertAng = Math.atan2(-b.vy, -b.vx);
      }
    }
  }
  G.bullets = G.bullets.filter(b => !b.dead);
}

// конец матча; winner — номер команды или -1 (ничья)
function endGame(winner) {
  if (G.demo) { G = null; return; }
  G.over = true;
  const o = G.obj;
  let head = `${G.mode.name} · ${MAP.name}`;
  if (o && o.kind === 'range') head = `Стрельбище: ${o.score} очков, попаданий ${o.hits} из ${o.shots} (${o.shots ? Math.round(o.hits / o.shots * 100) : 0}%)`;
  else if (G.mode.noRespawn) head += `<br>В строю: ${teamName(0)} ${G.score[0]}, ${teamName(1)} ${G.score[1]}`;
  else if (!o || o.kind === 'ctf') head += `<br>Счёт ${G.score[0]} : ${G.score[1]}`;
  const rows = G.units.filter(u => !u.vip && (G.cfg.versus || u.team === 0)).map(u => {
    const win = winner === u.team;
    if (u.ctrl === 'human') {
      if (win) award(u, 'firstWin');
      if (win && u.outs === 0) award(u, 'ghost');
      if (win && G.env.dark >= 0.9 && !MAP.dark) award(u, 'nightOwl');
      if (win && G.cfg.mode === 'lastman' && u.state !== 'out') award(u, 'lastHero');
    }
    return { pid: u.pid, team: u.team, fid: u.fid, name: u.name, role: u.st0.role, weapon: u.st0.weaponName, human: u.ctrl === 'human', hits: u.hits, outs: u.outs, revives: u.st0.medic ? u.revives : null, ach: u.ach.slice() };
  });
  const res = { winner, versus: !!G.cfg.versus, head, rows, mode: G.cfg.mode, map: MAP.name, range: o && o.kind === 'range' ? { score: o.score, hits: o.hits, shots: o.shots } : null };
  emit('end', 0, 0, { res });
}
