import { initColumnChecklists } from './column.js';
import { initProjectNotes } from './project-notes.js';
import { initChecklists } from './checklists.js';

// Правая колонка проекта на канбане и сводной: чек-лист проекта, заметки проекта, чек-листы задач, кнопка открытия.
// onChecklist вызывается после отметки пункта; сумму «N из M» в заголовке колонка обновляет сама.
export function initProjectSide(main, projectId, { onChecklist } = {}) {
  initProjectNotes(projectId);
  initChecklists(projectId, { project: true });
  initToggle(main);

  const column = document.querySelector('[data-column-checklists]');
  if (!column) return;
  initColumnChecklists(column, {
    onChange: (info) => onChecklist?.(info),
  });
}

// Колонка свёрнута и открывается кнопкой: скрипт ставит data-side на каркас.
function initToggle(main) {
  const shell = document.querySelector('.shell');
  const button = main.querySelector('[data-side-toggle]');
  // На телефоне колонка по умолчанию свёрнута: под доской она занимала бы целый экран.
  if (button && shell.dataset.side === 'open' && matchMedia('(max-width: 720px)').matches) {
    delete shell.dataset.side;
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-expanded', 'false');
  }
  button?.addEventListener('click', () => {
    const open = shell.dataset.side !== 'open';
    if (open) shell.dataset.side = 'open';
    else delete shell.dataset.side;
    button.setAttribute('aria-pressed', String(open));
    button.setAttribute('aria-expanded', String(open));
  });
}
