// Страница «Календарь» (шаг 10.5, макет calendar.*; ТЗ, 11.3 и 11.8). Данные — GET /calendar (дни с блоками, сроками и
// «Не сделано») и GET /calendar/pool («Не распределено»); правки — маршруты блоков, задач и дел. Всё, что меняет блоки,
// после ответа сервера перечитывает период целиком: раскладку считает calendar-view.js.
import { api, config, BLOCKS_EVENT } from './api.js';
import { toast } from './toast.js';
import { STATUSES, FLAGS, count } from './text.js';
import { choose, confirmDialog, inputDialog } from './dialog.js';
import { whenDialog } from './when.js';
import { addDays, weekdayOf, dateText, minutesLabel, clockLabel, repeatLabel, hoursToMinutes, minutesToHours } from './calendar-text.js';
import * as V from './calendar-view.js';
import { initWizard } from './wizard.js';
import { createPeek } from './calendar-peek.js';
import { createAdd } from './calendar-add.js';
import { dueDay } from './add-state.js';

const NS = 'http://www.w3.org/2000/svg';
const DOW = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const DOWF = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const MONTHS_SHORT = ['янв.', 'февр.', 'мар.', 'апр.', 'мая', 'июн.', 'июл.', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.'];
const KEY_VIEW = 'office-cal-view';
const KEY_DIR = 'office-cal-day-dir';
const KEY_STATS = 'office-cal-stats';
const KEY_SIDE = 'office-cal-side';
const KEY_POOL = 'office-cal-pool-open';
const KEY_DISMISS = 'office-cal-dismissed';
const KEY_FOCUS = 'office-focus-min';
const PRIO = { do: 'Сначала', quick: 'Затем', plan: 'Потом', drop: 'Можно отложить' };

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const phone = matchMedia('(max-width: 760px)');

function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  kids.flat(Infinity).forEach((c) => {
    if (c === null || c === undefined || c === false) return;
    e.append(c.nodeType ? c : document.createTextNode(String(c)));
  });
  return e;
}

function sv(tag, attrs = {}, ...kids) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined && v !== false) e.setAttribute(k, String(v));
  kids.flat(Infinity).forEach((c) => {
    if (c === null || c === undefined || c === false) return;
    e.append(c.nodeType ? c : document.createTextNode(String(c)));
  });
  return e;
}

function ic(name, cls = '') {
  const s = sv('svg', { class: `icon${cls ? ` ${cls}` : ''}`, 'aria-hidden': 'true', focusable: 'false' });
  s.append(sv('use', { href: `#i-${name}` }));
  return s;
}

const store = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {
      // Память браузера недоступна: выбор не запомнится.
    }
  },
};

function readData() {
  try {
    return JSON.parse($('#cal-data')?.textContent || '{}');
  } catch {
    return {};
  }
}

const S = {
  today: config.today,
  view: ['day', 'three', 'month'].includes(store.get(KEY_VIEW)) ? store.get(KEY_VIEW) : 'week',
  dayDir: store.get(KEY_DIR) === 'h' ? 'h' : 'v',
  week: null,
  day: null,
  month: null,
  cat: 'all',
  imp: false,
  range: null,
  pool: null,
  flt: { project: '', status: { deadline: true, in_progress: true, queued: true, paused: true, none: true, done: true }, open: false },
  q: '',
  qOpen: false,
  loadOn: store.get(KEY_STATS) !== '0',
  mDay: null,
  peek: null,
  menu: null,
  seq: 0,
};
const D = readData();
const catName = new Map((D.categories || []).map((c) => [String(c.id), c.name]));

const dayLabel = (date) => dateText(date, S.today);
const weekDates = () => V.dateRange(S.week, addDays(S.week, 6));
const shownDates = () => (S.view === 'day' ? [S.day] : S.view === 'three' ? V.threeDates(S.day) : weekDates());
const isHoriz = () => S.view === 'day' && S.dayDir === 'h';
const dayOf = (date) => S.range?.days.find((d) => d.date === date) ?? null;
const visible = (target) => V.matchesCategory(target, S.cat) && (!S.imp || V.isImportant(target));
const fmtDur = (m) => minutesLabel(m) || '';
const isRepeat = (b) => Boolean(b.repeat_kind);
const isMulti = (b) => Boolean(b.day_end);
const shortDay = (date) => `${Number(date.slice(8))} ${MONTHS_SHORT[Number(date.slice(5, 7)) - 1]}`;
const titleOf = (b) => b.target?.title ?? '';

function blockById(id, date) {
  for (const d of S.range?.days ?? []) {
    if (date && d.date !== date) continue;
    const b = d.blocks.find((x) => String(x.id) === String(id));
    if (b) return b;
  }
  return null;
}

// ---------- Загрузка ----------

function rangeOf() {
  if (S.view === 'month') return V.monthGrid(S.month);
  // Неделя и день берут две недели: вторая — для «Ближайших сроков» в статистике.
  return { from: S.week, to: addDays(S.week, 13) };
}

let rangeAbort = null;
let poolAbort = null;

async function loadRange() {
  const { from, to } = rangeOf();
  const seq = ++S.seq;
  rangeAbort?.abort();
  rangeAbort = new AbortController();
  $('#cal-week').setAttribute('aria-busy', 'true');
  try {
    const data = await api(`/calendar?from=${from}&to=${to}`, { signal: rangeAbort.signal });
    if (seq !== S.seq) return;
    S.range = data;
    if (data.today && data.today !== S.today) S.today = data.today;
    render();
  } catch (err) {
    if (err?.name === 'AbortError' || seq !== S.seq) return;
    toast(err.message, 'error');
  } finally {
    if (seq === S.seq) $('#cal-week').removeAttribute('aria-busy');
  }
}

async function loadPool() {
  poolAbort?.abort();
  poolAbort = new AbortController();
  const q = new URLSearchParams({ status: 'deadline,in_progress,queued,paused,none' });
  try {
    S.pool = await api(`/calendar/pool?${q}`, { signal: poolAbort.signal });
    renderSide();
  } catch (err) {
    if (err?.name === 'AbortError') return;
    toast(err.message, 'error');
  }
}

async function reload({ pool = true } = {}) {
  await Promise.all([loadRange(), pool ? loadPool() : null]);
  document.dispatchEvent(new CustomEvent(BLOCKS_EVENT, { detail: { source: 'calendar' } }));
}

async function run(work, ok = null) {
  try {
    const out = await work();
    if (ok) toast(ok);
    await reload();
    return out;
  } catch (err) {
    toast(err.message, 'error');
    return null;
  }
}

// ---------- Шапка ----------

function renderPeriod() {
  const period = $('#cal-period');
  const name = (date) => MONTHS[Number(date.slice(5, 7)) - 1];
  const year = (date) => date.slice(0, 4);
  let main;
  let sub;
  let label;
  if (S.view === 'month') {
    main = name(S.month);
    sub = year(S.month);
    label = `${main} ${sub}`;
  } else if (S.view === 'day') {
    main = name(S.day);
    sub = year(S.day);
    label = `${dayLabel(S.day)} ${sub}`;
  } else {
    const start = S.view === 'three' ? S.day : S.week;
    const end = addDays(start, S.view === 'three' ? 2 : 6);
    main = name(start) === name(end) ? name(start) : `${name(start)} / ${name(end)}`;
    sub = year(start) === year(end) ? year(end) : `${year(start)} / ${year(end)}`;
    label = rangeLabel(start, end);
  }
  period.replaceChildren(document.createTextNode(main), h('small', {}, sub));
  period.title = label;
  $('#cal-week').setAttribute('aria-label', S.view === 'day' ? `День: ${dayLabel(S.day)}` : S.view === 'three' ? `3 дня: ${label}` : `Неделя ${label}`);
  $('#cal-month').setAttribute('aria-label', `Месяц: ${name(S.month)} ${year(S.month)}`);
  $$('[data-cal-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.calView === S.view)));
  const orient = $('[data-cal-orient]');
  if (orient) {
    orient.hidden = S.view !== 'day';
    $$('[data-cal-dir]', orient).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.calDir === S.dayDir)));
  }
}

function rangeLabel(from, to) {
  const a = Number(from.slice(8));
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  return `${sameMonth ? a : dateText(from, to)}–${dateText(to, to)} ${to.slice(0, 4)}`;
}

const weekLabel = () => rangeLabel(S.week, addDays(S.week, 6));

// ---------- Неделя и день ----------

let scale = V.hourScale(Array(24).fill(false));
let labels = V.hourLabels(scale);
const linked = new Map();
const tlScroll = new Map();
let hoverSpan = null;
let focusSpan = null;
const links = sv('svg', { class: 'week__links', 'aria-hidden': 'true' });
const axis = h('div', { class: 'week__axis', 'aria-hidden': 'true' });
const nowLine = h('div', { class: 'now', 'aria-hidden': 'true' }, ic('clock'));

function slotsOf(dates) {
  const out = [];
  dates.forEach((date) => {
    (dayOf(date)?.blocks ?? []).forEach((b) => {
      if (b.start_min !== null && visible(b.target)) out.push([b.start_min, b.duration_min]);
    });
  });
  return out;
}

function cardParts(b, { timed, height }) {
  const multi = isMulti(b);
  const tiny = timed && height < 30;
  const compact = timed && height < 52;
  const range = b.start_min !== null ? clockLabel(b.start_min) + (b.duration_min ? `–${V.endClock(b.start_min, b.duration_min)}` : '') : '';
  const state = V.stateOf(b, S.today);
  const details = [
    !timed && !multi && b.duration_min ? fmtDur(b.duration_min) : '',
    multi ? `день ${b.span.n} из ${b.span.of}` : '',
    state === 'missed' ? 'Не сделано' : '',
  ].filter(Boolean);
  const flag = b.target?.flag && b.target.flag !== 'none' ? b.target.flag : null;
  const parts = {
    when: range ? h('span', { class: 't__when' }, range) : null,
    meta: details.length ? h('span', { class: 't__meta' }, details.join(' · ')) : null,
    rep: isRepeat(b) ? h('span', { class: 't__rep' }, ic('repeat'), h('span', { class: 'sr' }, 'Повтор: '), repeatLabel(b, S.today)) : null,
    flag: flag ? h('span', { class: 't__priority' }, FLAGS[flag]) : null,
  };
  const room = !timed ? 99 : tiny ? 0 : compact ? 1 : Math.max(0, Math.floor((height - 30) / 17));
  const keep = ['when', 'meta', 'flag', 'rep'].filter((k) => parts[k]).slice(0, room);
  const proj = b.target?.project?.title ?? null;
  const showProj = Boolean(proj) && !tiny && !compact && (!timed || height >= 70);
  const lines = timed ? Math.max(1, Math.min(4, Math.floor((height - 12 - keep.length * 17 - (showProj ? 15 : 0)) / 18))) : null;
  return { parts, keep, lines, tiny, compact, state, flag, proj: showProj ? proj : null };
}

function taskEl(b, place = {}) {
  const { top, height, columns = 1, column = 0 } = place;
  const timed = top !== undefined;
  const { parts, keep, lines, tiny, compact, state, flag, proj } = cardParts(b, { timed, height });
  const done = Boolean(b.done);
  const action = done ? 'Вернуть в план' : 'Отметить сделанным';
  const style = timed
    ? `--top:${top}px;--height:${height}px;--col:${column};--columns:${columns};--title-lines:${lines}`
    : b.duration_min && !isMulti(b) ? `--min:${54 + Math.round(Math.min(b.duration_min, 480) * 0.26)}px` : null;
  const cls = ['t', timed && 't--timed', compact && 't--compact', tiny && 't--tiny', isMulti(b) && 't--multi'].filter(Boolean).join(' ');
  return h('article', { class: cls, 'data-id': b.id, 'data-date': b.date, 'data-st': state, 'data-priority': flag, 'data-span': isMulti(b) ? b.id : null, draggable: 'true', style },
    h('button', { class: 't__btn', type: 'button', 'aria-haspopup': 'dialog', title: b.target?.project?.title ?? null, 'aria-label': `${b.target?.project?.title ? `${b.target.project.title}: ` : ''}${titleOf(b)}${parts.when ? `, ${parts.when.textContent}` : ''}${state === 'missed' ? ', не сделано' : ''}${done ? ', сделано' : ''}` },
      proj ? h('span', { class: 't__proj' }, proj) : null,
      h('span', { class: 't__title' }, titleOf(b)),
      ['when', 'meta', 'rep', 'flag'].filter((k) => keep.includes(k)).map((k) => parts[k])),
    h('button', { class: 't__tick', type: 'button', 'aria-label': `${action} — ${titleOf(b)}`, title: action, 'aria-pressed': String(done) }, ic('check')),
    timed ? [h('span', { class: 't__rz t__rz--top', 'data-rz': 'top', 'aria-hidden': 'true' }), h('span', { class: 't__rz t__rz--bottom', 'data-rz': 'bottom', 'aria-hidden': 'true' })] : null);
}

