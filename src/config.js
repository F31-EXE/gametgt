'use strict';
// =====================================================================
//  TGT: Страйкбол — бойцы, оружие, тюнинг, лимиты, режимы, настройки
// =====================================================================

// ---------------------------------------------------------------------
//  Бойцы TGT: характер, способность и пассивка. Оружие выбирается отдельно.
//  weapon/upgrades — снаряжение по умолчанию.
// ---------------------------------------------------------------------
const FIGHTERS = {
  price: {
    callsign: 'Прайс', role: 'Снайпер', kit: 'bush', speed: 150, fov: 70, view: 1000,
    ability: 'Живой куст', abilityDesc: '8 с маскировки: где бы ни стоял, он куст. Почти невидим, пока не двигается.', cd: 16,
    passive: 'Гилли: неподвижный в кустах почти невидим.', ghillie: true,
    look: { head: 'hood', beard: '#6b3f22' }, weapon: 'vsr', upgrades: ['hopup'],
  },
  molchun: {
    callsign: 'Молчун', role: 'Разведчик', kit: 'recon', speed: 172, fov: 110, view: 700,
    ability: 'Разведка', abilityDesc: 'Вся команда видит всех противников 6 с.', cd: 15,
    passive: 'Тихий: выстрелы выдают позицию вдвое хуже. Гилли.', ghillie: true, quiet: true,
    look: { head: 'boonie', glasses: '#111' }, weapon: 'mp5', upgrades: ['suppressor', 'hopup'],
  },
  sheriff: {
    callsign: 'Шериф', role: 'Штурмовик CQB', kit: 'clown', speed: 170, fov: 100, view: 650,
    ability: 'Клоун', abilityDesc: 'Ставит манекен в маске клоуна: противник стреляет по нему.', cd: 14,
    passive: 'Ближний бой: разброс любого оружия на 30% меньше.', closeQuarters: true,
    look: { head: 'hair', hair: '#3a2a1c', glasses: '#e08a2a' }, weapon: 'm870', upgrades: ['vest'],
  },
  turist: {
    callsign: 'Турист', role: 'Пулемётчик', kit: 'suppress', speed: 150, fov: 95, view: 700,
    ability: 'Шквал', abilityDesc: '4 с двойного темпа; шары рядом с врагом подавляют его.', cd: 14,
    passive: 'Здоровяк: тяжёлое оружие его не замедляет.', strong: true,
    look: { head: 'helmet', goggles: true }, weapon: 'rpk', upgrades: ['battery'],
  },
  ivanych: {
    callsign: 'Иваныч', role: 'Медик', kit: 'smoke', speed: 162, fov: 100, view: 650,
    ability: 'Дым', abilityDesc: 'Дымовая граната: перекрывает обзор на 8 с.', cd: 12,
    passive: 'Возвращает «хитованных» союзников в игру: подойти вплотную.', medic: true,
    look: { head: 'hair', hair: '#4a3524', glasses: '#e6c229' }, weapon: 'aks74u', upgrades: ['vest'],
  },
  koyot: {
    callsign: 'Койот', role: 'Штурмовик', kit: 'dash', speed: 176, fov: 100, view: 680,
    ability: 'Рывок', abilityDesc: 'Резкий бросок вперёд и ускоренный огонь на 3 с.', cd: 7,
    passive: 'Самый быстрый боец команды.',
    look: { head: 'helmet', mask: true }, weapon: 'm4', upgrades: ['battery', 'vest'],
  },
  stary: {
    callsign: 'Старый', role: 'Командир', kit: 'lead', speed: 155, fov: 105, view: 720,
    ability: 'Ко мне!', abilityDesc: 'Союзники рядом 6 с стреляют точнее, перезаряжаются вдвое быстрее и не подавляются.', cd: 16,
    passive: 'Невозмутим: огонь противника его не подавляет.', unshakable: true,
    look: { head: 'cap' }, weapon: 'hk416', upgrades: ['red_dot', 'barrel'],
  },
  mityay: {
    callsign: 'Митяй', role: 'Гранатомётчик', kit: 'grenade', speed: 165, fov: 100, view: 660,
    ability: 'Граната', abilityDesc: 'Страйкбольная граната: разлёт шаров во все стороны.', cd: 11,
    passive: 'Запасливый: перезарядка вдвое быстрее.', reloadMul: 0.5,
    look: { head: 'hair', hair: '#5a3a22' }, weapon: 'ak74', upgrades: ['mag'],
  },
  vinodel: {
    callsign: 'Винодел', role: 'Связист', kit: 'radio', speed: 152, fov: 90, view: 760,
    ability: 'Рация', abilityDesc: 'Все союзники из мертвятника сразу в строй, «хитованным» +6 с ожидания медика.', cd: 22,
    passive: 'Гилли: в кустах почти невидим.', ghillie: true,
    look: { head: 'hair', hair: '#5b4128', antenna: true }, weapon: 'svd', upgrades: ['scope'],
  },
};
const FIGHTER_ORDER = ['price', 'molchun', 'sheriff', 'turist', 'ivanych', 'koyot', 'stary', 'mityay', 'vinodel'];

