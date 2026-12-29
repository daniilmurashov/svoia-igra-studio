import { all, get, run, tx, setting, DEFAULTS } from '../db.js';
import { route, page, h, form, options, redirect, need, addCredit, balance, listPrice, stats, fmt, zoned, hash, token, safeUrl, LANG, HOUR, TEACHER_TZ } from '../lib.js';

const T = (m, p, fn) => route(m, p, 'teacher', fn);
const student = id => { const u = get("SELECT * FROM users WHERE id=? AND role='student'", id); need(u, 'No such student.'); return u; };
const LEVELS = ['A2', 'B1', 'B2', 'C1', 'C2'];

T('GET', '/admin', ctx => {
  const q = st => all('SELECT b.*,u.name FROM bookings b JOIN users u ON u.id=b.user_id WHERE status=? ORDER BY at', st);
  const booked = q('booked'), late = q('late');
  const month = new Date(); month.setDate(1); month.setHours(0, 0, 0, 0);
  const earned = get("SELECT COALESCE(SUM(amount),0) n FROM payments WHERE status='paid' AND at>=?", month.getTime()).n;
  const count = sql => get(sql).n;
  const months = [...Array(6)].map((_, i) => { const a = new Date(month); a.setMonth(a.getMonth() - (5 - i)); const b = new Date(a); b.setMonth(b.getMonth() + 1);
    return [a.toLocaleString('en-IE', { month: 'short' }), get("SELECT COALESCE(SUM(amount),0) n FROM payments WHERE status='paid' AND at>=? AND at<?", a.getTime(), b.getTime()).n]; });
  const max = Math.max(1, ...months.map(m => m[1]));
  const chart = h`<h2>Income, last 6 months</h2><div class="card"><svg class="bars" viewBox="0 0 600 180" role="img" aria-label="Income by month">${months.map(([n, v], i) => h`<rect x="${i * 100 + 20}" y="${145 - v / max * 120}" width="60" height="${v / max * 120 + 3}" rx="5"/><text x="${i * 100 + 50}" y="170">${n}</text><text x="${i * 100 + 50}" y="${138 - v / max * 120}">€${v}</text>`)}</svg></div>`;
  return page(ctx, 'HQ', h`<h1>Coach HQ</h1><div class="grid">${[['€' + earned, 'paid this month', '/admin/payments'], ['€' + Math.round(earned * setting('tax_rate')) / 100, 'set aside for tax', '/admin/settings'], [count("SELECT COUNT(*) n FROM payments WHERE status='pending'"), 'payments to confirm', '/admin/payments'], [count("SELECT COUNT(*) n FROM homework WHERE status='submitted'"), 'homework to review', '/admin/students'], [count("SELECT COUNT(*) n FROM reviews WHERE status='pending'"), 'reviews to approve', '/admin/reviews']].map(([n, t, l]) => h`<a class="card" href="${l}"><div class="big">${n}</div>${t}</a>`)}</div>
  ${get('SELECT 1 FROM hours') ? '' : h`<p class="flash">Students can't book yet. <a href="/admin/schedule">Add your weekly hours</a>.</p>`}
  ${late.length ? h`<h2>Late cancellations: your call</h2>${late.map(b => h`<div class="card">${b.name} · ${fmt(b.at)} ${form(ctx, `/admin/booking/${b.id}`, h`<button name="do" value="refund">${b.trial ? 'Allow new trial' : 'Give credit back'}</button> <button class="alt" name="do" value="keep">Keep it</button>`)}</div>`)}` : ''}
  ${chart}<h2>Lessons</h2>${booked.map(b => h`<div class="card"><a href="/admin/student/${b.user_id}">${b.name}</a> · ${LANG[b.lang]} ${b.trial ? h`<span class="badge">trial</span>` : ''} · ${fmt(b.at)} ${form(ctx, `/admin/booking/${b.id}`, h`<button name="do" value="done">Done</button> <button class="alt" name="do" value="cancel">Cancel</button>`, 'inline')}</div>`)}${safeUrl(setting('meet')) ? h`<a class="btn" href="${setting('meet')}" target="_blank" rel="noopener">Open my Meet room</a>` : ''}`);
});
T('POST', '/admin/booking/:id', (ctx, id) => tx(() => {
  const b = get('SELECT * FROM bookings WHERE id=?', id), act = ctx.body.do; need(b, 'No such lesson.');
  const set = s => run('UPDATE bookings SET status=? WHERE id=?', s, id);
  if (b.status === 'booked' && act === 'done') set('done');
  else if (b.status === 'booked' && act === 'cancel') { set('cancelled'); if (!b.trial) addCredit(b.user_id, b.lang, 1, 'Teacher cancelled'); }
  else if (b.status === 'late' && act === 'refund') { set('cancelled'); if (!b.trial) addCredit(b.user_id, b.lang, 1, 'Late cancel refunded'); }
  else if (b.status === 'late' && act === 'keep') set('forfeit');
  else need(false, 'Already handled.');
  return redirect('/admin', 'Updated.');
}));

T('GET', '/admin/students', ctx => page(ctx, 'Students', h`<h1>Students</h1><div class="card scroll"><table><tr><th>Name</th><th>Level</th><th>Age</th><th>EN / ES credits</th><th>Homework waiting</th></tr>${all("SELECT * FROM users WHERE role='student' ORDER BY name").map(u => h`<tr><td><a href="/admin/student/${u.id}">${u.name}</a></td><td>${u.level}</td><td>${u.age}</td><td>${balance(u.id, 'en')} / ${balance(u.id, 'es')}</td><td>${get("SELECT COUNT(*) n FROM homework WHERE user_id=? AND status='submitted'", u.id).n}</td></tr>`)}</table></div>`));

T('GET', '/admin/student/:id', (ctx, id) => {
  const u = student(id), s = stats(id), p = `/admin/student/${id}`;
  const units = all('SELECT units.*,progress.state FROM units LEFT JOIN progress ON unit_id=units.id AND user_id=? ORDER BY units.id', id);
  return page(ctx, u.name, h`<h1>${u.name} <span class="badge">${s.rank}</span></h1><p>${u.email} · ${u.tz} · ${s.lessons} lessons · recording ${u.record_ok ? 'agreed' : 'not agreed'}${u.parent_name ? h`<br>Parent: ${u.parent_name}, ${u.parent_email}` : ''}</p>
  <h2>Plan for this student</h2>${form(ctx, p, h`<label>Level<select name="level">${options(LEVELS.map(l => [l, l]), u.level)}</select></label><label>Own English price (empty = €${listPrice('en')})<input type="number" step="0.5" min="0" name="price_en" value="${u.price_en}"></label><label>Own Spanish price (empty = €${listPrice('es')})<input type="number" step="0.5" min="0" name="price_es" value="${u.price_es}"></label><label><input type="checkbox" name="pay_later" ${u.pay_later ? 'checked' : ''}>Can book now and pay later (negative credits = owed)</label><br><button>Save</button>`, 'card narrow')}
  ${form(ctx, p + '/credit', h`<b>Adjust credits</b> <select name="lang">${options(Object.entries(LANG))}</select><input type="number" name="n" value="1" required><button>Apply</button>`, 'inline')}
  <h2>New lesson note</h2>${form(ctx, p + '/note', h`<label>Date<input type="date" name="date" required value="${new Date().toISOString().slice(0, 10)}"></label><label>What we covered<textarea name="covered" required></textarea></label><label>Mistakes and corrections<textarea name="errors"></textarea></label><label>New words (one per line)<textarea name="vocab"></textarea></label><label>Slides or document link (https)<input name="link"></label><button>Save note</button>`, 'card')}
  ${all('SELECT * FROM notes WHERE user_id=? ORDER BY date DESC, id DESC', id).map(n => h`<div class="card"><b>${n.date}</b><p class="pre">${n.covered}</p><p class="pre dim">${n.errors}</p></div>`)}
  <h2>Homework</h2>${form(ctx, p + '/homework', h`<label>Title<input name="title" required></label><label>Task<textarea name="task" required></textarea></label><label>Due<input type="date" name="due"></label><button>Set homework</button>`, 'card')}
  ${all('SELECT * FROM homework WHERE user_id=? ORDER BY id DESC', id).map(w => h`<div class="card"><b>${w.title}</b> <span class="badge">${w.status}</span><p class="pre">${w.answer}</p>${w.status === 'set' ? '' : form(ctx, `/admin/feedback/${w.id}`, h`<label>Feedback<textarea name="feedback" required>${w.feedback}</textarea></label><button>Send feedback</button>`)}</div>`)}
  <h2>Learning map</h2>${form(ctx, p + '/map', h`${units.map(x => h`<label class="inline card">${LANG[x.lang]} ${x.level}: ${x.title} <select name="u${x.id}">${options([['', '–'], ['doing', 'in progress'], ['done', 'cleared']], x.state || '')}</select></label>`)}<br><button>Save map</button>`)}
  <h2>Account</h2>${form(ctx, p + '/password', h`<button>Make a new temporary password</button>`, 'inline')} <a class="inline" href="${p}/export">Download their data</a>
  ${form(ctx, p + '/delete', h`<label><input type="checkbox" name="sure" required>Delete this student and all their data for good</label> <button class="alt">Delete</button>`)}`);
});
const back = (id, m = 'Saved.') => redirect(`/admin/student/${id}`, m);
T('POST', '/admin/student/:id', (ctx, id) => { student(id); const b = ctx.body, price = v => v === '' || v === undefined ? null : Math.max(0, Number(v) || 0); need(LEVELS.includes(b.level), 'Bad level.'); run('UPDATE users SET level=?,price_en=?,price_es=?,pay_later=? WHERE id=?', b.level, price(b.price_en), price(b.price_es), b.pay_later ? 1 : 0, id); return back(id); });
T('POST', '/admin/student/:id/credit', (ctx, id) => { student(id); const n = Number(ctx.body.n); need(LANG[ctx.body.lang] && Number.isInteger(n) && n && Math.abs(n) <= 100, 'Enter a whole number.'); addCredit(id, ctx.body.lang, n, 'Teacher adjustment'); return back(id); });
T('POST', '/admin/student/:id/note', (ctx, id) => { student(id); const b = ctx.body; need(b.date && b.covered, 'Add a date and what you covered.'); run('INSERT INTO notes(user_id,date,covered,errors,vocab,link) VALUES(?,?,?,?,?,?)', id, b.date, b.covered, b.errors, b.vocab?.replace(/\r/g, ''), safeUrl(b.link)); return back(id); });
T('POST', '/admin/student/:id/homework', (ctx, id) => { student(id); const b = ctx.body; need(b.title && b.task, 'Add a title and task.'); run('INSERT INTO homework(user_id,title,task,due) VALUES(?,?,?,?)', id, b.title, b.task, b.due); return back(id); });
T('POST', '/admin/feedback/:id', (ctx, id) => { const w = get('SELECT * FROM homework WHERE id=?', id); need(w, 'Not found.'); run("UPDATE homework SET feedback=?,status='reviewed' WHERE id=?", ctx.body.feedback, id); return back(w.user_id); });
T('POST', '/admin/student/:id/map', (ctx, id) => { student(id); tx(() => { run('DELETE FROM progress WHERE user_id=?', id); for (const x of all('SELECT id FROM units')) { const v = ctx.body['u' + x.id]; if (v === 'doing' || v === 'done') run('INSERT INTO progress VALUES(?,?,?)', id, x.id, v); } }); return back(id); });
T('POST', '/admin/student/:id/password', (ctx, id) => { student(id); const p = token().slice(0, 10); run('UPDATE users SET pass=? WHERE id=?', hash(p), id); run('DELETE FROM sessions WHERE user_id=?', id); return back(id, `Temporary password: ${p}`); });
T('GET', '/admin/student/:id/export', (ctx, id) => { const { pass, ...u } = student(id); const data = { profile: u }; for (const t of ['bookings', 'credits', 'payments', 'notes', 'homework', 'progress', 'debaters', 'reviews']) data[t] = all(`SELECT * FROM ${t} WHERE user_id=?`, id); return { type: 'application/json', name: `student-${id}.json`, file: JSON.stringify(data, null, 2) }; });
T('POST', '/admin/student/:id/delete', (ctx, id) => { student(id); need(ctx.body.sure, 'Tick the box first.'); run('DELETE FROM users WHERE id=?', id); return redirect('/admin/students', 'Deleted.'); });

T('GET', '/admin/payments', ctx => page(ctx, 'Payments', h`<h1>Payments</h1><p>Check Revolut or your bank for the reference, then confirm.</p>${all('SELECT p.*,u.name FROM payments p JOIN users u ON u.id=p.user_id ORDER BY status<>\'pending\', p.id DESC').map(p => h`<div class="card"><b>€${p.amount}</b> from ${p.name} · ${p.qty} × ${LANG[p.lang]} · ${p.method} · <b>${p.ref}</b> <span class="badge">${p.status}</span> ${p.status === 'pending' ? form(ctx, `/admin/payment/${p.id}`, h`<button name="do" value="paid">Money received</button> <button class="alt" name="do" value="rejected">Reject</button>`, 'inline') : ''}</div>`)}`));
T('POST', '/admin/payment/:id', (ctx, id) => tx(() => {
  const p = get("SELECT * FROM payments WHERE id=? AND status='pending'", id), s = ctx.body.do; need(p && ['paid', 'rejected'].includes(s), 'Already handled.');
  run('UPDATE payments SET status=?,at=? WHERE id=?', s, Date.now(), id); if (s === 'paid') addCredit(p.user_id, p.lang, p.qty, p.ref);
  return redirect('/admin/payments', s === 'paid' ? 'Confirmed. Credits added.' : 'Rejected.');
}));

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
T('GET', '/admin/schedule', ctx => page(ctx, 'Schedule', h`<h1>Schedule</h1><p>Irish time. Students see these in their own time zone, as 1-hour slots, at least 12 hours ahead.</p>
  ${form(ctx, '/admin/hours', h`<label>Day<select name="day">${options([1, 2, 3, 4, 5, 6, 0].map(i => [i, DAYS[i]]))}</select></label><label>From<input type="time" name="start" required></label><label>To<input type="time" name="finish" required></label><button>Add hours</button>`, 'card narrow')}
  ${all('SELECT * FROM hours ORDER BY (day+6)%7,start').map(r => h`<div class="card">${DAYS[r.day]} ${r.start}–${r.finish} ${form(ctx, `/admin/hours/${r.id}`, h`<button class="alt">Remove</button>`, 'inline')}</div>`)}
  <h2>Days off</h2>${form(ctx, '/admin/off', h`<input type="date" name="day" required><button>Block day</button>`, 'inline')}${all('SELECT * FROM off ORDER BY day').map(r => form(ctx, '/admin/off', h`<input type="hidden" name="day" value="${r.day}"><button class="alt" name="remove" value="1">${r.day} ✕</button>`, 'inline'))}
  <p class="dim">Blocking a day hides new slots. It does not cancel lessons already booked.</p>`));
T('POST', '/admin/hours', ctx => { const b = ctx.body; need(b.start < b.finish && +b.day >= 0 && +b.day <= 6, 'End time must be after start.'); run('INSERT INTO hours(day,start,finish) VALUES(?,?,?)', +b.day, b.start, b.finish); return redirect('/admin/schedule'); });
T('POST', '/admin/hours/:id', (ctx, id) => { run('DELETE FROM hours WHERE id=?', id); return redirect('/admin/schedule'); });
T('POST', '/admin/off', ctx => { run(ctx.body.remove ? 'DELETE FROM off WHERE day=?' : 'INSERT OR IGNORE INTO off VALUES(?)', ctx.body.day); return redirect('/admin/schedule'); });

T('GET', '/admin/debates', ctx => {
  const people = all("SELECT * FROM users WHERE role='student' ORDER BY level,rating DESC");
  // suggested pairs: same level, closest rating
  const pairs = people.slice(1).map((b, i) => [people[i], b]).filter(([a, b]) => a.level === b.level);
  return page(ctx, 'Debates', h`<h1>Debate League</h1>${pairs.length ? h`<div class="card"><b>Suggested matches</b>${pairs.map(([a, b]) => h`<div>${a.name} vs ${b.name} (${a.level}, ${a.rating} / ${b.rating})</div>`)}</div>` : ''}
  ${form(ctx, '/admin/debates', h`<label>Language<select name="lang">${options(Object.entries(LANG))}</select></label><label>Motion<input name="topic" required></label><label>Date and time (Irish time)<input type="datetime-local" name="at" required></label><label>Preparation notes<textarea name="prep"></textarea></label>
  <b>Players</b>${people.map(u => h`<label>${u.name} (${u.level}, ${u.rating}) <select name="p${u.id}">${options([['', 'not playing'], ['for', 'for'], ['against', 'against']])}</select></label>`)}<button>Create debate</button>`, 'card')}
  ${all('SELECT * FROM debates ORDER BY at DESC').map(d => { const ps = all('SELECT p.*,u.name,u.record_ok FROM debaters p JOIN users u ON u.id=p.user_id WHERE debate_id=?', d.id); const consent = ps.every(p => p.record_ok);
    return h`<div class="card"><h3>${d.topic} <span class="badge">${d.status}</span></h3><p>${LANG[d.lang]} · ${fmt(d.at)} · ${ps.map(p => `${p.name} (${p.side})`).join(', ')}</p>${d.status === 'done' ? h`<p>Winner: ${d.winner}</p>` : form(ctx, `/admin/debate/${d.id}`, h`<label>Winner<select name="winner">${options([['for', 'For'], ['against', 'Against'], ['draw', 'Draw']])}</select></label>${ps.map(p => h`<label>Feedback for ${p.name}<textarea name="f${p.user_id}" required></textarea></label>`)}
    ${consent ? h`<label>Recording link (https)<input name="recording"></label>` : h`<p class="flash">Do not record: not every player has agreed.</p>`}<button>Finish and rank</button>`)}${form(ctx, `/admin/debate/${d.id}/delete`, h`<button class="link">${d.status === 'done' ? 'Delete (ratings stay)' : 'Delete debate'}</button>`)}</div>`; })}`);
});
T('POST', '/admin/debates', ctx => tx(() => {
  const b = ctx.body, picks = all("SELECT id FROM users WHERE role='student'").map(u => [u.id, b['p' + u.id]]).filter(([, s]) => s === 'for' || s === 'against');
  need(LANG[b.lang] && b.topic && b.at, 'Fill in the motion and time.'); need(picks.some(p => p[1] === 'for') && picks.some(p => p[1] === 'against'), 'Each side needs at least one student.');
  const [d, t] = b.at.split('T'); const id = run('INSERT INTO debates(lang,topic,at,prep) VALUES(?,?,?,?)', b.lang, b.topic, zoned(d, t, TEACHER_TZ), b.prep).lastInsertRowid;
  for (const [uid, side] of picks) run('INSERT INTO debaters(debate_id,user_id,side) VALUES(?,?,?)', id, uid, side);
  return redirect('/admin/debates', 'Debate created. Players can see it now.');
}));
T('POST', '/admin/debate/:id', (ctx, id) => tx(() => {
  const b = ctx.body, d = get("SELECT * FROM debates WHERE id=? AND status='open'", id); need(d && ['for', 'against', 'draw'].includes(b.winner), 'Already finished.');
  const ps = all('SELECT p.*,u.rating,u.record_ok FROM debaters p JOIN users u ON u.id=p.user_id WHERE debate_id=?', id);
  const avg = side => { const l = ps.filter(p => p.side === side); need(l.length, 'Each side needs a player.'); return l.reduce((a, p) => a + p.rating, 0) / l.length; };
  const expected = 1 / (1 + 10 ** ((avg('against') - avg('for')) / 400)), result = b.winner === 'draw' ? 0.5 : b.winner === 'for' ? 1 : 0;
  const delta = Math.round(32 * (result - expected));
  for (const p of ps) { const x = p.side === 'for' ? delta : -delta; run('UPDATE debaters SET feedback=?,delta=? WHERE debate_id=? AND user_id=?', b['f' + p.user_id], x, id, p.user_id); run('UPDATE users SET rating=rating+? WHERE id=?', x, p.user_id); }
  run("UPDATE debates SET status='done',winner=?,recording=? WHERE id=?", b.winner, ps.every(p => p.record_ok) ? safeUrl(b.recording) : '', id);
  return redirect('/admin/debates', 'Ranked.');
}));
T('POST', '/admin/debate/:id/delete', (ctx, id) => { run('DELETE FROM debates WHERE id=?', id); return redirect('/admin/debates'); });

T('GET', '/admin/reviews', ctx => page(ctx, 'Reviews', h`<h1>Reviews</h1>${all('SELECT r.*,u.name FROM reviews r JOIN users u ON u.id=r.user_id ORDER BY r.at DESC').map(r => h`<div class="card"><b>${r.name}</b> ${'★'.repeat(r.stars)} <span class="badge">${r.status}</span><p>${r.text}</p>${form(ctx, `/admin/review/${r.id}`, h`<button name="do" value="published">Publish</button> <button class="alt" name="do" value="hidden">Hide</button>`)}</div>`)}`));
T('POST', '/admin/review/:id', (ctx, id) => { need(['published', 'hidden'].includes(ctx.body.do), 'Bad action.'); run('UPDATE reviews SET status=? WHERE id=?', ctx.body.do, id); return redirect('/admin/reviews'); });

const FIELDS = { headline: 'Headline', intro: 'Intro line', about: 'About me', youtube: 'YouTube intro video link', meet: 'Your Google Meet link', revolut: 'Revolut tag', iban: 'IBAN', account_name: 'Bank account name', contact: 'Contact email shown in footer', price_en: 'English: amount you want to keep (€)', price_es: 'Spanish: amount you want to keep (€)', tax_rate: 'Tax set-aside % (students pay price ÷ (1 − this), rounded up)', disc5: 'Discount % for 5+ lessons', disc10: 'Discount % for 10+ lessons', en_note: 'English level note', es_note: 'Spanish level note' };
T('GET', '/admin/settings', ctx => page(ctx, 'Settings', h`<h1>Settings</h1><p class="flash">Students currently pay €${listPrice('en')} for English and €${listPrice('es')} for Spanish.</p>${form(ctx, '/admin/settings', h`${Object.entries(FIELDS).map(([k, label]) => h`<label>${label}${k === 'about' ? h`<textarea name="${k}" rows="8">${setting(k)}</textarea>` : h`<input name="${k}" value="${setting(k)}">`}</label>`)}<button>Save</button>`, 'card')}`));
T('POST', '/admin/settings', ctx => { const b = ctx.body; for (const k of ['price_en', 'price_es', 'tax_rate', 'disc5', 'disc10']) need(b[k] !== '' && +b[k] >= 0 && +b[k] <= (k.startsWith('price') ? 500 : 60), `Check the number for: ${FIELDS[k]}`);
  for (const k in DEFAULTS) if (k in b) run('INSERT INTO settings VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, b[k].trim().replace(/\r/g, '')); return redirect('/admin/settings', 'Saved.'); });
