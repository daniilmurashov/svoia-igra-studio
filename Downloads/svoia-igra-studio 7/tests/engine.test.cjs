'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { GameEngine, validatePack, checkAnswer } = require('../electron/engine.cjs');
const pack = JSON.parse(fs.readFileSync(path.join(__dirname,'../packs/family-evening.json'),'utf8'));
const op = {role:'operator'};
const player = id => ({role:'player',id});
function setup(mode='judge') {
  let now=1000, pending=null, next=1;
  const engine=new GameEngine(pack,{random:()=>0.5,now:()=>now,setTimeout:(fn,ms)=>{pending={fn,ms,id:next++};return pending.id;},clearTimeout:id=>{if(pending?.id===id)pending=null;}});
  engine.joinPlayer({id:'a',name:'Аня',avatar:'🦊'});
  engine.joinPlayer({id:'b',name:'Борис',avatar:'🦉'});
  engine.joinPlayer({id:'c',name:'Саша',avatar:'🐼'});
  engine.dispatch(op,{type:'mode',mode});
  engine.dispatch(op,{type:'start'});
  return {engine, tick(ms=1000){if(!pending)throw new Error('No timer');const t=pending;pending=null;now+=ms;t.fn();}, setNow(v){now=v;}};
}
function pick(e,t=0,i=0){e.dispatch(op,{type:'pick',themeIndex:t,questionIndex:i});}

test('Пакет содержит ровно 3 раунда × 6 тем × 5 вопросов и 7 финальных тем',()=>{
  assert.deepEqual(validatePack(pack),[]);
  assert.deepEqual(pack.rounds.map(r=>r.themes.length),[6,6,6]);
  assert.deepEqual(pack.rounds.map(r=>r.themes.map(t=>t.questions.length)),[[5,5,5,5,5,5],[5,5,5,5,5,5],[5,5,5,5,5,5]]);
  assert.equal(pack.final.themes.length,7);
});

test('В партии ровно три места; четвёртый участник не допускается',()=>{
  const engine=new GameEngine(pack);
  engine.joinPlayer({id:'a',name:'Аня'});engine.joinPlayer({id:'b',name:'Борис'});engine.joinPlayer({id:'c',name:'Саша'});
  assert.equal(engine.state.players.length,3);
  assert.throws(()=>engine.joinPlayer({id:'d',name:'Четвёртый'}),/ровно три места/);
});


test('Ведущий может удалить участника в лобби, освободить место и подключить нового игрока',()=>{
  const engine=new GameEngine(pack);
  engine.joinPlayer({id:'a',name:'Аня',avatar:'🦊'});
  engine.joinPlayer({id:'b',name:'Борис',avatar:'🦉'});
  engine.joinPlayer({id:'c',name:'Саша',avatar:'🐼'});
  const removed=engine.dispatch(op,{type:'removePlayer',playerId:'b'});
  assert.equal(removed.name,'Борис');
  assert.deepEqual(engine.state.players.map(p=>p.id),['a','c']);
  assert.deepEqual(engine.state.players.map(p=>p.seat),['left','centre']);
  assert.ok(engine.state.revokedPlayerIds.includes('b'));
  assert.throws(()=>engine.joinPlayer({id:'b',name:'Борис'}),/удалено ведущим/);
  engine.joinPlayer({id:'d',name:'Даша',avatar:'🐯'});
  assert.equal(engine.state.players.length,3);
  assert.deepEqual(engine.state.players.map(p=>p.seat),['left','centre','right']);
  engine.dispatch(op,{type:'newGame'});
  assert.ok(engine.state.revokedPlayerIds.includes('b'),'removed phone token stays revoked after starting a new game');
});

test('Удаление участника доступно только ведущему и только в лобби',()=>{
  const engine=new GameEngine(pack);
  engine.joinPlayer({id:'a',name:'Аня'});
  engine.joinPlayer({id:'b',name:'Борис'});
  engine.joinPlayer({id:'c',name:'Саша'});
  assert.throws(()=>engine.dispatch(player('a'),{type:'removePlayer',playerId:'b'}),/только с MacBook/);
  engine.dispatch(op,{type:'start'});
  assert.throws(()=>engine.dispatch(op,{type:'removePlayer',playerId:'b'}),/недоступно/);
  assert.equal(engine.state.players.length,3);
});

