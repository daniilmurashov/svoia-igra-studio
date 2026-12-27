const test = require('node:test');
const assert = require('node:assert');
const { Engine } = require('../game/engine');
const { normalize, problems } = require('../game/packs');
const { isCorrect } = require('../game/match');
const starter = require('../questions.json');

const tv = { role: 'tv' };
const as = (id) => ({ role: 'player', id });

function setup(mode = 'auto') {
  let now = 0; let timer = null;
  const e = new Engine({ now: () => now, random: () => 0, setTimer: (fn, ms) => (timer = { fn, at: now + ms }), clearTimer: () => { timer = null; } });
  e.tick = () => { const t = timer; timer = null; now = t.at; t.fn(); };
  e.wait = (ms) => { now += ms; };
  e.pack = normalize(starter);
  ['a', 'b', 'c'].forEach((id) => e.join(id, id.toUpperCase()));
  e.dispatch(tv, { type: 'settings', mode });
  e.dispatch(tv, { type: 'start' });
  return e;
}
const scores = (e) => e.state.players.map((p) => p.score);

test('стартовый набор можно играть', () => assert.deepStrictEqual(problems(normalize(starter)), []));

test('большой набор: три раунда по шесть тем, ответы принимаются', () => {
  const big = normalize(require('../packs/big-game.json'));
  assert.deepStrictEqual(problems(big), []);
  assert.deepStrictEqual(big.rounds.map((r) => r.themes.length), [6, 6, 6]);
  const all = [...big.rounds.flatMap((r) => r.themes.flatMap((t) => t.questions)), ...big.final.themes];
  all.forEach((q) => [q.answer, ...q.accept].forEach((a) => assert.ok(isCorrect(a, q.answer, q.accept), a)));
});

test('проверка ответов', () => {
  assert.ok(isCorrect('чайковский', 'Пётр Ильич Чайковский', ['Чайковский']));
  assert.ok(isCorrect('йоулупуки', 'Йоулупукки'));
  assert.ok(!isCorrect('1962', '1961'));
  assert.ok(!isCorrect('', 'Рим'));
});

test('фальстарт, ошибка, перехват', () => {
  const e = setup();
  e.dispatch(as('a'), { type: 'pick', t: 0, i: 0 });
  e.wait(5000);
  e.dispatch(as('b'), { type: 'buzz' });          // за 0,2 с до сигнала: рано
  e.dispatch(tv, { type: 'openBuzz' });                                       // вопрос дочитан
  assert.strictEqual(e.dispatch(as('b'), { type: 'buzz' }), false);
  e.dispatch(as('c'), { type: 'buzz' });
  e.dispatch(as('c'), { type: 'submit', text: 'Москва' });
  assert.deepStrictEqual(scores(e), [0, 0, -100]);
  assert.strictEqual(e.dispatch(as('c'), { type: 'buzz' }), false);
  e.wait(1100);
  e.dispatch(as('b'), { type: 'buzz' });
  e.dispatch(as('b'), { type: 'submit', text: 'ленинград' });
  assert.deepStrictEqual(scores(e), [0, 100, -100]);
  assert.strictEqual(e.state.chooser, 'b');
});

test('апелляция и отмена', () => {
  const e = setup();
  e.dispatch(tv, { type: 'pick', t: 0, i: 0 });
  e.dispatch(tv, { type: 'openBuzz' });
  e.dispatch(as('a'), { type: 'buzz' });
  e.dispatch(as('a'), { type: 'submit', text: 'город на Неве' });
  e.tick();                                       // больше никто не нажал
  e.dispatch(tv, { type: 'appeal', id: 'a' });
  assert.deepStrictEqual(scores(e), [100, 0, 0]);
  assert.strictEqual(e.state.missed.length, 0);
  e.dispatch(tv, { type: 'undo' });
  assert.deepStrictEqual(scores(e), [-100, 0, 0]);
});

test('кот в мешке уходит сопернику', () => {
  const e = setup('host');
  e.dispatch(as('a'), { type: 'pick', t: 0, i: 2 });
  assert.strictEqual(e.state.phase, 'cat');
  assert.throws(() => e.dispatch(as('a'), { type: 'giveCat', to: 'a' }));
  e.dispatch(as('a'), { type: 'giveCat', to: 'b' });
  const price = e.state.q.prices[1];
  e.dispatch(as('b'), { type: 'catPrice', price });
  e.dispatch(tv, { type: 'openBuzz' });
  assert.strictEqual(e.state.q.answerer, 'b');
  e.dispatch(tv, { type: 'judge', correct: false });
  assert.deepStrictEqual(scores(e), [0, -price, 0]);
  assert.strictEqual(e.state.phase, 'reveal');
});

test('аукцион: торг и ва-банк', () => {
  const e = setup('host');
  e.state.players[1].score = 900;
  e.dispatch(as('a'), { type: 'pick', t: 1, i: 1 });
  assert.throws(() => e.dispatch(as('a'), { type: 'bid', pass: true }));
  e.dispatch(as('a'), { type: 'bid', amount: 200 });
  e.dispatch(as('b'), { type: 'bid', allIn: true });
  // у «c» нет очков, а «a» нечем перебить
  assert.strictEqual(e.state.q.only, 'b');
  assert.strictEqual(e.state.q.price, 900);
});

test('финал целиком, ставки скрыты', () => {
  const e = setup();
  e.state.players.forEach((p, i) => { p.score = [500, 300, -100][i]; });
  e.dispatch(tv, { type: 'nextRound' });
  e.dispatch(tv, { type: 'nextRound' });
  e.dispatch(tv, { type: 'nextRound' });
  assert.deepStrictEqual(e.state.final.order, ['b', 'a']);
  e.dispatch(as('b'), { type: 'removeTheme', i: 0 });
  e.dispatch(as('a'), { type: 'removeTheme', i: 1 });
  e.dispatch(as('a'), { type: 'stake', amount: 500 });
  assert.strictEqual(e.view(as('b')).final.yourStake, undefined);
  assert.throws(() => e.dispatch(as('b'), { type: 'stake', amount: 301 }));
  e.dispatch(as('b'), { type: 'stake', amount: 300 });
  assert.strictEqual(e.view(tv).final.answer, undefined);
  e.dispatch(as('a'), { type: 'submit', text: 'Андерсен' });
  e.dispatch(as('b'), { type: 'submit', text: 'Гримм' });
  e.dispatch(tv, { type: 'finalJudge', correct: false });
  e.dispatch(tv, { type: 'finalNext' });
  e.dispatch(tv, { type: 'finalJudge', correct: true });
  e.dispatch(tv, { type: 'finalNext' });
  assert.strictEqual(e.state.phase, 'gameOver');
  assert.deepStrictEqual(scores(e), [1000, 0, -100]);
});

test('ответ не попадает на телефоны и общий экран до раскрытия', () => {
  const e = setup('host');
  e.dispatch(tv, { type: 'pick', t: 0, i: 0 });
  assert.strictEqual(e.view(as('a')).q.answer, undefined);
  assert.strictEqual(e.view(tv, { hostConnected: true }).q.answer, undefined);
  assert.ok(e.view({ role: 'host' }).q.answer);
});
