// Логика мастера «Разобрать дела»: без DOM, чтобы проверять тестами. Правила расчёта — как в практике ZenLib (DECISIONS № 320–321).

export const MAX_TASKS = 15;
export const TITLE_MAX = 255;
export const STEP_MAX = 1000;
export const STEPS_MAX = 60;
export const OWN_MAX = 80;
export const TEXT_MAX = 20000;

export const SECTORS = { do: 'Делать сейчас', quick: 'Быстро закрыть', plan: 'Запланировать', drop: 'Можно отложить' };
const RANK = { do: 0, quick: 1, plan: 2, drop: 3 };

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

export const MINUTES = [
  { v: '30', label: '30 мин', min: 30 },
  { v: '60', label: '1 ч', min: 60 },
  { v: '120', label: '2 ч', min: 120 },
  { v: '240', label: 'полдня', min: 240 },
  { v: '480', label: 'день', min: 480 },
  { v: '1440', label: 'несколько дней', min: 1440 },
  { v: '?', label: 'не знаю', min: null },
];

const DAY_MIN = 480;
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

export function complete(a) {
  return (a.u !== '' || (a.d !== '' && dateValid(a.d))) && a.im.length > 0 && a.f !== '';
}

// Чего не хватает до перехода дальше: подписи для подсказки под формой дела.
export function missing(a) {
  const out = [];
  if (a.u === '' && !(a.d !== '' && dateValid(a.d))) out.push('срок');
  if (a.im.length === 0) out.push('последствия');
  if (a.f === '') out.push('время');
  return out;
}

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
  const rows = order.map((n) => ({ ...items[n], num: number.get(n), after: items[n].deps.map((p) => number.get(p)).sort((x, y) => x - y), late: Math.floor(eff[n] / 1e6) === 3 }));
  return { rows, main: rows.filter((r) => !r.late), late: rows.filter((r) => r.late) };
}

export function minutesLabel(v) {
  return MINUTES.find((m) => m.v === v)?.label ?? '';
}

// Подпись длительности дела: «1 ч», «1 ч – 2 ч», «время неизвестно».
export function timeText(a) {
  if (a.f === '?' || a.f === '') return 'время неизвестно';
  if (!a.t || a.t === a.f) return minutesLabel(a.f);
  return `${minutesLabel(a.f)} – ${minutesLabel(a.t)}`;
}

const decimal = (n) => String(n).replace('.', ',');

export function formatMinutes(total) {
  if (total < 60) return `${Math.round(total)} мин`;
  if (total < DAY_MIN) return `${decimal(Math.round((total / 60) * 2) / 2)} ч`;
  return `${decimal(Math.round((total / DAY_MIN) * 2) / 2)} дн.`;
}

// Сумма по делам основного списка: нижняя и верхняя граница; дела без оценки считаются отдельно.
export function totalTime(rows) {
  let lo = 0;
  let hi = 0;
  let unknown = 0;
  for (const r of rows) {
    const from = MINUTES.find((m) => m.v === r.a.f)?.min ?? null;
    if (from === null) {
      unknown += 1;
      continue;
    }
    const to = MINUTES.find((m) => m.v === r.a.t)?.min ?? from;
    lo += from;
    hi += Math.max(from, to);
  }
  return { lo, hi, unknown };
}

// Память браузера — внешний ввод: принимается только то, что можно разобрать по правилам (как состояние фокус-сессии, № 317).
export function parseDraft(raw) {
  let v;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object' || Array.isArray(v) || typeof v.text !== 'string' || v.text.length > TEXT_MAX) return null;
  const known = (list) => new Set(list.map((x) => x.v));
  const dues = known(DUE);
  const impacts = known(IMPACT);
  const times = known(MINUTES);
  const ans = new Map();
  const source = v.ans && typeof v.ans === 'object' && !Array.isArray(v.ans) ? v.ans : {};
  for (const key of Object.keys(source).slice(0, MAX_TASKS)) {
    const x = source[key];
    if (!x || typeof x !== 'object' || Array.isArray(x)) continue;
    const a = emptyAnswer();
    if (typeof x.u === 'string' && dues.has(x.u)) a.u = x.u;
    if (typeof x.d === 'string' && dateValid(x.d)) a.d = x.d;
    if (Array.isArray(x.im)) a.im = [...new Set(x.im.filter((i) => typeof i === 'string' && impacts.has(i)))];
    if (typeof x.ix === 'string') a.ix = clip(oneLine(x.ix), OWN_MAX);
    if (typeof x.f === 'string' && times.has(x.f)) a.f = x.f;
    if (typeof x.t === 'string' && times.has(x.t)) a.t = x.t;
    if (typeof x.s === 'string') a.s = x.s.slice(0, TEXT_MAX);
    if (Array.isArray(x.dep)) a.dep = x.dep.filter((d) => typeof d === 'string' && d.length <= TITLE_MAX + 8).slice(0, MAX_TASKS);
    ans.set(key, a);
  }
  return { text: v.text, ans };
}

export function serializeDraft(text, ans) {
  const out = {};
  for (const [key, a] of ans) out[key] = a;
  return JSON.stringify({ text, ans: out });
}

// Что уходит на сервер: название, сектор и шаги в порядке выполнения. Срок, время и зависимости не сохраняются (№ 322).
export function planPayload(result) {
  return [...result.main, ...result.late].map((r) => ({ title: r.title, sector: r.q, steps: parseSteps(r.a.s) }));
}
