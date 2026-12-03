export const FOCUS_MIN = 5;
export const FOCUS_MAX = 45;
export const FOCUS_STEP = 5;
export const GOAL_MAX = 200;
export const LOG_MAX = 20;

export function validMinutes(n) {
  return Number.isInteger(n) && n >= FOCUS_MIN && n <= FOCUS_MAX && n % FOCUS_STEP === 0;
}

// Состояние из памяти браузера: всё, что пришло извне, проверяется, адрес сводится к пути своего сайта.
// Свободная сессия: task и url равны null, title — цель (может быть пустой).
// logged — отрезок сессии над задачей уже отдан на запись (шаг 9.4); у свободной сессии признака нет.
export function parseFocus(raw, origin) {
  let v;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object') return null;
  const { task, title, url, start, end, miss } = v;
  if (typeof title !== 'string') return null;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > FOCUS_MAX * 60000) return null;
  if (!Number.isInteger(miss) || miss < 0) return null;
  if (task === null) {
    if (url !== null) return null;
    return { task: null, title: title.slice(0, GOAL_MAX), url: null, start, end, miss: 0 };
  }
  if (!Number.isInteger(task) || task < 1 || typeof url !== 'string') return null;
  let path;
  try {
    const u = new URL(url, origin);
    if (u.origin !== origin) return null;
    path = u.pathname;
  } catch {
    return null;
  }
  return { task, title: title.slice(0, 300), url: path, start, end, miss, logged: v.logged === true };
}

// Фактические минуты отрезка: от начала до остановки, но не дольше заданной длины. Округляются до целых.
export function spentMinutes(state, now) {
  return Math.min(FOCUS_MAX, Math.max(0, Math.round((Math.min(now, state.end) - state.start) / 60000)));
}

// Запись для сервера: задача, начало отрезка в секундах эпохи, минуты. Таймер без задачи и отрезок короче
// полминуты (округляется до нуля) не записываются.
export function logEntry(state, now) {
  if (!state || state.task === null) return null;
  const minutes = spentMinutes(state, now);
  return minutes < 1 ? null : { task: state.task, start: Math.floor(state.start / 1000), minutes };
}

// Очередь неотправленных записей из памяти браузера: мусор отбрасывается, повторы одной сессии схлопываются.
export function parseLog(raw) {
  let v;
  try {
    v = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(v)) return [];
  const seen = new Set();
  const out = [];
  v.forEach((e) => {
    if (!e || typeof e !== 'object') return;
    const { task, start, minutes } = e;
    if (!Number.isInteger(task) || task < 1 || !Number.isInteger(start) || start < 1) return;
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > FOCUS_MAX) return;
    const key = `${task}:${start}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ task, start, minutes });
  });
  return out.slice(-LOG_MAX);
}

export function clock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function progress(state, now) {
  return Math.min(1, Math.max(0, (now - state.start) / (state.end - state.start)));
}

// Ступень растения: 0 росток, 1–3 листья, 4 цветок в конце сессии.
export function stage(p) {
  if (p >= 1) return 4;
  if (p >= 0.75) return 3;
  if (p >= 0.5) return 2;
  if (p >= 0.25) return 1;
  return 0;
}

export const thoughtBody = (text) => {
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return { html: lines.map((l) => `<p>${esc(l)}</p>`).join(''), md: lines.join('\n\n') };
};

// Положение и свёрнутость карточки (память браузера, у каждого устройства свои). x, y — левый верхний угол в пикселях
// окна; null — положение по умолчанию (внизу слева). Всё, что пришло извне, проверяется.
export const PLACE_MARGIN = 8;
const COORD_MAX = 100000;

export function parsePlace(raw) {
  let v;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object') return null;
  const coord = (n) => (Number.isFinite(n) && Math.abs(n) <= COORD_MAX ? Math.round(n) : null);
  const x = coord(v.x);
  const y = coord(v.y);
  const placed = x !== null && y !== null;
  return { x: placed ? x : null, y: placed ? y : null, min: v.min === true };
}

// Карточка не выходит за край окна: поправка по обеим осям; если окно меньше карточки, прижимается к левому верхнему краю.
export function clampPlace(x, y, w, h, vw, vh, margin = PLACE_MARGIN) {
  const fit = (pos, size, view) => Math.max(margin, Math.min(pos, view - size - margin));
  return { x: Math.round(fit(x, w, vw)), y: Math.round(fit(y, h, vh)) };
}
