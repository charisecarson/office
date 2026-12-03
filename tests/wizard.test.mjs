import test from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../src/js/wizard-state.js';

const today = new Date(2026, 10, 19, 12, 0);
const server = () => ({
  today: '2026-11-19',
  sorted_on: '2026-11-12',
  rows: [
    { id: 5, kind: 'project', title: 'Сайт', sector: 'do', node: 10, tasks: [11] },
    { id: 6, kind: 'item', title: 'Оплатить хостинг', sector: 'quick', due_on: '2026-11-20', estimate_min: 30, steps: ['Найти счёт'] },
    { id: 7, kind: 'item', title: 'Разобрать фото', sector: 'drop', due_on: null, estimate_min: 50, steps: [] },
  ],
  projects: [
    { id: 10, title: 'Сайт', due_on: '2026-12-31', can_add: true, tasks: [
      { id: 11, title: 'Главная', depth: 2, status: 'none', flag: 'important', due_on: '2026-11-25', estimate_min: 120 },
      { id: 12, title: 'Шапка', depth: 3, status: 'none', flag: 'none', due_on: null, estimate_min: null },
    ] },
    { id: 20, title: 'Блог', due_on: null, can_add: false, tasks: [] },
  ],
});

test('строки: проекты по списку, дела по строкам без повторов, совпавшее с прежним делом — то же дело', () => {
  const sv = server();
  const S = W.fresh(sv);
  S.projs = [20, 10];
  S.lines = '  оплатить хостинг \nподарок маме\nПодарок маме\n\n';
  const it = W.items(S, sv);
  assert.deepEqual(it.map((x) => x.key), ['p:10', 'p:20', 'i:6', 'n:подарок маме']);
  assert.equal(it[3].title, 'Подарок маме');
});

test('ответ заполняется с сервера: выбранные задачи, ближайший срок, оценка и шаги дела', () => {
  const sv = server();
  const S = W.fresh(sv);
  S.projs = [10];
  S.lines = 'Оплатить хостинг\nРазобрать фото';
  const [p, d, e] = W.items(S, sv);
  const a = W.answer(S, sv, p);
  assert.deepEqual(a.tasks.map((t) => [t.id, t.on]), [[11, true], [12, false]]);
  assert.equal(a.date, '2026-11-25');
  const b = W.answer(S, sv, d);
  assert.equal(b.date, '2026-11-20');
  assert.equal(b.f, 30);
  assert.equal(b.steps, 'Найти счёт');
  const c = W.answer(S, sv, e);
  assert.equal(c.f, null);
  assert.equal(c.est0, 50);
});

test('последствия: «Ничего» и остальные взаимно исключают друг друга', () => {
  const a = W.emptyAnswer('d');
  W.toggleImpact(a, 'r');
  W.toggleImpact(a, 'c');
  assert.deepEqual(a.im, ['r', 'c']);
  W.toggleImpact(a, '0');
  assert.deepEqual(a.im, ['0']);
  W.toggleImpact(a, 't');
  assert.deepEqual(a.im, ['t']);
});

test('итог: сектор по № 321, зависимость поднимает предшественника, «Свой вариант» без текста не считается', () => {
  const sv = server();
  sv.rows = [];
  const S = W.fresh(sv);
  S.lines = 'Срочное важное\nНе к спеху\nСвой без текста';
  const [x, y, z] = W.items(S, sv);
  Object.assign(W.answer(S, sv, x), { when: 't', im: ['c'] });
  Object.assign(W.answer(S, sv, y), { when: 'n', im: ['0'] });
  Object.assign(W.answer(S, sv, z), { when: 'f', im: ['x'], own: '' });
  let rows = W.result(S, sv, today);
  assert.deepEqual(rows.map((r) => [r.it.title, r.sector]), [['Срочное важное', 'do'], ['Свой без текста', 'drop'], ['Не к спеху', 'drop']]);
  W.answer(S, sv, x).dep = [y.key];
  rows = W.result(S, sv, today);
  assert.deepEqual(rows.map((r) => [r.it.title, r.sector]), [['Не к спеху', 'do'], ['Срочное важное', 'do'], ['Свой без текста', 'drop']]);
  W.answer(S, sv, z).own = 'Штраф';
  assert.equal(W.result(S, sv, today).find((r) => r.it.key === z.key).sector, 'plan');
});

test('тело сохранения: строки по порядку, новые задачи, изменённые оценки, снятые дела', () => {
  const sv = server();
  const S = W.fresh(sv);
  S.prev.find((p) => p.id === 7).on = false;
  S.projs = [10];
  S.lines = 'Оплатить хостинг\nНовое дело';
  const [p, d, n] = W.items(S, sv);
  const a = W.answer(S, sv, p);
  Object.assign(a, { when: '', im: ['b'] });
  a.tasks[1].on = true;
  a.tasks[0].est = 60;
  a.tasks.push({ id: 0, n: 'Подвал', depth: 2, flag: 'none', due: null, est: 30, est0: null, on: true, fresh: true });
  Object.assign(W.answer(S, sv, d), { when: 't', im: ['t'], t: 60, steps: '- Найти счёт\n2. Оплатить' });
  Object.assign(W.answer(S, sv, n), { when: 'n', im: ['0'] });
  const body = W.payload(S, sv, today);
  assert.deepEqual(body.remove, [7]);
  assert.equal(body.rows.length, 3);
  const pr = body.rows.find((r) => r.project_id === 10);
  assert.deepEqual(pr.tasks, [{ id: 11, estimate_min: 60 }, { id: 12 }]);
  assert.deepEqual(pr.new_tasks, [{ title: 'Подвал', estimate_min: 30 }]);
  assert.equal('due_on' in pr, false, 'подсказка срока не перезаписывает срок проекта');
  const it = body.rows.find((r) => r.id === 6);
  assert.deepEqual(it, { id: 6, sector: 'do', due_on: '2026-11-20', estimate_min: 60, steps: ['Найти счёт', 'Оплатить'] });
  const nw = body.rows.find((r) => r.title === 'Новое дело');
  assert.equal(nw.sector, 'drop');
  assert.equal(body.rows.at(-1), nw);
});

