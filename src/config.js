'use strict';
// =====================================================================
//  TGT: Страйкбол — бойцы, режимы, настройки
// =====================================================================

// ---------------------------------------------------------------------
//  Бойцы команды TGT. Позывные настоящие, приводы и способности придуманы.
//  kit — тип способности (механика), look — как боец выглядит сверху.
// ---------------------------------------------------------------------
const FIGHTERS = {
  price: {
    callsign: 'Прайс', role: 'Снайпер', weapon: 'VSR-10, болтовка с прицелом', kit: 'bush',
    speed: 150, rof: 0.85, spread: 0.008, bbSpeed: 900, range: 950, mag: 10, reload: 2.4,
    ability: 'Живой куст', abilityDesc: '8 с маскировки: где бы ни стоял, он куст. Почти невидим, пока не двигается.', cd: 16,
    passive: 'Гилли: неподвижный в кустах почти невидим.', ghillie: true, fov: 70, view: 1050,
    look: { head: 'hood', beard: '#6b3f22' },
  },
  molchun: {
    callsign: 'Молчун', role: 'Разведчик', weapon: 'MP5SD с глушителем', kit: 'recon',
    speed: 172, rof: 0.1, spread: 0.07, bbSpeed: 500, range: 470, mag: 40, reload: 1.5,
    ability: 'Разведка', abilityDesc: 'Вся команда видит всех противников 6 с.', cd: 15,
    passive: 'Тихий: выстрелы не выдают позицию. Гилли.', silent: true, ghillie: true, fov: 110, view: 700,
    look: { head: 'boonie', glasses: '#111' },
  },
  sheriff: {
    callsign: 'Шериф', role: 'Штурмовик CQB', weapon: 'M870, дробовик (3 шара)', kit: 'clown',
    speed: 170, rof: 0.6, spread: 0.13, bbSpeed: 540, range: 380, mag: 8, reload: 2.0, pellets: 3,
    ability: 'Клоун', abilityDesc: 'Ставит манекен в маске клоуна: противник стреляет по нему.', cd: 14,
    passive: 'Три шара за выстрел: в комнатах смертелен.', fov: 100, view: 650,
    look: { head: 'hair', hair: '#3a2a1c', glasses: '#e08a2a' },
  },
  turist: {
    callsign: 'Турист', role: 'Пулемётчик', weapon: 'РПК-74 с оптикой, бункер 150', kit: 'suppress',
    speed: 138, rof: 0.07, spread: 0.11, bbSpeed: 520, range: 580, mag: 150, reload: 3.8,
    ability: 'Шквал', abilityDesc: '4 с двойного темпа; шары рядом с врагом подавляют его.', cd: 14,
    passive: 'Огромный бункер, подавление огнём.', fov: 95, view: 700,
    look: { head: 'helmet', goggles: true },
  },
  ivanych: {
    callsign: 'Иваныч', role: 'Медик', weapon: 'АКС-74У, авто', kit: 'smoke',
    speed: 162, rof: 0.1, spread: 0.08, bbSpeed: 510, range: 480, mag: 45, reload: 1.6,
    ability: 'Дым', abilityDesc: 'Дымовая граната: перекрывает обзор на 8 с.', cd: 12,
    passive: 'Возвращает «хитованных» союзников в игру: подойти вплотную.', medic: true, fov: 100, view: 650,
    look: { head: 'hair', hair: '#4a3524', glasses: '#e6c229' },
  },
  koyot: {
    callsign: 'Койот', role: 'Штурмовик', weapon: 'M4A1, авто', kit: 'dash',
    speed: 178, rof: 0.09, spread: 0.06, bbSpeed: 560, range: 520, mag: 30, reload: 1.6,
    ability: 'Рывок', abilityDesc: 'Резкий бросок вперёд и ускоренный огонь на 3 с.', cd: 7,
    passive: 'Самый быстрый боец команды.', fov: 100, view: 680,
    look: { head: 'helmet', mask: true },
  },
  stary: {
    callsign: 'Старый', role: 'Командир', weapon: 'HK416 с коллиматором', kit: 'lead',
    speed: 155, rof: 0.12, spread: 0.04, bbSpeed: 600, range: 580, mag: 30, reload: 1.8,
    ability: 'Ко мне!', abilityDesc: 'Союзники рядом 6 с стреляют точнее, перезаряжаются вдвое быстрее и не подавляются.', cd: 16,
    passive: 'Невозмутим: огонь противника его не подавляет.', unshakable: true, fov: 105, view: 720,
    look: { head: 'cap' },
  },
  mityay: {
    callsign: 'Митяй', role: 'Гранатомётчик', weapon: 'АК-74М, авто', kit: 'grenade',
    speed: 165, rof: 0.1, spread: 0.07, bbSpeed: 540, range: 500, mag: 30, reload: 0.9,
    ability: 'Граната', abilityDesc: 'Страйкбольная граната: разлёт шаров во все стороны.', cd: 11,
    passive: 'Запасливый: перезарядка вдвое быстрее.', fov: 100, view: 660,
    look: { head: 'hair', hair: '#5a3a22' },
  },
  vinodel: {
    callsign: 'Винодел', role: 'Связист', weapon: 'СВД (DMR), полуавтомат', kit: 'radio',
    speed: 152, rof: 0.35, spread: 0.02, bbSpeed: 760, range: 800, mag: 20, reload: 2.2,
    ability: 'Рация', abilityDesc: 'Все союзники из мертвятника сразу в строй, «хитованным» +6 с ожидания медика.', cd: 22,
    passive: 'Гилли: в кустах почти невидим.', ghillie: true, fov: 85, view: 900,
    look: { head: 'hair', hair: '#5b4128', antenna: true },
  },
};
const FIGHTER_ORDER = ['price', 'molchun', 'sheriff', 'turist', 'ivanych', 'koyot', 'stary', 'mityay', 'vinodel'];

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
  map:         ['Карта', [['forest', 'Лес'], ['cqb', 'CQB-полигон']]],
  mode:        ['Режим', Object.entries(MODES).map(([k, m]) => [k, m.name])],
  teamSize:    ['Бойцов в команде', [3, 4, 5, 6, 7, 8, 9].map(n => [n, `${n} × ${n}`])],
  difficulty:  ['Сложность противника', Object.entries(DIFFICULTY).map(([k, d]) => [k, d.name])],
  winScore:    ['Цель', [[0, 'по умолчанию'], [15, '15'], [30, '30'], [50, '50'], [100, '100'], [150, '150'], [300, '300'], [500, '500']]],
  matchTime:   ['Время матча', [[180, '3 мин'], [360, '6 мин'], [600, '10 мин'], [0, 'без лимита']]],
  downTime:    ['Ожидание медика', [[0, 'нет, сразу в мертвятник'], [5, '5 с'], [10, '10 с'], [15, '15 с']]],
  respawnTime: ['Мертвятник', [[3, '3 с'], [8, '8 с'], [15, '15 с'], [30, '30 с']]],
  friendlyFire:['Огонь по своим', [[0, 'выкл'], [1, 'вкл']]],
  fog:         ['Обзор', [[1, 'конус взгляда'], [0, 'вся карта']]],
};
const DEFAULT_SETTINGS = { map: 'forest', mode: 'points', teamSize: 5, difficulty: 'normal', winScore: 0, matchTime: 360, downTime: 10, respawnTime: 3, friendlyFire: 0, fog: 1 };
const SETTINGS = { ...DEFAULT_SETTINGS };
try {
  const saved = JSON.parse(localStorage.getItem('tgt-settings') || '{}');
  for (const k in saved) if (k in SETTING_FIELDS && SETTING_FIELDS[k][1].some(([v]) => v === saved[k])) SETTINGS[k] = saved[k];
} catch (e) { /* хранилище недоступно */ }
function saveSettings() { try { localStorage.setItem('tgt-settings', JSON.stringify(SETTINGS)); } catch (e) { /* ок */ } }
