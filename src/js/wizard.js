// Мастер «Определить приоритеты» на странице календаря (шаг 10.6, макет docs/design/planner/wizard.*; ТЗ, 11.5).
// Экраны: «Что из прежнего ещё актуально» → «Выпиши всё, что висит над тобой» → оценка каждой строки → зависимости → «План из хаоса»
// → «Раскладка по дням». Данные — GET /plan/sort, сохранение — POST /plan/sort одной транзакцией; черновик живёт в браузере до
// сохранения. Раскладка — после сохранения: предложение POST /plan/layout (без записи), блоки — POST /plan/layout/apply.
import { api } from './api.js';
import { toast } from './toast.js';
import { confirmDialog } from './dialog.js';
import * as W from './wizard-state.js';
import * as L from './layout-state.js';
import { DURATIONS, WEEKDAYS, addDays, dateText, isDate, minutesLabel } from './calendar-text.js';
import { placePopover } from './popover-place.js';

const KEY = 'office-cal-wiz';
const MON = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const NS = 'http://www.w3.org/2000/svg';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  kids.flat(Infinity).forEach((c) => {
    if (c === null || c === undefined || c === false) return;
    e.append(c.nodeType ? c : document.createTextNode(String(c)));
  });
  return e;
}

function ic(name, cls = '') {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('class', `icon${cls ? ` ${cls}` : ''}`);
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('focusable', 'false');
  const u = document.createElementNS(NS, 'use');
  u.setAttribute('href', `#i-${name}`);
  s.append(u);
  return s;
}

const store = {
  get() {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  },
  set(v) {
    try {
      if (v === null) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, v);
    } catch {
      // Память браузера недоступна: черновик живёт до перезагрузки страницы.
    }
  },
};

const dText = (iso) => `${Number(iso.slice(8))} ${MON[Number(iso.slice(5, 7)) - 1]}`;
const todayDate = (iso) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8)));

let S = null;
let server = null;
let dlg = null;
let dd = null;
let busy = false;
let onSaved = () => {};
// Раскладка: состояние предпросмотра (layout-state.js), статус запроса и день начала.
let lay = { L: null, status: 'idle', err: null, start: '' };

// Сохранённый разбор (S.saved) и чистое начальное состояние в браузере не хранятся.
const persist = () => {
  if (!S || S.saved) return;
  if (W.canReset(S)) store.set(JSON.stringify(S));
  else store.set(null);
  syncReset();
};
const list = () => W.items(S, server);
const ans = (it) => W.answer(S, server, it);

function syncReset() {
  const b = dlg && $('[data-wz-reset]', dlg);
  if (b) b.hidden = !W.canReset(S);
}

async function resetWizard() {
  if (busy || !W.canReset(S)) return;
  const ok = await confirmDialog({
    title: 'Сбросить разбор?',
    text: 'Введённый список, выбранные проекты и все ответы текущего разбора будут очищены.',
    ok: 'Сбросить разбор',
    danger: true,
  });
  if (!ok) return;
  store.set(null);
  S = W.fresh(server);
  lay = { L: null, status: 'idle', err: null, start: '' };
  render();
  toast('Разбор сброшен');
}

// ---------- Каркас окна ----------

function stepsInfo() {
  const n = list().length;
  const prev = S.prev.length > 0;
  const total = (prev ? 1 : 0) + 1 + n + (n > 1 ? 1 : 0) + 2;
  const base = prev ? 2 : 1;
  const at = S.step === 'prev' ? 1 : S.step === 'list' ? base : S.step === 'rate' ? base + 1 + S.i : S.step === 'deps' ? total - 2 : S.step === 'result' ? total - 1 : total;
  return { total, at: Math.min(at, total) };
}

const btn = (label, cls, fn, extra = {}) => h('button', { class: `btn ${cls}`, type: 'button', onclick: fn, ...extra }, label);
const chip = (label, on, fn, extra = {}) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(on), onclick: fn, ...extra }, label);

function wck(text, on, fn, extra = null) {
  const c = h('input', { type: 'checkbox' });
  c.checked = on;
  c.addEventListener('change', () => fn(c.checked));
  return h('label', { class: 'wck' }, c, h('i', {}, ic('check')), h('span', {}, text, extra));
}

function show({ label, title, lead = null, body = [], left = [], right = [] }) {
  closeDd();
  const { total, at } = stepsInfo();
  const reset = h('button', {
    class: 'wz__reset',
    type: 'button',
    'data-wz-reset': '',
    hidden: !W.canReset(S),
    onclick: resetWizard,
  }, 'Сбросить разбор');
  const x = h('button', { class: 'ibtn wz__x', type: 'button', 'aria-label': 'Закрыть: черновик сохранится', title: 'Закрыть: черновик сохранится', onclick: () => dlg.close() }, ic('x'));
  dlg.replaceChildren(
    h('div', { class: 'wz__top' },
      h('div', { class: 'wz__row' }, h('span', { class: 'wz__step' }, `Определить приоритеты · ${label}`), h('div', { class: 'wz__acts' }, reset, x)),
      h('span', { class: 'wz__bar', role: 'progressbar', 'aria-valuemin': 1, 'aria-valuemax': total, 'aria-valuenow': at, 'aria-label': `Шаг ${at} из ${total}` },
        h('i', { style: `width:${Math.round((at / total) * 100)}%` }))),
    h('div', { class: 'wz__b' }, h('h2', { class: 'wz__t', id: 'wz-t', tabindex: '-1' }, title), lead ? h('p', { class: 'wz__lead' }, lead) : null, ...body),
    h('div', { class: 'wz__f' }, ...left, h('span', { class: 'wz__sp' }), ...right));
  persist();
  $('.wz__b', dlg).scrollTop = 0;
  $('#wz-t', dlg).focus({ preventScroll: true });
}

