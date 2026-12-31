'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../public/js/common.js'), 'utf8');
const context = { document: {}, console, Uint8Array, Math, Intl, setTimeout, clearTimeout };
vm.runInNewContext(`${source}\nglobalThis.__mediaMarkup = mediaMarkup;`, context);
const mediaMarkup = context.__mediaMarkup;
const pack = JSON.parse(fs.readFileSync(path.join(__dirname, '../packs/family-evening.json'), 'utf8'));

test('Вопрос может одновременно содержать изображение, аудио и видео', () => {
  const html = mediaMarkup({ image: '/media/a.svg', audio: '/media/a.wav', video: '/media/a.mp4' }, true);
  assert.match(html, /media-image/);
  assert.match(html, /data-media-element controls/);
  assert.match(html, /data-media-play/);
  assert.match(html, /<video data-media-element controls/);
  assert.equal((html.match(/<figure/g) || []).length, 2);
});

test('Все медиафайлы стартового набора существуют в комплекте', () => {
  let images=0,audios=0,videos=0;
  for (const round of pack.rounds) for (const theme of round.themes) for (const q of theme.questions) {
    for (const key of ['image','audio','video']) if (q[key]) {
      const file = path.join(__dirname, '../public', q[key].replace(/^\//,''));
      assert.ok(fs.existsSync(file), `Нет файла ${q[key]} в теме ${theme.name}`);
      if(key==='image') images++; if(key==='audio') audios++; if(key==='video') videos++;
    }
  }
  assert.ok(images >= 9, `Ожидалось не менее 9 изображений, найдено ${images}`);
  assert.ok(audios >= 3, `Ожидалось не менее 3 музыкальных заданий, найдено ${audios}`);
  assert.equal(videos, 0, 'Видео поддерживается редактором, но не навязывается в стартовом наборе.');
});

test('Аудиовопрос доступен на сцене и телефонах, а ответ остаётся скрытым до решения', () => {
  const { GameEngine } = require('../electron/engine.cjs');
  const qloc = (() => {
    for (let ri=0;ri<pack.rounds.length;ri++) for(let ti=0;ti<pack.rounds[ri].themes.length;ti++) for(let qi=0;qi<pack.rounds[ri].themes[ti].questions.length;qi++) {
      if(pack.rounds[ri].themes[ti].questions[qi].audio) return {ri,ti,qi,q:pack.rounds[ri].themes[ti].questions[qi]};
    }
  })();
  const engine = new GameEngine(pack,{random:()=>0,now:()=>1000,setTimeout:()=>1,clearTimeout:()=>{}});
  for(const [id,name] of [['a','Анна'],['b','Борис'],['c','Даня']]) engine.joinPlayer({id,name});
  engine.dispatch({role:'operator'},{type:'start'});
  engine.state.roundIndex=qloc.ri;
  engine.dispatch({role:'operator'},{type:'pick',themeIndex:qloc.ti,questionIndex:qloc.qi});
  assert.equal(engine.publicView().question.audio,qloc.q.audio);
  assert.equal(engine.playerView('a').question.audio,qloc.q.audio);
  assert.equal(engine.operatorView().question.audio,qloc.q.audio);
  assert.equal(engine.publicView().question.answer,undefined);
  engine.dispatch({role:'operator'},{type:'openBuzz'});
  engine.dispatch({role:'player',id:'a'},{type:'buzz'});
  engine.dispatch({role:'operator'},{type:'judge',correct:true});
  assert.equal(engine.publicView().question.answer,qloc.q.answer);
});

test('Сцена сохраняет элемент аудио/видео между обновлениями состояния', () => {
  const stage = fs.readFileSync(path.join(__dirname,'../public/js/stage.js'),'utf8');
  assert.match(stage,/takeMediaElements\(root\)/);
  assert.match(stage,/restoreMediaElements\(root,playing\)/);
  assert.match(source,/media\.play\(\)/);
});
