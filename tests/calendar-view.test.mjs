// Раскладка страницы «Календарь» (шаг 10.5): даты недели и месяца, загрузка дня, сетка по часам, колонки, перерывы, «Не распределено».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as V from '../src/js/calendar-view.js';

test('неделя и месяц', () => {
  assert.equal(V.mondayOf('2026-11-19'), '2026-11-16');
  assert.equal(V.mondayOf('2026-11-22'), '2026-11-16');
  assert.equal(V.mondayOf('2026-11-16'), '2026-11-16');
  assert.equal(V.monthEnd('2028-02-10'), '2028-02-29');
  assert.deepEqual(V.monthGrid('2026-11-19'), { from: '2026-10-26', to: '2026-12-06' });
  assert.equal(V.daysBetween('2026-11-30', '2026-12-02'), 2);
  assert.equal(V.dateRange('2026-12-30', '2027-01-01').length, 3);
  assert.deepEqual(V.threeDates('2026-11-20'), ['2026-11-20', '2026-11-21', '2026-11-22']);
  assert.deepEqual(V.threeDates('2026-12-30'), ['2026-12-30', '2026-12-31', '2027-01-01']);
});

test('загрузка дня: лимит минус резерв, выходной без шкалы', () => {
  assert.deepEqual(V.dayState({ date: 'd', limit_min: 360, reserve_min: 60, load_min: 330 }), { date: 'd', limit: 360, cap: 300, used: 330, over: 30, free: 0 });
  assert.equal(V.dayState({ date: 'd', limit_min: 360, reserve_min: 0, load_min: 120 }).free, 240);
  assert.deepEqual(V.dayState({ date: 'd', limit_min: 0, reserve_min: 0, load_min: 90 }).over, 0);
  assert.equal(V.hoursShort(150), '2:30');
  assert.equal(V.hoursShort(360), '6');
});

test('сетка по часам: занятые часы полные, ночь сжата', () => {
  const busy = V.busyHours([[600, 90]]);
  assert.equal(busy[10] && busy[11] && !busy[12], true);
  const top = V.hourScale(busy);
  assert.equal(top[1] - top[0], V.HALF / 2);
  assert.equal(top[11] - top[10], V.HOUR);
  assert.equal(top[13] - top[12], V.HALF);
  assert.equal(Math.round(V.yToMin(top, V.timeY(top, 645))), 645);
  assert.equal(V.snap15(637), 630);
  assert.equal(V.clickMinute(top, -10), 0);
  assert.equal(V.clickMinute(top, V.timeY(top, 600)), 600);
  assert.equal(V.clickMinute(top, V.timeY(top, 607)), 600);
  assert.equal(V.clickMinute(top, V.timeY(top, 614)), 600);
  assert.equal(V.clickMinute(top, V.timeY(top, 615)), 615);
  assert.equal(V.clickMinute(top, V.timeY(top, 629)), 615);
  assert.equal(V.clickMinute(top, V.timeY(top, 1435)), 1425);
  assert.equal(V.clickMinute(top, top[24] + 20), 1425);
  assert.equal(V.clickDuration(600), 60);
  assert.equal(V.clickDuration(1380), 60);
  assert.equal(V.clickDuration(1395), 45);
  assert.equal(V.clickDuration(1410), 30);
  assert.equal(V.clickDuration(1425), 15);
  const labels = V.hourLabels(top);
  assert.equal(labels[0], true);
  assert.equal(labels[1], false);
});

test('пересекающиеся дела делят ширину, перерывы между ними', () => {
  const placed = V.placeTimed([
    { id: 1, start: 600, end: 720, hasDur: true },
    { id: 2, start: 660, end: 690, hasDur: true },
    { id: 3, start: 900, end: 960, hasDur: true },
  ]);
  assert.deepEqual(placed.map((p) => [p.id, p.column, p.columns]), [[1, 0, 2], [2, 1, 2], [3, 0, 1]]);
  const top = V.hourScale(V.busyHours([[600, 120], [900, 60]]));
  const gaps = V.breaks(placed, top);
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].minutes, 180);
});

