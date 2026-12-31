'use strict';
const express = require('express');
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { WebSocketServer, WebSocket } = require('ws');
const QRCode = require('qrcode');
const { GameEngine, validatePack } = require('./electron/engine.cjs');

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
function isLocal(req) {
  const remote = req.socket.remoteAddress || '';
  const host = String(req.headers.host || '').split(':')[0].replace(/^\[|\]$/g, '');
  return LOOPBACK.has(remote) && ['localhost', '127.0.0.1', '::1'].includes(host);
}
function lanIP() {
  const all = Object.values(os.networkInterfaces()).flat().filter(x => x && x.family === 'IPv4' && !x.internal);
  return (all.find(x => x.address.startsWith('192.168.')) || all.find(x => x.address.startsWith('10.')) || all[0])?.address || 'localhost';
}
function safeId(s) { return /^[a-z0-9][a-z0-9_-]{1,48}$/i.test(s || ''); }
function createServer({ dataDir = path.join(__dirname, 'data'), port = 3210 } = {}) {
  const packsDir = path.join(dataDir, 'packs');
  const mediaDir = path.join(dataDir, 'media');
  fs.mkdirSync(packsDir, { recursive: true }); fs.mkdirSync(mediaDir, { recursive: true });
  const bundledPath = path.join(__dirname, 'packs', 'family-evening.json');
  const packsPath = path.join(__dirname, 'packs');
  for (const file of fs.readdirSync(packsPath).filter(x => x.endsWith('.json') && x !== 'blank-template.json')) {
    const dest = path.join(packsDir, file);
    if (!fs.existsSync(dest)) fs.copyFileSync(path.join(packsPath, file), dest);
  }
  const starterCopy = path.join(packsDir, 'family-evening.json');
  if (!fs.existsSync(starterCopy) && fs.existsSync(bundledPath)) fs.copyFileSync(bundledPath, starterCopy);
  // Upgrade only the untouched v6.0.1 bundled starter pack. A user-edited starter pack
  // has a different hash and is deliberately preserved, as are all custom packs.
  if (fs.existsSync(starterCopy) && fs.existsSync(bundledPath)) {
    const previousBundledHash = 'a3f237ae86f394c510116d1e6deffb1b7f60d0b1f8698e3b102dfb64e101a0d1';
    const existingHash = crypto.createHash('sha256').update(fs.readFileSync(starterCopy)).digest('hex');
    if (existingHash === previousBundledHash) fs.copyFileSync(bundledPath, starterCopy);
  }
  let activePackId = 'family-evening';
  const loadPack = id => JSON.parse(fs.readFileSync(path.join(packsDir, `${id}.json`), 'utf8'));
  let pack = loadPack(activePackId);
  const seedMedia = path.join(__dirname, 'public', 'media');
  if (fs.existsSync(seedMedia)) for (const f of fs.readdirSync(seedMedia)) { const dest = path.join(mediaDir, f); if (!fs.existsSync(dest)) fs.copyFileSync(path.join(seedMedia, f), dest); }
  const stateFile = path.join(dataDir, 'session.json');
  const engine = new GameEngine(pack);
  try {
    const saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    if (saved.packId && fs.existsSync(path.join(packsDir, `${saved.packId}.json`))) {
      activePackId = saved.packId; pack = loadPack(activePackId); engine.pack = structuredClone(pack); engine.state = saved.state;
      engine.state.history ||= []; engine.state.revokedPlayerIds ||= []; engine.state.timer = null;
      const savedPhase = engine.state.phase;
      const savedQuestion = engine.state.question;
      if (['buzzing', 'answering'].includes(savedPhase) && savedQuestion) {
        // If the app closed during a buzzer/answer window, reopen that question safely.
        // Prior wrong answers stay excluded when the buzz window is reopened.
        engine.state.phase = 'questionRead';
        savedQuestion.locked = false;
        savedQuestion.responderId = savedQuestion.kind === 'sponsor'
          ? savedQuestion.ownerId
          : (['cat', 'auction'].includes(savedQuestion.kind) ? (savedQuestion.assignedId || null) : null);
      } else if (['tieBreakBuzzing', 'tieBreakAnswering'].includes(savedPhase) && savedQuestion) {
        engine.state.phase = 'tieBreakRead';
        savedQuestion.locked = false;
        savedQuestion.responderId = null;
      }
      if (savedPhase === 'finalAnswer') {
        // Restore the final answer window rather than leaving phones waiting forever.
        engine.startTimer(engine.state.settings.finalSeconds, () => engine.finishFinalAnswers());
      }
    }
  } catch {}
  const app = express(); const server = http.createServer(app); const wss = new WebSocketServer({ server, maxPayload: 2 * 1024 * 1024 });
  const clients = new Map(); let lastSound = null; let saveTimer;
  const localOnly = (req, res, next) => isLocal(req) ? next() : res.status(403).send('Эта панель доступна только на MacBook.');
  function persistNow() {
    const safe = structuredClone(engine.state); safe.timer = null;
    const tmp = `${stateFile}.tmp`;
    try { fs.writeFileSync(tmp, JSON.stringify({ packId: activePackId, state: safe })); fs.renameSync(tmp, stateFile); } catch (e) { console.error('Save failed:', e.message); }
  }
  function persist() { clearTimeout(saveTimer); saveTimer = setTimeout(persistNow, 120); }
  function send(ws, data) { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data)); }
  function broadcast() {
    persist();
    // A participant removed in the lobby is detached from every open phone session.
    // Keep the socket alive so that person (or the next user of the phone) can register again.
    const activePlayerIds = new Set(engine.state.players.map(player => player.id));
    for (const [ws, actor] of clients) {
      if (actor.role === 'player' && !activePlayerIds.has(actor.id)) {
        send(ws, { type: 'removed', message: 'Ведущий освободил ваше место. Подключитесь заново.' });
        clients.delete(ws);
      }
    }
    for (const [ws, actor] of clients) {
      let view;
      if (actor.role === 'operator') view = engine.operatorView();
      else if (actor.role === 'stage') view = engine.publicView();
      else view = engine.playerView(actor.id);
      send(ws, { type: 'state', state: { ...view, connectedPlayers: [...clients.values()].filter(x => x.role === 'player').map(x => x.id), online: true } });
    }
  }
  engine.onChange = () => broadcast();
  engine.onEvent = event => {
    if (!event) return;
    for (const [ws, actor] of clients) if (actor.role === 'stage' || actor.role === 'operator') send(ws, { type: 'event', event });
  };
  app.use(express.json({ limit: '45mb' }));
  app.use('/media', express.static(mediaDir));
  app.get('/', (req, res) => res.redirect(isLocal(req) ? '/operator.html' : '/player.html'));
  app.get('/operator.html', localOnly, (req, res) => res.sendFile(path.join(__dirname, 'public/operator.html')));
  app.get('/editor.html', localOnly, (req, res) => res.sendFile(path.join(__dirname, 'public/editor.html')));
  app.get('/api/lobby', localOnly, async (req, res) => {
    const base = `http://${lanIP()}:${server.address()?.port || port}`;
    const playerUrl = `${base}/player.html`;
    res.json({ ip: lanIP(), port: server.address()?.port || port, playerUrl,
      qr: await QRCode.toDataURL(playerUrl, { width: 360, margin: 1 }),
      packs: fs.readdirSync(packsDir).filter(x => x.endsWith('.json')).sort((a, b) => {
        const order = ['family-evening.json', 'world-journey.json', 'culture-premiere.json'];
        const ai = order.indexOf(a), bi = order.indexOf(b);
        return (ai < 0 ? order.length : ai) - (bi < 0 ? order.length : bi) || a.localeCompare(b, 'ru');
      }).map(file => { const p = JSON.parse(fs.readFileSync(path.join(packsDir,file),'utf8')); return { id:file.slice(0,-5), title:p.title, draft: validatePack(p).length>0 }; }),
      activePackId });
  });
  app.get('/api/packs/:id', localOnly, (req,res) => { if (!safeId(req.params.id)) return res.status(400).end(); try { res.json(loadPack(req.params.id)); } catch { res.status(404).send('Набор не найден'); } });
  app.put('/api/packs/:id', localOnly, (req,res) => {
    const id = req.params.id; if (!safeId(id)) return res.status(400).send('Некорректное имя набора.');
    const errors = validatePack(req.body); if (errors.length && req.query.draft !== '1') return res.status(422).json({ errors });
    fs.writeFileSync(path.join(packsDir, `${id}.json`), JSON.stringify(req.body, null, 2));
    if (id === activePackId && engine.state.phase === 'lobby') { pack = req.body; engine.pack = structuredClone(pack); engine.state.packTitle = pack.title; engine.touch({type:'pack_edited'}); }
    res.json({ ok: true, title: req.body.title, errors, draft: errors.length>0 });
  });
  app.post('/api/active-pack/:id', localOnly, (req,res) => {
    const id = req.params.id; if (!safeId(id)) return res.status(400).end();
    try { pack = loadPack(id); const errors = validatePack(pack); if (errors.length) return res.status(422).json({ errors });
      if (engine.state.phase !== 'lobby') return res.status(409).send('Сначала завершите текущую партию.');
      activePackId = id; engine.pack = structuredClone(pack); engine.state.packTitle = pack.title; engine.touch({type:'pack_changed'}); res.json({ok:true});
    } catch { res.status(404).send('Набор не найден'); }
  });
  app.post('/api/import', localOnly, (req,res) => {
    const p = req.body; const errors = validatePack(p);
    const id = `custom-${Date.now()}`; fs.writeFileSync(path.join(packsDir, `${id}.json`), JSON.stringify(p,null,2)); res.json({id,title:p.title,errors,draft:errors.length>0});
  });
  app.delete('/api/packs/:id', localOnly, (req,res) => {
    const id=req.params.id; if(!safeId(id)) return res.status(400).end();
    if(id===activePackId) return res.status(409).send('Сначала выберите другой набор в лобби.');
    try { fs.unlinkSync(path.join(packsDir,`${id}.json`)); res.json({ok:true}); } catch { res.status(404).send('Набор не найден.'); }
  });
  app.post('/api/media', localOnly, (req,res) => {
    const { name, data, mime } = req.body || {};
    if (!/^data:(image\/(png|jpeg|webp|gif)|audio\/(mpeg|wav|mp4|ogg)|video\/(mp4|webm));base64,/.test(data || '')) return res.status(415).send('Поддерживаются изображения PNG/JPG/WebP/GIF, звук MP3/WAV/OGG и видео MP4/WebM.');
    const ext = ({'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif','audio/mpeg':'mp3','audio/wav':'wav','audio/mp4':'m4a','audio/ogg':'ogg','video/mp4':'mp4','video/webm':'webm'})[mime];
    const buf = Buffer.from(data.split(',')[1], 'base64'); if (buf.length > 30 * 1024 * 1024) return res.status(413).send('Файл больше 30 МБ.');
    const file = `${crypto.createHash('sha1').update(buf).digest('hex').slice(0,20)}.${ext}`; fs.writeFileSync(path.join(mediaDir,file),buf); res.json({url:`/media/${file}`});
  });
  app.use(express.static(path.join(__dirname, 'public')));
  wss.on('connection', (ws, req) => {
    ws.on('message', raw => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'hello') {
          if (msg.role === 'operator') {
            if (!isLocal(req)) throw new Error('Панель судьи доступна только на этом Mac.');
            clients.set(ws, {role:'operator'}); send(ws,{type:'connected',role:'operator'});
          } else if (msg.role === 'stage') {
            clients.set(ws, {role:'stage'}); send(ws,{type:'connected',role:'stage'});
          } else if (msg.role === 'player') {
            const token = String(msg.token || '') || crypto.randomUUID();
            if ((engine.state.revokedPlayerIds || []).includes(token)) {
              send(ws, { type: 'removed', message: 'Это подключение было удалено ведущим. Введите имя, чтобы занять свободное место.' });
              return;
            }
            let player = engine.state.players.find(p => p.id === token);
            if (!player) player = engine.joinPlayer({id:token,name:msg.name,avatar:msg.avatar});
            clients.set(ws,{role:'player',id:player.id}); send(ws,{type:'welcome',token:player.id,name:player.name});
          } else throw new Error('Неизвестная роль устройства.');
          broadcast(); return;
        }
        const actor = clients.get(ws); if (!actor) throw new Error('Сначала подключитесь к игре.');
        if (actor.role === 'stage') throw new Error('Экран игры не принимает команды.');
        if (actor.role === 'player' && ['start','mode','settings','continue','nextRound','newGame','undo','adjustScore','judge','judgeFinal'].includes(msg.action?.type)) throw new Error('Это действие доступно только ведущему.');
        engine.dispatch(actor, msg.action || {});
      } catch (error) { send(ws,{type:'error',message:error.message || 'Ошибка действия.'}); }
    });
    ws.on('close',()=>{clients.delete(ws);broadcast();});
    ws.on('error',()=>{});
  });
  return { app, server, engine, start:()=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'0.0.0.0',()=>resolve({url:`http://localhost:${server.address().port}`,port:server.address().port,ip:lanIP()}));}), stop:()=>{clearTimeout(saveTimer);persistNow();engine.stopTimer();for(const ws of wss.clients)ws.terminate();server.close();} };
}
if (require.main === module) {
  const game = createServer();
  game.start().then(info=>{ console.log(`ПАНЕЛЬ СУДЬИ: ${info.url}/operator.html`); console.log(`ЭКРАН ТВ:     ${info.url}/stage.html`); console.log(`ТЕЛЕФОНЫ:     http://${info.ip}:${info.port}/player.html`); });
}
module.exports = { createServer };
