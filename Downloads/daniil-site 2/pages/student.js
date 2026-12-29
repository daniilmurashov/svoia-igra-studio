import { all, get, run, tx, setting } from '../db.js';
import { route, page, h, form, options, redirect, need, slots, balance, addCredit, priceFor, stats, fmt, safeUrl, token, hash, check, ymd, LANG, DAY, HOUR } from '../lib.js';

const heatmap = uid => {
  const days = new Map(all("SELECT at FROM bookings WHERE user_id=? AND status IN ('done','booked')", uid).map(b => [ymd(b.at), 1]));
  const today = Date.parse(ymd(Date.now()) + 'T12:00:00Z'), start = today - (((new Date(today).getUTCDay() + 6) % 7) + 25 * 7) * DAY;
  return h`<svg class="heat" viewBox="0 0 ${26 * 16} ${7 * 16}" role="img" aria-label="Your lesson days over 26 weeks">${Array.from({ length: 26 * 7 }, (_, i) => { const d = ymd(start + i * DAY); return h`<rect x="${Math.floor(i / 7) * 16}" y="${(i % 7) * 16}" width="12" height="12" rx="3" class="${days.has(d) ? 'on' : ''}"><title>${d}${days.has(d) ? ': lesson' : ''}</title></rect>`; })}</svg>`;
};
const ring = (pct, label) => h`<svg class="ring" viewBox="0 0 120 120" role="img" aria-label="${pct}% to next rank"><circle cx="60" cy="60" r="52"/><circle class="fill" cx="60" cy="60" r="52" pathLength="100" stroke-dasharray="${pct} 100" transform="rotate(-90 60 60)"/><text x="60" y="67" text-anchor="middle">${label}</text></svg>`;
const ratingChart = uid => {
  let r = 1000; const pts = [r, ...all("SELECT p.delta FROM debaters p JOIN debates d ON d.id=p.debate_id WHERE p.user_id=? AND d.status='done' ORDER BY d.at", uid).map(x => r += x.delta)];
  if (pts.length < 2) return '';
  const lo = Math.min(...pts) - 10, hi = Math.max(...pts) + 10;
  const line = pts.map((v, i) => `${(i / (pts.length - 1) * 580 + 10).toFixed(1)},${(130 - (v - lo) / (hi - lo) * 120).toFixed(1)}`).join(' ');
  return h`<div class="card"><b>Your rating: ${r}</b><svg class="line" viewBox="0 0 600 140" role="img" aria-label="Rating history"><polyline points="${line}"/></svg></div>`;
};
const S = (m, p, fn) => route(m, p, 'student', fn);
const trialUsed = (uid, lang) => get("SELECT 1 FROM bookings WHERE user_id=? AND lang=? AND trial=1 AND status<>'cancelled'", uid, lang);
const meet = () => safeUrl(setting('meet'));

