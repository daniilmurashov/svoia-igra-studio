'use strict';
let ctx=null;
function initAudio(){if(!ctx)ctx=new(window.AudioContext||window.webkitAudioContext)();if(ctx.state==='suspended')ctx.resume();}
function note(freq,start,duration,type='sine',volume=.12){initAudio();const t=ctx.currentTime+start,o=ctx.createOscillator(),g=ctx.createGain();o.type=type;o.frequency.setValueAtTime(freq,t);g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(volume,t+.018);g.gain.exponentialRampToValueAtTime(.0001,t+duration);o.connect(g);g.connect(ctx.destination);o.start(t);o.stop(t+duration+.03);}
function chord(freqs,start,duration,volume=.07){freqs.forEach(f=>note(f,start,duration,'triangle',volume));}
function playSound(name){try{const n=(m)=>440*Math.pow(2,m/12);switch(name){
 case 'intro':chord([n(-12),n(-5),n(0)],0,.9,.07);chord([n(0),n(4),n(7),n(12)],.42,1.05,.075);note(n(19),.82,.7,'sine',.045);break;
 case 'select':chord([n(-5),n(2),n(7)],0,.42);note(n(14),.08,.22,'sine',.09);break;
 case 'buzz-open':note(n(0),0,.2,'sine',.13);note(n(7),.12,.32,'triangle',.1);break;
 case 'buzz':chord([n(0),n(7),n(12)],0,.16,.12);break;
 case 'wrong':note(150,0,.25,'triangle',.12);note(115,.17,.3,'triangle',.1);break;
 case 'reveal':chord([n(0),n(4),n(7)],0,.6,.075);note(n(12),.18,.5,'sine',.055);break;
 case 'round':chord([n(-12),n(-5),n(0)],0,.75,.07);chord([n(2),n(7),n(14)],.42,.65,.065);break;
 case 'final':chord([n(-12),n(-7),n(0),n(5)],0,1.05,.06);note(n(12),.3,.75,'sine',.05);break;
 case 'thinking':[0,7,12,7].forEach((v,i)=>note(n(v),i*.25,.55,'sine',.035));break;
 case 'win':chord([n(0),n(4),n(7),n(12)],0,.9,.09);chord([n(2),n(7),n(11),n(14)],.52,1.1,.07);break;
 default:break;
 }}catch(e){/* Sound is optional; the game remains playable without audio. */}}
