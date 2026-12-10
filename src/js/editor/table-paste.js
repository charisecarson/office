// Вставка таблиц из буфера обмена (Word, Excel, браузеры, CKEditor, текст с табуляциями).
// HTML приводится к виду, который принимает схема редактора: ячейка — абзацы и списки, объединение — colspan и rowspan,
// сетка без дыр и наложений. Содержимое самой вставки ничему не доверяем: всё, что не абзац, список и таблица, отбрасывается.
import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { DOMParser as PMParser } from '@tiptap/pm/model';
import { CELL_ALIGN, CELL_BG, MAX_SPAN, spanValue as span } from './clean.js';

export const MAX_CELLS = 2500;
export const MAX_COLS = 50;
export { MAX_SPAN };
const MAX_DEPTH = 40;

const DROP = new Set(['script', 'style', 'template', 'noscript', 'iframe', 'frame', 'frameset', 'object', 'embed', 'svg', 'math', 'textarea', 'select', 'button', 'input', 'label', 'head', 'title', 'meta', 'link', 'base', 'audio', 'video', 'canvas', 'form', 'img', 'picture', 'colgroup', 'col', 'hr']);
const BLOCK = 'p,div,h1,h2,h3,h4,h5,h6,blockquote,pre,ul,ol,li,table,figure,section,article,header,footer,aside,dl,dt,dd,address,center,details,summary,caption,figcaption,tr,td,th';
const HEADING_LIKE = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'dt', 'dd', 'address', 'figcaption', 'caption', 'summary']);

const blank = (text) => /^[\s ​]*$/.test(text);
const hidden = (el) => el.hasAttribute('hidden') || /display\s*:\s*none/i.test(el.getAttribute('style') ?? '');
const hasBlock = (el) => el.querySelector(BLOCK) !== null;

function paragraph(doc, nodes) {
  const p = doc.createElement('p');
  nodes.forEach((n) => p.append(n.cloneNode(true)));
  return p;
}

/** Содержимое элемента — в плоский список блоков: абзацы и списки. Остальные теги раскрываются, их текст остаётся. */
function blocksFrom(parent, doc, out, depth = 0) {
  if (depth > MAX_DEPTH) {
    if (!blank(parent.textContent)) out.push(paragraph(doc, [doc.createTextNode(parent.textContent.trim())]));
    return;
  }
  let run = [];
  const flush = () => {
    while (run.length && run[0].localName === 'br') run.shift();
    while (run.length && run[run.length - 1].localName === 'br') run.pop();
    if (run.some((n) => (n.nodeType === 3 ? !blank(n.nodeValue) : n.localName !== 'br' && !blank(n.textContent)))) out.push(paragraph(doc, run));
    run = [];
  };
  for (const node of [...parent.childNodes]) {
    if (node.nodeType === 3) {
      run.push(node);
      continue;
    }
    if (node.nodeType !== 1) continue;
    const tag = node.localName;
    if (DROP.has(tag) || hidden(node)) continue;
    if (tag === 'br') {
      run.push(node);
    } else if (tag === 'ul' || tag === 'ol') {
      flush();
      const list = listFrom(node, doc, depth + 1);
      if (list) out.push(list);
    } else if (tag === 'table') {
      flush();
      [...node.rows].forEach((row) => [...row.cells].forEach((cell) => !hidden(cell) && blocksFrom(cell, doc, out, depth + 1)));
    } else if (tag === 'pre') {
      flush();
      const lines = node.textContent.replace(/\r/g, '').split('\n');
      const nodes = [];
      lines.forEach((l, i) => {
        if (i) nodes.push(doc.createElement('br'));
        nodes.push(doc.createTextNode(l));
      });
      run = nodes;
      flush();
    } else if (HEADING_LIKE.has(tag) && !hasBlock(node)) {
      flush();
      run = [...node.childNodes];
      flush();
    } else if (node.matches(BLOCK) || hasBlock(node)) {
      flush();
      blocksFrom(node, doc, out, depth + 1);
    } else {
      run.push(node);
    }
  }
  flush();
}

