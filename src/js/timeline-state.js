// Раскладка блока «На сегодня» на главной: чистые функции без DOM (тесты — tests/timeline.test.mjs).
// Колонки пересекающихся дел считает placeTimed из календаря, здесь только оси, высоты и полоса плотности.
import { DEFAULT_DUR, placeTimed } from './calendar-view.js';

export const HOUR_PX = 50;
export const SEG_MIN = 30;
const SEG_PX = (HOUR_PX * SEG_MIN) / 60;
const MIN_H = 23;

// Дело без времени: нет начала или оно многодневное (многодневные в календаре тоже стоят вне оси).
export const isLoose = (b) => b.start_min === null || b.start_min === undefined || Boolean(b.span || b.day_end);

export const endOf = (b) => Math.min(1440, Number(b.start_min) + (Number(b.duration_min) || DEFAULT_DUR));

// Ось от часа первого дела до часа после конца последнего (не короче двух часов), 50 px на час.
export function dayTimeline(blocks) {
  const timed = blocks.filter((b) => !isLoose(b)).sort((a, b) => a.start_min - b.start_min || a.id - b.id);
  if (!timed.length) return null;
  const from = Math.min(22, Math.floor(timed[0].start_min / 60));
  const last = Math.max(...timed.map(endOf));
  const to = Math.min(24, Math.max(from + 2, Math.ceil(last / 60) + 1));
  const origin = from * 60;
  const px = (min) => ((min - origin) * HOUR_PX) / 60;

  const placed = placeTimed(timed.map((b) => ({ b, start: b.start_min, end: endOf(b) })));
  const items = placed.map((p) => ({
    block: p.b,
    top: px(p.start) + 1,
    height: Math.max(MIN_H, px(p.end) - px(p.start) - 2),
    column: p.column,
    columns: p.columns,
    minutes: p.end - p.start,
  }));

  const hours = [];
  for (let h = from; h <= to; h += 1) hours.push({ hour: h, top: (h - from) * HOUR_PX });

  // Сегменты по 30 минут: сколько дел идёт одновременно (дела со временем, выполненные тоже).
  const density = [];
  let top = 0;
  for (let m = origin; m < to * 60; m += SEG_MIN) {
    const n = placed.filter((p) => p.start < m + SEG_MIN && p.end > m).length;
    if (n) density.push({ top: top + 1, height: SEG_PX - 2, n, level: Math.min(3, n) });
    top += SEG_PX;
  }
  const levels = [...new Set(density.map((d) => d.level))].sort((a, b) => a - b);
  return { from, to, height: (to - from) * HOUR_PX, hours, items, density, levels, maxParallel: Math.max(0, ...density.map((d) => d.n)) };
}

export const LEVEL_TEXT = { 1: 'одно дело', 2: 'два одновременно', 3: 'три и больше' };

// Положение колонки в ленте: дела одной группы пересечений делят ширину поровну (README макета: 100% / n − 3 px).
export function columnBox(column, columns) {
  return {
    left: column === 0 ? '0px' : `calc(${column} / ${columns} * 100% + 2px)`,
    width: `calc(100% / ${columns} - 3px)`,
  };
}
