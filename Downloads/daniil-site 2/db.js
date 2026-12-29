import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
const dir = process.env.DATA_DIR || new URL('./data', import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
export const db = new DatabaseSync(dir + '/site.db');
db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, role TEXT, name TEXT, nick TEXT, email TEXT UNIQUE, pass TEXT, tz TEXT,
 age TEXT DEFAULT '18+', parent_name TEXT, parent_email TEXT, record_ok INTEGER DEFAULT 0, level TEXT DEFAULT 'A2',
 pay_later INTEGER DEFAULT 0, price_en REAL, price_es REAL, rating INTEGER DEFAULT 1000, created INTEGER);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER REFERENCES users ON DELETE CASCADE, csrf TEXT, expires INTEGER);
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS hours(id INTEGER PRIMARY KEY, day INTEGER, start TEXT, finish TEXT);
CREATE TABLE IF NOT EXISTS off(day TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS bookings(id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users ON DELETE CASCADE, lang TEXT, at INTEGER,
 trial INTEGER, status TEXT DEFAULT 'booked', created INTEGER);
CREATE UNIQUE INDEX IF NOT EXISTS one_slot ON bookings(at) WHERE status IN ('booked','done');
CREATE TABLE IF NOT EXISTS credits(id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users ON DELETE CASCADE, lang TEXT, n INTEGER, why TEXT, at INTEGER);
CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users ON DELETE CASCADE, lang TEXT, qty INTEGER, amount REAL,
 method TEXT, ref TEXT, status TEXT DEFAULT 'pending', at INTEGER);
CREATE TABLE IF NOT EXISTS notes(id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users ON DELETE CASCADE, date TEXT, covered TEXT, errors TEXT, vocab TEXT, link TEXT);
CREATE TABLE IF NOT EXISTS homework(id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users ON DELETE CASCADE, title TEXT, task TEXT, due TEXT,
 answer TEXT, feedback TEXT, status TEXT DEFAULT 'set');
CREATE TABLE IF NOT EXISTS units(id INTEGER PRIMARY KEY, lang TEXT, level TEXT, title TEXT, checkpoint INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS progress(user_id INTEGER REFERENCES users ON DELETE CASCADE, unit_id INTEGER REFERENCES units ON DELETE CASCADE, state TEXT, PRIMARY KEY(user_id,unit_id));
CREATE TABLE IF NOT EXISTS debates(id INTEGER PRIMARY KEY, lang TEXT, topic TEXT, at INTEGER, prep TEXT, winner TEXT, recording TEXT, status TEXT DEFAULT 'open');
CREATE TABLE IF NOT EXISTS debaters(debate_id INTEGER REFERENCES debates ON DELETE CASCADE, user_id INTEGER REFERENCES users ON DELETE CASCADE, side TEXT, feedback TEXT, delta INTEGER, PRIMARY KEY(debate_id,user_id));
CREATE TABLE IF NOT EXISTS reviews(id INTEGER PRIMARY KEY, user_id INTEGER UNIQUE REFERENCES users ON DELETE CASCADE, stars INTEGER, text TEXT, status TEXT DEFAULT 'pending', at INTEGER);
`);
export const all = (q, ...a) => db.prepare(q).all(...a);
export const get = (q, ...a) => db.prepare(q).get(...a);
export const run = (q, ...a) => db.prepare(q).run(...a);
export function tx(fn) { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }

export const DEFAULTS = {
  price_en: '20', price_es: '15', tax_rate: '11', disc5: '0', disc10: '0',
  headline: 'Language is a skill. Train it like an athlete.',
  intro: 'One-to-one English and Spanish lessons with structure, debate and a clear map of your progress.',
  about: `I speak Russian, Ukrainian, English and Spanish, so I know what learning a language feels like from the inside.\nI teach the way I trained in football: clear goals, regular practice and honest feedback.`,
  en_note: 'For upper A2 / lower B1 and above', es_note: 'My Spanish is at B2–C1 level',
  youtube: 'https://www.youtube.com/watch?v=C13XIiT6jxI', meet: '', revolut: '', iban: '', account_name: 'Daniil Murashov', contact: ''
};
export const setting = k => get('SELECT v FROM settings WHERE k=?', k)?.v ?? DEFAULTS[k] ?? '';

if (!get('SELECT 1 FROM units')) {
  const map = {
    en: { A2: ['Past and present basics', 'Everyday conversations', 'Asking follow-up questions'], B1: ['Present perfect vs past simple', 'Giving opinions with reasons', 'Conditionals 1 and 2', 'Telling a story'],
      B2: ['Passive and reported speech', 'Building an argument', 'Phrasal verbs in context', 'Handling points of information'], C1: ['Nuance and register', 'Advanced linking', 'Idiom and collocation', 'Rebuttal under pressure'], C2: ['Precision and style', 'Persuasive speaking'] },
    es: { A2: ['Presente y pretérito', 'Conversación diaria'], B1: ['Imperfecto vs indefinido', 'Dar opiniones', 'Presente de subjuntivo'], B2: ['Subjuntivo avanzado', 'Debatir con argumentos'], C1: ['Matices y registro'] } };
  for (const [lang, levels] of Object.entries(map)) for (const [level, titles] of Object.entries(levels)) {
    for (const t of titles) run('INSERT INTO units(lang,level,title) VALUES(?,?,?)', lang, level, t);
    run('INSERT INTO units(lang,level,title,checkpoint) VALUES(?,?,?,1)', lang, level, `${level} checkpoint`);
  }
}
