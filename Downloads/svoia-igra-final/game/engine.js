// Вся игра живёт здесь. Экран, телефоны и ведущий только присылают действия
// и получают свою версию состояния (чужие ставки и ответы им не видны).
const { isCorrect } = require('./match');

const DEFAULTS = { mode: 'auto', buzzSeconds: 5, answerSeconds: 15, falseStartMs: 1000, finalSeconds: 60 };
const clamp = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);

class Engine {
  constructor({ onChange = () => {}, onSound = () => {}, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, random = Math.random } = {}) {
    Object.assign(this, { onChange, onSound, now, setT: setTimer, clearT: clearTimer, random });
    this.handle = null;
    this.history = [];
    this.lockedUntil = {};
    this.pack = null;
    this.state = this.fresh();
  }

  fresh(players = [], settings = { ...DEFAULTS }) {
    return {
      phase: 'lobby', settings, players, packId: null, roundIndex: 0, used: {}, chooser: null,
      q: null, auction: null, final: null, timer: null, missed: [],
    };
  }

  // ---------- игроки ----------
  join(id, name, icon) {
    const s = this.state;
    name = String(name || '').trim().slice(0, 16);
    let p = s.players.find((x) => x.id === id);
    if (p) return p;
    // тот же игрок с нового телефона или после очистки браузера
    p = s.players.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (p) return p;
    if (!name) throw new Error('Введите имя');
    if (s.players.length >= 6) throw new Error('Мест больше нет');
    if (!['lobby', 'board', 'roundEnd'].includes(s.phase)) throw new Error('Дождитесь конца вопроса');
    p = { id, name, score: 0, icon: /^data:image\/jpeg;base64,[\w+/=]{1,12000}$/.test(icon) ? icon : String(icon || ['🦊','🐼','🦉','🐯','🐸','🐙'][s.players.length]).slice(0, 4) };
    s.players.push(p);
    this.onChange();
    return p;
  }

  player(id) { return this.state.players.find((p) => p.id === id); }

  // ---------- таймер ----------
  stopTimer() {
    if (this.handle !== null) this.clearT(this.handle);
    this.handle = null;
    this.onExpire = null;
    this.state.timer = null;
  }
  startTimer(seconds, fn) {
    this.stopTimer();
    const ms = Math.round(seconds * 1000);
    this.state.timer = { endsAt: this.now() + ms, duration: ms };
    this.onExpire = fn;
    this.handle = this.setT(() => {
      this.handle = null;
      this.state.timer = null;
      fn();
      this.onChange();
    }, ms);
  }

  // ---------- действия ----------
  // actor: { role: 'tv' | 'host' | 'player', id }
  dispatch(actor, a) {
    const handler = this[`do_${a.type}`];
    if (typeof handler !== 'function') throw new Error('Неизвестное действие');
    const admin = actor.role === 'tv' || actor.role === 'host';
    const snapshot = ['judge', 'appeal', 'skip', 'adjust', 'pick', 'dispute', 'finalJudge', 'finalNext', 'nextRound'].includes(a.type)
      ? JSON.stringify(this.state) : null;
    const result = handler.call(this, a, actor, admin);
    if (result === false) return false;
    if (snapshot && admin) {
      this.history.push(snapshot);
      if (this.history.length > 30) this.history.shift();
    }
    this.onChange();
    return true;
  }

  need(cond, msg = 'Сейчас это действие недоступно') { if (!cond) throw new Error(msg); }
  inPhase(...p) { this.need(p.includes(this.state.phase)); }

  do_settings(a, actor, admin) {
    this.need(admin);
    this.inPhase('lobby');
    const s = this.state.settings;
    const mode = a.mode === 'host' ? 'host' : a.mode === 'auto' ? 'auto' : s.mode;
    this.state.settings = {
      mode,
      buzzSeconds: clamp(a.buzzSeconds, 3, 60, s.buzzSeconds),
      answerSeconds: clamp(a.answerSeconds, 5, 120, s.answerSeconds),
      falseStartMs: clamp(a.falseStartMs, 0, 5000, s.falseStartMs),
      finalSeconds: clamp(a.finalSeconds, 15, 300, s.finalSeconds),
    };
  }

