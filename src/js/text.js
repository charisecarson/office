export const STATUSES = { none: 'Без статуса', in_progress: 'В работе', paused: 'Пауза', done: 'Готово' };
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
