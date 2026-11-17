/* Проекты: группы, фильтр по статусу, поиск, сортировка, вид «карточки / список» с деревом задач. Данные условные. */
(() => {
'use strict';
const { $, $$, h, ic, store, toast, pop, STATUSES, stBtn, sdot, flagBtn, newBadge, ck, rck, taskHead } = window.UI;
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
/* Направления и задачи для раскрытия строки в списке (условные): [направление, [[задача, статус, метка]]] */
const TREES = {
  'Фирменный стиль кофейни': [['Логотип', [['Эскизы', 'done'], ['Выбор варианта', 'in_progress'], ['Правки по логотипу', 'none']]], ['Айдентика', [['Палитра и шрифты', 'in_progress'], ['Меню и ценники: собрать тексты', 'none', 'imp', 1]]]],
  'Сайт студии «Лён»': [['Вёрстка', [['Главная страница', 'in_progress', null, 1], ['Шапка и меню', 'done'], ['Блок «Работы»: сетка и подписи', 'in_progress', 'urgent', 1], ['Страница контактов', 'in_progress']]], ['Контент', [['Тексты о студии', 'in_progress', 'imp'], ['Фотографии проектов', 'paused']]], ['Запуск', [['Подключить домен', 'in_progress'], ['Перенос на боевой хостинг', 'none']]]],
  'Онлайн-офис': [['Макеты', [['Главная страница', 'done'], ['Экран «Проекты»', 'in_progress']]], ['Контент', [['Статья про сетки: план', 'none']]]],
  'Шаблоны для заметок': [['Шаблоны', [['Конспект встречи', 'done'], ['Ежедневник', 'paused']]]],
  'Курс по типографике': [['Программа', [['План занятий', 'none'], ['Список литературы', 'none']]]],
  'Личный блог': [['Тексты', [['Первая запись', 'done'], ['Страница «Обо мне»', 'done']]]]
};
const ALL = GROUPS.flatMap(g => g[1]);
const SORTS = [['manual', 'Как в меню'], ['name', 'По названию'], ['due', 'По сроку'], ['ready', 'По готовности'], ['status', 'По статусу']];
const ORDER = { in_progress: 0, paused: 1, none: 2, done: 3 };
const CMP = {
  name: (a, b) => a.n.localeCompare(b.n, 'ru'),
  due: (a, b) => (a.left ?? 1e9) - (b.left ?? 1e9),
  ready: (a, b) => b.d / b.t - a.d / a.t,
  status: (a, b) => ORDER[a.s] - ORDER[b.s]
};
const jget = k => { try { const v = JSON.parse(store.get(k) || '[]'); return new Set(Array.isArray(v) ? v.filter(x => typeof x === 'string') : []); } catch { return new Set(); } };
const jset = (k, set) => store.set(k, JSON.stringify([...set]));
const sortSaved = store.get('pj-sort');
const st = {
  g: 'all', s: 'all', q: '', view: store.get('pj-view') === 'list' ? 'list' : 'cards',
  sort: SORTS.some(x => x[0] === sortSaved) ? sortSaved : 'manual',
  fold: jget('pj-fold'), open: jget('pj-open'), dirs: jget('pj-dirs')
};
const visible = () => GROUPS.map(([g, l]) => [g, l.filter(p => (st.g === 'all' || st.g === g) && (st.s === 'all' || p.s === st.s) && (!st.q || p.n.toLowerCase().includes(st.q)))
  .sort(CMP[st.sort] || (() => 0))]).filter(x => x[1].length);

const FLAGN = { imp: 'Важное', urgent: 'Важное и срочное' };
function tree(p, id, open) {
  const dirs = TREES[p.n] || [];
  return h('div', { class: 'ptree', id, hidden: !open }, dirs.length ? dirs.map(([dn, items]) => {
    const fold = st.dirs.has(p.n + '/' + dn), nws = items.reduce((a, i) => a + (i[3] || 0), 0);
    return h('section', { class: 'ptree__d', 'data-k': p.n + '/' + dn, 'data-folded': fold ? '' : null },
      h('div', { class: 'ptree__h' },
        h('button', { class: 'ptree__f', type: 'button', 'aria-expanded': String(!fold), 'aria-label': (fold ? 'Развернуть' : 'Свернуть') + ' направление «' + dn + '»', title: fold ? 'Развернуть' : 'Свернуть' }, ic('chev-d', 'ic--s')),
        h('span', { class: 'ptree__t' }, dn), h('span', { class: 'ptree__n' }, String(items.length)), nws ? h('span', { class: 'ptree__nw' }, newBadge(nws)) : null),
      h('ul', { class: 'ptree__l' }, items.map(([n, s, f, nw]) => h('li', { class: 'ptree__i' }, sdot(s), h('span', { class: 'ptree__x' }, n), nw ? newBadge(nw) : null, f && h('span', { class: 'flag flag--' + f }, FLAGN[f])))));
  }) : h('p', { class: 'ptree__e' }, 'Задач пока нет.'));
}
function card(p) {
  const list = st.view === 'list', pct = p.t ? Math.round(p.d / p.t * 100) : 0, id = 'pt-' + ALL.indexOf(p), open = list && st.open.has(p.n);
  const bar = h('span', { class: 'bar' }, h('i', { style: 'width:' + pct + '%' }));
  return h('li', { class: 'pj', 'data-s': p.s },
    h('div', { class: 'pj__r' },
      list && h('button', { class: 'pj__tg', type: 'button', 'aria-expanded': String(open), 'aria-controls': id, 'aria-label': 'Задачи проекта «' + p.n + '»', title: 'Задачи проекта' }, ic('chev-r', 'ic--s')),
      h('div', { class: 'pj__t' }, stBtn(p.s, { 'aria-label': 'Статус проекта: ' + STATUSES.find(x => x[0] === p.s)[1] + '. Изменить' }),
        h(p.href ? 'a' : 'button', { class: 'pj__n', type: p.href ? null : 'button', href: p.href || null, 'data-stub': p.href ? null : 'Макет проекта показан на примере «Сайт студии «Лён»»' }, p.n)),
      h('div', { class: 'pj__p', title: 'Сделано ' + p.d + ' из ' + p.t }, ...(list
        ? [bar, h('span', { class: 'pj__c' }, p.d + '/' + p.t)]
        : [h('span', { class: 'pj__lb' }, 'Выполнено'), h('span', { class: 'pj__c' }, p.d + ' из ' + p.t + ' · ' + pct + '%'), bar])),
      h('div', { class: 'pj__m' },
        h('span', { class: 'pj__nw' }, p.nw ? newBadge(p.nw) : null),
        h('span', { class: 'pj__d' },
          p.late && h('span', { class: 'due is-late', title: 'Просроченные задачи' }, ic('clock'), word(p.late, 'просрочена', 'просрочены', 'просрочено')),
          p.due && h('span', { class: 'due' + (p.left <= 14 ? ' is-soon' : '') }, ic('clock'), 'срок ' + p.due),
          !p.due && !p.late && h('span', { class: 'due due--none' }, 'без срока'))),
      flagBtn(p.f || 'none')),
    list && tree(p, id, open));
}
const addCard = g => h('li', { class: 'pj pj--add' }, h('button', { class: 'pj__add', type: 'button', 'data-g': g, 'aria-label': 'Создать проект в группе «' + g + '»' }, ic('plus'), 'Новый проект'));
function render() {
  $('#pjs').dataset.view = st.view;
  const vis = visible();
  $('#pjs').replaceChildren(...(vis.length ? vis.map(([g, l]) => {
    const fold = !st.q && st.fold.has(g), lid = 'pg-' + GROUPS.findIndex(x => x[0] === g);
    return h('section', { class: 'pjg', 'data-g': g, 'data-folded': fold ? '' : null },
      h('div', { class: 'pjg__hd' },
        h('h2', { class: 'pjg__h' }, h('button', { class: 'pjg__tg', type: 'button', 'aria-expanded': String(!fold), 'aria-controls': lid }, ic('chev-d', 'ic--s'), h('span', {}, g), h('span', { class: 'pjg__n', title: word(l.length, 'проект', 'проекта', 'проектов') }, String(l.length)))),
        h('button', { class: 'pjg__add', type: 'button', 'data-g': g, 'aria-label': 'Создать проект в группе «' + g + '»' }, ic('plus', 'ic--s'), 'Новый проект')),
      h('ul', { class: 'pjg__l', id: lid, hidden: fold }, l.map(card), st.view === 'cards' && st.s === 'all' && !st.q && addCard(g)));
  }) : [h('p', { class: 'empty' }, st.q ? 'Ничего не найдено по запросу «' + $('#q').value.trim() + '»' : 'Нет проектов по фильтру')]));
  $('#grpFilter').replaceChildren(...[['all', 'Все'], ...GROUPS.map(([g]) => [g, g])].map(([k, n]) =>
    h('button', { class: 'navg__a', type: 'button', 'data-g': k, 'aria-current': st.g === k ? 'true' : null }, n)));
  $('#flt').replaceChildren(...[['all', 'Все'], ...STATUSES].map(([k, n]) => h('button', { class: 'chip', type: 'button', 'data-s': k, 'aria-pressed': String(st.s === k) }, k !== 'all' && sdot(k), n)));
  $$('#viewSeg [data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === st.view)));
  const sn = SORTS.find(x => x[0] === st.sort)[1];
  $('#sortT').textContent = st.sort === 'manual' ? 'Сортировка' : 'Сортировка: ' + sn.replace(/^По /, 'по '); $('#sortBtn').setAttribute('aria-label', 'Сортировка: ' + sn + '. Изменить');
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
      h('ul', { class: 'near' }, near.map(p => h('li', {}, sdot(p.s), h('span', {}, p.n), h('b', {}, 'через ' + word(p.left, 'день', 'дня', 'дней')), h('small', {}, p.due))))),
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
gt.addEventListener('click', e => { const b = e.target.closest('[data-g]'); if (b) { st.g = b.dataset.g; render(); } });
$('#flt').addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (b) { st.s = b.dataset.s; render(); } });
$('#viewSeg').addEventListener('click', e => { const b = e.target.closest('[data-view]'); if (b) { st.view = b.dataset.view; store.set('pj-view', st.view); render(); } });
$('#q').addEventListener('input', e => { st.q = e.target.value.trim().toLowerCase(); $('#qx').hidden = !e.target.value; render(); });
$('#qx').addEventListener('click', () => { $('#q').value = ''; st.q = ''; $('#qx').hidden = true; render(); $('#q').focus(); });
const sortBtn = $('#sortBtn');
sortBtn.addEventListener('click', () => pop.menu(sortBtn, SORTS.map(([k, n]) => ({ label: n, current: st.sort === k, fn: () => { st.sort = k; store.set('pj-sort', k); render(); } })), { align: 'end' }));

/* свернуть группу, раскрыть проект, свернуть направление; всё запоминается */
const flip = (set, key, on) => { on ? set.add(key) : set.delete(key); };
$('#pjs').addEventListener('click', e => {
  const g = e.target.closest('.pjg__tg');
  if (g) {
    const sec = g.closest('.pjg'), on = !sec.hasAttribute('data-folded');
    sec.toggleAttribute('data-folded', on); g.setAttribute('aria-expanded', String(!on)); sec.querySelector('.pjg__l').hidden = on;
    flip(st.fold, sec.dataset.g, on); jset('pj-fold', st.fold); return;
  }
  const t = e.target.closest('.pj__tg');
  if (t) {
    const li = t.closest('.pj'), box = li.querySelector('.ptree'), on = box.hidden, name = li.querySelector('.pj__n').textContent;
    box.hidden = !on; t.setAttribute('aria-expanded', String(on)); flip(st.open, name, on); jset('pj-open', st.open); return;
  }
  const f = e.target.closest('.ptree__f');
  if (f) {
    const sec = f.closest('.ptree__d'), on = !sec.hasAttribute('data-folded'), dn = sec.querySelector('.ptree__t').textContent;
    sec.toggleAttribute('data-folded', on); f.setAttribute('aria-expanded', String(!on)); f.title = on ? 'Развернуть' : 'Свернуть';
    f.setAttribute('aria-label', (on ? 'Развернуть' : 'Свернуть') + ' направление «' + dn + '»');
    flip(st.dirs, sec.dataset.k, on); jset('pj-dirs', st.dirs); return;
  }
  const a = e.target.closest('.pj__add,.pjg__add');
  if (a) { $$('#np-g .chip').forEach(x => x.setAttribute('aria-pressed', String(x.textContent === a.dataset.g))); $('#np').showModal(); $('#np-n').focus(); }
});
$('#pjs').addEventListener('statuschange', e => { const li = e.target.closest('.pj'); if (li) { const p = ALL.find(x => x.n === li.querySelector('.pj__n').textContent); if (p) { p.s = e.detail; stats(); render(); } } });

/* новый проект */
$('#np-g').replaceChildren(...GROUPS.map(([g], i) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(i === 0) }, g)));
$('#np-g').addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) $$('#np-g .chip').forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
$('#npf').addEventListener('submit', () => { const n = $('#np-n').value.trim(); if (n) toast('Проект «' + n + '» создан (в макете не сохраняется)'); $('#npf').reset(); });

