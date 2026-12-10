// Чистая логика вкладки «Маркетинг»: разбор значений, серия с выходными, автозадачи, замеры, лимиты, дубли email, аналитика, подсказки и массовый импорт лидов.

export const PL_MAX = 40;
export const POST_MAX = 3000;
export const CMT_MAX = 4000;
export const LEAD_MAX = 3000;
export const PR_MAX = 1000;
export const DAY_MAX = 1500;
export const WK_MAX = 300;
export const COLORS = 6;

export const POST_STATUSES = [
  ['idea', 'Идея'],
  ['draft', 'В работе'],
  ['ready', 'Готово к публикации'],
  ['pub', 'Опубликовано'],
];

export const POST_STATUS_MAP = Object.fromEntries(POST_STATUSES);

export const LEAD_STATUSES = [
  ['new', 'Новый'],
  ['sent', 'Отправлено'],
  ['replied', 'Ответил'],
  ['dialog', 'Диалог'],
  ['priced', 'Названа цена'],
  ['paid', 'Оплата'],
  ['declined', 'Отказ'],
];

export const LEAD_STATUS_MAP = Object.fromEntries(LEAD_STATUSES);

export const DEFAULT_AB_VARIANTS = [
  { id: 'A', n: 'Вариант A', x: '', arch: false, d: '' },
  { id: 'B', n: 'Вариант B', x: '', arch: false, d: '' },
];

export const WEEKDAY_LABELS = [
  [1, 'Пн'],
  [2, 'Вт'],
  [3, 'Ср'],
  [4, 'Чт'],
  [5, 'Пт'],
  [6, 'Сб'],
  [7, 'Вс'],
];

export const STARTER_PLATFORMS = [
  {
    id: 'plb170',
    n: 'B17',
    u: 'https://www.b17.ru',
    r: 'Экспертные статьи и полезные комментарии на форуме без агрессивных продаж.',
    gp: 2,
    lp: 4,
    gc: 3,
    lc: 10,
    c: 2,
    o: 0,
  },
  {
    id: 'plpin0',
    n: 'Pinterest',
    u: 'https://www.pinterest.com',
    r: 'Регулярные визуальные пины со ссылкой на сайт или статью.',
    gp: 3,
    lp: 7,
    gc: 0,
    lc: null,
    c: 1,
    o: 1,
  },
];

const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const MONTHS_FULL = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

export function uid(prefix = 'x') {
  const bytes = new Uint8Array(6);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  let body = '';
  for (const b of bytes) body += b.toString(36).padStart(2, '0');
  return (prefix + body).replace(/[^a-z0-9]/g, '').slice(0, 10);
}

export function todayIso(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseIso(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function toIsoUtc(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

export function addDays(iso, delta) {
  const dt = parseIso(iso);
  if (!dt) return iso;
  dt.setUTCDate(dt.getUTCDate() + delta);
  return toIsoUtc(dt);
}

export function diffDays(fromIso, toIso) {
  const a = parseIso(fromIso);
  const b = parseIso(toIso);
  if (!a || !b) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

export function isoWeekday(iso) {
  const dt = parseIso(iso);
  if (!dt) return 1;
  return dt.getUTCDay() || 7;
}

export function isoWeekKey(iso) {
  const dt = parseIso(iso);
  if (!dt) return '';
  const wd = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - wd);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt - yearStart) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function weekBounds(weekKey) {
  const m = /^(\d{4})-W(\d{2})$/.exec(weekKey || '');
  if (!m) return { start: todayIso(), end: todayIso() };
  const year = Number(m[1]);
  const week = Number(m[2]);
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const wd = jan4.getUTCDay() || 7;
  const mon1 = new Date(jan4);
  mon1.setUTCDate(jan4.getUTCDate() - (wd - 1) + (week - 1) * 7);
  const sun = new Date(mon1);
  sun.setUTCDate(mon1.getUTCDate() + 6);
  return { start: toIsoUtc(mon1), end: toIsoUtc(sun) };
}

export function shiftWeek(weekKey, deltaWeeks) {
  const { start } = weekBounds(weekKey);
  return isoWeekKey(addDays(start, deltaWeeks * 7));
}

export function dayShort(iso) {
  const dt = parseIso(iso);
  if (!dt) return iso || '';
  return `${dt.getUTCDate()} ${MONTHS_SHORT[dt.getUTCMonth()]}`;
}

export function weekRangeLabel(weekKey) {
  const { start, end } = weekBounds(weekKey);
  return `${dayShort(start)} — ${dayShort(end)}`;
}

export function monthLabel(year, monthIdx) {
  return `${MONTHS_FULL[monthIdx]} ${year}`;
}

export function monthGrid(year, monthIdx) {
  const first = new Date(Date.UTC(year, monthIdx, 1));
  const last = new Date(Date.UTC(year, monthIdx + 1, 0));
  const startWd = first.getUTCDay() || 7;
  const gridStart = new Date(first);
  gridStart.setUTCDate(first.getUTCDate() - (startWd - 1));
  const endWd = last.getUTCDay() || 7;
  const gridEnd = new Date(last);
  gridEnd.setUTCDate(last.getUTCDate() + (7 - endWd));

  const weeks = [];
  const cur = new Date(gridStart);
  while (cur <= gridEnd) {
    const days = [];
    for (let i = 0; i < 7; i += 1) {
      days.push({
        iso: toIsoUtc(cur),
        dayNum: cur.getUTCDate(),
        inMonth: cur.getUTCMonth() === monthIdx,
      });
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    weeks.push({ weekKey: isoWeekKey(days[0].iso), days });
  }
  return weeks;
}

export function fmtNum(n, digits = 0) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '0';
  const v = Number(n);
  return digits > 0
    ? v.toLocaleString('ru-RU', { minimumFractionDigits: 0, maximumFractionDigits: digits })
    : Math.round(v).toLocaleString('ru-RU');
}

export function fmtMoney(n) {
  const v = Number(n) || 0;
  return `${v.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} ₽`;
}

function parseJson(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

function intOr(raw, fallback) {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}

function parseAbVariants(raw) {
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr) && arr.length) {
        const out = [];
        const seen = new Set();
        for (const item of arr) {
          if (!item || typeof item !== 'object') continue;
          const id = String(item.id || '').trim();
          const n = String(item.n || '').trim();
          if (!/^[A-Za-z0-9_-]{1,24}$/.test(id) || !n || seen.has(id)) continue;
          seen.add(id);
          out.push({ id, n: n.slice(0, 60), x: typeof item.x === 'string' ? item.x : '', arch: Boolean(item.arch), d: typeof item.d === 'string' ? item.d : '' });
        }
        if (out.length) return out;
      }
    } catch {
      // fallback to default A/B
    }
  }
  return DEFAULT_AB_VARIANTS.map((v) => ({ ...v }));
}