test('Первый выбирающий определяется случайно, а не всегда одним и тем же местом',()=>{
  const engine=new GameEngine(pack,{random:()=>0.99});
  engine.joinPlayer({id:'a',name:'Аня'});engine.joinPlayer({id:'b',name:'Борис'});engine.joinPlayer({id:'c',name:'Саша'});
  engine.dispatch(op,{type:'start'});
  assert.equal(engine.state.chooserId,'c');
});

test('Приватный ответ виден только оператору до раскрытия',()=>{
  const {engine}=setup('judge');pick(engine,0,0);
  assert.equal(engine.operatorView().question.answer,'Канберра');
  assert.equal(engine.publicView().question.answer,undefined);
  assert.equal(engine.playerView('a').question.answer,undefined);
  engine.dispatch(op,{type:'openBuzz'});engine.dispatch(player('a'),{type:'buzz'});engine.dispatch(op,{type:'judge',correct:false});
  engine.dispatch(player('b'),{type:'buzz'});engine.dispatch(op,{type:'judge',correct:false});
  engine.dispatch(player('c'),{type:'buzz'});engine.dispatch(op,{type:'judge',correct:false});
  assert.equal(engine.state.phase,'reveal');
  assert.equal(engine.publicView().question.answer,'Канберра');
});

test('После неверного ответа соперники получают повторную возможность нажать кнопку',()=>{
  const {engine}=setup('judge');pick(engine,0,0);engine.dispatch(op,{type:'openBuzz'});
  engine.dispatch(player('a'),{type:'buzz'});engine.dispatch(op,{type:'judge',correct:false});
  assert.equal(engine.state.phase,'buzzing');
  assert.deepEqual(engine.state.question.eligible,['b','c']);
  engine.dispatch(player('b'),{type:'buzz'});assert.equal(engine.state.question.responderId,'b');
  engine.dispatch(op,{type:'judge',correct:true});
  assert.equal(engine.state.phase,'reveal');assert.equal(engine.state.question.winnerId,'b');
  assert.deepEqual(engine.state.players.map(p=>p.score),[-100,100,0]);
});


test('После восстановления вопроса игроки, уже получившие штраф, остаются исключёнными',()=>{
  const {engine}=setup('judge');pick(engine,0,0);engine.dispatch(op,{type:'openBuzz'});
  engine.dispatch(player('a'),{type:'buzz'});engine.dispatch(op,{type:'judge',correct:false});
  // Имитируем закрытие приложения и повторное открытие вопроса.
  engine.state.phase='questionRead';engine.state.question.responderId=null;engine.state.question.locked=false;
  engine.dispatch(op,{type:'openBuzz'});
  assert.deepEqual(engine.state.question.eligible,['b','c']);
});

test('В typed-режиме ответ печатает только игрок, который выиграл сигнал; проверка автоматическая',()=>{
  const {engine}=setup('typed');pick(engine,0,0);engine.dispatch(op,{type:'openBuzz'});
  engine.dispatch(player('a'),{type:'buzz'});
  assert.throws(()=>engine.dispatch(player('b'),{type:'typedAnswer',text:'Канберра'}));
  engine.dispatch(player('a'),{type:'typedAnswer',text:'канберра'});
  assert.equal(engine.state.phase,'reveal');assert.equal(engine.state.question.winnerId,'a');
  assert.equal(engine.state.players[0].score,100);
});

test('Строгая проверка ответа не засчитывает похожие, но неверные слова и числа',()=>{
  assert.equal(checkAnswer('Москва','Канберра'),false);
  assert.equal(checkAnswer('1962','1961'),false);
  assert.equal(checkAnswer('ПЁТР ИЛЬИЧ ЧАЙКОВСКИЙ','Пётр Ильич Чайковский'),true);
  assert.equal(checkAnswer('Чайковский','Пётр Ильич Чайковский',['Чайковский']),true);
});

