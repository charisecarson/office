// Чистые функции вкладки «Заметки» страницы «Путь к цели» (без DOM; их проверяет tests/goal-path-notes.test.mjs). Пределы те же,
// что в Goal_Path на сервере. Значения: note.<id> — JSON {t, h, f, u, g, c, m, o (порядок «Вручную», −99999…99999)}, tag.<id> — JSON {n, c, o}, cfg.seed — «1».

export const NOTES_MAX = 400;
export const TAGS_MAX = 20;
export const NOTE_TAGS_MAX = 5;
export const TITLE_MAX = 120;
export const HTML_MAX = 6000;
export const TAG_NAME_MAX = 30;
export const VALUE_MAX = 10000;

export const URGENCY = ['Не срочно', 'Важно', 'Срочно'];
export const ORDER_MAX = 99999;
export const SORTS = { manual: 'Вручную', urgency: 'По срочности', created: 'По дате создания', changed: 'По дате изменения', title: 'По названию' };
// Стартовые теги: фиксированные идентификаторы, чтобы две вкладки не создали их дважды. Отметка cfg.seed не даёт им вернуться после удаления.
export const STARTER = [
  { id: 'later', n: 'на потом', c: 2, o: 1 },
  { id: 'urgent', n: 'срочно', c: 1, o: 2 },
];

const ID = /^[a-z0-9]{4,16}$/;
const STAMP = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\dZ$/;

const posInt = (v, max) => (Number.isInteger(v) && v >= 0 && v <= max ? v : null);
const line = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

