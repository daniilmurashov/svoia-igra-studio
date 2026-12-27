// Телефон игрока и пульт ведущего.
const store = {
  get: (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* приватный режим */ } },
};
let name = store.get('si_name');
let token = store.get('si_token');
const judgeKey = new URLSearchParams(location.hash.slice(1)).get('judge') || store.get('si_judge');
if (judgeKey) store.set('si_judge', judgeKey);
let pin = judgeKey;
const device = store.get('si_device') || String(Math.random()).slice(2) + Date.now();
store.set('si_device', device);
let S = null;
let draft = '';
let draftKey = '';
let lockedUntil = 0;

const net = connect({
  hello: () => (pin ? { role: 'host', key: pin, device } : name ? { role: 'player', name, token, icon: store.get('si_icon') } : null),
  onMessage: (m) => {
    if (m.type === 'welcome') { token = m.token; name = m.name; store.set('si_token', token); store.set('si_name', name); }
    if (m.type === 'error' && !S) { if (pin) store.set('si_judge', ''); pin = ''; join(); }
    if (m.type !== 'state') return;
    const prev = S;
    S = m.state;
    // игрока удалили в лобби
    if (S.role === 'player' && !S.players.some((p) => p.id === S.you)) { name = ''; S = null; return join(); }
    if (S.q?.answerer === S.you && prev?.q?.answerer !== S.you) navigator.vibrate?.(200);
    render();
  },
});
const act = (type, extra = {}) => net.send({ type, ...extra });
const button = (label, type, cls = '', extra = {}) => `<button class="${cls}" data-act="${type}" data-x='${esc(JSON.stringify(extra))}'>${label}</button>`;

function join() {
  $('#me').textContent = '';
  $('#score').textContent = '';
  $('#app').innerHTML = `<h2>Как вас зовут?</h2><input id="name" maxlength="16" placeholder="Например: Мама" value="${esc(store.get('si_name'))}">
    <button class="gold" data-act="join">Войти в игру</button>
    <div>Ваш значок</div><select id="icon">${['🦊','🐼','🦉','🐯','🐸','🐙','🦁','🐧','🎅','⛄'].map((x) => `<option>${x}</option>`).join('')}</select>
    <div>или фото</div><input id="photo" type="file" accept="image/*">`;
  $('#icon').selectedIndex = Math.floor(Math.random() * $('#icon').length);
}

function answerForm(label) {
  return `<div class="big">${label}</div><input id="draft" autocomplete="off" autocorrect="off" value="${esc(draft)}" placeholder="Ваш ответ" enterkeyhint="send">
    <button class="gold" data-act="submit">Ответить</button>`;
}

function render() {
  const me = S.players.find((p) => p.id === S.you);
  const host = S.role === 'host';
  $('#me').textContent = host ? 'Ведущий' : me.name;
  $('#score').textContent = host ? '' : me.score;
  const key = `${S.phase}:${S.q?.text}:${S.q?.answerer}`;
  if (key !== draftKey) { draftKey = key; draft = ''; }
  const focused = document.activeElement?.id;
  $('#app').innerHTML = host ? hostView() : playerView(me);
  if (focused && document.getElementById(focused)) document.getElementById(focused).focus();
}

function chooser() {
  return `<div class="big">Выберите вопрос</div>${S.board.map((t, ti) => `<div style="width:100%"><div class="gold-text">${esc(t.name)}</div>
    <div class="row">${t.cells.map((c, i) => `<button style="min-width:0;padding:10px" data-act="pick" data-x='{"t":${ti},"i":${i}}' ${c.used ? 'disabled' : ''}>${c.value}</button>`).join('')}</div></div>`).join('')}`;
}

