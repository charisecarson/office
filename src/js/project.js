import Sortable from 'sortablejs/modular/sortable.core.esm.js';
import { api, BLOCKS_EVENT } from './api.js';
import { toast } from './toast.js';
import { initHead } from './project-head.js';
import { editTitle } from './edit.js';
import { initStatusMenu } from './status-menu.js';
import { initTree } from './tree.js';
import { el, icon, STATUSES, statusSegments } from './text.js';
import { openMenu } from './action-menu.js';
import { addSubtask } from './subtask.js';
import { planTask } from './plan-task.js';
import { loadPlanned, syncPlanned } from './planned-link.js';
import { donut } from './home-today.js';
import { initProjectNotes } from './project-notes.js';
import { initChecklists } from './checklists.js';
import { initExchange } from './markdown/exchange.js';
import { initProjectInfo } from './project-info.js';

// Экран проекта (макет project.*): направления в две колонки (слева шире), справа сверху заметки проекта, ниже вторая строка
// направлений; строка задачи с меню «…», вид «Колонки / Список», статистика внизу. Колонка и порядок направлений хранятся
// на сервере, одни на проект.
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
  const layout = initLayout(main, dirs, projectId);
  initDirections(main, dirs, projectId, tree, recount, layout);
  initRowMenu(main, tree);
  initPlannedLinks(main);
  initOpenState(main, projectId);
  initNewTask(main);
  initView(main, dirs);
  initOverdue(main);
  initProjectNotes(projectId);
  initChecklists(projectId, { onChange: ({ task, done, total }) => paintRowCounter(main, task, done, total) });
  initProjectInfo(projectId);
  initExchange();
}

const store = {
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
    } catch {
      // Хранилище недоступно: состояние живёт до закрытия страницы.
    }
  },
};