function go(step, i = null) {
  S.step = step;
  if (i !== null) S.i = i;
  render();
}

// ---------- «Что из прежнего ещё актуально» ----------

function screenPrev() {
  const box = h('div', { class: 'wz__list' });
  const note = h('p', { class: 'wz__hint wz__note', 'aria-live': 'polite' });
  const toggle = btn('', 'btn--quiet', () => {
    const all = S.prev.every((p) => p.on);
    S.prev.forEach((p) => { p.on = !all; });
    draw();
  });
  function draw() {
    box.replaceChildren(...S.prev.map((p) => h('div', { class: 'wz__li' }, wck(p.title, p.on, (v) => { p.on = v; sync(); }))));
    sync();
  }
  function sync() {
    toggle.textContent = S.prev.every((p) => !p.on) ? 'Выбрать все' : 'Снять все';
    const off = S.prev.filter((p) => p.kind === 'd' && !p.on).length;
    note.textContent = off ? `Снятые дела (${off}) удалятся при сохранении вместе с блоками календаря. Снятый проект только уходит из разбора.` : '';
    persist();
  }
  draw();
  const when = server.sorted_on ? `с прошлого раза, ${dText(server.sorted_on)}` : 'с прошлого раза';
  show({
    label: 'прежнее',
    title: 'Что из прежнего ещё актуально',
    lead: `Это неразобранное ${when}. Сними отметку с того, что больше не нужно.`,
    body: [box, note],
    left: [toggle],
    right: [btn('Дальше', 'btn--ink', async () => {
      const off = S.prev.filter((p) => p.kind === 'd' && !p.on).length;
      if (off && !(await confirmDialog({ title: 'Удалить снятые дела?', text: `${off} ${W.plural(off, 'дело удалится', 'дела удалятся', 'дел удалятся')} при сохранении вместе со своими блоками календаря. Проекты и задачи не удаляются.`, ok: 'Удалить при сохранении', danger: true }))) return;
      applyPrev();
      go('list');
    })],
  });
}

function applyPrev() {
  const known = new Set((server.projects ?? []).map((p) => p.id));
  S.prev.filter((p) => p.kind === 'p').forEach((p) => {
    const id = Number(p.key.slice(2));
    if (p.on && known.has(id) && !S.projs.includes(id)) S.projs.push(id);
    if (!p.on) S.projs = S.projs.filter((x) => x !== id);
  });
  const off = new Set(S.prev.filter((p) => p.kind === 'd' && !p.on).map((p) => p.title.toLocaleLowerCase('ru')));
  const rest = S.lines.split('\n').filter((l) => !off.has(l.trim().toLocaleLowerCase('ru')));
  const have = new Set(W.lines(rest.join('\n')).map((l) => l.toLocaleLowerCase('ru')));
  const add = S.prev.filter((p) => p.kind === 'd' && p.on && !have.has(p.title.toLocaleLowerCase('ru'))).map((p) => p.title);
  S.lines = [...add, ...rest].join('\n').replace(/^\n+|\n+$/g, '');
}

// ---------- «Выпиши всё, что висит над тобой» ----------

function screenList() {
  const ta = h('textarea', { class: 'inp', id: 'wz-ta', rows: '4', placeholder: 'Например: записаться к врачу', 'aria-describedby': 'wz-cnt', 'aria-label': 'Дела без проекта, по одному в строке' });
  ta.value = S.lines;
  const cnt = h('p', { class: 'wz__count', id: 'wz-cnt', 'aria-live': 'polite' });
  const next = btn('Разобрать', 'btn--ink', () => { S.back = 'list'; go('rate', 0); });
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Проекты' });
  const projects = server.projects ?? [];
  const sync = () => {
    const d = W.lines(S.lines).length;
    const p = S.projs.length;
    const bad = d + p > W.MAX_ROWS;
    cnt.textContent = `Записано: ${d} ${W.plural(d, 'дело', 'дела', 'дел')} и ${p} ${W.plural(p, 'проект', 'проекта', 'проектов')}${bad ? `. За раз можно не больше ${W.MAX_ROWS} строк` : ''}`;
    cnt.classList.toggle('is-bad', bad);
    next.disabled = (!d && !p) || bad;
    chips.replaceChildren(...projects.map((pr) => chip(pr.title, S.projs.includes(pr.id), () => {
      S.projs = S.projs.includes(pr.id) ? S.projs.filter((x) => x !== pr.id) : [...S.projs, pr.id];
      sync();
      persist();
    })));
  };
  ta.addEventListener('input', () => { S.lines = ta.value.slice(0, W.TEXT_MAX); sync(); persist(); });
  sync();
  show({
    label: 'список',
    title: 'Выпиши всё, что висит над тобой',
    lead: 'Дела без проекта — по одному в строке. Проекты выбери из списка: их задачи станут шагами.',
    body: [
      h('div', { class: 'wz__sec' }, h('h3', {}, 'Какие у тебя дела?'), ta),
      h('div', { class: 'wz__sec' }, h('h3', {}, 'Какие проекты давят?'), projects.length ? chips : h('p', { class: 'wz__hint' }, 'Проектов для календаря нет.')),
      cnt,
    ],
    left: S.prev.length ? [btn('Назад', 'btn--quiet', () => go('prev'))] : [],
    right: [next],
  });
  setTimeout(() => ta.focus({ preventScroll: true }), 0);
}

