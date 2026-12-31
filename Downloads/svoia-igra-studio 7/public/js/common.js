'use strict';
const $ = (s, root=document) => root.querySelector(s);
const $$ = (s, root=document) => [...root.querySelectorAll(s)];
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = n => new Intl.NumberFormat('ru-RU').format(Number(n)||0);
const avatarSet = ['🦊','🦉','🐼','🐯','🐸','🦁','🐙','🦝','🐧'];
// randomUUID() is restricted to secure contexts in several mobile browsers.
// Phones join over the local Wi-Fi HTTP address, so provide a compatible UUID fallback.
function createClientToken() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  // RFC 4122 version 4 UUID layout.
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
function toast(message, type='error') {
  const el=$('#toast'); if(!el)return; el.textContent=message; el.className=`toast ${type}`; el.hidden=false;
  clearTimeout(toast.timer); toast.timer=setTimeout(()=>el.hidden=true,4200);
}
function mediaMarkup(q, large=false) {
  if(!q) return '';
  const parts=[];
  if(q.image) parts.push(`<figure class="media-frame ${large?'large':''} media-image"><img src="${esc(q.image)}" alt="Иллюстрация к вопросу"><figcaption>ВИЗУАЛЬНАЯ ПОДСКАЗКА</figcaption></figure>`);
  if(q.audio) parts.push(`<section class="media-audio" aria-label="Музыкальное задание"><div class="audio-disc" aria-hidden="true">♫</div><div class="audio-copy"><strong>МУЗЫКАЛЬНЫЙ ФРАГМЕНТ</strong><span>Прослушайте запись и определите произведение</span><div class="audio-wave" aria-hidden="true">${Array.from({length: twentyFour},(_,i)=>`<i style="--bar:${(i*7%13)+5}px;--delay:${(i%8)*.075}s"></i>`).join('')}</div></div><div class="audio-controls"><button type="button" class="media-play-button" data-media-play>▶ СЛУШАТЬ</button><audio data-media-element controls preload="metadata" src="${esc(q.audio)}"></audio></div></section>`);
  if(q.video) parts.push(`<figure class="media-frame video-frame"><video data-media-element controls playsinline preload="metadata" src="${esc(q.video)}"></video><figcaption>ВИДЕОЗАДАНИЕ</figcaption></figure>`);
  return parts.length?`<div class="media-stack">${parts.join('')}</div>`:'';
}
const twentyFour=24;
function takeMediaElements(scope=document) {
  return [...scope.querySelectorAll('[data-media-element]')].map(node=>({node,src:node.getAttribute('src'),tag:node.tagName}));
}
function restoreMediaElements(scope, saved=[]) {
  for(const item of saved){
    const replacement=[...scope.querySelectorAll('[data-media-element]')].find(node=>node!==item.node&&node.tagName===item.tag&&node.getAttribute('src')===item.src);
    if(replacement) replacement.replaceWith(item.node);
    else { try { item.node.pause(); item.node.currentTime=0; } catch {} }
  }
  wireMediaPlayers(scope);
}
function wireMediaPlayers(scope=document) {
  scope.querySelectorAll('audio[data-media-element],video[data-media-element]').forEach(media=>{
    const sync=()=>{
      const card=media.closest('.media-audio');
      if(card) card.classList.toggle('is-playing',!media.paused&&!media.ended);
      const button=card?.querySelector('[data-media-play]');
      if(button) button.textContent=media.paused?'▶ СЛУШАТЬ':'Ⅱ ПАУЗА';
    };
    if(media.dataset.visualBound!=='1'){
      media.dataset.visualBound='1';
      media.addEventListener('play',sync);media.addEventListener('pause',sync);media.addEventListener('ended',sync);
    }
    const button=media.closest('.media-audio')?.querySelector('[data-media-play]');
    if(button&&button.dataset.mediaPlayBound!=='1'){
      button.dataset.mediaPlayBound='1';
      button.addEventListener('click',()=>{
        if(media.paused) media.play().catch(()=>toast('Не удалось воспроизвести файл. Проверьте формат аудио.'));
        else media.pause();
      });
    }
    sync();
  });
}
function kindLabel(kind) {
  return ({cat:'КОТ В МЕШКЕ',auction:'АУКЦИОН',sponsor:'ВОПРОС ОТ СПОНСОРА',fifty_fifty:'50 НА 50'})[kind] || 'ВОПРОС';
}
function kindIcon(kind) { return ({cat:'🐈',auction:'🔨',sponsor:'✦',fifty_fifty:'½'})[kind] || '✦'; }
function questionText(q) { return q?.prompt || 'Мультимедийное задание'; }
function roundValues(i) { return [[100,200,300,400,500],[200,400,600,800,1000],[300,600,900,1200,1500]][i] || []; }
function connectSocket(onState, onEvent=()=>{}) {
  let ws, helloPayload=null, retry=null, manualClose=false;
  const api={
    setHello(payload){ helloPayload=payload; if(ws?.readyState===WebSocket.OPEN) ws.send(JSON.stringify({type:'hello',...helloPayload})); else open(); },
    clearHello(){ helloPayload=null; },
    send(action){ if(ws?.readyState===WebSocket.OPEN) ws.send(JSON.stringify({type:'action',action})); else toast('Нет связи со студией. Переподключаемся.'); },
    close(){manualClose=true;clearTimeout(retry);ws?.close();},
    get connected(){return ws?.readyState===WebSocket.OPEN;}
  };
  function open(){
    if(manualClose || ws?.readyState===WebSocket.OPEN || ws?.readyState===WebSocket.CONNECTING)return;
    const scheme=location.protocol==='https:'?'wss:':'ws:';
    ws=new WebSocket(`${scheme}//${location.host}`);
    ws.onopen=()=>{if(helloPayload)ws.send(JSON.stringify({type:'hello',...helloPayload}));};
    ws.onmessage=e=>{let m;try{m=JSON.parse(e.data)}catch{return} if(m.type==='error'){toast(m.message);api.onError?.(m);}else if(m.type==='removed'){api.onRemoved?.(m);}else if(m.type==='state'){if(m.state?.timer)m.state.timer.receivedAt=Date.now();onState(m.state);}else if(m.type==='event')onEvent(m.event);else if(m.type==='welcome')api.onWelcome?.(m);};
    ws.onclose=()=>{if(!manualClose){api.onConnection?.(false);retry=setTimeout(open,1300)}};
    ws.onerror=()=>{};
    ws.onopen=()=>{api.onConnection?.(true);if(helloPayload)ws.send(JSON.stringify({type:'hello',...helloPayload}));};
  }
  open(); return api;
}
async function api(url, options={}) {
  const res=await fetch(url,options); const type=res.headers.get('content-type')||'';
  const data=type.includes('json')?await res.json():await res.text();
  if(!res.ok){const message=typeof data==='string'?data:(data.errors||[data.message||'Ошибка запроса']).join('\n');throw new Error(message)}
  return data;
}
function remaining(timer){return timer?Math.max(0,Math.ceil((timer.left-Math.max(0,Date.now()-(timer.receivedAt||Date.now())))/1000)):0;}
function escapeAttr(s){return esc(s).replace(/`/g,'&#96;')}
