import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../src/js/layout-state.js';
import { loadMinutes } from '../src/js/calendar-view.js';

const res = () => ({
  today: '2030-01-07',
  start: '2030-01-07',
  end: '2030-03-03',
  total: 4,
  days: [
    { date: '2030-01-07', limit_min: 360, reserve_min: 60, load_min: 120, slots: [[600, 120], [600, 120]] },
    { date: '2030-01-08', limit_min: 360, reserve_min: 60, load_min: 0, slots: [] },
    { date: '2030-01-12', limit_min: 0, reserve_min: 0, load_min: 0, slots: [] },
  ],
  blocks: [
    { kind: 'node', id: 11, title: 'Главная', project: 'Сайт', due_on: '2030-01-07', day: '2030-01-07', duration_min: 180, part: 1, parts: 1, notes: [], waits: [], on: true },
    { kind: 'node', id: 12, title: 'Большая', project: 'Сайт', due_on: null, day: '2030-01-07', duration_min: null, part: 1, parts: 1, notes: ['no_estimate'], waits: [], on: true },
    { kind: 'item', id: 5, title: 'Дело', project: null, due_on: null, day: '2030-01-08', duration_min: 300, part: 1, parts: 2, notes: [], waits: [], on: true },
    { kind: 'item', id: 5, title: 'Дело', project: null, due_on: null, day: '2030-01-09', duration_min: 60, part: 2, parts: 2, notes: [], waits: [], on: false },
    { kind: 'node', id: -1, title: 'Плохой', day: '2030-01-07', duration_min: 60 },
    { kind: 'node', id: 13, title: 'Плохая длительность', day: '2030-01-07', duration_min: 3 },
  ],
  unfit: [{ kind: 'node', id: 14, title: 'Огромная', project: 'Сайт', reason: 'room' }, { kind: 'node', id: 15, title: 'После', reason: 'after', other: 'Огромная' }],
  placed: [{ kind: 'item', id: 6, title: 'Уже', reason: 'future', day: '2030-01-10' }],
});

test('загрузка дня как на сервере: объединение интервалов, без времени складываются', () => {
  assert.equal(loadMinutes([[600, 240], [720, 240]]), 360);
  assert.equal(loadMinutes([[600, 120], [600, 120], [null, 30]]), 150);
  assert.equal(loadMinutes([[1380, 240], [600, null]]), 60);
  assert.equal(loadMinutes([[600, 60], [660, 60]]), 120);
});

test('ответ сервера разбирается как внешний ввод', () => {
  const S = L.fromServer(res());
  assert.equal(S.blocks.length, 4);
  assert.deepEqual(S.blocks.map((b) => b.key), ['node11', 'node12', 'item5', 'item5']);
  assert.equal(L.fromServer({ start: 'x' }), null);
  assert.equal(L.reasonText(S.unfit[1]), 'Сначала нужна «Огромная», а она не поместилась');
});

test('день: параллельные блоки один раз, отмеченные блоки предложения входят, без длительности — нет', () => {
  const S = L.fromServer(res());
  const d = L.dayView(S, '2030-01-07');
  assert.equal(d.base, 120);
  assert.equal(d.used, 300);
  assert.equal(d.cap, 300);
  assert.equal(d.isOver, false);
  assert.deepEqual(L.dayList(S).map((x) => x.date), ['2030-01-07', '2030-01-08', '2030-01-09']);
});

test('правка длительности и переноса пересчитывает перегруз и пометки', () => {
  const S = L.fromServer(res());
  const [a, , c] = S.blocks;
  assert.equal(L.setDur(S, a.uid, 240), true);
  assert.equal(L.dayView(S, '2030-01-07').over, 60);
  assert.deepEqual(L.notes(S, a), ['over']);
  assert.equal(L.setDur(S, a.uid, 3), false);
  assert.equal(L.shift(S, a.uid, 1), true);
  assert.equal(a.day, '2030-01-08');
  assert.deepEqual(L.notes(S, a), ['late', 'over']);
  assert.equal(L.dayView(S, '2030-01-07').isOver, false);
  L.setOn(S, c.uid, false);
  assert.deepEqual(L.notes(S, a), ['late']);
});

test('перенос: в пределах раскладки и мимо дня с другой частью той же задачи', () => {
  const S = L.fromServer(res());
  const c = S.blocks[2];
  assert.equal(L.shift(S, c.uid, 1), true);
  assert.equal(c.day, '2030-01-10', 'день 9 занят второй частью');
  assert.equal(L.moveTo(S, c.uid, '2030-01-09'), false);
  assert.equal(L.moveTo(S, c.uid, '2030-03-04'), false);
  assert.equal(L.moveTo(S, c.uid, '2030-01-12'), true);
  assert.equal(L.dayView(S, '2030-01-12').isOver, true, 'дело в выходной — перегруз');
  const a = S.blocks[0];
  assert.equal(L.shift(S, a.uid, -1), false, 'раньше начала нельзя');
});

test('тело apply: только отмеченные блоки, поля kind, id, day, duration_min', () => {
  const S = L.fromServer(res());
  L.setOn(S, S.blocks[1].uid, false);
  assert.deepEqual(L.payload(S), { blocks: [
    { kind: 'node', id: 11, day: '2030-01-07', duration_min: 180 },
    { kind: 'item', id: 5, day: '2030-01-08', duration_min: 300 },
  ] });
  assert.equal(L.chosen(S).length, 2);
});
