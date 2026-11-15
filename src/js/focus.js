import { api } from './api.js';
import { toast } from './toast.js';
import { customDialog, button as dialogButton } from './dialog.js';
import { FOCUS_MIN, FOCUS_MAX, FOCUS_STEP, GOAL_MAX, validMinutes, parseFocus, clock, progress, stage, thoughtBody } from './focus-state.js';

const KEY = 'office-focus';
const origin = location.origin;
const baseTitle = document.title;

const wide = matchMedia('(min-width: 1181px)');
let state = null;
let ui = null;
let timer = 0;

function load() {
  try {
    return parseFocus(localStorage.getItem(KEY), origin);
  } catch {
    return state;
  }
}

function save(next) {
  state = next;
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
  } catch {
    /* память браузера недоступна: сессия живёт только на этой странице */
  }
}

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

const button = (label, cls, type = 'button') => {
  const b = el('button', `btn ${cls}`, label);
  b.type = type;
  return b;
};

function plant() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 32 40');
  svg.setAttribute('class', 'focus__plant');
  svg.setAttribute('aria-hidden', 'true');
  const add = (tag, attrs) => {
    const n = document.createElementNS(ns, tag);
    Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v));
    svg.append(n);
    return n;
  };
  add('path', { d: 'M8 37h16', class: 'focus__ground' });
  add('path', { d: 'M16 37V13', class: 'focus__stem', pathLength: '100' });
  add('ellipse', { cx: '10.5', cy: '27', rx: '5', ry: '2.6', transform: 'rotate(-28 10.5 27)', class: 'focus__leaf focus__leaf--1' });
  add('ellipse', { cx: '21.5', cy: '21', rx: '5', ry: '2.6', transform: 'rotate(28 21.5 21)', class: 'focus__leaf focus__leaf--2' });
  add('ellipse', { cx: '10.5', cy: '16', rx: '4.4', ry: '2.3', transform: 'rotate(-28 10.5 16)', class: 'focus__leaf focus__leaf--3' });
  add('circle', { cx: '16', cy: '10', r: '4', class: 'focus__bloom' });
  return svg;
}

function build() {
  const root = el('aside', 'focus');
  root.hidden = true;
  root.setAttribute('aria-label', 'Фокус-сессия');

  const head = el('div', 'focus__head');
  const time = el('div', 'focus__time', '00:00');
  const task = el('a', 'focus__task');
  const text = el('div', 'focus__text');
  text.append(time, task);
  const stop = el('button', 'icon-btn focus__stop');
  stop.type = 'button';
  stop.setAttribute('aria-label', 'Остановить сессию');
  stop.title = 'Остановить сессию';
  const ns = 'http://www.w3.org/2000/svg';
  const icon = document.createElementNS(ns, 'svg');
  icon.setAttribute('class', 'icon icon--sm');
  icon.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '#i-x');
  icon.append(use);
  stop.append(icon);
  head.append(plant(), text, stop);

  const run = el('div', 'focus__run');
  const miss = button('', 'btn--soft');
  const thought = button('Мысль мешает', 'btn--soft');
  run.append(miss, thought);

  const form = el('form', 'focus__thought');
  form.hidden = true;
  const area = el('textarea', 'input focus__area');
  area.rows = 3;
  area.maxLength = 2000;
  area.placeholder = 'Что мешает? Запишу постом в задаче';
  area.setAttribute('aria-label', 'Мысль, которая мешает');
  const send = button('Отложить', 'btn--primary', 'submit');
  const cancel = button('Отмена', 'btn--ghost');
  const row = el('div', 'focus__row');
  row.append(send, cancel);
  form.append(area, row);

  const done = el('div', 'focus__done');
  done.hidden = true;
  const msg = el('p', 'focus__msg', 'Время вышло. Передохни: посмотри вдаль, сделай три длинных выдоха или выпей воды.');
  msg.setAttribute('role', 'status');
  const more = el('div', 'focus__row');
  const select = el('select', 'input focus__select');
  select.setAttribute('aria-label', 'Сколько минут ещё');
  for (let m = FOCUS_MIN; m <= FOCUS_MAX; m += FOCUS_STEP) select.append(new Option(`${m} мин`, String(m)));
  const again = button('Продолжить ещё', 'btn--primary');
  const finish = button('Закончить', 'btn--soft');
  more.append(again, select, finish);
  done.append(msg, more);

  root.append(head, run, form, done);
  document.body.append(root);

  const parts = { root, time, task, run, miss, form, area, done, select };

  miss.addEventListener('click', () => {
    if (!state) return;
    save({ ...state, miss: state.miss + 1 });
    render();
  });
  thought.addEventListener('click', () => {
    form.hidden = !form.hidden;
    if (!form.hidden) area.focus();
  });
  cancel.addEventListener('click', () => {
    form.hidden = true;
  });
  area.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = thoughtBody(area.value);
    if (!body.md || !state) return;
    const { task: id, url } = state;
    send.disabled = true;
    try {
      await api('/notes', { method: 'POST', body: { node_id: id, title: 'Мысль', content_html: body.html, content_md: body.md } });
      area.value = '';
      form.hidden = true;
      const here = document.querySelector('main[data-task]')?.dataset.task === String(id);
      toast('Мысль отложена: добавлена постом в задачу', 'info', here ? { label: 'Обновить', run: () => location.reload() } : { label: 'Открыть', run: () => { location.href = url; } });
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      send.disabled = false;
    }
  });
  stop.addEventListener('click', () => end());
  finish.addEventListener('click', () => end());
  again.addEventListener('click', () => {
    const minutes = Number(select.value);
    if (!state || !validMinutes(minutes)) return;
    const now = Date.now();
    save({ ...state, start: now, end: now + minutes * 60000 });
    render();
  });
  return parts;
}