// ---------- Срок и последствия ----------

// Сообщение «Нужно ответить» под вопросом: область role="alert" есть всегда и пуста, текст кладётся при проверке.
const errBox = () => h('p', { class: 'wz__err', role: 'alert' });
const clearErr = (el) => $('.wz__err', el.closest('.wz__sec'))?.replaceChildren();

function whenSec(a, project) {
  const date = h('input', { class: 'inp', type: 'date', id: 'wz-date' });
  date.value = a.date || '';
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Когда нужно сделать' });
  const draw = () => chips.replaceChildren(...W.WHEN.map(([k, n]) => chip(n, a.when === k, () => {
    a.when = a.when === k ? '' : k;
    if (a.when) {
      a.date = '';
      date.value = '';
      if (project) a.touched = false;
    }
    if (a.when || a.date) clearErr(chips);
    draw();
    persist();
  })));
  date.addEventListener('change', () => {
    a.date = date.value;
    if (a.date) a.when = '';
    if (project) a.touched = true;
    if (a.when || a.date) clearErr(chips);
    draw();
    persist();
  });
  draw();
  const hint = project && project.due_on ? h('p', { class: 'wz__hint' }, `Срок проекта: ${dText(project.due_on)}. Подставлена ближайшая дата из срока проекта и выбранных задач.`) : null;
  return h('div', { class: 'wz__sec', 'data-q': 'when' }, h('h3', {}, 'Когда нужно сделать?'), hint, chips,
    h('label', { class: 'wz__date field', for: 'wz-date' }, h('span', { class: 'field__label' }, 'Или точный дедлайн'), date), errBox());
}

function impactSec(a) {
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Последствия' });
  const own = h('input', { class: 'inp wz__own', placeholder: 'Что именно?', maxlength: String(W.OWN_MAX), 'aria-label': 'Свой вариант последствия' });
  own.value = a.own || '';
  const draw = () => {
    chips.replaceChildren(...W.IMPACT.map(([c, n]) => chip(n, a.im.includes(c), () => { W.toggleImpact(a, c); if (!W.missing(a).includes('im')) clearErr(chips); draw(); persist(); })));
    own.hidden = !a.im.includes('x');
  };
  own.addEventListener('input', () => { a.own = own.value; if (!W.missing(a).includes('im')) clearErr(chips); persist(); });
  draw();
  return h('div', { class: 'wz__sec', 'data-q': 'im' }, h('h3', {}, 'Что будет, если не сделать?'), h('p', { class: 'wz__hint' }, 'Можно выбрать несколько'), chips, own, errBox());
}

// ---------- Свой выпадающий список ----------

let ddSeq = 0;

function closeDd(focus = false) {
  if (!dd) return;
  const { el, btn: b } = dd;
  dd = null;
  el.remove();
  b.setAttribute('aria-expanded', 'false');
  b.removeAttribute('aria-controls');
  if (focus) b.focus();
}

function ddPick({ opts, get, set, label, listLabel, cls = '', align = 'left', empty, extra = {} }) {
  const textOf = (v) => (opts.find((o) => o[0] === v) ?? [v, v ? W.fmt(v) : (opts[0]?.[1] ?? '')])[1];
  const span = h('span', { class: 'wz__sel-t' });
  const b = h('button', {
    class: `wz__sel${cls ? ` ${cls}` : ''}`,
    type: 'button',
    'aria-haspopup': 'listbox',
    'aria-expanded': 'false',
    'aria-label': label,
    ...extra,
  }, span, ic('chev-down', 'icon--sm'));
  const sync = () => {
    const v = get();
    span.textContent = textOf(v);
    b.dataset.val = v === null || v === undefined ? '' : String(v);
    if (empty !== undefined) b.classList.toggle('is-empty', v === empty);
  };
  const openDd = () => {
    if (dd && dd.btn === b) {
      closeDd(true);
      return;
    }
    closeDd();
    const cur = get();
    const id = `wz-dd-${++ddSeq}`;
    const el = h('div', { class: 'wz__dd', id, role: 'listbox', tabindex: '-1', 'aria-label': listLabel }, opts.map(([m, l]) => {
      const sel = cur === m;
      return h('button', {
        class: 'wz__do',
        type: 'button',
        role: 'option',
        'aria-selected': String(sel),
        'data-val': m === null || m === undefined ? '' : String(m),
        onclick: () => {
          set(m);
          sync();
          closeDd(true);
        },
      }, l, sel ? ic('check', 'icon--sm') : null);
    }));
    dlg.append(el);
    dd = { el, btn: b };
    const r = b.getBoundingClientRect();
    if (align === 'right') {
      const vw = document.documentElement.clientWidth;
      el.style.maxHeight = `${Math.max(120, innerHeight - 16)}px`;
      el.style.overflowY = 'auto';
      const eh = el.offsetHeight;
      el.style.left = `${Math.max(8, Math.min(r.right - el.offsetWidth, vw - el.offsetWidth - 8))}px`;
      el.style.top = `${r.bottom + 6 + eh > innerHeight - 8 ? Math.max(8, r.top - 6 - eh) : r.bottom + 6}px`;
    } else {
      el.style.minWidth = `${Math.max(160, Math.round(r.width))}px`;
      placePopover(el, b, { gap: 6, edge: 8 });
    }
    b.setAttribute('aria-expanded', 'true');
    b.setAttribute('aria-controls', id);
    ($('[aria-selected="true"]', el) || el.firstChild).focus();
  };
  b.addEventListener('click', openDd);
  b.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      if (!dd || dd.btn !== b) openDd();
    }
  });
  sync();
  return { btn: b, sync };
}