// Срок задачи или проекта в дне: напоминание. Щелчок открывает «Добавить дело» на этот день с этой задачей (у проекта — с выбором
// её задач). У срока дела без проекта действия нет: оно уже в списке дел.
function dueEl(target, date) {
  const inner = [ic('calendar'), h('span', { class: 'tdue__l' }, 'срок'), h('span', { class: 'tdue__t' }, target.title)];
  if (target.kind === 'item') return h('div', { class: 'tdue', title: 'Срок' }, inner);
  return h('button', { class: 'tdue', type: 'button', 'data-add-due': `${target.kind}:${target.id}`, 'data-add-open': `due:${date}:${target.kind}:${target.id}`, 'data-date': date, 'aria-haspopup': 'dialog', title: target.kind === 'project' ? 'Срок проекта: добавить дело' : 'Срок: добавить дело' }, inner);
}

function drawLinks() {
  const box = links.getBoundingClientRect();
  if (!box.width || !box.height) {
    links.replaceChildren();
    return;
  }
  const paths = [];
  for (const [id, cards] of linked) {
    const rects = cards.map((c) => c.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
    for (let i = 1; i < rects.length; i += 1) {
      const a = rects[i - 1];
      const b = rects[i];
      const y1 = a.top + a.height / 2 - box.top;
      const y2 = b.top + b.height / 2 - box.top;
      const x1 = a.right - box.left;
      const x2 = b.left - box.left;
      const mid = (x1 + x2) / 2;
      const path = sv('path', { d: `M ${x1} ${y1} C ${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`, 'data-span': id });
      paths.push(path);
    }
  }
  links.replaceChildren(...paths);
  applyLinked();
}
const linkObserver = new ResizeObserver(() => drawLinks());

function syncFlex() {
  const wk = $('#cal-week');
  const els = $$('.flexible', wk);
  if (!els.length) return;
  els.forEach((e) => { e.style.minHeight = '0px'; });
  const max = Math.max(...els.map((e) => e.offsetHeight));
  els.forEach((e) => { e.style.minHeight = ''; });
  wk.style.setProperty('--flex-height', `${max}px`);
}
const flexObserver = new ResizeObserver(() => {
  syncFlex();
  drawLinks();
});

function applyLinked() {
  const id = hoverSpan ?? focusSpan;
  $$('.week__links path, .t[data-span]', $('#cal-week')).forEach((e) => e.classList.toggle('is-linked', id !== null && e.dataset.span === id));
}

function renderWeek() {
  const wk = $('#cal-week');
  const prevScroll = $('.tl-scroll', wk);
  const prevDay = prevScroll?.closest('.day')?.dataset.day;
  if (prevScroll && prevDay) tlScroll.set(prevDay, prevScroll.scrollLeft);
  const dates = shownDates();
  const horiz = isHoriz();
  wk.dataset.mode = S.view;
  wk.dataset.dir = horiz ? 'h' : 'v';
  linkObserver.disconnect();
  flexObserver.disconnect();
  linked.clear();
  hoverSpan = null;
  focusSpan = null;

  // Многодневные без времени — дорожки сверху дней, одна дорожка на всю неделю; со временем — встают в сетку каждого дня.
  const isTopMulti = (b) => isMulti(b) && b.start_min === null;
  const spans = new Map();
  dates.forEach((date) => (dayOf(date)?.blocks ?? []).forEach((b) => {
    if (!isTopMulti(b) || !visible(b.target)) return;
    const s = spans.get(b.id) ?? { id: b.id, first: date, last: date };
    s.last = date;
    spans.set(b.id, s);
  }));
  const ends = [];
  const lane = new Map();
  [...spans.values()].sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1 : a.id - b.id)).forEach((s) => {
    let row = ends.findIndex((e) => e < s.first);
    if (row < 0) row = ends.length;
    ends[row] = s.last;
    lane.set(s.id, row);
  });
  const laneH = 78;
  const preludeRows = (date) => (dayOf(date)?.blocks ?? []).filter((b) => isTopMulti(b) && visible(b.target)).reduce((n, b) => Math.max(n, lane.get(b.id) + 1), 0);
  const prelude = Math.max(0, ...dates.map(preludeRows));
  wk.style.setProperty('--prelude-height', `${prelude ? prelude * (laneH + 6) : 0}px`);

  const busy = V.busyHours(slotsOf(dates));
  scale = horiz ? V.hourScaleH(busy) : V.hourScale(busy);
  labels = V.hourLabels(scale, horiz ? 44 : 24);
  axis.replaceChildren(...Array.from({ length: 24 }, (_, k) => k).filter((k) => labels[k]).map((k) => h('span', { style: `--top:${V.timeY(scale, k * 60)}px`, 'data-y': V.timeY(scale, k * 60) }, `${String(k).padStart(2, '0')}:00`)));
  wk.replaceChildren(axis, links);

  const trackMulti = (b, card) => {
    const key = String(b.id);
    if (!linked.has(key)) linked.set(key, []);
    linked.get(key).push(card);
    linkObserver.observe(card);
  };

  dates.forEach((date) => {
    const day = dayOf(date) ?? { date, limit_min: 0, reserve_min: 0, load_min: 0, blocks: [], due: [] };
    const st = V.dayState(day);
    const past = date < S.today;
    const today = date === S.today;
    const sec = h('section', { class: ['day', past && 'is-past', today && 'is-today', st.over && 'is-over'].filter(Boolean).join(' '), 'data-day': date, 'aria-label': `${DOWF[weekdayOf(date)]}, ${dayLabel(date)}` });
    const progress = Math.min(st.used, st.limit);
    const loadText = st.limit ? `${V.hoursShort(st.used)} / ${V.hoursShort(st.limit)} ч` : st.used ? fmtDur(st.used) : '';
    sec.append(h('header', { class: 'dh' },
      h('div', { class: 'dh__top' }, h('span', { class: 'dw' }, S.view === 'day' ? DOWF[weekdayOf(date)] : DOW[weekdayOf(date)].toLowerCase()), today ? h('span', { class: 'pill pill--today', title: 'Сегодня' }, 'Сегодня') : null),
      h('div', { class: 'dh__mid' }, h('span', { class: 'dn' }, S.view === 'day' ? dayLabel(date) : Number(date.slice(8))), h('span', { class: 'ld', title: st.limit ? 'Загрузка дня из лимита' : 'Выходной: лимита нет' }, loadText)),
      st.limit ? h('div', { class: 'day-bar', role: 'progressbar', 'aria-label': 'Загрузка дня', 'aria-valuemin': 0, 'aria-valuemax': st.limit, 'aria-valuenow': progress, style: `--load:${(progress / st.limit) * 100}%` }) : h('div', { class: 'day-bar day-bar--off' })));

    const blocks = day.blocks.filter((b) => visible(b.target));
    const multi = h('div', { class: 'multi', style: prelude ? `grid-template-rows:repeat(${prelude}, ${laneH}px)` : null });
    blocks.filter(isTopMulti).forEach((b) => {
      const card = taskEl(b);
      card.style.gridRow = String(lane.get(b.id) + 1);
      multi.append(card);
      trackMulti(b, card);
    });
    sec.append(h('div', { class: 'day-top' }, prelude ? multi : null));

    const timedBlocks = blocks.filter((b) => b.start_min !== null).sort((a, b) => a.start_min - b.start_min);
    const placed = V.placeTimed(timedBlocks.map((b) => ({ b, start: b.start_min, end: Math.min(1440, b.start_min + (b.duration_min || V.DEFAULT_DUR)), hasDur: Boolean(b.duration_min) })));
    const gaps = S.cat === 'all' && !S.imp ? V.breaks(placed, scale) : [];
    const loose = blocks.filter((b) => !isMulti(b) && b.start_min === null);
    const dues = (day.due ?? []).filter(visible);

    const lanes = Math.max(1, ...placed.map((p) => p.columns));
    const tlEl = h('div', { class: 'timeline', style: horiz ? `--grid-width:${scale[24]}px;--grid-lanes:${lanes}` : null },
      horiz ? Array.from({ length: 24 }, (_, k) => (labels[k] ? h('span', { class: 'time-hl', style: `--top:${V.timeY(scale, k * 60)}px`, 'aria-hidden': 'true' }, `${String(k).padStart(2, '0')}:00`) : null)) : null,
      Array.from({ length: 24 }, (_, k) => h('i', { class: `time-grid${labels[k] ? '' : ' is-skip'}`, style: `--top:${V.timeY(scale, k * 60)}px`, 'data-hour': `${String(k).padStart(2, '0')}:00`, 'aria-hidden': 'true' })),
      today ? h('div', { class: 'time-now', 'aria-hidden': 'true' }) : null,
      gaps.map((g) => h('span', { class: 'gap', style: `--top:${g.top}px;--height:${g.height}px` }, h('b', {}, `перерыв ${fmtDur(g.minutes)}`))),
      placed.map((p) => {
        const top = V.timeY(scale, p.start);
        const card = taskEl(p.b, { top, height: V.timeY(scale, p.end) - top, column: p.column, columns: p.columns });
        if (isMulti(p.b)) trackMulti(p.b, card);
        return card;
      }));
    const scrollEl = horiz ? h('div', { class: 'tl-scroll' }, tlEl) : null;
    if (scrollEl) {
      scrollEl.addEventListener('scroll', () => {
        tlScroll.set(date, scrollEl.scrollLeft);
      }, { passive: true });
    }
    sec.append(h('div', { class: 'dl' },
      h('div', { class: 'flexible' },
        dues.map((t) => dueEl(t, date)),
        loose.length ? h('h3', {}, 'Без времени') : null,
        loose.map((b) => taskEl(b)),
        h('button', { class: 'add', type: 'button', 'data-add-open': `d:${date}`, 'data-date': date, 'aria-haspopup': 'dialog', 'aria-label': `Добавить дело на ${dayLabel(date)}` }, ic('plus', 'icon--sm'), 'Добавить дело')),
      scrollEl ?? tlEl));
    wk.append(sec);
  });
  wk.append(nowLine);
  wk.style.setProperty('--grid-height', `${scale[24]}px`);
  syncFlex();
  if (horiz) {
    const scrollBox = $('.tl-scroll', wk);
    const saved = tlScroll.get(S.day);
    if (scrollBox && saved) scrollBox.scrollLeft = saved;
  }
  flexObserver.observe(wk);
  linkObserver.observe(wk);
  drawLinks();
  clockPosition();
  renderStrip();
}

function renderStrip() {
  const all = S.view === 'three' ? V.threeDates(S.day) : weekDates();
  if (!all.includes(S.mDay)) S.mDay = all.includes(S.today) ? S.today : all[0];
  const sel = S.view === 'day' ? S.day : S.mDay;
  const strip = $('#cal-strip');
  strip.dataset.mode = S.view;
  strip.replaceChildren(...all.map((date) => {
    const st = V.dayState(dayOf(date) ?? { date });
    return h('button', { type: 'button', class: ['sd', date === sel && 'is-sel', date < S.today && 'is-past', date === S.today && 'is-today', st.over && 'is-over'].filter(Boolean).join(' '), 'data-go': date, 'aria-current': date === sel ? 'date' : null, 'aria-label': `Перейти к дню · ${dayLabel(date)}` }, DOW[weekdayOf(date)], h('b', {}, Number(date.slice(8))));
  }));
  $$('#cal-week .day').forEach((d) => d.classList.toggle('is-m', d.dataset.day === sel));
}

