let S = null;
let lobby = null;
let hadHost = false;
let overlay = null; // 'missed' | 'scores'
let peeked = false;
let lastMedia = '';

const net = connect({
  hello: () => ({ role: 'tv' }),
  onMessage: (m) => {
    if (m.type === 'sound') playSound(m.name);
    if (m.type !== 'state') return;
    const before = S?.phase;
    S = m.state;
    if (S.phase !== before) peeked = false;
    if (S.phase === 'lobby' && (before !== 'lobby' || S.hostOnline !== hadHost)) loadLobby(); else render();
    hadHost = S.hostOnline;
    if (inRound()) splash();
    if (before !== S.phase && (S.phase === 'cat' || S.phase === 'auction')) {
      flash(S.phase === 'cat' ? '<span>🐱</span><h2>Кот в мешке</h2>' : '<span>🔨</span><h2>Аукцион</h2>', 2600, 'special');
    }
    if (S.phase === 'gameOver' && before && before !== 'gameOver') confetti();
  },
});
let shownRound = null;
const inRound = () => S.phase === 'board' && shownRound !== S.roundIndex;
function splash() {
  shownRound = S.roundIndex;
  flash(`<h2>${esc(S.roundTitle)}</h2>${S.board.map((t, i) => `<p style="animation-delay:${1 + i * 0.7}s">${esc(t.name)}</p>`).join('')}`, 3000 + S.board.length * 700);
}
function flash(html, ms, cls = '') {
  $('#splash')?.remove();
  const el = document.body.appendChild(document.createElement('div'));
  Object.assign(el, { id: 'splash', className: cls, innerHTML: html, onclick: () => el.remove() });
  setTimeout(() => el.remove(), ms);
}
function confetti() {
  for (let i = 0; i < 120; i++) {
    const c = document.body.appendChild(document.createElement('i'));
    c.className = 'confetti';
    c.style.cssText = `left:${Math.random() * 100}vw;background:hsl(${i * 47},90%,60%);animation-delay:${Math.random() * 3}s`;
    setTimeout(() => c.remove(), 8000);
  }
}
const act = (type, extra = {}) => net.send({ type, ...extra });

async function loadLobby() {
  lobby = await (await fetch('/api/lobby')).json();
  render();
}

const btn = (label, action, cls = '', extra = {}) =>
  `<button class="${cls}" data-act="${action}" data-x='${esc(JSON.stringify(extra))}'>${label}</button>`;

function render() {
  const before = document.body.dataset.phase;
  document.body.dataset.phase = S?.phase || '';
  if (!S || (S.phase === 'lobby' && !lobby)) return;
  const inGame = S.phase !== 'lobby';
  $('#title').textContent = !inGame ? 'Своя Игра' : S.final ? 'Финал' : S.roundTitle;
  $('#tools').innerHTML = inGame ? [
    S.phase === 'board' || S.phase === 'roundEnd' ? btn('Следующий раунд →', 'nextRound') : '',
    ['cat', 'auction', 'reading', 'buzz', 'answer'].includes(S.phase) ? btn('Пропустить вопрос', 'skip') : '',
    S.canUndo ? btn('↶ Отменить', 'undo') : '',
    btn('Без ответа', 'missed'), btn('Очки', 'scores'), btn('Новая игра', 'newGame'),
  ].join('') : '<a href="/editor.html"><button>✎ Редактор вопросов</button></a>';
  const stage = { lobby: viewLobby, board: viewBoard, roundEnd: viewRoundEnd, finalThemes: viewThemes, finalStakes: viewStakes, finalAnswer: viewFinalAnswer, finalReveal: viewFinalReveal, gameOver: viewOver }[S.phase] || viewQuestion;
  // медиа живёт отдельно, чтобы не перезапускаться при каждом обновлении
  const src = S.q?.audio || S.final?.audio || '';
  if (src !== lastMedia) {
    lastMedia = src;
    $('#sound')?.remove();
    if (src) {
      const a = document.body.appendChild(new Audio(src));
      a.id = 'sound';
      a.play().catch(() => {});
    }
  }
  if (!['reading', 'reveal'].includes(S.phase) && S.phase !== before) $('#sound')?.pause();
  if (S.phase === 'lobby' && document.activeElement?.closest('.lobby')) {
    // не сбивать поле, которое сейчас редактируют
    const tmp = document.createElement('div');
    tmp.innerHTML = viewLobby();
    $('#joined').innerHTML = tmp.querySelector('#joined').innerHTML;
  } else {
    const open = $('#main details')?.open;
    $('#main').innerHTML = stage();
    if (open) $('#main details').open = true;
    if (before === S.phase) $('#main .board')?.classList.add('still');
    if (before === S.phase) $('#main .stage')?.classList.add('same');
  }
  renderPlayers();
  renderOverlay();
}

