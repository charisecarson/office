/* Канбан проекта: четыре колонки по статусам, карточка — задача. Порядок, статус, закрепление и свёрнутые колонки запоминаются (localStorage). */
(() => {
'use strict';
const { $, $$, h, ic, store, toast, pop, STATUSES, sdot, hidIcon } = window.UI;
const { DIRS } = window.PF;
const KEY = 'planner.board.len';
const DONE_LIMIT = 5;
const NAMES = Object.fromEntries(STATUSES.map(([k, n]) => [k, n]));
const COLS = STATUSES.map(([k]) => k);

const T = {};
DIRS.forEach(d => d.tasks.forEach((t, i) => { t.id = d.id + '-' + i; t.dir = d.name; t.dirId = d.id; T[t.id] = t; }));
const ALL = DIRS.flatMap(d => d.tasks);
const baseStatus = Object.fromEntries(ALL.map(t => [t.id, t.s]));

function defaults() {
  const o = Object.fromEntries(COLS.map(c => [c, []]));
  ALL.forEach(t => o[t.s].push(t.id));
  return { o, p: [], s: {}, c: [], all: false, f: 'all' };
}
function load() {
  const base = defaults();
  try {
    const v = JSON.parse(store.get(KEY));
    if (!v || typeof v !== 'object') return base;
    const s = {};
    Object.entries(v.s || {}).forEach(([id, st]) => { if (T[id] && COLS.includes(st)) s[id] = st; });
    ALL.forEach(t => { t.s = s[t.id] || baseStatus[t.id]; });
    const seen = new Set(), o = Object.fromEntries(COLS.map(c => [c, []]));
    COLS.forEach(c => (Array.isArray(v.o?.[c]) ? v.o[c] : []).forEach(id => { if (T[id] && T[id].s === c && !seen.has(id)) { seen.add(id); o[c].push(id); } }));
    ALL.forEach(t => { if (!seen.has(t.id)) o[t.s].push(t.id); });
    return { o, p: (Array.isArray(v.p) ? v.p : []).filter(id => T[id]), s, c: (Array.isArray(v.c) ? v.c : []).filter(c => COLS.includes(c)), all: v.all === true, f: v.f === 'all' || DIRS.some(d => d.id === v.f) ? v.f : 'all' };
  } catch { return base; }
}
let S = load();
const hideDone = { on: false };
const isPin = id => S.p.includes(id);
const part = arr => [...arr.filter(isPin), ...arr.filter(id => !isPin(id))];
const isDefault = () => JSON.stringify(S) === JSON.stringify(defaults());
const save = () => { store.set(KEY, JSON.stringify(S)); $('#resetLayout').hidden = isDefault(); };
const visible = id => S.f === 'all' || T[id].dirId === S.f;
const shownIds = c => part(S.o[c]).filter(visible);
const live = msg => { $('#live').textContent = msg; };
let landed = null;

/* ---- карточка ---- */
const dueEl = t => h('span', { class: 'due' + (t.dc ? ' is-' + t.dc : ''), title: t.dc === 'late' ? 'Просрочено: ' + t.d : 'Срок: ' + t.d }, ic('clock'), t.d);
function card(t) {
  const kids = t.kids || [], kd = kids.filter(k => k.s === 'done').length, pin = isPin(t.id);
  const d = DIRS.find(x => x.id === t.dirId), hid = t.hid || d.hid;
  const meta = [
    t.d && dueEl(t),
    hid && hidIcon(),
    kids.length > 0 && h('span', { class: 'due bc__h', title: 'Подзадачи: готово ' + kd + ' из ' + kids.length }, ic('subs'), kd + '/' + kids.length),
    t.f && h('span', { class: 'flag bc__f flag--' + (t.f === 'urgent' ? 'urgent' : 'imp') }, t.f === 'urgent' ? 'Важное и срочное' : 'Важное')
  ].filter(Boolean);
  return h('li', { class: 'bc' + (landed === t.id ? ' is-landed' : ''), 'data-id': t.id, 'data-s': t.s, draggable: 'true' },
    h('div', { class: 'bc__top' },
      h('a', { class: 'bc__t', href: 'task.html', draggable: 'false' }, t.n),
      pin && h('span', { class: 'tr__pin', role: 'img', title: 'Закреплено', 'aria-label': 'Закреплено' }, ic('pin', 'ic--s')),
      h('button', { class: 'ibtn bc__more', type: 'button', 'data-cmenu': t.id, 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': 'Действия с задачей «' + t.n + '». Alt + стрелки — переместить', title: 'Действия; Alt + стрелки — переместить' }, ic('more')),
      h('button', { class: 'ibtn bc__grip', type: 'button', 'aria-label': 'Порядок «' + t.n + '»: перетащить; стрелки меняют место', title: 'Перетащить; с клавиатуры Alt + стрелки' }, ic('grip'))),
    h('p', { class: 'bc__dir' }, t.dir),
    meta.length > 0 && h('div', { class: 'bc__m' }, meta));
}
function column(c) {
  const all = shownIds(c), done = c === 'done', cut = done && !S.all && all.length > DONE_LIMIT;
  const ids = cut ? all.slice(0, DONE_LIMIT) : all, closed = S.c.includes(c);
  const tog = h('button', { class: 'bcol__tog ibtn', type: 'button', 'aria-expanded': String(!closed), 'aria-label': 'Колонка «' + NAMES[c] + '»: ' + (closed ? 'развернуть' : 'свернуть'), title: closed ? 'Развернуть' : 'Свернуть' }, ic('chev-d', 'ic--s'));
  const add = h('label', { class: 'addf' }, ic('plus'), h('input', { placeholder: 'Новая задача', 'aria-label': 'Новая задача в колонке «' + NAMES[c] + '»' }), h('kbd', {}, 'Enter'));
  return h('section', { class: 'bcol' + (closed ? ' is-closed' : ''), 'data-col': c, 'aria-labelledby': 'bh-' + c },
    h('div', { class: 'bcol__h' }, sdot(c), h('h2', { class: 'bcol__n', id: 'bh-' + c }, NAMES[c]), h('span', { class: 'bcol__c', title: 'Задач: ' + all.length }, String(all.length)), tog),
    h('div', { class: 'bcol__b' },
      h('ul', { class: 'bcol__l', 'data-list': c }, ids.map(id => card(T[id])), !all.length && h('li', { class: 'bcol__e' }, 'Нет задач')),
      (cut || (done && S.all && all.length > DONE_LIMIT)) && h('button', { class: 'bcol__all', type: 'button', 'data-all': '' }, cut ? 'Показать все (' + all.length + ')' : 'Свернуть список'),
      add));
}
function render() {
  const cols = COLS.filter(c => !(hideDone.on && c === 'done'));
  $('#board').replaceChildren(...cols.map(column));
  $('#board').style.setProperty('--n', cols.length);
  $('#flt').replaceChildren(...[['all', 'Все'], ...DIRS.map(d => [d.id, d.name])].map(([k, n]) => h('button', { class: 'chip', type: 'button', 'data-d': k, 'aria-pressed': String(S.f === k) }, n)));
  $('#resetLayout').hidden = isDefault();
  if (landed) { const l = landed; landed = null; $(`.bc[data-id="${l}"] .bc__more`)?.focus({ preventScroll: true }); }
}

/* ---- перемещение ---- */
function moveTo(id, st, beforeId) {
  COLS.forEach(c => { S.o[c] = S.o[c].filter(x => x !== id); });
  T[id].s = st; S.s[id] = st;
  const arr = part(S.o[st]), pc = arr.filter(isPin).length;
  let at = beforeId ? arr.indexOf(beforeId) : arr.length;
  if (at < 0) at = arr.length;
  at = isPin(id) ? Math.min(at, pc) : Math.max(at, pc);
  arr.splice(at, 0, id); S.o[st] = arr;
  landed = id; save(); render();
  live('«' + T[id].n + '»: колонка «' + NAMES[st] + '», место ' + (shownIds(st).indexOf(id) + 1));
}
function step(id, dir) {
  const st = T[id].s, ids = shownIds(st), i = ids.indexOf(id), j = i + dir, nb = ids[j];
  if (!nb || isPin(nb) !== isPin(id)) return;
  const arr = part(S.o[st]); arr.splice(arr.indexOf(id), 1); arr.splice(arr.indexOf(nb) + (dir > 0 ? 1 : 0), 0, id);
  S.o[st] = arr; landed = id; save(); render();
  live('«' + T[id].n + '»: место ' + (shownIds(st).indexOf(id) + 1));
}
function across(id, dir) {
  const cols = COLS.filter(c => !(hideDone.on && c === 'done')), i = cols.indexOf(T[id].s), to = cols[i + dir];
  if (!to) return;
  const at = shownIds(T[id].s).indexOf(id), ids = shownIds(to);
  moveTo(id, to, ids[at] || null);
}

const bd = $('#board');
let drag = null;
const line = h('li', { class: 'dropline--t', 'aria-hidden': 'true' });
bd.addEventListener('dragstart', e => {
  const li = e.target.closest?.('li.bc'); if (!li || e.target !== li) return;
  drag = li; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', li.dataset.id);
  requestAnimationFrame(() => drag?.classList.add('is-drag'));
});
function slot(list, y) {
  for (const li of $$('li.bc:not(.is-drag)', list)) { const r = li.getBoundingClientRect(); if (y < r.top + r.height / 2) return li; }
  return null;
}
bd.addEventListener('dragover', e => {
  if (!drag) return;
  const col = e.target.closest('.bcol'); if (!col) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'move';
  $$('.bcol').forEach(c => c.classList.toggle('is-over', c === col));
  const list = $('.bcol__l', col);
  if (col.classList.contains('is-closed')) { line.remove(); return; }
  const before = slot(list, e.clientY);
  before ? list.insertBefore(line, before) : list.append(line);
});
bd.addEventListener('drop', e => {
  if (!drag) return;
  const col = e.target.closest('.bcol'); if (!col) return;
  e.preventDefault();
  const id = drag.dataset.id, before = col.classList.contains('is-closed') ? null : slot($('.bcol__l', col), e.clientY)?.dataset.id || null;
  end(); moveTo(id, col.dataset.col, before);
});
bd.addEventListener('dragend', end);
function end() { drag = null; line.remove(); $$('.bc.is-drag').forEach(x => x.classList.remove('is-drag')); $$('.bcol').forEach(c => c.classList.remove('is-over')); }

bd.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.matches('.addf input') && e.target.value.trim()) { toast('Добавлено: ' + e.target.value.trim()); e.target.value = ''; return; }
  const li = e.target.closest?.('li.bc');
  if (!li || !e.key.startsWith('Arrow') || (!e.altKey && !e.target.closest('.bc__grip'))) return;
  e.preventDefault();
  const id = li.dataset.id;
  if (e.key === 'ArrowUp') step(id, -1); else if (e.key === 'ArrowDown') step(id, 1);
  else if (e.key === 'ArrowLeft') across(id, -1); else if (e.key === 'ArrowRight') across(id, 1);
});

/* ---- действия ---- */
bd.addEventListener('click', e => {
  const tg = e.target.closest('.bcol__tog');
  if (tg) { const c = tg.closest('.bcol').dataset.col; S.c = S.c.includes(c) ? S.c.filter(x => x !== c) : [...S.c, c]; save(); render(); $(`.bcol[data-col="${c}"] .bcol__tog`)?.focus({ preventScroll: true }); return; }
  if (e.target.closest('[data-all]')) { S.all = !S.all; save(); render(); return; }
  const m = e.target.closest('[data-cmenu]');
  if (m) {
    const id = m.dataset.cmenu, pin = isPin(id);
    pop.menu(m, [
      { head: 'Перенести в' },
      ...STATUSES.map(([k, n]) => ({ label: n, lead: h('span', { class: 'st', 'data-s': k }, sdot(k)), current: T[id].s === k, fn: () => { if (T[id].s !== k) moveTo(id, k, null); } })),
      '-',
      { icon: 'pin', label: pin ? 'Открепить' : 'Закрепить', small: pin ? null : 'Поднимется в начало колонки', fn: () => { S.p = pin ? S.p.filter(x => x !== id) : [...S.p, id]; S.o[T[id].s] = part(S.o[T[id].s]); landed = id; save(); render(); } },
      { icon: 'list', label: 'В чек-лист проекта', fn: () => toast('Добавлено в чек-лист проекта (в макете не сохраняется)') },
      { icon: 'plus', label: 'Добавить подзадачу', fn: () => toast('Подзадачи добавляются в самой задаче — вне макета') },
      '-', { icon: 'archive', label: 'В архив', danger: true, fn: () => toast('В архив (в макете не сохраняется)') }], { align: 'end' });
  }
});
$('#flt').addEventListener('click', e => { const b = e.target.closest('[data-d]'); if (b) { S.f = b.dataset.d; save(); render(); } });
$('#hideDone').addEventListener('click', e => { hideDone.on = !hideDone.on; e.currentTarget.setAttribute('aria-checked', String(hideDone.on)); render(); });
$('#resetLayout').addEventListener('click', () => { ALL.forEach(t => { t.s = baseStatus[t.id]; }); S = defaults(); save(); render(); toast('Раскладка возвращена'); });

render();
window.PF.initFrame();
})();
