import Sortable from 'sortablejs/modular/sortable.core.esm.js';
import { api } from './api.js';
import { toast } from './toast.js';
import { openStatusMenu } from './status-menu.js';
import { STATUSES, FLAGS, flagMark, icon, el } from './text.js';
import { initPeek } from './peek.js';

// Строка задачи или подзадачи: <li data-id data-status data-flag>, внутри .row или details > summary.
export function rowOf(li) {
  return li.querySelector(':scope > .row, :scope > .tr__r, :scope > details > summary');
}

export function applyRow(li, { status, flag, pinned }) {
  const row = rowOf(li);
  if (status) {
    li.dataset.status = status;
    row.toggleAttribute('data-done', status === 'done');
    const btn = row.querySelector('[data-status-btn]');
    btn.querySelector('.st-dot').dataset.status = status;
    btn.setAttribute('aria-label', `Статус: ${STATUSES[status]}. Изменить`);
    btn.title = STATUSES[status];
    const due = row.querySelector('[data-due][data-past]');
    if (due) due.title = `${status === 'done' ? 'Срок' : 'Срок прошёл'}: ${due.dataset.day ?? due.textContent.trim()}`;
  }
  if (flag) {
    li.dataset.flag = flag;
    const slot = row.querySelector('[data-flag-slot]');
    slot.replaceChildren(flagMark(flag));
    slot.setAttribute('aria-label', `Метка: ${FLAGS[flag]}. Изменить`);
    slot.title = FLAGS[flag];
  }
  if (typeof pinned === 'boolean') {
    li.toggleAttribute('data-pinned', pinned);
    const mark = row.querySelector('[data-pin-mark]');
    if (mark) mark.hidden = !pinned;
    const pin = row.querySelector('[data-row-pin]');
    if (pin) {
      const title = row.querySelector('[data-title]').textContent;
      const verb = pinned ? 'Открепить' : 'Закрепить';
      pin.setAttribute('aria-pressed', String(pinned));
      pin.setAttribute('aria-label', title ? `${verb}: ${title}` : verb);
      pin.title = verb;
    }
  }
}

const isPinned = (li) => li.hasAttribute('data-pinned');

// Порядок на экране повторяет сервер: закреплённые первыми; «Готово» — в конец, «В работе» — в начало своей части.
function placeAfterPinned(li) {
  const others = [...li.parentElement.children].filter((x) => x !== li && isPinned(x));
  if (others.length) others.at(-1).after(li);
  else li.parentElement.prepend(li);
}

