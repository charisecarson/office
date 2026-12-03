import { api, BLOCKS_EVENT } from './api.js';
import { STATUSES, FLAGS, icon, flagMark } from './text.js';
import { loadPlanned, plannedLink, syncPlanned } from './planned-link.js';
import { OPEN_KEY, FOLD_KEY, parseOpen, setOpen } from './home-state.js';

// Дерево проекта на главной: «направление → задача → подзадача», подгружается при первом раскрытии (DECISIONS № 386).
// Архивное и скрытое от клиента отсекает сервер (GET /projects/{id}/tree); у владелицы скрытое помечено значком.

const readList = (key) => {
  try {
    return parseOpen(localStorage.getItem(key));
  } catch {
    return [];
  }
};

const writeList = (key, list) => {
  try {
    if (list.length) localStorage.setItem(key, JSON.stringify(list)); else localStorage.removeItem(key);
  } catch {
    // Хранилище недоступно: состояние живёт до закрытия страницы.
  }
};

const readOpen = () => readList(OPEN_KEY);
const writeOpen = (list) => writeList(OPEN_KEY, list);

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const hideMark = () => {
  const mark = el('span', 'hide-mark');
  mark.setAttribute('role', 'img');
  mark.setAttribute('aria-label', 'Скрыто от клиентов');
  mark.title = 'Скрыто от клиентов';
  mark.append(icon('eye-off', 'icon--sm'));
  return mark;
};

const link = (node, className) => {
  const a = el('a', className, node.title);
  a.href = node.url;
  return a;
};

const unreadOf = (node) => Number(node.comments?.unread || 0) + Number(node.comments?.below || 0);

const wordNew = (n) => (n % 10 === 1 && n % 100 !== 11 ? 'новый' : 'новых');

// Пилюля «N новых» у задачи и у свёрнутого направления (экран «Все проекты»); у клиента её нет.
function newPill(n) {
  const pill = el('span', 'newc');
  pill.title = `Непрочитанных комментариев: ${n}`;
  pill.append(icon('message'), `${n} ${wordNew(n)}`);
  return pill;
}

// Сигнал «срок просрочен» у задачи и подзадачи (вид списка «Все проекты»): календарь и слово без числа дней.
function overdueMark(task) {
  const mark = el('span', 'due is-late');
  mark.title = `Срок: ${task.due_on}`;
  mark.append(icon('calendar'), 'просрочено');
  return mark;
}

// Метка задачи и подзадачи в виде «Список»: кнопка открывает меню метки; без метки видно только «Метка» при наведении или фокусе.
function flagButton(task) {
  const flag = task.flag && FLAGS[task.flag] ? task.flag : 'none';
  const btn = el('button', 'ptree__flag');
  btn.type = 'button';
  btn.dataset.treeFlag = '';
  btn.setAttribute('aria-haspopup', 'menu');
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-label', `Метка «${task.title}»: ${FLAGS[flag]}. Изменить`);
  btn.title = FLAGS[flag];
  btn.append(flagMark(flag));
  return btn;
}

// «Запланировать»: пилюля после названия, метки и сигналов, видна при наведении на строку и при фокусе (на телефоне всегда, значком).
function planButton(task) {
  const btn = el('button', 'ptree__plan');
  btn.type = 'button';
  btn.dataset.treePlan = '';
  btn.setAttribute('aria-label', `Запланировать «${task.title}»`);
  btn.append(icon('calendar'), el('span', 'ptree__plan-t', 'Запланировать'));
  return [btn, plannedLink('ptree__plan')];
}

const foldTitle = (kind, title, folded) => `${folded ? 'Развернуть' : 'Свернуть'} ${kind} «${title}»`;

function setTaskFolded(li, folded) {
  li.toggleAttribute('data-folded', folded);
  const button = li.querySelector(':scope > .ptree__row > [data-task-fold]');
  if (!button) return;
  const title = li.querySelector(':scope > .ptree__row > .ptree__link').textContent;
  button.setAttribute('aria-expanded', String(!folded));
  button.setAttribute('aria-label', foldTitle('задачу', title, folded));
  button.title = folded ? 'Развернуть' : 'Свернуть';
}

function statusButton(task) {
  const btn = el('button', 'st-btn');
  btn.type = 'button';
  btn.dataset.treeStatus = '';
  btn.setAttribute('aria-haspopup', 'menu');
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-label', `Статус «${task.title}»: ${STATUSES[task.status] ?? STATUSES.none}. Изменить`);
  btn.title = STATUSES[task.status] ?? STATUSES.none;
  const dot = el('span', 'st-dot');
  dot.dataset.status = task.status ?? 'none';
  btn.append(dot);
  return btn;
}

