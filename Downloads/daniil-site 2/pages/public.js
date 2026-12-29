import { get, run } from '../db.js';
import { route, page, h, form, redirect, need, hash, check } from '../lib.js';

const teacherExists = () => get("SELECT 1 FROM users WHERE role='teacher'");
function signupPage(ctx, setup) {
  return page(ctx, setup ? 'Teacher setup' : 'Sign up', h`<h1>${setup ? 'Create teacher account' : 'Join the training'}</h1>${form(ctx, setup ? '/setup' : '/signup', h`
  <label>${setup ? 'Your name' : "Student's full name"}<input name="name" required maxlength="80"></label>
  <label>Email<input type="email" name="email" required></label><label>Password (8+ characters)<input type="password" name="password" minlength="8" required></label>
  <input type="hidden" name="tz" value="Europe/Dublin">
  ${setup ? '' : h`<label>Student's age<select name="age"><option>18+</option><option value="16-17">16 or 17</option><option value="u16">Under 16</option></select></label>
  <div class="card"><b>Under 18? A parent or guardian fills this in.</b><label>Parent's name<input name="parent_name"></label><label>Parent's email<input type="email" name="parent_email"></label>
  <label><input type="checkbox" name="parent_ok">I am the parent or guardian and I agree to these lessons and to the privacy notice</label></div>
  <label><input type="checkbox" name="privacy" required>I have read the <a href="/privacy">privacy notice</a></label><br>`}
  <button>Create account</button>`, 'narrow')}<script src="/tz.js"></script>`);
}
function createUser(ctx, role) {
  ctx.limit('signup'); const b = ctx.body, email = (b.email || '').trim().toLowerCase(), name = (b.name || '').trim();
  need(name && name.length <= 80 && /^\S+@\S+\.\S+$/.test(email), 'Enter your name and a valid email.');
  need((b.password || '').length >= 8, 'Password needs at least 8 characters.');
  need(!get('SELECT 1 FROM users WHERE email=?', email), 'That email already has an account.');
  const age = role === 'teacher' ? '18+' : ['18+', '16-17', 'u16'].includes(b.age) ? b.age : null;
  need(age, 'Choose an age group.');
  if (age !== '18+') need(b.parent_name && /\S+@\S+/.test(b.parent_email || '') && b.parent_ok, 'A parent or guardian must add their name, email and agreement.');
  let tz = b.tz; try { new Intl.DateTimeFormat('en', { timeZone: tz }); } catch { tz = 'Europe/Dublin'; }
  const id = run('INSERT INTO users(role,name,email,pass,tz,age,parent_name,parent_email,created) VALUES(?,?,?,?,?,?,?,?,?)', role, name, email, hash(b.password), tz || 'Europe/Dublin', age, b.parent_name || null, b.parent_email || null, Date.now()).lastInsertRowid;
  ctx.login({ id });
}
route('GET', '/signup', null, ctx => signupPage(ctx));
route('POST', '/signup', null, ctx => { createUser(ctx, 'student'); return redirect('/me', 'Welcome! Book your free trial below.'); });
route('GET', '/setup', null, ctx => teacherExists() ? redirect('/login') : signupPage(ctx, true));
route('POST', '/setup', null, ctx => { need(!teacherExists(), 'The teacher account already exists.'); createUser(ctx, 'teacher'); return redirect('/admin', 'Set your weekly hours and payment details next.'); });
route('GET', '/login', null, ctx => page(ctx, 'Log in', h`<h1>Log in</h1>${teacherExists() ? '' : h`<p class="flash">First time? <a href="/setup">Create the teacher account</a>.</p>`}${form(ctx, '/login', h`<label>Email<input type="email" name="email" required></label><label>Password<input type="password" name="password" required></label><button>Enter</button>`, 'narrow')}<p class="dim">Forgot your password? Ask Daniil for a new one.</p>`));
route('POST', '/login', null, ctx => {
  ctx.limit('login'); const u = get('SELECT * FROM users WHERE email=?', (ctx.body.email || '').trim().toLowerCase());
  need(u && check(ctx.body.password || '', u.pass), 'Wrong email or password.');
  ctx.login(u); return redirect(u.role === 'teacher' ? '/admin' : '/me');
});
route('POST', '/logout', null, ctx => { run('DELETE FROM sessions WHERE token=?', ctx.sid || ''); return redirect('/'); });
route('GET', '/privacy', null, ctx => page(ctx, 'Privacy', h`<h1>Privacy notice</h1><div class="card"><p><b>What is stored:</b> your name, email, age group, parent details for under-18s, bookings, payment records (never card or bank numbers), lesson notes, homework, debate results and reviews.</p><p><b>Why:</b> to run your lessons. Data is not sold or used for advertising. Only you and your teacher see your notes and homework. Other students see your league nickname and rating.</p><p><b>Recordings:</b> debates are recorded only if every participant has agreed (a parent agrees for under-18s). You can withdraw agreement in your profile.</p><p><b>Your rights:</b> ask your teacher for a copy, a correction or deletion of your data. You can also complain to the Irish Data Protection Commission.</p></div>`));