export function parsePromo(values = {}) {
  const offRaw = Object.prototype.hasOwnProperty.call(values, 'cfg.off') ? String(values['cfg.off'] ?? '') : '6,7';
  const offDays = new Set(
    offRaw
      .split(',')
      .map((x) => Number(x.trim()))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 7)
  );

  const st = {
    title: values['cfg.title'] || '',
    tab: values['cfg.tab'] || '',
    icon: values['cfg.icon'] || 'chart',
    seed: values['cfg.seed'] === '1',
    offDays,
    abVariants: parseAbVariants(values['cfg.ab']),
    abMap: new Map(),
    period: {
      start: values['cfg.pstart'] || '',
      end: values['cfg.pend'] || '',
    },
    goals: {
      emails: intOr(values['cfg.g_emails'], 30),
      practice: intOr(values['cfg.g_practice'], 10),
      orders: intOr(values['cfg.g_orders'], 1),
    },
    hints: {
      posts: Math.max(1, intOr(values['cfg.h_posts'], 6)),
      emails: Math.max(1, intOr(values['cfg.h_emails'], 30)),
      replies: Math.max(1, intOr(values['cfg.h_replies'], 3)),
      dialogs: Math.max(1, intOr(values['cfg.h_dialogs'], 1)),
    },
    platforms: [],
    platformMap: new Map(),
    posts: [],
    comments: [],
    leads: [],
    practices: [],
    days: new Map(),
    weeks: new Map(),
  };

  for (const [k, raw] of Object.entries(values || {})) {
    if (k.startsWith('pl.')) {
      const obj = parseJson(raw);
      if (!obj || !obj.n) continue;
      const pl = {
        id: k.slice(3),
        n: String(obj.n),
        u: obj.u ? String(obj.u) : '',
        r: obj.r ? String(obj.r) : '',
        gp: Number(obj.gp) || 0,
        lp: obj.lp !== undefined && obj.lp !== null && obj.lp !== '' ? Number(obj.lp) : null,
        gc: Number(obj.gc) || 0,
        lc: obj.lc !== undefined && obj.lc !== null && obj.lc !== '' ? Number(obj.lc) : null,
        c: Math.min(COLORS, Math.max(1, Number(obj.c) || 1)),
        o: Number(obj.o) || 0,
      };
      st.platforms.push(pl);
    } else if (k.startsWith('post.')) {
      const obj = parseJson(raw);
      if (!obj || !obj.t) continue;
      st.posts.push({
        id: k.slice(5),
        p: String(obj.p || ''),
        t: String(obj.t),
        f: obj.f ? String(obj.f) : '',
        x: obj.x ? String(obj.x) : '',
        s: POST_STATUS_MAP[obj.s] ? obj.s : 'idea',
        d: obj.d ? String(obj.d) : '',
        u: obj.u ? String(obj.u) : '',
        m1: obj.m1 && typeof obj.m1 === 'object' ? obj.m1 : null,
        m7: obj.m7 && typeof obj.m7 === 'object' ? obj.m7 : null,
      });
    } else if (k.startsWith('cmt.')) {
      const obj = parseJson(raw);
      if (!obj || !obj.d) continue;
      st.comments.push({
        id: k.slice(4),
        p: String(obj.p || ''),
        d: String(obj.d),
        u: obj.u ? String(obj.u) : '',
        r: obj.r ? 1 : 0,
        x: obj.x ? String(obj.x) : '',
      });
    } else if (k.startsWith('lead.')) {
      const obj = parseJson(raw);
      if (!obj || !obj.n) continue;
      st.leads.push({
        id: k.slice(5),
        n: String(obj.n),
        w: obj.w ? String(obj.w) : '',
        e: obj.e ? String(obj.e) : '',
        src: obj.src ? String(obj.src) : '',
        au: obj.au ? String(obj.au) : '',
        sk: obj.sk ? String(obj.sk) : '',
        ab: typeof obj.ab === 'string' && /^[A-Za-z0-9_-]{1,24}$/.test(obj.ab.trim()) ? (obj.ab.trim().length === 1 ? obj.ab.trim().toUpperCase() : obj.ab.trim()) : '',
        d: obj.d ? String(obj.d) : '',
        amt: obj.amt !== undefined && obj.amt !== null && obj.amt !== '' ? Number(obj.amt) : null,
        st: LEAD_STATUS_MAP[obj.st] ? obj.st : 'new',
        x: obj.x ? String(obj.x) : '',
      });
    } else if (k.startsWith('pr.')) {
      const obj = parseJson(raw);
      if (!obj || !obj.d || !obj.w) continue;
      st.practices.push({
        id: k.slice(3),
        d: String(obj.d),
        w: String(obj.w),
        f: obj.f ? String(obj.f) : '',
        h: obj.h ? String(obj.h) : '',
        imp: obj.imp ? String(obj.imp) : '',
      });
    } else if (k.startsWith('day.')) {
      const obj = parseJson(raw);
      if (!obj) continue;
      st.days.set(k.slice(4), {
        a: Array.isArray(obj.a) ? obj.a.map(String) : [],
        t: Array.isArray(obj.t)
          ? obj.t.filter((x) => x && x.id && x.n).map((x) => {
              const g = Math.max(1, Math.min(100, Number(x.g) || 1));
              const d = x.d ? 1 : 0;
              const c = g > 1 ? Math.max(0, Math.min(g, Number(x.c ?? (d ? g : 0)) || 0)) : d;
              return { id: String(x.id), n: String(x.n), d: g > 1 ? (c >= g ? 1 : 0) : d, g, c };
            })
          : [],
      });
    } else if (k.startsWith('wk.')) {
      const obj = parseJson(raw);
      if (!obj) continue;
      st.weeks.set(k.slice(3), {
        w: obj.w ? String(obj.w) : '',
        n: obj.n ? String(obj.n) : '',
        c: obj.c ? String(obj.c) : '',
      });
    }
  }

  st.platforms.sort((a, b) => a.o - b.o || a.n.localeCompare(b.n, 'ru'));
  st.platforms.forEach((p) => st.platformMap.set(p.id, p));
  st.abVariants.forEach((v) => st.abMap.set(v.id, v.n));
  st.posts.sort((a, b) => (b.d || '').localeCompare(a.d || '') || b.id.localeCompare(a.id));
  st.comments.sort((a, b) => b.d.localeCompare(a.d) || b.id.localeCompare(a.id));
  st.leads.sort((a, b) => (b.d || '').localeCompare(a.d || '') || a.n.localeCompare(b.n, 'ru'));
  st.practices.sort((a, b) => b.d.localeCompare(a.d) || b.id.localeCompare(a.id));
  return st;
}

