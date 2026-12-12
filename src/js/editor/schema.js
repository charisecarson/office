import { Node, mergeAttributes } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import Highlight from '@tiptap/extension-highlight';
import Image from '@tiptap/extension-image';
import { Table, TableRow, TableHeader, TableCell } from '@tiptap/extension-table';
import { Details, DetailsSummary, DetailsContent } from '@tiptap/extension-details';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { CELL_ALIGN, CELL_BG, spanValue } from './clean.js';
import { parseGoogleUrl, googleKindMeta } from '../google-url.js';
import { TablePaste, TableToText } from './table-paste.js';

const PROMPT_FENCE = /^```prompt(?:[ \t]+title="((?:[^"\\\n]|\\.)*)")?[ \t]*\n([\s\S]*?)\n```[ \t]*(?:\n|$)/;
const GDOC_FENCE = /^```google(?:[ \t]+title="((?:[^"\\\n]|\\.)*)")?[ \t]*\n([^\n]+)\n```[ \t]*(?:\n|$)/;

const SVG_NS = 'http://www.w3.org/2000/svg';

function promptView({ node, getPos, editor }) {
  const dom = document.createElement('div');
  dom.className = 'prompt';
  dom.dataset.type = 'prompt';
  const bar = document.createElement('div');
  bar.className = 'prompt__bar';
  bar.contentEditable = 'false';
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'icon icon--sm');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', '#i-prompt');
  svg.append(use);
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'prompt__title prompt__input';
  input.placeholder = 'Название промта';
  input.maxLength = 120;
  input.value = node.attrs.title || '';
  input.setAttribute('aria-label', 'Название промта');
  const kind = document.createElement('span');
  kind.className = 'prompt__kind';
  kind.textContent = 'промт';
  bar.append(svg, input, kind);
  const pre = document.createElement('pre');
  dom.append(bar, pre);

  const commit = () => {
    const pos = getPos();
    if (typeof pos !== 'number') return;
    const value = input.value.replace(/\s+/g, ' ').trim();
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...editor.state.doc.nodeAt(pos).attrs, title: value }));
  };
  input.addEventListener('input', commit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      editor.commands.focus();
    }
  });

  return {
    dom,
    contentDOM: pre,
    update(next) {
      if (next.type !== node.type) return false;
      if (document.activeElement !== input) input.value = next.attrs.title || '';
      return true;
    },
    stopEvent: (event) => event.target === input,
    ignoreMutation: (mutation) => !pre.contains(mutation.target),
  };
}

function safeImgSrc(raw) {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) return '';
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  if (/^data:image\/(png|jpe?g|gif|webp|avif);base64,/i.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
  } catch {
    return '';
  }
  return '';
}

function imageView({ node, getPos, editor }) {
  const dom = document.createElement('figure');
  dom.className = 'ed-img';
  dom.contentEditable = 'false';

  const img = document.createElement('img');
  img.src = safeImgSrc(node.attrs.src);
  img.alt = node.attrs.alt || '';
  if (node.attrs.title) img.title = node.attrs.title;
  img.draggable = false;

  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'ed-img__del';
  del.setAttribute('aria-label', 'Удалить картинку из текста');
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'icon icon--sm');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', '#i-trash');
  svg.append(use);
  del.append(svg, document.createTextNode('Удалить'));

  del.addEventListener('mousedown', (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  del.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const pos = getPos();
    if (typeof pos !== 'number') return;
    const cur = editor.state.doc.nodeAt(pos);
    if (!cur) return;
    editor.view.dispatch(editor.state.tr.delete(pos, pos + cur.nodeSize));
    editor.commands.focus();
  });

  dom.append(img, del);

  return {
    dom,
    update(next) {
      if (next.type !== node.type) return false;
      const nextSrc = safeImgSrc(next.attrs.src);
      if (img.getAttribute('src') !== nextSrc) img.src = nextSrc;
      img.alt = next.attrs.alt || '';
      if (next.attrs.title) img.title = next.attrs.title;
      else img.removeAttribute('title');
      return true;
    },
    selectNode() {
      dom.classList.add('ProseMirror-selectednode');
    },
    deselectNode() {
      dom.classList.remove('ProseMirror-selectednode');
    },
    stopEvent: (event) => del.contains(event.target),
    ignoreMutation: () => true,
  };
}

