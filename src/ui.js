'use strict';
// =====================================================================
//  TGT: Страйкбол — меню, снаряжение, лобби (кооп и PvP), профиль,
//  стрельбище, итоги матча, главный цикл
// =====================================================================

const $ = id => document.getElementById(id);
const UI = { tab: 'solo', fid: PROFILE.fighter, loadout: null };
UI.loadout = myLoadout(UI.fid);

// ---------------------------------------------------------------------
//  Снаряжение: боец, оружие, второе оружие, тюнинг, гранаты/щит/ПНВ
//  — с учётом лимитов своей команды и бюджета
// ---------------------------------------------------------------------
function myTeam() { const me = NET.players.find(p => p.pid === MY_PID); return me ? me.team || 0 : 0; }
function teammates() {
  if (NET.role === 'solo') return [];
  return NET.players.filter(p => p.pid !== MY_PID && (!SETTINGS.versus || (p.team || 0) === myTeam()));
}
function takenBy(fid) { const p = teammates().find(p => p.fid === fid); return p ? p.name : null; }
function classCount(cls) { return teammates().filter(p => cls === 'shield' ? (p.loadout.gear || []).includes('shield') : primaryClass(p.loadout) === cls).length; }
function classFull(cls) { return classCount(cls) >= classLimit(SETTINGS.limits, cls); }

function setPick(fid, loadout) {
  UI.fid = fid;
  UI.loadout = sanitizeLoadout(loadout, SETTINGS.budget);
  PROFILE.fighter = fid; PROFILE.loadouts[fid] = UI.loadout; saveProfile();
  if (NET.role === 'host') hostSetMyPick(fid, UI.loadout);
  if (NET.role === 'client') netSend({ t: 'pick', fid, loadout: UI.loadout, name: PROFILE.name });
  renderPicker();
}
const lo = (patch) => Object.assign({}, UI.loadout, patch);

function pickButton(html, on, disabled, onclick, title) {
  const b = document.createElement('button');
  b.className = 'pick' + (on ? ' on' : '');
  b.disabled = disabled; b.innerHTML = html;
  if (title) b.title = title;
  b.onclick = () => { playSound('ui'); onclick(); };
  return b;
}