function estPick(t) {
  return ddPick({
    opts: [[null, 'Без оценки'], ...W.EST],
    get: () => t.est || null,
    set: (m) => { t.est = m; persist(); },
    label: `Оценка: ${t.n}`,
    listLabel: 'Оценка',
    align: 'right',
  }).btn;
}

// ---------- Оценка строки ----------

function screenRate(i) {
  const all = list();
  const it = all[i];
  if (!it) {
    go('list');
    return;
  }
  const a = ans(it);
  const n = all.length;
  const last = i === n - 1;
  const toRes = S.back === 'result';
  const back = () => (toRes ? go('result') : i > 0 ? go('rate', i - 1) : go('list'));
  const nextLabel = toRes ? 'К итогу' : last ? (n > 1 ? 'К зависимостям' : 'К итогу') : 'Далее';
  const nextGo = () => (toRes ? go('result') : !last ? go('rate', i + 1) : n > 1 ? go('deps') : go('result'));
  const nextFn = () => {
    const miss = W.missing(a);
    if (!miss.length) {
      nextGo();
      return;
    }
    $$('.wz__sec[data-q]', dlg).forEach((sec) => {
      $('.wz__err', sec).replaceChildren(...(miss.includes(sec.dataset.q) ? [ic('alert', 'icon--sm'), 'Нужно ответить'] : []));
    });
    const sec = $(`.wz__sec[data-q="${miss[0]}"]`, dlg);
    const box = $('.wz__b', dlg);
    box.scrollTop += sec.getBoundingClientRect().top - box.getBoundingClientRect().top - 12;
    $('.chip', sec)?.focus({ preventScroll: true });
  };
  const body = [];
  if (it.kind === 'p') {
    const project = (server.projects ?? []).find((p) => p.id === it.id);
    const tasks = h('div', { class: 'wz__tasks' });
    const flags = h('p', { class: 'wz__hint' });
    const draw = () => {
      tasks.replaceChildren(...(a.tasks.length ? a.tasks.map((t) => h('div', { class: `wz__task${t.on ? ' is-on' : ''}`, 'data-depth': t.depth > 2 ? 'sub' : null },
        h('div', { class: 'wz__tr' }, wck(t.n, t.on, (v) => { t.on = v; draw(); persist(); }), t.on ? estPick(t) : null)))
        : [h('p', { class: 'wz__empty' }, 'Незакрытых задач нет.')]), project?.can_add ? newTask() : null);
      const k = W.important(a);
      flags.textContent = k ? `${k} ${W.plural(k, 'задача', 'задачи', 'задач')} с меткой «Важное»` : '';
      flags.hidden = !k;
    };
    const newTask = () => {
      const b = h('button', { class: 'wz__new', type: 'button' }, ic('plus'), 'Новая задача в этом проекте');
      b.addEventListener('click', () => {
        const f = h('input', { class: 'inp wz__newf', placeholder: 'Название задачи', maxlength: String(W.TITLE_MAX), 'aria-label': 'Название новой задачи' });
        let done = false;
        const add = () => {
          if (done) return;
          done = true;
          const v = f.value.replace(/\s+/g, ' ').trim();
          if (v) {
            a.tasks.push({ id: 0, n: v, depth: 2, flag: 'none', due: null, est: null, est0: null, on: true, fresh: true });
            persist();
          }
          draw();
          $('.wz__new', tasks)?.focus();
        };
        f.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            add();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            done = true;
            draw();
          }
        });
        f.addEventListener('blur', add);
        b.replaceWith(f);
        f.focus();
      });
      return b;
    };
    draw();
    body.push(h('div', { class: 'wz__sec wz__sec--main' }, h('h3', {}, 'Какие задачи берёшь?'), flags, tasks), whenSec(a, project ?? {}), impactSec(a));
  } else {
    const timeOpts = [[null, 'Выбери'], ...W.EST];
    let fromPick = null;
    let toPick = null;
    const timeField = (label, key, get, set) => {
      const pick = ddPick({
        opts: timeOpts,
        get,
        set: (v) => {
          set(v);
          clearErr(pick.btn);
          persist();
        },
        label: `Время: ${label.toLowerCase()}`,
        listLabel: `Время: ${label.toLowerCase()}`,
        cls: 'wz__sel--field',
        empty: null,
        extra: { 'data-wz-time': key },
      });
      return { pick, el: h('label', { class: 'wz__date' }, h('span', { class: 'field__label' }, label), pick.btn) };
    };
    const steps = h('textarea', { class: 'inp', rows: '3', placeholder: 'По одному шагу в строке', 'aria-label': 'Шаги' });
    steps.value = a.steps || '';
    steps.addEventListener('input', () => { a.steps = steps.value.slice(0, W.TEXT_MAX); persist(); });
    const from = timeField('От', 'from', () => a.f || null, (v) => {
      a.f = v;
      if (v && (!a.t || a.t < v)) {
        a.t = v;
        toPick.sync();
      }
    });
    fromPick = from.pick;
    const to = timeField('До', 'to', () => a.t || null, (v) => {
      a.t = v;
      if (v && a.f && v < a.f) {
        a.f = v;
        fromPick.sync();
      }
    });
    toPick = to.pick;
    body.push(whenSec(a, null), impactSec(a),
      h('div', { class: 'wz__sec' }, h('h3', {}, 'Сколько времени займёт?'), h('div', { class: 'wz__time' }, from.el, to.el)),
      h('div', { class: 'wz__sec' }, h('h3', {}, 'Шаги ', h('span', { class: 'wz__hint' }, 'необязательно')), steps));
  }
  show({ label: `оценка ${i + 1} из ${n}`, title: it.title, body, left: [btn('Назад', 'btn--quiet', back)], right: [btn(nextLabel, 'btn--ink', nextFn)] });
}

