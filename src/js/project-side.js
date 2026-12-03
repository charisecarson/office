import { initChecklists } from './checklists.js';
import { initProjectInfo } from './project-info.js';

// Правая колонка проекта: единый чек-лист проекта, сбор материалов, оплаты. Кнопка «Свернуть колонку» — side-toggle.js.
// onChecklist вызывается после отметки пункта в разделе задачи; сумму «N из M» в заголовке блок обновляет сам.
export function initProjectSide(projectId, { onChecklist } = {}) {
  initChecklists(projectId, { onChange: (info) => onChecklist?.(info) });
  initProjectInfo(projectId);
}