test('«Не распределено»: подпись, длительность нового блока, срок скоро', () => {
  assert.equal(V.poolMeta({ estimate_min: 240, left_min: 60 }, '2026-11-19'), 'осталось 1 ч из 4 ч');
  assert.equal(V.poolMeta({ estimate_min: null, due_on: '2026-11-20' }, '2026-11-19'), 'без оценки · срок 20 ноября');
  assert.equal(V.poolDuration({ estimate_min: 240, planned_min: 180, left_min: 60 }), 60);
  assert.equal(V.poolDuration({ estimate_min: 3000 }), 1440);
  assert.equal(V.poolDuration({ estimate_min: null }), null);
  assert.equal(V.dueSoon('2026-11-21', '2026-11-19'), true);
  assert.equal(V.dueSoon('2026-11-25', '2026-11-19'), false);
});

test('состояние и перенос блока', () => {
  const b = { date: '2026-11-18', day: '2026-11-17', day_end: '2026-11-19', done: false, target: { flag: 'urgent' } };
  assert.equal(V.stateOf(b, '2026-11-19'), 'urgent');
  assert.equal(V.stateOf(b, '2026-11-20'), 'missed');
  assert.equal(V.stateOf({ ...b, done: true }, '2026-11-20'), 'done');
  assert.deepEqual(V.shiftBlock(b, '2026-11-20'), { day: '2026-11-19', day_end: '2026-11-21', day_times: null, delta: 2 });
  assert.deepEqual(
    V.shiftBlock({ ...b, day_times: { '2026-11-17': { start_min: 600, duration_min: 60 }, '2026-11-19': { start_min: 900, duration_min: 90 } } }, '2026-11-20'),
    {
      day: '2026-11-19',
      day_end: '2026-11-21',
      day_times: { '2026-11-19': { start_min: 600, duration_min: 60 }, '2026-11-21': { start_min: 900, duration_min: 90 } },
      delta: 2,
    },
  );
  assert.equal(V.matchesCategory({ category_id: 3 }, '3'), true);
  assert.equal(V.matchesCategory({ category_id: null }, '3'), false);
  assert.equal(V.matchesCategory({ category_id: null }, 'all'), true);
  assert.equal(V.endClock(1410, 60), '00:30');
  assert.equal(V.endClock(1380, 60), '24:00');
});

test('многодневное дело: expandDayTimes переводит общее время в расписание по дням и обновляет один день', () => {
  const same = { day: '2026-11-17', day_end: '2026-11-19', start_min: 600, duration_min: 60, day_times: null };
  assert.deepEqual(V.expandDayTimes(same, '2026-11-18', { start_min: 840, duration_min: 120 }), {
    start_min: null,
    duration_min: null,
    day_times: {
      '2026-11-17': { start_min: 600, duration_min: 60 },
      '2026-11-18': { start_min: 840, duration_min: 120 },
      '2026-11-19': { start_min: 600, duration_min: 60 },
    },
  });
  // снятие времени с одного дня оставляет остальные дни со временем
  const custom = {
    day: '2026-11-17',
    day_end: '2026-11-18',
    start_min: null,
    duration_min: null,
    day_times: { '2026-11-17': { start_min: 600, duration_min: 60 }, '2026-11-18': { start_min: 720, duration_min: 90 } },
  };
  assert.deepEqual(V.expandDayTimes(custom, '2026-11-17', { start_min: null, duration_min: null }), {
    start_min: null,
    duration_min: null,
    day_times: { '2026-11-18': { start_min: 720, duration_min: 90 } },
  });
  // снятие времени с последнего дня очищает day_times
  assert.deepEqual(
    V.expandDayTimes({ ...custom, day_times: { '2026-11-18': { start_min: 720, duration_min: 90 } } }, '2026-11-18', { start_min: null, duration_min: null }),
    { start_min: null, duration_min: null, day_times: null },
  );
});
