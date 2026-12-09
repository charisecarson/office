import { api, config, BLOCKS_EVENT } from './api.js';
import { toast } from './toast.js';
import { FLAGS, el, icon } from './text.js';
import { choose } from './dialog.js';
import { setAlertTitle } from './title.js';
import { WEEKDAYS, clockLabel, dateText, minutesLabel, weekdayOf } from './calendar-text.js';
import { FOCUS_MIN, FOCUS_MAX, FOCUS_STEP } from './focus-state.js';
import { dueReminders, loadInfo, missedText, nowAndNext, parseSeen, remindKey, timeRange } from './today-state.js';
import { renderHomeToday } from './home-today.js';

// Блок «Сегодня» в правой колонке и напоминания о начале блока (шаг 9.3; ТЗ, 11.4). Напоминания работают на любой
// странице владелицы, блок — там, где он включён в настройках. Время сверяется раз в минуту, данные — раз в 10 минут.
const SEEN = 'office-reminded';
const REFRESH_MS = 600000;
const STALE_MS = 60000;

let data = null;
let loadedAt = 0;
let section = null;
let reminding = new Set();
const planUrl = () => `${config.home}calendar/`;

function read() {
  try {
    return JSON.parse(document.getElementById('office-today')?.textContent || 'null');
  } catch {
    return null;
  }
}

// Который час на сайте: сервер прислал секунды от полуночи, дальше идут часы страницы.
const siteSeconds = () => data.now_sec + Math.floor((Date.now() - loadedAt) / 1000);
const nowMin = () => Math.floor(siteSeconds() / 60);

function accept(next) {
  data = next;
  loadedAt = Date.now();
}

export async function refresh() {
  try {
    accept(await api('/calendar/today'));
    render();
    remind();
  } catch {
    // Нет связи: блок остаётся с прежними данными, следующая попытка — по расписанию.
  }
}

const urlOf = (target) => (target.kind === 'item' ? target.url ?? planUrl() : target.url);

function flagDot(flag) {
  if (flag !== 'important' && flag !== 'urgent') return null;
  const dot = el('span', 'today__flag');
  dot.dataset.flag = flag;
  dot.title = FLAGS[flag];
  dot.setAttribute('aria-label', FLAGS[flag]);
  dot.setAttribute('role', 'img');
  return dot;
}

function titleLink(target, cls, showFlag = false) {
  const a = el('a', cls, target.title);
  a.href = urlOf(target);
  if (target.kind === 'item') a.title = target.url ? 'Шаг «Пути к цели»: открыть страницу' : 'Дело без проекта: открыть календарь';
  if (showFlag) {
    const dot = flagDot(target.flag);
    if (dot) a.append(dot);
  }
  return a;
}

function focusControl(target) {
  if (target.kind === 'item') {
    const b = el('button', 'btn btn--raised btn--sm');
    b.type = 'button';
    b.dataset.focusFree = '';
    b.dataset.focusGoal = target.title;
    b.append(icon('timer', 'icon--sm'), 'Фокус');
    return b;
  }
  const menu = el('details', 'menu');
  menu.dataset.focusTask = String(target.id);
  menu.dataset.focusTitle = target.title;
  menu.dataset.focusUrl = target.url;
  const summary = el('summary', 'btn btn--raised btn--sm');
  summary.setAttribute('aria-label', 'Фокус-сессия: выбрать длину');
  summary.append(icon('timer', 'icon--sm'), 'Фокус', icon('chev-down', 'icon--sm icon--chev'));
  const list = el('div', 'menu__list');
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', 'Длина фокус-сессии');
  for (let m = FOCUS_MIN; m <= FOCUS_MAX; m += FOCUS_STEP) {
    const item = el('button', 'menu__item', `${m} минут`);
    item.type = 'button';
    item.dataset.focusStart = String(m);
    list.append(item);
  }
  menu.append(summary, list);
  return menu;
}

