import { el, icon } from '../text.js';
import { linkEl, safeUrl } from '../tool-link.js';
import { promptEl, renderRich } from './goal-path-rich.js';
import { fmtDate, fmtNumber, valueIds } from './wall-lib.js';

// Показ карточки «Стены». Все значения приходят от пользователя и выводятся только через textContent, linkEl (http, https) и renderRich
// (разбор длинного текста по белому списку); innerHTML не применяется.

const LONG_MAX = 66; // три строки длинного текста на свёрнутой карточке
const INLINE = ['select', 'tags', 'check', 'date', 'number'];

export const ib = (act, name, label, cls = '') => {
  const b = el('button', `wl-ib ${cls}`.trim());
  b.type = 'button';
  b.dataset.act = act;
  b.setAttribute('aria-label', label);
  b.title = label;
  b.append(icon(name, 'icon--sm'));
  return b;
};

export function pill(option, tag = false) {
  const p = el('span', tag ? 'wl-pill wl-pill--tag' : 'wl-pill wl-pill--dot');
  p.dataset.c = option.color;
  p.textContent = option.name;
  return p;
}

function valueEl(field, card) {
  const v = card.values?.[field.id];
  switch (field.type) {
    case 'select': {
      const o = field.options.find((x) => x.id === v);
      return o ? pill(o) : null;
    }
    case 'tags': {
      const list = valueIds(card, field).map((id) => field.options.find((x) => x.id === id)).filter(Boolean);
      if (!list.length) return null;
      const box = el('span', 'wl-pills');
      box.append(...list.map((o) => pill(o, true)));
      return box;
    }
    case 'check': {
      if (v === true) {
        const ok = el('span', 'wl-ok');
        ok.append(icon('check', 'icon--sm'), document.createTextNode('Да'));
        return ok;
      }
      return el('span', 'wl-no', 'Нет');
    }
    case 'link': return typeof v === 'string' && v ? linkEl(v.replace(/^https?:\/\//, ''), v, 'wl-link') : null;
    case 'date': return typeof v === 'string' && v ? el('span', '', fmtDate(v)) : null;
    case 'number': return v === undefined || v === null ? null : el('span', 'wl-num', fmtNumber(v));
    case 'long': {
      if (typeof v !== 'string' || !v) return null;
      const box = el('div', 'wl-long');
      box.append(renderRich(v, null));
      return box;
    }
    case 'prompt': {
      if (typeof v !== 'string' || !v) return null;
      return promptEl(field.name, v, false);
    }
    default: return typeof v === 'string' && v ? el('span', 'wl-text', v) : null;
  }
}

// Карточка: свёрнутая — только значения без подписей (подписи остаются для чтения с экрана), развёрнутая — с подписями.
export function buildCard(card, fields, { expanded, fav, pin, showTitle = true }) {
  const title = card.title;
  const art = el('article', fav ? 'wl-card wl-card--fav' : 'wl-card');
  art.dataset.id = card.id;
  art.setAttribute('aria-label', title);
  if (expanded) art.dataset.expanded = '';
  if (pin) art.dataset.pin = '1';

  const lf = showTitle ? fields.find((f) => f.type === 'link' && /^https?:/.test(safeUrl(card.values?.[f.id]) ?? '')) : null;
  let head = null;
  if (showTitle) {
    head = el('div', 'wl-card__h');
    const h = el('h3', 'wl-card__t');
    const titleBtn = el('button', 'wl-card__n wl-card__read', title);
    titleBtn.type = 'button';
    titleBtn.dataset.act = 'read';
    titleBtn.setAttribute('aria-label', `Открыть карточку «${title}»`);
    h.append(titleBtn);
    if (lf) {
      const ext = linkEl('', card.values[lf.id], 'wl-card__ext');
      if (ext.tagName === 'A') {
        ext.setAttribute('aria-label', `Открыть ссылку: «${title}»`);
        ext.title = card.values[lf.id];
        ext.append(icon('link', 'icon--sm'));
        h.append(ext);
      }
    }
    head.append(h);
  }

  const list = el('dl', 'wl-fv');
  let long = false;
  for (const f of fields) {
    if (!expanded && !f.card) continue;
    if (f === lf) continue;
    const v = valueEl(f, card);
    if (!v) continue;
    if (f.type === 'long') long = true;
    const row = el('div', 'wl-fv__r');
    row.dataset.t = f.type;
    if (INLINE.includes(f.type)) row.dataset.inline = '';
    row.append(el('dt', 'wl-fv__l', f.name));
    const dd = el('dd');
    dd.append(v);
    row.append(dd);
    list.append(row);
  }
  if (head) art.append(head);
  art.append(list);
  if (long) {
    const more = el('button', 'wl-more', 'Показать целиком');
    more.type = 'button';
    more.dataset.act = 'open';
    more.hidden = true;
    more.setAttribute('aria-label', `Показать целиком: «${title}»`);
    art.append(more);
  }

  const acts = el('div', 'wl-card__acts');
  const grip = ib('grip', 'grip', `Порядок карточки «${title}»: Alt + ↑ / ↓`, 'wl-hov wl-grip');
  const star = ib('fav', 'star', card.fav ? `Убрать из избранного: «${title}»` : `В избранное: «${title}»`, 'wl-star');
  star.setAttribute('aria-pressed', String(Boolean(card.fav)));
  const pinBtn = ib('pin', 'pin', pin ? `Открепить: «${title}»` : `Закрепить наверху списка: «${title}»`, 'wl-pin');
  pinBtn.setAttribute('aria-pressed', String(Boolean(pin)));
  pinBtn.title = pin ? 'Открепить: карточка вернётся на своё место' : 'Закрепить: карточка всегда будет сверху списка';
  const edit = ib('edit', 'pencil', `Править карточку «${title}»`, 'wl-hov');
  const open = ib('open', 'chev-down', `Развернуть карточку «${title}»`, 'wl-hov wl-open');
  open.setAttribute('aria-expanded', 'false');
  const fold = el('button', 'wl-fold');
  fold.type = 'button';
  fold.dataset.act = 'fold';
  fold.setAttribute('aria-expanded', 'true');
  fold.setAttribute('aria-label', `Свернуть карточку «${title}»`);
  fold.append(icon('chev-up', 'icon--sm'), document.createTextNode('Свернуть'));
  acts.append(grip, star, pinBtn, edit, open, fold);
  art.append(acts);
  return art;
}

// Три строки длинного текста: выше — «Показать целиком». Блок промта на свёрнутой скрыт (CSS), его наличие тоже даёт кнопку. Вызывать, когда карточка в документе.
export function fit(art) {
  const more = art.querySelector('.wl-more');
  if (!more) return;
  const long = art.querySelector('.wl-long');
  long?.removeAttribute('data-collapsed');
  if (art.hasAttribute('data-expanded') || !long) {
    more.hidden = true;
    return;
  }
  const tall = long.scrollHeight > LONG_MAX + 4;
  if (tall) long.dataset.collapsed = '';
  more.hidden = !(tall || long.querySelector('.prompt'));
}

// Содержимое всплывающего окна чтения карточки: показываются все заполненные поля (включая длинный текст, ссылки и скрытые со свёрнутой карточки).
export function buildReadBody(card, fields) {
  const list = el('dl', 'wl-fv wl-read__fv');
  for (const f of fields) {
    const v = valueEl(f, card);
    if (!v) continue;
    const row = el('div', 'wl-fv__r wl-read__r');
    row.dataset.t = f.type;
    if (INLINE.includes(f.type)) row.dataset.inline = '';
    row.append(el('dt', 'wl-fv__l', f.name));
    const dd = el('dd');
    dd.append(v);
    row.append(dd);
    list.append(row);
  }
  if (!list.childElementCount) return el('p', 'wl-note', 'Поля карточки не заполнены.');
  return list;
}
