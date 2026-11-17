(() => {
'use strict';
const { $, $$, NS, ic, h, store, narrow, toast, setNav } = window.UI;

/* ---------- Данные ---------- */
const DOW = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const DOWF = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];
const LIMIT = [6, 6, 6, 6, 6, 0, 0];
const dayMs = 86400000;
const localDay = date => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
const clock = () => { const r = new Date(); return new Date(2026, 10, 18, r.getHours(), r.getMinutes(), r.getSeconds()); };
const openedAt = clock();
const weekStart = localDay(openedAt) - ((openedAt.getDay() + 6) % 7) * dayMs;
const dateAt = i => new Date(weekStart + i * dayMs);
const iso = i => dateAt(i).toISOString().slice(0, 10);
const dayIndex = date => (Date.parse(date) - weekStart) / dayMs;
const nowDay = date => (localDay(date) - weekStart) / dayMs;
const startOfWeek = i => Math.floor(i / 7) * 7;
const weekdayIndex = i => ((i % 7) + 7) % 7;
const weekdayAt = (i, lower = false) => lower ? DOW[weekdayIndex(i)].toLowerCase() : DOW[weekdayIndex(i)];
const dateFormat = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const shortDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthFormat = new Intl.DateTimeFormat('ru', { month: 'long', timeZone: 'UTC' });
const dateLabelAt = i => dateFormat.format(dateAt(i));
let actualToday = nowDay(openedAt), viewStart = 0;
let view = ['month', 'day'].includes(store.get('view')) ? store.get('view') : 'week', monthAt = actualToday, loadOn = true;
let dayAt = actualToday >= 0 && actualToday <= 6 ? actualToday : 0;
const monthOf = i => { const d = dateAt(i); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
const monthFirst = i => i - (dateAt(i).getUTCDate() - 1);
const monthLast = i => { const d = dateAt(i); return monthFirst(i) + new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate() - 1; };
const weekAll = () => DOW.map((_, i) => viewStart + i);
const weekDays = () => view === 'day' ? [dayAt] : weekAll();
const setDay = i => { dayAt = i; viewStart = startOfWeek(i); };
function weekLabel() {
  const start = dateAt(viewStart), end = dateAt(viewStart + 6);
  const dateRange = start.getUTCMonth() === end.getUTCMonth() ? start.getUTCDate() + '–' + dateLabelAt(viewStart + 6) : dateFormat.formatRange(start, end);
  return dateRange + ' ' + end.getUTCFullYear();
}
const PRJ = { len: 'Сайт студии «Лён»', kof: 'Фирменный стиль кофейни', blog: 'Личный блог', kurs: 'Курс по типографике' };
const GRP = { len: 'g1', kof: 'g3', blog: 'g5', kurs: 'g6', none: 'g4' };
let seq = 0;
let weekCategory = 'all';
const PRIORITY_LABELS = { urgent: 'Важное и срочное', important: 'Важное' };
const taskCategory = t => t.category ?? (['len', 'kof'].includes(t.p) ? 'work' : 'other');
const matchesWeekCategory = category => weekCategory === 'all' || category === weekCategory;
const T = (title, o = {}) => ({ id: ++seq, title, p: null, s: 'none', day: null, endDay: null, time: null, dur: null, done: false, flag: null, rep: null, moved: 0, g: null, left: '', due: '', dd: null, ...o });
let tasks = [
  T('Главная страница: шапка и первый экран', { p: 'len', s: 'in_progress', day: 0, time: '10:00', dur: 120, done: true }),
  T('Спорт', { category: 'sport', day: 0, time: '19:00', dur: 60, done: true, rep: 'пн, ср, пт' }),
  T('Меню и ценники: собрать тексты', { p: 'kof', day: 0, dur: 60 }),
  T('Покормить кота', { day: 0, done: true, rep: 'каждый день' }),
  T('Логотип: три варианта', { p: 'kof', s: 'in_progress', day: 1, dur: 180, done: true, flag: 'important' }),
  T('Статья про сетки: план', { p: 'blog', day: 1, dur: 60, moved: 2 }),
  T('Покормить кота', { day: 1, done: true, rep: 'каждый день' }),
  T('Главная страница: блок «Работы»', { p: 'len', s: 'in_progress', day: 2, time: '10:00', dur: 120 }),
  T('Созвон с клиентом', { category: 'work', day: 2, time: '16:00', dur: 30 }),
  T('Спорт', { category: 'sport', day: 2, time: '19:00', dur: 60, rep: 'пн, ср, пт' }),
  T('Страница контактов', { p: 'len', day: 2, dur: 90 }),
  T('Заказать продукты', { day: 2, rep: 'каждую неделю' }),
  T('Покормить кота', { day: 2, done: true, rep: 'каждый день' }),
  T('Стоматолог', { day: 3, time: '15:00', dur: 60 }),
  T('Страница услуг', { p: 'len', day: 3, dur: 180 }),
  T('Адаптив шапки', { p: 'len', day: 3, dur: 120 }),
  T('Презентация для клиента', { p: 'kof', day: 3, dur: 120 }),
  T('Покормить кота', { day: 3, rep: 'каждый день' }),
  T('Спорт', { category: 'sport', day: 4, time: '19:00', dur: 60, rep: 'пн, ср, пт' }),
  T('Бэкап сайтов', { category: 'work', day: 4, dur: 30, rep: 'каждую пятницу' }),
  T('Презентация для клиента', { p: 'kof', day: 4, dur: 60 }),
  T('Покормить кота', { day: 4, rep: 'каждый день' }),
  T('Покормить кота', { day: 5, rep: 'каждый день' }),
  T('Статья про сетки: черновик', { p: 'blog', day: 6, dur: 120 }),
  T('Покормить кота', { day: 6, rep: 'каждый день' }),
  T('Наполнение сайта контентом', { day: 1, endDay: 3, p: 'len', dayTimes: { 1: { time: '10:00', dur: 120 }, 2: { time: '13:00', dur: 120 }, 3: { time: '11:00', dur: 120 } } }),
  T('Курс: модуль 3', { p: 'kurs', day: 7, endDay: 9 }),
  T('Запуск сайта «Лён»', { p: 'len', day: 9, endDay: 11, flag: 'important' }),
  T('Отпуск', { category: 'other', day: 12, endDay: 16 }),
  T('Командировка в Казань', { category: 'work', day: -9, endDay: -6, done: true }),
  T('Оплатить налоги', { day: -12, done: true }),
  T('Стрижка', { day: -4, time: '18:00', dur: 60, done: true }),
  T('Созвон с кофейней', { p: 'kof', day: 8, time: '11:00', dur: 30 }),
  T('Дедлайн: макеты меню', { p: 'kof', day: 13, dur: 120, flag: 'urgent' }),
  /* не распределено */
  T('Форма заявки', { p: 'len', g: 'g1', left: 'без оценки' }),
  T('Страница услуг', { p: 'len', g: 'g1', dur: 60, left: 'осталось 1 из 4 ч' }),
  T('Тексты для «О студии»', { p: 'len', s: 'in_progress', g: 'g1', dur: 120, left: '2 ч · срок 24.11', dd: 24 }),
  T('Оплатить хостинг', { category: 'work', g: 'g2', left: 'срок 20.11', due: 'soon' }),
  T('Меню и ценники', { p: 'kof', g: 'g3', dur: 120, left: 'осталось 2 из 3 ч' }),
  T('Вывеска', { p: 'kof', g: 'g3', dur: 240, left: '4 ч' }),
  T('Записаться на техосмотр', { g: 'g4' }),
  T('Подарок маме', { g: 'g4', left: 'срок 28.11', dd: 28 }),
  T('Статья про сетки', { p: 'blog', g: 'g5' }),
  T('Обновить «Обо мне»', { p: 'blog', g: 'g5' }),
  T('Урок 4', { p: 'kurs', g: 'g6' }), T('Урок 5', { p: 'kurs', g: 'g6' }), T('Домашняя работа', { p: 'kurs', g: 'g6' }),
];
let overdue = [{ id: 'o1', title: 'Счёт подрядчику', meta: 'срок был ' + dateLabelAt(-2) }];
const DUES = { 4: [{ t: 'Главная страница', category: 'work' }, { t: 'Оплатить хостинг', category: 'work' }] };
const GROUPS = [
  { id: 'g1', n: 1, t: PRJ.len, s: 'Делать сейчас', open: true, k: 'razbor' },
  { id: 'g2', n: 2, single: true, k: 'razbor' },
  { id: 'g3', n: 3, t: PRJ.kof, s: 'Запланировать', open: true, k: 'razbor' },
  { id: 'g4', t: 'Дела', k: 'dela' },
  { id: 'g5', t: PRJ.blog, k: 'other' }, { id: 'g6', t: PRJ.kurs, k: 'other' },
];

const hash = location.hash;
if (hash === '#many') {
  const W = ['Ответить на письма', 'Согласовать макет', 'Правки по замечаниям', 'Подготовить договор', 'Созвон', 'Купить материалы', 'Проверить вёрстку', 'Обновить плагины', 'Отправить счёт', 'Разобрать почту', 'Записать видео', 'Тексты для рассылки', 'Сверстать блок', 'Бэкап'];
  for (let d = 0; d < 7; d++) { const n = d === 3 ? 14 : d >= 5 ? 3 : 9; for (let k = 0; k < n; k++) tasks.push(T(W[(d * 5 + k) % W.length] + (k > 6 ? ' ' + (k - 5) : ''), { p: k % 3 === 0 ? 'len' : k % 3 === 1 ? 'kof' : null, day: d, time: k % 4 === 0 ? String(9 + k % 8).padStart(2, '0') + ':00' : null, dur: [30, 45, 60, 90][k % 4], done: d < actualToday && k % 3 !== 1, flag: k === 2 ? 'important' : k === 7 ? 'urgent' : null })); }
}
if (hash === '#empty') { tasks = tasks.filter(t => t.day !== 4); delete DUES[4]; }

/* ---------- Утилиты ---------- */
const fmtDur = m => m == null ? '' : m < 60 ? m + ' мин' : (m % 60 ? Math.floor(m / 60) + ' ч ' + (m % 60) + ' мин' : m / 60 + ' ч');
const fmtH = m => m % 60 ? fmtHM(m) : String(m / 60);
const fmtHM = m => Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0');
const durBig = m => { const a = Math.floor(m / 60), b = m % 60, out = []; if (a || !b) out.push(String(a), h('i', {}, 'ч')); if (b) out.push(String(b), h('i', {}, 'мин')); return out; };
const daysWord = n => n + (n % 10 === 1 && n !== 11 ? ' день' : n % 10 >= 2 && n % 10 <= 4 && (n < 12 || n > 14) ? ' дня' : ' дней');
const endTime = (t, d) => { const [a, b] = t.split(':').map(Number); const x = a * 60 + b + d; return String(Math.floor(x / 60) % 24).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0'); };
const byId = id => tasks.find(t => String(t.id) === String(id));
const isMissed = t => t.day != null && (t.endDay ?? t.day) < actualToday && !t.done;
const stateOf = t => t.done ? 'done' : isMissed(t) ? 'missed' : t.flag || '';
const toMin = x => { const [a, b] = x.split(':').map(Number); return a * 60 + b; };
function dayLoad(i) {
  const iv = []; let loose = 0;
  for (const t of tasks) {
    if (t.day == null || i < t.day || i > (t.endDay ?? t.day)) continue;
    const { time, dur } = slotOf(t, i);
    if (!dur) continue;
    if (time) { const s = toMin(time); iv.push([s, Math.min(1440, s + dur)]); } else loose += dur;
  }
  iv.sort((a, b) => a[0] - b[0]);
  let timed = 0, cs = 0, ce = -1;
  for (const [s, e] of iv) {
    if (s > ce) { if (ce >= 0) timed += ce - cs; cs = s; ce = e; } else ce = Math.max(ce, e);
  }
  if (ce >= 0) timed += ce - cs;
  return timed + loose;
}
function dayState(i) {
  const limit = LIMIT[weekdayIndex(i)] * 60, used = dayLoad(i);
  return { i, limit, used, over: limit ? Math.max(used - limit, 0) : 0, free: Math.max(limit - used, 0) };
}

/* ---------- Неделя ---------- */
const HOUR = 54, HALF = HOUR / 2;
const gridMarks = Array.from({ length: 24 }, (_, i) => i * 60);
let hourTop = Array.from({ length: 25 }, (_, i) => i * HALF);
const NIGHT = 7;
let labelOn = Array(24).fill(true);
const setHours = busy => {
  hourTop = [0];
  for (let k = 0; k < 24; k++) hourTop.push(hourTop[k] + (busy[k] ? HOUR : k < NIGHT ? HALF / 2 : HALF));
  let last = -99;
  labelOn = gridMarks.map(m => { const y = hourTop[m / 60]; if (y - last < 24) return false; last = y; return true; });
};
const timeY = minute => { const m = Math.max(0, Math.min(1440, minute)), k = Math.min(23, Math.floor(m / 60)); return hourTop[k] + (m - k * 60) / 60 * (hourTop[k + 1] - hourTop[k]); };
const scheduleStyle = (top, height) => `--top:${top}px;--height:${height}px`;
const slotOf = (t, d) => ({ time: t.dayTimes?.[d]?.time ?? t.time, dur: t.dayTimes?.[d]?.dur ?? t.dur });
const slotRange = (t, d) => { const x = slotOf(t, d); return x.time ? x.time + (x.dur ? '–' + endTime(x.time, x.dur) : '') : ''; };
const yToMin = y => { const v = Math.max(0, Math.min(hourTop[24], y)); let k = 0; while (k < 23 && hourTop[k + 1] <= v) k++; return k * 60 + (v - hourTop[k]) / (hourTop[k + 1] - hourTop[k]) * 60; };
const snap15 = m => Math.round(m / 15) * 15;
const hhmm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
function setSlot(t, day, time, dur) {
  if (t.endDay == null) { t.time = time; t.dur = dur; return; }
  t.dayTimes = { ...(t.dayTimes || {}), [day]: { time, dur } };
}
const flagText = { urgent: 'Срочно', important: 'Важно' };
const linkedCards = new Map();
const links = document.createElementNS(NS, 'svg');
links.setAttribute('class', 'week__links');
links.setAttribute('aria-hidden', 'true');
const axis = h('div', { class: 'week__axis', 'aria-hidden': 'true' });
const fillAxis = () => axis.replaceChildren(...gridMarks.filter((_, k) => labelOn[k]).map(minute => h('span', { style: `--top:${timeY(minute)}px`, 'data-y': timeY(minute) }, String(minute / 60).padStart(2, '0') + ':00')));
const nowLine = h('div', { class: 'now', 'aria-hidden': 'true' }, ic('clock'));

function taskEl(t, i, placement = {}) {
  const { top, height, columns = 1, column = 0 } = placement;
  const timed = top != null, multi = t.endDay != null, tiny = timed && height < 30, compact = timed && height < 52;
  const details = [!timed && !multi && t.dur ? fmtDur(t.dur) : '', isMissed(t) ? 'Не сделано' : ''].filter(Boolean);
  const range = multi ? slotRange(t, i) : t.time ? t.time + (t.dur ? '–' + endTime(t.time, t.dur) : '') : '';
  const parts = {
    when: range ? h('span', { class: 't__when' }, range) : null,
    meta: details.length ? h('span', { class: 't__meta' }, details.join(' · ')) : null,
    rep: t.rep ? h('span', { class: 't__rep' }, ic('repeat'), h('span', { class: 'sr' }, 'Повтор: '), t.rep) : null,
    flag: t.flag ? h('span', { class: 't__priority', title: PRIORITY_LABELS[t.flag] }, PRIORITY_LABELS[t.flag]) : null,
  };
  const room = !timed ? 99 : tiny ? 0 : compact ? 1 : Math.max(0, Math.floor((height - 12 - 18) / 17));
  const keep = new Set(['when', 'meta', 'flag', 'rep'].filter(k => parts[k]).slice(0, room));
  const lines = timed ? Math.max(1, Math.min(4, Math.floor((height - 12 - keep.size * 17) / 18))) : null;
  const action = t.done ? 'Вернуть в план' : 'Отметить сделанным';
  const style = timed ? `${scheduleStyle(top, height)};--col:${column};--columns:${columns};--title-lines:${lines}` : t.dur ? `--min:${54 + Math.round(t.dur * .26)}px` : null;
  return h('article', { class: 't' + (timed ? ' t--timed' : '') + (compact ? ' t--compact' : '') + (tiny ? ' t--tiny' : '') + (multi ? ' t--multi' : ''), 'data-id': t.id, 'data-st': stateOf(t), 'data-cat': taskCategory(t), 'data-priority': t.flag, 'data-span': multi ? t.id : null, draggable: 'true', style },
    h('button', { class: 't__btn', type: 'button', 'aria-haspopup': 'dialog' },
      h('span', { class: 't__title' }, t.title),
      ['when', 'meta', 'rep', 'flag'].filter(k => keep.has(k)).map(k => parts[k])),
    h('button', { class: 't__tick', type: 'button', 'aria-label': action + ' — ' + t.title, title: action, 'aria-pressed': String(t.done) }, ic('check')),
    timed ? [h('span', { class: 't__rz t__rz--top', 'data-rz': 'top', 'aria-hidden': 'true' }), h('span', { class: 't__rz t__rz--bottom', 'data-rz': 'bottom', 'aria-hidden': 'true' })] : null);
}

function drawWeekLinks() {
  const bounds = links.getBoundingClientRect(), paths = [];
  for (const [id, cards] of linkedCards) {
    const boxes = cards.map(card => card.getBoundingClientRect());
    for (let i = 1; i < boxes.length; i++) {
      const a = boxes[i - 1], b = boxes[i];
      const y1 = a.top + a.height / 2 - bounds.top, y2 = b.top + b.height / 2 - bounds.top;
      const x2 = b.left - bounds.left;
      let d;
      if (Math.abs(b.left - a.left) < 2) {
        const x = Math.max(2, x2 - 9);
        d = `M ${x2} ${y1} Q ${x} ${y1} ${x} ${y1 + 9} V ${y2 - 9} Q ${x} ${y2} ${x2} ${y2}`;
      } else {
        const x1 = a.right - bounds.left, mid = (x1 + x2) / 2;
        d = `M ${x1} ${y1} C ${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`;
      }
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', d);
      path.setAttribute('data-span', id);
      paths.push(path);
    }
  }
  links.replaceChildren(...paths);
  applyLinkedState();
}
const linkObserver = new ResizeObserver(drawWeekLinks);
function syncFlex() {
  const wk = $('#week'), els = $$('.flexible', wk);
  if (!els.length) return;
  els.forEach(e => e.style.minHeight = '0px');
  const max = Math.max(...els.map(e => e.offsetHeight));
  els.forEach(e => e.style.minHeight = '');
  wk.style.setProperty('--flex-height', max + 'px');
}
const flexObserver = new ResizeObserver(syncFlex);
let hoverSpan = null, focusSpan = null;
function applyLinkedState() {
  const id = hoverSpan ?? focusSpan;
  $$('.week__links path, .t[data-span]', $('#week')).forEach(el => el.classList.toggle('is-linked', id != null && el.dataset.span === id));
}

function renderPeriod() {
  const start = dateAt(viewStart), end = dateAt(viewStart + 6);
  const month = date => monthFormat.format(date).replace(/^./u, first => first.toUpperCase());
  if (view === 'month') {
    const d = dateAt(monthAt), label = month(d) + ' ' + d.getUTCFullYear();
    $('.period').replaceChildren(document.createTextNode(month(d)), h('small', {}, d.getUTCFullYear()));
    $('.period').title = label; $('#month').setAttribute('aria-label', 'Месяц: ' + label);
    return;
  }
  if (view === 'day') {
    const d = dateAt(dayAt);
    $('.period').replaceChildren(document.createTextNode(month(d)), h('small', {}, d.getUTCFullYear()));
    $('.period').title = dateLabelAt(dayAt) + ' ' + d.getUTCFullYear(); $('#week').setAttribute('aria-label', 'День: ' + dateLabelAt(dayAt));
    return;
  }
  const name = start.getUTCMonth() === end.getUTCMonth() ? month(start) : month(start) + ' / ' + month(end);
  const year = start.getUTCFullYear() === end.getUTCFullYear() ? end.getUTCFullYear() : `${start.getUTCFullYear()} / ${end.getUTCFullYear()}`;
  $('.period').replaceChildren(document.createTextNode(name), h('small', {}, year));
  $('.period').title = weekLabel();
  $('#week').setAttribute('aria-label', 'Неделя ' + weekLabel());
}

function clockPosition(date) {
  const y = timeY(date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60);
  $('.time-now')?.style.setProperty('--top', y + 'px');
  nowLine.style.setProperty('--top', y + 'px');
  nowLine.hidden = !weekDays().includes(actualToday);
  $$('span', axis).forEach(s => s.classList.toggle('is-near', Math.abs(+s.dataset.y - y) < 10));
}
function refreshClock() {
  const date = clock(), today = nowDay(date);
  if (today !== actualToday) {
    const previous = startOfWeek(actualToday), prevDay = actualToday;
    actualToday = today;
    if (view === 'day') { if (dayAt === prevDay) setDay(today); }
    else if (viewStart === previous) viewStart = startOfWeek(today);
    render();
  } else clockPosition(date);
}

function timedCards(items, day) {
  const placed = [], cards = [], gaps = [];
  let clusterEnd = 0, lastEventEnd = null, previousBottom = 0;
  function finish() {
    const columnEnds = [];
    placed.forEach(item => {
      let col = columnEnds.findIndex(value => value <= item.start);
      if (col < 0) col = columnEnds.length;
      columnEnds[col] = item.end;
      item.column = col;
    });
    placed.forEach(({ t, top, height, column }) => cards.push(taskEl(t, day, { top, height, column, columns: columnEnds.length })));
    placed.length = 0;
  }
  items.forEach(t => {
    const minute = toMin(t.time), end = Math.min(1440, minute + (t.dur ?? 45));
    const top = timeY(minute), bottom = timeY(end);
    if (minute >= clusterEnd) { finish(); clusterEnd = 0; }
    clusterEnd = Math.max(clusterEnd, end);
    placed.push({ t, top, height: bottom - top, start: minute, end });
    if (weekCategory === 'all' && lastEventEnd != null && minute - lastEventEnd >= 30 && top - previousBottom >= 18) {
      const from = Math.max(timeY(lastEventEnd), previousBottom);
      gaps.push(h('span', { class: 'gap', style: `--top:${from}px;--height:${top - from}px` }, h('b', {}, 'перерыв ' + fmtDur(minute - lastEventEnd))));
    }
    lastEventEnd = t.dur ? Math.max(lastEventEnd ?? 0, minute + t.dur) : null;
    previousBottom = Math.max(previousBottom, bottom);
  });
  finish();
  return { elements: [...gaps, ...cards] };
}

function renderWeek() {
  const wk = $('#week'), days = weekDays(), first = days[0], last = days.at(-1), all = weekAll();
  wk.dataset.mode = view;
  const visible = tasks.filter(t => t.day != null && t.day <= last && (t.endDay ?? t.day) >= first && matchesWeekCategory(taskCategory(t)));
  linkObserver.disconnect(); flexObserver.disconnect(); linkedCards.clear(); hoverSpan = null; focusSpan = null;
  const allSpans = visible.filter(t => t.endDay != null).sort((a, b) => a.day - b.day);
  const hasSlots = t => !!(t.time || t.dayTimes);
  const spans = allSpans.filter(t => !hasSlots(t)), timedSpans = allSpans.filter(hasSlots);
  const laneEnds = [], laneHeights = [];
  const spanRows = new Map(spans.map(t => {
    let row = laneEnds.findIndex(end => end < t.day);
    if (row < 0) row = laneEnds.length;
    laneEnds[row] = t.endDay;
    laneHeights[row] = Math.max(laneHeights[row] ?? 90, 70 + Math.round((t.dur ?? 0) * .26) + (t.rep ? 18 : 0));
    return [t.id, row];
  }));
  const prelude = days.map((day, column) => {
    const segments = spans.filter(t => t.day <= day && day <= t.endDay);
    const rowCount = segments.reduce((count, t) => Math.max(count, spanRows.get(t.id) + 1), 0);
    const rows = laneHeights.slice(0, rowCount);
    const space = rows.reduce((sum, size) => sum + size + 6, 0);
    return { segments, rows, height: space };
  });
  wk.style.setProperty('--prelude-height', Math.max(...prelude.map(day => day.height)) + 'px');
  const busy = Array(24).fill(false);
  const slots = [];
  visible.forEach(t => {
    if (t.endDay == null) { if (t.time) slots.push([t.time, t.dur]); return; }
    if (hasSlots(t)) for (let d = Math.max(t.day, first); d <= Math.min(t.endDay, last); d++) { const x = slotOf(t, d); if (x.time) slots.push([x.time, x.dur]); }
  });
  slots.forEach(([time, dur]) => {
    const s0 = toMin(time), e0 = Math.min(1440, s0 + (dur ?? 45));
    for (let k = Math.floor(s0 / 60); k < Math.ceil(e0 / 60); k++) busy[k] = true;
  });
  setHours(busy); fillAxis();
  wk.replaceChildren(axis, links);
  days.forEach((i, column) => {
    const state = dayState(i), past = i < actualToday, today = i === actualToday, off = !state.limit;
    const day = h('section', { class: ['day', past && 'is-past', today && 'is-today', state.over && 'is-over'].filter(Boolean).join(' '), 'data-day': i, 'aria-label': `${DOWF[weekdayIndex(i)]}, ${dateLabelAt(i)}` });
    const progress = Math.min(state.used, state.limit);
    const free = !past && state.free > state.limit / 2;
    const notes = [
      today && h('span', { class: 'pill pill--today', title: 'Сегодня' }, h('span', { class: 'pill__t' }, 'Сегодня')),
      !today && !state.over && free && h('span', { class: 'pill pill--free', title: 'Свободно ' + fmtDur(state.free) }, 'Свободно')
    ].filter(Boolean);
    day.classList.toggle('is-free', free);
    day.append(h('header', { class: 'dh' },
      h('div', { class: 'dh__top' }, h('span', { class: 'dw' }, view === 'day' ? DOWF[weekdayIndex(i)] : weekdayAt(i)), notes.length ? h('span', { class: 'dh__pills' }, notes) : null),
      h('div', { class: 'dh__mid' }, h('span', { class: 'dn' }, view === 'day' ? dateLabelAt(i) : dateAt(i).getUTCDate()), h('span', { class: 'ld' }, off ? (state.used ? fmtDur(state.used) : '') : fmtH(state.used) + ' / ' + state.limit / 60 + ' ч')),
      state.limit ? h('div', { class: 'day-bar', role: 'progressbar', 'aria-label': 'Загрузка дня', 'aria-valuemin': 0, 'aria-valuemax': state.limit, 'aria-valuenow': progress, style: `--load:${progress / state.limit * 100}%` }) : h('div', { class: 'day-bar' })));
    const { segments, rows } = prelude[column];
    const multi = h('div', { class: 'multi', style: `grid-template-rows:${rows.map(size => size + 'px').join(' ')}` });
    segments.forEach(t => {
      const card = taskEl(t, i);
      card.style.gridRow = spanRows.get(t.id) + 1;
      multi.append(card);
      if (!linkedCards.has(t.id)) linkedCards.set(t.id, []);
      linkedCards.get(t.id).push(card);
      linkObserver.observe(card);
    });
    day.append(h('div', { class: 'day-top' },
      segments.length ? multi : null));
    const singles = visible.filter(t => t.day === i && t.endDay == null);
    const segs = timedSpans.filter(t => t.day <= i && i <= t.endDay).map(t => { const x = slotOf(t, i); return x.time ? Object.assign(Object.create(t), { time: x.time, dur: x.dur }) : null; }).filter(Boolean);
    const scheduled = [...singles.filter(t => t.time), ...segs].sort((a, b) => toMin(a.time) - toMin(b.time));
    const positioned = timedCards(scheduled, i);
    positioned.elements.forEach(el => {
      const id = el.dataset?.span;
      if (id == null) return;
      if (!linkedCards.has(Number(id))) linkedCards.set(Number(id), []);
      linkedCards.get(Number(id)).push(el);
      linkObserver.observe(el);
    });
    const flexible = singles.filter(t => !t.time).sort((a, b) => Number(a.done) - Number(b.done));
    day.append(h('div', { class: 'dl' },
      h('div', { class: 'flexible' },
        flexible.length ? h('h3', {}, 'Без времени') : null,
        flexible.map(t => taskEl(t, i)),
        h('label', { class: 'add' }, ic('plus', 'ic--s'), h('input', { type: 'text', placeholder: 'Добавить дело', 'aria-label': 'Добавить дело на ' + dateLabelAt(i), 'data-add': i }))),
      h('div', { class: 'timeline' },
        gridMarks.map((minute, k) => h('i', { class: 'time-grid' + (labelOn[k] ? '' : ' is-skip'), style: `--top:${timeY(minute)}px`, 'data-hour': String(minute / 60).padStart(2, '0') + ':00', 'aria-hidden': 'true' })),
        today ? h('div', { class: 'time-now', 'aria-label': 'Текущее время' }) : null,
        positioned.elements)));
    wk.append(day);
  });
  wk.append(nowLine);
  wk.style.setProperty('--grid-height', hourTop[24] + 'px');
  syncFlex(); flexObserver.observe(wk);
  linkObserver.observe(wk);
  drawWeekLinks();
  clockPosition(clock());
  $('#strip').replaceChildren(...all.map((i, column) => h('button', { type: 'button', class: 'sd' + (view === 'day' && i === dayAt ? ' is-sel' : '') + (i < actualToday ? ' is-past' : '') + (i === actualToday ? ' is-today' : '') + (dayState(i).over ? ' is-over' : ''), 'data-go': i, 'aria-current': view === 'day' && i === dayAt ? 'date' : null, 'aria-label': 'Перейти к дню · ' + dateLabelAt(i) }, DOW[column], h('b', {}, dateAt(i).getUTCDate()))));
  markMobileDay(all);
}

let mDay = null;
function markMobileDay(all) {
  if (!all.includes(mDay)) mDay = all.includes(actualToday) ? actualToday : all[0];
  $$('#week .day').forEach(d => d.classList.toggle('is-m', +d.dataset.day === mDay));
  if (view === 'day') return;
  $$('#strip .sd').forEach(b => { const on = +b.dataset.go === mDay; b.classList.toggle('is-sel', on); if (on) b.setAttribute('aria-current', 'date'); else b.removeAttribute('aria-current'); });
}
function goDay(i) {
  if (view === 'day') { setDay(+i); render(); return; }
  if (narrow.matches) { mDay = +i; markMobileDay(weekAll()); return; }
  const day = $(`.day[data-day="${i}"]`), dl = $('.dl', day);
  (narrow.matches ? day : $('.dh', day)).scrollIntoView({ inline: 'center', block: narrow.matches ? 'start' : 'nearest', behavior: 'smooth' });
  dl.classList.remove('flash'); void dl.offsetWidth; dl.classList.add('flash');
}


const sv = (tag, a = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) { if (v == null || v === false) continue; e.setAttribute(k, v === true ? '' : v); } for (const c of kids.flat()) { if (c == null || c === false) continue; e.append(c.nodeType ? c : document.createTextNode(c)); } return e; };
function loadChart(days) {
  const W = 420, H = 100, L = 22, R = 398, T = 12, B = 76;
  const limitH = Math.max(...days.map(d => d.limit)) / 60, hs = days.map(d => d.used / 60);
  const ymax = Math.max(limitH, ...hs) + 1;
  const X = i => L + i * (R - L) / 6, Y = v => B - v / ymax * (B - T), f = n => n.toFixed(1);
  let line = `M${f(X(0))} ${f(Y(hs[0]))}`;
  for (let i = 1; i < 7; i++) { const xm = (X(i - 1) + X(i)) / 2; line += ` C${f(xm)} ${f(Y(hs[i - 1]))} ${f(xm)} ${f(Y(hs[i]))} ${f(X(i))} ${f(Y(hs[i]))}`; }
  const area = `${line} L${R} ${B} L${L} ${B} Z`, yl = Y(limitH);
  return sv('svg', { class: 'lchart', viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': 'Загрузка по дням' },
    sv('defs', {}, sv('clipPath', { id: 'lcClip' }, sv('rect', { x: 0, y: 0, width: W, height: f(yl) }))),
    sv('path', { class: 'lc__area', d: area }),
    sv('path', { class: 'lc__over', d: area, 'clip-path': 'url(#lcClip)' }),
    sv('line', { class: 'lc__lim', x1: 10, x2: W - 10, y1: f(yl), y2: f(yl) }),
    sv('text', { class: 'lc__lt', x: 10, y: f(yl - 5) }, 'лимит ' + fmtH(limitH * 60) + ' ч'),
    sv('path', { class: 'lc__line', d: line }),
    days.map(({ i, used, over }, k) => sv('g', { class: 'lc__day', 'data-go': i },
      sv('title', {}, `${DOWF[weekdayIndex(i)]} · ${fmtDur(used)}`),
      sv('circle', { class: 'lc__hit', cx: f(X(k)), cy: f(Y(hs[k])), r: 13 }),
      sv('circle', { class: 'lc__pt' + (over ? ' is-over' : '') + (i === actualToday ? ' is-today' : ''), cx: f(X(k)), cy: f(Y(hs[k])), r: i === actualToday ? 5.5 : 4 }),
      sv('text', { class: 'lc__d' + (i === actualToday ? ' is-today' : ''), x: f(X(k)), y: 94 }, weekdayAt(i)))));
}
function donut(title, { done, miss, total }) {
  const r = 30, C = 2 * Math.PI * r, sw = 7;
  const arc = (cls, from, len) => len > 0 ? sv('circle', { class: 'donut__a ' + cls, cx: 40, cy: 40, r, fill: 'none', 'stroke-width': sw, 'stroke-dasharray': `${len / total * C} ${C}`, 'stroke-dashoffset': -(from / total * C), transform: 'rotate(-90 40 40)' }) : null;
  return sv('svg', { class: 'donut', viewBox: '0 0 80 80', role: 'img', 'aria-label': `${title}: выполнено ${done}, не выполнено ${miss}, всего ${total}` },
    sv('circle', { class: 'donut__bg', cx: 40, cy: 40, r, fill: 'none', 'stroke-width': sw }),
    total ? [arc('donut__done', 0, done), arc('donut__miss', done, miss)] : null,
    sv('text', { class: 'donut__t', x: 40, y: 40, dy: '.35em' }, total ? [sv('tspan', { class: 'donut__big' }, String(done)), sv('tspan', { class: 'donut__sm' }, '/' + total)] : [sv('tspan', { class: 'donut__big' }, '—')]));
}
function taskSet(title, d) {
  return h('div', { class: 'tset' }, donut(title, d),
    h('ul', { class: 'tl' },
      h('li', { class: 'tl__h' }, title),
      [['done', 'выполнено', d.done], ['miss', 'не выполнено', d.miss], ['left', 'всего', d.total]].map(([k, l, n]) =>
        h('li', {}, h('span', { class: 'tdot tdot--' + k }), h('span', { class: 'tl__l' }, l), h('b', {}, String(n))))));
}
function renderLoad() {
  const root = $('#load'), days = weekAll().map(dayState);
  const sum = f => days.reduce((x, d) => x + f(d), 0);
  const total = sum(d => d.used), capacity = sum(d => d.limit), over = sum(d => d.over), free = sum(d => d.i >= actualToday ? d.free : 0);
  const missed = tasks.filter(isMissed).length + overdue.length;
  const last = viewStart + 6;
  const list = tasks.filter(t => t.day != null && t.day <= last && (t.endDay ?? t.day) >= viewStart);
  const count = list.length, done = list.filter(t => t.done).length, late = list.filter(isMissed).length, left = count - done - late;
  const day = tasks.filter(t => t.day != null && t.day <= actualToday && (t.endDay ?? t.day) >= actualToday);
  const dayDone = day.filter(t => t.done).length;
  const pct = n => (count ? n / count * 100 : 0) + '%';
  root.replaceChildren(
    h('div', { class: 'pc pc--week' },
      h('span', { class: 'pc__l' }, 'Загрузка недели'),
      h('div', { class: 'pc__layout' },
        h('div', { class: 'pc__numbers' },
          h('div', { class: 'pc__top' }, h('div', { class: 'pc__big', 'aria-label': fmtDur(total) }, durBig(total)), h('span', { class: 'pc__limit' }, 'из ' + fmtDur(capacity))),
          over ? h('span', { class: 'badge badge--over', title: 'Сумма перегрузки по дням' }, ic('alert'), 'Перегрузка ' + fmtDur(over))
            : free ? h('span', { class: 'badge badge--free' }, 'Свободно ' + fmtDur(free)) : null),
        loadChart(days))),
    h('section', { class: 'pc pc--tasks', 'aria-label': 'Задачи' },
      h('div', { class: 'pc__hd' }, h('h2', { class: 'pc__l' }, 'Задачи'),
        h('button', { class: 'btn btn--quiet btn--s', type: 'button', 'data-stats': true, 'aria-haspopup': 'dialog', title: 'Статистика недели' }, ic('chart'), 'Статистика')),
      h('div', { class: 'tsets' },
        taskSet('Сегодня', { done: dayDone, miss: missed, total: day.length + missed }),
        taskSet('За неделю', { done, miss: late, total: count }))),
    h(missed ? 'button' : 'div', { class: 'pc pc--miss' + (missed ? ' has-missed' : ''), type: missed ? 'button' : null, 'data-side': missed ? true : null },
      h('span', { class: 'pc__l' }, 'Не сделано'), h('span', { class: 'pc__v' + (missed ? ' is-red' : '') }, String(missed)),
      missed ? h('span', { class: 'pc__s' }, 'Показать список') : null,
      missed ? h('span', { class: 'pc__go' }, ic('arrow')) : null));
}

/* ---------- Правая колонка ---------- */
const flt = { p: 'all', s: { none: true, in_progress: true, paused: false }, open: false };
const groupOpen = {}; GROUPS.forEach(g => groupOpen[g.id] = !!g.open);

function poolRow(t, num) {
  return h('div', { class: 'pr', 'data-pid': t.id, draggable: 'true' },
    h('span', { class: 'pr__grip' }, ic('grip', 'ic--s')),
    h('span', { class: 'pr__b' }, h('span', { class: 'pr__t' }, t.title), t.left ? h('span', { class: 'pr__m' + (t.due === 'soon' ? ' is-soon' : '') }, t.left) : null),
    t.p ? h('button', { class: 'ibtn', type: 'button', 'aria-label': 'Открыть задачу «' + t.title + '»', title: 'Открыть задачу', 'data-stub': true }, ic('open', 'ic--s')) : null,
    h('button', { class: 'ibtn', type: 'button', 'data-when': true, 'aria-label': 'Выбрать день для «' + t.title + '»', title: 'Выбрать день' }, ic('calplus', 'ic--s')));
}

function renderSide() {
  const root = $('#sideIn'); root.replaceChildren();
  const close = h('button', { class: 'ibtn', type: 'button', id: 'sideClose', 'aria-label': 'Закрыть колонку', title: 'Закрыть колонку' }, ic('x'));
  const miss = tasks.filter(isMissed), missedCount = miss.length + overdue.length;
  if (missedCount) {
    const box = h('section', { class: 'blk miss-box', 'aria-labelledby': 'miss-t' }, h('div', { class: 'blk__head' }, h('h2', { id: 'miss-t' }, 'Не сделано'), h('span', { class: 'cnt cnt--red' }, missedCount), close));
    const acts = drop => h('div', { class: 'mi__acts' }, h('span', { class: 'mi__l' }, 'Перенести:'), h('button', { class: 'sbtn', type: 'button', 'data-mv': 'today' }, 'Сегодня'), h('button', { class: 'sbtn', type: 'button', 'data-mv': 'tomorrow' }, 'Завтра'), drop ? h('button', { class: 'sbtn mi__drop', type: 'button', 'data-mv': 'drop', title: 'Убрать из календаря', 'aria-label': 'Убрать из календаря' }, 'Убрать') : null);
    miss.forEach(t => box.append(h('div', { class: 'mi', 'data-id': t.id }, t.p ? h('div', { class: 'mi__p' }, PRJ[t.p]) : null, h('div', { class: 'mi__title' }, t.title), acts(true))));
    overdue.forEach(o => box.append(h('div', { class: 'mi', 'data-oid': o.id }, h('div', { class: 'mi__title' }, o.title), acts(false))));
    root.append(box);
  }
  const all = tasks.filter(t => t.day == null);
  const pool = all.filter(t => (flt.p === 'all' || (flt.p === 'none' ? !t.p : t.p === flt.p)) && (!t.p || flt.s[t.s]));
  $('#poolN').textContent = all.length;
  const sec = h('section', { class: 'blk', 'aria-labelledby': 'pool-t', id: 'pool' });
  sec.append(h('div', { class: 'blk__head' }, h('h2', { id: 'pool-t' }, 'Не распределено'), h('span', { class: 'cnt' }, pool.length),
    missedCount ? null : close));
  sec.append(h('p', { class: 'side__hint' }, 'Перетащи дело на день в календаре или нажми на значок календаря.'));
  const kinds = { razbor: 'Из разбора ' + dateLabelAt(0), dela: 'Дела', other: 'Остальные проекты' };
  let lastK = null, tl = null;
  GROUPS.forEach(g => {
    const items = pool.filter(t => t.g === g.id); if (!items.length) return;
    if (g.k !== lastK) { sec.append(h('p', { class: 'lbl' }, kinds[g.k])); tl = h('div', { class: 'ptl' }); sec.append(tl); }
    lastK = g.k;
    const node = h('span', { class: 'grp__n', 'aria-hidden': 'true' }, g.n ? String(g.n) : '');
    if (g.single) { tl.append(h('div', { class: 'grp grp--flat grp--n' }, node, poolRow(items[0]))); return; }
    if (g.k === 'dela') { tl.append(h('div', { class: 'grp grp--flat' }, items.map(t => poolRow(t)), h('label', { class: 'addrow' }, ic('plus', 'ic--s'), h('input', { type: 'text', placeholder: 'Добавить дело', 'aria-label': 'Добавить дело', 'data-add': 'pool' })))); return; }
    tl.append(h('details', { class: 'grp', 'data-g': g.id, open: groupOpen[g.id] },
      h('summary', {}, node, h('span', { class: 'grp__t' }, g.t, g.s ? h('small', {}, g.s) : null), h('span', { class: 'cnt cnt--soft' }, items.length), ic('chev-d', 'ic--s')),
      h('div', { class: 'grp__list' }, items.map(t => poolRow(t)))));
  });
  if (!pool.length) sec.append(h('p', { class: 'lbl' }, 'Под фильтр ничего не подошло'));
  root.append(sec);
}

/* ---------- Месяц ---------- */
const timeAt = (t, i) => t.dayTimes ? (t.dayTimes[i]?.time ?? null) : t.endDay != null ? (i === t.day ? t.time : null) : t.time;
const monthChip = (t, i) => {
  const multi = t.endDay != null, time = timeAt(t, i);
  return h('button', { class: 'mt', type: 'button', 'data-id': t.id, 'data-from': i, 'data-st': stateOf(t), 'data-span': multi ? t.id : null, draggable: 'true', 'aria-haspopup': 'dialog', title: t.title },
    time ? h('span', { class: 'mt__t' }, time) : null, h('span', { class: 'mt__x' }, t.title), multi ? h('span', { class: 'mt__n' }, (i - t.day + 1) + '/' + (t.endDay - t.day + 1)) : null);
};
function renderMonth() {
  const first = monthFirst(monthAt), last = monthLast(monthAt), gs = startOfWeek(first), ge = startOfWeek(last) + 6, mk = monthOf(monthAt);
  const list = tasks.filter(t => t.day != null && t.day <= ge && (t.endDay ?? t.day) >= gs && matchesWeekCategory(taskCategory(t)));
  const out = [h('div', { class: 'mhd', 'aria-hidden': 'true' }, DOW.map(d => h('span', {}, d)))];
  for (let ws = gs; ws <= ge; ws += 7) {
    const row = h('div', { class: 'mw' });
    for (let c = 0; c < 7; c++) {
      const i = ws + c, date = dateAt(i), today = i === actualToday;
      const day = list.filter(t => t.day <= i && (t.endDay ?? t.day) >= i).map(t => ({ t, m: timeAt(t, i) ? toMin(timeAt(t, i)) : 0 }))
        .sort((x, y) => (x.m || 1e4) - (y.m || 1e4) || Number(x.t.done) - Number(y.t.done) || x.t.id - y.t.id);
      row.append(h('div', { class: ['md', today && 'is-today', i < actualToday && 'is-past', monthOf(i) !== mk && 'is-out'].filter(Boolean).join(' '), 'data-day': i, style: `grid-column:${c + 1}`, role: 'group', 'aria-label': `${DOWF[c]}, ${dateLabelAt(i)}` },
        h('button', { class: 'md__n', type: 'button', 'data-open-day': i, 'aria-label': 'Открыть неделю: ' + dateLabelAt(i) }, date.getUTCDate() === 1 ? shortDate.format(date) : String(date.getUTCDate())),
        i >= actualToday ? h('button', { class: 'md__add', type: 'button', 'data-add-day': i, 'aria-label': 'Добавить дело: ' + dateLabelAt(i), title: 'Добавить дело' }, ic('plus', 'ic--s')) : null,
        h('div', { class: 'md__list' }, day.filter(x => x.m).map(x => monthChip(x.t, i)), day.some(x => x.m) && day.some(x => !x.m) ? h('div', { class: 'md__sep', 'aria-hidden': 'true' }) : null, day.filter(x => !x.m).map(x => monthChip(x.t, i)))));
    }
    out.push(row);
  }
  $('#month').replaceChildren(...out);
}
const monthEl = $('#month');
let madd = null;
function closeAdd() { if (!madd) return; madd.f.remove(); madd.b.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', madd.out, true); madd = null; }
function openAdd(b) {
  if (madd && madd.b === b) return closeAdd();
  closeAdd(); hidePeek();
  const day = +b.dataset.addDay; let mode = 'new', pick = null;
  const input = h('input', { class: 'inp', type: 'text', maxlength: 200, placeholder: 'Что сделать?', 'aria-label': 'Название дела, ' + dateLabelAt(day) });
  const find = h('input', { class: 'inp', type: 'search', placeholder: 'Найти задачу', 'aria-label': 'Найти существующую задачу' });
  const list = h('div', { class: 'madd__list', role: 'listbox', 'aria-label': 'Существующие задачи' });
  const ok = h('button', { class: 'btn btn--ink', type: 'submit' }, 'Добавить');
  const seg = h('div', { class: 'seg madd__seg', role: 'group', 'aria-label': 'Что добавить' });
  const pool = () => tasks.filter(t => t.day == null);
  const drawList = () => {
    const q = find.value.trim().toLowerCase(), rows = pool().filter(t => !q || t.title.toLowerCase().includes(q) || (t.p && PRJ[t.p].toLowerCase().includes(q)));
    list.replaceChildren(...(rows.length ? rows.map(t => h('button', { class: 'madd__o', type: 'button', role: 'option', 'aria-selected': String(pick === t.id), onclick: () => { pick = t.id; drawList(); sync(); } }, t.p ? h('small', {}, PRJ[t.p]) : null, h('span', {}, t.title))) : [h('p', { class: 'madd__e' }, 'Ничего не нашлось')]));
  };
  const sync = () => {
    $$('button', seg).forEach(x => x.setAttribute('aria-pressed', String(x.dataset.m === mode)));
    input.hidden = mode !== 'new'; find.hidden = list.hidden = mode !== 'link';
    ok.textContent = mode === 'new' ? 'Добавить' : 'Поставить в этот день'; ok.disabled = mode === 'link' && pick == null;
    place();
  };
  [['new', 'Новое дело'], ['link', 'Из задач']].forEach(([m, l]) => seg.append(h('button', { type: 'button', 'data-m': m, onclick: () => { mode = m; sync(); (m === 'new' ? input : find).focus(); } }, l)));
  const f = h('form', { class: 'madd', role: 'dialog', 'aria-label': 'Добавить в день' }, h('p', {}, dateLabelAt(day)), seg, input, find, list, ok);
  f.addEventListener('submit', e => {
    e.preventDefault();
    if (mode === 'new') { const v = input.value; closeAdd(); addTask(v, day); return; }
    const t = byId(pick); if (!t) return; closeAdd(); moveTo(t, day); render(); toast('«' + t.title + '» · ' + dateLabelAt(day));
  });
  f.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); const bb = madd.b; closeAdd(); bb.focus(); } });
  const out = e => { if (!f.contains(e.target) && !b.contains(e.target)) closeAdd(); };
  const place = () => {
    const r = b.getBoundingClientRect(), w = f.offsetWidth, hh = f.offsetHeight;
    f.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + 'px';
    f.style.top = (r.bottom + 6 + hh > innerHeight - 8 ? Math.max(8, r.top - 6 - hh) : r.bottom + 6) + 'px';
  };
  document.addEventListener('pointerdown', out, true);
  document.body.append(f); madd = { f, b, out };
  b.setAttribute('aria-expanded', 'true');
  drawList(); find.addEventListener('input', drawList); sync(); input.focus();
}
monthEl.addEventListener('click', e => {
  const ad = e.target.closest('[data-add-day]'); if (ad) { openAdd(ad); return; }
  const go = e.target.closest('[data-open-day]');
  const cell = e.target.closest('.md');
  if (go || (narrow.matches && cell)) { viewStart = startOfWeek(+(go ? go.dataset.openDay : cell.dataset.day)); setView('week'); return; }
  const el = e.target.closest('.mt'); if (!el) return;
  const t = byId(el.dataset.id);
  if (peekId === t.id) hidePeek(); else { showPeek(t, el); el.classList.add('is-open'); }
});
const linkMonth = id => $$('.mt[data-span]', monthEl).forEach(x => x.classList.toggle('is-linked', id != null && x.dataset.span === id));
monthEl.addEventListener('pointerover', e => { if (e.pointerType !== 'touch') linkMonth(e.target.closest('.mt')?.dataset.span ?? null); });
monthEl.addEventListener('pointerleave', () => linkMonth(null));
monthEl.addEventListener('dragstart', e => {
  const el = e.target.closest?.('.mt'); if (!el) return;
  dragging = { id: el.dataset.id, from: el.dataset.from != null ? +el.dataset.from : null };
  e.dataTransfer.setData('text/plain', 'task'); e.dataTransfer.effectAllowed = 'move'; el.classList.add('is-drag'); hidePeek();
});
monthEl.addEventListener('dragover', e => {
  const cell = e.target.closest('.md'); if (!dragging || !cell) return;
  e.preventDefault(); $$('.is-drop', monthEl).forEach(x => x !== cell && x.classList.remove('is-drop')); cell.classList.add('is-drop');
});
monthEl.addEventListener('drop', e => {
  const cell = e.target.closest('.md'); if (!dragging || !cell) return;
  e.preventDefault();
  const t = byId(dragging.id); if (!t) return;
  const target = +cell.dataset.day, destination = t.day == null ? target : t.day + target - (dragging.from ?? t.day);
  if (t.endDay != null && t.dayTimes) { const delta = destination - t.day; t.dayTimes = Object.fromEntries(Object.entries(t.dayTimes).map(([k, v]) => [Number(k) + delta, v])); }
  moveTo(t, destination); dragging = null; render();
  toast(`«${t.title}» · ${dateLabelAt(destination)}`);
});