// Счётчик «сделано / всего» в строке задачи берётся из её раздела чек-листа и меняется вместе с отметкой.
function paintRowCounter(main, task, done, total) {
  const sub = main.querySelector(`li[data-id="${task}"]`)?.querySelector('[data-row-check]');
  if (!sub) return;
  sub.replaceChildren();
  sub.hidden = !total;
  if (!total) {
    sub.removeAttribute('title');
    return;
  }
  sub.title = `Чек-лист: ${done} из ${total}`;
  sub.append(icon('list', 'icon--sm'), `${done}/${total}`);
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

const isLate = (li) => li.dataset.status !== 'done' && Boolean(li.querySelector(':scope > .tr__r [data-due][data-past], :scope > details > .tr__r [data-due][data-past]'));

// Фильтр смотрит на статус задачи, подзадачи показанной задачи видны все. «Скрыть сделанные» убирает готовые задачи и
// подзадачи. «Просрочено» (плашка внизу) оставляет задачи с прошедшим сроком. Только что добавленное и правленое
// остаётся на виду до следующей смены фильтра.
function applyFilter(main) {
  const value = main.querySelector('[data-status-filter]:checked')?.value ?? 'all';
  const hideDone = main.querySelector('[data-hide-done]')?.checked ?? false;
  const late = main.hasAttribute('data-overdue');
  main.querySelectorAll('.tree > li').forEach((li) => {
    const fresh = 'fresh' in li.dataset;
    const status = li.dataset.status;
    li.hidden = !fresh && ((value !== 'all' && status !== value) || (hideDone && status === 'done') || (late && !isLate(li)));
  });
  main.querySelectorAll('.tree li li').forEach((li) => {
    li.hidden = !('fresh' in li.dataset) && hideDone && li.dataset.status === 'done';
  });
  main.querySelectorAll('.dir').forEach((section) => {
    const empty = section.querySelector('[data-filter-empty]');
    const rows = [...section.querySelectorAll('.dir__l > li')];
    const shown = rows.some((li) => !li.hidden);
    if (rows.length && !shown && !empty) {
      const note = el('p', 'dir__e', 'Нет задач по фильтру');
      note.dataset.filterEmpty = '';
      section.querySelector('.dir__l').after(note);
    } else if (empty && (shown || !rows.length)) {
      empty.remove();
    }
  });
}

function paintSubs(li) {
  const sub = li.querySelector(':scope > .tr__r [data-row-subs], :scope > details > .tr__r [data-row-subs]');
  if (!sub) return;
  const kids = [...li.querySelectorAll(':scope > details > [data-list] > li')];
  const done = kids.filter((k) => k.dataset.status === 'done').length;
  sub.replaceChildren();
  sub.hidden = kids.length === 0;
  if (!kids.length) {
    sub.removeAttribute('title');
    return;
  }
  sub.title = `Подзадачи: готово ${done} из ${kids.length}`;
  sub.append(icon('list-tree', 'icon--sm'), `${done}/${kids.length}`);
}

function updateStats(main, byStatus, total, late) {
  const stats = main.querySelector('[data-stats]');
  if (!stats) return;
  const old = stats.querySelector('[data-stats-donut]');
  if (old) {
    const ring = donut(statusSegments(byStatus));
    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    [['x', '38'], ['y', '44'], ['text-anchor', 'middle'], ['font-size', '18'], ['font-weight', '500'], ['fill', 'var(--ink)'], ['font-family', 'Jost,sans-serif']].forEach(([k, v]) => text.setAttribute(k, v));
    text.textContent = `${total ? Math.round((100 * byStatus.done) / total) : 0}%`;
    ring.append(text);
    old.replaceChildren(ring);
  }
  Object.entries({ ...byStatus, late }).forEach(([key, n]) => {
    const node = stats.querySelector(`[data-stat="${key}"]`);
    if (node) node.textContent = String(n);
  });
  const card = stats.querySelector('[data-overdue-show]');
  if (card) {
    card.hidden = late === 0;
    stats.classList.toggle('stats--2', late === 0);
    if (late === 0 && main.hasAttribute('data-overdue')) setOverdue(main, false);
  }
}

function updateCounts(main) {
  const byStatus = Object.fromEntries(Object.keys(STATUSES).map((key) => [key, 0]));
  let late = 0;
  let total = 0;

  main.querySelectorAll('[data-dir]').forEach((section) => {
    const tasks = [...section.querySelectorAll('.dir__l > li')];
    const done = tasks.filter((li) => li.dataset.status === 'done').length;
    tasks.forEach((li) => {
      byStatus[li.dataset.status] = (byStatus[li.dataset.status] ?? 0) + 1;
      if (isLate(li)) late += 1;
    });
    total += tasks.length;
    const meta = section.querySelector('[data-dir-meta]');
    meta.title = `Готово ${done} из ${tasks.length}`;
    meta.querySelector('.bar i').style.width = `${tasks.length ? ((done / tasks.length) * 100).toFixed(2) : 0}%`;
    section.querySelector('[data-dir-count]').textContent = `${done}/${tasks.length}`;
  });
  main.querySelectorAll('.tree li:has(> details)').forEach(paintSubs);

  main.querySelector('[data-filter-count="all"]').textContent = String(total);
  Object.entries(byStatus).forEach(([status, n]) => {
    const node = main.querySelector(`[data-filter-count="${status}"]`);
    if (node) node.textContent = String(n);
  });
  updateStats(main, byStatus, total, late);

  const changed = main.querySelector('[data-when-changed]');
  if (changed) changed.textContent = 'только что';

  const navCount = document.querySelector('.nav-link[aria-current] .count');
  if (navCount) navCount.textContent = String(total);

  applyFilter(main);
}

function setOverdue(main, on) {
  main.toggleAttribute('data-overdue', on);
  const card = main.querySelector('[data-overdue-show]');
  if (card) {
    card.setAttribute('aria-pressed', String(on));
    card.querySelector('[data-overdue-text]').textContent = on ? 'Показать все задачи' : 'Показать список';
  }
  main.querySelectorAll('li[data-fresh]').forEach((li) => delete li.dataset.fresh);
  applyFilter(main);
}

function initOverdue(main) {
  main.querySelector('[data-overdue-show]')?.addEventListener('click', () => {
    const on = !main.hasAttribute('data-overdue');
    setOverdue(main, on);
    if (on) main.querySelector('[data-dirs]').scrollIntoView({ block: 'start', behavior: 'smooth' });
  });
}

// Вид «Колонки / Список»: в списке заметки и направления идут в одну колонку. Выбор помнит браузер.
function initView(main, dirs) {
  const KEY = 'office-proj-view';
  const seg = main.querySelector('[data-dir-view]');
  if (!seg) return;
  const set = (view) => {
    dirs.dataset.view = view;
    seg.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
  };
  set(store.get(KEY) === 'list' ? 'list' : 'cols');
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (!b) return;
    set(b.dataset.view);
    store.set(KEY, b.dataset.view);
  });
}