export function hasMetricValues(m) {
  if (!m || typeof m !== 'object') return false;
  return ['v', 'r', 'c', 'cl', 'l'].some((k) => m[k] !== undefined && m[k] !== null && m[k] !== '');
}

export function postBestMetrics(post) {
  if (hasMetricValues(post.m7)) return post.m7;
  if (hasMetricValues(post.m1)) return post.m1;
  return null;
}

export function postResponses(m) {
  if (!m) return 0;
  return (Number(m.r) || 0) + (Number(m.c) || 0) + (Number(m.l) || 0);
}

export function postRespPer100(m) {
  if (!m) return null;
  const v = Number(m.v) || 0;
  if (v <= 0) return null;
  return (postResponses(m) / v) * 100;
}

export function dueMeasurements(posts, today = todayIso()) {
  const list = [];
  for (const post of posts) {
    if (post.s !== 'pub' || !post.d) continue;
    const age = diffDays(post.d, today);
    if (age >= 1 && !hasMetricValues(post.m1)) {
      list.push({ post, kind: 'm1', label: 'Через 1 день', dueDate: addDays(post.d, 1), overdue: age - 1 });
    }
    if (age >= 7 && !hasMetricValues(post.m7)) {
      list.push({ post, kind: 'm7', label: 'Через 7 дней', dueDate: addDays(post.d, 7), overdue: age - 7 });
    }
  }
  list.sort((a, b) => b.overdue - a.overdue || a.dueDate.localeCompare(b.dueDate));
  return list;
}

export function platformWeekStats(state, weekKey = isoWeekKey(todayIso())) {
  const { start, end } = weekBounds(weekKey);
  return state.platforms.map((pl) => {
    const weekPosts = state.posts.filter((p) => p.p === pl.id && p.d && p.d >= start && p.d <= end);
    const pubCount = weekPosts.filter((p) => p.s === 'pub').length;
    const plannedCount = weekPosts.filter((p) => p.s === 'pub' || p.s === 'draft').length;
    const cmtCount = state.comments.filter((c) => c.p === pl.id && c.d >= start && c.d <= end).length;
    return {
      platform: pl,
      pubCount,
      plannedCount,
      postsGoal: pl.gp,
      postsLimit: pl.lp,
      postsOver: pl.lp !== null && plannedCount > pl.lp,
      cmtCount,
      cmtGoal: pl.gc,
      cmtLimit: pl.lc,
      cmtOver: pl.lc !== null && cmtCount > pl.lc,
    };
  });
}

export function activityDaysSet(state) {
  const set = new Set();
  for (const p of state.posts) {
    if (p.s === 'pub' && p.d) set.add(p.d);
  }
  for (const c of state.comments) {
    if (c.d) set.add(c.d);
  }
  for (const l of state.leads) {
    if (l.d && l.st !== 'new') set.add(l.d);
  }
  for (const pr of state.practices) {
    if (pr.d) set.add(pr.d);
  }
  for (const [day, rec] of state.days.entries()) {
    if ((rec.a && rec.a.length > 0) || (rec.t && rec.t.some((t) => t.d || (t.c || 0) > 0))) set.add(day);
  }
  return set;
}

export function workStreak(state, today = todayIso()) {
  const active = activityDaysSet(state);
  const activeToday = active.has(today);
  const isOffToday = state.offDays.has(isoWeekday(today));

  let streak = 0;
  let cursor = activeToday ? today : addDays(today, -1);
  // Ограничиваем просмотр 400 днями назад.
  for (let i = 0; i < 400; i += 1) {
    if (active.has(cursor)) {
      streak += 1;
      cursor = addDays(cursor, -1);
      continue;
    }
    if (state.offDays.has(isoWeekday(cursor))) {
      cursor = addDays(cursor, -1);
      continue;
    }
    break;
  }
  return { streak, activeToday, isOffToday };
}

