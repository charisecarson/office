/* Задача: статистика, свойства, фокус, чек-лист, подзадачи. Данные условные. */
(() => {
'use strict';
const { $, $$, h, ic, store, toast, pop, STATUSES, stBtn, stIcon, sdot } = window.UI;

/* ---- данные ---- */
const SUBS = [
  { n: 'Сетка карточек на десктопе', s: 'done', d: 'вчера' },
  { n: 'Подписи под фото', s: 'in_progress', f: 'imp', d: 'сегодня' },
  { n: 'Проверка на телефоне', s: 'none' }
];
const CL = [['Согласовать сетку с клиентом', true], ['Выбрать шрифт подписей', true], ['Подобрать 6 фото', false], ['Проверить в Safari', false], ['Отправить ссылку на тест', false]];
const FOCUS = [0, 40, 25, 0, 35, 55, 25];
const DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const EST = 180;
const fmtMin = m => (m >= 60 ? Math.floor(m / 60) + ' ч' : '') + (m % 60 ? (m >= 60 ? ' ' : '') + (m % 60) + ' мин' : '');

/* ---- статистика ---- */
function donut(parts, total, label) {
  const R = 30, C = 2 * Math.PI * R, ns = 'http://www.w3.org/2000/svg';
  let off = 0, g = '<circle cx="38" cy="38" r="30" stroke="var(--lane-2)"/>';
  parts.forEach(([c, n]) => { if (n) { const len = C * n / total; g += `<circle cx="38" cy="38" r="30" stroke="${c}" stroke-dasharray="${len.toFixed(1)} ${C.toFixed(1)}" stroke-dashoffset="${(-off).toFixed(1)}"/>`; off += len; } });
  const s = document.createElementNS(ns, 'svg'); s.setAttribute('viewBox', '0 0 76 76'); s.setAttribute('class', 'donut'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<g transform="rotate(-90 38 38)" fill="none" stroke-width="9">${g}</g><text x="38" y="43" text-anchor="middle" font-size="15" font-weight="500" fill="var(--ink)" font-family="Jost,sans-serif">${label}</text>`;
  return s;
}
function stats() {
  const done = SUBS.filter(x => x.s === 'done').length, work = SUBS.filter(x => x.s === 'in_progress').length, left = SUBS.length - done - work;
  const cd = CL.filter(x => x[1]).length, spent = FOCUS.reduce((a, b) => a + b, 0), max = Math.max(...FOCUS, 1);
  $('#stats').replaceChildren(
    h('section', { class: 'pc', 'aria-label': 'Подзадачи' }, h('h2', { class: 'pc__l' }, 'Подзадачи'),
      h('div', { class: 'pc__row' }, donut([['var(--st-done)', done], ['var(--accent)', work]], SUBS.length, done + '/' + SUBS.length),
        h('ul', { class: 'lg' }, h('li', {}, sdot('done'), 'Готово', h('b', {}, String(done))), h('li', {}, sdot('in_progress'), 'В работе', h('b', {}, String(work))), h('li', {}, sdot('none'), 'Осталось', h('b', {}, String(left)))))),
    h('section', { class: 'pc', 'aria-label': 'Время' }, h('h2', { class: 'pc__l' }, 'Время за неделю'),
      h('div', { class: 'pc__row' },
        h('div', { class: 'pc__sum' }, h('div', { class: 'pc__big' }, fmtMin(spent), h('i', {}, 'из ' + fmtMin(EST))), h('span', { class: 'bar tbarr' }, h('i', { style: 'width:' + Math.min(100, Math.round(spent / EST * 100)) + '%' }))),
        h('div', { style: 'flex:1;min-width:120px;max-width:230px' },
          h('div', { class: 'pc__mini', role: 'img', 'aria-label': 'Фокус по дням: ' + FOCUS.map((m, i) => DAYS[i] + ' ' + m + ' мин').join(', ') }, FOCUS.map((m, i) => h('i', { class: i === 2 ? 'is-now' : null, style: 'height:' + Math.max(6, Math.round(m / max * 100)) + '%', title: DAYS[i] + ': ' + m + ' мин' }))),
          h('div', { class: 'pc__days', 'aria-hidden': 'true' }, DAYS.map(d => h('span', {}, d)))))),
    h('section', { class: 'pc', 'aria-label': 'Чек-лист' }, h('h2', { class: 'pc__l' }, 'Чек-лист'),
      h('div', { class: 'pc__sum' }, h('div', { class: 'pc__big' }, cd + '/' + CL.length), h('span', { class: 'bar tbarr' }, h('i', { style: 'width:' + Math.round(cd / CL.length * 100) + '%' })))));
  $('[data-v=check] em').textContent = cd + '/' + CL.length;
  $('[data-v=subs] em').textContent = done + '/' + SUBS.length;
}

/* ---- чек-лист и подзадачи ---- */
const ck = (t, on) => h('label', { class: 'ck' }, h('input', { type: 'checkbox', checked: on }), h('i', {}, ic('check')), h('span', {}, t));
function renderCl() { $('#cl').replaceChildren(...CL.map(([t, on]) => ck(t, on))); }
$('#cl').addEventListener('change', e => { const i = [...$('#cl').children].indexOf(e.target.closest('.ck')); if (i >= 0) { CL[i][1] = e.target.checked; stats(); } });
$('#clAdd').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.value.trim()) { CL.push([e.target.value.trim(), false]); e.target.value = ''; renderCl(); stats(); } });
function renderSubs() {
  $('#subs').replaceChildren(...SUBS.map(x => h('div', { class: 'sub', 'data-s': x.s },
    stBtn(x.s),
    h('div', {}, h('a', { class: 'sub__t', href: 'task.html' }, x.n),
      h('div', { class: 'sub__acts' },
        x.f && h('span', { class: 'flag flag--imp' }, 'Важное'),
        x.d && h('span', { class: 'due' }, ic('clock'), x.d),
        h('span', { class: 'sub__sp' }),
        h('button', { class: 'ibtn', type: 'button', 'aria-label': 'Запланировать «' + x.n + '»', title: 'Запланировать' }, ic('calplus')))))));
}
$('#subs').addEventListener('statuschange', e => { const i = [...$('#subs').children].indexOf(e.target.closest('.sub')); if (i >= 0) { SUBS[i].s = e.detail; renderSubs(); stats(); } });
$('#subs').addEventListener('click', e => { if (e.target.closest('[aria-label^="Запланировать"]')) toast('Окно «Когда» — как в календаре'); });
$('#subAdd').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.value.trim()) { SUBS.push({ n: e.target.value.trim(), s: 'none' }); e.target.value = ''; renderSubs(); stats(); } });

/* ---- файлы: блок под постами и обсуждением, открыт по умолчанию, состояние помнится; пилюля в шапке открывает его ---- */
const fbl = $('#files'), FKEY = 'planner.files';
fbl.open = store.get(FKEY) !== '0';
fbl.addEventListener('toggle', () => store.set(FKEY, fbl.open ? '1' : '0'));
{ const n = $$('.file', fbl).length; $('summary em', fbl).textContent = n; $('#fpill em').textContent = n; $('#fpill').setAttribute('aria-label', 'Файлы: ' + n + '. Перейти к списку'); }
$('#fpill').addEventListener('click', e => {
  e.preventDefault(); fbl.open = true;
  if (document.body.dataset.view !== 'posts' && document.body.dataset.view !== 'talk') setView('posts');
  fbl.scrollIntoView({ block: 'start' }); $('summary', fbl).focus({ preventScroll: true });
});

/* ---- разделы: на узком экране сюда же переезжают чек-лист и подзадачи ---- */
const SIDE = ['check', 'subs'], wide = matchMedia('(min-width:1101px)');
function setView(v) {
  if (wide.matches && SIDE.includes(v)) v = 'posts';
  document.body.dataset.view = v;
  $$('#tabs [data-v]').forEach(b => { if (b.dataset.v === v) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
  $('.navg__f').hidden = v !== 'posts';
}
$('#tabs').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) setView(b.dataset.v); });
wide.addEventListener('change', () => setView(document.body.dataset.view));
setView('posts');
$('#pf').addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) $$('#pf .chip').forEach(x => x.setAttribute('aria-pressed', String(x === b))); });

/* ---- быстрый переход по задачам направления ---- */
const SIBL = [['Главная страница', 'in_progress'], ['Шапка и меню', 'done'], ['Блок «Работы»: сетка и подписи', 'in_progress', true], ['Адаптив для телефона', 'none'], ['Страница контактов', 'in_progress'], ['Страница услуг', 'none']];
$('#qnav').addEventListener('click', e => pop.open(e.currentTarget, h('nav', { class: 'qn', 'aria-label': 'Задачи направления «Вёрстка»' },
  h('p', { class: 'pop__h' }, 'Вёрстка'),
  SIBL.map(([n, s, cur]) => h('a', { class: 'pop__i', href: cur ? 'task.html' : null, 'aria-current': cur ? 'true' : null, onclick: cur ? null : ev => { ev.preventDefault(); pop.close(false); toast('Эта задача в макете не открывается'); } }, sdot(s), h('span', {}, n), cur ? ic('check') : null)),
  h('p', { class: 'qn__f' }, h('a', { href: 'project.html' }, 'К проекту', ic('arrow', 'ic--s'))))));
document.addEventListener('keydown', e => {
  if (!e.altKey) return;
  if (e.key === 'ArrowRight') { e.preventDefault(); toast('Следующая задача: «Адаптив для телефона»'); }
});
$('#nextT').addEventListener('click', () => toast('Следующая задача — в макете не открывается'));

/* ---- статус, метка, оценка ---- */
const FLAGS = [[null, 'Без метки'], ['imp', 'Важное'], ['urgent', 'Важное и срочное']];
$('#chipS').addEventListener('click', e => {
  const b = e.currentTarget;
  pop.menu(b, STATUSES.map(([k, n]) => ({ label: n, lead: h('span', { class: 'st', 'data-s': k }, stIcon(k)), current: b.dataset.s === k, fn: () => {
    b.dataset.s = k; const d = b.querySelector('.sdot'); d.dataset.s = k; $('.mchip__t', b).textContent = n;
  } })));
});
$('#chipF').addEventListener('click', e => {
  const b = e.currentTarget, cur = b.dataset.f || '';
  pop.menu(b, FLAGS.map(([k, n]) => ({ label: n, current: (k || '') === cur, fn: () => { if (k) b.dataset.f = k; else delete b.dataset.f; $('.mchip__t', b).textContent = n; } })));
});
$('#pEst').addEventListener('click', e => { const b = e.currentTarget; pop.menu(b, ['30 мин', '1 ч', '2 ч', '3 ч', '5 ч', '1 день'].map(n => ({ label: n, current: $('span', b).textContent === n, fn: () => { $('span', b).textContent = n; } }))); });
$('#hideBtn').addEventListener('click', e => {
  const b = e.currentTarget, on = b.getAttribute('aria-checked') !== 'true';
  b.setAttribute('aria-checked', String(on)); $('span', b).textContent = on ? 'Видна' : 'Скрыта';
  toast(on ? 'Задача снова видна клиентам' : 'Задача скрыта от клиентов');
});

/* ---- фокус ---- */
let mins = 25, timer = null, left = 0;
const go = $('#focusGo'), gt = $('#focusT');
const fmt = s => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
function stopFocus(msg) { clearInterval(timer); timer = null; go.classList.remove('is-run'); gt.textContent = 'Фокус'; go.querySelector('use').setAttribute('href', '#i-play'); if (msg) toast(msg); }
go.addEventListener('click', () => {
  if (timer) { stopFocus('Фокус остановлен'); return; }
  left = mins * 60; gt.textContent = fmt(left) + ' · Остановить'; go.classList.add('is-run'); go.querySelector('use').setAttribute('href', '#i-x');
  timer = setInterval(() => { left--; if (left <= 0) stopFocus('Время вышло. Передохни: посмотри вдаль и выпей воды.'); else gt.textContent = fmt(left) + ' · Остановить'; }, 1000);
});
$('#focusDur').addEventListener('click', e => pop.menu(e.currentTarget, [5, 10, 15, 20, 25, 30, 35, 40, 45].map(m => ({ label: m + ' минут', current: m === mins, fn: () => {
  mins = m; $('#focusMin').textContent = m + ' мин'; e.currentTarget.title = 'Длительность: ' + m + ' минут'; e.currentTarget.setAttribute('aria-label', 'Длительность фокуса: ' + m + ' минут');
} }))));

/* ---- прочее ---- */
$('#moreBtn').addEventListener('click', e => pop.menu(e.currentTarget, [
  { icon: 'list', label: 'Скопировать как Markdown: структура', small: 'Дерево, статусы, метки, чек-листы', fn: () => toast('Скопировано как Markdown (в макете не копируется)') },
  { icon: 'doc', label: 'Скопировать как Markdown: полностью', small: 'Плюс посты', fn: () => toast('Скопировано как Markdown (в макете не копируется)') },
  '-',
  { icon: 'upload', label: 'Импорт из Markdown', fn: () => toast('Вне макета') },
  { icon: 'board', label: 'Добавить доску промтов', fn: () => toast('Вне макета') },
  { icon: 'move', label: 'Переместить', fn: () => toast('Вне макета') },
  '-', { icon: 'archive', label: 'Отправить в архив', danger: true, fn: () => toast('В архив (в макете не сохраняется)') }], { align: 'end' }));
$$('[data-copy]').forEach(b => b.addEventListener('click', () => { navigator.clipboard?.writeText($('pre', b.closest('.prompt')).textContent).catch(() => {}); toast('Промт скопирован'); }));
$('#title').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } });
$('[data-pane-btn=posts]').addEventListener('click', () => toast('Новый пост — вне макета'));
const send = () => { const v = $('#cm').value.trim(); if (v) { toast('Комментарий отправлен (в макете не сохраняется)'); $('#cm').value = ''; } };
$('#cm').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } });
$('#cmSend').addEventListener('click', send);

/* ---- статистика: сворачивается ---- */
const sBtn = $('#statsBtn');
function setStats(on) {
  $('#stats').hidden = !on; sBtn.setAttribute('aria-expanded', String(on));
  sBtn.querySelector('span').textContent = on ? 'Скрыть статистику' : 'Показать статистику';
  sBtn.querySelector('use').setAttribute('href', on ? '#i-chart' : '#i-chart-off');
  store.set('planner.stats', on ? '1' : '0');
}
sBtn.addEventListener('click', () => setStats($('#stats').hidden));
{ const sv = store.get('planner.stats'); setStats(sv == null ? !matchMedia('(max-width:760px)').matches : sv !== '0'); }

/* ---- правая колонка ---- */
const side = $('#rcol'), sb = $('#sideToggle');
function setSide(on) { side.hidden = !on; sb.setAttribute('aria-pressed', String(on)); sb.setAttribute('aria-expanded', String(on)); store.set('planner.side', on ? '1' : '0'); }
sb.addEventListener('click', () => setSide(side.hidden));
setSide(store.get('planner.side') !== '0');

renderCl(); renderSubs(); stats();
})();
