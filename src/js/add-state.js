// Окно «Добавить дело» в календаре: чистые функции без DOM (тесты — tests/add.test.mjs).
import { dateText, isDate, weekdayOf } from './calendar-text.js';

const WEEKDAYS_OF = ['понедельника', 'вторника', 'среды', 'четверга', 'пятницы', 'субботы', 'воскресенья'];

// «для пятницы, 20 ноября»
export const forDayText = (date, today) => `для ${WEEKDAYS_OF[weekdayOf(date)]}, ${dateText(date, today)}`;

// День по умолчанию при щелчке по строке «Срок»: сам срок; срок в прошлом (или без даты) — сегодня.
export const dueDay = (dueOn, today) => (isDate(dueOn) && dueOn >= today ? dueOn : today);

// Задачи направления для шага 3: сама задача и подзадачи по порядку списка, без готовых. depth — отступ в списке (0, 1, …).
export function directionTasks(direction) {
  const out = [];
  const walk = (nodes, level) => nodes.forEach((n) => {
    if (n.status !== 'done') out.push({ id: n.id, title: n.title, depth: level });
    walk(n.children ?? [], level + 1);
  });
  walk(direction?.children ?? [], 0);
  return out;
}

// Где в дереве проекта лежит задача: { direction, task } или null (задачи нет или она готова).
export function locateTask(tree, taskId) {
  for (const direction of tree?.directions ?? []) {
    const task = directionTasks(direction).find((t) => t.id === Number(taskId));
    if (task) return { direction, task };
  }
  return null;
}

// Шаг списка проекта: 'project' (выбор проекта), 'direction' или 'task'. У проекта с единственным направлением выбор
// направления пропускается.
export function stepAfterProject(tree) {
  const dirs = tree?.directions ?? [];
  return dirs.length === 1 ? { step: 'task', direction: dirs[0] } : { step: 'direction', direction: null };
}

// «Добавить» доступна: у вкладки «Задача проекта» выбрана задача, у «Своё дело» есть текст.
export const canAdd = ({ tab, taskId, text }) => (tab === 'task' ? Boolean(taskId) : String(text ?? '').trim() !== '');