export function todayAutoTasks(state, today = todayIso()) {
  const dayRec = state.days.get(today) || { a: [], t: [] };
  const checked = new Set(dayRec.a || []);
  const items = [];

  // 1. Запланированные публикации на сегодня.
  const todayPosts = state.posts.filter((p) => p.d === today);
  for (const post of todayPosts) {
    const pl = state.platformMap.get(post.p);
    const key = `post:${post.id}`;
    items.push({
      key,
      kind: 'post',
      refId: post.id,
      title: `Публикация${pl ? ` (${pl.n})` : ''}: ${post.t}`,
      done: post.s === 'pub' || checked.has(key),
      autoDone: post.s === 'pub',
    });
  }

  // 2. Напоминания о замерах (D+1 и D+7).
  const due = dueMeasurements(state.posts, today);
  for (const item of due.slice(0, 6)) {
    const pl = state.platformMap.get(item.post.p);
    const key = `${item.kind}:${item.post.id}`;
    items.push({
      key,
      kind: 'measure',
      measureKind: item.kind,
      refId: item.post.id,
      title: `Замер (${item.label})${pl ? ` · ${pl.n}` : ''}: ${item.post.t}`,
      done: checked.has(key),
      autoDone: false,
    });
  }

  return items;
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function emailDuplicates(leads, email, excludeId = '') {
  const norm = normalizeEmail(email);
  if (!norm) return [];
  return leads.filter((l) => l.id !== excludeId && normalizeEmail(l.e) === norm);
}

export function isSentLead(lead) {
  return lead.st !== 'new' || Boolean(lead.d);
}

export function isRepliedLead(lead) {
  return ['replied', 'dialog', 'priced', 'paid'].includes(lead.st);
}

export function isDialogLead(lead) {
  return ['dialog', 'priced', 'paid'].includes(lead.st);
}

export function inPeriod(dateStr, period) {
  if (!period?.start && !period?.end) return true;
  if (!dateStr) return false;
  if (period.start && dateStr < period.start) return false;
  if (period.end && dateStr > period.end) return false;
  return true;
}

export function smartHints(state) {
  const list = [];

  // 1. >= h_posts публикаций на площадке без откликов.
  for (const pl of state.platforms) {
    const pubs = state.posts.filter((p) => p.p === pl.id && p.s === 'pub');
    if (pubs.length >= state.hints.posts) {
      const totalResp = pubs.reduce((acc, p) => acc + postResponses(postBestMetrics(p)), 0);
      if (totalResp === 0) {
        list.push({
          level: 'warn',
          title: `${pl.n}: ${pubs.length} публикаций без откликов`,
          text: `На площадке уже ${pubs.length} опубликованных материалов с нулевыми откликами — подумай о смене темы, формата или самой площадки.`,
        });
      }
    }
  }

  // 2. < h_replies ответов после h_emails отправленных писем.
  const sentLeads = state.leads.filter((l) => isSentLead(l) && inPeriod(l.d, state.period));
  const repliedLeads = sentLeads.filter((l) => isRepliedLead(l));
  if (sentLeads.length >= state.hints.emails && repliedLeads.length < state.hints.replies) {
    list.push({
      level: 'warn',
      title: `Мало ответов на письма (${repliedLeads.length} из ${sentLeads.length})`,
      text: `После ${sentLeads.length} отправленных писем получено меньше ${state.hints.replies} ответов — пересмотри текст письма, тему или выборку лидов.`,
    });
  }

  // 3. Есть диалоги, но нет оплат.
  const dialogs = state.leads.filter((l) => (l.st === 'dialog' || l.st === 'priced') && inPeriod(l.d, state.period));
  const paid = state.leads.filter((l) => l.st === 'paid' && inPeriod(l.d, state.period));
  if (dialogs.length >= state.hints.dialogs && paid.length === 0) {
    list.push({
      level: 'warn',
      title: `Есть диалоги (${dialogs.length}), но пока нет оплат`,
      text: 'Лиды выходят на общение, но не доходят до оплаты — проверь формулировку предложения, этапы сделки и цену.',
    });
  }

  return list;
}

export function analyticsData(state, today = todayIso()) {
  const curWk = isoWeekKey(today);
  const weekPlatforms = platformWeekStats(state, curWk);

  // Большие цели периода.
  const periodSent = state.leads.filter((l) => isSentLead(l) && inPeriod(l.d, state.period)).length;
  const periodPractice = state.practices.filter((p) => inPeriod(p.d, state.period)).length;
  const periodOrders = state.leads.filter((l) => l.st === 'paid' && inPeriod(l.d, state.period)).length;

  const periodGoals = [
    { key: 'emails', label: 'Отправленные письма', actual: periodSent, goal: state.goals.emails },
    { key: 'practice', label: 'Практика продаж', actual: periodPractice, goal: state.goals.practice },
    { key: 'orders', label: 'Заказы (оплаты)', actual: periodOrders, goal: state.goals.orders },
  ];

  // Активность по дням (последние 28 дней).
  const dailyActivity = [];
  for (let i = 27; i >= 0; i -= 1) {
    const d = addDays(today, -i);
    const posts = state.posts.filter((p) => p.s === 'pub' && p.d === d).length;
    const comments = state.comments.filter((c) => c.d === d).length;
    const emails = state.leads.filter((l) => l.d === d && l.st !== 'new').length;
    const practices = state.practices.filter((p) => p.d === d).length;
    const rec = state.days.get(d);
    const tasks = rec ? (rec.a?.length || 0) + (rec.t?.filter((t) => t.d).length || 0) : 0;
    dailyActivity.push({
      d,
      label: dayShort(d),
      isOff: state.offDays.has(isoWeekday(d)),
      posts,
      comments,
      emails,
      practices,
      tasks,
      total: posts + comments + emails + practices + (tasks > 0 ? 1 : 0),
    });
  }

  // Динамика контента по неделям (последние 8 недель).
  const weeklyContent = [];
  for (let i = 7; i >= 0; i -= 1) {
    const wk = shiftWeek(curWk, -i);
    const { start, end } = weekBounds(wk);
    const posts = state.posts.filter((p) => p.s === 'pub' && p.d && p.d >= start && p.d <= end).length;
    const comments = state.comments.filter((c) => c.d >= start && c.d <= end).length;
    weeklyContent.push({
      wk,
      label: dayShort(start),
      fullLabel: weekRangeLabel(wk),
      posts,
      comments,
      total: posts + comments,
    });
  }

  // Агрегация опубликованного контента.
  const pubPosts = state.posts.filter((p) => p.s === 'pub');
  let totalViews = 0;
  let totalResp = 0;
  let totalInquiries = 0;

  const groupAgg = (map, key, label, post, m) => {
    if (!map.has(key)) {
      map.set(key, { key, label, posts: 0, views: 0, responses: 0, inquiries: 0 });
    }
    const g = map.get(key);
    g.posts += 1;
    if (m) {
      g.views += Number(m.v) || 0;
      g.responses += postResponses(m);
      g.inquiries += Number(m.l) || 0;
    }
  };

  const plMap = new Map();
  const fmtMap = new Map();
  const topicList = [];

  for (const post of pubPosts) {
    const m = postBestMetrics(post);
    const v = Number(m?.v) || 0;
    const resp = postResponses(m);
    const inq = Number(m?.l) || 0;
    totalViews += v;
    totalResp += resp;
    totalInquiries += inq;

    const plName = state.platformMap.get(post.p)?.n || 'Без площадки';
    groupAgg(plMap, post.p || '_', plName, post, m);
    groupAgg(fmtMap, (post.f || 'Без формата').toLowerCase(), post.f || 'Без формата', post, m);
    topicList.push({
      post,
      platform: plName,
      views: v,
      responses: resp,
      inquiries: inq,
      per100: v > 0 ? (resp / v) * 100 : null,
    });
  }

  const finalizeGroups = (map) =>
    [...map.values()]
      .map((g) => ({ ...g, per100: g.views > 0 ? (g.responses / g.views) * 100 : null }))
      .sort((a, b) => b.inquiries - a.inquiries || b.responses - a.responses || b.posts - a.posts);

  const byPlatform = finalizeGroups(plMap);
  const byFormat = finalizeGroups(fmtMap);
  const topPosts = topicList
    .slice()
    .sort((a, b) => b.inquiries - a.inquiries || b.responses - a.responses || b.views - a.views)
    .slice(0, 8);

  // Воронка лидов.
  const leads = state.leads;
  const funnel = [
    { key: 'all', label: 'Всего лидов', count: leads.length },
    { key: 'sent', label: 'Отправлено', count: leads.filter((l) => isSentLead(l)).length },
    { key: 'replied', label: 'Ответили', count: leads.filter((l) => isRepliedLead(l)).length },
    { key: 'dialog', label: 'Диалог', count: leads.filter((l) => isDialogLead(l)).length },
    { key: 'priced', label: 'Названа цена', count: leads.filter((l) => l.st === 'priced' || l.st === 'paid').length },
    { key: 'paid', label: 'Оплата', count: leads.filter((l) => l.st === 'paid').length },
  ];
  const declinedCount = leads.filter((l) => l.st === 'declined').length;
  const paidLeads = leads.filter((l) => l.st === 'paid');
  const totalPaidAmount = paidLeads.reduce((acc, l) => acc + (Number(l.amt) || 0), 0);

  // Сравнение вариантов писем (настраиваемые A/B/C…).
  const abList = (state.abVariants && state.abVariants.length ? state.abVariants : DEFAULT_AB_VARIANTS).slice();
  const knownAb = new Set(abList.map((v) => v.id));
  for (const l of leads) {
    if (l.ab && !knownAb.has(l.ab)) {
      knownAb.add(l.ab);
      abList.push({ id: l.ab, n: `Вариант ${l.ab}` });
    }
  }
  const abCompare = abList.map(({ id: variant, n: label, arch }) => {
    const group = leads.filter((l) => l.ab === variant && isSentLead(l));
    const replied = group.filter((l) => isRepliedLead(l)).length;
    const dialog = group.filter((l) => isDialogLead(l)).length;
    const paid = group.filter((l) => l.st === 'paid');
    const amount = paid.reduce((acc, l) => acc + (Number(l.amt) || 0), 0);
    return {
      variant,
      label: arch ? `${label} (архив)` : label,
      arch: Boolean(arch),
      sent: group.length,
      replied,
      dialog,
      paid: paid.length,
      amount,
      replyRate: group.length > 0 ? (replied / group.length) * 100 : 0,
    };
  });

  return {
    weekPlatforms,
    periodGoals,
    dailyActivity,
    weeklyContent,
    byPlatform,
    byFormat,
    topPosts,
    overallRespPer100: totalViews > 0 ? (totalResp / totalViews) * 100 : null,
    totalViews,
    totalResp,
    totalInquiries,
    funnel,
    declinedCount,
    abCompare,
    paidCount: paidLeads.length,
    totalPaidAmount,
  };
}

export function weekSummaryData(state, weekKey) {
  const { start, end } = weekBounds(weekKey);
  const inWk = (d) => Boolean(d && d >= start && d <= end);
  const posts = state.posts.filter((p) => p.s === 'pub' && inWk(p.d));
  const comments = state.comments.filter((c) => inWk(c.d));
  const cmtReplies = comments.filter((c) => c.r).length;
  const sentLeads = state.leads.filter((l) => isSentLead(l) && inWk(l.d));
  const repliedLeads = sentLeads.filter((l) => isRepliedLead(l)).length;
  const paidLeads = state.leads.filter((l) => l.st === 'paid' && inWk(l.d));
  const paidAmount = paidLeads.reduce((acc, l) => acc + (Number(l.amt) || 0), 0);
  const practices = state.practices.filter((p) => inWk(p.d));
  const activeSet = activityDaysSet(state);
  let activeDays = 0;
  for (let i = 0; i < 7; i += 1) {
    if (activeSet.has(addDays(start, i))) activeDays += 1;
  }
  let views = 0;
  let responses = 0;
  let inquiries = 0;
  for (const p of posts) {
    const m = postBestMetrics(p);
    if (m) {
      views += Number(m.v) || 0;
      responses += postResponses(m);
      inquiries += Number(m.l) || 0;
    }
  }
  return {
    weekKey,
    range: weekRangeLabel(weekKey),
    posts: posts.length,
    comments: comments.length,
    cmtReplies,
    emails: sentLeads.length,
    replies: repliedLeads,
    paid: paidLeads.length,
    paidAmount,
    practices: practices.length,
    activeDays,
    views,
    responses,
    inquiries,
  };
}

// Массовый разбор списка лидов (CSV / TSV / текст) с определением дублей email.
const HEADER_ALIASES = {
  n: ['имя', 'name', 'клиент', 'контакт', 'компания', 'фио'],
  e: ['email', 'e-mail', 'почта', 'mail', 'мейл'],
  w: ['сайт', 'site', 'web', 'website', 'url', 'ссылка'],
  src: ['источник', 'source', 'откуда', 'канал'],
  au: ['аудит', 'audit'],
  sk: ['эскиз', 'sketch', 'макет'],
  ab: ['вариант', 'ab', 'a/b', 'письмо'],
  d: ['дата', 'date', 'отправлено'],
  amt: ['сумма', 'amount', 'чек', 'цена'],
  st: ['статус', 'status'],
  x: ['заметка', 'note', 'комментарий', 'notes'],
};

const STATUS_RU_TO_KEY = {
  новый: 'new',
  отправлено: 'sent',
  ответил: 'replied',
  диалог: 'dialog',
  'названа цена': 'priced',
  оплата: 'paid',
  отказ: 'declined',
};

function splitDelimitedLine(line, sep) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === sep && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function parseLeadBulk(rawText, existingLeads = [], abVariants = DEFAULT_AB_VARIANTS) {
  const lines = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return { rows: [], duplicates: [], skipped: 0 };

  const sample = lines[0];
  const sep = sample.includes('\t') ? '\t' : sample.includes(';') ? ';' : ',';
  const firstCols = splitDelimitedLine(sample, sep);

  // Проверяем, является ли первая строка заголовком.
  const colMap = [];
  let matchedHeaders = 0;
  for (const col of firstCols) {
    const low = col.toLowerCase().trim();
    let found = null;
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (aliases.includes(low)) {
        found = field;
        matchedHeaders += 1;
        break;
      }
    }
    colMap.push(found);
  }

  const hasHeader = matchedHeaders >= 1;
  const dataLines = hasHeader ? lines.slice(1) : lines;
  const fallbackOrder = ['n', 'e', 'w', 'src', 'x'];

  const existingEmails = new Set(existingLeads.map((l) => normalizeEmail(l.e)).filter(Boolean));
  const batchEmails = new Set();
  const rows = [];
  const duplicates = [];
  let skipped = 0;

  for (const line of dataLines) {
    const cols = splitDelimitedLine(line, sep);
    const rec = { n: '', e: '', w: '', src: '', au: '', sk: '', ab: '', d: '', amt: null, st: 'new', x: '' };

    if (hasHeader) {
      cols.forEach((val, idx) => {
        const key = colMap[idx];
        if (key && val) rec[key] = val;
      });
    } else if (cols.length === 1 && cols[0].includes('@')) {
      rec.e = cols[0];
      rec.n = cols[0].split('@')[0];
    } else {
      cols.forEach((val, idx) => {
        const key = fallbackOrder[idx];
        if (key && val) rec[key] = val;
      });
    }

    if (!rec.n && rec.e) rec.n = rec.e.split('@')[0];
    if (!rec.n) {
      skipped += 1;
      continue;
    }

    // Нормализуем статус, A/B, сумму и дату.
    if (rec.st) {
      const lowSt = String(rec.st).toLowerCase().trim();
      rec.st = LEAD_STATUS_MAP[lowSt] ? lowSt : STATUS_RU_TO_KEY[lowSt] || 'new';
    }
    if (rec.ab) {
      const rawAb = String(rec.ab).trim();
      const lowAb = rawAb.toLowerCase();
      const matched = (abVariants || DEFAULT_AB_VARIANTS).find(
        (v) => v.id.toLowerCase() === lowAb || v.n.toLowerCase() === lowAb
      );
      if (matched) rec.ab = matched.id;
      else if (/^[A-Za-z0-9_-]{1,24}$/.test(rawAb)) rec.ab = rawAb.length === 1 ? rawAb.toUpperCase() : rawAb;
      else rec.ab = '';
    }
    if (rec.amt !== null && rec.amt !== '') {
      const num = Number(String(rec.amt).replace(/\s+/g, '').replace(',', '.'));
      rec.amt = Number.isFinite(num) && num >= 0 ? num : null;
    }
    if (rec.d && !/^\d{4}-\d{2}-\d{2}$/.test(rec.d)) {
      rec.d = '';
    }
    // Если сайт без протокола — добавим https://
    if (rec.w && !/^https?:\/\//i.test(rec.w) && /^[a-z0-9.-]+\.[a-z]{2,}/i.test(rec.w)) {
      rec.w = `https://${rec.w}`;
    }

    const normEmail = normalizeEmail(rec.e);
    if (normEmail && (existingEmails.has(normEmail) || batchEmails.has(normEmail))) {
      duplicates.push({ ...rec, reason: existingEmails.has(normEmail) ? 'Уже есть в списке лидов' : 'Дубль в импортируемом списке' });
      continue;
    }
    if (normEmail) batchEmails.add(normEmail);
    rows.push(rec);
  }

  return { rows, duplicates, skipped };
}

