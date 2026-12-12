// Логика страницы «Промты и концепты»: разбор значений, статусы воронки, форматы Мини/Медиум, доп. поля, фильтры и статистика.

export const PRM_MAX = 100;
export const FLD_MAX = 40;
export const ARCH_MAX = 500;
export const ITEM_MAX = 2000;
export const STATUSES_MAX = 20;

export const CONCEPT_KINDS = [
  ['mini', 'Мини', 'Онлайн-визитка: практика, образование, порядок работы и контакты'],
  ['medium', 'Медиум', 'Сайт с блогом, 2–3 доп. страницами и интерактивами на главной'],
];

export const CONCEPT_KIND_LABEL = { mini: 'Мини', medium: 'Медиум' };

export const ARCH_STATUSES = [
  ['', 'Без статуса'],
  ['live', 'Запущен'],
  ['plan', 'Запланирован'],
];

export const ARCH_STATUS_SET = new Set(ARCH_STATUSES.map(([id]) => id));
const ARCH_STATUS_RANK = { '': 0, plan: 1, live: 2 };

export const ARCH_GENDERS = [
  ['', 'Не указан'],
  ['f', 'Женский'],
  ['m', 'Мужской'],
];

export const ARCH_GENDER_LABEL = { f: 'Женский', m: 'Мужской' };
export const ARCH_GENDER_SHORT = { f: 'Ж', m: 'М' };
export const ARCH_GENDER_SET = new Set(ARCH_GENDERS.map(([id]) => id));
const ARCH_GENDER_RANK = { '': 0, m: 1, f: 2 };

export const PRM_STATUSES = [
  ['', 'Не указан'],
  ['work', 'Рабочий'],
  ['check', 'Проверка'],
  ['archive', 'Архив'],
];
export const PRM_STATUS_LABEL = { work: 'Рабочий', check: 'Проверка', archive: 'Архив' };
export const PRM_STATUS_SET = new Set(PRM_STATUSES.map(([id]) => id));

export const PRM_STAGES = [
  ['', 'Не указан'],
  ['start', 'Начало'],
  ['improve', 'Улучшение'],
  ['publish', 'Публикация'],
];
export const PRM_STAGE_LABEL = { start: 'Начало', improve: 'Улучшение', publish: 'Публикация' };
export const PRM_STAGE_SET = new Set(PRM_STAGES.map(([id]) => id));

export const PRM_KINDS = [
  ['mini', 'Mini'],
  ['medium', 'Medium'],
];
export const PRM_KIND_LABEL = { mini: 'Mini', medium: 'Medium' };
export const PRM_KIND_SET = new Set(PRM_KINDS.map(([id]) => id));

export const COLORS = [
  ['pj-1', 'Терракотовый'],
  ['pj-2', 'Синий'],
  ['pj-3', 'Зелёный'],
  ['pj-4', 'Охра'],
  ['pj-5', 'Сиреневый'],
  ['pj-6', 'Бирюзовый'],
  ['accent', 'Акцент'],
  ['amber', 'Янтарный'],
  ['green', 'Мятный'],
  ['red', 'Красный'],
  ['ink-3', 'Серый'],
  ['rose', 'Розовый'],
  ['sky', 'Голубой'],
  ['olive', 'Оливковый'],
];

export const COLOR_SET = new Set(COLORS.map(([id]) => id));

export const FIELD_TYPES = [
  ['text', 'Короткий текст'],
  ['long', 'Длинный текст'],
  ['link', 'Ссылка'],
  ['date', 'Дата'],
  ['number', 'Число'],
  ['check', 'Галочка'],
  ['select', 'Выбор'],
  ['tags', 'Теги'],
];

export const FIELD_SCOPES = [
  ['prm', 'Промпт'],
  ['arch', 'Типаж'],
  ['item', 'Концепт'],
];

export const STATUS_ROLES = [
  ['', 'Обычный'],
  ['live', 'На сайте'],
  ['sold', 'Продан'],
];

