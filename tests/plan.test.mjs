import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseList, parseSteps, daysLeft, weight, sectorOf, complete, canDepend, analyse, formatMinutes, totalTime, timeText,
  parseDraft, serializeDraft, planPayload, emptyAnswer, dateValid, MAX_TASKS, capital, missing,
} from '../src/js/plan-sort.js';

const today = new Date(2026, 10, 13, 15, 30);
const ans = (o = {}) => ({ ...emptyAnswer(), u: 'n', im: ['0'], f: '30', ...o });
const run = (titles, answers, deps = {}) => {
  const { tasks } = parseList(titles.join('\n'));
  const map = new Map(tasks.map((t, i) => [t.key, { ...(answers[i] ?? ans()), dep: (deps[i] ?? []).map((j) => tasks[j].key) }]));
  return analyse(tasks, map, today);
};

test('список: первые 15 непустых строк, пробелы схлопнуты, повторы остаются разными делами', () => {
  const r = parseList('  сдать  отчёт \n\n\nсдать отчёт\nоплатить счета');
  assert.deepEqual(r.tasks.map((t) => t.key), ['0|сдать отчёт', '1|сдать отчёт', '0|оплатить счета']);
  const many = parseList(Array.from({ length: 20 }, (_, i) => `дело ${i}`).join('\n'));
  assert.equal(many.tasks.length, MAX_TASKS);
  assert.equal(many.extra, 5);
  assert.equal(parseList('x'.repeat(300)).tasks[0].title.length, 255);
  assert.equal(parseList('x'.repeat(300)).cut, 1);
});

test('список: название с заглавной буквы, ключ ответов остаётся по набранному тексту', () => {
  const r = parseList('сдать отчёт\nёлку купить\n🙂 привет\nУже с заглавной');
  assert.deepEqual(r.tasks.map((t) => t.title), ['Сдать отчёт', 'Ёлку купить', '🙂 привет', 'Уже с заглавной']);
  assert.equal(r.tasks[0].key, '0|сдать отчёт');
  assert.equal(capital(''), '');
});

test('подсказка: чего не хватает до перехода дальше', () => {
  assert.deepEqual(missing(emptyAnswer()), ['срок', 'последствия', 'время']);
  assert.deepEqual(missing(ans({ u: '', d: '2026-12-01' })), []);
  assert.deepEqual(missing(ans({ u: 't', im: [] })), ['последствия']);
  assert.equal(missing(ans({ u: '', d: '2026-02-31' })).includes('срок'), true);
  assert.equal(missing(ans()).length === 0, complete(ans()));
});

test('шаги: строка — шаг, маркеры и номера убираются', () => {
  assert.deepEqual(parseSteps('- позвонить\n2) написать\n  \n• забрать\nпросто строка'), ['позвонить', 'написать', 'забрать', 'просто строка']);
  assert.equal(parseSteps(Array.from({ length: 80 }, (_, i) => `шаг ${i}`).join('\n')).length, 60);
});

test('срок: варианты, точная дата, просрочка, невалидная дата', () => {
  assert.equal(daysLeft(ans({ u: 't' }), today), 0);
  assert.equal(daysLeft(ans({ u: 'f' }), today), 14);
  assert.equal(daysLeft(ans({ u: '' }), today), null);
  assert.equal(daysLeft(ans({ u: '', d: '2026-11-16' }), today), 3);
  assert.equal(daysLeft(ans({ u: '', d: '2026-11-01' }), today), 0);
  assert.equal(dateValid('2026-02-30'), false);
  assert.equal(daysLeft(ans({ u: 's', d: '2026-13-01' }), today), 2);
});

test('вес и сектор: максимум по последствиям, порог 2 и 5 дней', () => {
  assert.equal(weight(ans({ im: ['r', 'b'] })), 3);
  assert.equal(weight(ans({ im: ['x'] })), 2);
  assert.equal(weight(ans({ im: [] })), 0);
  assert.deepEqual([[0, 2], [5, 4], [6, 2], [3, 1], [5, 1], [6, 0], [6, 1]].map(([d, w]) => sectorOf(d, w)), ['do', 'do', 'plan', 'quick', 'quick', 'drop', 'drop']);
});

test('заполненность дела', () => {
  assert.equal(complete(ans()), true);
  assert.equal(complete(ans({ u: '', d: '2026-11-20' })), true);
  assert.equal(complete(ans({ u: '' })), false);
  assert.equal(complete(ans({ im: [] })), false);
  assert.equal(complete(ans({ f: '' })), false);
});

test('порядок: сектора, затем срок, вес и исходный номер', () => {
  const r = run(['a', 'b', 'c', 'd', 'e'], [
    ans({ u: 'n', im: ['0'] }), // drop
    ans({ u: 'w', im: ['c'] }), // do, 5 дней
    ans({ u: 'f', im: ['c'] }), // plan
    ans({ u: 't', im: ['r'] }), // quick
    ans({ u: 't', im: ['c'] }), // do, сегодня
  ]);
  assert.deepEqual(r.rows.map((x) => x.title), ['E', 'B', 'D', 'C', 'A']);
  assert.deepEqual(r.rows.map((x) => x.q), ['do', 'do', 'quick', 'plan', 'drop']);
  assert.deepEqual(r.late.map((x) => x.title), ['A']);
  assert.deepEqual(r.rows.map((x) => x.num), [1, 2, 3, 4, 5]);
});