export const POST_SORTS = [
  ['actual', 'По актуальности'],
  ['date-desc', 'По дате (сначала новые)'],
  ['date-asc', 'По дате (сначала старые)'],
  ['status', 'По статусу'],
  ['platform', 'По площадке'],
  ['views', 'По просмотрам'],
  ['responses', 'По откликам'],
  ['inquiries', 'По обращениям'],
];

const POST_STATUS_RANK = { idea: 0, draft: 1, ready: 2, pub: 3 };

export function sortPosts(posts, sortBy = 'date-desc', platformMap = new Map(), today = '') {
  const list = posts.slice();
  const cmpDateDesc = (a, b) => {
    if (a.d && b.d) return b.d.localeCompare(a.d) || b.id.localeCompare(a.id);
    if (a.d) return -1;
    if (b.d) return 1;
    return b.id.localeCompare(a.id);
  };
  const cmpDateAsc = (a, b) => {
    if (a.d && b.d) return a.d.localeCompare(b.d) || a.id.localeCompare(b.id);
    if (a.d) return -1;
    if (b.d) return 1;
    return a.id.localeCompare(b.id);
  };

  if (sortBy === 'actual') {
    const refDay = today || new Date().toISOString().slice(0, 10);
    const bucket = (p) => {
      if (p.s === 'pub') return 4;
      if (p.d && p.d < refDay) return 0; // просрочено
      if (p.d && p.d === refDay) return 1; // сегодня
      if (p.d && p.d > refDay) return 2; // запланировано
      return 3; // без даты
    };
    return list.sort((a, b) => {
      const ba = bucket(a);
      const bb = bucket(b);
      if (ba !== bb) return ba - bb;
      if (ba === 0 || ba === 2) return cmpDateAsc(a, b);
      if (ba === 3) return (POST_STATUS_RANK[b.s] ?? 0) - (POST_STATUS_RANK[a.s] ?? 0) || b.id.localeCompare(a.id);
      return cmpDateDesc(a, b);
    });
  }
  if (sortBy === 'date-asc') return list.sort(cmpDateAsc);
  if (sortBy === 'status') {
    return list.sort((a, b) => (POST_STATUS_RANK[a.s] ?? 0) - (POST_STATUS_RANK[b.s] ?? 0) || cmpDateDesc(a, b));
  }
  if (sortBy === 'platform') {
    return list.sort((a, b) => {
      const pa = platformMap.get(a.p)?.n || 'яяя';
      const pb = platformMap.get(b.p)?.n || 'яяя';
      return pa.localeCompare(pb, 'ru') || cmpDateDesc(a, b);
    });
  }
  if (sortBy === 'views') {
    return list.sort((a, b) => (Number(postBestMetrics(b)?.v) || 0) - (Number(postBestMetrics(a)?.v) || 0) || cmpDateDesc(a, b));
  }
  if (sortBy === 'responses') {
    return list.sort((a, b) => postResponses(postBestMetrics(b)) - postResponses(postBestMetrics(a)) || cmpDateDesc(a, b));
  }
  if (sortBy === 'inquiries') {
    return list.sort((a, b) => (Number(postBestMetrics(b)?.l) || 0) - (Number(postBestMetrics(a)?.l) || 0) || cmpDateDesc(a, b));
  }
  return list.sort(cmpDateDesc);
}

