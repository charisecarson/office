import { el, icon } from '../text.js';
import { linkEl } from '../tool-link.js';

export const parseDoc = (html) => new DOMParser().parseFromString(`<!doctype html><body>${html}`, 'text/html');
const sp = (t) => document.createTextNode(t);

const ENT_TAG_RE = /&lt;\s*\/?\s*(?:p|br|h[1-6]|strong|b|em|i|s|del|mark|ul|ol|li|blockquote|hr|a|table|thead|tbody|tr|th|td|details|summary|div|span)\b[^&]*&gt;/i;
const BLOCK_TAG_RE = /<(?:p|h[1-6]|ul|ol|li|blockquote|table|details|hr|div)\b/i;

export function unescapeRichHtml(raw) {
  let s = String(raw ?? '').trim();
  if (!s) return '';
  const fence = /^```(?:html)?\s*\r?\n([\s\S]*?)\r?\n?```\s*$/i.exec(s);
  if (fence) s = fence[1].trim();
  if (/<(?:code|pre)\b/i.test(s)) return s;
  for (let pass = 0; pass < 2; pass += 1) {
    if (s.includes('&amp;lt;')) {
      s = s.replace(/&amp;lt;/gi, '&lt;').replace(/&amp;gt;/gi, '&gt;').replace(/&amp;quot;/gi, '&quot;');
    }
    if (!ENT_TAG_RE.test(s)) break;
    if (/<(?:h[1-6]|ul|ol|li|strong|b|em|i|blockquote|table|details|hr|a)\b/i.test(s)) break;
    const decoded = parseDoc(s).body.textContent || '';
    if (BLOCK_TAG_RE.test(decoded)) {
      const unwrapped = s
        .replace(/<\/p>\s*<p[^>]*>/gi, '\n')
        .replace(/^<p[^>]*>|<\/p>$/gi, '')
        .replace(/<br\s*\/?>/gi, '\n');
      s = parseDoc(unwrapped).body.textContent || '';
    } else {
      s = s.replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"');
    }
  }
  return s;
}

// Блок промта: заголовок, кнопка «Копировать» внутри блока (копирует общий обработчик initPromptCopy) и текст. Разметка и стили те же, что у постов.
export function promptEl(title, text, showKind = true) {
  const box = el('div', 'prompt');
  box.dataset.type = 'prompt';
  const bar = el('div', 'prompt__bar');
  const name = el('span', 'prompt__title');
  if (showKind) name.append(document.createTextNode(title ? `${title} ` : ''), el('span', 'prompt__kind', 'промт'));
  else name.textContent = title || '';
  const copy = el('button', 'prompt__copy');
  copy.type = 'button';
  copy.append(icon('copy', 'icon--sm'), document.createTextNode('Копировать'));
  bar.append(icon('prompt', 'icon--sm'), name, copy);
  const pre = el('pre');
  pre.textContent = text;
  box.append(bar, pre);
  return box;
}

// Описание: абзацы, заголовки h2–h4, таблицы, списки (в том числе с галочками), выделение, код, ссылки, блок промта. Остальное разворачивается в содержимое.
// Без onTick галочки только показываются (отметить их нельзя).
export function renderRich(html, onTick) {
  const root = el('div', 'gn-rich');
  let task = 0;
  const walk = (node, into, depth) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) {
        into.append(sp(n.nodeValue));
        continue;
      }
      if (n.nodeType !== 1 || depth > 8) continue;
      const tag = n.tagName;
      if (tag === 'BR') {
        into.append(el('br'));
      } else if (tag === 'DIV' && n.getAttribute('data-type') === 'prompt') {
        into.append(promptEl(n.getAttribute('data-title') ?? '', n.querySelector('pre')?.textContent ?? n.textContent));
      } else if (tag === 'A') {
        into.append(linkEl(n.textContent, n.getAttribute('href') ?? ''));
      } else if (tag === 'LI' && n.getAttribute('data-type') === 'taskItem') {
        const li = el('li', 'gn-task');
        const index = task;
        task += 1;
        const box = el('input', 'gn-task__box');
        box.type = 'checkbox';
        box.checked = n.getAttribute('data-checked') === 'true';
        box.setAttribute('aria-label', `Пункт: ${n.textContent.replace(/\s+/g, ' ').trim().slice(0, 60) || 'без текста'}`);
        if (onTick) box.addEventListener('change', () => onTick(index, box.checked));
        else box.disabled = true;
        const text = el('div', 'gn-task__t');
        walk(n, text, depth + 1);
        li.dataset.checked = String(box.checked);
        li.append(box, text);
        into.append(li);
      } else if (tag === 'HR') {
        into.append(el('hr'));
      } else if (['P', 'LI', 'STRONG', 'EM', 'S', 'MARK', 'CODE', 'BLOCKQUOTE', 'PRE', 'DETAILS', 'SUMMARY'].includes(tag)) {
        const out = el(tag.toLowerCase());
        walk(n, out, depth + 1);
        into.append(out);
      } else if (tag === 'B' || tag === 'I' || tag === 'DEL' || tag === 'H1') {
        const map = { B: 'strong', I: 'em', DEL: 's', H1: 'h2' };
        const out = el(map[tag]);
        walk(n, out, depth + 1);
        into.append(out);
      } else if (tag === 'H2' || tag === 'H3' || tag === 'H4') {
        const out = el(tag.toLowerCase());
        walk(n, out, depth + 1);
        into.append(out);
      } else if (tag === 'TABLE') {
        // Таблица: только строки и ячейки с числами объединения, выравниванием и фоном из набора; ширины и стили не переносятся.
        const wrap = el('div', 'gn-table');
        const table = el('table');
        for (const row of n.querySelectorAll('tr')) {
          if (row.closest('table') !== n) continue;
          const tr = el('tr');
          for (const c of row.children) {
            if (c.tagName !== 'TH' && c.tagName !== 'TD') continue;
            const cell = el(c.tagName.toLowerCase());
            for (const k of ['colspan', 'rowspan']) {
              const num = Number.parseInt(c.getAttribute(k) ?? '', 10);
              if (num > 1 && num <= 50) cell.setAttribute(k, String(num));
            }
            const align = c.getAttribute('data-align');
            if (align === 'center' || align === 'right') cell.dataset.align = align;
            const bg = c.getAttribute('data-bg');
            if (bg && /^[a-z]{3,6}$/.test(bg)) cell.dataset.bg = bg;
            walk(c, cell, depth + 1);
            tr.append(cell);
          }
          table.append(tr);
        }
        wrap.append(table);
        into.append(wrap);
      } else if (tag === 'UL' || tag === 'OL') {
        const out = el(tag.toLowerCase(), n.getAttribute('data-type') === 'taskList' ? 'gn-tasks' : '');
        walk(n, out, depth + 1);
        into.append(out);
      } else {
        walk(n, into, depth + 1);
      }
    }
  };
  walk(parseDoc(unescapeRichHtml(html)).body, root, 0);
  return root;
}
