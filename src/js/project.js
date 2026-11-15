import Sortable from 'sortablejs/modular/sortable.core.esm.js';
import { api } from './api.js';
import { toast } from './toast.js';
import { initHead } from './project-head.js';
import { editTitle } from './edit.js';
import { initStatusMenu } from './status-menu.js';
import { initTree } from './tree.js';
import { count } from './text.js';
import { initColumnChecklists } from './column.js';
import { initProjectNotes } from './project-notes.js';
import { initChecklists } from './checklists.js';
import { initExchange } from './markdown/exchange.js';

export function initProject() {
  const main = document.querySelector('[data-project]');
  if (!main) return;
  const projectId = Number(main.dataset.project);
  const dirs = main.querySelector('[data-dirs]');

  initStatusMenu();
  const recount = () => updateCounts(main);
  const tree = initTree(main, { onChange: recount });

  initHead(main, projectId);
  initFilters(main);
  initDirections(main, dirs, projectId, tree, recount);
  initNewTask(main);
  initProjectNotes(projectId);
  initChecklists(projectId, { project: true });
  initExchange();
  const column = document.querySelector('[data-column-checklists]');
  if (column) {
    initColumnChecklists(column, {
    });
  }
}

function initFilters(main) {
  const apply = () => applyFilter(main);
  main.querySelectorAll('[data-status-filter], [data-hide-done]').forEach((input) => {
    input.addEventListener('change', () => {
      main.querySelectorAll('li[data-fresh]').forEach((li) => delete li.dataset.fresh);
      apply();
    });
  });
}

// Фильтр смотрит на статус задачи, подзадачи показанной задачи видны все.
// «Скрыть сделанные» убирает готовые задачи и подзадачи. Только что добавленное и правленое
// остаётся на виду до следующей смены фильтра.
function applyFilter(main) {
  const value = main.querySelector('[data-status-filter]:checked')?.value ?? 'all';
  const hideDone = main.querySelector('[data-hide-done]')?.checked ?? false;
  main.querySelectorAll('.tree > li').forEach((li) => {
    const fresh = 'fresh' in li.dataset;
    const status = li.dataset.status;
    li.hidden = !fresh && ((value !== 'all' && status !== value) || (hideDone && status === 'done'));
  });
  main.querySelectorAll('.tree li li').forEach((li) => {
    li.hidden = !('fresh' in li.dataset) && hideDone && li.dataset.status === 'done';
  });
}

function updateCounts(main) {
  const byStatus = { none: 0, in_progress: 0, paused: 0, done: 0 };
  const sections = [...main.querySelectorAll('[data-dir]')];
  let total = 0;

  sections.forEach((section) => {
    const tasks = [...section.querySelectorAll('.tree > li')];
    const done = tasks.filter((li) => li.dataset.status === 'done').length;
    tasks.forEach((li) => { byStatus[li.dataset.status] = (byStatus[li.dataset.status] ?? 0) + 1; });
    total += tasks.length;
    section.querySelector('[data-dir-meta]').textContent = done ? count(done, 'готова', 'готовы', 'готовы') : '';
    const counter = section.querySelector('[data-dir-count]');
    if (counter) counter.textContent = String(tasks.length);
  });

  main.querySelector('[data-filter-count="all"]').textContent = String(total);
  Object.entries(byStatus).forEach(([status, n]) => {
    const el = main.querySelector(`[data-filter-count="${status}"]`);
    if (el) el.textContent = String(n);
  });

  const changed = main.querySelector('[data-when-changed]');
  if (changed) changed.textContent = 'только что';

  const navCount = document.querySelector('.nav-link[aria-current] .count');
  if (navCount) navCount.textContent = String(total);

  applyFilter(main);
}