function listFrom(source, doc, depth) {
  const list = doc.createElement(source.localName);
  [...source.childNodes].forEach((child) => {
    if (child.nodeType === 3 && blank(child.nodeValue)) return;
    if (child.nodeType !== 1 && child.nodeType !== 3) return;
    if (child.nodeType === 1 && (DROP.has(child.localName) || hidden(child))) return;
    const blocks = [];
    if (child.nodeType === 3) blocks.push(paragraph(doc, [child]));
    else blocksFrom(child.localName === 'li' ? child : { childNodes: [child], textContent: child.textContent }, doc, blocks, depth);
    if (!blocks.length || blocks[0].localName !== 'p') blocks.unshift(doc.createElement('p'));
    const li = doc.createElement('li');
    li.append(...blocks);
    list.append(li);
  });
  return list.childElementCount ? list : null;
}

function cellAlign(cell) {
  const value = (cell.getAttribute('data-align') || cell.style?.textAlign || cell.getAttribute('align') || '').trim().toLowerCase();
  return CELL_ALIGN.includes(value) && value !== 'left' ? value : null;
}

/** Таблица из буфера → чистая таблица с ровной сеткой. null, если в ней нет ячеек. */
export function normalizeTable(source, doc) {
  let rows = [...source.rows].filter((r) => !hidden(r) && [...r.cells].some((c) => !hidden(c)));
  let budget = MAX_CELLS;
  const kept = [];
  for (const row of rows) {
    const n = [...row.cells].filter((c) => !hidden(c)).length;
    if (n > budget) break;
    budget -= n;
    kept.push(row);
  }
  rows = kept;
  if (!rows.length) return null;

  const inHead = (row) => row.parentElement?.localName === 'thead';
  const firstRowHeader = inHead(rows[0]) || [...rows[0].cells].every((c) => c.localName === 'th');
  const occupied = rows.map(() => new Set());
  const placed = [];
  let width = 0;
  rows.forEach((row, r) => {
    let c = 0;
    for (const cell of [...row.cells]) {
      if (hidden(cell)) continue;
      while (occupied[r].has(c)) c += 1;
      if (c >= MAX_COLS) break;
      let cs = Math.min(span(cell.getAttribute('colspan')), MAX_COLS - c);
      let k = 1;
      while (k < cs && !occupied[r].has(c + k)) k += 1;
      cs = k;
      const rs = Math.min(span(cell.getAttribute('rowspan')), rows.length - r);
      for (let i = 0; i < rs; i += 1) for (let j = 0; j < cs; j += 1) occupied[r + i].add(c + j);
      const blocks = [];
      blocksFrom(cell, doc, blocks);
      const header = cell.localName === 'th' || inHead(row) || (r === 0 && firstRowHeader);
      placed.push({ r, c, cs, rs, header, blocks, align: cellAlign(cell) ?? (cell.querySelector('p, div') ? cellAlign(cell.querySelector('p, div')) : null), bg: CELL_BG.includes(cell.getAttribute('data-bg')) ? cell.getAttribute('data-bg') : null });
      width = Math.max(width, c + cs);
      c += cs;
    }
  });
  if (!placed.length) return null;

  const table = doc.createElement('table');
  const body = doc.createElement('tbody');
  table.append(body);
  const pm = source.getAttribute('data-pm-slice');
  if (pm !== null) table.setAttribute('data-pm-slice', pm);
  rows.forEach((_, r) => {
    const tr = doc.createElement('tr');
    const cells = placed.filter((p) => p.r === r).map((p) => p);
    for (let c = 0; c < width; c += 1) {
      if (!occupied[r].has(c)) cells.push({ r, c, cs: 1, rs: 1, header: inHead(rows[r]) || (r === 0 && firstRowHeader), blocks: [] });
    }
    cells.sort((a, b) => a.c - b.c).forEach((p) => {
      const td = doc.createElement(p.header ? 'th' : 'td');
      if (p.cs > 1) td.setAttribute('colspan', String(p.cs));
      if (p.rs > 1) td.setAttribute('rowspan', String(p.rs));
      if (p.align) td.setAttribute('data-align', p.align);
      if (p.bg) td.setAttribute('data-bg', p.bg);
      td.append(...(p.blocks.length ? p.blocks : [doc.createElement('p')]));
      tr.append(td);
    });
    body.append(tr);
  });
  return table;
}