// ---------------------------------------------------------------------
//  Оружие. cls — тип (для лимитов), cost — стоимость в очках снаряжения,
//  weight — множитель скорости бойца.
// ---------------------------------------------------------------------
const WEAPON_CLASSES = {
  rifle:   { name: 'Автомат' },
  smg:     { name: 'Пистолет-пулемёт' },
  shotgun: { name: 'Дробовик' },
  lmg:     { name: 'Пулемёт' },
  dmr:     { name: 'Марксманская винтовка' },
  sniper:  { name: 'Снайперская винтовка' },
};
const WEAPONS = {
  m4:     { name: 'M4A1',        cls: 'rifle',   cost: 2, weight: 1.0,  rof: 0.09,  spread: 0.06,  bbSpeed: 560, range: 520, mag: 30,  reload: 1.6, aeg: true },
  ak74:   { name: 'АК-74М',      cls: 'rifle',   cost: 2, weight: 0.98, rof: 0.1,   spread: 0.062, bbSpeed: 555, range: 530, mag: 30,  reload: 1.7, aeg: true },
  hk416:  { name: 'HK416',       cls: 'rifle',   cost: 3, weight: 0.98, rof: 0.095, spread: 0.045, bbSpeed: 590, range: 560, mag: 30,  reload: 1.7, aeg: true },
  aks74u: { name: 'АКС-74У',     cls: 'smg',     cost: 1, weight: 1.04, rof: 0.085, spread: 0.09,  bbSpeed: 500, range: 450, mag: 30,  reload: 1.4, aeg: true },
  mp5:    { name: 'MP5',         cls: 'smg',     cost: 1, weight: 1.05, rof: 0.075, spread: 0.085, bbSpeed: 480, range: 430, mag: 40,  reload: 1.4, aeg: true },
  m870:   { name: 'M870',        cls: 'shotgun', cost: 2, weight: 1.0,  rof: 0.6,   spread: 0.13,  bbSpeed: 540, range: 380, mag: 8,   reload: 2.0, pellets: 3 },
  rpk:    { name: 'РПК-74',      cls: 'lmg',     cost: 3, weight: 0.9,  rof: 0.075, spread: 0.1,   bbSpeed: 525, range: 580, mag: 120, reload: 3.4, aeg: true },
  m249:   { name: 'M249',        cls: 'lmg',     cost: 4, weight: 0.85, rof: 0.065, spread: 0.11,  bbSpeed: 530, range: 600, mag: 200, reload: 4.2, aeg: true },
  svd:    { name: 'СВД',         cls: 'dmr',     cost: 3, weight: 0.95, rof: 0.33,  spread: 0.02,  bbSpeed: 760, range: 800, mag: 20,  reload: 2.2, aeg: true },
  vsr:    { name: 'VSR-10',      cls: 'sniper',  cost: 4, weight: 0.95, rof: 0.85,  spread: 0.008, bbSpeed: 900, range: 950, mag: 10,  reload: 2.4 },
};
const WEAPON_ORDER = ['m4', 'ak74', 'hk416', 'aks74u', 'mp5', 'm870', 'rpk', 'm249', 'svd', 'vsr'];