function googleEmbedView({ node, getPos, editor }) {
  const dom = document.createElement('div');
  dom.className = 'ed-gdoc';
  dom.contentEditable = 'false';

  const badge = document.createElement('span');
  badge.className = 'ed-gdoc__badge';
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'icon icon--sm');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  svg.append(use);
  const kindSpan = document.createElement('span');
  badge.append(svg, kindSpan);

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'ed-gdoc__title';
  input.placeholder = 'Подпись документа (необязательно)';
  input.maxLength = 160;
  input.setAttribute('aria-label', 'Название документа Google');

  const open = document.createElement('a');
  open.className = 'ed-gdoc__open';
  open.target = '_blank';
  open.rel = 'noopener noreferrer';
  open.textContent = 'Открыть ↗';

  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'ed-gdoc__del';
  del.setAttribute('aria-label', 'Удалить вставку Google');
  const delSvg = document.createElementNS(SVG_NS, 'svg');
  delSvg.setAttribute('class', 'icon icon--sm');
  delSvg.setAttribute('aria-hidden', 'true');
  const delUse = document.createElementNS(SVG_NS, 'use');
  delUse.setAttribute('href', '#i-trash');
  delSvg.append(delUse);
  del.append(delSvg);

  const sync = (attrs) => {
    const meta = googleKindMeta(attrs.kind);
    use.setAttribute('href', `#i-${meta.icon}`);
    kindSpan.textContent = meta.label;
    dom.dataset.kind = attrs.kind || 'document';
    if (document.activeElement !== input) input.value = attrs.title || '';
    open.href = attrs.url || '#';
  };
  sync(node.attrs);

  input.addEventListener('input', () => {
    const pos = getPos();
    if (typeof pos !== 'number') return;
    const value = input.value.replace(/\s+/g, ' ').trim();
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...editor.state.doc.nodeAt(pos).attrs, title: value }));
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      editor.commands.focus();
    }
  });
  del.addEventListener('mousedown', (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  del.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const pos = getPos();
    if (typeof pos !== 'number') return;
    const cur = editor.state.doc.nodeAt(pos);
    if (!cur) return;
    editor.view.dispatch(editor.state.tr.delete(pos, pos + cur.nodeSize));
    editor.commands.focus();
  });

  dom.append(badge, input, open, del);

  return {
    dom,
    update(next) {
      if (next.type !== node.type) return false;
      sync(next.attrs);
      return true;
    },
    selectNode() {
      dom.classList.add('ProseMirror-selectednode');
    },
    deselectNode() {
      dom.classList.remove('ProseMirror-selectednode');
    },
    stopEvent: (event) => input.contains(event.target) || del.contains(event.target) || open.contains(event.target),
    ignoreMutation: () => true,
  };
}

export const GoogleEmbed = Node.create({
  name: 'googleEmbed',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      url: {
        default: '',
        parseHTML: (el) => parseGoogleUrl(el.getAttribute('data-url') || '')?.url || '',
        renderHTML: (attrs) => (attrs.url ? { 'data-url': attrs.url } : {}),
      },
      kind: {
        default: 'document',
        parseHTML: (el) => parseGoogleUrl(el.getAttribute('data-url') || '')?.kind || el.getAttribute('data-kind') || 'document',
        renderHTML: (attrs) => ({ 'data-kind': attrs.kind || 'document' }),
      },
      title: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-title') || '',
        renderHTML: (attrs) => ({ 'data-title': attrs.title || '' }),
      },
    };
  },

  parseHTML() {
    return [{
      tag: 'div[data-type="gdoc"]',
      getAttrs: (el) => (parseGoogleUrl(el.getAttribute('data-url') || '') ? null : false),
    }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'gdoc' })];
  },

  markdownTokenName: 'googleEmbed',

  markdownTokenizer: {
    name: 'googleEmbed',
    level: 'block',
    start: (src) => src.search(/^```google(?:[ \t]|$)/m),
    tokenize(src) {
      const m = GDOC_FENCE.exec(src);
      if (!m) return undefined;
      const parsed = parseGoogleUrl(m[2].trim());
      if (!parsed) return undefined;
      return {
        type: 'googleEmbed',
        raw: m[0],
        title: (m[1] || '').replace(/\\(.)/g, '$1'),
        url: parsed.url,
        kind: parsed.kind,
      };
    },
  },

  parseMarkdown(token, helpers) {
    return helpers.createNode('googleEmbed', { url: token.url, kind: token.kind, title: token.title || '' });
  },

  renderMarkdown(node) {
    const title = node.attrs?.title ? ` title="${String(node.attrs.title).replace(/[\\"]/g, '\\$&').replace(/\n/g, ' ')}"` : '';
    return '```google' + title + '\n' + (node.attrs?.url || '') + '\n```';
  },

  addCommands() {
    return {
      setGoogleEmbed: ({ url, title = '' }) => ({ commands }) => {
        const parsed = parseGoogleUrl(url);
        if (!parsed) return false;
        return commands.insertContent({
          type: 'googleEmbed',
          attrs: { url: parsed.url, kind: parsed.kind, title: String(title || '').replace(/\s+/g, ' ').trim().slice(0, 160) },
        });
      },
    };
  },
});

