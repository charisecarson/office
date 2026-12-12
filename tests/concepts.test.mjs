import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_STATUSES,
  composeMediumPrompt,
  computeStats,
  filterArchetypes,
  filterPrompts,
  formatFieldValue,
  normalizeUrlInput,
  itemsByArchetype,
  parseState,
  sortArchetypes,
  statusMap,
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

test('sortArchetypes sorts by status, name, total, live, and sold counts', () => {
  const s = parseState({
    'arch.a1': JSON.stringify({ n: 'Бетта', st: 'plan', o: 0 }),
    'arch.a2': JSON.stringify({ n: 'Альфа', st: 'live', o: 1 }),
    'item.c1': JSON.stringify({ a: 'a1', n: 'Один', k: 'mini', st: 'sold', o: 0 }),
    'item.c2': JSON.stringify({ a: 'a2', n: 'Два', k: 'medium', st: 'live', o: 0 }),
    'item.c3': JSON.stringify({ a: 'a2', n: 'Три', k: 'mini', st: 'work', o: 1 }),
  });
  const byArch = itemsByArchetype(s.items);
  const stMap = statusMap(s.cfg.statuses);

  assert.deepEqual(
    sortArchetypes(s.archetypes, { key: 'name', dir: 'asc' }, byArch, stMap).map((a) => a.id),
    ['a2', 'a1'],
  );
  assert.deepEqual(
    sortArchetypes(s.archetypes, { key: 'total', dir: 'desc' }, byArch, stMap).map((a) => a.id),
    ['a2', 'a1'],
  );
  assert.deepEqual(
    sortArchetypes(s.archetypes, { key: 'sold', dir: 'desc' }, byArch, stMap).map((a) => a.id),
    ['a1', 'a2'],
  );
  assert.deepEqual(
    sortArchetypes(s.archetypes, { key: 'live', dir: 'desc' }, byArch, stMap).map((a) => a.id),
    ['a2', 'a1'],
  );
  assert.deepEqual(
    sortArchetypes(s.archetypes, { key: 'st', dir: 'desc' }, byArch, stMap).map((a) => a.id),
    ['a2', 'a1'],
  );
  assert.equal(s.archetypes[0].st, 'plan');
  assert.equal(s.archetypes[1].st, 'live');
});

test('parseState, filterArchetypes, and composeMediumPrompt handle split brief + medium fields', () => {
  const s = parseState({
    'arch.a1': JSON.stringify({ n: 'КПТ', brief: 'Описание для Мини', medium: 'Тест GAD-7 и блог', o: 0 }),
  });
  assert.equal(s.archetypes[0].brief, 'Описание для Мини');
  assert.equal(s.archetypes[0].medium, 'Тест GAD-7 и блог');
  assert.equal(composeMediumPrompt(s.archetypes[0]), 'Описание для Мини\n\nТест GAD-7 и блог');
  assert.equal(filterArchetypes(s, { q: 'gad-7' }).length, 1);
});

test('gender field parses, filters, sorts, and aggregates in computeStats.byGender', () => {
  const s = parseState({
    'arch.af': JSON.stringify({ n: 'Женский КПТ', g: 'f', o: 0 }),
    'arch.am': JSON.stringify({ n: 'Мужской КПТ', g: 'm', o: 1 }),
    'item.c1': JSON.stringify({ a: 'af', n: 'Визитка', k: 'mini', st: 'sold', o: 0 }),
    'item.c2': JSON.stringify({ a: 'am', n: 'Сайт', k: 'medium', st: 'live', o: 0 }),
  });
  const byArch = itemsByArchetype(s.items);
  const stMap = statusMap(s.cfg.statuses);
  const stats = computeStats(s);

  assert.equal(filterArchetypes(s, { gender: 'f' }).map((a) => a.id).join(','), 'af');
  assert.equal(filterArchetypes(s, { gender: 'm' }).map((a) => a.id).join(','), 'am');
  assert.deepEqual(
    sortArchetypes(s.archetypes, { key: 'g', dir: 'desc' }, byArch, stMap).map((a) => a.id),
    ['af', 'am'],
  );
  assert.equal(stats.byGender.f.archetypes, 1);
  assert.equal(stats.byGender.f.sold, 1);
  assert.equal(stats.byGender.f.mini, 1);
  assert.equal(stats.byGender.m.live, 1);
  assert.equal(stats.byGender.m.medium, 1);
});

