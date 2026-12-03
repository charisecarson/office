// Окно дела в календаре: чистые функции без DOM (тесты — tests/peek.test.mjs).
import { addDays, clockLabel, dateText, minutesLabel, repeatLabel, weekdayOf, WEEKDAYS } from './calendar-text.js';

const MONTHS_SHORT = ['янв.', 'февр.', 'мар.', 'апр.', 'мая', 'июн.', 'июл.', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.'];

// Что за дело: задача (или подзадача), дело без проекта или проект.
export const peekKind = (block) => block?.target?.kind ?? 'item';

// «20 нояб.», «5 мая»
export function shortDate(date) {
  return `${Number(date.slice(8))} ${MONTHS_SHORT[Number(date.slice(5, 7)) - 1]}`;
}

// «пт, 20 нояб.»
export const weekdayDate = (date) => `${WEEKDAYS[weekdayOf(date)]}, ${shortDate(date)}`;

// Сводка времени: «пт, 20 ноября · 10:00–12:00 · 2 ч»; у повтора — правило, у блока на несколько дней — «23 нояб. – 25 нояб.» + время этого дня.
export function summaryText(block, today) {
  const multi = Boolean(block.day_end);
  const start = block.start_min;
  const end = start !== null && start !== undefined && block.duration_min ? Math.min(start + block.duration_min, 1440) : null;
  const clock = start === null || start === undefined ? '' : `${clockLabel(start)}${end === null ? '' : `–${clockLabel(end)}`}`;
  let when;
  if (block.repeat_kind) when = repeatLabel(block, today);
  else if (multi) when = `${shortDate(block.day)} – ${shortDate(block.day_end)}`;
  else when = `${WEEKDAYS[weekdayOf(block.date)]}, ${dateText(block.date, today)}`;
  const length = block.duration_min ? minutesLabel(block.duration_min) : '';
  return [when, clock, length].filter(Boolean).join(' · ');
}

// Расписание по дням для просмотра многодневного дела со своим временем по дням.
export function scheduleLines(block) {
  if (!block.day_end || !block.day_times || typeof block.day_times !== 'object') return [];
  const out = [];
  for (let d = block.day; d <= block.day_end; d = addDays(d, 1)) {
    const slot = block.day_times[d];
    let time = 'весь день';
    if (slot && slot.start_min !== null && slot.start_min !== undefined) {
      const end = slot.duration_min ? Math.min(slot.start_min + slot.duration_min, 1440) : null;
      time = `${clockLabel(slot.start_min)}${end === null ? '' : `–${clockLabel(end)}`}`;
    }
    out.push({ date: d, label: weekdayDate(d), time, current: d === block.date });
    if (out.length >= 62) break;
  }
  return out;
}

// «День 2 из 3» у блока на несколько дней
export const spanCaption = (block) => (block.day_end && block.span ? `День ${block.span.n} из ${block.span.of}` : '');

// Быстрые варианты «Перенести…»: считаются от сегодняшнего дня сайта. «Понедельник» — ближайший следующий; если он
// совпал с «Завтра» или «Через неделю», строка не повторяется.
export function moveChoices(today) {
  const tomorrow = addDays(today, 1);
  const monday = addDays(today, 7 - weekdayOf(today));
  const week = addDays(today, 7);
  const list = [{ key: 'tomorrow', label: 'Завтра', date: tomorrow }];
  if (monday !== tomorrow && monday !== week) list.push({ key: 'monday', label: 'Понедельник', date: monday });
  list.push({ key: 'week', label: 'Через неделю', date: week });
  return list.map((c) => ({ ...c, hint: weekdayDate(c.date) }));
}

