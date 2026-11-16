// Подписи календаря: дата, время, длительность, блок. Чистые функции без DOM (тесты — tests/calendar.test.mjs).
// Те же записи даты и длительности на сервере — office_day_label() и office_minutes_label() в inc/view.php.

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WEEKDAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];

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

// Блок в строке «В календаре»: «18 ноября, 10:00 · 2 ч», «18–20 ноября», «с 18 ноября, каждый день»
export function blockLabel(block, today) {
  let text = dayLabel(block.day, today);
  if (block.repeat_kind) text = `с ${dateText(block.day, today)}, ${repeatLabel(block, today)}`;
  else if (block.day_end) text = `${dateText(block.day, today)} – ${dateText(block.day_end, today)}`;
  if (block.start_min !== null && block.start_min !== undefined) text += `, ${clockLabel(block.start_min)}`;
  if (block.duration_min) text += ` · ${minutesLabel(block.duration_min)}`;
  return text;
}

// Остаток оценки для нового блока: не меньше 5 минут и не больше суток; нет оценки или всё распределено → null.
export function leftMinutes(estimate, planned) {
  const left = (Number(estimate) || 0) - (Number(planned) || 0);
  return left >= 5 ? Math.min(left, 1440) : null;
}