function placeByStatus(li, status) {
  const list = li.parentElement;
  if (status === 'done') {
    if (isPinned(li)) placeAfterPinned(li);
    else list.append(li);
  } else if (status === 'in_progress') {
    if (isPinned(li)) list.prepend(li);
    else placeAfterPinned(li);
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
    link.title = node.title;
    rowOf(li).querySelector('[data-row-archive]')?.setAttribute('aria-label', `В архив: ${node.title}`);
    rowOf(li).querySelector('[data-row-list]')?.setAttribute('aria-label', `В чек-лист проекта: ${node.title}`);
    rowOf(li).querySelector('[data-row-menu]')?.setAttribute('aria-label', `Действия с ${li.classList.contains('sub') ? 'подзадачей' : 'задачей'} «${node.title}»`);
    rowOf(li).querySelector('[data-row-plan]')?.setAttribute('aria-label', `Запланировать «${node.title}»`);
    rowOf(li).querySelector('[data-grip]')?.setAttribute('aria-label', `Порядок: «${node.title}». Alt + ↑ / ↓`);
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

  // Сосед запоминается в начале переноса: после сдвига индекс из события указывает не туда.
  let origin = null;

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
      // Закреплённые остаются выше: через границу перетащить нельзя, для этого есть булавка.
      onMove: (e) => e.related.matches('li[data-id]') && isPinned(e.related) !== isPinned(e.dragged) ? false : undefined,
      onStart: (e) => {
        origin = { parent: e.from, next: e.item.nextElementSibling };
      },
      onEnd: (e) => {
        const { parent, next } = origin;
        if (e.from === e.to && e.oldIndex === e.newIndex) return;
        send(e.item, () => parent.insertBefore(e.item, next));
      },
      onAdd: (e) => {
        // Ручка помнит родителя: в новом списке захват идёт по его id.
        gripOf(e.item).dataset.grip = parent;
      },
    });
  };

  root.querySelectorAll('[data-list]').forEach(bindList);

  // В архив прямо из списка: сервер уносит задачу вместе с подзадачами, возврат — кнопка в сообщении.
  const archiveLi = async (li, btn = null) => {
    const title = rowOf(li).querySelector('[data-title]').textContent;
    const subs = li.querySelectorAll('li[data-id]').length;
    if (btn) btn.disabled = true;
    try {
      await api(`/nodes/${li.dataset.id}/archive`, { method: 'POST' });
    } catch (err) {
      if (btn) btn.disabled = false;
      toast(err.message, 'error');
      return;
    }
    const list = li.parentElement;
    const near = li.nextElementSibling ?? li.previousElementSibling;
    li.classList.add('is-leaving');
    setTimeout(() => {
      li.remove();
      const owner = list.closest('li[data-id]');
      if (owner && !list.querySelector(':scope > li')) {
        const details = list.closest('details');
        if (details) details.open = false;
        rowOf(owner).querySelector('.twist')?.replaceChildren();
      }
      near?.isConnected && rowOf(near)?.querySelector('[data-title]')?.focus();
      onChange();
    }, 200);
    const tail = subs ? ` с подзадачами (${subs})` : '';
    toast(`«${title}»${tail} в архиве.`, 'info', {
      label: 'Вернуть',
      run: async () => {
        try {
          await api(`/nodes/${li.dataset.id}/restore`, { method: 'POST' });
          location.reload();
        } catch (err) {
          toast(err.message, 'error');
        }
      },
    });
  };

  root.addEventListener('click', (e) => {
    const archive = e.target.closest('[data-row-archive]');
    if (archive && root.contains(archive)) {
      e.preventDefault();
      archiveLi(archive.closest('li[data-id]'), archive);
      return;
    }
    const pin = e.target.closest('[data-row-pin]');
    if (pin && root.contains(pin)) {
      e.preventDefault();
      setNode(pin.closest('li[data-id]'), { pinned: !isPinned(pin.closest('li[data-id]')) });
      return;
    }
    const flag = e.target.closest('[data-flag-btn]');
    if (flag && root.contains(flag)) {
      e.preventDefault();
      const li = flag.closest('li[data-id]');
      openStatusMenu(flag, { flag: li.dataset.flag }, (pick) => setNode(li, pick), { statuses: false });
      return;
    }
    const peek = e.target.closest('[data-peek-btn]');
    if (peek && root.contains(peek)) {
      e.preventDefault();
      return;
    }
    const btn = e.target.closest('[data-status-btn]');
    if (!btn || !root.contains(btn)) return;
    e.preventDefault();
    const li = btn.closest('li[data-id]');
    openStatusMenu(btn, { status: li.dataset.status }, (pick) => setNode(li, pick), { flags: false });
  });

  const setNode = async (li, pick) => {
    const prev = { status: li.dataset.status, flag: li.dataset.flag, pinned: isPinned(li) };
    const list = li.parentElement;
    const next = li.nextElementSibling;
    li.dataset.fresh = '';
    applyRow(li, pick);
    if (typeof pick.pinned === 'boolean') placeAfterPinned(li);
    else if (pick.status && pick.status !== prev.status) placeByStatus(li, pick.status);
    onChange();
    try {
      applyRow(li, await api(`/nodes/${li.dataset.id}`, { method: 'PATCH', body: pick }));
    } catch (err) {
      applyRow(li, prev);
      list.insertBefore(li, next);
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

  // Порядок с клавиатуры: Alt + ↑ / ↓ на строке (и пункты «Выше» / «Ниже» в меню), среди видимых соседей.
  const shift = (li, up, focus = null) => {
    let sibling = up ? li.previousElementSibling : li.nextElementSibling;
    while (sibling?.hidden) sibling = up ? sibling.previousElementSibling : sibling.nextElementSibling;
    if (!sibling || isPinned(sibling) !== isPinned(li)) return false;
    const list = li.parentElement;
    const before = li.nextElementSibling;
    if (up) sibling.before(li); else sibling.after(li);
    (focus ?? rowOf(li).querySelector('[data-title]'))?.focus();
    send(li, () => list.insertBefore(li, before));
    return true;
  };
  root.addEventListener('keydown', (e) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    const li = e.target.closest?.('li[data-id]');
    if (!li || !root.contains(li) || !li.parentElement.matches('[data-list]')) return;
    e.preventDefault();
    shift(li, e.key === 'ArrowUp', e.target);
  });

  initPeek(root);

  // Подзадача под строкой без подзадач: строка-«div» становится заголовком раскрывающегося узла со своим списком.
  const ensureSubList = (li) => {
    const own = li.querySelector(':scope > details > [data-list]');
    if (own) return own;
    const row = li.querySelector(':scope > .tr__r');
    const details = el('details', 'tnode');
    const summary = el('summary', row.className);
    if (row.hasAttribute('data-done')) summary.setAttribute('data-done', '');
    summary.append(...row.childNodes);
    row.remove();
    const list = el('ul', 'tr__sub');
    list.dataset.list = '';
    list.dataset.parent = li.dataset.id;
    details.append(summary, list);
    li.prepend(details);
    summary.querySelector('.twist')?.replaceChildren(icon('chev-right', 'icon--sm'));
    bindList(list);
    return list;
  };

  const addChild = (li, node) => {
    const list = ensureSubList(li);
    const child = makeRow(node);
    child.classList.add('tr--s');
    child.dataset.fresh = '';
    list.append(child);
    list.closest('details').open = true;
    onChange();
    return child;
  };

  return { bindList, setNode, archiveLi, isPinned, addChild, shift };
}
