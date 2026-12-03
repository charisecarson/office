// Расчёт мастера «Определить приоритеты» (wizard-state.js): без DOM, чтобы проверять тестами. Правила расчёта — как в практике ZenLib (DECISIONS № 320–321).

export const MAX_TASKS = 15;
export const TITLE_MAX = 255;
export const STEP_MAX = 1000;
export const STEPS_MAX = 60;

const RANK = { do: 0, quick: 1, plan: 2, drop: 3 };
const SECTOR_KEYS = ['do', 'quick', 'plan', 'drop'];

export const DUE = [
  { v: 't', label: 'Сегодня', days: 0 },
  { v: 's', label: '1–2 дня', days: 2 },
  { v: 'w', label: '3–5 дней', days: 5 },
  { v: 'f', label: '2 недели', days: 14 },
  { v: 'n', label: 'Без срока', days: 9999 },
];

export const IMPACT = [
  { v: '0', label: 'Ничего не случится', weight: 0 },
  { v: 't', label: 'Потеря времени/денег', weight: 2 },
  { v: 'b', label: 'Не смогу двигаться дальше', weight: 3 },
  { v: 'r', label: 'Буду нервничать', weight: 1 },
  { v: 'c', label: 'Критично', weight: 4 },
  { v: 'x', label: 'Свой вариант', weight: 2 },
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const emptyAnswer = () => ({ u: '', d: '', im: [], ix: '', f: '', t: '', s: '', dep: [] });

const clip = (text, max) => Array.from(text).slice(0, max).join('');
const oneLine = (text) => String(text ?? '').replace(/[\p{Cc}\u2028\u2029\u202A-\u202E\u2066-\u2069\uFEFF]+/gu, ' ').replace(/\s+/g, ' ').trim();

// Название дела с заглавной буквы: «сдать отчёт» → «Сдать отчёт». Ключ ответов остаётся по тексту, как набран.
export function capital(text) {
  const [first, ...rest] = Array.from(String(text ?? ''));
  return first === undefined ? '' : first.toLocaleUpperCase('ru') + rest.join('');
}

// Список дел: по строке на дело, первые 15 непустых. Ключ — номер повтора и текст: одинаковые строки остаются разными делами.
export function parseList(text) {
  const seen = new Map();
  const tasks = [];
  let total = 0;
  let cut = 0;
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = oneLine(raw);
    if (!line) continue;
    total += 1;
    if (tasks.length >= MAX_TASKS) continue;
    const title = clip(line, TITLE_MAX);
    if (title !== line) cut += 1;
    const n = seen.get(title) ?? 0;
    seen.set(title, n + 1);
    tasks.push({ key: `${n}|${title}`, title: capital(title) });
  }
  return { tasks, extra: total - tasks.length, cut };
}

// Шаги: одна строка — один шаг, маркеры списка и номера в начале убираются.
export function parseSteps(text) {
  const out = [];
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = oneLine(raw.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, ''));
    if (line) out.push(clip(line, STEP_MAX));
    if (out.length >= STEPS_MAX) break;
  }
  return out;
}

const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export function dateValid(value) {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

// Дней до срока: точная дата или вариант срока; просроченная дата — 0. Нет ответа — null.
export function daysLeft(a, today) {
  if (a.d && dateValid(a.d)) {
    const [y, m, d] = a.d.split('-').map(Number);
    return Math.max(0, Math.round((new Date(y, m - 1, d).getTime() - midnight(today)) / 86400000));
  }
  const due = DUE.find((x) => x.v === a.u);
  return due ? due.days : null;
}

export function weight(a) {
  return a.im.reduce((max, v) => Math.max(max, IMPACT.find((x) => x.v === v)?.weight ?? 0), 0);
}

export const sectorOf = (dd, w) => (w >= 2 ? (dd <= 5 ? 'do' : 'plan') : dd <= 5 ? 'quick' : 'drop');

// Предшественники достижимы из start? Нужно, чтобы не замкнуть цикл.
export function reaches(ans, from, target) {
  const seen = new Set();
  const walk = (key) => {
    if (key === target) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return (ans.get(key)?.dep ?? []).some(walk);
  };
  return walk(from);
}

// Можно ли отметить `pred` как предшественника `key`: не сам себя и без цикла.
export const canDepend = (ans, key, pred) => key !== pred && !reaches(ans, pred, key);

// Расчёт: сектора, порядок с учётом зависимостей, отдельный список «Можно отложить».
export function analyse(tasks, ans, today) {
  const index = new Map(tasks.map((t, i) => [t.key, i]));
  const items = tasks.map((t, n) => {
    const a = ans.get(t.key) ?? emptyAnswer();
    const dd = daysLeft(a, today) ?? 9999;
    const w = weight(a);
    const q = sectorOf(dd, w);
    const deps = [...new Set(a.dep.map((k) => index.get(k)).filter((i) => i !== undefined && i !== n))];
    return { n, key: t.key, title: t.title, a, dd, w, q, deps, base: RANK[q] * 1e6 + Math.min(dd, 999) * 1e3 + (4 - w) * 100 + n };
  });

  const eff = items.map((i) => i.base);
  for (let pass = 0; pass < 50; pass += 1) {
    let changed = false;
    for (const it of items) {
      for (const p of it.deps) {
        if (eff[it.n] < eff[p]) {
          eff[p] = eff[it.n];
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  const placed = new Set();
  const order = [];
  while (order.length < items.length) {
    let pool = items.filter((i) => !placed.has(i.n) && i.deps.every((p) => placed.has(p)));
    if (!pool.length) pool = items.filter((i) => !placed.has(i.n));
    const next = pool.reduce((best, i) => (eff[i.n] < eff[best.n] || (eff[i.n] === eff[best.n] && i.n < best.n) ? i : best));
    placed.add(next.n);
    order.push(next.n);
  }

  const number = new Map(order.map((n, pos) => [n, pos + 1]));
  const rows = order.map((n) => ({ ...items[n], num: number.get(n), after: items[n].deps.map((p) => number.get(p)).sort((x, y) => x - y), late: Math.floor(eff[n] / 1e6) === 3, es: SECTOR_KEYS[Math.min(3, Math.floor(eff[n] / 1e6))] }));
  return { rows, main: rows.filter((r) => !r.late), late: rows.filter((r) => r.late) };
}