const PARTS = 'tbody, thead, tfoot, tr, td, th';

/** Ячейки, строки и секции вне <table> (вставка одной ячейки, обрезанный буфер): каждая подряд идущая группа заворачивается в таблицу. */
function wrapOrphans(root, doc) {
  const orphans = [...root.querySelectorAll(PARTS)].filter((el) => !el.parentElement?.closest(`table, ${PARTS}`));
  const done = new Set();
  orphans.forEach((first) => {
    if (done.has(first)) return;
    const run = [first];
    for (let next = first.nextSibling; next; next = next.nextSibling) {
      if (next.nodeType === 3 && blank(next.nodeValue)) continue;
      if (next.nodeType !== 1 || !next.matches(PARTS)) break;
      run.push(next);
    }
    run.forEach((el) => done.add(el));
    const table = doc.createElement('table');
    const body = doc.createElement('tbody');
    table.append(body);
    first.before(table);
    let row = null;
    run.forEach((el) => {
      if (/^(?:td|th)$/.test(el.localName)) {
        if (!row) {
          row = doc.createElement('tr');
          body.append(row);
        }
        row.append(el);
        return;
      }
      row = null;
      if (el.localName === 'tr') body.append(el);
      else table.append(el);
    });
  });
}

/** HTML из буфера: каждая верхняя таблица заменяется чистой. Всё остальное не трогаем: им занимается схема. */
export function normalizeTablesHtml(html) {
  if (!/<(?:table|tbody|thead|tfoot|tr|td|th)\b/i.test(html)) return html;
  const holder = document.createElement('template');
  holder.innerHTML = html;
  const root = holder.content;
  wrapOrphans(root, document);
  const top = [...root.querySelectorAll('table')].filter((t) => !t.parentElement?.closest('table'));
  top.forEach((t) => {
    const clean = normalizeTable(t, document);
    if (clean) t.replaceWith(clean);
    else t.remove();
  });
  return holder.innerHTML;
}

/** Для редактора без таблиц (комментарий): каждая ячейка — абзац с её текстом, остальная разметка таблицы раскрывается. */
export function flattenTablesHtml(html) {
  if (!/<(?:table|tbody|thead|tfoot|tr|td|th)\b/i.test(html)) return html;
  const holder = document.createElement('template');
  holder.innerHTML = html;
  const root = holder.content;
  root.querySelectorAll('td, th').forEach((cell) => {
    cell.querySelectorAll('p, div, li, br').forEach((block) => block.after(' '));
    const text = cell.textContent.replace(/\s+/g, ' ').trim();
    if (!text) {
      cell.remove();
      return;
    }
    const p = document.createElement('p');
    p.textContent = text;
    cell.replaceWith(p);
  });
  root.querySelectorAll('table, thead, tbody, tfoot, tr, caption, colgroup, col').forEach((el) => el.replaceWith(...(el.localName === 'col' ? [] : el.childNodes)));
  return holder.innerHTML;
}

const TABLE_TAG = /<(\/?)table\b/gi;

