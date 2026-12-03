// Подписи календаря: дата, время, длительность, блок. Чистые функции без DOM (тесты — tests/calendar.test.mjs).
// Те же записи даты и длительности на сервере — office_day_label() и office_minutes_label() в inc/view.php.

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
export const WEEKDAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
const WEEKDAYS_FULL = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];
export const weekdayName = (i) => WEEKDAYS_FULL[i];

// Виды повтора в окне «Когда»; пустое значение — без повтора.
export const REPEATS = [
  ['', 'Не повторять'],
  ['daily', 'Каждый день'],
  ['weekdays', 'По дням недели'],
  ['days', 'Раз в N дней'],
  ['weeks', 'Раз в N недель'],
  ['monthly', 'Каждый месяц'],
  ['yearly', 'Каждый год'],
];
export const SPAN_MAX = 366;

export const ESTIMATE_MIN = 5;
export const ESTIMATE_MAX = 60000;
export const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240, 300, 360, 480];

export function isDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function addDays(date, n) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}

// День недели: 0 — понедельник, 6 — воскресенье
export function weekdayOf(date) {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
}

// «18 ноября», в другом году — «3 марта 2027». today — сегодняшняя дата сайта (её отдаёт сервер).
export function dateText(date, today) {
  if (!isDate(date)) return '';
  const [y, m, d] = date.split('-').map(Number);
  const text = `${d} ${MONTHS[m - 1]}`;
  return String(today).slice(0, 4) === String(y) ? text : `${text} ${y}`;
}

// То же, но ближайшие дни словами: «сегодня», «завтра».
export function dayLabel(date, today) {
  if (date === today) return 'сегодня';
  if (isDate(today) && date === addDays(today, 1)) return 'завтра';
  return dateText(date, today);
}

// «45 мин», «2 ч», «1 ч 30 мин»
export function minutesLabel(minutes) {
  const n = Number(minutes) || 0;
  if (n <= 0) return '';
  const h = Math.floor(n / 60);
  const m = n % 60;
  return [h ? `${h} ч` : '', m ? `${m} мин` : ''].filter(Boolean).join(' ');
}

// 600 → «10:00»
export function clockLabel(minutes) {
  const n = Number(minutes);
  return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
}

// «10:00» → 600; пусто или не время → null
export function clockMinutes(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value ?? '').trim());
  if (!m) return null;
  const n = Number(m[1]) * 60 + Number(m[2]);
  return Number(m[1]) < 24 && Number(m[2]) < 60 ? n : null;
}

// Часы, как их набирают: «2», «1,5», «0.25» → минуты. Вне границ оценки или не число → null.
export function hoursToMinutes(value) {
  const text = String(value ?? '').trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const minutes = Math.round(Number(text) * 60);
  return minutes >= ESTIMATE_MIN && minutes <= ESTIMATE_MAX ? minutes : null;
}

// Минуты → часы для поля ввода: 90 → «1,5», 120 → «2»
export function minutesToHours(minutes) {
  const n = Number(minutes) || 0;
  return n ? String(Math.round((n / 60) * 100) / 100).replace('.', ',') : '';
}

export function repeatLabel(block, today) {
  const until = block.repeat_until ? ` до ${dateText(block.repeat_until, today)}` : '';
  const n = Number(block.repeat_n) || 1;
  switch (block.repeat_kind) {
    case 'daily': return `каждый день${until}`;
    case 'weekdays': return `по ${WEEKDAYS.filter((_, i) => Number(block.repeat_days) & (1 << i)).join(', ')}${until}`;
    case 'days': return `раз в ${n} дн.${until}`;
    case 'weeks': return `${n === 1 ? 'каждую неделю' : `раз в ${n} нед.`}${until}`;
    case 'monthly': return `каждый месяц${until}`;
    case 'yearly': return `каждый год${until}`;
    default: return '';
  }
}

export const DAY_TIMES_UI_MAX = 62;

// «10:00» → 600, «24:00» → 1440 (для времени окончания); пусто или не время → null
export function clockEndMinutes(value) {
  const s = String(value ?? '').trim();
  if (s === '24:00') return 1440;
  return clockMinutes(s);
}

// Блок в строке «В календаре»: «18 ноября, 10:00 · 2 ч», «18–20 ноября», «18–20 ноября, по дням», «с 18 ноября, каждый день»
export function blockLabel(block, today) {
  let text = dayLabel(block.day, today);
  if (block.repeat_kind) text = `с ${dateText(block.day, today)}, ${repeatLabel(block, today)}`;
  else if (block.day_end) text = `${dateText(block.day, today)} – ${dateText(block.day_end, today)}`;
  if (block.day_end && block.day_times && Object.keys(block.day_times).length) {
    text += ', по дням';
    return text;
  }
  if (block.start_min !== null && block.start_min !== undefined) text += `, ${clockLabel(block.start_min)}`;
  if (block.duration_min) text += ` · ${minutesLabel(block.duration_min)}`;
  return text;
}

