let id = '';
let pack = null;
let dirty = false;
let mediaTarget = null;
const open = new Set();

async function api(url, options) {
  const r = await fetch(url, options);
  if (!r.ok) { const msg = await r.text(); toast(msg); throw new Error(msg); }
  return r.json();
}
const newId = () => `set-${Date.now().toString(36)}`;
const question = (value) => ({ value, type: 'normal', question: '', answer: '', accept: [] });
const theme = (round) => ({ name: 'Новая тема', questions: [1, 2, 3, 4, 5].map((n) => question(n * 100 * (round + 1))) });
const blank = () => ({ title: 'Новый набор', rounds: [0, 1, 2].map((r) => ({ title: `${'I'.repeat(r + 1)} раунд`, themes: [theme(r)] })), final: { themes: [{ name: 'Тема финала', question: '', answer: '' }] } });

function mark(value = true) {
  dirty = value;
  $('#status').textContent = value ? 'Есть несохранённые изменения' : 'Сохранено ✓';
}

async function loadList(select) {
  const list = await api('/api/packs');
  if (!list.length) { id = newId(); pack = blank(); await save(); return loadList(id); }
  $('#packs').innerHTML = list.map((p) => `<option value="${esc(p.id)}">${esc(p.title)}</option>`).join('');
  id = select && list.some((p) => p.id === select) ? select : list[0].id;
  pack = await api(`/api/packs/${encodeURIComponent(id)}`);
  if (pack.sealed && !confirm(`«${pack.title}» — набор-сюрприз. Показать вопросы и ответы?`)) {
    const other = list.find((p) => p.id !== id);
    if (!other) { location.href = '/tv.html'; return; }
    return loadList(other.id);
  }
  $('#packs').value = id;
  open.clear();
  mark(false);
  render();
}