export const Prompt = Node.create({
  name: 'prompt',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,
  isolating: true,

  addAttributes() {
    return {
      title: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-title') || '',
        renderHTML: (attrs) => (attrs.title ? { 'data-title': attrs.title } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="prompt"]', contentElement: 'pre', preserveWhitespace: 'full' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'prompt' }), ['pre', 0]];
  },

  markdownTokenName: 'prompt',

  markdownTokenizer: {
    name: 'prompt',
    level: 'block',
    start: (src) => src.search(/^```prompt(?:[ \t]|$)/m),
    tokenize(src) {
      const m = PROMPT_FENCE.exec(src);
      if (!m) return undefined;
      return {
        type: 'prompt',
        raw: m[0],
        title: (m[1] || '').replace(/\\(.)/g, '$1'),
        text: m[2],
      };
    },
  },

  parseMarkdown(token, helpers) {
    return helpers.createNode('prompt', { title: token.title || '' }, token.text ? [helpers.createTextNode(token.text)] : []);
  },

  renderMarkdown(node) {
    const text = (node.content || []).map((n) => n.text || '').join('');
    const title = node.attrs?.title ? ` title="${String(node.attrs.title).replace(/[\\"]/g, '\\$&').replace(/\n/g, ' ')}"` : '';
    return '```prompt' + title + '\n' + text + '\n```';
  },

  addCommands() {
    return {
      setPrompt: (title = '') => ({ commands }) => commands.insertContent({ type: 'prompt', attrs: { title } }),
      togglePrompt: () => ({ commands }) => commands.toggleNode('prompt', 'paragraph'),
    };
  },
});

const DETAILS_OPEN = /^<details[^>]*>[ \t]*\n?/i;

function findDetailsEnd(src) {
  const re = /<(\/?)details\b[^>]*>/gi;
  let depth = 0;
  let m;
  while ((m = re.exec(src))) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return m.index + m[0].length;
  }
  return -1;
}

const SUMMARY = /^\s*<summary>([\s\S]*?)<\/summary>[ \t]*\n?/i;

const DetailsMd = Details.extend({
  markdownTokenName: 'details',

  markdownTokenizer: {
    name: 'details',
    level: 'block',
    start: (src) => src.search(/^<details[\s>]/im),
    tokenize(src, _tokens, lexer) {
      if (!DETAILS_OPEN.test(src)) return undefined;
      const end = findDetailsEnd(src);
      if (end < 0) return undefined;
      const raw = src.slice(0, end);
      const inner = raw.replace(DETAILS_OPEN, '').replace(/<\/details>$/i, '');
      const sm = SUMMARY.exec(inner);
      const summary = sm ? sm[1].trim() : '';
      const body = (sm ? inner.slice(sm[0].length) : inner).trim();
      const trailing = /^[ \t]*\n?/.exec(src.slice(end));
      return {
        type: 'details',
        raw: raw + (trailing ? trailing[0] : ''),
        summary,
        summaryTokens: summary ? lexer.inlineTokens(summary) : [],
        tokens: lexer.blockTokens(body),
      };
    },
  },

  parseMarkdown(token, helpers) {
    const body = helpers.parseChildren(token.tokens || []);
    return helpers.createNode('details', {}, [
      helpers.createNode('detailsSummary', {}, token.summary ? helpers.parseInline(token.summaryTokens) : []),
      helpers.createNode('detailsContent', {}, body.length ? body : [helpers.createNode('paragraph')]),
    ]);
  },

  renderMarkdown(node, helpers) {
    const kids = node.content || [];
    const summary = helpers.renderChildren(kids.filter((n) => n.type === 'detailsSummary')[0]?.content || []);
    const body = helpers.renderChildren(kids.filter((n) => n.type === 'detailsContent')[0]?.content || [], '\n\n');
    return `<details>\n<summary>${summary.replace(/\n/g, ' ')}</summary>\n\n${body}\n\n</details>`;
  },
});

const DetailsSummaryPlain = DetailsSummary.extend({ renderMarkdown: undefined, markdownTokenName: undefined, parseMarkdown: undefined });
const DetailsContentPlain = DetailsContent.extend({ renderMarkdown: undefined, markdownTokenName: undefined, parseMarkdown: undefined });

