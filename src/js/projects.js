import Sortable from 'sortablejs/modular/sortable.core.esm.js';
import { api } from './api.js';
import { initColumnChecklists } from './column.js';
import { initStatusMenu, openStatusMenu } from './status-menu.js';
import { toast } from './toast.js';
import { STATUSES, FLAGS, flagMark, statusSegments, count, icon } from './text.js';
import { initHomeTree } from './home-tree.js';
import { donut } from './home-today.js';
import { parseOpen, setOpen } from './home-state.js';
import { planTask } from './plan-task.js';

// «Все проекты»: фильтры, сортировка, вид и свёрнутые группы применяются к готовой разметке сервера (DESIGN, «Все проекты»).
// Выбор вида, сортировки и свёрнутые группы помнит браузер; раскрытые проекты и свёрнутые направления — прежние ключи главной.
const VIEW_KEY = 'office-pj-view';
const SORT_KEY = 'office-pj-sort';
const FOLD_KEY = 'office-pj-fold';
const SORTS = { manual: 'По умолчанию', name: 'По названию', due: 'По сроку', ready: 'По готовности', status: 'По статусу' };
const ORDER = { deadline: 0, in_progress: 1, queued: 2, paused: 3, none: 4, done: 5 };

const read = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Хранилище недоступно: выбор живёт до закрытия страницы.
  }
};

// Значок свёрнутой группы: часы (просроченные задачи) или сообщение (новые), число рядом.
function groupBadge(kind, n) {
  const late = kind === 'late';
  const label = `${late ? 'Просрочено задач' : 'Новых сообщений'}: ${n}`;
  const badge = document.createElement('span');
  badge.className = `hbadge hbadge--${kind}`;
  badge.setAttribute('role', 'img');
  badge.setAttribute('aria-label', label);
  badge.title = label;
  badge.append(icon(late ? 'clock' : 'message'), String(n));
  return badge;
}

