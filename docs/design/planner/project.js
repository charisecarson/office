/* Проект: статистика и настройки сверху, навигация, направления в две колонки. Раскладка запоминается (localStorage, на каждый проект). */
(() => {
'use strict';
const { $, $$, h, ic, store, toast, pop, STATUSES, stBtn, sdot, plural, hidIcon, ck, rck, taskHead } = window.UI;
const PROJECT = 'len';
const KEY = 'planner.layout.' + PROJECT;
const LAUNCH_LEFT = 12;

/* d: срок, dc: late / soon; kids: подзадачи [название, статус]; hid: скрыто от клиентов (у направления — вместе со всеми задачами внутри) */
const K = a => a.map(([n, s]) => ({ n, s }));
const DIRS = [
  { id: 'd-markup', name: 'Вёрстка', tasks: [
    { n: 'Главная страница', s: 'in_progress', d: '21 нояб.', kids: K([['Первый экран и заголовок', 'done'], ['Блок «Работы»', 'done'], ['Блок «Отзывы»', 'in_progress'], ['Подвал сайта', 'none'], ['Проверка на телефоне', 'none']]) },
    { n: 'Шапка и меню', s: 'done' },
    { n: 'Блок «Работы»: сетка и подписи', s: 'in_progress', f: 'urgent', d: 'сегодня', dc: 'soon' },
    { n: 'Адаптив для телефона', s: 'none', f: 'imp', hid: true, kids: K([['Главная', 'none'], ['Каталог работ', 'none'], ['Контакты', 'none']]) },
    { n: 'Страница контактов', s: 'in_progress', d: '24 нояб.', kids: K([['Форма заявки', 'done'], ['Карта проезда', 'in_progress'], ['Тексты и телефон', 'none']]) },
    { n: 'Страница услуг', s: 'none' } ] },
  { id: 'd-content', name: 'Контент', tasks: [
    { n: 'Тексты о студии', s: 'in_progress', f: 'imp', d: '19 нояб.', dc: 'soon' },
    { n: 'Фотографии проектов', s: 'paused' },
    { n: 'Описания к карточкам работ', s: 'none', d: '25 нояб.' },
    { n: 'SEO-заголовки и описания страниц', s: 'none' } ] },
  { id: 'd-design', name: 'Дизайн', tasks: [
    { n: 'Макет главной страницы', s: 'done' },
    { n: 'Макеты внутренних страниц', s: 'done' },
    { n: 'Согласование макетов с клиентом', s: 'in_progress', f: 'urgent', d: '17 нояб.', dc: 'late' },
    { n: 'Иконки и фавикон', s: 'done' } ] },
  { id: 'd-launch', name: 'Запуск', tasks: [
    { n: 'Подключить домен', s: 'in_progress', d: '28 нояб.', kids: K([['Купить домен', 'done'], ['Настроить DNS', 'in_progress'], ['Выпустить сертификат', 'none']]) },
    { n: 'Проверка на телефонах и в разных браузерах', s: 'none' },
    { n: 'Перенос на боевой хостинг', s: 'none', d: '30 нояб.' } ] },
  { id: 'd-stat', name: 'Аналитика', hid: true, tasks: [
    { n: 'Подключить счётчик посещений', s: 'paused' },
    { n: 'Цели: заявка и звонок', s: 'none' } ] },
  { id: 'd-fix', name: 'Правки клиента', tasks: [
    { n: 'Увеличить заголовок', s: 'done' },
    { n: 'Заменить фото в первом блоке', s: 'in_progress', d: '20 нояб.' },
    { n: 'Кнопку заявки сделать заметнее', s: 'none', f: 'imp' },
    { n: 'Исправить опечатки на странице «О студии»', s: 'done' } ] }
];
const WEEKS = [['12.10', 0], ['19.10', 1], ['26.10', 1], ['2.11', 0], ['9.11', 1], ['16.11', 3]];
const DEFAULT = [['d-markup', 'd-launch', 'd-stat'], ['d-content', 'd-design', 'd-fix']];
const T = {}, SUB = {};
DIRS.forEach(d => d.tasks.forEach((t, i) => { t.id = d.id + '-' + i; T[t.id] = t; (t.kids || []).forEach((k, j) => { k.id = t.id + '.' + j; k.p = t.id; SUB[k.id] = k; }); }));
const byId = Object.fromEntries(DIRS.map(d => [d.id, d]));

/* ---- порядок задач, закрепление, раскрытые подзадачи (помнятся) ---- */
const TKEY = 'planner.tasks.' + PROJECT;
const rank = t => (T[t.id || t].s === 'in_progress' ? 1 : T[t.id || t].s === 'done' ? 3 : 2);
function defaultTasks() {
  const o = {}; DIRS.forEach(d => { o[d.id] = d.tasks.map(t => t.id).sort((a, b) => rank(a) - rank(b)); });
  const k = {}; Object.values(T).forEach(t => { if (t.kids) k[t.id] = t.kids.map(x => x.id); });
  return { o, p: [], x: [], k };
}
function loadTasks() {
  const base = defaultTasks();
  try {
    const v = JSON.parse(store.get(TKEY));
    if (!v || typeof v !== 'object') return base;
    const seen = new Set(), o = {};
    DIRS.forEach(d => { o[d.id] = (Array.isArray(v.o?.[d.id]) ? v.o[d.id] : []).filter(id => T[id] && !seen.has(id) && seen.add(id)); });
    DIRS.forEach(d => d.tasks.forEach(t => { if (!seen.has(t.id)) o[d.id].push(t.id); }));
    const k = {};
    Object.entries(base.k).forEach(([tid, ids]) => { const s = Array.isArray(v.k?.[tid]) ? v.k[tid].filter(x => ids.includes(x)) : []; k[tid] = [...new Set([...s, ...ids])]; });
    const ok = a => (Array.isArray(a) ? a.filter(id => T[id]) : []);
    return { o, p: ok(v.p), x: ok(v.x).filter(id => base.k[id]), k };
  } catch { return base; }
}
let S = loadTasks();
const isPin = id => S.p.includes(id);
const dirOf = id => DIRS.find(d => S.o[d.id].includes(id))?.id;
const listOf = (id, sub) => (sub ? S.k[SUB[id].p] : S.o[dirOf(id)]);
function putAfterPinned(arr, id) { const rest = arr.filter(x => x !== id), at = rest.reduce((a, x, i) => (isPin(x) ? i + 1 : a), 0); rest.splice(at, 0, id); arr.splice(0, arr.length, ...rest); }
function placeByStatus(id) {
  const arr = S.o[dirOf(id)], s = T[id].s;
  if (s === 'done') { if (isPin(id)) putAfterPinned(arr, id); else arr.splice(0, arr.length, ...arr.filter(x => x !== id), id); }
  else if (s === 'in_progress') { if (isPin(id)) arr.splice(0, arr.length, id, ...arr.filter(x => x !== id)); else putAfterPinned(arr, id); }
}

/* ---- раскладка ---- */
let layout = load();
function load() {
  try {
    const v = JSON.parse(store.get(KEY));
    if (Array.isArray(v) && v.length === 2) {
      const seen = new Set(), cols = v.map(c => (Array.isArray(c) ? c : []).filter(id => byId[id] && !seen.has(id) && seen.add(id)));
      DIRS.forEach(d => { if (!seen.has(d.id)) (cols[0].length <= cols[1].length ? cols[0] : cols[1]).push(d.id); });
      return cols;
    }
  } catch {}
  return DEFAULT.map(c => [...c]);
}
const isDefault = () => JSON.stringify(layout) === JSON.stringify(DEFAULT) && JSON.stringify([S.o, S.p, S.k]) === JSON.stringify((d => [d.o, d.p, d.k])(defaultTasks()));
function save() { store.set(KEY, JSON.stringify(layout)); store.set(TKEY, JSON.stringify(S)); $('#resetLayout').hidden = isDefault(); }

/* ---- фильтр ---- */
const flt = { s: 'all', hideDone: false, view: store.get('proj-view') === 'list' ? 'list' : 'cards' };
const match = t => (flt.s === 'all' || t.s === flt.s) && !(flt.hideDone && t.s === 'done');
const all = () => DIRS.flatMap(d => d.tasks);
const count = s => all().filter(t => s === 'all' || t.s === s).length;

/* ---- отрисовка ---- */
const dueEl = t => h('span', { class: 'due tr__h tr__d' + (t.dc ? ' is-' + t.dc : '') }, ic('clock'), t.d);
const gripEl = n => h('button', { class: 'tr__grip', type: 'button', 'aria-label': 'Порядок: «' + n + '». Перетащить; стрелки ↑ ↓ меняют место', title: 'Перетащить; с клавиатуры Alt + ↑ / ↓' }, ic('grip'));
function subRow(k) {
  return h('li', { class: 'tr tr--s', 'data-id': k.id, 'data-s': k.s },
    h('div', { class: 'tr__r' }, gripEl(k.n), stBtn(k.s), h('span', { class: 'tr__tt' }, h('a', { class: 'tr__t', href: 'task.html', title: k.n }, k.n))));
}
function row(t, dirHid) {
  const kids = (t.kids || []).filter(k => !(flt.hideDone && k.s === 'done')), all = t.kids || [], open = all.length > 0 && S.x.includes(t.id);
  const kd = all.filter(k => k.s === 'done').length, pin = isPin(t.id);
  const r = h('div', { class: 'tr__r' },
    gripEl(t.n), stBtn(t.s),
    h('span', { class: 'tr__tt' },
      h('a', { class: 'tr__t', href: 'task.html', title: t.n }, t.n),
      pin && h('span', { class: 'tr__pin', role: 'img', title: 'Закреплено', 'aria-label': 'Закреплено' }, ic('pin', 'ic--s')),
      all.length > 0 && h('button', { class: 'tr__tw', type: 'button', 'aria-expanded': String(open), 'aria-label': 'Подзадачи «' + t.n + '»: ' + all.length + (open ? ', скрыть' : ', показать'), title: open ? 'Скрыть подзадачи' : 'Показать подзадачи (' + all.length + ')' }, ic('chev-r', 'ic--s'))),
    h('span', { class: 'tr__sp' }),
    h('span', { class: 'tr__m' },
      all.length > 0 && h('button', { class: 'due tr__h tr__s', type: 'button', title: 'Подзадачи: готово ' + kd + ' из ' + all.length }, ic('subs'), kd + '/' + all.length),
      (t.hid || dirHid) && hidIcon(),
      t.d && dueEl(t),
      t.f && h('span', { class: 'flag flag--' + (t.f === 'urgent' ? 'urgent' : 'imp') }, t.f === 'urgent' ? 'Важное и срочное' : 'Важное')),
    h('button', { class: 'ibtn tr__more', type: 'button', 'data-tmenu': t.id, 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': 'Действия с задачей «' + t.n + '»', title: 'Действия' }, ic('more')));
  return h('li', { class: 'tr' + (open ? ' is-open' : ''), 'data-id': t.id, 'data-s': t.s, 'data-pin': pin ? '' : null },
    r, all.length > 0 && h('ul', { class: 'tr__sub', 'data-p': t.id, hidden: !open }, S.k[t.id].map(id => SUB[id]).filter(k => kids.includes(k)).map(subRow)));
}
function dirCard(d) {
  const own = S.o[d.id].map(id => T[id]), done = own.filter(t => t.s === 'done').length, pct = own.length ? Math.round(done / own.length * 100) : 0;
  const shown = S.o[d.id].map(id => T[id]).filter(match);
  const grip = h('button', { class: 'dir__grip', type: 'button', 'aria-label': 'Переместить направление «' + d.name + '»: стрелки меняют место', title: 'Перетащить; стрелки — переместить' }, ic('grip'));
  const head = h('div', { class: 'dir__h' },
    h('button', { class: 'dir__tog', type: 'button', 'aria-expanded': 'true', 'aria-label': 'Свернуть или развернуть «' + d.name + '»' }, h('span', { class: 'dir__n' }, d.name), ic('chev-d', 'ic--s')),
    d.hid && hidIcon(),
    h('span', { class: 'dir__p', title: 'Готово ' + done + ' из ' + own.length }, h('span', { class: 'bar' }, h('i', { style: 'width:' + pct + '%' })), h('b', {}, done + '/' + own.length)),
    h('button', { class: 'ibtn', type: 'button', 'data-dmenu': d.id, 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': 'Действия с направлением «' + d.name + '»', title: 'Действия' }, ic('more')),
    grip);
  const list = h('ul', { class: 'dir__l' }, shown.map(t => row(t, d.hid)),!shown.length && h('li', { class: 'dir__e' }, 'Нет задач по фильтру'));
  const add = h('label', { class: 'addf' }, ic('plus'), h('input', { placeholder: 'Новая задача', 'aria-label': 'Новая задача в «' + d.name + '»' }), h('kbd', {}, 'Enter'));
  return h('section', { class: 'dir', 'data-dir': d.id, 'aria-label': d.name }, head, h('div', { class: 'dir__b' }, list, add));
}
function render() {
  $('#dcols').dataset.view = flt.view;
  $$('#viewSeg [data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === flt.view)));
  $$('.dcol').forEach((col, i) => {
    col.replaceChildren(...layout[i].map(id => dirCard(byId[id])));
    col.classList.toggle('is-empty', !layout[i].length);
  });
  $('#flt').replaceChildren(...[['all', 'Все'], ...STATUSES].map(([k, n]) => h('button', { class: 'chip', type: 'button', 'data-s': k, 'aria-pressed': String(flt.s === k) }, k !== 'all' && sdot(k), n)));
  stats();
  $('#resetLayout').hidden = isDefault();
}
function donut(parts, total) {
  const R = 30, C = 2 * Math.PI * R, ns = 'http://www.w3.org/2000/svg', pct = Math.round(parts[0][1] / total * 100);
  let off = 0, g = '<circle cx="38" cy="38" r="30" stroke="var(--lane-2)"/>';
  parts.forEach(([col, n]) => { const len = C * n / total; g += `<circle cx="38" cy="38" r="30" stroke="${col}" stroke-dasharray="${len.toFixed(1)} ${C.toFixed(1)}" stroke-dashoffset="${(-off).toFixed(1)}"/>`; off += len; });
  const s = document.createElementNS(ns, 'svg'); s.setAttribute('viewBox', '0 0 76 76'); s.setAttribute('class', 'donut'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<g transform="rotate(-90 38 38)" fill="none" stroke-width="9">${g}</g><text x="38" y="43" text-anchor="middle" font-size="15" font-weight="500" fill="var(--ink)" font-family="Jost,sans-serif">${pct}%</text>`;
  return s;
}
function chart() {
  const ns = 'http://www.w3.org/2000/svg', W = 200, X0 = 8, X1 = 192, Y0 = 64, YT = 14, max = Math.max(...WEEKS.map(w => w[1]), 3);
  const pts = WEEKS.map((w, i) => [X0 + i * (X1 - X0) / (WEEKS.length - 1), Y0 - w[1] / max * (Y0 - YT)]);
  const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('');
  const s = document.createElementNS(ns, 'svg'); s.setAttribute('viewBox', '0 0 200 80'); s.setAttribute('class', 'lchart'); s.setAttribute('role', 'img');
  s.setAttribute('aria-label', 'Закрыто задач по неделям: ' + WEEKS.map(w => w[0] + ' — ' + w[1]).join(', '));
  s.innerHTML = `<path d="M${X0} ${Y0}H${X1}" stroke="var(--lane-2)"/><path d="${line}L${X1} ${Y0}L${X0} ${Y0}Z" fill="var(--ink-3)" opacity=".13"/><path d="${line}" fill="none" stroke="var(--ink-3)" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>`
    + pts.map((p, i) => i === pts.length - 1 ? `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="var(--solid)"/>` : `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="var(--surface)" stroke="var(--ink-3)" stroke-width="1.8"/>`).join('')
    + pts.map((p, i) => `<text x="${i === pts.length - 1 ? p[0] - 6 : p[0]}" y="77" text-anchor="middle" font-size="9" fill="var(--ink-3)" font-family="Jost,sans-serif">${WEEKS[i][0]}</text>`).join('');
  return s;
}
function stats() {
  const total = all().length, done = count('done'), late = all().filter(x => x.dc === 'late').length, week = WEEKS[WEEKS.length - 1][1];
  const legend = ['done', 'in_progress', 'paused', 'none'].map(k => h('li', {}, sdot(k), STATUSES.find(x => x[0] === k)[1], h('b', {}, String(count(k)))));
  const colors = { done: 'var(--st-done)', in_progress: 'var(--accent)', paused: 'var(--st-pause)' };
  $('#stats').classList.toggle('stats--2', !late);
  $('#stats').replaceChildren(...[
    h('section', { class: 'pc', 'aria-label': 'Задачи' }, h('h2', { class: 'pc__l' }, 'Задачи'),
      h('div', { class: 'pc__row' }, donut([[colors.done, done], [colors.in_progress, count('in_progress')], [colors.paused, count('paused')]], total), h('ul', { class: 'lg' }, legend))),
    h('section', { class: 'pc', 'aria-label': 'Закрыто по неделям' }, h('h2', { class: 'pc__l' }, 'Закрыто по неделям'),
      h('div', { class: 'pc__row' },
        h('div', { class: 'pc__sum' }, h('div', { class: 'pc__big' }, String(week), h('i', {}, 'за эту неделю')), h('span', { class: 'badge badge--free' }, 'До дедлайна: ' + LAUNCH_LEFT + ' дней')),
        chart())),
    late ? h('button', { class: 'pc pc--red', type: 'button', 'data-stub': 'Список просроченных — в макете не открывается' },
      h('span', { class: 'pc__l' }, 'Просрочено'), h('span', { class: 'pc__big' }, String(late)),
      h('span', { class: 'pc__s' }, 'Показать список'), h('span', { class: 'pc__go' }, ic('arrow'))) : null].filter(Boolean));
}

/* ---- перемещение ---- */
const live = msg => { $('#live').textContent = msg; };
function locate(id) { for (let c = 0; c < 2; c++) { const i = layout[c].indexOf(id); if (i >= 0) return [c, i]; } }
function move(id, col, idx) {
  const [c, i] = locate(id); layout[c].splice(i, 1);
  layout[col].splice(Math.max(0, Math.min(idx, layout[col].length)), 0, id);
  save(); render();
  const [nc, ni] = locate(id);
  live('«' + byId[id].name + '»: колонка ' + (nc + 1) + ', место ' + (ni + 1));
  $(`.dir[data-dir="${id}"] .dir__grip`)?.focus({ preventScroll: true });
}
const dc = $('#dcols');
dc.addEventListener('keydown', e => {
  const g = e.target.closest('.dir__grip'); if (!g) return;
  const id = g.closest('.dir').dataset.dir, [c, i] = locate(id);
  const k = e.key;
  if (k === 'ArrowUp' && i > 0) move(id, c, i - 1);
  else if (k === 'ArrowDown' && i < layout[c].length - 1) move(id, c, i + 1);
  else if (k === 'ArrowLeft' && c === 1) move(id, 0, Math.min(i, layout[0].length));
  else if (k === 'ArrowRight' && c === 0) move(id, 1, Math.min(i, layout[1].length));
  else return;
  e.preventDefault();
});

/* перетаскивание мышью: тянется всё направление, но только за ручку */
let drag = null;
const line = h('div', { class: 'dropline', 'aria-hidden': 'true' });
const tline = h('li', { class: 'dropline--t', 'aria-hidden': 'true' });
dc.addEventListener('pointerdown', e => {
  const g = e.target.closest('.dir__grip'); if (g) { g.closest('.dir').draggable = true; return; }
  const t = e.target.closest('.tr__grip'); if (t) t.closest('li.tr').draggable = true;
});
document.addEventListener('pointerup', () => $$('.dir[draggable],li.tr[draggable]').forEach(d => { if (!drag) d.removeAttribute('draggable'); }));
dc.addEventListener('dragstart', e => {
  const li = e.target.closest?.('li.tr'), d = e.target.closest?.('.dir');
  if (li && e.target === li) drag = { k: li.dataset.id.includes('.') ? 'sub' : 'task', id: li.dataset.id, el: li };
  else if (d && e.target === d) drag = { k: 'dir', id: d.dataset.dir, el: d };
  else return;
  e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', drag.id);
  requestAnimationFrame(() => drag?.el.classList.add('is-drag')); dc.classList.add('is-dragging');
});
function slot(col, y) {
  const cards = $$('.dir:not(.is-drag)', col);
  for (let i = 0; i < cards.length; i++) { const r = cards[i].getBoundingClientRect(); if (y < r.top + r.height / 2) return [cards[i], i]; }
  return [null, cards.length];
}
function tslot(list, y) {
  const items = [...list.children].filter(c => c.matches('li.tr') && !c.classList.contains('is-drag'));
  for (const li of items) { const r = li.querySelector(':scope > .tr__r').getBoundingClientRect(); if (y < r.top + r.height / 2) return li; }
  return null;
}
const dropList = e => (drag.k === 'sub'
  ? e.target.closest('.tr__sub')?.dataset.p === SUB[drag.id].p && e.target.closest('.tr__sub')
  : e.target.closest('.dir')?.querySelector(':scope > .dir__b > .dir__l'));
dc.addEventListener('dragover', e => {
  if (!drag) return;
  if (drag.k !== 'dir') {
    const list = dropList(e); if (!list) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'move';
    const before = tslot(list, e.clientY);
    before ? list.insertBefore(tline, before) : list.append(tline);
    return;
  }
  const col = e.target.closest('.dcol'); if (!col) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'move';
  const [before] = slot(col, e.clientY);
  before ? col.insertBefore(line, before) : col.append(line);
  $$('.dcol').forEach(c => c.classList.toggle('is-over', c === col));
});
dc.addEventListener('drop', e => {
  if (!drag) return;
  const cur = drag;
  if (cur.k !== 'dir') {
    const list = dropList(e); if (!list) return;
    e.preventDefault();
    const bid = tslot(list, e.clientY)?.dataset.id || null; end();
    if (cur.k === 'sub') moveItem(cur.id, true, SUB[cur.id].p, bid); else moveItem(cur.id, false, list.closest('.dir').dataset.dir, bid);
    return;
  }
  const col = e.target.closest('.dcol'); if (!col) return;
  e.preventDefault();
  const [, idx] = slot(col, e.clientY); end();
  move(cur.id, Number(col.dataset.col), idx);
});
dc.addEventListener('dragend', end);
function end() { drag = null; line.remove(); tline.remove(); dc.classList.remove('is-dragging'); $$('.dcol').forEach(c => c.classList.remove('is-over')); $$('.dir,li.tr').forEach(d => { d.classList.remove('is-drag'); d.removeAttribute('draggable'); }); }

/* порядок задач: закреплённые остаются выше, через их границу не перетащить; подзадачи двигаются только внутри своей задачи */
function moveItem(id, sub, to, beforeId) {
  const from = listOf(id, sub), target = sub ? S.k[to] : S.o[to];
  from.splice(from.indexOf(id), 1);
  let at = beforeId ? target.indexOf(beforeId) : target.length;
  if (at < 0) at = target.length;
  if (!sub) { const pc = target.filter(isPin).length; at = isPin(id) ? Math.min(at, pc) : Math.max(at, pc); }
  target.splice(at, 0, id);
  save(); render();
  const name = (sub ? SUB[id] : T[id]).n;
  live('«' + name + '»: ' + (sub ? '' : 'направление «' + byId[to].name + '», ') + 'место ' + (target.indexOf(id) + 1));
  $(`li.tr[data-id="${id}"] > .tr__r .tr__grip`)?.focus({ preventScroll: true });
}
function stepItem(id, sub, dir) {
  const arr = listOf(id, sub), i = arr.indexOf(id), vis = x => (sub ? !(flt.hideDone && SUB[x].s === 'done') : match(T[x]));
  let j = i + dir; while (arr[j] && !vis(arr[j])) j += dir;
  if (!arr[j] || (!sub && isPin(arr[j]) !== isPin(id))) return;
  arr.splice(i, 1); arr.splice(j, 0, id);
  save(); render();
  live('«' + (sub ? SUB[id] : T[id]).n + '»: место ' + (arr.indexOf(id) + 1));
  $(`li.tr[data-id="${id}"] > .tr__r .tr__grip`)?.focus({ preventScroll: true });
}
dc.addEventListener('keydown', e => {
  const li = e.target.closest('li.tr'); if (!li || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
  if (!e.altKey && !e.target.closest('.tr__grip')) return;
  e.preventDefault(); stepItem(li.dataset.id, li.dataset.id.includes('.'), e.key === 'ArrowUp' ? -1 : 1);
});
dc.addEventListener('statuschange', e => {
  const li = e.target.closest('li.tr'); if (!li) return;
  const id = li.dataset.id, sub = id.includes('.');
  (sub ? SUB : T)[id].s = e.detail;
  if (!sub) placeByStatus(id);
  save(); render();
});

/* ---- прочее ---- */
dc.addEventListener('click', e => {
  const tw = e.target.closest('.tr__tw,.tr__s');
  if (tw) {
    const li = tw.closest('li.tr'), on = !li.classList.contains('is-open'), id = li.dataset.id, b = li.querySelector('.tr__tw');
    li.classList.toggle('is-open', on); li.querySelector(':scope > .tr__sub').hidden = !on; b.setAttribute('aria-expanded', String(on));
    b.title = on ? 'Скрыть подзадачи' : 'Показать подзадачи (' + T[id].kids.length + ')';
    S.x = on ? [...S.x, id] : S.x.filter(x => x !== id); save(); return;
  }
  const tm = e.target.closest('[data-tmenu]');
  if (tm) {
    const id = tm.dataset.tmenu, pin = isPin(id);
    pop.menu(tm, [
      { icon: 'pin', label: pin ? 'Открепить' : 'Закрепить', small: pin ? null : 'Поднимется в начало списка', fn: () => { S.p = pin ? S.p.filter(x => x !== id) : [...S.p, id]; putAfterPinned(S.o[dirOf(id)], id); save(); render(); } },
      { icon: 'list', label: 'В чек-лист проекта', fn: () => toast('Добавлено в чек-лист проекта (в макете не сохраняется)') },
      { icon: 'plus', label: 'Добавить подзадачу', fn: () => toast('Подзадачи добавляются в самой задаче — вне макета') },
      '-', { icon: 'archive', label: 'В архив', danger: true, fn: () => toast('В архив (в макете не сохраняется)') }], { align: 'end' });
    return;
  }
  const tg = e.target.closest('.dir__tog');
  if (tg) { const d = tg.closest('.dir'), open = tg.getAttribute('aria-expanded') !== 'true'; tg.setAttribute('aria-expanded', String(open)); d.classList.toggle('is-closed', !open); return; }
  const m = e.target.closest('[data-dmenu]');
  if (m) {
    const id = m.dataset.dmenu, [c, i] = locate(id), name = byId[id].name;
    pop.menu(m, [
      { icon: 'plus', label: 'Новая задача', fn: () => toast('Новая задача в «' + name + '»') },
      { icon: 'edit', label: 'Переименовать', fn: () => toast('Переименование — вне макета') },
      '-', { head: 'Расположение' },
      ...(flt.view === 'cards' ? [{ icon: c === 0 ? 'chev-r' : 'chev-l', label: c === 0 ? 'В правую колонку' : 'В левую колонку', fn: () => move(id, 1 - c, layout[1 - c].length) }] : []),
      ...(i > 0 ? [{ icon: 'chev-u', label: 'Выше', fn: () => move(id, c, i - 1) }] : []),
      ...(i < layout[c].length - 1 ? [{ icon: 'chev-d', label: 'Ниже', fn: () => move(id, c, i + 1) }] : []),
      '-', { icon: 'archive', label: 'Отправить в архив', danger: true, fn: () => toast('В архив (в макете не сохраняется)') }], { align: 'end' });
  }
});
dc.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.addf input') && e.target.value.trim()) { toast('Добавлено: ' + e.target.value.trim()); e.target.value = ''; } });
$('#flt').addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (b) { flt.s = b.dataset.s; render(); } });
$('#viewSeg').addEventListener('click', e => { const b = e.target.closest('[data-view]'); if (b) { flt.view = b.dataset.view; store.set('proj-view', flt.view); render(); } });
$('#hideDone').addEventListener('click', e => { flt.hideDone = !flt.hideDone; e.currentTarget.setAttribute('aria-checked', String(flt.hideDone)); render(); });
$('#resetLayout').addEventListener('click', () => { layout = DEFAULT.map(c => [...c]); S = defaultTasks(); save(); render(); toast('Раскладка возвращена'); });
$('#addDir').addEventListener('click', () => toast('Новое направление — в макете не сохраняется'));
$('#projMenu').addEventListener('click', e => pop.menu(e.currentTarget, [
  { icon: 'copy', label: 'Скопировать как Markdown', small: 'Структура или полностью', fn: () => toast('Скопировано (в макете не копируется)') },
  { icon: 'upload', label: 'Импорт из Markdown', fn: () => toast('Вне макета') },
  '-', { icon: 'archive', label: 'Отправить в архив', danger: true, fn: () => toast('Вне макета') }]));

/* настройки проекта */
const pick = (btn, items, cur) => pop.menu(btn, items.map(n => ({ label: n, current: n === cur(), fn: () => { btn.querySelector('span').textContent = n; } })));
$('#pGroup').addEventListener('click', e => pick(e.currentTarget, ['Клиентские', 'Свои', 'Обучение', 'Другое'], () => e.currentTarget.querySelector('span').textContent));
$('#pCat').addEventListener('click', e => pick(e.currentTarget, ['Работа', 'Спорт', 'Другое', 'Без категории'], () => e.currentTarget.querySelector('span').textContent));
$('#pCal').addEventListener('click', e => { const b = e.currentTarget, on = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(on)); $('span', b).textContent = on ? 'Показывать' : 'Не показывать'; });

/* правая колонка */
const side = $('#rcol'), sb = $('#sideToggle');
function setSide(on) { side.hidden = !on; sb.setAttribute('aria-pressed', String(on)); sb.setAttribute('aria-expanded', String(on)); store.set('planner.side', on ? '1' : '0'); }
sb.addEventListener('click', () => setSide(side.hidden));
setSide(store.get('planner.side') !== '0' && !matchMedia('(max-width:760px)').matches);

const PCL = [['Согласовать бриф', true], ['Получить доступ к хостингу', false], ['Собрать логотипы клиента', false]];
$('#pcl').replaceChildren(...PCL.map(([t, on]) => ck(t, on)));
$('#pclAdd').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.value.trim()) { $('#pcl').append(ck(e.target.value.trim(), false)); e.target.value = ''; } });
const TCL = [['Вёрстка', 'Главная страница', [['Проверить заголовки', false], ['Подписи к фото', false]]], ['Запуск', 'Подключить домен', [['Купить домен', true], ['Настроить DNS', false], ['Выпустить сертификат', false]]]];
$('#tcl').replaceChildren(...TCL.map(([dir, t, items]) => rck(taskHead('in_progress', dir, t, items.filter(x => x[1]).length, items.length, 'task.html'), t, items.map(([x, on]) => ck(x, on)))));

/* быстрый переход по проектам из хлебных крошек */
$('#qnav').addEventListener('click', e => {
  const { PROJECTS } = window.UI;
  const el = h('nav', { class: 'qn', 'aria-label': 'Проекты' },
    PROJECTS.flatMap(([g, list]) => [h('p', { class: 'pop__h' }, g), ...list.map(([name, st, n, live]) => h(live ? 'a' : 'button', { class: 'pop__i', type: live ? null : 'button', href: live ? 'project.html' : null, 'aria-current': live ? 'true' : null, onclick: live ? null : () => { pop.close(false); toast('Макет проекта показан на примере «Сайт студии «Лён»»'); } },
      sdot(st), h('span', {}, name), live ? ic('check') : h('span', { class: 'qn__n' }, plural(n))))]),
    h('p', { class: 'qn__f' }, h('a', { href: 'projects.html' }, 'Все проекты', ic('arrow', 'ic--s'))));
  pop.open(e.currentTarget, el);
});

render();
})();