const face = (i) => (i?.startsWith('data:') ? `<img src="${esc(i)}" alt="">` : esc(i || ''));

function renderPlayers() {
  const answering = S.q?.answerer || (S.phase === 'finalReveal' ? S.final.current.id : null);
  const choosing = S.phase === 'board' ? S.chooser : S.phase === 'auction' ? S.auction.turn : null;
  $('#players').innerHTML = S.phase === 'lobby' ? '' : S.players.map((p) => `
    <div class="player ${p.id === answering ? 'answering' : ''} ${p.id === choosing ? 'choosing' : ''} ${S.q?.excluded.includes(p.id) ? 'out' : ''} ${S.online.includes(p.id) ? '' : 'off'}"
      data-act="adjust" data-x='${esc(JSON.stringify({ id: p.id }))}' title="Нажмите, чтобы поправить счёт">
      <div class="ava">${face(p.icon)}</div><div class="desk"><b>${esc(p.name)}</b><div class="score ${p.score < 0 ? 'minus' : ''}">${p.score}</div></div>
    </div>`).join('');
}

function viewLobby() {
  const s = S.settings;
  const num = (key, label, scale = 1) => `<label class="field">${label}<input type="number" data-set="${key}" data-scale="${scale}" value="${s[key] / scale}"></label>`;
  const judge = s.mode !== 'host' ? '' : S.hostOnline ? btn('Сменить ведущего', 'resetJudge')
    : lobby.hostQr ? `<div>Ведущий</div><img src="${lobby.hostQr}" alt="QR ведущего">` : btn('Новый код ведущего', 'resetJudge');
  return `<div class="lobby home">
    <div class="logo">Своя игра</div>
    <div class="card">
      <h2>Игроки</h2>
      <img src="${lobby.qr}" alt="QR-код">
      <div id="joined"><div class="row">${S.players.map((p) => btn(`${face(p.icon)} ${esc(p.name)} ✕`, 'removePlayer', 'chip', { id: p.id })).join('') || '<span class="mute">Ждём игроков</span>'}</div></div>
    </div>
    <div class="card">
      <h2>Игра</h2>
      <label class="field">Вопросы<select data-pack>${lobby.packs.map((p) => `<option value="${esc(p.id)}" ${p.id === S.packId ? 'selected' : ''}>${esc(p.title)}</option>`).join('')}</select></label>
      <label class="field">Судья<select data-set="mode">
        <option value="auto" ${s.mode === 'auto' ? 'selected' : ''}>За компьютером</option>
        <option value="host" ${s.mode === 'host' ? 'selected' : ''}>С телефоном</option></select></label>
      ${judge}
      <button class="gold start" data-act="start" ${S.players.length ? '' : 'disabled'}>Начать игру</button>
      <details><summary>Ещё</summary>
        ${btn('Случайная игра', 'random')}
        <label class="field">Загрузить игру<input type="file" accept=".siq,.json,.txt" data-siq></label>
        <a class="gold-text" href="/format.txt" target="_blank">Формат файла</a>
        ${num('buzzSeconds', 'Секунд, чтобы нажать')}${num('answerSeconds', 'Секунд на ответ')}${num('falseStartMs', 'Фальстарт, с', 1000)}${num('finalSeconds', 'Секунд на финал')}
      </details>
    </div>
  </div>`;
}

