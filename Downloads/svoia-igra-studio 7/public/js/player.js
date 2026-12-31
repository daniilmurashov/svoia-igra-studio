'use strict';
const root=$('#player-root');
const store={get:k=>{try{return localStorage.getItem(`svoia:${k}`)||''}catch{return ''}},set:(k,v)=>{try{localStorage.setItem(`svoia:${k}`,v)}catch{}}};
let S=null, playerName=store.get('name'), token=store.get('token'), avatar=store.get('avatar')||'🦊', lastPhase=null, typedDraft='', finalDraft='', stakeDraft='', bidDraft='', reviewOpen=false;
const net=connectSocket(state=>{
 const old=lastPhase;lastPhase=state.phase;
 if(old!==state.phase){typedDraft='';stakeDraft='';bidDraft='';if(state.phase!=='finalAnswer')finalDraft='';if(state.phase==='finished')reviewOpen=false;}
 S=state;
 if(S.question?.responderId===S.you?.id && old!==S.phase)navigator.vibrate?.([120,50,120]);
 if(S.phase==='buzzing'&&S.canBuzz&&old!==S.phase)navigator.vibrate?.(80);
 render();
},event=>{});
net.onWelcome=m=>{token=m.token;playerName=m.name;store.set('token',token);store.set('name',playerName);};
net.onRemoved=m=>{net.clearHello();token='';playerName='';S=null;typedDraft='';finalDraft='';stakeDraft='';bidDraft='';store.set('token','');store.set('name','');renderJoin(m.message||'Ведущий освободил ваше место. Подключитесь заново.');};
net.onError=()=>{
 // A stale token or a full lobby must never leave the phone on the loading screen.
 if(!S?.joined){token='';store.set('token','');renderJoin();}
};
net.onConnection=connected=>{document.body.classList.toggle('offline-mode',!connected)};
if(token&&playerName)net.setHello({role:'player',token,name:playerName,avatar});else renderJoin();
function action(type,more={}){net.send({type,...more});}
function renderJoin(message=''){
 root.innerHTML=`<div class="phone-brand">СВОЯ ИГРА <span>УЧАСТНИК</span></div><section class="phone-card join-card"><div class="phone-kicker">ДОБРО ПОЖАЛОВАТЬ</div><h1>Займите своё<br><em>место за табло</em></h1><p>Введите имя и выберите значок, чтобы подключиться к семейной игре.</p>${message?`<div class="setting-note">${esc(message)}</div>`:''}<label class="phone-label">Ваше имя<input id="player-name" maxlength="18" placeholder="Например, Даня" value="${esc(playerName)}"></label><div class="phone-label">Ваш значок<div class="avatar-picker">${avatarSet.map(a=>`<button class="avatar-choice ${a===avatar?'selected':''}" data-avatar="${a}">${a}</button>`).join('')}</div></div><button class="gold-btn phone-main-btn" id="join-game">Подключиться к игре <span>→</span></button><div class="phone-footnote">После подключения этот телефон будет вашим игровым пультом.</div></section>`;
}
function statusCard(title,description,icon='✦'){return `<section class="phone-card phone-status"><div class="status-icon">${icon}</div><div class="phone-kicker">${esc(title)}</div><h2>${esc(description)}</h2></section>`;}
function promptCard(){const q=S.question;if(!q)return '';return `<section class="phone-card phone-question"><div class="phone-kicker">${esc(kindLabel(q.kind))} · ${fmt(q.price)} ОЧКОВ</div><h2>${esc(questionText(q))}</h2>${q.choices?.length?`<div class="phone-choices">${q.choices.map((x,i)=>`<span>${i+1}. ${esc(x)}</span>`).join('')}</div>`:''}${mediaMarkup(q,false)}</section>`;}
function boardChooser(){return `<section class="phone-card"><div class="phone-kicker">ВАШ ХОД</div><h2>Выберите тему и стоимость</h2><div class="phone-board">${(S.board||[]).map((t,ti)=>`<div class="phone-board-theme"><strong>${esc(t.name)}</strong><div>${t.questions.map((q,qi)=>`<button data-pick="${ti}:${qi}" ${q.used?'disabled':''}>${q.used?'—':fmt(q.value)}</button>`).join('')}</div></div>`).join('')}</div></section>`;}
function actionView(){
 const q=S.question||{}, me=S.you, phase=S.phase;
 if(phase==='board')return S.isChooser?boardChooser():statusCard('ТАБЛО ОТКРЫТО',`${S.players.find(p=>p.id===S.chooserId)?.name||'Игрок'} выбирает вопрос.`,'◈');
 if(phase==='questionRead')return statusCard('ВОПРОС ЧИТАЮТ ВСЛУХ','Слушайте вопрос. Кнопка сигнала появится после команды ведущего.','◷');
 if(phase==='tieBreakRead')return statusCard('ПЕРЕСТРЕЛКА','Начинается решающий дополнительный вопрос. Слушайте ведущего.','⚡');
 if(['buzzing','tieBreakBuzzing'].includes(phase))return S.canBuzz?`<section class="phone-card buzzer-card"><div class="phone-kicker">ПРИЁМ СИГНАЛОВ ОТКРЫТ</div><div class="buzzer-halo"><button class="buzzer-button" id="buzz-button"><span>НАЖАТЬ</span><strong>БУЗЗЕР</strong></button></div><p>Нажмите один раз. Не отпускайте — система зафиксирует первый сигнал.</p><div class="phone-countdown">${remaining(S.timer)} сек.</div></section>`:statusCard('ПРИЁМ СИГНАЛОВ', 'Сейчас вы не можете ответить на этот вопрос. Ждём сигнал другого игрока.','◉');
 if(['answering','tieBreakAnswering'].includes(phase))return S.canAnswer?(S.mode==='typed'?`<section class="phone-card answer-card"><div class="phone-kicker">ВАШ ОТВЕТ</div><h2>Напишите свой ответ</h2><p>Ответ будет проверен автоматически. Обратите внимание на точность имён, названий и чисел.</p><form id="answer-form"><input id="typed-answer" maxlength="300" autocomplete="off" placeholder="Введите ответ…" value="${esc(typedDraft)}" autofocus><button class="gold-btn phone-main-btn" type="submit">Отправить ответ <span>→</span></button></form><div class="phone-countdown">Осталось ${remaining(S.timer)} сек.</div></section>`:statusCard('ВАШ ОТВЕТ','Произнесите ответ вслух. Судья принимает решение с MacBook.','⚖')):statusCard('ОТВЕЧАЕТ СОПЕРНИК','Слушайте ответ. После ошибки ведущий снова откроет сигнал для оставшихся игроков.','◷');
 if(phase==='tieBreakReveal')return statusCard('ПЕРЕСТРЕЛКА','Правильный ответ раскрыт. Ведущий откроет следующий решающий вопрос.','⚡');
 if(phase==='reveal')return statusCard(q.winnerId?'ВОПРОС РЕШЁН':'ВОПРОС ЗАВЕРШЁН',q.winnerId?`${S.players.find(p=>p.id===q.winnerId)?.name||'Игрок'} ответил правильно.`:'Правильного ответа не было. Следующий выбор — у ведущего.','✦');
 if(phase==='catAssign')return S.isChooser?`<section class="phone-card"><div class="phone-kicker">КОТ В МЕШКЕ · ВАШ ХОД</div><h2>Передайте вопрос одному из соперников</h2><p>Вы не можете оставить этот вопрос себе.</p><div class="final-phone-themes">${S.players.filter(p=>p.id!==me.id).map(p=>`<button data-cat-target="${p.id}">${esc(p.avatar)} ${esc(p.name)}</button>`).join('')}</div></section>`:statusCard('КОТ В МЕШКЕ','Игрок, выбравший клетку, передаёт вопрос одному из соперников.','🐈');
 if(phase==='catPrice')return q.assignedId===me.id?`<section class="phone-card"><div class="phone-kicker">КОТ В МЕШКЕ</div><h2>Выберите стоимость вопроса</h2><div class="phone-choice-buttons"><button data-cat-price="minimum">${fmt(roundValues(S.roundIndex)[0])}</button><button data-cat-price="maximum">${fmt(roundValues(S.roundIndex)[4])}</button></div></section>`:statusCard('КОТ В МЕШКЕ','Игрок, которому передали вопрос, выбирает его стоимость.','🐈');
 if(phase==='auction'){
   const au=q.auction||{}, isTurn=au.turnId===me.id, max=Math.max(q.baseValue||0,me.score||0), min=au.leaderId?(au.highest+100):(q.baseValue||100);
   return isTurn?`<section class="phone-card answer-card"><div class="phone-kicker">АУКЦИОН · ВАШ ХОД</div><h2>${au.leaderId?`Лидер торгов: ${S.players.find(p=>p.id===au.leaderId)?.name||''}`:'Откройте торги первой ставкой'}</h2><div class="auction-price">${fmt(au.highest||0)} <small>очков</small></div><label class="phone-label">Ваша ставка<input id="bid-amount" type="number" step="100" min="${min}" max="${max}" value="${esc(bidDraft||min)}" inputmode="numeric"></label><button class="gold-btn phone-main-btn" id="bid-submit">Сделать ставку</button><div class="phone-choice-buttons">${au.leaderId?'<button class="secondary-phone" id="bid-pass">Пас</button>':''}<button class="danger-phone" id="bid-allin">Ва-банк · ${fmt(max)}</button></div></section>`:statusCard('АУКЦИОН',`Сейчас торгуется ${S.players.find(p=>p.id===au.turnId)?.name||'соперник'}.`,'🔨');
 }
 if(phase==='finalThemes')return S.canRemoveFinal?`<section class="phone-card"><div class="phone-kicker">ФИНАЛ · ВАШ ХОД</div><h2>Уберите одну тему</h2><div class="final-phone-themes">${S.final.topics.filter(t=>!t.removed).map(t=>`<button data-final-remove="${t.index}">${esc(t.name)}</button>`).join('')}</div></section>`:statusCard('ФИНАЛ · ВЫБОР ТЕМЫ',`Сейчас тему убирает ${S.players.find(p=>p.id===S.final.activeIds[S.final.turnIndex])?.name||'соперник'}.`,'◇');
 if(phase==='finalStakes')return S.inFinal?`<section class="phone-card"><div class="phone-kicker">ФИНАЛ · СТАВКА</div><h2>${esc(S.final.topic?.name||'Последняя тема')}</h2><p>Ваш счёт: <strong>${fmt(me.score)}</strong>. Выберите сумму, которую готовы поставить.</p><label class="phone-label">Ставка<input id="final-stake" type="number" min="1" max="${Math.max(1,me.score)}" value="${esc(stakeDraft||Math.max(1,Math.floor(me.score/2)))}" inputmode="numeric"></label><button class="gold-btn phone-main-btn" id="final-stake-submit" ${S.finalYourStake?'disabled':''}>Подтвердить ставку</button>${S.final.stakesDone?.includes(me.id)?'<div class="success-note">Ставка записана. Она скрыта от остальных участников.</div>':''}</section>`:statusCard('ФИНАЛ','Вы не участвуете в финале этого набора.','◇');
 if(phase==='finalAnswer')return S.inFinal?`<section class="phone-card answer-card"><div class="phone-kicker">ФИНАЛ · ПИСЬМЕННЫЙ ОТВЕТ</div><h2>${esc(S.final.topic?.name||'Финальный вопрос')}</h2><p>${esc(S.final.topic?.prompt||'')}</p>${S.final.answersDone?.includes(me.id)?`<div class="success-note">Ваш ответ записан:</div><div class="phone-question-answer">${esc(S.finalYourAnswer||'Ответ не указан')}</div>`:`<form id="final-answer-form"><textarea id="final-answer" maxlength="400" placeholder="Ваш ответ…">${esc(finalDraft)}</textarea><button class="gold-btn phone-main-btn" type="submit">Записать ответ</button></form>`}<div class="phone-countdown">${remaining(S.timer)} сек.</div></section>`:statusCard('ФИНАЛ','Ожидайте результатов.','◇');
 if(phase==='finalJudgement')return statusCard('ФИНАЛ','Судья проверяет письменные ответы участников.','⚖');
 if(phase==='roundEnd')return statusCard('РАУНД ЗАВЕРШЁН','Ведущий готовит следующий раунд.','✦');
 if(phase==='finished')return `<section class="phone-card"><div class="phone-kicker">ИГРА ОКОНЧЕНА</div><h2>${S.tieBreak?.winnerId===me.id?'Вы выиграли перестрелку!':S.tieBreak?.winnerId?'Перестрелка завершена':S.tieBreak?.draw?'Перестрелка не выявила победителя':'Спасибо за игру!'}</h2><p>Итоговый счёт:</p>${[...S.players].sort((a,b)=>b.score-a.score).map((p,i)=>`<div class="phone-score-line"><span>${i+1}. ${esc(p.avatar)} ${esc(p.name)}</span><strong>${fmt(p.score)}</strong></div>`).join('')}<button class="secondary-phone" id="open-review">${reviewOpen?'Скрыть разбор':'Разбор сыгранных вопросов'}</button></section>${reviewOpen?`<section class="phone-card phone-review"><div class="phone-kicker">ПОСЛЕ ИГРЫ</div><h2>Разбор вопросов</h2>${(S.log||[]).map((x,i)=>`<details class="phone-review-item"><summary><b>${i+1}. ${esc(x.theme||'')}</b><span>${esc(String(x.value??''))}</span></summary><p>${esc(x.prompt||'')}</p><div class="phone-review-answer">${esc(x.answer||'')}</div>${x.explanation?`<p>${esc(x.explanation)}</p>`:''}${(x.attempts||[]).map(a=>`<div class="phone-review-attempt">${esc(a.playerName||'Игрок')}: ${esc(a.response||'—')} · ${a.correct?'верно':'неверно'}</div>`).join('')}</details>`).join('')}</section>`:''}`;
 return statusCard('ОЖИДАНИЕ','Следите за экраном игры.','✦');
}
function render(){
 const playing=takeMediaElements(root);
 const typed=$('#typed-answer');if(typed)typedDraft=typed.value;const final=$('#final-answer');if(final)finalDraft=final.value;const stake=$('#final-stake');if(stake)stakeDraft=stake.value;const bid=$('#bid-amount');if(bid)bidDraft=bid.value;
 if(!S){if(!(token&&playerName))renderJoin();return;}
 if(!S.joined){renderJoin();return;}
 const me=S.you;
 root.innerHTML=`<header class="phone-header"><div class="phone-brand">СВОЯ ИГРА <span>УЧАСТНИК</span></div><div class="phone-score-badge"><span>${esc(me.avatar)}</span><b>${fmt(me.score)}</b></div></header><div class="phone-player-line"><strong>${esc(me.name)}</strong><span>${S.isChooser?'ВАШ ХОД':S.roundTitle||'ИГРА'}</span></div>${actionView()}<footer class="phone-footer">Подключено к домашней студии · ${S.roundTitle||'Ожидание'}</footer>`;
 restoreMediaElements(root,playing);
}
root.addEventListener('click',e=>{
 const a=e.target.closest('[data-avatar]');if(a){avatar=a.dataset.avatar;store.set('avatar',avatar);const n=$('#player-name')?.value||playerName;playerName=n;renderJoin();return;}
 if(e.target.closest('#join-game')){const name=$('#player-name').value.trim();if(!name){toast('Введите имя.');return;}playerName=name;token=token||createClientToken();store.set('name',name);store.set('token',token);store.set('avatar',avatar);net.setHello({role:'player',token,name,avatar});const button=$('#join-game');if(button){button.disabled=true;button.innerHTML='Подключаемся… <span>◌</span>';}return;}
 if(e.target.closest('#buzz-button')){action('buzz');return;}
 const pick=e.target.closest('[data-pick]')?.dataset.pick;if(pick){const [themeIndex,questionIndex]=pick.split(':').map(Number);action('pick',{themeIndex:Number(themeIndex),questionIndex:Number(questionIndex)});return;}
 const catTarget=e.target.closest('[data-cat-target]')?.dataset.catTarget;if(catTarget){action('catTransfer',{playerId:catTarget});return;}
 const price=e.target.closest('[data-cat-price]')?.dataset.catPrice;if(price){action('catPrice',{which:price});return;}
 const remove=e.target.closest('[data-final-remove]')?.dataset.finalRemove;if(remove!==undefined){action('removeFinalTheme',{topicIndex:Number(remove)});return;}
 if(e.target.closest('#bid-submit')){bidDraft=$('#bid-amount').value;action('bid',{amount:Number(bidDraft)});return;}
 if(e.target.closest('#bid-pass')){action('bid',{pass:true});return;}
 if(e.target.closest('#bid-allin')){action('bid',{allIn:true});return;}
 if(e.target.closest('#final-stake-submit')){stakeDraft=$('#final-stake').value;action('finalStake',{amount:Number(stakeDraft)});return;}
 if(e.target.closest('#open-review')){reviewOpen=!reviewOpen;render();return;}
});
root.addEventListener('input',e=>{if(e.target.id==='typed-answer')typedDraft=e.target.value;if(e.target.id==='final-answer')finalDraft=e.target.value;if(e.target.id==='final-stake')stakeDraft=e.target.value;if(e.target.id==='bid-amount')bidDraft=e.target.value;});
root.addEventListener('submit',e=>{
 if(e.target.id==='answer-form'){e.preventDefault();typedDraft=$('#typed-answer').value;action('typedAnswer',{text:typedDraft});}
 if(e.target.id==='final-answer-form'){e.preventDefault();finalDraft=$('#final-answer').value;action('finalAnswer',{answer:finalDraft});}
});

setInterval(()=>{$$('.phone-countdown').forEach(el=>{if(S?.timer)el.textContent=`${remaining(S.timer)} сек.`;});},250);