// Верхние HTML-таблицы внутри текста (вне блоков кода) → чистые, как при вставке. Границы ищутся одним проходом по тегам.
function tablesInText(text) {
  let out = '';
  let last = 0;
  let depth = 0;
  let start = 0;
  let gt = -2;
  const closeOf = (from) => {
    if (gt < from) gt = text.indexOf('>', from);
    return gt;
  };
  const swap = (end) => {
    out += text.slice(last, start) + normalizeTablesHtml(text.slice(start, end));
    last = end;
  };
  TABLE_TAG.lastIndex = 0;
  for (let m = TABLE_TAG.exec(text); m; m = TABLE_TAG.exec(text)) {
    const end = closeOf(m.index);
    if (end < 0) break;
    TABLE_TAG.lastIndex = end + 1;
    if (m[1]) {
      if (depth > 0 && --depth === 0) swap(end + 1);
    } else if (depth++ === 0) {
      start = m.index;
    }
  }
  if (depth > 0) swap(text.length);
  return out + text.slice(last);
}

/** Markdown с HTML-таблицами (импорт): таблицы приводятся к ровной сетке с пределами вставки, блоки кода не трогаются. */
export function normalizeMdTables(md) {
  if (!/<table\b/i.test(md)) return md;
  const out = [];
  let fence = null;
  let buf = [];
  const flush = () => {
    if (buf.length) out.push(tablesInText(buf.join('\n')));
    buf = [];
  };
  for (const raw of md.split('\n')) {
    const f = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(raw);
    if (fence) {
      out.push(raw);
      if (f && f[1][0] === fence.ch && f[1].length >= fence.len && !f[2].trim()) fence = null;
    } else if (f) {
      flush();
      fence = { ch: f[1][0], len: f[1].length };
      out.push(raw);
    } else {
      buf.push(raw);
    }
  }
  flush();
  return out.join('\n');
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Текст с табуляциями (так Excel кладёт ячейки в text/plain) → строки и ячейки; ячейка в кавычках может содержать переводы строк. */
export function parseTsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let atStart = true;
  const src = String(text).replace(/\r\n?/g, '\n');
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"' && atStart) {
      quoted = true;
      atStart = false;
    } else if (ch === '\t') {
      row.push(cell);
      cell = '';
      atStart = true;
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      atStart = true;
    } else {
      cell += ch;
      atStart = false;
    }
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** Таблица из текста с табуляциями или null, если текст на таблицу не похож (код с отступами, обычные строки). */
export function tsvToHtml(text) {
  const src = String(text ?? '');
  if (!src.includes('\t') || src.length > 2000000) return null;
  const rows = parseTsv(src).filter((r) => r.some((c) => c.trim() !== '') || r.length > 1);
  const inner = (r) => r.some((c, i) => i > 0 && c !== '' && r[0].trim() !== '');
  if (rows.length < 2 || rows.filter(inner).length < 2 || rows.every((r) => r.length < 2)) return null;
  const html = rows
    .map((r) => `<tr>${r.map((c) => `<td>${c.replace(/\r/g, '').split('\n').map((l) => `<p>${esc(l.trim())}</p>`).join('')}</td>`).join('')}</tr>`)
    .join('');
  return `<table><tbody>${html}</tbody></table>`;
}

/** Плагин редактора без таблиц: вставленная таблица превращается в абзацы с текстом ячеек. */
export const TableToText = Extension.create({
  name: 'tableToText',
  addProseMirrorPlugins() {
    return [new Plugin({ props: { transformPastedHTML: (html) => flattenTablesHtml(html) } })];
  },
});

/** Плагин редактора: чистит таблицы из HTML-буфера и делает таблицу из текста с табуляциями (кроме Ctrl+Shift+V и блока кода). */
export const TablePaste = Extension.create({
  name: 'tablePaste',
  addProseMirrorPlugins() {
    const { schema } = this.editor;
    return [
      new Plugin({
        props: {
          transformPastedHTML: (html) => normalizeTablesHtml(html),
          clipboardTextParser: (text, $context, plain) => {
            if (plain || $context.parent.type.spec.code) return null;
            const html = tsvToHtml(text);
            if (!html) return null;
            const tpl = document.createElement('template');
            tpl.innerHTML = normalizeTablesHtml(html);
            return PMParser.fromSchema(schema).parseSlice(tpl.content, { preserveWhitespace: false, context: $context });
          },
        },
      }),
    ];
  },
});
