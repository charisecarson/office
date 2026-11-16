// Подписи календаря (шаг 9.2): дата, время, длительность, блок, ввод часов.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/js/calendar-text.js';

const TODAY = '2026-11-16';

test('дата: проверка и сдвиг', () => {
  assert.equal(C.isDate('2026-11-16'), true);
  assert.equal(C.isDate('2026-02-30'), false);
  assert.equal(C.isDate('16.11.2026'), false);
  assert.equal(C.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(C.addDays('2028-03-01', -1), '2028-02-29');
});

test('подпись дня: сегодня, завтра, дата, другой год', () => {
  assert.equal(C.dayLabel(TODAY, TODAY), 'сегодня');
  assert.equal(C.dayLabel('2026-11-17', TODAY), 'завтра');
  assert.equal(C.dayLabel('2026-11-21', TODAY), '21 ноября');
  assert.equal(C.dayLabel('2026-11-15', TODAY), '15 ноября');
  assert.equal(C.dayLabel('2027-03-03', TODAY), '3 марта 2027');
  assert.equal(C.dayLabel('x', TODAY), '');
});

test('длительность и время', () => {
  assert.equal(C.minutesLabel(45), '45 мин');
  assert.equal(C.minutesLabel(120), '2 ч');
  assert.equal(C.minutesLabel(95), '1 ч 35 мин');
  assert.equal(C.minutesLabel(0), '');
  assert.equal(C.minutesLabel(null), '');
  assert.equal(C.clockLabel(600), '10:00');
  assert.equal(C.clockLabel(5), '00:05');
  assert.equal(C.clockMinutes('10:00'), 600);
  assert.equal(C.clockMinutes('23:59'), 1439);
  assert.equal(C.clockMinutes('24:00'), null);
  assert.equal(C.clockMinutes(''), null);
});

test('часы, набранные руками, становятся минутами', () => {
  assert.equal(C.hoursToMinutes('2'), 120);
  assert.equal(C.hoursToMinutes('1,5'), 90);
  assert.equal(C.hoursToMinutes(' 0.25 '), 15);
  assert.equal(C.hoursToMinutes('1000'), 60000);
  assert.equal(C.hoursToMinutes('1001'), null);
  assert.equal(C.hoursToMinutes('0'), null);
  assert.equal(C.hoursToMinutes('0,05'), null);
  assert.equal(C.hoursToMinutes('два'), null);
  assert.equal(C.hoursToMinutes('-1'), null);
  assert.equal(C.minutesToHours(90), '1,5');
  assert.equal(C.minutesToHours(120), '2');
  assert.equal(C.minutesToHours(0), '');
});

test('подпись блока', () => {
  const b = (x) => ({ day: '2026-11-18', day_end: null, start_min: null, duration_min: null, repeat_kind: null, ...x });
  assert.equal(C.blockLabel(b({}), TODAY), '18 ноября');
  assert.equal(C.blockLabel(b({ day: TODAY, start_min: 600 }), TODAY), 'сегодня, 10:00');
  assert.equal(C.blockLabel(b({ start_min: 0, duration_min: 90 }), TODAY), '18 ноября, 00:00 · 1 ч 30 мин');
  assert.equal(C.blockLabel(b({ duration_min: 120 }), TODAY), '18 ноября · 2 ч');
  assert.equal(C.blockLabel(b({ day_end: '2026-11-20' }), TODAY), '18 ноября – 20 ноября');
  assert.equal(C.blockLabel(b({ day: '2026-12-30', day_end: '2027-01-02' }), TODAY), '30 декабря – 2 января 2027');
  assert.equal(C.blockLabel(b({ repeat_kind: 'daily', start_min: 480 }), TODAY), 'с 18 ноября, каждый день, 08:00');
  assert.equal(C.blockLabel(b({ repeat_kind: 'weekdays', repeat_days: 0b0010101 }), TODAY), 'с 18 ноября, по пн, ср, пт');
  assert.equal(C.blockLabel(b({ repeat_kind: 'days', repeat_n: 3, repeat_until: '2026-12-01' }), TODAY), 'с 18 ноября, раз в 3 дн. до 1 декабря');
  assert.equal(C.blockLabel(b({ repeat_kind: 'weeks', repeat_n: 1 }), TODAY), 'с 18 ноября, каждую неделю');
  assert.equal(C.blockLabel(b({ repeat_kind: 'weeks', repeat_n: 2 }), TODAY), 'с 18 ноября, раз в 2 нед.');
  assert.equal(C.blockLabel(b({ repeat_kind: 'monthly' }), TODAY), 'с 18 ноября, каждый месяц');
  assert.equal(C.blockLabel(b({ repeat_kind: 'yearly' }), TODAY), 'с 18 ноября, каждый год');
});

test('остаток оценки для нового блока', () => {
  assert.equal(C.leftMinutes(300, 120), 180);
  assert.equal(C.leftMinutes(300, 300), null);
  assert.equal(C.leftMinutes(300, 298), null);
  assert.equal(C.leftMinutes(null, 0), null);
  assert.equal(C.leftMinutes(6000, 0), 1440);
});