function auctionControls() {
  const a = S.auction;
  return `<div>${a.leader ? `Ставка ${a.highest}: ${nameOf(S, a.leader)}` : 'Ваше первое слово'}</div>
    ${a.min <= a.max ? `<input id="draft" type="number" inputmode="numeric" value="${esc(draft || a.min)}">${button('Ставлю', 'bid', 'gold')}` : ''}
    ${a.max > a.highest ? button(`Ва-банк (${a.max})`, 'bid', 'bad', { allIn: true }) : ''}
    ${a.leader ? button('Пас', 'bid', '', { pass: true }) : ''}`;
}
const catControls = () => `<div class="big">Кому отдать кота?</div>${S.players.filter((p) => p.id !== S.chooser).map((p) => button(esc(p.name), 'giveCat', 'gold', { to: p.id })).join('')}`;
const priceControls = () => `<div class="big">Выберите цену</div>${S.q.prices.map((v) => button(v, 'catPrice', 'gold', { price: v })).join('')}`;
const themeControls = () => `<div class="big">Уберите одну тему</div>${S.final.themes.map((t, i) => (t.removed ? '' : button(esc(t.name), 'removeTheme', '', { i }))).join('')}`;

function buzzer() {
  const q = S.q;
  const mine = q?.answerer === S.you;
  const out = q && (q.excluded.includes(S.you) || (q.only && q.only !== S.you));
  let status = S.phase === 'reading' ? 'Ждите' : S.phase === 'buzz' ? 'ЖМИ!' : '';
  if (q?.answerer) status = mine ? 'ВЫ ПЕРВЫЙ! Отвечайте вслух' : `Отвечает ${nameOf(S, q.answerer)}`;
  if (out) status = q.only ? `Вопрос для: ${nameOf(S, q.only)}` : 'Вы уже отвечали';
  const cls = mine ? 'mine' : S.phase === 'buzz' && !out ? 'open' : '';
  return `<div class="q mute">${q ? `${esc(q.theme)} · ${q.price}` : ''}</div><button id="buzz" class="${cls} ${Date.now() < lockedUntil ? 'locked' : ''}">ОТВЕТ</button><div class="big">${status}</div>`;
}

function playerView(me) {
  const turn = (id) => `<div class="big">Ход: ${nameOf(S, id)}</div>`;
  switch (S.phase) {
    case 'lobby': return '<div class="big">Вы в игре ✓</div><div class="mute">Ждём начала. Отключите автоблокировку экрана.</div>';
    case 'board': return S.chooser === me.id ? chooser() : turn(S.chooser);
    case 'cat': if (S.q.only) return S.q.only === me.id ? priceControls() : turn(S.q.only);
      return S.chooser === me.id ? catControls() : turn(S.chooser);
    case 'auction': return S.auction.turn === me.id ? auctionControls() : turn(S.auction.turn);
    case 'reading': return buzzer();
    case 'buzz': return buzzer();
    case 'answer':
      return buzzer();
    case 'reveal': return `<div class="answer">${esc(S.q.answer)}</div>`;
    case 'roundEnd': return '<div class="big">Раунд сыгран</div>';
    case 'finalThemes': return !S.final.order.includes(me.id) ? '<div class="big">В финале только игроки с плюсом на счету</div>'
      : S.final.turn === me.id ? themeControls() : turn(S.final.turn);
    case 'finalStakes':
      if (!S.final.order.includes(me.id)) return '<div class="big">Болеем за финалистов</div>';
      return S.final.yourStake ? `<div class="big">Ставка принята: ${S.final.yourStake}</div>`
        : `<div class="big">${esc(S.final.theme)}</div><div>Ставка от 1 до ${me.score}</div><input id="draft" type="number" inputmode="numeric" value="${esc(draft)}">${button('Поставить', 'stake', 'gold')}`;
    case 'finalAnswer':
      if (!S.final.order.includes(me.id)) return '<div class="big">Болеем за финалистов</div>';
      return S.final.yourAnswer !== undefined ? '<div class="big">Ответ принят ✓</div>'
        : `<div class="q">${esc(S.final.text)}</div>${timerBar(S.timer)}${answerForm('')}`;
    case 'finalReveal': return `<div class="big">Смотрите на экран</div>`;
    default: return '<div class="big">Игра окончена. С Новым годом! 🎄</div>';
  }
}