  do_removePlayer(a, actor, admin) {
    this.need(admin);
    this.inPhase('lobby');
    this.state.players = this.state.players.filter((p) => p.id !== a.id);
  }

  do_start(a, actor, admin) {
    this.need(admin);
    this.inPhase('lobby');
    this.need(this.pack, 'Выберите набор вопросов');
    this.need(this.state.players.length >= 1, 'Сначала подключите игроков');
    const s = this.state;
    s.players.forEach((p) => { p.score = 0; });
    Object.assign(s, { spent: null, shootout: false, used: {}, missed: [], log: [], log: [], roundIndex: 0, final: null, phase: 'board' });
    s.chooser = s.players[Math.floor(this.random() * s.players.length)].id;
    this.history = [];
    this.onSound('round');
  }

  do_newGame(a, actor, admin) {
    this.need(admin);
    this.stopTimer();
    const s = this.state;
    this.state = this.fresh(s.players.map((p) => ({ ...p, score: 0 })), s.settings);
    this.state.packId = s.packId;
    this.history = [];
  }

  do_pick(a, actor, admin) {
    this.inPhase('board');
    const s = this.state;
    this.need(admin || actor.id === s.chooser, 'Сейчас выбираете не вы');
    const theme = this.pack.rounds[s.roundIndex].themes[a.t];
    const q = theme?.questions[a.i];
    this.need(q && !s.used[`${s.roundIndex}-${a.t}-${a.i}`], 'Этот вопрос уже сыгран');
    s.used[`${s.roundIndex}-${a.t}-${a.i}`] = true;
    s.q = {
      ...q, theme: q.type === 'cat' && q.catTheme ? q.catTheme : theme.name,
      price: q.type === 'cat' && q.catValue ? q.catValue : q.value,
      excluded: [], answerer: null, only: null, attempts: [],
    };
    this.lockedUntil = {};
    if (q.type === 'cat' && s.players.length > 1) {
      s.phase = 'cat';
      this.onSound('cat');
    } else if (q.type === 'auction' && s.players.length > 1) {
      this.startAuction();
      this.onSound('auction');
    } else {
      this.onSound('pick');
      this.read();
    }
  }

  do_giveCat(a, actor, admin) {
    this.inPhase('cat');
    const s = this.state;
    this.need((admin || actor.id === s.chooser) && !s.q.only);
    this.need(this.player(a.to) && a.to !== s.chooser, 'Кота нужно отдать другому игроку');
    s.q.only = a.to;
    if (s.q.catValue) return this.read();
    const values = this.pack.rounds[s.roundIndex].themes.flatMap((t) => t.questions.map((q) => q.value));
    s.q.prices = [...new Set([Math.min(...values), Math.max(...values)])];
  }
  do_catPrice(a, actor, admin) {
    this.inPhase('cat');
    const q = this.state.q;
    this.need((admin || actor.id === q.only) && q.prices?.includes(a.price));
    q.price = a.price;
    this.read();
  }

