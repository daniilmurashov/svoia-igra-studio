'use strict';

const ROUND_VALUES = [[100, 200, 300, 400, 500], [200, 400, 600, 800, 1000], [300, 600, 900, 1200, 1500]];
const SPECIALS = new Set(['normal', 'cat', 'auction', 'sponsor', 'fifty_fifty']);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

function cleanAnswer(value) {
  return String(value ?? '').toLocaleLowerCase('ru-RU').normalize('NFKC')
    .replace(/ё/g, 'е')
    .replace(/[“”„«»'"`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim().replace(/\s+/g, ' ');
}

function checkAnswer(given, answer, accepted = []) {
  const g = cleanAnswer(given);
  if (!g) return false;
  return [answer, ...(Array.isArray(accepted) ? accepted : [])].some((x) => cleanAnswer(x) === g);
}

function validatePack(pack) {
  const errors = [];
  if (!pack || typeof pack !== 'object') return ['Файл набора не является объектом JSON.'];
  if (!pack.title?.trim()) errors.push('У набора должно быть название.');
  if (!Array.isArray(pack.rounds) || pack.rounds.length !== 3) errors.push('Нужно ровно три основных раунда.');
  (pack.rounds || []).forEach((round, ri) => {
    if (!Array.isArray(round.themes) || round.themes.length !== 6) errors.push(`Раунд ${ri + 1}: нужно ровно шесть тем.`);
    (round.themes || []).forEach((theme, ti) => {
      if (!theme.name?.trim()) errors.push(`Раунд ${ri + 1}, тема ${ti + 1}: отсутствует название.`);
      if (!Array.isArray(theme.questions) || theme.questions.length !== 5) errors.push(`${round.title || `Раунд ${ri + 1}`} / ${theme.name || `Тема ${ti + 1}`}: нужно ровно пять вопросов.`);
      (theme.questions || []).forEach((q, qi) => {
        if (!SPECIALS.has(q.kind || 'normal')) errors.push(`${theme.name}, вопрос ${qi + 1}: неизвестный тип вопроса.`);
        if (!(q.prompt || q.image || q.audio || q.video)) errors.push(`${theme.name}, вопрос ${qi + 1}: нет задания или медиа.`);
        if (!q.answer?.trim()) errors.push(`${theme.name}, вопрос ${qi + 1}: нет правильного ответа.`);
        if ((q.kind === 'fifty_fifty') && (!Array.isArray(q.choices) || q.choices.length !== 2)) errors.push(`${theme.name}, вопрос ${qi + 1}: для «50 на 50» нужны два варианта.`);
      });
    });
  });
  if (!Array.isArray(pack.final?.themes) || pack.final.themes.length !== 7) errors.push('В финале должны быть ровно семь тем.');
  (pack.final?.themes || []).forEach((t, i) => {
    if (!t.name?.trim() || !t.prompt?.trim() || !t.answer?.trim()) errors.push(`Финал, тема ${i + 1}: нужны название, вопрос и ответ.`);
  });
  const tieHasContent = !!pack.tieBreak?.theme?.trim() || (pack.tieBreak?.questions || []).some(q => q.prompt?.trim() || q.answer?.trim());
  if (tieHasContent) {
    if (!pack.tieBreak.theme?.trim()) errors.push('Перестрелка: укажите название темы.');
    if (!Array.isArray(pack.tieBreak.questions) || pack.tieBreak.questions.length !== 5) errors.push('Перестрелка: нужно ровно пять вопросов.');
    (pack.tieBreak.questions || []).forEach((q, i) => { if (!q.prompt?.trim() || !q.answer?.trim()) errors.push(`Перестрелка, вопрос ${i + 1}: нужны задание и ответ.`); });
  }
  return errors;
}

class GameEngine {
  constructor(pack, options = {}) {
    this.pack = structuredClone(pack);
    this.now = options.now || (() => Date.now());
    this.onChange = options.onChange || (() => {});
    this.setTimeout = options.setTimeout || setTimeout;
    this.clearTimeout = options.clearTimeout || clearTimeout;
    this.random = options.random || Math.random;
    this.onEvent = options.onEvent || (() => {});
    this.timer = null;
    this.state = this.initialState();
  }

  initialState() {
    return {
      phase: 'lobby', mode: 'judge', settings: { buzzSeconds: 5, answerSeconds: 20, finalSeconds: 90, sound: true },
      players: [], revokedPlayerIds: [], roundIndex: 0, used: {}, chooserId: null, question: null, final: null, tieBreak: null,
      history: [], log: [], lastEvent: null, packTitle: this.pack.title,
    };
  }

  touch(event) { this.state.lastEvent = event || null; if (event) this.onEvent(event); this.onChange(); }
  stopTimer() { if (this.timer) this.clearTimeout(this.timer); this.timer = null; }
  startTimer(seconds, callback) {
    this.stopTimer();
    const duration = Math.max(1, Number(seconds) || 1) * 1000;
    this.state.timer = { endsAt: this.now() + duration, duration };
    this.timer = this.setTimeout(() => { this.timer = null; this.state.timer = null; callback(); }, duration);
  }
  actorPlayer(actor) { return this.state.players.find((p) => p.id === actor.id); }
  requireOperator(actor) { if (actor.role !== 'operator') throw new Error('Это действие доступно только с MacBook.'); }
  requirePhase(...phases) { if (!phases.includes(this.state.phase)) throw new Error('Сейчас это действие недоступно.'); }
  snapshot() { return structuredClone(this.state); }
  saveHistory() {
    const copy = this.snapshot(); delete copy.history;
    this.state.history.push(copy);
    if (this.state.history.length > 40) this.state.history.shift();
  }

  joinPlayer({ id, name, avatar }) {
    const s = this.state;
    if (s.phase !== 'lobby') throw new Error('Новая регистрация закрыта: партия уже началась.');
    const safeName = String(name || '').trim().slice(0, 18);
    if (!safeName) throw new Error('Введите имя.');
    if ((s.revokedPlayerIds || []).includes(id)) throw new Error('Это подключение было удалено ведущим. Подключитесь заново.');
    const existing = s.players.find((p) => p.id === id);
    if (existing) return existing;
    if (s.players.some((p) => p.name.toLocaleLowerCase() === safeName.toLocaleLowerCase())) throw new Error('Это имя уже занято.');
    if (s.players.length >= 3) throw new Error('В этой партии предусмотрено ровно три места.');
    const seats = ['left', 'centre', 'right'];
    const avatars = ['🦊', '🦉', '🐼', '🐯', '🐸', '🦁', '🐙', '🦝', '🐧'];
    const player = { id, name: safeName, avatar: avatars.includes(avatar) ? avatar : avatars[s.players.length], seat: seats[s.players.length], score: 0 };
    s.players.push(player);
    this.touch({ type: 'player_joined', name: player.name });
    return player;
  }

  removePlayer(actor, playerId) {
    this.requireOperator(actor);
    this.requirePhase('lobby');
    const s = this.state;
    const index = s.players.findIndex((p) => p.id === playerId);
    if (index < 0) throw new Error('Участник уже удалён или не найден.');
    const [removed] = s.players.splice(index, 1);
    s.revokedPlayerIds ||= [];
    if (!s.revokedPlayerIds.includes(removed.id)) s.revokedPlayerIds.push(removed.id);
    // Compact the remaining seats so the next person always takes the first free place.
    const seats = ['left', 'centre', 'right'];
    s.players.forEach((player, seatIndex) => { player.seat = seats[seatIndex]; });
    this.touch({ type: 'player_removed', name: removed.name });
    return removed;
  }

  setMode(actor, mode) {
    this.requireOperator(actor); this.requirePhase('lobby');
    if (!['judge', 'typed'].includes(mode)) throw new Error('Неизвестный режим.');
    this.state.mode = mode; this.touch({ type: 'mode_changed', mode });
  }

  updateSettings(actor, settings = {}) {
    this.requireOperator(actor); this.requirePhase('lobby');
    const s = this.state.settings;
    if (settings.buzzSeconds !== undefined) s.buzzSeconds = clamp(Number(settings.buzzSeconds), 3, 10);
    if (settings.answerSeconds !== undefined) s.answerSeconds = clamp(Number(settings.answerSeconds), 10, 60);
    if (settings.finalSeconds !== undefined) s.finalSeconds = clamp(Number(settings.finalSeconds), 30, 180);
    if (settings.sound !== undefined) s.sound = !!settings.sound;
    this.touch({ type: 'settings_changed' });
  }

  start(actor) {
    this.requireOperator(actor); this.requirePhase('lobby');
    const errors = validatePack(this.pack);
    if (errors.length) throw new Error(errors.slice(0, 8).join('\n'));
    if (this.state.players.length !== 3) throw new Error('Для начала нужны все три игрока.');
    this.stopTimer();
    this.state.players.forEach((p) => { p.score = 0; });
    this.state.roundIndex = 0; this.state.used = {}; this.state.log = []; this.state.final = null;
    this.state.chooserId = this.state.players[Math.floor(this.random() * this.state.players.length)].id;
    this.state.question = null; this.state.phase = 'board';
    this.touch({ type: 'game_started' });
  }

  newGame(actor) {
    this.requireOperator(actor); this.requirePhase('board','questionRead','catAssign','catPrice','auction','buzzing','answering','reveal','tieBreakRead','tieBreakBuzzing','tieBreakAnswering','tieBreakReveal','roundEnd','finalThemes','finalStakes','finalAnswer','finalJudgement','finished','lobby');
    this.stopTimer();
    const players = this.state.players.map((p) => ({ ...p, score: 0 }));
    const revokedPlayerIds = [...(this.state.revokedPlayerIds || [])];
    const mode = this.state.mode, settings = this.state.settings;
    this.state = this.initialState(); this.state.players = players; this.state.revokedPlayerIds = revokedPlayerIds; this.state.mode = mode; this.state.settings = settings;
    this.touch({ type: 'new_game' });
  }

  selectQuestion(actor, themeIndex, questionIndex) {
    const s = this.state; this.requirePhase('board');
    if (actor.role !== 'operator' && actor.id !== s.chooserId) throw new Error('Сейчас вопрос выбирает другой игрок.');
    const theme = this.pack.rounds[s.roundIndex].themes[themeIndex];
    const q = theme?.questions?.[questionIndex];
    const key = `${s.roundIndex}:${themeIndex}:${questionIndex}`;
    if (!q || s.used[key]) throw new Error('Этот вопрос уже сыгран или не существует.');
    this.saveHistory();
    s.used[key] = true;
    const baseValue = ROUND_VALUES[s.roundIndex][questionIndex];
    s.question = {
      ...structuredClone(q), theme: q.kind === 'cat' && q.catTheme ? q.catTheme : theme.name, themeIndex, questionIndex, baseValue,
      price: baseValue, ownerId: s.chooserId, responderId: q.kind === 'sponsor' ? s.chooserId : null, eligible: s.players.map((p) => p.id),
      attempts: [], winnerId: null, locked: false, assignedId: null, bid: null,
      startedAt: null,
    };
    this.stopTimer();
    if (q.kind === 'cat') s.phase = 'catAssign';
    else if (q.kind === 'auction') { s.phase = 'auction'; this.beginAuction(); }
    else { s.phase = 'questionRead'; }
    this.touch({ type: 'question_selected', theme: theme.name, value: baseValue, kind: q.kind || 'normal' });
  }

  beginAuction() {
    const s = this.state, q = s.question;
    const start = s.players.findIndex((p) => p.id === q.ownerId);
    const seats = s.players.map((_, i) => s.players[(start + i) % s.players.length].id);
    q.auction = { order: seats, turnIndex: 0, highest: 0, leaderId: null, passed: [], allIn: false };
  }

  transferCat(actor, playerId) {
    this.requirePhase('catAssign');
    const q = this.state.question;
    if (actor.role !== 'operator' && actor.id !== q.ownerId) throw new Error('Кота передаёт игрок, который выбрал эту клетку.');
    if (playerId === q.ownerId || !this.state.players.some((p) => p.id === playerId)) throw new Error('Передайте вопрос одному из двух соперников.');
    q.assignedId = playerId; q.responderId = playerId;
    this.state.phase = 'catPrice'; this.touch({ type: 'cat_transferred', playerId });
  }

  chooseCatPrice(actor, which) {
    this.requirePhase('catPrice');
    const q = this.state.question;
    if (actor.role !== 'operator' && actor.id !== q.assignedId) throw new Error('Цену выбирает получивший «Кота в мешке».');
    if (!['minimum', 'maximum'].includes(which)) throw new Error('Выберите минимальную или максимальную стоимость.');
    q.price = which === 'minimum' ? ROUND_VALUES[this.state.roundIndex][0] : ROUND_VALUES[this.state.roundIndex][4];
    this.state.phase = 'questionRead'; this.touch({ type: 'cat_price', value: q.price });
  }

  auctionBid(actor, amount, pass = false, allIn = false) {
    this.requirePhase('auction');
    const q = this.state.question, au = q.auction;
    const bidderId = au.order[au.turnIndex];
    if (actor.role !== 'operator' && actor.id !== bidderId) throw new Error('Сейчас ставка другого игрока.');
    if (pass) {
      if (!au.leaderId) throw new Error('Первую ставку нельзя пропустить.');
      au.passed.push(bidderId);
    } else {
      const p = this.state.players.find((x) => x.id === bidderId);
      const max = Math.max(q.baseValue, p.score);
      const value = allIn ? max : Math.round(Number(amount));
      const minimum = au.leaderId ? au.highest + 100 : q.baseValue;
      if (value < minimum || value > max || value % 100 !== 0) throw new Error(`Допустимая ставка: ${minimum}–${max}, шаг 100.`);
      if (au.allIn && !allIn) throw new Error('Ва-банк перебивается только большим ва-банком.');
      au.highest = value; au.leaderId = bidderId; au.allIn = allIn || value === max;
    }
    this.advanceAuction();
    this.touch({ type: 'auction_update' });
  }

  advanceAuction() {
    const q = this.state.question, au = q.auction;
    const others = au.order.filter((id) => id !== au.leaderId && !au.passed.includes(id));
    if (!others.length) {
      q.responderId = au.leaderId; q.assignedId = au.leaderId; q.price = au.highest; q.nextChooserId = au.leaderId;
      this.state.phase = 'questionRead'; return;
    }
    let next = au.turnIndex;
    for (let i = 0; i < au.order.length; i++) {
      next = (next + 1) % au.order.length;
      if (others.includes(au.order[next])) break;
    }
    au.turnIndex = next;
  }

  openBuzz(actor) {
    this.requireOperator(actor); this.requirePhase('questionRead', 'tieBreakRead');
    const s = this.state, q = s.question, tieBreak = s.phase === 'tieBreakRead';
    if (q.responderId) { this.beginSingleAnswer(q.responderId); return; }
    s.phase = tieBreak ? 'tieBreakBuzzing' : 'buzzing'; q.startedAt = this.now();
    if (!tieBreak) {
      const alreadyWrong = new Set((q.attempts || []).filter(a => !a.correct).map(a => a.playerId));
      q.eligible = s.players.map(p => p.id).filter(id => !alreadyWrong.has(id) && !q.excluded?.includes(id));
    }
    this.startTimer(s.settings.buzzSeconds, () => tieBreak ? this.endTieBreakBuzzWindow() : this.endBuzzWindow());
    this.touch({ type: 'buzz_open' });
  }

  buzz(actor) {
    this.requirePhase('buzzing', 'tieBreakBuzzing');
    if (actor.role !== 'player') throw new Error('Нажать кнопку можно только с телефона игрока.');
    const s = this.state, q = s.question, tieBreak = s.phase === 'tieBreakBuzzing';
    if (!q.eligible.includes(actor.id) || q.locked) throw new Error('Вы не можете ответить на этот вопрос.');
    this.stopTimer(); q.responderId = actor.id; q.locked = true;
    s.phase = tieBreak ? 'tieBreakAnswering' : 'answering';
    this.startTimer(s.settings.answerSeconds, () => tieBreak ? this.recordTieBreakAttempt(actor.id, '', false, 'timeout') : this.handleWrong(actor.id, '', 'timeout'));
    this.touch({ type: 'buzz_won', playerId: actor.id });
  }

  beginSingleAnswer(playerId) {
    const q = this.state.question;
    q.responderId = playerId; q.locked = true;
    this.state.phase = 'answering';
    this.startTimer(this.state.settings.answerSeconds, () => this.handleWrong(playerId, '', 'timeout'));
    this.touch({ type: 'single_answer' });
  }

  submitTyped(actor, text) {
    if (this.state.mode !== 'typed') throw new Error('Письменный ответ доступен в режиме без судьи.');
    if (this.state.phase === 'tieBreakAnswering') {
      const q = this.state.question;
      if (actor.role !== 'player' || actor.id !== q.responderId) throw new Error('Сейчас отвечает другой игрок.');
      const value = String(text || '').trim().slice(0, 300); if (!value) throw new Error('Введите ответ.');
      this.stopTimer(); this.recordTieBreakAttempt(actor.id, value, checkAnswer(value, q.answer, q.accept), 'typed'); return;
    }
    this.requirePhase('answering');
    const q = this.state.question;
    if (actor.role !== 'player' || actor.id !== q.responderId) throw new Error('Сейчас отвечает другой игрок.');
    const value = String(text || '').trim().slice(0, 300);
    if (!value) throw new Error('Введите ответ.');
    this.stopTimer();
    if (checkAnswer(value, q.answer, q.accept)) this.handleCorrect(actor.id, value, 'typed');
    else this.handleWrong(actor.id, value, 'typed');
  }

  judge(actor, correct, spokenAnswer = '') {
    this.requireOperator(actor);
    if (this.state.phase === 'tieBreakAnswering') {
      const id = this.state.question.responderId; this.stopTimer(); this.recordTieBreakAttempt(id, spokenAnswer, !!correct, 'judge'); return;
    }
    this.requirePhase('answering');
    if (this.state.mode !== 'judge') throw new Error('В режиме без судьи ответы проверяются автоматически.');
    const q = this.state.question, id = q.responderId;
    this.stopTimer();
    if (correct) this.handleCorrect(id, spokenAnswer, 'judge');
    else this.handleWrong(id, spokenAnswer, 'judge');
  }

  acceptAttempt(actor, playerId) {
    this.requireOperator(actor);
    this.requirePhase('reveal');
    const s = this.state, q = s.question;
    if (!q || q.winnerId) throw new Error('Правильный ответ уже засчитан.');
    const attempt = [...(q.attempts || [])].reverse().find((a) => a.playerId === playerId && !a.correct && !a.timeout);
    if (!attempt) throw new Error('У этого игрока нет ответа, который можно засчитать.');
    const p = s.players.find((x) => x.id === playerId);
    if (!p) throw new Error('Игрок не найден.');
    const credit = q.kind === 'sponsor' ? q.price * 2 : q.price;
    p.score += -attempt.delta + credit;
    attempt.correct = true; attempt.delta = credit; attempt.overridden = true;
    q.winnerId = playerId;
    s.chooserId = playerId;
    this.touch({ type: 'answer_accepted', playerId });
  }

  handleCorrect(playerId, response, source) {
    const s = this.state, q = s.question;
    const p = s.players.find((x) => x.id === playerId);
    let delta = q.price;
    if (q.kind === 'sponsor') delta = q.price * 2;
    p.score += delta;
    q.attempts.push({ playerId, playerName: p.name, response, correct: true, delta });
    q.winnerId = playerId;
    q.nextChooserId = q.nextChooserId || (q.kind === 'sponsor' ? q.ownerId : q.kind === 'cat' ? q.assignedId : q.kind === 'auction' ? q.assignedId : playerId);
    s.chooserId = q.nextChooserId;
    this.revealQuestion('correct', source);
  }

  handleWrong(playerId, response, source) {
    const s = this.state, q = s.question;
    const p = s.players.find((x) => x.id === playerId);
    const penalty = q.kind === 'sponsor' ? 0 : q.price;
    p.score -= penalty;
    q.attempts.push({ playerId, playerName: p.name, response, correct: false, delta: -penalty, timeout: source === 'timeout' });
    q.eligible = (q.eligible || []).filter((id) => id !== playerId);
    q.responderId = null; q.locked = false;
    if (['cat', 'auction', 'sponsor'].includes(q.kind)) {
      s.chooserId = q.nextChooserId || q.assignedId || q.ownerId;
      this.revealQuestion('special-miss', source);
      return;
    }
    if (q.eligible.length) {
      s.phase = 'buzzing';
      this.startTimer(s.settings.buzzSeconds, () => this.endBuzzWindow());
      this.touch({ type: 'wrong_answer', playerId, attemptsLeft: q.eligible.length });
    } else {
      s.chooserId = q.ownerId;
      this.revealQuestion('no_correct_answer', source);
    }
  }

  endBuzzWindow() {
    const s = this.state, q = s.question;
    if (!q || s.phase !== 'buzzing') return;
    s.chooserId = q.ownerId;
    this.revealQuestion('time_expired', 'timeout');
  }

  revealQuestion(reason, source) {
    this.stopTimer();
    this.state.phase = 'reveal';
    this.state.question.revealReason = reason;
    this.state.question.source = source;
    this.touch({ type: 'answer_revealed', reason });
  }

  continueQuestion(actor) {
    this.requireOperator(actor); this.requirePhase('reveal', 'tieBreakReveal');
    const s = this.state, q = s.question;
    if (s.phase === 'tieBreakReveal') {
      s.log.push({ round: 'Перестрелка', theme: q.theme, value: 'Дополнительный вопрос', prompt: q.prompt, answer: q.answer,
        explanation: q.explanation || '', image: q.image || null, audio: q.audio || null, video: q.video || null, attempts: structuredClone(q.attempts), winnerId: null });
      s.tieBreak.questionIndex += 1;
      if (s.tieBreak.questionIndex >= 5) { s.tieBreak.complete = true; s.tieBreak.draw = true; s.question = null; s.phase = 'finished'; this.touch({ type: 'tiebreak_draw' }); }
      else this.prepareTieBreakQuestion();
      return;
    }
    s.log.push({
      round: s.roundIndex + 1, theme: q.theme, value: q.price, kind: q.kind || 'normal', prompt: q.prompt,
      answer: q.answer, explanation: q.explanation || '', image: q.image || null, audio: q.audio || null,
      video: q.video || null, attempts: structuredClone(q.attempts), winnerId: q.winnerId,
    });
    s.question = null;
    const round = this.pack.rounds[s.roundIndex];
    const remaining = round.themes.some((t, ti) => t.questions.some((_, qi) => !s.used[`${s.roundIndex}:${ti}:${qi}`]));
    s.phase = remaining ? 'board' : 'roundEnd';
    this.touch({ type: 'question_complete' });
  }

  nextRound(actor) {
    this.requireOperator(actor); this.requirePhase('roundEnd');
    const s = this.state;
    if (s.roundIndex < 2) {
      s.roundIndex += 1;
      const sorted = [...s.players].sort((a, b) => a.score - b.score || ['left', 'centre', 'right'].indexOf(a.seat) - ['left', 'centre', 'right'].indexOf(b.seat));
      s.chooserId = sorted[0].id;
      s.phase = 'board';
      this.touch({ type: 'round_started', round: s.roundIndex + 1 });
    } else this.beginFinal(actor);
  }

  beginFinal(actor) {
    this.requireOperator(actor);
    const s = this.state;
    const active = [...s.players].filter((p) => p.score > 0).sort((a, b) => a.score - b.score || ['left', 'centre', 'right'].indexOf(a.seat) - ['left', 'centre', 'right'].indexOf(b.seat));
    if (!active.length) { s.phase = 'finished'; this.touch({ type: 'game_finished_no_final' }); return; }
    s.final = {
      activeIds: active.map((p) => p.id), topics: this.pack.final.themes.map((t, i) => ({ index: i, name: t.name, removed: false })),
      turnIndex: 0, stakes: {}, answers: {}, results: {}, step: 0, revealed: false,
    };
    s.phase = 'finalThemes';
    this.touch({ type: 'final_started' });
    if (active.length === 1) this.autoFinishThemes();
  }

  autoFinishThemes() {
    const f = this.state.final;
    const remain = f.topics.filter((t) => !t.removed);
    while (remain.length > 1) { const t = remain.pop(); t.removed = true; }
    this.openFinalStakes();
  }

  removeFinalTheme(actor, topicIndex) {
    this.requirePhase('finalThemes');
    const f = this.state.final;
    const currentId = f.activeIds[f.turnIndex];
    if (actor.role !== 'operator' && actor.id !== currentId) throw new Error('Сейчас тему убирает другой игрок.');
    const topic = f.topics.find((t) => t.index === topicIndex);
    if (!topic || topic.removed || f.topics.filter((t) => !t.removed).length <= 1) throw new Error('Эту тему нельзя убрать.');
    topic.removed = true;
    f.turnIndex += 1;
    if (f.topics.filter((t) => !t.removed).length === 1) this.openFinalStakes();
    else f.turnIndex %= f.activeIds.length;
    this.touch({ type: 'final_topic_removed', topic: topic.name });
  }

  openFinalStakes() {
    const f = this.state.final;
    f.topicIndex = f.topics.find((t) => !t.removed).index;
    this.state.phase = 'finalStakes';
  }

  finalStake(actor, amount) {
    this.requirePhase('finalStakes');
    const f = this.state.final;
    if (actor.role !== 'player' || !f.activeIds.includes(actor.id)) throw new Error('Вы не участвуете в финале.');
    const player = this.actorPlayer(actor), value = Math.floor(Number(amount));
    if (f.stakes[actor.id] !== undefined) throw new Error('Ваша ставка уже записана.');
    if (!Number.isFinite(value) || value < 1 || value > player.score) throw new Error(`Ставка должна быть от 1 до ${player.score}.`);
    f.stakes[actor.id] = value;
    if (f.activeIds.every((id) => f.stakes[id] !== undefined)) {
      this.state.phase = 'finalAnswer';
      this.startTimer(this.state.settings.finalSeconds, () => this.finishFinalAnswers());
    }
    this.touch({ type: 'final_stake_saved', playerId: actor.id });
  }

  finalAnswer(actor, answer) {
    this.requirePhase('finalAnswer');
    const f = this.state.final;
    if (actor.role !== 'player' || !f.activeIds.includes(actor.id)) throw new Error('Вы не участвуете в финале.');
    if (f.answers[actor.id] !== undefined) throw new Error('Ваш ответ уже записан.');
    f.answers[actor.id] = String(answer || '').trim().slice(0, 400);
    if (f.activeIds.every((id) => f.answers[id] !== undefined)) this.finishFinalAnswers();
    this.touch({ type: 'final_answer_saved', playerId: actor.id });
  }

  finishFinalAnswers() {
    this.stopTimer();
    const f = this.state.final;
    f.activeIds.forEach((id) => { if (f.answers[id] === undefined) f.answers[id] = ''; });
    f.revealed = true;
    f.step = 0;
    this.state.phase = this.state.mode === 'typed' ? 'finalAutoGrade' : 'finalJudgement';
    if (this.state.mode === 'typed') {
      const q = this.pack.final.themes[f.topicIndex];
      f.activeIds.forEach((id) => { f.results[id] = checkAnswer(f.answers[id], q.answer, q.accept); });
      this.finalizeScores();
    }
  }

  judgeFinal(actor, playerId, correct) {
    this.requireOperator(actor); this.requirePhase('finalJudgement');
    const f = this.state.final;
    if (!f.activeIds.includes(playerId)) throw new Error('Игрок не участвует в финале.');
    if (f.results[playerId] !== undefined) throw new Error('Ответ этого игрока уже оценён.');
    f.results[playerId] = !!correct;
    if (f.activeIds.every((id) => f.results[id] !== undefined)) this.finalizeScores();
    this.touch({ type: 'final_verdict', playerId, correct: !!correct });
  }

  finalizeScores() {
    const s = this.state, f = s.final;
    for (const id of f.activeIds) {
      if (f.results[id] === undefined) continue;
      const p = s.players.find((x) => x.id === id);
      p.score += f.results[id] ? f.stakes[id] : -f.stakes[id];
    }
    const t = this.pack.final.themes[f.topicIndex];
    s.log.push({ round: 'Финал', theme: t.name, value: 'Ставка игрока', prompt: t.prompt, answer: t.answer,
      explanation: t.explanation || '', image: t.image || null, audio: t.audio || null, video: t.video || null,
      attempts: f.activeIds.map((id) => ({ playerId: id, playerName: this.state.players.find((p) => p.id === id).name,
        response: f.answers[id], correct: !!f.results[id], delta: f.results[id] ? f.stakes[id] : -f.stakes[id] })) });
    s.phase = 'finished';
    this.touch({ type: 'game_finished' });
  }

  startTieBreak(actor) {
    this.requireOperator(actor); this.requirePhase('finished');
    const top = Math.max(...this.state.players.map(p => p.score));
    const tied = this.state.players.filter(p => p.score === top).map(p => p.id);
    if (tied.length < 2) throw new Error('Перестрелка нужна только при ничьей.');
    const pack = this.pack.tieBreak;
    if (!pack || !pack.theme?.trim() || !Array.isArray(pack.questions) || pack.questions.length !== 5 || pack.questions.some(q => !q.prompt?.trim() || !q.answer?.trim())) {
      throw new Error('В этом наборе не заполнены пять вопросов для перестрелки.');
    }
    this.state.tieBreak = { playerIds: tied, questionIndex: 0, winnerId: null, complete: false, draw: false };
    this.prepareTieBreakQuestion();
  }

  prepareTieBreakQuestion() {
    const s = this.state, tb = s.tieBreak, source = this.pack.tieBreak.questions[tb.questionIndex];
    s.question = { ...structuredClone(source), kind: 'normal', theme: this.pack.tieBreak.theme || 'Перестрелка',
      price: 0, baseValue: 0, ownerId: null, responderId: null, eligible: [...tb.playerIds], attempts: [],
      winnerId: null, locked: false, assignedId: null, bid: null, startedAt: null, tieBreak: true };
    s.phase = 'tieBreakRead';
    this.stopTimer();
    this.touch({ type: 'tiebreak_question', questionIndex: tb.questionIndex + 1 });
  }

  recordTieBreakAttempt(playerId, response, correct, source = 'judge') {
    const s = this.state, q = s.question;
    const p = s.players.find(x => x.id === playerId);
    q.attempts.push({ playerId, playerName: p.name, response, correct: !!correct, delta: 0, timeout: source === 'timeout' });
    if (correct) {
      q.winnerId = playerId;
      s.tieBreak.winnerId = playerId;
      s.tieBreak.complete = true;
      s.log.push({ round: 'Перестрелка', theme: q.theme, value: 'Решающий вопрос', prompt: q.prompt,
        answer: q.answer, explanation: q.explanation || '', image: q.image || null, audio: q.audio || null,
        video: q.video || null, attempts: structuredClone(q.attempts), winnerId: playerId });
      s.question = null;
      s.phase = 'finished';
      this.touch({ type: 'tiebreak_won', playerId });
      return;
    }
    q.eligible = q.eligible.filter(id => id !== playerId);
    q.responderId = null; q.locked = false;
    if (q.eligible.length) {
      s.phase = 'tieBreakBuzzing';
      this.startTimer(s.settings.buzzSeconds, () => this.endTieBreakBuzzWindow());
      this.touch({ type: 'wrong_answer', playerId, attemptsLeft: q.eligible.length });
    } else this.revealTieBreakQuestion('no_correct_answer');
  }

  endTieBreakBuzzWindow() {
    if (!this.state.question || this.state.phase !== 'tieBreakBuzzing') return;
    this.revealTieBreakQuestion('time_expired');
  }

  revealTieBreakQuestion(reason) {
    this.stopTimer();
    this.state.phase = 'tieBreakReveal';
    this.state.question.revealReason = reason;
    this.touch({ type: 'answer_revealed', reason });
  }

  adjustScore(actor, playerId, delta) {
    this.requireOperator(actor);
    const p = this.state.players.find((x) => x.id === playerId);
    if (!p) throw new Error('Игрок не найден.');
    p.score += Math.trunc(Number(delta) || 0);
    this.touch({ type: 'score_adjusted', playerId, delta });
  }

  undo(actor) {
    this.requireOperator(actor);
    if (!this.state.history.length) throw new Error('Нет действий для отмены.');
    this.stopTimer();
    const history = this.state.history;
    const previous = history.pop();
    const playersNow = this.state.players;
    this.state = { ...previous, history };
    for (const p of playersNow) if (!this.state.players.some((x) => x.id === p.id)) this.state.players.push(p);
    this.touch({ type: 'undo' });
  }

  dispatch(actor, action) {
    switch (action.type) {
      case 'start': return this.start(actor);
      case 'removePlayer': return this.removePlayer(actor, action.playerId);
      case 'mode': return this.setMode(actor, action.mode);
      case 'settings': return this.updateSettings(actor, action.settings);
      case 'pick': return this.selectQuestion(actor, action.themeIndex, action.questionIndex);
      case 'catTransfer': return this.transferCat(actor, action.playerId);
      case 'catPrice': return this.chooseCatPrice(actor, action.which);
      case 'bid': return this.auctionBid(actor, action.amount, action.pass, action.allIn);
      case 'openBuzz': return this.openBuzz(actor);
      case 'buzz': return this.buzz(actor);
      case 'typedAnswer': return this.submitTyped(actor, action.text);
      case 'judge': return this.judge(actor, action.correct, action.spokenAnswer);
      case 'acceptAttempt': return this.acceptAttempt(actor, action.playerId);
      case 'continue': return this.continueQuestion(actor);
      case 'nextRound': return this.nextRound(actor);
      case 'removeFinalTheme': return this.removeFinalTheme(actor, action.topicIndex);
      case 'finalStake': return this.finalStake(actor, action.amount);
      case 'finalAnswer': return this.finalAnswer(actor, action.answer);
      case 'judgeFinal': return this.judgeFinal(actor, action.playerId, action.correct);
      case 'adjustScore': return this.adjustScore(actor, action.playerId, action.delta);
      case 'undo': return this.undo(actor);
      case 'newGame': return this.newGame(actor);
      case 'startTieBreak': return this.startTieBreak(actor);
      default: throw new Error('Неизвестное действие.');
    }
  }

  publicView() {
    const s = this.state, q = s.question;
    const questionIsOpen = ['questionRead', 'buzzing', 'answering', 'reveal', 'tieBreakRead', 'tieBreakBuzzing', 'tieBreakAnswering', 'tieBreakReveal'].includes(s.phase);
    const v = {
      phase: s.phase, mode: s.mode, settings: s.settings, tieBreak: s.tieBreak ? { ...s.tieBreak } : null, roundIndex: s.roundIndex, roundTitle: this.pack.rounds[s.roundIndex]?.title || '',
      players: s.players.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, seat: p.seat, score: p.score })),
      chooserId: s.chooserId, board: this.pack.rounds[s.roundIndex]?.themes.map((t, ti) => ({ name: t.name, questions: t.questions.map((x, qi) => ({
        value: ROUND_VALUES[s.roundIndex][qi], used: !!s.used[`${s.roundIndex}:${ti}:${qi}`], special: x.kind && x.kind !== 'normal' ? x.kind : null,
      })) })),
      question: q ? { theme: q.theme, prompt: questionIsOpen ? q.prompt : '', kind: q.kind || 'normal', price: q.price, baseValue: q.baseValue, ownerId: q.ownerId,
        image: questionIsOpen ? (q.image || null) : null, audio: questionIsOpen ? (q.audio || null) : null, video: questionIsOpen ? (q.video || null) : null, choices: questionIsOpen ? (q.choices || []) : [], responderId: q.responderId,
        eligible: q.eligible || [], attempts: (q.attempts || []).map((a) => ({ playerId: a.playerId, playerName: a.playerName, correct: a.correct, timeout: a.timeout })),
        revealReason: q.revealReason || null, winnerId: q.winnerId || null, assignedId: q.assignedId || null, tieBreak: !!q.tieBreak,
        auction: q.auction ? { leaderId: q.auction.leaderId, highest: q.auction.highest, turnId: q.auction.order[q.auction.turnIndex], passed: q.auction.passed } : null } : null,
      final: s.final ? { activeIds: s.final.activeIds, topics: s.final.topics, topic: this.pack.final.themes[s.final.topicIndex] ? { name: this.pack.final.themes[s.final.topicIndex].name, prompt: this.pack.final.themes[s.final.topicIndex].prompt, image: this.pack.final.themes[s.final.topicIndex].image || null, audio: this.pack.final.themes[s.final.topicIndex].audio || null, video: this.pack.final.themes[s.final.topicIndex].video || null, ...(s.phase === 'finished' ? { answer: this.pack.final.themes[s.final.topicIndex].answer, explanation: this.pack.final.themes[s.final.topicIndex].explanation || '' } : {}) } : null,
        turnIndex: s.final.turnIndex, stakesDone: Object.keys(s.final.stakes), answersDone: Object.keys(s.final.answers), revealed: s.final.revealed } : null,
      timer: s.timer ? { left: Math.max(0, s.timer.endsAt - this.now()), duration: s.timer.duration } : null,
      packTitle: this.pack.title,
      log: s.phase === 'finished' ? s.log : [],
    };
    if (v.question && ['reveal', 'tieBreakReveal'].includes(s.phase)) { v.question.answer = q.answer; v.question.explanation = q.explanation || ''; }
    return v;
  }

  operatorView() {
    const pub = this.publicView(), q = this.state.question, f = this.state.final;
    return { ...pub, question: q ? { ...pub.question, prompt: q.prompt, image: q.image || null, audio: q.audio || null, video: q.video || null, choices: q.choices || [], answer: q.answer, accept: q.accept || [], explanation: q.explanation || '', attempts: q.attempts || [] } : null,
      final: f ? { ...pub.final, answer: f.topicIndex === undefined ? null : this.pack.final.themes[f.topicIndex].answer,
        explanation: f.topicIndex === undefined ? '' : (this.pack.final.themes[f.topicIndex].explanation || ''),
        answers: f.revealed ? f.activeIds.map((id) => ({ playerId: id, name: this.state.players.find((p) => p.id === id)?.name, answer: f.answers[id] || '', stake: f.stakes[id], correct: f.results[id] })) : [] } : null,
      log: this.state.phase === 'finished' ? this.state.log : [], canUndo: this.state.history.length > 0,
      canTieBreak: this.state.phase === 'finished' && !this.state.tieBreak?.complete && this.state.players.filter(p => p.score === Math.max(...this.state.players.map(x => x.score))).length > 1 && !!this.pack.tieBreak?.theme?.trim() && this.pack.tieBreak?.questions?.length === 5, 
    };
  }

  playerView(playerId) {
    const pub = this.publicView(), me = this.state.players.find((p) => p.id === playerId);
    if (!me) return { phase: 'lobby', joined: false, mode: this.state.mode };
    const q = this.state.question, f = this.state.final;
    return { ...pub, joined: true, you: { id: me.id, score: me.score, name: me.name, seat: me.seat },
      isChooser: this.state.chooserId === playerId,
      canBuzz: ['buzzing', 'tieBreakBuzzing'].includes(this.state.phase) && q?.eligible?.includes(playerId),
      canAnswer: ['answering', 'tieBreakAnswering'].includes(this.state.phase) && q?.responderId === playerId,
      canRemoveFinal: this.state.phase === 'finalThemes' && f?.activeIds[f.turnIndex] === playerId,
      inFinal: !!f?.activeIds.includes(playerId),
      finalYourStake: f?.stakes[playerId], finalYourAnswer: f?.answers[playerId],
      log: this.state.phase === 'finished' ? this.state.log : [],
    };
  }
}

module.exports = { GameEngine, ROUND_VALUES, validatePack, checkAnswer, cleanAnswer };
