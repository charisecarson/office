import { count } from '../text.js';
import { addDays, diffDays, fmt, isDay, perDay } from './goal-path-lib.js';

// Расчёты плашки «Пути к цели» (без DOM; проверяет tests/goal-path.test.mjs). Срок один на весь план: cfg.start и cfg.end (решение № 841).
// Все цели «набирать до плана»: факт — сумма всех записей цели, процент — доля плана, без срока состояния нет.
export const THRESHOLD = 5;
export const DAYS_SHOWN = 14;
export const STATE_TEXT = { reached: 'Выполнена', ahead: 'Идёт впереди', on: 'По графику', behind: 'Отстаёт', missed: 'Не выполнена' };

export const daysText = (n) => count(n, 'день', 'дня', 'дней');
export const pointsText = (n) => count(n, 'процентный пункт', 'процентных пункта', 'процентных пунктов');
export const dayShort = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;

// Срок плана на «сегодня»: null, если дат нет или они неверны. Сегодняшний день считается пройденным, как в календаре.
export function planTerm(start, end, today) {
  if (!isDay(start) || !isDay(end) || start > end || !isDay(today)) return null;
  const total = diffDays(start, end) + 1;
  const passed = Math.max(0, Math.min(total, diffDays(start, today) + 1));
  const expired = today > end;
  return { start, end, total, passed, left: total - passed, expired, late: expired ? diffDays(end, today) : 0, timePct: Math.round((passed / total) * 100) };
}

export const verdict = (diff) => (diff >= THRESHOLD ? 'ahead' : diff <= -THRESHOLD ? 'behind' : 'on');

// Шаги и этапы: этап без шагов не считается. stageNo — номер текущего (первого незакрытого) этапа среди считаемых.
export function pathStats(stages) {
  const list = stages.filter((s) => s.steps.length);
  const full = (s) => s.steps.every((x) => x.d);
  const steps = list.flatMap((s) => s.steps);
  const stepsDone = steps.filter((x) => x.d).length;
  const cur = list.find((s) => !full(s)) ?? null;
  return {
    steps: steps.length,
    stepsDone,
    stages: list.length,
    stagesDone: list.filter(full).length,
    stageNo: cur ? list.indexOf(cur) + 1 : list.length,
    stageTitle: cur ? cur.t : '',
    stepNo: Math.min(stepsDone + 1, steps.length),
    allDone: steps.length > 0 && stepsDone === steps.length,
    pct: steps.length ? Math.floor((stepsDone / steps.length) * 100) : 0,
  };
}

// Состояние всего плана по шагам: словами, как у цели.
export function planState(path, term) {
  if (!term) return null;
  if (term.expired) return path.pct >= 100 ? 'reached' : 'missed';
  return path.pct >= 100 ? 'reached' : verdict(path.pct - term.timePct);
}

// Цель: факт, процент, состояние, «осталось и сколько в день», последняя запись. Записи в readState идут от новых к старым.
export function goalStats(goal, entries, term) {
  const fact = entries.reduce((sum, e) => sum + e.n, 0);
  const pct = Math.floor((fact / goal.t) * 100);
  const rest = Math.max(0, goal.t - fact);
  let state = null;
  if (fact >= goal.t) state = 'reached';
  else if (term) state = term.expired ? 'missed' : verdict(pct - term.timePct);
  const days = term && !term.expired ? (term.passed === 0 ? term.total : term.left + 1) : 0;
  return { fact, pct, rest, state, perDay: rest > 0 && days > 0 ? perDay(rest / days) : '', last: entries[0] ?? null };
}

export const unitOf = (g) => (g.u ? ` ${g.u}` : '');

export function needText(g, s, term) {
  if (s.rest === 0) return 'План выполнен';
  if (term?.expired) return `Не хватило ${fmt(s.rest)}${unitOf(g)}`;
  return `Осталось ${fmt(s.rest)}${unitOf(g)}${s.perDay ? ` · ${s.perDay} в день` : ''}`;
}

// Лента: последние DAYS_SHOWN дней, старый слева. Число записей за день — по всем целям.
export function dayStrip(today, goals, logs) {
  const count = new Map();
  for (const g of goals) for (const e of logs.get(g.id) ?? []) count.set(e.day, (count.get(e.day) ?? 0) + 1);
  const out = [];
  for (let i = DAYS_SHOWN - 1; i >= 0; i -= 1) {
    const day = addDays(today, -i);
    out.push({ day, n: count.get(day) ?? 0 });
  }
  return out;
}

// Записи дня по всем целям в порядке целей.
export function dayEntries(day, goals, logs) {
  const out = [];
  for (const g of goals) for (const e of logs.get(g.id) ?? []) if (e.day === day) out.push({ g, e });
  return out;
}

// Разбор введённого результата и даты: строка с ошибкой или { day, n }. Запись — за любой день с 2020 года по сегодня.
export function parseResult(raw, day, today, max = 9999999) {
  const text = String(raw).trim();
  const n = /^\d{1,7}$/.test(text) ? Number(text) : 0;
  if (n < 1 || n > max) return `Число — целое от 1 до ${fmt(max)}.`;
  if (!isDay(day)) return 'Укажи дату.';
  if (day > today) return 'Дата не позже сегодняшней.';
  return { day, n };
}
