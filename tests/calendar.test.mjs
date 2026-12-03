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

test('окно «Когда»: поля блока', () => {
  assert.equal(C.weekdayOf('2026-11-16'), 0);
  assert.equal(C.weekdayOf('2026-11-22'), 6);
  assert.deepEqual(C.blockFields({ day: '2026-11-18', start: '10:00', duration: '120' }).fields, {
    day: '2026-11-18', day_end: null, start_min: 600, duration_min: 120, day_times: null, repeat_kind: null, repeat_n: null, repeat_days: null, repeat_until: null,
  });
  assert.equal(C.blockFields({ day: '' }).field, 'day');
  assert.equal(C.blockFields({ day: '2026-11-18', start: '25:00' }).field, 'start');
});

test('окно «Когда»: блок на несколько дней — без времени, с общим временем и со своим временем по дням', () => {
  // общее время сохраняет start_min и duration_min, повтор сбрасывается
  const { fields } = C.blockFields({ day: '2026-11-18', dayEnd: '2026-11-20', start: '09:00', duration: '60', kind: 'daily', until: '2026-12-01' });
  assert.deepEqual([fields.day_end, fields.start_min, fields.duration_min, fields.day_times, fields.repeat_kind, fields.repeat_until], ['2026-11-20', 540, 60, null, null, null]);
  // без времени начала длительность не ставится
  const allDay = C.blockFields({ day: '2026-11-18', dayEnd: '2026-11-20', start: '', duration: '60' }).fields;
  assert.deepEqual([allDay.start_min, allDay.duration_min, allDay.day_times], [null, null, null]);
  // конец общего времени не позже 24:00
  assert.equal(C.blockFields({ day: '2026-11-18', dayEnd: '2026-11-20', start: '23:30', duration: '60' }).field, 'duration');
  // своё время по дням
  const perDay = C.blockFields({
    day: '2026-11-18',
    dayEnd: '2026-11-20',
    dayTimes: {
      '2026-11-18': { start: '09:00', end: '11:00' },
      '2026-11-19': { start: '', end: '' },
      '2026-11-20': { start: '14:30', end: '16:00' },
      '2026-11-25': { start: '10:00', end: '11:00' }, // вне диапазона — отбрасывается
    },
  }).fields;
  assert.deepEqual(perDay.day_times, {
    '2026-11-18': { start_min: 540, duration_min: 120 },
    '2026-11-20': { start_min: 870, duration_min: 90 },
  });
  assert.equal(perDay.start_min, null);
  assert.equal(perDay.duration_min, null);
  // валидация времени по дням: конец раньше начала, конец без начала, меньше 5 минут
  assert.equal(C.blockFields({ day: '2026-11-18', dayEnd: '2026-11-20', dayTimes: { '2026-11-18': { start: '12:00', end: '11:00' } } }).field, 'dt:2026-11-18:end');
  assert.equal(C.blockFields({ day: '2026-11-18', dayEnd: '2026-11-20', dayTimes: { '2026-11-18': { start: '', end: '11:00' } } }).field, 'dt:2026-11-18:start');
  assert.equal(C.blockFields({ day: '2026-11-18', dayEnd: '2026-11-20', dayTimes: { '2026-11-18': { start: '10:00', end: '10:03' } } }).field, 'dt:2026-11-18:end');
  assert.equal(C.blockFields({ day: '2026-11-18', dayEnd: '2026-11-20', dayTimes: { '2026-11-18': { start: '23:00', end: '24:00' } } }).fields.day_times['2026-11-18'].duration_min, 60);
  // границы диапазона
  assert.equal(C.blockFields({ day: '2026-11-18', dayEnd: '2026-11-18' }).field, 'dayEnd');
  assert.equal(C.blockFields({ day: '2026-11-18', dayEnd: '2026-11-17' }).field, 'dayEnd');
  assert.equal(C.blockFields({ day: '2026-11-18', dayEnd: '2027-11-19' }).fields.day_end, '2027-11-19');
  assert.equal(C.blockFields({ day: '2026-11-18', dayEnd: '2027-11-20' }).field, 'dayEnd');
  // подпись блока
  assert.equal(C.blockLabel({ day: '2026-11-18', day_end: '2026-11-20', day_times: { '2026-11-18': { start_min: 540, duration_min: 60 } } }, TODAY), '18 ноября – 20 ноября, по дням');
});

test('окно «Когда»: повтор', () => {
  const day = '2026-11-18';
  assert.equal(C.blockFields({ day, kind: 'daily' }).fields.repeat_kind, 'daily');
  assert.deepEqual(C.blockFields({ day, kind: 'days', n: '3' }).fields.repeat_n, 3);
  assert.equal(C.blockFields({ day, kind: 'daily', n: '3', days: 5 }).fields.repeat_n, null);
  assert.equal(C.blockFields({ day, kind: 'daily', n: '3', days: 5 }).fields.repeat_days, null);
  for (const n of ['', '0', '366', '1.5', 'два']) assert.equal(C.blockFields({ day, kind: 'weeks', n }).field, 'n', n);
  assert.equal(C.blockFields({ day, kind: 'weekdays', days: 0 }).field, 'days');
  assert.equal(C.blockFields({ day, kind: 'weekdays', days: 21 }).fields.repeat_days, 21);
  assert.equal(C.blockFields({ day, kind: 'monthly', until: '2026-11-17' }).field, 'until');
  assert.equal(C.blockFields({ day, kind: 'yearly', until: '2026-11-18' }).fields.repeat_until, '2026-11-18');
  assert.equal(C.blockFields({ day, until: '2026-12-01' }).fields.repeat_until, null);
});

test('серия повтора: что изменилось', () => {
  const block = { day: '2026-11-02', start_min: 600, duration_min: 60, repeat_kind: 'weeks', repeat_n: 2, repeat_days: null, repeat_until: null };
  const fields = (extra) => C.blockFields({ day: '2026-11-16', start: '10:00', duration: '60', kind: 'weeks', n: '2', ...extra }).fields;
  assert.deepEqual(C.seriesChange(block, '2026-11-16', fields({})), { rule: false, when: false });
  assert.deepEqual(C.seriesChange(block, '2026-11-16', fields({ day: '2026-11-17' })), { rule: false, when: true });
  assert.deepEqual(C.seriesChange(block, '2026-11-16', fields({ start: '' })), { rule: false, when: true });
  assert.deepEqual(C.seriesChange(block, '2026-11-16', fields({ n: '3' })), { rule: true, when: false });
  assert.deepEqual(C.seriesChange(block, '2026-11-16', fields({ until: '2026-12-31' })), { rule: true, when: false });
  assert.deepEqual(C.seriesChange(block, '2026-11-16', fields({ kind: '' })), { rule: true, when: false });
  assert.deepEqual(C.seriesChange(block, '2026-11-16', fields({ kind: '', dayEnd: '2026-11-18' })), { rule: true, when: false });
});