function viewBoard() {
  const n = Math.max(1, ...S.board.map((t) => t.cells.length));
  return `<div class="turn">Выбирает <b class="gold-text">${nameOf(S, S.chooser)}</b></div>
    <div class="board" style="--n:${n}">${S.board.map((t, ti) => `<div class="line"><div class="theme">${esc(t.name)}</div>${
    t.cells.map((c, i) => `<button class="cell" data-act="pick" data-x='{"t":${ti},"i":${i}}' ${c.used ? 'disabled' : ''}>${c.value}</button>`).join('')}</div>`).join('')}</div>`;
}

function viewQuestion() {
  const q = S.q;
  const tag = q.type === 'cat' ? '<div class="tag">🐱 КОТ В МЕШКЕ</div>' : q.type === 'auction' ? '<div class="tag">ВОПРОС-АУКЦИОН</div>' : '';
  let body = `${tag}<div class="big gold-text">${esc(q.theme)} · ${q.price}</div>`;
  if (S.phase === 'cat') {
    body += `<div class="big">${nameOf(S, S.chooser)}, кому отдаёте кота?</div>
      <div class="row actions">${S.players.filter((p) => p.id !== S.chooser).map((p) => btn(esc(p.name), 'giveCat', 'gold', { to: p.id })).join('')}</div>`;
    if (q.only) body = `${tag}<div class="big">${nameOf(S, q.only)}, выберите цену</div><div class="row actions">${q.prices.map((v) => btn(v, 'catPrice', 'gold', { price: v })).join('')}</div>`;
  } else if (S.phase === 'auction') {
    const a = S.auction;
    body += `<div class="big">${a.leader ? `Ставка <b class="gold-text">${a.highest}</b> · ${nameOf(S, a.leader)}` : 'Торги начинаются'}</div>
      <div class="big">Слово: <b>${nameOf(S, a.turn)}</b></div>
      <div class="row actions">
        ${a.min <= a.max ? `<input id="bid" type="number" step="100" value="${a.min}" style="width:150px">${btn('Ставлю', 'bid', 'gold')}` : ''}
        ${a.max > a.highest ? btn(`Ва-банк (${a.max})`, 'bid', 'bad', { allIn: true }) : ''}
        ${a.leader ? btn('Пас', 'bid', '', { pass: true }) : ''}</div>`;
  } else {
    if (q.image) body += `<img src="${esc(q.image)}" alt="">`;
    body += `<div class="question">${esc(q.text)}</div>`;
    if (q.audio) body += `<div class="row actions">${btn('🔁 Повторить мелодию', 'replay')}</div>`;
    if (S.phase === 'reading') {
      body += `<div class="mute big">${q.only ? `Отвечает ${nameOf(S, q.only)}` : ''}</div>`;
      body += `<div class="row actions">${btn('Открыть кнопки', 'openBuzz', 'gold')}</div>`;
    }
    if (S.phase === 'buzz') body += `<div class="big">ЖМИТЕ КНОПКУ!</div>${timerBar(S.timer)}`;
    if (S.phase === 'answer') {
      body += `<div class="big">Отвечает <b class="gold-text">${nameOf(S, q.answerer)}</b></div>${timerBar(S.timer)}`;
      if (q.peeked) body += `<div class="answer">${esc(q.answer)}</div>`;
      else if (S.settings.mode === 'auto') body += `<div class="row actions">${btn('Открыть ответ', 'showAnswer')}</div>`;
      body += `<div class="row actions">${btn('Верно (Y)', 'judge', 'ok', { correct: true })}${btn('Неверно (N)', 'judge', 'bad', { correct: false })}</div>`;
    }
    if (q.answer && S.phase !== 'reveal' && !q.peeked) {
      body += peeked ? `<div class="answer">${esc(q.answer)}</div>` : `<div class="row actions">${btn('Подсмотреть ответ', 'peek')}</div>`;
    }
    body += q.attempts.map((a) => `<div class="big">${a.correct ? '✅' : '❌'} ${esc(a.name)}${a.text ? `: «${esc(a.text)}»` : ''}</div>`).join('');
    if (S.phase === 'reveal') {
      body += `<div class="answer">Ответ: ${esc(q.answer)}</div>${q.comment ? `<div class="big mute">${esc(q.comment)}</div>` : ''}
        <div class="row actions">${btn('Дальше (пробел)', 'continue', 'gold')}</div>`;
    }
  }
  return `<div class="stage ${S.phase === 'buzz' ? 'open' : ''}">${body}</div>`;
}