S('GET', '/me', ctx => {
  const u = ctx.user, s = stats(u.id);
  const next = all("SELECT * FROM bookings WHERE user_id=? AND status='booked' AND at>? ORDER BY at", u.id, Date.now() - HOUR);
  const todo = get("SELECT COUNT(*) n FROM homework WHERE user_id=? AND status='set'", u.id).n;
  const pct = s.next ? Math.round((s.xp - s.from) / (s.next[0] - s.from) * 100) : 100;
  return page(ctx, 'Base', h`<h1>${u.name.split(' ')[0]} <span class="badge">${s.rank}</span></h1>
  <div class="card xp">${ring(pct, s.xp + ' XP')}<div><b>${s.next ? `${s.next[0] - s.xp} XP to ${s.next[1]}` : 'Top rank reached'}</b><p class="dim">Lesson 100 XP, homework 40 XP, debate win 75 XP.</p></div><div class="scroll"><p class="dim">Your lesson days, last 26 weeks</p>${heatmap(u.id)}</div></div>
  <div class="grid">${[[s.streak, 'week streak'], [s.lessons, 'lessons done'], [u.level, 'current level'], [todo, 'homework to do'], ...Object.keys(LANG).map(l => [balance(u.id, l), LANG[l] + ' credits'])].map(([n, t]) => h`<div class="card"><div class="big">${n}</div>${t}</div>`)}</div>
  <h2>Upcoming lessons</h2>${next.length ? next.map(b => h`<div class="card"><b>${LANG[b.lang]}</b> ${b.trial ? h`<span class="badge">free trial</span>` : ''}<p>${fmt(b.at, u.tz)} (${u.tz})</p>
  ${meet() ? h`<a class="btn" href="${meet()}" target="_blank" rel="noopener">Join Google Meet</a>` : h`<p class="dim">The video link will appear here.</p>`} <a href="/me/ics/${b.id}">Add to calendar</a>
  <p><a href="/me/book?move=${b.id}">Move this lesson</a></p>${form(ctx, `/me/cancel/${b.id}`, h`<button class="alt">Cancel</button> <span class="dim">${b.at - Date.now() < DAY ? 'Less than 24 hours away: your teacher decides whether the credit comes back.' : 'Your credit comes back.'}</span>`)}</div>`) : h`<p>Nothing booked. <a href="/me/book">Book a lesson</a>.</p>`}
  ${stats(u.id).lessons ? h`<p><a href="/me/review">Write or edit your review</a></p>` : ''}`);
});

