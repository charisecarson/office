import { Node, mergeAttributes } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import Highlight from '@tiptap/extension-highlight';
import Image from '@tiptap/extension-image';
import { Table, TableRow, TableHeader, TableCell } from '@tiptap/extension-table';
import { Details, DetailsSummary, DetailsContent } from '@tiptap/extension-details';

const PROMPT_FENCE = /^```prompt(?:[ \t]+title="((?:[^"\\\n]|\\.)*)")?[ \t]*\n([\s\S]*?)\n```[ \t]*(?:\n|$)/;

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

const Cell = TableCell.extend({ content: 'paragraph' });
const HeaderCell = TableHeader.extend({ content: 'paragraph' });

export function createExtensions({ nodeViews = false } = {}) {
  const prompt = nodeViews ? Prompt.extend({ addNodeView: () => promptView }) : Prompt;
  return [
    StarterKit.configure({
      heading: { levels: [2, 3, 4] },
      underline: false,
      link: {
        openOnClick: false,
        autolink: true,
        protocols: ['http', 'https', 'mailto'],
        HTMLAttributes: { target: null, rel: null, class: null },
      },
    }),
    Highlight.configure({ multicolor: false }),
    Image.configure({ inline: false, allowBase64: false }),
    Table.configure({ resizable: true, cellMinWidth: 60 }),
    TableRow,
    HeaderCell,
    Cell,
    DetailsMd,
    DetailsSummaryPlain,
    DetailsContentPlain,
    prompt,
    Markdown,
  ];
}
