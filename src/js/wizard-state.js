// Мастер «Определить приоритеты» (шаг 10.6, макет wizard.*; ТЗ, 11.5): строки разбора, ответы, черновик и то, что уходит
// на сервер. Без DOM, чтобы проверять тестами. Сектор и порядок — прежний расчёт plan-sort.js (DECISIONS № 321).
import { analyse, dateValid, parseSteps, capital } from './plan-sort.js';

export const MAX_ROWS = 15;
export const TITLE_MAX = 255;
export const TEXT_MAX = 20000;
export const OWN_MAX = 80;

export const EST = [[15, '15 мин'], [30, '30 мин'], [60, '1 ч'], [120, '2 ч'], [240, '4 ч'], [480, 'день']];
// Срок: коды и число дней — как в plan-sort.js (DUE).
export const WHEN = [['t', 'Сегодня'], ['s', '1–2 дня'], ['w', '3–5 дней'], ['f', '2 недели'], ['n', 'Без срока']];
// Последствия: коды и веса — как в plan-sort.js (IMPACT); «Ничего» и остальные взаимно исключают друг друга.
export const IMPACT = [['0', 'Ничего'], ['r', 'Буду нервничать'], ['t', 'Потеря времени/денег'], ['b', 'Не смогу двигаться дальше'], ['c', 'Критично'], ['x', 'Свой вариант']];
export const PHASES = [
  ['do', 'Сначала', 'Делать сейчас', 'Срочное и важное: начни с него'],
  ['quick', 'Затем', 'Быстро закрыть', 'Срочное, но без серьёзных последствий: закрой и не держи в голове'],
  ['plan', 'Потом', 'Запланировать', 'Важное, но не горит: отведи время'],
  ['drop', 'Можно отложить', 'Можно отложить', 'Нет срока и последствий: смело оставь на потом или не делай'],
];

const oneLine = (text) => String(text ?? '').replace(/[\p{Cc}\u2028\u2029\u202A-\u202E\u2066-\u2069\uFEFF]+/gu, ' ').replace(/\s+/g, ' ').trim();
const clip = (text, max) => Array.from(text).slice(0, max).join('');
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const estOk = (v) => Number.isInteger(v) && v >= 5 && v <= 60000;

export const plural = (n, a, b, c) => (n % 10 === 1 && n % 100 !== 11 ? a : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? b : c);
export const fmt = (m) => (m >= 60 ? `${Math.floor(m / 60)} ч${m % 60 ? ` ${m % 60} мин` : ''}` : `${m} мин`);

export function emptyAnswer(kind) {
  return kind === 'p'
    ? { when: '', date: '', touched: false, im: [], own: '', tasks: [], dep: [] }
    : { when: '', date: '', im: [], own: '', f: null, t: null, est0: null, steps: '', dep: [] };
}

// Дела в поле — по строке; одинаковые строки (без учёта регистра) — одно дело, до 15 строк вместе с проектами.
export function lines(text) {
  const seen = new Set();
  const out = [];
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = clip(oneLine(raw), TITLE_MAX);
    const key = line.toLocaleLowerCase('ru');
    if (!line || seen.has(key)) continue;
    seen.add(key);
    out.push(line);
  }
  return out;
}

// Новый черновик из ответа GET /plan/sort.
export function fresh(server) {
  return {
    step: 'prev',
    i: 0,
    back: 'list',
    sig: signature(server),
    prev: (server.rows ?? []).map((r) => ({ key: r.kind === 'project' ? `p:${r.node}` : `i:${r.id}`, id: r.id, kind: r.kind === 'project' ? 'p' : 'd', title: r.title, on: true })),
    lines: '',
    projs: [],
    ans: {},
  };
}

// Отпечаток прежних строк: черновик продолжается, только если разбор на сервере с тех пор не менялся.
export const signature = (server) => (server.rows ?? []).map((r) => `${r.kind}:${r.id}:${r.sector}`).join(',');

// Есть ли начатый разбор (изменения или переход дальше первого шага), который имеет смысл сбросить.
export function canReset(S) {
  if (!S || S.saved) return false;
  const first = S.prev.length > 0 ? 'prev' : 'list';
  if (S.step !== first) return true;
  if (S.lines.trim() !== '' || S.projs.length > 0 || Object.keys(S.ans).length > 0) return true;
  return S.prev.some((p) => !p.on);
}