/* ---------- Действия ---------- */
function syncView() {
  const m = view === 'month';
  $('.week-wrap').hidden = m; $('#strip').hidden = m; $('#monthWrap').hidden = !m; $('#load').hidden = m || !loadOn; $('#loadToggle').hidden = m;
  $$('[data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
}
const renderView = () => view === 'month' ? renderMonth() : renderWeek();
function render() { hidePeek(); renderPeriod(); syncView(); renderView(); renderSide(); renderLoad(); if (stats.open) fillStats(); }
function toPool(t) { t.day = null; t.endDay = null; t.time = null; t.g = GRP[t.p || 'none']; t.left = t.dur ? fmtDur(t.dur) : ''; }
function moveTo(t, day) { if (t.endDay != null) t.endDay += day - t.day; t.day = day; if (t.g) { t.left = ''; t.g = null; } }
function removeTask(t) {
  const snap = { day: t.day, endDay: t.endDay, time: t.time, g: t.g, left: t.left };
  toPool(t); render(); hidePeek();
  toast('Убрано из календаря: ' + t.title, { label: 'Вернуть', fn: () => { Object.assign(t, snap); render(); } });
}
function addTask(title, day) {
  const v = title.trim().slice(0, 200); if (!v) return;
  if (day === 'pool') tasks.push(T(v, { g: 'g4' })); else tasks.push(T(v, { day: +day, category: weekCategory === 'all' ? null : weekCategory }));
  render();
}

/* ---------- Карточка дела ---------- */
const peek = $('#peek'); let peekId = null;
function hidePeek() { peek.hidden = true; peekId = null; $('.is-open:is(.t, .mt, .ms)')?.classList.remove('is-open'); }
function showPeek(t, anchor) {
  $('.is-open:is(.t, .mt, .ms)')?.classList.remove('is-open'); peekId = t.id;
  const facts = [];
  const dateLabel = t.endDay == null ? weekdayAt(t.day) + ', ' + dateLabelAt(t.day) : shortDate.formatRange(new Date(iso(t.day)), new Date(iso(t.endDay)));
  const spanned = t.endDay != null;
  facts.push(h('li', {}, ic('clock', 'ic--s'), dateLabel + (!spanned && t.time ? ' · ' + t.time + (t.dur ? '–' + endTime(t.time, t.dur) : '') : '') + (!spanned && t.dur ? ' · ' + fmtDur(t.dur) : '')));
  if (spanned) for (let d = t.day; d <= t.endDay; d++) { const r = slotRange(t, d); if (r) facts.push(h('li', {}, ic('clock', 'ic--s'), weekdayAt(d) + ', ' + shortDate.format(dateAt(d)) + ' · ' + r)); }
  if (t.rep) facts.push(h('li', {}, ic('repeat', 'ic--s'), 'Повтор: ' + t.rep));
  if (t.flag) facts.push(h('li', { class: t.flag === 'urgent' ? 'is-red' : 'is-ink' }, h('span', { class: 'flag flag--' + (t.flag === 'urgent' ? 'urgent' : 'imp') }, PRIORITY_LABELS[t.flag])));
  if (isMissed(t)) facts.push(h('li', { class: 'is-red' }, ic('x', 'ic--s'), 'Не сделано' + (t.moved ? ', переносилась ' + t.moved + ' раза' : '')));
  const day = Number(anchor.closest?.('.day')?.dataset.day ?? anchor.dataset?.from ?? t.day), slot = slotOf(t, day);
  const reopen = () => { const c = $(`.day[data-day="${day}"] .t[data-id="${t.id}"]`) || $(`.mt[data-id="${t.id}"][data-from="${day}"]`) || $(`.mt[data-id="${t.id}"]`); if (c) { showPeek(t, c); c.classList.add('is-open'); } };
  const durs = [15, 30, 45, 60, 90, 120, 180, 240]; if (slot.dur && !durs.includes(slot.dur)) durs.push(slot.dur); durs.sort((a, b) => a - b);
  const timeIn = h('input', { class: 'inp', type: 'time', value: slot.time || '', 'aria-label': 'Время начала' });
  const durSel = h('select', { class: 'sel', 'aria-label': 'Длительность' }, h('option', { value: '', selected: slot.dur == null }, 'Не задана'), durs.map(m => h('option', { value: m, selected: slot.dur === m }, fmtDur(m))));
  const commit = () => {
    let time = timeIn.value || null;
    if (spanned && !time) { timeIn.value = slot.time || ''; return; }
    let dur = durSel.value ? Number(durSel.value) : null;
    if (time && dur) dur = Math.min(dur, 1440 - toMin(time));
    setSlot(t, day, time, dur);
    render();
    const c = $(`.day[data-day="${day}"] .t[data-id="${t.id}"]`);
    if (c) { showPeek(t, c); c.classList.add('is-open'); }
  };
  timeIn.addEventListener('change', commit); durSel.addEventListener('change', commit);
  const editBox = h('div', { class: 'peek__edit' }, h('label', {}, 'Время', timeIn), h('label', {}, 'Длительность', durSel), h('button', { class: 'ibtn peek__cfg', type: 'button', 'aria-label': 'Подробные настройки', title: 'Подробные настройки', onclick: () => openWhen(t) }, ic('timeset')));
  const cat = taskCategory(t);
  const catBox = h('div', { class: 'peek__grp' }, h('span', {}, 'Группа'), h('div', { class: 'chips', role: 'group', 'aria-label': 'Группа' },
    [['work', 'Работа'], ['sport', 'Спорт'], ['other', 'Другое']].map(([v, l]) => h('button', { class: 'chip', type: 'button', 'data-g': v, 'aria-pressed': String(cat === v), onclick: () => {
      t.category = v; render(); reopen();
    } }, l))));
  const SD = [['none', 'Без статуса'], ['in_progress', 'В работе'], ['paused', 'Пауза'], ['done', 'Готово']];
  const curSt = () => t.done ? 'done' : (t.s || 'none');
  const stBox = h('div', { class: 'peek__grp' }, h('span', {}, 'Статус'), h('div', { class: 'chips', role: 'group', 'aria-label': 'Статус' },
    SD.map(([k, l]) => h('button', { class: 'chip', type: 'button', 'data-k': k, 'aria-pressed': String(curSt() === k), onclick: ev => {
      const apply = (stop = false) => {
        t.done = k === 'done'; if (k !== 'done') t.s = k; else if (stop) t.rep = null;
        render(); reopen();
        toast(k === 'done' ? 'Отмечено выполненным: «' + t.title + '»' : 'Статус: ' + l.toLowerCase() + ' · «' + t.title + '»');
      };
      if (curSt() === k) return;
      if (k === 'done' && t.rep) showMenu(ev.currentTarget, [['Сделано сегодня', 'только этот день', () => apply()], ['Задача готова', 'больше не повторять', () => apply(true)]]);
      else apply();
    } }, h('span', { class: 'dot', 'data-s': k }), l))));
  peek.replaceChildren(
    h('div', { class: 'peek__t' }, t.title),
    h('div', { class: 'peek__p' }, t.p ? [h('span', { class: 'dot', 'data-s': t.s }), PRJ[t.p]] : 'Дело без проекта'),
    h('ul', {}, facts),
    editBox,
    stBox,
    catBox,
    h('div', { class: 'peek__a' },
      t.p ? h('button', { class: 'sbtn', type: 'button', onclick: () => toast('Откроется задача «' + t.title + '»') }, 'Открыть') : null,
      t.p ? h('button', { class: 'sbtn', type: 'button', onclick: () => toast('Фокус-сессия: ' + t.title) }, 'Фокус') : null,
      h('button', { class: 'sbtn sbtn--danger', type: 'button', onclick: () => removeTask(t) }, 'Убрать из календаря')));
  peek.hidden = false;
  const r = anchor.getBoundingClientRect(), pw = peek.offsetWidth, ph = peek.offsetHeight;
  let x = r.right + 8, y = r.top;
  if (r.width > innerWidth / 2) { x = r.left; y = r.bottom + 8; if (y + ph > innerHeight - 8) y = r.top - ph - 8; }
  else if (x + pw > innerWidth - 8) x = r.left - pw - 8;
  x = Math.max(8, Math.min(x, innerWidth - pw - 8));
  y = Math.max(8, Math.min(y, innerHeight - ph - 8));
  peek.style.left = x + 'px'; peek.style.top = y + 'px';
}

const week = $('#week');
week.addEventListener('pointerover', e => {
  if (e.pointerType === 'touch') return;
  const card = e.target.closest('.t');
  if (!card || card.contains(e.relatedTarget)) return;
  hoverSpan = card.dataset.span ?? null;
  applyLinkedState();
});
week.addEventListener('pointerout', e => {
  const card = e.target.closest('.t');
  if (!card || card.contains(e.relatedTarget)) return;
  hoverSpan = null;
  applyLinkedState();
});
week.addEventListener('focusin', e => { focusSpan = e.target.matches(':focus-visible') ? e.target.closest('.t')?.dataset.span ?? null : null; applyLinkedState(); });
week.addEventListener('focusout', e => { focusSpan = e.relatedTarget?.closest?.('.t')?.dataset.span ?? null; applyLinkedState(); });
week.addEventListener('click', e => {
  const button = e.target.closest('.t__btn, .t__tick');
  if (!button) return;
  const card = button.closest('.t'), t = byId(card.dataset.id);
  if (button.matches('.t__btn')) {
    if (peekId === t.id) hidePeek();
    else { showPeek(t, card); card.classList.add('is-open'); }
    return;
  }
  hidePeek();
  const finish = (done, stopRepeat = false) => {
    t.done = done;
    if (stopRepeat) t.rep = null;
    const day = card.closest('.day').dataset.day;
    render();
    if (e.detail === 0) $(`.day[data-day="${day}"] .t[data-id="${t.id}"] .t__tick`)?.focus({ preventScroll: true });
  };
  if (t.rep && !t.done) return showMenu(button, [['Сделано сегодня', 'только этот день', () => finish(true)], ['Задача готова', 'больше не повторять', () => finish(true, true)]]);
  finish(!t.done);
});
week.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.matches('.add input')) addTask(e.target.value, e.target.dataset.add);
});
document.addEventListener('click', e => {
  if (e.target.isConnected && !e.target.closest('.t__btn, .mt, .ms, #peek, #menu, .t__tick, dialog, .toast') && peekId != null) hidePeek();
  if (!e.target.closest('#menu, .t__tick')) $('#menu').hidden = true;
  if (!e.target.closest('#legend, #legendBtn')) setLegend(false);
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  hidePeek(); $('#menu').hidden = true; setLegend(false);
  if (narrow.matches) setNav(false);
});

