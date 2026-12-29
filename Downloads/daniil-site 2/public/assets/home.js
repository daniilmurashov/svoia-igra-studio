const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const data = JSON.parse($('#data').dataset.json);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* portrait made of words: compiles into the photo, then a lens shows the "source" */
(() => {
  const img = $('#face'), canvas = $('#glyphs'), g = canvas.getContext('2d'), btn = $('#codeview');
  const code = document.createElement('canvas'); code.width = code.height = 600;
  let lens = null, full = false, scan = calm ? 1 : 0, started = null;
  const paint = () => {
    g.clearRect(0, 0, 600, 600);
    if (full) return g.drawImage(code, 0, 0);
    if (scan < 1) {
      const y = scan * 600;
      g.drawImage(code, 0, y, 600, 600 - y, 0, y, 600, 600 - y);
      g.fillStyle = '#7cf5c4'; g.fillRect(0, y - 2, 600, 3);
    } else if (lens) {
      g.save(); g.beginPath(); g.arc(lens.x, lens.y, 95, 0, 7); g.clip();
      g.fillStyle = '#0c1024'; g.fillRect(0, 0, 600, 600); g.drawImage(code, 0, 0); g.restore();
      g.strokeStyle = '#7cf5c4'; g.lineWidth = 2; g.beginPath(); g.arc(lens.x, lens.y, 95, 0, 7); g.stroke();
    }
  };
  // while compiling, only the part above the scan line shows the real photo
  const clip = () => { img.style.clipPath = full ? 'inset(0 0 100% 0)' : `inset(0 0 ${(1 - scan) * 100}% 0)`; };
  const animate = t => { started ??= t; scan = Math.min(1, Math.max(0, (t - started - 900) / 1800)); clip(); paint(); if (scan < 1) requestAnimationFrame(animate); };
  const build = () => {
    const s = document.createElement('canvas'); s.width = s.height = 90;
    const sg = s.getContext('2d', { willReadFrequently: true }); sg.filter = 'contrast(1.4) brightness(1.08)'; sg.drawImage(img, 0, 0, 90, 90);
    const px = sg.getImageData(0, 0, 90, 90).data, c = code.getContext('2d');
    const words = 'argue because however debate fluency porque aunque reliable listen speak weigh hablar '.replace(/ /g, '·');
    c.font = '700 8.5px "JetBrains Mono", monospace'; c.textBaseline = 'top';
    let k = 0;
    const z = 600 / 90;
    for (let y = 0; y < 90; y++) for (let x = 0; x < 90; x++) {
      const i = (y * 90 + x) * 4; if (px[i + 3] < 120) continue;
      const l = (px[i] * .3 + px[i + 1] * .59 + px[i + 2] * .11) / 255;
      const v = Math.min(1, Math.max(0, (l - .08) / .66)), hue = 262 - v * 105;
      c.fillStyle = `hsl(${hue} 80% ${8 + v * 52}% / .55)`; c.fillRect(x * z, y * z, z, z);
      c.fillStyle = `hsl(${hue} 95% ${22 + v * 70}%)`;
      c.fillText(words[k++ % words.length], x * z + 1, y * z);
    }
    clip(); paint(); if (!calm) requestAnimationFrame(animate);
  };
  Promise.all([img.decode(), document.fonts.load('700 10px "JetBrains Mono"')]).then(build);
  const move = e => { if (scan < 1) return; const r = canvas.getBoundingClientRect(); lens = { x: (e.clientX - r.left) * 600 / r.width, y: (e.clientY - r.top) * 600 / r.height }; paint(); };
  canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerdown', move);
  canvas.addEventListener('pointerleave', () => { lens = null; paint(); });
  btn.onclick = () => { full = !full; scan = 1; btn.textContent = full ? 'View photo' : 'View as code'; btn.setAttribute('aria-pressed', full); clip(); paint(); };
})();

