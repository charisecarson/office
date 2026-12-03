import test from 'node:test';
import assert from 'node:assert/strict';
import { validMinutes, parseFocus, parseLog, logEntry, spentMinutes, clock, progress, stage, thoughtBody, parsePlace, clampPlace } from '../src/js/focus-state.js';

const origin = 'https://office.example';
const ok = { task: 7, title: 'Главная', url: '/task/7/', start: 1000, end: 301000, miss: 0, logged: false };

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

test('признак «отрезок записан»: только true, у старого состояния без него — false', () => {
  const { logged, ...old } = ok;
  assert.equal(logged, false);
  assert.equal(parseFocus(JSON.stringify(old), origin).logged, false);
  assert.equal(parseFocus(JSON.stringify({ ...ok, logged: true }), origin).logged, true);
  assert.equal(parseFocus(JSON.stringify({ ...ok, logged: 'да' }), origin).logged, false);
});

test('фактические минуты: до остановки, не дольше длины сессии', () => {
  const s = { task: 7, start: 1000000, end: 1000000 + 25 * 60000 };
  assert.equal(spentMinutes(s, s.start + 12 * 60000), 12);
  assert.equal(spentMinutes(s, s.start + 12 * 60000 + 29000), 12);
  assert.equal(spentMinutes(s, s.start + 12 * 60000 + 30000), 13);
  assert.equal(spentMinutes(s, s.end + 3600000), 25);
  assert.equal(spentMinutes(s, s.start - 5000), 0);
});

test('запись для сервера: задача, начало в секундах, минуты; без задачи и короче полминуты — нет', () => {
  const s = { task: 7, start: 1763370000123, end: 1763370000123 + 25 * 60000 };
  assert.deepEqual(logEntry(s, s.end + 1), { task: 7, start: 1763370000, minutes: 25 });
  assert.deepEqual(logEntry(s, s.start + 40000), { task: 7, start: 1763370000, minutes: 1 });
  assert.equal(logEntry(s, s.start + 29000), null);
  assert.equal(logEntry({ ...s, task: null }, s.end), null);
  assert.equal(logEntry(null, s.end), null);
});

test('очередь записей: мусор отбрасывается, повторы схлопываются, не больше 20', () => {
  const e = { task: 7, start: 1763370000, minutes: 25 };
  assert.deepEqual(parseLog(JSON.stringify([e, e, { ...e, start: e.start + 1 }])), [e, { ...e, start: e.start + 1 }]);
  assert.deepEqual(parseLog(JSON.stringify([{ ...e, extra: '<b>' }])), [e]);
  const bad = [null, 5, 'x', { ...e, task: 0 }, { ...e, task: '7' }, { ...e, start: 1.5 }, { ...e, minutes: 0 }, { ...e, minutes: 46 }, { ...e, minutes: '25' }];
  assert.deepEqual(parseLog(JSON.stringify(bad)), []);
  ['не json', 'null', '{"task":7}', null].forEach((raw) => assert.deepEqual(parseLog(raw), []));
  const many = Array.from({ length: 30 }, (_, i) => ({ ...e, start: e.start + i }));
  assert.equal(parseLog(JSON.stringify(many)).length, 20);
  assert.equal(parseLog(JSON.stringify(many)).at(-1).start, e.start + 29);
});

test('положение карточки: верное принимается, мусор сводится к умолчанию', () => {
  assert.deepEqual(parsePlace('{"x":120.4,"y":300,"min":true}'), { x: 120, y: 300, min: true });
  assert.deepEqual(parsePlace('{"min":true}'), { x: null, y: null, min: true });
  assert.deepEqual(parsePlace('{"x":10,"min":false}'), { x: null, y: null, min: false });
  assert.deepEqual(parsePlace('{"x":"1","y":[2],"min":"yes"}'), { x: null, y: null, min: false });
  assert.deepEqual(parsePlace('{"x":1e9,"y":5}'), { x: null, y: null, min: false });
  assert.equal(parsePlace('не json'), null);
  assert.equal(parsePlace('null'), null);
  assert.equal(parsePlace(null), null);
});

test('положение карточки: за край окна не выходит', () => {
  assert.deepEqual(clampPlace(100, 100, 332, 120, 1440, 900), { x: 100, y: 100 });
  assert.deepEqual(clampPlace(-50, -9, 332, 120, 1440, 900), { x: 8, y: 8 });
  assert.deepEqual(clampPlace(5000, 5000, 332, 120, 1440, 900), { x: 1100, y: 772 });
  assert.deepEqual(clampPlace(300, 300, 332, 120, 200, 100), { x: 8, y: 8 });
});