function hostView() {
  const q = S.q;
  const f = S.final;
  const card = q?.text ? `<div class="mute">${esc(q.theme)} · ${q.price}</div><div class="q">${esc(q.text)}</div><div class="answer">${esc(q.answer)}</div>
    ${q.accept?.length ? `<div class="mute">Засчитать также: ${esc(q.accept.join(', '))}</div>` : ''}<div class="mute">${esc(q.comment)}</div>` : '';
  const verdict = (type) => `${button('Верно', type, 'ok', { correct: true })}${button('Неверно', type, 'bad', { correct: false })}`;
  switch (S.phase) {
    case 'lobby': return '<div class="big">Вы ведущий ✓</div>';
    case 'board': return chooser();
    case 'cat': return card + (q.only ? priceControls() : catControls());
    case 'auction': return `${card}<div class="big">Слово: ${nameOf(S, S.auction.turn)}</div>${auctionControls()}`;
    case 'reading': return card + button('Вопрос дочитан', 'openBuzz', 'gold') + button('Пропустить', 'skip');
    case 'buzz': return `${card}<div class="big">Ждём нажатия</div>${button('Пропустить', 'skip')}`;
    case 'answer': return `${card}<div class="big">Отвечает ${nameOf(S, q.answerer)}</div>${verdict('judge')}`;
    case 'reveal': return card + button('Дальше', 'continue', 'gold') + button('↶ Отменить решение', 'undo');
    case 'roundEnd': return button('Следующий раунд', 'nextRound', 'gold');
    case 'finalThemes': return themeControls();
    case 'finalStakes': return '<div class="big">Игроки делают ставки</div>';
    case 'finalAnswer': return `<div class="q">${esc(f.text)}</div><div class="answer">${esc(f.answer)}</div>${button('Закончить приём', 'endFinalAnswer')}`;
    case 'finalReveal': return `<div class="answer">${esc(f.answer)}</div><div class="big">${nameOf(S, f.current.id)}: «${esc(f.current.answer)}»</div>
      ${verdict('finalJudge')}${f.current.verdict === null ? '' : button(`${f.current.verdict ? 'Верно' : 'Неверно'}. Дальше →`, 'finalNext', 'gold')}`;
    default: return '<div class="big">Игра окончена 🎄</div>';
  }
}

// кнопка реагирует в момент касания, а не после отпускания пальца
document.addEventListener('pointerdown', (e) => {
  if (e.target.id !== 'buzz' || !S || Date.now() < lockedUntil) return;
  e.preventDefault();
  if (S.phase === 'reading' && !S.q.only) {
    const ms = S.settings.falseStartMs;
    lockedUntil = Date.now() + ms;
    e.target.classList.add('locked');
    setTimeout(() => $('#buzz')?.classList.remove('locked'), ms);
  }
  navigator.vibrate?.(60);
  act('buzz');
});

document.addEventListener('input', (e) => { if (e.target.id === 'draft') draft = e.target.value; });
document.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('[data-act="submit"],[data-act="join"]')?.click(); });

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const type = el.dataset.act;
  const x = JSON.parse(el.dataset.x || '{}');
  if (type === 'join') {
    name = $('#name').value.trim();
    const file = $('#photo').files[0];
    if (file) {
      createImageBitmap(file).then((img) => {
        const c = Object.assign(document.createElement('canvas'), { width: 96, height: 96 });
        const side = Math.min(img.width, img.height);
        c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 96, 96);
        store.set('si_icon', c.toDataURL('image/jpeg', 0.7));
        net.hello();
      });
      return;
    }
    store.set('si_icon', $('#icon').value);
    if (name) net.hello();
    return;
  }
  if (type === 'submit') { x.text = $('#draft').value.trim(); if (!x.text) return; }
  if (type === 'stake' || (type === 'bid' && !x.pass && !x.allIn)) x.amount = Number($('#draft').value);
  act(type, x);
});

if (!name) join();
