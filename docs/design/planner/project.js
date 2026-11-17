/* Проект: направления в две колонки. Перетаскивание между колонками и порядок запоминаются (localStorage, на каждый проект). */
(() => {
'use strict';
const { $, $$, h, ic, store, toast, pop, STATUSES, stBtn } = window.UI;
const PROJECT = 'len';
const KEY = 'planner.layout.' + PROJECT;

/* d: срок, late/soon — просрочено / скоро; subs: [готово, всего] */
const DIRS = [
  { id: 'd-markup', name: 'Вёрстка', tasks: [
    { n: 'Главная страница', s: 'in_progress', subs: [2, 5], d: '21 нояб.' },
    { n: 'Шапка и меню', s: 'done' },
    { n: 'Блок «Работы»: сетка и подписи', s: 'in_progress', f: 'urgent', d: 'сегодня', dc: 'soon' },
    { n: 'Адаптив для телефона', s: 'none', f: 'imp', subs: [0, 3] },
    { n: 'Страница контактов', s: 'in_progress', subs: [1, 3], d: '24 нояб.' },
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
    { n: 'Иконки и фавикон', s: 'none' } ] },
  { id: 'd-launch', name: 'Запуск', tasks: [
    { n: 'Подключить домен', s: 'in_progress', subs: [1, 3], d: '28 нояб.' },
    { n: 'Проверка на телефонах и в разных браузерах', s: 'none' },
    { n: 'Перенос на боевой хостинг', s: 'none', d: '30 нояб.' } ] },
  { id: 'd-stat', name: 'Аналитика', tasks: [
    { n: 'Подключить счётчик посещений', s: 'none' },
    { n: 'Цели: заявка и звонок', s: 'none' } ] },
  { id: 'd-fix', name: 'Правки клиента', tasks: [
    { n: 'Увеличить заголовок', s: 'done' },
    { n: 'Заменить фото в первом блоке', s: 'in_progress', d: '20 нояб.' },
    { n: 'Кнопку заявки сделать заметнее', s: 'none', f: 'imp' },
    { n: 'Исправить опечатки на странице «О студии»', s: 'none' } ] }
];
const DEFAULT = [['d-markup', 'd-launch', 'd-stat'], ['d-content', 'd-design', 'd-fix']];
DIRS.forEach(d => d.tasks.forEach((t, i) => { t.id = d.id + '-' + i; }));
const byId = Object.fromEntries(DIRS.map(d => [d.id, d]));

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
const isDefault = () => JSON.stringify(layout) === JSON.stringify(DEFAULT);
function save() { store.set(KEY, JSON.stringify(layout)); $('#resetLayout').hidden = isDefault(); }

/* ---- фильтр ---- */
const flt = { s: 'all', hideDone: false };
const match = t => (flt.s === 'all' || t.s === flt.s) && !(flt.hideDone && t.s === 'done');
const all = () => DIRS.flatMap(d => d.tasks);
const count = s => all().filter(t => s === 'all' || t.s === s).length;

/* ---- отрисовка ---- */
function row(t) {
  return h('li', { class: 'tr', 'data-id': t.id, 'data-s': t.s },
    stBtn(t.s),
    h('a', { class: 'tr__t', href: 'task.html' }, t.n),
    h('span', { class: 'tr__m' },
      t.subs && h('span', { class: 'due', title: 'Подзадачи: готово ' + t.subs[0] + ' из ' + t.subs[1] }, ic('subs'), t.subs[0] + '/' + t.subs[1]),
      t.f && h('span', { class: 'flag flag--' + (t.f === 'urgent' ? 'urgent' : 'imp') }, ic('flag'), t.f === 'urgent' ? 'Важное и срочное' : 'Важное'),
      t.d && h('span', { class: 'due' + (t.dc ? ' is-' + t.dc : '') }, ic('clock'), t.d)));
}
function dirCard(d) {
  const done = d.tasks.filter(t => t.s === 'done').length, pct = Math.round(done / d.tasks.length * 100);
  const shown = d.tasks.filter(match);
  const grip = h('button', { class: 'dir__grip', type: 'button', 'aria-label': 'Переместить направление «' + d.name + '»: стрелки меняют место', title: 'Перетащить; стрелки — переместить' }, ic('grip'));
  const head = h('div', { class: 'dir__h' },
    grip,
    h('button', { class: 'dir__tog', type: 'button', 'aria-expanded': 'true', 'aria-label': 'Свернуть или развернуть «' + d.name + '»' }, ic('chev-d', 'ic--s'), h('span', { class: 'dir__n' }, d.name)),
    h('span', { class: 'dir__p', title: 'Готово ' + done + ' из ' + d.tasks.length }, h('span', { class: 'bar bar--ok' }, h('i', { style: 'width:' + pct + '%' })), h('b', {}, done + '/' + d.tasks.length)),
    h('button', { class: 'ibtn', type: 'button', 'data-dmenu': d.id, 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': 'Действия с направлением «' + d.name + '»', title: 'Действия' }, ic('more')));
  const list = h('ul', { class: 'dir__l' }, shown.map(row), !shown.length && h('li', { class: 'dir__e' }, 'Нет задач по фильтру'));
  const add = h('label', { class: 'addrow' }, ic('plus'), h('input', { placeholder: 'Новая задача', 'aria-label': 'Новая задача в «' + d.name + '»' }));
  return h('section', { class: 'dir', 'data-dir': d.id, 'aria-label': d.name }, head, h('div', { class: 'dir__b' }, list, add));
}
function render() {
  $$('.dcol').forEach((col, i) => {
    col.replaceChildren(...layout[i].map(id => dirCard(byId[id])));
    col.classList.toggle('is-empty', !layout[i].length);
  });
  $('#flt').replaceChildren(...[['all', 'Все'], ...STATUSES.filter(x => x[0] !== 'x')].map(([k, n]) => h('button', { class: 'chip', type: 'button', 'data-s': k, 'aria-pressed': String(flt.s === k) }, n, h('span', { class: 'chip__n' }, count(k)))));
  kpis();
  $('#resetLayout').hidden = isDefault();
}
function ring(done, total) {
  const R = 26, C = 2 * Math.PI * R, ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg'); s.setAttribute('viewBox', '0 0 64 64'); s.setAttribute('class', 'ring'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<circle cx="32" cy="32" r="${R}" fill="none" stroke="var(--track)" stroke-width="7"/><circle cx="32" cy="32" r="${R}" fill="none" stroke="var(--green)" stroke-width="7" stroke-linecap="round" stroke-dasharray="${(C * done / total).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 32 32)"/>`;
  return s;
}
function kpis() {
  const t = all(), done = count('done'), late = t.filter(x => x.dc === 'late').length, urgent = t.filter(x => x.f === 'urgent' && x.s !== 'done').length;
  $('#kpis').replaceChildren(
    h('div', { class: 'kpi kpi--ring' }, ring(done, t.length), h('div', {}, h('p', { class: 'kpi__l' }, 'Готово'), h('p', { class: 'kpi__v' }, done, h('small', {}, ' из ' + t.length)), h('p', { class: 'kpi__s' }, Math.round(done / t.length * 100) + '% проекта'))),
    h('div', { class: 'kpi' }, h('p', { class: 'kpi__l' }, 'В работе'), h('p', { class: 'kpi__v' }, count('in_progress')), h('p', { class: 'kpi__s' }, 'на паузе: ' + count('paused'))),
    h('div', { class: 'kpi' + (urgent ? ' kpi--red' : '') }, h('p', { class: 'kpi__l' }, 'Важное и срочное'), h('p', { class: 'kpi__v' }, urgent), h('p', { class: 'kpi__s' }, late ? 'просрочено: ' + late : 'просрочек нет')),
    h('div', { class: 'kpi' }, h('p', { class: 'kpi__l' }, 'Запуск'), h('p', { class: 'kpi__v' }, '30 нояб.'), h('p', { class: 'kpi__s' }, 'через 12 дней')));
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
dc.addEventListener('pointerdown', e => {
  const g = e.target.closest('.dir__grip'); if (g) g.closest('.dir').draggable = true;
});
document.addEventListener('pointerup', () => $$('.dir[draggable]').forEach(d => { if (!drag) d.removeAttribute('draggable'); }));
dc.addEventListener('dragstart', e => {
  const d = e.target.closest('.dir'); if (!d) return;
  drag = d.dataset.dir; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', drag);
  requestAnimationFrame(() => d.classList.add('is-drag')); dc.classList.add('is-dragging');
});
function slot(col, y) {
  const cards = $$('.dir:not(.is-drag)', col);
  for (let i = 0; i < cards.length; i++) { const r = cards[i].getBoundingClientRect(); if (y < r.top + r.height / 2) return [cards[i], i]; }
  return [null, cards.length];
}
dc.addEventListener('dragover', e => {
  const col = e.target.closest('.dcol'); if (!drag || !col) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'move';
  const [before] = slot(col, e.clientY);
  before ? col.insertBefore(line, before) : col.append(line);
  $$('.dcol').forEach(c => c.classList.toggle('is-over', c === col));
});
dc.addEventListener('drop', e => {
  const col = e.target.closest('.dcol'); if (!drag || !col) return;
  e.preventDefault();
  const [, idx] = slot(col, e.clientY), id = drag; end();
  move(id, Number(col.dataset.col), idx);
});
dc.addEventListener('dragend', end);
function end() { drag = null; line.remove(); dc.classList.remove('is-dragging'); $$('.dcol').forEach(c => c.classList.remove('is-over')); $$('.dir').forEach(d => { d.classList.remove('is-drag'); d.removeAttribute('draggable'); }); }

/* ---- прочее ---- */
dc.addEventListener('click', e => {
  const tg = e.target.closest('.dir__tog');
  if (tg) { const d = tg.closest('.dir'), open = tg.getAttribute('aria-expanded') !== 'true'; tg.setAttribute('aria-expanded', String(open)); d.classList.toggle('is-closed', !open); return; }
  const m = e.target.closest('[data-dmenu]');
  if (m) {
    const id = m.dataset.dmenu, [c, i] = locate(id), name = byId[id].name;
    pop.menu(m, [
      { icon: 'plus', label: 'Новая задача', fn: () => toast('Новая задача в «' + name + '»') },
      { icon: 'edit', label: 'Переименовать', fn: () => toast('Переименование — вне макета') },
      '-', { head: 'Расположение' },
      { icon: c === 0 ? 'chev-r' : 'chev-l', label: c === 0 ? 'В правую колонку' : 'В левую колонку', fn: () => move(id, 1 - c, layout[1 - c].length) },
      ...(i > 0 ? [{ icon: 'chev-u', label: 'Выше', fn: () => move(id, c, i - 1) }] : []),
      ...(i < layout[c].length - 1 ? [{ icon: 'chev-d', label: 'Ниже', fn: () => move(id, c, i + 1) }] : []),
      '-', { icon: 'archive', label: 'Отправить в архив', danger: true, fn: () => toast('В архив (в макете не сохраняется)') }], { align: 'end' });
  }
});
dc.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.addrow input') && e.target.value.trim()) { toast('Добавлено: ' + e.target.value.trim()); e.target.value = ''; } });
$('#flt').addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (b) { flt.s = b.dataset.s; render(); } });
$('#hideDone').addEventListener('click', e => { flt.hideDone = !flt.hideDone; e.currentTarget.setAttribute('aria-pressed', String(flt.hideDone)); render(); });
$('#resetLayout').addEventListener('click', () => { layout = DEFAULT.map(c => [...c]); save(); render(); toast('Раскладка возвращена'); });
$('#addDir').addEventListener('click', () => toast('Новое направление — в макете не сохраняется'));
$('#addTask').addEventListener('click', () => toast('Новая задача — вне макета'));
$('#projMenu').addEventListener('click', e => pop.menu(e.currentTarget, [
  { icon: 'copy', label: 'Скопировать как Markdown', small: 'Структура или полностью', fn: () => toast('Скопировано (в макете не копируется)') },
  { icon: 'upload', label: 'Импорт из Markdown', fn: () => toast('Вне макета') },
  { icon: 'edit', label: 'Переименовать', fn: () => toast('Вне макета') },
  '-', { icon: 'archive', label: 'Отправить в архив', danger: true, fn: () => toast('Вне макета') }], { align: 'end' }));
const side = $('#rcol'), sb = $('#sideToggle');
function setSide(on) { side.hidden = !on; sb.setAttribute('aria-pressed', String(on)); store.set('planner.side', on ? '1' : '0'); }
sb.addEventListener('click', () => setSide(side.hidden));
setSide(store.get('planner.side') !== '0');

/* быстрый переход по проектам из хлебных крошек */
$('#qnav').addEventListener('click', e => {
  const { PROJECTS } = window.UI, total = PROJECTS.reduce((a, g) => a + g[1].length, 0);
  const el = h('div', { class: 'qn', role: 'navigation', 'aria-label': 'Проекты' },
    h('p', { class: 'qn__h' }, 'Проекты', h('span', {}, total + ' шт.')),
    PROJECTS.flatMap(([g, list]) => [h('p', { class: 'qn__g' }, g), ...list.map(([name, c, n, curP]) => h(curP ? 'a' : 'button', { class: 'qn__i qn__i--p', type: curP ? null : 'button', href: curP ? 'project.html' : null, 'aria-current': curP ? 'true' : null, onclick: curP ? null : () => { pop.close(false); toast('Макет проекта показан на примере «Сайт студии «Лён»»'); } },
      h('span', { class: 'pjc', style: 'background:var(--pj-' + c + ')', 'aria-hidden': 'true' }), h('span', { class: 'qn__t' }, name), h('span', { class: 'qn__n' }, n + ' ' + (n % 10 === 1 && n % 100 !== 11 ? 'задача' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'задачи' : 'задач'))))]),
    h('p', { class: 'qn__f' }, h('a', { href: 'projects.html' }, 'Все проекты ', ic('arrow', 'ic--s'))));
  pop.open(e.currentTarget, el);
});

render();
})();
