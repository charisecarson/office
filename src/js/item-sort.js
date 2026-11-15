import Sortable from 'sortablejs/modular/sortable.core.esm.js';
import { api } from './api.js';
import { toast } from './toast.js';

const GRIP = '[data-item-grip]';
const ITEM = 'li[data-item]';
let queue = Promise.resolve();
let keys = false;

// Порядок пунктов чек-листа в правой колонке (DECISIONS № 396): на сервер уходит полный список пунктов чек-листа,
// запросы идут по очереди, при отказе пункт возвращается на место и показывается сообщение сервера.
function save(list, undo) {
  queue = queue.then(async () => {
    const block = list.closest('[data-checklist]');
    const ids = [...list.querySelectorAll(`:scope > ${ITEM}`)].map((li) => Number(li.dataset.item));
    try {
      await api('/checklist-items/reorder', { method: 'POST', body: { checklist_id: Number(block.dataset.checklist), ids } });
    } catch (err) {
      undo();
      toast(err.message, 'error');
    }
  });
}

// Список пунктов одного чек-листа: перетаскивание за ручку, на касании с задержкой.
export function bindItemSort(list) {
  initKeys();
  let next = null;
  Sortable.create(list, {
    handle: GRIP,
    draggable: '> li',
    animation: 180,
    ghostClass: 'is-ghost',
    dragClass: 'is-drag',
    fallbackOnBody: true,
    delay: 200,
    delayOnTouchOnly: true,
    touchStartThreshold: 8,
    onStart: (e) => {
      next = e.item.nextElementSibling;
    },
    onEnd: (e) => {
      if (e.oldIndex === e.newIndex) return;
      const back = next;
      save(list, () => list.insertBefore(e.item, back));
    },
  });
}

// Alt + ↑ / ↓ на ручке пункта: на одну строку внутри чек-листа, фокус остаётся на ручке.
function initKeys() {
  if (keys) return;
  keys = true;
  document.addEventListener('keydown', (e) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    const grip = e.target.closest?.(GRIP);
    const li = grip?.closest(ITEM);
    const list = li?.parentElement;
    if (!list) return;
    e.preventDefault();
    const up = e.key === 'ArrowUp';
    let sibling = up ? li.previousElementSibling : li.nextElementSibling;
    while (sibling?.hidden) sibling = up ? sibling.previousElementSibling : sibling.nextElementSibling;
    if (!sibling) return;
    const back = li.nextElementSibling;
    if (up) sibling.before(li); else sibling.after(li);
    grip.focus();
    save(list, () => list.insertBefore(li, back));
  });
}