function showMenu(anchor, items) {
  const m = $('#menu'); m.replaceChildren(...items.map(([a, b, fn]) => h('button', { type: 'button', onclick: () => { m.hidden = true; fn(); } }, a, h('small', {}, b))));
  m.hidden = false; const r = anchor.getBoundingClientRect(); m.style.left = Math.max(8, Math.min(r.left, innerWidth - 236)) + 'px'; m.style.top = Math.min(r.bottom + 6, innerHeight - m.offsetHeight - 8) + 'px';
}

/* ---------- Перетаскивание ---------- */
let dragging = null;
const mark = h('div', { class: 'dropmark' }, h('span'));
const dropDay = e => { const z = e.target.closest?.('.day'); return z ? +z.dataset.day : null; };
function dropTarget(e) {
  const d = dropDay(e); if (d == null) return null;
  const tl = $('.timeline', $(`.day[data-day="${d}"]`)), r = tl.getBoundingClientRect(), t = byId(dragging.id);
  const dur = (t ? (t.endDay != null ? slotOf(t, dragging.day ?? t.day).dur : t.dur) : null) ?? 45;
  const inTl = e.clientY >= r.top && e.clientY <= r.bottom;
  const minute = inTl ? Math.max(0, Math.min(1440 - dur, snap15(yToMin(e.clientY - (dragging.offY || 0) - r.top)))) : null;
  const fl = $('.flexible', $(`.day[data-day="${d}"]`)).getBoundingClientRect();
  return { d, tl, minute, above: e.clientY >= fl.top && e.clientY < r.top };
}
document.addEventListener('dragstart', e => {
  const el = e.target.closest?.('.t, .pr'); if (!el) return;
  dragging = el.classList.contains('t') ? { id: el.dataset.id, day: Number(el.closest('.day').dataset.day), offY: e.clientY - el.getBoundingClientRect().top } : { id: el.dataset.pid, offY: 0 };
  e.dataTransfer.setData('text/plain', 'task'); e.dataTransfer.effectAllowed = 'move'; el.classList.add('is-drag'); hidePeek();
});
document.addEventListener('dragend', () => { dragging = null; mark.remove(); $$('.is-drag,.is-drop').forEach(x => x.classList.remove('is-drag', 'is-drop')); });
document.addEventListener('dragover', e => {
  const tg = dragging ? dropTarget(e) : null; if (!tg) return; e.preventDefault();
  $$('.is-drop').forEach(x => x.classList.remove('is-drop')); $(`.day[data-day="${tg.d}"]`).classList.add('is-drop');
  if (tg.minute == null) mark.remove();
  else { mark.style.setProperty('--top', timeY(tg.minute) + 'px'); mark.firstChild.textContent = hhmm(tg.minute); if (mark.parentNode !== tg.tl) tg.tl.append(mark); }
});
document.addEventListener('drop', e => {
  const tg = dragging ? dropTarget(e) : null; if (!tg) return; e.preventDefault();
  mark.remove();
  const t = byId(dragging.id); if (!t) return;
  const spanned = t.endDay != null, destination = dragging.day == null ? tg.d : tg.d - (dragging.day - t.day);
  if (spanned && t.dayTimes) { const delta = destination - t.day; t.dayTimes = Object.fromEntries(Object.entries(t.dayTimes).map(([k, v]) => [Number(k) + delta, v])); }
  moveTo(t, destination);
  if (tg.minute != null) setSlot(t, tg.d, hhmm(tg.minute), spanned ? slotOf(t, tg.d).dur ?? null : t.dur);
  else if (tg.above && !spanned && t.time) t.time = null;
  dragging = null; render();
  toast(`«${t.title}» · ${dateLabelAt(destination)}${tg.minute != null ? ' · ' + hhmm(tg.minute) : ''}`);
});

