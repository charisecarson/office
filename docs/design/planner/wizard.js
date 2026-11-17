/* Мастер «Определить приоритеты» в календаре: прежнее, список дел, оценка, зависимости, итог. Данные условные, расчёт порядка упрощён, ничего не сохраняется. */
(() => {
'use strict';
const { $, $$, h, ic, store, toast, sdot } = window.UI;
const KEY = 'planner.wiz', MAXN = 15;
const TODAY = Date.UTC(2026, 10, 18);
const MON = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const EST = [[15, '15 мин'], [30, '30 мин'], [60, '1 ч'], [120, '2 ч'], [240, '4 ч'], [480, 'день']];
const WHEN = [['today', 'Сегодня', 0], ['d2', '1–2 дня', 2], ['d5', '3–5 дней', 5], ['w2', '2 недели', 14], ['none', 'Без срока', null]];
const IMPACT = ['Ничего', 'Буду нервничать', 'Потеря времени/денег', 'Не смогу двигаться дальше', 'Критично', 'Свой вариант'];
const PLIST = ['Сайт студии «Лён»', 'Фирменный стиль кофейни', 'Личный блог', 'Курс по типографике'];
const TASKS = {
  'Сайт студии «Лён»': [
    { n: 'Главная страница', s: 'in_progress', f: 1, due: '2026-11-20', cal: 'ср 18.11', est: 120, on: 1 },
    { n: 'Страница услуг', s: 'none', f: 1, cal: 'чт 19.11', est: 240, on: 1 },
    { n: 'Форма заявки', s: 'none', on: 1 },
    { n: 'Адаптив шапки', s: 'paused' }],
  'Фирменный стиль кофейни': [
    { n: 'Меню и ценники', s: 'none', f: 1, est: 240, on: 1 },
    { n: 'Вывеска', s: 'none', est: 180, on: 1 },
    { n: 'Логотип: правки', s: 'in_progress', due: '2026-11-25' }],
  'Личный блог': [{ n: 'Новая запись', s: 'none', on: 1 }, { n: 'Рубрики', s: 'none' }],
  'Курс по типографике': [{ n: 'План занятий', s: 'none', on: 1 }, { n: 'Список литературы', s: 'none' }]
};
const SNAME = { none: 'без статуса', in_progress: 'в работе', paused: 'пауза', done: 'готово' };
const clone = o => JSON.parse(JSON.stringify(o));
const fresh = () => ({
  step: 'prev', i: 0, back: 'list', applied: false,
  prev: [
    { k: 'p:Сайт студии «Лён»', t: 'Сайт студии «Лён»', kind: 'p', meta: 'Проект', on: true },
    { k: 'd:Оплатить хостинг', t: 'Оплатить хостинг', kind: 'd', meta: 'Дело', on: true },
    { k: 'd:Разобрать фотоархив', t: 'Разобрать фотоархив', kind: 'd', meta: 'Дело', on: false },
    { k: 'p:Фирменный стиль кофейни', t: 'Фирменный стиль кофейни', kind: 'p', meta: 'Проект', on: true }],
  lines: 'записаться на техосмотр\nподарок маме', projs: [], ans: {
    'p:Сайт студии «Лён»': { when: null, date: '2026-11-20', im: ['Потеря времени/денег'], own: '', tasks: clone(TASKS['Сайт студии «Лён»']), dep: [] },
    'p:Фирменный стиль кофейни': { when: 'w2', date: '', im: ['Буду нервничать'], own: '', tasks: clone(TASKS['Фирменный стиль кофейни']), dep: [] },
    'd:Оплатить хостинг': { when: null, date: '2026-11-20', im: ['Ничего'], own: '', f: 15, t: 15, steps: '', dep: [] }
  }
});
let S = fresh();
try { const d = JSON.parse(store.get(KEY) || 'null'); if (d && d.step) S = d; } catch {}
const persist = () => store.set(KEY, JSON.stringify(S));

const plural = (n, a, b, c) => n % 10 === 1 && n % 100 !== 11 ? a : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? b : c;
const fmt = m => m >= 60 ? Math.floor(m / 60) + ' ч' + (m % 60 ? ' ' + (m % 60) + ' мин' : '') : m + ' мин';
const dText = iso => { const [, m, d] = iso.split('-').map(Number); return d + ' ' + MON[m - 1]; };
const dShort = iso => { const [, m, d] = iso.split('-'); return d + '.' + m; };
const days = iso => Math.round((Date.parse(iso) - TODAY) / 864e5);

/* строки разбора: проекты из списка и дела по одному в строке */
const lines = () => [...new Set(S.lines.split('\n').map(x => x.trim()).filter(Boolean))];
const items = () => [...PLIST.filter(p => S.projs.includes(p)).map(p => ({ key: 'p:' + p, title: p, kind: 'p' })), ...lines().map(l => ({ key: 'd:' + l, title: l, kind: 'd' }))];
function ans(it) {
  if (!S.ans[it.key]) {
    S.ans[it.key] = it.kind === 'p'
      ? { when: null, date: '', im: [], own: '', tasks: clone(TASKS[it.title] || []), dep: [] }
      : { when: null, date: '', im: [], own: '', f: null, t: null, steps: '', dep: [] };
    if (it.kind === 'p') { const ds = S.ans[it.key].tasks.filter(t => t.on && t.due).map(t => t.due).sort(); if (ds.length) S.ans[it.key].date = ds[0]; }
  }
  return S.ans[it.key];
}
const taskMin = a => a.tasks.filter(t => t.on).reduce((s, t) => s + (t.est || 0), 0);
const noEst = a => a.tasks.filter(t => t.on && !t.est).length;
const timeOf = (it, a) => it.kind === 'p' ? taskMin(a) : Math.max(a.f || 0, a.t || 0);

/* ---- каркас окна ---- */
const dlg = $('#wz');
function stepsInfo() {
  const n = items().length, prev = S.prev.length > 0;
  const total = (prev ? 1 : 0) + 1 + n + (n > 1 ? 1 : 0) + 1;
  const at = S.step === 'prev' ? 1 : S.step === 'list' ? (prev ? 2 : 1) : S.step === 'rate' ? (prev ? 2 : 1) + 1 + S.i : S.step === 'deps' ? total - 1 : total;
  return { total, at };
}
function show({ label, title, lead, body = [], left = [], right = [] }) {
  const { total, at } = stepsInfo();
  const x = h('button', { class: 'ibtn wz__x', type: 'button', 'aria-label': 'Закрыть: черновик сохранится', title: 'Закрыть: черновик сохранится', onclick: () => dlg.close() }, ic('x'));
  dlg.replaceChildren(
    h('div', { class: 'wz__top' }, h('div', { class: 'wz__row' }, h('span', {}, 'Определить приоритеты · ' + label), x),
      h('span', { class: 'wz__bar', role: 'progressbar', 'aria-valuemin': 1, 'aria-valuemax': total, 'aria-valuenow': at, 'aria-label': 'Шаг ' + at + ' из ' + total }, h('i', { style: 'width:' + Math.round(at / total * 100) + '%' }))),
    h('div', { class: 'wz__b' }, h('h2', { class: 'wz__t', id: 'wz-t', tabindex: -1 }, title), lead ? h('p', { class: 'wz__lead' }, lead) : null, ...body),
    h('div', { class: 'wz__f' }, ...left, h('span', { class: 'wz__sp' }), ...right));
  persist();
  $('.wz__b', dlg).scrollTop = 0;
  $('#wz-t', dlg).focus({ preventScroll: true });
}
const btn = (label, cls, fn, extra = {}) => h('button', { class: 'btn ' + cls, type: 'button', onclick: fn, ...extra }, label);
const go = (step, i) => { S.step = step; if (i != null) S.i = i; render(); };
const chip = (label, on, fn, cls = '') => h('button', { class: 'chip ' + cls, type: 'button', 'aria-pressed': String(on), onclick: fn }, label);
const wck = (text, on, fn, meta, lead) => { const c = h('input', { type: 'checkbox', checked: on }); c.addEventListener('change', () => fn(c.checked)); return h('label', { class: 'wck' }, c, h('i', {}, ic('check')), lead || null, h('span', {}, meta ? h('b', {}, text) : text)); };

/* ---- экран «Что из прежнего ещё актуально» ---- */
function screenPrev() {
  const list = h('div', { class: 'wz__list' });
  const draw = () => list.replaceChildren(...S.prev.map((p, i) => h('div', { class: 'wz__li' }, wck(p.t, p.on, v => { p.on = v; persist(); sw(); }, true))));
  const toggle = btn('', 'btn--quiet', () => { const all = S.prev.every(p => p.on); S.prev.forEach(p => { p.on = !all; }); draw(); sw(); persist(); });
  const sw = () => { toggle.textContent = S.prev.every(p => !p.on) ? 'Выбрать все' : 'Снять все'; };
  draw(); sw();
  show({ label: 'прежнее', title: 'Что из прежнего ещё актуально', lead: 'Это неразобранное с прошлого раза, 12 ноября. Сними отметку с того, что больше не нужно.',
    body: [list], left: [toggle], right: [btn('Дальше', 'btn--ink', () => { applyPrev(); go('list'); })] });
}
function applyPrev() {
  const keep = S.prev.filter(p => p.on);
  keep.filter(p => p.kind === 'p').forEach(p => { if (!S.projs.includes(p.t)) S.projs.push(p.t); });
  S.projs = S.projs.filter(p => !S.prev.some(q => q.kind === 'p' && q.t === p && !q.on));
  const have = lines().map(x => x.toLowerCase());
  const add = keep.filter(p => p.kind === 'd' && !have.includes(p.t.toLowerCase())).map(p => p.t);
  if (add.length) S.lines = add.join('\n') + (S.lines.trim() ? '\n' + S.lines : '');
  S.applied = true;
}

/* ---- экран «Выпиши всё, что висит над тобой» ---- */
function screenList() {
  const ta = h('textarea', { class: 'inp', id: 'wz-ta', rows: 4, placeholder: 'Например: записаться к врачу', 'aria-describedby': 'wz-cnt' }); ta.value = S.lines;
  const cnt = h('p', { class: 'wz__count', id: 'wz-cnt', 'aria-live': 'polite' });
  const next = btn('Разобрать', 'btn--ink', () => { S.back = 'list'; go('rate', 0); });
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Проекты' });
  const sync = () => {
    const d = lines().length, p = S.projs.length, bad = d + p > MAXN;
    cnt.textContent = 'Записано: ' + d + ' ' + plural(d, 'дело', 'дела', 'дел') + ' и ' + p + ' ' + plural(p, 'проект', 'проекта', 'проектов') + (bad ? '. За раз можно не больше ' + MAXN + ' строк' : '');
    cnt.classList.toggle('is-bad', bad); next.disabled = !d && !p || bad;
    chips.replaceChildren(...PLIST.map(n => chip(n, S.projs.includes(n), () => { S.projs = S.projs.includes(n) ? S.projs.filter(x => x !== n) : [...S.projs, n]; sync(); persist(); })));
  };
  ta.addEventListener('input', () => { S.lines = ta.value; sync(); persist(); });
  sync();
  show({ label: 'список', title: 'Выпиши всё, что висит над тобой', lead: 'Дела без проекта — по одному в строке. Проекты выбери из списка: их задачи станут шагами.',
    body: [h('div', { class: 'wz__sec' }, h('h3', {}, 'Какие у тебя дела?'), ta), h('div', { class: 'wz__sec' }, h('h3', {}, 'Какие проекты давят?'), chips), cnt],
    left: S.prev.length ? [btn('Назад', 'btn--quiet', () => go('prev'))] : [], right: [next] });
  setTimeout(() => ta.focus({ preventScroll: true }), 0);
}

/* ---- общие блоки оценки: срок и последствия ---- */
function whenSec(a, hint) {
  const date = h('input', { class: 'inp', type: 'date', id: 'wz-date', value: a.date || '' });
  const chips = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Когда нужно сделать' });
  const draw = () => chips.replaceChildren(...WHEN.map(([k, n]) => chip(n, a.when === k, () => { a.when = a.when === k ? null : k; draw(); persist(); })));
  date.addEventListener('change', () => { a.date = date.value; if (a.date) a.when = null; draw(); persist(); });
  draw();
  return h('div', { class: 'wz__sec' }, h('h3', {}, 'Когда нужно сделать?'), hint ? h('p', { class: 'wz__hint' }, hint) : null, chips,
    h('label', { class: 'wz__date', for: 'wz-date' }, 'Или точный дедлайн', date));
}
function impactSec(a) {
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Последствия' }), own = h('input', { class: 'inp wz__own', placeholder: 'Что именно?', 'aria-label': 'Свой вариант последствия', value: a.own || '' });
  const draw = () => {
    chips.replaceChildren(...IMPACT.map(n => chip(n, a.im.includes(n), () => { a.im = a.im.includes(n) ? a.im.filter(x => x !== n) : [...a.im, n]; draw(); persist(); })));
    own.hidden = !a.im.includes('Свой вариант');
  };
  own.addEventListener('input', () => { a.own = own.value; persist(); });
  draw();
  return h('div', { class: 'wz__sec' }, h('h3', {}, 'Что будет, если не сделать?'), h('p', { class: 'wz__hint' }, 'Можно выбрать несколько'), chips, own);
}

/* ---- свой выпадающий список оценки ---- */
let dd = null;
function closeDd(focus) { if (!dd) return; const { el, btn: b } = dd; dd = null; el.remove(); b.setAttribute('aria-expanded', 'false'); if (focus) b.focus(); }
function estPick(t) {
  const opts = [[null, 'Без оценки'], ...EST];
  const label = () => (opts.find(o => o[0] === (t.est || null)) || opts[0])[1];
  const b = h('button', { class: 'wz__sel', type: 'button', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-label': 'Оценка: ' + t.n }, h('span', {}, label()), ic('chev-d', 'ic--s'));
  b.addEventListener('click', () => {
    if (dd && dd.btn === b) return closeDd(true);
    closeDd();
    const el = h('div', { class: 'wz__dd', role: 'listbox', tabindex: -1 }, opts.map(([m, l]) => h('button', { class: 'wz__do', type: 'button', role: 'option', 'aria-selected': String((t.est || null) === m), onclick: () => { t.est = m; b.firstChild.textContent = l; persist(); closeDd(true); } }, l, (t.est || null) === m ? ic('check', 'ic--s') : null)));
    dlg.append(el); dd = { el, btn: b };
    const r = b.getBoundingClientRect(), eh = el.offsetHeight;
    el.style.left = Math.max(8, r.right - el.offsetWidth) + 'px';
    el.style.top = (r.bottom + 6 + eh > innerHeight - 8 ? Math.max(8, r.top - 6 - eh) : r.bottom + 6) + 'px';
    b.setAttribute('aria-expanded', 'true');
    ($('[aria-selected=true]', el) || el.firstChild).focus();
  });
  return b;
}
dlg.addEventListener('keydown', e => {
  if (!dd) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeDd(true); }
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const o = $$('.wz__do', dd.el), i = o.indexOf(document.activeElement); o[(i + (e.key === 'ArrowDown' ? 1 : -1) + o.length) % o.length].focus(); }
  else if (e.key === 'Tab') closeDd();
});
dlg.addEventListener('click', e => { if (dd && !e.target.closest('.wz__dd, .wz__sel')) closeDd(); }, true);
dlg.addEventListener('close', () => closeDd());
dlg.addEventListener('scroll', () => closeDd(), true);

/* ---- экран оценки: проект или дело ---- */
function screenRate(i) {
  const list = items(), it = list[i]; if (!it) { go('list'); return; }
  const a = ans(it), n = list.length;
  const last = i === n - 1, toRes = S.back === 'result';
  const back = () => toRes ? go('result') : i > 0 ? go('rate', i - 1) : go('list');
  const nextLabel = toRes ? 'К итогу' : last ? (n > 1 ? 'К зависимостям' : 'К итогу') : 'Далее';
  const nextFn = () => toRes ? go('result') : !last ? go('rate', i + 1) : n > 1 ? go('deps') : go('result');
  const body = [];
  if (it.kind === 'p') {
    const tasks = h('div', { class: 'wz__tasks' });
    const draw = () => {
      tasks.replaceChildren(...a.tasks.map(t => {
        const sel = estPick(t);
        return h('div', { class: 'wz__task' + (t.on ? ' is-on' : '') }, h('div', { class: 'wz__tr' }, wck(t.n, !!t.on, v => { t.on = v; draw(); persist(); }), t.on ? sel : null));
      }), newTask());
    };
    const newTask = () => {
      const b = h('button', { class: 'wz__new', type: 'button' }, ic('plus'), 'Новая задача в этом проекте');
      b.addEventListener('click', () => {
        const f = h('input', { class: 'inp wz__newf', placeholder: 'Название задачи', maxlength: 255, 'aria-label': 'Название новой задачи' });
        const add = () => { const v = f.value.trim(); if (v) { a.tasks.push({ n: v, s: 'none', on: 1, fresh: 1 }); persist(); } draw(); };
        f.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); draw(); } });
        f.addEventListener('blur', add); b.replaceWith(f); f.focus();
      });
      return b;
    };
    draw();
    body.push(h('div', { class: 'wz__sec wz__sec--main' }, h('h3', {}, 'Какие задачи берёшь?'), tasks), whenSec(a), impactSec(a));
  } else {
    const sel = (label, val, fn, from) => {
      const s = h('select', { class: 'sel', 'aria-label': label }, h('option', { value: '' }, 'Выбери'), EST.map(([m, l]) => h('option', { value: String(m) }, l)));
      s.value = val ? String(val) : ''; s.addEventListener('change', () => { fn(s.value ? Number(s.value) : null); persist(); }); return h('label', { class: 'wz__date' }, label, s);
    };
    const steps = h('textarea', { class: 'inp', rows: 3, placeholder: 'По одному шагу в строке', 'aria-label': 'Шаги' }); steps.value = a.steps || '';
    steps.addEventListener('input', () => { a.steps = steps.value; persist(); });
    body.push(whenSec(a), impactSec(a),
      h('div', { class: 'wz__sec' }, h('h3', {}, 'Сколько времени займёт?'), h('div', { class: 'chips' }, sel('От', a.f, v => { a.f = v; if (!a.t || a.t < v) a.t = v; }), sel('До', a.t, v => { a.t = v; }))),
      h('div', { class: 'wz__sec' }, h('h3', {}, 'Шаги ', h('span', { class: 'wz__hint' }, 'необязательно')), steps));
  }
  show({ label: 'оценка ' + (i + 1) + ' из ' + n, title: it.title, body,
    left: [btn('Назад', 'btn--quiet', back)], right: [btn(nextLabel, 'btn--ink', nextFn)] });
}