// ---------- Зависимости ----------

function reaches(from, to) {
  const seen = new Set();
  const st = [from];
  while (st.length) {
    const k = st.pop();
    if (k === to) return true;
    if (seen.has(k)) continue;
    seen.add(k);
    (S.ans[k]?.dep ?? []).forEach((x) => st.push(x));
  }
  return false;
}

function screenDeps() {
  const all = list();
  const blocks = all.map((it) => {
    const a = ans(it);
    const cs = h('div', { class: 'chips', role: 'group', 'aria-label': `Раньше, чем «${it.title}»` });
    const draw = () => cs.replaceChildren(...all.filter((o) => o.key !== it.key).map((o) => {
      const on = a.dep.includes(o.key);
      const dis = !on && reaches(o.key, it.key);
      return chip(o.title.length > 40 ? `${o.title.slice(0, 40)}…` : o.title, on, () => {
        a.dep = on ? a.dep.filter((x) => x !== o.key) : [...a.dep, o.key];
        redraw();
        persist();
      }, { disabled: dis, title: dis ? 'Это создало бы круг зависимостей' : o.title });
    }));
    draw();
    return { el: h('div', { class: 'wz__dep', role: 'group' }, h('p', {}, it.title), cs), draw };
  });
  const redraw = () => blocks.forEach((b) => b.draw());
  show({
    label: 'зависимости',
    title: 'Что от чего зависит',
    lead: 'Под каждым делом отметь то, что нужно сделать раньше него. Если зависимостей нет, просто иди дальше.',
    body: [h('div', { class: 'wz__deps' }, blocks.map((b) => b.el))],
    left: [btn('Назад', 'btn--quiet', () => { S.back = 'list'; go('rate', all.length - 1); })],
    right: [btn('К итогу', 'btn--ink', () => go('result'))],
  });
}

// ---------- «План из хаоса» ----------

function meta(it, a, time) {
  const w = W.WHEN.find(([k]) => k === a.when);
  const due = a.date ? `срок ${dText(a.date)}` : w ? (w[0] === 'n' ? 'без срока' : `срок ${w[1].toLowerCase()}`) : 'без срока';
  let t = '';
  if (time) t = it.kind === 'd' && a.f && a.t && a.f !== a.t ? `${W.fmt(a.f)}–${W.fmt(a.t)}` : `${it.kind === 'p' ? '≈ ' : ''}${W.fmt(time)}`;
  const none = it.kind === 'p' ? a.tasks.filter((x) => x.on && !x.est).length : 0;
  return [due, t, none ? `без оценки: ${none}` : ''].filter(Boolean).join(' · ');
}

function screenResult() {
  const saved = Boolean(S.saved);
  const all = list();
  const rows = W.result(S, server, todayDate(server.today));
  const idx = (it) => all.findIndex((x) => x.key === it.key);
  let num = 0;
  const phases = W.PHASES.map(([key, head, label, sub], k) => {
    const rs = rows.filter((r) => r.sector === key);
    if (!rs.length) return null;
    const tm = rs.reduce((x, r) => x + r.time, 0);
    const later = key === 'drop';
    return h('section', { class: `wz__ph${later ? ' is-later' : ''}`, 'data-k': k, 'aria-label': head },
      h('div', { class: 'wz__phh' }, h('h3', {}, head), h('span', {}, later ? sub : label + (tm ? ` · ≈ ${W.fmt(tm)}` : '')), later ? null : h('small', {}, sub)),
      h('ol', { class: 'wz__nodes' }, rs.map((r) => {
        const steps = r.it.kind === 'p' ? r.a.tasks.filter((x) => x.on).map((x) => x.n) : r.a.steps.split('\n').map((x) => x.trim()).filter(Boolean);
        const m = meta(r.it, r.a, r.time);
        return h('li', { class: 'wz__node' },
          h('span', { class: 'wz__num', 'aria-hidden': 'true' }, later ? '' : String(++num)),
          h('div', { class: 'wz__nb' }, h('div', { class: 'wz__rt' }, r.it.title), m ? h('div', { class: 'wz__rm' }, m) : null,
            steps.length ? h('details', { class: 'wz__rs' }, h('summary', {}, `${r.it.kind === 'p' ? 'Задачи' : 'Шаги'}: ${steps.length}`), h('ul', {}, steps.map((x) => h('li', {}, x)))) : null),
          saved ? null : btn('Изменить', 'btn--quiet', () => { S.back = 'result'; go('rate', idx(r.it)); }, { 'aria-label': `Изменить «${r.it.title}»` }));
      })));
  }).filter(Boolean);
  const n = all.length;
  show({
    label: 'итог',
    title: 'План из хаоса',
    body: [h('p', { class: 'wz__lead' }, saved
      ? `Приоритеты сохранены: ${n} ${W.plural(n, 'строка', 'строки', 'строк')} по порядку. Чтобы изменить ответы, открой мастер заново.`
      : `${n} ${W.plural(n, 'строка', 'строки', 'строк')} по порядку: за что браться сначала, что потом и что можно отложить. Блоки в календаре появятся, только если разложишь их по дням на следующем шаге.`), h('div', { class: 'wz__tl' }, phases)],
    left: saved ? [] : [btn('Назад', 'btn--quiet', () => { if (n > 1) go('deps'); else { S.back = 'list'; go('rate', 0); } })],
    right: saved ? [btn('К раскладке', 'btn--ink', () => go('layout'))] : [btn('Сохранить', 'btn--line', () => finish(false)), btn('Сохранить и разложить по дням', 'btn--ink', () => finish(true))],
  });
}

