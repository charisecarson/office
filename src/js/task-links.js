import { api } from './api.js';
import { toast } from './toast.js';
import { el, STATUSES } from './text.js';
import { customDialog, button } from './dialog.js';
import { DIRECTIONS, waitingText, candidates, parseLinks, treeGroups } from './task-links-state.js';

// Экран задачи: блок «Карта зависимостей» («До задачи» → «Текущая задача» → «Дальше») и окно «Зависимости» (шаг 9.6).
// Связь ставится и снимается в окне: оно открывается из меню задачи и кнопкой «+» блока. Только владелица.
// Возвращает setCurrent: смена названия и статуса на странице обновляет карточку текущей задачи.
function statusLine(status) {
  const line = el('span', 'dep__status');
  const dot = el('span', 'st-dot');
  dot.dataset.status = status;
  line.append(dot, el('span', '', STATUSES[status] ?? ''));
  return line;
}

export function initTaskLinks(id) {
  const block = document.querySelector('[data-links]');
  if (!block) return null;
  let state = parseLinks(block.dataset.links);
  const meta = block.querySelector('[data-links-meta]');
  const empty = block.querySelector('[data-links-empty]');
  const map = block.querySelector('[data-links-map]');
  const lists = { before: block.querySelector('[data-links-before]'), after: block.querySelector('[data-links-after]') };
  const now = block.querySelector('[data-links-now]');
  const current = { title: block.dataset.title, status: block.dataset.status };
  let refresh = () => {};

  const card = (item) => {
    const a = el('a', 'dep');
    a.href = item.url;
    a.append(el('span', 'dep__title', item.title), statusLine(item.status));
    if (item.project_id !== Number(block.dataset.project)) a.append(el('span', 'dep__project', item.project_title));
    const li = el('li', 'links__item');
    li.append(a);
    return li;
  };

  const paintNow = () => {
    now.replaceChildren(el('span', 'dep__title', current.title), statusLine(current.status));
  };

  const render = (next) => {
    state = next;
    const any = state.before.length + state.after.length > 0;
    empty.hidden = any;
    map.hidden = !any;
    meta.textContent = waitingText(state.waiting);
    ['before', 'after'].forEach((side) => {
      const items = state[side].map(card);
      if (!items.length) items.push(el('li', 'links__none', 'Нет'));
      lists[side].replaceChildren(...items);
    });
    paintNow();
    refresh();
  };

  const projectId = Number(block.dataset.project);
  const open = () => openDialog(id, projectId, current.title, () => state, render, (fn) => { refresh = fn; });
  block.querySelector('[data-links-open]')?.addEventListener('click', open);
  document.querySelector('[data-task-links]')?.addEventListener('click', (e) => {
    const menu = e.currentTarget.closest('details');
    if (menu) menu.open = false;
    open();
  });

  render(state);
  return {
    setCurrent(patch) {
      Object.assign(current, patch);
      paintNow();
    },
  };
}