/* ---------- Растягивание карточки ---------- */
week.addEventListener('pointerdown', e => {
  const hd = e.target.closest('.t__rz'); if (!hd) return;
  e.preventDefault(); e.stopPropagation();
  const card = hd.closest('.t'), t = byId(card.dataset.id), day = Number(card.closest('.day').dataset.day), tl = card.closest('.timeline');
  const slot = slotOf(t, day), start0 = toMin(slot.time), end0 = Math.min(1440, start0 + (slot.dur ?? 45)), edge = hd.dataset.rz;
  let ns = start0, ne = end0;
  hidePeek(); card.draggable = false; card.classList.add('is-resizing'); document.body.style.cursor = 'ns-resize'; hd.setPointerCapture(e.pointerId);
  const move = ev => {
    const m = snap15(yToMin(ev.clientY - tl.getBoundingClientRect().top));
    if (edge === 'bottom') ne = Math.max(start0 + 15, Math.min(1440, m)); else ns = Math.min(end0 - 15, Math.max(0, m));
    card.style.setProperty('--top', timeY(ns) + 'px'); card.style.setProperty('--height', (timeY(ne) - timeY(ns)) + 'px');
    const w = card.querySelector('.t__when'); if (w) w.textContent = hhmm(ns) + '–' + hhmm(ne);
  };
  const up = () => {
    hd.removeEventListener('pointermove', move); hd.removeEventListener('pointerup', up); hd.removeEventListener('pointercancel', up);
    document.body.style.cursor = ''; card.draggable = true; card.classList.remove('is-resizing');
    if (ns !== start0 || ne !== end0) { setSlot(t, day, hhmm(ns), ne - ns); render(); }
  };
  hd.addEventListener('pointermove', move); hd.addEventListener('pointerup', up); hd.addEventListener('pointercancel', up);
});

