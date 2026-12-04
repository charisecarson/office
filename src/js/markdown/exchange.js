import { api } from '../api.js';
import { flash } from '../toast.js';
import { customDialog, button } from '../dialog.js';
import { el, count, icon, flagMark, STATUSES } from '../text.js';
import { parseMarkdown, buildPayload } from './parse.js';
import { CARD_TYPES } from '../cards.js';
import { copyFromApi } from '../copy-data.js';
import { ioItems, openIo } from '../io-menu.js';

const KIND = { 0: 'проект', 1: 'направление' };
const ROWS = 400;

let converter = null;
const loadConverter = () => {
  converter ??= import('../editor/convert.js').catch((err) => {
    converter = null;
    throw err;
  });
  return converter;
};

function pageNode() {
  const main = document.querySelector('[data-task], [data-project]');
  return Number(main?.dataset.task ?? main?.dataset.project ?? 0);
}

function projectId() {
  return Number(document.querySelector('[data-project]')?.dataset.project ?? 0);
}

const copyNode = (nodeId, mode) => copyFromApi(`/export/${nodeId}?mode=${mode}`);

// Меню направления «⋯» одним пунктом «Импорт и экспорт» открывает то же меню, что на страницах (пункты те же, по направлению).
export function initExchange() {
  document.addEventListener('click', (e) => {
    const open = e.target.closest('[data-dir-io]');
    if (!open) return;
    const menu = open.closest('details.menu');
    if (menu) menu.open = false;
    const dir = Number(open.closest('[data-dir]')?.dataset.dir ?? 0);
    openIo(menu?.querySelector('summary') ?? open, () => directionIoItems(dir));
  });
}

// Пункты меню «Импорт и экспорт» для проекта (задачи, канбан, информация).
export function projectIoItems(nodeId) {
  return ioItems({
    copy: [['copyProject', () => copyNode(nodeId, 'content')], ['copyProjectAll', () => copyNode(nodeId, 'full')]],
    guide: { kind: 'tasks' },
    paste: () => openImport(nodeId),
  });
}

// Для страницы задачи: выгрузка самой задачи со всем, что в ней лежит; вставка добавляет внутрь этой задачи.
export function taskIoItems(nodeId) {
  return ioItems({
    copy: [['copyTask', () => copyNode(nodeId, 'full')]],
    guide: { kind: 'task' },
    paste: () => openImport(nodeId),
  });
}

function directionIoItems(nodeId) {
  return ioItems({
    copy: [['copyDirection', () => copyNode(nodeId, 'content')], ['copyDirectionAll', () => copyNode(nodeId, 'full')]],
    guide: { kind: 'tasks' },
    paste: () => openImport(nodeId),
  });
}

