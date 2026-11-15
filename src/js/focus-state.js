export const FOCUS_MIN = 5;
export const FOCUS_MAX = 45;
export const FOCUS_STEP = 5;
export const GOAL_MAX = 200;

export function validMinutes(n) {
  return Number.isInteger(n) && n >= FOCUS_MIN && n <= FOCUS_MAX && n % FOCUS_STEP === 0;
}

// Состояние из памяти браузера: всё, что пришло извне, проверяется, адрес сводится к пути своего сайта.
// Свободная сессия: task и url равны null, title — цель (может быть пустой).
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
  return { task, title: title.slice(0, 300), url: path, start, end, miss };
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