// Остаток оценки для нового блока: не меньше 5 минут и не больше суток; нет оценки или всё распределено → null.
export function leftMinutes(estimate, planned) {
  const left = (Number(estimate) || 0) - (Number(planned) || 0);
  return left >= 5 ? Math.min(left, 1440) : null;
}

// Поля окна «Когда» → поля блока для REST либо отказ: { error, field } — что сказать и какое поле показать.
// У блока на несколько дней нет повтора; время может быть не задано, общим на все дни (start + duration) или своим по дням (dayTimes).
export function blockFields({ day, dayEnd = '', start = '', duration = '', dayTimes = null, kind = '', n = '', days = 0, until = '' }) {
  const bad = (error, field) => ({ error, field });
  if (!isDate(day)) return bad('Выбери день.', 'day');
  if (dayEnd) {
    if (!isDate(dayEnd) || dayEnd <= day) return bad('«По какой день»: дата позже дня начала.', 'dayEnd');
    if (dayEnd > addDays(day, SPAN_MAX)) return bad(`«По какой день»: не дальше ${SPAN_MAX} дней от дня начала.`, 'dayEnd');
  }
  const fields = {
    day,
    day_end: dayEnd || null,
    start_min: null,
    duration_min: null,
    day_times: null,
    repeat_kind: null,
    repeat_n: null,
    repeat_days: null,
    repeat_until: null,
  };
  if (dayEnd && dayTimes && typeof dayTimes === 'object') {
    const out = {};
    for (const [d, slot] of Object.entries(dayTimes)) {
      if (!isDate(d) || d < day || d > dayEnd) continue;
      if (!slot) continue;
      const st = String(slot.start ?? '').trim();
      const en = String(slot.end ?? '').trim();
      if (!st && !en) continue;
      if (!st) return bad(`Укажи время начала (${d}).`, `dt:${d}:start`);
      const s = clockMinutes(st);
      if (s === null) return bad('Время начала: часы и минуты, например 10:00.', `dt:${d}:start`);
      let dur = null;
      if (en) {
        const e = clockEndMinutes(en);
        if (e === null) return bad('Время окончания: часы и минуты, например 12:00.', `dt:${d}:end`);
        if (e <= s) return bad('Время окончания должно быть позже начала.', `dt:${d}:end`);
        if (e - s < 5) return bad('Длительность не меньше 5 минут.', `dt:${d}:end`);
        dur = e - s;
      }
      out[d] = { start_min: s, duration_min: dur };
    }
    fields.day_times = Object.keys(out).length ? out : null;
    return { fields };
  }
  if (start && clockMinutes(start) === null) return bad('Время начала: часы и минуты, например 10:00.', 'start');
  fields.start_min = start ? clockMinutes(start) : null;
  if (dayEnd) {
    if (fields.start_min !== null && duration) {
      const dur = Number(duration);
      if (fields.start_min + dur > 1440) return bad('Конец дела не позже 24:00.', 'duration');
      fields.duration_min = dur;
    }
    return { fields };
  }
  fields.duration_min = duration ? Number(duration) : null;
  if (!kind) return { fields };
  fields.repeat_kind = kind;
  if (kind === 'days' || kind === 'weeks') {
    if (!/^\d{1,3}$/.test(String(n).trim()) || Number(n) < 1 || Number(n) > 365) {
      return bad(`${kind === 'days' ? 'Число дней' : 'Число недель'}: целое от 1 до 365.`, 'n');
    }
    fields.repeat_n = Number(n);
  }
  if (kind === 'weekdays') {
    if (!(Number(days) >= 1 && Number(days) <= 127)) return bad('Отметь хотя бы один день недели.', 'days');
    fields.repeat_days = Number(days);
  }
  if (until) {
    if (!isDate(until) || until < day) return bad('«Повторять до»: дата не раньше дня начала.', 'until');
    fields.repeat_until = until;
  }
  return { fields };
}

// Что изменилось у серии повтора: rule — само правило (тогда правится вся серия), when — день, время или длительность
// (тогда окно спрашивает «Только этот день» или «Вся серия»). date — день повтора, открытый в окне.
export function seriesChange(block, date, fields) {
  const same = (a, b) => (a ?? null) === (b ?? null);
  return {
    rule: fields.day_end !== null || !['repeat_kind', 'repeat_n', 'repeat_days', 'repeat_until'].every((k) => same(fields[k], block[k])),
    when: fields.day !== date || !same(fields.start_min, block.start_min) || !same(fields.duration_min, block.duration_min),
  };
}