  // ---------- аукцион ----------
  startAuction() {
    const s = this.state;
    const start = s.players.findIndex((p) => p.id === s.chooser);
    const order = s.players.map((_, k) => s.players[(start + k) % s.players.length].id);
    s.phase = 'auction';
    s.auction = { order, turn: order[0], highest: 0, leader: null, passed: [] };
  }
  maxBid(id) {
    const score = this.player(id).score;
    return id === this.state.chooser ? Math.max(score, this.state.q.value) : score;
  }
  minBid() {
    const a = this.state.auction;
    return a.leader ? a.highest + 100 : this.state.q.value;
  }
  do_bid(a, actor, admin) {
    this.inPhase('auction');
    const au = this.state.auction;
    const id = au.turn;
    this.need(admin || actor.id === id, 'Сейчас торгуетесь не вы');
    if (a.pass) {
      this.need(au.leader, 'Первый игрок обязан сделать ставку');
      au.passed.push(id);
    } else {
      const max = this.maxBid(id);
      const amount = a.allIn ? max : Math.round(Number(a.amount));
      const min = a.allIn || amount === max ? au.highest + 1 : this.minBid();
      this.need(amount >= min && amount <= max, `Ставка должна быть от ${min} до ${max}`);
      this.need(!au.allIn || a.allIn || amount === max, 'Ва-банк перебивается только ва-банком');
      au.allIn = !!a.allIn || amount === max;
      this.need(a.allIn || amount === max || amount % 100 === 0, 'Ставка кратна 100');
      au.highest = amount;
      au.leader = id;
    }
    this.advanceAuction();
  }
  advanceAuction() {
    const au = this.state.auction;
    // выбывают все, кому нечем перебить
    au.order.forEach((id) => {
      if (id !== au.leader && !au.passed.includes(id) && this.maxBid(id) <= au.highest) au.passed.push(id);
    });
    const alive = au.order.filter((id) => id !== au.leader && !au.passed.includes(id));
    if (!alive.length) {
      const q = this.state.q;
      q.only = au.leader;
      q.price = au.highest;
      this.state.chooser = au.leader;
      this.state.auction = null;
      this.read();
      return;
    }
    let k = au.order.indexOf(au.turn);
    do { k = (k + 1) % au.order.length; } while (!alive.includes(au.order[k]));
    au.turn = au.order[k];
  }

