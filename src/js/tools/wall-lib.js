// Страница «Стена»: чистая логика без DOM (фильтры, счётчики, сортировка, группировка, запоминание выбора). Данные — ответ сервера GET …/wall:
// поля [{id, name, type, filter, card, options:[{id, name, color}]}], карточки [{id, title, fav, values:{поле: строка | число | true | [id]}}].

export const MANUAL = 'manual';
export const VIEWS = ['cards', 'table'];
export const BY_TITLE = 'title';
export const TITLE_KEY = '__title';
export const NO_VALUE = '__none';
export const COLS = [3, 2, 1];
export const MIN_COL = 280;
export const GAP = 16;

const PICK = ['select', 'tags'];
const GROUPABLE = ['select', 'tags', 'check'];

export const isPick = (f) => PICK.includes(f.type);
export const canGroup = (f) => GROUPABLE.includes(f.type);
export const FILTER_TYPES = ['select', 'tags', 'number', 'check'];
export const isFilterable = (f) => FILTER_TYPES.includes(f.type);
export const filterFields = (fields) => fields.filter((f) => f.filter && isFilterable(f));
export const listFilters = (fields) => filterFields(fields).filter(isPick);
export const shownFields = (fields, prefs) => fields.filter((f) => !prefs.hidden.includes(f.id));
export const groupFields = (fields) => fields.filter(canGroup);

