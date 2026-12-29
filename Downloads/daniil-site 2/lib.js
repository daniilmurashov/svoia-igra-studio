import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { get, run, all, setting } from './db.js';

export const LANG = { en: 'English', es: 'Spanish' };
export const TEACHER_TZ = 'Europe/Dublin';
export const HOUR = 3600e3, DAY = 24 * HOUR;

class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = s => new Raw(s);
const esc = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(esc).join('') : v === null || v === undefined || v === false ? ''
  : String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const h = (s, ...v) => new Raw(s.reduce((a, x, i) => a + x + (i < v.length ? esc(v[i]) : ''), ''));

export const hash = p => { const s = randomBytes(16).toString('hex'); return s + ':' + scryptSync(p, s, 32).toString('hex'); };
export const check = (p, stored) => { const [s, k] = (stored || ':').split(':'); const a = scryptSync(p, s, 32), b = Buffer.from(k, 'hex'); return a.length === b.length && timingSafeEqual(a, b); };
export const token = () => randomBytes(24).toString('hex');
export const safeUrl = u => /^https:\/\/[^\s]+$/i.test(u || '') ? u : '';
export class Oops extends Error {}
export const need = (ok, msg) => { if (!ok) throw new Oops(msg); };

export const routes = [];
export const route = (method, path, role, fn) => routes.push({ method, re: new RegExp('^' + path.replace(/:\w+/g, '(\\d+)') + '$'), role, fn });
export const redirect = (to, msg) => ({ redirect: to + (msg ? (to.includes('?') ? '&' : '?') + 'msg=' + encodeURIComponent(msg) : '') });

export const fmt = (ms, tz) => new Intl.DateTimeFormat('en-IE', { timeZone: tz || TEACHER_TZ, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(ms);
export const ymd = (ms, tz = TEACHER_TZ) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(ms);
// wall-clock time in a zone -> UTC milliseconds (handles summer time)
export function zoned(date, time, tz = TEACHER_TZ) {
  const want = Date.parse(`${date}T${time}:00Z`);
  const offset = t => Date.parse(new Intl.DateTimeFormat('sv-SE', { timeZone: tz, dateStyle: 'short', timeStyle: 'medium' }).format(t).replace(' ', 'T') + 'Z') - t;
  let t = want - offset(want); return want - offset(t);
}
export function slots(now = Date.now()) {
  const taken = all("SELECT at FROM bookings WHERE status IN ('booked','done') AND at>?", now - HOUR).map(b => b.at);
  const off = new Set(all('SELECT day FROM off').map(r => r.day)), rules = all('SELECT * FROM hours ORDER BY start'), out = new Set();
  const noon = Date.parse(ymd(now) + 'T12:00:00Z');
  for (let i = 0; i < 28; i++) {
    const d = new Date(noon + i * DAY).toISOString().slice(0, 10), wd = new Date(noon + i * DAY).getUTCDay();
    if (off.has(d)) continue;
    for (const r of rules.filter(r => r.day === wd))
      for (let t = zoned(d, r.start); t + HOUR <= zoned(d, r.finish); t += HOUR)
        if (t > now + 12 * HOUR && !taken.some(x => Math.abs(x - t) < HOUR)) out.add(t);
  }
  return [...out].sort((a, b) => a - b);
}
export const balance = (uid, lang) => get('SELECT COALESCE(SUM(n),0) n FROM credits WHERE user_id=? AND lang=?', uid, lang).n;
export const addCredit = (uid, lang, n, why) => run('INSERT INTO credits(user_id,lang,n,why,at) VALUES(?,?,?,?,?)', uid, lang, n, why, Date.now());
// price the student pays so that the teacher keeps the base price after the tax set-aside
export const listPrice = lang => Math.ceil(Number(setting('price_' + lang)) / (1 - Math.min(Number(setting('tax_rate')) || 0, 60) / 100) - 1e-9);
export const priceFor = (u, lang) => u?.['price_' + lang] ?? listPrice(lang);

export const RANKS = [[0, 'Rookie'], [300, 'Bronze'], [900, 'Silver'], [2000, 'Gold'], [4000, 'Platinum'], [7000, 'Champion']];
export function stats(uid) {
  const n = q => get(q, uid).n;
  const lessons = n("SELECT COUNT(*) n FROM bookings WHERE user_id=? AND status='done'");
  const hw = n("SELECT COUNT(*) n FROM homework WHERE user_id=? AND status<>'set'");
  const wins = n('SELECT COUNT(*) n FROM debaters p JOIN debates d ON d.id=p.debate_id WHERE p.user_id=? AND d.winner=p.side');
  const xp = lessons * 100 + hw * 40 + wins * 75;
  const i = RANKS.findLastIndex(r => xp >= r[0]);
  const weeks = new Set(all("SELECT at FROM bookings WHERE user_id=? AND status='done'", uid).map(b => Math.floor((b.at / DAY + 3) / 7)));
  let w = Math.floor((Date.now() / DAY + 3) / 7), streak = 0;
  if (!weeks.has(w)) w--;
  while (weeks.has(w--)) streak++;
  return { lessons, hw, wins, xp, rank: RANKS[i][1], next: RANKS[i + 1], from: RANKS[i][0], streak };
}

export function page(ctx, title, body, opts = {}) {
  const u = ctx.user, a = (href, text) => h`<a href="${href}" class="${ctx.path === href ? 'on' : ''}">${text}</a>`;
  const nav = !u ? [a('/', 'Home'), a('/#lesson', 'Lessons'), a('/#try', 'Try it'), a('/#about', 'About'), a('/#prices', 'Prices'), a('/login', 'Log in'), h`<a class="btn" href="/signup">Free trial</a>`]
    : u.role === 'teacher' ? [a('/admin', 'HQ'), a('/admin/students', 'Students'), a('/admin/payments', 'Payments'), a('/admin/debates', 'Debates'), a('/admin/schedule', 'Schedule'), a('/admin/reviews', 'Reviews'), a('/admin/settings', 'Settings')]
    : [a('/me', 'Base'), a('/me/book', 'Book'), a('/me/buy', 'Pay'), a('/me/homework', 'Homework'), a('/me/notes', 'Notes'), a('/me/map', 'Map'), a('/me/league', 'League'), a('/me/profile', 'Profile')];
  return '<!doctype html>' + h`<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Daniil Murashov</title><link rel="icon" href="/assets/icon.svg"><link rel="stylesheet" href="/style.css"></head><body class="${opts.home ? 'home' : 'app'}">
<header><a class="logo" href="/"><i>&lt;/&gt;</i> Daniil Murashov</a><nav>${nav}${u ? h`<form method="post" action="/logout"><input type="hidden" name="csrf" value="${ctx.csrf}"><button class="link">Log out</button></form>` : ''}</nav></header>
<main>${ctx.q.msg ? h`<p class="flash">${ctx.q.msg}</p>` : ''}${body}</main>
<footer>English and Spanish lessons with Daniil Murashov · <a href="/privacy">Privacy</a> ${setting('contact') ? h`· ${setting('contact')}` : ''}</footer>${opts.home ? h`<script src="/assets/home.js"></script>` : ''}</body></html>`;
}
export const form = (ctx, action, body, cls = '') => h`<form method="post" action="${action}" class="${cls}"><input type="hidden" name="csrf" value="${ctx.csrf}">${body}</form>`;
export const options = (list, sel) => list.map(([v, t]) => h`<option value="${v}" ${String(v) === String(sel) ? 'selected' : ''}>${t}</option>`);