const viewRoundEnd = () => `<div class="stage"><div class="winner">Раунд сыгран</div>
  <div class="row actions">${btn(S.roundIndex + 1 < S.roundCount ? 'Следующий раунд' : 'К финалу', 'nextRound', 'gold')}</div></div>`;

const viewThemes = () => `<div class="stage"><div class="big">Убирает тему: <b class="gold-text">${nameOf(S, S.final.turn)}</b></div>
  <div class="themes">${S.final.themes.map((t, i) => `<button data-act="removeTheme" data-x='{"i":${i}}' ${t.removed ? 'disabled' : ''}>${esc(t.name)}</button>`).join('')}</div></div>`;

const waiting = (done) => `<div class="row">${S.final.order.map((id) => `<div class="big card">${nameOf(S, id)} ${done.includes(id) ? '✅' : '…'}</div>`).join('')}</div>`;

const viewStakes = () => `<div class="stage"><div class="winner">${esc(S.final.theme)}</div>
  <div class="big">Сделайте ставки на телефонах. Их никто не видит.</div>${waiting(S.final.staked)}</div>`;

const viewFinalAnswer = () => `<div class="stage"><div class="big gold-text">${esc(S.final.theme)}</div>
  ${S.final.image ? `<img src="${esc(S.final.image)}" alt="">` : ''}<div class="question">${esc(S.final.text)}</div>
  <div class="mute">Напишите ответ на телефоне</div>${timerBar(S.timer)}${waiting(S.final.answered)}
  <div class="row actions">${btn('Закончить приём ответов', 'endFinalAnswer')}</div></div>`;

function viewFinalReveal() {
  const f = S.final;
  const c = f.current;
  const hostMode = S.settings.mode === 'host';
  return `<div class="stage"><div class="question">${esc(f.text)}</div>
    <div class="big">${nameOf(S, c.id)}: <b class="gold-text">${c.answer ? `«${esc(c.answer)}»` : 'нет ответа'}</b></div>
    <div class="big">${c.verdict === null ? 'Решает судья' : c.verdict ? '✅ Верно' : '❌ Неверно'}</div>
    ${f.answer ? (peeked ? `<div class="answer">${esc(f.answer)}</div>` : btn('Подсмотреть ответ', 'peek')) : ''}
    <div class="row actions">${btn('Верно (Y)', 'finalJudge', 'ok', { correct: true })}
      ${btn('Неверно (N)', 'finalJudge', 'bad', { correct: false })}
      ${c.verdict === null ? '' : btn('Показать ставку →', 'finalNext', 'gold')}</div>
    ${f.shown.map((x) => `<div class="big mute">${nameOf(S, x.id)}: ставка ${x.stake}, ${x.correct ? '+' : '−'}${x.stake}</div>`).join('')}</div>`;
}

function viewOver() {
  const top = Math.max(...S.players.map((p) => p.score));
  const best = S.players.filter((p) => p.score === top);
  const f = S.final;
  return `<div class="stage"><div class="big">${best.length > 1 ? 'Ничья!' : 'Победитель'}</div>
    <div class="winner">${best.map((p) => esc(p.name)).join(' и ')}</div>
    <div class="big">С Новым годом! 🎄</div>
    ${f?.answer ? `<div class="answer">Ответ финала: ${esc(f.answer)}</div>` : ''}
    ${f ? f.shown.map((x) => `<div class="big mute">${nameOf(S, x.id)}: «${esc(x.answer)}», ставка ${x.stake} ${x.correct ? '✅' : '❌'}</div>`).join('') : ''}
    <div class="row actions">${btn('📖 Разбор всех вопросов', 'review')}${best.length > 1 ? btn('Перестрелка', 'shootout', 'gold') : ''}${btn('Сыграть ещё', 'newGame', 'gold')}</div></div>`;
}

