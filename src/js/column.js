import { api } from './api.js';
import { toast } from './toast.js';
import { bindItemSort } from './item-sort.js';

// Правая колонка главной и проекта: отметки пунктов чек-листов задач и порядок пунктов внутри чек-листа.
export function initColumnChecklists(root, { onChange } = {}) {
  rememberOpen(root);
  root.querySelectorAll('ul[data-col-items]').forEach(bindItemSort);
  root.addEventListener('change', async (e) => {
    const check = e.target.closest('.check');
    const li = check?.closest('li[data-item]');
    const task = check?.closest('li[data-task]');
    if (!li || !task) return;
    const info = paint(task);
    onChange?.(info);
    try {
      await api(`/checklist-items/${li.dataset.item}`, { method: 'PATCH', body: { done: check.checked } });
    } catch (err) {
      check.checked = !check.checked;
      onChange?.(paint(task));
      toast(err.message, 'error');
    }
  });
}

function paint(task) {
  const checks = [...task.querySelectorAll('li[data-item] .check')];
  const done = checks.filter((c) => c.checked).length;
  const sub = task.querySelector('[data-task-sub]');
  sub.title = `Чек-лист: ${done} из ${checks.length}`;
  sub.querySelector('[data-task-sub-text]').textContent = `${done}/${checks.length}`;
  sub.querySelector('.progress__bar').style.width = `${checks.length ? ((done / checks.length) * 100).toFixed(2) : 0}%`;
  return { id: Number(task.dataset.task), done, total: checks.length };
}

export function totalProgress(root) {
  const checks = [...root.querySelectorAll('li[data-task] li[data-item] .check')];
  return { done: checks.filter((c) => c.checked).length, total: checks.length };
}

// Какие чек-листы раскрыты, помнит браузер: отдельный набор на проект и на главную.
function rememberOpen(root) {
  const scope = document.querySelector('main[data-project]')?.dataset.project ?? 'home';
  const key = `office-cl-open-${scope}`;
  let open = new Set();
  try {
    open = new Set(JSON.parse(localStorage.getItem(key) || '[]'));
  } catch {
    open = new Set();
  }
  root.querySelectorAll('li[data-task] > details').forEach((d) => {
    d.open = open.has(d.parentElement.dataset.task);
  });
  root.addEventListener('toggle', (e) => {
    const li = e.target.closest?.('li[data-task]');
    if (!li || e.target.parentElement !== li) return;
    if (e.target.open) open.add(li.dataset.task); else open.delete(li.dataset.task);
    try {
      localStorage.setItem(key, JSON.stringify([...open]));
    } catch {
      /* память браузера недоступна: состояние не сохраняется */
    }
  }, true);
}