// Строки разбора: проекты в порядке списка, затем дела по строкам. Строка, совпавшая с оставленным прежним делом, — это дело.
export function items(S, server) {
  const kept = new Map(S.prev.filter((p) => p.kind === 'd' && p.on).map((p) => [p.title.toLocaleLowerCase('ru'), p.id]));
  const projects = (server.projects ?? []).filter((p) => S.projs.includes(p.id)).map((p) => ({ key: `p:${p.id}`, kind: 'p', id: p.id, title: p.title }));
  const deeds = lines(S.lines).map((l) => {
    const id = kept.get(l.toLocaleLowerCase('ru'));
    return id ? { key: `i:${id}`, kind: 'd', id, title: l } : { key: `n:${l.toLocaleLowerCase('ru')}`, kind: 'd', id: 0, title: capital(l) };
  });
  return [...projects, ...deeds];
}

// Ответ строки; при первом обращении заполняется из данных сервера (прежние сроки, оценки, шаги, выбранные задачи).
export function answer(S, server, it) {
  if (S.ans[it.key]) return S.ans[it.key];
  const a = emptyAnswer(it.kind);
  if (it.kind === 'p') {
    const p = (server.projects ?? []).find((x) => x.id === it.id);
    const row = (server.rows ?? []).find((r) => r.kind === 'project' && r.node === it.id);
    const picked = new Set(row ? row.tasks : []);
    a.tasks = (p?.tasks ?? []).map((t) => ({ id: t.id, n: t.title, depth: t.depth, flag: t.flag, due: t.due_on, est: t.estimate_min, est0: t.estimate_min, on: picked.has(t.id) }));
    a.date = suggestDate(p, a.tasks);
  } else if (it.id) {
    const row = (server.rows ?? []).find((r) => r.kind === 'item' && r.id === it.id);
    if (row) {
      a.date = row.due_on ?? '';
      a.est0 = row.estimate_min;
      if (EST.some(([m]) => m === row.estimate_min)) a.f = a.t = row.estimate_min;
      a.steps = (row.steps ?? []).join('\n');
    }
  }
  S.ans[it.key] = a;
  return a;
}

// Подсказка срока проекта: ближайшая дата из срока проекта и сроков выбранных задач (ТЗ, 11.5).
export function suggestDate(project, tasks) {
  const ds = [project?.due_on, ...tasks.filter((t) => t.on).map((t) => t.due)].filter((d) => d && dateValid(d)).sort();
  return ds[0] ?? '';
}

export const taskMin = (a) => a.tasks.filter((t) => t.on).reduce((s, t) => s + (t.est || 0), 0);
export const timeOf = (it, a) => (it.kind === 'p' ? taskMin(a) : Math.max(a.f || 0, a.t || 0) || a.est0 || 0);
// Обязательные ответы строки: срок (кнопка или точная дата; «Без срока» — тоже ответ) и последствия (хотя бы одно; «Свой вариант» без текста не считается).
export function missing(a) {
  const out = [];
  if (!a.when && !a.date) out.push('when');
  if (!a.im.some((x) => x !== 'x' || oneLine(a.own))) out.push('im');
  return out;
}

export const important = (a) => a.tasks.filter((t) => t.on && t.flag !== 'none' && t.flag).length;

// Выбор последствия: «Ничего» снимает остальные и наоборот.
export function toggleImpact(a, code) {
  if (a.im.includes(code)) a.im = a.im.filter((x) => x !== code);
  else a.im = code === '0' ? ['0'] : [...a.im.filter((x) => x !== '0'), code];
}

// Расчёт итога: сектор и порядок с зависимостями (plan-sort.js), сумма времени.
export function result(S, server, today) {
  const list = items(S, server);
  const ans = new Map(list.map((it) => {
    const a = answer(S, server, it);
    return [it.key, { u: a.when, d: a.date, im: a.im.filter((x) => x !== 'x' || oneLine(a.own)), dep: a.dep.filter((k) => list.some((o) => o.key === k)) }];
  }));
  const r = analyse(list.map((it) => ({ key: it.key, title: it.title })), ans, today);
  const byKey = new Map(list.map((it) => [it.key, it]));
  const rows = [...r.main, ...r.late].map((x) => {
    const it = byKey.get(x.key);
    const a = answer(S, server, it);
    return { it, a, sector: x.late ? 'drop' : x.es, time: timeOf(it, a) };
  });
  return rows;
}

// Тело POST /plan/sort.
export function payload(S, server, today) {
  const rows = result(S, server, today).map(({ it, a, sector }) => {
    if (it.kind === 'p') {
      const p = (server.projects ?? []).find((x) => x.id === it.id);
      const row = { project_id: it.id, sector, tasks: [], new_tasks: [] };
      a.tasks.filter((t) => t.on).forEach((t) => {
        const est = t.est || null;
        if (t.fresh) row.new_tasks.push({ title: t.n, estimate_min: est });
        else row.tasks.push(est !== (t.est0 ?? null) ? { id: t.id, estimate_min: est } : { id: t.id });
      });
      // Срок проекта меняется, только если его поправили или у проекта срока не было: подсказка не перезаписывает срок.
      const date = dateValid(a.date) ? a.date : '';
      if (a.touched ? date !== (p?.due_on ?? '') : date && !p?.due_on) row.due_on = date || null;
      return row;
    }
    const est = Math.max(a.f || 0, a.t || 0) || a.est0 || null;
    const row = { sector, due_on: dateValid(a.date) ? a.date : null, estimate_min: est, steps: parseSteps(a.steps) };
    if (it.id) row.id = it.id;
    else row.title = it.title;
    return row;
  });
  const remove = S.prev.filter((p) => p.kind === 'd' && !p.on).map((p) => p.id);
  return { rows, remove };
}

