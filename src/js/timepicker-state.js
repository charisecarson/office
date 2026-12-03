// Свой выбор времени: разбор набранного, маска, шаги сетки, переходы с клавиатуры. Чистые функции без DOM (тесты — tests/timepicker.test.mjs).
// Время — строка «ЧЧ:ММ», 24 часа.
export const HOURS = Array.from({ length: 24 }, (_, i) => i);
export const MINUTE_STEP = 5;
export const MINUTES = Array.from({ length: 60 / MINUTE_STEP }, (_, i) => i * MINUTE_STEP);
export const GRID_COLS = 6;

const pad = (n) => String(n).padStart(2, '0');
export const makeClock = (h, m) => `${pad(h)}:${pad(m)}`;

export const isClock = (value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value ?? ''));

// «10:30» → { h: 10, m: 30 }; не время → null
export function splitClock(value) {
  if (!isClock(value)) return null;
  const [h, m] = String(value).split(':').map(Number);
  return { h, m };
}

function plural(n, [one, few, many]) {
  const t = n % 100;
  if (t >= 11 && t <= 14) return many;
  if (n % 10 === 1) return one;
  if (n % 10 >= 2 && n % 10 <= 4) return few;
  return many;
}

export const hoursText = (n) => `${n} ${plural(n, ['час', 'часа', 'часов'])}`;
export const minutesText = (n) => `${n} ${plural(n, ['минута', 'минуты', 'минут'])}`;

// Набранное → «ЧЧ:ММ» или null. Принимает 9:30, 09:30, 9.30, 9 30, 9-30, 0930, 930; одно число — часы («9» → 09:00).
// Часы больше 23 и минуты больше 59 — null.
export function parseClock(text) {
  const t = String(text ?? '').trim();
  let h;
  let m;
  if (/^\d{3,4}$/.test(t)) {
    h = t.slice(0, t.length - 2);
    m = t.slice(-2);
  } else if (/^\d{1,2}$/.test(t)) {
    h = t;
    m = '0';
  } else {
    const parts = t.split(/[:.\-\s]+/);
    if (parts.length !== 2 || !/^\d{1,2}$/.test(parts[0]) || !/^\d{2}$/.test(parts[1])) return null;
    [h, m] = parts;
  }
  const hh = Number(h);
  const mm = Number(m);
  return hh < 24 && mm < 60 ? makeClock(hh, mm) : null;
}

// Маска при наборе: цифры и двоеточие, любой разделитель становится двоеточием, после двух цифр часов двоеточие
// ставится само (при стирании — нет). Цифра часов больше 2 в начале — это один знак часов: «9» + «3» → «9:3».
export function maskClock(text, deleting = false) {
  const raw = String(text ?? '').replace(/[^\d:.\-\s]/g, '');
  if (/[:.\-\s]/.test(raw)) {
    const [h, ...rest] = raw.split(/[:.\-\s]+/);
    return `${h.slice(0, 2)}:${rest.join('').replace(/\D/g, '').slice(0, 2)}`.slice(0, 5);
  }
  const d = raw.slice(0, 4);
  if (d.length <= 1) return d;
  const hourLen = d.length === 2 ? 2 : (Number(d.slice(0, 2)) < 24 ? 2 : 1);
  if (d.length === 2) return Number(d) < 24 ? (deleting ? d : `${d}:`) : `${d[0]}:${d[1]}`;
  return `${d.slice(0, hourLen)}:${d.slice(hourLen)}`.slice(0, 5);
}

// Ближайшая позиция шага минут: 32 → 30, 58 → 55
export const nearestMinute = (m) => Math.min(55, Math.round(m / MINUTE_STEP) * MINUTE_STEP);

// Позиция в сетке из count ячеек по cols в ряд после клавиши; null — клавиша не сеточная. Края не зацикливаются.
export function moveGrid(index, key, count, cols = GRID_COLS) {
  const row = Math.floor(index / cols) * cols;
  switch (key) {
    case 'ArrowLeft': return Math.max(0, index - 1);
    case 'ArrowRight': return Math.min(count - 1, index + 1);
    case 'ArrowUp': return index - cols >= 0 ? index - cols : index;
    case 'ArrowDown': return index + cols < count ? index + cols : index;
    case 'Home': return row;
    case 'End': return Math.min(count - 1, row + cols - 1);
    default: return null;
  }
}
