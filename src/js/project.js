import Sortable from 'sortablejs/modular/sortable.core.esm.js';
import { api, config } from './api.js';
import { toast, flash } from './toast.js';
import { editTitle } from './edit.js';
import { initStatusMenu } from './status-menu.js';
import { initTree, rowOf } from './tree.js';
import { count, icon } from './text.js';
import { initColumnChecklists, totalProgress } from './column.js';
import { initProjectNotes } from './project-notes.js';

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
  initProjectNotes(projectId);
  const column = document.querySelector('[data-column-checklists]');
  if (column) {
    initColumnChecklists(column, {
      onChange: () => {
        const { done, total } = totalProgress(column);
        document.querySelector('[data-cl-meta]').textContent = total ? `${done} из ${total}` : '';
      },
    });
  }
}

function initHead(main, projectId) {
  const title = main.querySelector('[data-edit-title]');
  editTitle(title, async (value) => {
    const node = await api(`/nodes/${projectId}`, { method: 'PATCH', body: { title: value } });
    document.title = document.title.replace(/^.*?(\s·\s)/, `${node.title}$1`);
    const link = document.querySelector('.nav-link[aria-current]');
    if (link?.firstChild?.nodeType === Node.TEXT_NODE) link.firstChild.nodeValue = `${node.title} `;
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

  main.querySelector('[data-project-archive]')?.addEventListener('click', async (e) => {
    e.target.closest('details').open = false;
    try {
      await api(`/nodes/${projectId}/archive`, { method: 'POST' });
      flash(`Проект «${title.textContent}» в архиве. Вернуть можно в разделе «Архив».`);
      location.assign(config.home);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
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

function setSubs(li, done, total) {
  const slot = rowOf(li).querySelector('[data-subs]');
  if (!total) {
    slot.replaceChildren();
    slot.removeAttribute('title');
    return;
  }
  slot.replaceChildren(icon('list-tree', 'icon--sm'), document.createTextNode(`${done}/${total}`));
  slot.title = `Подзадачи: готово ${done} из ${total}`;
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
    section.querySelector('[data-dir-count]').textContent = String(tasks.length);
    section.querySelector('[data-dir-meta]').textContent = done ? count(done, 'готова', 'готовы', 'готовы') : '';
  });

  main.querySelectorAll('.tree li').forEach((li) => {
    const sub = li.querySelector(':scope > details > ul');
    if (!sub) return;
    const kids = [...sub.children];
    setSubs(li, kids.filter((k) => k.dataset.status === 'done').length, kids.length);
  });

  main.querySelector('[data-filter-count="all"]').textContent = String(total);
  Object.entries(byStatus).forEach(([status, n]) => {
    const el = main.querySelector(`[data-filter-count="${status}"]`);
    if (el) el.textContent = String(n);
  });

  const meta = main.querySelector('[data-project-meta]');
  meta.textContent = `${count(total, 'задача', 'задачи', 'задач')} в ${count(sections.length, 'направлении', 'направлениях', 'направлениях')}, изменён только что`;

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

  Sortable.create(dirs, {
    handle: '[data-dir-grip]',
    draggable: '> section',
    animation: 180,
    ghostClass: 'is-ghost',
    onEnd: (e) => {
      if (e.oldIndex === e.newIndex) return;
      sendOrder(e.item, () => dirs.insertBefore(e.item, dirs.children[e.oldIndex] ?? null));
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
      toast(`Направление «${title}» в архиве.`, 'info', {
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
  section.querySelector('details > summary').setAttribute('aria-label', `Действия с направлением «${title}»`);
  section.querySelector('[data-dir-grip]').setAttribute('aria-label', `Порядок направления «${title}»: Alt + ↑ / ↓`);
  section.querySelector('form[data-add] input').setAttribute('aria-label', `Новая задача в направлении «${title}»`);
}