// Часы сайта, а не устройства: сервер прислал секунды от полуночи в блоке данных «Сегодня» (как today.js).
const clockBase = (() => {
  try {
    const t = JSON.parse(document.getElementById('office-today')?.textContent || 'null');
    if (t && Number.isFinite(t.now_sec) && t.today) return { date: t.today, sec: t.now_sec, at: Date.now() };
  } catch {
    // Нет данных: часы устройства.
  }
  return null;
})();

function siteClock() {
  if (!clockBase) {
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    return { date, minutes: now.getHours() * 60 + now.getMinutes() };
  }
  const sec = clockBase.sec + Math.floor((Date.now() - clockBase.at) / 1000);
  return { date: addDays(clockBase.date, Math.floor(sec / 86400)), minutes: Math.floor((sec % 86400) / 60) };
}

const siteMinutes = () => siteClock().minutes;

function clockPosition() {
  const y = V.timeY(scale, siteMinutes());
  $('.time-now', $('#cal-week'))?.style.setProperty('--top', `${y}px`);
  nowLine.style.setProperty('--top', `${y}px`);
  nowLine.hidden = isHoriz() || !shownDates().includes(S.today);
  $$('span', axis).forEach((s) => s.classList.toggle('is-near', Math.abs(Number(s.dataset.y) - y) < 10));
}

function goDay(date) {
  if (S.view === 'day') {
    S.day = date;
    S.week = V.mondayOf(date);
    render();
    return;
  }
  if (S.view === 'three' && !V.threeDates(S.day).includes(date)) {
    S.day = date;
    S.mDay = date;
    const nextWeek = V.mondayOf(date);
    if (nextWeek !== S.week) {
      S.week = nextWeek;
      loadRange();
    } else render();
    return;
  }
  if (phone.matches) {
    S.mDay = date;
    renderStrip();
    return;
  }
  const day = $(`.day[data-day="${date}"]`);
  if (!day) return;
  $('.dh', day).scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  const dl = $('.dl', day);
  dl.classList.remove('flash');
  void dl.offsetWidth;
  dl.classList.add('flash');
}

// ---------- Статистика недели над днями ----------

function weekBlocks() {
  const dates = weekDates();
  return dates.flatMap((d) => (dayOf(d)?.blocks ?? []).filter((b) => !isMulti(b) || b.span.n === 1 || d === dates[0]));
}