export const stripTags = (html) => String(html ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

// Идентификаторы значений списка у карточки: «Выбор» — одно, «Теги» — несколько.
export function valueIds(card, field) {
  const v = card.values?.[field.id];
  if (field.type === 'select') return typeof v === 'string' ? [v] : [];
  if (field.type === 'tags') return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  return [];
}

const optionName = (field, id) => field.options.find((o) => o.id === id)?.name ?? '';

export function haystack(card, fields) {
  const parts = [card.title];
  for (const f of fields) {
    const v = card.values?.[f.id];
    if (v === undefined || v === null) continue;
    if (isPick(f)) parts.push(...valueIds(card, f).map((id) => optionName(f, id)));
    else if (f.type === 'long') parts.push(stripTags(v));
    else if (f.type !== 'check') parts.push(String(v));
  }
  return parts.join('\n').toLowerCase();
}

export const emptyPrefs = () => ({ f: {}, num: {}, chk: {}, hidden: [], folded: [], fav: false, sort: { id: MANUAL, dir: 1 }, group: null, cols: 3, view: 'cards', side: true });

// Выбор из памяти браузера: всё, чего нет на странице (удалённое поле, значение, чужой тип), отбрасывается, мусор сбрасывается к начальному.
export function cleanPrefs(raw, fields) {
  const out = emptyPrefs();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  if (raw.f && typeof raw.f === 'object' && !Array.isArray(raw.f)) {
    for (const f of listFilters(fields)) {
      const list = Array.isArray(raw.f[f.id]) ? raw.f[f.id] : [];
      const ids = [...new Set(list.filter((id) => typeof id === 'string' && f.options.some((o) => o.id === id)))];
      if (ids.length) out.f[f.id] = ids;
    }
  }
  const numeric = (v) => (typeof v === 'string' || typeof v === 'number') && v !== '' && parseNumber(String(v)) !== null;
  if (raw.num && typeof raw.num === 'object' && !Array.isArray(raw.num)) {
    for (const f of filterFields(fields).filter((x) => x.type === 'number')) {
      const r = raw.num[f.id];
      if (!r || typeof r !== 'object') continue;
      const lo = numeric(r.min) ? parseNumber(String(r.min)) : null;
      const hi = numeric(r.max) ? parseNumber(String(r.max)) : null;
      if (lo !== null && hi !== null && Number(lo) > Number(hi)) continue;
      if (lo !== null || hi !== null) out.num[f.id] = { min: lo, max: hi };
    }
  }
  if (raw.chk && typeof raw.chk === 'object' && !Array.isArray(raw.chk)) {
    for (const f of filterFields(fields).filter((x) => x.type === 'check')) {
      if (raw.chk[f.id] === 'yes' || raw.chk[f.id] === 'no') out.chk[f.id] = raw.chk[f.id];
    }
  }
  if (Array.isArray(raw.hidden)) out.hidden = [...new Set(raw.hidden.filter((id) => typeof id === 'string' && (id === TITLE_KEY || fields.some((f) => f.id === id))))];
  if (Array.isArray(raw.folded)) out.folded = [...new Set(raw.folded.filter((id) => typeof id === 'string' && filterFields(fields).some((f) => f.id === id)))];
  out.side = raw.side !== false;
  out.fav = raw.fav === true;
  const s = raw.sort;
  if (s && typeof s === 'object' && (s.id === MANUAL || s.id === BY_TITLE || fields.some((f) => f.id === s.id))) {
    out.sort = { id: s.id, dir: s.dir === -1 && s.id !== MANUAL ? -1 : 1 };
  }
  if (raw.group === '' || (typeof raw.group === 'string' && groupFields(fields).some((f) => f.id === raw.group))) out.group = raw.group;
  if (COLS.includes(raw.cols)) out.cols = raw.cols;
  if (VIEWS.includes(raw.view)) out.view = raw.view;
  return out;
}

export const anySelected = (prefs) => prefs.fav || Object.values(prefs.f).some((a) => a.length > 0) || Object.keys(prefs.num).length > 0 || Object.keys(prefs.chk).length > 0;

// Карточка проходит: избранное, поиск, а по каждому полю-фильтру — ИЛИ внутри поля, И между полями. skip — поле (или 'fav'), которое не учитывать (для счётчиков).
export function passes(card, ctx, skip = '') {
  const { fields, prefs, query } = ctx;
  if (skip !== 'fav' && prefs.fav && !card.fav) return false;
  if (query && !haystack(card, fields).includes(query)) return false;
  for (const f of filterFields(fields)) {
    if (f.id === skip) continue;
    if (f.type === 'number') {
      const r = prefs.num[f.id];
      if (!r) continue;
      const v = card.values?.[f.id];
      if (v === undefined || v === null || v === '' || !Number.isFinite(Number(v))) return false;
      if (r.min !== null && Number(v) < Number(r.min)) return false;
      if (r.max !== null && Number(v) > Number(r.max)) return false;
      continue;
    }
    if (f.type === 'check') {
      const want = prefs.chk[f.id];
      if (want && (card.values?.[f.id] === true) !== (want === 'yes')) return false;
      continue;
    }
    const picked = prefs.f[f.id];
    if (!picked?.length) continue;
    if (!valueIds(card, f).some((id) => picked.includes(id))) return false;
  }
  return true;
}

// Счётчики: для каждого значения — сколько карточек подойдёт при учёте остальных фильтров и поиска.
export function counts(cards, ctx) {
  const by = {};
  for (const f of listFilters(ctx.fields)) {
    const row = Object.fromEntries(f.options.map((o) => [o.id, 0]));
    for (const c of cards) {
      if (!passes(c, ctx, f.id)) continue;
      for (const id of valueIds(c, f)) if (id in row) row[id] += 1;
    }
    by[f.id] = row;
  }
  return { fav: cards.filter((c) => c.fav && passes(c, ctx, 'fav')).length, by };
}

// Закреплённые карточки: сверху всего списка, при любой сортировке; внутри каждой части порядок прежний (при «Вручную» — ручной).
export function splitPinned(cards) {
  const pinned = [];
  const rest = [];
  for (const c of cards) (c.pin ? pinned : rest).push(c);
  return { pinned, rest };
}

const collator = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });

// Ключ сортировки: [пусто?, значение]. Пустое всегда в конце, при любом направлении.
function sortKey(card, field) {
  if (!field) return [false, card.title];
  const v = card.values?.[field.id];
  if (field.type === 'check') return [false, v === true ? 1 : 0];
  if (v === undefined || v === null || v === '') return [true, ''];
  switch (field.type) {
    case 'number': return [false, Number(v)];
    case 'select': {
      const i = field.options.findIndex((o) => o.id === v);
      return i < 0 ? [true, 0] : [false, i];
    }
    case 'tags': {
      const i = Math.min(...valueIds(card, field).map((id) => field.options.findIndex((o) => o.id === id)).filter((n) => n >= 0));
      return Number.isFinite(i) ? [false, i] : [true, 0];
    }
    case 'long': return [false, stripTags(v)];
    default: return [false, String(v)];
  }
}

