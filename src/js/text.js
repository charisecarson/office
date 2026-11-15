export const STATUSES = { none: 'Без статуса', in_progress: 'В работе', paused: 'Пауза', done: 'Готово' };
export const PROMPT_KIND_LABELS = { common: 'Общий', private: 'Частный', extra: 'Дополнительный' };
export const FLAGS = { urgent: 'Важное и срочное', important: 'Важное', none: 'Без метки' };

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

export function flagIcon(flag, labelled = false) {
  const svg = icon('flag', 'icon--sm flag');
  svg.dataset.flag = flag;
  if (labelled) {
    svg.removeAttribute('aria-hidden');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', FLAGS[flag]);
    const title = document.createElementNS(SVG, 'title');
    title.textContent = FLAGS[flag];
    svg.prepend(title);
  }
  return svg;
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
