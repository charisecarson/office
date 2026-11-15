import test from 'node:test';
import assert from 'node:assert/strict';
import { parseOpen, setOpen, OPEN_MAX } from '../src/js/home-state.js';

test('раскрытые проекты: верная запись принимается', () => {
  assert.deepEqual(parseOpen('[3, 7, 12]'), [3, 7, 12]);
  assert.deepEqual(parseOpen(null), []);
});

test('раскрытые проекты: битое и чужое отбрасывается', () => {
  for (const raw of ['не json', '{}', '"7"', 'null', '7']) assert.deepEqual(parseOpen(raw), []);
  assert.deepEqual(parseOpen('[1, "2", -3, 0, 4.5, 1, null, {"id": 5}, 9007199254740993, 6]'), [1, 6]);
});

test('раскрытые проекты: потолок и порядок', () => {
  const many = JSON.stringify(Array.from({ length: OPEN_MAX + 20 }, (_, i) => i + 1));
  const list = parseOpen(many);
  assert.equal(list.length, OPEN_MAX);
  assert.equal(list.at(-1), OPEN_MAX + 20);
  assert.deepEqual(setOpen([1, 2], 3, true), [1, 2, 3]);
  assert.deepEqual(setOpen([1, 2, 3], 2, true), [1, 3, 2]);
  assert.deepEqual(setOpen([1, 2, 3], 2, false), [1, 3]);
  assert.equal(setOpen(list, 99999, true).length, OPEN_MAX);
});