// ---------------------------------------------------------------------
//  Тюнинг. for — к каким типам оружия подходит (пусто — ко всем).
// ---------------------------------------------------------------------
const UPGRADES = {
  hopup:      { name: 'Тюнинг хоп-апа',   desc: 'Дальность +15%',                         cost: 2 },
  spring:     { name: 'Усиленная пружина', desc: 'Скорость шара +12%',                    cost: 2 },
  battery:    { name: 'LiPo 11.1V',       desc: 'Темп стрельбы +18%',                      cost: 2, for: ['rifle', 'smg', 'lmg', 'dmr'] },
  barrel:     { name: 'Тюнинг-ствол',     desc: 'Разброс −25%',                            cost: 2 },
  mag:        { name: 'Бункерный магазин', desc: 'Магазин ×2 (у пулемёта ×1.5)',           cost: 1, for: ['rifle', 'smg', 'lmg', 'dmr'] },
  red_dot:    { name: 'Коллиматор',        desc: 'Обзор +80, разброс −10%',                cost: 1, for: ['rifle', 'smg', 'shotgun', 'lmg'] },
  scope:      { name: 'Оптика',            desc: 'Обзор +250, конус уже',                  cost: 2, for: ['rifle', 'lmg', 'dmr', 'sniper'] },
  suppressor: { name: 'Глушитель',         desc: 'Выстрелы не выдают позицию',             cost: 2, for: ['rifle', 'smg', 'dmr', 'sniper'] },
  vest:       { name: 'Лёгкий плитник',    desc: 'Скорость бойца +6%',                     cost: 1 },
};
const UPGRADE_ORDER = ['hopup', 'spring', 'battery', 'barrel', 'mag', 'red_dot', 'scope', 'suppressor', 'vest'];

// Лимиты типов оружия на команду (Infinity — без ограничений)
const LIMIT_PRESETS = {
  strict: { name: 'Строгие', limits: { sniper: 1, dmr: 1, lmg: 1, shotgun: 1 } },
  normal: { name: 'Обычные', limits: { sniper: 1, dmr: 2, lmg: 2, shotgun: 2 } },
  none:   { name: 'Без лимитов', limits: {} },
};
function classLimit(preset, cls) {
  const l = (LIMIT_PRESETS[preset] || LIMIT_PRESETS.normal).limits[cls];
  return l === undefined ? Infinity : l;
}

function upgradeFits(upId, weaponId) {
  const up = UPGRADES[upId], w = WEAPONS[weaponId];
  return !!up && !!w && (!up.for || up.for.includes(w.cls));
}
function loadoutCost(lo) {
  return (WEAPONS[lo.weapon] ? WEAPONS[lo.weapon].cost : 0) + (lo.upgrades || []).reduce((s, u) => s + (UPGRADES[u] ? UPGRADES[u].cost : 0), 0);
}
function defaultLoadout(fid) {
  return { weapon: FIGHTERS[fid].weapon, upgrades: FIGHTERS[fid].upgrades.slice() };
}
// Приводит снаряжение в порядок: оружие существует, тюнинг подходит и влезает в бюджет
function sanitizeLoadout(lo, budget) {
  const out = { weapon: WEAPONS[lo && lo.weapon] ? lo.weapon : 'm4', upgrades: [] };
  for (const u of (lo && lo.upgrades) || []) {
    if (!upgradeFits(u, out.weapon) || out.upgrades.includes(u)) continue;
    if (loadoutCost({ weapon: out.weapon, upgrades: [...out.upgrades, u] }) > budget) continue;
    out.upgrades.push(u);
  }
  return out;
}

// Итоговые характеристики бойца с оружием и тюнингом
function computeStats(fid, lo) {
  const f = FIGHTERS[fid], w = WEAPONS[lo.weapon], ups = new Set(lo.upgrades || []);
  const s = Object.assign({}, f, {
    fid, weaponId: lo.weapon, weaponName: w.name, cls: w.cls, upgrades: [...ups],
    rof: w.rof, spread: w.spread, bbSpeed: w.bbSpeed, range: w.range, mag: w.mag, reload: w.reload,
    pellets: w.pellets || 1, silent: false,
  });
  s.speed = f.speed * (f.strong ? Math.max(1, w.weight) : w.weight);
  if (ups.has('hopup')) s.range *= 1.15;
  if (ups.has('spring')) s.bbSpeed *= 1.12;
  if (ups.has('battery')) s.rof *= 0.82;
  if (ups.has('barrel')) s.spread *= 0.75;
  if (ups.has('mag')) s.mag = Math.round(s.mag * (w.cls === 'lmg' ? 1.5 : 2));
  if (ups.has('red_dot')) { s.view += 80; s.spread *= 0.9; }
  if (ups.has('scope')) { s.view += 250; s.fov *= 0.85; }
  if (ups.has('suppressor')) s.silent = true;
  if (ups.has('vest')) s.speed *= 1.06;
  if (f.reloadMul) s.reload *= f.reloadMul;
  s.view = Math.max(s.view, s.range + 60);
  return s;
}