function renderPicker() {
  // если боец или класс оружия заняты товарищами — подбираем свободные
  const before = JSON.stringify([UI.fid, UI.loadout]);
  if (takenBy(UI.fid)) { const free = FIGHTER_ORDER.find(f => !takenBy(f)); if (free) { UI.fid = free; UI.loadout = myLoadout(free); } }
  if (primaryClass(UI.loadout) && classFull(primaryClass(UI.loadout))) {
    const free = WEAPON_ORDER.find(w => !classFull(WEAPONS[w].cls));
    if (free) UI.loadout = lo({ weapon: free });
  }
  if ((UI.loadout.gear || []).includes('shield') && classFull('shield')) UI.loadout = lo({ gear: UI.loadout.gear.filter(g => g !== 'shield') });
  UI.loadout = sanitizeLoadout(UI.loadout, SETTINGS.budget);
  if (before !== JSON.stringify([UI.fid, UI.loadout])) {
    if (NET.role === 'client') netSend({ t: 'pick', fid: UI.fid, loadout: UI.loadout, name: PROFILE.name });
    if (NET.role === 'host') { const me = NET.players.find(p => p.pid === 'host'); if (me) { me.fid = UI.fid; me.loadout = UI.loadout; } }
  }
  const cost = loadoutCost(UI.loadout), left = SETTINGS.budget - cost;

  const fg = $('fighterGrid'); fg.innerHTML = '';
  for (const fid of FIGHTER_ORDER) {
    const f = FIGHTERS[fid], by = takenBy(fid), lvl = levelOf((PROFILE.stats.fighters[fid] || {}).xp);
    fg.appendChild(pickButton(`<img src="assets/portraits/${fid}.png" alt="" onerror="this.remove()"><span class="r">${f.role}</span><b>${f.callsign}</b><div class="m">Q: ${f.ability} · ур. ${lvl}</div>${by ? `<span class="tag">занят: ${escapeHtml(by)}</span>` : ''}`,
      fid === UI.fid, !!by, () => setPick(fid, PROFILE.loadouts[fid] || defaultLoadout(fid)), `${f.abilityDesc}\nПассивно: ${f.passive}`));
  }
  $('fighterHint').textContent = `${FIGHTERS[UI.fid].ability}: ${FIGHTERS[UI.fid].abilityDesc} Пассивно: ${FIGHTERS[UI.fid].passive}`;

  const wg = $('weaponGrid'); wg.innerHTML = '';
  for (const wid of WEAPON_ORDER) {
    const w = WEAPONS[wid], sh = hasShield(UI.loadout), full = !sh && classFull(w.cls) && UI.loadout.weapon !== wid;
    wg.appendChild(pickButton(`<span class="cost">${w.cost}</span><span class="r">${WEAPON_CLASSES[w.cls].name}</span><b>${w.name}</b><div class="m">магазин ${w.mag} · дальность ${w.range}</div>${sh ? '<span class="tag">со щитом — только пистолет</span>' : full ? '<span class="tag">лимит команды</span>' : ''}`,
      !sh && wid === UI.loadout.weapon, sh || full || w.cost > SETTINGS.budget, () => setPick(UI.fid, lo({ weapon: wid }))));
  }
  const lim = LIMIT_PRESETS[SETTINGS.limits].limits;
  $('limitHint').textContent = Object.keys(lim).length ? 'Лимиты на команду: ' + Object.entries(lim).map(([c, n]) => `${c === 'shield' ? 'щит' : WEAPON_CLASSES[c].name.toLowerCase()} — ${n}`).join(', ') : 'без лимитов';

  // второе оружие и снаряжение
  const sg = $('gearGrid'); sg.innerHTML = '';
  sg.appendChild(pickButton(`<span class="cost">0</span><span class="r">Второе оружие</span><b>нет</b><div class="m">только основное</div>`, !UI.loadout.secondary, (UI.loadout.gear || []).includes('shield'), () => setPick(UI.fid, lo({ secondary: null }))));
  for (const pid of SECONDARY_ORDER) {
    const w = WEAPONS[pid], on = UI.loadout.secondary === pid;
    sg.appendChild(pickButton(`<span class="cost">${w.cost}</span><span class="r">Пистолет · X</span><b>${w.name}</b><div class="m">магазин ${w.mag} · дальность ${w.range}</div>`, on, !on && w.cost - (UI.loadout.secondary ? WEAPONS[UI.loadout.secondary].cost : 0) > left, () => setPick(UI.fid, lo({ secondary: pid }))));
  }
  for (const gid of GEAR_ORDER) {
    const g = GEAR[gid], on = (UI.loadout.gear || []).includes(gid), full = gid === 'shield' && classFull('shield') && !on;
    const over = !on && (gid === 'shield'
      ? loadoutCost(Object.assign({}, UI.loadout, { gear: [...(UI.loadout.gear || []), 'shield'], secondary: UI.loadout.secondary || 'pm' })) > SETTINGS.budget
      : g.cost > left);
    sg.appendChild(pickButton(`<span class="cost">${g.cost}</span><span class="r">Снаряжение</span><b>${g.name}</b><div class="m">${g.desc}</div>${full ? '<span class="tag">лимит команды</span>' : ''}`,
      on, full || over, () => setPick(UI.fid, lo({ gear: on ? UI.loadout.gear.filter(x => x !== gid) : [...(UI.loadout.gear || []), gid], secondary: gid === 'shield' && !on && !UI.loadout.secondary ? 'pm' : UI.loadout.secondary }))));
  }

  const ug = $('upgradeGrid'); ug.innerHTML = '';
  for (const uid of UPGRADE_ORDER) {
    const sh = hasShield(UI.loadout), up = UPGRADES[uid], on = !sh && UI.loadout.upgrades.includes(uid), fits = upgradeFits(uid, UI.loadout.weapon);
    ug.appendChild(pickButton(`<span class="cost">${up.cost}</span><b style="font-size:14px">${up.name}</b><div class="m">${sh ? 'со щитом основного оружия нет' : fits ? up.desc : 'не подходит к этому оружию'}</div>`,
      on, sh || !fits || (!on && up.cost > left), () => setPick(UI.fid, lo({ upgrades: on ? UI.loadout.upgrades.filter(x => x !== uid) : [...UI.loadout.upgrades, uid] }))));
  }
  const bl = $('budgetLabel');
  bl.textContent = SETTINGS.budget >= 99 ? `потрачено ${cost} очков` : `очки снаряжения: ${cost} / ${SETTINGS.budget}`;
  bl.className = 'budget' + (cost > SETTINGS.budget ? ' over' : '');
  renderStats();
}

