import { api } from './api.js';
import { toast } from './toast.js';

// Правая колонка главной и проекта: отметки пунктов чек-листов задач.
export function initColumnChecklists(root, { onChange } = {}) {
  root.addEventListener('change', async (e) => {
    const check = e.target.closest('.check');
    const li = check?.closest('li[data-item]');
    const task = check?.closest('li[data-task]');
    if (!li || !task) return;
    paint(task);
    onChange?.();
    try {
      await api(`/checklist-items/${li.dataset.item}`, { method: 'PATCH', body: { done: check.checked } });
    } catch (err) {
      check.checked = !check.checked;
      paint(task);
      onChange?.();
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
}

export function totalProgress(root) {
  const checks = [...root.querySelectorAll('li[data-task] li[data-item] .check')];
  return { done: checks.filter((c) => c.checked).length, total: checks.length };
}
