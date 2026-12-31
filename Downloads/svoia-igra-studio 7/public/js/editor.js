'use strict';
const root=$('#editor-root');let list=[],pack=null,packId=null,dirty=false;
const clone=x=>JSON.parse(JSON.stringify(x));
function pathGet(obj,path){return path.split('.').reduce((v,k)=>v?.[k],obj)}
function pathSet(obj,path,value){const bits=path.split('.');const key=bits.pop();const parent=bits.reduce((v,k)=>v[k],obj);parent[key]=value;dirty=true;}
function showMessage(message,ok=false){let el=$('#editor-status');if(el){el.textContent=message;el.hidden=false;el.className=ok?'validation-box ok':'validation-box';}}
async function loadList(){const l=await api('/api/lobby');list=l.packs;return l;}
async function loadPack(id){pack=await api(`/api/packs/${encodeURIComponent(id)}`);pack.tieBreak ||= {theme:'',questions:Array.from({length:5},()=>({prompt:'',answer:'',accept:[],explanation:''}))};packId=id;dirty=false;render();}
async function init(){try{const lobby=await loadList();packId=lobby.activePackId;await loadPack(packId);}catch(e){root.innerHTML=`<div class="loading-panel">${esc(e.message)}</div>`;}}
function button(id,label,cls='ghost-btn'){return `<button class="${cls}" data-editor-action="${id}">${label}</button>`;}
function input(path,value,attrs=''){return `<input class="editor-input" data-path="${path}" value="${esc(value)}" ${attrs}>`;}
function textarea(path,value,attrs=''){return `<textarea class="editor-textarea" data-path="${path}" ${attrs}>${esc(value)}</textarea>`;}
function label(name,content,full=false){return `<label class="${full?'full':''}">${name}${content}</label>`;}
function mediaField(path,value,kind){return label(kind==='image'?'ИЗОБРАЖЕНИЕ':kind==='audio'?'АУДИОФАЙЛ':'ВИДЕО',`<div class="editor-media-row"><input data-path="${path}" value="${esc(value||'')}" placeholder="Путь /media/…"><button type="button" class="editor-upload" data-upload="${path}">Загрузить</button><input type="file" hidden data-file="${path}" accept="${kind==='image'?'image/png,image/jpeg,image/webp,image/gif':kind==='audio'?'audio/mpeg,audio/wav,audio/ogg,audio/mp4':'video/mp4,video/webm'}"></div>`,true);}
function questionFields(q,path){
 return `<div class="editor-fields">
 ${label('ТИП ВОПРОСА',`<select class="editor-select" data-path="${path}.kind">${[['normal','Обычный'],['cat','Кот в мешке'],['auction','Аукцион'],['sponsor','Вопрос от спонсора'],['fifty_fifty','50 на 50']].map(([v,n])=>`<option value="${v}" ${(q.kind||'normal')===v?'selected':''}>${n}</option>`).join('')}</select>`)}
 ${label('СТОИМОСТЬ',input(`${path}.value`,q.value,'type="number" readonly'))}
 ${label('ТЕКСТ ВОПРОСА',textarea(`${path}.prompt`,q.prompt||'', 'rows="3"'),true)}
 ${q.kind==='cat'?label('ТЕМА «КОТА»',input(`${path}.catTheme`,q.catTheme||'','placeholder="Отличается от темы клетки"'),true):''}
 ${label('ПРАВИЛЬНЫЙ ОТВЕТ',input(`${path}.answer`,q.answer||''),true)}
 ${label('ДОПУСТИМЫЕ ВАРИАНТЫ',input(`${path}.accept`,(q.accept||[]).join('; '),'placeholder="Через точку с запятой"'),true)}
 ${q.kind==='fifty_fifty'?label('ДВА ВАРИАНТА ОТВЕТА',input(`${path}.choices`,(q.choices||[]).join('; '),'placeholder="Верный вариант; неверный вариант"'),true):''}
 ${q.kind==='fifty_fifty'?'<p class="draft-warning full">Дополнительный домашний формат 50/50; не относится к трём основным спецвопросам телеверсии.</p>':''}
 ${label('ПОЯСНЕНИЕ ПОСЛЕ ОТВЕТА',textarea(`${path}.explanation`,q.explanation||'', 'rows="3"'),true)}
 ${mediaField(`${path}.image`,q.image,'image')}${mediaField(`${path}.audio`,q.audio,'audio')}${mediaField(`${path}.video`,q.video,'video')}
 </div>`;
}
function render(){if(!pack)return;
 const scrollPosition=window.scrollY;
 const openQuestions=new Set([...root.querySelectorAll('details[data-question-path][open]')].map(el=>el.dataset.questionPath));
 const title=pack.title||'';
 root.innerHTML=`<div class="editor-summary"><div><div class="eyebrow">ВАША КОЛЛЕКЦИЯ ВОПРОСОВ</div><h1>Редактор игровых наборов</h1><div class="soft-note">Каждый набор независим. Сохраняйте свои версии, загружайте фото и записи, экспортируйте файл для резервной копии.</div></div><div class="editor-actions">${button('new','＋ Новый набор','gold-btn')}${button('duplicate','Дублировать')}${button('import','Импорт JSON')}${button('export','Экспорт JSON')}${button('delete','Удалить набор','danger-outline')}</div></div>
 <section class="panel-card"><div class="editor-toolbar"><label class="field-label">ОТКРЫТЫЙ НАБОР<select id="editor-pack-select" class="editor-select">${list.map(p=>`<option value="${esc(p.id)}" ${p.id===packId?'selected':''}>${esc(p.title)}${p.draft?' · черновик':''}</option>`).join('')}</select></label><label class="field-label">НАЗВАНИЕ ИГРЫ<input class="editor-input" data-path="title" value="${esc(title)}" placeholder="Например, Большая семейная игра"></label><div class="editor-actions">${button('save','Сохранить','gold-btn')}</div></div><div class="draft-warning">Структура фиксирована: 3 раунда × 6 тем × 5 вопросов и 7 финальных тем. Черновики можно сохранять до заполнения; начать игру с незаполненным набором нельзя.</div><div id="editor-status" class="validation-box" hidden></div></section>
 ${pack.rounds.map((round,ri)=>`<section class="editor-round"><div class="editor-round-head"><div><div class="eyebrow">РАУНД ${ri+1}</div><h2>${esc(round.title)}</h2></div><input class="editor-input" style="max-width:260px" data-path="rounds.${ri}.title" value="${esc(round.title)}"></div><div class="editor-themes">${round.themes.map((theme,ti)=>`<article class="editor-theme"><div class="editor-theme-head"><input data-path="rounds.${ri}.themes.${ti}.name" value="${esc(theme.name)}" aria-label="Название темы"></div>${theme.questions.map((q,qi)=>{const path=`rounds.${ri}.themes.${ti}.questions.${qi}`;return `<details class="editor-question" data-question-path="${path}"><summary><b>${fmt(q.value)}</b><span>${esc(q.prompt||'Пустой вопрос')}</span>${q.kind&&q.kind!=='normal'?`<small>${esc(kindLabel(q.kind))}</small>`:''}</summary>${questionFields(q,path)}</details>`}).join('')}</article>`).join('')}</div></section>`).join('')}
 <section class="editor-round editor-final"><div class="editor-round-head"><div><div class="eyebrow">ЗАКЛЮЧИТЕЛЬНЫЙ ЭТАП</div><h2>Финал · семь возможных тем</h2></div><span class="count-chip">7 тем</span></div><div class="editor-final-grid">${pack.final.themes.map((t,i)=>`<article class="editor-final-card"><h3>ТЕМА ${i+1}</h3>${label('НАЗВАНИЕ',input(`final.themes.${i}.name`,t.name))}${label('ВОПРОС',textarea(`final.themes.${i}.prompt`,t.prompt||''))}${label('ОТВЕТ',input(`final.themes.${i}.answer`,t.answer||''))}${label('ДОПУСТИМЫЕ ОТВЕТЫ',input(`final.themes.${i}.accept`,(t.accept||[]).join('; ')))}${label('ПОЯСНЕНИЕ',textarea(`final.themes.${i}.explanation`,t.explanation||''))}${mediaField(`final.themes.${i}.image`,t.image,'image')}${mediaField(`final.themes.${i}.audio`,t.audio,'audio')}${mediaField(`final.themes.${i}.video`,t.video,'video')}</article>`).join('')}</div></section>
 <section class="editor-round editor-final"><div class="editor-round-head"><div><div class="eyebrow">ДОПОЛНИТЕЛЬНЫЙ ЭТАП</div><h2>Перестрелка при ничьей · необязательно</h2></div><span class="count-chip">5 вопросов</span></div><div class="editor-final-grid"><article class="editor-final-card">${label('НАЗВАНИЕ ТЕМЫ',input('tieBreak.theme',pack.tieBreak?.theme||''))}<p class="draft-warning">Если после финала будет ничья, участники с равным счётом сыграют пять дополнительных вопросов этой темы. Если оставить тему пустой, партия завершится ничьёй без перестрелки.</p></article>${(pack.tieBreak?.questions||[]).map((q,i)=>{const p=`tieBreak.questions.${i}`;return `<article class="editor-final-card"><h3>ВОПРОС ${i+1}</h3>${label('ЗАДАНИЕ',textarea(`${p}.prompt`,q.prompt||''))}${label('ОТВЕТ',input(`${p}.answer`,q.answer||''))}${label('ДОПУСТИМЫЕ ОТВЕТЫ',input(`${p}.accept`,(q.accept||[]).join('; ')))}${label('ПОЯСНЕНИЕ',textarea(`${p}.explanation`,q.explanation||''))}${mediaField(`${p}.image`,q.image,'image')}${mediaField(`${p}.audio`,q.audio,'audio')}${mediaField(`${p}.video`,q.video,'video')}</article>`}).join('')}</div></section>
 <input id="import-json-file" type="file" accept=".json,application/json" hidden>
 <div class="editor-footer-actions"><span class="soft-note">${dirty?'Есть несохранённые изменения':'Все изменения сохранены'}</span><div class="editor-actions">${button('validate','Проверить структуру')}${button('save','Сохранить набор','gold-btn')}</div></div>`;
 root.querySelectorAll('details[data-question-path]').forEach(el=>{el.open=openQuestions.has(el.dataset.questionPath)});
 window.scrollTo(0,scrollPosition);
}
function setEditorValue(path,value){
 if(path.endsWith('.accept'))value=String(value).split(';').map(x=>x.trim()).filter(Boolean);
 else if(path.endsWith('.choices'))value=String(value).split(';').map(x=>x.trim()).filter(Boolean);
 pathSet(pack,path,value);
}
async function save(){
 try{
 const result=await api(`/api/packs/${encodeURIComponent(packId)}?draft=1`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(pack)});
 dirty=false;const errors=result.errors||[];showMessage(errors.length?`Черновик сохранён. Чтобы начать игру, исправьте ${errors.length} пункт(ов):\n${errors.slice(0,12).join('\n')}${errors.length>12?'\n…':''}`:'Набор проверен и готов к игре.',!errors.length);
 await refreshList();
 }catch(e){showMessage(e.message);}
}
async function refreshList(){try{const l=await loadList();list=l.packs;const sel=$('#editor-pack-select');if(sel){const keep=packId;sel.innerHTML=list.map(p=>`<option value="${esc(p.id)}" ${p.id===keep?'selected':''}>${esc(p.title)}${p.draft?' · черновик':''}</option>`).join('');}}catch{}}
async function newPack(){
 if(dirty&&!confirm('Есть несохранённые изменения. Продолжить без их сохранения?'))return;
 const res=await fetch('/blank-template.json');if(!res.ok)throw new Error('Не удалось загрузить шаблон.');
 pack=await res.json();pack.title='Моя новая игра';packId=`my-game-${Date.now()}`;dirty=true;await save();render();
}
async function duplicate(){if(dirty&&!confirm('Сначала сохранить текущий набор как копию?'))return;const old=pack.title;pack=clone(pack);pack.title=`${old} — копия`;packId=`copy-${Date.now()}`;dirty=true;await save();render();}
function exportPack(){const data=new Blob([JSON.stringify(pack,null,2)],{type:'application/json'});const url=URL.createObjectURL(data);const a=document.createElement('a');a.href=url;a.download=`${(pack.title||'svoia-igra').toLowerCase().replace(/[^a-z0-9а-яё-]+/gi,'-')}.json`;a.click();URL.revokeObjectURL(url);toast('Файл набора подготовлен.','success');}
async function importPack(file){try{const p=JSON.parse(await file.text());p.tieBreak ||= {theme:'',questions:Array.from({length:5},()=>({prompt:'',answer:'',accept:[],explanation:''}))};const result=await api('/api/import',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(p)});pack=p;packId=result.id;dirty=false;await refreshList();render();if(result.errors?.length)showMessage(`Импортирован черновик.\n${result.errors.slice(0,12).join('\n')}`);else toast('Набор импортирован и проверен.','success');}catch(e){toast(`Не удалось импортировать: ${e.message}`)}}
async function uploadMedia(path,file){
 try{const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(file)});const result=await api('/api/media',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:file.name,mime:file.type,data})});pathSet(pack,path,result.url);render();toast('Медиафайл загружен.','success');}catch(e){toast(e.message)}
}
root.addEventListener('input',e=>{const p=e.target.dataset.path;if(!p)return;setEditorValue(p,e.target.value);const summary=$('#editor-root .soft-note');if(summary)summary.textContent='Есть несохранённые изменения';});
root.addEventListener('change',async e=>{
 if(e.target.id==='editor-pack-select'){if(dirty&&!confirm('Отбросить несохранённые изменения?')){e.target.value=packId;return;}try{await loadPack(e.target.value)}catch(err){toast(err.message)}}
 const f=e.target.dataset.file;if(f&&e.target.files?.[0])uploadMedia(f,e.target.files[0]);
 if(e.target.dataset.path&&e.target.tagName==='SELECT'){setEditorValue(e.target.dataset.path,e.target.value);render();}
});
root.addEventListener('click',async e=>{
 const up=e.target.closest('[data-upload]');if(up){$(`[data-file="${CSS.escape(up.dataset.upload)}"]`)?.click();return;}
 const a=e.target.closest('[data-editor-action]')?.dataset.editorAction;if(!a)return;
 try{
 if(a==='save'){await save();}
 if(a==='new'){await newPack();}
 if(a==='duplicate'){await duplicate();}
 if(a==='export'){exportPack();}
 if(a==='import'){$('#import-json-file').click();}
 if(a==='validate'){const errors=validateLocally(pack);showMessage(errors.length?errors.join('\n'):'Структура заполнена корректно. Набор готов к игре.',!errors.length);}
 if(a==='delete'){if(!confirm('Удалить этот набор без возможности восстановления?'))return;await api(`/api/packs/${encodeURIComponent(packId)}`,{method:'DELETE'});const l=await loadList();list=l.packs;packId=l.activePackId;await loadPack(packId);toast('Набор удалён.','success');}
 }catch(err){toast(err.message)}
});
$('#save-pack').addEventListener('click',save);
root.addEventListener('change',e=>{if(e.target.id==='import-json-file'&&e.target.files?.[0])importPack(e.target.files[0]);});
function validateLocally(p){const e=[];if(!p.title?.trim())e.push('Укажите название набора.');if(p.rounds?.length!==3)e.push('Нужно ровно три раунда.');p.rounds?.forEach((r,ri)=>{if(r.themes?.length!==6)e.push(`Раунд ${ri+1}: нужно шесть тем.`);r.themes?.forEach((t,ti)=>{if(t.questions?.length!==5)e.push(`${t.name}: нужно пять вопросов.`);t.questions?.forEach((q,qi)=>{if(!q.prompt?.trim()&&!q.image&&!q.audio&&!q.video)e.push(`${t.name}, ${qi+1}: нет задания.`);if(!q.answer?.trim())e.push(`${t.name}, ${qi+1}: нет ответа.`);if(q.kind==='fifty_fifty'&&(q.choices||[]).length!==2)e.push(`${t.name}, ${qi+1}: 50/50 требует два варианта.`);});});});if(p.final?.themes?.length!==7)e.push('В финале должно быть ровно семь тем.');p.final?.themes?.forEach((t,i)=>{if(!t.name||!t.prompt||!t.answer)e.push(`Финал, тема ${i+1}: заполните название, вопрос и ответ.`)});const tb=p.tieBreak;const tbHasContent=!!tb?.theme?.trim()||(tb?.questions||[]).some(q=>q.prompt?.trim()||q.answer?.trim());if(tbHasContent){if(!tb.theme?.trim())e.push('Перестрелка: укажите название темы.');if(tb.questions?.length!==5)e.push('Перестрелка: нужно пять вопросов.');tb.questions?.forEach((q,i)=>{if(!q.prompt?.trim()||!q.answer?.trim())e.push(`Перестрелка, вопрос ${i+1}: заполните задание и ответ.`)});}return e;}
init();