export const DEFAULT_STATUSES = [
  { id: 'idea', n: 'Идея', c: 'ink-3', r: '' },
  { id: 'work', n: 'В работе', c: 'amber', r: '' },
  { id: 'improved', n: 'Улучшен', c: 'sky', r: '' },
  { id: 'live', n: 'На сайте', c: 'pj-2', r: 'live' },
  { id: 'sold', n: 'Продан', c: 'green', r: 'sold' },
  { id: 'archive', n: 'Архив', c: 'ink-3', r: '' },
];

export function uid(prefix = 'x') {
  const rnd = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36).slice(-4);
  return `${prefix}${ts}${rnd}`.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 20);
}

export function todayIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function stripHtml(raw) {
  return String(raw || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export function toEditorHtml(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  if (/<[a-z][\s\S]*>/i.test(s)) return s;
  const esc = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`)
    .join('');
}

export function parseJson(raw, fallback = null) {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function normalizeStatuses(raw) {
  const arr = Array.isArray(raw) ? raw : parseJson(raw, null);
  if (!Array.isArray(arr) || !arr.length) return DEFAULT_STATUSES.map((s) => ({ ...s }));
  const out = [];
  const seen = new Set();
  for (const row of arr) {
    if (!row || typeof row !== 'object') continue;
    const id = String(row.id || '').trim();
    const n = String(row.n || '').trim();
    if (!id || !n || seen.has(id)) continue;
    seen.add(id);
    const c = COLOR_SET.has(row.c) ? row.c : 'ink-3';
    const r = row.r === 'live' || row.r === 'sold' ? row.r : '';
    out.push({ id, n, c, r });
    if (out.length >= STATUSES_MAX) break;
  }
  return out.length ? out : DEFAULT_STATUSES.map((s) => ({ ...s }));
}

export function parseState(values = {}) {
  const cfg = {
    title: values['cfg.title'] || 'Промты и концепты',
    tab: values['cfg.tab'] || 'Промты и концепты',
    icon: values['cfg.icon'] || 'prompt',
    used: values['cfg.used'] || '',
    memo: values['cfg.memo'] || '',
    statuses: normalizeStatuses(values['cfg.statuses']),
  };

  const prompts = [];
  const fields = [];
  const archetypes = [];
  const items = [];

  for (const [key, raw] of Object.entries(values)) {
    if (key.startsWith('prm.')) {
      const obj = parseJson(raw);
      if (obj && typeof obj === 'object' && obj.n) {
        const pk = Array.isArray(obj.k)
          ? obj.k.filter((x, i, arr) => typeof x === 'string' && PRM_KIND_SET.has(x) && arr.indexOf(x) === i)
          : [];
        prompts.push({
          id: key.slice(4),
          n: String(obj.n),
          h: typeof obj.h === 'string' ? obj.h : '',
          t: typeof obj.t === 'string' ? obj.t : '',
          st: typeof obj.st === 'string' && PRM_STATUS_SET.has(obj.st) ? obj.st : '',
          et: typeof obj.et === 'string' && PRM_STAGE_SET.has(obj.et) ? obj.et : '',
          k: pk,
          o: Number.isFinite(Number(obj.o)) ? Number(obj.o) : 0,
          cf: obj.cf && typeof obj.cf === 'object' && !Array.isArray(obj.cf) ? obj.cf : {},
        });
      }
    } else if (key.startsWith('fld.')) {
      const obj = parseJson(raw);
      if (obj && typeof obj === 'object' && obj.n) {
        fields.push({
          id: key.slice(4),
          n: String(obj.n),
          s: obj.s === 'prm' || obj.s === 'arch' ? obj.s : 'item',
          y: FIELD_TYPES.some(([t]) => t === obj.y) ? obj.y : 'text',
          o: Number.isFinite(Number(obj.o)) ? Number(obj.o) : 0,
          k: obj.k ? 1 : 0,
          f: obj.f ? 1 : 0,
          v: Array.isArray(obj.v)
            ? obj.v
                .filter((x) => x && x.i && x.n)
                .map((x) => ({ i: String(x.i), n: String(x.n), c: COLOR_SET.has(x.c) ? x.c : 'ink-3' }))
            : [],
        });
      }
    } else if (key.startsWith('arch.')) {
      const obj = parseJson(raw);
      if (obj && typeof obj === 'object' && obj.n) {
        archetypes.push({
          id: key.slice(5),
          n: String(obj.n),
          st: typeof obj.st === 'string' && ARCH_STATUS_SET.has(obj.st) ? obj.st : '',
          g: typeof obj.g === 'string' && ARCH_GENDER_SET.has(obj.g) ? obj.g : '',
          sub: typeof obj.sub === 'string' ? obj.sub : '',
          tags: Array.isArray(obj.tags) ? obj.tags.map(String).filter(Boolean) : [],
          ref: typeof obj.ref === 'string' ? obj.ref : '',
          brief: typeof obj.brief === 'string' ? obj.brief : '',
          medium: typeof obj.medium === 'string' ? obj.medium : '',
          note: typeof obj.note === 'string' ? obj.note : '',
          o: Number.isFinite(Number(obj.o)) ? Number(obj.o) : 0,
          cf: obj.cf && typeof obj.cf === 'object' && !Array.isArray(obj.cf) ? obj.cf : {},
        });
      }
    } else if (key.startsWith('item.')) {
      const obj = parseJson(raw);
      if (obj && typeof obj === 'object' && obj.n && obj.a) {
        items.push({
          id: key.slice(5),
          a: String(obj.a),
          n: String(obj.n),
          k: obj.k === 'medium' ? 'medium' : 'mini',
          st: typeof obj.st === 'string' && obj.st ? obj.st : cfg.statuses[0].id,
          u: typeof obj.u === 'string' ? obj.u : '',
          d: typeof obj.d === 'string' ? obj.d : '',
          sd: typeof obj.sd === 'string' ? obj.sd : '',
          note: typeof obj.note === 'string' ? obj.note : '',
          o: Number.isFinite(Number(obj.o)) ? Number(obj.o) : 0,
          cf: obj.cf && typeof obj.cf === 'object' && !Array.isArray(obj.cf) ? obj.cf : {},
        });
      }
    }
  }

  const byOrder = (a, b) => a.o - b.o || a.n.localeCompare(b.n, 'ru');
  prompts.sort(byOrder);
  fields.sort(byOrder);
  archetypes.sort(byOrder);
  items.sort(byOrder);

  return { cfg, prompts, fields, archetypes, items };
}

export function statusMap(statuses) {
  const map = new Map();
  for (const s of statuses) map.set(s.id, s);
  return map;
}

export function itemsByArchetype(items) {
  const map = new Map();
  for (const it of items) {
    if (!map.has(it.a)) map.set(it.a, []);
    map.get(it.a).push(it);
  }
  return map;
}

export function archetypeCounts(archItems, stMap) {
  let total = 0;
  let live = 0;
  let sold = 0;
  const byKind = {
    mini: { total: 0, live: 0, sold: 0 },
    medium: { total: 0, live: 0, sold: 0 },
  };
  for (const it of archItems) {
    const k = it.k === 'medium' ? 'medium' : 'mini';
    total += 1;
    byKind[k].total += 1;
    const st = stMap.get(it.st);
    if (st?.r === 'live') {
      live += 1;
      byKind[k].live += 1;
    }
    if (st?.r === 'sold') {
      sold += 1;
      byKind[k].sold += 1;
    }
  }
  return { total, live, sold, byKind };
}

export function computeStats(state) {
  const stMap = statusMap(state.cfg.statuses);
  const byArch = itemsByArchetype(state.items);
  const byStatus = new Map();
  for (const s of state.cfg.statuses) byStatus.set(s.id, 0);

  let totalItems = 0;
  let liveTotal = 0;
  let soldTotal = 0;
  const byKind = {
    mini: { total: 0, live: 0, sold: 0 },
    medium: { total: 0, live: 0, sold: 0 },
  };
  const byGender = {
    f: { archetypes: 0, total: 0, live: 0, sold: 0, mini: 0, medium: 0 },
    m: { archetypes: 0, total: 0, live: 0, sold: 0, mini: 0, medium: 0 },
  };
  const archById = new Map(state.archetypes.map((a) => [a.id, a]));
  for (const a of state.archetypes) {
    if (a.g === 'f' || a.g === 'm') byGender[a.g].archetypes += 1;
  }
  const archIds = new Set(archById.keys());

  for (const it of state.items) {
    if (!archIds.has(it.a)) continue;
    const k = it.k === 'medium' ? 'medium' : 'mini';
    totalItems += 1;
    byKind[k].total += 1;
    const st = stMap.get(it.st);
    const sid = st ? st.id : state.cfg.statuses[0].id;
    byStatus.set(sid, (byStatus.get(sid) || 0) + 1);
    if (st?.r === 'live') {
      liveTotal += 1;
      byKind[k].live += 1;
    }
    if (st?.r === 'sold') {
      soldTotal += 1;
      byKind[k].sold += 1;
    }
    const ag = archById.get(it.a)?.g;
    if (ag === 'f' || ag === 'm') {
      byGender[ag].total += 1;
      byGender[ag][k] += 1;
      if (st?.r === 'live') byGender[ag].live += 1;
      if (st?.r === 'sold') byGender[ag].sold += 1;
    }
  }

  const perArchetype = state.archetypes.map((arch) => {
    const list = byArch.get(arch.id) || [];
    const c = archetypeCounts(list, stMap);
    return { id: arch.id, n: arch.n, ...c };
  });

  const withoutLive = perArchetype.filter((r) => r.live === 0);

  return {
    totalArchetypes: state.archetypes.length,
    totalItems,
    liveTotal,
    soldTotal,
    byKind,
    byGender,
    withoutLiveCount: withoutLive.length,
    withoutLive,
    byStatus: state.cfg.statuses.map((s) => ({
      id: s.id,
      n: s.n,
      c: s.c,
      r: s.r,
      count: byStatus.get(s.id) || 0,
    })),
    perArchetype,
  };
}

export function matchesCustomFilter(cf, field, filterVal) {
  if (!filterVal) return true;
  const val = cf?.[field.id];
  if (field.y === 'check') {
    if (filterVal === 'yes') return Boolean(val);
    if (filterVal === 'no') return !val;
    return true;
  }
  if (field.y === 'select') {
    return String(val || '') === filterVal;
  }
  if (field.y === 'tags') {
    return Array.isArray(val) && val.includes(filterVal);
  }
  return true;
}

export function filterArchetypes(state, filters) {
  const stMap = statusMap(state.cfg.statuses);
  const byArch = itemsByArchetype(state.items);
  const q = String(filters.q || '').trim().toLowerCase();
  const mode = filters.mode || 'all';
  const kind = filters.kind || 'all';
  const tag = filters.tag || '';
  const gender = filters.gender || '';
  const cfFilters = filters.cf || {};
  const fieldsById = new Map(state.fields.map((f) => [f.id, f]));

  return state.archetypes.filter((arch) => {
    const allList = byArch.get(arch.id) || [];
    const list = kind === 'all' ? allList : allList.filter((it) => it.k === kind);
    const counts = archetypeCounts(list, stMap);

    if (kind !== 'all' && mode === 'all' && list.length === 0) return false;
    if (mode === 'no-live' && counts.live > 0) return false;
    if (mode === 'has-live' && counts.live === 0) return false;
    if (mode === 'has-sold' && counts.sold === 0) return false;
    if (mode === 'empty' && counts.total > 0) return false;
    if (mode.startsWith('st:')) {
      const sid = mode.slice(3);
      if (!list.some((it) => it.st === sid)) return false;
    }

    if (tag && !arch.tags.includes(tag)) return false;
    if (gender && arch.g !== gender) return false;

    for (const [fid, fval] of Object.entries(cfFilters)) {
      if (!fval) continue;
      const fld = fieldsById.get(fid);
      if (!fld) continue;
      if (fld.s === 'arch') {
        if (!matchesCustomFilter(arch.cf, fld, fval)) return false;
      } else if (fld.s === 'item') {
        if (!list.some((it) => matchesCustomFilter(it.cf, fld, fval))) return false;
      }
    }

    if (q) {
      const hay = [
        arch.n,
        arch.sub,
        arch.brief,
        arch.medium,
        stripHtml(arch.note),
        arch.ref,
        arch.tags.join(' '),
        ...allList.flatMap((it) => [it.n, it.u, CONCEPT_KIND_LABEL[it.k] || '', stripHtml(it.note)]),
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });
}

export function allTags(archetypes) {
  const set = new Set();
  for (const a of archetypes) {
    for (const t of a.tags) set.add(t);
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'ru'));
}

export function formatFieldValue(field, value) {
  if (value === undefined || value === null || value === '') return '';
  if (field.y === 'check') return value ? 'Да' : '';
  if (field.y === 'select') {
    const opt = field.v.find((x) => x.i === value);
    return opt ? opt.n : String(value);
  }
  if (field.y === 'tags') {
    if (!Array.isArray(value)) return '';
    return value
      .map((id) => field.v.find((x) => x.i === id)?.n || id)
      .filter(Boolean)
      .join(', ');
  }
  return String(value);
}

export function normalizeUrlInput(raw) {
  const v = String(raw || '').trim();
  if (!v) return '';
  if (/^(?:https?:\/\/|mailto:)/i.test(v)) return v;
  return `https://${v}`;
}

export function sortArchetypes(archetypes, sort, byArch, stMap) {
  if (!sort?.key) return archetypes;
  const mult = sort.dir === 'asc' ? 1 : -1;
  return [...archetypes].sort((a, b) => {
    if (sort.key === 'name') {
      return a.n.localeCompare(b.n, 'ru') * mult;
    }
    if (sort.key === 'st') {
      const ra = ARCH_STATUS_RANK[a.st || ''] ?? 0;
      const rb = ARCH_STATUS_RANK[b.st || ''] ?? 0;
      if (ra !== rb) return (ra - rb) * mult;
      return a.o - b.o;
    }
    if (sort.key === 'g') {
      const ra = ARCH_GENDER_RANK[a.g || ''] ?? 0;
      const rb = ARCH_GENDER_RANK[b.g || ''] ?? 0;
      if (ra !== rb) return (ra - rb) * mult;
      return a.o - b.o;
    }
    const ca = archetypeCounts(byArch.get(a.id) || [], stMap);
    const cb = archetypeCounts(byArch.get(b.id) || [], stMap);
    const va = ca[sort.key] || 0;
    const vb = cb[sort.key] || 0;
    if (va !== vb) return (va - vb) * mult;
    return a.o - b.o;
  });
}

export function composeMediumPrompt(arch) {
  return [String(arch?.brief || '').trim(), String(arch?.medium || '').trim()].filter(Boolean).join('\n\n');
}

export function filterPrompts(prompts, pFilters = {}, fields = []) {
  const st = pFilters.st || '';
  const et = pFilters.et || '';
  const k = pFilters.k || '';
  const cfFilters = pFilters.cf || {};
  const fieldsById = new Map(fields.map((f) => [f.id, f]));
  return prompts.filter((p) => {
    if (st && p.st !== st) return false;
    if (et && p.et !== et) return false;
    if (k && !(Array.isArray(p.k) && p.k.includes(k))) return false;
    for (const [fid, fval] of Object.entries(cfFilters)) {
      if (!fval) continue;
      const fld = fieldsById.get(fid);
      if (!fld || fld.s !== 'prm') continue;
      if (!matchesCustomFilter(p.cf, fld, fval)) return false;
    }
    return true;
  });
}
