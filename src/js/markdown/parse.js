// Разбор Markdown-обмена (ТЗ, раздел 8). Чистый модуль: без DOM и сети, проверяется в npm test.

export const FORMAT_VERSION = 1;

export const LIMITS = {
  nodes: 1000,
  notes: 500,
  cards: 200,
  items: 2000,
  prompts: 300,
  prompt: 100000,
  depth: 32,
  title: 255,
  item: 1000,
  note: 1000000,
  text: 2000000,
};

export const DEFAULT_LIST = 'Чек-лист';

export const STATUS_WORDS = { 'без статуса': 'none', 'в работе': 'in_progress', пауза: 'paused', готово: 'done' };
export const PIN_WORD = 'закреплено';
export const FLAG_WORDS = { важное: 'important', срочное: 'urgent', 'важное и срочное': 'urgent' };

export const PROMPT_KINDS = { общий: 'common', частный: 'private', дополнительный: 'extra' };
export const PROMPT_MARKS = { запущен: 'used', улучшен: 'improved' };

export const CARD_WORDS = { данные: 'data', ссылка: 'link', контакт: 'contact', промт: 'prompt', промпт: 'prompt' };

const KEYWORD = /^(Проект|Направление|Задача|Чек-лист|Заметка|Пост|Карточка|Промт|Промпт):[ \t]*(.*)$/iu;
const WALL = /^(?:Информация|Сводная)$/iu;
const HEADING = /^(#{1,6})[ \t]+(.*?)[ \t]*$/u;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const ITEM = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/u;
const LINK = /^(.*?)[ \t]*(?<!\\)→[ \t]*(заметка|пост)[ \t]*«(.*)»[ \t]*$/isu;
const MARKER = /^<!--\s*office-export\s+v(\d+)\s*-->$/i;
const EXTERNAL_IMAGE = /!\[[^\]]*\]\(\s*<?(?!\/file\/)[^)\s]/;

function unescape(text) {
  return text.replace(/\\([\\[\]→])/g, '$1');
}

function line(text) {
  return text.replace(/\s+/g, ' ').trim();
}

// Хвостовые скобки «[…]» заголовка; accept решает, какие из них служебные.
function takeTail(text, accept, max) {
  const groups = [];
  let rest = text.trim();
  while (groups.length < max) {
    const m = /^(.*?)[ \t]*(?<!\\)\[([^[\]]*)\]$/su.exec(rest);
    if (!m || !accept(m[2].trim())) break;
    groups.unshift(m[2].trim());
    rest = m[1].trim();
  }
  return { title: rest, groups };
}

function bodyTarget(owner) {
  return { kind: 'body', lines: owner.lines };
}

function container(depth) {
  return { depth, notes: [], cards: [], checklists: [], prompts: [], children: [], lines: [] };
}