function openDialog(id, projectId, title, getState, render, bind) {
  const { dialog, form, body, foot } = customDialog('Зависимости');
  body.append(el('p', 'dialog__text', `«${title}»`));

  const linked = el('div', 'field');
  linked.append(el('span', 'field__label', 'Связи'));
  const list = el('ul', 'links__edit');
  linked.append(list);

  const add = el('fieldset', 'field');
  add.append(el('legend', 'field__label', 'Добавить связь'));
  const dirs = el('div', 'dest');
  dirs.setAttribute('role', 'radiogroup');
  Object.entries(DIRECTIONS).forEach(([value, text], i) => {
    const label = el('label', 'dest__item');
    const input = el('input');
    input.type = 'radio';
    input.name = 'direction';
    input.value = value;
    input.checked = i === 0;
    label.append(input, el('span', '', text));
    dirs.append(label);
  });
  add.append(dirs);

  // Выбор: по умолчанию дерево этого проекта; строка поиска находит задачу в любом проекте и на время запроса заменяет дерево.
  const treeBox = el('div', 'links__tree');
  treeBox.dataset.linksTree = '1';
  const search = el('label', 'field');
  search.append(el('span', 'field__label', 'Или найти задачу в любом проекте'));
  const query = el('input', 'input');
  query.type = 'search';
  query.maxLength = 200;
  query.autocomplete = 'off';
  query.placeholder = 'Не меньше двух букв названия';
  search.append(query);
  const found = el('div', 'links__pick');
  found.dataset.linksFound = '1';
  found.hidden = true;

  const msg = el('p', 'form-msg');
  msg.setAttribute('role', 'alert');
  msg.hidden = true;
  const show = (text) => {
    msg.textContent = text;
    msg.hidden = !text;
  };
  body.append(linked, add, el('span', 'field__label', 'Задача в этом проекте'), treeBox, search, found, msg);

  const cancel = button('Закрыть');
  const submit = button('Добавить связь', 'primary', 'submit');
  submit.disabled = true;
  foot.append(cancel, submit);
  cancel.addEventListener('click', () => dialog.close());

  const linkedIds = () => new Set([...getState().before, ...getState().after].map((x) => x.id));

  const radio = (itemId, isLinked) => {
    const input = el('input');
    input.type = 'radio';
    input.name = 'other';
    input.value = String(itemId);
    input.disabled = isLinked;
    return input;
  };

  let tree = null;
  const paintTree = () => {
    if (!tree) return;
    const groups = treeGroups(tree, id, linkedIds());
    if (!groups.length) {
      treeBox.replaceChildren(el('p', 'dest__empty', 'В этом проекте нет других задач. Найди задачу поиском ниже.'));
      return;
    }
    treeBox.replaceChildren(...groups.map((g) => {
      const group = el('details', 'links__group');
      group.open = true;
      group.append(el('summary', '', g.title));
      const box = el('div', 'links__pick');
      g.items.forEach((item) => {
        const label = el('label', 'dest__item');
        label.style.paddingLeft = `${10 + item.depth * 18}px`;
        const dot = el('span', 'st-dot');
        dot.dataset.status = item.status;
        const text = el('span', 'links__found');
        text.append(el('span', '', item.linked ? `${item.title} — уже связана` : item.title));
        label.append(radio(item.id, item.linked), dot, text);
        box.append(label);
      });
      if (g.implicit) return box;
      group.append(box);
      return group;
    }));
  };

  const loadTree = async () => {
    treeBox.replaceChildren(el('p', 'dest__empty', 'Загрузка…'));
    try {
      tree = await api(`/projects/${projectId}/tree`);
      paintTree();
    } catch (err) {
      treeBox.replaceChildren();
      show(err.message);
    }
  };

  const paintList = () => {
    const state = getState();
    const rows = [['before', 'До этой'], ['after', 'После этой']].flatMap(([side, label]) => state[side].map((item) => {
      const li = el('li', 'links__edit-row');
      const text = el('span', 'links__edit-text');
      text.append(el('small', '', label), el('span', '', item.title));
      const drop = button('Снять', 'ghost');
      drop.setAttribute('aria-label', `Снять связь с «${item.title}»`);
      drop.addEventListener('click', async () => {
        drop.disabled = true;
        show('');
        try {
          render(await api(`/nodes/${id}/links/${item.id}`, { method: 'DELETE' }));
          toast('Связь снята.');
        } catch (err) {
          show(err.message);
          drop.disabled = false;
        }
      });
      li.append(text, drop);
      return li;
    }));
    if (!rows.length) rows.push(el('li', 'links__edit-none', 'Связей пока нет.'));
    list.replaceChildren(...rows);
    paintTree();
  };
  bind(paintList);
  paintList();
  loadTree();

  const picked = () => dialog.querySelector('input[name="other"]:checked');
  const clearPick = () => {
    dialog.querySelectorAll('input[name="other"]:checked').forEach((i) => { i.checked = false; });
    submit.disabled = true;
  };

  let seq = 0;
  let timer = 0;
  const run = async () => {
    const q = query.value.replace(/\s+/g, ' ').trim();
    clearPick();
    if ([...q].length < 2) {
      seq += 1;
      found.hidden = true;
      treeBox.hidden = false;
      return;
    }
    treeBox.hidden = true;
    const mine = ++seq;
    try {
      const data = await api(`/search?q=${encodeURIComponent(q)}&limit=50`);
      if (mine !== seq) return;
      const ids = linkedIds();
      const items = candidates(data.nodes.items, id, ids).map((c) => {
        const label = el('label', 'dest__item');
        const text = el('span', 'links__found');
        text.append(el('span', '', c.linked ? `${c.title} — уже связана` : c.title));
        if (c.path) text.append(el('small', '', c.path));
        label.append(radio(c.id, c.linked), text);
        return label;
      });
      if (!items.length) items.push(el('p', 'dest__empty', 'Задач с таким названием нет.'));
      found.replaceChildren(...items);
      found.hidden = false;
      show('');
    } catch (err) {
      if (mine === seq) show(err.message);
    }
  };
  query.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(run, 250);
  });
  dialog.addEventListener('change', (e) => {
    if (e.target.name === 'other') submit.disabled = !picked();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const chosen = picked();
    if (!chosen) return;
    submit.disabled = true;
    show('');
    try {
      const direction = form.querySelector('input[name="direction"]:checked').value;
      render(await api(`/nodes/${id}/links`, { method: 'POST', body: { other_id: Number(chosen.value), direction } }));
      dialog.close();
      toast('Связь добавлена.');
    } catch (err) {
      show(err.message);
      submit.disabled = false;
    }
  });

  dialog.addEventListener('close', () => {
    clearTimeout(timer);
    seq += 1;
    bind(() => {});
  });
  dialog.showModal();
  query.focus();
}
