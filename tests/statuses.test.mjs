import test from 'node:test';
import assert from 'node:assert/strict';
import { STATUSES, ACTIVE, statusSegments } from '../src/js/text.js';
import { STATUS_WORDS } from '../src/js/markdown/parse.js';

test('шесть статусов в порядке меню, активные — подмножество', () => {
  assert.deepEqual(Object.keys(STATUSES), ['deadline', 'in_progress', 'queued', 'paused', 'none', 'done']);
  assert.deepEqual(ACTIVE, ['in_progress', 'deadline']);
  assert.ok(ACTIVE.every((k) => k in STATUSES));
  assert.equal(STATUSES.queued, 'В очереди');
  assert.equal(STATUSES.deadline, 'Дедлайн');
});

test('каждая подпись статуса читается в Markdown без учёта регистра', () => {
  for (const [key, label] of Object.entries(STATUSES)) assert.equal(STATUS_WORDS[label.toLowerCase()], key, label);
  assert.equal(Object.keys(STATUS_WORDS).length, Object.keys(STATUSES).length);
});

test('кольцо статусов: «Без статуса» не рисуется, цвета из токенов, пустые счётчики дают нули', () => {
  const seg = statusSegments({ done: 1, in_progress: 2, deadline: 3, queued: 4, paused: 5, none: 9 });
  assert.deepEqual(seg, [['var(--st-deadline)', 3], ['var(--st-progress)', 2], ['var(--st-queue)', 4], ['var(--st-pause)', 5], ['var(--st-done)', 1]]);
  assert.ok(statusSegments({}).every(([, n]) => n === 0));
});