  // ---------- вопрос ----------
  read() {
    const s = this.state;
    s.phase = 'reading';
    this.stopTimer();
  }
  openBuzz() {
    const s = this.state;
    s.q.answerer = null;
    if (s.q.only) return this.toAnswer(s.q.only);
    s.phase = 'buzz';
    this.onSound('open');
    this.startTimer(s.settings.buzzSeconds, () => this.reveal(null));
  }
  do_openBuzz(a, actor, admin) {
    this.need(admin);
    this.inPhase('reading');
    this.stopTimer();
    this.openBuzz();
  }
  do_buzz(a, actor) {
    const s = this.state;
    if (actor.role !== 'player' || !s.q || s.q.only || s.q.excluded.includes(actor.id)) return false;
    const t = this.now();
    if (s.phase === 'reading') { // фальстарт
      this.lockedUntil[actor.id] = t + s.settings.falseStartMs;
      this.onSound('false');
      return true;
    }
    if (s.phase !== 'buzz' || (this.lockedUntil[actor.id] || 0) > t) return false;
    this.stopTimer();
    this.onSound('buzz');
    this.toAnswer(actor.id);
    return true;
  }
  toAnswer(id) {
    const s = this.state;
    s.phase = 'answer';
    s.q.answerer = id;
    s.q.peeked = false;
    const seconds = s.settings.answerSeconds;
    // с ведущим таймер только подсказка: решение принимает человек
    this.startTimer(seconds, () => this.onSound('timeout'));
  }
  do_submit(a, actor) {
    const s = this.state;
    const text = String(a.text || '').trim().slice(0, 200);
    if (s.phase === 'finalAnswer') {
      this.need(s.final.order.includes(actor.id));
      s.final.answers[actor.id] = text;
      if (s.final.order.every((id) => id in s.final.answers)) { this.stopTimer(); this.startFinalReveal(); }
      return true;
    }
    this.inPhase('answer');
    this.need(s.settings.mode === 'auto' && actor.id === s.q.answerer && text);
    this.stopTimer();
    this.score(isCorrect(text, s.q.answer, s.q.accept), text);
    return true;
  }
  // судья не знает ответа: открыть всем и решить, перехвата после этого нет
  do_showAnswer(a, actor, admin) {
    this.need(admin);
    this.inPhase('answer');
    this.stopTimer();
    this.state.q.peeked = true;
  }
  do_dispute(a, actor, admin) {
    this.need(admin);
    this.inPhase('reveal');
    const s = this.state;
    const x = s.q.attempts.find((y) => y.id === s.q.winner);
    this.need(x);
    x.correct = false;
    this.player(x.id).score -= 2 * s.q.price;
    s.q.winner = null;
  }
  do_judge(a, actor, admin) {
    this.need(admin);
    this.inPhase('answer');
    this.stopTimer();
    this.score(!!a.correct, '');
  }
  score(correct, text) {
    const s = this.state;
    const id = s.q.answerer;
    const p = this.player(id);
    s.q.attempts.push({ id, name: p.name, text, correct });
    this.onSound(correct ? 'right' : 'wrong');
    if (correct) {
      p.score += s.q.price;
      s.chooser = id;
      return this.reveal(id);
    }
    p.score -= s.q.price;
    s.q.excluded.push(id);
    s.q.answerer = null;
    const left = s.players.filter((x) => !s.q.excluded.includes(x.id));
    if (s.q.peeked || s.q.only || !left.length) return this.reveal(null);
    s.phase = 'buzz';
    this.startTimer(s.settings.buzzSeconds, () => this.reveal(null));
  }
  reveal(winner) {
    const s = this.state;
    this.stopTimer();
    s.phase = 'reveal';
    s.q.winner = winner;
    s.q.answerer = null;
    if (!winner) {
      s.missed.push({ theme: s.q.theme, value: s.q.price, question: s.q.question, answer: s.q.answer, comment: s.q.comment });
    }
  }
  do_skip(a, actor, admin) {
    this.need(admin);
    this.inPhase('cat', 'auction', 'reading', 'buzz', 'answer');
    this.state.auction = null;
    this.reveal(null);
  }
  // апелляция: неверный (по мнению компьютера) ответ всё-таки засчитать
  do_appeal(a, actor, admin) {
    this.need(admin);
    this.inPhase('reveal');
    const s = this.state;
    const k = s.q.attempts.findIndex((x) => x.id === a.id && !x.correct);
    this.need(k >= 0 && !s.q.winner);
    const attempt = s.q.attempts[k];
    attempt.correct = true;
    this.player(a.id).score += 2 * s.q.price;
    // те, кто отвечал после него, не должны были получить вопрос
    s.q.attempts.splice(k + 1).forEach((x) => { this.player(x.id).score += s.q.price; });
    s.q.winner = a.id;
    s.chooser = a.id;
    s.missed.pop();
  }
  do_continue(a, actor, admin) {
    this.inPhase('reveal');
    this.need(admin);
    const s = this.state;
    const round = this.pack.rounds[s.roundIndex];
    const left = round.themes.some((t, ti) => t.questions.some((_, i) => !s.used[`${s.roundIndex}-${ti}-${i}`]));
    (s.log = s.log || []).push({ theme: s.q.theme, value: s.q.price, question: s.q.question, answer: s.q.answer, comment: s.q.comment, attempts: s.q.attempts });
    s.q = null;
    if (s.shootout) { s.shootout = false; s.phase = 'gameOver'; return; }
    s.phase = left ? 'board' : 'roundEnd';
  }
  // перестрелка при ничьей: вопрос из убранной темы финала, только для лидеров
  do_shootout(a, actor, admin) {
    this.need(admin);
    this.inPhase('gameOver');
    const s = this.state;
    const top = Math.max(...s.players.map((p) => p.score));
    const tied = s.players.filter((p) => p.score === top).map((p) => p.id);
    s.spent = s.spent || [s.final?.themeIndex];
    const i = this.pack.final.themes.findIndex((_, k) => !s.spent.includes(k));
    this.need(tied.length > 1 && i >= 0, 'Нет запасного вопроса или ничьей');
    s.spent.push(i);
    const t = this.pack.final.themes[i];
    s.shootout = true;
    s.final.hidden = true;
    s.q = { ...t, type: 'normal', theme: t.name, price: 100, only: null, answerer: null, attempts: [], excluded: s.players.filter((p) => !tied.includes(p.id)).map((p) => p.id) };
    this.lockedUntil = {};
    this.read();
  }
  do_nextRound(a, actor, admin) {
    this.need(admin);
    this.inPhase('board', 'roundEnd');
    const s = this.state;
    if (s.roundIndex + 1 < this.pack.rounds.length) {
      s.roundIndex += 1;
      this.onSound('round');
      s.phase = 'board';
      s.chooser = [...s.players].sort((x, y) => x.score - y.score)[0].id;
    } else {
      this.startFinal();
    }
  }
  do_adjust(a, actor, admin) {
    this.need(admin);
    const p = this.player(a.id);
    this.need(p);
    p.score += Math.round(Number(a.delta)) || 0;
  }
  do_undo(a, actor, admin) {
    this.need(admin);
    this.need(this.history.length, 'Отменять нечего');
    this.stopTimer();
    const connected = this.state.players;
    this.state = JSON.parse(this.history.pop());
    connected.forEach((p) => { if (!this.player(p.id)) this.state.players.push(p); });
    this.resume();
  }
  // после отмены или перезапуска приложения таймеры не восстанавливаются сами
  resume() {
    const s = this.state;
    s.timer = null;
    if (s.phase === 'reading') this.read();
    else if (s.phase === 'buzz') this.startTimer(s.settings.buzzSeconds, () => this.reveal(null));
    else if (s.phase === 'answer') this.toAnswer(s.q.answerer);
    else if (s.phase === 'finalAnswer') this.startFinalTimer();
  }

