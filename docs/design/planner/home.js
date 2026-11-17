/* Главная: статистика, быстрая запись, дела на сегодня, проекты в работе. Данные условные, «сейчас» — 18 ноября 2026, 20:40. */
(() => {
'use strict';
const { $, $$, h, ic, store, toast, STATUSES, stBtn, sdot, flagBtn, newBadge, taskHead } = window.UI;
const now = new Date(2026, 10, 18, 20, 40);
/* Приветствие по времени суток; для просмотра макета час можно задать в адресе: home.html?h=3 */
const NAME = 'Имя';
const GREET = {
  morning: [`Бодрое утро, ${NAME}! Сегодня точно всё получится`, 'Новый день, новые свершения!', `С добрым утром, ${NAME}! Начнём с лёгкого`, 'Утро доброе, самое время для дел. И чашечки кофе?',
    `Доброе утро, ${NAME}! Список дел уже в предвкушении`, 'Утро! У этого дня большой потенциал'],
  day: [`Добрый день, ${NAME}! Всё идёт как надо`, 'Хороший день, чтобы закрыть пару дел', `Добрый день, ${NAME}! Самое продуктивное время`, 'Полдня позади, полдня впереди!',
    `Добрый день, ${NAME}! Кофе-брейк уже заслужен?`, 'Середина дня: галочки набирают ход'],
  evening: [`Добрый вечер, ${NAME}`, 'Вечер: можно подвести итоги', `Добрый вечер, ${NAME}. Чай уже заварен?`, 'Вечер на дворе, но дела не ждут?',
    `Добрый вечер, ${NAME}! День почти в кармане`, 'Вечер. Самое время похвалить себя за сделанное'],
  night: ['Не спится, ночная сова?', 'Ночь на дворе: может, всё-таки спать?', 'Тсс, город спит. Дела тоже', 'Поздно уже. Может, пора спать?',
    'Луна на дежурстве, тебе можно сдать смену', 'Даже совам иногда нужен сон']
};
const qh = parseInt(new URLSearchParams(location.search).get('h'), 10);
const hr = qh >= 0 && qh < 24 ? qh : now.getHours();
const part = hr < 6 || hr >= 23 ? 'night' : hr < 12 ? 'morning' : hr < 18 ? 'day' : 'evening';
$('#greet').textContent = GREET[part][Math.floor(Math.random() * GREET[part].length)];

/* ---- дела на сегодня ---- */
const DAY_H = 8;
const mins = t => { const m = /(?:(\d+) ч)?\s*(?:(\d+) мин)?\s*$/.exec(t.t.split('·')[1] || ''); return (+m[1] || 0) * 60 + (+m[2] || 0); };
const hm = m => (m >= 60 ? Math.floor(m / 60) + ' ч' : '') + (m % 60 ? (m >= 60 ? ' ' : '') + (m % 60) + ' мин' : '') || '0 ч';
const TODAY = [
  { n: 'Страница контактов', s: 'in_progress', p: 'Сайт студии «Лён»', t: '10:00 · 1 ч 30 мин' },
  { n: 'Блок «Работы»: сетка и подписи', s: 'in_progress', p: 'Сайт студии «Лён»', f: 'urgent', t: 'до конца дня' },
  { n: 'Покормить кота', s: 'done', t: 'каждый день', rep: true },
  { n: 'Заказать продукты', s: 'none', t: 'каждую неделю', rep: true },
  { n: 'Презентация для клиента', s: 'none', p: 'Фирменный стиль кофейни', f: 'imp', t: '15:00 · 1 ч' }
];
function row(t) {
  const len = t.p === 'Сайт студии «Лён»';
  return h('li', { class: 'tr2', 'data-s': t.s }, stBtn(t.s),
    h('span', { class: 'due tr2__time' }, t.rep ? ic('repeat') : ic('clock'), t.t),
    h('div', { class: 'tr2__b' }, t.p && h('span', { class: 'tr2__p' }, t.p),
      h('div', { class: 'tr2__l' }, h('a', { class: 'tr2__t', href: len ? 'task.html' : null, 'data-stub': len ? null : 'Задача в макете не открывается' }, t.n),
        t.f && h('span', { class: 'flag flag--' + (t.f === 'urgent' ? 'urgent' : 'imp') }, t.f === 'urgent' ? 'Важное и срочное' : 'Важное'))));
}
function renderToday() {
  $('#tdList').replaceChildren(...TODAY.map(row));
  const done = TODAY.filter(t => t.s === 'done').length, work = TODAY.filter(t => t.s === 'in_progress').length;
  $('#tdN').textContent = done + ' из ' + TODAY.length + ' сделано';
  renderStats(done, work);
}
document.addEventListener('statuschange', e => {
  const li = e.target.closest('.tr2'); if (!li) return;
  const t = TODAY[[...li.parentNode.children].indexOf(li)]; if (t) { t.s = e.detail; renderToday(); }
});

/* ---- не сделано ---- */
const MISS = [
  { n: 'Меню и ценники: собрать тексты', m: 'Фирменный стиль кофейни · пн, 16 ноября · 1 ч' },
  { n: 'Статья про сетки: план', m: 'Онлайн-офис · вт, 17 ноября · 1 ч' },
  { n: 'Согласование макетов с клиентом', m: 'Сайт студии «Лён» · срок вчера', red: true }
];
function renderMiss() {
  $('#msN').textContent = MISS.length; $('#missN').textContent = MISS.length;
  $('#msList').replaceChildren(...(MISS.length ? MISS.map((x, i) => h('div', { class: 'mi' }, h('div', { class: 'mi__t' }, x.n), h('div', { class: 'mi__m' + (x.red ? ' is-red' : '') }, x.m),
    h('div', { class: 'mi__a' }, h('span', { class: 'mi__l' }, 'Перенести:'), h('button', { class: 'sbtn', type: 'button', onclick: () => { MISS.splice(i, 1); renderMiss(); toast('Перенесено на сегодня'); } }, 'Сегодня'), h('button', { class: 'sbtn', type: 'button', onclick: () => { MISS.splice(i, 1); renderMiss(); toast('Перенесено на завтра'); } }, 'Завтра')))) : [h('p', { class: 'rb__e' }, 'Всё сделано или перенесено.')]));
  $('#missCard').querySelector('.pc__s').textContent = MISS.length ? 'Показать список' : 'Всё сделано';
  renderToday();
}
$('#missCard').addEventListener('click', () => { const s = $('#rcol'); if (s.hidden) setSide(true); $('#miss').scrollIntoView({ block: 'start' }); });

/* ---- карточка «Загрузка дня» ---- */
function renderLoad() {
  const plan = TODAY.reduce((a, t) => a + mins(t), 0), noLen = TODAY.filter(t => !mins(t)).length, cap = DAY_H * 60, over = plan > cap;
  const c = $('#loadCard'); c.classList.toggle('is-over', over);
  c.replaceChildren(
    h('div', { class: 'load__v' }, h('b', { class: 'pc__big' }, hm(plan)), h('span', {}, 'из ' + DAY_H + ' ч')),
    h('span', { class: 'bar', role: 'img', 'aria-label': 'Занято ' + Math.round(plan / cap * 100) + '% рабочего дня' }, h('i', { style: 'width:' + Math.min(100, Math.round(plan / cap * 100)) + '%' })),
    h('ul', { class: 'load__n' }, h('li', {}, over ? 'Сверх нормы' : 'Свободно', h('b', {}, hm(Math.abs(cap - plan)))), h('li', {}, 'Дел без длительности', h('b', {}, noLen + ' из ' + TODAY.length))));
}

/* ---- карточка «Сегодня» ---- */
function renderStats(done, work) {
  const late = MISS.length, total = TODAY.length, left = total - done - work, all = total + late, R = 30, C = 2 * Math.PI * R, ns = 'http://www.w3.org/2000/svg';
  const seg = [['var(--st-done)', done], ['var(--accent)', work], ['var(--ring-miss)', late]];
  let off = 0, g = '<circle cx="38" cy="38" r="30" stroke="var(--lane-2)"/>';
  seg.forEach(([c, n]) => { if (n) { const len = C * n / all; g += `<circle cx="38" cy="38" r="30" stroke="${c}" stroke-dasharray="${len.toFixed(1)} ${C.toFixed(1)}" stroke-dashoffset="${(-off).toFixed(1)}"/>`; off += len; } });
  const s = document.createElementNS(ns, 'svg'); s.setAttribute('viewBox', '0 0 76 76'); s.setAttribute('class', 'donut'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<g transform="rotate(-90 38 38)" fill="none" stroke-width="9">${g}</g>`;
  const li = (dot, name, n) => h('li', {}, dot, name, h('b', {}, String(n)));
  $('#todayCard').replaceChildren(s, h('ul', { class: 'lg' },
    li(sdot('done'), 'Сделано', done), li(sdot('in_progress'), 'В работе', work), li(sdot('none'), 'Осталось', left),
    li(h('span', { class: 'sdot sdot--late', 'aria-hidden': 'true' }), 'Просрочено', late)));
  renderLoad();
}

/* ---- проекты в работе ---- */
const PR = [['Сайт студии «Лён»', 'in_progress', 6, 25, 'project.html', 2, 'urgent'], ['Фирменный стиль кофейни', 'in_progress', 5, 12, null, 1], ['Онлайн-офис', 'in_progress', 14, 31],
];
const pw = n => n + (n % 10 === 1 && n % 100 !== 11 ? ' проект' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? ' проекта' : ' проектов');
$('#prN').textContent = pw(PR.length);
$('#prList').replaceChildren(...PR.map(([n, s, d, t, href, nw, f]) => h('li', { class: 'pgi' },
  h('div', { class: 'pgi__t' }, stBtn(s), h(href ? 'a' : 'button', { class: 'pgi__n', type: href ? null : 'button', href: href || null, 'data-stub': href ? null : 'Макет проекта показан на примере «Сайт студии «Лён»»' }, n), flagBtn(f || 'none')),
  h('div', { class: 'pgi__p' }, nw ? newBadge(nw) : null, h('span', { class: 'bar' }, h('i', { style: 'width:' + Math.round(d / t * 100) + '%' })), d + '/' + t))));

/* ---- быстрая запись ---- */
let qProject = null;
const qch = $('#qWhen'), qpBtn = $('#qpBtn'), qimp = $('#qImp');
qimp.addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) { const on = b.getAttribute('aria-pressed') !== 'true'; $$('.chip', qimp).forEach(x => x.setAttribute('aria-pressed', String(x === b && on))); } });
const qdBtn = $('#qdBtn');
let qDate = null;
const fmtDate = (d, t) => new Date(d + 'T00:00').toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long' }).replace(/^./, c => c.toUpperCase()) + (t ? ' · ' + t : '');
function setQDate(v) {
  qDate = v; $('#qdT').textContent = v ? fmtDate(v.d, v.t) : 'Дата и время';
  qdBtn.setAttribute('aria-pressed', String(!!v));
  if (v) $$('.chip', qch).forEach(x => { if (x !== qdBtn) x.setAttribute('aria-pressed', 'false'); });
}
function openQDate() {
  const f = h('form', { class: 'qd', role: 'dialog', 'aria-label': 'Дата и время' },
    h('div', { class: 'fld' }, h('label', { for: 'qd-d' }, 'Дата'), h('input', { class: 'inp', id: 'qd-d', type: 'date', required: true, value: qDate ? qDate.d : '2026-11-19' })),
    h('div', { class: 'fld' }, h('label', { for: 'qd-t' }, 'Время (необязательно)'), h('input', { class: 'inp', id: 'qd-t', type: 'time', value: qDate ? qDate.t : '' })),
    h('div', { class: 'qd__f' }, h('button', { class: 'btn btn--line', type: 'button', onclick: () => { setQDate(null); $$('.chip', qch)[0].setAttribute('aria-pressed', 'true'); window.UI.pop.close(); } }, 'Сбросить'), h('button', { class: 'btn btn--ink', type: 'submit' }, 'Готово')));
  f.addEventListener('submit', e => { e.preventDefault(); setQDate({ d: $('#qd-d', f).value, t: $('#qd-t', f).value }); window.UI.pop.close(); });
  window.UI.pop.open(qdBtn, f);
  $('#qd-d', f).focus();
}
qch.addEventListener('click', e => {
  const b = e.target.closest('.chip'); if (!b) return;
  if (b === qdBtn) { openQDate(); return; }
  setQDate(null); $$('.chip', qch).forEach(x => x.setAttribute('aria-pressed', String(x === b)));
});
function setQProject(name) {
  qProject = name; $('#qpT').textContent = name || 'Без проекта';
  qpBtn.setAttribute('aria-label', 'Проект: ' + (name || 'без проекта') + '. Изменить');
}
qpBtn.addEventListener('click', () => window.UI.pop.menu(qpBtn,
  [{ label: 'Без проекта', current: !qProject, fn: () => setQProject(null) }, '-',
   ...window.UI.PROJECTS.flatMap(([g, list]) => [{ head: g }, ...list.map(([n]) => ({ label: n, current: qProject === n, fn: () => setQProject(n) }))])]));
$('#quick').addEventListener('submit', e => {
  e.preventDefault();
  const v = $('#qi').value.trim(); if (!v) return;
  const imp = $('.chip[aria-pressed=true]', qimp)?.dataset.f;
  const when = qDate ? fmtDate(qDate.d, qDate.t) : $('.chip[aria-pressed=true]', qch).textContent;
  if (when === 'На сегодня') { TODAY.push({ n: v, s: 'none', p: qProject || undefined, f: imp || undefined, t: 'без времени' }); renderToday(); }
  toast('Добавлено: ' + v + ' (' + when.toLowerCase() + (qProject ? ', ' + qProject : '') + (imp ? ', ' + $('.chip[aria-pressed=true]', qimp).textContent.toLowerCase() : '') + ')'); $('#qi').value = ''; $$('.chip', qimp).forEach(x => x.setAttribute('aria-pressed', 'false'));
});

/* новый проект */
$('#np-g').replaceChildren(...window.UI.PROJECTS.map(([g], i) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(i === 0) }, g)));
$('#np-g').addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) $$('#np-g .chip').forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
$('#npf').addEventListener('submit', () => { const n = $('#np-n').value.trim(); if (n) toast('Проект «' + n + '» создан (в макете не сохраняется)'); $('#npf').reset(); });

/* ---- правая колонка ---- */
const side = $('#rcol'), sb = $('#sideToggle');
function setSide(on) { side.hidden = !on; sb.setAttribute('aria-pressed', String(on)); sb.setAttribute('aria-expanded', String(on)); store.set('planner.side', on ? '1' : '0'); }
sb.addEventListener('click', () => setSide(side.hidden));
setSide(store.get('planner.side') !== '0' && !matchMedia('(max-width:760px)').matches);
const ck = (t, on) => h('label', { class: 'ck' }, h('input', { type: 'checkbox', checked: on }), h('i', {}, ic('check')), h('span', {}, t));
const rck = (head, name, items) => {
  const b = h('button', { class: 'rck__b', type: 'button', 'aria-expanded': 'true', 'aria-label': 'Чек-лист «' + name + '»: свернуть', title: 'Свернуть' }, ic('chev-d', 'ic--s'));
  const l = h('div', { class: 'rck__l' }, items);
  b.addEventListener('click', () => { const on = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', String(on)); l.hidden = !on; b.title = on ? 'Свернуть' : 'Развернуть'; b.setAttribute('aria-label', 'Чек-лист «' + name + '»: ' + (on ? 'свернуть' : 'развернуть')); });
  return h('div', { class: 'rck' }, h('div', { class: 'rck__h' }, head, b), l);
};
$('#rcl').replaceChildren(h('div', { class: 'rcg' }, h('h3', {}, h('a', { href: 'project.html' }, 'Сайт студии «Лён»')),
  rck(taskHead('in_progress', 'Вёрстка', 'Страница контактов', 1, 3, 'task.html'), 'Страница контактов', [ck('Форма заявки', true), ck('Карта проезда', false), ck('Проверить на телефоне', false)])));

/* ---- статистика: сворачивается ---- */
const sBtn = $('#statsBtn');
function setStats(on) {
  $('#stats').hidden = !on; sBtn.setAttribute('aria-expanded', String(on));
  const t = on ? 'Скрыть статистику' : 'Показать статистику'; sBtn.title = t; sBtn.setAttribute('aria-label', t);
  sBtn.querySelector('use').setAttribute('href', on ? '#i-chart' : '#i-chart-off');
  store.set('planner.stats', on ? '1' : '0');
}
sBtn.addEventListener('click', () => setStats($('#stats').hidden));
{ const sv = store.get('planner.stats'); setStats(sv == null ? !matchMedia('(max-width:760px)').matches : sv !== '0'); }

/* ---- тепловая карта: 12 недель по дням, пн сверху; данные условные ---- */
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
  const n = future ? 0 : Math.max(0, Math.round(rnd() * (wk ? 3 : 8) - (wk ? 1.2 : 1)));
  if (!future) { total += n; best = Math.max(best, n); streak = n ? streak + 1 : 0; if (!wk) { wd += n; wdn++; } }
  const l = n === 0 ? 0 : n <= 2 ? 1 : n <= 4 ? 2 : n <= 6 ? 3 : 4;
  el.dataset.l = l;
  el.title = d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }) + (future ? '' : ': ' + n);
  if (future) el.className = 'is-future';
  if (d.toDateString() === now.toDateString()) el.className = 'is-today';
  grid.append(el);
}
$('#heatSum').textContent = total + ' задач за 12 недель';
$('#hAvg').textContent = (wd / wdn).toFixed(1).replace('.', ',');
$('#hBest').textContent = best;
$('#hStreak').textContent = streak;

renderMiss();
})();
