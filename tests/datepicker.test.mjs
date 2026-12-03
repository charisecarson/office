import test from 'node:test';
import assert from 'node:assert/strict';
import { monthGrid, moveFocus, shiftMonth, clampIso, longText, longTextWeekday, monthTitle, parseIso, daysIn } from '../src/js/datepicker-state.js';

test('подписи: «17 ноября 2026», с днём недели и заголовок месяца', () => {
  assert.equal(longText('2026-11-17'), '17 ноября 2026');
  assert.equal(longText('2027-03-03'), '3 марта 2027');
  assert.equal(longText('2026-02-30'), '');
  assert.equal(longTextWeekday('2026-11-17'), '17 ноября 2026, вторник');
  assert.equal(monthTitle(2026, 11), 'Ноябрь 2026');
});

test('разбор даты и длина месяца', () => {
  assert.deepEqual(parseIso('2026-11-17'), { y: 2026, m: 11, d: 17 });
  assert.equal(parseIso('2026-13-01'), null);
  assert.equal(parseIso(''), null);
  assert.equal(daysIn(2026, 2), 28);
  assert.equal(daysIn(2028, 2), 29);
});

test('сдвиг месяца через границу года', () => {
  assert.deepEqual(shiftMonth(2026, 12, 1), { y: 2027, m: 1 });
  assert.deepEqual(shiftMonth(2026, 1, -1), { y: 2025, m: 12 });
  assert.deepEqual(shiftMonth(2026, 11, 14), { y: 2028, m: 1 });
});

test('сетка: шесть недель с понедельника, ноябрь 2026 начинается в воскресенье', () => {
  const grid = monthGrid(2026, 11, { selected: '2026-11-17', today: '2026-11-17' });
  assert.equal(grid.length, 42);
  assert.equal(grid[0].iso, '2026-10-26');
  assert.equal(grid[6].iso, '2026-11-01');
  assert.equal(grid[6].inMonth, true);
  assert.equal(grid[0].inMonth, false);
  assert.equal(grid.at(-1).iso, '2026-12-06');
  assert.equal(grid.filter((c) => c.inMonth).length, 30);
  assert.equal(grid.filter((c) => c.selected).length, 1);
  assert.equal(grid.find((c) => c.today).iso, '2026-11-17');
});

test('сетка: месяц, начинающийся в понедельник, не сдвигается', () => {
  const grid = monthGrid(2026, 6, {});
  assert.equal(grid[0].iso, '2026-06-01');
  assert.equal(grid[0].inMonth, true);
});

test('сетка: дни вне min и max недоступны', () => {
  const grid = monthGrid(2026, 11, { min: '2026-11-10', max: '2026-11-20' });
  assert.equal(grid.find((c) => c.iso === '2026-11-09').disabled, true);
  assert.equal(grid.find((c) => c.iso === '2026-11-10').disabled, false);
  assert.equal(grid.find((c) => c.iso === '2026-11-20').disabled, false);
  assert.equal(grid.find((c) => c.iso === '2026-11-21').disabled, true);
  assert.equal(monthGrid(2026, 11, {}).some((c) => c.disabled), false);
});

test('клавиши: стрелки, начало и конец недели, месяц и год', () => {
  assert.equal(moveFocus('2026-11-17', 'ArrowLeft'), '2026-11-16');
  assert.equal(moveFocus('2026-11-17', 'ArrowRight'), '2026-11-18');
  assert.equal(moveFocus('2026-11-17', 'ArrowUp'), '2026-11-10');
  assert.equal(moveFocus('2026-11-17', 'ArrowDown'), '2026-11-24');
  assert.equal(moveFocus('2026-11-17', 'Home'), '2026-11-16');
  assert.equal(moveFocus('2026-11-17', 'End'), '2026-11-22');
  assert.equal(moveFocus('2026-11-30', 'ArrowRight'), '2026-12-01');
  assert.equal(moveFocus('2026-01-31', 'PageDown'), '2026-02-28');
  assert.equal(moveFocus('2026-03-31', 'PageUp'), '2026-02-28');
  assert.equal(moveFocus('2028-02-29', 'PageDown', true), '2029-02-28');
  assert.equal(moveFocus('2026-11-17', 'a'), null);
  assert.equal(moveFocus('нет', 'ArrowLeft'), null);
});

test('ограничение даты min и max', () => {
  assert.equal(clampIso('2026-11-01', '2026-11-10', ''), '2026-11-10');
  assert.equal(clampIso('2026-12-01', '', '2026-11-30'), '2026-11-30');
  assert.equal(clampIso('2026-11-17', '2026-11-10', '2026-11-30'), '2026-11-17');
  assert.equal(clampIso('2026-11-17', '', ''), '2026-11-17');
});

test('набранная дата: форматы, двузначный год, несуществующие и неполные', async () => {
  const { parseTyped, formatTyped, maskTyped, withinLimits } = await import('../src/js/datepicker-state.js');
  assert.equal(formatTyped('2026-11-05'), '05.11.2026');
  assert.equal(formatTyped(''), '');
  ['17.11.2026', '17/11/2026', '17-11-2026', '17 11 2026', '17112026', '17.11.26', '171126', ' 17.11.2026 ', '17.11.2026'].forEach((v) => assert.equal(parseTyped(v), '2026-11-17', v));
  assert.equal(parseTyped('5.2.27'), '2027-02-05');
  assert.equal(parseTyped('1.1.2030'), '2030-01-01');
  ['', '31.02.2026', '17.13.2026', '0.1.2026', '17.11', '17.11.202', '17.11.20266', 'аб.вг.дежз', '17.11.0999', '29.02.2027'].forEach((v) => assert.equal(parseTyped(v), null, v));
  assert.equal(parseTyped('29.02.2028'), '2028-02-29');
  assert.equal(maskTyped('17'), '17.');
  assert.equal(maskTyped('1711'), '1711');
  assert.equal(maskTyped('17.11'), '17.11.');
  assert.equal(maskTyped('17.', true), '17.');
  assert.equal(maskTyped('17', true), '17');
  assert.equal(maskTyped('17/11/2026'), '17.11.2026');
  assert.equal(maskTyped('17.11.20269999'), '17.11.2026');
  assert.equal(maskTyped('ab1'), '1');
  assert.equal(withinLimits('2026-11-17', '2026-11-20', ''), false);
  assert.equal(withinLimits('2026-11-17', '', '2026-11-20'), true);
});