// Выравнивание и фон ячейки — значения из закрытого набора в data-атрибутах; style ячейки не пишется (его вырезает очистка).
function cellAttributes() {
  const span = (name) => ({
    default: 1,
    parseHTML: (el) => spanValue(el.getAttribute(name)),
    renderHTML: (attrs) => ({ [name]: spanValue(attrs[name]) }),
  });
  return {
    colspan: span('colspan'),
    rowspan: span('rowspan'),
    align: {
      default: null,
      parseHTML: (el) => {
        const value = (el.getAttribute('data-align') || el.style?.textAlign || el.getAttribute('align') || '').trim().toLowerCase();
        return CELL_ALIGN.includes(value) && value !== 'left' ? value : null;
      },
      renderHTML: (attrs) => (CELL_ALIGN.includes(attrs.align) && attrs.align !== 'left' ? { 'data-align': attrs.align } : {}),
    },
    background: {
      default: null,
      parseHTML: (el) => (CELL_BG.includes(el.getAttribute('data-bg')) ? el.getAttribute('data-bg') : null),
      renderHTML: (attrs) => (CELL_BG.includes(attrs.background) ? { 'data-bg': attrs.background } : {}),
    },
  };
}

// Ячейка: абзацы и списки (без заголовков, таблиц, цитат и кода внутри). Раньше был один абзац.
const CELL_CONTENT = '(paragraph | bulletList | orderedList)+';

const Cell = TableCell.extend({
  content: CELL_CONTENT,
  addAttributes() {
    return { ...this.parent?.(), ...cellAttributes() };
  },
});
const HeaderCell = TableHeader.extend({
  content: CELL_CONTENT,
  addAttributes() {
    return { ...this.parent?.(), ...cellAttributes() };
  },
});

const taskLabel = (node, checked) => `${checked ? 'Отмечено' : 'Не отмечено'}: ${node.textContent || 'пустой пункт'}`;

const LINK = {
  openOnClick: false,
  autolink: true,
  protocols: ['http', 'https', 'mailto', 'tel'],
  HTMLAttributes: { target: null, rel: null, class: null },
};

// Облегчённый набор «Общего списка»: абзацы, списки, галочки, ссылки, выделение. Без заголовков, цитат, кода, линии, таблиц,
// картинок, сворачиваемых блоков и промтов; сервер чистит список тем же белым списком (Sanitizer, профиль list).
function lightExtensions(withPrompt, nodeViews) {
  return [
    StarterKit.configure({ heading: withPrompt ? { levels: [2, 3, 4] } : false, blockquote: false, codeBlock: false, horizontalRule: false, underline: false, trailingNode: false, link: LINK }),
    Highlight.configure({ multicolor: false }),
    ...(withPrompt ? [Table.configure({ resizable: true, cellMinWidth: 60 }), TableRow, HeaderCell, Cell, TablePaste] : []),
    TaskList,
    TaskItem.configure({ nested: true, HTMLAttributes: { 'data-type': 'taskItem' }, a11y: { checkboxLabel: taskLabel } }),
    ...(withPrompt ? [nodeViews ? Prompt.extend({ addNodeView: () => promptView }) : Prompt, nodeViews ? GoogleEmbed.extend({ addNodeView: () => googleEmbedView }) : GoogleEmbed] : []),
    Markdown,
  ];
}

// Облегчённый набор комментария клиента (ТЗ, 3.9): то, что оставляет серверный профиль comment. Без таблиц, картинок, промтов,
// сворачиваемых блоков, галочек, выделения и линии; вставленная таблица становится простым текстом.
function minimalExtensions() {
  return [
    StarterKit.configure({ heading: { levels: [2, 3, 4] }, horizontalRule: false, underline: false, link: LINK }),
    TableToText,
    Markdown,
  ];
}

// prompt: true — к облегчённому набору добавляются блок промта, заголовки (h2–h4) и таблицы (длинный текст страницы «Стена»; сервер чистит его профилем wall).
export function createExtensions({ nodeViews = false, light = false, minimal = false, prompt: withPrompt = false } = {}) {
  if (light) return lightExtensions(withPrompt, nodeViews);
  if (minimal) return minimalExtensions();
  const prompt = nodeViews ? Prompt.extend({ addNodeView: () => promptView }) : Prompt;
  const googleEmbed = nodeViews ? GoogleEmbed.extend({ addNodeView: () => googleEmbedView }) : GoogleEmbed;
  const image = (nodeViews ? Image.extend({ addNodeView: () => imageView }) : Image).configure({ inline: false, allowBase64: false });
  return [
    StarterKit.configure({
      heading: { levels: [2, 3, 4] },
      underline: false,
      link: LINK,
    }),
    Highlight.configure({ multicolor: false }),
    image,
    Table.configure({ resizable: true, cellMinWidth: 60 }),
    TableRow,
    HeaderCell,
    Cell,
    TablePaste,
    TaskList,
    TaskItem.configure({ nested: true, HTMLAttributes: { 'data-type': 'taskItem' }, a11y: { checkboxLabel: taskLabel } }),
    DetailsMd,
    DetailsSummaryPlain,
    DetailsContentPlain,
    prompt,
    googleEmbed,
    Markdown,
  ];
}
