/* Проекты: группы, фильтр по статусу, вид «карточки / список». Данные условные. */
(() => {
'use strict';
const { $, $$, h, ic, store, toast, STATUSES, stBtn, sdot, flagBtn, newBadge, taskHead } = window.UI;
const word = (n, a, b, c) => n + ' ' + (n % 10 === 1 && n % 100 !== 11 ? a : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? b : c);
/* t — задач всего, d — сделано; due: срок, left — дней до срока, late — просрочено задач */
const GROUPS = [
  ['Клиентские', [
    { n: 'Фирменный стиль кофейни', s: 'in_progress', t: 12, d: 5, due: '5 дек.', left: 17, nw: 1 },
    { n: 'Сайт студии «Лён»', s: 'in_progress', t: 25, d: 6, due: '30 нояб.', left: 12, late: 1, href: 'project.html', nw: 2, f: 'urgent' }]],
  ['Свои', [
    { n: 'Онлайн-офис', s: 'in_progress', t: 31, d: 14, late: 2 },
    { n: 'Шаблоны для заметок', s: 'paused', t: 9, d: 2 }]],
  ['Обучение', [{ n: 'Курс по типографике', s: 'none', t: 14, d: 0, due: '20 янв.', left: 63 }]],
  ['Другое', [{ n: 'Личный блог', s: 'done', t: 6, d: 6, f: 'imp' }]]
];
const ALL = GROUPS.flatMap(g => g[1]);
const st = { g: 'all', s: 'all', view: store.get('pj-view') === 'list' ? 'list' : 'cards' };
const visible = () => GROUPS.map(([g, l]) => [g, l.filter(p => (st.g === 'all' || st.g === g) && (st.s === 'all' || p.s === st.s))]).filter(x => x[1].length);

function card(p) {
  const pct = p.t ? Math.round(p.d / p.t * 100) : 0;
  return h('li', { class: 'pj', 'data-s': p.s },
    h('div', { class: 'pj__t' }, stBtn(p.s, { 'aria-label': 'Статус проекта: ' + STATUSES.find(x => x[0] === p.s)[1] + '. Изменить' }),
      h(p.href ? 'a' : 'button', { class: 'pj__n', type: p.href ? null : 'button', href: p.href || null, 'data-stub': p.href ? null : 'Макет проекта показан на примере «Сайт студии «Лён»»' }, p.n)),
    h('div', { class: 'pj__p', title: 'Сделано ' + p.d + ' из ' + p.t }, h('span', { class: 'bar' }, h('i', { style: 'width:' + pct + '%' })), h('span', { class: 'pj__c' }, p.d + '/' + p.t)),
    h('div', { class: 'pj__m' },
      h('span', { class: 'pj__nw' }, p.nw ? newBadge(p.nw) : null),
      h('span', { class: 'pj__d' },
        p.late && h('span', { class: 'due is-late', title: 'Просроченные задачи' }, ic('clock'), word(p.late, 'просрочена', 'просрочены', 'просрочено')),
        p.due && h('span', { class: 'due' + (p.left <= 14 ? ' is-soon' : '') }, ic('clock'), 'срок ' + p.due),
        !p.due && !p.late && h('span', { class: 'due due--none' }, 'без срока')),
      flagBtn(p.f || 'none')));
}
const addCard = g => h('li', { class: 'pj pj--add' }, h('button', { class: 'pj__add', type: 'button', 'data-g': g, 'aria-label': 'Создать проект в группе «' + g + '»' }, ic('plus'), 'Новый проект'));
const COLS = ['Проект', 'Комментарии', 'Прогресс', 'Сроки', 'Метка'];
function render() {
  $('#pjs').dataset.view = st.view;
  const vis = visible();
  $('#pjs').replaceChildren(...(vis.length ? vis.map(([g, l]) => h('section', { class: 'pjg', 'aria-label': g },
    h('div', { class: 'pjg__h' }, h('h2', {}, g), h('span', {}, word(l.length, 'проект', 'проекта', 'проектов'))),
    st.view === 'list' && h('div', { class: 'pjg__c', 'aria-hidden': 'true' }, COLS.map(c => h('span', {}, c))),
    h('ul', { class: 'pjg__l' }, l.map(card), st.s === 'all' && addCard(g)))) : [h('p', { class: 'empty' }, 'Нет проектов по фильтру')]));
  $('#grpFilter').replaceChildren(...[['all', 'Все', ALL.length], ...GROUPS.map(([g, l]) => [g, g, l.length])].map(([k, n, c]) =>
    h('button', { class: 'navg__a', type: 'button', 'data-g': k, 'aria-current': st.g === k ? 'true' : null }, n, h('em', {}, c))));
  $('#flt').replaceChildren(...[['all', 'Все'], ...STATUSES].map(([k, n]) => h('button', { class: 'chip', type: 'button', 'data-s': k, 'aria-pressed': String(st.s === k) }, k !== 'all' && sdot(k), n, h('span', { class: 'chip__n' }, k === 'all' ? ALL.length : ALL.filter(p => p.s === k).length))));
  $$('#viewSeg [data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === st.view)));
  updMore();
  $('#meta').textContent = word(ALL.length, 'проект', 'проекта', 'проектов') + ', ' + word(ALL.reduce((a, p) => a + p.t, 0), 'задача', 'задачи', 'задач');
}

function donut() {
  const R = 30, C = 2 * Math.PI * R, ns = 'http://www.w3.org/2000/svg', col = { done: 'var(--st-done)', in_progress: 'var(--accent)', paused: 'var(--st-pause)' };
  let off = 0, g = '<circle cx="38" cy="38" r="30" stroke="var(--lane-2)"/>';
  ['done', 'in_progress', 'paused'].forEach(k => { const n = ALL.filter(p => p.s === k).length, len = C * n / ALL.length; if (n) { g += `<circle cx="38" cy="38" r="30" stroke="${col[k]}" stroke-dasharray="${len.toFixed(1)} ${C.toFixed(1)}" stroke-dashoffset="${(-off).toFixed(1)}"/>`; off += len; } });
  const s = document.createElementNS(ns, 'svg'); s.setAttribute('viewBox', '0 0 76 76'); s.setAttribute('class', 'donut'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<g transform="rotate(-90 38 38)" fill="none" stroke-width="9">${g}</g><text x="38" y="44" text-anchor="middle" font-size="18" font-weight="500" fill="var(--ink)" font-family="Jost,sans-serif">${ALL.length}</text>`;
  return s;
}
function stats() {
  const late = ALL.reduce((a, p) => a + (p.late || 0), 0), near = ALL.filter(p => p.left != null && p.s !== 'done').sort((a, b) => a.left - b.left).slice(0, 3);
  $('#stats').replaceChildren(
    h('section', { class: 'pc', 'aria-label': 'Проекты по статусам' }, h('h2', { class: 'pc__l' }, 'Проекты'),
      h('div', { class: 'pc__row' }, donut(), h('ul', { class: 'lg' }, ['in_progress', 'paused', 'none', 'done'].map(k => h('li', {}, sdot(k), STATUSES.find(x => x[0] === k)[1], h('b', {}, String(ALL.filter(p => p.s === k).length))))))),
    h('section', { class: 'pc', 'aria-label': 'Ближайшие сроки' }, h('h2', { class: 'pc__l' }, 'Ближайшие сроки'),
      h('ul', { class: 'near' }, near.map(p => h('li', {}, sdot(p.s), h('span', {}, p.n), h('b', {}, p.due), h('small', {}, 'через ' + word(p.left, 'день', 'дня', 'дней')))))),
    h(late ? 'button' : 'div', { class: 'pc pc--red', type: late ? 'button' : null, 'data-stub': late ? 'Список просроченных задач — в макете не открывается' : null },
      h('span', { class: 'pc__l' }, 'Просрочено'), h('span', { class: 'pc__big' }, String(late)),
      h('span', { class: 'pc__s' }, late ? 'Показать список' : 'Просрочек нет'), late ? h('span', { class: 'pc__go' }, ic('arrow')) : null));
}

const sBtn = $('#statsBtn');
function setStats(on) {
  $('#stats').hidden = !on; sBtn.setAttribute('aria-expanded', String(on));
  sBtn.querySelector('span').textContent = on ? 'Скрыть статистику' : 'Показать статистику';
  sBtn.querySelector('use').setAttribute('href', on ? '#i-chart' : '#i-chart-off');
  store.set('planner.stats', on ? '1' : '0');
}
sBtn.addEventListener('click', () => setStats($('#stats').hidden));
{ const sv = store.get('planner.stats'); setStats(sv == null ? !matchMedia('(max-width:760px)').matches : sv !== '0'); }

const gt = $('#grpFilter');
const updMore = () => gt.toggleAttribute('data-more', gt.scrollLeft + gt.clientWidth < gt.scrollWidth - 2);
gt.addEventListener('scroll', updMore, { passive: true }); addEventListener('resize', updMore);
$('#pjs').addEventListener('click', e => { const b = e.target.closest('.pj__add'); if (b) { $$('#np-g .chip').forEach(x => x.setAttribute('aria-pressed', String(x.textContent === b.dataset.g))); $('#np').showModal(); $('#np-n').focus(); } });
$('#grpFilter').addEventListener('click', e => { const b = e.target.closest('[data-g]'); if (b) { st.g = b.dataset.g; render(); } });
$('#flt').addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (b) { st.s = b.dataset.s; render(); } });
$('#viewSeg').addEventListener('click', e => { const b = e.target.closest('[data-view]'); if (b) { st.view = b.dataset.view; store.set('pj-view', st.view); render(); } });
$('#pjs').addEventListener('statuschange', e => { const li = e.target.closest('.pj'); if (li) { const p = ALL.find(x => x.n === li.querySelector('.pj__n').textContent); if (p) { p.s = e.detail; stats(); render(); } } });

/* новый проект */
$('#np-g').replaceChildren(...GROUPS.map(([g], i) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(i === 0) }, g)));
$('#np-g').addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) $$('#np-g .chip').forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
$('#npf').addEventListener('submit', () => { const n = $('#np-n').value.trim(); if (n) toast('Проект «' + n + '» создан (в макете не сохраняется)'); $('#npf').reset(); });

/* правая колонка: чек-листы задач в работе */
const side = $('#rcol'), sb = $('#sideToggle');
function setSide(on) { side.hidden = !on; sb.setAttribute('aria-pressed', String(on)); sb.setAttribute('aria-expanded', String(on)); store.set('planner.side', on ? '1' : '0'); }
sb.addEventListener('click', () => setSide(side.hidden));
setSide(store.get('planner.side') !== '0' && !matchMedia('(max-width:760px)').matches);
const ck = (t, on) => h('label', { class: 'ck' }, h('input', { type: 'checkbox', checked: on }), h('i', {}, ic('check')), h('span', {}, t));
const RC = [['Сайт студии «Лён»', 'project.html', [['Вёрстка', 'Главная страница', [['Проверить заголовки', false], ['Подписи к фото', false]]], ['Запуск', 'Подключить домен', [['Купить домен', true], ['Настроить DNS', false]]]]],
  ['Онлайн-офис', null, [['Макеты', 'Экран «Проекты»', [['Сверить статусы с сайтом', true], ['Проверить телефон', false]]]]]];
$('#rcl').replaceChildren(...RC.map(([p, href, tasks]) => h('div', { class: 'rcg' }, h('h3', {}, href ? h('a', { href }, p) : p),
  ...tasks.map(([dir, t, items]) => h('div', { class: 'rb__box' }, taskHead('in_progress', dir, t, items.filter(x => x[1]).length, items.length, 'task.html'), ...items.map(([x, on]) => ck(x, on)))))));

render(); stats();
})();
