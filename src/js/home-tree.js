import { api } from './api.js';
import { STATUSES, icon, flagIcon } from './text.js';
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

function taskList(tasks) {
  const ul = el('ul', 'ptree__list');
  for (const task of tasks) {
    const li = el('li', 'ptree__task');
    li.dataset.id = task.id;
    if (task.client_hidden) li.dataset.clientHidden = '';
    const row = el('div', 'ptree__row');
    const dot = el('span', 'st-dot');
    dot.dataset.status = task.status;
    dot.setAttribute('role', 'img');
    dot.setAttribute('aria-label', STATUSES[task.status] ?? STATUSES.none);
    dot.title = STATUSES[task.status] ?? STATUSES.none;
    row.append(dot, link(task, 'ptree__link'));
    if (task.flag && task.flag !== 'none') row.append(flagIcon(task.flag, true));
    row.append(hideMark());
    li.append(row);
    if (task.children?.length) li.append(taskList(task.children));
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

export function renderTree(directions, folded = []) {
  const withTasks = directions.filter((d) => d.children?.length);
  if (!withTasks.length) return el('p', 'ptree__note', 'Задач пока нет.');
  const frag = document.createDocumentFragment();
  for (const dir of withTasks) {
    const section = el('section', 'ptree__dir');
    section.dataset.dir = dir.id;
    if (dir.client_hidden) section.dataset.clientHidden = '';
    const head = el('div', 'ptree__head');
    const fold = el('button', 'icon-btn icon-btn--sm ptree__fold');
    fold.type = 'button';
    fold.dataset.dirFold = '';
    fold.setAttribute('aria-controls', `ptree-d${dir.id}`);
    fold.append(icon('chev-down', 'icon--sm'));
    head.append(fold, link(dir, 'ptree__dir-title'), el('span', 'ptree__count', String(dir.children.length)), hideMark());
    const list = taskList(dir.children);
    list.id = `ptree-d${dir.id}`;
    section.append(head, list);
    setFolded(section, folded.includes(Number(dir.id)));
    frag.append(section);
  }
  return frag;
}

export function initHomeTree(root = document.getElementById('main')) {
  if (!root) return;
  const state = new WeakMap(); // li → 'loading' | 'done'

  const boxOf = (li) => li.querySelector(':scope > [data-ptree]');
  const toggleOf = (li) => li.querySelector(':scope > .row [data-tree-toggle]');

  const load = async (li) => {
    if (state.has(li)) return;
    const box = boxOf(li);
    state.set(li, 'loading');
    box.setAttribute('aria-busy', 'true');
    box.replaceChildren(el('p', 'ptree__note', 'Загрузка…'));
    try {
      const data = await api(`/projects/${li.dataset.id}/tree`);
      box.replaceChildren(renderTree(data.directions ?? [], readList(FOLD_KEY)));
      state.set(li, 'done');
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
    const button = e.target.closest('[data-tree-toggle]');
    if (!button || !root.contains(button)) return;
    const li = button.closest('li[data-id]');
    const open = !li.hasAttribute('data-open');
    show(li, open);
    writeOpen(setOpen(readOpen(), Number(li.dataset.id), open));
  });

  const remembered = new Set(readOpen());
  root.querySelectorAll('li[data-id]').forEach((li) => {
    if (toggleOf(li) && remembered.has(Number(li.dataset.id))) show(li, true);
  });
}