/* ---------- Правая колонка: события ---------- */
const sideEl = $('#side'), sideBtn = $('#sideToggle');
let mobileCalendarScroll = 0;
function setSide(on) {
  const wasOpen = sideEl.hasAttribute('data-open');
  if (narrow.matches && on && !wasOpen) mobileCalendarScroll = window.scrollY;
  sideEl.toggleAttribute('data-open', on);
  sideBtn.setAttribute('aria-pressed', String(on));
  sideBtn.setAttribute('aria-expanded', String(on));
  sideEl.inert = !on;
  if (narrow.matches && on !== wasOpen) window.scrollTo(0, on ? 0 : mobileCalendarScroll);
}
sideBtn.addEventListener('click', () => setSide(!sideEl.hasAttribute('data-open')));
$('#sideIn').addEventListener('click', e => {
  if (e.target.closest('#sideClose')) { setSide(false); sideBtn.focus({ preventScroll: true }); return; }
  const mv = e.target.closest('[data-mv]');
  if (mv) {
    const row = mv.closest('.mi'), to = mv.dataset.mv; let t = row.dataset.id ? byId(row.dataset.id) : null;
    if (to === 'drop') { if (t) { toPool(t); render(); } return; }
    const d = actualToday + (to === 'tomorrow' ? 1 : 0);
    if (t) { moveTo(t, d); t.moved++; } else { overdue = overdue.filter(o => o.id !== row.dataset.oid); tasks.push(T(row.querySelector('.mi__title').textContent, { day: d })); }
    if (view !== 'day' && (d < viewStart || d > viewStart + 6)) viewStart = startOfWeek(d);
    render(); toast('Поставлено на ' + (to === 'today' ? 'сегодня' : 'завтра')); return;
  }
  const wb = e.target.closest('[data-when]'); if (wb) { openWhen(byId(wb.closest('.pr').dataset.pid)); return; }
  const fbn = e.target.closest('#fltBtn'); if (fbn) { flt.open = !flt.open; $('#flt').hidden = !flt.open; fbn.setAttribute('aria-pressed', String(flt.open)); return; }
  const chip = e.target.closest('.chip'); if (chip) { flt.s[chip.dataset.st] = !flt.s[chip.dataset.st]; renderSide(); return; }
  const go = e.target.closest('[data-stub]'); if (go) toast('Откроется задача');
});
$('#sideIn').addEventListener('change', e => { if (e.target.id === 'fltP') { flt.p = e.target.value; renderSide(); } });
$('#sideIn').addEventListener('toggle', e => { if (e.target.dataset?.g) groupOpen[e.target.dataset.g] = e.target.open; }, true);
$('#sideIn').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.addrow input')) addTask(e.target.value, 'pool'); });