export async function openImport(defaultId) {
  const pid = projectId();
  const { dialog, body, foot } = customDialog('Импорт из Markdown', { wide: true });
  dialog.classList.add('dialog--import');

  const where = el('label', 'field');
  where.append(el('span', 'field__label', 'Куда'));
  const select = el('select', 'input');
  select.disabled = true;
  select.append(new Option('Загружаю…', ''));
  where.append(select);

  const source = el('label', 'field');
  source.append(el('span', 'field__label', 'Markdown'));
  const area = el('textarea', 'input import__text');
  area.rows = 9;
  area.spellcheck = false;
  area.autocomplete = 'off';
  area.placeholder = 'Вставь данные из чата с ИИ или скопированные из этого сайта';
  area.setAttribute('aria-describedby', 'import-hint');
  source.append(area);
  const hint = el('p', 'field__hint', 'Существующие направления, задачи, посты и карточки «Информации» с тем же названием не дублируются — добавляется только новое. Ничего не создаётся, пока ты не нажмёшь «Создать».');
  hint.id = 'import-hint';

  const preview = el('div', 'import__preview');
  preview.setAttribute('aria-live', 'polite');
  const message = el('p', 'form-msg');
  message.setAttribute('role', 'alert');
  message.hidden = true;

  body.append(where, source, hint, preview, message);

  const cancel = button('Отменить');
  const create = button('Создать', 'primary');
  create.disabled = true;
  foot.append(cancel, create);
  cancel.addEventListener('click', () => dialog.close());

  const nodes = new Map();
  const existing = new Map();
  let result = null;
  let busy = false;
  let timer = 0;
  let serial = 0;

  const destination = () => nodes.get(Number(select.value)) ?? null;
  // Неявное «Общее» (№ 719) выбрано само; пока место не выбрано руками, текст уровня проекта (выгрузка проекта,
  // строки «Направление: …», раздел «Информация») переключает «Куда» на проект.
  let implicitId = 0;
  let wholeId = 0;
  let touched = false;

  const paint = () => {
    const dest = destination();
    preview.replaceChildren();
    result = null;
    create.disabled = true;
    if (!dest) return;
    if (!area.value.trim()) {
      preview.append(el('p', 'import__empty', 'Здесь появится предпросмотр: что будет создано, что пропущено и что не так.'));
      return;
    }
    result = parseMarkdown(area.value, { depth: dest.depth, existingNotes: existing.get(dest.id) ?? [] });
    if (!touched && dest.id === implicitId) {
      // Ошибка в задачах проекта или раздел «Информация» (карточки бывают только у проекта) — значит, текст уровня проекта.
      const whole = parseMarkdown(area.value, { depth: 0, existingNotes: [] });
      if (!whole.errors.length && (result.errors.length || whole.counts.cards > 0)) {
        select.value = String(wholeId);
        paint();
        return;
      }
    }
    const total = result.counts.nodes + result.counts.notes + result.counts.cards + result.counts.checklists;
    preview.append(summary(result, dest));
    const blocked = result.errors.length > 0;
    if (result.errors.length) preview.append(messages('Нужно исправить', result.errors, 'error'));
    if (result.warnings.length) preview.append(messages('Будет пропущено или изменено', result.warnings, 'warn'));
    if (total) preview.append(tree(result.root, blocked ? 'Как разобран текст' : 'Что будет создано'));
    create.disabled = busy || result.errors.length > 0 || total === 0;
  };

  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(paint, 250);
  };

  const loadExisting = async () => {
    const dest = destination();
    if (!dest || dest.depth < 2 || existing.has(dest.id)) return;
    const mine = ++serial;
    try {
      const notes = await api(`/nodes/${dest.id}/notes`);
      existing.set(dest.id, notes.map((n) => n.title).filter(Boolean));
    } catch {
      existing.set(dest.id, []);
    }
    if (mine === serial) paint();
  };

  area.addEventListener('input', schedule);
  select.addEventListener('change', () => {
    touched = true;
    message.hidden = true;
    paint();
    loadExisting();
  });
  area.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !create.disabled) create.click();
  });

  create.addEventListener('click', async () => {
    if (!result || busy) return;
    busy = true;
    create.disabled = true;
    create.textContent = 'Создаю…';
    message.hidden = true;
    const dest = destination();
    try {
      const { noteFromMarkdown } = await loadConverter();
      const payload = buildPayload(result.root, dest.id, noteFromMarkdown);
      const res = await api('/import', { method: 'POST', body: payload });
      const made = res.created;
      const parts = [];
      if (made.directions) parts.push(count(made.directions, 'направление', 'направления', 'направлений'));
      if (made.tasks) parts.push(count(made.tasks, 'задача', 'задачи', 'задач'));
      if (made.notes) parts.push(count(made.notes, 'пост', 'поста', 'постов'));
      if (made.cards) parts.push(count(made.cards, 'карточка', 'карточки', 'карточек'));
      if (made.checklists) parts.push(count(made.checklists, 'чек-лист', 'чек-листа', 'чек-листов'));
      const skipText = res.skipped ? ` Пропущено совпадений: ${res.skipped}.` : '';
      flash(parts.length ? `Создано: ${parts.join(', ')}.${skipText}` : (res.skipped ? `Ничего нового не добавлено: все элементы уже есть (${res.skipped}).` : 'Создано: ничего.'));
      dialog.close();
      if (dest.depth <= 1 || dest.id === pageNode()) location.reload();
      else location.assign(res.url);
    } catch (err) {
      busy = false;
      create.textContent = 'Создать';
      message.textContent = err.message;
      message.hidden = false;
      paint();
    }
  });

  dialog.showModal();
  area.focus();
  loadConverter().catch(() => {});

  try {
    const data = await api(`/projects/${pid}/tree`);
    const add = (node, depth, label) => {
      nodes.set(node.id, { id: node.id, depth, title: node.title });
      const text = depth === 0 ? `Проект: ${node.title}` : depth === 1 ? `Направление: ${node.title}` : node.title;
      const option = new Option(`${'   '.repeat(Math.min(depth, 6))}${label ?? text}`, String(node.id));
      select.append(option);
    };
    select.replaceChildren();
    add(data.project, 0);
    const walk = (list, depth) => list.forEach((n) => {
      add(n, depth, n.implicit ? 'Задачи проекта, без направления' : undefined);
      walk(n.children ?? [], depth + 1);
    });
    walk(data.directions, 1);
    select.disabled = false;
    // Неявное «Общее» (№ 719): из шапки проекта по умолчанию задачи ложатся прямо в проект, а не новыми направлениями.
    const implicit = data.directions.find((d) => d.implicit);
    if (implicit) nodes.get(implicit.id).title = data.project.title;
    const start = implicit && defaultId === data.project.id ? implicit.id : defaultId;
    implicitId = implicit && start === implicit.id ? implicit.id : 0;
    wholeId = data.project.id;
    select.value = nodes.has(start) ? String(start) : String(data.project.id);
    loadExisting();
    paint();
  } catch (err) {
    select.replaceChildren(new Option('Не загрузилось', ''));
    message.textContent = err.message;
    message.hidden = false;
  }
}

