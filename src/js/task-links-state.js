// Зависимости задачи: подписи и отбор найденного без обращения к странице (шаг 9.6).
import { plural } from './text.js';

export const DIRECTIONS = {
  before: 'Сначала нужна другая задача',
  after: 'Другая задача идёт после этой',
};

// «Ждёт 2 задачи»: сколько неготовых задач стоит перед текущей; пусто — ждать нечего.
export function waitingText(n) {
  return n > 0 ? `Ждёт ${n} ${plural(n, 'задачу', 'задачи', 'задач')}` : '';
}

// Путь найденной задачи без неё самой: «Проект › Направление».
export function pathLabel(path) {
  return (path ?? []).map((c) => c.title).join(' › ');
}

// Из результатов поиска остаются задачи и подзадачи, кроме самой текущей; уже связанные помечаются.
export function candidates(nodes, selfId, linkedIds) {
  return (nodes ?? [])
    .filter((n) => (n.kind === 'task' || n.kind === 'subtask') && n.id !== selfId && !n.archived)
    .map((n) => ({ id: n.id, title: n.title, path: pathLabel(n.path), linked: linkedIds.has(n.id) }));
}

export function parseLinks(raw) {
  try {
    const v = JSON.parse(raw || '');
    return v && Array.isArray(v.before) && Array.isArray(v.after) ? v : { before: [], after: [], waiting: 0 };
  } catch {
    return { before: [], after: [], waiting: 0 };
  }
}

// Дерево проекта для выбора: направления с задачами и подзадачами по порядку, глубина — отступ. Текущая задача пропускается;
// связанные помечены. Направление без подходящих задач не показывается; у неявного «Общее» (№ 719) implicit — без заголовка.
export function treeGroups(tree, selfId, linkedIds) {
  const walk = (nodes, depth, out) => {
    (nodes ?? []).forEach((n) => {
      if (n.id !== selfId) {
        out.push({ id: n.id, title: n.title, status: n.status ?? 'none', depth, linked: linkedIds.has(n.id) });
      }
      walk(n.children, depth + 1, out);
    });
    return out;
  };
  return (tree?.directions ?? [])
    .map((d) => ({ id: d.id, title: d.title, implicit: Boolean(d.implicit), items: walk(d.children, 0, []) }))
    .filter((g) => g.items.length > 0);
}