/* правая колонка: чек-листы задач в работе, как на главной */
const side = $('#rcol'), sb = $('#sideToggle');
function setSide(on) { side.hidden = !on; sb.setAttribute('aria-pressed', String(on)); sb.setAttribute('aria-expanded', String(on)); store.set('planner.side', on ? '1' : '0'); }
sb.addEventListener('click', () => setSide(side.hidden));
setSide(store.get('planner.side') !== '0' && !matchMedia('(max-width:760px)').matches);
const RC = [['Сайт студии «Лён»', 'project.html', [['Вёрстка', 'Главная страница', [['Проверить заголовки', false], ['Подписи к фото', false]]], ['Запуск', 'Подключить домен', [['Купить домен', true], ['Настроить DNS', false]]]]],
  ['Онлайн-офис', null, [['Макеты', 'Экран «Проекты»', [['Сверить статусы с сайтом', true], ['Проверить телефон', false]]]]]];
$('#rcl').replaceChildren(...RC.map(([p, href, tasks]) => h('div', { class: 'rcg' }, h('h3', {}, href ? h('a', { href }, p) : p),
  ...tasks.map(([dir, t, items]) => rck(taskHead('in_progress', dir, t, items.filter(x => x[1]).length, items.length, 'task.html'), t, items.map(([x, on]) => ck(x, on)))))));

render(); stats();
})();