function renderStats() {
  const s = computeStats(UI.fid, UI.loadout);
  const bars = [
    ['Дальность', s.range / 1100, Math.round(s.range)],
    ['Темп', (1 / s.rof) / 16, (1 / s.rof).toFixed(1) + '/с'],
    ['Точность', 1 - s.spread / 0.14, Math.round((1 - s.spread / 0.14) * 100) + '%'],
    ['Магазин', Math.log(s.mag) / Math.log(400), s.mag],
    ['Скорость шара', s.bbSpeed / 1050, Math.round(s.bbSpeed)],
    ['Перезарядка', 1 - s.reload / 4.5, s.reload.toFixed(1) + ' с'],
    ['Скорость бойца', s.speed / 195, Math.round(s.speed)],
    ['Обзор', s.view / 1300, Math.round(s.view)],
    ['Поворот', s.turn / 5.1, Math.round(s.turn * 57.3) + '°/с'],
  ];
  const extra = [UI.loadout.secondary && !s.shield ? WEAPONS[UI.loadout.secondary].name : null, ...(UI.loadout.gear || []).map(g => GEAR[g].name)].filter(Boolean);
  $('statsBox').innerHTML = `<b>«${s.callsign}» с ${s.weaponName}</b>${s.silent ? ' <span class="ok">· бесшумно</span>' : ''}${extra.length ? `<div class="m" style="color:var(--muted);font-size:12px;margin:4px 0">+ ${extra.join(', ')}</div>` : ''}` +
    bars.map(([n, v, t]) => `<div class="bar">${n}<i style="--w:${Math.round(clamp(v, 0.04, 1) * 100)}%"></i><span>${t}</span></div>`).join('');
}

function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// ---------------------------------------------------------------------
//  Настройки матча
// ---------------------------------------------------------------------
const ONLINE_ONLY = new Set(['versus', 'fillAI']);
function buildSettings() {
  const el = $('settings'); el.innerHTML = '';
  for (const [key, [label, opts]] of Object.entries(SETTING_FIELDS)) {
    const wrap = document.createElement('label');
    wrap.id = 'wrap-' + key;
    wrap.append(label);
    const sel = document.createElement('select');
    sel.id = 'set-' + key;
    for (const [v, text] of opts) {
      const o = document.createElement('option');
      o.value = String(v); o.textContent = text; o.selected = SETTINGS[key] === v;
      sel.appendChild(o);
    }
    sel.onchange = () => {
      SETTINGS[key] = opts.find(([v]) => String(v) === sel.value)[0];
      saveSettings(); showDesc();
      if ((key === 'map' || key === 'timeOfDay' || key === 'weather') && G && G.demo) G = null; // фон меню показывает выбранное
      if (key === 'budget' || key === 'limits') setPick(UI.fid, UI.loadout);
      if (NET.role === 'host') { for (const p of NET.players) resolvePick(p); hostBroadcastLobby(); }
      refreshLobbyUI();
    };
    wrap.appendChild(sel);
    el.appendChild(wrap);
  }
  showDesc();
}
function syncSettingsUI() {
  for (const [key, [, opts]] of Object.entries(SETTING_FIELDS)) {
    const sel = $('set-' + key); if (!sel) continue;
    const i = opts.findIndex(([v]) => v === SETTINGS[key]);
    if (i >= 0) sel.selectedIndex = i;
    sel.disabled = NET.role === 'client';
    $('wrap-' + key).classList.toggle('hidden', ONLINE_ONLY.has(key) && UI.tab !== 'coop');
  }
  $('settingsHint').textContent = NET.role === 'client' ? 'настраивает хост' : '';
  showDesc();
}
function showDesc() {
  const m = MODES[SETTINGS.mode], map = MAPS[SETTINGS.map];
  $('modeDesc').textContent = `${m.desc} ${map.name}: ${map.desc}`;
}

