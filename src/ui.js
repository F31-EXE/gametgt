'use strict';
// =====================================================================
//  TGT: Страйкбол — меню, снаряжение, лобби кооператива, главный цикл
// =====================================================================

const $ = id => document.getElementById(id);
const UI = { tab: 'solo', fid: PROFILE.fighter, loadout: null };
UI.loadout = myLoadout(UI.fid);

// ---------------------------------------------------------------------
//  Снаряжение: боец, оружие, тюнинг — с учётом лимитов и бюджета
// ---------------------------------------------------------------------
function otherPlayers() { return NET.role === 'solo' ? [] : NET.players.filter(p => p.pid !== MY_PID); }
function takenBy(fid) { const p = otherPlayers().find(p => p.fid === fid); return p ? p.name : null; }
function classCount(cls) { return otherPlayers().filter(p => WEAPONS[p.loadout.weapon] && WEAPONS[p.loadout.weapon].cls === cls).length; }
function classFull(cls) { return classCount(cls) >= classLimit(SETTINGS.limits, cls); }

function setPick(fid, loadout) {
  UI.fid = fid;
  UI.loadout = sanitizeLoadout(loadout, SETTINGS.budget);
  PROFILE.fighter = fid; PROFILE.loadouts[fid] = UI.loadout; saveProfile();
  if (NET.role === 'host') hostSetMyPick(fid, UI.loadout);
  if (NET.role === 'client') netSend({ t: 'pick', fid, loadout: UI.loadout, name: PROFILE.name });
  renderPicker();
}

