// Раскладка страницы «Календарь» (шаг 10.5, макет calendar.*): даты недели и месяца, сетка по часам, колонки
// пересекающихся дел, загрузка дня, подписи «Не распределено». Чистые функции без DOM (тесты — tests/calendar-view.test.mjs).
import { addDays, weekdayOf, minutesLabel, dateText } from './calendar-text.js';

export const HOUR = 54;
export const HALF = HOUR / 2;
export const HOUR_H = 220;
export const HALF_H = 96;
export const NIGHT_H = 52;
export const NIGHT = 7;
export const DEFAULT_DUR = 45;

export const mondayOf = (date) => addDays(date, -weekdayOf(date));

export function monthStart(date) {
  return `${date.slice(0, 8)}01`;
}

export function monthEnd(date) {
  const [y, m] = date.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${date.slice(0, 8)}${String(last).padStart(2, '0')}`;
}

// Сетка месяца: с понедельника недели первого числа по воскресенье недели последнего (не больше 42 дней).
export function monthGrid(date) {
  return { from: mondayOf(monthStart(date)), to: addDays(mondayOf(monthEnd(date)), 6) };
}

export function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

export function dateRange(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export const threeDates = (day) => dateRange(day, addDays(day, 2));

// Минуты загрузки дня, как Calendar::load_minutes на сервере: блоки со временем начала — объединение интервалов (конец не
// позже 24:00, касание не пересечение), без времени начала — складываются, без длительности не входят.
export function loadMinutes(slots) {
  let total = 0;
  const spans = [];
  for (const [start, dur] of slots) {
    const d = Number(dur) || 0;
    if (d <= 0) continue;
    if (start === null || start === undefined) {
      total += d;
      continue;
    }
    const s = Number(start);
    const e = Math.min(1440, s + d);
    if (e > s) spans.push([s, e]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  let from = null;
  let to = null;
  for (const [s, e] of spans) {
    if (to === null || s > to) {
      if (to !== null) total += to - from;
      from = s;
      to = e;
    } else to = Math.max(to, e);
  }
  return total + (to === null ? 0 : to - from);
}

// Загрузка дня (ТЗ, 11.3 и 11.10): перегруз — запланировано больше, чем лимит минус резерв; в выходной (лимит 0) шкалы нет.
export function dayState(day) {
  const limit = day.limit_min || 0;
  const cap = Math.max(limit - (day.reserve_min || 0), 0);
  const used = day.load_min || 0;
  return {
    date: day.date,
    limit,
    cap,
    used,
    over: limit ? Math.max(used - cap, 0) : 0,
    free: limit ? Math.max(cap - used, 0) : 0,
  };
}

// «2 / 6 ч», «1:30 / 6 ч»: часы без «ч» у первого числа, как в макете.
export function hoursShort(minutes) {
  const n = Math.max(0, Math.round(minutes));
  return n % 60 ? `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}` : String(n / 60);
}

// Высоты часов: занятые — полный час, пустые — половина, ночные пустые (до 7:00) — четверть.
export function hourScale(busy) {
  const top = [0];
  for (let k = 0; k < 24; k += 1) top.push(top[k] + (busy[k] ? HOUR : k < NIGHT ? HALF / 2 : HALF));
  return top;
}

// Ширины часов для горизонтального таймлайна дня.
export function hourScaleH(busy) {
  const left = [0];
  for (let k = 0; k < 24; k += 1) left.push(left[k] + (busy[k] ? HOUR_H : k < NIGHT ? NIGHT_H : HALF_H));
  return left;
}

// Подписи часов, которые не налезают друг на друга (не ближе minGap px).
export function hourLabels(top, minGap = 24) {
  let last = -99;
  return Array.from({ length: 24 }, (_, k) => {
    if (top[k] - last < minGap) return false;
    last = top[k];
    return true;
  });
}

export function busyHours(slots) {
  const busy = Array(24).fill(false);
  slots.forEach(([start, dur]) => {
    const end = Math.min(1440, start + (dur || DEFAULT_DUR));
    for (let k = Math.floor(start / 60); k < Math.ceil(end / 60); k += 1) busy[k] = true;
  });
  return busy;
}

export function timeY(top, minute) {
  const m = Math.max(0, Math.min(1440, minute));
  const k = Math.min(23, Math.floor(m / 60));
  return top[k] + ((m - k * 60) / 60) * (top[k + 1] - top[k]);
}

export function yToMin(top, y) {
  const v = Math.max(0, Math.min(top[24], y));
  let k = 0;
  while (k < 23 && top[k + 1] <= v) k += 1;
  return k * 60 + ((v - top[k]) / (top[k + 1] - top[k])) * 60;
}

export const snap15 = (m) => Math.round(m / 15) * 15;

// Время начала и длительность при клике по пустой области колонки дня: округление вниз к 15 мин в пределах 00:00..23:45.
export const clickMinute = (top, y) => Math.max(0, Math.min(1425, Math.floor((yToMin(top, y) + 1e-6) / 15) * 15));

export const clickDuration = (startMin) => Math.min(60, Math.max(15, 1440 - startMin));

// Колонки пересекающихся дел со временем: items по времени начала, у каждого start и end в минутах.
// Возвращает те же объекты с column и columns (сколько колонок в его скоплении).
export function placeTimed(items) {
  const out = [];
  let cluster = [];
  let clusterEnd = -1;
  const finish = () => {
    const ends = [];
    cluster.forEach((it) => {
      let col = ends.findIndex((e) => e <= it.start);
      if (col < 0) col = ends.length;
      ends[col] = it.end;
      it.column = col;
    });
    cluster.forEach((it) => out.push({ ...it, columns: ends.length }));
    cluster = [];
  };
  items.forEach((it) => {
    if (it.start >= clusterEnd) {
      finish();
      clusterEnd = -1;
    }
    clusterEnd = Math.max(clusterEnd, it.end);
    cluster.push(it);
  });
  finish();
  return out;
}

// Перерывы между делами со временем: от 30 минут, если на экране хватает места (18 px).
export function breaks(items, top) {
  const out = [];
  let lastEnd = null;
  let bottom = 0;
  items.forEach((it) => {
    const y = timeY(top, it.start);
    if (lastEnd !== null && it.start - lastEnd >= 30 && y - bottom >= 18) {
      const from = Math.max(timeY(top, lastEnd), bottom);
      out.push({ top: from, height: y - from, minutes: it.start - lastEnd });
    }
    lastEnd = it.hasDur ? Math.max(lastEnd ?? 0, it.end) : null;
    bottom = Math.max(bottom, timeY(top, it.end));
  });
  return out;
}

// Подпись строки «Не распределено»: остаток оценки, оценка, срок.
export function poolMeta(row, today) {
  const parts = [];
  if (row.left_min) parts.push(`осталось ${minutesLabel(row.left_min)} из ${minutesLabel(row.estimate_min)}`);
  else if (row.estimate_min) parts.push(minutesLabel(row.estimate_min));
  else parts.push('без оценки');
  if (row.due_on) parts.push(`срок ${dateText(row.due_on, today)}`);
  return parts.join(' · ');
}

export const dueSoon = (due, today) => Boolean(due) && daysBetween(today, due) <= 2;

// Длительность нового блока из «Не распределено»: остаток оценки, иначе оценка (не больше суток), иначе без длительности.
export function poolDuration(row) {
  const n = row.left_min || (row.estimate_min ? row.estimate_min - (row.planned_min || 0) : 0);
  return n >= 5 ? Math.min(n, 1440) : null;
}

// Категория блока или срока: у задачи — категория проекта, у дела — своя.
export const categoryOf = (target) => target?.category_id ?? null;

export const matchesCategory = (target, filter) => filter === 'all' || String(categoryOf(target)) === String(filter);

export const isImportant = (target) => target?.flag === 'urgent' || target?.flag === 'important';

// Состояние дела в дне: сделано, не сделано (день прошёл), метка.
export function stateOf(block, today) {
  if (block.done) return 'done';
  if ((block.day_end ?? block.date) < today) return 'missed';
  const flag = block.target?.flag;
  return flag && flag !== 'none' ? flag : '';
}

// Сдвиг блока при переносе: многодневный едет целиком (вместе с ключами day_times), у повтора правится один день или серия.
export function shiftBlock(block, toDate) {
  const delta = daysBetween(block.date, toDate);
  let day_times = null;
  if (block.day_times && typeof block.day_times === 'object') {
    day_times = {};
    Object.entries(block.day_times).forEach(([d, slot]) => {
      day_times[addDays(d, delta)] = { ...slot };
    });
  }
  return {
    day: addDays(block.day, delta),
    day_end: block.day_end ? addDays(block.day_end, delta) : null,
    day_times,
    delta,
  };
}

// Обновление времени одного дня многодневного блока (перенос на шкалу, снятие со шкалы или растягивание):
// если раньше время было общим на все дни, остальные дни сохраняют его, а у targetDate ставится новое.
export function expandDayTimes(block, targetDate, { start_min, duration_min }) {
  const map = {};
  if (block.day_times && typeof block.day_times === 'object') {
    Object.entries(block.day_times).forEach(([d, slot]) => {
      if (slot && slot.start_min !== null && slot.start_min !== undefined) {
        map[d] = { start_min: slot.start_min, duration_min: slot.duration_min ?? null };
      }
    });
  } else if (block.start_min !== null && block.start_min !== undefined) {
    dateRange(block.day, block.day_end).forEach((d) => {
      map[d] = { start_min: block.start_min, duration_min: block.duration_min ?? null };
    });
  }
  if (start_min === null || start_min === undefined) {
    delete map[targetDate];
  } else {
    map[targetDate] = { start_min, duration_min: duration_min ?? null };
  }
  return {
    start_min: null,
    duration_min: null,
    day_times: Object.keys(map).length ? map : null,
  };
}

export function endClock(start, dur) {
  const sum = start + dur;
  if (sum === 1440) return '24:00';
  const x = sum % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
}