async function finish(spread) {
  if (busy) return;
  busy = true;
  $$('.wz__f .btn, .wz__reset', dlg).forEach((b) => { b.disabled = true; });
  let ok = false;
  try {
    await api('/plan/sort', { method: 'POST', body: W.payload(S, server, todayDate(server.today)) });
    ok = true;
  } catch (err) {
    toast(err.message, 'error');
    $$('.wz__f .btn, .wz__reset', dlg).forEach((b) => { b.disabled = false; });
  } finally {
    busy = false;
  }
  if (!ok) return;
  store.set(null);
  toast('Приоритеты сохранены');
  onSaved(false);
  if (!spread) {
    S = null;
    dlg.close();
    return;
  }
  // Результат сохранён; раскладка — отдельный шаг: пока не нажата «Разложить», блоки не создаются.
  S.saved = true;
  lay = { L: null, status: 'idle', err: null, start: server.today };
  go('layout');
}

// ---------- «Раскладка по дням» ----------

const MON_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const dayShort = (d, wd) => `${WEEKDAYS[wd]}, ${Number(d.slice(8))} ${MON_SHORT[Number(d.slice(5, 7)) - 1]}`;
const dayHead = (d) => `${WEEKDAYS[(new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7]}, ${dateText(d, server.today)}`;
const minutes = (m) => minutesLabel(m) || '0 ч';

function setBusy(on) {
  busy = on;
  $$('.wz__f .btn, .wz__x, .lay__start .btn', dlg).forEach((b) => { b.disabled = on; });
  $$('.lay__days input, .lay__days select, .lay__days button', dlg).forEach((x) => { x.disabled = on; });
  $('.lay', dlg)?.setAttribute('aria-busy', String(on));
  if (!on) syncApply();
}

function syncApply() {
  const b = $('[data-lay-apply]', dlg);
  if (b) b.disabled = busy || lay.status !== 'ready' || !L.chosen(lay.L).length;
}

async function loadLayout() {
  if (busy) return;
  lay.status = 'loading';
  lay.err = null;
  drawLayout();
  setBusy(true);
  try {
    const res = await api('/plan/layout', { method: 'POST', body: { start: lay.start } });
    lay.L = L.fromServer(res);
    lay.status = lay.L ? 'ready' : 'error';
    if (!lay.L) lay.err = { message: 'Сервер вернул непонятный ответ. Попробуй ещё раз.', status: 0 };
  } catch (err) {
    lay.status = 'error';
    lay.err = err;
  }
  setBusy(false);
  drawLayout();
}