function summary(result, dest) {
  const c = result.counts;
  const parts = [];
  if (c.directions) parts.push(count(c.directions, 'направление', 'направления', 'направлений'));
  if (c.tasks) parts.push(count(c.tasks, 'задача', 'задачи', 'задач'));
  if (c.notes) parts.push(count(c.notes, 'пост', 'поста', 'постов'));
  if (c.cards) parts.push(count(c.cards, 'карточка', 'карточки', 'карточек'));
  if (c.checklists) parts.push(`${count(c.checklists, 'чек-лист', 'чек-листа', 'чек-листов')}, ${count(c.items, 'пункт', 'пункта', 'пунктов')}`);
  const p = el('p', 'import__summary');
  if (result.errors.length) {
    p.textContent = 'Создать пока нельзя: исправь отмеченное ниже или выбери другое место.';
    return p;
  }
  if (!parts.length) {
    p.textContent = 'В тексте нет того, что можно создать в выбранном месте.';
    return p;
  }
  const strong = el('strong', '', 'Будет создано: ');
  p.append(strong, document.createTextNode(`${parts.join(', ')} — в «${dest.title}».`));
  return p;
}

function messages(title, list, kind) {
  const box = el('div', `import__msgs import__msgs--${kind}`);
  box.append(el('h3', 'import__msgs-title', `${title} (${list.length})`));
  const ul = el('ul');
  list.slice(0, 30).forEach((m) => ul.append(el('li', '', m.line ? `Строка ${m.line}: ${m.text}` : m.text)));
  if (list.length > 30) ul.append(el('li', '', `…и ещё ${list.length - 30}.`));
  box.append(ul);
  return box;
}

function excerpt(md) {
  const text = md.slice(0, 1000).replace(/```[\s\S]*?```/g, ' код ').replace(/[#>*_`~[\]|-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
}

function tree(root, title) {
  const box = el('div', 'import__tree');
  box.append(el('h3', 'import__msgs-title', title));
  let used = 0;
  let hidden = 0;
  const row = (ul, build) => {
    if (used >= ROWS) {
      hidden += 1;
      return null;
    }
    used += 1;
    const li = el('li');
    build(li);
    ul.append(li);
    return li;
  };
  const walk = (owner, ul) => {
    owner.checklists.forEach((l) => row(ul, (li) => {
      li.className = 'imp imp--list';
      li.append(icon('list', 'icon--sm'));
      li.append(el('span', 'imp__title', `Чек-лист «${l.title}»`));
      const done = l.items.filter((i) => i.done).length;
      li.append(el('span', 'imp__meta', `${count(l.items.length, 'пункт', 'пункта', 'пунктов')}${done ? `, отмечено ${done}` : ''}`));
    }));
    owner.notes.forEach((n) => row(ul, (li) => {
      li.className = 'imp imp--note';
      li.append(icon(n.pinned ? 'pin' : 'note', 'icon--sm'));
      li.append(el('span', 'imp__title', n.title ? `Пост «${n.title}»` : 'Пост без заголовка'));
      li.append(el('span', 'imp__meta', excerpt(n.md)));
    }));
    owner.children.forEach((c) => {
      const li = row(ul, (item) => {
        item.className = 'imp imp--node';
        if (c.depth >= 2) {
          const dot = el('span', 'st-dot');
          dot.dataset.status = c.status;
          dot.title = STATUSES[c.status];
          item.append(dot);
        } else {
          item.append(icon('list-tree', 'icon--sm'));
        }
        item.append(el('span', 'imp__title', c.title));
        if (c.depth >= 2 && c.flag !== 'none') item.append(flagMark(c.flag));
        item.append(el('span', 'imp__meta', c.depth === 1 ? KIND[1] : c.depth > 2 ? 'подзадача' : 'задача'));
      });
      if (li && (c.children.length || c.notes.length || c.checklists.length)) {
        const inner = el('ul', 'import__tree-list');
        li.append(inner);
        walk(c, inner);
      }
    });
    (owner.cards ?? []).forEach((c) => row(ul, (li) => {
      li.className = 'imp imp--note';
      li.append(icon(CARD_TYPES[c.type].icon, 'icon--sm'));
      li.append(el('span', 'imp__title', `Карточка «${c.title}»`));
      li.append(el('span', 'imp__meta', `${CARD_TYPES[c.type].label.toLowerCase()}${c.md ? `. ${excerpt(c.md)}` : ''}`));
    }));
  };
  const ul = el('ul', 'import__tree-list');
  walk(root, ul);
  box.append(ul);
  if (hidden) box.append(el('p', 'field__hint', `Показаны первые ${ROWS} строк, ещё ${hidden} тоже будет создано.`));
  return box;
}
