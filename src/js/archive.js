import { api } from './api.js';
import { toast, flash } from './toast.js';

export function initArchive() {
  const main = document.querySelector('#main');
  const dialog = document.querySelector('[data-delete-dialog]');
  if (!main || !dialog) return;

  // Если внутри убранного узла лежали другие архивные, проще перечитать страницу.
  const settle = (li, message) => {
    if (main.querySelector(`[data-blocked-by="${li.dataset.id}"]`)) {
      flash(message);
      location.reload();
      return;
    }
    const group = li.closest('[data-archive-group]');
    li.remove();
    const left = group.querySelectorAll('li[data-id]').length;
    group.querySelector('[data-archive-count]').textContent = String(left);
    if (!left) group.remove();
    if (!main.querySelector('li[data-id]')) {
      main.querySelector('[data-archive-meta]').textContent = 'В архиве пусто.';
    }
    toast(message);
  };

  main.addEventListener('click', async (e) => {
    const restore = e.target.closest('[data-restore]');
    const remove = e.target.closest('[data-delete]');
    const li = e.target.closest('li[data-id]');
    if (!li) return;

    if (restore && !restore.disabled) {
      restore.disabled = true;
      try {
        await api(`/nodes/${li.dataset.id}/restore`, { method: 'POST' });
        settle(li, `«${li.dataset.title}» возвращено.`);
      } catch (err) {
        restore.disabled = false;
        toast(err.message, 'error');
      }
    } else if (remove) {
      openDelete(dialog, li, () => settle(li, `«${li.dataset.title}» удалено.`));
    }
  });

  dialog.querySelector('[data-dialog-close]').addEventListener('click', () => dialog.close());
}

function openDelete(dialog, li, done) {
  const form = dialog.querySelector('form');
  const field = dialog.querySelector('[data-confirm-field]');
  const input = form.elements.confirm;
  const msg = dialog.querySelector('[data-form-msg]');
  const submit = form.querySelector('[type="submit"]');
  const isProject = li.dataset.depth === '0';
  const title = li.dataset.title;
  const inside = li.dataset.inside;

  const show = (text) => {
    msg.textContent = text;
    msg.hidden = !text;
  };

  dialog.querySelector('[data-delete-text]').textContent = `«${title}»${inside ? ` и всё внутри (${inside})` : ''} удалятся вместе с заметками, чек-листами и файлами. Вернуть будет нельзя.`;
  field.hidden = !isProject;
  dialog.querySelector('[data-confirm-label]').textContent = `Чтобы подтвердить, введи название проекта: ${title}`;
  input.value = '';
  submit.disabled = false;
  show('');

  form.onsubmit = async (e) => {
    e.preventDefault();
    const confirm = input.value.replace(/\s+/g, ' ').trim();
    if (isProject && confirm !== title) {
      show('Название не совпадает.');
      input.focus();
      return;
    }
    submit.disabled = true;
    try {
      await api(`/nodes/${li.dataset.id}`, { method: 'DELETE', body: isProject ? { confirm } : {} });
      dialog.close();
      done();
    } catch (err) {
      show(err.message);
      submit.disabled = false;
    }
  };

  dialog.showModal();
  (isProject ? input : dialog.querySelector('[data-dialog-close]')).focus();
}