// Колонки направлений: левая и нижняя строка правой. Состав и порядок обоих списков уходят на сервер одним запросом после каждого
// изменения; запросы идут по очереди, при отказе страница возвращается к последнему принятому сервером состоянию, а
// поставленные в очередь запросы отменяются.
function initLayout(main, dirs, projectId) {
  store.set(`office-dirs-split-${projectId}`, null);
  const cols = [...dirs.querySelectorAll(':scope > .dcol')];
  const flat = () => [...dirs.querySelectorAll('.dcol > .dir')];
  const idsOf = (col) => [...col.querySelectorAll(':scope > .dir')].map((d) => Number(d.dataset.dir));
  const read = () => ({ left: idsOf(cols[0]), right: idsOf(cols[1]) });
  const key = (l) => `${l.left.join()}|${l.right.join()}`;
  const single = () => getComputedStyle(dirs).gridTemplateColumns.trim().split(/\s+/).length < 2;

  let good = read();
  let last = key(good);
  let epoch = 0;
  let queue = Promise.resolve();

  const paintSides = () => {
    flat().forEach((section) => {
      const label = section.querySelector('[data-dir-side-label]');
      if (label) label.textContent = section.parentElement === cols[1] ? 'В левую колонку' : 'В правую колонку';
    });
  };
  const restore = () => {
    const byId = new Map(flat().map((d) => [Number(d.dataset.dir), d]));
    const put = (col, list) => list.filter((id) => byId.has(id)).forEach((id) => { col.append(byId.get(id)); byId.delete(id); });
    put(cols[0], good.left);
    put(cols[1], good.right);
    byId.forEach((d) => cols[0].append(d));
    last = key(read());
    paintSides();
  };
  const commit = () => {
    paintSides();
    const now = read();
    if (key(now) === last) return;
    last = key(now);
    const mine = epoch;
    queue = queue.then(async () => {
      if (mine !== epoch) return;
      try {
        await api(`/projects/${projectId}/directions/layout`, { method: 'POST', body: now });
        good = now;
      } catch (err) {
        epoch += 1;
        restore();
        toast(err.message, 'error');
      }
    });
  };
  // Новое направление сервер ставит в конец левой колонки; удалённое (в архив) выпадает из точки возврата.
  const add = (section) => {
    cols[0].append(section);
    good = { left: [...good.left, Number(section.dataset.dir)], right: good.right };
    last = key(read());
    paintSides();
  };
  const forget = () => {
    const live = new Set(flat().map((d) => Number(d.dataset.dir)));
    good = { left: good.left.filter((id) => live.has(id)), right: good.right.filter((id) => live.has(id)) };
    last = key(read());
  };

  return { cols, flat, commit, add, forget, single };
}

