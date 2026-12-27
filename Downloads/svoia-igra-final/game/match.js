// Проверка напечатанного ответа (режим без ведущего).
function norm(s) {
  return String(s || '').toLowerCase().replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

function distance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

function isCorrect(given, answer, accept = []) {
  const g = norm(given);
  if (!g) return false;
  const inside = [...String(answer).matchAll(/\(([^)]*)\)/g)].map((m) => m[1]);
  const variants = [answer, String(answer).replace(/\([^)]*\)/g, ''), ...inside, ...accept].map(norm).filter(Boolean);
  return variants.some((v) => {
    if (v === g) return true;
    if (/\d/.test(v + g)) return false; // в числах опечатки не прощаются
    const allowed = v.length >= 12 ? 2 : v.length >= 6 ? 1 : 0;
    return distance(v, g) <= allowed;
  });
}

module.exports = { isCorrect, norm };
