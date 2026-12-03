import test from 'node:test';
import assert from 'node:assert/strict';
import { waitingText, pathLabel, candidates, parseLinks } from '../src/js/task-links-state.js';

test('«Ждёт N»: склонение и пустая строка, когда ждать нечего', () => {
  assert.equal(waitingText(0), '');
  assert.equal(waitingText(1), 'Ждёт 1 задачу');
  assert.equal(waitingText(2), 'Ждёт 2 задачи');
  assert.equal(waitingText(5), 'Ждёт 5 задач');
  assert.equal(waitingText(21), 'Ждёт 21 задачу');
});

test('путь найденной задачи: звенья через стрелку', () => {
  assert.equal(pathLabel([{ title: 'Сайт' }, { title: 'Дизайн' }]), 'Сайт › Дизайн');
  assert.equal(pathLabel([]), '');
  assert.equal(pathLabel(undefined), '');
});

test('кандидаты: только задачи и подзадачи, без текущей и архивных; связанные помечены', () => {
  const nodes = [
    { id: 1, kind: 'project', title: 'Проект', path: [] },
    { id: 2, kind: 'direction', title: 'Направление', path: [] },
    { id: 3, kind: 'task', title: 'Своя', path: [] },
    { id: 4, kind: 'task', title: 'Другая', path: [{ title: 'Сайт' }] },
    { id: 5, kind: 'subtask', title: 'Подзадача', path: [{ title: 'Сайт' }, { title: 'Дизайн' }] },
    { id: 6, kind: 'task', title: 'Из архива', archived: true, path: [] },
  ];
  const out = candidates(nodes, 3, new Set([5]));
  assert.deepEqual(out.map((c) => c.id), [4, 5]);
  assert.equal(out[0].linked, false);
  assert.equal(out[1].linked, true);
  assert.equal(out[1].path, 'Сайт › Дизайн');
  assert.deepEqual(candidates(undefined, 3, new Set()), []);
});

test('состояние блока из страницы: битое заменяется пустым', () => {
  assert.deepEqual(parseLinks('{"before":[{"id":1}],"after":[],"waiting":1}').before, [{ id: 1 }]);
  ['', 'не json', 'null', '[]', '{"before":5}'].forEach((v) => assert.deepEqual(parseLinks(v), { before: [], after: [], waiting: 0 }, v));
});

test('дерево проекта: направления, глубина как отступ, текущая пропущена, связанные помечены, пустые направления скрыты', async () => {
  const { treeGroups } = await import('../src/js/task-links-state.js');
  const tree = {
    directions: [
      { id: 1, title: 'Дизайн', children: [
        { id: 2, title: 'Макет', status: 'done', children: [{ id: 3, title: 'Шапка', children: [] }] },
        { id: 4, title: 'Своя', children: [{ id: 5, title: 'Подзадача своей', children: [] }] },
      ] },
      { id: 6, title: 'Пустое', children: [] },
      { id: 7, title: 'Только своя', children: [{ id: 4, title: 'Своя', children: [] }] },
    ],
  };
  const groups = treeGroups(tree, 4, new Set([3]));
  assert.deepEqual(groups.map((g) => g.title), ['Дизайн']);
  assert.deepEqual(groups[0].items.map((i) => [i.id, i.depth, i.linked]), [[2, 0, false], [3, 1, true], [5, 1, false]]);
  assert.equal(groups[0].items[0].status, 'done');
  assert.equal(groups[0].items[1].status, 'none');
  assert.deepEqual(treeGroups(undefined, 1, new Set()), []);
});

test('дерево проекта: неявное «Общее» помечено, у обычного направления пометки нет', async () => {
  const { treeGroups } = await import('../src/js/task-links-state.js');
  const one = treeGroups({ directions: [{ id: 1, title: 'Общее', implicit: true, children: [{ id: 2, title: 'Задача', children: [] }] }] }, 9, new Set());
  assert.deepEqual(one.map((g) => [g.title, g.implicit, g.items.length]), [['Общее', true, 1]]);
  const two = treeGroups({ directions: [{ id: 1, title: 'Дизайн', children: [{ id: 2, title: 'Задача', children: [] }] }] }, 9, new Set());
  assert.equal(two[0].implicit, false);
});