  // ---------- финал ----------
  startFinal() {
    const s = this.state;
    const order = [...s.players].filter((p) => p.score > 0).sort((a, b) => a.score - b.score).map((p) => p.id);
    const themes = this.pack.final.themes.map((t, i) => ({ i, name: t.name, removed: false }));
    if (!themes.length || !order.length) { s.phase = 'gameOver'; return; }
    s.final = { order, themes, turn: order[0], stakes: {}, answers: {}, results: {}, step: 0, themeIndex: null };
    s.phase = 'finalThemes';
    this.onSound('special');
    this.checkTheme();
  }
  checkTheme() {
    const f = this.state.final;
    const left = f.themes.filter((t) => !t.removed);
    if (left.length === 1) {
      f.themeIndex = left[0].i;
      this.state.phase = 'finalStakes';
    }
  }
  do_removeTheme(a, actor, admin) {
    this.inPhase('finalThemes');
    const f = this.state.final;
    this.need(admin || actor.id === f.turn, 'Сейчас убираете не вы');
    const theme = f.themes[a.i];
    this.need(theme && !theme.removed);
    theme.removed = true;
    f.turn = f.order[(f.order.indexOf(f.turn) + 1) % f.order.length];
    this.checkTheme();
  }
  do_stake(a, actor) {
    this.inPhase('finalStakes');
    const f = this.state.final;
    this.need(f.order.includes(actor.id), 'Вы не участвуете в финале');
    const max = this.player(actor.id).score;
    const amount = Math.round(Number(a.amount));
    this.need(amount >= 1 && amount <= max, `Ставка от 1 до ${max}`);
    f.stakes[actor.id] = amount;
    if (f.order.every((id) => id in f.stakes)) {
      this.state.phase = 'finalAnswer';
      this.startFinalTimer();
    }
  }
  startFinalTimer() {
    this.onSound('think');
    this.startTimer(this.state.settings.finalSeconds, () => this.startFinalReveal());
  }
  do_endFinalAnswer(a, actor, admin) {
    this.need(admin);
    this.inPhase('finalAnswer');
    this.stopTimer();
    this.startFinalReveal();
  }
  startFinalReveal() {
    const s = this.state;
    const f = s.final;
    const q = this.pack.final.themes[f.themeIndex];
    f.order.forEach((id) => { f.answers[id] = f.answers[id] || ''; });
    f.step = 0;
    f.verdict = null;
    s.phase = 'finalReveal';
  }
  do_finalJudge(a, actor, admin) {
    this.need(admin);
    this.inPhase('finalReveal');
    this.state.final.verdict = !!a.correct;
  }
  do_finalNext(a, actor, admin) {
    this.inPhase('finalReveal');
    const s = this.state;
    this.need(admin);
    const f = s.final;
    this.need(f.verdict !== null, 'Сначала оцените ответ');
    const id = f.order[f.step];
    f.results[id] = f.verdict;
    this.player(id).score += f.verdict ? f.stakes[id] : -f.stakes[id];
    this.onSound(f.verdict ? 'right' : 'wrong');
    f.step += 1;
    if (f.step >= f.order.length) {
      const last = this.pack.final.themes[f.themeIndex];
      (s.log = s.log || []).push({ theme: last.name, value: 'финал', question: last.question, answer: last.answer, comment: last.comment,
        attempts: f.order.map((x) => ({ name: this.player(x).name, text: f.answers[x], correct: f.results[x] })) });
      s.phase = 'gameOver'; this.onSound('win'); return;
    }
    const q = this.pack.final.themes[f.themeIndex];
    f.verdict = null;
  }