test('Кот в мешке передаётся сопернику, и цену выбирает получивший его игрок',()=>{
  const {engine}=setup('judge');engine.state.roundIndex=1;pick(engine,0,4);
  assert.equal(engine.state.phase,'catAssign');
  assert.throws(()=>engine.dispatch(player('a'),{type:'catTransfer',playerId:'c'}));
  engine.dispatch(player('b'),{type:'catTransfer',playerId:'a'});
  assert.equal(engine.state.phase,'catPrice');
  engine.dispatch(player('a'),{type:'catPrice',which:'maximum'});
  assert.equal(engine.state.phase,'questionRead');
  assert.equal(engine.state.question.price,1000);
  assert.equal(engine.state.question.responderId,'a');
  engine.dispatch(op,{type:'openBuzz'});
  assert.equal(engine.state.phase,'answering');
  engine.dispatch(op,{type:'judge',correct:true});
  assert.equal(engine.state.players.find(p=>p.id==='a').score,1000);
});


test('Текст и медиа специальных вопросов не раскрываются до завершения передачи или торгов',()=>{
  const {engine}=setup('judge');
  engine.state.roundIndex=1;
  pick(engine,0,4); // Кот в мешке в теме «Архитектура и искусство»
  assert.equal(engine.state.phase,'catAssign');
  assert.equal(engine.publicView().question.prompt,'');
  assert.equal(engine.publicView().question.image,null);
  assert.ok(engine.operatorView().question.prompt);
  engine.dispatch(player('b'),{type:'catTransfer',playerId:'a'});
  assert.equal(engine.publicView().question.prompt,'');
  engine.dispatch(player('a'),{type:'catPrice',which:'minimum'});
  assert.ok(engine.publicView().question.prompt);
  engine.state.phase='board';engine.state.question=null;engine.state.used={};
  pick(engine,2,4); // Аукцион в теме «Европейская география»
  assert.equal(engine.state.phase,'auction');
  assert.equal(engine.publicView().question.prompt,'');
  assert.ok(engine.operatorView().question.prompt);
});

test('Аукцион: ставка переходит в право единоличного ответа',()=>{
  const {engine}=setup('judge');pick(engine,3,4);
  assert.equal(engine.state.phase,'auction');
  engine.dispatch(player('b'),{type:'bid',amount:500});
  engine.dispatch(player('c'),{type:'bid',pass:true});
  engine.dispatch(player('a'),{type:'bid',pass:true});
  assert.equal(engine.state.phase,'questionRead');
  assert.equal(engine.state.question.responderId,'b');
  engine.dispatch(op,{type:'openBuzz'});engine.dispatch(op,{type:'judge',correct:true});
  assert.equal(engine.state.players.find(p=>p.id==='b').score,500);
});

test('Вопрос от спонсора отвечает только выбравший игрок; ошибка не штрафуется, успех удваивает цену',()=>{
  const {engine}=setup('judge');pick(engine,4,4);
  const chooser=engine.state.chooserId;
  assert.equal(engine.state.question.responderId,chooser);
  engine.dispatch(op,{type:'openBuzz'});
  assert.equal(engine.state.phase,'answering');
  assert.throws(()=>engine.dispatch(player(chooser==='a'?'b':'a'),{type:'buzz'}));
  engine.dispatch(op,{type:'judge',correct:false});
  assert.equal(engine.state.players.find(p=>p.id===chooser).score,0);
  assert.equal(engine.state.phase,'reveal');
  engine.state.phase='board';engine.state.question=null;engine.state.used={};
  pick(engine,4,4);engine.dispatch(op,{type:'openBuzz'});engine.dispatch(op,{type:'judge',correct:true});
  assert.equal(engine.state.players.find(p=>p.id===chooser).score,1000);
});


test('Перестрелка при ничьей допускает только лидеров и определяет победителя без изменения очков',()=>{
  const {engine}=setup('judge');
  engine.state.players[0].score=500;engine.state.players[1].score=500;engine.state.players[2].score=100;
  engine.state.phase='finished';
  engine.dispatch(op,{type:'startTieBreak'});
  assert.equal(engine.state.phase,'tieBreakRead');
  assert.equal(engine.publicView().question.answer,undefined);
  engine.dispatch(op,{type:'openBuzz'});
  assert.equal(engine.state.phase,'tieBreakBuzzing');
  assert.throws(()=>engine.dispatch(player('c'),{type:'buzz'}));
  engine.dispatch(player('a'),{type:'buzz'});
  engine.dispatch(op,{type:'judge',correct:false});
  assert.deepEqual(engine.state.question.eligible,['b']);
  engine.dispatch(player('b'),{type:'buzz'});
  engine.dispatch(op,{type:'judge',correct:true});
  assert.equal(engine.state.phase,'finished');
  assert.equal(engine.state.tieBreak.winnerId,'b');
  assert.deepEqual(engine.state.players.map(p=>p.score),[500,500,100]);
});

