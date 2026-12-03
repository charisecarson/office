// Блок «Сегодня» и напоминания: чистые функции без DOM (тесты — tests/today.test.mjs). ТЗ, 11.4.
import { clockLabel, minutesLabel } from './calendar-text.js';
import { count } from './text.js';

// Блок без длительности считается идущим столько минут после начала.
export const NOW_DEFAULT = 30;
// Напоминание показывается, если страница заметила начало блока не позже чем через столько минут.
export const REMIND_WINDOW = 10;

const timed = (b) => !b.done && b.start_min !== null && b.start_min !== undefined;

// «Сейчас» — несделанный блок, время которого идёт (из нескольких — начавшийся последним); «Далее» — ближайший
// несделанный блок со временем позже.
export function nowAndNext(blocks, nowMin) {
  const list = blocks.filter(timed).sort((a, b) => a.start_min - b.start_min);
  const now = list.filter((b) => b.start_min <= nowMin && nowMin < b.start_min + (b.duration_min || NOW_DEFAULT)).pop() ?? null;
  const next = list.find((b) => b.start_min > nowMin) ?? null;
  return { now, next };
}

export const remindKey = (block) => `${block.id}:${block.date}`;

// Память браузера о показанных напоминаниях: только ключи сегодняшнего дня, всё остальное отбрасывается.
export function parseSeen(raw, today) {
  let list;
  try {
    list = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  return list.filter((k) => typeof k === 'string' && /^\d+:\d{4}-\d{2}-\d{2}$/.test(k) && k.endsWith(`:${today}`)).slice(-500);
}

// Блоки, о которых пора напомнить: время начала наступило не больше REMIND_WINDOW минут назад и напоминания ещё не было.
export function dueReminders(blocks, nowMin, seen) {
  return blocks.filter((b) => timed(b) && nowMin >= b.start_min && nowMin - b.start_min < REMIND_WINDOW && !seen.includes(remindKey(b)));
}

// «10:00–11:30», без длительности — «10:00»
export function timeRange(block) {
  if (block.start_min === null || block.start_min === undefined) return '';
  const from = clockLabel(block.start_min);
  if (!block.duration_min) return from;
  return `${from}–${clockLabel((block.start_min + block.duration_min) % 1440)}`;
}

// Загрузка дня в заголовке: «2 ч из 6 ч»; выходной — только сумма; over — запланировано больше, чем лимит минус резерв.
export function loadInfo(day) {
  const load = Number(day.load_min) || 0;
  const limit = Number(day.limit_min) || 0;
  const loadText = minutesLabel(load) || '0 ч';
  if (!limit) return { text: load ? loadText : '', over: false };
  return { text: `${loadText} из ${minutesLabel(limit)}`, over: load > limit - (Number(day.reserve_min) || 0) };
}

// «Не сделано: 2 блока, сроков прошло: 1»; нечего показывать — пустая строка.
export function missedText(missed) {
  const parts = [];
  if (missed.blocks) parts.push(`Не сделано: ${count(missed.blocks, 'блок', 'блока', 'блоков')}`);
  if (missed.due) parts.push(`${parts.length ? 'сроков прошло' : 'Сроков прошло'}: ${missed.due}`);
  return parts.join(', ');
}

// Минуты всех дел дня с длительностью, без объединения интервалов: «дела на 7 ч 30 мин». Как в серверном расчёте загрузки:
// многодневные и дела без длительности не входят, конец не позже 24:00.
export function plannedMinutes(blocks) {
  return blocks.reduce((sum, b) => {
    const duration = Number(b.duration_min) || 0;
    if (duration <= 0) return sum;
    if (b.start_min === null || b.start_min === undefined) return b.span ? sum : sum + duration;
    return sum + Math.max(0, Math.min(duration, 1440 - Number(b.start_min)));
  }, 0);
}

// Карточка «Загрузка дня»: занято по часам (параллельные дела один раз), из них «по одному делу» и «параллельно»; «свободно»
// считается от лимита дня минус резерв. Шкала равна лимиту; при перегрузе она упирается в 100 %, а часть сверх нормы красная
// (от лимита минус резерв до конца занятого). Доли — проценты ширины шкалы.
export function loadView(day) {
  const load = Math.max(0, Number(day.load_min) || 0);
  const limit = Math.max(0, Number(day.limit_min) || 0);
  const reserve = Math.max(0, Number(day.reserve_min) || 0);
  const parallel = Math.min(load, Math.max(0, Number(day.parallel_min) || 0));
  const planned = plannedMinutes(day.blocks ?? []);
  const view = { load, limit, parallel, single: load - parallel, planned, over: false, free: 0, overBy: 0, one: 0, par: 0, from: 0 };
  if (!limit) return view;
  const cap = Math.max(0, limit - reserve);
  const scale = Math.max(limit, load);
  const pct = (min) => (min / scale) * 100;
  view.one = pct(view.single);
  view.par = pct(parallel);
  view.over = load > cap;
  view.free = Math.max(0, cap - load);
  view.overBy = Math.max(0, load - cap);
  view.from = view.over ? pct(cap) : 100;
  return view;
}