test('срок проекта: правка поля и проект без срока', () => {
  const sv = server();
  const S = W.fresh(sv);
  S.projs = [10, 20];
  const [p, q] = W.items(S, sv);
  Object.assign(W.answer(S, sv, p), { date: '2026-12-01', touched: true });
  Object.assign(W.answer(S, sv, q), { date: '2026-12-05' });
  let body = W.payload(S, sv, today);
  assert.equal(body.rows.find((r) => r.project_id === 10).due_on, '2026-12-01');
  assert.equal(body.rows.find((r) => r.project_id === 20).due_on, '2026-12-05');
  Object.assign(W.answer(S, sv, p), { date: '', touched: true });
  body = W.payload(S, sv, today);
  assert.equal(body.rows.find((r) => r.project_id === 10).due_on, null);
});

test('черновик: принимается только разборное, чужие типы отбрасываются', () => {
  assert.equal(W.parseDraft('не json'), null);
  assert.equal(W.parseDraft(JSON.stringify({ step: 'rate' })), null);
  const S = W.parseDraft(JSON.stringify({
    step: 'rate', i: 99, sig: 'x', lines: 'а', projs: [1, 1, -2, 'x'],
    prev: [{ key: 'i:6', id: 6, kind: 'd', title: 'Дело', on: false }, { key: 'x', id: 'bad', kind: 'd', title: 'Нет' }],
    ans: {
      'p:1': { when: 'zz', date: '2026-02-30', im: ['c', 'c', 'q'], touched: true, tasks: [{ id: 3, n: 'Задача', est: 3, on: true }, { id: 0, n: 'Новая', fresh: true, on: true }, { id: 0, n: 'Без id' }] },
      'i:6': { f: 30, t: 7, steps: 'шаг', est0: 50 },
      '<script>': { when: 't' },
    },
  }));
  assert.equal(S.i, 0);
  assert.deepEqual(S.projs, [1]);
  assert.deepEqual(S.prev.map((p) => [p.id, p.on]), [[6, false]]);
  assert.deepEqual(Object.keys(S.ans), ['p:1', 'i:6']);
  const a = S.ans['p:1'];
  assert.equal(a.when, '');
  assert.equal(a.date, '');
  assert.deepEqual(a.im, ['c']);
  assert.deepEqual(a.tasks.map((t) => [t.n, t.est, t.fresh]), [['Задача', null, false], ['Новая', null, true]]);
  assert.deepEqual([S.ans['i:6'].f, S.ans['i:6'].t, S.ans['i:6'].est0], [30, null, 50]);
});

test('сверка задач черновика с сервером: исчезнувшие уходят, отметки и оценки остаются, новые на месте', () => {
  const a = W.emptyAnswer('p');
  a.tasks = [{ id: 11, n: 'Старое', est: 15, on: true }, { id: 99, n: 'Удалена', on: true }, { id: 0, n: 'Новая', on: true, fresh: true }];
  W.syncTasks(a, server().projects[0]);
  assert.deepEqual(a.tasks.map((t) => [t.id, t.n, t.on, t.est]), [[11, 'Главная', true, 15], [12, 'Шапка', false, null], [0, 'Новая', true, undefined]]);
});

test('обязательные ответы: срок и последствия; «Без срока» и точная дата — ответ, пустой «Свой вариант» — нет', () => {
  const sv = server();
  const S = W.fresh(sv);
  S.lines = 'Дело';
  const [it] = W.items(S, sv);
  const a = W.answer(S, sv, it);
  assert.deepEqual(W.missing(a), ['when', 'im']);
  a.when = 'n';
  assert.deepEqual(W.missing(a), ['im']);
  a.im = ['x'];
  assert.deepEqual(W.missing(a), ['im']);
  a.own = 'Штраф';
  assert.deepEqual(W.missing(a), []);
  Object.assign(a, { when: '', date: '2030-01-20', im: ['0'] });
  assert.deepEqual(W.missing(a), []);
});

test('сброс разбора: недоступен на чистом первом шаге и после сохранения, доступен при изменениях и на дальнейших шагах', () => {
  const sv = server();
  const sPrev = W.fresh(sv);
  assert.equal(W.canReset(sPrev), false);
  sPrev.prev[0].on = false;
  assert.equal(W.canReset(sPrev), true);
  sPrev.prev[0].on = true;
  assert.equal(W.canReset(sPrev), false);
  sPrev.step = 'list';
  assert.equal(W.canReset(sPrev), true);

  const svEmpty = { ...server(), rows: [] };
  const sList = W.fresh(svEmpty);
  sList.step = 'list';
  assert.equal(W.canReset(sList), false);
  sList.lines = '  \n  ';
  assert.equal(W.canReset(sList), false);
  sList.lines = 'Позвонить врачу';
  assert.equal(W.canReset(sList), true);
  sList.lines = '';
  sList.projs = [10];
  assert.equal(W.canReset(sList), true);
  sList.projs = [];
  sList.ans['n:дело'] = W.emptyAnswer('d');
  assert.equal(W.canReset(sList), true);
  sList.saved = true;
  assert.equal(W.canReset(sList), false);
  assert.equal(W.canReset(null), false);
});