/* terminal */
(() => {
  const out = $('#out'), input = $('#in');
  const replies = {
    help: ['Commands: about, lesson, price, debate, hola, book, clear'],
    about: ['Daniil, 19. Computer Science at Trinity College Dublin.', 'Teaching for 2 years. Speaks Russian, Ukrainian, English, Spanish.'],
    lesson: ['10 min warm-up, 20 min grammar, 15 min debate, 10-15 min words and a game.'],
    price: [`English: €${data.en} per hour. Spanish: €${data.es} per hour.`, 'First trial lesson: free.'],
    debate: ['Students are matched by level, get a motion, prepare, argue and get feedback and a rating.'],
    hola: ['¡Hola! Also here for Spanish. Try: book'],
    book: ['Opening sign up...']
  };
  const print = (text, cls) => { out.append(el('p', cls, text)); out.scrollTop = out.scrollHeight; };
  const run = cmd => {
    const c = cmd.trim().toLowerCase(); if (!c) return;
    if (c === 'clear') return out.replaceChildren();
    print('$ ' + c, 'typed');
    (replies[c] || [`Unknown command: ${c}. Type help.`]).forEach(t => print(t));
    if (c === 'book') setTimeout(() => location.href = '/signup', 700);
  };
  print('Hi! Ask me anything about lessons. Type help to see commands.');
  $('#cmd').onsubmit = e => { e.preventDefault(); run(input.value); input.value = ''; };
  $$('[data-cmd]').forEach(b => b.onclick = () => run(b.dataset.cmd));
})();

/* lesson timeline */
$$('[data-step]').forEach(b => b.onclick = () => {
  $$('[data-step]').forEach(x => x.setAttribute('aria-selected', x === b));
  $$('[data-panel]').forEach(p => p.hidden = p.dataset.panel !== b.dataset.step);
});

/* level check: first option listed is the correct one, shuffled on screen */
(() => {
  const Q = [
    ['Yesterday I ___ to the cinema.', ['went', 'go', 'have gone'], '"Yesterday" is a finished time, so use the past simple.'],
    ['She ___ in Dublin since 2021.', ['has lived', 'lives', 'is living'], '"Since" links a past start to now: present perfect.'],
    ['If it rains tomorrow, we ___ at home.', ['will stay', 'would stay', 'stayed'], 'A real future possibility: if + present, then will.'],
    ['I am looking forward to ___ from you.', ['hearing', 'hear', 'heard'], 'Here "to" is a preposition, so it takes the -ing form.'],
    ['The report ___ before you arrived.', ['had been finished', 'has been finished', 'was finishing'], 'Something done before another past moment: past perfect passive.'],
    ['Hardly ___ sat down when the phone rang.', ['had I', 'I had', 'I have'], 'After "Hardly" at the start, the word order flips.']];
  let i = 0, score = 0;
  const q = $('#question'), a = $('#answers'), ex = $('#explain'), next = $('#next');
  const show = () => {
    ex.textContent = ''; next.hidden = true; a.replaceChildren();
    $('#qbar').style.width = i / Q.length * 100 + '%';
    if (i === Q.length) {
      $('#qcount').textContent = 'done';
      q.textContent = `${score} of ${Q.length} correct`;
      ex.textContent = score <= 1 ? 'We may need to build some basics first. A trial lesson will show.' : score <= 3 ? 'You look around B1: a good place to start.' : score <= 5 ? 'You look around B2. Debate will suit you.' : 'B2 or higher. Time for harder motions.';
      ex.append(el('span', 'dim', ' This is a quick warm-up, not an official test.'));
      const again = el('button', 'ghost', 'Try again'); again.onclick = () => { i = score = 0; show(); };
      const book = el('a', 'btn', 'Book a free trial'); book.href = '/signup';
      a.append(book, again); return;
    }
    const [text, opts, why] = Q[i];
    $('#qcount').textContent = `${i + 1} of ${Q.length}`; q.textContent = text;
    [...opts].sort(() => Math.random() - .5).forEach(o => {
      const b = el('button', 'answer', o); b.type = 'button';
      b.onclick = () => {
        const right = o === opts[0]; if (right) score++;
        $$('.answer').forEach(x => { x.disabled = true; if (x.textContent === opts[0]) x.classList.add('right'); });
        if (!right) b.classList.add('wrong');
        ex.textContent = (right ? 'Correct. ' : 'Not quite. ') + why; next.hidden = false;
        next.textContent = i === Q.length - 1 ? 'See my result' : 'Next question';
      };
      a.append(b);
    });
  };
  next.onclick = () => { i++; show(); };
  show();
})();