export function sortCards(cards, fields, sort) {
  if (sort.id === MANUAL) return [...cards];
  const field = sort.id === BY_TITLE ? null : fields.find((f) => f.id === sort.id);
  const keyed = cards.map((c, i) => ({ c, i, k: sortKey(c, field) }));
  keyed.sort((a, b) => {
    if (a.k[0] !== b.k[0]) return a.k[0] ? 1 : -1;
    const x = a.k[1];
    const y = b.k[1];
    const r = typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y));
    return (r * sort.dir) || a.i - b.i;
  });
  return keyed.map((e) => e.c);
}

// Клик по шапке таблицы: по возрастанию, по убыванию, снять (вернуться к ручному порядку). Другой столбец начинается с «по возрастанию».
export function nextSort(sort, id) {
  if (sort.id !== id) return { id, dir: 1 };
  return sort.dir === 1 ? { id, dir: -1 } : { id: MANUAL, dir: 1 };
}
export const ariaSort = (sort, id) => (sort.id !== id || sort.id === MANUAL ? 'none' : sort.dir === 1 ? 'ascending' : 'descending');

// ——— таблица: колонки и текст ячеек ———
export const TITLE_W = 300;
const COL_W = { text: 190, long: 280, prompt: 280, select: 170, tags: 210, link: 200, date: 140, number: 120, check: 100 };
export const colWidth = (field) => COL_W[field.type] ?? 180;
export const tableWidth = (fields, showTitle = true) => (showTitle ? TITLE_W : 0) + fields.reduce((sum, f) => sum + colWidth(f), 0);
export const CELL_MAX = 300;

// Простой текст значения (для подсказки у ячейки и для показа длинного текста без разметки); пусто — ''.
export function cellText(card, field) {
  const v = card.values?.[field.id];
  if (v === undefined || v === null || v === false || v === '') return '';
  switch (field.type) {
    case 'select': return optionName(field, v);
    case 'tags': return valueIds(card, field).map((id) => optionName(field, id)).filter(Boolean).join(', ');
    case 'check': return v === true ? 'Да' : '';
    case 'date': return fmtDate(v);
    case 'number': return fmtNumber(v);
    case 'long': return stripTags(v).slice(0, CELL_MAX);
    case 'prompt': return String(v).replace(/\s+/g, ' ').trim().slice(0, CELL_MAX);
    default: return String(v);
  }
}

// Группы по полю «Выбор», «Теги» или «Галочка»: в порядке значений, «Без значения» в конце; карточка с несколькими тегами попадает в каждую свою группу.
export function groupCards(cards, field) {
  if (field.type === 'check') {
    const yes = cards.filter((c) => c.values?.[field.id] === true);
    const no = cards.filter((c) => c.values?.[field.id] !== true);
    return [{ id: 'yes', name: 'Да', color: '', cards: yes }, { id: NO_VALUE, name: 'Нет', color: '', cards: no }].filter((g) => g.cards.length);
  }
  const groups = field.options.map((o) => ({ id: o.id, name: o.name, color: o.color, cards: cards.filter((c) => valueIds(c, field).includes(o.id)) }));
  const rest = cards.filter((c) => !valueIds(c, field).some((id) => field.options.some((o) => o.id === id)));
  return [...groups, { id: NO_VALUE, name: 'Без значения', color: '', cards: rest }].filter((g) => g.cards.length);
}

// Сколько колонок помещается: колонка не уже MIN_COL. Выбранное число уменьшается до того, что помещается; на телефоне колонка одна.
export function fitCols(width, phone = false) {
  if (phone) return 1;
  return Math.max(1, Math.floor((width + GAP) / (MIN_COL + GAP)));
}
export const effectiveCols = (chosen, width, phone = false) => Math.max(1, Math.min(chosen, fitCols(width, phone)));

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
export function fmtDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso));
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : String(iso);
}
export function fmtNumber(n) {
  return Number.isFinite(Number(n)) ? Number(n).toLocaleString('ru-RU', { maximumFractionDigits: 4 }) : String(n);
}

// Граница диапазона из поля ввода: пусто → null без ошибки; «от» больше «до» → ошибка.
export function readRange(minText, maxText) {
  const one = (t) => (String(t).trim() === '' ? { v: null } : { v: parseNumber(t) });
  const lo = one(minText);
  const hi = one(maxText);
  if (lo.v === null && String(minText).trim() !== '') return { error: 'Число «от» записано неверно.' };
  if (hi.v === null && String(maxText).trim() !== '') return { error: 'Число «до» записано неверно.' };
  if (lo.v !== null && hi.v !== null && Number(lo.v) > Number(hi.v)) return { error: 'Значение «от» больше «до».' };
  return { min: lo.v, max: hi.v };
}

