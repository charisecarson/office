import test from 'node:test';
import assert from 'node:assert/strict';
import { validMinutes, parseFocus, clock, progress, stage, thoughtBody } from '../src/js/focus-state.js';

const origin = 'https://office.example';
const ok = { task: 7, title: 'Главная', url: '/task/7/', start: 1000, end: 301000, miss: 0 };

test('длина: 5–45 с шагом 5', () => {
  assert.ok([5, 25, 45].every(validMinutes));
  assert.ok([0, 4, 10.5, 50, '5', null].every((n) => !validMinutes(n)));
});

test('состояние: верное принимается, адрес сводится к пути', () => {
  assert.deepEqual(parseFocus(JSON.stringify(ok), origin), ok);
  assert.equal(parseFocus(JSON.stringify({ ...ok, url: 'https://office.example/task/7/?x=1' }), origin).url, '/task/7/');
});

test('состояние: чужое, битое и опасное отклоняется', () => {
  const bad = [
    'не json', 'null', '[]',
    { ...ok, url: 'https://evil.example/' }, { ...ok, url: 'javascript:alert(1)' }, { ...ok, url: '//evil.example/x' },
    { ...ok, task: 0 }, { ...ok, task: '7' }, { ...ok, title: 5 }, { ...ok, miss: -1 }, { ...ok, miss: 1.5 },
    { ...ok, end: ok.start }, { ...ok, end: ok.start + 46 * 60000 }, { ...ok, start: 'a' },
  ];
  bad.forEach((v) => assert.equal(parseFocus(typeof v === 'string' ? v : JSON.stringify(v), origin), null, JSON.stringify(v)));
});

test('свободная сессия: без задачи и адреса, цель обрезается, счётчик сбрасывается', () => {
  const free = { task: null, title: 'План недели', url: null, start: 1000, end: 301000, miss: 0 };
  assert.deepEqual(parseFocus(JSON.stringify(free), origin), free);
  assert.equal(parseFocus(JSON.stringify({ ...free, title: '' }), origin).title, '');
  assert.equal(parseFocus(JSON.stringify({ ...free, title: 'я'.repeat(500) }), origin).title.length, 200);
  assert.equal(parseFocus(JSON.stringify({ ...free, miss: 4 }), origin).miss, 0);
  [{ ...free, url: '/task/7/' }, { ...free, title: 5 }, { ...free, end: free.start + 46 * 60000 }, { ...free, task: undefined }]
    .forEach((v) => assert.equal(parseFocus(JSON.stringify(v), origin), null, JSON.stringify(v)));
});

test('часы и ступени растения', () => {
  assert.equal(clock(300000), '05:00');
  assert.equal(clock(59001), '01:00');
  assert.equal(clock(-5), '00:00');
  assert.equal(progress(ok, 1000), 0);
  assert.equal(progress(ok, 151000), 0.5);
  assert.equal(progress(ok, 999999), 1);
  assert.deepEqual([0, 0.24, 0.25, 0.5, 0.75, 1].map(stage), [0, 0, 1, 2, 3, 4]);
});

test('мысль: абзацы, HTML экранируется', () => {
  assert.deepEqual(thoughtBody('Позвонить <b>маме</b>\n\n  купить хлеб & молоко '), {
    html: '<p>Позвонить &lt;b&gt;маме&lt;/b&gt;</p><p>купить хлеб &amp; молоко</p>',
    md: 'Позвонить <b>маме</b>\n\nкупить хлеб & молоко',
  });
});
