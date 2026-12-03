// Порядок — порядок меню статуса и колонок канбана. Тот же список в Projects::STATUSES и OFFICE_APP_STATUSES.
export const STATUSES = { deadline: 'Дедлайн', in_progress: 'В работе', queued: 'В очереди', paused: 'Пауза', none: 'Без статуса', done: 'Готово' };
// «Активные»: учитываются как «в работе» (проекты в работе, чек-листы в работе, кольцо дня). «В очереди» не активный.
export const ACTIVE = ['in_progress', 'deadline'];
const STATUS_COLORS = { deadline: 'var(--st-deadline)', in_progress: 'var(--st-progress)', queued: 'var(--st-queue)', paused: 'var(--st-pause)', done: 'var(--st-done)' };
// Сегменты кольца по счётчикам статусов; «Без статуса» в кольце не рисуется.
export const statusSegments = (counts) => Object.entries(STATUS_COLORS).map(([key, color]) => [color, counts[key] ?? 0]);
export const FLAGS = { urgent: 'Важное и срочное', important: 'Важное', none: 'Без метки' };
// Порядок и классы меток в меню календаря: окно дела и «Добавить дело» (calendar.css, .pk__tag--*)
export const FLAG_ORDER = ['none', 'important', 'urgent'];
export const FLAG_CLASS = { none: 'pk__tag--none', important: 'pk__tag--imp', urgent: 'pk__tag--urgent' };

export function plural(n, one, few, many) {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return one;
  if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return few;
  return many;
}

export function count(n, one, few, many) {
  return `${n} ${plural(n, one, few, many)}`;
}

export function line(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

const SVG = 'http://www.w3.org/2000/svg';

export function icon(name, classes = '') {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', `icon ${classes}`.trim());
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

// Метка текстом: «Важное», «Важное и срочное»; у задачи без метки — «Метка», её показывает только наведение.
export function flagMark(flag) {
  const mark = document.createElement('span');
  mark.className = 'flag-mark';
  mark.dataset.flag = flag;
  mark.textContent = flag === 'none' ? 'Метка' : FLAGS[flag];
  return mark;
}

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

export function clock(date) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function when(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff === 0) return `сегодня в ${clock(d)}`;
  if (diff === 1) return `вчера в ${clock(d)}`;
  const date = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? `${date} в ${clock(d)}` : `${date} ${d.getFullYear()}`;
}

export function size(bytes) {
  const units = ['Б', 'КБ', 'МБ', 'ГБ'];
  let n = Number(bytes) || 0;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i += 1;
  }
  const text = i === 0 || n >= 10 ? String(Math.round(n)) : n.toFixed(1).replace('.', ',');
  return `${text} ${units[i]}`;
}

export function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function day(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  const text = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? text : `${text} ${d.getFullYear()}`;
}
