import Sortable from 'sortablejs/modular/sortable.core.esm.js';
import { api } from './api.js';
import { toast } from './toast.js';
import { initHead } from './project-head.js';
import { initProjectSide } from './project-side.js';
import { openMenu } from './action-menu.js';
import { addSubtask } from './subtask.js';
import { STATUSES, icon, el } from './text.js';

const COLS = Object.keys(STATUSES);
const DONE_LIMIT = 5;

// Канбан проекта (макет board.*): карточка — задача. Перетаскивание между колонками меняет статус, внутри колонки — порядок;
// закреплённые выше. Порядок, статус и закрепление живут на сервере, в браузере помнятся свёрнутые колонки, «Показать все»
// в «Готово» и выбранное направление.
export function initBoard() {
  const main = document.querySelector('[data-board]');
  if (!main) return;
  const projectId = Number(main.dataset.project);
  const wrap = main.querySelector('[data-board-cols]');
  const lists = [...main.querySelectorAll('[data-column]')];
  const cards = () => [...main.querySelectorAll('.board .bc')];
  const colOf = (status) => main.querySelector(`.bcol[data-col="${status}"]`);
  const resetBtn = main.querySelector('[data-layout-reset]');
  const hideDone = main.querySelector('[data-hide-done]');

  initHead(main, projectId, { titlePrefix: 'Канбан: ' });

  // ---- состояние, которое помнит браузер ----
  const KEY = `office-board-${projectId}`;
  const state = { closed: [], all: false, dir: 'all' };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (raw && typeof raw === 'object') {
      state.closed = Array.isArray(raw.closed) ? raw.closed.filter((c) => COLS.includes(c)) : [];
      state.all = raw.all === true;
      state.dir = typeof raw.dir === 'string' ? raw.dir : 'all';
    }
  } catch {
    // Хранилище недоступно или повреждено: стартуем с умолчаний.
  }
  const isDefault = () => !state.closed.length && !state.all && state.dir === 'all';
  const remember = () => {
    try {
      if (isDefault()) localStorage.removeItem(KEY); else localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      // Без хранилища выбор живёт до закрытия страницы.
    }
    resetBtn.hidden = isDefault();
  };

  const isPinned = (li) => li.hasAttribute('data-pinned');
  // Закреплённые выше, порядок среди своих сохраняется: так же сортирует сервер.
  const normalize = (list) => {
    const items = [...list.querySelectorAll(':scope > .bc')];
    const sorted = [...items.filter(isPinned), ...items.filter((li) => !isPinned(li))];
    if (sorted.some((li, i) => li !== items[i])) sorted.forEach((li) => list.append(li));
  };

  // ---- отрисовка: направление, «Готово» на пять карточек, свёрнутые колонки, счётчики ----
  const render = () => {
    const dirs = main.querySelectorAll('[data-direction-filter]');
    if (state.dir !== 'all' && ![...dirs].some((d) => d.value === state.dir)) state.dir = 'all';
    dirs.forEach((d) => { d.checked = d.value === state.dir; });
    cards().forEach((li) => { li.hidden = state.dir !== 'all' && li.dataset.direction !== state.dir; });
    lists.forEach((list) => {
      const col = list.closest('.bcol');
      const shown = [...list.querySelectorAll(':scope > .bc:not([hidden])')];
      const cut = list.dataset.column === 'done' && !state.all && shown.length > DONE_LIMIT;
      shown.forEach((li, i) => li.toggleAttribute('data-over', cut && i >= DONE_LIMIT));
      col.querySelector('[data-col-count]').textContent = String(shown.length);
      col.querySelector('[data-col-count]').title = `Задач: ${shown.length}`;
      const more = col.querySelector('[data-col-all]');
      more.hidden = !(list.dataset.column === 'done' && shown.length > DONE_LIMIT);
      more.textContent = state.all ? 'Свернуть список' : `Показать все (${shown.length})`;
      const closed = state.closed.includes(list.dataset.column);
      col.toggleAttribute('data-closed', closed);
      const tog = col.querySelector('[data-col-toggle]');
      const name = col.querySelector('.bcol__n').textContent;
      tog.setAttribute('aria-expanded', String(!closed));
      tog.setAttribute('aria-label', `Колонка «${name}»: ${closed ? 'развернуть' : 'свернуть'}`);
      tog.title = closed ? 'Развернуть' : 'Свернуть';
    });
    colOf('done').hidden = Boolean(hideDone?.checked);
    resetBtn.hidden = isDefault();
  };

  const touchMeta = () => {
    const changed = main.querySelector('[data-when-changed]');
    if (changed) changed.textContent = 'только что';
  };

  main.querySelectorAll('[data-direction-filter]').forEach((input) => {
    input.addEventListener('change', () => {
      state.dir = input.value;
      remember();
      render();
    });
  });
  hideDone?.addEventListener('change', render);
  resetBtn.addEventListener('click', () => {
    state.closed = [];
    state.all = false;
    state.dir = 'all';
    remember();
    render();
    toast('Раскладка возвращена.');
  });
  wrap.addEventListener('click', (e) => {
    const tog = e.target.closest('[data-col-toggle]');
    if (tog) {
      const c = tog.closest('.bcol').dataset.col;
      state.closed = state.closed.includes(c) ? state.closed.filter((x) => x !== c) : [...state.closed, c];
      remember();
      render();
      colOf(c).querySelector('[data-col-toggle]').focus({ preventScroll: true });
      return;
    }
    if (e.target.closest('[data-col-all]')) {
      state.all = !state.all;
      remember();
      render();
    }
  });

  // ---- перемещение: запросы идут по очереди, порядок на сервере совпадает с порядком действий ----
  const apply = (li, status) => {
    li.dataset.status = status;
    li.toggleAttribute('data-done', status === 'done');
  };
  let queue = Promise.resolve();
  const place = (li, revert) => {
    const status = li.parentElement.dataset.column;
    const prev = li.dataset.status;
    apply(li, status);
    normalize(li.parentElement);
    const next = li.nextElementSibling;
    render();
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
        render();
        toast(err.message, 'error');
      }
    });
  };
  const land = (li) => {
    li.classList.add('is-landed');
    li.addEventListener('animationend', () => li.classList.remove('is-landed'), { once: true });
  };
  const moveTo = (li, status, before = null) => {
    const parent = li.parentElement;
    const next = li.nextElementSibling;
    const list = main.querySelector(`[data-column="${status}"]`);
    if (before) list.insertBefore(li, before); else list.append(li);
    if (state.closed.includes(status)) state.closed = state.closed.filter((c) => c !== status);
    remember();
    land(li);
    place(li, () => parent.insertBefore(li, next));
  };

  let origin = null;
  lists.forEach((list) => {
    Sortable.create(list, {
      group: 'board',
      draggable: '.bc',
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
      // Закреплённые остаются выше: через границу перетащить нельзя, для этого есть «Закрепить».
      onMove: (e) => (e.related.classList?.contains('bc') && isPinned(e.related) !== isPinned(e.dragged) ? false : undefined),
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

  // ---- меню «…» карточки ----
  const statusDot = (status) => {
    const dot = el('span', 'st-dot');
    dot.dataset.status = status;
    return dot;
  };
  const togglePin = async (li) => {
    const pinned = !isPinned(li);
    const list = li.parentElement;
    const next = li.nextElementSibling;
    li.toggleAttribute('data-pinned', pinned);
    li.querySelector('[data-pin-mark]').hidden = !pinned;
    normalize(list);
    land(li);
    try {
      await api(`/nodes/${li.dataset.id}`, { method: 'PATCH', body: { pinned } });
    } catch (err) {
      li.toggleAttribute('data-pinned', !pinned);
      li.querySelector('[data-pin-mark]').hidden = pinned;
      list.insertBefore(li, next);
      toast(err.message, 'error');
    }
  };
  const bumpSubs = (li) => {
    const span = li.querySelector('[data-card-subs]');
    const m = span.textContent.match(/(\d+)\/(\d+)/);
    const done = m ? Number(m[1]) : 0;
    const total = (m ? Number(m[2]) : 0) + 1;
    span.replaceChildren(icon('list-tree', 'icon--sm'), `${done}/${total}`);
    span.title = `Подзадачи: готово ${done} из ${total}`;
    span.hidden = false;
  };
  const archive = async (li) => {
    const title = li.querySelector('[data-title]').textContent;
    try {
      await api(`/nodes/${li.dataset.id}/archive`, { method: 'POST' });
    } catch (err) {
      toast(err.message, 'error');
      return;
    }
    li.remove();
    render();
    toast(`«${title}» в архиве.`, 'info', {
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
  main.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-card-menu]');
    if (!btn) return;
    const li = btn.closest('.bc');
    const id = Number(li.dataset.id);
    const title = li.querySelector('[data-title]').textContent.trim();
    const pinned = isPinned(li);
    openMenu(btn, [
      { head: 'Перенести в' },
      ...COLS.map((status) => ({ label: STATUSES[status], lead: statusDot(status), current: li.dataset.status === status, run: () => {
        if (li.dataset.status === status) return;
        moveTo(li, status);
        btn.focus({ preventScroll: true });
      } })),
      '-',
      { icon: 'pin', label: pinned ? 'Открепить' : 'Закрепить', run: () => togglePin(li) },
      ...(document.body.classList.contains('checklist-off') ? [] : [{ icon: 'list', label: 'В чек-лист проекта', run: () => document.dispatchEvent(new CustomEvent('office:to-checklist', { detail: { id, title } })) }]),
      { icon: 'plus', label: 'Добавить подзадачу', run: async () => {
        const node = await addSubtask(id);
        if (node) bumpSubs(li);
      } },
      '-',
      { icon: 'archive', label: 'В архив', danger: true, run: () => archive(li) },
    ], { label: `Действия с задачей «${title}»` });
  });

  // ---- порядок с клавиатуры: Alt + стрелки на карточке или стрелки на ручке ----
  main.addEventListener('keydown', (e) => {
    if (!e.key.startsWith('Arrow')) return;
    const li = e.target.closest?.('.board .bc');
    if (!li || (!e.altKey && !e.target.closest('[data-card-grip]'))) return;
    e.preventDefault();
    const visible = (node) => node && !node.hidden && !node.hasAttribute('data-over');
    const target = e.target;
    const parent = li.parentElement;
    const next = li.nextElementSibling;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const up = e.key === 'ArrowUp';
      let sibling = up ? li.previousElementSibling : li.nextElementSibling;
      while (sibling && !visible(sibling)) sibling = up ? sibling.previousElementSibling : sibling.nextElementSibling;
      if (!sibling || isPinned(sibling) !== isPinned(li)) return;
      if (up) sibling.before(li); else sibling.after(li);
    } else {
      const cols = COLS.filter((c) => !colOf(c).hidden);
      const to = cols[cols.indexOf(li.dataset.status) + (e.key === 'ArrowRight' ? 1 : -1)];
      if (!to) return;
      const at = [...parent.querySelectorAll(':scope > .bc:not([hidden])')].indexOf(li);
      const ref = [...main.querySelectorAll(`[data-column="${to}"] > .bc:not([hidden])`)][at] ?? null;
      moveTo(li, to, ref);
      target.focus({ preventScroll: true });
      return;
    }
    target.focus({ preventScroll: true });
    place(li, () => parent.insertBefore(li, next));
  });

  // ---- новая задача в колонке: в выбранное направление (или в первое), статус — колонки ----
  const template = document.querySelector('[data-card-template]');
  main.querySelectorAll('form[data-add-card]').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = form.elements.title;
      const title = input.value.trim();
      if (!title) return;
      const dirs = [...main.querySelectorAll('[data-direction-filter]')].filter((d) => d.value !== 'all');
      const dir = dirs.find((d) => d.value === state.dir) ?? dirs[0];
      if (!dir) {
        toast('В проекте нет направлений. Добавь направление на вкладке «Задачи».', 'error');
        return;
      }
      const status = form.dataset.status;
      input.disabled = true;
      try {
        let node = await api('/nodes', { method: 'POST', body: { parent_id: Number(dir.value), title } });
        if (status !== 'none') node = await api(`/nodes/${node.id}`, { method: 'PATCH', body: { status } });
        const li = template.content.firstElementChild.cloneNode(true);
        li.dataset.id = String(node.id);
        li.dataset.direction = dir.value;
        apply(li, status);
        li.hidden = false;
        const link = li.querySelector('[data-title]');
        link.href = node.url;
        link.textContent = node.title;
        li.querySelector('.bc__dir').textContent = dir.dataset.dirTitle;
        li.querySelector('[data-card-menu]').setAttribute('aria-label', `Действия с задачей «${node.title}». Alt + стрелки — переместить`);
        li.querySelector('[data-card-grip]').setAttribute('aria-label', `Порядок «${node.title}»: стрелки меняют место`);
        main.querySelector(`[data-column="${status}"]`).append(li);
        main.querySelector('[data-board-empty]')?.remove();
        input.value = '';
        land(li);
        render();
        touchMeta();
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        input.disabled = false;
        input.focus();
      }
    });
  });

  initProjectSide(projectId, {
    onChecklist: ({ task, done, total }) => {
      const sub = main.querySelector(`.bc[data-id="${task}"] [data-card-check]`);
      if (!sub) return;
      sub.hidden = !total;
      sub.title = `Чек-лист: ${done} из ${total}`;
      sub.querySelector('[data-card-check-text]').textContent = total ? `${done}/${total}` : '';
    },
  });

  render();
}
