import Sortable from 'sortablejs/modular/sortable.core.esm.js';
import { api } from './api.js';
import { toast } from './toast.js';
import { openStatusMenu } from './status-menu.js';
import { STATUSES, flagIcon } from './text.js';

// Строка задачи или подзадачи: <li data-id data-status data-flag>, внутри .row или details > summary.
export function rowOf(li) {
  return li.querySelector(':scope > .row, :scope > details > summary');
}

export function applyRow(li, { status, flag }) {
  const row = rowOf(li);
  if (status) {
    li.dataset.status = status;
    row.toggleAttribute('data-done', status === 'done');
    const btn = row.querySelector('[data-status-btn]');
    btn.querySelector('.st-dot').dataset.status = status;
    btn.setAttribute('aria-label', `Статус: ${STATUSES[status]}. Изменить`);
    btn.title = STATUSES[status];
  }
  if (flag) {
    li.dataset.flag = flag;
    const slot = row.querySelector('[data-flag-slot]');
    slot.replaceChildren(...(flag === 'none' ? [] : [flagIcon(flag, true)]));
  }
}

function gripOf(li) {
  return rowOf(li).querySelector('[data-grip]');
}

// Дерево внутри root. onChange вызывается после любой правки, чтобы экран пересчитал счётчики.
export function initTree(root, { onChange = () => {} } = {}) {
  const template = document.querySelector('[data-row-template]');

  const makeRow = (node) => {
    const li = template.content.firstElementChild.cloneNode(true);
    li.dataset.id = String(node.id);
    gripOf(li).dataset.grip = String(node.parent_id);
    const link = rowOf(li).querySelector('[data-title]');
    link.href = node.url;
    link.textContent = node.title;
    applyRow(li, node);
    return li;
  };

  const send = async (li, revert) => {
    const list = li.parentElement;
    const next = li.nextElementSibling;
    const parentId = Number(list.dataset.parent);
    const grip = gripOf(li);
    const oldGrip = grip.dataset.grip;
    grip.dataset.grip = String(parentId);
    onChange();
    try {
      await api(`/nodes/${li.dataset.id}/move`, {
        method: 'POST',
        body: { parent_id: parentId, before_id: next ? Number(next.dataset.id) : null },
      });
    } catch (err) {
      grip.dataset.grip = oldGrip;
      revert();
      onChange();
      toast(err.message, 'error');
    }
  };

  const bindList = (list) => {
    const parent = list.dataset.parent;
    Sortable.create(list, {
      group: list.dataset.sortGroup || `list-${parent}`,
      handle: `[data-grip="${parent}"]`,
      draggable: '> li',
      animation: 180,
      ghostClass: 'is-ghost',
      dragClass: 'is-drag',
      fallbackOnBody: true,
      swapThreshold: 0.65,
      onEnd: (e) => {
        if (e.from === e.to && e.oldIndex === e.newIndex) return;
        send(e.item, () => e.from.insertBefore(e.item, e.from.children[e.oldIndex] ?? null));
      },
      onAdd: (e) => {
        // Ручка помнит родителя: в новом списке захват идёт по его id.
        gripOf(e.item).dataset.grip = parent;
      },
    });
  };

  root.querySelectorAll('[data-list]').forEach(bindList);

  root.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-status-btn]');
    if (!btn || !root.contains(btn)) return;
    e.preventDefault();
    const li = btn.closest('li[data-id]');
    openStatusMenu(btn, { status: li.dataset.status, flag: li.dataset.flag }, (pick) => setNode(li, pick));
  });

  const setNode = async (li, pick) => {
    const prev = { status: li.dataset.status, flag: li.dataset.flag };
    li.dataset.fresh = '';
    applyRow(li, pick);
    onChange();
    try {
      applyRow(li, await api(`/nodes/${li.dataset.id}`, { method: 'PATCH', body: pick }));
    } catch (err) {
      applyRow(li, prev);
      toast(err.message, 'error');
    }
    onChange();
  };

  root.addEventListener('submit', async (e) => {
    const form = e.target.closest('form[data-add]');
    if (!form) return;
    e.preventDefault();
    const input = form.elements.title;
    const title = input.value.trim();
    if (!title) return;
    input.disabled = true;
    try {
      const node = await api('/nodes', { method: 'POST', body: { parent_id: Number(form.dataset.parent), title } });
      const li = makeRow(node);
      li.dataset.fresh = '';
      form.parentElement.querySelector(':scope > [data-list]').append(li);
      input.value = '';
      onChange();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      input.disabled = false;
      input.focus();
    }
  });

  // Порядок с клавиатуры: Alt + ↑ / ↓ на строке, среди видимых соседей.
  root.addEventListener('keydown', (e) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    const li = e.target.closest?.('li[data-id]');
    if (!li || !root.contains(li) || !li.parentElement.matches('[data-list]')) return;
    e.preventDefault();
    const up = e.key === 'ArrowUp';
    let sibling = up ? li.previousElementSibling : li.nextElementSibling;
    while (sibling?.hidden) sibling = up ? sibling.previousElementSibling : sibling.nextElementSibling;
    if (!sibling) return;
    const list = li.parentElement;
    const before = li.nextElementSibling;
    if (up) sibling.before(li); else sibling.after(li);
    e.target.focus();
    send(li, () => list.insertBefore(li, before));
  });

  return { bindList };
}