function parse(raw) {
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

// ГГГГ-ММ-ДДTЧЧ:ММ:ССZ в UTC; раньше 2020 года и несуществующие даты не годятся.
export function isStamp(v) {
  const m = typeof v === 'string' ? STAMP.exec(v) : null;
  if (!m) return false;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === `${m[1]}-${m[2]}-${m[3]}` && v >= '2020-01-01';
}

export const stampOf = (date = new Date()) => date.toISOString().slice(0, 19) + 'Z';

export function parseTag(raw) {
  const v = parse(raw);
  const n = v && line(v.n, TAG_NAME_MAX);
  return n ? { n, c: posInt(v.c, 6) || 1, o: posInt(v.o, 99999) ?? 0 } : null;
}

export const tagJson = (t) => JSON.stringify({ n: t.n, c: t.c, o: t.o });

export function parseNote(raw) {
  const v = parse(raw);
  if (!v) return null;
  const t = line(v.t, TITLE_MAX);
  if (!t || typeof v.h !== 'string' || !isStamp(v.c) || !isStamp(v.m)) return null;
  const g = Array.isArray(v.g) ? [...new Set(v.g.filter((id) => typeof id === 'string' && ID.test(id)))].slice(0, NOTE_TAGS_MAX) : [];
  const o = Number.isInteger(v.o) && Math.abs(v.o) <= ORDER_MAX ? v.o : 0;
  return { t, h: v.h, f: v.f === 1 ? 1 : 0, u: posInt(v.u, 2) ?? 0, g, c: v.c, m: v.m, o };
}

export const noteJson = (n) => JSON.stringify({ t: n.t, h: n.h, f: n.f ? 1 : 0, u: n.u, g: n.g, c: n.c, m: n.m, o: n.o ?? 0 });

const byOrder = (a, b) => a.o - b.o || (a.id < b.id ? -1 : 1);

// Из значений страницы: теги по порядку, заметки, отметка стартовых тегов. Что не разобралось, пропускается.
export function readNotes(values) {
  const tags = [];
  const notes = [];
  for (const [key, raw] of Object.entries(values)) {
    let m;
    if ((m = /^tag\.([a-z0-9]{4,16})$/.exec(key))) {
      const t = parseTag(raw);
      if (t) tags.push({ id: m[1], ...t });
    } else if ((m = /^note\.([a-z0-9]{4,16})$/.exec(key))) {
      const n = parseNote(raw);
      if (n) notes.push({ id: m[1], ...n });
    }
  }
  tags.sort(byOrder);
  return { tags, notes, seeded: values['cfg.seed'] === '1' };
}

export const isNotesKey = (key) => /^(note|tag)\.[a-z0-9]{4,16}$/.test(key) || key === 'cfg.seed';

// Текст описания для поиска: без тегов, с основными сущностями (описание уже очищено сервером).
const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#039;': "'", '&#39;': "'", '&nbsp;': ' ' };
export function htmlText(html) {
  return String(html)
    .replace(/<\/(p|li)>|<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:amp|lt|gt|quot|#0?39|nbsp);/g, (e) => ENTITIES[e])
    .replace(/\s+/g, ' ')
    .trim();
}

export const DEFAULT_PREFS = { sort: 'manual', pin: true, tag: '', urg: '', fav: false };

// Сохранённый выбор из браузера: чужое и испорченное заменяется умолчанием.
export function cleanPrefs(p) {
  const v = p && typeof p === 'object' ? p : {};
  return {
    sort: Object.hasOwn(SORTS, v.sort) ? v.sort : DEFAULT_PREFS.sort,
    pin: typeof v.pin === 'boolean' ? v.pin : DEFAULT_PREFS.pin,
    tag: typeof v.tag === 'string' && ID.test(v.tag) ? v.tag : '',
    urg: v.urg === 0 || v.urg === 1 || v.urg === 2 ? v.urg : '',
    fav: v.fav === true,
  };
}

const collator = new Intl.Collator('ru', { sensitivity: 'base', numeric: true });

// Отбор и порядок. Срочные (уровень 2) стоят сверху при любой сортировке, пока включено закрепление. Внутри порядок по выбранной
// сортировке, при равенстве — новые изменения выше.
export function visibleNotes(notes, prefs, query = '', textOf = (n) => htmlText(n.h)) {
  const q = query.trim().toLocaleLowerCase('ru');
  const list = notes.filter((n) => {
    if (prefs.tag && !n.g.includes(prefs.tag)) return false;
    if (prefs.fav && !n.f) return false;
    if (prefs.urg !== '' && n.u !== prefs.urg) return false;
    return !q || `${n.t} ${textOf(n)}`.toLocaleLowerCase('ru').includes(q);
  });
  const newer = (a, b) => (a.m === b.m ? (a.id < b.id ? -1 : 1) : a.m < b.m ? 1 : -1);
  const by = {
    manual: (a, b) => a.o - b.o || newer(a, b),
    urgency: (a, b) => b.u - a.u || newer(a, b),
    created: (a, b) => (a.c === b.c ? newer(a, b) : a.c < b.c ? 1 : -1),
    changed: (a, b) => newer(a, b),
    title: (a, b) => collator.compare(a.t, b.t) || newer(a, b),
  }[prefs.sort];
  return list.sort((a, b) => (prefs.pin ? Number(b.u === 2) - Number(a.u === 2) : 0) || by(a, b));
}

// Новый порядковый номер тега: после самого большого.
export const nextOrder = (tags) => Math.max(0, ...tags.map((t) => t.o)) + 1;

// Есть ли тег с таким названием (без учёта регистра), кроме except.
export const tagTaken = (tags, name, except = '') => tags.some((t) => t.id !== except && t.n.toLocaleLowerCase('ru') === name.toLocaleLowerCase('ru'));

// Описание после отметки галочки: n-й пункт с галочкой (в порядке документа) получает новое значение. Возвращает новый HTML.
export function toggleTask(html, index, checked, parseDoc) {
  const doc = parseDoc(html);
  const items = [...doc.querySelectorAll('li[data-type="taskItem"]')];
  if (!items[index]) return html;
  items[index].setAttribute('data-checked', checked ? 'true' : 'false');
  return doc.body.innerHTML;
}

// Разметка редактора для хранения и подсчёта длины: у пунктов с галочками он добавляет обёртки (label, div), которые сервер всё равно
// убирает при очистке.
export const compactHtml = (html) => String(html).replace(/<label\b[^>]*>.*?<\/label>/gs, '').replace(/<\/?div\b[^>]*>/g, '');

// Порядок «Вручную»: новая заметка встаёт первой (номер меньше всех).
export const topOrder = (notes) => Math.max(-ORDER_MAX, Math.min(0, ...notes.map((n) => n.o)) - 1);

// Перестановка вручную. Меняются только заметки одной группы (при закреплении срочных — срочные отдельно от остальных), в пределах
// показанного списка; скрытые фильтром остаются на своих местах. to — новое место заметки среди показанных своей группы.
// Возвращает [id, номер] только для изменившихся; номера по всему списку заново 0…n−1.
export function reorderNotes(notes, prefs, query, textOf, id, to) {
  const shown = visibleNotes(notes, { ...prefs, sort: 'manual' }, query, textOf);
  const me = shown.find((n) => n.id === id);
  if (!me) return [];
  const same = (n) => !prefs.pin || (n.u === 2) === (me.u === 2);
  const group = shown.filter(same).map((n) => n.id);
  const from = group.indexOf(id);
  const target = Math.max(0, Math.min(group.length - 1, to));
  if (from === target) return [];
  group.splice(from, 1);
  group.splice(target, 0, id);
  const all = [...notes].sort((a, b) => a.o - b.o || (a.m === b.m ? (a.id < b.id ? -1 : 1) : a.m < b.m ? 1 : -1)).map((n) => n.id);
  const slots = all.map((x, i) => (group.includes(x) ? i : -1)).filter((i) => i >= 0);
  slots.forEach((slot, k) => {
    all[slot] = group[k];
  });
  const old = new Map(notes.map((n) => [n.id, n.o]));
  return all.map((x, i) => [x, i]).filter(([x, i]) => old.get(x) !== i);
}
