import test from 'node:test';
import assert from 'node:assert/strict';
import { columnBox, dayTimeline, isLoose } from '../src/js/timeline-state.js';
import { GROUP_ORDER, groupOpen, parseGroups } from '../src/js/home-state.js';

const blk = (id, start, dur, extra = {}) => ({ id, start_min: start, duration_min: dur, done: false, ...extra });

test('isLoose: без времени стоят вне оси, многодневные со временем — на оси', () => {
  assert.equal(isLoose(blk(1, null, 30)), true);
  assert.equal(isLoose(blk(2, null, null, { span: { n: 1, of: 2 }, day_end: '2026-11-22' })), true);
  assert.equal(isLoose(blk(3, 600, 30, { span: { n: 1, of: 2 }, day_end: '2026-11-22' })), false);
  assert.equal(isLoose(blk(4, 0, 30)), false);
});

test('dayTimeline: пример из макета, колонки, ось и плотность', () => {
  const line = dayTimeline([
    blk(1, 600, 90),
    blk(2, 630, 120),
    blk(3, 660, 60),
    blk(4, 840, 120),
    blk(5, 900, 60),
  ]);
  assert.equal(line.from, 10);
  assert.equal(line.to, 17);
  assert.equal(line.height, 350);
  assert.deepEqual(line.hours.map((h) => h.hour), [10, 11, 12, 13, 14, 15, 16, 17]);
  const by = Object.fromEntries(line.items.map((i) => [i.block.id, i]));
  assert.deepEqual([by[1].column, by[1].columns, by[2].column, by[2].columns, by[3].column, by[3].columns], [0, 3, 1, 3, 2, 3]);
  assert.deepEqual([by[4].column, by[4].columns, by[5].column, by[5].columns], [0, 2, 1, 2]);
  assert.deepEqual([by[1].top, by[1].height], [1, 73]);
  assert.deepEqual([by[2].top, by[2].height], [26, 98]);
  assert.deepEqual([by[3].top, by[3].height], [51, 48]);
  assert.deepEqual(line.density.slice(0, 5).map((d) => [d.top, d.level]), [[1, 1], [26, 2], [51, 3], [76, 2], [101, 1]]);
  assert.deepEqual(line.levels, [1, 2, 3]);
  assert.equal(line.maxParallel, 3);
});

test('dayTimeline: нет дел со временем — оси нет; короткое и без длительности', () => {
  assert.equal(dayTimeline([blk(1, null, 30)]), null);
  const line = dayTimeline([blk(1, 605, 10), blk(2, 1400, null)]);
  assert.equal(line.from, 10);
  assert.equal(line.to, 24);
  const short = line.items.find((i) => i.block.id === 1);
  assert.equal(short.height, 23);
  const open = line.items.find((i) => i.block.id === 2);
  assert.equal(open.minutes, 40);
  assert.equal(dayTimeline([blk(1, 600, 20)]).to, 12);
});

test('dayTimeline: четыре дела сразу — уровень плотности три и больше, касание не пересечение', () => {
  const line = dayTimeline([blk(1, 600, 60), blk(2, 600, 60), blk(3, 600, 60), blk(4, 600, 60), blk(5, 660, 30)]);
  assert.equal(line.items.find((i) => i.block.id === 1).columns, 4);
  assert.equal(line.items.find((i) => i.block.id === 5).columns, 1);
  assert.deepEqual(line.density.map((d) => d.level), [3, 3, 1]);
  assert.equal(line.maxParallel, 4);
});

test('columnBox: ширина делится поровну', () => {
  assert.deepEqual(columnBox(0, 1), { left: '0px', width: 'calc(100% / 1 - 3px)' });
  assert.deepEqual(columnBox(2, 3), { left: 'calc(2 / 3 * 100% + 2px)', width: 'calc(100% / 3 - 3px)' });
});

test('parseGroups и groupOpen: по умолчанию раскрыты «Дедлайн» и «В работе»', () => {
  assert.deepEqual(GROUP_ORDER, ['deadline', 'in_progress', 'queued', 'paused', 'none']);
  assert.deepEqual(['deadline', 'in_progress', 'queued', 'paused', 'none'].map((s) => groupOpen({}, s)), [true, true, false, false, false]);
  assert.deepEqual(parseGroups('{"queued":true,"deadline":false,"done":true,"paused":1}'), { queued: true, deadline: false });
  assert.deepEqual(parseGroups('[1]'), {});
  assert.deepEqual(parseGroups('мусор'), {});
  assert.deepEqual(parseGroups(null), {});
  assert.equal(groupOpen({ queued: true }, 'queued'), true);
  assert.equal(groupOpen({ deadline: false }, 'deadline'), false);
});
