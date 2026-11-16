import { api } from './api.js';
import { toast, flash } from './toast.js';
import { editTitle } from './edit.js';
import { initStatusMenu } from './status-menu.js';
import { initTree } from './tree.js';
import { STATUSES, FLAGS, count, flagIcon } from './text.js';
import { initNotes } from './notes.js';
import { initChecklists } from './checklists.js';
import { initFiles } from './files.js';
import { initExchange } from './markdown/exchange.js';
import { confirmDialog } from './dialog.js';
import { initTaskPlan } from './task-plan.js';

export function initTask() {
  const main = document.querySelector('[data-task]');
  if (!main) return;
  const id = Number(main.dataset.task);
  const title = main.querySelector('[data-edit-title]');

  initStatusMenu();
  const side = document.querySelector('.side');
  if (side) initTree(side, { onChange: () => countSubs(side) });

  editTitle(title, async (value) => {
    const node = await api(`/nodes/${id}`, { method: 'PATCH', body: { title: value } });
    document.title = document.title.replace(/^.*?(\s·\s)/, `${node.title}$1`);
    return node.title;
  });

  initChips(main, id);
  initTaskPlan(main, id, title);
  initMove(main, id, title);
  initNotes(id);
  initChecklists(id);
  initFiles(id);
  initExchange();
  initViews();

  // Доска промтов: признак задачи. Промты при снятии признака остаются в базе и возвращаются вместе с доской.
  main.querySelector('[data-board-add]')?.addEventListener('click', async (e) => {
    e.target.closest('details').open = false;
    try {
      const node = await api(`/nodes/${id}`, { method: 'PATCH', body: { has_board: true } });
      location.assign(`${node.url}prompts/`);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  main.querySelector('[data-board-remove]')?.addEventListener('click', async (e) => {
    e.target.closest('details').open = false;
    const ok = await confirmDialog({
      title: 'Убрать доску промтов?',
      text: 'Вкладка скроется. Промты не удаляются: они вернутся, если добавить доску снова.',
      ok: 'Убрать',
    });
    if (!ok) return;
    try {
      await api(`/nodes/${id}`, { method: 'PATCH', body: { has_board: false } });
      flash('Доска промтов убрана.');
      location.reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  // Скрытие от клиентов: флаг у самой задачи, подзадачи скрываются вместе с ней. Страница перечитывается: значки и подписи на ней серверные.
  main.querySelector('[data-task-hide]')?.addEventListener('click', async (e) => {
    const hide = e.currentTarget.dataset.taskHide === '1';
    e.currentTarget.closest('details').open = false;
    try {
      await api(`/nodes/${id}`, { method: 'PATCH', body: { client_hidden: hide } });
      flash(hide ? 'Задача скрыта от клиентов вместе с подзадачами.' : 'Задача снова видна клиентам.');
      location.reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  main.querySelector('[data-task-archive]')?.addEventListener('click', async (e) => {
    e.target.closest('details').open = false;
    try {
      await api(`/nodes/${id}/archive`, { method: 'POST' });
      flash(`«${title.textContent}» в архиве. Вернуть можно в разделе «Архив».`);
      location.assign(main.dataset.back);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

function countSubs(side) {
  const items = [...side.querySelectorAll('[data-list] > li')];
  const done = items.filter((li) => li.dataset.status === 'done').length;
  side.querySelector('[data-subs-meta]').textContent = done ? count(done, 'готова', 'готовы', 'готовы') : '';
}

function initChips(main, id) {
  main.querySelectorAll('[data-chip-menu]').forEach((menu) => {
    const kind = menu.dataset.chipMenu;
    menu.addEventListener('click', async (e) => {
      const item = e.target.closest(kind === 'status' ? '[data-set-status]' : '[data-set-flag]');
      if (!item) return;
      menu.open = false;
      if (item.hasAttribute('aria-current')) return;
      const value = kind === 'status' ? item.dataset.setStatus : item.dataset.setFlag;
      try {
        await api(`/nodes/${id}`, { method: 'PATCH', body: { [kind]: value } });
        menu.querySelectorAll('.menu__item').forEach((b) => b.toggleAttribute('aria-current', b === item));
        const summary = menu.querySelector('summary');
        const label = kind === 'status' ? STATUSES[value] : FLAGS[value];
        summary.querySelector('[data-chip-label]').textContent = label;
        summary.setAttribute('aria-label', `${kind === 'status' ? 'Статус' : 'Метка'}: ${label}. Изменить`);
        if (kind === 'status') summary.querySelector('.st-dot').dataset.status = value;
        else summary.querySelector('.flag').replaceWith(flagIcon(value));
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });
}

// Перенос: проект, затем направление или задача в нём. Сама задача и её поддерево в список не входят.
function initMove(main, id, title) {
  const dialog = document.querySelector('[data-move-dialog]');
  const button = main.querySelector('[data-task-move]');
  if (!dialog || !button) return;

  const form = dialog.querySelector('form');
  const select = dialog.querySelector('[data-move-project]');
  const list = dialog.querySelector('[data-move-list]');
  const msg = dialog.querySelector('[data-form-msg]');
  const submit = form.querySelector('[type="submit"]');
  let currentParent = null;

  const show = (text) => {
    msg.textContent = text;
    msg.hidden = !text;
  };

  const option = (node, depth, isDir) => {
    const label = document.createElement('label');
    label.className = isDir ? 'dest__item dest__item--dir' : 'dest__item';
    label.style.paddingLeft = `${10 + Math.max(0, depth - 1) * 18}px`;
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'parent';
    input.value = String(node.id);
    const text = document.createElement('span');
    text.textContent = node.id === currentParent ? `${node.title} — сейчас здесь` : node.title;
    if (node.id === currentParent) input.disabled = true;
    label.append(input, text);
    return label;
  };

  const load = async () => {
    list.replaceChildren();
    show('');
    submit.disabled = true;
    try {
      const data = await api(`/projects/${select.value}/tree`);
      const items = [];
      const walk = (nodes) => nodes.forEach((n) => {
        if (n.id === id) return;
        items.push(option(n, n.depth, false));
        walk(n.children);
      });
      data.directions.forEach((d) => {
        items.push(option(d, 1, true));
        walk(d.children);
      });
      if (!items.length) {
        const empty = document.createElement('p');
        empty.className = 'dest__empty';
        empty.textContent = 'В проекте нет групп.';
        items.push(empty);
      }
      list.replaceChildren(...items);
      submit.disabled = false;
    } catch (err) {
      show(err.message);
    }
  };

  button.addEventListener('click', async (e) => {
    e.target.closest('details').open = false;
    currentParent = Number(main.dataset.parent);
    dialog.showModal();
    await load();
  });

  select.addEventListener('change', load);
  dialog.querySelector('[data-dialog-close]').addEventListener('click', () => dialog.close());

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const picked = form.querySelector('input[name="parent"]:checked');
    if (!picked) {
      show('Выбери, куда перенести.');
      return;
    }
    submit.disabled = true;
    try {
      await api(`/nodes/${id}/move`, { method: 'POST', body: { parent_id: Number(picked.value) } });
      flash(`«${title.textContent}» перенесена.`);
      location.reload();
    } catch (err) {
      show(err.message);
      submit.disabled = false;
    }
  });
}

// Телефон: одна колонка и переключатель блоков; на компьютере переключатель скрыт, data-view не влияет.
function initViews() {
  const shell = document.querySelector('.shell');
  const switcher = document.querySelector('[data-view-switch]');
  if (!shell || !switcher) return;
  const KEY = 'office-task-view';
  const valid = ['notes', 'checklist', 'subtasks', 'files', 'talk'];
  let view = 'notes';
  try {
    const saved = sessionStorage.getItem(KEY);
    if (valid.includes(saved)) view = saved;
  } catch {
    // Хранилище недоступно: открываем заметки.
  }
  const apply = (value) => {
    shell.dataset.view = value;
    switcher.querySelectorAll('input').forEach((i) => {
      i.checked = i.value === value;
    });
  };
  apply(view);
  switcher.addEventListener('change', (e) => {
    apply(e.target.value);
    try {
      sessionStorage.setItem(KEY, e.target.value);
    } catch {
      // Не страшно: при перезагрузке откроются заметки.
    }
  });
}
