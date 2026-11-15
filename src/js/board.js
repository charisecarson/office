import Sortable from 'sortablejs/modular/sortable.core.esm.js';
import { api } from './api.js';
import { toast } from './toast.js';
import { initHead } from './project-head.js';
import { initStatusMenu, openStatusMenu } from './status-menu.js';
import { initProjectSide } from './project-side.js';
import { initExchange } from './markdown/exchange.js';
import { STATUSES } from './text.js';

// Канбан проекта: карточка — задача. Перетаскивание между колонками меняет статус, внутри колонки — порядок.
export function initBoard() {
  const main = document.querySelector('[data-board]');
  if (!main) return;
  const projectId = Number(main.dataset.project);
  const lists = [...main.querySelectorAll('[data-column]')];
  const cards = () => [...main.querySelectorAll('.board .card')];

  initStatusMenu();
  initHead(main, projectId, { titlePrefix: 'Канбан: ' });
  initExchange();

  const recount = () => {
    lists.forEach((list) => {
      list.closest('.board__col').querySelector('[data-col-count]').textContent = String(list.querySelectorAll(':scope > li:not([hidden])').length);
    });
  };

  const touchMeta = () => {
    const changed = main.querySelector('[data-when-changed]');
    if (changed) changed.textContent = 'только что';
  };

  main.querySelectorAll('[data-direction-filter]').forEach((input) => {
    input.addEventListener('change', () => {
      const value = main.querySelector('[data-direction-filter]:checked')?.value ?? 'all';
      cards().forEach((li) => { li.hidden = value !== 'all' && li.dataset.direction !== value; });
      recount();
    });
  });

  const apply = (li, status) => {
    li.dataset.status = status;
    li.toggleAttribute('data-done', status === 'done');
    const title = li.querySelector('[data-title]').textContent;
    li.querySelector('[data-card-menu]').setAttribute('aria-label', `Статус задачи «${title}»: ${STATUSES[status]}. Изменить`);
  };

  // Запросы идут по очереди: порядок на сервере совпадает с порядком действий.
  let queue = Promise.resolve();
  const place = (li, revert) => {
    const status = li.parentElement.dataset.column;
    const prev = li.dataset.status;
    const next = li.nextElementSibling;
    apply(li, status);
    recount();
    queue = queue.then(async () => {
      try {
        await api('/board/move', {
          method: 'POST',
          body: { id: Number(li.dataset.id), status, before_id: next ? Number(next.dataset.id) : null },
        });
        touchMeta();
      } catch (err) {
        revert();
        apply(li, prev);
        recount();
        toast(err.message, 'error');
      }
    });
  };

  let origin = null;
  lists.forEach((list) => {
    Sortable.create(list, {
      group: 'board',
      draggable: '> li',
      filter: '[data-card-menu]',
      preventOnFilter: false,
      animation: 180,
      ghostClass: 'is-ghost',
      dragClass: 'is-drag',
      fallbackOnBody: true,
      swapThreshold: 0.65,
      delay: 250,
      delayOnTouchOnly: true,
      touchStartThreshold: 8,
      onStart: (e) => {
        origin = { parent: e.from, next: e.item.nextElementSibling };
      },
      onEnd: (e) => {
        const { parent, next } = origin;
        if (e.from === e.to && e.oldIndex === e.newIndex) return;
        place(e.item, () => parent.insertBefore(e.item, next));
      },
    });
  });

  main.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-card-menu]');
    if (!btn) return;
    const li = btn.closest('.card');
    openStatusMenu(btn, { status: li.dataset.status }, ({ status }) => {
      if (!status || status === li.dataset.status) return;
      const parent = li.parentElement;
      const next = li.nextElementSibling;
      main.querySelector(`[data-column="${status}"]`).append(li);
      li.classList.add('is-landed');
      li.addEventListener('animationend', () => li.classList.remove('is-landed'), { once: true });
      btn.focus({ preventScroll: true });
      place(li, () => parent.insertBefore(li, next));
    }, { flags: false });
  });

  // Порядок с клавиатуры: Alt + ↑ / ↓ на карточке, среди видимых соседей по колонке.
  main.addEventListener('keydown', (e) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    const li = e.target.closest?.('.board .card');
    if (!li) return;
    e.preventDefault();
    const up = e.key === 'ArrowUp';
    let sibling = up ? li.previousElementSibling : li.nextElementSibling;
    while (sibling?.hidden) sibling = up ? sibling.previousElementSibling : sibling.nextElementSibling;
    if (!sibling) return;
    const parent = li.parentElement;
    const next = li.nextElementSibling;
    if (up) sibling.before(li); else sibling.after(li);
    e.target.focus();
    place(li, () => parent.insertBefore(li, next));
  });

  initProjectSide(main, projectId, {
    onChecklist: ({ id, done, total }) => {
      const sub = main.querySelector(`.card[data-id="${id}"] [data-card-check]`);
      if (!sub) return;
      sub.title = `Чек-лист: ${done} из ${total}`;
      sub.querySelector('[data-card-check-text]').textContent = `${done}/${total}`;
      sub.querySelector('.progress__bar').style.width = `${total ? ((done / total) * 100).toFixed(2) : 0}%`;
    },
  });
}