// В правой колонке сверху, если она на экране; иначе (канбан, узкий экран, страницы без колонки) плавающее окошко.
function place() {
  if (!ui) return;
  const scroll = document.querySelector('.side:not(.side--toggle) .side__scroll');
  if (scroll && wide.matches) {
    if (scroll.firstElementChild !== ui.root) scroll.prepend(ui.root);
  } else if (ui.root.parentElement !== document.body) {
    document.body.append(ui.root);
  }
  ui.root.classList.toggle('focus--side', ui.root.parentElement !== document.body);
}

function end() {
  save(null);
  render();
}

function render() {
  if (!state) {
    if (ui) ui.root.hidden = true;
    document.title = baseTitle;
    clearInterval(timer);
    timer = 0;
    return;
  }
  ui ??= build();
  place();
  const now = Date.now();
  const left = state.end - now;
  const over = left <= 0;
  const p = progress(state, now);

  ui.root.hidden = false;
  ui.root.dataset.stage = String(stage(p));
  ui.root.dataset.over = String(over);
  ui.root.style.setProperty('--p', String(p));
  ui.time.textContent = over ? '00:00' : clock(left);
  const free = state.task === null;
  ui.task.textContent = state.title || (free ? 'Фокус без задачи' : '');
  if (free) ui.task.removeAttribute('href');
  else ui.task.href = state.url;
  ui.miss.textContent = state.miss ? `Внимание ушло · ${state.miss}` : 'Внимание ушло';
  ui.run.hidden = over || free;
  ui.done.hidden = !over;
  if (over || free) ui.form.hidden = true;
  document.title = over ? (Math.floor(now / 1000) % 2 ? '⏰ Время вышло' : baseTitle) : `${clock(left)} · ${baseTitle}`;

  if (!timer) timer = setInterval(render, 1000);
}

function start(minutes) {
  const main = document.querySelector('main[data-task]');
  if (!main || !validMinutes(minutes)) return;
  if (state) {
    toast('Фокус-сессия уже идёт. Закончи её в окошке сессии.');
    return;
  }
  const title = (main.querySelector('[data-edit-title]')?.textContent ?? '').trim() || 'Задача';
  const now = Date.now();
  save({ task: Number(main.dataset.task), title, url: location.pathname, start: now, end: now + minutes * 60000, miss: 0 });
  render();
}

function startFree() {
  if (state) {
    toast('Фокус-сессия уже идёт. Закончи её в окошке сессии.');
    return;
  }
  const { dialog, form, body, foot } = customDialog('Фокус-сессия');
  const goalField = el('label', 'field');
  goalField.append(el('span', 'field__label', 'Цель (необязательно)'));
  const goal = el('input', 'input');
  goal.type = 'text';
  goal.maxLength = GOAL_MAX;
  goal.autocomplete = 'off';
  goal.placeholder = 'Например: составить план недели';
  goalField.append(goal);
  const lenField = el('label', 'field');
  lenField.append(el('span', 'field__label', 'Сколько минут'));
  const len = el('select', 'input');
  for (let m = FOCUS_MIN; m <= FOCUS_MAX; m += FOCUS_STEP) len.append(new Option(`${m} минут`, String(m)));
  len.value = '25';
  lenField.append(len);
  body.append(goalField, lenField);
  const cancel = dialogButton('Отменить');
  const go = dialogButton('Начать', 'primary', 'submit');
  foot.append(cancel, go);
  cancel.addEventListener('click', () => dialog.close());
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const minutes = Number(len.value);
    if (!validMinutes(minutes) || state) return;
    const now = Date.now();
    save({ task: null, title: goal.value.trim().slice(0, GOAL_MAX), url: null, start: now, end: now + minutes * 60000, miss: 0 });
    dialog.close();
    render();
  });
  dialog.showModal();
  goal.focus();
}

export function initFocus() {
  state = load();
  document.addEventListener('click', (e) => {
    const free = e.target.closest('[data-focus-free]');
    if (free) {
      document.getElementById('nav-panel')?.removeAttribute('data-open');
      document.querySelectorAll('[data-nav-toggle]').forEach((t) => t.setAttribute('aria-expanded', 'false'));
      startFree();
      return;
    }
    const item = e.target.closest('[data-focus-start]');
    if (!item) return;
    item.closest('details')?.removeAttribute('open');
    start(Number(item.dataset.focusStart));
  });
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    state = load();
    render();
  });
  document.addEventListener('visibilitychange', render);
  wide.addEventListener('change', place);
  render();
}
