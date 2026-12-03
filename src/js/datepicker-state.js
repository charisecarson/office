// Свой выбор даты: сетка месяца, переходы с клавиатуры, подписи. Чистые функции без DOM (тесты — tests/datepicker.test.mjs).
// Даты — строки «ГГГГ-ММ-ДД»; недели с понедельника. Расчёт по UTC, чтобы часовой пояс устройства ничего не сдвигал.
import { isDate, addDays, weekdayOf, WEEKDAYS, weekdayName } from './calendar-text.js';

export const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
export const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const GENITIVE = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
export { WEEKDAYS };

const pad = (n) => String(n).padStart(2, '0');
export const makeIso = (y, m, d) => `${String(y).padStart(4, '0')}-${pad(m)}-${pad(d)}`;

export function parseIso(value) {
  if (!isDate(value)) return null;
  const [y, m, d] = String(value).split('-').map(Number);
  return { y, m, d };
}

export const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

// «17 ноября 2026, вторник»
export function longText(iso) {
  const p = parseIso(iso);
  return p ? `${p.d} ${GENITIVE[p.m - 1]} ${p.y}` : '';
}

export function longTextWeekday(iso) {
  const p = parseIso(iso);
  return p ? `${longText(iso)}, ${weekdayName(weekdayOf(iso)).toLowerCase()}` : '';
}

export const monthTitle = (y, m) => `${MONTHS[m - 1]} ${y}`;

// Месяц со сдвигом: { y, m }
export function shiftMonth(y, m, delta) {
  const index = y * 12 + (m - 1) + delta;
  return { y: Math.floor(index / 12), m: (index % 12) + 1 };
}

export function clampIso(iso, min, max) {
  if (isDate(min) && iso < min) return min;
  if (isDate(max) && iso > max) return max;
  return iso;
}

// Шесть недель, начиная с понедельника недели, где стоит 1-е число. Ячейка: iso, day, inMonth, today, selected, disabled.
export function monthGrid(y, m, { selected = '', today = '', min = '', max = '' } = {}) {
  const first = makeIso(y, m, 1);
  const start = addDays(first, -weekdayOf(first));
  return Array.from({ length: 42 }, (_, i) => {
    const iso = addDays(start, i);
    const p = parseIso(iso);
    return {
      iso,
      day: p.d,
      inMonth: p.y === y && p.m === m,
      today: iso === today,
      selected: iso === selected,
      disabled: (isDate(min) && iso < min) || (isDate(max) && iso > max),
    };
  });
}

// День, на который переходит фокус по клавише; null — клавиша не календарная.
// Стрелки: день и неделя; Home и End: начало и конец недели; PageUp и PageDown: месяц, с Shift — год.
export function moveFocus(iso, key, shift = false) {
  const p = parseIso(iso);
  if (!p) return null;
  switch (key) {
    case 'ArrowLeft': return addDays(iso, -1);
    case 'ArrowRight': return addDays(iso, 1);
    case 'ArrowUp': return addDays(iso, -7);
    case 'ArrowDown': return addDays(iso, 7);
    case 'Home': return addDays(iso, -weekdayOf(iso));
    case 'End': return addDays(iso, 6 - weekdayOf(iso));
    case 'PageUp':
    case 'PageDown': {
      const to = shiftMonth(p.y, p.m, (key === 'PageUp' ? -1 : 1) * (shift ? 12 : 1));
      return makeIso(to.y, to.m, Math.min(p.d, daysIn(to.y, to.m)));
    }
    default: return null;
  }
}

// «17.11.2026»: так дата показана в поле и так её набирают.
export function formatTyped(iso) {
  const p = parseIso(iso);
  return p ? `${pad(p.d)}.${pad(p.m)}.${String(p.y).padStart(4, '0')}` : '';
}

// Набранное → «ГГГГ-ММ-ДД» или null. Принимает 17.11.2026, 17.11.26, 17/11/2026, 17-11-26, 17 11 2026 и 17112026;
// двузначный год — 20ГГ. Несуществующая дата (31.02) и год раньше 1000-го — null.
export function parseTyped(text) {
  const t = String(text ?? '').trim();
  let parts;
  if (/^\d{8}$/.test(t)) parts = [t.slice(0, 2), t.slice(2, 4), t.slice(4)];
  else if (/^\d{6}$/.test(t)) parts = [t.slice(0, 2), t.slice(2, 4), t.slice(4)];
  else parts = t.split(/[.\-/\s]+/);
  if (parts.length !== 3 || !/^\d{1,2}$/.test(parts[0]) || !/^\d{1,2}$/.test(parts[1]) || !/^(\d{2}|\d{4})$/.test(parts[2])) return null;
  const year = parts[2].length === 2 ? 2000 + Number(parts[2]) : Number(parts[2]);
  if (year < 1000) return null;
  const iso = makeIso(year, Number(parts[1]), Number(parts[0]));
  return isDate(iso) ? iso : null;
}

// Маска при наборе: оставляет цифры и точки, любой разделитель становится точкой, после дня и месяца точка ставится сама
// (при стирании — нет). Не длиннее десяти знаков.
export function maskTyped(text, deleting = false) {
  let t = String(text ?? '').replace(/[^\d./\-\s]/g, '').replace(/[/\-\s]/g, '.').replace(/\.{2,}/g, '.').replace(/^\./, '');
  if (!deleting && (/^\d{2}$/.test(t) || /^\d{2}\.\d{2}$/.test(t))) t += '.';
  return t.slice(0, 10);
}

// Подходит ли дата под границы поля.
export const withinLimits = (iso, min, max) => clampIso(iso, min, max) === iso;
