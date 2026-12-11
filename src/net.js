'use strict';
// =====================================================================
//  TGT: Страйкбол — онлайн-кооператив.
//  Хост считает весь мир, клиенты присылают ввод и получают снимки мира.
//  Транспорт: PeerJS (WebRTC, по коду/ссылке) или BroadcastChannel
//  (вкладки одного браузера — для проверки без интернета: ?net=local).
// =====================================================================

const NET = {
  role: 'solo',          // solo | host | client
  transport: null,
  code: '',              // код комнаты
  players: [],           // лобби: [{ pid, name, fid, loadout, ready, host }]
  status: '',
  sendT: 0, inputT: 0, seq: 0,
  lastSnapAt: 0,
};
const SNAP_RATE = 1 / 20;   // хост шлёт мир 20 раз в секунду
const INPUT_RATE = 1 / 30;  // клиент шлёт ввод 30 раз в секунду
const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PEER_PREFIX = 'tgt-airsoft-';

function makeCode() { let c = ''; for (let i = 0; i < 5; i++) c += CODE_ABC[Math.random() * CODE_ABC.length | 0]; return c; }
// Каналы знакомства игроков: PeerJS (свой сервер), Nostr (десятки публичных реле),
// MQTT (публичные брокеры). Хост слушает все сразу, игрок подключается по первому сработавшему.
const NET_PARAMS = new URLSearchParams(location.search);
const CH_NAMES = { peerjs: 'PeerJS', nostr: 'Nostr', mqtt: 'MQTT' };
// публичные TURN-серверы PeerJS — помогают, когда прямое соединение не пробивается (мобильный интернет)
const TURN = [{ urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' }];
function channelsWanted() {
  const all = [];
  if (typeof window.Peer === 'function') all.push('peerjs');
  if (window.TrysteroNostr) all.push('nostr');
  if (window.TrysteroMqtt) all.push('mqtt');
  const only = NET_PARAMS.get('net');   // для отладки: ?net=peerjs | nostr | mqtt
  return only && CH_NAMES[only] ? all.filter(c => c === only) : all;
}
function useLocalNet() { return NET_PARAMS.get('net') === 'local' || !channelsWanted().length; }

// ---------------------------------------------------------------------
//  Транспорты: одинаковый интерфейс — send(pid, msg), broadcast(msg), close()
//  Колбэки: onOpen(), onJoin(pid), onLeave(pid), onData(pid, msg), onError(text)
// ---------------------------------------------------------------------
function makeLocalTransport(isHost, code, cb) {
  const ch = new BroadcastChannel('tgt-net-' + code);
  const myId = isHost ? 'host' : 'p' + Math.random().toString(36).slice(2, 8);
  const peers = new Set();
  ch.onmessage = ev => {
    const m = ev.data;
    if (!m || m.from === myId || (m.to && m.to !== myId)) return;
    if (isHost) {
      if (m.kind === 'join') { peers.add(m.from); cb.onJoin(m.from); return; }
      if (m.kind === 'leave') { peers.delete(m.from); cb.onLeave(m.from); return; }
      if (peers.has(m.from)) cb.onData(m.from, m.data);
    } else {
      if (m.from !== 'host') return;
      if (m.kind === 'bye') { cb.onError('Хост закрыл игру'); return; }
      cb.onData('host', m.data);
    }
  };
  const t = {
    id: myId,
    send(pid, data) { ch.postMessage({ from: myId, to: pid, data }); },
    broadcast(data) { ch.postMessage({ from: myId, data }); },
    close() { ch.postMessage({ from: myId, kind: isHost ? 'bye' : 'leave' }); ch.close(); },
  };
  setTimeout(() => {
    if (!isHost) ch.postMessage({ from: myId, to: 'host', kind: 'join' });
    cb.onOpen(myId);
  }, 30);
  return t;
}

function makePeerTransport(isHost, code, cb) {
  const conns = new Map();
  let hostConn = null;
  const peer = isHost ? new window.Peer(PEER_PREFIX + code) : new window.Peer();
  const wire = (conn) => {
    conn.on('data', d => cb.onData(isHost ? conn.peer : 'host', d));
    conn.on('close', () => { if (isHost) { conns.delete(conn.peer); cb.onLeave(conn.peer); } else cb.onError('Соединение с хостом потеряно'); });
    conn.on('error', () => {});
  };
  peer.on('open', id => {
    if (isHost) { cb.onOpen(id); return; }
    hostConn = peer.connect(PEER_PREFIX + code, { serialization: 'json', reliable: true });
    hostConn.on('open', () => cb.onOpen(id));
    wire(hostConn);
  });
  peer.on('connection', conn => {
    if (!isHost) return;
    conn.on('open', () => { conns.set(conn.peer, conn); cb.onJoin(conn.peer); });
    wire(conn);
  });
  peer.on('error', err => {
    const t = err && err.type;
    cb.onError(t === 'peer-unavailable' ? 'notfound' : t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed' ? 'nonet' : 'PeerJS: ' + (t || err));
  });
  return {
    get id() { return peer.id; },
    send(pid, data) { const c = isHost ? conns.get(pid) : hostConn; if (c && c.open) c.send(data); },
    broadcast(data) { for (const c of conns.values()) if (c.open) c.send(data); },
    close() { try { peer.destroy(); } catch (e) { /* уже закрыт */ } },
  };
}

function netCallbacks() {
  return {
    onOpen: id => {
      MY_PID = NET.role === 'host' ? 'host' : id;
      if (NET.role === 'host') {
        NET.players = [{ pid: 'host', name: PROFILE.name || 'Хост', fid: PROFILE.fighter, loadout: myLoadout(PROFILE.fighter), ready: true, host: true }];
        NET.status = 'Лобби открыто. Отправьте друзьям код или ссылку.' + (useLocalNet() ? '' : ` Игроки подключатся через то, что у них работает: ${channelsWanted().map(k => CH_NAMES[k]).join(', ')}.`) + netModeNote();
        hostBroadcastLobby();
      } else {
        NET.status = 'Подключено. Выберите бойца и нажмите «Готов».';
        netSend({ t: 'hello', name: PROFILE.name || 'Боец', fid: PROFILE.fighter, loadout: myLoadout(PROFILE.fighter) });
      }
      refreshLobbyUI();
    },
    onJoin: pid => { if (NET.role === 'host') NET.status = 'Подключается игрок…'; refreshLobbyUI(); },
    onLeave: pid => hostPlayerLeft(pid),
    onData: (pid, msg) => (NET.role === 'host' ? hostOnData(pid, msg) : clientOnData(msg)),
    onError: text => {
      if (NET.role === 'client' && G && !G.demo) { leaveNet(); quitToMenu(text); return; }
      if (NET.role === 'client' || (NET.role === 'host' && NET.players.length <= 1)) leaveNet();   // снова показать форму входа
      NET.status = text; refreshLobbyUI();
    },
  };
}

// Trystero: комната на публичных реле; хост сообщает о себе каждому новому участнику
function makeTrysteroTransport(kind, isHost, code, cb) {
  const lib = kind === 'nostr' ? window.TrysteroNostr : window.TrysteroMqtt;
  const cfg = { appId: 'tgt-airsoft-game' };
  if (NET_PARAMS.get('turn') !== '0') cfg.turnConfig = TURN;
  const custom = NET_PARAMS.get(kind + 'Url');           // для отладки: свой брокер / реле
  if (custom) cfg.relayConfig = { urls: [custom] };
  let room, hostPeer = null, closed = false;
  const dummy = { send() {}, broadcast() {}, close() {} };
  try { room = lib.joinRoom(cfg, 'lobby-' + code); } catch (e) { setTimeout(() => cb.onError('nonet'), 0); return dummy; }
  const act = room.makeAction('m');
  const quiet = p => { if (p && p.catch) p.catch(() => {}); };
  if (room.onError) room.onError(() => {});
  if (isHost) {
    room.onPeerJoin(({ peerId }) => quiet(act.send({ __host: 1 }, { target: peerId })));
    room.onPeerLeave(({ peerId }) => cb.onLeave(peerId));
    act.onMessage((d, ctx) => { if (d && !d.__host) cb.onData(ctx.peerId, d); });
    Promise.resolve(room.ready).then(() => { if (!closed) cb.onOpen('host'); }, () => { if (!closed) cb.onError('nonet'); });
  } else {
    act.onMessage((d, ctx) => {
      if (d && d.__host) { if (!hostPeer) { hostPeer = ctx.peerId; cb.onOpen(ctx.peerId); } return; }
      if (ctx.peerId === hostPeer) cb.onData('host', d);
    });
    room.onPeerLeave(({ peerId }) => { if (peerId === hostPeer && !closed) cb.onError('Соединение с хостом потеряно'); });
  }
  return {
    send(pid, data) { const t = isHost ? pid : hostPeer; if (t) quiet(act.send(data, { target: t })); },
    broadcast(data) { quiet(act.send(data)); },
    close() { closed = true; try { quiet(room.leave()); } catch (e) { /* уже */ } },
  };
}
function makeChannel(kind, isHost, code, cb) {
  return kind === 'peerjs' ? makePeerTransport(isHost, code, cb) : makeTrysteroTransport(kind, isHost, code, cb);
}
const NO_NET_HINT = 'Проверьте интернет; если не помогает — другая сеть (Wi-Fi вместо мобильного) или VPN.';

// хост: лобби открыто сразу на всех каналах
function makeMultiHost(code, cb) {
  const kinds = channelsWanted(), subs = {}, state = {}, route = new Map();
  const pre = { peerjs: 'p:', nostr: 'n:', mqtt: 'q:' };
  let opened = false, done = false;
  const update = () => { NET.channels = kinds.filter(k => state[k] === 'ok').map(k => CH_NAMES[k]); if (typeof refreshLobbyUI === 'function') refreshLobbyUI(); };
  const check = () => {
    if (opened || done) return;
    if (kinds.every(k => state[k] === 'fail')) { done = true; cb.onError('Не удалось открыть лобби: нет связи ни с одним сервером (' + kinds.map(k => CH_NAMES[k]).join(', ') + '). ' + NO_NET_HINT); }
  };
  for (const k of kinds) {
    subs[k] = makeChannel(k, true, code, {
      onOpen: () => { state[k] = 'ok'; if (!opened) { opened = true; cb.onOpen('host'); } update(); },
      onJoin: pid => { route.set(pre[k] + pid, k); cb.onJoin(pre[k] + pid); },
      onLeave: pid => { route.delete(pre[k] + pid); cb.onLeave(pre[k] + pid); },
      onData: (pid, d) => { route.set(pre[k] + pid, k); cb.onData(pre[k] + pid, d); },
      onError: () => { if (state[k] !== 'ok') { state[k] = 'fail'; check(); } },
    });
  }
  setTimeout(() => { for (const k of kinds) if (!state[k]) state[k] = 'fail'; check(); }, 15000);
  return {
    send(pid, data) { const k = route.get(pid); if (k) subs[k].send(pid.slice(pre[k].length), data); },
    broadcast(data) { for (const pid of route.keys()) this.send(pid, data); },
    close() { for (const k in subs) subs[k].close(); },
  };
}
// игрок: пробует все каналы сразу, остаётся на первом, через который ответил хост
function makeMultiClient(code, cb) {
  const kinds = channelsWanted(), subs = {}, failed = {};
  let winner = null, done = false;
  const giveUp = () => {
    if (winner || done) return;
    done = true;
    for (const k in subs) subs[k].close();
    const notFound = Object.values(failed).includes('notfound');
    const allNoNet = kinds.every(k => failed[k] === 'nonet');
    cb.onError(allNoNet ? `Нет связи с серверами знакомства (${kinds.map(k => CH_NAMES[k]).join(', ')}). ${NO_NET_HINT}`
      : notFound ? `Игра с кодом ${code} не найдена. Проверьте код и что хост ещё в лобби. Если всё верно — ${NO_NET_HINT}`
      : `Не удалось подключиться к игре ${code}. Хост должен быть в лобби. ${NO_NET_HINT}`);
  };
  for (const k of kinds) {
    subs[k] = makeChannel(k, false, code, {
      onOpen: id => {
        if (winner || done) return;
        winner = k;
        for (const o of kinds) if (o !== k) subs[o].close();
        NET.channels = [CH_NAMES[k]];
        cb.onOpen(id);
      },
      onJoin() {}, onLeave() {},
      onData: (pid, d) => { if (winner === k) cb.onData(pid, d); },
      onError: text => {
        if (winner === k) { cb.onError(text === 'nonet' ? 'Связь с хостом потеряна' : text); return; }
        if (winner) return;
        failed[k] = text;
        if (kinds.every(x => failed[x] === 'nonet')) giveUp();   // каналы «не найдено» ждут остальных
      },
    });
  }
  setTimeout(giveUp, 20000);
  return {
    send(pid, d) { if (winner) subs[winner].send(pid, d); },
    broadcast() {},
    close() { done = true; for (const k in subs) subs[k].close(); },
  };
}

function hostCoop() {
  leaveNet();
  NET.role = 'host'; NET.code = makeCode(); NET.status = 'Создаём лобби…';
  NET.transport = useLocalNet() ? makeLocalTransport(true, NET.code, netCallbacks()) : makeMultiHost(NET.code, netCallbacks());
  refreshLobbyUI();
}
function joinCoop(code) {
  leaveNet();
  NET.role = 'client'; NET.code = code.trim().toUpperCase();
  NET.status = 'Подключаемся к ' + NET.code + '… (пробуем ' + (useLocalNet() ? 'вкладки' : channelsWanted().map(k => CH_NAMES[k]).join(', ')) + ', до 20 с)';
  NET.transport = useLocalNet() ? makeLocalTransport(false, NET.code, netCallbacks()) : makeMultiClient(NET.code, netCallbacks());
  refreshLobbyUI();
}
function leaveNet() {
  if (NET.transport) NET.transport.close();
  NET.transport = null; NET.role = 'solo'; NET.players = []; NET.status = ''; NET.channels = null; MY_PID = 'local';
}
function netSend(msg) { if (NET.transport) NET.transport.send('host', msg); }
// подсказка о способе связи для статуса лобби
function netModeNote() {
  if (NET_PARAMS.get('net') === 'local') return ' (тестовый режим: только вкладки этого браузера)';
  if (!channelsWanted().length) return ' (сетевые библиотеки не загрузились — работает только между вкладками этого браузера)';
  if (location.protocol === 'file:') return ' Игра открыта из файла: ссылка у друзей не откроется, пусть они откроют свою копию игры и введут код.';
  return '';
}
function inviteLink() {
  const keep = ['net', 'nostrUrl', 'mqttUrl', 'turn'].filter(k => NET_PARAMS.get(k)).map(k => `&${k}=${encodeURIComponent(NET_PARAMS.get(k))}`).join('');
  return location.origin + location.pathname + '?join=' + NET.code + keep;
}

// ---------------------------------------------------------------------
//  Хост: лобби
// ---------------------------------------------------------------------
function lobbyErrors() { return validateRoster(NET.players.map(p => ({ fid: p.fid, loadout: p.loadout, name: p.name, team: p.team || 0 })), SETTINGS); }
function hostBroadcastLobby() {
  if (NET.role !== 'host') return;
  NET.transport.broadcast({ t: 'lobby', players: NET.players, cfg: SETTINGS, errors: lobbyErrors() });
  refreshLobbyUI();
}
function hostSetMyPick(fid, loadout) {
  const me = NET.players.find(p => p.pid === 'host');
  if (me) { me.fid = fid; me.loadout = loadout; me.name = PROFILE.name || 'Хост'; hostBroadcastLobby(); }
}
// хост решает конфликты: кто пришёл позже, тот меняет занятого бойца и оружие сверх лимита
function resolvePick(p) {
  // конфликтуют только игроки одной команды (в PvP у каждой команды свои лимиты)
  const others = NET.players.filter(x => x !== p && (!SETTINGS.versus || (x.team || 0) === (p.team || 0)));
  if (others.some(x => x.fid === p.fid)) {
    const free = FIGHTER_ORDER.find(f => !others.some(x => x.fid === f));
    if (free) { p.fid = free; p.loadout = sanitizeLoadout(defaultLoadout(free), SETTINGS.budget); }
  }
  const used = cls => others.filter(x => WEAPONS[x.loadout.weapon].cls === cls).length;
  if (used(WEAPONS[p.loadout.weapon].cls) >= classLimit(SETTINGS.limits, WEAPONS[p.loadout.weapon].cls)) {
    const w = WEAPON_ORDER.find(id => used(WEAPONS[id].cls) < classLimit(SETTINGS.limits, WEAPONS[id].cls)) || 'm4';
    p.loadout = sanitizeLoadout(Object.assign({}, p.loadout, { weapon: w }), SETTINGS.budget);
  }
  if ((p.loadout.gear || []).includes('shield') && others.filter(x => (x.loadout.gear || []).includes('shield')).length >= classLimit(SETTINGS.limits, 'shield'))
    p.loadout = sanitizeLoadout(Object.assign({}, p.loadout, { gear: p.loadout.gear.filter(g => g !== 'shield') }), SETTINGS.budget);
}
function hostOnData(pid, m) {
  let p = NET.players.find(x => x.pid === pid);
  if (m.t === 'hello') {
    if (G && !G.demo && !G.over) { NET.transport.send(pid, { t: 'kick', reason: 'Матч уже идёт, дождитесь конца раунда' }); return; }
    if (NET.players.length >= 9) { NET.transport.send(pid, { t: 'kick', reason: 'Лобби заполнено' }); return; }
    // в PvP новичок идёт в команду, где меньше людей
    const t1 = NET.players.filter(x => x.team === 1).length, t0 = NET.players.length - t1;
    p = { pid, name: String(m.name || 'Боец').slice(0, 16), fid: FIGHTERS[m.fid] && m.fid !== 'vip' ? m.fid : 'koyot', loadout: sanitizeLoadout(m.loadout, SETTINGS.budget), ready: false, host: false, team: SETTINGS.versus && t1 < t0 ? 1 : 0 };
    NET.players.push(p);
    resolvePick(p);
    NET.transport.send(pid, { t: 'welcome', pid });
    NET.status = `${p.name} в лобби`;
    playSound('ui');
    hostBroadcastLobby();
    return;
  }
  if (!p) return;
  if (m.t === 'pick') {
    if (FIGHTERS[m.fid]) p.fid = m.fid;
    p.loadout = sanitizeLoadout(m.loadout, SETTINGS.budget);
    p.name = String(m.name || p.name).slice(0, 16);
    resolvePick(p);
    hostBroadcastLobby();
  } else if (m.t === 'team') {
    p.team = m.v ? 1 : 0; p.ready = false; resolvePick(p); hostBroadcastLobby();
  } else if (m.t === 'ready') {
    p.ready = !!m.v; hostBroadcastLobby();
  } else if (m.t === 'in' && G && !G.demo) {
    const u = G.units.find(x => x.pid === pid);
    if (!u) return;
    const i = m.i;
    // одиночные нажатия копим до следующего кадра, чтобы не потерять
    u.input.mx = clamp(+i.mx || 0, -1, 1); u.input.my = clamp(+i.my || 0, -1, 1);
    u.input.ax = +i.ax || u.x; u.input.ay = +i.ay || u.y; u.input.fire = !!i.fire;
    for (const k of ['reload', 'ability', 'giveUp', 'swap', 'nadeFlash', 'nadeSmoke', 'light']) u.input[k] = u.input[k] || !!i[k];
    u.input.use = !!i.use;
  }
}
function hostPlayerLeft(pid) {
  const p = NET.players.find(x => x.pid === pid);
  NET.players = NET.players.filter(x => x.pid !== pid);
  if (G && !G.demo) {
    const u = G.units.find(x => x.pid === pid);
    if (u) { u.pid = null; u.ctrl = 'ai'; addFeed(`${u.name} отключился — дальше играет ИИ`, '#aaa'); }
  }
  NET.status = p ? `${p.name} вышел` : NET.status;
  hostBroadcastLobby();
}
function hostStartMatch() {
  const errors = lobbyErrors();
  if (errors.length) { NET.status = 'Не получится начать: ' + errors.join('; '); refreshLobbyUI(); return false; }
  if (NET.players.some(p => !p.ready)) { NET.status = 'Не все игроки нажали «Готов»'; refreshLobbyUI(); return false; }
  const humans = NET.players.map(p => ({ pid: p.pid, fid: p.fid, loadout: p.loadout, name: p.name, team: p.team || 0 }));
  newGame(humans, SETTINGS);
  NET.transport.broadcast({ t: 'start', cfg: G.cfg, roster: G.roster });
  for (const p of NET.players) p.ready = p.host;
  return true;
}

// снимок мира: компактные массивы чисел
const STATES = ['alive', 'down', 'out'];
const r1 = v => Math.round(v * 10) / 10;
const r2 = v => Math.round(v * 100) / 100;
function makeSnapshot() {
  return {
    t: 'snap', s: ++NET.seq,
    u: G.units.map(u => [u.id, r1(u.x), r1(u.y), r2(u.angle), Math.round(u.vx), Math.round(u.vy), STATES.indexOf(u.state),
      r1(u.downT), u.outT === Infinity ? -1 : r1(u.outT), r2(u.reviveP), u.ammo, r2(u.reloadT), r1(u.abilityCD), r1(u.buffT), r2(u.dashT),
      r1(u.camoT), r1(u.leadT), r2(u.suppressT), r2(u.revealT), r2(u.flashT), u.hits, u.outs, u.revives, r1(u.stillT), u.ctrl === 'human' ? 1 : 0,
      u.slot, u.light ? 1 : 0, r2(u.blindT), u.reserve === Infinity ? -1 : u.reserve, u.nades.flash, u.nades.smoke, r2(u.useP)]),
    b: G.bullets.map(b => [Math.round(b.x), Math.round(b.y), Math.round(b.vx), Math.round(b.vy), b.team]),
    sm: G.smokes.map(s => [s.id, Math.round(s.x), Math.round(s.y), r1(s.t), s.life]),
    ob: G.obj && G.obj.kind !== 'range' ? G.obj : null,
    gr: G.grenades.map(g => [['bb', 'smoke', 'flash'].indexOf(g.kind), Math.round(g.sx), Math.round(g.sy), Math.round(g.tx), Math.round(g.ty), r2(g.t), g.life]),
    dc: G.decoys.map(d => [Math.round(d.x), Math.round(d.y), d.team, r1(d.t), d.hp, r2(d.angle)]),
    f: G.flags.map(f => [r1(f.prog), f.owner]),
    sc: G.score, tm: G.time === Infinity ? -1 : r1(G.time), rv: [r1(G.reveal[0]), r1(G.reveal[1])],
    ev: G.events.splice(0),
  };
}
function hostNetTick(dt) {
  NET.sendT -= dt;
  if (NET.sendT > 0) return;
  NET.sendT = SNAP_RATE;
  NET.transport.broadcast(makeSnapshot());
}

// ---------------------------------------------------------------------
//  Клиент
// ---------------------------------------------------------------------
function clientOnData(m) {
  if (m.t === 'welcome') { MY_PID = m.pid; return; }
  if (m.t === 'kick') { NET.status = m.reason; leaveNet(); refreshLobbyUI(); return; }
  if (m.t === 'lobby') {
    NET.players = m.players; NET.lobbyErrors = m.errors;
    Object.assign(SETTINGS, m.cfg);
    // слово хоста главнее: принимаем бойца и снаряжение, которые он за нами закрепил
    const me = m.players.find(p => p.pid === MY_PID);
    if (me) { UI.fid = me.fid; UI.loadout = me.loadout; }
    refreshLobbyUI(true);
    return;
  }
  if (m.t === 'start') {
    createGame(m.roster, m.cfg, false);
    G.host = false;
    startMatchUI();
    return;
  }
  if (m.t === 'snap' && G && !G.demo && !G.host) applySnapshot(m);
}

function applySnapshot(m) {
  if (m.s <= (G.lastSeq || 0)) return;
  G.lastSeq = m.s;
  NET.lastSnapAt = performance.now();
  for (const a of m.u) {
    const u = G.units.find(x => x.id === a[0]);
    if (!u) continue;
    u.tx = a[1]; u.ty = a[2];
    if (u.x === undefined || Math.hypot(u.tx - u.x, u.ty - u.y) > 160) { u.x = u.tx; u.y = u.ty; }
    if (!u.isPlayer) u.ta = a[3];
    u.vx = a[4]; u.vy = a[5];
    const st = STATES[a[6]];
    if (st !== u.state) { u.state = st; if (st === 'alive' && u.isPlayer) { u.x = u.tx; u.y = u.ty; } }
    u.downT = a[7]; u.outT = a[8] < 0 ? Infinity : a[8]; u.reviveP = a[9]; u.ammo = a[10]; u.reloadT = a[11]; u.abilityCD = a[12];
    u.buffT = a[13]; u.dashT = a[14]; u.camoT = a[15]; u.leadT = a[16]; u.suppressT = a[17]; u.revealT = a[18]; u.flashT = a[19];
    u.hits = a[20]; u.outs = a[21]; u.revives = a[22]; u.stillT = a[23];
    u.ctrl = a[24] ? 'human' : 'ai';
    if (a[25] !== u.slot && u.st1) { u.slot = a[25]; u.st = u.slot ? u.st1 : u.st0; }
    if (!u.isPlayer || F(u).nvg) u.light = !!a[26];
    u.blindT = a[27]; u.reserve = a[28] < 0 ? Infinity : a[28]; u.nades = { flash: a[29], smoke: a[30] }; u.useP = a[31];
  }
  G.bullets = m.b.map(b => ({ x: b[0], y: b[1], vx: b[2], vy: b[3], team: b[4] }));
  const old = new Map(G.smokes.map(s => [s.id, s]));
  G.smokes = m.sm.map(s => {
    const prev = old.get(s[0]);
    const o = prev || { id: s[0], puffs: Array.from({ length: 16 }, () => ({ a: rand(0, 6.28), d: rand(0, 1), s: rand(0.5, 1), sp: rand(-0.4, 0.4) })) };
    o.x = s[1]; o.y = s[2]; o.t = s[3]; o.life = s[4];
    o.r = Math.min(115, o.t * 160) * (o.t > o.life - 1 ? Math.max(0, o.life - o.t) : 1);
    return o;
  });
  G.grenades = m.gr.map(g => {
    const k = Math.min(1, g[5] / g[6]);
    return { kind: ['bb', 'smoke', 'flash'][g[0]] || 'bb', sx: g[1], sy: g[2], tx: g[3], ty: g[4], t: g[5], life: g[6], x: g[1] + (g[3] - g[1]) * k, y: g[2] + (g[4] - g[2]) * k };
  });
  G.decoys = m.dc.map(d => ({ x: d[0], y: d[1], team: d[2], t: d[3], hp: d[4], angle: d[5], isDecoy: true, state: 'alive', vx: 0, vy: 0 }));
  m.f.forEach((f, i) => { if (G.flags[i]) { G.flags[i].prog = f[0]; G.flags[i].owner = f[1]; } });
  G.score = m.sc; G.time = m.tm < 0 ? Infinity : m.tm; G.reveal = m.rv;
  G.obj = m.ob || null;
  for (const e of m.ev) onGameEvent(e);
}

// кадр клиента: свой боец двигается сразу (предсказание), остальные — плавно к данным хоста
function clientFrame(dt) {
  const P = G.player, inp = readLocalInput();
  NET.inputT -= dt;
  const ONE = ['reload', 'ability', 'giveUp', 'swap', 'nadeFlash', 'nadeSmoke', 'light'];
  NET.pend = NET.pend || {};
  for (const k of ONE) NET.pend[k] = NET.pend[k] || inp[k];
  if (inp.light && !F(P).nvg) P.light = !P.light;   // фонарь щёлкает сразу, не дожидаясь хоста
  if (NET.inputT <= 0) {
    NET.inputT = INPUT_RATE;
    netSend({ t: 'in', i: Object.assign({}, inp, NET.pend) });
    NET.pend = {};
  }
  for (const u of G.units) {
    if (u.tx === undefined) continue;
    if (u === P && P.state === 'alive') {
      P.angle = Math.atan2(inp.ay - P.y, inp.ax - P.x);
      const keepV = [P.vx, P.vy];
      moveUnit(P, inp.mx, inp.my, dt);   // локальное предсказание движения
      P.x += (P.tx - P.x) * Math.min(1, dt * 4); P.y += (P.ty - P.y) * Math.min(1, dt * 4);
      if (!inp.mx && !inp.my) { P.vx = keepV[0] * 0.8; P.vy = keepV[1] * 0.8; }
      continue;
    }
    u.x += (u.tx - u.x) * Math.min(1, dt * 14);
    u.y += (u.ty - u.y) * Math.min(1, dt * 14);
    if (u.ta !== undefined) u.angle += angDiff(u.angle, u.ta) * Math.min(1, dt * 14);
    u.walk += Math.hypot(u.vx, u.vy) * dt * 0.08;
  }
  for (const b of G.bullets) { b.x += b.vx * dt; b.y += b.vy * dt; }
  updateVisibility();
  if (!G.over && performance.now() - NET.lastSnapAt > 6000 && NET.lastSnapAt) { NET.status = 'Хост не отвечает'; leaveNet(); quitToMenu('Связь с хостом потеряна'); }
}