// Черновик из памяти браузера — внешний ввод: принимается только то, что разбирается по правилам.
export function parseDraft(raw) {
  let v;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObj(v) || typeof v.sig !== 'string' || !['prev', 'list', 'rate', 'deps', 'result'].includes(v.step)) return null;
  const S = {
    step: v.step,
    i: Number.isInteger(v.i) && v.i >= 0 && v.i < MAX_ROWS ? v.i : 0,
    back: v.back === 'result' ? 'result' : 'list',
    sig: v.sig,
    prev: [],
    lines: typeof v.lines === 'string' ? v.lines.slice(0, TEXT_MAX) : '',
    projs: Array.isArray(v.projs) ? [...new Set(v.projs.filter((x) => Number.isInteger(x) && x > 0))].slice(0, MAX_ROWS) : [],
    ans: {},
  };
  if (Array.isArray(v.prev)) {
    S.prev = v.prev.filter((p) => isObj(p) && Number.isInteger(p.id) && ['p', 'd'].includes(p.kind) && typeof p.title === 'string' && typeof p.key === 'string')
      .slice(0, 200).map((p) => ({ key: p.key, id: p.id, kind: p.kind, title: clip(p.title, TITLE_MAX), on: p.on !== false }));
  }
  const codes = new Set(IMPACT.map(([c]) => c));
  const whens = new Set(WHEN.map(([c]) => c));
  const ests = new Set(EST.map(([m]) => m));
  for (const key of Object.keys(isObj(v.ans) ? v.ans : {}).slice(0, 40)) {
    const x = v.ans[key];
    if (!isObj(x) || !/^(p:\d+|i:\d+|n:.{1,255})$/su.test(key)) continue;
    const a = emptyAnswer(key.startsWith('p:') ? 'p' : 'd');
    if (whens.has(x.when)) a.when = x.when;
    if (typeof x.date === 'string' && dateValid(x.date)) a.date = x.date;
    if (Array.isArray(x.im)) a.im = [...new Set(x.im.filter((c) => codes.has(c)))];
    if (typeof x.own === 'string') a.own = clip(oneLine(x.own), OWN_MAX);
    if (Array.isArray(x.dep)) a.dep = x.dep.filter((d) => typeof d === 'string' && d.length <= TITLE_MAX + 2).slice(0, MAX_ROWS);
    if (key.startsWith('p:')) {
      a.touched = x.touched === true;
      a.tasks = (Array.isArray(x.tasks) ? x.tasks : []).filter((t) => isObj(t) && typeof t.n === 'string').slice(0, 300).map((t) => ({
        id: Number.isInteger(t.id) ? t.id : 0,
        n: clip(oneLine(t.n), TITLE_MAX),
        depth: Number.isInteger(t.depth) ? t.depth : 2,
        flag: ['important', 'urgent'].includes(t.flag) ? t.flag : 'none',
        due: typeof t.due === 'string' && dateValid(t.due) ? t.due : null,
        est: estOk(t.est) ? t.est : null,
        est0: estOk(t.est0) ? t.est0 : null,
        on: t.on === true,
        fresh: t.fresh === true,
      })).filter((t) => t.n && (t.fresh || t.id > 0));
    } else {
      a.f = ests.has(x.f) ? x.f : null;
      a.t = ests.has(x.t) ? x.t : null;
      a.est0 = estOk(x.est0) ? x.est0 : null;
      a.steps = typeof x.steps === 'string' ? x.steps.slice(0, TEXT_MAX) : '';
    }
    S.ans[key] = a;
  }
  return S;
}

// Задачи проекта в черновике сверяются с сервером: исчезнувшие уходят, новые на сервере появляются неотмеченными.
export function syncTasks(a, project) {
  const have = new Map(a.tasks.filter((t) => !t.fresh).map((t) => [t.id, t]));
  a.tasks = [
    ...(project?.tasks ?? []).map((t) => {
      const d = have.get(t.id);
      return { id: t.id, n: t.title, depth: t.depth, flag: t.flag, due: t.due_on, est: d ? d.est : t.estimate_min, est0: t.estimate_min, on: d ? d.on : false };
    }),
    ...a.tasks.filter((t) => t.fresh),
  ];
}
