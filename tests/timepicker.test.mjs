import test from 'node:test';
import assert from 'node:assert/strict';
import { MINUTES, HOURS, isClock, splitClock, parseClock, maskClock, nearestMinute, moveGrid, hoursText, minutesText } from '../src/js/timepicker-state.js';

test('сетки: 24 часа и минуты шагом 5', () => {
  assert.equal(HOURS.length, 24);
  assert.deepEqual(MINUTES, [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]);
});

test('формат: только 24 часа, ЧЧ:ММ', () => {
  assert.equal(isClock('00:00'), true);
  assert.equal(isClock('23:59'), true);
  assert.equal(isClock('24:00'), false);
  assert.equal(isClock('9:30'), false);
  assert.equal(isClock('10:60'), false);
  assert.equal(isClock(''), false);
  assert.deepEqual(splitClock('07:05'), { h: 7, m: 5 });
  assert.equal(splitClock('7:05'), null);
});

test('разбор набранного: разные записи, границы', () => {
  assert.equal(parseClock('09:30'), '09:30');
  assert.equal(parseClock('9:30'), '09:30');
  assert.equal(parseClock('9.30'), '09:30');
  assert.equal(parseClock('9 30'), '09:30');
  assert.equal(parseClock('0930'), '09:30');
  assert.equal(parseClock('930'), '09:30');
  assert.equal(parseClock('9'), '09:00');
  assert.equal(parseClock('17'), '17:00');
  assert.equal(parseClock('23:59'), '23:59');
  assert.equal(parseClock('24:00'), null);
  assert.equal(parseClock('12:60'), null);
  assert.equal(parseClock('99'), null);
  assert.equal(parseClock('9:3'), null);
  assert.equal(parseClock('abc'), null);
  assert.equal(parseClock(''), null);
});

test('маска: двоеточие после часов, один знак часов при первой цифре больше 2', () => {
  assert.equal(maskClock('1'), '1');
  assert.equal(maskClock('10'), '10:');
  assert.equal(maskClock('10', true), '10');
  assert.equal(maskClock('103'), '10:3');
  assert.equal(maskClock('1030'), '10:30');
  assert.equal(maskClock('10305'), '10:30');
  assert.equal(maskClock('93'), '9:3');
  assert.equal(maskClock('930'), '9:30');
  assert.equal(maskClock('9.30'), '9:30');
  assert.equal(maskClock('9 3'), '9:3');
  assert.equal(maskClock('ab1'), '1');
});

test('ближайшая минута сетки', () => {
  assert.equal(nearestMinute(0), 0);
  assert.equal(nearestMinute(32), 30);
  assert.equal(nearestMinute(33), 35);
  assert.equal(nearestMinute(58), 55);
});

test('переходы по сетке: стрелки, ряд, края без цикла', () => {
  assert.equal(moveGrid(7, 'ArrowRight', 24), 8);
  assert.equal(moveGrid(0, 'ArrowLeft', 24), 0);
  assert.equal(moveGrid(23, 'ArrowRight', 24), 23);
  assert.equal(moveGrid(7, 'ArrowDown', 24), 13);
  assert.equal(moveGrid(20, 'ArrowDown', 24), 20);
  assert.equal(moveGrid(7, 'ArrowUp', 24), 1);
  assert.equal(moveGrid(3, 'ArrowUp', 24), 3);
  assert.equal(moveGrid(8, 'Home', 24), 6);
  assert.equal(moveGrid(8, 'End', 24), 11);
  assert.equal(moveGrid(9, 'End', 12), 11);
  assert.equal(moveGrid(2, 'x', 24), null);
});

test('подписи: падежи', () => {
  assert.equal(hoursText(1), '1 час');
  assert.equal(hoursText(3), '3 часа');
  assert.equal(hoursText(11), '11 часов');
  assert.equal(hoursText(21), '21 час');
  assert.equal(minutesText(0), '0 минут');
  assert.equal(minutesText(5), '5 минут');
  assert.equal(minutesText(22), '22 минуты');
});
