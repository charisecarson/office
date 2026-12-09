import { api } from '../api.js';
import { flash } from '../toast.js';
import { customDialog, button } from '../dialog.js';
import { el, count } from '../text.js';
import { parseMarkdown, buildPayload } from './parse.js';
import { copyFromApi } from '../copy-data.js';
import { ioItems, openIo } from '../io-menu.js';

const KIND_LABEL = {
  direction: 'Направление',
  task: 'Задача',
  subtask: 'Подзадача',
  note: 'Пост',
  card: 'Карточка',
};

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

function bucketParts(b) {
  if (!b) return [];
  const parts = [];
  if (b.directions) parts.push(count(b.directions, 'направление', 'направления', 'направлений'));
  if (b.tasks) parts.push(count(b.tasks, 'задача', 'задачи', 'задач'));
  if (b.notes) parts.push(count(b.notes, 'пост', 'поста', 'постов'));
  if (b.cards) parts.push(count(b.cards, 'карточка', 'карточки', 'карточек'));
  return parts;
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
  const hint = el(
    'p',
    'field__hint',
    'Импорт сверяет направления, задачи, посты и карточки с уже существующими в выбранном месте. Существующее обновляется, только если отметить «Обновить существующие».'
  );
  hint.id = 'import-hint';

  const preview = el('div', 'import__preview');
  preview.setAttribute('aria-live', 'polite');

  const replace = el('label', 'check-row tool-replace');
  const replaceBox = el('input', 'check');
  replaceBox.type = 'checkbox';
  const replaceText = el('span');
  replace.append(replaceBox, replaceText);
  replace.hidden = true;

  const message = el('p', 'form-msg');
  message.setAttribute('role', 'alert');
  message.hidden = true;

  body.append(where, source, hint, preview, replace, message);

  const cancel = button('Отменить');
  const create = button('Импортировать', 'primary');
  create.disabled = true;
  foot.append(cancel, create);
  cancel.addEventListener('click', () => dialog.close());

  const nodes = new Map();
  let parsed = null;
  let serverDiff = null;
  let lastPayload = null;
  let busy = false;
  let timer = 0;
  let checkSerial = 0;

  const destination = () => nodes.get(Number(select.value)) ?? null;
  // Неявное «Общее» (№ 719) выбрано само; пока место не выбрано руками, текст уровня проекта (выгрузка проекта,
  // строки «Направление: …», раздел «Информация») переключает «Куда» на проект.
  let implicitId = 0;
  let wholeId = 0;
  let touched = false;

  const ready = () => {
    if (!parsed || !serverDiff || busy || parsed.errors.length > 0) return false;
    return serverDiff.add > 0 || (replaceBox.checked && serverDiff.change > 0);
  };

  const refreshBtn = () => {
    create.disabled = !ready();
  };

  const paintDiff = (dest) => {
    preview.replaceChildren();
    replace.hidden = true;
    if (!dest) return;
    if (!area.value.trim()) {
      preview.append(el('p', 'import__empty', 'Здесь появится предпросмотр: что добавится, что уже есть и что отличается.'));
      refreshBtn();
      return;
    }
    if (!parsed) return;
    if (parsed.errors.length) {
      preview.append(el('p', 'import__summary', 'Импортировать пока нельзя: исправь отмеченное ниже или выбери другое место.'));
      preview.append(messages('Нужно исправить', parsed.errors, 'error'));
      if (parsed.warnings.length) preview.append(messages('Будет пропущено или изменено', parsed.warnings, 'warn'));
      refreshBtn();
      return;
    }
    const total = parsed.counts.nodes + parsed.counts.notes + parsed.counts.cards;
    if (!total) {
      preview.append(el('p', 'import__summary', 'В тексте нет того, что можно импортировать в выбранное место.'));
      if (parsed.warnings.length) preview.append(messages('Будет пропущено или изменено', parsed.warnings, 'warn'));
      refreshBtn();
      return;
    }
    if (!serverDiff) {
      preview.append(el('p', 'import__empty', 'Сверяю с существующими задачами и направлениями…'));
      refreshBtn();
      return;
    }

    const p = el('p', 'import__summary');
    const parts = [];
    if (serverDiff.add) {
      const detail = bucketParts(serverDiff.counts?.add).join(', ');
      parts.push(`добавится ${count(serverDiff.add, 'элемент', 'элемента', 'элементов')}${detail ? ` (${detail})` : ''}`);
    } else {
      parts.push('нового нет');
    }
    if (serverDiff.change) {
      const detail = bucketParts(serverDiff.counts?.change).join(', ');
      parts.push(`отличается от текущего ${count(serverDiff.change, 'элемент', 'элемента', 'элементов')}${detail ? ` (${detail})` : ''}`);
    }
    if (serverDiff.same) {
      parts.push(`совпадает без изменений ${count(serverDiff.same, 'элемент', 'элемента', 'элементов')}`);
    }
    p.append(el('strong', '', `В «${dest.title}»: `), document.createTextNode(`${parts.join(', ')}.`));
    preview.append(p);

    if (parsed.warnings.length) preview.append(messages('Будет пропущено или изменено', parsed.warnings, 'warn'));
    if (serverDiff.add_list?.length) preview.append(diffTable('Добавится', serverDiff.add_list, serverDiff.add, false));
    if (serverDiff.chg_list?.length) preview.append(diffTable('Уже есть, в тексте другое', serverDiff.chg_list, serverDiff.change, true));

    if (serverDiff.change > 0) {
      replace.hidden = false;
      replaceText.textContent = `Обновить существующие значениями из текста (${count(serverDiff.change, 'элемент', 'элемента', 'элементов')})`;
    }
    refreshBtn();
  };

  const runCheck = async () => {
    const dest = destination();
    const mine = ++checkSerial;
    message.hidden = true;
    serverDiff = null;
    lastPayload = null;
    if (!dest || !area.value.trim()) {
      parsed = null;
      paintDiff(dest);
      return;
    }
    parsed = parseMarkdown(area.value, { depth: dest.depth, existingNotes: [] });
    if (!touched && dest.id === implicitId) {
      const whole = parseMarkdown(area.value, { depth: 0, existingNotes: [] });
      if (!whole.errors.length && (parsed.errors.length || whole.counts.cards > 0)) {
        select.value = String(wholeId);
        runCheck();
        return;
      }
    }
    const total = parsed.counts.nodes + parsed.counts.notes + parsed.counts.cards;
    paintDiff(dest);
    if (parsed.errors.length || !total) return;

    try {
      const { noteFromMarkdown } = await loadConverter();
      if (mine !== checkSerial) return;
      const payload = buildPayload(parsed.root, dest.id, noteFromMarkdown);
      const res = await api('/import', { method: 'POST', body: { ...payload, apply: false } });
      if (mine !== checkSerial) return;
      lastPayload = payload;
      serverDiff = res;
      paintDiff(dest);
    } catch (err) {
      if (mine !== checkSerial) return;
      serverDiff = null;
      lastPayload = null;
      message.textContent = err.message;
      message.hidden = false;
      preview.replaceChildren();
      refreshBtn();
    }
  };

  const schedule = () => {
    serverDiff = null;
    lastPayload = null;
    create.disabled = true;
    clearTimeout(timer);
    timer = setTimeout(runCheck, 300);
  };

  area.addEventListener('input', schedule);
  replaceBox.addEventListener('change', refreshBtn);
  select.addEventListener('change', () => {
    touched = true;
    replaceBox.checked = false;
    message.hidden = true;
    runCheck();
  });
  area.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !create.disabled) create.click();
  });

  create.addEventListener('click', async () => {
    if (!ready() || !lastPayload) return;
    busy = true;
    create.disabled = true;
    create.textContent = 'Импортирую…';
    message.hidden = true;
    const dest = destination();
    try {
      const res = await api('/import', {
        method: 'POST',
        body: { ...lastPayload, apply: true, overwrite: replaceBox.checked },
      });
      const added = bucketParts(res.created);
      const updated = bucketParts(res.updated);
      const chunks = [];
      if (added.length) chunks.push(`Добавлено: ${added.join(', ')}.`);
      if (updated.length) chunks.push(`Обновлено: ${updated.join(', ')}.`);
      if (res.skipped) chunks.push(`Без изменений: ${res.skipped}.`);
      flash(chunks.length ? chunks.join(' ') : 'Ничего не изменено.');
      dialog.close();
      if (dest.depth <= 1 || dest.id === pageNode()) location.reload();
      else location.assign(res.url);
    } catch (err) {
      busy = false;
      create.textContent = 'Импортировать';
      message.textContent = err.message;
      message.hidden = false;
      runCheck();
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
    runCheck();
  } catch (err) {
    select.replaceChildren(new Option('Не загрузилось', ''));
    message.textContent = err.message;
    message.hidden = false;
  }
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

function diffTable(title, rows, total, withOld) {
  const box = el('div', 'import__tree');
  box.append(el('h3', 'import__msgs-title', `${title} (${total})`));
  const wrap = el('div', 'tool-diff');
  const table = el('table');
  const head = el('tr');
  ['Элемент', ...(withOld ? ['Сейчас', 'В тексте'] : ['Детали'])].forEach((t) => {
    const th = el('th', '', t);
    th.scope = 'col';
    head.append(th);
  });
  const thead = el('thead');
  thead.append(head);
  const tbody = el('tbody');
  rows.forEach((r) => {
    const tr = el('tr');
    const tdName = el('td');
    const kind = KIND_LABEL[r.kind] ?? 'Элемент';
    const label = r.path ? `${kind}: ${r.title} (${r.path})` : `${kind}: ${r.title}`;
    tdName.textContent = label;
    tr.append(tdName);
    if (withOld) {
      tr.append(el('td', '', r.old || '—'), el('td', '', r.new || '—'));
    } else {
      tr.append(el('td', '', r.value || '—'));
    }
    tbody.append(tr);
  });
  table.append(thead, tbody);
  wrap.append(table);
  box.append(wrap);
  if (total > rows.length) {
    box.append(el('p', 'field__hint', `Показаны первые ${rows.length} из ${total}.`));
  }
  return box;
}