// ---------------------------------------------------------------------
//  Вкладки, лобби
// ---------------------------------------------------------------------
function setTab(tab) {
  UI.tab = tab;
  for (const b of document.querySelectorAll('.tab')) b.classList.toggle('on', b.dataset.tab === tab);
  if (tab === 'solo' && NET.role !== 'solo') leaveNet();
  $('profileBox').classList.toggle('hidden', tab !== 'profile');
  $('loadoutBox').classList.toggle('hidden', tab === 'profile');
  if (tab === 'profile') renderProfile();
  refreshLobbyUI();
}
function refreshLobbyUI() {
  const coop = UI.tab === 'coop';
  $('coopBox').classList.toggle('hidden', !coop);
  const inLobby = NET.role !== 'solo';
  $('coopStart').classList.toggle('hidden', inLobby);
  $('coopLobby').classList.toggle('hidden', !inLobby);
  $('codeLabel').textContent = NET.code;
  $('netStatus').textContent = NET.status + (NET.role === 'client' && NET.channels && NET.channels.length ? ` · связь: ${NET.channels.join(', ')}` : '');
  $('playBtn').classList.toggle('hidden', UI.tab !== 'solo');
  $('rangeBtn').classList.toggle('hidden', UI.tab !== 'solo');
  $('startCoopBtn').classList.toggle('hidden', NET.role !== 'host' || UI.tab !== 'coop');
  $('readyBtn').classList.toggle('hidden', NET.role !== 'client' || !NET.players.length || UI.tab !== 'coop');
  $('teamBtn').classList.toggle('hidden', !inLobby || !SETTINGS.versus || UI.tab !== 'coop');
  const me = NET.players.find(p => p.pid === MY_PID);
  $('readyBtn').textContent = me && me.ready ? 'Не готов' : 'Готов';
  $('teamBtn').textContent = `Перейти к ${myTeam() ? 'оранжевым' : 'синим'}`;
  const list = $('playerList'); list.innerHTML = '';
  const teams = SETTINGS.versus ? [0, 1] : [0];
  for (const t of teams) {
    if (SETTINGS.versus) { const h = document.createElement('li'); h.innerHTML = `<b style="color:${TEAM_COLORS[t]}">${t ? 'Синие' : 'Оранжевые'}</b>`; list.appendChild(h); }
    for (const p of NET.players.filter(p => !SETTINGS.versus || (p.team || 0) === t)) {
      const li = document.createElement('li');
      const sh = hasShield(p.loadout), f = FIGHTERS[p.fid], w = WEAPONS[sh ? p.loadout.secondary || 'pm' : p.loadout.weapon];
      const extra = [...(sh ? [] : p.loadout.upgrades.map(u => UPGRADES[u].name)), !sh && p.loadout.secondary ? WEAPONS[p.loadout.secondary].name : null, ...(p.loadout.gear || []).map(g => GEAR[g].name)].filter(Boolean);
      li.innerHTML = `<b>${escapeHtml(p.name)}</b>${p.host ? ' <span style="color:var(--tgt)">хост</span>' : ''}${p.pid === MY_PID ? ' (вы)' : ''} — «${f.callsign}», ${w.name}${extra.length ? ' + ' + extra.join(', ') : ''}<span class="rd ${p.ready ? 'ok' : 'bad'}">${p.ready ? 'готов' : 'не готов'}</span>`;
      list.appendChild(li);
    }
  }
  const errs = NET.role === 'host' ? lobbyErrors() : (NET.lobbyErrors || []);
  $('lobbyErrors').textContent = errs.length ? '⚠ ' + errs.join(' · ') : '';
  syncSettingsUI();
  renderPicker();
}