function lineChart(states) {
  const W = 420;
  const H = 100;
  const L = 22;
  const R = 398;
  const T = 12;
  const B = 76;
  const limitH = Math.max(...states.map((d) => d.cap)) / 60;
  const hs = states.map((d) => d.used / 60);
  const ymax = Math.max(limitH, ...hs) + 1;
  const X = (i) => L + (i * (R - L)) / 6;
  const Y = (v) => B - (v / ymax) * (B - T);
  const f = (n) => n.toFixed(1);
  let line = `M${f(X(0))} ${f(Y(hs[0]))}`;
  for (let i = 1; i < 7; i += 1) {
    const xm = (X(i - 1) + X(i)) / 2;
    line += ` C${f(xm)} ${f(Y(hs[i - 1]))} ${f(xm)} ${f(Y(hs[i]))} ${f(X(i))} ${f(Y(hs[i]))}`;
  }
  const area = `${line} L${R} ${B} L${L} ${B} Z`;
  const yl = Y(limitH);
  const clip = `lcClip${S.seq}`;
  return sv('svg', { class: 'lchart', viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': 'Загрузка по дням' },
    sv('defs', {}, sv('clipPath', { id: clip }, sv('rect', { x: 0, y: 0, width: W, height: f(yl) }))),
    sv('path', { class: 'lc__area', d: area }),
    sv('path', { class: 'lc__over', d: area, 'clip-path': `url(#${clip})` }),
    limitH ? [sv('line', { class: 'lc__lim', x1: 10, x2: W - 10, y1: f(yl), y2: f(yl) }), sv('text', { class: 'lc__lt', x: 10, y: f(yl - 5) }, `лимит ${V.hoursShort(limitH * 60)} ч`)] : null,
    sv('path', { class: 'lc__line', d: line }),
    states.map((d, k) => sv('g', { class: 'lc__day', 'data-go': d.date },
      sv('title', {}, `${DOWF[k]} · ${fmtDur(d.used) || '0 мин'}`),
      sv('circle', { class: 'lc__hit', cx: f(X(k)), cy: f(Y(hs[k])), r: 13 }),
      sv('circle', { class: `lc__pt${d.over ? ' is-over' : ''}${d.date === S.today ? ' is-today' : ''}`, cx: f(X(k)), cy: f(Y(hs[k])), r: d.date === S.today ? 5.5 : 4 }),
      sv('text', { class: `lc__d${d.date === S.today ? ' is-today' : ''}`, x: f(X(k)), y: 94 }, DOW[k].toLowerCase()))));
}

function donut(title, { done, miss, total }) {
  const r = 30;
  const C = 2 * Math.PI * r;
  const arc = (cls, from, len) => (len > 0 ? sv('circle', { class: `donut__a ${cls}`, cx: 40, cy: 40, r, fill: 'none', 'stroke-width': 7, 'stroke-dasharray': `${(len / total) * C} ${C}`, 'stroke-dashoffset': -((from / total) * C), transform: 'rotate(-90 40 40)' }) : null);
  return sv('svg', { class: 'donut', viewBox: '0 0 80 80', role: 'img', 'aria-label': `${title}: выполнено ${done}, не выполнено ${miss}, всего ${total}` },
    sv('circle', { class: 'donut__bg', cx: 40, cy: 40, r, fill: 'none', 'stroke-width': 7 }),
    total ? [arc('donut__done', 0, done), arc('donut__miss', done, miss)] : null,
    sv('text', { class: 'donut__t', x: 40, y: 40, dy: '.35em' }, total ? [sv('tspan', { class: 'donut__big' }, String(done)), sv('tspan', { class: 'donut__sm' }, `/${total}`)] : [sv('tspan', { class: 'donut__big' }, '—')]));
}

function taskSet(title, d) {
  return h('div', { class: 'tset' }, donut(title, d),
    h('ul', { class: 'tl' },
      h('li', { class: 'tl__h' }, title),
      [['done', 'выполнено', d.done], ['miss', 'не выполнено', d.miss], ['left', 'всего', d.total]].map(([k, l, n]) => h('li', {}, h('span', { class: `tdot tdot--${k}` }), h('span', { class: 'tl__l' }, l), h('b', {}, String(n))))));
}

function durBig(m) {
  const a = Math.floor(m / 60);
  const b = m % 60;
  const out = [];
  if (a || !b) out.push(String(a), h('i', {}, 'ч'));
  if (b) out.push(String(b), h('i', {}, 'мин'));
  return out;
}

function renderLoad() {
  const root = $('#cal-load');
  if (!S.range || S.view === 'month') return;
  const states = weekDates().map((d) => V.dayState(dayOf(d) ?? { date: d }));
  const sum = (fn) => states.reduce((x, d) => x + fn(d), 0);
  const total = sum((d) => d.used);
  const capacity = sum((d) => d.limit);
  const over = sum((d) => d.over);
  const free = sum((d) => (d.date >= S.today ? d.free : 0));
  const missed = S.range.missed.length;
  const list = weekBlocks();
  const done = list.filter((b) => b.done).length;
  const late = list.filter((b) => V.stateOf(b, S.today) === 'missed').length;
  const todayList = dayOf(S.today)?.blocks ?? [];
  root.replaceChildren(
    h('div', { class: 'pc pc--week' },
      h('span', { class: 'pc__l' }, 'Загрузка недели'),
      h('div', { class: 'pc__layout' },
        h('div', { class: 'pc__numbers' },
          h('div', { class: 'pc__top' }, h('div', { class: 'pc__big', 'aria-label': fmtDur(total) || '0 ч' }, durBig(total)), h('span', { class: 'pc__limit' }, `из ${fmtDur(capacity) || '0 ч'}`)),
          over ? h('span', { class: 'badge badge--over', title: 'Сумма перегрузки по дням' }, ic('alert'), `Перегрузка ${fmtDur(over)}`)
            : free ? h('span', { class: 'badge badge--free' }, `Свободно ${fmtDur(free)}`) : null),
        lineChart(states))),
    h('section', { class: 'pc pc--tasks', 'aria-label': 'Задачи' },
      h('div', { class: 'pc__hd' }, h('h2', { class: 'pc__l' }, 'Задачи'),
        h('button', { class: 'btn btn--quiet btn--s', type: 'button', 'data-cal-stats': '', 'aria-haspopup': 'dialog', title: 'Статистика недели' }, ic('chart'), 'Статистика')),
      h('div', { class: 'tsets' },
        taskSet('Сегодня', { done: todayList.filter((b) => b.done).length, miss: missed, total: todayList.length + missed }),
        taskSet('За неделю', { done, miss: late, total: list.length }))),
    h(missed ? 'button' : 'div', { class: `pc pc--miss${missed ? ' has-missed' : ''}`, type: missed ? 'button' : null, 'data-cal-miss': missed ? '' : null },
      h('span', { class: 'pc__l' }, 'Не сделано'), h('span', { class: `pc__v${missed ? ' is-red' : ''}` }, String(missed)),
      missed ? h('span', { class: 'pc__s' }, 'Показать список') : h('span', { class: 'pc__s' }, 'Всё сделано'),
      missed ? h('span', { class: 'pc__go' }, ic('arrow')) : null));
}

// ---------- Месяц ----------

function monthChip(b, date) {
  const multi = isMulti(b);
  const time = b.start_min !== null ? clockLabel(b.start_min) : null;
  return h('button', { class: 'mt', type: 'button', 'data-id': b.id, 'data-date': date, 'data-st': V.stateOf(b, S.today), 'data-span': multi ? b.id : null, draggable: 'true', 'aria-haspopup': 'dialog', title: b.target?.project?.title ? `${b.target.project.title}: ${titleOf(b)}` : titleOf(b) },
    time ? h('span', { class: 'mt__t' }, time) : null, h('span', { class: 'mt__x' }, titleOf(b)), multi ? h('span', { class: 'mt__n' }, `${b.span.n}/${b.span.of}`) : null);
}

function dueChip(t, date) {
  const inner = [h('span', { class: 'mt__t' }, 'срок'), h('span', { class: 'mt__x' }, t.title)];
  if (t.kind === 'item') return h('div', { class: 'mt mt--due', title: `Срок: ${t.title}` }, inner);
  return h('button', { class: 'mt mt--due', type: 'button', 'data-add-due': `${t.kind}:${t.id}`, 'data-add-open': `due:${date}:${t.kind}:${t.id}`, 'data-date': date, 'aria-haspopup': 'dialog', title: `Срок: ${t.title}` }, inner);
}

function renderMonth() {
  const { from, to } = V.monthGrid(S.month);
  const mk = S.month.slice(0, 7);
  const out = [h('div', { class: 'mhd', 'aria-hidden': 'true' }, DOW.map((d) => h('span', {}, d)))];
  for (let ws = from; ws <= to; ws = addDays(ws, 7)) {
    const row = h('div', { class: 'mw' });
    for (let c = 0; c < 7; c += 1) {
      const date = addDays(ws, c);
      const day = dayOf(date);
      const list = (day?.blocks ?? []).filter((b) => visible(b.target));
      const timed = list.filter((b) => b.start_min !== null).sort((a, b) => a.start_min - b.start_min);
      const loose = list.filter((b) => !timed.includes(b)).sort((a, b) => Number(a.done) - Number(b.done));
      const dues = (day?.due ?? []).filter(visible);
      const first = Number(date.slice(8)) === 1;
      row.append(h('div', { class: ['md', date === S.today && 'is-today', date < S.today && 'is-past', date.slice(0, 7) !== mk && 'is-out'].filter(Boolean).join(' '), 'data-day': date, style: `grid-column:${c + 1}`, role: 'group', 'aria-label': `${DOWF[c]}, ${dayLabel(date)}` },
        h('button', { class: 'md__n', type: 'button', 'data-open-day': date, 'aria-label': `Открыть неделю: ${dayLabel(date)}` }, first ? shortDay(date) : String(Number(date.slice(8)))),
        date >= S.today ? h('button', { class: 'md__add', type: 'button', 'data-add-open': `m:${date}`, 'data-date': date, 'aria-haspopup': 'dialog', 'aria-label': `Добавить дело: ${dayLabel(date)}`, title: 'Добавить дело' }, ic('plus', 'icon--sm')) : null,
        h('div', { class: 'md__list' },
          dues.map((t) => dueChip(t, date)),
          timed.map((b) => monthChip(b, date)),
          timed.length && loose.length ? h('div', { class: 'md__sep', 'aria-hidden': 'true' }) : null,
          loose.map((b) => monthChip(b, date)))));
    }
    out.push(row);
  }
  $('#cal-month').replaceChildren(...out);
}

// ---------- Правая колонка ----------

function moveActs(kind) {
  return h('div', { class: 'mi__acts' },
    h('span', { class: 'mi__l' }, 'Перенести:'),
    h('button', { class: 'sbtn', type: 'button', 'data-mv': 'today' }, 'Сегодня'),
    h('button', { class: 'sbtn', type: 'button', 'data-mv': 'tomorrow' }, 'Завтра'),
    kind === 'block' ? h('button', { class: 'sbtn mi__drop', type: 'button', 'data-mv': 'drop', title: 'Убрать из календаря', 'aria-label': 'Убрать из календаря' }, 'Убрать') : null);
}

function poolRow(row, kind, { project = null, q = '', itemActions = false } = {}) {
  const title = row.title;
  if (kind === 'item' && itemActions) {
    return h('div', { class: 'pr pr--item', 'data-kind': kind, 'data-pid': row.id, draggable: 'true' },
      h('span', { class: 'pr__b' }, h('span', { class: 'pr__t' }, hl(title, q))),
      h('div', { class: 'pr__acts' },
        h('button', { class: 'ibtn', type: 'button', 'data-when': '', 'aria-label': `Выбрать день для «${title}»`, title: 'Выбрать день' }, ic('calplus', 'icon--sm')),
        h('button', { class: 'ibtn', type: 'button', 'data-item-edit': '', 'aria-label': `Изменить дело «${title}»`, title: 'Изменить' }, ic('pencil', 'icon--sm')),
        h('button', { class: 'ibtn ibtn--d', type: 'button', 'data-item-del': '', 'aria-label': `Удалить дело «${title}»`, title: 'Удалить' }, ic('trash', 'icon--sm'))));
  }
  return h('div', { class: 'pr', 'data-kind': kind, 'data-pid': row.id, draggable: 'true' },
    h('span', { class: 'pr__b' }, project ? h('span', { class: 'pr__p' }, project) : null, h('span', { class: 'pr__t' }, hl(title, q))),
    row.url ? h('a', { class: 'ibtn', href: row.url, 'aria-label': `Открыть задачу «${title}»`, title: 'Открыть задачу', 'data-open': '' }, ic('open', 'icon--sm')) : null,
    h('button', { class: 'ibtn', type: 'button', 'data-when': '', 'aria-label': `Выбрать день для «${title}»`, title: 'Выбрать день' }, ic('calplus', 'icon--sm')));
}

function hl(text, q) {
  const i = q ? text.toLocaleLowerCase('ru').indexOf(q) : -1;
  if (i < 0) return text;
  return [text.slice(0, i), h('mark', { class: 'hl' }, text.slice(i, i + q.length)), text.slice(i + q.length)];
}

const PROJECT_ORDER = ['deadline', 'in_progress', 'queued', 'paused', 'none', 'done'];

function poolOpen() {
  try {
    return new Set(JSON.parse(store.get(KEY_POOL) || '[]').map(String));
  } catch {
    return new Set();
  }
}

function saveOpen(set) {
  store.set(KEY_POOL, JSON.stringify([...set].filter((k) => /^[pd]\d+$/.test(k))));
}

// Дела, которые уже стоят в «Не сделано»: во втором списке («Дела») их не повторяем.
function missedItemIds() {
  const ids = new Set();
  for (const row of S.range?.missed ?? []) {
    const target = row.type === 'block' ? row.block.target : row.target;
    if (target?.kind === 'item') ids.add(String(target.id));
  }
  return ids;
}

function poolCount() {
  if (!S.pool) return 0;
  const seen = missedItemIds();
  return S.pool.items.filter((r) => !seen.has(String(r.id))).length + S.pool.projects.reduce((n, p) => n + p.tasks.length, 0);
}

function sideTop() {
  return h('div', { class: 'cside__bar' }, h('button', { class: 'ibtn', type: 'button', 'data-cal-side-close': '', 'aria-label': 'Закрыть колонку', title: 'Закрыть колонку' }, ic('x')));
}

function missedBox(missed) {
  const box = h('section', { class: 'blk miss-box', 'aria-labelledby': 'cal-miss-t' }, h('div', { class: 'blk__head' }, h('h2', { id: 'cal-miss-t' }, 'Не сделано'), h('span', { class: 'cnt cnt--red' }, missed.length)));
  missed.forEach((row, i) => {
    const target = row.type === 'block' ? row.block.target : row.target;
    const project = target.project?.title ?? null;
    const meta = row.type === 'due' ? `срок был ${dayLabel(row.date)}` : `${dayLabel(row.date)}${row.block.moved ? ` · переносилось ${row.block.moved}` : ''}`;
    const title = target.url ? h('a', { class: 'mi__title', href: target.url }, target.title) : h('div', { class: 'mi__title' }, target.title);
    box.append(h('div', { class: 'mi', 'data-mi': i },
      project ? h('div', { class: 'mi__p' }, project) : target.kind === 'project' ? h('div', { class: 'mi__p' }, 'Проект') : null,
      title,
      h('div', { class: 'mi__meta' }, meta),
      target.kind === 'project' ? null : moveActs(row.type)));
  });
  return box;
}

// Результат мастера: карточки этапов в порядке мастера; у проекта в карточку входят выбранные задачи.
function wizardBlock() {
  const ranked = [
    ...S.pool.items.filter((r) => r.rank !== null && r.rank !== undefined).map((r) => ({ rank: r.rank, sector: r.sector, item: r })),
    ...S.pool.projects.filter((p) => p.rank !== null && p.rank !== undefined).map((p) => ({ rank: p.rank, sector: p.sector, project: p })),
  ].sort((a, b) => a.rank - b.rank);
  const stages = Object.keys(PRIO).map((key) => {
    const rows = [];
    ranked.filter((r) => r.sector === key).forEach((r) => {
      if (r.item) rows.push(poolRow(r.item, 'item'));
      else r.project.picked.map((id) => r.project.tasks.find((t) => t.id === id)).filter(Boolean).forEach((t) => rows.push(poolRow(t, 'node', { project: r.project.title })));
    });
    return { key, rows };
  }).filter((g) => g.rows.length);
  if (!stages.length) return null;
  const total = stages.reduce((n, g) => n + g.rows.length, 0);
  const sec = h('section', { class: 'blk', 'aria-labelledby': 'cal-pool-t', id: 'cal-pool' },
    h('div', { class: 'blk__head' }, h('h2', { id: 'cal-pool-t' }, 'Не распределено'), h('span', { class: 'cnt' }, total)),
    h('div', { class: 'ptl prio' }, stages.map((g) => h('div', { class: 'stg' },
      h('span', { class: 'stg__n', 'aria-hidden': 'true' }),
      h('div', { class: 'stg__c' }, h('div', { class: 'stg__h' }, h('span', { class: 'stg__t' }, PRIO[g.key]), h('span', { class: 'cnt cnt--soft' }, g.rows.length)), g.rows)))),
    h('button', { class: 'clrx', type: 'button', 'data-wz-clear': '' }, ic('x', 'icon--sm'), 'Очистить результат мастера'));
  return sec;
}

function filterPanel() {
  const f = S.flt;
  return h('div', { class: 'fltp', id: 'cal-flt', role: 'group', 'aria-label': 'Фильтр проектов' },
    h('label', { class: 'fltp__l', for: 'cal-flt-p' }, 'Проект'),
    h('select', { class: 'sel', id: 'cal-flt-p', 'data-flt-p': '' },
      h('option', { value: '', selected: f.project === '' }, 'Все проекты'),
      (D.projects || []).map((p) => h('option', { value: p.id, selected: String(f.project) === String(p.id) }, p.title))),
    h('p', { class: 'fltp__l fltp__l--caps' }, 'Статус проекта'),
    PROJECT_ORDER.map((k) => h('button', { class: 'fopt', type: 'button', 'data-fst': k, 'aria-pressed': String(f.status[k]) }, h('span', { class: 'pdot', 'data-s': k }), STATUSES[k])),
    h('div', { class: 'fltp__f' }, h('button', { class: 'fltp__r', type: 'button', 'data-flt-reset': '' }, 'Сбросить'), h('span', {}, 'применяется сразу')));
}

function projectsBlock() {
  const q = S.q.trim().toLocaleLowerCase('ru');
  const open = poolOpen();
  const f = S.flt;
  const filtered = f.project !== '' || PROJECT_ORDER.some((k) => !f.status[k]);
  const sec = h('section', { class: 'blk', 'aria-labelledby': 'cal-prj-t', id: 'cal-prj' },
    h('div', { class: 'blk__head' }, h('h2', { id: 'cal-prj-t' }, 'Все проекты'),
      h('button', { class: 'ibtn', type: 'button', 'data-flt-btn': '', 'aria-pressed': String(f.open || filtered), 'aria-expanded': String(f.open), 'aria-controls': 'cal-flt', 'aria-label': 'Фильтр', title: 'Фильтр' }, ic('sort')),
      h('button', { class: 'ibtn', type: 'button', 'data-srch-btn': '', 'aria-pressed': String(S.qOpen), 'aria-expanded': String(S.qOpen), 'aria-label': 'Поиск', title: 'Поиск' }, ic('search'))));
  if (f.open) sec.querySelector('.blk__head').append(filterPanel());
  if (S.qOpen) {
    sec.append(h('div', { class: 'srch' }, ic('search', 'icon--sm'),
      h('input', { class: 'srch__i', type: 'search', 'data-srch': '', value: S.q, placeholder: 'Найти проект или задачу', 'aria-label': 'Найти проект или задачу', autocomplete: 'off', maxlength: '80' }),
      h('button', { class: 'ibtn', type: 'button', 'data-srch-x': '', 'aria-label': 'Закрыть поиск', title: 'Закрыть поиск' }, ic('x', 'icon--sm'))));
  }
  const list = S.pool.projects
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => f.status[p.status ?? 'none'] && (f.project === '' || String(f.project) === String(p.id)))
    .sort((a, b) => PROJECT_ORDER.indexOf(a.p.status ?? 'none') - PROJECT_ORDER.indexOf(b.p.status ?? 'none') || a.i - b.i)
    .map(({ p }) => p);
  let shown = 0;
  list.forEach((p) => {
    const own = q && p.title.toLocaleLowerCase('ru').includes(q);
    const dirs = (p.dirs ?? []).map((d) => {
      let tasks = p.tasks.filter((t) => t.dir_id === d.id);
      const dm = q && d.title.toLocaleLowerCase('ru').includes(q);
      if (q && !own && !dm) tasks = tasks.filter((t) => t.title.toLocaleLowerCase('ru').includes(q));
      return { d, tasks, dm };
    }).filter((g) => g.tasks.length);
    const loose = p.tasks.filter((t) => !(p.dirs ?? []).some((d) => d.id === t.dir_id) && (!q || own || t.title.toLocaleLowerCase('ru').includes(q)));
    const n = dirs.reduce((x, g) => x + g.tasks.length, 0) + loose.length;
    if (!n) return;
    shown += 1;
    const isOpen = q ? true : open.has(`p${p.id}`);
    const det = h('div', { class: 'cpj', 'data-cpj': p.id },
      h('button', { class: 'cpj__h', type: 'button', 'data-tg': `p${p.id}`, 'aria-expanded': String(isOpen) },
        h('span', { class: 'pdot', 'data-s': p.status ?? 'none', title: STATUSES[p.status ?? 'none'] }),
        h('span', { class: 'cpj__t' }, hl(p.title, q)), h('span', { class: 'cnt cnt--soft' }, n), ic('chev-down', 'icon--sm')));
    if (isOpen) {
      det.append(h('div', { class: 'cpj__b' },
        dirs.map(({ d, tasks }) => {
          const dOpen = q ? true : open.has(`d${d.id}`);
          return h('div', { class: 'dr' },
            h('button', { class: 'dr__h', type: 'button', 'data-tg': `d${d.id}`, 'aria-expanded': String(dOpen) }, ic('chev-right', 'icon--sm'), h('span', { class: 'dr__t' }, hl(d.title, q)), h('span', { class: 'dr__n' }, tasks.length)),
            dOpen ? h('div', { class: 'dr__b' }, tasks.map((t) => poolRow({ ...t, project_title: p.title }, 'node', { q }))) : null);
        }),
        loose.map((t) => poolRow({ ...t, project_title: p.title }, 'node', { q }))));
    }
    sec.append(det);
  });
  if (!shown) sec.append(h('p', { class: 'lbl' }, q ? 'Ничего не найдено' : filtered ? 'Под фильтр ничего не подошло' : 'Нет проектов с задачами для планирования'));
  return sec;
}