// ---------------------------------------------------------------------
//  Режимы и настройки матча
// ---------------------------------------------------------------------
const MODES = {
  points: { name: 'Захват точек', desc: 'Три точки A, B, C. Удерживаемая точка даёт 1 очко в секунду, хит даёт 3 очка.', flags: ['A', 'B', 'C'], hitScore: 3, defScore: 300, unit: 'очков' },
  koth:   { name: 'Царь горы', desc: 'Одна точка в центре. Точка даёт 1 очко в секунду, хит даёт 3 очка.', flags: ['B'], hitScore: 3, defScore: 150, unit: 'очков' },
  tdm:    { name: 'Командный бой', desc: 'Без точек. Каждый хит — 1 очко.', flags: [], hitScore: 1, defScore: 30, unit: 'хитов' },
  milsim: { name: 'Милсим', desc: 'Без респавна: кого не поднял медик, тот выбыл. Побеждает последняя команда.', flags: [], hitScore: 1, defScore: 0, unit: '' },
};
const DIFFICULTY = {
  easy:   { name: 'Новичок', aim: 1.9, react: 1.6 },
  normal: { name: 'Боец',    aim: 1.15, react: 1.1 },
  hard:   { name: 'Ветеран', aim: 0.7, react: 0.75 },
};
// поля формы: ключ → [подпись, [[значение, текст], ...]]
const SETTING_FIELDS = {
  map:         ['Карта', [['forest', 'Лес'], ['ravine', 'Овраг'], ['windfall', 'Бурелом'], ['camp', 'Старый лагерь'], ['cqb', 'CQB-полигон']]],
  mode:        ['Режим', Object.entries(MODES).map(([k, m]) => [k, m.name])],
  teamSize:    ['Бойцов в команде', [3, 4, 5, 6, 7, 8, 9].map(n => [n, `${n} × ${n}`])],
  difficulty:  ['Сложность противника', Object.entries(DIFFICULTY).map(([k, d]) => [k, d.name])],
  budget:      ['Очки снаряжения', [[6, '6'], [8, '8'], [10, '10'], [12, '12'], [99, 'без лимита']]],
  limits:      ['Лимиты оружия', Object.entries(LIMIT_PRESETS).map(([k, p]) => [k, p.name])],
  winScore:    ['Цель', [[0, 'по умолчанию'], [15, '15'], [30, '30'], [50, '50'], [100, '100'], [150, '150'], [300, '300'], [500, '500']]],
  matchTime:   ['Время матча', [[180, '3 мин'], [360, '6 мин'], [600, '10 мин'], [0, 'без лимита']]],
  downTime:    ['Ожидание медика', [[0, 'нет, сразу в мертвятник'], [5, '5 с'], [10, '10 с'], [15, '15 с']]],
  respawnTime: ['Мертвятник', [[3, '3 с'], [8, '8 с'], [15, '15 с'], [30, '30 с']]],
  friendlyFire:['Огонь по своим', [[0, 'выкл'], [1, 'вкл']]],
  fog:         ['Обзор', [[1, 'конус взгляда'], [0, 'вся карта']]],
};
const DEFAULT_SETTINGS = { map: 'forest', mode: 'points', teamSize: 5, difficulty: 'normal', budget: 8, limits: 'normal', winScore: 0, matchTime: 360, downTime: 10, respawnTime: 3, friendlyFire: 0, fog: 1 };
const SETTINGS = { ...DEFAULT_SETTINGS };

// Личные настройки игрока: позывной в сети, громкость, сохранённое снаряжение бойцов
const PROFILE = { name: '', volume: 0.7, fighter: 'koyot', loadouts: {} };

function storageGet(key) { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; } }
function storageSet(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* хранилище недоступно */ } }
(function loadSaved() {
  const saved = storageGet('tgt-settings') || {};
  for (const k in saved) if (k in SETTING_FIELDS && SETTING_FIELDS[k][1].some(([v]) => v === saved[k])) SETTINGS[k] = saved[k];
  const prof = storageGet('tgt-profile') || {};
  if (typeof prof.name === 'string') PROFILE.name = prof.name.slice(0, 16);
  if (typeof prof.volume === 'number') PROFILE.volume = Math.min(1, Math.max(0, prof.volume));
  if (FIGHTERS[prof.fighter]) PROFILE.fighter = prof.fighter;
  if (prof.loadouts && typeof prof.loadouts === 'object') for (const fid in prof.loadouts) if (FIGHTERS[fid]) PROFILE.loadouts[fid] = prof.loadouts[fid];
})();
function saveSettings() { storageSet('tgt-settings', SETTINGS); }
function saveProfile() { storageSet('tgt-profile', PROFILE); }
function myLoadout(fid) { return sanitizeLoadout(PROFILE.loadouts[fid] || defaultLoadout(fid), SETTINGS.budget); }