// ---------------------------------------------------------------------
//  Профиль: уровни бойцов, достижения, история, рекорды стрельбища
// ---------------------------------------------------------------------
function renderProfile() {
  const st = PROFILE.stats;
  const rows = FIGHTER_ORDER.map(fid => {
    const s = st.fighters[fid] || {}, xp = s.xp || 0, lvl = levelOf(xp), next = xpForLevel(lvl + 1), cur = xpForLevel(lvl);
    const best = st.range[fid];
    return `<tr><td><b>${FIGHTERS[fid].callsign}</b></td><td>ур. ${lvl}</td><td><div class="bar" style="grid-template-columns:1fr;margin:0"><i style="--w:${Math.round((xp - cur) / (next - cur) * 100)}%"></i></div></td>
      <td>${s.matches || 0} матчей</td><td>${s.wins || 0} побед</td><td>${s.hits || 0} хитов</td><td>${s.outs || 0} выбит</td><td>${s.revives ? 'поднял ' + s.revives : ''}</td><td>${best ? '🎯 ' + best : ''}</td></tr>`;
  }).join('');
  const ach = Object.entries(ACHIEVEMENTS).map(([id, a]) => `<div class="pick ${st.ach[id] ? 'on' : ''}" style="cursor:default${st.ach[id] ? '' : ';opacity:.45'}"><b style="font-size:14px">${st.ach[id] ? '🏅' : '🔒'} ${a.name}</b><div class="m">${a.desc}${st.ach[id] ? ' · ' + st.ach[id] : ''}</div></div>`).join('');
  const hist = st.history.length ? st.history.map(h => `<tr><td>${h.date}</td><td><b class="${h.result === 'Победа' ? 'ok' : h.result === 'Поражение' ? 'bad' : ''}">${h.result}</b></td><td>${h.mode}</td><td>${h.map}</td><td>${h.fighter}, ${h.weapon}</td><td>хитов ${h.hits}, выбит ${h.outs}</td><td>+${h.xp} опыта</td></tr>`).join('') : '<tr><td>Пока пусто — сыграйте матч</td></tr>';
  $('profileBox').innerHTML = `<h2>Бойцы</h2><div class="panel" style="overflow-x:auto"><table class="stbl">${rows}</table></div>
    <h2>Достижения <small>${Object.keys(st.ach).length} из ${Object.keys(ACHIEVEMENTS).length}</small></h2><div class="grid ups">${ach}</div>
    <h2>История матчей</h2><div class="panel" style="overflow-x:auto"><table class="stbl">${hist}</table></div>`;
}
// запись итогов матча в профиль игрока на этом компьютере
function recordMatch(res, myRow, result) {
  const st = PROFILE.stats, today = new Date().toLocaleDateString('ru-RU');
  if (res.range) {
    const r = res.range, prev = st.range[myRow.fid] || 0;
    if (r.score > prev) st.range[myRow.fid] = r.score;
  }
  const s = st.fighters[myRow.fid] = st.fighters[myRow.fid] || { xp: 0, matches: 0, wins: 0, hits: 0, outs: 0, revives: 0 };
  const xp = 20 + myRow.hits * 10 + (myRow.revives || 0) * 15 + (result === 'Победа' ? 50 : 0) + myRow.ach.length * 25;
  const before = levelOf(s.xp);
  s.xp += xp; s.matches++; s.hits += myRow.hits; s.outs += myRow.outs; s.revives += myRow.revives || 0;
  if (result === 'Победа') s.wins++;
  const fresh = myRow.ach.filter(a => !st.ach[a]);
  for (const a of fresh) st.ach[a] = today;
  st.history.unshift({ date: today, result, mode: MODES[res.mode] ? MODES[res.mode].name : res.mode, map: res.map, fighter: FIGHTERS[myRow.fid].callsign, weapon: myRow.weapon, hits: myRow.hits, outs: myRow.outs, xp });
  st.history = st.history.slice(0, 30);
  saveProfile();
  return { xp, fresh, levelUp: levelOf(s.xp) > before ? levelOf(s.xp) : 0 };
}