// «Заметки» стоят в панели сразу под кнопкой закрытия; узел с редактором переносится, а не пересоздаётся.
let notesSlot = null;

function renderSide() {
  const root = $('[data-cal-side]');
  if (!root) return;
  const keep = { q: document.activeElement?.matches?.('[data-srch]') ? document.activeElement.selectionStart : null };
  notesSlot ??= $('[data-gl-slot="cal"]');
  root.replaceChildren(...[sideTop(), notesSlot].filter(Boolean));
  const missed = S.range?.missed ?? [];
  if (missed.length) root.append(missedBox(missed));
  const n = poolCount();
  $('[data-cal-pool-n]').textContent = String(n);
  if (!S.pool) {
    root.append(h('section', { class: 'blk' }, h('p', { class: 'lbl' }, 'Загрузка…')));
    return;
  }
  const wz = wizardBlock();
  if (wz) root.append(wz);
  const seen = missedItemIds();
  const items = S.pool.items.filter((r) => (r.rank === null || r.rank === undefined) && !seen.has(String(r.id)));
  if (items.length) {
    root.append(h('section', { class: 'blk', 'aria-labelledby': 'cal-items-t', id: 'cal-items' },
      h('div', { class: 'blk__head' }, h('h2', { id: 'cal-items-t' }, 'Дела')),
      h('div', { class: 'ilist' }, items.map((r) => poolRow(r, 'item', { itemActions: true })))));
  }
  root.append(projectsBlock());
  if (keep.q !== null) {
    const inp = $('[data-srch]', root);
    inp?.focus({ preventScroll: true });
    inp?.setSelectionRange(keep.q, keep.q);
  }
}

async function setWizardCleared(cleared) {
  try {
    await api('/plan/sort/cleared', { method: 'PUT', body: { cleared } });
  } catch (err) {
    toast(err.message, 'error');
    return;
  }
  if (cleared) toast('Результат мастера скрыт', 'info', { label: 'Вернуть', run: () => setWizardCleared(false) });
  await loadPool();
}

function poolFind(kind, id) {
  if (!S.pool) return null;
  if (kind === 'item') return S.pool.items.find((r) => String(r.id) === String(id)) ?? null;
  for (const p of S.pool.projects) {
    const t = p.tasks.find((r) => String(r.id) === String(id));
    if (t) return { ...t, project_title: p.title };
  }
  return null;
}

const sideEl = () => $('#cal-side');
let sideScroll = 0;
function setSide(on, { save = true } = {}) {
  const side = sideEl();
  const was = side.hasAttribute('data-open');
  if (phone.matches && on && !was) sideScroll = window.scrollY;
  side.toggleAttribute('data-open', on);
  side.inert = !on;
  const btn = $('[data-cal-side-toggle]');
  btn.setAttribute('aria-pressed', String(on));
  btn.setAttribute('aria-expanded', String(on));
  document.body.classList.toggle('cal-side-open', on);
  if (phone.matches && on !== was) window.scrollTo(0, on ? 0 : sideScroll);
  if (save && !phone.matches) store.set(KEY_SIDE, on ? '1' : '0');
}

// ---------- Отрисовка ----------

function syncView() {
  const m = S.view === 'month';
  $('#cal-week-wrap').hidden = m;
  $('#cal-week-wrap').dataset.mode = S.view;
  $('#cal-strip').hidden = m;
  $('#cal-month-wrap').hidden = !m;
  $('#cal-load').hidden = m || !S.loadOn;
  $('[data-cal-load-toggle]').hidden = m;
}

function renderEmptyNote() {
  const note = $('[data-cal-empty]');
  const dates = S.view === 'month' ? (() => {
    const { from, to } = V.monthGrid(S.month);
    return Array.from({ length: V.daysBetween(from, to) + 1 }, (_, i) => addDays(from, i));
  })() : shownDates();
  const none = S.imp && S.range && !dates.some((d) => (dayOf(d)?.blocks ?? []).some((b) => visible(b.target)) || (dayOf(d)?.due ?? []).some(visible));
  note.hidden = !none;
  const periodWord = S.view === 'month' ? 'в этом месяце' : S.view === 'day' ? 'в этот день' : S.view === 'three' ? 'в эти 3 дня' : 'на этой неделе';
  note.textContent = none ? `Важного и срочного ${periodWord} нет. Выключи фильтр «Только важное и срочное», чтобы увидеть все дела.` : '';
}

function render() {
  peek.hideSoft();
  renderPeriod();
  syncView();
  if (!S.range) return;
  if (S.view === 'month') renderMonth();
  else renderWeek();
  renderLoad();
  renderSide();
  renderEmptyNote();
  const st = $('#cal-stats');
  if (st.open) fillStats();
}

function setView(v) {
  if (v === S.view) return;
  const inWeek = (d) => d >= S.week && d <= addDays(S.week, 6);
  const inThree = (d) => d >= S.day && d <= addDays(S.day, 2);
  if (v === 'month') {
    S.month = S.view === 'day' ? S.day : S.view === 'three' ? (inThree(S.today) ? S.today : addDays(S.day, 1)) : inWeek(S.today) ? S.today : addDays(S.week, 3);
  } else if (S.view === 'month') {
    const inMonth = S.today.slice(0, 7) === S.month.slice(0, 7);
    const base = inMonth ? S.today : V.monthStart(S.month);
    S.week = V.mondayOf(base);
    S.day = base;
  } else if (v === 'day' || v === 'three') {
    if (S.view === 'week') S.day = inWeek(S.today) ? S.today : S.week;
    S.week = V.mondayOf(S.day);
  } else {
    S.week = V.mondayOf(S.day);
  }
  S.view = v;
  store.set(KEY_VIEW, v);
  S.range = null;
  render();
  loadRange();
}

function step(dir) {
  if (S.view === 'month') {
    const [y, m] = S.month.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + dir, 1));
    S.month = d.toISOString().slice(0, 10);
  } else if (S.view === 'day' || S.view === 'three') {
    S.day = addDays(S.day, dir);
    if (S.day < S.week || S.day > addDays(S.week, 6)) S.week = V.mondayOf(S.day);
    else {
      render();
      return;
    }
  } else {
    S.week = addDays(S.week, 7 * dir);
  }
  loadRange();
}

function goToday() {
  S.week = V.mondayOf(S.today);
  S.day = S.today;
  S.month = S.today;
  loadRange();
}

// ---------- Действия с блоками ----------

async function askScope(title, text) {
  return choose({
    title,
    text,
    choices: [
      { label: 'Отменить', value: null },
      { label: 'Только этот день', value: 'one' },
      { label: 'Вся серия', value: 'series', kind: 'primary' },
    ],
  });
}

// Перенос или правка времени блока. fields — что меняется у этого дня: date (новый день), start_min, duration_min.
async function patchBlock(b, { date = b.date, start_min, duration_min } = {}) {
  const body = {};
  if (isRepeat(b)) {
    if (start_min !== undefined) body.start_min = start_min;
    if (duration_min !== undefined) body.duration_min = duration_min;
    const scope = await askScope('Изменить повтор', `«Только этот день» — изменится один повтор, ${dayLabel(b.date)}. «Вся серия» — изменятся все повторы.`);
    if (!scope) return false;
    if (scope === 'one') {
      return run(() => api(`/blocks/${b.id}`, { method: 'PATCH', body: { day: date, start_min: start_min === undefined ? b.start_min : start_min, duration_min: duration_min === undefined ? b.duration_min : duration_min, scope: 'one', date: b.date } }));
    }
    if (date !== b.date) body.day = V.shiftBlock(b, date).day;
    if (!Object.keys(body).length) return false;
    return run(() => api(`/blocks/${b.id}`, { method: 'PATCH', body: { ...body, scope: 'series' } }));
  }
  if (isMulti(b)) {
    let cur = b;
    if (date !== b.date) {
      const shift = V.shiftBlock(b, date);
      body.day = shift.day;
      body.day_end = shift.day_end;
      if (shift.day_times) body.day_times = shift.day_times;
      cur = { ...b, day: shift.day, day_end: shift.day_end, day_times: shift.day_times };
    }
    if (start_min !== undefined || duration_min !== undefined) {
      const nextStart = start_min === undefined ? cur.start_min : start_min;
      const nextDur = duration_min === undefined ? cur.duration_min : duration_min;
      Object.assign(body, V.expandDayTimes(cur, date, { start_min: nextStart, duration_min: nextDur }));
    }
    if (!Object.keys(body).length) return false;
    return run(() => api(`/blocks/${b.id}`, { method: 'PATCH', body }));
  }
  if (start_min !== undefined) body.start_min = start_min;
  if (duration_min !== undefined) body.duration_min = duration_min;
  if (date !== b.date) {
    const shift = V.shiftBlock(b, date);
    body.day = shift.day;
  }
  if (!Object.keys(body).length) return false;
  return run(() => api(`/blocks/${b.id}`, { method: 'PATCH', body }));
}

async function removeBlock(b) {
  let scope = null;
  if (isRepeat(b)) {
    scope = await askScope('Убрать из календаря', `Убрать только ${dayLabel(b.date)} или всю серию повтора?`);
    if (!scope) return;
  }
  hidePeek();
  try {
    await api(`/blocks/${b.id}`, { method: 'DELETE', body: scope ? { scope, date: b.date } : undefined });
  } catch (err) {
    toast(err.message, 'error');
    return;
  }
  const hasDayTimes = Boolean(b.day_times && Object.keys(b.day_times).length);
  const back = !isRepeat(b) ? {
    [b.node_id ? 'node_id' : 'item_id']: b.node_id ?? b.item_id,
    day: b.day,
    day_end: b.day_end,
    start_min: hasDayTimes ? null : b.start_min,
    duration_min: hasDayTimes ? null : b.duration_min,
    day_times: hasDayTimes ? b.day_times : null,
  } : null;
  toast(`Убрано из календаря: ${titleOf(b)}`, 'info', back ? { label: 'Вернуть', run: () => run(() => api('/blocks', { method: 'POST', body: back })) } : null);
  await reload();
}