// list — вид «Список» экрана «Все проекты» (владелица): строки по уровням, кнопка статуса, сворачивание задач с подзадачами, сигналы.
// shift — на сколько уровней сдвинуть отступ влево (задачи неявного «Общее» стоят сразу под проектом).
function taskList(tasks, pills, list, level = 2, folded = [], shift = 0) {
  const ul = el('ul', 'ptree__list');
  for (const task of tasks) {
    const li = el('li', 'ptree__task');
    li.dataset.id = task.id;
    if (task.client_hidden) li.dataset.clientHidden = '';
    const row = el('div', 'ptree__row');
    if (list) {
      const kids = task.children?.length > 0;
      li.dataset.status = task.status ?? 'none';
      li.dataset.flag = task.flag && FLAGS[task.flag] ? task.flag : 'none';
      if (task.due_on && level === 2 && task.due_on < list.today) li.dataset.overdueTask = '';
      row.style.setProperty('--lvl', String(level - shift));
      if (kids) {
        const fold = el('button', 'ex');
        fold.type = 'button';
        fold.dataset.taskFold = '';
        fold.setAttribute('aria-controls', `ptree-t${task.id}`);
        fold.append(icon('chev-down', 'icon--sm'));
        row.append(fold);
      } else {
        row.append(el('span', 'ex ex--ph'));
      }
      row.append(statusButton(task), link(task, 'ptree__link'));
      row.append(flagButton(task));
      if (task.due_on && task.due_on < list.today) row.append(overdueMark(task));
    } else {
      const dot = el('span', 'st-dot');
      dot.dataset.status = task.status;
      dot.setAttribute('role', 'img');
      dot.setAttribute('aria-label', STATUSES[task.status] ?? STATUSES.none);
      dot.title = STATUSES[task.status] ?? STATUSES.none;
      row.append(dot, link(task, 'ptree__link'));
      if (task.flag && task.flag !== 'none') row.append(flagMark(task.flag));
    }
    row.append(hideMark());
    if (pills && unreadOf(task) > 0) row.append(newPill(unreadOf(task)));
    if (list) row.append(...planButton(task));
    li.append(row);
    if (task.children?.length) {
      const sub = taskList(task.children, pills, list, level + 1, folded, shift);
      if (list) {
        sub.id = `ptree-t${task.id}`;
        li.append(sub);
        setTaskFolded(li, folded.includes(Number(task.id)));
      } else {
        li.append(sub);
      }
    }
    ul.append(li);
  }
  return ul;
}

const foldLabel = (title, folded) => `${folded ? 'Развернуть' : 'Свернуть'} направление «${title}»`;

const setFolded = (section, folded) => {
  section.toggleAttribute('data-folded', folded);
  const button = section.querySelector('[data-dir-fold]');
  const title = section.querySelector('.ptree__dir-title').textContent;
  button.setAttribute('aria-expanded', String(!folded));
  button.setAttribute('aria-label', foldLabel(title, folded));
  button.title = folded ? 'Развернуть' : 'Свернуть';
};

export function renderTree(directions, folded = [], pills = false, list = null) {
  const withTasks = directions.filter((d) => d.children?.length);
  if (!withTasks.length) return el('p', 'ptree__note', 'Задач пока нет.');
  const frag = document.createDocumentFragment();
  for (const dir of withTasks) {
    const section = el('section', 'ptree__dir');
    section.dataset.dir = dir.id;
    if (dir.client_hidden) section.dataset.clientHidden = '';
    // Неявное «Общее» (№ 719): без шапки и свёртки, задачи сразу под проектом.
    if (dir.implicit) {
      section.dataset.implicit = '';
      section.append(taskList(dir.children, pills, list, 2, folded, 1));
      frag.append(section);
      continue;
    }
    const head = el('div', 'ptree__head');
    const fold = el('button', list ? 'ex ptree__fold' : 'icon-btn icon-btn--sm ptree__fold');
    fold.type = 'button';
    fold.dataset.dirFold = '';
    fold.setAttribute('aria-controls', `ptree-d${dir.id}`);
    fold.append(icon('chev-down', 'icon--sm'));
    if (list) {
      // У направления на сайте нет статуса: на месте точки пустой блок, чтобы названия стояли на одной вертикали.
      head.style.setProperty('--lvl', '1');
      head.append(fold, el('span', 'ex ex--ph ex--st'), link(dir, 'ptree__dir-title'), hideMark());
    } else {
      head.append(fold, link(dir, 'ptree__dir-title'), el('span', 'ptree__count', String(dir.children.length)), hideMark());
    }
    const unread = dir.children.reduce((a, t) => a + unreadOf(t), 0);
    if (pills && unread > 0) {
      const wrap = el('span', 'ptree__nw');
      wrap.append(newPill(unread));
      head.append(wrap);
    }
    const tasks = taskList(dir.children, pills, list, 2, folded);
    tasks.id = `ptree-d${dir.id}`;
    section.append(head, tasks);
    setFolded(section, folded.includes(Number(dir.id)));
    frag.append(section);
  }
  return frag;
}

