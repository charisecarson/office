import { api } from './api.js';
import { toast } from './toast.js';
import { inputDialog } from './dialog.js';

// «Добавить подзадачу» из меню «…» строки проекта и карточки канбана: окно с названием, затем POST /nodes.
// Возвращает созданный узел или null, если окно закрыли или запрос не прошёл.
export async function addSubtask(taskId) {
  const title = (await inputDialog({ title: 'Новая подзадача', label: 'Название', ok: 'Добавить', maxLength: 255 }))?.trim();
  if (!title) return null;
  try {
    return await api('/nodes', { method: 'POST', body: { parent_id: taskId, title } });
  } catch (err) {
    toast(err.message, 'error');
    return null;
  }
}
