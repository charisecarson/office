// Окно дела в календаре: сводка времени, подпись дня блока, быстрый перенос.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../src/js/peek-state.js';
import { hasWhenChanges } from '../src/js/block-save.js';

const TODAY = '2026-11-20';
const block = (extra = {}) => ({
  day: '2026-11-20', date: '2026-11-20', day_end: null, start_min: 600, duration_min: 120, repeat_kind: null, repeat_n: null, repeat_days: null, repeat_until: null, ...extra,
});

test('сводка: день, время, длительность', () => {
  assert.equal(P.summaryText(block(), TODAY), 'пт, 20 ноября · 10:00–12:00 · 2 ч');
  assert.equal(P.summaryText(block({ duration_min: null }), TODAY), 'пт, 20 ноября · 10:00');
  assert.equal(P.summaryText(block({ start_min: null, duration_min: 45 }), TODAY), 'пт, 20 ноября · 45 мин');
  assert.equal(P.summaryText(block({ start_min: 1400, duration_min: 120 }), TODAY), 'пт, 20 ноября · 23:20–24:00 · 2 ч');
});

test('сводка: повтор и несколько дней', () => {
  assert.equal(P.summaryText(block({ repeat_kind: 'weekdays', repeat_days: 31, start_min: 570, duration_min: 30 }), TODAY), 'по пн, вт, ср, чт, пт · 09:30–10:00 · 30 мин');
  assert.equal(P.summaryText(block({ day: '2026-11-23', date: '2026-11-24', day_end: '2026-11-25', start_min: null, duration_min: null }), TODAY), '23 нояб. – 25 нояб.');
  assert.equal(P.summaryText(block({ day: '2026-11-23', date: '2026-11-24', day_end: '2026-11-25', start_min: 600, duration_min: 90 }), TODAY), '23 нояб. – 25 нояб. · 10:00–11:30 · 1 ч 30 мин');
  const lines = P.scheduleLines(block({
    day: '2026-11-23',
    date: '2026-11-24',
    day_end: '2026-11-25',
    day_times: {
      '2026-11-23': { start_min: 540, duration_min: 60 },
      '2026-11-25': { start_min: 840, duration_min: 120 },
    },
  }));
  assert.deepEqual(lines.map((l) => [l.date, l.time, l.current]), [
    ['2026-11-23', '09:00–10:00', false],
    ['2026-11-24', 'весь день', true],
    ['2026-11-25', '14:00–16:00', false],
  ]);
});

test('«День N из M» только у блока на несколько дней', () => {
  assert.equal(P.spanCaption(block({ day_end: '2026-11-22', span: { n: 2, of: 3 } })), 'День 2 из 3');
  assert.equal(P.spanCaption(block()), '');
});

test('быстрый перенос: завтра, ближайший понедельник, через неделю', () => {
  const list = P.moveChoices(TODAY);
  assert.deepEqual(list.map((c) => [c.label, c.date, c.hint]), [
    ['Завтра', '2026-11-21', 'сб, 21 нояб.'],
    ['Понедельник', '2026-11-23', 'пн, 23 нояб.'],
    ['Через неделю', '2026-11-27', 'пт, 27 нояб.'],
  ]);
});

test('быстрый перенос: дни не повторяются', () => {
  assert.deepEqual(P.moveChoices('2026-11-22').map((c) => c.label), ['Завтра', 'Через неделю']);
  assert.deepEqual(P.moveChoices('2026-11-23').map((c) => [c.label, c.date]), [['Завтра', '2026-11-24'], ['Через неделю', '2026-11-30']]);
  assert.deepEqual(P.moveChoices('2026-12-30').map((c) => c.date), ['2026-12-31', '2027-01-04', '2027-01-06']);
});

test('вид дела', () => {
  assert.equal(P.peekKind({ target: { kind: 'task' } }), 'task');
  assert.equal(P.peekKind({ target: { kind: 'project' } }), 'project');
  assert.equal(P.peekKind({ target: { kind: 'item' } }), 'item');
  assert.equal(P.peekKind({}), 'item');
});

test('hasWhenChanges: определяет изменения даты, времени и повтора и откат к исходному', () => {
  const base = block();
  assert.equal(hasWhenChanges(base, { ...base }), false);
  assert.equal(hasWhenChanges(base, { ...base, day: '2026-11-21' }), true);
  assert.equal(hasWhenChanges(base, { ...base, start_min: 660 }), true);
  assert.equal(hasWhenChanges(base, { ...base, duration_min: 90 }), true);
  const rep = block({ day: '2026-11-16', date: '2026-11-20', repeat_kind: 'daily', repeat_n: 1 });
  assert.equal(hasWhenChanges(rep, { ...rep, day: '2026-11-20' }), false);
  assert.equal(hasWhenChanges(rep, { ...rep, day: '2026-11-21' }), true);
  assert.equal(hasWhenChanges(rep, { ...rep, day: '2026-11-20', repeat_until: '2026-12-01' }), true);
});
