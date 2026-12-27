// Наборы вопросов: чтение, проверка, сохранение. Один набор = один JSON-файл.
const fs = require('fs');
const path = require('path');

const str = (v, max = 2000) => String(v ?? '').trim().slice(0, max);
const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : d);
const media = (v) => (/^\/(media|bank)\/[\w.-]+$/.test(v || '') ? v : '');
const list = (v) => (Array.isArray(v) ? v : String(v || '').split(';')).map((s) => str(s, 200)).filter(Boolean);

function cleanQuestion(q = {}) {
  const type = ['normal', 'cat', 'auction'].includes(q.type) ? q.type : 'normal';
  return {
    value: num(q.value, 100), type,
    question: str(q.question), answer: str(q.answer, 500), accept: list(q.accept),
    comment: str(q.comment), image: media(q.image), audio: media(q.audio),
    catTheme: str(q.catTheme, 100), catValue: q.catValue ? num(q.catValue, 0) : 0,
  };
}

// Приводит любые данные (в том числе старый questions.json) к одному формату.
function normalize(raw = {}) {
  return {
    title: str(raw.title, 100) || 'Без названия',
    sealed: !!raw.sealed, // редактор предупредит, прежде чем показать вопросы
    rounds: (raw.rounds || []).map((r, i) => ({
      title: str(r.title, 60) || `Раунд ${i + 1}`,
      themes: (r.themes || []).map((t) => ({
        name: str(t.name, 100) || 'Тема',
        questions: (t.questions || []).map(cleanQuestion),
      })),
    })),
    final: {
      themes: (raw.final?.themes || []).map((t) => ({
        name: str(t.name, 100) || 'Тема', question: str(t.question), answer: str(t.answer, 500),
        accept: list(t.accept), comment: str(t.comment), image: media(t.image), audio: media(t.audio),
      })),
    },
  };
}

// Список проблем, мешающих начать игру.
function problems(pack) {
  const out = [];
  if (!pack.rounds.length) out.push('В наборе нет ни одного раунда');
  pack.rounds.forEach((r) => {
    if (!r.themes.length) out.push(`${r.title}: нет тем`);
    r.themes.forEach((t) => {
      if (!t.questions.length) out.push(`${r.title} / ${t.name}: нет вопросов`);
      t.questions.forEach((q) => {
        if (!q.question && !q.image && !q.audio) out.push(`${r.title} / ${t.name} / ${q.value}: пустой вопрос`);
        if (!q.answer) out.push(`${r.title} / ${t.name} / ${q.value}: нет ответа`);
      });
    });
  });
  pack.final.themes.forEach((t) => {
    if (!t.question || !t.answer) out.push(`Финал / ${t.name}: нужны вопрос и ответ`);
  });
  return out;
}

class PackStore {
  constructor(dataDir, starterFile) {
    this.dir = path.join(dataDir, 'packs');
    fs.mkdirSync(this.dir, { recursive: true });
    if (!this.list().length && starterFile && fs.existsSync(starterFile)) {
      this.save('new-year', JSON.parse(fs.readFileSync(starterFile, 'utf8')));
    }
    if (starterFile) this.addBundled(path.join(path.dirname(starterFile), 'packs'), path.join(dataDir, 'bundled.json'));
  }
  // наборы из папки packs добавляются один раз; удалённые не возвращаются
  addBundled(from, record) {
    if (!fs.existsSync(from)) return;
    let done = [];
    try { done = JSON.parse(fs.readFileSync(record, 'utf8')); } catch { /* первый запуск */ }
    for (const f of fs.readdirSync(from).filter((n) => n.endsWith('.json'))) {
      const id = f.slice(0, -5);
      if (done.includes(id)) continue;
      if (!fs.existsSync(this.file(id))) this.save(id, JSON.parse(fs.readFileSync(path.join(from, f), 'utf8')));
      done.push(id);
    }
    fs.writeFileSync(record, JSON.stringify(done));
  }
  file(id) {
    if (!/^[\p{L}\p{N}_-]{1,60}$/u.test(id || '')) throw new Error('Неверное имя набора');
    return path.join(this.dir, `${id}.json`);
  }
  list() {
    return fs.readdirSync(this.dir).filter((f) => f.endsWith('.json')).sort().map((f) => {
      const id = f.slice(0, -5);
      try { return { id, title: this.load(id).title }; } catch { return { id, title: `${id} (файл повреждён)` }; }
    });
  }
  load(id) { return normalize(JSON.parse(fs.readFileSync(this.file(id), 'utf8'))); }
  save(id, raw) {
    const pack = normalize(raw);
    const tmp = `${this.file(id)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(pack, null, 2));
    fs.renameSync(tmp, this.file(id));
    return pack;
  }
  remove(id) { fs.unlinkSync(this.file(id)); }
}

module.exports = { PackStore, normalize, problems };