export function postMetricsState(post, today = todayIso()) {
  const hasAny = hasMetricValues(post?.m1) || hasMetricValues(post?.m7);
  if (post?.s === 'pub' && post?.d) {
    const age = diffDays(post.d, today);
    const due1 = age >= 1 && !hasMetricValues(post.m1);
    const due7 = age >= 7 && !hasMetricValues(post.m7);
    if (due1 || due7) return 'due';
  }
  return hasAny ? 'done' : 'none';
}

export const PROMO_EXPORT_SECTIONS = [
  { key: 'posts', label: 'Контент — Публикации', prefixes: ['post.'] },
  { key: 'platforms', label: 'Контент — Площадки', prefixes: ['pl.'] },
  { key: 'comments', label: 'Контент — Комментарии', prefixes: ['cmt.'] },
  { key: 'leads', label: 'Лиды', prefixes: ['lead.'] },
  { key: 'practice', label: 'Практика продаж', prefixes: ['pr.'] },
  { key: 'days', label: 'Сегодня — Задачи дней', prefixes: ['day.'] },
  { key: 'weeks', label: 'Итоги недель', prefixes: ['wk.'] },
  { key: 'cfg', label: 'Настройки и цели', prefixes: ['cfg.'] },
  { key: 'all', label: 'Вся вкладка (все разделы)', prefixes: ['cfg.', 'pl.', 'post.', 'cmt.', 'lead.', 'pr.', 'day.', 'wk.'] },
];