test('Если пять вопросов перестрелки не дали правильного ответа, сохраняется ничья',()=>{
  const {engine}=setup('judge');
  engine.state.players[0].score=300;engine.state.players[1].score=300;engine.state.players[2].score=0;
  engine.state.phase='finished';engine.dispatch(op,{type:'startTieBreak'});
  for(let i=0;i<5;i++){
    engine.dispatch(op,{type:'openBuzz'});
    engine.dispatch(player('a'),{type:'buzz'});engine.dispatch(op,{type:'judge',correct:false});
    engine.dispatch(player('b'),{type:'buzz'});engine.dispatch(op,{type:'judge',correct:false});
    assert.equal(engine.state.phase,'tieBreakReveal');
    engine.dispatch(op,{type:'continue'});
  }
  assert.equal(engine.state.phase,'finished');
  assert.equal(engine.state.tieBreak.draw,true);
  assert.equal(engine.state.tieBreak.winnerId,null);
});

test('Финал: три игрока исключают темы по очереди, ставки скрыты и ответы оценивает судья',()=>{
  const {engine}=setup('judge');engine.state.players.forEach(p=>p.score=1000);
  for(let r=0;r<3;r++){
    engine.state.phase='roundEnd';
    engine.dispatch(op,{type:'nextRound'});
  }
  assert.equal(engine.state.phase,'finalThemes');
  for(let i=0;i<6;i++){
    const id=engine.state.final.activeIds[engine.state.final.turnIndex];
    const theme=engine.state.final.topics.find(t=>!t.removed);
    engine.dispatch(player(id),{type:'removeFinalTheme',topicIndex:theme.index});
  }
  assert.equal(engine.state.phase,'finalStakes');
  const active=engine.state.final.activeIds;
  for(const id of active)engine.dispatch(player(id),{type:'finalStake',amount:100});
  assert.equal(engine.state.phase,'finalAnswer');
  assert.equal(engine.playerView(active[0]).finalYourStake,100);
  assert.equal(engine.playerView(active[1]).finalYourStake,100);
  for(const id of active)engine.dispatch(player(id),{type:'finalAnswer',answer:'Ответ'});
  assert.equal(engine.state.phase,'finalJudgement');
  for(const id of active)engine.dispatch(op,{type:'judgeFinal',playerId:id,correct:true});
  assert.equal(engine.state.phase,'finished');
  assert.equal(engine.state.players.every(p=>p.score===1100),true);
});

test('Ведущий может засчитать неверно распознанный письменный ответ',()=>{
  const t=setup('typed'),e=t.engine;
  pick(e);
  const q=e.state.question,chooser=e.state.chooserId;
  e.dispatch(op,{type:'openBuzz'});
  e.dispatch(player(chooser),{type:'buzz'});
  const before=e.state.players.find(p=>p.id===chooser).score;
  e.dispatch(player(chooser),{type:'typedAnswer',text:'совсем другой ответ'});
  assert.equal(e.state.players.find(p=>p.id===chooser).score,before-q.price);
  // остальные не отвечают, окно ставок истекает
  while(e.state.phase==='buzzing')t.tick(9000);
  assert.equal(e.state.phase,'reveal');
  e.dispatch(op,{type:'acceptAttempt',playerId:chooser});
  assert.equal(e.state.players.find(p=>p.id===chooser).score,before+q.price);
  assert.equal(e.state.question.winnerId,chooser);
  assert.throws(()=>e.dispatch(op,{type:'acceptAttempt',playerId:chooser}),/уже засчитан/);
  assert.throws(()=>e.dispatch(player(chooser),{type:'acceptAttempt',playerId:chooser}),/только с MacBook/);
});