export function initProjects() {
  const create = initCreate();
  initProjectRows({ onChange: () => { apply(); stats(); } });
  const tree = initHomeTree(document.getElementById('main'), { pills: true, deferRestore: true, today: document.getElementById('pjs')?.dataset.today ?? '' });
  const column = document.querySelector('[data-column-checklists]');
  if (column) initColumnChecklists(column);

  const root = document.getElementById('pjs');
  const sections = [...root.querySelectorAll('.pjg')];
  const st = {
    g: 'all',
    s: 'all',
    att: null,
    view: read(VIEW_KEY) === 'list' ? 'list' : 'cards',
    sort: Object.hasOwn(SORTS, read(SORT_KEY)) ? read(SORT_KEY) : 'manual',
  };
  let folded = new Set(parseOpen(read(FOLD_KEY)));

  const items = (sec) => [...sec.querySelectorAll(':scope > .pjg__l > .pj[data-id]')];
  const num = (li, key) => (li.dataset[key] === '' || li.dataset[key] === undefined ? null : Number(li.dataset[key]));
  const ATT = {
    late: (li) => Number(li.dataset.late) > 0 && li.dataset.color !== 'done',
    new: (li) => Number(li.dataset.unread) > 0,
    soon: (li) => num(li, 'left') !== null && num(li, 'left') <= 14 && li.dataset.color !== 'done',
  };
  const CMP = {
    manual: (a, b) => Number(a.dataset.order) - Number(b.dataset.order),
    name: (a, b) => a.dataset.name.localeCompare(b.dataset.name, 'ru'),
    due: (a, b) => (num(a, 'left') ?? 1e9) - (num(b, 'left') ?? 1e9),
    ready: (a, b) => pct(b) - pct(a),
    status: (a, b) => ORDER[a.dataset.color] - ORDER[b.dataset.color],
  };
  const pct = (li) => (Number(li.dataset.total) ? Number(li.dataset.done) / Number(li.dataset.total) : 0);

  function apply() {
    root.dataset.view = st.view;
    root.dataset.sort = st.sort;
    const filtered = st.s !== 'all' || st.att !== null;
    let shown = 0;
    sections.forEach((sec) => {
      const list = sec.querySelector(':scope > .pjg__l');
      const rows = items(sec).sort((a, b) => CMP[st.sort](a, b) || CMP.manual(a, b));
      const add = list.querySelector(':scope > .pj--add');
      let any = false;
      const same = rows.every((li, i) => li === items(sec)[i]);
      rows.forEach((li) => {
        const ok = (st.g === 'all' || sec.dataset.g === st.g) && (st.s === 'all' || li.dataset.color === st.s) && (!st.att || ATT[st.att](li));
        li.hidden = !ok;
        any ||= ok;
        if (ok) shown += 1;
        if (!same) list.insertBefore(li, add);
      });
      if (add) add.hidden = filtered;
      sec.hidden = !any;
      const fold = folded.has(Number(sec.dataset.g));
      sec.toggleAttribute('data-folded', fold);
      sec.querySelector('.pjg__tg').setAttribute('aria-expanded', String(!fold));
      list.hidden = fold;
    });
    root.querySelector('[data-pj-empty]').hidden = shown > 0 || !sections.length;
    document.querySelectorAll('[data-pj-groups] [data-g]').forEach((b) => (b.dataset.g === st.g ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')));
    document.querySelectorAll('[data-pj-status] [data-s]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.s === st.s)));
    document.querySelectorAll('[data-pj-view] [data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === st.view)));
    document.querySelectorAll('[data-att]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.att === st.att)));
    const label = document.querySelector('[data-sort-label]');
    label.textContent = st.sort === 'manual' ? 'Сортировка' : `Сортировка: ${SORTS[st.sort].replace(/^По /, 'по ')}`;
    document.querySelector('[data-sort-menu] > summary').setAttribute('aria-label', `Сортировка: ${SORTS[st.sort]}. Изменить`);
    document.querySelectorAll('[data-sort]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.sort === st.sort)));
    tabsMore();
  }

  // Статистика внизу: кольцо и число по статусам пересчитываются при смене цвета проекта; «Ближайшие сроки» убирают готовый.
  function stats() {
    const counts = Object.fromEntries(Object.keys(STATUSES).map((key) => [key, 0]));
    root.querySelectorAll('.pj[data-id]').forEach((li) => { counts[li.dataset.color] += 1; });
    const total = Object.values(counts).reduce((a, n) => a + n, 0);
    const old = document.querySelector('.stats--pj .donut');
    if (old) {
      const next = donut(statusSegments(counts));
      const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      [['x', '38'], ['y', '44'], ['text-anchor', 'middle'], ['font-size', '18'], ['font-weight', '500'], ['fill', 'var(--ink)'], ['font-family', 'Jost,sans-serif']].forEach(([k, v]) => text.setAttribute(k, v));
      text.textContent = String(total);
      next.append(text);
      old.replaceWith(next);
    }
    document.querySelectorAll('.stats--pj .lg li').forEach((li) => {
      const key = li.querySelector('.st-dot')?.dataset.status;
      if (key in counts) li.querySelector('b').textContent = String(counts[key]);
    });
    const live = [...root.querySelectorAll('.pj[data-id]:not([data-color="done"])')];
    const lateBtn = document.querySelector('[data-att="late"]');
    if (lateBtn) {
      const n = live.reduce((a, li) => a + Number(li.dataset.late), 0);
      lateBtn.querySelector('b').textContent = String(n);
      lateBtn.setAttribute('aria-label', `Просрочено: ${n}`);
      lateBtn.disabled = n === 0 && st.att !== 'late';
    }
    sections.forEach((sec) => {
      const rows = items(sec);
      const late = rows.filter((li) => li.dataset.color !== 'done').reduce((a, li) => a + Number(li.dataset.late), 0);
      const unread = rows.reduce((a, li) => a + Number(li.dataset.unread), 0);
      sec.querySelector('.pjg__sg')?.replaceChildren(...[['late', late], ['new', unread]].filter(([, n]) => n > 0).map(([kind, n]) => groupBadge(kind, n)));
    });
    const soon = root.querySelectorAll('.pj[data-id]:not([data-color="done"])');
    const soonBtn = document.querySelector('[data-att="soon"]');
    if (soonBtn) {
      const n = [...soon].filter((li) => ATT.soon(li)).length;
      soonBtn.querySelector('b').textContent = String(n);
      soonBtn.setAttribute('aria-label', `Срок в ближайшие 2 недели: ${n}`);
      soonBtn.disabled = n === 0 && st.att !== 'soon';
    }
    document.querySelectorAll('.stats--pj .near li[data-id]').forEach((li) => {
      const row = root.querySelector(`.pj[data-id="${li.dataset.id}"]`);
      if (row) {
        li.hidden = row.dataset.color === 'done';
        li.querySelector('.st-dot').dataset.status = row.dataset.color;
      }
    });
  }

  const tabs = document.querySelector('[data-pj-groups]');
  function tabsMore() {
    tabs.toggleAttribute('data-more', tabs.scrollLeft + tabs.clientWidth < tabs.scrollWidth - 2);
  }
  tabs.addEventListener('scroll', tabsMore, { passive: true });
  addEventListener('resize', tabsMore);

  tabs.addEventListener('click', (e) => {
    const b = e.target.closest('[data-g]');
    if (!b) return;
    st.g = b.dataset.g;
    apply();
  });
  document.querySelector('[data-pj-status]').addEventListener('click', (e) => {
    const b = e.target.closest('[data-s]');
    if (!b) return;
    st.s = b.dataset.s;
    apply();
  });
  document.querySelector('[data-pj-view]').addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (!b) return;
    st.view = b.dataset.view;
    write(VIEW_KEY, st.view);
    apply();
    if (st.view === 'list') tree.restore();
  });
  const sortMenu = document.querySelector('[data-sort-menu]');
  sortMenu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sort]');
    if (!b) return;
    st.sort = b.dataset.sort;
    write(SORT_KEY, st.sort);
    sortMenu.open = false;
    apply();
  });
  document.getElementById('att').addEventListener('click', (e) => {
    const b = e.target.closest('[data-att]');
    if (!b || b.disabled) return;
    st.att = st.att === b.dataset.att ? null : b.dataset.att;
    apply();
  });

  root.addEventListener('click', (e) => {
    const toggle = e.target.closest('.pjg__tg');
    if (!toggle) return;
    const id = Number(toggle.closest('.pjg').dataset.g);
    folded = new Set(setOpen([...folded], id, !folded.has(id)));
    write(FOLD_KEY, JSON.stringify([...folded]));
    apply();
  });

  initProjectOrder(() => st.sort === 'manual');
  apply();
  if (st.view === 'list') tree.restore();

  document.addEventListener('click', (e) => {
    const open = e.target.closest('[data-np-open]');
    if (open) create.open(open.dataset.g);
  });
  if (location.hash === '#new-project') {
    history.replaceState(null, '', location.pathname + location.search);
    create.open();
  }
}

// Окно «Новый проект»: название и группа; группа, из которой окно открыто, выбрана заранее.
function initCreate() {
  const dialog = document.querySelector('[data-new-project]');
  const form = dialog?.querySelector('form');
  const none = { open() {} };
  if (!dialog || !form) return none;
  const title = form.elements.title;
  const msg = form.querySelector('[data-form-msg]');

  dialog.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) dialog.close();
  });
  dialog.addEventListener('close', () => {
    form.reset();
    if (msg) msg.hidden = true;
  });
  if (!title) return { open: () => dialog.showModal() };

  const show = (text) => {
    msg.textContent = text;
    msg.hidden = !text;
  };
  const button = form.querySelector('[type="submit"]');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const value = title.value.trim();
    if (!value) {
      show('Введи название проекта.');
      title.focus();
      return;
    }
    const group = form.querySelector('input[name="group_id"]:checked');
    button.disabled = true;
    show('');
    try {
      const project = await api('/projects', { method: 'POST', body: { title: value, group_id: Number(group?.value) } });
      location.assign(project.url);
    } catch (err) {
      show(err.message);
      button.disabled = false;
    }
  });

  return {
    open(groupId) {
      const pick = groupId ? form.querySelector(`input[name="group_id"][value="${CSS.escape(groupId)}"]`) : null;
      if (pick) pick.checked = true;
      dialog.showModal();
      title.focus();
    },
  };
}

