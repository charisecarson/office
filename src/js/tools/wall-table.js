import { el, icon } from '../text.js';
import { linkEl } from '../tool-link.js';
import { ib, pill } from './wall-view.js';
import { BY_TITLE, TITLE_W, ariaSort, cellText, colWidth, fmtDate, fmtNumber, tableWidth, valueIds } from './wall-lib.js';

// Табличный вид «Стены»: одна строка на карточку, колонки по полям, только чтение (правка — той же формой, что у карточки). Значения приходят
// от пользователя и выводятся только через textContent и linkEl (http, https, mailto); innerHTML не применяется, длинный текст показан простым текстом.
// Здесь только построение узлов; события, порядок и сортировку ведёт wall-page.js.

const tip = (node, text) => {
  if (text) node.title = text;
  return node;
};

function valueNode(field, card) {
  const v = card.values?.[field.id];
  switch (field.type) {
    case 'select': {
      const o = field.options.find((x) => x.id === v);
      return o ? pill(o) : null;
    }
    case 'tags': {
      const list = valueIds(card, field).map((id) => field.options.find((x) => x.id === id)).filter(Boolean);
      if (!list.length) return null;
      const box = el('span', 'wl-pills wl-pills--row');
      box.append(...list.map((o) => pill(o, true)));
      return box;
    }
    case 'check': {
      if (v !== true) return null;
      const ok = el('span', 'wl-ok');
      ok.append(icon('check', 'icon--sm'), document.createTextNode('Да'));
      return ok;
    }
    case 'link': return typeof v === 'string' && v ? linkEl(v.replace(/^https?:\/\//, ''), v, 'wl-link') : null;
    case 'date': return typeof v === 'string' && v ? document.createTextNode(fmtDate(v)) : null;
    case 'number': return v === undefined || v === null ? null : el('span', 'wl-num', fmtNumber(v));
    default: {
      const text = cellText(card, field);
      return text ? document.createTextNode(text) : null;
    }
  }
}

export function colgroup(fields, showTitle = true) {
  const g = el('colgroup');
  if (showTitle) {
    const first = el('col');
    first.style.width = `${TITLE_W}px`;
    g.append(first);
  }
  for (const f of fields) {
    const c = el('col');
    c.style.width = `${colWidth(f)}px`;
    g.append(c);
  }
  return g;
}

// Шапка: у каждого столбца кнопка сортировки (по возрастанию, по убыванию, снять); aria-sort и стрелка обновляются в updateHead.
export function buildHead(fields, showTitle = true) {
  const head = el('thead');
  const tr = el('tr');
  const th = (id, name, type) => {
    const cell = el('th', 'wl-t__h');
    cell.scope = 'col';
    cell.dataset.sort = id;
    if (type) cell.dataset.t = type;
    const b = el('button', 'wl-t__sort');
    b.type = 'button';
    b.dataset.sort = id;
    b.append(el('span', 'wl-t__sn', name), el('span', 'wl-t__ar'));
    b.querySelector('.wl-t__ar').setAttribute('aria-hidden', 'true');
    cell.append(b);
    return cell;
  };
  if (showTitle) tr.append(th(BY_TITLE, 'Название', ''));
  for (const f of fields) tr.append(th(f.id, f.name, f.type));
  head.append(tr);
  return head;
}

export function updateHead(head, sort) {
  for (const cell of head.querySelectorAll('th[data-sort]')) {
    const id = cell.dataset.sort;
    const dir = ariaSort(sort, id);
    cell.setAttribute('aria-sort', dir);
    const b = cell.firstElementChild;
    b.querySelector('.wl-t__ar').textContent = dir === 'ascending' ? '↑' : dir === 'descending' ? '↓' : '';
    const name = b.querySelector('.wl-t__sn').textContent;
    b.setAttribute('aria-label', `Сортировать по полю «${name}»${dir === 'ascending' ? ': сейчас по возрастанию' : dir === 'descending' ? ': сейчас по убыванию' : ''}`);
  }
}

// Строка карточки. Кнопка с названием (data-act="edit") открывает форму правки и доступна с клавиатуры; щелчок по остальной строке делает то же.
export function buildRow(card, fields, showTitle = true) {
  const title = card.title;
  const tr = el('tr', card.fav ? 'wl-t__r is-fav' : 'wl-t__r');
  tr.dataset.id = card.id;
  if (card.pin) tr.dataset.pin = '1';

  if (showTitle) {
    const first = el('th', 'wl-t__n');
    first.scope = 'row';
    const box = el('div', 'wl-t__nw');
    const grip = ib('grip', 'grip', `Порядок карточки «${title}»: Alt + ↑ / ↓`, 'wl-hov wl-grip');
    const open = el('button', 'wl-t__open', title);
    open.type = 'button';
    open.dataset.act = 'edit';
    open.title = title;
    open.setAttribute('aria-label', `Править карточку «${title}»`);
    const star = ib('fav', 'star', card.fav ? `Убрать из избранного: «${title}»` : `В избранное: «${title}»`, 'wl-star');
    star.setAttribute('aria-pressed', String(Boolean(card.fav)));
    const pin = ib('pin', 'pin', card.pin ? `Открепить: «${title}»` : `Закрепить наверху списка: «${title}»`, 'wl-pin');
    pin.setAttribute('aria-pressed', String(Boolean(card.pin)));
    pin.title = card.pin ? 'Открепить: карточка вернётся на своё место' : 'Закрепить: карточка всегда будет сверху списка';
    box.append(grip, open, star, pin);
    first.append(box);
    tr.append(first);
  }

  for (const f of fields) {
    const td = el('td');
    td.dataset.t = f.type;
    const node = valueNode(f, card);
    if (node) {
      td.append(node);
      if (f.type !== 'select' && f.type !== 'check') tip(td, cellText(card, f));
    }
    tr.append(td);
  }
  return tr;
}

// Заголовок группы: строка на всю ширину; сам заголовок прилипает к левому краю при прокрутке вбок.
export function groupBody(group, span, dot) {
  const body = el('tbody', 'wl-t__grp');
  const tr = el('tr');
  const th = el('th');
  th.colSpan = span;
  th.scope = 'rowgroup';
  const inner = el('div', group.pin ? 'wl-grp wl-grp--pin wl-t__gi' : 'wl-grp wl-t__gi');
  if (group.pin) inner.append(icon('pin', 'icon--sm'));
  if (group.color && dot) inner.append(dot(group.color));
  inner.append(el('span', '', group.name), el('small', 'wl-grp__n', String(group.cards.length)));
  th.append(inner);
  tr.append(th);
  body.append(tr);
  return body;
}

// Форма правки на месте строки (или первой строкой для новой карточки): на всю ширину видимой области, не уезжает при прокрутке вбок.
export function formRow(root, span) {
  const tr = el('tr', 'wl-t__form');
  const td = el('td');
  td.colSpan = span;
  const wrap = el('div', 'wl-t__fw');
  wrap.append(root);
  td.append(wrap);
  tr.append(td);
  return tr;
}

export function buildTable(fields, showTitle = true) {
  const wrap = el('div', 'wl-tbl');
  wrap.tabIndex = 0;
  wrap.setAttribute('role', 'region');
  wrap.setAttribute('aria-label', 'Таблица карточек');
  const table = el('table', 'wl-t');
  if (!showTitle) table.dataset.noTitle = '1';
  table.style.minWidth = `${tableWidth(fields, showTitle)}px`;
  const caption = el('caption', 'sr', 'Карточки страницы');
  const head = buildHead(fields, showTitle);
  const main = el('tbody');
  main.dataset.main = '';
  table.append(caption, colgroup(fields, showTitle), head, main);
  wrap.append(table);
  return { wrap, table, head, main, span: Math.max(1, fields.length + (showTitle ? 1 : 0)) };
}