test('порядок: при равных условиях решает исходный номер', () => {
  const r = run(['a', 'b', 'c'], [ans(), ans(), ans()]);
  assert.deepEqual(r.rows.map((x) => x.title), ['A', 'B', 'C']);
});

test('зависимости: предшественник идёт раньше и тянет за собой приоритет', () => {
  const r = run(['важное', 'подготовка'], [ans({ u: 't', im: ['c'] }), ans({ u: 'n', im: ['0'] })], { 0: [1] });
  assert.deepEqual(r.rows.map((x) => x.title), ['Подготовка', 'Важное']);
  assert.deepEqual(r.rows[1].after, [1]);
  assert.equal(r.rows[0].q, 'drop');
  assert.equal(r.late.length, 0);
});

test('зависимости: дело из «отложить» попадает в основной список, остальные остаются в отложенных', () => {
  const r = run(['a', 'b', 'c'], [ans({ u: 't', im: ['c'] }), ans({ u: 'n', im: ['0'] }), ans({ u: 'n', im: ['0'] })], { 0: [1] });
  assert.deepEqual(r.main.map((x) => x.title), ['B', 'A']);
  assert.deepEqual(r.late.map((x) => x.title), ['C']);
});

test('зависимости: цикл не завершает расчёт, все дела получают номер', () => {
  const r = run(['a', 'b', 'c'], [ans(), ans(), ans()], { 0: [1], 1: [2], 2: [0] });
  assert.deepEqual(r.rows.map((x) => x.num).sort(), [1, 2, 3]);
});

test('зависимости: цикл и ссылка на себя не выбираются', () => {
  const m = new Map([['a', { dep: ['b'] }], ['b', { dep: ['c'] }], ['c', { dep: [] }]]);
  assert.equal(canDepend(m, 'c', 'a'), false);
  assert.equal(canDepend(m, 'a', 'a'), false);
  assert.equal(canDepend(m, 'a', 'c'), true);
  assert.equal(canDepend(m, 'c', 'b'), false);
});

test('зависимости: ссылки на пропавшие дела отбрасываются', () => {
  const { tasks } = parseList('a\nb');
  const map = new Map([[tasks[0].key, { ...ans(), dep: ['0|нет такого', tasks[0].key] }], [tasks[1].key, ans()]]);
  const r = analyse(tasks, map, today);
  assert.deepEqual(r.rows.map((x) => x.after), [[], []]);
});

test('время: подписи, суммы и округление', () => {
  assert.equal(timeText(ans({ f: '60', t: '120' })), '1 ч – 2 ч');
  assert.equal(timeText(ans({ f: '60', t: '60' })), '1 ч');
  assert.equal(timeText(ans({ f: '?' })), 'время неизвестно');
  assert.equal(formatMinutes(45), '45 мин');
  assert.equal(formatMinutes(90), '1,5 ч');
  assert.equal(formatMinutes(100), '1,5 ч');
  assert.equal(formatMinutes(480), '1 дн.');
  assert.equal(formatMinutes(1440), '3 дн.');
  const rows = [{ a: ans({ f: '30', t: '60' }) }, { a: ans({ f: '120' }) }, { a: ans({ f: '?' }) }];
  assert.deepEqual(totalTime(rows), { lo: 150, hi: 180, unknown: 1 });
});

test('память браузера: верный черновик принимается', () => {
  const { tasks } = parseList('a\nb');
  const map = new Map([[tasks[0].key, ans({ im: ['c', 'x'], ix: 'своё', s: '- шаг', dep: [tasks[1].key] })]]);
  const back = parseDraft(serializeDraft('a\nb', map));
  assert.equal(back.text, 'a\nb');
  assert.deepEqual(back.ans.get(tasks[0].key).im, ['c', 'x']);
  assert.deepEqual(back.ans.get(tasks[0].key).dep, [tasks[1].key]);
});

test('память браузера: чужое, битое и опасное отклоняется или очищается', () => {
  ['не json', 'null', '[]', '5', JSON.stringify({ text: 5 }), JSON.stringify({ text: 'x'.repeat(30000) })].forEach((raw) => assert.equal(parseDraft(raw), null, raw));
  const raw = '{"text":"a","ans":{"__proto__":{"u":"t"},"0|a":{"u":"zzz","d":"2026-02-30","im":["c","bad",5,"c"],"ix":"<b>x</b>","f":"7","t":"?","s":5,"dep":[1,"0|b"]},"0|b":[],"0|c":null}}';
  const d = parseDraft(raw);
  assert.equal(Object.getPrototypeOf(d.ans), Map.prototype);
  const a = d.ans.get('0|a');
  assert.deepEqual([a.u, a.d, a.f, a.t, a.s], ['', '', '', '?', '']);
  assert.deepEqual(a.im, ['c']);
  assert.deepEqual(a.dep, ['0|b']);
  assert.equal(a.ix, '<b>x</b>');
});

test('отправка на сервер: порядок, сектор и шаги, без срока, времени и зависимостей', () => {
  const r = run(['a', 'b'], [ans({ u: 'n', im: ['0'], s: '- один\n- два', f: '60' }), ans({ u: 't', im: ['c'] })]);
  const payload = planPayload(r);
  assert.deepEqual(payload, [{ title: 'B', sector: 'do', steps: [] }, { title: 'A', sector: 'drop', steps: ['один', 'два'] }]);
  assert.ok(payload.every((p) => Object.keys(p).sort().join() === 'sector,steps,title'));
});