function initDirections(main, dirs, projectId, tree, recount, layout) {
  const template = document.querySelector('[data-dir-template]');

  // Свёрнутые направления: запоминаются в браузере по проекту; без хранилища всё раскрыто.
  const storeKey = `office-dirs-collapsed-${projectId}`;
  const readCollapsed = () => {
    try {
      const raw = JSON.parse(store.get(storeKey) ?? '[]');
      return Array.isArray(raw) ? raw.map(String) : [];
    } catch {
      return [];
    }
  };
  const writeCollapsed = () => {
    const ids = [...dirs.querySelectorAll('[data-dir][data-collapsed]')].map((n) => n.dataset.dir);
    store.set(storeKey, ids.length ? JSON.stringify(ids) : null);
  };
  const setCollapsed = (section, collapsed) => {
    section.toggleAttribute('data-collapsed', collapsed);
    const button = section.querySelector('[data-dir-toggle]');
    const title = section.querySelector('[data-dir-title]').textContent;
    button.setAttribute('aria-expanded', String(!collapsed));
    button.setAttribute('aria-label', `${collapsed ? 'Развернуть' : 'Свернуть'} направление «${title}»`);
    button.title = collapsed ? 'Развернуть' : 'Свернуть';
  };
  const saved = new Set(readCollapsed());
  // У неявного «Общее» шапки нет: свернуть его нечем, поэтому свёрнутым оно не бывает (№ 719).
  dirs.querySelectorAll('[data-dir]:not([data-implicit])').forEach((section) => { if (saved.has(section.dataset.dir)) setCollapsed(section, true); });
  const target = location.hash.match(/^#d(\d+)$/);
  if (target && saved.has(target[1])) {
    setCollapsed(dirs.querySelector(`[data-dir="${target[1]}"]`), false);
    writeCollapsed();
  }
  dirs.addEventListener('click', (e) => {
    const head = e.target.closest('[data-dir-head]');
    if (!head || e.target.closest('[contenteditable]')) return;
    const section = head.closest('[data-dir]');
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

  // Между колонками направление переносится, пока колонки стоят рядом; в одном столбце (список, узкий экран) перенос
  // между ними — пункт меню «В правую / левую колонку» и стрелки ← / → на ручке: иначе место у границы двусмысленно.
  layout.cols.forEach((col) => {
    Sortable.create(col, {
      group: { name: 'dirs', put: () => !layout.single() },
      handle: '[data-dir-grip]',
      draggable: '.dir',
      animation: 180,
      ghostClass: 'is-ghost',
      fallbackOnBody: true,
      swapThreshold: 0.65,
      delay: 200,
      delayOnTouchOnly: true,
      touchStartThreshold: 8,
      onEnd: () => layout.commit(),
    });
  });

  // С клавиатуры на ручке: ↑ / ↓ — место в колонке, ← / → — другая колонка (с Alt и без).
  dirs.addEventListener('keydown', (e) => {
    const grip = e.target.closest?.('[data-dir-grip]');
    if (!grip || !e.key.startsWith('Arrow')) return;
    e.preventDefault();
    const section = grip.closest('[data-dir]');
    const col = section.parentElement;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      // На краю колонки ↑ / ↓ идут дальше по общему порядку: из начала правой колонки в конец левой и обратно.
      const up = e.key === 'ArrowUp';
      const sibling = up ? section.previousElementSibling : section.nextElementSibling;
      const index = layout.cols.indexOf(col);
      if (sibling) {
        if (up) sibling.before(section); else sibling.after(section);
      } else if (up && index === 1) {
        layout.cols[0].append(section);
      } else if (!up && index === 0) {
        layout.cols[1].prepend(section);
      } else {
        return;
      }
    } else {
      const index = layout.cols.indexOf(col);
      const to = layout.cols[e.key === 'ArrowRight' ? 1 : 0];
      if (to === col || (e.key === 'ArrowRight' && index === 1) || (e.key === 'ArrowLeft' && index === 0)) return;
      const at = [...col.children].indexOf(section);
      const ref = to.children[Math.min(at, to.children.length)] ?? null;
      to.insertBefore(section, ref);
    }
    grip.focus();
    layout.commit();
  });

  // Пункт меню направления: в конец другой колонки.
  dirs.addEventListener('click', (e) => {
    const item = e.target.closest('[data-dir-side]');
    if (!item) return;
    const section = item.closest('[data-dir]');
    item.closest('details').open = false;
    const to = section.parentElement === layout.cols[0] ? layout.cols[1] : layout.cols[0];
    to.append(section);
    layout.commit();
    toast(`Направление «${section.querySelector('[data-dir-title]').textContent}» перенесено в ${to === layout.cols[0] ? 'левую' : 'правую'} колонку.`);
  });

  const editors = new WeakMap();
  const editorFor = (section) => {
    if (!editors.has(section)) {
      const node = section.querySelector('[data-dir-title]');
      editors.set(section, editTitle(node, async (value) => {
        const saved = await api(`/nodes/${section.dataset.dir}`, { method: 'PATCH', body: { title: value } });
        relabel(section, saved.title);
        return saved.title;
      }, { temporary: true }));
    }
    return editors.get(section);
  };

  // Скрытие направления от клиентов: сервер возвращает свой флаг, стиль показывает значок у направления и у всех его задач.
  dirs.addEventListener('click', async (e) => {
    const toggle = e.target.closest('[data-dir-hide], [data-dir-show]');
    if (!toggle) return;
    const section = e.target.closest('[data-dir]');
    toggle.closest('details').open = false;
    const title = section.querySelector('[data-dir-title]').textContent;
    try {
      const node = await api(`/nodes/${section.dataset.dir}`, { method: 'PATCH', body: { client_hidden: toggle.hasAttribute('data-dir-hide') } });
      section.toggleAttribute('data-client-hidden', node.client_hidden);
      toast(node.client_hidden ? `Направление «${title}» скрыто от клиентов вместе с задачами.` : `Направление «${title}» снова видно клиентам.`);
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
        layout.forget();
        dirs.closest('main').querySelector('[data-dirs-empty]').hidden = layout.flat().length > 0;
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

  // Новое направление: пилюля внизу превращается в строку ввода, Enter добавляет и оставляет строку для следующего.
  const open = main.querySelector('[data-add-dir-open]');
  const addForm = main.querySelector('[data-add-dir]');
  const showForm = (on) => {
    addForm.hidden = !on;
    open.hidden = on;
    if (on) addForm.elements.title.focus(); else open.focus({ preventScroll: true });
  };
  open?.addEventListener('click', () => showForm(true));
  addForm?.addEventListener('focusout', () => {
    setTimeout(() => {
      if (addForm.contains(document.activeElement) || addForm.elements.title.value.trim() || addForm.hidden) return;
      addForm.hidden = true;
      open.hidden = false;
    }, 0);
  });
  addForm?.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    addForm.elements.title.value = '';
    showForm(false);
  });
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
      section.querySelector('.dir__n').id = `d${id}-title`;
      section.querySelector('[data-list]').dataset.parent = id;
      section.querySelector('[data-list]').id = `d${id}-list`;
      section.querySelector('[data-dir-toggle]').setAttribute('aria-controls', `d${id}-list`);
      section.querySelector('form[data-add]').dataset.parent = id;
      relabel(section, node.title);
      // Второе направление: «Общее» с задачами без направления получает шапку (№ 719).
      const implicit = dirs.querySelector('[data-dir][data-implicit]');
      if (implicit) {
        implicit.removeAttribute('data-implicit');
        toast(`Задачи без направления теперь в направлении «${implicit.querySelector('[data-dir-title]').textContent}». Его можно переименовать.`, 'info');
      }
      // На сервере направление встаёт последним в левой колонке.
      layout.add(section);
      tree.bindList(section.querySelector('[data-list]'));
      main.querySelector('[data-dirs-empty]').hidden = true;
      input.value = '';
      recount();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      input.disabled = false;
      input.focus();
    }
  });
}

