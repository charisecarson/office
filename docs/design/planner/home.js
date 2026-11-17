(() => {
'use strict';
const { $, $$, toast } = window.UI;
const now = new Date(2026, 10, 18, 20, 40);
const hr = now.getHours();
$('#greet').textContent = hr < 6 ? 'Доброй ночи' : hr < 12 ? 'Доброе утро' : hr < 18 ? 'Добрый день' : 'Добрый вечер';

$('.quick .chips').addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) $$('.quick .chip').forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
$('#quick').addEventListener('submit', e => {
  e.preventDefault();
  const v = $('#qi').value.trim(); if (!v) return;
  toast('Добавлено: ' + v + ' (в макете не сохраняется)'); $('#qi').value = '';
});
$('#qaf').addEventListener('submit', () => { const n = $('#qa-n').value.trim(); if (n) toast('Задача «' + n + '» создана (в макете не сохраняется)'); $('#qaf').reset(); });

/* тепловая карта: 12 недель по дням, пн сверху; данные условные */
const grid = $('#heat'), W = 12;
let seed = 7, total = 0, best = 0, streak = 0, wd = 0, wdn = 0;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const start = new Date(now); start.setHours(0, 0, 0, 0);
const dow = (start.getDay() + 6) % 7;
start.setDate(start.getDate() - dow - (W - 1) * 7);
for (let i = 0; i < W * 7; i++) {
  const d = new Date(start); d.setDate(start.getDate() + i);
  const el = document.createElement('i');
  const future = d > now, wk = (d.getDay() + 6) % 7 >= 5;
  let n = future ? 0 : Math.max(0, Math.round(rnd() * (wk ? 3 : 8) - (wk ? 1.2 : 1)));
  if (!future) { total += n; best = Math.max(best, n); streak = n ? streak + 1 : 0; if (!wk) { wd += n; wdn++; } }
  const l = n === 0 ? 0 : n <= 2 ? 1 : n <= 4 ? 2 : n <= 6 ? 3 : 4;
  el.dataset.l = l; el.style.setProperty('--l', l);
  el.title = d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }) + (future ? '' : ': ' + n);
  if (future) el.className = 'is-future';
  if (d.toDateString() === now.toDateString()) el.className = 'is-today';
  grid.append(el);
}
$('#heatSum').textContent = total + ' задач за 12 недель';
$('#hAvg').textContent = (wd / wdn).toFixed(1).replace('.', ',');
$('#hBest').textContent = best;
$('#hStreak').textContent = streak;
})();
