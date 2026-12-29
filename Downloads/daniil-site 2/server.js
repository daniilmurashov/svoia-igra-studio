import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { get, run } from './db.js';
import { routes, page, h, Oops, redirect, token } from './lib.js';
import './pages/home.js';
import './pages/public.js';
import './pages/student.js';
import './pages/admin.js';

const attempts = new Map();
export const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const send = (code, type, body, extra = {}) => { res.writeHead(code, { 'content-type': type, 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'x-frame-options': 'DENY',
    'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https:; frame-src https://www.youtube-nocookie.com; script-src 'self'; frame-ancestors 'none'", ...extra }); res.end(body); };
  try {
    if (url.pathname === '/style.css' || url.pathname === '/tz.js') return send(200, url.pathname.endsWith('css') ? 'text/css' : 'text/javascript', readFileSync(new URL('./public' + url.pathname, import.meta.url)));
    const asset = /^\/assets\/([\w-]+\.(webp|woff2|js|svg))$/.exec(url.pathname);
    if (asset && existsSync(new URL('./public/assets/' + asset[1], import.meta.url))) return send(200, { webp: 'image/webp', woff2: 'font/woff2', js: 'text/javascript', svg: 'image/svg+xml' }[asset[2]], readFileSync(new URL('./public/assets/' + asset[1], import.meta.url)), { 'cache-control': 'max-age=600' });
    const sid = /(?:^|; )sid=([a-f0-9]+)/.exec(req.headers.cookie || '')?.[1];
    const session = sid && get('SELECT * FROM sessions WHERE token=? AND expires>?', sid, Date.now());
    const ctx = { req, path: url.pathname, q: Object.fromEntries(url.searchParams), body: {}, csrf: session?.csrf || '', sid,
      user: session ? get('SELECT * FROM users WHERE id=?', session.user_id) : null,
      login(user) { const t = token(); run('INSERT INTO sessions VALUES(?,?,?,?)', t, user.id, token(), Date.now() + 14 * 864e5); res.setHeader('set-cookie', `sid=${t}; HttpOnly; SameSite=Lax; Path=/; Max-Age=1209600`); },
      limit(key) { const k = key + req.socket.remoteAddress, a = (attempts.get(k) || []).filter(t => t > Date.now() - 6e5); if (a.length >= 8) throw new Oops('Too many attempts. Wait 10 minutes.'); a.push(Date.now()); attempts.set(k, a); } };
    let match; const r = routes.find(r => r.method === req.method && (match = r.re.exec(url.pathname)));
    if (!r) return send(404, 'text/html', page(ctx, 'Not found', h`<h1>Level not found</h1><a href="/">Back home</a>`));
    if (r.role && !ctx.user) return send(303, 'text/plain', '', { location: '/login' });
    if (r.role && ctx.user.role !== r.role) return send(403, 'text/plain', 'Not allowed');
    if (req.method === 'POST') {
      const o = req.headers.origin; if (o && new URL(o).host !== req.headers.host) return send(403, 'text/plain', 'Bad origin');
      let data = ''; for await (const c of req) { data += c; if (data.length > 1e5) return send(413, 'text/plain', 'Too large'); }
      const p = new URLSearchParams(data); ctx.body = Object.fromEntries(p); ctx.many = k => p.getAll(k);
      if (ctx.user && ctx.body.csrf !== ctx.csrf) return send(403, 'text/plain', 'Form expired. Reload the page.');
    }
    let out;
    try { out = await r.fn(ctx, ...match.slice(1).map(Number)); }
    catch (e) { if (!(e instanceof Oops)) throw e; const back = new URL(req.headers.referer || url.href, 'http://x'); back.searchParams.delete('msg'); out = redirect(back.pathname + back.search, e.message); }
    if (out.redirect) return send(303, 'text/plain', '', { location: out.redirect });
    if (out.file) return send(200, out.type, out.file, { 'content-disposition': `attachment; filename="${out.name}"` });
    send(200, 'text/html; charset=utf-8', out);
  } catch (e) { console.error(e); if (!res.headersSent) send(500, 'text/plain', 'Something went wrong'); }
});
const port = process.env.PORT ?? 3000;
server.listen(port, '127.0.0.1', () => process.env.PORT === '0' || console.log(`Open http://localhost:${port}`));