function blockRow(b) {
  const LS = lay.L;
  const ns = L.notes(LS, b);
  const tags = [
    ...ns.map((c) => h('span', { class: `lay__tag lay__tag--${c}` }, L.noteText(c))),
    ...b.waits.map((t) => h('span', { class: 'lay__tag' }, `сначала «${t}»`)),
  ];
  const day = h('select', { class: 'sel lay__day-sel', 'aria-label': `День: ${b.title}`, 'data-f': `${b.uid}:day` },
    L.dayOptions(LS).map((o) => h('option', { value: o.date }, `${dayShort(o.date, o.weekday)}${o.weekend ? ' · выходной' : ''}`)));
  day.value = b.day;
  day.addEventListener('change', () => {
    if (!L.moveTo(LS, b.uid, day.value)) {
      day.value = b.day;
      toast('В этот день уже стоит другая часть этой задачи.', 'error');
      return;
    }
    drawLayout(`${b.uid}:day`);
  });
  const values = [...new Set([...DURATIONS, ...(b.dur ? [b.dur] : []), ...(b.dur0 ? [b.dur0] : [])])].sort((x, y) => x - y);
  const dur = h('select', { class: 'sel lay__dur', 'aria-label': `Длительность: ${b.title}`, 'data-f': `${b.uid}:dur` },
    h('option', { value: '' }, 'Без длительности'), values.map((m) => h('option', { value: String(m) }, minutesLabel(m))));
  dur.value = b.dur ? String(b.dur) : '';
  dur.addEventListener('change', () => { L.setDur(LS, b.uid, dur.value); drawLayout(`${b.uid}:dur`); });
  const arrow = (step, name, label) => h('button', { class: 'ibtn lay__arr', type: 'button', 'aria-label': `${label}: ${b.title}`, title: label, 'data-f': `${b.uid}:${name}`,
    onclick: () => { if (L.shift(LS, b.uid, step)) drawLayout(`${b.uid}:${name}`); } }, ic(step < 0 ? 'chev-left' : 'chev-right', 'icon--sm'));
  const on = h('input', { type: 'checkbox', 'data-f': `${b.uid}:on`, 'aria-label': `Ставить «${b.title}»` });
  on.checked = b.on;
  on.addEventListener('change', () => { L.setOn(LS, b.uid, on.checked); drawLayout(`${b.uid}:on`); });
  return h('li', { class: `lay__b${b.on ? '' : ' is-off'}`, 'data-uid': b.uid },
    h('div', { class: 'lay__bt' },
      b.project ? h('div', { class: 'lay__p' }, b.project) : null,
      h('div', { class: 'lay__n' }, b.title),
      b.parts > 1 || tags.length ? h('div', { class: 'lay__m' }, b.parts > 1 ? h('span', {}, `часть ${b.part} из ${b.parts}`) : null, tags) : null),
    h('div', { class: 'lay__ctl' },
      h('label', { class: 'wck lay__on' }, on, h('i', {}, ic('check')), h('span', {}, 'Ставить')),
      h('span', { class: 'lay__move' }, arrow(-1, 'prev', 'На день раньше'), day, arrow(1, 'next', 'На день позже')),
      dur));
}

function drawLayout(focus = null) {
  const box = $('.lay__days', dlg);
  const sum = $('.lay__sum', dlg);
  if (!box) return;
  const LS = lay.L;
  sum.textContent = '';
  if (lay.status === 'loading' || lay.status === 'idle') {
    box.replaceChildren(h('p', { class: 'wz__hint lay__state' }, 'Считаю раскладку…'));
    syncApply();
    return;
  }
  if (lay.status === 'error') {
    const e = lay.err ?? {};
    const text = e.status === 403 ? `Нет доступа к раскладке. ${e.message ?? ''}`.trim() : e.message || 'Не удалось посчитать раскладку.';
    box.replaceChildren(h('div', { class: 'lay__state lay__err', role: 'alert' }, h('p', {}, text), btn('Повторить', 'btn--line', loadLayout)));
    syncApply();
    return;
  }
  if (!LS.total) {
    box.replaceChildren(h('p', { class: 'lay__state lay__empty' }, 'Нечего раскладывать: выбери задачи в мастере'));
    syncApply();
    return;
  }
  const days = L.dayList(LS);
  const n = L.chosen(LS).length;
  sum.textContent = [
    `Ставить: ${n} ${W.plural(n, 'блок', 'блока', 'блоков')}`,
    `дней: ${days.length}`,
    LS.unfit.length ? `не поместилось: ${LS.unfit.length}` : '',
    LS.placed.length ? `уже в календаре: ${LS.placed.length}` : '',
  ].filter(Boolean).join(' · ');
  const parts = days.map((v) => {
    const pct = v.cap ? Math.min(100, Math.round((v.used / v.cap) * 100)) : 0;
    return h('section', { class: `lay__d${v.isOver ? ' is-over' : ''}`, 'aria-label': dayHead(v.date) },
      h('div', { class: 'lay__dh' },
        h('h3', {}, dayHead(v.date)),
        h('span', { class: 'lay__load' }, v.weekend ? 'выходной' : `${minutes(v.used)} из ${minutes(v.cap)}`),
        v.isOver ? h('span', { class: 'lay__over' }, v.weekend ? 'перегруз' : `перегруз +${minutes(v.over)}`) : null),
      v.weekend ? null : h('span', { class: 'lay__bar', 'aria-hidden': 'true' }, h('i', { style: `width:${pct}%` })),
      h('ul', { class: 'lay__list' }, v.blocks.map(blockRow)));
  });
  if (!days.length) parts.push(h('p', { class: 'lay__state lay__empty' }, 'Новых блоков нет: всё уже в календаре или не помещается.'));
  const side = (title, rows, hint) => (rows.length ? h('section', { class: 'lay__side' }, h('h3', {}, title, h('span', { class: 'lay__cnt' }, rows.length)), hint ? h('p', { class: 'wz__hint' }, hint) : null,
    h('ul', { class: 'lay__list' }, rows.map((r) => h('li', { class: 'lay__r' }, r.project ? h('div', { class: 'lay__p' }, r.project) : null, h('div', { class: 'lay__n' }, r.title), h('div', { class: 'lay__m' }, r.text))))) : null);
  parts.push(
    side('Не поместилось', LS.unfit.map((u) => ({ ...u, text: L.reasonText(u) })), 'Останется в «Не распределено» правой колонки календаря.'),
    side('Уже в календаре', LS.placed.map((p) => ({ ...p, text: p.reason === 'future' && p.day ? `стоит с ${dateText(p.day, server.today)}` : 'время по оценке уже распределено' })), 'Повторно не ставится.'),
  );
  box.replaceChildren(...parts.filter(Boolean));
  syncApply();
  if (focus) $(`[data-f="${focus}"]`, box)?.focus({ preventScroll: true });
}

