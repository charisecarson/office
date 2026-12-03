import { api, config } from './api.js';
import { toast, flash } from './toast.js';
import { editTitle } from './edit.js';
import { customDialog, button } from './dialog.js';
import { el } from './text.js';
import { dayLabel, isDate } from './calendar-text.js';
import { initItemSettings } from './item-settings.js';
import { bindIo } from './io-menu.js';
import { projectIoItems } from './markdown/exchange.js';

// Шапка проекта: название и тип правятся на месте; группа, срок, категория, «не показывать в календаре», блоки правой колонки,
// Markdown и архив — в окне «Настройки проекта» (№ 578, 579). Общая для задач, канбана и информации.
export function initHead(main, projectId, { titlePrefix = '' } = {}) {
  initItemSettings(projectId);
  const io = main.querySelector('[data-io="project"]');
  if (io) bindIo(io, () => projectIoItems(projectId));
  const title = main.querySelector('[data-edit-title]');
  editTitle(title, async (value) => {
    const node = await api(`/nodes/${projectId}`, { method: 'PATCH', body: { title: value } });
    document.title = document.title.replace(/^.*?(\s·\s)/, `${titlePrefix}${node.title}$1`);
    const link = document.querySelector('.nav-link[aria-current] .nav-link__t');
    if (link) link.textContent = node.title;
    return node.title;
  });

  const groupMenu = main.querySelector('[data-group-menu]');
  groupMenu?.addEventListener('click', async (e) => {
    const item = e.target.closest('[data-group-id]');
    if (!item) return;
    groupMenu.open = false;
    if (item.hasAttribute('aria-current')) return;
    try {
      await api(`/nodes/${projectId}`, { method: 'PATCH', body: { group_id: Number(item.dataset.groupId) } });
      groupMenu.querySelectorAll('[data-group-id]').forEach((b) => b.toggleAttribute('aria-current', b === item));
      const name = item.textContent.trim();
      groupMenu.querySelector('[data-group-name]').textContent = name;
      groupMenu.querySelector('summary').setAttribute('aria-label', `Группа: ${name}. Изменить`);
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  const typeMenu = main.querySelector('[data-type-menu]');
  typeMenu?.addEventListener('click', async (e) => {
    const item = e.target.closest('[data-type-id]');
    if (!item) return;
    typeMenu.open = false;
    if (item.hasAttribute('aria-current')) return;
    try {
      const node = await api(`/nodes/${projectId}`, { method: 'PATCH', body: { type_id: Number(item.dataset.typeId) || null } });
      typeMenu.querySelectorAll('[data-type-id]').forEach((b) => b.toggleAttribute('aria-current', b === item));
      const name = node.type_id ? item.textContent.trim() : '';
      typeMenu.querySelector('[data-type-name]').textContent = name || 'Тип не задан';
      const summary = typeMenu.querySelector('summary');
      summary.toggleAttribute('data-type', Boolean(name));
      summary.setAttribute('aria-label', `Тип проекта: ${name || 'не задан'}. Изменить`);
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  initCalendarItems(main, projectId);

  main.querySelector('[data-project-archive]')?.addEventListener('click', async (e) => {
    e.target.closest('details')?.removeAttribute('open');
    try {
      await api(`/nodes/${projectId}/archive`, { method: 'POST' });
      flash(`Проект «${title.textContent}» в архиве. Вернуть можно в разделе «Архив».`);
      location.assign(config.home);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

function message(body) {
  const msg = el('p', 'form-msg');
  msg.setAttribute('role', 'alert');
  msg.hidden = true;
  body.append(msg);
  return (text) => {
    msg.textContent = text;
    msg.hidden = !text;
  };
}

// Поля окна настроек проекта: «Срок», «Категория», «В календаре» (шаг 9.2).
function initCalendarItems(main, projectId) {
  const save = (body) => api(`/nodes/${projectId}`, { method: 'PATCH', body });

  const dueItem = main.querySelector('[data-project-due]');
  dueItem?.addEventListener('click', () => {
    const { dialog, form, body, foot } = customDialog('Срок проекта');
    const field = el('label', 'field');
    const input = el('input', 'input');
    input.type = 'date';
    input.name = 'due_on';
    input.value = dueItem.dataset.projectDue;
    field.append(el('span', 'field__label', 'Срок'), input);
    body.append(field);
    const show = message(body);
    const cancel = button('Отменить');
    const submit = button('Сохранить', 'primary', 'submit');
    const clear = dueItem.dataset.projectDue ? button('Убрать срок') : null;
    if (clear) {
      clear.classList.add('dialog__aside');
      foot.append(clear);
    }
    foot.append(cancel, submit);

    const run = async (value) => {
      [submit, clear].forEach((b) => { if (b) b.disabled = true; });
      show('');
      try {
        const node = await save({ due_on: value });
        const due = node.due_on ?? '';
        dueItem.dataset.projectDue = due;
        dueItem.querySelector('[data-project-due-label]').textContent = due ? dayLabel(due, dueItem.dataset.today) : 'Не задан';
        dialog.close();
        toast(due ? 'Срок проекта сохранён.' : 'Срок проекта убран.');
      } catch (err) {
        show(err.message);
        [submit, clear].forEach((b) => { if (b) b.disabled = false; });
      }
    };
    cancel.addEventListener('click', () => dialog.close());
    clear?.addEventListener('click', () => run(null));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!isDate(input.value)) {
        show('Выбери дату.');
        input.focus();
        return;
      }
      run(input.value);
    });
    dialog.showModal();
    input.focus();
  });

  const catItem = main.querySelector('[data-project-category]');
  catItem?.addEventListener('click', async () => {
    let categories;
    try {
      categories = await api('/categories');
    } catch (err) {
      toast(err.message, 'error');
      return;
    }
    const current = Number(catItem.dataset.projectCategory);
    const { dialog, form, body, foot } = customDialog('Категория проекта');
    body.append(el('p', 'dialog__text', 'Категорию проекта получают все его задачи и подзадачи. Список категорий — в настройках, блок «Календарь».'));
    const group = el('fieldset', 'field');
    group.append(el('legend', 'field__label', 'Категория'));
    const list = el('div', 'dest');
    list.setAttribute('role', 'radiogroup');
    list.setAttribute('aria-label', 'Категория проекта');
    [...categories, { id: 0, name: 'Без категории' }].forEach((c) => {
      const label = el('label', 'dest__item');
      const input = el('input');
      input.type = 'radio';
      input.name = 'category';
      input.value = String(c.id);
      input.checked = c.id === current;
      label.append(input, el('span', '', c.name));
      list.append(label);
    });
    group.append(list);
    body.append(group);
    const show = message(body);
    const cancel = button('Отменить');
    const submit = button('Сохранить', 'primary', 'submit');
    foot.append(cancel, submit);
    cancel.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const picked = form.querySelector('input[name="category"]:checked');
      if (!picked) {
        show('Выбери категорию.');
        return;
      }
      submit.disabled = true;
      show('');
      try {
        const node = await save({ category_id: Number(picked.value) || null });
        const name = categories.find((c) => c.id === node.category_id)?.name;
        catItem.dataset.projectCategory = String(node.category_id ?? 0);
        catItem.querySelector('[data-project-category-label]').textContent = name ?? 'Без категории';
        dialog.close();
        toast(name ? `Категория проекта: ${name}.` : 'Проект без категории.');
      } catch (err) {
        show(err.message);
        submit.disabled = false;
      }
    });
    dialog.showModal();
  });

  const calItem = main.querySelector('[data-project-calendar]');
  calItem?.addEventListener('click', async () => {
    const off = calItem.dataset.projectCalendar === '1';
    try {
      const node = await save({ calendar_off: off });
      calItem.dataset.projectCalendar = node.calendar_off ? '0' : '1';
      calItem.setAttribute('aria-checked', String(!node.calendar_off));
      calItem.querySelector('[data-project-calendar-label]').textContent = node.calendar_off ? 'Не показывать' : 'Показывать';
      toast(node.calendar_off
        ? 'Проект не предлагается в календаре. Уже поставленные блоки и сроки его задач остаются.'
        : 'Проект снова предлагается в календаре.');
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}