test('prompts parse and filter by status, stage, and multi-select mini/medium kinds', () => {
  const s = parseState({
    'prm.p1': JSON.stringify({ n: 'База', st: 'work', et: 'start', k: ['mini', 'medium'], o: 0 }),
    'prm.p2': JSON.stringify({ n: 'Полировка', st: 'check', et: 'improve', k: ['medium'], o: 1 }),
    'prm.p3': JSON.stringify({ n: 'Старый', st: 'archive', et: 'publish', k: ['mini'], o: 2 }),
  });

  assert.deepEqual(s.prompts[0].k, ['mini', 'medium']);
  assert.equal(filterPrompts(s.prompts, { st: 'work' }).map((p) => p.id).join(','), 'p1');
  assert.equal(filterPrompts(s.prompts, { et: 'improve' }).map((p) => p.id).join(','), 'p2');
  assert.equal(filterPrompts(s.prompts, { k: 'mini' }).map((p) => p.id).join(','), 'p1,p3');
  assert.equal(filterPrompts(s.prompts, { k: 'medium' }).map((p) => p.id).join(','), 'p1,p2');
  assert.equal(filterPrompts(s.prompts, { st: 'work', et: 'start', k: 'medium' }).map((p) => p.id).join(','), 'p1');
});

test('prompts support custom fields (scope prm) and separate filtering (Дизайн/Фото/Код/Нейминг)', () => {
  const s = parseState({
    'fld.fdir': JSON.stringify({
      n: 'Направление',
      s: 'prm',
      y: 'select',
      o: 0,
      k: 1,
      f: 1,
      v: [
        { i: 'design', n: 'Дизайн', c: 'pj-1' },
        { i: 'photo', n: 'Фото', c: 'pj-2' },
        { i: 'code', n: 'Код', c: 'pj-3' },
        { i: 'naming', n: 'Нейминг', c: 'pj-4' },
      ],
    }),
    'fld.ftags': JSON.stringify({
      n: 'Теги промпта',
      s: 'prm',
      y: 'tags',
      o: 1,
      k: 1,
      f: 1,
      v: [
        { i: 't1', n: 'Дизайн', c: 'ink-3' },
        { i: 't2', n: 'Код', c: 'ink-3' },
      ],
    }),
    'prm.p1': JSON.stringify({ n: 'Лендинг', st: 'work', o: 0, cf: { fdir: 'design', ftags: ['t1'] } }),
    'prm.p2': JSON.stringify({ n: 'Скрипт', st: 'work', o: 1, cf: { fdir: 'code', ftags: ['t1', 't2'] } }),
    'prm.p3': JSON.stringify({ n: 'Фотосессия', st: 'check', o: 2, cf: { fdir: 'photo' } }),
    'arch.a1': JSON.stringify({ n: 'КПТ', o: 0 }),
  });

  assert.equal(s.fields[0].s, 'prm');
  assert.equal(s.prompts[0].cf.fdir, 'design');
  assert.equal(filterPrompts(s.prompts, { cf: { fdir: 'design' } }, s.fields).map((p) => p.id).join(','), 'p1');
  assert.equal(filterPrompts(s.prompts, { cf: { fdir: 'photo' } }, s.fields).map((p) => p.id).join(','), 'p3');
  assert.equal(filterPrompts(s.prompts, { cf: { ftags: 't1' } }, s.fields).map((p) => p.id).join(','), 'p1,p2');
  assert.equal(filterPrompts(s.prompts, { st: 'work', cf: { fdir: 'code', ftags: 't2' } }, s.fields).map((p) => p.id).join(','), 'p2');
  // Поля промптов не должны отфильтровывать типажи
  assert.equal(filterArchetypes(s, { cf: { fdir: 'design' } }).map((a) => a.id).join(','), 'a1');
});
