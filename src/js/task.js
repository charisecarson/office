import { api, BLOCKS_EVENT } from './api.js';
import { toast, flash } from './toast.js';
import { editTitle } from './edit.js';
import { initStatusMenu } from './status-menu.js';
import { initTree } from './tree.js';
import { STATUSES, FLAGS } from './text.js';
import { initNotes } from './notes.js';
import { initProjectNotes } from './project-notes.js';
import { initChecklists } from './checklists.js';
import { taskIoItems } from './markdown/exchange.js';
import { bindIo } from './io-menu.js';
import { confirmDialog } from './dialog.js';
import { initTaskPlan } from './task-plan.js';
import { initTaskFact } from './task-fact.js';
import { initTaskLinks } from './task-links.js';
import { initTaskView } from './task-view.js';
import { openMenu } from './action-menu.js';
import { whenDialog } from './when.js';
import { blockLabel } from './calendar-text.js';
import { initItemSettings } from './item-settings.js';

export function initTask() {
  const main = document.querySelector('[data-task]');
  if (!main) return;
  const id = Number(main.dataset.task);
  const title = main.querySelector('[data-edit-title]');

  initStatusMenu();
  initTaskView();
  initItemSettings(Number(main.dataset.project));
  const side = document.querySelector('.rcol');
  const tree = side ? initTree(side, { onChange: () => countSubs(side) }) : null;
  if (tree) initSubMenu(side, tree);

  const links = initTaskLinks(id);
  editTitle(title, async (value) => {
    const node = await api(`/nodes/${id}`, { method: 'PATCH', body: { title: value } });
    links?.setCurrent({ title: node.title });
    document.dispatchEvent(new CustomEvent('office:task-changed', { detail: { id, title: node.title } }));
    document.title = document.title.replace(/^.*?(\s·\s)/, `${node.title}$1`);
    return node.title;
  });

  initChips(main, id, links);
  const fact = initTaskFact(id);
  initTaskPlan(main, id, title, (minutes) => fact?.setEstimate(minutes));
  initMove(main, id, title);
  initNotes(id);
  initProjectNotes(Number(main.dataset.project));
  initChecklists(Number(main.dataset.project));
  countChecklist(id);
  main.querySelectorAll('[data-io="task"]').forEach((b) => bindIo(b, () => taskIoItems(id)));
  initFocusLength(main);

  // Скрытие от клиентов: флаг у самой задачи, подзадачи скрываются вместе с ней. Страница перечитывается: значки и подписи на ней серверные.
  main.querySelector('[data-task-hide]')?.addEventListener('click', async (e) => {
    const hide = e.currentTarget.dataset.taskHide === '1';
    try {
      await api(`/nodes/${id}`, { method: 'PATCH', body: { client_hidden: hide } });
      flash(hide ? 'Задача скрыта от клиентов вместе с подзадачами.' : 'Задача снова видна клиентам.');
      location.reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  const archiveButtons = [...main.querySelectorAll('[data-task-archive]')];
  archiveButtons.forEach((btn) => btn.addEventListener('click', async (e) => {
    const menu = e.target.closest('details');
    if (menu) menu.open = false;
    archiveButtons.forEach((b) => { b.disabled = true; });
    try {
      await api(`/nodes/${id}/archive`, { method: 'POST' });
      flash(`«${title.textContent}» в архиве. Вернуть можно в разделе «Архив».`);
      location.assign(main.dataset.back);
    } catch (err) {
      archiveButtons.forEach((b) => { b.disabled = false; });
      toast(err.message, 'error');
    }
  }));
}

function countSubs(side) {
  const items = [...side.querySelectorAll('[data-subtasks] [data-list] > li')];
  const done = items.filter((li) => li.dataset.status === 'done').length;
  side.querySelector('[data-subs-meta]').textContent = items.length ? `${done} из ${items.length}` : '';
  const tab = document.querySelector('[data-tab-count="subs"]');
  if (tab) {
    tab.textContent = `${done}/${items.length}`;
    tab.hidden = !items.length;
  }
}

// Счётчик вкладки «Чек-лист» (до 1100 px): пункты раздела этой задачи.
function countChecklist(id) {
  const root = document.querySelector('[data-checklists]');
  const tab = document.querySelector('[data-tab-count="check"]');
  if (!root || !tab) return;
  const paint = () => {
    const checks = [...root.querySelectorAll(`[data-checklist][data-task="${id}"] [data-items] .check`)];
    tab.textContent = `${checks.filter((c) => c.checked).length}/${checks.length}`;
    tab.hidden = !checks.length;
  };
  root.addEventListener('change', paint);
  new MutationObserver(paint).observe(root, { childList: true, subtree: true });
  paint();
}

// «Фокус» запускает сессию выбранной длины; длину выбирает соседняя кнопка, браузер её помнит.
function initFocusLength(main) {
  const go = main.querySelector('[data-focus-go]');
  const dur = main.querySelector('[data-focus-dur]');
  if (!go || !dur) return;
  const KEY = 'office-focus-min';
  const set = (m, save = true) => {
    go.dataset.focusStart = String(m);
    dur.querySelector('[data-focus-min]').textContent = `${m} мин`;
    dur.title = `Длительность: ${m} минут`;
    dur.setAttribute('aria-label', `Длительность фокуса: ${m} минут`);
    if (!save) return;
    try {
      localStorage.setItem(KEY, String(m));
    } catch {
      // Память браузера недоступна: длина вернётся к 25 минутам.
    }
  };
  let saved = 25;
  try {
    saved = Number(localStorage.getItem(KEY)) || 25;
  } catch {
    saved = 25;
  }
  set(saved >= 5 && saved <= 45 && saved % 5 === 0 ? saved : 25, false);
  dur.addEventListener('click', () => {
    const cur = Number(go.dataset.focusStart);
    openMenu(dur, Array.from({ length: 9 }, (_, i) => (i + 1) * 5).map((m) => ({ label: `${m} минут`, current: m === cur, run: () => set(m) })), { label: 'Длительность фокуса' });
  });
}

// Меню «…» подзадачи: закрепить, запланировать (окно «Когда»), выше и ниже, в архив с подтверждением.
function initSubMenu(side, tree) {
  const today = () => {
    try {
      return JSON.parse(document.querySelector('[data-cal-line]')?.dataset.plan || '{}').today;
    } catch {
      return undefined;
    }
  };
  side.addEventListener('click', (e) => {
    const button = e.target.closest('[data-subtasks] [data-row-menu]');
    if (!button) return;
    e.preventDefault();
    const li = button.closest('li[data-id]');
    const id = Number(li.dataset.id);
    const name = li.querySelector('[data-title]').textContent.trim();
    const pinned = tree.isPinned(li);
    openMenu(button, [
      { icon: 'pin', label: pinned ? 'Открепить' : 'Закрепить', run: () => tree.setNode(li, { pinned: !pinned }) },
      { icon: 'calendar', label: 'Запланировать', run: async () => {
        const day = today();
        const result = await whenDialog({ title: name, target: { node_id: id }, today: day });
        if (!result) return;
        if (result.block) toast(`Запланировано: ${blockLabel(result.block, day)}.`);
        document.dispatchEvent(new CustomEvent(BLOCKS_EVENT, { detail: { source: 'subtask' } }));
      } },
      { icon: 'chev-up', label: 'Выше', hint: 'Alt + ↑', run: () => tree.shift(li, true) },
      { icon: 'chev-down', label: 'Ниже', hint: 'Alt + ↓', run: () => tree.shift(li, false) },
      '-',
      { icon: 'archive', label: 'В архив', danger: true, run: async () => {
        const ok = await confirmDialog({ title: 'Отправить в архив?', text: `«${name}» скроется из списков. Вернуть можно в разделе «Архив».`, ok: 'В архив' });
        if (ok) tree.archiveLi(li);
      } },
    ], { label: `Действия с подзадачей «${name}»` });
  });
}

function initChips(main, id, links) {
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
        const label = kind === 'status' ? STATUSES[value] : FLAGS[value];
        const attr = kind === 'status' ? 'setStatus' : 'setFlag';
        main.querySelectorAll(`[data-chip-menu="${kind}"]`).forEach((m) => {
          m.querySelectorAll('.menu__item').forEach((b) => b.toggleAttribute('aria-current', b.dataset[attr] === value));
          const summary = m.querySelector('summary');
          summary.querySelector('[data-chip-label]').textContent = label;
          summary.setAttribute('aria-label', `${kind === 'status' ? 'Статус' : 'Метка'}: ${label}. Изменить`);
          if (kind === 'status') summary.querySelector('.st-dot').dataset.status = value;
          else summary.dataset.flag = value;
        });
        if (kind === 'status') {
          links?.setCurrent({ status: value });
          document.dispatchEvent(new CustomEvent('office:task-changed', { detail: { id, status: value } }));
        }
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
    // Неявное «Общее» (№ 719) называется по смыслу: задача ляжет прямо в проект.
    const name = node.implicit ? 'Прямо в проект' : node.title;
    text.textContent = node.id === currentParent ? `${name} — сейчас здесь` : name;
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
        empty.textContent = 'В проекте нет направлений.';
        items.push(empty);
      }
      list.replaceChildren(...items);
      submit.disabled = false;
    } catch (err) {
      show(err.message);
    }
  };

  button.addEventListener('click', async (e) => {
    const menu = e.target.closest('details');
    if (menu) menu.open = false;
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