  // ---------- что кому видно ----------
  view(actor, { hostConnected = false } = {}) {
    const s = this.state;
    const isHost = actor.role === 'host';
    const hostMode = s.settings.mode === 'host';
    const v = {
      phase: s.phase, settings: s.settings, players: s.players, chooser: s.chooser, packId: s.packId,
      roundIndex: s.roundIndex, you: actor.id || null, role: actor.role, canUndo: this.history.length > 0,
      timer: s.timer && { left: Math.max(0, s.timer.endsAt - this.now()), duration: s.timer.duration },
      missed: s.missed, log: s.phase === 'gameOver' ? s.log : [],
    };
    const round = this.pack?.rounds[s.roundIndex];
    if (round && s.phase !== 'lobby') {
      v.roundTitle = round.title;
      v.roundCount = this.pack.rounds.length;
      v.board = round.themes.map((t, ti) => ({
        name: t.name,
        cells: t.questions.map((q, i) => ({ value: q.value, used: !!s.used[`${s.roundIndex}-${ti}-${i}`] })),
      }));
    }
    // хост-телефон видит ответы; экран — только если отдельного ведущего нет
    const peek = hostMode && isHost; // общий экран ответ не получает никогда
    if (s.q) {
      const open = !['cat', 'auction'].includes(s.phase);
      const shown = s.phase === 'reveal';
      v.q = {
        type: s.q.type, theme: s.q.theme, price: s.q.price, only: s.q.only, answerer: s.q.answerer,
        excluded: s.q.excluded, prices: s.q.prices, winner: s.q.winner, attempts: s.q.attempts,
        text: open || isHost ? s.q.question : '', image: open ? s.q.image : '', audio: open ? s.q.audio : '',
      };
      v.q.peeked = !!s.q.peeked;
      const own = s.q.peeked;
      if (shown || own || (peek && open)) Object.assign(v.q, { answer: s.q.answer, comment: s.q.comment, accept: s.q.accept });
    }
    if (s.auction) {
      v.auction = { ...s.auction, min: s.auction.allIn ? this.maxBid(s.auction.turn) + 1 : this.minBid(), max: this.maxBid(s.auction.turn) };
    }
    if (s.final) {
      const f = s.final;
      const q = f.themeIndex === null ? null : this.pack.final.themes[f.themeIndex];
      const fv = {
        order: f.order, themes: f.themes, turn: f.turn, step: f.step,
        theme: q?.name, staked: Object.keys(f.stakes), answered: Object.keys(f.answers),
        yourStake: f.stakes[actor.id], yourAnswer: f.answers[actor.id],
      };
      if (q && ['finalAnswer', 'finalReveal', 'gameOver'].includes(s.phase)) {
        Object.assign(fv, { text: q.question, image: q.image, audio: q.audio });
      }
      if (q && (peek || s.phase === 'gameOver' || (s.phase === 'finalReveal' && !hostMode))) Object.assign(fv, { answer: q.answer, comment: q.comment });
      if (s.phase === 'finalReveal') {
        const id = f.order[f.step];
        fv.current = { id, answer: f.answers[id], verdict: f.verdict };
      }
      fv.shown = f.order.slice(0, f.step).map((id) => ({ id, answer: f.answers[id], stake: f.stakes[id], correct: f.results[id] }));
      v.final = fv;
    }
    return v;
  }
}

module.exports = { Engine, DEFAULTS };
