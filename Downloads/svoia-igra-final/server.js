const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { Engine } = require('./game/engine');
const { PackStore, problems, normalize } = require('./game/packs');
const { importSiq } = require('./game/siq');

const LOCAL = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
// «Этот компьютер»: запрос пришёл с самого Mac и не с чужой веб-страницы.
function isLocal(req) {
  const host = String(req.headers.host || '').replace(/:\d+$/, '');
  const origin = req.headers.origin;
  return LOCAL.includes(req.socket.remoteAddress)
    && ['localhost', '127.0.0.1', '[::1]'].includes(host)
    && (!origin || origin === `http://${req.headers.host}`);
}

function lanAddress() {
  const all = Object.entries(os.networkInterfaces())
    .flatMap(([name, list]) => (list || []).map((i) => ({ ...i, name })))
    .filter((i) => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.'));
  return (all.find((i) => i.name === 'en0') || all.find((i) => i.address.startsWith('192.168.')) || all[0])?.address || 'localhost';
}

function createServer({ dataDir = path.join(__dirname, 'data'), port = 3000 } = {}) {
  const mediaDir = path.join(dataDir, 'media');
  fs.mkdirSync(mediaDir, { recursive: true });
  const saveFile = path.join(dataDir, 'save.json');
  const store = new PackStore(dataDir, path.join(__dirname, 'questions.json'));
  let hostKey = crypto.randomBytes(12).toString('hex');
  let judge = null; // устройство, занявшее код
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocket.Server({ server, maxPayload: 16 * 1024 });
  const clients = new Map(); // ws -> { role, id }

  const hostConnected = () => [...clients.values()].some((c) => c.role === 'host');
  const send = (ws, msg) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(msg));

  function broadcast() {
    const online = [...clients.values()].filter((c) => c.role === 'player').map((c) => c.id);
    for (const [ws, actor] of clients) {
      send(ws, { type: 'state', state: { ...engine.view(actor, { hostConnected: hostConnected() }), online, hostOnline: hostConnected() } });
    }
    clearTimeout(broadcast.save);
    broadcast.save = setTimeout(persist, 200);
  }
  function persist() {
    try { fs.writeFileSync(saveFile, JSON.stringify(engine.state)); } catch (e) { console.error(e.message); }
  }
  const engine = new Engine({
    onChange: () => broadcast(),
    onSound: (name) => { for (const [ws, a] of clients) if (a.role === 'tv') send(ws, { type: 'sound', name }); },
  });

  function selectPack(id) {
    engine.pack = store.load(id);
    engine.state.packId = id;
  }
  // восстановление игры после закрытия приложения
  try {
    const saved = JSON.parse(fs.readFileSync(saveFile, 'utf8'));
    engine.pack = store.load(saved.packId);
    engine.state = saved;
    engine.resume();
  } catch {
    const first = store.list()[0];
    if (first) try { selectPack(first.id); } catch (e) { console.error(e.message); }
  }

  if (engine.state.phase === 'lobby') try { selectPack('tonight'); } catch { /* набор удалён */ }

  wss.on('connection', (ws, req) => {
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {});
    ws.on('close', () => { if (clients.delete(ws)) broadcast(); });
    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data);
        if (msg.type === 'hello') {
          if (msg.role === 'tv') {
            if (!isLocal(req)) throw new Error('Экран игры открывается только на Mac');
            clients.set(ws, { role: 'tv' });
          } else if (msg.role === 'host') {
            const device = String(msg.device || '').slice(0, 64);
            if (msg.key !== hostKey || !device || (judge && judge !== device)) throw new Error('Код ведущего уже занят или устарел');
            judge = device;
            clients.set(ws, { role: 'host' });
          } else {
            const token = String(msg.token || '').slice(0, 64);
            const player = engine.join(token || crypto.randomUUID(), msg.name, msg.icon);
            clients.set(ws, { role: 'player', id: player.id });
            send(ws, { type: 'welcome', token: player.id, name: player.name });
          }
          return broadcast();
        }
        const actor = clients.get(ws);
        if (!actor) return;
        if (msg.type === 'resetJudge') {
          if (actor.role !== 'tv') return;
          hostKey = crypto.randomBytes(12).toString('hex');
          judge = null;
          for (const [w, c] of clients) if (c.role === 'host') { clients.delete(w); w.close(); }
          return broadcast();
        }
        if (msg.type === 'selectPack') {
          if (actor.role !== 'tv' || engine.state.phase !== 'lobby') throw new Error('Сначала начните новую игру');
          selectPack(msg.id);
          return broadcast();
        }
        if (msg.type === 'start') {
          if (engine.state.settings.mode === 'host' && !hostConnected()) throw new Error('Сначала подключите телефон ведущего');
          selectPack(engine.state.packId); // свежие правки из редактора
          const issues = problems(engine.pack);
          if (issues.length) throw new Error(issues.slice(0, 4).join('\n'));
        }
        engine.dispatch(actor, msg);
      } catch (e) {
        send(ws, { type: 'error', message: e.message });
      }
    });
  });

  const ping = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false;
      ws.ping();
    }
  }, 5000);
  server.on('close', () => clearInterval(ping));

  // ---------- HTTP ----------
  const onlyMac = (req, res, next) => (isLocal(req) ? next() : res.status(403).send('Доступно только на Mac'));
  app.get(['/tv.html', '/editor.html'], onlyMac);
  app.get('/', (req, res) => res.redirect(isLocal(req) ? '/tv.html' : '/player.html'));
  app.use(express.static(path.join(__dirname, 'public')));
  app.use('/media', express.static(mediaDir));

  const api = express.Router();
  api.use(onlyMac);
  api.use(express.json({ limit: '2mb' }));
  api.get('/lobby', async (req, res) => {
    const url = `http://${lanAddress()}:${server.address().port}`;
    res.json({
      url, packs: store.list(),
      hostQr: judge ? null : await QRCode.toDataURL(`${url}/player.html#judge=${hostKey}`, { margin: 1, width: 300 }),
      qr: await QRCode.toDataURL(`${url}/player.html`, { margin: 1, width: 440 }),
    });
  });
  api.get('/packs', (req, res) => res.json(store.list()));
  api.get('/packs/:id', (req, res) => res.json(store.load(req.params.id)));
  api.put('/packs/:id', (req, res) => {
    const pack = store.save(req.params.id, req.body);
    if (engine.state.phase === 'lobby') {
      if (!engine.state.packId || engine.state.packId === req.params.id) selectPack(req.params.id);
      broadcast();
    }
    res.json({ pack, problems: problems(pack) });
  });
  api.delete('/packs/:id', (req, res) => {
    if (engine.state.phase !== 'lobby' && engine.state.packId === req.params.id) {
      return res.status(409).send('Этот набор сейчас в игре');
    }
    store.remove(req.params.id);
    if (engine.state.packId === req.params.id) {
      engine.state.packId = null;
      engine.pack = null;
      const next = store.list()[0];
      if (next) selectPack(next.id);
      broadcast();
    }
    res.json({ ok: true });
  });
  const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/wav': 'wav', 'audio/x-wav': 'wav' };
  api.post('/media', express.raw({ type: Object.keys(EXT), limit: '25mb' }), (req, res) => {
    const ext = EXT[req.headers['content-type']];
    if (!ext || !Buffer.isBuffer(req.body)) return res.status(415).send('Нужна картинка (png, jpg, gif, webp) или звук (mp3, m4a, wav)');
    const name = `${crypto.createHash('sha1').update(req.body).digest('hex').slice(0, 16)}.${ext}`;
    fs.writeFileSync(path.join(mediaDir, name), req.body);
    res.json({ url: `/media/${name}` });
  });
  const openPack = (id, pack) => {
    store.save(id, pack);
    if (engine.state.phase === 'lobby') { selectPack(id); broadcast(); }
  };
  api.post('/siq', express.raw({ type: () => true, limit: '200mb' }), (req, res) => {
    let result;
    if (req.body.subarray(0, 2).toString() === 'PK') result = importSiq(req.body, mediaDir);
    else {
      const raw = req.body.toString('utf8');
      let json;
      try { json = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)); } catch { throw new Error('Файл не читается: попросите ИИ прислать только JSON'); }
      const pack = normalize({ ...json, sealed: true });
      const issues = problems(pack);
      if (issues.length) throw new Error(issues.slice(0, 4).join('\n'));
      result = { pack, skipped: 0 };
    }
    const { pack, skipped } = result;
    if (!pack.rounds.length) throw new Error('В паке не нашлось подходящих вопросов');
    openPack(`siq-${Date.now()}`, pack);
    res.json({ title: pack.title, skipped });
  });
  // случайная игра из банка: сначала темы, которые ещё не играли
  api.post('/random', (req, res) => {
    const sources = ['./packs/big-game.json', './questions.json', './bank.json'].map((f) => require(f));
    const all = sources.flatMap((p) => (p.rounds ? p.rounds.flatMap((r) => r.themes) : p.themes)).filter((t) => t.questions.length === 5);
    const themesByName = [...new Map(all.map((t) => [t.name, t])).values()];
    const finals = [...new Map(sources.flatMap((p) => (Array.isArray(p.final) ? p.final : p.final.themes)).map((t) => [t.name, t])).values()];
    const record = path.join(dataDir, 'used.json');
    let used = [];
    try { used = JSON.parse(fs.readFileSync(record, 'utf8')); } catch { /* первый раз */ }
    const shuffle = (l) => l.map((x) => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    let fresh = themesByName.filter((t) => !used.includes(t.name));
    if (fresh.length < 18) { used = []; fresh = themesByName; }
    const themes = shuffle(fresh).slice(0, 18);
    fs.writeFileSync(record, JSON.stringify([...used, ...themes.map((t) => t.name)]));
    const rounds = [0, 1, 2].map((r) => {
      const special = shuffle([...Array(30).keys()]).slice(0, 3);
      return {
        title: `${'I'.repeat(r + 1)} раунд`,
        themes: themes.slice(r * 6, r * 6 + 6).map((t, ti) => ({ name: t.name, questions: t.questions.map((q, i) => {
          const k = special.indexOf(ti * 5 + i);
          return { ...q, value: (r + 1) * 100 * (i + 1), type: k < 0 ? 'normal' : k ? 'auction' : 'cat', catValue: 0, catTheme: '' };
        }) })),
      };
    });
    openPack('random', { title: 'Случайная игра', sealed: true, rounds, final: { themes: shuffle(finals).slice(0, 7) } });
    res.json({ ok: true });
  });
  app.use('/api', api);
  app.use((err, req, res, next) => res.status(400).send(err.message));

  return {
    server, engine, store, hostKey: () => hostKey,
    start: () => new Promise((resolve, reject) => {
      server.once('error', reject);
      wss.once('error', () => {}); // ws повторяет ошибку сервера
      server.listen(port, '0.0.0.0', () => resolve(`http://localhost:${server.address().port}`));
    }),
    stop: () => {
      persist();
      clearTimeout(broadcast.save);
      engine.stopTimer();
      clearInterval(ping);
      wss.clients.forEach((c) => c.terminate());
      server.close();
    },
  };
}

module.exports = { createServer };

if (require.main === module) {
  const game = createServer();
  game.start().then((url) => console.log(`Экран: ${url}/tv.html\nТелефоны: http://${lanAddress()}:3000`));
}