/* ---------- Фильтр и переходы ---------- */
$('#weekFilter').addEventListener('click', e => {
  const button = e.target.closest('[data-category]');
  if (!button) return;
  const category = button.dataset.category;
  weekCategory = weekCategory === category ? 'all' : category;
  $$('[data-category]', e.currentTarget).forEach(item => item.setAttribute('aria-pressed', String(item.dataset.category === weekCategory)));
  hidePeek();
  renderView();
});
$('#prev').addEventListener('click', () => { if (view === 'month') monthAt = monthFirst(monthAt) - 1; else if (view === 'day') setDay(dayAt - 1); else viewStart -= 7; render(); });
$('#next').addEventListener('click', () => { if (view === 'month') monthAt = monthLast(monthAt) + 1; else if (view === 'day') setDay(dayAt + 1); else viewStart += 7; render(); });
$('#today').addEventListener('click', () => { if (view === 'month') monthAt = actualToday; else if (view === 'day') setDay(actualToday); else viewStart = startOfWeek(actualToday); render(); });
$('#load').addEventListener('click', e => {
  const g = e.target.closest('[data-go]');
  if (g) return goDay(g.dataset.go);
  if (e.target.closest('[data-side]')) {
    if (sideEl.hasAttribute('data-open')) setSide(false);
    else { setSide(true); $('#miss-t')?.scrollIntoView({block: 'nearest', behavior: 'smooth'}); }
  }
});
$('#strip').addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g) goDay(g.dataset.go); });
const loadBtn = $('#loadToggle');
function setLoad(on) {
  loadOn = on; $('#load').hidden = !on || view === 'month';
  const t = on ? 'Скрыть статистику' : 'Показать статистику';
  loadBtn.querySelector('span').textContent = t;
  loadBtn.querySelector('use').setAttribute('href', on ? '#i-chart' : '#i-chart-off');
  store.set('planner.stats', on ? '1' : '0');
}
loadBtn.addEventListener('click', () => setLoad($('#load').hidden));
{ const sv = store.get('planner.stats'); setLoad(matchMedia('(max-width:760px)').matches || sv !== '0'); }
function setView(v) {
  if (v === view) return;
  if (v === 'month') monthAt = view === 'day' ? dayAt : actualToday >= viewStart && actualToday <= viewStart + 6 ? actualToday : viewStart + 3;
  else {
    const f = monthFirst(monthAt), l = monthLast(monthAt);
    if (view === 'month' && (viewStart + 6 < f || viewStart > l)) viewStart = startOfWeek(actualToday >= f && actualToday <= l ? actualToday : f);
    if (v === 'day') setDay(view === 'month' ? (actualToday >= f && actualToday <= l ? actualToday : f) : actualToday >= viewStart && actualToday <= viewStart + 6 ? actualToday : viewStart);
  }
  view = v; store.set('view', v); render();
}
$$('[data-view]').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
function setLegend(on) { $('#legend').hidden = !on; $('#legendBtn').setAttribute('aria-expanded', String(on)); }
$('#legendBtn').addEventListener('click', () => setLegend($('#legend').hidden));

