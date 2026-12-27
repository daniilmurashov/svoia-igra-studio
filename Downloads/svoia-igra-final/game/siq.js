// Импорт паков SIGame (.siq): форматы 4 и 5.
const AdmZip = require('adm-zip');
const { XMLParser } = require('fast-xml-parser');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const arr = (v) => (v === undefined || v === '' ? [] : [].concat(v));
const text = (v) => String((typeof v === 'object' ? v?.['#text'] : v) ?? '');
const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

function importSiq(buffer, mediaDir) {
  const zip = new AdmZip(buffer);
  const files = new Map(zip.getEntries().map((e) => [dec(e.entryName), e]));
  const xml = files.get('content.xml');
  if (!xml) throw new Error('Это не пак SIGame: нет content.xml');
  const p = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', parseTagValue: false }).parse(xml.getData().toString('utf8')).package;
  let skipped = 0;
  const save = (folder, ref) => {
    const e = files.get(`${folder}/${dec(ref.replace(/^@/, ''))}`);
    const ext = path.extname(ref).slice(1).toLowerCase();
    if (!e || !/^(png|jpe?g|gif|webp|mp3|m4a|wav)$/.test(ext) || e.header.size > 25e6) return '';
    const data = e.getData();
    const name = `${crypto.createHash('sha1').update(data).digest('hex').slice(0, 16)}.${ext}`;
    fs.writeFileSync(path.join(mediaDir, name), data);
    return `/media/${name}`;
  };
  function question(q) {
    const params = arr(q.params?.param);
    const body = params.find((x) => x.name === 'question');
    const items = body ? arr(body.item) : arr(q.scenario?.atom);
    const out = { value: Number(q.price), question: '', image: '', audio: '' };
    for (const it of items) {
      const type = it?.type || 'text';
      if (type === 'marker') break; // дальше идёт показ ответа
      if (type === 'text' || type === 'say') out.question += `${text(it)} `;
      else if (type === 'image') out.image = save('Images', text(it));
      else if (type === 'audio' || type === 'voice') out.audio = save('Audio', text(it));
      else return null; // видео пока не поддерживается
    }
    const answers = arr(q.right?.answer).map(text);
    out.answer = answers[0];
    out.accept = answers.slice(1);
    out.comment = arr(q.info?.comments).map(text).join(' ');
    const t = q.type?.name || q.type || '';
    if (['cat', 'bagcat', 'secret', 'secretPublicPrice'].includes(t)) out.type = 'cat';
    if (['auction', 'stake'].includes(t)) out.type = 'auction';
    if (!out.answer || !(out.question.trim() || out.image || out.audio)) return null;
    return out;
  }
  const rounds = [];
  const final = { themes: [] };
  for (const r of arr(p.rounds?.round)) {
    const themes = arr(r.themes?.theme).map((t) => ({
      name: t.name,
      questions: arr(t.questions?.question).map((q) => { const x = question(q); if (!x) skipped++; return x; }).filter(Boolean),
    })).filter((t) => t.questions.length);
    if (r.type === 'final') final.themes.push(...themes.map((t) => ({ ...t.questions[0], name: t.name })));
    else if (themes.length) rounds.push({ title: r.name, themes });
  }
  return { pack: { title: p.name || 'Пак SIGame', sealed: true, rounds, final }, skipped };
}
module.exports = { importSiq };