function renderPicker() {
  // если боец или класс оружия заняты другими — подбираем свободные
  const before = JSON.stringify([UI.fid, UI.loadout]);
  if (takenBy(UI.fid)) { const free = FIGHTER_ORDER.find(f => !takenBy(f)); if (free) { UI.fid = free; UI.loadout = myLoadout(free); } }
  if (classFull(WEAPONS[UI.loadout.weapon].cls)) {
    const free = WEAPON_ORDER.find(w => !classFull(WEAPONS[w].cls));
    if (free) UI.loadout = sanitizeLoadout({ weapon: free, upgrades: UI.loadout.upgrades }, SETTINGS.budget);
  }
  UI.loadout = sanitizeLoadout(UI.loadout, SETTINGS.budget);
  if (before !== JSON.stringify([UI.fid, UI.loadout])) {
    if (NET.role === 'client') netSend({ t: 'pick', fid: UI.fid, loadout: UI.loadout, name: PROFILE.name });
    if (NET.role === 'host') { const me = NET.players.find(p => p.pid === 'host'); if (me) { me.fid = UI.fid; me.loadout = UI.loadout; } }
  }

  const fg = $('fighterGrid'); fg.innerHTML = '';
  for (const fid of FIGHTER_ORDER) {
    const f = FIGHTERS[fid], by = takenBy(fid);
    const b = document.createElement('button');
    b.className = 'pick' + (fid === UI.fid ? ' on' : '');
    b.disabled = !!by;
    b.innerHTML = `<img src="assets/portraits/${fid}.png" alt="" onerror="this.remove()"><span class="r">${f.role}</span><b>${f.callsign}</b><div class="m">Q: ${f.ability}</div>${by ? `<span class="tag">занят: ${escapeHtml(by)}</span>` : ''}`;
    b.title = `${f.abilityDesc}\nПассивно: ${f.passive}`;
    b.onclick = () => { playSound('ui'); setPick(fid, PROFILE.loadouts[fid] || defaultLoadout(fid)); };
    fg.appendChild(b);
  }
  $('fighterHint').textContent = `${FIGHTERS[UI.fid].ability}: ${FIGHTERS[UI.fid].abilityDesc} Пассивно: ${FIGHTERS[UI.fid].passive}`;

  const wg = $('weaponGrid'); wg.innerHTML = '';
  for (const wid of WEAPON_ORDER) {
    const w = WEAPONS[wid], full = classFull(w.cls) && UI.loadout.weapon !== wid;
    const tooPricey = w.cost > SETTINGS.budget;
    const b = document.createElement('button');
    b.className = 'pick' + (wid === UI.loadout.weapon ? ' on' : '');
    b.disabled = full || tooPricey;
    b.innerHTML = `<span class="cost">${w.cost}</span><span class="r">${WEAPON_CLASSES[w.cls].name}</span><b>${w.name}</b><div class="m">магазин ${w.mag} · дальность ${w.range}</div>${full ? '<span class="tag">лимит команды</span>' : ''}`;
    b.onclick = () => { playSound('ui'); setPick(UI.fid, { weapon: wid, upgrades: UI.loadout.upgrades }); };
    wg.appendChild(b);
  }
  const lim = LIMIT_PRESETS[SETTINGS.limits].limits;
  $('limitHint').textContent = Object.keys(lim).length ? 'Лимиты на команду: ' + Object.entries(lim).map(([c, n]) => `${WEAPON_CLASSES[c].name.toLowerCase()} — ${n}`).join(', ') : 'без лимитов';

  const ug = $('upgradeGrid'); ug.innerHTML = '';
  const cost = loadoutCost(UI.loadout);
  for (const uid of UPGRADE_ORDER) {
    const up = UPGRADES[uid], on = UI.loadout.upgrades.includes(uid), fits = upgradeFits(uid, UI.loadout.weapon);
    const b = document.createElement('button');
    b.className = 'pick' + (on ? ' on' : '');
    b.disabled = !fits || (!on && cost + up.cost > SETTINGS.budget);
    b.innerHTML = `<span class="cost">${up.cost}</span><b style="font-size:14px">${up.name}</b><div class="m">${fits ? up.desc : 'не подходит к этому оружию'}</div>`;
    b.onclick = () => {
      playSound('ui');
      const ups = on ? UI.loadout.upgrades.filter(x => x !== uid) : [...UI.loadout.upgrades, uid];
      setPick(UI.fid, { weapon: UI.loadout.weapon, upgrades: ups });
    };
    ug.appendChild(b);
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
  ];
  $('statsBox').innerHTML = `<b>«${s.callsign}» с ${s.weaponName}</b>${s.silent ? ' <span class="ok">· бесшумно</span>' : ''}` +
    bars.map(([n, v, t]) => `<div class="bar">${n}<i style="--w:${Math.round(clamp(v, 0.04, 1) * 100)}%"></i><span>${t}</span></div>`).join('');
}

function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// ---------------------------------------------------------------------
//  Настройки матча
// ---------------------------------------------------------------------
function buildSettings() {
  const el = $('settings'); el.innerHTML = '';
  for (const [key, [label, opts]] of Object.entries(SETTING_FIELDS)) {
    const wrap = document.createElement('label');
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
      if (key === 'map' && G && G.demo) G = null; // фон меню показывает выбранную карту
      if (key === 'budget' || key === 'limits') setPick(UI.fid, UI.loadout);
      if (NET.role === 'host') hostBroadcastLobby();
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
  }
  $('settingsHint').textContent = NET.role === 'client' ? 'настраивает хост' : '';
  showDesc();
}
function showDesc() {
  const m = MODES[SETTINGS.mode], map = MAPS[SETTINGS.map];
  $('modeDesc').textContent = `${m.desc} ${map.name}: ${map.desc}`;
}