// Строка проекта: <li data-id data-color data-flag data-title>. Кнопка цвета и кнопка метки открывают общее меню страницы.
export function initProjectRows({ onChange = () => {} } = {}) {
  initStatusMenu();
  const main = document.getElementById('main');
  if (!main) return;

  const apply = (li, { color, flag }) => {
    if (color) {
      li.dataset.color = color;
      const btn = li.querySelector('[data-color-btn]');
      btn.querySelector('.st-dot').dataset.status = color;
      btn.setAttribute('aria-label', `Цвет проекта «${li.dataset.title}»: ${STATUSES[color]}. Изменить`);
      btn.title = STATUSES[color];
    }
    if (flag) {
      li.dataset.flag = flag;
      const slot = li.querySelector('[data-flag-slot]');
      slot.replaceChildren(flagMark(flag));
      slot.setAttribute('aria-label', `Метка проекта «${li.dataset.title}»: ${FLAGS[flag]}. Изменить`);
      slot.title = FLAGS[flag];
    }
    onChange(li);
  };

  const save = async (li, pick) => {
    const prev = { color: li.dataset.color, flag: li.dataset.flag };
    apply(li, pick);
    try {
      apply(li, await api(`/nodes/${li.dataset.id}`, { method: 'PATCH', body: pick }));
    } catch (err) {
      apply(li, prev);
      toast(err.message, 'error');
    }
  };

  // Задача и подзадача в списке: статус меняется тем же маршрутом, что на странице проекта и задачи (PATCH /nodes/{id}).
  // Просроченная задача проекта (`data-overdue-task`) считается в «просрочено» проекта, пока она не «Готово».
  const applyTask = (li, status) => {
    const was = li.dataset.status;
    li.dataset.status = status;
    const btn = li.querySelector(':scope > .ptree__row > [data-tree-status]');
    btn.querySelector('.st-dot').dataset.status = status;
    btn.setAttribute('aria-label', `Статус «${btn.closest('.ptree__row').querySelector('.ptree__link').textContent}»: ${STATUSES[status]}. Изменить`);
    btn.title = STATUSES[status];
    const project = li.closest('.pj[data-id]');
    if (li.hasAttribute('data-overdue-task') && project && (was === 'done') !== (status === 'done')) {
      const n = Math.max(0, Number(project.dataset.late) + (status === 'done' ? -1 : 1));
      project.dataset.late = String(n);
      const pill = project.querySelector('[data-late-pill]');
      pill.hidden = n === 0;
      pill.querySelector('.v-card').textContent = String(n);
      pill.querySelector('.v-list').textContent = count(Math.max(1, n), 'просрочена', 'просрочены', 'просрочено');
    }
    onChange(project);
  };

  const saveTask = async (li, status) => {
    const prev = li.dataset.status;
    if (status === prev) return;
    applyTask(li, status);
    try {
      const node = await api(`/nodes/${li.dataset.id}`, { method: 'PATCH', body: { status } });
      if (node.status && node.status !== status) applyTask(li, node.status);
    } catch (err) {
      applyTask(li, prev);
      toast(err.message, 'error');
    }
  };

  // Метка задачи и подзадачи: то же меню и тот же маршрут, что на странице проекта и задачи; сразу на экране, при ошибке возврат.
  const applyFlag = (li, flag) => {
    li.dataset.flag = flag;
    const btn = li.querySelector(':scope > .ptree__row > [data-tree-flag]');
    const title = li.querySelector(':scope > .ptree__row > .ptree__link').textContent;
    btn.replaceChildren(flagMark(flag));
    btn.setAttribute('aria-label', `Метка «${title}»: ${FLAGS[flag]}. Изменить`);
    btn.title = FLAGS[flag];
  };

  const saveFlag = async (li, flag) => {
    const prev = li.dataset.flag;
    if (flag === prev) return;
    applyFlag(li, flag);
    try {
      const node = await api(`/nodes/${li.dataset.id}`, { method: 'PATCH', body: { flag } });
      if (node.flag && node.flag !== flag) applyFlag(li, node.flag);
    } catch (err) {
      applyFlag(li, prev);
      toast(err.message, 'error');
    }
  };

  const plan = (li, button) => planTask({
    id: Number(li.dataset.id),
    title: li.querySelector(':scope > .ptree__row > .ptree__link').textContent.trim(),
    project: li.closest('.pj[data-id]')?.dataset.title ?? '',
    source: 'projects',
    button,
  });

  main.addEventListener('click', (e) => {
    const planBtn = e.target.closest('[data-tree-plan]');
    if (planBtn) {
      plan(planBtn.closest('li[data-id]'), planBtn);
      return;
    }
    const treeFlag = e.target.closest('[data-tree-flag]');
    if (treeFlag) {
      const li = treeFlag.closest('li[data-id]');
      openStatusMenu(treeFlag, { flag: li.dataset.flag }, (pick) => saveFlag(li, pick.flag), { statuses: false });
      return;
    }
    const taskBtn = e.target.closest('[data-tree-status]');
    if (taskBtn) {
      const li = taskBtn.closest('li[data-id]');
      openStatusMenu(taskBtn, { status: li.dataset.status }, (pick) => saveTask(li, pick.status), { flags: false });
      return;
    }
    const colorBtn = e.target.closest('[data-color-btn]');
    if (colorBtn) {
      const li = colorBtn.closest('li[data-id]');
      openStatusMenu(colorBtn, { status: li.dataset.color }, (pick) => save(li, { color: pick.status }), { flags: false, label: 'Цвет проекта' });
      return;
    }
    const flagBtn = e.target.closest('[data-flag-btn]');
    if (flagBtn) {
      const li = flagBtn.closest('li[data-id]');
      openStatusMenu(flagBtn, { flag: li.dataset.flag }, (pick) => save(li, { flag: pick.flag }), { statuses: false });
    }
  });
}

