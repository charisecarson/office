import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_STATUSES,
  computeStats,
  filterArchetypes,
  formatFieldValue,
  normalizeUrlInput,
  parseState,
  stripHtml,
  toEditorHtml,
} from '../src/js/tools/concepts-lib.js';

test('parseState returns empty state with default statuses', () => {
  const s = parseState({});
  assert.equal(s.cfg.tab, 'Промты и концепты');
  assert.equal(s.cfg.icon, 'prompt');
  assert.equal(s.cfg.statuses.length, DEFAULT_STATUSES.length);
  assert.deepEqual(s.prompts, []);
  assert.deepEqual(s.archetypes, []);
  assert.deepEqual(s.items, []);
  assert.deepEqual(s.fields, []);
});

test('computeStats counts created, live, sold, Mini/Medium, and gaps per archetype', () => {
  const s = parseState({
    'arch.akpt': JSON.stringify({ n: 'КПТ, тревога', ref: 'https://disk.example/kpt', o: 0 }),
    'arch.amen': JSON.stringify({ n: 'Мужчина для мужчин', o: 1 }),
    'item.c1': JSON.stringify({ a: 'akpt', n: 'Вариант 1', k: 'mini', st: 'sold', sd: '2026-12-01', u: 'https://site.ru/1', o: 0 }),
    'item.c2': JSON.stringify({ a: 'akpt', n: 'Вариант 2', k: 'medium', st: 'work', o: 1 }),
    'item.c3': JSON.stringify({ a: 'amen', n: 'Графит', k: 'medium', st: 'live', u: 'https://site.ru/2', o: 0 }),
  });

  const stats = computeStats(s);
  assert.equal(stats.totalArchetypes, 2);
  assert.equal(stats.totalItems, 3);
  assert.equal(stats.liveTotal, 1);
  assert.equal(stats.soldTotal, 1);
  assert.equal(stats.byKind.mini.total, 1);
  assert.equal(stats.byKind.mini.sold, 1);
  assert.equal(stats.byKind.medium.total, 2);
  assert.equal(stats.byKind.medium.live, 1);
  assert.equal(stats.withoutLiveCount, 1);
  assert.equal(stats.withoutLive[0].id, 'akpt');
  assert.equal(s.items[0].sd, '2026-12-01');
});

test('filterArchetypes filters by mode, kind, tag, search, and custom fields', () => {
  const s = parseState({
    'fld.f1': JSON.stringify({
      n: 'Сложность',
      s: 'arch',
      y: 'select',
      o: 0,
      k: 1,
      f: 1,
      v: [{ i: 'o1', n: 'Высокая', c: 'red' }],
    }),
    'arch.a1': JSON.stringify({ n: 'КПТ', tags: ['Нейтральный'], brief: 'GAD-7', o: 0, cf: { f1: 'o1' } }),
    'arch.a2': JSON.stringify({ n: 'Гламур', tags: ['Гламур'], brief: 'Люкс', o: 1 }),
    'item.c1': JSON.stringify({ a: 'a1', n: 'Минимализм', k: 'medium', st: 'live', o: 0 }),
    'item.c2': JSON.stringify({ a: 'a2', n: 'Визитка', k: 'mini', st: 'idea', o: 0 }),
  });

  assert.equal(filterArchetypes(s, { mode: 'no-live' }).map((a) => a.id).join(','), 'a2');
  assert.equal(filterArchetypes(s, { mode: 'has-live' }).map((a) => a.id).join(','), 'a1');
  assert.equal(filterArchetypes(s, { kind: 'medium' }).map((a) => a.id).join(','), 'a1');
  assert.equal(filterArchetypes(s, { kind: 'mini' }).map((a) => a.id).join(','), 'a2');
  assert.equal(filterArchetypes(s, { tag: 'Гламур' }).map((a) => a.id).join(','), 'a2');
  assert.equal(filterArchetypes(s, { q: 'минимализм' }).map((a) => a.id).join(','), 'a1');
  assert.equal(filterArchetypes(s, { cf: { f1: 'o1' } }).map((a) => a.id).join(','), 'a1');
});

test('formatFieldValue, normalizeUrlInput, and HTML helpers work cleanly', () => {
  const fld = { y: 'select', v: [{ i: 'x1', n: 'Премиум' }] };
  assert.equal(formatFieldValue(fld, 'x1'), 'Премиум');
  assert.equal(normalizeUrlInput('example.com/a'), 'https://example.com/a');
  assert.equal(normalizeUrlInput('https://example.com'), 'https://example.com');
  assert.equal(normalizeUrlInput(''), '');
  assert.equal(stripHtml('<p>Привет <strong>мир</strong></p>'), 'Привет мир');
  assert.equal(toEditorHtml('Строка 1\nСтрока 2'), '<p>Строка 1<br>Строка 2</p>');
});
