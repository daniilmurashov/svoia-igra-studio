// Свои мелодии и сигналы студии, синтезируются на лету.
let audioCtx;
let music = [];
function tone(freq, start, length, type = 'sine', volume = 0.18) {
  const t = audioCtx.currentTime + start;
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.001, t);
  g.gain.exponentialRampToValueAtTime(volume, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.001, t + length);
  o.connect(g).connect(audioCtx.destination);
  o.start(t);
  o.stop(t + length);
  return o;
}
// ноты в полутонах от ля первой октавы
const hz = (n) => 440 * 2 ** (n / 12);
function play(notes, step, len, type, volume) {
  return notes.map((n, i) => (n === null ? null : [].concat(n).map((x) => tone(hz(x), i * step, len, type, volume)))).flat().filter(Boolean);
}
function playSound(name) {
  audioCtx = audioCtx || new AudioContext();
  audioCtx.resume();
  if (name !== 'open') { music.forEach((o) => { try { o.stop(); } catch { /* уже стих */ } }); music = []; }
  ({
    round: () => { play([-9, -5, -2, 3, null, 2, 3, [-9, -2, 3, 7]], 0.17, 0.6, 'sawtooth', 0.07); play([-33, null, -33, null, -28, null, -26, -21], 0.17, 0.5, 'triangle', 0.3); },
    pick: () => play([3, 10, 15], 0.06, 0.2, 'triangle'),
    open: () => play([12], 0, 0.14),
    buzz: () => play([[3, 4]], 0, 0.4, 'square', 0.1),
    false: () => play([-24], 0, 0.16, 'square', 0.1),
    right: () => play([3, 7, 10, [3, 7, 15]], 0.09, 0.45, 'triangle'),
    wrong: () => play([[-14, -13], [-20, -19]], 0.2, 0.45, 'sawtooth', 0.09),
    timeout: () => play([-5, -5, -5], 0.16, 0.12, 'square', 0.1),
    cat: () => play([7, 6, 5, 4, null, -5, 0, 3, 7, [3, 7, 12]], 0.13, 0.3, 'square', 0.08),
    auction: () => play([-9, -2, 3, -2, -9, -2, 3, 7, [3, 7, 10, 15]], 0.12, 0.35, 'sawtooth', 0.07),
    special: () => play([-9, -4, 0, 3, [-4, 3, 8]], 0.22, 0.9, 'triangle'),
    think: () => {
      const bass = [-21, -14, -21, -14, -23, -16, -23, -16];
      const top = [3, null, 7, null, 5, null, 2, null];
      music = [...play(Array.from({ length: 120 }, (_, i) => bass[i % 8]), 0.5, 0.45, 'triangle', 0.16), ...play(Array.from({ length: 120 }, (_, i) => top[i % 8]), 0.5, 0.9, 'sine', 0.09)];
    },
    win: () => play([3, 3, 3, 3, -1, 1, 3, null, 1, [3, 7, 10, 15]], 0.14, 0.5, 'sawtooth', 0.08),
  })[name]?.();
}