// ---------------------------------------------------------------------
//  Матч: старт, пауза, конец
// ---------------------------------------------------------------------
function soloCfg() { return Object.assign({ ...SETTINGS }, { versus: 0 }); }
function startSolo() {
  leaveNet();
  newGame([{ pid: 'local', fid: UI.fid, loadout: UI.loadout, name: FIGHTERS[UI.fid].callsign }], soloCfg());
  startMatchUI();
}
function startRange() {
  leaveNet();
  newGame([{ pid: 'local', fid: UI.fid, loadout: UI.loadout, name: FIGHTERS[UI.fid].callsign }], Object.assign(soloCfg(), { mode: 'range', fog: 0, timeOfDay: 'day', weather: 'clear' }));
  startMatchUI();
}
function startMatchUI() {
  $('menu').classList.add('hidden');
  $('end').classList.add('hidden');
  if (G && G.player) { cam.x = G.player.x - VW / 2 / ZOOM; cam.y = G.player.y - VH / 2 / ZOOM; }
  mouse.down = false;
  audioUnlock();
}
function togglePause() {
  if (!G || G.demo || G.over) return;
  if (NET.role === 'solo') G.paused = !G.paused;
  else G.pauseView = !G.pauseView;   // онлайн мир не останавливается
  const on = G.paused || G.pauseView;
  $('pauseMenu').classList.toggle('hidden', !on);
  $('pauseNote').textContent = NET.role === 'solo' ? 'Игра остановлена' : 'Онлайн-матч идёт дальше, пока вы в меню';
  $('endMatchBtn').textContent = NET.role === 'client' ? 'Покинуть матч' : NET.role === 'host' ? 'Завершить матч для всех' : 'Завершить матч';
  mouse.down = false;
}
// кнопка «Завершить матч»: в одиночке и у хоста — итоги по текущему счёту, у гостя — выход
function finishMatch() {
  $('pauseMenu').classList.add('hidden');
  if (!G || G.demo) return;
  if (NET.role === 'client') { quitToMenu('Вы покинули матч'); return; }
  if (G.over) return;
  G.paused = false; G.pauseView = false;
  const w = G.obj && G.obj.kind !== 'ctf' && G.obj.kind !== 'range' ? -1 : G.score[0] > G.score[1] ? 0 : G.score[1] > G.score[0] ? 1 : -1;
  endGame(G.obj && G.obj.kind === 'range' ? 0 : w);
}
function quitToMenu(msg) {
  $('pauseMenu').classList.add('hidden');
  if (NET.role === 'host' && G && !G.demo && !G.over) { endGame(-1); return; } // хост завершает раунд для всех
  if (NET.role === 'client' && G && !G.demo) { leaveNet(); UI.tab = 'coop'; }
  G = null;
  $('end').classList.add('hidden');
  $('menu').classList.remove('hidden');
  if (msg) NET.status = msg;
  canvas.style.cursor = 'default';
  refreshLobbyUI();
}
function onMatchEnd(res) {
  if (G) G.over = true;
  $('pauseMenu').classList.add('hidden');
  const myTeamNow = G && G.player ? G.player.team : 0;
  const result = res.range ? 'Стрельбище' : res.winner === -1 ? 'Ничья' : res.winner === myTeamNow ? 'Победа' : 'Поражение';
  $('endTitle').textContent = res.range ? '🎯 Стрельбище' : result === 'Победа' ? (res.versus ? `Победа ${['оранжевых', 'синих'][res.winner]}!` : 'Победа TGT!') : result === 'Поражение' ? (res.versus ? `Победа ${['оранжевых', 'синих'][res.winner]}` : 'Поражение') : 'Ничья';
  const myRow = res.rows.find(r => r.pid === MY_PID);
  let gain = '';
  if (myRow) {
    const g = recordMatch(res, myRow, result);
    gain = `<p>+${g.xp} опыта «${FIGHTERS[myRow.fid].callsign}»${g.levelUp ? ` · <b class="ok">новый уровень ${g.levelUp}!</b>` : ''}</p>` +
      (g.fresh.length ? `<p>🏅 Новые достижения: ${g.fresh.map(a => `<b>${ACHIEVEMENTS[a].name}</b>`).join(', ')}</p>` : '');
    if (res.range) { const best = PROFILE.stats.range[myRow.fid]; gain += `<p>Рекорд «${FIGHTERS[myRow.fid].callsign}»: ${best}</p>`; }
  }
  $('endText').innerHTML = `<p>${res.head}</p>${gain}` + (res.range ? '' : '<table>' + res.rows.map(r =>
    `<tr><td><b style="color:${TEAM_COLORS[r.team]}">${r.human ? '👤 ' : ''}${escapeHtml(r.name)}</b></td><td>${r.role}, ${r.weapon}</td><td>хитов ${r.hits}</td><td>выбит ${r.outs}</td><td>${r.revives !== null ? 'поднял ' + r.revives : ''}</td></tr>`).join('') + '</table>');
  $('end').classList.remove('hidden');
  canvas.style.cursor = 'default';
}

