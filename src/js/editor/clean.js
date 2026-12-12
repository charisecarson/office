// Очистка HTML в браузере: тот же белый список, что у сервера (Sanitizer::clean). Нужна для режима «Исходный код»:
// показать, что будет убрано, до сохранения. Сервер чистит в любом случае и остаётся главной защитой.

import { parseGoogleUrl } from '../google-url.js';

export const MAX_HTML = 1000000;
export const MAX_CELLS = 2500;
// colspan и rowspan: 1–99, как на сервере (Sanitizer::clean_cell). Огромное значение растягивает сетку таблицы и вешает вкладку.
export const MAX_SPAN = 99;

export function spanValue(value) {
  const n = Number.parseInt(value ?? '1', 10);
  return Number.isFinite(n) && n >= 1 ? Math.min(n, MAX_SPAN) : 1;
}

export const CELL_BG = ['grey', 'yellow', 'sand', 'red', 'green', 'teal', 'blue', 'violet'];
export const CELL_ALIGN = ['left', 'center', 'right'];

const FILE_SRC = /^\/file\/(\d+)-([0-9a-f]{32})\/[^"\s<>]*$/;
const HREF = /^(?:https?:\/\/|mailto:|tel:)/i;
const STYLE_DECL = /(?:^|;)\s*(width|min-width)\s*:\s*(\d{1,4}(?:\.\d{1,2})?(?:px|%))\s*(?=;|$)/gi;
const SPAN = /^[1-9]\d?$/;
const COLWIDTH = /^\d{1,4}(?:,\d{1,4})*$/;
// Невидимые управляющие символы (тот же набор у сервера, Sanitizer::INVISIBLE): U+200D и U+200C остаются, без них ломаются эмодзи и сложные письменности.
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

const SPAN_ATTRS = ['colspan', 'rowspan', 'colwidth', 'data-align', 'data-bg'];
const ALLOWED = {
  p: [], br: [], h2: [], h3: [], h4: [], strong: [], em: [], s: [], mark: [], code: [], pre: [],
  ul: ['data-type'], ol: [], li: ['data-type', 'data-checked'], blockquote: [], hr: [],
  a: ['href'], img: ['src', 'alt'],
  table: ['style'], colgroup: [], col: ['style'], thead: [], tbody: [], tr: [], th: SPAN_ATTRS, td: SPAN_ATTRS,
  details: [], summary: [], div: ['data-type', 'data-title', 'data-url', 'data-kind'],
};

// Содержимое этих тегов не текст поста: убираются целиком.
const DROP = new Set(['script', 'style', 'template', 'noscript', 'iframe', 'frame', 'frameset', 'object', 'embed', 'svg', 'math', 'textarea', 'select', 'button', 'head', 'title', 'meta', 'link', 'base', 'audio', 'video', 'canvas', 'form']);

// В ячейке таблицы только абзацы и списки (схема редактора): остальные блоки становятся абзацами или раскрываются.
const CELL_FLATTEN = new Set(['h2', 'h3', 'h4', 'pre', 'blockquote', 'div', 'details', 'summary', 'hr', 'img']);

const line = (text) => text.replace(/\s+/g, ' ').trim();

function cleanStyle(value) {
  const out = [];
  for (const m of String(value ?? '').matchAll(STYLE_DECL)) out.push(`${m[1].toLowerCase()}:${m[2].toLowerCase()}`);
  return out.join(';');
}

// Служебная разметка галочки редактора (label > input, span прямо в пункте): её убирает и сервер, о ней не сообщаем.
function isTaskService(node) {
  const item = (n) => n?.localName === 'li' && n.getAttribute('data-type') === 'taskItem';
  if (node.localName === 'label') return item(node.parentElement);
  if (node.localName === 'input' || node.localName === 'span') return node.parentElement?.localName === 'label' && item(node.parentElement.parentElement);
  return false;
}

function attrValue(tag, name, value) {
  switch (`${tag} ${name}`) {
    case 'a href':
      return HREF.test(value) ? value : null;
    case 'img alt':
      return line(value).slice(0, 255);
    case 'table style':
    case 'col style':
      return cleanStyle(value) || null;
    case 'ul data-type':
      return value === 'taskList' ? value : null;
    case 'li data-type':
      return value === 'taskItem' ? value : null;
    case 'li data-checked':
      return value === 'true' || value === 'false' ? value : null;
    case 'div data-type':
      return value === 'prompt' || value === 'detailsContent' || value === 'gdoc' ? value : null;
    case 'div data-title':
      return line(value).slice(0, 255);
    case 'div data-url':
      return parseGoogleUrl(value)?.url ?? null;
    case 'div data-kind':
      return value === 'document' || value === 'spreadsheets' || value === 'presentation' ? value : null;
    default:
      break;
  }
  if (tag === 'td' || tag === 'th') {
    if (name === 'colspan' || name === 'rowspan') return SPAN.test(value) ? value : null;
    if (name === 'colwidth') return COLWIDTH.test(value) ? value : null;
    if (name === 'data-align') return CELL_ALIGN.includes(value) ? value : null;
    if (name === 'data-bg') return CELL_BG.includes(value) ? value : null;
  }
  return value;
}

/**
 * Чистит HTML по белому списку. Возвращает { html, removed }: removed — что пришлось убрать, словами для сообщения.
 */
export function cleanHtml(source) {
  const removed = new Set();
  let text = String(source ?? '');
  if (CONTROL.test(text)) {
    removed.add('служебные символы');
    text = text.replace(CONTROL, '');
  }
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${text}`, 'text/html');

  const walk = (parent) => {
    [...parent.childNodes].forEach((node) => {
      if (node.nodeType === 8) {
        node.remove();
        return;
      }
      if (node.nodeType !== 1) return;
      const tag = node.localName;
      if (DROP.has(tag)) {
        removed.add(`тег <${tag}> вместе с содержимым`);
        node.remove();
        return;
      }
      if (tag === 'table' && node.parentElement?.closest('table')) {
        removed.add('вложенная таблица (остался только текст ячеек)');
        const paras = [...node.querySelectorAll('td, th')].map((c) => line(c.textContent)).filter(Boolean).map((t) => {
          const p = doc.createElement('p');
          p.textContent = t;
          return p;
        });
        node.replaceWith(...paras);
        return;
      }
      walk(node);
      if (node.parentElement?.closest('td, th') && CELL_FLATTEN.has(tag)) {
        removed.add(`в ячейке таблицы <${tag}> заменён: ячейка хранит абзацы и списки`);
        if (tag === 'hr' || tag === 'img') node.remove();
        else if (/^(?:h[2-4]|pre)$/.test(tag)) {
          const p = doc.createElement('p');
          p.append(...node.childNodes);
          node.replaceWith(p);
        } else node.replaceWith(...node.childNodes);
        return;
      }
      if (!(tag in ALLOWED)) {
        if (!isTaskService(node)) removed.add(`тег <${tag}>`);
        node.replaceWith(...node.childNodes);
        return;
      }
      const keep = ALLOWED[tag];
      [...node.attributes].forEach((attr) => {
        const name = attr.name.toLowerCase();
        const value = keep.includes(name) ? attrValue(tag, name, attr.value) : null;
        if (value === null) {
          removed.add(/^on/.test(name) ? `обработчик ${name}` : `атрибут ${name}${keep.includes(name) ? ` со значением «${line(attr.value).slice(0, 40)}»` : ''} у <${tag}>`);
          node.removeAttribute(attr.name);
        } else if (value !== attr.value) {
          if (name === 'style' && value.split(';').length < attr.value.split(';').filter((d) => d.trim()).length) removed.add(`часть стиля у <${tag}>: остаются только ширина`);
          node.setAttribute(name, value);
        }
      });
      if (tag === 'img' && !FILE_SRC.test(node.getAttribute('src') ?? '')) {
        removed.add('изображение не из файлов приложения');
        node.remove();
      }
      if (tag === 'div') {
        const dt = node.getAttribute('data-type');
        if (dt === 'gdoc') {
          const parsed = parseGoogleUrl(node.getAttribute('data-url') ?? '');
          if (!parsed) {
            removed.add('вставка Google с некорректной ссылкой');
            node.removeAttribute('data-type');
            node.removeAttribute('data-url');
            node.removeAttribute('data-kind');
            node.removeAttribute('data-title');
          } else {
            node.setAttribute('data-kind', parsed.kind);
            node.setAttribute('data-url', parsed.url);
            if (!node.hasAttribute('data-title')) node.setAttribute('data-title', '');
          }
        } else {
          node.removeAttribute('data-url');
          node.removeAttribute('data-kind');
          if (dt !== 'prompt') node.removeAttribute('data-title');
        }
      }
    });
  };
  walk(doc.body);
  doc.body.querySelectorAll('table').forEach((table) => {
    let budget = MAX_CELLS;
    [...table.rows].forEach((row) => {
      budget -= row.cells.length;
      if (budget < 0) {
        removed.add(`в таблице больше ${MAX_CELLS} ячеек: лишние строки убраны`);
        row.remove();
      }
    });
  });
  let html = doc.body.innerHTML.trim();
  // Символ мог прийти числовой записью (&#x202E;): после разбора он уже символ.
  if (CONTROL.test(html)) {
    removed.add('служебные символы');
    html = html.replace(CONTROL, '');
  }
  return { html, removed: [...removed] };
}

// Текст без пробелов: им сверяется, что редактор принял всё содержимое.
export function bareText(text) {
  return String(text ?? '').replace(/\s+/g, '');
}

export function htmlText(html) {
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${html}`, 'text/html');
  return bareText(doc.body.textContent);
}

const BLOCK_END = /(<\/(?:p|h[2-4]|li|ul|ol|blockquote|pre|table|thead|tbody|tr|colgroup|details|summary|div)>|<hr>|<col[^>]*>)(?!\n)/g;

// HTML для показа в режиме «Исходный код»: каждый блок с новой строки. Внутри pre переносов не добавляем.
export function prettyHtml(html) {
  const parts = String(html).split(/(<pre>[\s\S]*?<\/pre>)/);
  return parts.map((part, i) => (i % 2 ? part : part.replace(BLOCK_END, '$1\n'))).join('').replace(/<\/pre>(?!\n)/g, '</pre>\n').trim();
}