/* ---- зависимости ---- */
function reaches(from, to) { // from зависит от to прямо или через цепочку
  const seen = new Set(), st = [from];
  while (st.length) { const k = st.pop(); if (k === to) return true; if (seen.has(k)) continue; seen.add(k); (S.ans[k]?.dep || []).forEach(x => st.push(x)); }
  return false;
}
function screenDeps() {
  const list = items(), boxes = [];
  const blocks = list.map(it => {
    const a = ans(it), cs = h('div', { class: 'chips', role: 'group' });
    const draw = () => cs.replaceChildren(...list.filter(o => o.key !== it.key).map(o => {
      const on = a.dep.includes(o.key), dis = !on && reaches(o.key, it.key);
      return h('button', { class: 'chip', type: 'button', 'aria-pressed': String(on), disabled: dis, title: dis ? 'Это создало бы круг зависимостей' : null, onclick: () => { a.dep = on ? a.dep.filter(x => x !== o.key) : [...a.dep, o.key]; draw(); persist(); } }, o.title.length > 40 ? o.title.slice(0, 40) + '…' : o.title);
    }));
    draw();
    return h('div', { class: 'wz__dep', role: 'group' }, h('p', {}, it.title), cs);
  });
  show({ label: 'зависимости', title: 'Что от чего зависит', lead: 'Под каждым делом отметь то, что нужно сделать раньше него. Если зависимостей нет, просто иди дальше.',
    body: [h('div', { class: 'wz__deps' }, blocks)], left: [btn('Назад', 'btn--quiet', () => { S.back = 'list'; go('rate', list.length - 1); })], right: [btn('К итогу', 'btn--ink', () => go('result'))] });
}

