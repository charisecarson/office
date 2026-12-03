import { window } from './dom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  DEFAULT_PREFS, STARTER, cleanPrefs, compactHtml, htmlText, isNotesKey, isStamp, nextOrder, noteJson, parseNote, parseTag, readNotes, reorderNotes, stampOf,
  tagJson, tagTaken, toggleTask, topOrder, visibleNotes,
} from '../src/js/tools/goal-path-notes-lib.js';

const php = spawnSync('php', ['-v']);

test('заметки и теги: ключи, очистка, пределы, ссылки на теги (tools/goal-path-notes-unit.php)', { skip: php.error ? 'php не установлен' : false }, () => {
  const r = spawnSync('php', ['tools/goal-path-notes-unit.php'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

const S = (day, time = '10:00:00') => `2026-11-${day}T${time}Z`;
const note = (id, over = {}) => ({ id, t: id, h: '', f: 0, u: 0, g: [], c: S('01'), m: S('01'), ...over });

test('момент: настоящая дата не раньше 2020 года, формат с секундами и Z', () => {
  assert.ok(isStamp('2026-11-23T10:00:00Z'));
  assert.ok(!isStamp('2026-11-23'));
  assert.ok(!isStamp('2026-02-30T10:00:00Z'));
  assert.ok(!isStamp('2019-12-31T23:59:59Z'));
  assert.ok(!isStamp('2026-11-23T24:00:00Z'));
  assert.ok(!isStamp(null));
  assert.ok(isStamp(stampOf()));
});

test('заметка и тег: разбор канонической строки и обратно', () => {
  const n = { t: 'Идея', h: '<p>а</p>', f: 1, u: 2, g: ['abcd', 'efgh'], c: S('02'), m: S('03'), o: 0 };
  assert.deepEqual(parseNote(noteJson(n)), n);
  assert.deepEqual(parseTag(tagJson({ n: 'срочно', c: 1, o: 2 })), { n: 'срочно', c: 1, o: 2 });
  assert.equal(parseNote('не json'), null);
  assert.equal(parseNote(JSON.stringify({ ...n, t: '  ' })), null);
  assert.equal(parseNote(JSON.stringify({ ...n, c: 'вчера' })), null);
  assert.equal(parseNote(JSON.stringify({ ...n, h: 5 })), null);
  assert.equal(parseTag(JSON.stringify({ n: '', c: 1, o: 0 })), null);
  assert.deepEqual(parseNote(JSON.stringify({ ...n, g: ['abcd', 'abcd', 'ABCD', 7] })).g, ['abcd']);
  assert.equal(parseNote(JSON.stringify({ ...n, u: 9 })).u, 0);
  assert.equal(parseNote(JSON.stringify({ ...n, f: 7 })).f, 0);
});

test('чтение значений: теги по порядку, чужие ключи и испорченное пропускаются, отметка стартовых тегов', () => {
  const values = {
    'tag.bbbb': tagJson({ n: 'б', c: 1, o: 2 }),
    'tag.aaaa': tagJson({ n: 'а', c: 3, o: 1 }),
    'tag.cccc': 'мусор',
    'note.n001': noteJson(note('x')),
    'note.n002': 'мусор',
    'goal.abcd': '{}',
    'cfg.seed': '1',
  };
  const r = readNotes(values);
  assert.deepEqual(r.tags.map((t) => t.id), ['aaaa', 'bbbb']);
  assert.deepEqual(r.notes.map((n) => n.id), ['n001']);
  assert.ok(r.seeded);
  assert.ok(!readNotes({}).seeded);
  assert.ok(isNotesKey('note.abcd') && isNotesKey('tag.abcd') && isNotesKey('cfg.seed'));
  assert.ok(!isNotesKey('goal.abcd') && !isNotesKey('cfg.title') && !isNotesKey('note.ab'));
  assert.deepEqual(STARTER.map((t) => t.n), ['на потом', 'срочно']);
});

test('текст описания для поиска: без тегов, с сущностями', () => {
  assert.equal(htmlText('<p>Один &amp; два</p><ul><li>три</li><li>четыре</li></ul>'), 'Один & два три четыре');
  assert.equal(htmlText('<p>a<br>b</p>'), 'a b');
  assert.equal(htmlText('&lt;b&gt; &quot;x&quot; &#039;y&#039;'), '<b> "x" \'y\'');
  assert.equal(htmlText(''), '');
});

test('сохранённый выбор: чужое и испорченное заменяется умолчанием', () => {
  assert.deepEqual(cleanPrefs(null), DEFAULT_PREFS);
  assert.deepEqual(cleanPrefs({ sort: 'created', pin: false, tag: 'abcd', urg: 2, fav: true }), { sort: 'created', pin: false, tag: 'abcd', urg: 2, fav: true });
  assert.deepEqual(cleanPrefs({ sort: '__proto__', pin: 'да', tag: 'ЕСТЬ', urg: 5, fav: 1 }), DEFAULT_PREFS);
  assert.equal(cleanPrefs({ urg: 0 }).urg, 0);
});

test('порядок: срочные сверху при любой сортировке, пока закрепление включено', () => {
  const list = [
    note('a', { t: 'Яблоко', u: 0, c: S('05'), m: S('05') }),
    note('b', { t: 'Арбуз', u: 2, c: S('01'), m: S('02') }),
    note('c', { t: 'Банан', u: 1, c: S('03'), m: S('09') }),
    note('d', { t: 'Вишня', u: 2, c: S('04'), m: S('03') }),
  ];
  const ids = (prefs, q = '') => visibleNotes(list, { ...DEFAULT_PREFS, ...prefs }, q).map((n) => n.id).join('');
  assert.equal(ids({ sort: 'urgency' }), 'dbca');
  assert.equal(ids({ sort: 'created' }), 'dbac');
  assert.equal(ids({ sort: 'changed' }), 'dbca');
  assert.equal(ids({ sort: 'title' }), 'bdca');
  assert.equal(ids({ sort: 'urgency', pin: false }), 'dbca');
  assert.equal(ids({ sort: 'created', pin: false }), 'adcb');
  assert.equal(ids({ sort: 'changed', pin: false }), 'cadb');
  assert.equal(ids({ sort: 'title', pin: false }), 'bcda');
});

test('фильтры: тег, избранное, срочность, поиск по названию и описанию без учёта регистра', () => {
  const list = [
    note('a', { t: 'Купить хлеб', g: ['t001'], f: 1 }),
    note('b', { t: 'Позвонить', h: '<p>про ХЛЕБ и молоко</p>', u: 2, g: ['t002', 't001'] }),
    note('c', { t: 'Сайт', u: 1 }),
  ];
  const ids = (prefs, q = '') => visibleNotes(list, { ...DEFAULT_PREFS, sort: 'title', ...prefs }, q).map((n) => n.id).sort().join('');
  assert.equal(ids({}), 'abc');
  assert.equal(ids({ tag: 't001' }), 'ab');
  assert.equal(ids({ tag: 't002' }), 'b');
  assert.equal(ids({ fav: true }), 'a');
  assert.equal(ids({ urg: 0 }), 'a');
  assert.equal(ids({ urg: 1 }), 'c');
  assert.equal(ids({ urg: 2 }), 'b');
  assert.equal(ids({}, 'хлеб'), 'ab');
  assert.equal(ids({}, '  МОЛОКО '), 'b');
  assert.equal(ids({ tag: 't001', fav: true }, 'хлеб'), 'a');
  assert.equal(ids({}, 'нет такого'), '');
});

test('теги: порядок, одинаковые названия без учёта регистра', () => {
  const tags = [{ id: 'aaaa', n: 'Срочно', c: 1, o: 3 }, { id: 'bbbb', n: 'потом', c: 2, o: 1 }];
  assert.equal(nextOrder(tags), 4);
  assert.equal(nextOrder([]), 1);
  assert.ok(tagTaken(tags, 'срочно'));
  assert.ok(!tagTaken(tags, 'срочно', 'aaaa'));
  assert.ok(!tagTaken(tags, 'другой'));
});

test('разметка редактора для хранения: обёртки пунктов с галочками убираются', () => {
  const raw = '<ul data-type="taskList"><li data-checked="false" data-type="taskItem"><label><input type="checkbox"><span></span></label><div><p>раз</p></div></li></ul>';
  assert.equal(compactHtml(raw), '<ul data-type="taskList"><li data-checked="false" data-type="taskItem"><p>раз</p></li></ul>');
  assert.equal(compactHtml('<p>а</p>'), '<p>а</p>');
});

test('галочка в карточке: меняется нужный по счёту пункт, остальное не трогается', () => {
  const html = '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>раз</p></li><li data-type="taskItem" data-checked="true"><p>два</p></li></ul><p>после</p>';
  const parse = (h) => new window.DOMParser().parseFromString(`<!doctype html><body>${h}`, 'text/html');
  const one = toggleTask(html, 0, true, parse);
  assert.ok(one.includes('data-checked="true"><p>раз'));
  assert.ok(one.includes('data-checked="true"><p>два'));
  assert.ok(one.includes('<p>после</p>'));
  assert.ok(toggleTask(html, 1, false, parse).includes('data-checked="false"><p>два'));
  assert.equal(toggleTask(html, 5, true, parse), html);
});

test('порядок «Вручную»: разбор, новая заметка сверху, перестановка в группе', () => {
  const base = { h: '', f: 0, g: [], c: '2026-01-01T10:00:00Z', m: '2026-01-01T10:00:00Z' };
  const mk = (id, o, u = 0) => ({ id, t: id, u, o, ...base });
  assert.equal(parseNote(JSON.stringify({ t: 'а', h: '', c: base.c, m: base.m })).o, 0);
  assert.equal(parseNote(JSON.stringify({ t: 'а', h: '', c: base.c, m: base.m, o: 1e9 })).o, 0);
  assert.equal(parseNote(noteJson({ ...mk('x', -3) })).o, -3);
  const notes = [mk('a', 0), mk('b', 1), mk('c', 2), mk('u', 3, 2)];
  const order = (prefs) => visibleNotes(notes, { ...DEFAULT_PREFS, ...prefs }).map((n) => n.id).join('');
  assert.equal(DEFAULT_PREFS.sort, 'manual');
  assert.equal(order({}), 'uabc');
  assert.equal(order({ pin: false }), 'abcu');
  assert.equal(topOrder(notes), -1);
  assert.equal(topOrder([]), -1);
  const prefs = { ...DEFAULT_PREFS };
  const apply = (changes) => {
    const m = new Map(changes);
    return notes.map((n) => (m.has(n.id) ? { ...n, o: m.get(n.id) } : n));
  };
  const moved = apply(reorderNotes(notes, prefs, '', undefined, 'a', 2));
  assert.equal(visibleNotes(moved, prefs).map((n) => n.id).join(''), 'ubca');
  assert.deepEqual(reorderNotes(notes, prefs, '', undefined, 'u', 0), []);
  assert.deepEqual(reorderNotes(notes, prefs, '', undefined, 'a', 0), []);
  assert.deepEqual(reorderNotes(notes, prefs, '', undefined, 'zz', 0), []);
  const filtered = apply(reorderNotes(notes, { ...prefs, fav: false }, 'c', undefined, 'c', 0));
  assert.equal(visibleNotes(filtered, prefs).map((n) => n.id).join(''), 'uabc');
});
