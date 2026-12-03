// Чистые функции страницы «Путь к цели» (без DOM; их проверяет tests/goal-path.test.mjs). Даты — строки ГГГГ-ММ-ДД, счёт по UTC,
// чтобы переход на летнее время не сдвигал дни. Пределы те же, что в Goal_Path на сервере.

export const GOALS_MAX = 10;
export const STAGES_MAX = 30;
export const STEPS_MAX = 400;
export const LOG_MAX = 1500;
export const NUM_MAX = 9999999;
export const COLORS = 6;

const DAY = 86400000;

export const toMs = (iso) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
export const fromMs = (ms) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (iso, n) => fromMs(toMs(iso) + n * DAY);
export const diffDays = (a, b) => Math.round((toMs(b) - toMs(a)) / DAY);

// Сегодня по местному времени браузера.
export function localDay(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

export const isDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && fromMs(toMs(v)) === v && v >= '2020-01-01';

export function newId() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
}

const posInt = (v, max) => (Number.isInteger(v) && v >= 0 && v <= max ? v : null);
const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

function parse(raw) {
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

export function parseGoal(raw) {
  const v = parse(raw);
  if (!v) return null;
  const n = text(v.n, 80);
  const t = posInt(v.t, NUM_MAX);
  if (!n || !t || !['m', 'w', 'c'].includes(v.p)) return null;
  if (v.p === 'c' && !(isDay(v.s) && isDay(v.e) && v.s <= v.e)) return null;
  return { n, t, u: text(v.u, 20), p: v.p, s: v.p === 'c' ? v.s : '', e: v.p === 'c' ? v.e : '', c: posInt(v.c, COLORS) || 1, o: posInt(v.o, 99999) ?? 0 };
}

export const goalJson = (g) => JSON.stringify({ n: g.n, t: g.t, u: g.u, p: g.p, s: g.p === 'c' ? g.s : '', e: g.p === 'c' ? g.e : '', c: g.c, o: g.o });

function parseStage(raw) {
  const v = parse(raw);
  const t = v && text(v.t, 100);
  return t ? { t, o: posInt(v.o, 99999) ?? 0 } : null;
}

export const STEP_HTML_MAX = 2200;
export const STEP_WHY_MAX = 1000;
export const STEP_DESC_MAX = 6000;

const escHtml = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function parseStep(raw) {
  const v = parse(raw);
  const t = v && text(v.t, 200);
  if (!t) return null;
  const h = typeof v.h === 'string' && v.h.length <= STEP_HTML_MAX ? v.h : '';
  const why = (x) => (typeof x === 'string' ? x.trim().slice(0, STEP_WHY_MAX) : '');
  // Прежние «Зачем» и «Как» (шаг 58) при чтении склеиваются в описание; при следующей записи сервер хранит уже только описание.
  const legacy = [['Зачем', why(v.w)], ['Как', why(v.k)]].filter(([, x]) => x).map(([l, x]) => `<p><strong>${l}:</strong> ${escHtml(x)}</p>`).join('');
  const base = typeof v.x === 'string' ? v.x : '';
  return { t, o: posInt(v.o, 99999) ?? 0, d: v.d === 1, h, x: base + legacy };
}

export function parseLog(raw) {
  const m = /^(\d{4}-\d{2}-\d{2}) ([1-9]\d{0,6})$/.exec(String(raw));
  return m && isDay(m[1]) ? { day: m[1], n: Number(m[2]) } : null;
}

const byOrder = (a, b) => a.o - b.o || (a.id < b.id ? -1 : 1);

// Из значений страницы: название, формулировка, срок плана (cfg.start, cfg.end), цели, этапы с шагами, записи по целям. Записи без цели и шаги без этапа пропускаются.
export function readState(values) {
  const goals = [];
  const stages = [];
  const steps = [];
  const logs = new Map();
  for (const [key, raw] of Object.entries(values)) {
    let m;
    if ((m = /^goal\.([a-z0-9]{4,16})$/.exec(key))) {
      const g = parseGoal(raw);
      if (g) goals.push({ id: m[1], ...g });
    } else if ((m = /^stage\.([a-z0-9]{4,16})$/.exec(key))) {
      const s = parseStage(raw);
      if (s) stages.push({ id: m[1], ...s, steps: [] });
    } else if ((m = /^step\.([a-z0-9]{4,16})\.([a-z0-9]{4,16})$/.exec(key))) {
      const s = parseStep(raw);
      if (s) steps.push({ id: m[2], stage: m[1], ...s });
    } else if ((m = /^log\.([a-z0-9]{4,16})\.([a-z0-9]{4,16})$/.exec(key))) {
      const l = parseLog(raw);
      if (l) {
        if (!logs.has(m[1])) logs.set(m[1], []);
        logs.get(m[1]).push({ id: m[2], ...l });
      }
    }
  }
  goals.sort(byOrder);
  stages.sort(byOrder);
  const stageById = new Map(stages.map((s) => [s.id, s]));
  steps.sort(byOrder).forEach((s) => stageById.get(s.stage)?.steps.push(s));
  for (const list of logs.values()) list.sort((a, b) => (a.day === b.day ? (a.id < b.id ? 1 : -1) : a.day < b.day ? 1 : -1));
  const day = (k) => (isDay(values[k]) ? values[k] : '');
  return { title: values['cfg.title'] ?? '', tab: values['cfg.tab'] ?? '', icon: values['cfg.icon'] ?? '', intro: values['cfg.goal'] ?? '', start: day('cfg.start'), end: day('cfg.end'), goals, stages, logs };
}

// Новые порядковые номера после сдвига элемента index на delta (−1 выше, +1 ниже). Возвращает [id, номер] только для изменившихся.
export function moveOrder(items, index, delta) {
  const to = index + delta;
  if (to < 0 || to >= items.length) return [];
  const ids = items.map((i) => i.id);
  [ids[index], ids[to]] = [ids[to], ids[index]];
  const old = new Map(items.map((i) => [i.id, i.o]));
  return ids.map((id, n) => [id, n + 1]).filter(([id, o]) => old.get(id) !== o);
}

export const fmt = (n) => Math.round(n).toLocaleString('ru-RU');
// «Нужно в день»: вверх до десятых, без хвоста «,0».
export const perDay = (x) => {
  const v = Math.ceil(x * 10 - 1e-9) / 10;
  return Number.isInteger(v) ? fmt(v) : v.toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
};
