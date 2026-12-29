import { all, setting } from '../db.js';
import { route, page, h, listPrice, LANG } from '../lib.js';

const shown = r => r.age === '18+' ? r.name.split(' ')[0] : r.name[0] + '.';

route('GET', '/', null, ctx => {
  const reviews = all("SELECT r.*,u.name,u.age FROM reviews r JOIN users u ON u.id=r.user_id WHERE status='published' ORDER BY r.at DESC");
  const video = /(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/.exec(setting('youtube'))?.[1];
  const data = JSON.stringify({ en: listPrice('en'), es: listPrice('es'), disc5: +setting('disc5'), disc10: +setting('disc10'),
    units: all('SELECT lang,level,title,checkpoint FROM units ORDER BY id') });
  const log = [['19', 'Studying Computer Science at Trinity College Dublin', 'after a first year at DCU'], ['17', 'Started teaching English', '2 years of students since'], ['15', 'Tested at C1 English in school', ''], ['13', 'Moved to Ireland', 'and learned to live in English']];

  return page(ctx, 'English and Spanish lessons', h`
<div id="data" data-json="${data}" hidden></div>
<section class="hero">
  <div>
    <h1>${setting('headline')}</h1>
    <p class="lead">${setting('intro')}</p>
    <p class="actions"><a class="btn" href="/signup">Book a free trial</a><a class="btn ghost" href="#try">Test your English</a></p>
    <p class="dim">Online, 1-to-1. English €${listPrice('en')}, Spanish €${listPrice('es')} per hour.</p>
  </div>
  <figure class="win portrait">
    <figcaption><span class="tab">daniil.jpg</span><button type="button" id="codeview" aria-pressed="false">View as code</button></figcaption>
    <div class="stage"><img id="face" src="/assets/portrait.webp" alt="Daniil Murashov, smiling, in a suit and tie" width="600" height="600"><canvas id="glyphs" width="600" height="600" aria-hidden="true"></canvas></div>
    <p class="status"><span id="status">Move over the photo. It is made of words you will learn.</span></p>
  </figure>
</section>

<section class="win term" aria-label="Interactive terminal">
  <div class="bartop"><span class="tab">ask.sh</span><span class="dim">Click a command or type your own</span></div>
  <div id="out" class="out" aria-live="polite"></div>
  <div class="chips">${['about', 'lesson', 'price', 'debate', 'hola', 'book'].map(c => h`<button type="button" class="chip" data-cmd="${c}">${c}</button>`)}</div>
  <form id="cmd"><span>$</span><input id="in" autocomplete="off" spellcheck="false" aria-label="Command" placeholder="help"></form>
</section>

<section id="lesson">
  <h2>One hour, four moves</h2><p class="sub">Click a block to see what happens in it.</p>
  <div class="timeline" role="tablist">${[['Warm-up', '10 min', 10], ['Grammar', '20 min', 20], ['Debate', '15 min', 15], ['Words and game', '10–15 min', 15]].map(([n, t, w], i) => h`<button type="button" role="tab" data-step="${i}" style="flex:${w}" aria-selected="${i === 1 ? 'true' : 'false'}"><b>${n}</b><small>${t}</small></button>`)}</div>
  <div class="win step">
    <div data-panel="0" hidden><p>We talk about your week, so you start speaking before you start worrying. Then we set one goal for the hour.</p><pre>goal = "tell a story in the past without stopping"</pre></div>
    <div data-panel="1"><p>One topic, chosen for you. I keep your mistakes in your lesson log, shown like a code review:</p><pre><span class="del">- I live here since six years.</span>
<span class="add">+ I have lived here for six years.</span>
<span class="com"># "for" + a length of time, "since" + a starting point</span></pre></div>
    <div data-panel="2" hidden><p>You take a side and defend it. I push back with points of information. If you are tired, we discuss instead.</p><pre>you:    "The main reason is cost."
daniil: "Point of information: cost for whom?"
you:    "I take your point, but..."</pre></div>
    <div data-panel="3" hidden><p>New words for your word bank, then a different activity each week: guessing the word, reading and discussing, and more.</p><pre>word_bank.push("reliable", "to weigh up", "on the other hand")</pre></div>
  </div>
</section>

<section id="try" class="two">
  <div class="win quiz">
    <div class="bartop"><span class="tab">level_check.test</span><span class="dim" id="qcount"></span></div>
    <h2>How is your English?</h2><div class="progress"><i id="qbar"></i></div>
    <p id="question" class="q"></p><div id="answers"></div><p id="explain" class="explain" aria-live="polite"></p>
    <button type="button" id="next" hidden>Next question</button>
  </div>
  <div class="win arena">
    <div class="bartop"><span class="tab">debate_arena.run</span></div>
    <h2>Could you argue this?</h2>
    <p id="motion" class="motion">Homework should be abolished.</p>
    <p class="actions"><button type="button" id="spin" class="ghost">New motion</button><button type="button" id="side">Give me a side</button></p>
    <div class="clock"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="52"/><circle id="arc" class="fill" cx="60" cy="60" r="52" pathLength="100" stroke-dasharray="100 100" transform="rotate(-90 60 60)"/><text id="secs" x="60" y="71" text-anchor="middle">60</text></svg>
    <div><b id="yourside">Pick a side, then speak for 60 seconds.</b><p><button type="button" id="timer" class="ghost">Start timer</button></p></div></div>
    <p class="dim">Useful: "The main reason is…", "On top of that…", "I take your point, but…", "To sum up…"</p>
  </div>
</section>

<section id="map">
  <h2>Your route from A2 to C2</h2><p class="sub">Every student has a map. Clear the units, pass the checkpoint, move up.</p>
  <div class="win graph">
    <div class="bartop"><button type="button" class="chip on" data-lang="en">English</button><button type="button" class="chip" data-lang="es">Spanish</button></div>
    <div id="levels" class="levels"></div><ol id="units" class="units" aria-live="polite"></ol>
  </div>
</section>

<section id="about">
  <h2>Who is teaching you</h2>
  <div class="two">
    <div>
      <p class="pre lead">${setting('about')}</p>
      <ul class="tags">${['Russian', 'Ukrainian', 'English', 'Spanish (B2–C1)', 'Played football professionally', 'Debating'].map(t => h`<li>${t}</li>`)}</ul>
    </div>
    <ol class="gitlog">${log.map(([age, what, more]) => h`<li><code>age ${age}</code><b>${what}</b><span>${more}</span></li>`)}</ol>
  </div>
  ${video ? h`<div class="win videowin"><div class="bartop"><span class="tab">introduction.mp4</span></div>
    <button type="button" class="facade" data-video="${video}" aria-label="Play my introduction video"><img src="https://i.ytimg.com/vi/${video}/hqdefault.jpg" alt=""><span class="play">▶</span></button></div>` : ''}
</section>

<section id="prices">
  <h2>What it costs</h2><p class="sub">The first trial lesson in each language is free.</p>
  <div class="win calc">
    <div><label>Language<select id="clang"><option value="en">English</option><option value="es">Spanish</option></select></label>
    <label>Lessons per week: <b id="nval">2</b><input id="nweek" type="range" min="1" max="5" value="2"></label>
    <p class="dim">${Object.entries(LANG).map(([k, n]) => h`${n} €${listPrice(k)} per hour. ${setting(k + '_note')}. `)}</p></div>
    <div class="total"><span class="huge" id="cost"></span><span>for 4 weeks</span><p id="hours" class="dim"></p><a class="btn" href="/signup">Book a free trial</a></div>
  </div>
</section>

<section>
  <h2>Reviews</h2>${reviews.length ? h`<div class="grid">${reviews.map(r => h`<div class="card"><div class="stars">${'★'.repeat(r.stars)}</div><p>${r.text}</p><b>${shown(r)}</b></div>`)}</div>` : h`<p class="sub">Reviews from students of this site will appear here.</p>`}
</section>

<section>
  <h2>Questions</h2>${[['What level do I need?', 'For English, around upper A2 or lower B1, so you already know some everyday phrases.'], ['Where are lessons?', 'Online on Google Meet.'], ['What if I need to cancel?', 'Cancel or move a lesson at least 24 hours ahead and you keep your lesson credit. Later than that, I decide case by case.'], ['How do I pay?', 'By Revolut or bank transfer. Your lessons appear once I confirm the payment.'], ['Can children join?', 'Yes. Anyone under 18 signs up with a parent or guardian.']].map(([q, a]) => h`<details class="faq"><summary>${q}</summary><p>${a}</p></details>`)}
</section>

<section class="final"><h2>Your first lesson is free</h2><p class="lead">Meet me, try a lesson, then decide.</p><a class="btn" href="/signup">Book a free trial</a></section>`, { home: true });
});