function screenLayout() {
  const date = h('input', { class: 'inp', type: 'date', id: 'wz-lstart', min: server.today, max: addDays(server.today, 366) });
  date.value = lay.start;
  date.addEventListener('change', () => { if (isDate(date.value)) lay.start = date.value; });
  const skip = () => { dlg.close(); onSaved(true); };
  show({
    label: 'раскладка',
    title: 'Раскладка по дням',
    lead: 'Предложение по приоритетам, лимитам дней и сделанным оценкам. Поправь дни и длительность, сними лишнее. Пока не нажмёшь «Разложить», в календаре ничего не меняется.',
    body: [
      h('div', { class: 'lay__start' },
        h('label', { class: 'wz__date field', for: 'wz-lstart' }, h('span', { class: 'field__label' }, 'Начать с'), date),
        btn('Показать раскладку', 'btn--line', () => loadLayout())),
      h('div', { class: 'lay', 'aria-busy': 'false' }, h('p', { class: 'lay__sum wz__hint', 'aria-live': 'polite' }), h('div', { class: 'lay__days' })),
    ],
    left: [btn('Назад', 'btn--quiet', () => go('result'))],
    right: [btn('Пропустить', 'btn--line', skip), btn('Разложить', 'btn--ink', applyLayout, { 'data-lay-apply': '' })],
  });
  if (lay.status === 'idle') loadLayout();
  else drawLayout();
}

async function applyLayout() {
  if (busy || lay.status !== 'ready') return;
  const body = L.payload(lay.L);
  if (!body.blocks.length) return;
  setBusy(true);
  try {
    const r = await api('/plan/layout/apply', { method: 'POST', body });
    const n = Array.isArray(r?.created) ? r.created.length : 0;
    const k = Array.isArray(r?.skipped) ? r.skipped.length : 0;
    busy = false;
    S = null;
    lay = { L: null, status: 'idle', err: null, start: '' };
    dlg.close();
    toast(`Разложено: ${n} ${W.plural(n, 'блок', 'блока', 'блоков')}${k ? `. Уже были в календаре: ${k}` : ''}`);
    onSaved(false);
  } catch (err) {
    toast(err.message, 'error');
    setBusy(false);
  }
}

function render() {
  if (S.step === 'prev' && !S.prev.length) S.step = 'list';
  if (S.step === 'prev') screenPrev();
  else if (S.step === 'list') screenList();
  else if (S.step === 'rate') screenRate(S.i);
  else if (S.step === 'deps') {
    if (list().length > 1) screenDeps();
    else go('result');
  } else if (S.step === 'layout' && S.saved) screenLayout();
  else screenResult();
}

async function open() {
  if (dlg.open || busy) return;
  busy = true;
  try {
    server = await api('/plan/sort');
  } catch (err) {
    toast(err.message, 'error');
    return;
  } finally {
    busy = false;
  }
  const draft = W.parseDraft(store.get() ?? '');
  if (draft && draft.sig === W.signature(server)) {
    S = draft;
    const known = new Set((server.projects ?? []).map((p) => p.id));
    S.projs = S.projs.filter((id) => known.has(id));
    Object.entries(S.ans).forEach(([key, a]) => {
      if (key.startsWith('p:')) W.syncTasks(a, server.projects.find((p) => p.id === Number(key.slice(2))));
    });
    if (S.step !== 'prev' && S.step !== 'list' && !list().length) S.step = 'list';
  } else {
    S = W.fresh(server);
  }
  render();
  dlg.showModal();
}

export function initWizard(button, { saved } = {}) {
  if (!button) return;
  onSaved = saved ?? onSaved;
  dlg = h('dialog', { class: 'wz', id: 'wz', 'aria-labelledby': 'wz-t' });
  document.body.append(dlg);
  dlg.addEventListener('keydown', (e) => {
    if (!dd) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeDd(true);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      const o = $$('.wz__do', dd.el);
      if (!o.length) return;
      if (e.key === 'Home') o[0].focus();
      else if (e.key === 'End') o[o.length - 1].focus();
      else {
        const i = o.indexOf(document.activeElement);
        o[(i + (e.key === 'ArrowDown' ? 1 : -1) + o.length) % o.length].focus();
      }
    } else if (e.key === 'Tab') closeDd();
  });
  dlg.addEventListener('click', (e) => {
    if (!dd || e.target.closest('.wz__dd, .wz__sel')) return;
    const lbl = e.target.closest('label.wz__date');
    if (lbl && lbl.contains(dd.btn)) return;
    closeDd();
  }, true);
  // Пока идёт запрос раскладки, Escape окно не закрывает.
  dlg.addEventListener('cancel', (e) => { if (busy) e.preventDefault(); });
  dlg.addEventListener('close', () => {
    closeDd();
    if (S) persist();
    if (S?.saved) {
      S = null;
      lay = { L: null, status: 'idle', err: null, start: '' };
    }
    button.focus();
  });
  dlg.addEventListener('scroll', (e) => { if (dd && !dd.el.contains(e.target)) closeDd(); }, true);
  window.addEventListener('resize', () => { if (dd) closeDd(); });
  button.addEventListener('click', open);
}
