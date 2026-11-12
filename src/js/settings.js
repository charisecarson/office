import Sortable from 'sortablejs/modular/sortable.core.esm.js';
import { api } from './api.js';
import { toast } from './toast.js';

export function initSettings() {
  initGroups();
  initLimit();
}

function plural(n, one, few, many) {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return one;
  if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return few;
  return many;
}

function initGroups() {
  const list = document.querySelector('[data-groups]');
  if (!list) return;

  const counter = document.querySelector('[data-groups-count]');
  const template = document.querySelector('[data-group-template]');
  const addForm = document.querySelector('[data-group-add]');
  const updateCounter = () => { counter.textContent = String(list.children.length); };

  const saveOrder = async () => {
    const ids = [...list.children].map((li) => Number(li.dataset.id));
    try {
      await api('/groups/reorder', { method: 'POST', body: { ids } });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  Sortable.create(list, {
    handle: '[data-grip]',
    animation: 180,
    ghostClass: 'is-ghost',
    dragClass: 'is-drag',
    onEnd: (e) => { if (e.oldIndex !== e.newIndex) saveOrder(); },
  });

  list.addEventListener('keydown', (e) => {
    const input = e.target.closest('[data-group-name]');
    if (!input) return;
    const li = input.closest('li');

    if (e.key === 'Enter') {
      e.preventDefault();
      input.blur();
    } else if (e.key === 'Escape') {
      input.value = input.dataset.saved;
      input.blur();
    } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      const sibling = e.key === 'ArrowUp' ? li.previousElementSibling : li.nextElementSibling;
      if (!sibling) return;
      if (e.key === 'ArrowUp') sibling.before(li); else sibling.after(li);
      input.focus();
      saveOrder();
    }
  });

  list.addEventListener('focusout', async (e) => {
    const input = e.target.closest('[data-group-name]');
    if (!input) return;
    const value = input.value.trim();
    if (!value || value === input.dataset.saved) {
      input.value = input.dataset.saved;
      return;
    }
    try {
      const group = await api(`/groups/${input.closest('li').dataset.id}`, { method: 'PATCH', body: { name: value } });
      input.value = group.name;
      input.dataset.saved = group.name;
      toast('Группа переименована.');
    } catch (err) {
      input.value = input.dataset.saved;
      toast(err.message, 'error');
    }
  });

  list.addEventListener('click', async (e) => {
    const button = e.target.closest('[data-group-delete]');
    if (!button || button.disabled) return;
    const li = button.closest('li');
    button.disabled = true;
    try {
      await api(`/groups/${li.dataset.id}`, { method: 'DELETE' });
      li.remove();
      updateCounter();
      toast('Группа удалена.');
    } catch (err) {
      button.disabled = false;
      toast(err.message, 'error');
    }
  });

  addForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = addForm.elements.name;
    const name = input.value.trim();
    if (!name) return;
    input.disabled = true;
    try {
      const group = await api('/groups', { method: 'POST', body: { name } });
      const li = template.content.firstElementChild.cloneNode(true);
      li.dataset.id = String(group.id);
      const field = li.querySelector('[data-group-name]');
      field.value = group.name;
      field.dataset.saved = group.name;
      li.querySelector('[data-group-delete]').setAttribute('aria-label', `Удалить группу «${group.name}»`);
      li.querySelector('[data-group-count]').textContent = group.total
        ? `${group.total} ${plural(group.total, 'проект', 'проекта', 'проектов')}`
        : 'нет проектов';
      list.append(li);
      updateCounter();
      input.value = '';
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      input.disabled = false;
      input.focus();
    }
  });
}

function initLimit() {
  const form = document.querySelector('[data-settings-form]');
  if (!form) return;

  const input = form.elements.max_file_mb;
  const msg = form.querySelector('[data-form-msg]');
  const button = form.querySelector('[type="submit"]');
  const show = (text) => {
    msg.textContent = text;
    msg.hidden = !text;
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const value = Number(input.value);
    const max = Number(input.max);
    if (!Number.isInteger(value) || value < 1) {
      show('Нужно целое число от 1.');
      return;
    }
    if (max && value > max) {
      show(`Хостинг принимает файлы до ${max} МБ.`);
      return;
    }
    button.disabled = true;
    show('');
    try {
      const saved = await api('/settings', { method: 'PATCH', body: { max_file_mb: value } });
      input.value = String(saved.max_file_mb);
      toast('Сохранено.');
    } catch (err) {
      show(err.message);
    } finally {
      button.disabled = false;
    }
  });
}