// ---------------------------------------------------------------------
//  Кнопки
// ---------------------------------------------------------------------
for (const b of document.querySelectorAll('.tab')) b.onclick = () => { playSound('ui'); setTab(b.dataset.tab); };
$('playBtn').onclick = startSolo;
$('menuBtn').onclick = () => { playSound('ui'); togglePause(); };
$('resumeBtn').onclick = () => togglePause();
$('endMatchBtn').onclick = () => finishMatch();
$('rangeBtn').onclick = startRange;
$('hostBtn').onclick = () => { PROFILE.name = $('nameInput').value.trim().slice(0, 16); saveProfile(); hostCoop(); };
$('joinBtn').onclick = () => {
  const code = $('codeInput').value.trim().toUpperCase();
  if (code.length < 4) { NET.status = 'Введите код комнаты'; refreshLobbyUI(); return; }
  PROFILE.name = $('nameInput').value.trim().slice(0, 16); saveProfile(); joinCoop(code);
};
$('leaveBtn').onclick = () => { leaveNet(); refreshLobbyUI(); };
$('copyBtn').onclick = () => {
  const link = inviteLink();
  (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(
    () => { NET.status = 'Ссылка скопирована: ' + link; refreshLobbyUI(); },
    () => { NET.status = 'Ссылка: ' + link; refreshLobbyUI(); });
};
$('teamBtn').onclick = () => {
  const t = myTeam() ? 0 : 1;
  if (NET.role === 'host') { const me = NET.players.find(p => p.pid === 'host'); me.team = t; resolvePick(me); UI.fid = me.fid; UI.loadout = me.loadout; hostBroadcastLobby(); }
  else netSend({ t: 'team', v: t });
};
$('startCoopBtn').onclick = () => { if (hostStartMatch()) startMatchUI(); };
$('readyBtn').onclick = () => { const me = NET.players.find(p => p.pid === MY_PID); netSend({ t: 'ready', v: !(me && me.ready) }); };
$('again').onclick = () => {
  if (NET.role === 'client' && G && G.over) { G = null; $('end').classList.add('hidden'); $('menu').classList.remove('hidden'); refreshLobbyUI(); return; }
  if (NET.role === 'host') { for (const p of NET.players) p.ready = p.host; hostBroadcastLobby(); }
  G = null;
  $('end').classList.add('hidden');
  $('menu').classList.remove('hidden');
  refreshLobbyUI();
};
$('volume').value = PROFILE.volume;
$('volume').oninput = () => { setVolume(+$('volume').value); saveProfile(); };
(function crosshairUI() {
  const sel = $('crosshairColor'), sw = $('crosshairSwatch');
  for (const [id, name] of CROSSHAIR_COLORS) { const o = document.createElement('option'); o.value = id; o.textContent = name; sel.appendChild(o); }
  const paint = () => { sw.style.background = crosshairColor(); };
  sel.value = PROFILE.crosshair; paint();
  sel.onchange = () => { PROFILE.crosshair = sel.value; paint(); saveProfile(); };
})();
$('nameInput').value = PROFILE.name;

buildSettings();
const joinParam = new URLSearchParams(location.search).get('join');
if (joinParam) { $('codeInput').value = joinParam.toUpperCase(); setTab('coop'); }
else setTab('solo');

// ---------------------------------------------------------------------
//  Главный цикл
// ---------------------------------------------------------------------
let last = performance.now();
function loop(now) {
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = now;
  if (!G) startDemo();
  if (G && !G.demo && NET.role === 'client') clientFrame(dt);
  else if (G) {
    if (G.player && G.player.ctrl === 'human' && !G.demo && !G.over) {
      const inp = readLocalInput(), cur = G.player.input;
      const keep = {}; for (const k of ['reload', 'ability', 'giveUp', 'swap', 'nadeFlash', 'nadeSmoke', 'light']) keep[k] = cur[k] || inp[k];
      Object.assign(cur, inp, keep);
    }
    update(dt);
    if (G && NET.role === 'host' && !G.demo) hostNetTick(dt);
    else if (G) G.events.length = 0;
  }
  if (G) { updateCosmetic(dt); updateAmbience(dt); render(); }
  $('menuBtn').classList.toggle('hidden', !inGame());
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// для отладки и автотестов
window.__tgt = { get G() { return G; }, newGame, update, render, SETTINGS, NET, UI, PROFILE, setPick, startSolo, startRange, hostCoop, joinCoop, hostStartMatch };