// Ручной порядок проектов внутри группы (DECISIONS № 385): ручка, касание с задержкой, Alt + ↑ / ↓ в строке или карточке.
// Работает при сортировке «По умолчанию». На сервер уходит весь список группы; при отказе проект возвращается на место.
function initProjectOrder(enabled) {
  const main = document.getElementById('main');
  if (!main) return;
  let queue = Promise.resolve();

  const syncPanel = (group, ids) => {
    const box = document.querySelector(`[data-nav-group="${group}"]`);
    if (!box) return;
    for (const id of ids) {
      const a = box.querySelector(`[data-nav-project="${id}"]`);
      if (a) box.append(a);
    }
  };

  const renumber = (list) => {
    [...list.querySelectorAll(':scope > .pj[data-id]')].forEach((li, i) => { li.dataset.order = String(i); });
  };

  const send = (list, revert) => {
    const group = Number(list.closest('.pjg').dataset.g);
    const ids = [...list.querySelectorAll(':scope > .pj[data-id]')].map((li) => Number(li.dataset.id));
    queue = queue.then(async () => {
      try {
        await api('/projects/reorder', { method: 'POST', body: { group_id: group, ids } });
        syncPanel(group, ids);
        renumber(list);
      } catch (err) {
        revert();
        toast(err.message, 'error');
      }
    });
  };

  main.querySelectorAll('.pjg > .pjg__l').forEach((list) => {
    let next = null;
    Sortable.create(list, {
      handle: '[data-project-grip]',
      draggable: '.pj[data-id]',
      filter: '.pj--add',
      animation: 180,
      ghostClass: 'is-ghost',
      dragClass: 'is-drag',
      delay: 200,
      delayOnTouchOnly: true,
      onMove: (e) => !e.related.classList.contains('pj--add'),
      onStart: (e) => {
        next = e.item.nextElementSibling;
      },
      onEnd: (e) => {
        if (e.oldIndex === e.newIndex) return;
        const back = next;
        send(list, () => list.insertBefore(e.item, back));
      },
    });
  });

  const visible = (li, dir) => {
    let n = dir < 0 ? li.previousElementSibling : li.nextElementSibling;
    while (n && (n.hidden || !n.matches('.pj[data-id]'))) n = dir < 0 ? n.previousElementSibling : n.nextElementSibling;
    return n;
  };

  main.addEventListener('keydown', (e) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || !enabled() || e.target.closest?.('.ptree')) return;
    const li = e.target.closest?.('.pj[data-id]');
    const list = li?.parentElement;
    if (!list?.matches('.pjg > .pjg__l')) return;
    e.preventDefault();
    const up = e.key === 'ArrowUp';
    const sibling = visible(li, up ? -1 : 1);
    if (!sibling) return;
    const back = li.nextElementSibling;
    if (up) sibling.before(li); else sibling.after(li);
    e.target.focus();
    send(list, () => list.insertBefore(li, back));
  });
}