// ---------------------------------------------------------------------
//  Вкладки и лобби
// ---------------------------------------------------------------------
function setTab(tab) {
  UI.tab = tab;
  for (const b of document.querySelectorAll('.tab')) b.classList.toggle('on', b.dataset.tab === tab);
  if (tab === 'solo' && NET.role !== 'solo') { leaveNet(); }
  refreshLobbyUI();
}
function refreshLobbyUI(fromHost) {
  const coop = UI.tab === 'coop';
  $('coopBox').classList.toggle('hidden', !coop);
  const inLobby = NET.role !== 'solo';
  $('coopStart').classList.toggle('hidden', inLobby);
  $('coopLobby').classList.toggle('hidden', !inLobby);
  $('codeLabel').textContent = NET.code;
  $('netStatus').textContent = NET.status;
  $('playBtn').classList.toggle('hidden', coop);
  $('startCoopBtn').classList.toggle('hidden', NET.role !== 'host');
  $('readyBtn').classList.toggle('hidden', NET.role !== 'client' || !NET.players.length);
  const me = NET.players.find(p => p.pid === MY_PID);
  $('readyBtn').textContent = me && me.ready ? 'Не готов' : 'Готов';
  const list = $('playerList'); list.innerHTML = '';
  for (const p of NET.players) {
    const li = document.createElement('li');
    const f = FIGHTERS[p.fid], w = WEAPONS[p.loadout.weapon];
    li.innerHTML = `<b>${escapeHtml(p.name)}</b>${p.host ? ' <span style="color:var(--tgt)">хост</span>' : ''}${p.pid === MY_PID ? ' (вы)' : ''} — «${f.callsign}», ${w.name}${p.loadout.upgrades.length ? ' + ' + p.loadout.upgrades.map(u => UPGRADES[u].name).join(', ') : ''}<span class="rd ${p.ready ? 'ok' : 'bad'}">${p.ready ? 'готов' : 'не готов'}</span>`;
    list.appendChild(li);
  }
  const errs = NET.role === 'host' ? lobbyErrors() : (NET.lobbyErrors || []);
  $('lobbyErrors').textContent = errs.length ? '⚠ ' + errs.join(' · ') : '';
  syncSettingsUI();
  renderPicker();
}

// ---------------------------------------------------------------------
//  Матч: старт, пауза, конец
// ---------------------------------------------------------------------
function startSolo() {
  leaveNet();
  newGame([{ pid: 'local', fid: UI.fid, loadout: UI.loadout, name: FIGHTERS[UI.fid].callsign }], SETTINGS);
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
  if (!G) return;
  if (NET.role === 'solo') G.paused = !G.paused;
  else G.pauseView = !G.pauseView;   // в коопе мир не останавливается
}
function quitToMenu(msg) {
  if (NET.role === 'host' && G && !G.demo && !G.over) { endGame(); return; } // хост завершает раунд для всех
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
  $('endTitle').textContent = res.title;
  $('endText').innerHTML = `<p>${res.head}</p><table>` + res.rows.map(r =>
    `<tr><td><b style="color:${TEAM_COLORS[0]}">${r.human ? '👤 ' : ''}${escapeHtml(r.name)}</b></td><td>${r.role}, ${r.weapon}</td><td>хитов ${r.hits}</td><td>выбит ${r.outs}</td><td>${r.revives !== null ? 'поднял ' + r.revives : ''}</td></tr>`).join('') + '</table>';
  $('end').classList.remove('hidden');
  canvas.style.cursor = 'default';
}

// ---------------------------------------------------------------------
//  Кнопки
// ---------------------------------------------------------------------
for (const b of document.querySelectorAll('.tab')) b.onclick = () => { playSound('ui'); setTab(b.dataset.tab); };
$('playBtn').onclick = startSolo;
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
      Object.assign(cur, inp, { reload: cur.reload || inp.reload, ability: cur.ability || inp.ability, giveUp: cur.giveUp || inp.giveUp });
    }
    update(dt);
    if (G && NET.role === 'host' && !G.demo) hostNetTick(dt);
    else if (G) G.events.length = 0;
  }
  if (G) { updateCosmetic(dt); updateAmbience(dt); render(); }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// для отладки и автотестов
window.__tgt = { get G() { return G; }, newGame, update, render, SETTINGS, NET, UI, setPick, startSolo, hostCoop, joinCoop, hostStartMatch };