/* debate arena */
(() => {
  const motions = ['Homework should be abolished.', 'Working from home beats the office.', 'Video games deserve to be called a sport.', 'City centres should be car-free.', 'AI will never replace learning a language.', 'University is not the only route to success.', 'Films are better with subtitles than dubbing.', 'Team sports teach more than individual ones.'];
  let m = 0, t = null;
  const stop = () => { clearInterval(t); t = null; $('#timer').textContent = 'Start timer'; };
  const set = s => { $('#secs').textContent = s; $('#arc').setAttribute('stroke-dasharray', `${s / .6} 100`); };
  $('#spin').onclick = () => { m = (m + 1 + Math.floor(Math.random() * (motions.length - 1))) % motions.length; $('#motion').textContent = motions[m]; $('#yourside').textContent = 'Pick a side, then speak for 60 seconds.'; stop(); set(60); };
  $('#side').onclick = () => { $('#yourside').textContent = Math.random() < .5 ? 'You argue FOR this motion.' : 'You argue AGAINST this motion.'; };
  $('#timer').onclick = () => {
    if (t) { stop(); return set(60); }
    const end = Date.now() + 60000; set(60); $('#timer').textContent = 'Stop';
    t = setInterval(() => { const s = Math.max(0, Math.ceil((end - Date.now()) / 1000)); set(s); if (!s) { stop(); $('#yourside').textContent = 'Time! How did it feel?'; } }, 250);
  };
})();

/* learning map */
(() => {
  let lang = 'en', level = 'B1';
  const draw = () => {
    const units = data.units.filter(u => u.lang === lang), levels = [...new Set(units.map(u => u.level))];
    if (!levels.includes(level)) level = levels[0];
    $('#levels').replaceChildren(...levels.map(l => { const b = el('button', 'node-btn' + (l === level ? ' on' : ''), l); b.type = 'button'; b.onclick = () => { level = l; draw(); }; return b; }));
    $('#units').replaceChildren(...units.filter(u => u.level === level).map(u => el('li', u.checkpoint ? 'check' : '', u.title)));
  };
  $$('[data-lang]').forEach(b => b.onclick = () => { lang = b.dataset.lang; $$('[data-lang]').forEach(x => x.classList.toggle('on', x === b)); draw(); });
  draw();
})();

/* price calculator */
(() => {
  const calc = () => {
    const n = +$('#nweek').value, q = n * 4, d = q >= 10 ? data.disc10 : q >= 5 ? data.disc5 : 0;
    $('#nval').textContent = n;
    $('#cost').textContent = '€' + Math.round(data[$('#clang').value] * q * (1 - d / 100) * 100) / 100;
    $('#hours').textContent = `${q} hours of lessons${d ? `, ${d}% pack discount included` : ''}`;
  };
  $('#nweek').oninput = calc; $('#clang').onchange = calc; calc();
})();

/* video loads only when asked */
$$('.facade img').forEach(i => { i.onerror = () => i.remove(); if (i.complete && !i.naturalWidth) i.remove(); });
$$('[data-video]').forEach(b => b.onclick = () => {
  const f = el('iframe', 'video'); f.src = `https://www.youtube-nocookie.com/embed/${b.dataset.video}?autoplay=1`;
  f.title = 'Introduction video'; f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'; f.referrerPolicy = 'strict-origin-when-cross-origin';
  b.replaceWith(f);
});

/* light follows the pointer across the grid */
if (!calm) addEventListener('pointermove', e => { document.body.style.setProperty('--x', e.pageX + 'px'); document.body.style.setProperty('--y', e.pageY + 'px'); });