async function tick(b) {
  const item = b.target.kind === 'item';
  const want = !b.done;
  const body = { done: want };
  if (isRepeat(b)) body.date = b.date;
  if (want && b.ask) {
    const finish = await choose({
      title: titleOf(b),
      text: isRepeat(b)
        ? 'Отметить только этот повтор или закончить всё целиком?'
        : `У ${item ? 'дела' : 'задачи'} есть другие несделанные блоки. Отметить только этот или закончить всё целиком?`,
      choices: [
        { label: 'Отменить', value: null },
        { label: item ? 'Дело закрыто' : 'Задача готова', value: true },
        { label: 'Сделано сегодня', value: false, kind: 'primary' },
      ],
    });
    if (finish === null) return false;
    body.finish = finish;
  }
  const out = await run(() => api(`/blocks/${b.id}/done`, { method: 'POST', body }));
  if (out?.finished) toast(item ? 'Сделано. Дело закрыто.' : 'Сделано. Задача получила статус «Готово».');
  return Boolean(out);
}

async function placeFromPool(kind, id, date, startMin = null) {
  const row = poolFind(kind, id);
  if (!row) return;
  const body = { [kind === 'item' ? 'item_id' : 'node_id']: row.id, day: date, duration_min: V.poolDuration(row) };
  if (startMin !== null) body.start_min = startMin;
  await run(() => api('/blocks', { method: 'POST', body }), `«${row.title}» · ${dayLabel(date)}${startMin !== null ? ` · ${clockLabel(startMin)}` : ''}`);
}

async function openWhen(target, { block = null, title = '', suggest = null } = {}) {
  hidePeek();
  const result = await whenDialog({ title, target, block, date: block?.date ?? null, today: S.today, suggest });
  if (!result) return;
  if (result.action === 'created') toast(`«${title.replace(/^«|»$/g, '')}» · ${dayLabel(result.block.day)}`);
  await showDay(result.block?.day);
}

// Период показывает день, на который поставили дело, и перечитывается.
async function showDay(day) {
  if (day && S.view === 'three' && (day < S.day || day > addDays(S.day, 2))) {
    S.day = day;
    S.week = V.mondayOf(day);
  } else if (day && S.view === 'day' && day !== S.day) {
    S.day = day;
    S.week = V.mondayOf(day);
  } else if (day && S.view === 'week' && (day < S.week || day > addDays(S.week, 6))) {
    S.week = V.mondayOf(day);
    S.day = day;
  } else if (day && S.view === 'month' && day.slice(0, 7) !== S.month.slice(0, 7)) {
    S.month = day;
  }
  await reload();
}

// ---------- Карточка дела ----------

function focusMinutes() {
  const n = Number(store.get(KEY_FOCUS));
  return n >= 5 && n <= 45 ? n : 25;
}

const peek = createPeek({
  S,
  categories: D.categories || [],
  today: () => S.today,
  run: (work, ok) => run(work, ok),
  patchBlock: (b, fields) => patchBlock(b, fields),
  removeBlock: (b) => removeBlock(b),
  tick: (b) => tick(b),
  edit: (b) => editBlock(b),
  askScope: (title, text) => askScope(title, text),
  blockById: (id, date) => blockById(id, date),
  anchorOf: (id, date) => anchorOf(id, date),
  focusMinutes,
  dayLabel: (date) => dayLabel(date),
});
const hidePeek = () => peek.hide();
const showPeek = (b, anchor, opts) => peek.show(b, anchor, opts);

function anchorOf(id, date) {
  return $(`.day[data-day="${date}"] .t[data-id="${id}"]`) || $(`.mt[data-id="${id}"][data-date="${date}"]`) || $(`.t[data-id="${id}"]`) || $(`.mt[data-id="${id}"]`);
}

// ---------- Окно «Добавить дело» ----------

const adder = createAdd({
  projects: () => D.projects || [],
  categories: D.categories || [],
  today: () => S.today,
  defaultCategory: () => (S.cat !== 'all' && catName.has(String(S.cat)) ? Number(S.cat) : null),
  dayLabel: (date) => dayLabel(date),
  added: (day) => showDay(day),
  saved: () => reload(),
  askScope: (title, text) => askScope(title, text),
});

function editBlock(b) {
  const opener = anchorOf(b.id, b.date);
  hidePeek();
  adder.open({ edit: b, opener });
}

function openAdd(btn) {
  hidePeek();
  const o = { opener: btn, date: btn.dataset.date || S.today };
  const due = btn.dataset.addDue;
  if (due) {
    const [kind, id] = due.split(':');
    const target = (dayOf(o.date)?.due ?? []).find((t) => t.kind === kind && String(t.id) === id);
    if (target) {
      o.tab = 'task';
      o.date = dueDay(target.due_on, S.today);
      o.project = kind === 'project' ? { id: target.id, title: target.title } : target.project;
      if (kind === 'task') o.taskId = target.id;
    }
  }
  adder.open(o);
}

// ---------- Статистика недели (окно) ----------