S('GET', '/me/book', ctx => {
  const u = ctx.user, move = Number(ctx.q.move) || 0, byDay = new Map();
  for (const t of slots()) { const d = new Intl.DateTimeFormat('en-IE', { timeZone: u.tz, weekday: 'long', day: 'numeric', month: 'long' }).format(t); byDay.set(d, [...(byDay.get(d) || []), t]); }
  const time = t => new Intl.DateTimeFormat('en-IE', { timeZone: u.tz, hour: '2-digit', minute: '2-digit' }).format(t);
  return page(ctx, 'Book', h`<h1>${move ? 'Move lesson' : 'Book a lesson'}</h1><p class="dim">Times shown in ${u.tz}.</p>
  ${byDay.size ? form(ctx, move ? `/me/move/${move}` : '/me/book', h`${move ? '' : h`<label class="narrow">Language<select name="lang">${options(Object.entries(LANG).map(([k, n]) => [k, `${n}: ${trialUsed(u.id, k) ? balance(u.id, k) + ' credits' : 'free trial available'}`]))}</select></label>`}
  ${[...byDay].map(([d, ts]) => h`<h3>${d}</h3>${ts.map(t => h`<button class="slot" name="at" value="${t}">${time(t)}</button>`)}`)}`) : h`<p>No free times yet. Check back soon.</p>`}`);
});
const freeSlot = v => { const at = Number(v); need(slots().includes(at), 'That time was just taken. Pick another.'); return at; };
S('POST', '/me/book', ctx => tx(() => {
  const u = ctx.user, lang = ctx.body.lang; need(LANG[lang], 'Choose a language.');
  const at = freeSlot(ctx.body.at), trial = trialUsed(u.id, lang) ? 0 : 1;
  need(trial || u.pay_later || balance(u.id, lang) > 0, `You have no ${LANG[lang]} credits. Buy lessons on the Pay page first.`);
  run('INSERT INTO bookings(user_id,lang,at,trial,created) VALUES(?,?,?,?,?)', u.id, lang, at, trial, Date.now());
  if (!trial) addCredit(u.id, lang, -1, 'Booked lesson');
  return redirect('/me', 'Lesson booked.');
}));
const mine = (ctx, id) => { const b = get("SELECT * FROM bookings WHERE id=? AND user_id=? AND status='booked'", id, ctx.user.id); need(b && b.at > Date.now(), 'That lesson can no longer be changed.'); return b; };
S('POST', '/me/move/:id', (ctx, id) => tx(() => {
  const b = mine(ctx, id); need(b.at - Date.now() >= DAY, 'Less than 24 hours away. Cancel it or message your teacher.');
  run('UPDATE bookings SET at=? WHERE id=?', freeSlot(ctx.body.at), b.id); return redirect('/me', 'Lesson moved.');
}));
S('POST', '/me/cancel/:id', (ctx, id) => tx(() => {
  const b = mine(ctx, id), late = b.at - Date.now() < DAY;
  run('UPDATE bookings SET status=? WHERE id=?', late ? 'late' : 'cancelled', b.id);
  if (!late && !b.trial) addCredit(b.user_id, b.lang, 1, 'Cancelled in time');
  return redirect('/me', late ? 'Cancelled. Your teacher will decide about the credit.' : 'Cancelled.');
}));
S('GET', '/me/ics/:id', (ctx, id) => {
  const b = mine(ctx, id), d = t => new Date(t).toISOString().replace(/[-:]|\.\d+/g, '');
  return { type: 'text/calendar', name: 'lesson.ics', file: ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//DM//lessons//EN', 'BEGIN:VEVENT', `UID:lesson-${b.id}@daniil`, `DTSTAMP:${d(Date.now())}`, `DTSTART:${d(b.at)}`, `DTEND:${d(b.at + HOUR)}`, `SUMMARY:${LANG[b.lang]} lesson with Daniil`, `DESCRIPTION:${meet()}`, 'BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', 'DESCRIPTION:Lesson in 1 hour', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n') };
});

export const total = (u, lang, qty) => Math.round(priceFor(u, lang) * qty * (1 - (qty >= 10 ? +setting('disc10') : qty >= 5 ? +setting('disc5') : 0) / 100) * 100) / 100;
S('GET', '/me/buy', ctx => {
  const u = ctx.user, pays = all('SELECT * FROM payments WHERE user_id=? ORDER BY id DESC', u.id);
  return page(ctx, 'Pay', h`<h1>Buy lessons</h1><p>${Object.entries(LANG).map(([k, n]) => h`${n}: <b>€${priceFor(u, k)}</b> per lesson. `)}${+setting('disc5') || +setting('disc10') ? h`Packs: ${setting('disc5')}% off 5+, ${setting('disc10')}% off 10+.` : ''}</p>
  ${form(ctx, '/me/buy', h`<label>Language<select name="lang">${options(Object.entries(LANG))}</select></label><label>Number of lessons<input type="number" name="qty" value="1" min="1" max="50" required></label>
  <label>Pay by<select name="method">${options([['Revolut', 'Revolut'], ['Bank', 'Bank transfer']])}</select></label><button>Get payment details</button>`, 'narrow')}
  <h2>Your payments</h2>${pays.map(p => h`<div class="card"><b>€${p.amount}</b> · ${p.qty} × ${LANG[p.lang]} <span class="badge">${p.status}</span>
  ${p.status === 'pending' ? h`<p>Send <b>€${p.amount}</b> with the reference <b>${p.ref}</b>.</p>${p.method === 'Revolut' ? h`<p>Revolut: ${setting('revolut') || 'ask your teacher for the Revtag'}</p>` : h`<p>Name: ${setting('account_name')}<br>IBAN: ${setting('iban') || 'ask your teacher'}</p>`}<p class="dim">Lessons are added once your teacher confirms the money arrived.</p>` : ''}</div>`)}`);
});
S('POST', '/me/buy', ctx => {
  const { lang, method } = ctx.body, qty = Number(ctx.body.qty);
  need(LANG[lang] && ['Revolut', 'Bank'].includes(method) && Number.isInteger(qty) && qty >= 1 && qty <= 50, 'Check the form.');
  need(get("SELECT COUNT(*) n FROM payments WHERE user_id=? AND status='pending'", ctx.user.id).n < 3, 'You already have 3 payments waiting.');
  run('INSERT INTO payments(user_id,lang,qty,amount,method,ref,at) VALUES(?,?,?,?,?,?,?)', ctx.user.id, lang, qty, total(ctx.user, lang, qty), method, 'DM-' + token().slice(0, 6).toUpperCase(), Date.now());
  return redirect('/me/buy', 'Now send the money using the details below.');
});

S('GET', '/me/homework', ctx => page(ctx, 'Homework', h`<h1>Homework</h1>${all('SELECT * FROM homework WHERE user_id=? ORDER BY id DESC', ctx.user.id).map(w => h`<div class="card"><h3>${w.title} <span class="badge">${w.status}</span></h3><p class="pre">${w.task}</p>${w.due ? h`<p class="dim">Due ${w.due}</p>` : ''}
  ${w.status === 'reviewed' ? h`<p class="pre"><b>Your answer:</b> ${w.answer}</p><p class="pre"><b>Feedback:</b> ${w.feedback}</p>` : form(ctx, `/me/homework/${w.id}`, h`<textarea name="answer" required maxlength="20000">${w.answer}</textarea><button>${w.answer ? 'Update' : 'Submit'} (+40 XP)</button>`)}</div>`)}`));
S('POST', '/me/homework/:id', (ctx, id) => { need(ctx.body.answer?.trim(), 'Write an answer first.'); run("UPDATE homework SET answer=?,status='submitted' WHERE id=? AND user_id=? AND status<>'reviewed'", ctx.body.answer, id, ctx.user.id); return redirect('/me/homework', 'Submitted.'); });

S('GET', '/me/notes', ctx => {
  const notes = all('SELECT * FROM notes WHERE user_id=? ORDER BY date DESC, id DESC', ctx.user.id);
  const words = notes.flatMap(n => (n.vocab || '').split('\n').map(w => w.trim()).filter(Boolean));
  return page(ctx, 'Notes', h`<h1>Lesson log</h1>${notes.map(n => h`<div class="card"><h3>${n.date}</h3><p class="pre">${n.covered}</p>${n.errors ? h`<p class="pre"><b>Mistakes and fixes</b>\n${n.errors}</p>` : ''}${n.vocab ? h`<p class="pre"><b>New words</b>\n${n.vocab}</p>` : ''}${safeUrl(n.link) ? h`<a href="${n.link}" target="_blank" rel="noopener">Slides or materials</a>` : ''}</div>`)}
  <h2>My word bank (${words.length})</h2><div class="card">${words.map(w => h`<div>${w}</div>`)}</div>`);
});

S('GET', '/me/map', ctx => {
  const rows = all('SELECT units.*,progress.state FROM units LEFT JOIN progress ON unit_id=units.id AND user_id=? ORDER BY units.id', ctx.user.id);
  return page(ctx, 'Map', h`<h1>Learning map</h1>${Object.entries(LANG).map(([k, n]) => { const list = rows.filter(r => r.lang === k), done = list.filter(r => r.state === 'done').length;
    return h`<h2>${n}: ${done}/${list.length}</h2><div class="bar"><i style="width:${Math.round(done / list.length * 100)}%"></i></div><br><div class="grid">${list.map(r => h`<div class="card node ${r.state}"><span class="badge">${r.level}</span><p>${r.checkpoint ? '🏁 ' : ''}${r.title}</p><span class="dim">${r.state === 'done' ? '✔ cleared' : r.state === 'doing' ? 'in progress' : 'locked'}</span></div>`)}</div>`; })}`);
});

S('GET', '/me/league', ctx => {
  const u = ctx.user;
  const table = all("SELECT u.id,COALESCE(u.nick,substr(u.name,1,1)||'.') nick,u.rating,u.level,COUNT(*) played,SUM(d.winner=p.side) wins FROM users u JOIN debaters p ON p.user_id=u.id JOIN debates d ON d.id=p.debate_id AND d.status='done' GROUP BY u.id ORDER BY u.rating DESC");
  const debates = all('SELECT d.*,p.side,p.feedback,p.delta FROM debates d JOIN debaters p ON p.debate_id=d.id AND p.user_id=? ORDER BY d.at DESC', u.id);
  return page(ctx, 'League', h`<h1>Debate League</h1>${ratingChart(u.id)}<div class="card scroll"><table><tr><th>#</th><th>Player</th><th>Level</th><th>Rating</th><th>W / played</th></tr>${table.map((r, i) => h`<tr><td>${i + 1}</td><td>${r.id === u.id ? h`<b>${r.nick} (you)</b>` : r.nick}</td><td>${r.level}</td><td>${r.rating}</td><td>${r.wins || 0} / ${r.played}</td></tr>`)}</table></div>
  <h2>Your matches</h2>${debates.map(d => h`<div class="card"><h3>${d.topic}</h3><p>${LANG[d.lang]} · ${fmt(d.at, u.tz)} · you argue <b>${d.side}</b></p>${d.prep ? h`<p class="pre">${d.prep}</p>` : ''}${d.status === 'done' ? h`<p><b>${d.winner === 'draw' ? 'Draw' : d.winner === d.side ? 'Victory' : 'Defeat'}</b> (${d.delta >= 0 ? '+' : ''}${d.delta})</p><p class="pre">${d.feedback}</p>${safeUrl(d.recording) ? h`<a href="${d.recording}" target="_blank" rel="noopener">Watch the recording</a>` : ''}` : h`<span class="badge">prepare</span>`}</div>`)}`);
});

S('GET', '/me/profile', ctx => { const u = ctx.user; return page(ctx, 'Profile', h`<h1>Profile</h1>${form(ctx, '/me/profile', h`<label>League nickname<input name="nick" value="${u.nick}" maxlength="20"></label><label>Time zone<input name="tz" value="${u.tz}" required></label>
  <label><input type="checkbox" name="record_ok" ${u.record_ok ? 'checked' : ''}>I agree to debates being recorded${u.age === '18+' ? '' : ' (a parent or guardian ticks this)'}</label><br>
  <label>New password (leave empty to keep)<input type="password" name="password" minlength="8"></label><label>Current password (needed for a new one)<input type="password" name="current"></label><button>Save</button>`, 'narrow')}`); });
S('POST', '/me/profile', ctx => {
  const b = ctx.body; try { new Intl.DateTimeFormat('en', { timeZone: b.tz }); } catch { need(false, 'Unknown time zone. Example: Europe/Madrid'); }
  if (b.password) { need(check(b.current || '', ctx.user.pass), 'Current password is wrong.'); need(b.password.length >= 8, 'Password too short.'); run('UPDATE users SET pass=? WHERE id=?', hash(b.password), ctx.user.id); run('DELETE FROM sessions WHERE user_id=? AND token<>?', ctx.user.id, ctx.sid); }
  run('UPDATE users SET nick=?,tz=?,record_ok=? WHERE id=?', b.nick?.trim().slice(0, 20) || null, b.tz, b.record_ok ? 1 : 0, ctx.user.id);
  return redirect('/me/profile', 'Saved.');
});

S('GET', '/me/review', ctx => { const r = get('SELECT * FROM reviews WHERE user_id=?', ctx.user.id); return page(ctx, 'Review', h`<h1>Your review</h1>${form(ctx, '/me/review', h`<label>Stars<select name="stars">${options([5, 4, 3, 2, 1].map(n => [n, n]), r?.stars)}</select></label><label>Your words<textarea name="text" required maxlength="800">${r?.text}</textarea></label><label><input type="checkbox" required>You may show this publicly with my first name (initial only for under-18s)</label><br><button>Send</button>`, 'narrow')}`); });
S('POST', '/me/review', ctx => {
  const stars = Number(ctx.body.stars), text = ctx.body.text?.trim();
  need(stats(ctx.user.id).lessons > 0, 'You can review after your first lesson.'); need(text && text.length <= 800 && [1, 2, 3, 4, 5].includes(stars), 'Check your review.');
  run("INSERT INTO reviews(user_id,stars,text,at) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET stars=excluded.stars,text=excluded.text,status='pending'", ctx.user.id, stars, text, Date.now());
  return redirect('/me', 'Thank you! It appears after your teacher approves it.');
});