function relabel(section, title) {
  section.querySelector('[data-dir-title]').textContent = title;
  section.querySelector('details > summary').setAttribute('aria-label', `Действия с направлением «${title}»`);
  section.querySelector('[data-dir-grip]').setAttribute('aria-label', `Порядок направления «${title}»: Alt + ↑ / ↓, Alt + ← / →`);
  const collapsed = section.hasAttribute('data-collapsed');
  section.querySelector('[data-dir-toggle]').setAttribute('aria-label', `${collapsed ? 'Развернуть' : 'Свернуть'} направление «${title}»`);
  section.querySelector('form[data-add] input').setAttribute('aria-label', `Новая задача в направлении «${title}»`);
}

// «В календаре» вместо «Запланировать»: первое состояние рисует сервер, после смены блоков список перечитывается.
function initPlannedLinks(main) {
  const refresh = async () => {
    const data = await loadPlanned();
    if (data) syncPlanned(main, data, { button: '[data-row-plan]', title: (li) => li.querySelector('[data-title]')?.textContent.trim() ?? '' });
  };
  document.addEventListener(BLOCKS_EVENT, refresh);
}

// Меню «…» строки: закрепить, в чек-лист проекта, добавить подзадачу, в архив.
function initRowMenu(main, tree) {
  main.addEventListener('click', (e) => {
    const planBtn = e.target.closest('[data-row-plan]');
    if (planBtn) {
      e.preventDefault();
      const li = planBtn.closest('li[data-id]');
      planTask({
        id: Number(li.dataset.id),
        title: li.querySelector('[data-title]').textContent.trim(),
        project: main.querySelector('[data-edit-title]')?.textContent.trim() ?? '',
        source: 'project',
        button: planBtn,
      });
      return;
    }
    const button = e.target.closest('[data-row-menu]');
    if (!button) return;
    e.preventDefault();
    const li = button.closest('li[data-id]');
    const id = Number(li.dataset.id);
    const title = li.querySelector('[data-title]').textContent.trim();
    const pinned = tree.isPinned(li);
    openMenu(button, [
      { icon: 'pin', label: pinned ? 'Открепить' : 'Закрепить', run: () => tree.setNode(li, { pinned: !pinned }) },
      ...(document.body.classList.contains('checklist-off') ? [] : [{ icon: 'list', label: 'В чек-лист проекта', run: () => document.dispatchEvent(new CustomEvent('office:to-checklist', { detail: { id, title } })) }]),
      { icon: 'plus', label: 'Добавить подзадачу', run: async () => {
        const node = await addSubtask(id);
        if (node) tree.addChild(li, node);
      } },
      '-',
      { icon: 'archive', label: 'В архив', danger: true, run: () => tree.archiveLi(li) },
    ], { label: `Действия с задачей «${title}»` });
  });
}

// «Новая задача» живёт в меню направления: переводит фокус в строку ввода внизу карточки.
function initNewTask(main) {
  main.addEventListener('click', (e) => {
    const item = e.target.closest('[data-task-new]');
    if (!item) return;
    const section = item.closest('[data-dir]');
    item.closest('details').open = false;
    section.dispatchEvent(new CustomEvent('office:expand-dir', { bubbles: true }));
    section.querySelector('form[data-add] input').focus();
  });
}

// Раскрытые подзадачи помнятся по проекту.
function initOpenState(main, projectId) {
  const key = `office-subs-open-${projectId}`;
  let open = new Set();
  try {
    const raw = JSON.parse(store.get(key) ?? '[]');
    if (Array.isArray(raw)) open = new Set(raw.map(String));
  } catch {
    open = new Set();
  }
  main.querySelectorAll('details.tnode').forEach((d) => { if (open.has(d.parentElement.dataset.id)) d.open = true; });
  main.addEventListener('toggle', (e) => {
    const d = e.target;
    if (!d.matches?.('details.tnode')) return;
    const id = d.parentElement.dataset.id;
    if (d.open) open.add(id); else open.delete(id);
    store.set(key, open.size ? JSON.stringify([...open]) : null);
  }, true);
}
