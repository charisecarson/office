import { api, BLOCKS_EVENT } from './api.js';
import { toast } from './toast.js';
import { whenDialog } from './when.js';
import { blockLabel, leftMinutes } from './calendar-text.js';

// «Запланировать» у строки задачи (экран «Все проекты» и вкладка «Задачи» проекта): остаток оценки подставляется
// длительностью, как на экране задачи; блок ложится в календарь.
export async function planTask({ id, title, project, source, button }) {
  button.disabled = true;
  let info;
  try {
    info = await api(`/nodes/${id}/blocks`);
  } catch (err) {
    toast(err.message, 'error');
    return;
  } finally {
    button.disabled = false;
  }
  const result = await whenDialog({
    title,
    plan: { project },
    target: { node_id: id },
    today: info.today,
    suggest: leftMinutes(info.estimate_min, info.planned_min),
  });
  if (!result?.block) return;
  toast(`Запланировано: ${blockLabel(result.block, info.today)}.`);
  document.dispatchEvent(new CustomEvent(BLOCKS_EVENT, { detail: { source } }));
  button.focus({ preventScroll: true });
}
