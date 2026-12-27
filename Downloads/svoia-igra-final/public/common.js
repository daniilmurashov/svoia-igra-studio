const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nameOf = (state, id) => esc(state.players.find((p) => p.id === id)?.name || '—');

function toast(message) {
  let t = $('#toast');
  if (!t) { t = document.body.appendChild(document.createElement('div')); t.id = 'toast'; }
  t.textContent = message;
  t.classList.remove('hidden');
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.add('hidden'), 3500);
}

const timerBar = (timer) => timer
  ? `<div class="bar"><i style="--from:${timer.left / timer.duration};animation-duration:${timer.left}ms"></i></div>` : '';

// Соединение с сервером, само восстанавливается после сна телефона или обрыва Wi-Fi.
function connect({ hello, onMessage }) {
  let ws;
  let retry;
  const offline = document.body.appendChild(document.createElement('div'));
  offline.id = 'offline';
  offline.textContent = 'Нет связи с Mac, переподключаюсь…';
  offline.className = 'hidden';
  const api = {
    send(msg) { if (ws?.readyState === 1) ws.send(JSON.stringify(msg)); else toast('Нет связи'); },
    hello() { const h = hello(); if (h && ws?.readyState === 1) api.send({ type: 'hello', ...h }); },
  };
  function open() {
    clearTimeout(retry);
    ws = new WebSocket(`ws://${location.host}`);
    ws.onopen = () => { offline.className = 'hidden'; api.hello(); };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.type === 'error') toast(m.message);
      onMessage(m);
    };
    ws.onclose = () => { offline.className = ''; retry = setTimeout(open, 1000); };
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && ws.readyState > 1) open(); });
  open();
  return api;
}