// Снимает обёртку из ограждённого блока, в которую чат кладёт ответ целиком.
function unwrap(lines, notes) {
  let a = 0;
  let b = lines.length;
  while (a < b && !lines[a].trim()) a += 1;
  while (b > a && !lines[b - 1].trim()) b -= 1;
  const open = /^(`{3,}|~{3,})[ \t]*(markdown|md)?[ \t]*$/i.exec((lines[a] ?? '').trim());
  if (!open || b - a < 2 || lines[b - 1].trim() !== open[1]) return { lines, offset: 0 };
  const inner = lines.slice(a + 1, b - 1);
  const looksLikeExport = inner.some((l) => MARKER.test(l.trim()) || (HEADING.test(l) && KEYWORD.test(HEADING.exec(l)[2])));
  if (!open[2] && !looksLikeExport) return { lines, offset: 0 };
  notes.push({ line: a + 1, text: 'Снята обёртка из блока кода: разбирается то, что внутри.' });
  return { lines: inner, offset: a + 1 };
}

/**
 * Разбирает текст. depth — глубина места назначения (0 проект, 1 направление, 2 и глубже задача).
 * existingNotes — заголовки заметок самого места назначения, чтобы связать с ними пункты.
 * Возвращает { root, warnings, errors, counts }; root — { notes, checklists, prompts, children } места назначения.
 */
export function parseMarkdown(source, { depth = 0, existingNotes = [] } = {}) {
  const warnings = [];
  const errors = [];
  const warn = (ln, text) => warnings.push({ line: ln, text });
  const fail = (ln, text) => errors.push({ line: ln, text });

  const text = String(source ?? '').replace(/^﻿/, '');
  if (text.length > LIMITS.text) {
    fail(0, 'Текст слишком большой для одного импорта.');
    return { root: container(depth), warnings, errors, counts: count(container(depth)) };
  }
  let lines = text.replace(/\r\n?/g, '\n').split('\n');
  const unwrapped = unwrap(lines, warnings);
  lines = unwrapped.lines;
  const offset = unwrapped.offset;

  const root = container(depth);
  const stack = [];
  let target = bodyTarget(root);
  let fence = null;
  let wallWarned = false;
  let wall = null;
  let firstContent = true;

  const ownerOf = (level, leaf) => {
    const cutoff = leaf && level >= 6 ? Infinity : level;
    while (stack.length && stack[stack.length - 1].level >= cutoff) stack.pop();
    return stack.length ? stack[stack.length - 1].node : root;
  };

  lines.forEach((raw, index) => {
    const ln = index + 1 + offset;

    if (fence) {
      target.lines?.push(raw);
      const m = FENCE.exec(raw);
      if (m && m[1][0] === fence.ch && m[1].length >= fence.len && !m[2].trim()) fence = null;
      return;
    }
    const f = FENCE.exec(raw);
    if (f) {
      fence = { ch: f[1][0], len: f[1].length };
      target.lines?.push(raw);
      firstContent = false;
      return;
    }

    if (firstContent && raw.trim()) {
      firstContent = false;
      const mk = MARKER.exec(raw.trim());
      if (mk) {
        if (Number(mk[1]) !== FORMAT_VERSION) warn(ln, `Версия формата v${mk[1]}, разбор рассчитан на v${FORMAT_VERSION}: возможны неточности.`);
        return;
      }
    }

    const h = HEADING.exec(raw);
    if (!h) {
      target.lines?.push(raw);
      return;
    }
    const level = h[1].length;
    const head = h[2];
    const kw = KEYWORD.exec(head);
    const isWall = !kw && WALL.test(head);

    if (!kw && !isWall) {
      if (['note', 'skip', 'card', 'wall', 'prompt'].includes(target.kind)) {
        target.lines?.push(raw);
        return;
      }
      openNode(level, null, head, ln);
      return;
    }

    const word = isWall ? 'сводная' : kw[1].toLowerCase();
    const rest = isWall ? '' : kw[2];

    if (isWall) {
      ownerOf(level, false);
      if (root.depth !== 0) {
        warnWall(ln);
        wall = null;
        target = { kind: 'skip' };
      } else {
        wall = { level, lines: [], line: ln };
        target = { kind: 'wall', lines: wall.lines };
      }
      return;
    }
    if (word === 'карточка') {
      ownerOf(level, true);
      if (root.depth !== 0) {
        warnWall(ln);
        target = { kind: 'skip' };
        return;
      }
      if (!wall || level <= wall.level) {
        warn(ln, 'Карточка стоит вне раздела «Информация»: она добавлена в информацию проекта.');
      }
      const { title, groups } = takeTail(rest, (g) => g.toLowerCase() in CARD_WORDS, 1);
      const card = {
        title: unescape(line(title)),
        type: groups.length ? CARD_WORDS[groups[0].toLowerCase()] : 'data',
        lines: [],
        line: ln,
      };
      root.cards.push(card);
      target = { kind: 'card', lines: card.lines };
      return;
    }
    if (wall && level > wall.level) {
      fail(ln, 'В разделе «Информация» бывают только карточки («### Карточка: …»). Убери эту строку или подними её выше раздела.');
    } else {
      wall = null;
    }

    if (word === 'проект' || word === 'направление' || word === 'задача') {
      openNode(level, word, rest, ln);
    } else if (word === 'промт' || word === 'промпт') {
      const owner = ownerOf(level, true);
      const { title, groups } = takeTail(rest, (g) => g.toLowerCase() in PROMPT_KINDS || g.toLowerCase() in PROMPT_MARKS, 3);
      if (owner.depth < 2) fail(ln, 'Доска промтов есть только у задач и подзадач. Выбери задачу в списке «Куда» или поставь промт под строку «### Задача: …».');
      const prompt = { title: unescape(line(title)), kind: 'private', used: false, improved: false, lines: [], line: ln };
      groups.forEach((g) => {
        const key = g.toLowerCase();
        if (key in PROMPT_KINDS) prompt.kind = PROMPT_KINDS[key];
        else prompt[PROMPT_MARKS[key]] = true;
      });
      if (prompt.improved) prompt.used = true;
      owner.prompts.push(prompt);
      target = { kind: 'prompt', lines: prompt.lines };
    } else if (word === 'чек-лист') {
      const owner = ownerOf(level, true);
      const list = { title: unescape(line(rest)) || DEFAULT_LIST, items: [], lines: [], line: ln };
      if (owner.depth === 1) fail(ln, 'У направления чек-листов нет. Они бывают у проекта, задачи и подзадачи: выбери проект или задачу в списке «Куда».');
      owner.checklists.push(list);
      target = { kind: 'list', lines: list.lines };
    } else {
      const owner = ownerOf(level, true);
      const { title, groups } = takeTail(rest, (g) => g.toLowerCase() === 'закреп', 1);
      let pinned = groups.length > 0;
      if (owner.depth === 1) fail(ln, 'У направления заметок нет. Заметки бывают у проекта, задачи и подзадачи.');
      if (pinned && owner.depth < 2) {
        warn(ln, 'Заметки проекта не закрепляются: отметка «закреп» пропущена.');
        pinned = false;
      }
      const note = { title: unescape(line(title)) || null, pinned, lines: [], line: ln };
      owner.notes.push(note);
      target = { kind: 'note', lines: note.lines };
    }
  });

  function warnWall(ln) {
    if (wallWarned) return;
    warn(ln, 'Информация относится к проекту: этот раздел пропущен. Чтобы создать карточки, выбери проект в списке «Куда».');
    wallWarned = true;
  }

  function openNode(level, word, rest, ln) {
    const parent = ownerOf(level, false);
    const isRoot = parent === root;

    if (word === 'проект' && root.depth === 0 && isRoot) {
      stack.push({ level, node: root });
      target = bodyTarget(root);
      return;
    }
    if (word === 'направление' && root.depth === 1 && isRoot) {
      stack.push({ level, node: root });
      target = bodyTarget(root);
      return;
    }

    const childDepth = parent.depth + 1;
    const raw = rest;
    const bracketed = childDepth >= 2;
    const { title, groups } = takeTail(raw, () => true, 3);
    const clean = unescape(line(title));
    const node = {
      title: clean,
      status: 'none',
      flag: 'none',
      pinned: false,
      depth: childDepth,
      notes: [],
      checklists: [],
      prompts: [],
      children: [],
      lines: [],
      line: ln,
    };

    if (word === 'проект') fail(ln, 'Проект вставить нельзя: он создаётся кнопкой «Создать проект». Выбери проект в списке «Куда» или убери строку с проектом.');
    else if (word === 'направление' && childDepth !== 1) fail(ln, `Направление «${clean}» может лежать только в проекте. Выбери проект в списке «Куда».`);
    else if (word === 'задача' && childDepth < 2) fail(ln, `Задача «${clean}» не может лежать прямо в проекте. Выбери направление в списке «Куда» или добавь строку «## Направление: …».`);
    if (childDepth > LIMITS.depth) fail(ln, 'Слишком глубокая вложенность.');
    if (!clean) fail(ln, 'У строки нет названия.');
    if (clean.length > LIMITS.title) fail(ln, `Название длиннее ${LIMITS.title} знаков: «${clean.slice(0, 40)}…».`);

    let statusSet = false;
    let flagSet = false;
    let pinSet = false;
    groups.forEach((g) => {
      const key = g.toLowerCase();
      if (!bracketed) {
        warn(ln, `У направления нет статуса и метки: «[${g}]» пропущено.`);
      } else if (!pinSet && key === PIN_WORD) {
        node.pinned = true;
        pinSet = true;
      } else if (!statusSet && key in STATUS_WORDS) {
        node.status = STATUS_WORDS[key];
        statusSet = true;
      } else if (!flagSet && key in FLAG_WORDS) {
        node.flag = FLAG_WORDS[key];
        flagSet = true;
      } else if (!statusSet && !flagSet) {
        warn(ln, `Статус «${g}» не распознан, у «${clean}» стоит «Без статуса».`);
      } else {
        warn(ln, `Метка «${g}» не распознана, у «${clean}» её не будет.`);
      }
    });

    parent.children.push(node);
    stack.push({ level, node });
    target = bodyTarget(node);
  }

  finish(root);
  finishCards();
  checkLinks(root, existingNotes);

  const counts = count(root);
  if (counts.nodes > LIMITS.nodes) fail(0, `За один раз можно создать не больше ${LIMITS.nodes} задач и направлений.`);
  if (counts.notes > LIMITS.notes) fail(0, `За один раз можно создать не больше ${LIMITS.notes} заметок.`);
  if (counts.cards > LIMITS.cards) fail(0, `За один раз можно создать не больше ${LIMITS.cards} карточек.`);
  if (counts.items > LIMITS.items) fail(0, `За один раз можно создать не больше ${LIMITS.items} пунктов чек-листов.`);
  if (counts.prompts > LIMITS.prompts) fail(0, `За один раз можно создать не больше ${LIMITS.prompts} промтов.`);

  return { root, warnings, errors, counts };

  // Карточки сводной: заголовок обязателен, тело может быть пустым.
  function finishCards() {
    if (wall && trimBlank(wall.lines).length) warn(wall.line, 'Текст под заголовком «Информация» вне карточек пропущен.');
    root.cards.forEach((card) => {
      const md = trimBlank(card.lines).join('\n');
      card.md = md;
      delete card.lines;
      if (!card.title) fail(card.line, 'У карточки нет названия.');
      if (card.title.length > LIMITS.title) fail(card.line, `Название карточки длиннее ${LIMITS.title} знаков: «${card.title.slice(0, 40)}…».`);
      if (md.length > LIMITS.note) fail(card.line, 'Карточка слишком большая.');
      if (EXTERNAL_IMAGE.test(md)) warn(card.line, `В карточке «${card.title}» есть изображения не из файлов приложения: они не сохранятся.`);
    });
  }

  // Тела заголовков → свободный текст (заметка без заголовка), пункты без заголовка «Чек-лист», пункты чек-листов.
  function finish(owner) {
    const body = trimBlank(owner.lines);
    const items = [];
    const textLines = [];
    let inFence = false;
    body.forEach((raw) => {
      if (FENCE.test(raw)) inFence = !inFence;
      const m = !inFence && ITEM.exec(raw);
      if (m) items.push({ done: m[1] !== ' ', raw: m[2] });
      else textLines.push(raw);
    });
    const free = trimBlank(textLines);

    if (owner.depth >= 2) {
      if (items.length) {
        owner.checklists.unshift({ title: DEFAULT_LIST, items: [], lines: items.map((i) => `- [${i.done ? 'x' : ' '}] ${i.raw}`), line: 0 });
      }
      if (free.length) owner.notes.unshift({ title: null, pinned: false, lines: free, line: 0 });
    } else if (items.length || free.length) {
      const where = owner === root ? 'вне заголовков' : `под заголовком «${owner.title}»`;
      warn(owner.line ?? 0, `Текст ${where} пропущен: свободный текст сохраняется только у задач и подзадач.`);
    }

    owner.lines = [];
    owner.notes = owner.notes.filter((note) => {
      const md = trimBlank(note.lines).join('\n');
      note.md = md;
      delete note.lines;
      if (!md) {
        if (note.line) warn(note.line, `Пост${note.title ? ` «${note.title}»` : ''} пустая, пропущена.`);
        return false;
      }
      if (md.length > LIMITS.note) {
        fail(note.line, 'Пост слишком большой.');
      }
      if (EXTERNAL_IMAGE.test(md)) {
        warn(note.line, `В посте${note.title ? ` «${note.title}»` : ''} есть изображения не из файлов приложения: они не сохранятся.`);
      }
      return true;
    });

    owner.checklists.forEach((list) => {
      list.lines.forEach((raw) => {
        if (!raw.trim()) return;
        const m = ITEM.exec(raw);
        if (!m) {
          warn(list.line, `В чек-листе «${list.title}» строка пропущена: «${raw.trim().slice(0, 50)}». Пункты пишутся как «- [ ] текст».`);
          return;
        }
        const link = LINK.exec(m[2]);
        const body = link ? link[1] : m[2];
        const itemText = unescape(line(body));
        if (!itemText) {
          warn(list.line, `В чек-листе «${list.title}» пустой пункт пропущен.`);
          return;
        }
        if (itemText.length > LIMITS.item) {
          fail(list.line, `Пункт чек-листа длиннее ${LIMITS.item} знаков: «${itemText.slice(0, 40)}…».`);
        }
        list.items.push({ text: itemText, done: m[1] !== ' ', noteTitle: link ? unescape(line(link[3])) || null : null, linkWord: link ? link[2].toLowerCase() : 'пост' });
      });
      delete list.lines;
    });

    // Промты доски: текст простой, без перевода в HTML; экранирование заголовков с ключевыми словами снимается.
    owner.prompts.forEach((prompt) => {
      prompt.text = trimBlank(prompt.lines).map((raw) => {
        const m = /^\\(#{1,6}[ \t]+)(.*)$/u.exec(raw);
        return m && (KEYWORD.test(m[2]) || WALL.test(m[2].trim())) ? raw.slice(1) : raw;
      }).join('\n');
      delete prompt.lines;
      if (!prompt.title) fail(prompt.line, 'У промта нет названия: напиши его после «Промт:».');
      if (prompt.title.length > LIMITS.title) fail(prompt.line, `Название промта длиннее ${LIMITS.title} знаков: «${prompt.title.slice(0, 40)}…».`);
      if (prompt.text.length > LIMITS.prompt) fail(prompt.line, `Промт «${prompt.title.slice(0, 40)}» длиннее ${LIMITS.prompt} знаков.`);
      if (!prompt.text) warn(prompt.line, `У промта «${prompt.title}» нет текста: он будет создан пустым.`);
    });

    owner.children.forEach(finish);
  }

  // Ссылка пункта на заметку ищется по заголовку в пределах той же задачи; не найдена — остаётся текстом.
  function checkLinks(owner, existing) {
    // У чек-листа проекта ссылок на посты нет: пункт остаётся текстом со стрелкой.
    const titles = owner.depth === 0 ? new Set() : new Set([...owner.notes.map((n) => n.title).filter(Boolean), ...(owner === root ? existing : [])]);
    owner.checklists.forEach((list) => {
      list.items.forEach((item) => {
        if (!item.noteTitle) return;
        if (titles.has(item.noteTitle)) {
          item.linked = true;
          return;
        }
        warn(list.line, `Пункт «${item.text}»: ${item.linkWord} «${item.noteTitle}» в этой задаче не найден${item.linkWord === 'пост' ? '' : 'а'}, ссылка осталась текстом.`);
        item.text = `${item.text} → ${item.linkWord} «${item.noteTitle}»`;
        item.noteTitle = null;
      });
    });
    owner.children.forEach((child) => checkLinks(child, []));
  }
}

function trimBlank(lines) {
  let a = 0;
  let b = lines.length;
  while (a < b && !lines[a].trim()) a += 1;
  while (b > a && !lines[b - 1].trim()) b -= 1;
  return lines.slice(a, b);
}

export function count(root) {
  const total = { nodes: 0, notes: 0, cards: root.cards?.length ?? 0, checklists: 0, items: 0, prompts: 0, directions: 0, tasks: 0 };
  const walk = (owner) => {
    total.notes += owner.notes.length;
    total.checklists += owner.checklists.length;
    total.prompts += owner.prompts?.length ?? 0;
    owner.checklists.forEach((l) => { total.items += l.items.length; });
    owner.children.forEach((c) => {
      total.nodes += 1;
      if (c.depth === 1) total.directions += 1;
      else total.tasks += 1;
      walk(c);
    });
  };
  walk(root);
  return total;
}

/**
 * Структура для POST /import: заметки переводит в HTML convertNote(md) → { html, md }.
 */
export function buildPayload(root, destinationId, convertNote) {
  const part = (owner) => ({
    notes: owner.notes.map((n) => {
      const out = convertNote(n.md);
      return { title: n.title, pinned: n.pinned, html: out.html, md: out.md };
    }),
    checklists: owner.checklists.map((l) => ({
      title: l.title,
      items: l.items.map((i) => ({ text: i.text, done: i.done, note_title: i.noteTitle ?? null })),
    })),
    ...(owner.prompts?.length ? { prompts: owner.prompts.map((p) => ({ title: p.title, kind: p.kind, text: p.text, used: p.used, improved: p.improved })) } : {}),
    children: owner.children.map((c) => {
      const node = { title: c.title, ...part(c) };
      if (c.depth >= 2) {
        node.status = c.status;
        node.flag = c.flag;
        node.pinned = c.pinned;
      }
      return node;
    }),
  });
  const content = part(root);
  if (root.cards.length) {
    content.cards = root.cards.map((c) => {
      const out = c.md ? convertNote(c.md) : { html: '', md: '' };
      return { title: c.title, type: c.type, html: out.html, md: out.md };
    });
  }
  return { destination_id: destinationId, content };
}