// Число из поля ввода: «1 234,5» → «1234.5»; не число → null.
export function parseNumber(text) {
  const t = String(text).replace(/[\s ]/g, '').replace(',', '.');
  return /^-?\d{1,12}(\.\d{1,4})?$/.test(t) ? t : null;
}

export const prefsKey = (projectId, key) => `office.wall.v1.${projectId}.${key}`;

export function loadPrefs(storage, projectId, key, fields) {
  let raw = null;
  try {
    raw = JSON.parse(storage.getItem(prefsKey(projectId, key)) ?? 'null');
  } catch {
    // память закрыта или значение испорчено: начинаем с чистого выбора
  }
  return cleanPrefs(raw, fields);
}

export function savePrefs(storage, projectId, key, prefs) {
  try {
    storage.setItem(prefsKey(projectId, key), JSON.stringify(prefs));
  } catch {
    // выбор не запомнится, страница работает
  }
}

// ——— окно «Поля и фильтры»: чистая логика ———

// Виды полей: код на сервере, название, значок, пояснение. Порядок — порядок плиток.
export const TYPES = [
  { id: 'text', name: 'Короткий текст', icon: 'pencil', note: 'Одна строка' },
  { id: 'long', name: 'Длинный текст', icon: 'file-text', note: 'Редактор, блок промта' },
  { id: 'prompt', name: 'Промт', icon: 'prompt', note: 'Сворачивание и копирование' },
  { id: 'select', name: 'Выбор из списка', icon: 'list', note: 'Одно значение' },
  { id: 'tags', name: 'Теги', icon: 'tag', note: 'Несколько значений' },
  { id: 'link', name: 'Ссылка', icon: 'link', note: 'Только http и https' },
  { id: 'date', name: 'Дата', icon: 'calendar', note: 'День, месяц, год' },
  { id: 'number', name: 'Число', icon: 'chart', note: 'До 4 знаков после запятой' },
  { id: 'check', name: 'Галочка', icon: 'check-circle', note: 'Да или нет' },
];
export const typeOf = (id) => TYPES.find((t) => t.id === id) ?? TYPES[0];

// Названия не повторяются без учёта регистра и пробелов по краям.
const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
export const nameTaken = (list, name, exceptId = '') => list.some((x) => x.id !== exceptId && norm(x.name) === norm(name));

export const countFilters = (fields) => fields.filter((f) => f.filter).length;

// У скольких карточек у поля есть значение (столько карточек потеряет его при удалении поля).
export const filledCount = (cards, field) => cards.filter((c) => {
  const v = c.values?.[field.id];
  return v !== undefined && v !== null && v !== false && v !== '' && !(Array.isArray(v) && v.length === 0);
}).length;

// У скольких карточек выбрано значение списка.
export const optionUsed = (cards, field, optionId) => cards.filter((c) => valueIds(c, field).includes(optionId)).length;

// Список со сдвигом элемента index на delta (−1 выше, +1 ниже); за края не уходит.
export function moveItem(list, index, delta) {
  const to = index + delta;
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return list;
  const out = [...list];
  [out[index], out[to]] = [out[to], out[index]];
  return out;
}

// Имя нового значения списка: «Значение N», которого ещё нет.
export function freeName(list, base = 'Значение') {
  for (let i = list.length + 1; i < list.length + 50; i += 1) {
    const name = `${base} ${i}`;
    if (!nameTaken(list, name)) return name;
  }
  return `${base} ${Date.now() % 1000}`;
}

// Цвет следующего значения: по кругу по палитре, начиная с первых шести цветов проектов.
export const nextColor = (colors, used) => colors[used % colors.length] ?? 'ink-3';

// Проверка названия поля или значения: текст ошибки или ''.
export function checkName(list, name, exceptId, max, what) {
  const t = String(name ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return `${what}: название от 1 до ${max} знаков.`;
  if ([...t].length > max) return `${what}: название не длиннее ${max} знаков.`;
  if (nameTaken(list, t, exceptId)) return `${what} «${t}» уже есть: названия не повторяются.`;
  return '';
}
