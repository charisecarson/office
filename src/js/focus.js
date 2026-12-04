import { api, FOCUS_EVENT } from './api.js';
import { toast } from './toast.js';
import { customDialog, button as dialogButton } from './dialog.js';
import { enhanceSelect } from './selectpop.js';
import { baseTitle, setFocusTitle } from './title.js';
import { FOCUS_MIN, FOCUS_MAX, FOCUS_STEP, GOAL_MAX, validMinutes, parseFocus, parseLog, logEntry, clock, progress, stage, thoughtBody, parsePlace } from './focus-state.js';
import { minutesLabel } from './calendar-text.js';
import { attachDrag, paintPlace } from './focus-drag.js';

const KEY = 'office-focus';
const LOG = 'office-focus-log';
const UI_KEY = 'office-focus-ui';
const origin = location.origin;

// Перетаскивание только на планшете и компьютере; на телефоне карточка закреплена внизу экрана.
const wide = matchMedia('(min-width: 761px)');
let state = null;
let place = { x: null, y: null, min: false };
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

function loadPlace() {
  try {
    return parsePlace(localStorage.getItem(UI_KEY)) ?? { x: null, y: null, min: false };
  } catch {
    return place;
  }
}

function savePlace(next) {
  place = next;
  try {
    localStorage.setItem(UI_KEY, JSON.stringify(next));
  } catch {
    /* память браузера недоступна: положение живёт только на этой странице */
  }
}

// Запись сессии на сервер (шаг 9.4; ТЗ, 11.12). Отрезок сначала встаёт в очередь в памяти браузера, потом уходит на
// сервер: закрытая вкладка или обрыв связи запись не теряют, она уйдёт при следующем открытии страницы. Повтор той же
// записи (две вкладки заметили конец сессии разом) сервер второй раз не пишет.
let memLog = [];
let flushing = false;

function readLog() {
  try {
    return parseLog(localStorage.getItem(LOG));
  } catch {
    return memLog;
  }
}

function writeLog(list) {
  memLog = list;
  try {
    if (list.length) localStorage.setItem(LOG, JSON.stringify(list));
    else localStorage.removeItem(LOG);
  } catch {
    /* память браузера недоступна: очередь живёт только на этой странице */
  }
}

const sameEntry = (a, b) => a.task === b.task && a.start === b.start;

async function flush() {
  if (flushing) return;
  flushing = true;
  try {
    for (const entry of readLog()) {
      try {
        const res = await api('/focus-sessions', { method: 'POST', body: { node_id: entry.task, minutes: entry.minutes, started: entry.start } });
        if (res?.created) toast(`Фокус-сессия записана: ${minutesLabel(entry.minutes)}.`);
        document.dispatchEvent(new CustomEvent(FOCUS_EVENT, { detail: { node_id: entry.task } }));
      } catch (err) {
        // Отказ по существу (задачи уже нет, запись устарела) повторять незачем; остальное ждёт следующей страницы.
        if (err.status !== 400 && err.status !== 404) {
          toast(`Фокус-сессия пока не записана. ${err.message} Запишу, когда откроешь страницу снова.`, 'error');
          return;
        }
      }
      writeLog(readLog().filter((e) => !sameEntry(e, entry)));
    }
  } finally {
    flushing = false;
  }
}

function record(entry) {
  if (!entry) return;
  writeLog(parseLog(JSON.stringify([...readLog(), entry])));
  flush();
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

function icon(name, cls = '') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', `icon ${cls}`.trim());
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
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
  const grip = el('button', 'grip grip--btn focus__grip');
  grip.type = 'button';
  grip.setAttribute('aria-label', 'Переместить карточку');
  grip.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown ArrowLeft ArrowRight Escape');
  grip.title = 'Перетащить; стрелки двигают, Esc отменяет';
  grip.append(icon('grip'));
  const fold = el('button', 'icon-btn focus__fold');
  fold.type = 'button';
  const stop = el('button', 'icon-btn focus__stop');
  stop.type = 'button';
  stop.setAttribute('aria-label', 'Остановить сессию');
  stop.title = 'Остановить сессию';
  stop.append(icon('x', 'icon--sm'));
  const tools = el('div', 'focus__tools');
  tools.append(fold, stop);
  head.append(grip, plant(), text, tools);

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
  more.append(again, enhanceSelect(select), finish);
  done.append(msg, more);

  root.append(head, run, form, done);
  document.body.append(root);

  const parts = { root, time, task, run, miss, form, area, done, select, fold, grip };

  attachDrag({
    root,
    handle: grip,
    enabled: () => wide.matches,
    get: () => place,
    set: (next) => {
      savePlace(next);
      paintPlace(root, place, wide.matches);
    },
  });
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => paintPlace(root, place, wide.matches)).observe(root);
  fold.addEventListener('click', () => {
    savePlace({ ...place, min: !place.min });
    render();
  });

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
    if (!state.logged) record(logEntry(state, now));
    save({ ...state, start: now, end: now + minutes * 60000, logged: false });
    render();
  });
  return parts;
}