function dismissed() {
  try {
    const v = JSON.parse(store.get(KEY_DISMISS) || '{}');
    return v.week === S.week && Array.isArray(v.ids) ? new Set(v.ids.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function statsData() {
  const dates = weekDates();
  const seen = new Map();
  dates.forEach((d) => (dayOf(d)?.blocks ?? []).forEach((b) => {
    if (!b.done) return;
    const key = isRepeat(b) ? `r${b.id}` : `b${b.id}`;
    const row = seen.get(key) ?? { t: titleOf(b), d, n: 0 };
    row.n += 1;
    row.d = d;
    seen.set(key, row);
  }));
  const done = [...seen.values()].sort((a, b) => (a.d < b.d ? 1 : -1));
  const hide = dismissed();
  const againMap = new Map();
  dates.forEach((d) => (dayOf(d)?.blocks ?? []).forEach((b) => {
    if (b.moved >= 2 && !b.done && !hide.has(String(b.id)) && !againMap.has(b.id)) againMap.set(b.id, b);
  }));
  const again = [...againMap.values()];
  const last = addDays(S.week, 13);
  const dls = (S.range?.days ?? []).filter((d) => d.date >= S.week && d.date <= last).flatMap((d) => d.due.map((t) => ({ t: t.title, d: d.date, url: t.url })));
  return { done, again, dls };
}

// «Проекты ждут» и «Проекты стоят» — состояние на сегодня с сервера, перечитывается при каждом открытии окна.
let watch = { state: 'idle', data: null };
let watchAbort = null;

async function loadWatch() {
  watchAbort?.abort();
  watchAbort = new AbortController();
  watch = { state: 'load', data: watch.data };
  try {
    watch = { state: 'ok', data: await api('/calendar/projects', { signal: watchAbort.signal }) };
  } catch (err) {
    if (err?.name === 'AbortError') return;
    watch = { state: 'error', data: null };
  }
  if ($('#cal-stats').open) fillStats();
}

const WAIT_SHOWN = 3;
const idleText = (p) => `${count(p.days, 'день', 'дня', 'дней')} без движения`;

function watchCards(card, empty) {
  if (watch.state !== 'ok') {
    const note = () => empty(watch.state === 'error' ? 'Не удалось загрузить. Открой окно ещё раз.' : 'Загружаю…');
    return [card('link', 'Проекты ждут', '…', note()), card('hourglass', 'Проекты стоят', '…', note())];
  }
  const { waiting, stale, idle_days: idle } = watch.data;
  const waitEl = waiting.length ? waiting.map((p) => {
    const more = p.reasons.length - WAIT_SHOWN;
    const lines = p.reasons.slice(0, WAIT_SHOWN).flatMap((r) => [h('br'), r.text]);
    return h('p', { class: 'sx__w' }, h('a', { href: p.url }, p.title), ...lines, more > 0 ? [h('br'), `и ещё ${more}`] : []);
  }) : empty('Ничего не ждёт');
  const staleEl = stale.length
    ? stale.map((p) => h('div', { class: 'sr2' }, h('span', {}, h('a', { href: p.url }, p.title)), h('span', { class: 'd' }, idleText(p))))
    : empty(`Нет проектов без движения ${count(idle, 'день', 'дня', 'дней')} и дольше`);
  return [card('link', 'Проекты ждут', waiting.length, waitEl), card('hourglass', 'Проекты стоят', stale.length, staleEl)];
}

function fillStats() {
  const { done, again, dls } = statsData();
  const body = $('[data-cal-st-body]');
  const card = (icon, title, n, kids, warn = false) => h('section', { class: `sc${warn ? ' sc--warn' : ''}` }, h('div', { class: 'sc__h' }, ic(icon), h('h3', {}, title), h('span', { class: 'cnt' }, n)), kids);
  const empty = (t) => h('p', {}, t);
  const rows = (a) => (a.length ? a.map((x) => h('div', { class: 'sr2' }, h('span', {}, x.t, x.n > 1 ? ` ×${x.n}` : ''), h('span', { class: 'd' }, dayLabel(x.d)))) : empty('Пока ничего'));
  const againEl = again.length ? again.map((b) => h('div', { class: 'sx', 'data-sx': b.id, 'data-date': b.date },
    h('div', { class: 'sx__t' }, h('span', {}, titleOf(b)), h('span', { class: 'sx__b' }, `×${b.moved}`)),
    h('div', { class: 'sx__p' }, b.target.project?.title ?? 'Дело'),
    h('div', { class: 'sx__a' },
      h('button', { class: 'sbtn sbtn--ink', type: 'button', 'data-sx-act': 'move' }, ic('clock', 'icon--sm'), 'Перенести'),
      h('button', { class: 'sbtn', type: 'button', 'data-sx-act': 'estimate' }, 'Изменить оценку'),
      h('button', { class: 'sbtn', type: 'button', 'data-sx-act': 'drop' }, 'Отложить'),
      h('button', { class: 'ibtn', type: 'button', 'data-sx-act': 'hide', 'aria-label': 'Скрыть до конца недели', title: 'Скрыть до конца недели' }, ic('x', 'icon--sm'))))) : empty('Повторных переносов нет');
  const [waitCard, staleCard] = watchCards(card, empty);
  body.replaceChildren(
    h('div', { class: 'st__range' }, ic('calendar'), weekLabel(), h('small', {}, `Сроки до ${dayLabel(addDays(S.week, 13))}`)),
    h('div', { class: 'st__cols' },
      h('div', { class: 'st__col' }, card('check', 'Завершено', done.length, rows(done)), card('calendar', 'Ближайшие сроки', dls.length, rows(dls)), staleCard),
      h('div', { class: 'st__col' }, card('repeat', 'Повторные переносы', again.length, againEl, again.length > 0), waitCard)));
}

function copyStats() {
  const { done, again, dls } = statsData();
  const md = [
    `# Статистика недели, ${weekLabel()}`, '',
    `## Завершено (${done.length})`, ...done.map((x) => `- ${x.t}${x.n > 1 ? ` ×${x.n}` : ''}, ${dayLabel(x.d)}`), '',
    `## Повторные переносы (${again.length})`, ...again.map((b) => `- ${titleOf(b)} ×${b.moved}`), '',
    `## Ближайшие сроки (${dls.length})`, ...dls.map((x) => `- ${x.t}, ${dayLabel(x.d)}`),
  ];
  if (watch.state === 'ok') {
    const { waiting, stale } = watch.data;
    md.push('', `## Проекты ждут (${waiting.length})`, ...waiting.flatMap((p) => [`- ${p.title}`, ...p.reasons.map((r) => `  - ${r.text}`)]),
      '', `## Проекты стоят (${stale.length})`, ...stale.map((p) => `- ${p.title}, ${idleText(p)}`));
  }
  const text = md.join('\n');
  navigator.clipboard?.writeText(text).then(() => toast('Скопировано как текст'), () => toast('Не удалось скопировать', 'error'));
}

async function onStatsClick(e) {
  const dlg = $('#cal-stats');
  if (e.target === dlg || e.target.closest('[data-cal-st-close]')) {
    dlg.close();
    return;
  }
  if (e.target.closest('[data-cal-st-copy]')) {
    copyStats();
    return;
  }
  const act = e.target.closest('[data-sx-act]');
  if (!act) return;
  const row = act.closest('[data-sx]');
  const b = blockById(row.dataset.sx, row.dataset.date);
  if (!b) return;
  const kind = act.dataset.sxAct;
  if (kind === 'hide') {
    const ids = [...dismissed(), String(b.id)];
    store.set(KEY_DISMISS, JSON.stringify({ week: S.week, ids }));
    fillStats();
    return;
  }
  if (kind === 'move') {
    dlg.close();
    openWhen(b.node_id ? { node_id: b.node_id } : { item_id: b.item_id }, { block: b, title: titleOf(b) });
    return;
  }
  if (kind === 'drop') {
    await removeBlock(b);
    return;
  }
  if (kind === 'estimate') {
    const value = await inputDialog({ title: 'Оценка', label: 'Сколько всего, часов', value: minutesToHours(b.target.estimate_min), ok: 'Сохранить', placeholder: 'Например: 1,5' });
    if (value === null) return;
    const minutes = String(value).trim() === '' ? null : hoursToMinutes(value);
    if (String(value).trim() !== '' && minutes === null) {
      toast('Оценка: число часов, например 1,5.', 'error');
      return;
    }
    const path = b.node_id ? `/nodes/${b.node_id}` : `/plan/${b.item_id}`;
    await run(() => api(path, { method: 'PATCH', body: { estimate_min: minutes } }), 'Оценка сохранена');
  }
}

// ---------- Перетаскивание и растягивание ----------

let dragging = null;
let tlPress = null;
let suppressTlClickUntil = 0;
const mark = h('div', { class: 'dropmark' }, h('span'));

function dropTarget(e) {
  const zone = e.target.closest?.('.day');
  if (!zone) return null;
  const date = zone.dataset.day;
  const tl = $('.timeline', zone);
  const r = tl.getBoundingClientRect();
  const dur = (dragging.block ? dragging.block.duration_min : dragging.dur) || V.DEFAULT_DUR;
  const horiz = isHoriz();
  const inTl = horiz ? (e.clientY >= r.top && e.clientY <= r.bottom && e.clientX >= r.left && e.clientX <= r.right) : (e.clientY >= r.top && e.clientY <= r.bottom);
  const pos = horiz ? (e.clientX - (dragging.offX || 0) - r.left) : (e.clientY - (dragging.offY || 0) - r.top);
  const minute = inTl ? Math.max(0, Math.min(1440 - dur, V.snap15(V.yToMin(scale, pos)))) : null;
  return { date, tl, minute, zone };
}

function onDragStart(e) {
  const card = e.target.closest?.('.t, .pr, .mt[data-id]');
  if (!card) return;
  if (card.matches('.pr')) {
    const row = poolFind(card.dataset.kind, card.dataset.pid);
    dragging = { kind: card.dataset.kind, id: card.dataset.pid, dur: row ? V.poolDuration(row) : null, offY: 0 };
  } else {
    const b = blockById(card.dataset.id, card.dataset.date);
    if (!b) return;
    const cr = card.getBoundingClientRect();
    dragging = { block: b, offY: card.matches('.t--timed') ? e.clientY - cr.top : 0, offX: card.matches('.t--timed') ? e.clientX - cr.left : 0 };
  }
  e.dataTransfer.setData('text/plain', 'office-block');
  e.dataTransfer.effectAllowed = 'move';
  card.classList.add('is-drag');
  hidePeek();
}

function clearDrag() {
  if (dragging) {
    suppressTlClickUntil = Date.now() + 300;
    tlPress = null;
  }
  dragging = null;
  mark.remove();
  $$('.is-drag, .is-drop').forEach((x) => x.classList.remove('is-drag', 'is-drop'));
}

function onDragOver(e) {
  if (!dragging) return;
  const cell = e.target.closest?.('.md');
  if (cell) {
    e.preventDefault();
    $$('.is-drop').forEach((x) => x !== cell && x.classList.remove('is-drop'));
    cell.classList.add('is-drop');
    return;
  }
  const tg = dropTarget(e);
  if (!tg) return;
  e.preventDefault();
  $$('.is-drop').forEach((x) => x !== tg.zone && x.classList.remove('is-drop'));
  tg.zone.classList.add('is-drop');
  if (tg.minute === null) mark.remove();
  else {
    mark.style.setProperty('--top', `${V.timeY(scale, tg.minute)}px`);
    mark.firstChild.textContent = clockLabel(tg.minute);
    if (mark.parentNode !== tg.tl) tg.tl.append(mark);
  }
}

async function onDrop(e) {
  if (!dragging) return;
  const cell = e.target.closest?.('.md');
  const tg = cell ? { date: cell.dataset.day, minute: undefined, zone: cell } : dropTarget(e);
  if (!tg) return;
  e.preventDefault();
  const d = dragging;
  clearDrag();
  if (!d.block) {
    await placeFromPool(d.kind, d.id, tg.date, tg.minute ?? null);
    return;
  }
  const b = d.block;
  const fields = { date: tg.date };
  if (tg.minute !== undefined) {
    // На шкалу — время по месту, выше шкалы — «без времени».
    if (tg.minute !== null) fields.start_min = tg.minute;
    else if (b.start_min !== null) fields.start_min = null;
  }
  if (fields.date === b.date && (fields.start_min === undefined || fields.start_min === b.start_min)) return;
  const ok = await patchBlock(b, fields);
  if (ok) toast(`«${titleOf(b)}» · ${dayLabel(tg.date)}${fields.start_min ? ` · ${clockLabel(fields.start_min)}` : ''}`);
}

function onResizeStart(e) {
  const hd = e.target.closest('.t__rz');
  if (!hd) return;
  e.preventDefault();
  e.stopPropagation();
  tlPress = null;
  suppressTlClickUntil = Date.now() + 300;
  const card = hd.closest('.t');
  const b = blockById(card.dataset.id, card.dataset.date);
  if (!b) return;
  const tl = card.closest('.timeline');
  const start0 = b.start_min;
  const end0 = Math.min(1440, start0 + (b.duration_min || V.DEFAULT_DUR));
  const edge = hd.dataset.rz;
  let ns = start0;
  let ne = end0;
  hidePeek();
  card.draggable = false;
  card.classList.add('is-resizing');
  const horiz = isHoriz();
  document.body.style.cursor = horiz ? 'ew-resize' : 'ns-resize';
  hd.setPointerCapture(e.pointerId);
  const move = (ev) => {
    const tr = tl.getBoundingClientRect();
    const m = V.snap15(V.yToMin(scale, horiz ? ev.clientX - tr.left : ev.clientY - tr.top));
    if (edge === 'bottom') ne = Math.max(start0 + 15, Math.min(1440, m));
    else ns = Math.min(end0 - 15, Math.max(0, m));
    card.style.setProperty('--top', `${V.timeY(scale, ns)}px`);
    card.style.setProperty('--height', `${V.timeY(scale, ne) - V.timeY(scale, ns)}px`);
    const w = card.querySelector('.t__when');
    if (w) w.textContent = `${clockLabel(ns)}–${clockLabel(ne % 1440)}`;
    if (isMulti(b)) drawLinks();
  };
  const up = () => {
    hd.removeEventListener('pointermove', move);
    hd.removeEventListener('pointerup', up);
    hd.removeEventListener('pointercancel', up);
    document.body.style.cursor = '';
    card.draggable = true;
    card.classList.remove('is-resizing');
    suppressTlClickUntil = Date.now() + 300;
    if (ns !== start0 || ne !== end0) {
      patchBlock(b, { start_min: ns, duration_min: Math.min(1440, ne - ns) }).then((ok) => {
        if (!ok) render();
      });
    }
  };
  hd.addEventListener('pointermove', move);
  hd.addEventListener('pointerup', up);
  hd.addEventListener('pointercancel', up);
}

// Порядок дел без времени: Alt + ↑ / ↓ на карточке (POST /blocks/reorder).
async function reorderLoose(card, dir) {
  const flex = card.closest('.flexible');
  const cards = $$(':scope > .t', flex);
  const i = cards.indexOf(card);
  const j = i + dir;
  if (j < 0 || j >= cards.length) return;
  const ids = cards.map((c) => Number(c.dataset.id));
  [ids[i], ids[j]] = [ids[j], ids[i]];
  const date = card.dataset.date;
  const id = card.dataset.id;
  try {
    await api('/blocks/reorder', { method: 'POST', body: { day: date, ids } });
    await loadRange();
    $(`.day[data-day="${date}"] .t[data-id="${id}"] .t__btn`)?.focus();
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ---------- События ----------

function bind() {
  const week = $('#cal-week');
  week.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const card = e.target.closest('.t');
    if (!card || card.contains(e.relatedTarget)) return;
    hoverSpan = card.dataset.span ?? null;
    applyLinked();
  });
  week.addEventListener('pointerout', (e) => {
    const card = e.target.closest('.t');
    if (!card || card.contains(e.relatedTarget)) return;
    hoverSpan = null;
    applyLinked();
  });
  week.addEventListener('focusin', (e) => {
    focusSpan = e.target.matches(':focus-visible') ? e.target.closest('.t')?.dataset.span ?? null : null;
    applyLinked();
  });
  week.addEventListener('focusout', (e) => {
    focusSpan = e.relatedTarget?.closest?.('.t')?.dataset.span ?? null;
    applyLinked();
  });
  week.addEventListener('click', async (e) => {
    const add = e.target.closest('[data-add-open]');
    if (add) {
      openAdd(add);
      return;
    }
    const btn = e.target.closest('.t__btn, .t__tick');
    if (btn) {
      const card = btn.closest('.t');
      const b = blockById(card.dataset.id, card.dataset.date);
      if (!b) return;
      if (btn.matches('.t__btn')) {
        if (S.peek && S.peek.id === b.id && S.peek.date === b.date) hidePeek();
        else showPeek(b, card, { keyboard: e.detail === 0 });
        return;
      }
      hidePeek();
      const keyboard = e.detail === 0;
      const done = await tick(b);
      if (done && keyboard) $(`.day[data-day="${b.date}"] .t[data-id="${b.id}"] .t__tick`)?.focus({ preventScroll: true });
      return;
    }
    const press = tlPress;
    tlPress = null;
    if (e.button !== 0 || dragging || Date.now() < suppressTlClickUntil || S.peek) return;
    const tl = e.target.closest('.timeline');
    if (!tl || e.target.closest('.t, button, a, input, select, textarea, [data-add-open]')) return;
    if (press) {
      if (press.invalid || press.moved || press.tl !== tl) return;
      if (Math.abs(window.scrollX - press.scrollX) > 4 || Math.abs(window.scrollY - press.scrollY) > 4) return;
      if (Math.abs(e.clientX - press.x) > 8 || Math.abs(e.clientY - press.y) > 8) return;
    }
    const sel = window.getSelection?.();
    if (sel && !sel.isCollapsed && sel.toString().trim()) return;
    const day = tl.closest('.day')?.dataset.day;
    if (!day) return;
    const tr = tl.getBoundingClientRect();
    const startMin = V.clickMinute(scale, isHoriz() ? e.clientX - tr.left : e.clientY - tr.top);
    const durationMin = V.clickDuration(startMin);
    hidePeek();
    adder.open({ date: day, tab: 'own', startMin, durationMin });
  });
  week.addEventListener('keydown', (e) => {
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      const card = e.target.closest('.flexible > .t');
      if (!card) return;
      e.preventDefault();
      reorderLoose(card, e.key === 'ArrowUp' ? -1 : 1);
    }
  });
  week.addEventListener('pointerdown', (e) => {
    onResizeStart(e);
    if (e.defaultPrevented) {
      tlPress = { invalid: true };
      return;
    }
    const tl = e.target.closest('.timeline');
    if (!e.isPrimary || e.button !== 0 || dragging || !tl || e.target.closest('.t, button, a, input, select, textarea, [data-add-open]')) {
      tlPress = { invalid: true };
      return;
    }
    tlPress = {
      id: e.pointerId,
      tl,
      x: e.clientX,
      y: e.clientY,
      scrollX: window.scrollX,
      scrollY: window.scrollY,
      moved: false,
    };
  });
  week.addEventListener('pointermove', (e) => {
    if (!tlPress || tlPress.invalid || e.pointerId !== tlPress.id) return;
    if (Math.abs(e.clientX - tlPress.x) > 8 || Math.abs(e.clientY - tlPress.y) > 8) tlPress.moved = true;
  });
  week.addEventListener('pointercancel', (e) => {
    if (tlPress && !tlPress.invalid && e.pointerId === tlPress.id) tlPress = { invalid: true };
  });

  const month = $('#cal-month');
  month.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add-open]');
    if (add && !(phone.matches && add.matches('.mt'))) {
      openAdd(add);
      return;
    }
    const go = e.target.closest('[data-open-day]');
    const cell = e.target.closest('.md');
    if (go || (phone.matches && cell && !e.target.closest('a'))) {
      const date = go ? go.dataset.openDay : cell.dataset.day;
      S.week = V.mondayOf(date);
      S.day = date;
      S.mDay = date;
      setView('week');
      return;
    }
    const chip = e.target.closest('.mt[data-id]');
    if (!chip) return;
    const b = blockById(chip.dataset.id, chip.dataset.date);
    if (!b) return;
    if (S.peek && S.peek.id === b.id && S.peek.date === b.date) hidePeek();
    else showPeek(b, chip, { keyboard: e.detail === 0 });
  });
  month.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const id = e.target.closest('.mt[data-span]')?.dataset.span ?? null;
    $$('.mt[data-span]', month).forEach((x) => x.classList.toggle('is-linked', id !== null && x.dataset.span === id));
  });
  month.addEventListener('pointerleave', () => $$('.mt.is-linked', month).forEach((x) => x.classList.remove('is-linked')));

  document.addEventListener('dragstart', onDragStart);
  document.addEventListener('dragend', clearDrag);
  document.addEventListener('dragover', onDragOver);
  document.addEventListener('drop', onDrop);

  $('[data-cal-prev]').addEventListener('click', () => step(-1));
  $('[data-cal-next]').addEventListener('click', () => step(1));
  $('[data-cal-today]').addEventListener('click', goToday);
  $$('[data-cal-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.calView)));
  $$('[data-cal-dir]').forEach((b) => b.addEventListener('click', () => {
    const d = b.dataset.calDir === 'h' ? 'h' : 'v';
    if (S.dayDir === d) return;
    S.dayDir = d;
    store.set(KEY_DIR, d);
    hidePeek();
    render();
  }));
  $('[data-cal-cats]').addEventListener('click', (e) => {
    const b = e.target.closest('[data-category]');
    if (!b) return;
    S.cat = S.cat === b.dataset.category ? 'all' : b.dataset.category;
    $$('[data-category]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.category === S.cat)));
    render();
  });
  $('[data-cal-imp]').addEventListener('click', (e) => {
    S.imp = !S.imp;
    e.currentTarget.setAttribute('aria-pressed', String(S.imp));
    render();
  });
  const loadBtn = $('[data-cal-load-toggle]');
  const setLoad = (on) => {
    S.loadOn = on;
    $('#cal-load').hidden = !on || S.view === 'month';
    const t = on ? 'Скрыть статистику' : 'Показать статистику';
    loadBtn.querySelector('span').textContent = t;
    loadBtn.setAttribute('aria-expanded', String(on));
    loadBtn.querySelector('use').setAttribute('href', on ? '#i-chart' : '#i-chart-off');
  };
  loadBtn.addEventListener('click', () => {
    setLoad(!S.loadOn);
    store.set(KEY_STATS, S.loadOn ? '1' : '0');
  });
  // На телефоне статистика видна всегда, кнопки нет (макет).
  setLoad(phone.matches || S.loadOn);

  $('#cal-load').addEventListener('click', (e) => {
    const g = e.target.closest('[data-go]');
    if (g) {
      goDay(g.dataset.go);
      return;
    }
    if (e.target.closest('[data-cal-stats]')) {
      fillStats();
      $('#cal-stats').showModal();
      loadWatch();
      return;
    }
    if (e.target.closest('[data-cal-miss]')) {
      if (sideEl().hasAttribute('data-open')) setSide(false);
      else {
        setSide(true);
        $('#cal-miss-t')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }
  });
  $('#cal-strip').addEventListener('click', (e) => {
    const g = e.target.closest('[data-go]');
    if (g) goDay(g.dataset.go);
  });
  $('#cal-stats').addEventListener('click', onStatsClick);

  $('[data-cal-side-toggle]').addEventListener('click', () => setSide(!sideEl().hasAttribute('data-open')));
  const side = $('[data-cal-side]');
  side.addEventListener('click', async (e) => {
    const add = e.target.closest('[data-add-open]');
    if (add) {
      openAdd(add);
      return;
    }
    if (e.target.closest('[data-cal-side-close]')) {
      setSide(false);
      $('[data-cal-side-toggle]').focus({ preventScroll: true });
      return;
    }
    const mv = e.target.closest('[data-mv]');
    if (mv) {
      const row = S.range.missed[Number(mv.closest('[data-mi]').dataset.mi)];
      const to = mv.dataset.mv;
      const date = to === 'tomorrow' ? addDays(S.today, 1) : S.today;
      if (row.type === 'block') {
        if (to === 'drop') removeBlock(row.block);
        else if (await patchBlock(row.block, { date })) toast(`Поставлено на ${to === 'today' ? 'сегодня' : 'завтра'}`);
      } else {
        const t = row.target;
        await run(() => api('/blocks', { method: 'POST', body: { [t.kind === 'item' ? 'item_id' : 'node_id']: t.id, day: date } }), `Поставлено на ${to === 'today' ? 'сегодня' : 'завтра'}`);
      }
      return;
    }
    const wb = e.target.closest('[data-when]');
    if (wb) {
      const pr = wb.closest('.pr');
      const row = poolFind(pr.dataset.kind, pr.dataset.pid);
      if (row) openWhen(pr.dataset.kind === 'item' ? { item_id: row.id } : { node_id: row.id }, { title: `«${row.title}»`, suggest: V.poolDuration(row) });
      return;
    }
    const eb = e.target.closest('[data-item-edit]');
    if (eb) {
      const pr = eb.closest('.pr');
      const row = poolFind('item', pr.dataset.pid);
      if (!row) return;
      const next = await inputDialog({ title: 'Изменить дело', value: row.title, placeholder: 'Название дела', okLabel: 'Сохранить' });
      if (!next || next.trim() === row.title) return;
      try {
        await api(`/plan/${row.id}`, { method: 'PATCH', body: { title: next.trim() } });
        toast('Дело обновлено');
        await loadPool();
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }
    const db = e.target.closest('[data-item-del]');
    if (db) {
      const pr = db.closest('.pr');
      const row = poolFind('item', pr.dataset.pid);
      if (!row) return;
      const ok = await confirmDialog({
        title: 'Удалить дело?',
        message: `Дело «${row.title}» будет удалено из списка.`,
        okLabel: 'Удалить',
        danger: true,
      });
      if (!ok) return;
      try {
        await api(`/plan/${row.id}`, { method: 'DELETE' });
        toast('Дело удалено');
        await loadPool();
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }
    if (e.target.closest('[data-flt-btn]')) {
      S.flt.open = !S.flt.open;
      renderSide();
      if (S.flt.open) $('.fopt', side)?.focus({ preventScroll: true });
      else $('[data-flt-btn]', side)?.focus({ preventScroll: true });
      return;
    }
    const fst = e.target.closest('[data-fst]');
    if (fst) {
      const k = fst.dataset.fst;
      S.flt.status[k] = !S.flt.status[k];
      renderSide();
      $(`[data-fst="${k}"]`, side)?.focus({ preventScroll: true });
      return;
    }
    if (e.target.closest('[data-flt-reset]')) {
      S.flt.project = '';
      Object.keys(S.flt.status).forEach((k) => { S.flt.status[k] = true; });
      renderSide();
      $('[data-flt-reset]', side)?.focus({ preventScroll: true });
      return;
    }
    if (S.flt.open && !e.target.closest('.fltp')) {
      S.flt.open = false;
      renderSide();
    }
    if (e.target.closest('[data-srch-btn]')) {
      S.qOpen = !S.qOpen;
      if (!S.qOpen) S.q = '';
      renderSide();
      $('[data-srch]', side)?.focus({ preventScroll: true });
      return;
    }
    if (e.target.closest('[data-srch-x]')) {
      S.q = '';
      S.qOpen = false;
      renderSide();
      $('[data-srch-btn]', side)?.focus({ preventScroll: true });
      return;
    }
    const tg = e.target.closest('[data-tg]');
    if (tg) {
      const open = poolOpen();
      const key = tg.dataset.tg;
      if (open.has(key)) open.delete(key);
      else open.add(key);
      saveOpen(open);
      renderSide();
      $(`[data-tg="${key}"]`, side)?.focus({ preventScroll: true });
      return;
    }
    if (e.target.closest('[data-wz-clear]')) {
      await setWizardCleared(true);
    }
  });
  side.addEventListener('input', (e) => {
    if (e.target.matches('[data-srch]')) {
      S.q = e.target.value;
      renderSide();
    }
  });
  side.addEventListener('change', (e) => {
    if (e.target.matches('[data-flt-p]')) {
      S.flt.project = e.target.value;
      renderSide();
      $('[data-flt-p]', side)?.focus({ preventScroll: true });
    }
  });
  peek.bind();
  document.addEventListener('click', (e) => {
    if (S.peek && e.target.isConnected && !e.target.closest('.t__btn, .mt, #cal-peek, .t__tick, dialog, .toasts, .amenu')) hidePeek();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || document.querySelector('dialog[open], .datepop:popover-open')) return;
    if (S.peek) {
      peek.closeFocus();
      return;
    }
    if (S.flt.open && sideEl().hasAttribute('data-open')) {
      S.flt.open = false;
      renderSide();
      $('[data-flt-btn]', sideEl())?.focus({ preventScroll: true });
      return;
    }
    if (phone.matches && sideEl().hasAttribute('data-open')) setSide(false);
  });
  // Экранная клавиатура телефона меняет только высоту: окно дела при этом остаётся.
  let widthNow = innerWidth;
  window.addEventListener('resize', () => {
    if (innerWidth === widthNow) return;
    widthNow = innerWidth;
    hidePeek();
  });
  phone.addEventListener('change', () => render());
  document.addEventListener(BLOCKS_EVENT, (e) => {
    if (e.detail?.source !== 'calendar') reload();
  });
}

function tickClock() {
  const { date } = siteClock();
  // Наступил новый день сайта: перечитываем период, сервер вернёт новое «сегодня».
  if (date > S.today) {
    S.today = date;
    reload();
    return;
  }
  if (S.view !== 'month') clockPosition();
}

export function initCalendar() {
  if (!$('[data-cal]')) return;
  S.week = V.mondayOf(S.today);
  S.day = S.today;
  S.month = S.today;
  bind();
  initWizard($('[data-cal-wizard]'), {
    saved: async (spread) => {
      if (spread) setSide(true);
      await reload();
      if (spread) $('#cal-pool')?.scrollIntoView({ block: 'start' });
    },
  });
  // Старые ссылки «/plan/#wizard» приходят сюда через перенаправление с якорем.
  if (location.hash === '#wizard') {
    history.replaceState(null, '', location.pathname + location.search);
    $('[data-cal-wizard]')?.click();
  }
  setSide(!phone.matches && store.get(KEY_SIDE) === '1', { save: false });
  renderPeriod();
  syncView();
  renderSide();
  reload();
  setInterval(() => {
    if (!document.hidden) tickClock();
  }, 30000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) tickClock();
  });
}