/* ---- итог: порядок считается упрощённо, настоящий расчёт сектора — на сайте ---- */
function calc(it) {
  const a = ans(it), t = timeOf(it, a), w = a.when ? WHEN.find(x => x[0] === a.when) : null;
  const dd = a.date ? days(a.date) : w ? w[2] : null;
  const imp = a.im.some(x => x !== 'Ничего') || !!(a.own || '').trim();
  const urgent = dd != null && dd <= 5;
  const label = urgent && imp ? 'Делать сейчас' : t && t <= 30 ? 'Быстро закрыть' : imp ? 'Запланировать' : 'Можно отложить';
  const rank = ['Делать сейчас', 'Быстро закрыть', 'Запланировать', 'Можно отложить'].indexOf(label);
  const due = a.date ? 'срок ' + dText(a.date) : w ? (w[0] === 'none' ? 'без срока' : 'срок ' + w[1].toLowerCase()) : 'без срока';
  const time = t ? (it.kind === 'p' ? '≈ ' : '') + (it.kind === 'd' && a.f && a.t && a.f !== a.t ? fmt(a.f) + '–' + fmt(a.t) : fmt(t)) : '';
  const steps = it.kind === 'p' ? a.tasks.filter(x => x.on).map(x => x.n) : (a.steps || '').split('\n').map(x => x.trim()).filter(Boolean);
  return { it, label, rank, t, dd: dd == null ? 1e9 : dd, meta: [due, time].filter(Boolean).join(' · '), steps };
}
const PHASES = [
  ['Делать сейчас', 'Сначала', 'Срочное и важное: начни с него'],
  ['Быстро закрыть', 'Затем', 'Мелочи до получаса: закрой между делом'],
  ['Запланировать', 'Потом', 'Важное, но не горит: отведи время'],
  ['Можно отложить', 'Можно отложить', 'Нет срока и последствий: смело оставь на потом или не делай']
];
function screenResult() {
  const list = items(), n = list.length, rows = list.map(calc).sort((a, b) => a.rank - b.rank || a.dd - b.dd);
  const idx = it => list.findIndex(x => x.key === it.key);
  let num = 0;
  const phases = PHASES.map(([label, head, sub], k) => {
    const rs = rows.filter(r => r.label === label); if (!rs.length) return null;
    const tm = rs.reduce((x, r) => x + r.t, 0), later = k === 3;
    return h('section', { class: 'wz__ph' + (later ? ' is-later' : ''), 'data-k': k, 'aria-label': head },
      h('div', { class: 'wz__phh' }, h('h3', {}, head), h('span', {}, later ? sub : label + (tm ? ' · ≈ ' + fmt(tm) : '')), later ? null : h('small', {}, sub)),
      h('ol', { class: 'wz__nodes' }, rs.map(r => h('li', { class: 'wz__node' },
        h('span', { class: 'wz__num', 'aria-hidden': 'true' }, later ? '' : String(++num)),
        h('div', { class: 'wz__nb' }, h('div', { class: 'wz__rt' }, r.it.title), r.meta ? h('div', { class: 'wz__rm' }, r.meta) : null,
          r.steps.length ? h('details', { class: 'wz__rs' }, h('summary', {}, (r.it.kind === 'p' ? 'Задачи: ' : 'Шаги: ') + r.steps.length), h('ul', {}, r.steps.map(x => h('li', {}, x)))) : null),
        btn('Изменить', 'btn--quiet', () => { S.back = 'result'; go('rate', idx(r.it)); })))));
  }).filter(Boolean);
  show({ label: 'итог', title: 'План из хаоса',
    body: [h('p', { class: 'wz__lead' }, n + ' ' + plural(n, 'дело', 'дела', 'дел') + ' по порядку: за что браться сначала, что потом и что можно отложить.'), h('div', { class: 'wz__tl' }, phases)],
    left: [btn('Назад', 'btn--quiet', () => { if (n > 1) go('deps'); else { S.back = 'list'; go('rate', 0); } })],
    right: [btn('Сохранить', 'btn--line', () => finish(false)), btn('Сохранить и разложить по дням', 'btn--ink', () => finish(true))] });
}
function finish(spread) {
  S = fresh(); store.set(KEY, ''); dlg.close();
  toast('Приоритеты сохранены (в макете не сохраняются)');
  if (spread) { const side = $('#side'); if (side && !side.hasAttribute('data-open')) $('#sideToggle').click(); }
}

function render() {
  if (S.step === 'prev' && !S.prev.length) S.step = 'list';
  if (S.step === 'prev') screenPrev(); else if (S.step === 'list') screenList(); else if (S.step === 'rate') screenRate(S.i);
  else if (S.step === 'deps') { if (items().length > 1) screenDeps(); else go('result'); } else screenResult();
}
$('#wizard').addEventListener('click', () => { if (!dlg.open) { render(); dlg.showModal(); } });
dlg.addEventListener('click', e => { if (e.target === dlg) { const r = dlg.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dlg.close(); } });
})();