function renderOverlay() {
  const o = $('#overlay');
  o.classList.toggle('hidden', !overlay);
  if (!overlay) return;
  const rows = overlay === 'missed'
    ? S.missed.map((q) => `<div class="item"><b class="gold-text">${esc(q.theme)} · ${q.value}</b><p>${esc(q.question)}</p><div class="answer" style="font-size:20px">${esc(q.answer)}</div>${q.comment ? `<div class="mute">${esc(q.comment)}</div>` : ''}</div>`).join('') || '<p>Таких вопросов пока нет</p>'
    : [...S.players].sort((a, b) => b.score - a.score).map((p, i) => `<div class="item">${i + 1}. <b>${esc(p.name)}</b> <span class="gold-text">${p.score}</span></div>`).join('');
  if (overlay === 'review') {
    o.innerHTML = `<h1>Разбор игры</h1><div class="list">${S.log.map((q) => `<div class="item"><b class="gold-text">${esc(q.theme)} · ${q.value}</b><p>${esc(q.question)}</p><div class="answer" style="font-size:20px">${esc(q.answer)}</div>${q.comment ? `<p>${esc(q.comment)}</p>` : ''}<div class="mute">${q.attempts.map((a) => `${a.correct ? '✅' : '❌'} ${esc(a.name)}${a.text ? `: ${esc(a.text)}` : ''}`).join('<br>') || 'Никто не ответил'}</div></div>`).join('')}</div>${btn('Вернуться (Esc)', 'close', 'gold')}`;
    return;
  }
  o.innerHTML = `<h1>${overlay === 'missed' ? 'Вопросы без ответа' : 'Счёт'}</h1><div class="list">${rows}</div>${btn('Вернуться (Esc)', 'close', 'gold')}`;
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const action = el.dataset.act;
  const x = JSON.parse(el.dataset.x || '{}');
  if (['missed', 'scores', 'review'].includes(action)) { overlay = action; return renderOverlay(); }
  if (action === 'close') { overlay = null; return renderOverlay(); }
  if (action === 'random') return fetch('/api/random', { method: 'POST' }).then(loadLobby);
  if (action === 'replay') { const a = $('#sound'); if (a) { a.currentTime = 0; a.play(); } return; }
  if (action === 'peek') { peeked = true; return render(); }
  if (action === 'newGame' && S.phase !== 'gameOver' && !confirm('Начать заново? Текущий счёт пропадёт.')) return;
  if (action === 'adjust') {
    // prompt() в Electron не работает, поэтому своё окошко
    const o = $('#overlay');
    o.classList.remove('hidden');
    o.innerHTML = `<h1>${nameOf(S, x.id)}: поправить счёт</h1><div class="row">${[-500, -100, 100, 500].map((d) => btn(d > 0 ? `+${d}` : d, 'delta', '', { id: x.id, delta: d })).join('')}</div><p>${btn('Готово', 'close', 'gold')}</p>`;
    return;
  }
  if (action === 'delta') return act('adjust', x);
  if (action === 'bid' && !x.pass && !x.allIn) x.amount = Number($('#bid').value);
  act(action, x);
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.siq !== undefined) {
    fetch('/api/siq', { method: 'POST', body: el.files[0] }).then(async (r) => {
      if (!r.ok) return alert(await r.text());
      const x = await r.json();
      await loadLobby();
      alert(`Загружен «${x.title}». Пропущено вопросов (видео и пустые): ${x.skipped}`);
    });
    return;
  }
  if (el.dataset.pack !== undefined) act('selectPack', { id: el.value });
  if (el.dataset.set) act('settings', { [el.dataset.set]: el.dataset.set === 'mode' ? el.value : Number(el.value) * Number(el.dataset.scale) });
  el.blur();
});

document.addEventListener('keydown', (e) => {
  if (!S || e.repeat || e.target.matches('input,select,textarea')) return;
  if (e.key === 'Escape') { overlay = null; return renderOverlay(); }
  if (overlay) return;
  if (e.code === 'Space') {
    e.preventDefault();
    if (S.phase === 'reading') act('openBuzz');
    if (S.phase === 'reveal') act('continue');
  }
  const yes = e.code === 'KeyY';
  if (yes || e.code === 'KeyN') {
    if (S.phase === 'answer') act('judge', { correct: yes });
    if (S.phase === 'finalReveal') act('finalJudge', { correct: yes });
  }
});