// Дело с меткой «Важное» или «Важное и срочное»: кружок после названия и data-flag на строке
function markFlag(node, block) {
  const flag = block.target?.flag;
  if (!block.done && (flag === 'important' || flag === 'urgent')) node.dataset.flag = flag;
}

function nowPart(blocks) {
  const { now } = nowAndNext(blocks, nowMin());
  if (!now) return [];
  const box = el('div', 'today__now');
  box.dataset.todayNow = String(now.id);
  markFlag(box, now);
  if (reminding.has(remindKey(now))) box.dataset.remind = '';
  box.append(el('p', 'today__label', `Сейчас · ${timeRange(now)}`), titleLink(now.target, 'today__title', !now.done), focusControl(now.target));
  return [box];
}

function blockRow(block) {
  const li = el('li', 'row today__row');
  li.dataset.todayRow = String(block.id);
  markFlag(li, block);
  const check = el('input', 'check');
  check.type = 'checkbox';
  check.id = `today-b-${block.id}`;
  check.checked = block.done;
  check.setAttribute('aria-label', `Сделано: ${block.target.title}`);
  const time = el('span', 'today__time', block.start_min === null ? '' : clockLabel(block.start_min));
  const sub = [block.span ? `день ${block.span.n} из ${block.span.of}` : '', minutesLabel(block.duration_min)].filter(Boolean).join(' · ');
  li.append(check, time, titleLink(block.target, 'row__text', !block.done));
  if (sub) li.append(el('span', 'row__sub today__sub', sub));
  return li;
}

function planPart(day) {
  if (!day.blocks.length && !day.due.length) return [el('p', 'block-empty', 'На сегодня ничего не запланировано.')];
  const list = el('ul', 'today__plan');
  list.setAttribute('aria-label', 'План на день');
  day.due.forEach((target) => {
    const li = el('li', 'row today__row today__row--due');
    if (target.flag === 'important' || target.flag === 'urgent') li.dataset.flag = target.flag;
    li.append(icon('calendar', 'icon--sm'), el('span', 'today__time', 'срок'), titleLink(target, 'row__text', true));
    list.append(li);
  });
  day.blocks.forEach((b) => list.append(blockRow(b)));
  return [list];
}

function missedPart(missed) {
  const text = missedText(missed);
  if (!text) return [];
  const box = el('details', 'today__missed');
  box.append(el('summary', 'today__missed-sum', text));
  const list = el('ul', 'today__missed-list');
  missed.list.forEach((row) => {
    const li = el('li', 'today__missed-row');
    const a = el('a', '', row.title);
    a.href = row.kind === 'item' ? planUrl() : row.url;
    li.append(el('span', 'today__time', `${row.type === 'due' ? 'срок ' : ''}${dateText(row.date, data.today)}`), a);
    list.append(li);
  });
  box.append(list);
  const total = missed.blocks + missed.due;
  if (total > missed.list.length) box.append(el('p', 'today__more', `и ещё ${total - missed.list.length}`));
  const cal = el('a', 'today__cal', 'Открыть календарь');
  cal.href = planUrl();
  box.append(cal);
  return [box];
}

function render() {
  if (data && document.querySelector('[data-home]')) renderHomeToday(data, { setBlockDone, refresh });
  if (!section || !data) return;
  // Открытое меню «Фокус» и раскрытый список переживают перерисовку раз в минуту.
  const openMissed = section.querySelector('.today__missed')?.open ?? false;
  if (section.querySelector('.menu[open]')) return;
  const day = data.day;
  section.querySelector('[data-today-date]').textContent = `${dateText(data.today, data.today)}, ${WEEKDAYS[weekdayOf(data.today)]}`;
  const load = loadInfo(day);
  const meta = section.querySelector('[data-today-load]');
  meta.textContent = load.text;
  meta.toggleAttribute('data-over', load.over);
  meta.title = load.over ? 'Запланировано больше, чем лимит дня минус резерв' : 'Загрузка дня';

  const parts = [];
  if (data.parts.now) parts.push(...nowPart(day.blocks));
  if (data.parts.plan) parts.push(...planPart(day));
  if (data.parts.missed) parts.push(...missedPart(data.missed));
  section.querySelector('[data-today-body]').replaceChildren(...parts);
  const missed = section.querySelector('.today__missed');
  if (missed) missed.open = openMissed;
}