export function exportSectionMarkdown(values = {}, sectionKey = 'all', { title = 'Маркетинг', includePlatforms = false } = {}) {
  const sec = PROMO_EXPORT_SECTIONS.find((s) => s.key === sectionKey) || PROMO_EXPORT_SECTIONS[PROMO_EXPORT_SECTIONS.length - 1];
  const prefixes = includePlatforms && !sec.prefixes.includes('pl.') ? ['pl.', ...sec.prefixes] : sec.prefixes;
  const keys = Object.keys(values)
    .filter((k) => prefixes.some((p) => k.startsWith(p)))
    .sort();
  const heading = sec.key === 'all' ? `# ${title}` : `# ${title} — ${sec.label}`;
  const lines = [heading, ''];
  for (const k of keys) {
    const esc = String(values[k] ?? '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n');
    lines.push(`- ${k}: ${esc}`);
  }
  return {
    markdown: `${lines.join('\n')}\n`,
    count: keys.length,
    lines: lines.length,
    filename: `promo-${sec.key}.md`,
    section: sec,
  };
}

const SECTION_PROMPTS = {
  posts:
    'Подготовь данные для раздела «Публикации» вкладки «Маркетинг» в формате Markdown-списка:\n'
    + '- post.<id>: {"p":"<id_площадки>","t":"Тема","f":"Формат","x":"<p>Текст HTML</p>","s":"idea|draft|ready|pub","d":"YYYY-MM-DD","u":"https://...","m1":{"v":0,"r":0,"c":0,"cl":0,"l":0},"m7":{"v":0,"r":0,"c":0,"cl":0,"l":0}}\n'
    + 'Правила: <id> — 4–12 латинских букв/цифр в нижнем регистре; статусы s: idea (идея), draft (в работе), ready (готово к публикации), pub (опубликовано); поля f, x, d, u, m1, m7 необязательные; каждая запись на одной строке.',
  platforms:
    'Подготовь данные для раздела «Площадки» вкладки «Маркетинг» в формате Markdown-списка:\n'
    + '- pl.<id>: {"n":"Название","u":"https://...","r":"Правила площадки","gp":2,"lp":4,"gc":3,"lc":10,"c":1,"o":0}\n'
    + 'Правила: gp/lp — цель и макс. лимит публикаций в неделю; gc/lc — цель и макс. лимит комментариев в неделю; c — цвет 1..6; o — порядок; каждая запись на одной строке.',
  comments:
    'Подготовь данные для раздела «Комментарии» вкладки «Маркетинг» в формате Markdown-списка:\n'
    + '- cmt.<id>: {"p":"<id_площадки>","d":"YYYY-MM-DD","u":"https://...","r":0,"x":"Заметка"}\n'
    + 'Правила: r — был ли отклик (0 или 1); u и x необязательные; каждая запись на одной строке.',
  leads:
    'Подготовь данные для раздела «Лиды» вкладки «Маркетинг» в формате Markdown-списка:\n'
    + '- lead.<id>: {"n":"Имя","w":"https://...","e":"email@example.com","src":"Источник","au":"https://...","sk":"https://...","ab":"A|B","d":"YYYY-MM-DD","amt":25000,"st":"new|sent|replied|dialog|priced|paid|declined","x":"Заметка"}\n'
    + 'Правила: правило «без повторных писем» — email не должен повторяться; статусы st: new, sent, replied, dialog, priced, paid, declined; каждая запись на одной строке.',
  practice:
    'Подготовь данные для раздела «Практика продаж» вкладки «Маркетинг» в формате Markdown-списка:\n'
    + '- pr.<id>: {"d":"YYYY-MM-DD","w":"Что тренировала / с кем говорила","f":"Чего боялась","h":"Что произошло","imp":"Что улучшить"}\n'
    + 'Правила: каждая запись на одной строке, без переносов внутри JSON.',
  days:
    'Подготовь данные для раздела «Задачи дней» вкладки «Маркетинг» в формате Markdown-списка:\n'
    + '- day.YYYY-MM-DD: {"a":["ключ_автозадачи"],"t":[{"id":"t1","n":"Своя задача","d":0},{"id":"t2","n":"Отправить письма","g":3,"c":0,"d":0}]}\n'
    + 'Правила: d в задаче — 0 (не выполнено) или 1 (выполнено), g и c необязательны (цель 1–100 и текущий счётчик); каждая запись на одной строке.',
  weeks:
    'Подготовь данные для раздела «Итоги недель» вкладки «Маркетинг» в формате Markdown-списка:\n'
    + '- wk.YYYY-Www: {"w":"Что сработало","n":"Что не сработало","c":"Что меняю"}\n'
    + 'Правила: ключ недели в формате ISO (например wk.2026-W12); каждая запись на одной строке.',
  cfg:
    'Подготовь настройки вкладки «Маркетинг» в формате Markdown-списка:\n'
    + '- cfg.off: 6,7\n- cfg.pstart: YYYY-MM-DD\n- cfg.pend: YYYY-MM-DD\n- cfg.g_emails: 30\n- cfg.g_practice: 10\n- cfg.g_orders: 1',
  all:
    'Подготовь данные для вкладки «Маркетинг» в формате строк «- ключ: значение» (префиксы cfg.*, pl.*, post.*, cmt.*, lead.*, pr.*, day.*, wk.*). Каждая запись на одной строке, существующие ключи не удаляются.',
};

export function promoSectionPrompt(sectionKey = 'all') {
  return SECTION_PROMPTS[sectionKey] || SECTION_PROMPTS.all;
}