async function save() {
  const res = await api(`/api/packs/${encodeURIComponent(id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pack) });
  $('#problems').textContent = res.problems.length ? `Набор сохранён, но играть пока нельзя:\n${res.problems.join('\n')}\n\n` : '';
  const option = [...$('#packs').options].find((o) => o.value === id);
  if (option) option.textContent = res.pack.title;
  mark(false);
}

const field = (path, value, attrs = '') => `<input data-path="${path}" value="${esc(value)}" ${attrs}>`;
const area = (path, value) => `<textarea data-path="${path}">${esc(value)}</textarea>`;
const mediaRow = (path, q, kind, label) => `<span>${label}</span><div class="row" style="justify-content:flex-start">
  ${q[kind] ? (kind === 'image' ? `<img src="${esc(q[kind])}" style="max-height:80px">` : `<audio src="${esc(q[kind])}" controls></audio>`) : ''}
  <button data-do="media" data-path="${path}.${kind}" data-kind="${kind}">Выбрать файл</button>
  ${q[kind] ? `<button data-do="clear" data-path="${path}.${kind}">Убрать</button>` : ''}</div>`;

function fields(path, q, isFinal) {
  return `<div class="grid">
    ${isFinal ? '' : `<span>Стоимость</span>${field(`${path}.value`, q.value, 'type="number" step="100"')}
    <span>Тип</span><select data-path="${path}.type">${[['normal', 'Обычный'], ['cat', 'Кот в мешке'], ['auction', 'Аукцион']].map(([v, l]) => `<option value="${v}" ${q.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`}
    ${q.type === 'cat' ? `<span>Тема кота</span>${field(`${path}.catTheme`, q.catTheme || '', 'placeholder="можно оставить пустым"')}
    <span>Цена кота</span>${field(`${path}.catValue`, q.catValue || '', 'type="number" placeholder="как у клетки"')}` : ''}
    <span>Вопрос</span>${area(`${path}.question`, q.question)}
    <span>Ответ</span>${field(`${path}.answer`, q.answer)}
    <span>Тоже засчитать</span>${field(`${path}.accept`, [].concat(q.accept || []).join('; '), 'placeholder="через ; например: Чайковский; П. И. Чайковский"')}
    <span>Комментарий</span>${field(`${path}.comment`, q.comment || '', 'placeholder="показывается вместе с ответом"')}
    ${mediaRow(path, q, 'image', 'Картинка')}${mediaRow(path, q, 'audio', 'Звук')}
  </div>`;
}

const del = (path, label = '✕') => `<button data-do="remove" data-path="${path}">${label}</button>`;
const details = (path, head, empty, body) => `<details data-key="${path}" ${open.has(path) ? 'open' : ''}><summary class="${empty ? 'empty' : ''}">${head}</summary>${body}</details>`;

function render() {
  const y = scrollY;
  $('#editor').innerHTML = `
    <div class="head">${field('title', pack.title, 'placeholder="Название набора"')}</div>
    ${pack.rounds.map((r, ri) => `<section><div class="head">${field(`rounds.${ri}.title`, r.title)}${del(`rounds.${ri}`, 'Удалить раунд')}</div>
      ${r.themes.map((t, ti) => {
    const tp = `rounds.${ri}.themes.${ti}`;
    return `<div class="theme"><div class="head">${field(`${tp}.name`, t.name)}${del(tp, 'Удалить тему')}</div>
          ${t.questions.map((q, qi) => {
    const p = `${tp}.questions.${qi}`;
    return details(p, `<b>${q.value}</b><span>${esc(q.question || 'Пустой вопрос')}</span>`, !q.question || !q.answer, `${fields(p, q)}${del(p, 'Удалить вопрос')}`);
  }).join('')}
          <button data-do="addQuestion" data-path="${tp}.questions">+ Вопрос</button></div>`;
  }).join('')}
      <button data-do="addTheme" data-path="rounds.${ri}.themes" data-round="${ri}">+ Тема</button></section>`).join('')}
    <p><button data-do="addRound">+ Раунд</button></p>
    <section><h2 class="gold-text">Финал</h2>
      ${pack.final.themes.map((t, i) => {
    const p = `final.themes.${i}`;
    return `<div class="theme"><div class="head">${field(`${p}.name`, t.name)}${del(p)}</div>${details(p, `<span>${esc(t.question || 'Пустой вопрос')}</span>`, !t.question || !t.answer, fields(p, t, true))}</div>`;
  }).join('')}
      <button data-do="addFinal">+ Тема финала</button></section>`;
  scrollTo(0, y);
}

const locate = (path) => {
  const keys = path.split('.');
  const last = keys.pop();
  return [keys.reduce((o, k) => o[k], pack), last];
};

document.addEventListener('input', (e) => {
  const path = e.target.dataset.path;
  if (!path) return;
  const [obj, key] = locate(path);
  obj[key] = e.target.type === 'number' ? Number(e.target.value) : e.target.value;
  mark();
});
document.addEventListener('change', (e) => { if (/\.type$/.test(e.target.dataset.path || '')) render(); });
document.addEventListener('toggle', (e) => {
  const key = e.target.dataset?.key;
  if (key) e.target.open ? open.add(key) : open.delete(key);
}, true);

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-do]');
  if (!el) return;
  const { path, kind } = el.dataset;
  const structural = () => { open.clear(); mark(); render(); };
  switch (el.dataset.do) {
    case 'save': return save();
    case 'addQuestion': {
      const [obj, key] = locate(path);
      obj[key].push(question((obj[key].at(-1)?.value || 0) + 100));
      return structural();
    }
    case 'addTheme': { const [obj, key] = locate(path); obj[key].push(theme(Number(el.dataset.round))); return structural(); }
    case 'addRound': pack.rounds.push({ title: `Раунд ${pack.rounds.length + 1}`, themes: [theme(pack.rounds.length)] }); return structural();
    case 'addFinal': pack.final.themes.push({ name: 'Тема финала', question: '', answer: '' }); return structural();
    case 'remove': {
      if (!confirm('Удалить?')) return;
      const [obj, key] = locate(path);
      obj.splice(Number(key), 1);
      return structural();
    }
    case 'media':
      mediaTarget = path;
      $('#mediaFile').accept = kind === 'image' ? 'image/*' : 'audio/*';
      return $('#mediaFile').click();
    case 'clear': { const [obj, key] = locate(path); obj[key] = ''; mark(); return render(); }
    case 'new': case 'copy':
      if (dirty) await save();
      pack = el.dataset.do === 'new' ? blank() : { ...pack, title: `${pack.title} (копия)` };
      id = newId();
      await save();
      return loadList(id);
    case 'delete':
      if (!confirm(`Удалить набор «${pack.title}» целиком?`)) return;
      await api(`/api/packs/${encodeURIComponent(id)}`, { method: 'DELETE' });
      return loadList();
    case 'export': {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' }));
      a.download = `${id}.json`;
      return a.click();
    }
    case 'import': return $('#importFile').click();
    default:
  }
});

$('#packs').onchange = async (e) => {
  const next = e.target.value;
  if (dirty) await save();
  loadList(next);
};
$('#importFile').onchange = async (e) => {
  try {
    const data = JSON.parse(await e.target.files[0].text());
    if (!Array.isArray(data.rounds)) throw new Error();
    if (dirty) await save();
    id = newId();
    pack = data;
    await save();
    await loadList(id);
  } catch { toast('Это не файл набора вопросов'); }
  e.target.value = '';
};
$('#mediaFile').onchange = async (e) => {
  const file = e.target.files[0];
  if (file) {
    const { url } = await api('/api/media', { method: 'POST', headers: { 'Content-Type': file.type }, body: file });
    const [obj, key] = locate(mediaTarget);
    obj[key] = url;
    mark();
    render();
  }
  e.target.value = '';
};
$('#back').onclick = async (e) => {
  e.preventDefault();
  if (dirty) await save();
  location.href = '/tv.html';
};
document.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); save(); } });
// без диалога «вы уверены» (в Electron он молча блокирует закрытие): сохраняем сами
addEventListener('pagehide', () => {
  if (dirty) fetch(`/api/packs/${encodeURIComponent(id)}`, { method: 'PUT', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pack) });
});

loadList(new URLSearchParams(location.search).get('pack'));