function end() {
  if (state && !state.logged) record(logEntry(state, Date.now()));
  save(null);
  render();
}

function render() {
  if (!state) {
    if (ui) ui.root.hidden = true;
    setFocusTitle(null);
    clearInterval(timer);
    timer = 0;
    return;
  }
  ui ??= build();
  const now = Date.now();
  const left = state.end - now;
  const over = left <= 0;
  const p = progress(state, now);
  // Время вышло: отрезок записывается сразу, не дожидаясь «Закончить».
  if (over && state.task !== null && !state.logged) {
    const entry = logEntry(state, now);
    save({ ...state, logged: true });
    record(entry);
  }

  // Время вышло: карточка раскрывается сама, чтобы были видны «Продолжить» и «Закончить».
  if (over && place.min) savePlace({ ...place, min: false });
  ui.root.hidden = false;
  ui.root.dataset.min = String(place.min);
  const foldLabel = place.min ? 'Развернуть карточку' : 'Свернуть карточку';
  ui.fold.setAttribute('aria-label', foldLabel);
  ui.fold.setAttribute('aria-expanded', String(!place.min));
  ui.fold.title = foldLabel;
  ui.fold.replaceChildren(icon(place.min ? 'chev-up' : 'chev-down', 'icon--sm'));
  paintPlace(ui.root, place, wide.matches);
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
  setFocusTitle(over ? (Math.floor(now / 1000) % 2 ? '⏰ Время вышло' : null) : `${clock(left)} · ${baseTitle}`);

  if (!timer) timer = setInterval(render, 1000);
}

// Задача сессии: блок «Сегодня» называет её сам (data-focus-task, -title, -url), иначе это задача открытого экрана.
function start(minutes, from) {
  const own = from?.closest('[data-focus-task]');
  const main = document.querySelector('main[data-task]');
  if ((!own && !main) || !validMinutes(minutes)) return;
  if (state) {
    toast('Фокус-сессия уже идёт. Закончи её в карточке сессии.');
    return;
  }
  const task = own
    ? { task: Number(own.dataset.focusTask), title: own.dataset.focusTitle || 'Задача', url: new URL(own.dataset.focusUrl, origin).pathname }
    : { task: Number(main.dataset.task), title: (main.querySelector('[data-edit-title]')?.textContent ?? '').trim() || 'Задача', url: location.pathname };
  const now = Date.now();
  save({ ...task, start: now, end: now + minutes * 60000, miss: 0, logged: false });
  render();
}

function startFree(preset = '') {
  if (state) {
    toast('Фокус-сессия уже идёт. Закончи её в карточке сессии.');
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
  goal.value = preset.slice(0, GOAL_MAX);
  goalField.append(goal);
  const lenField = el('label', 'field');
  lenField.append(el('span', 'field__label', 'Сколько минут'));
  const len = el('select', 'input');
  for (let m = FOCUS_MIN; m <= FOCUS_MAX; m += FOCUS_STEP) len.append(new Option(`${m} минут`, String(m)));
  len.value = '25';
  lenField.append(enhanceSelect(len));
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
  place = loadPlace();
  document.addEventListener('click', (e) => {
    const free = e.target.closest('[data-focus-free]');
    if (free) {
      document.getElementById('nav-panel')?.removeAttribute('data-open');
      document.querySelectorAll('[data-nav-toggle]').forEach((t) => t.setAttribute('aria-expanded', 'false'));
      startFree(free.dataset.focusGoal ?? '');
      return;
    }
    const item = e.target.closest('[data-focus-start]');
    if (!item) return;
    item.closest('details')?.removeAttribute('open');
    start(Number(item.dataset.focusStart), item);
  });
  window.addEventListener('storage', (e) => {
    if (e.key === UI_KEY) {
      place = loadPlace();
      render();
    }
    if (e.key !== KEY) return;
    state = load();
    render();
  });
  document.addEventListener('visibilitychange', render);
  const repaint = () => ui && paintPlace(ui.root, place, wide.matches);
  wide.addEventListener('change', repaint);
  window.addEventListener('resize', repaint);
  render();
  flush();
}
