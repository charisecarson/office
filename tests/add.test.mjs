import test from 'node:test';
import assert from 'node:assert/strict';
import { forDayText, dueDay, directionTasks, locateTask, stepAfterProject, canAdd } from '../src/js/add-state.js';

test('подпись дня окна', () => {
  assert.equal(forDayText('2026-11-20', '2026-11-20'), 'для пятницы, 20 ноября');
  assert.equal(forDayText('2026-11-23', '2026-11-20'), 'для понедельника, 23 ноября');
  assert.equal(forDayText('2027-01-03', '2026-11-20'), 'для воскресенья, 3 января 2027');
});

test('день по сроку: прошлое и пустое — сегодня', () => {
  assert.equal(dueDay('2026-11-25', '2026-11-20'), '2026-11-25');
  assert.equal(dueDay('2026-11-20', '2026-11-20'), '2026-11-20');
  assert.equal(dueDay('2026-11-01', '2026-11-20'), '2026-11-20');
  assert.equal(dueDay(null, '2026-11-20'), '2026-11-20');
});

const tree = {
  directions: [
    { id: 1, title: 'Дизайн', children: [
      { id: 10, title: 'Макет', status: 'in_progress', children: [{ id: 11, title: 'Шапка', status: 'none', children: [] }, { id: 12, title: 'Подвал', status: 'done', children: [] }] },
      { id: 13, title: 'Готовое', status: 'done', children: [{ id: 14, title: 'Внутри готового', status: 'none', children: [] }] },
    ] },
    { id: 2, title: 'Тексты', children: [] },
  ],
};

test('задачи направления: без готовых, подзадачи с отступом', () => {
  assert.deepEqual(directionTasks(tree.directions[0]), [
    { id: 10, title: 'Макет', depth: 0 },
    { id: 11, title: 'Шапка', depth: 1 },
    { id: 14, title: 'Внутри готового', depth: 1 },
  ]);
  assert.deepEqual(directionTasks(tree.directions[1]), []);
  assert.deepEqual(directionTasks(null), []);
});

test('поиск задачи в дереве', () => {
  assert.equal(locateTask(tree, 11).direction.id, 1);
  assert.equal(locateTask(tree, '10').task.title, 'Макет');
  assert.equal(locateTask(tree, 12), null);
  assert.equal(locateTask(null, 1), null);
});

test('шаг после выбора проекта', () => {
  assert.equal(stepAfterProject(tree).step, 'direction');
  assert.deepEqual(stepAfterProject({ directions: [tree.directions[1]] }), { step: 'task', direction: tree.directions[1] });
  assert.equal(stepAfterProject({ directions: [] }).step, 'direction');
});

test('когда доступна «Добавить»', () => {
  assert.equal(canAdd({ tab: 'task', taskId: null, text: 'x' }), false);
  assert.equal(canAdd({ tab: 'task', taskId: 5, text: '' }), true);
  assert.equal(canAdd({ tab: 'own', taskId: 5, text: '  ' }), false);
  assert.equal(canAdd({ tab: 'own', taskId: null, text: 'Дело' }), true);
});