/* ---------- Окно «Когда» ---------- */
const dlg = $('#when'); let wt = null, wdur = null;
const DURS = [[15, '15 мин'], [30, '30 мин'], [60, '1 ч'], [120, '2 ч'], [240, '4 ч'], ['own', 'Своё']];
const wdurBox = $('#w-dur');
DURS.forEach(([v, l]) => wdurBox.append(h('button', { class: 'chip', type: 'button', 'data-d': v, 'aria-pressed': 'false' }, l)));
DOW.forEach((d, i) => $('#w-wdc').append(h('button', { class: 'chip', type: 'button', 'data-i': i, 'aria-pressed': 'false' }, d)));
function setDur(v) { wdur = v; $$('.chip', wdurBox).forEach(c => c.setAttribute('aria-pressed', String(c.dataset.d === String(v)))); $('#w-own').hidden = v !== 'own'; }
wdurBox.addEventListener('click', e => { const c = e.target.closest('.chip'); if (c) setDur(c.dataset.d === 'own' ? 'own' : +c.dataset.d); });
$('#w-wdc').addEventListener('click', e => { const c = e.target.closest('.chip'); if (c) c.setAttribute('aria-pressed', String(c.getAttribute('aria-pressed') !== 'true')); });
function syncRep() { const v = $('#w-rep').value; $('#w-wd').hidden = v !== 'wd'; $('#w-n').hidden = !['nd', 'nw'].includes(v); $('#w-until').hidden = v === 'none'; }
$('#w-rep').addEventListener('change', syncRep);
function openWhen(t) {
  wt = t; hidePeek();
  $('#w-title').textContent = 'Когда: «' + t.title + '»';
  $('#w-del').hidden = t.day == null;
  $('#w-date').value = iso(t.day ?? (actualToday >= viewStart && actualToday <= viewStart + 6 ? actualToday : viewStart)); $('#w-time').value = t.time || ''; $('#w-to').value = t.endDay == null ? '' : iso(t.endDay);
  $('#w-to').setCustomValidity('');
  $('#w-to').closest('details').open = t.endDay != null;
  setDur(t.dur == null ? null : DURS.some(d => d[0] === t.dur) ? t.dur : 'own'); $('#w-own').value = t.dur && !DURS.some(d => d[0] === t.dur) ? t.dur : '';
  const r = t.rep || ''; $('#w-rep').value = !r ? 'none' : r === 'каждый день' ? 'day' : r.includes(',') || DOW.some(d => d.toLowerCase() === r) ? 'wd' : r.startsWith('каждую') ? 'nw' : 'none';
  $$('#w-wdc .chip').forEach((c, i) => c.setAttribute('aria-pressed', String(r.split(', ').includes(DOW[i].toLowerCase()))));
  syncRep(); dlg.showModal();
}
$('#w-cancel').addEventListener('click', () => dlg.close());
$('#w-del').addEventListener('click', () => { dlg.close(); removeTask(wt); });
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
$('#wf').addEventListener('input', () => $('#w-to').setCustomValidity(''));
$('#wf').addEventListener('submit', e => {
  e.preventDefault();
  const i = dayIndex($('#w-date').value), to = $('#w-to');
  const end = to.value ? dayIndex(to.value) : i;
  if (end < i) {
    to.setCustomValidity('Конец задачи должен быть не раньше начала');
    to.reportValidity();
    return;
  }
  const fromPool = wt.day == null;
  wt.endDay = end > i ? end : null;
  wt.time = $('#w-time').value || null;
  if (wt.time || wdur) wt.dayTimes = null;
  wt.dur = wdur === 'own' ? (parseInt($('#w-own').value, 10) || null) : wdur;
  const v = $('#w-rep').value, nv = $('#w-nv').value;
  wt.rep = v === 'none' ? null : v === 'day' ? 'каждый день' : v === 'wd' ? ($$('#w-wdc .chip[aria-pressed=true]').map(c => DOW[c.dataset.i].toLowerCase()).join(', ') || null) : v === 'nd' ? 'раз в ' + nv + ' дн.' : v === 'nw' ? 'раз в ' + nv + ' нед.' : v === 'mo' ? 'каждый месяц' : 'каждый год';
  dlg.close();
  wt.day = i;
  if (wt.g) { wt.g = null; wt.left = ''; }
  if (view === 'day') setDay(i); else viewStart = startOfWeek(i);
  if (view === 'month' && monthOf(i) !== monthOf(monthAt)) monthAt = i;
  render();
  if (fromPool) toast(`«${wt.title}» · ${dateLabelAt(i)}`);
});