export function initHomeTree(root = document.getElementById('main'), { pills = false, deferRestore = false, today = '' } = {}) {
  const list = today ? { today } : null;
  if (!root) return { restore() {} };
  const state = new WeakMap(); // li → 'loading' | 'done'
  let planned = null;
  const planOpts = { button: '[data-tree-plan]', title: (li) => li.querySelector(':scope > .ptree__row > .ptree__link')?.textContent.trim() ?? '' };
  const refreshPlanned = async () => {
    const data = await loadPlanned();
    if (!data) return;
    planned = data;
    syncPlanned(root, planned, planOpts);
  };
  if (list) {
    refreshPlanned();
    document.addEventListener(BLOCKS_EVENT, refreshPlanned);
  }

  const boxOf = (li) => li.querySelector(':scope > [data-ptree]');
  const toggleOf = (li) => li.querySelector('[data-tree-toggle]');

  const load = async (li) => {
    if (state.has(li)) return;
    const box = boxOf(li);
    state.set(li, 'loading');
    box.setAttribute('aria-busy', 'true');
    box.replaceChildren(el('p', 'ptree__note', 'Загрузка…'));
    try {
      const data = await api(`/projects/${li.dataset.id}/tree`);
      box.replaceChildren(renderTree(data.directions ?? [], readList(FOLD_KEY), pills, list));
      state.set(li, 'done');
      if (planned) syncPlanned(box, planned, planOpts);
    } catch (err) {
      state.delete(li);
      const note = el('p', 'ptree__note ptree__note--error', `${err.message} `);
      const retry = el('button', 'text-link', 'Повторить');
      retry.type = 'button';
      retry.addEventListener('click', () => load(li));
      note.append(retry);
      box.replaceChildren(note);
      // Проекта больше нет или доступ снят: из запомненного он уходит.
      if (err.status === 404 || err.status === 403) writeOpen(setOpen(readOpen(), Number(li.dataset.id), false));
    } finally {
      box.removeAttribute('aria-busy');
    }
  };

  const show = (li, open) => {
    li.toggleAttribute('data-open', open);
    toggleOf(li).setAttribute('aria-expanded', String(open));
    boxOf(li).hidden = !open;
    if (open) load(li);
  };

  root.addEventListener('click', (e) => {
    const fold = e.target.closest('[data-dir-fold]');
    if (fold && root.contains(fold)) {
      const section = fold.closest('.ptree__dir');
      const next = !section.hasAttribute('data-folded');
      setFolded(section, next);
      writeList(FOLD_KEY, setOpen(readList(FOLD_KEY), Number(section.dataset.dir), next));
      return;
    }
    const taskFold = e.target.closest('[data-task-fold]');
    if (taskFold && root.contains(taskFold)) {
      const task = taskFold.closest('.ptree__task');
      const next = !task.hasAttribute('data-folded');
      setTaskFolded(task, next);
      writeList(FOLD_KEY, setOpen(readList(FOLD_KEY), Number(task.dataset.id), next));
      return;
    }
    const button = e.target.closest('[data-tree-toggle]');
    if (!button || !root.contains(button)) return;
    const li = button.closest('li[data-id]');
    const open = !li.hasAttribute('data-open');
    show(li, open);
    writeOpen(setOpen(readOpen(), Number(li.dataset.id), open));
  });

  const restore = () => {
    const remembered = new Set(readOpen());
    root.querySelectorAll('li[data-id]').forEach((li) => {
      if (toggleOf(li) && remembered.has(Number(li.dataset.id)) && !li.hasAttribute('data-open')) show(li, true);
    });
  };
  if (!deferRestore) restore();
  return { restore };
}