function initDirections(main, dirs, projectId, tree, recount) {
  const template = document.querySelector('[data-dir-template]');

  const sendOrder = async (section, revert) => {
    const next = section.nextElementSibling;
    try {
      await api(`/nodes/${section.dataset.dir}/move`, {
        method: 'POST',
        body: { parent_id: projectId, before_id: next ? Number(next.dataset.dir) : null },
      });
    } catch (err) {
      revert();
      toast(err.message, 'error');
    }
  };

  // Свёрнутые группы: запоминаются в браузере по проекту; без хранилища всё раскрыто.
  const storeKey = `office-dirs-collapsed-${projectId}`;
  const readCollapsed = () => {
    try {
      const raw = JSON.parse(localStorage.getItem(storeKey) ?? '[]');
      return Array.isArray(raw) ? raw.map(String) : [];
    } catch {
      return [];
    }
  };
  const writeCollapsed = () => {
    const ids = [...dirs.querySelectorAll('[data-dir][data-collapsed]')].map((n) => n.dataset.dir);
    try {
      if (ids.length) localStorage.setItem(storeKey, JSON.stringify(ids)); else localStorage.removeItem(storeKey);
    } catch {
      // Хранилище недоступно: состояние живёт до закрытия страницы.
    }
  };
  const setCollapsed = (section, collapsed) => {
    section.toggleAttribute('data-collapsed', collapsed);
    const button = section.querySelector('[data-dir-toggle]');
    const title = section.querySelector('[data-dir-title]').textContent;
    button.setAttribute('aria-expanded', String(!collapsed));
    button.setAttribute('aria-label', `${collapsed ? 'Развернуть' : 'Свернуть'} группу «${title}»`);
    button.title = collapsed ? 'Развернуть' : 'Свернуть';
  };
  const saved = new Set(readCollapsed());
  dirs.querySelectorAll('[data-dir]').forEach((section) => { if (saved.has(section.dataset.dir)) setCollapsed(section, true); });
  const target = location.hash.match(/^#d(\d+)$/);
  if (target && saved.has(target[1])) {
    setCollapsed(dirs.querySelector(`[data-dir="${target[1]}"]`), false);
    writeCollapsed();
  }
  dirs.addEventListener('click', (e) => {
    const button = e.target.closest('[data-dir-toggle]');
    if (!button) return;
    const section = button.closest('[data-dir]');
    setCollapsed(section, !section.hasAttribute('data-collapsed'));
    writeCollapsed();
  });
  main.addEventListener('office:expand-dir', (e) => {
    const section = e.target.closest('[data-dir]');
    if (section?.hasAttribute('data-collapsed')) {
      setCollapsed(section, false);
      writeCollapsed();
    }
  });

  let origin = null;
  Sortable.create(dirs, {
    handle: '[data-dir-grip]',
    draggable: '> section',
    animation: 180,
    ghostClass: 'is-ghost',
    onStart: (e) => {
      origin = { next: e.item.nextElementSibling };
    },
    onEnd: (e) => {
      const { next } = origin;
      if (e.oldIndex === e.newIndex) return;
      sendOrder(e.item, () => dirs.insertBefore(e.item, next));
    },
  });

  dirs.addEventListener('keydown', (e) => {
    const grip = e.target.closest?.('[data-dir-grip]');
    if (!grip || !e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const section = grip.closest('[data-dir]');
    const sibling = e.key === 'ArrowUp' ? section.previousElementSibling : section.nextElementSibling;
    if (!sibling) return;
    const before = section.nextElementSibling;
    if (e.key === 'ArrowUp') sibling.before(section); else sibling.after(section);
    grip.focus();
    sendOrder(section, () => dirs.insertBefore(section, before));
  });

  const editors = new WeakMap();
  const editorFor = (section) => {
    if (!editors.has(section)) {
      const el = section.querySelector('[data-dir-title]');
      editors.set(section, editTitle(el, async (value) => {
        const node = await api(`/nodes/${section.dataset.dir}`, { method: 'PATCH', body: { title: value } });
        relabel(section, node.title);
        return node.title;
      }, { temporary: true }));
    }
    return editors.get(section);
  };

  // Скрытие группы от клиентов: сервер возвращает свой флаг, стиль показывает значок у группы и у всех её задач.
  dirs.addEventListener('click', async (e) => {
    const toggle = e.target.closest('[data-dir-hide], [data-dir-show]');
    if (!toggle) return;
    const section = e.target.closest('[data-dir]');
    toggle.closest('details').open = false;
    const title = section.querySelector('[data-dir-title]').textContent;
    try {
      const node = await api(`/nodes/${section.dataset.dir}`, { method: 'PATCH', body: { client_hidden: toggle.hasAttribute('data-dir-hide') } });
      section.toggleAttribute('data-client-hidden', node.client_hidden);
      toast(node.client_hidden ? `Группа «${title}» скрыта от клиентов вместе с задачами.` : `Группа «${title}» снова видна клиентам.`);
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  dirs.addEventListener('click', async (e) => {
    const rename = e.target.closest('[data-dir-rename]');
    const archive = e.target.closest('[data-dir-archive]');
    if (!rename && !archive) return;
    const section = e.target.closest('[data-dir]');
    e.target.closest('details').open = false;

    if (rename) {
      editorFor(section).start();
      return;
    }

    const title = section.querySelector('[data-dir-title]').textContent;
    try {
      await api(`/nodes/${section.dataset.dir}/archive`, { method: 'POST' });
      section.classList.add('is-leaving');
      setTimeout(() => {
        section.remove();
        recount();
      }, 200);
      toast(`Группа «${title}» в архиве.`, 'info', {
        label: 'Вернуть',
        run: async () => {
          try {
            await api(`/nodes/${section.dataset.dir}/restore`, { method: 'POST' });
            location.reload();
          } catch (err) {
            toast(err.message, 'error');
          }
        },
      });
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  const addForm = main.querySelector('[data-add-dir]');
  addForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = addForm.elements.title;
    const title = input.value.trim();
    if (!title) return;
    input.disabled = true;
    try {
      const node = await api('/nodes', { method: 'POST', body: { parent_id: projectId, title } });
      const section = template.content.firstElementChild.cloneNode(true);
      const id = String(node.id);
      section.id = `d${id}`;
      section.dataset.dir = id;
      section.setAttribute('aria-labelledby', `d${id}-title`);
      section.querySelector('.section-title').id = `d${id}-title`;
      section.querySelector('[data-list]').dataset.parent = id;
      section.querySelector('[data-list]').id = `d${id}-list`;
      section.querySelector('[data-dir-toggle]').setAttribute('aria-controls', `d${id}-list`);
      section.querySelector('form[data-add]').dataset.parent = id;
      relabel(section, node.title);
      dirs.append(section);
      tree.bindList(section.querySelector('[data-list]'));
      main.querySelector('[data-dirs-empty]')?.remove();
      input.value = '';
      recount();
      section.querySelector('form[data-add] input').focus();
    } catch (err) {
      toast(err.message, 'error');
      input.focus();
    } finally {
      input.disabled = false;
    }
  });
}

function relabel(section, title) {
  section.querySelector('[data-dir-title]').textContent = title;
  section.querySelector('details > summary').setAttribute('aria-label', `Действия с группой «${title}»`);
  section.querySelector('[data-dir-grip]').setAttribute('aria-label', `Порядок группы «${title}»: Alt + ↑ / ↓`);
  section.querySelector('[data-dir-toggle]').setAttribute('aria-label', `${section.hasAttribute('data-collapsed') ? 'Развернуть' : 'Свернуть'} группу «${title}»`);
  section.querySelector('form[data-add] input').setAttribute('aria-label', `Новая задача в группе «${title}»`);
}

// «Новая задача» живёт в меню направления: показывает строку ввода внизу карточки. Пустая строка при уходе прячется.
function initNewTask(main) {
  main.addEventListener('click', (e) => {
    const item = e.target.closest('[data-task-new]');
    if (!item) return;
    const section = item.closest('[data-dir]');
    item.closest('details').open = false;
    section.dispatchEvent(new CustomEvent('office:expand-dir', { bubbles: true }));
    const form = section.querySelector('form[data-add]');
    form.hidden = false;
    form.querySelector('input').focus();
  });
  main.addEventListener('focusout', (e) => {
    const form = e.target.closest?.('form[data-add]');
    if (!form) return;
    setTimeout(() => {
      const section = form.closest('[data-dir]');
      if (form.contains(document.activeElement) || form.elements.title.value.trim() || !section?.querySelector('.tree > li')) return;
      form.hidden = true;
    }, 0);
  });
}