/* ---------- Статистика недели ---------- */
const stats = $('#stats'); const dismissed = new Set();
const demoWait = [{ p: 'len', t: 'Вёрстка страницы услуг ждёт утверждённых текстов' }];
function statsData() {
  const inWeek = i => i != null && i >= viewStart && i <= viewStart + 6;
  const done = tasks.filter(t => t.done && inWeek(t.day)).sort((a, b) => b.day - a.day);
  const again = tasks.filter(t => inWeek(t.day) && t.moved >= 2 && !dismissed.has(t.id));
  const near = d => d >= viewStart && d <= viewStart + 13;
  const dls = [...Object.entries(DUES).flatMap(([d, a]) => a.map(x => ({ t: x.t, d: +d }))), ...tasks.filter(t => t.dd).map(t => ({ t: t.title, d: t.dd - 16 }))].filter(x => near(x.d)).sort((a, b) => a.d - b.d);
  return { done, again, dls };
}
function fillStats() {
  const { done, again, dls } = statsData(), b = $('#stBody'); b.replaceChildren();
  const WAIT = viewStart === 0 ? demoWait : [];
  const card = (icon, title, n, kids, warn) => h('section', { class: 'sc' + (warn ? ' sc--warn' : '') }, h('div', { class: 'sc__h' }, ic(icon), h('h3', {}, title), h('span', { class: 'cnt' }, n)), kids);
  const empty = txt => h('p', {}, txt);
  const rows = a => a.length ? a.map(x => h('div', { class: 'sr2' }, h('span', {}, x.t), h('span', { class: 'd' }, dateLabelAt(x.d)))) : empty('Пока ничего');
  const againEl = again.length ? again.map(t => h('div', { class: 'sx' },
    h('div', { class: 'sx__t' }, h('span', {}, t.title), h('span', { class: 'sx__b' }, '×' + t.moved)),
    h('div', { class: 'sx__p' }, t.p ? PRJ[t.p] : 'Дело'),
    h('div', { class: 'sx__a' },
      h('button', { class: 'sbtn sbtn--ink', type: 'button', onclick: () => { stats.close(); openWhen(t); } }, ic('clock', 'ic--s'), 'Перенести'),
      h('button', { class: 'sbtn', type: 'button', onclick: () => toast('Откроется выбор оценки') }, 'Изменить оценку'),
      h('button', { class: 'sbtn', type: 'button', onclick: () => removeTask(t) }, 'Отложить'),
      h('button', { class: 'ibtn', type: 'button', 'aria-label': 'Скрыть', title: 'Скрыть', onclick: () => { dismissed.add(t.id); fillStats(); } }, ic('x', 'ic--s'))))) : empty('Повторных переносов нет');
  b.append(h('div', { class: 'st__range' }, ic('calendar'), weekLabel(), h('small', {}, 'Сроки до ' + dateLabelAt(viewStart + 13))),
    h('div', { class: 'st__cols' },
      h('div', { class: 'st__col' }, card('check', 'Завершено', done.length, rows(done.map(t => ({ t: t.title, d: t.day })))), card('calendar', 'Ближайшие сроки', dls.length, rows(dls))),
      h('div', { class: 'st__col' }, card('repeat', 'Повторные переносы', again.length, againEl, again.length > 0), card('link', 'Проекты ждут', WAIT.length, WAIT.map(w => h('p', {}, h('a', { href: '#', onclick: e => { e.preventDefault(); toast('Откроется проект'); } }, PRJ[w.p]), h('br'), w.t))))));
}
function copyStats() {
  const { done, again, dls } = statsData();
  const md = ['# Статистика недели, ' + weekLabel(), '', `## Завершено (${done.length})`, ...done.map(t => `- ${t.title}, ${dateLabelAt(t.day)}`), '', `## Повторные переносы (${again.length})`, ...again.map(t => `- ${t.title} ×${t.moved}`), '', `## Ближайшие сроки (${dls.length})`, ...dls.map(x => `- ${x.t}, ${dateLabelAt(x.d)}`)].join('\n');
  try { navigator.clipboard.writeText(md).then(() => toast('Скопировано как текст'), () => toast('Не удалось скопировать')); } catch { toast('Не удалось скопировать'); }
}
document.addEventListener('click', e => { if (e.target.closest('[data-stats]')) { fillStats(); stats.showModal(); } });
$('#stClose').addEventListener('click', () => stats.close());
$('#stCopy').addEventListener('click', copyStats);
stats.addEventListener('click', e => { if (e.target === stats) stats.close(); });

/* ---------- Старт ---------- */
setSide(false);
if (hash === '#side') setSide(true);
render();
setInterval(refreshClock, 15000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshClock(); });
})();