// Отметка блока: правила те же, что в календаре (ТЗ, 11.3). Единственный несделанный блок закрывает задачу сам, у повтора
// и у задачи с несколькими блоками — выбор. Возвращает true, если отметка записана; блок «Сегодня» и таймлайн главной
// пользуются одной функцией.
export async function setBlockDone(id, done) {
  const block = data?.day.blocks.find((b) => b.id === id);
  if (!block) return false;
  const item = block.target.kind === 'item';
  const body = { done };
  if (block.repeat_kind) body.date = block.date;
  if (done && block.ask) {
    const finish = await choose({
      title: block.target.title,
      text: block.repeat_kind
        ? 'Отметить только сегодняшний повтор или закончить всё целиком?'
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
  try {
    const result = await api(`/blocks/${id}/done`, { method: 'POST', body });
    if (result.finished) {
      toast(item ? 'Сделано. Дело закрыто.' : 'Сделано. Задача получила статус «Готово».', 'info', { label: 'Обновить', run: () => location.reload() });
    }
    await refresh();
    document.dispatchEvent(new CustomEvent(BLOCKS_EVENT, { detail: { source: 'today' } }));
    return true;
  } catch (err) {
    toast(err.message, 'error');
    return false;
  }
}

async function mark(check) {
  const id = Number(check.closest('[data-today-row]').dataset.todayRow);
  const want = check.checked;
  check.disabled = true;
  if (!(await setBlockDone(id, want))) {
    check.checked = !want;
    check.disabled = false;
  }
}

function seen() {
  try {
    return parseSeen(localStorage.getItem(SEEN), data.today);
  } catch {
    return [...reminding];
  }
}

// Одно напоминание на блок на устройство: показанные помнит браузер. Без звука и системных уведомлений (№ 315).
function remind() {
  if (!data?.reminders) return;
  const known = seen();
  const due = dueReminders(data.day.blocks, nowMin(), [...known, ...reminding]);
  if (!due.length) return;
  due.forEach((block) => {
    const key = remindKey(block);
    reminding.add(key);
    const text = `${clockLabel(block.start_min)} · ${block.target.title}`;
    setAlertTitle(`⏰ ${text}`);
    toast(text, 'info', { label: 'Открыть', run: () => { location.href = urlOf(block.target); } }, {
      sticky: true,
      onClose: () => {
        reminding.delete(key);
        if (!reminding.size) setAlertTitle(null);
        render();
      },
    });
  });
  try {
    localStorage.setItem(SEEN, JSON.stringify([...known, ...due.map(remindKey)]));
  } catch {
    // Память браузера недоступна: напоминание повторится после перезагрузки страницы.
  }
  render();
}

function tick() {
  if (siteSeconds() >= 86400 || Date.now() - loadedAt >= REFRESH_MS) {
    refresh();
    return;
  }
  render();
  remind();
}

export function initToday() {
  const first = read();
  if (!first) return;
  accept(first);
  section = document.querySelector('[data-today-block]');
  reminding = new Set();

  section?.addEventListener('change', (e) => {
    const check = e.target.closest('.today__row .check');
    if (check) mark(check);
  });
  document.addEventListener(BLOCKS_EVENT, (e) => {
    if (e.detail?.source !== 'today') refresh();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - loadedAt >= STALE_MS) refresh();
  });

  render();
  remind();
  // Сверка в начале каждой минуты: напоминание приходит вовремя, а не через 59 секунд.
  const align = () => {
    tick();
    setTimeout(align, 60000 - (Date.now() % 60000) + 500);
  };
  setTimeout(align, 60000 - (Date.now() % 60000) + 500);
}
