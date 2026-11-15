import { api } from './api.js';
import { toast, flash } from './toast.js';
import { count } from './text.js';

const PURGE_WORD = 'удалить';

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
      main.querySelector('[data-purge]').hidden = true;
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
  main.querySelector('[data-purge]').addEventListener('click', () => openPurge(dialog, main));
}

// Что уйдёт при очистке: корни (без архивного предка) и всё внутри них.
function purgeSummary(main) {
  const sum = { projects: 0, dirs: 0, tasks: 0 };
  main.querySelectorAll('li[data-id]:not([data-blocked-by])').forEach((li) => {
    const depth = Number(li.dataset.depth);
    if (depth === 0) sum.projects += 1; else if (depth === 1) sum.dirs += 1; else sum.tasks += 1;
    sum.dirs += Number(li.dataset.insideDirs || 0);
    sum.tasks += Number(li.dataset.insideTasks || 0);
  });
  const parts = [];
  if (sum.projects) parts.push(count(sum.projects, 'проект', 'проекта', 'проектов'));
  if (sum.dirs) parts.push(count(sum.dirs, 'направление', 'направления', 'направлений'));
  if (sum.tasks) parts.push(count(sum.tasks, 'задача', 'задачи', 'задач'));
  return parts.join(', ');
}

function openPurge(dialog, main) {
  const form = dialog.querySelector('form');
  const field = dialog.querySelector('[data-confirm-field]');
  const input = form.elements.confirm;
  const msg = dialog.querySelector('[data-form-msg]');
  const submit = form.querySelector('[type="submit"]');
  const title = dialog.querySelector('#del-title');
  const was = title.textContent;
  const show = (text) => {
    msg.textContent = text;
    msg.hidden = !text;
  };

  title.textContent = 'Очистить архив?';
  dialog.querySelector('[data-delete-text]').textContent = `Навсегда удалится весь архив: ${purgeSummary(main)}. Вместе с постами, чек-листами, файлами и комментариями. Вернуть будет нельзя.`;
  field.hidden = false;
  dialog.querySelector('[data-confirm-label]').textContent = `Чтобы подтвердить, введи слово: ${PURGE_WORD}`;
  input.value = '';
  submit.disabled = false;
  submit.textContent = 'Очистить архив';
  show('');
  dialog.addEventListener('close', () => {
    title.textContent = was;
    submit.textContent = 'Удалить навсегда';
  }, { once: true });

  form.onsubmit = async (e) => {
    e.preventDefault();
    const confirm = input.value.replace(/\s+/g, ' ').trim();
    if (confirm.toLowerCase() !== PURGE_WORD) {
      show(`Введи слово «${PURGE_WORD}».`);
      input.focus();
      return;
    }
    submit.disabled = true;
    input.disabled = true;
    let removed = 0;
    try {
      for (;;) {
        const part = await api('/archive/purge', { method: 'POST', body: { confirm } });
        removed += part.nodes;
        if (!part.remaining) break;
        show(`Удаляю… Осталось: ${part.remaining}.`);
      }
      dialog.close();
      flash(removed ? `Архив очищен: удалено ${count(removed, 'элемент', 'элемента', 'элементов')}.` : 'Архив уже пуст.');
      location.reload();
    } catch (err) {
      show(`${err.message} Обнови страницу: часть архива могла уже удалиться.`);
      submit.disabled = false;
      input.disabled = false;
    }
  };

  dialog.showModal();
  input.focus();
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

  dialog.querySelector('[data-delete-text]').textContent = `«${title}»${inside ? ` и всё внутри (${inside})` : ''} удалятся вместе с постами, чек-листами и файлами. Вернуть будет нельзя.`;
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
