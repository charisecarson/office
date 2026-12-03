// Раскладка результата мастера по дням (шаг «Мастер, часть 2»): предложение сервера, правки владелицы, загрузка дней
// и тело POST /plan/layout/apply. Без DOM, чтобы проверять тестами (tests/layout.test.mjs).
import { addDays, isDate, weekdayOf } from './calendar-text.js';
import { dayState, loadMinutes } from './calendar-view.js';

export const APPLY_MAX = 200;

const NOTE = { late: 'после срока', no_estimate: 'без оценки', over: 'не помещается' };
const REASON = {
  room: 'Не хватает свободного времени за 8 недель',
  no_days: 'В настройках календаря нет рабочих дней',
  after: 'Сначала нужна задача, которая не поместилась',
};

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const durOk = (v) => v === null || (Number.isInteger(v) && v >= 5 && v <= 1440);

// Состояние предпросмотра из ответа POST /plan/layout: ответ сервера — внешний ввод, берётся только понятное.
export function fromServer(res) {
  if (!isObj(res) || !isDate(res.start) || !isDate(res.end)) return null;
  const days = new Map();
  (Array.isArray(res.days) ? res.days : []).forEach((d) => {
    if (!isObj(d) || !isDate(d.date)) return;
    const slots = (Array.isArray(d.slots) ? d.slots : []).filter((s) => Array.isArray(s) && s.length === 2);
    days.set(d.date, { limit_min: Number(d.limit_min) || 0, reserve_min: Number(d.reserve_min) || 0, slots });
  });
  let uid = 0;
  const blocks = (Array.isArray(res.blocks) ? res.blocks : [])
    .filter((b) => isObj(b) && ['node', 'item'].includes(b.kind) && Number.isInteger(b.id) && b.id > 0 && isDate(b.day) && durOk(b.duration_min ?? null))
    .map((b) => ({
      uid: ++uid,
      key: `${b.kind}${b.id}`,
      kind: b.kind,
      id: b.id,
      title: String(b.title ?? ''),
      project: b.project ? String(b.project) : null,
      due: isDate(b.due_on) ? b.due_on : null,
      day: b.day,
      dur: b.duration_min ?? null,
      day0: b.day,
      dur0: b.duration_min ?? null,
      part: Number(b.part) || 1,
      parts: Number(b.parts) || 1,
      waits: Array.isArray(b.waits) ? b.waits.map(String) : [],
      on: b.on !== false,
    }));
  const brief = (x) => ({ kind: x.kind, id: x.id, title: String(x.title ?? ''), project: x.project ? String(x.project) : null });
  return {
    today: isDate(res.today) ? res.today : res.start,
    start: res.start,
    end: res.end,
    total: Number(res.total) || 0,
    days,
    blocks,
    unfit: (Array.isArray(res.unfit) ? res.unfit : []).filter(isObj).map((u) => ({ ...brief(u), reason: u.reason, other: u.other ? String(u.other) : null })),
    placed: (Array.isArray(res.placed) ? res.placed : []).filter(isObj).map((p) => ({ ...brief(p), reason: p.reason, day: isDate(p.day) ? p.day : null })),
  };
}

// Загрузка дня: уже стоящие блоки (параллельные один раз) и отмеченные блоки предложения с длительностью.
export function dayView(L, date) {
  const d = L.days.get(date) ?? { limit_min: 0, reserve_min: 0, slots: [] };
  const mine = L.blocks.filter((b) => b.day === date);
  const extra = mine.filter((b) => b.on && b.dur).map((b) => [null, b.dur]);
  const base = loadMinutes(d.slots);
  const st = dayState({ date, limit_min: d.limit_min, reserve_min: d.reserve_min, load_min: loadMinutes([...d.slots, ...extra]) });
  return { ...st, base, weekend: !d.limit_min, blocks: mine, isOver: st.over > 0 || (!d.limit_min && extra.length > 0) };
}

// Дни, где есть блоки предложения, по порядку.
export const dayList = (L) => [...new Set(L.blocks.map((b) => b.day))].sort().map((date) => dayView(L, date));

// Пометки блока: срок по текущему дню, без длительности, перегруз дня.
export function notes(L, b) {
  const out = [];
  if (b.due && b.day > b.due) out.push('late');
  if (b.dur === null) out.push('no_estimate');
  if (b.on && dayView(L, b.day).isOver) out.push('over');
  return out;
}
export const noteText = (code) => NOTE[code] ?? '';
export const reasonText = (u) => (u.reason === 'after' && u.other ? `Сначала нужна «${u.other}», а она не поместилась` : REASON[u.reason] ?? REASON.room);

const busyDay = (L, b, date) => L.blocks.some((x) => x !== b && x.key === b.key && x.day === date);

// Перенос на день раньше или позже: в пределах раскладки, мимо дня, где уже стоит другая часть той же задачи.
export function shift(L, uid, step) {
  const b = L.blocks.find((x) => x.uid === uid);
  if (!b) return false;
  let d = b.day;
  for (;;) {
    d = addDays(d, step);
    if (d < L.start || d > L.end) return false;
    if (!busyDay(L, b, d)) break;
  }
  b.day = d;
  return true;
}

// Перенос на выбранный день: false, если день вне раскладки или там уже стоит часть той же задачи.
export function moveTo(L, uid, date) {
  const b = L.blocks.find((x) => x.uid === uid);
  if (!b || !isDate(date) || date < L.start || date > L.end || busyDay(L, b, date)) return false;
  b.day = date;
  return true;
}

export function setDur(L, uid, value) {
  const b = L.blocks.find((x) => x.uid === uid);
  const v = value === null || value === '' ? null : Number(value);
  if (!b || !durOk(v)) return false;
  b.dur = v;
  return true;
}

export function setOn(L, uid, on) {
  const b = L.blocks.find((x) => x.uid === uid);
  if (b) b.on = Boolean(on);
}

// Дни для выбора: все дни раскладки с днём недели (выходные помечаются подписью в интерфейсе).
export const dayOptions = (L) => {
  const out = [];
  for (let d = L.start; d <= L.end; d = addDays(d, 1)) out.push({ date: d, weekday: weekdayOf(d), weekend: !(L.days.get(d)?.limit_min) });
  return out;
};

export const chosen = (L) => L.blocks.filter((b) => b.on);

// Тело POST /plan/layout/apply: только отмеченные блоки.
export const payload = (L) => ({ blocks: chosen(L).slice(0, APPLY_MAX).map((b) => ({ kind: b.kind, id: b.id, day: b.day, duration_min: b.dur })) });
