// Блок «Когда» без привязки к блоку календаря: день или «несколько дней», время, длительность, повтор. Общий для окна дела
// (calendar-peek.js: правки сохраняются по кнопке «Сохранить») и окна «Добавить дело» (calendar-add.js: поля читаются при нажатии «Добавить»).
// Правила полей те же, что в окне «Когда» (when.js); оформление — классы pk__* (calendar.css).
import { el } from './text.js';
import { enhanceSelect } from './selectpop.js';
import {
  DAY_TIMES_UI_MAX, DURATIONS, REPEATS, WEEKDAYS,
  addDays, blockFields, clockLabel, clockMinutes, isDate, minutesLabel, weekdayOf,
} from './calendar-text.js';
import { weekdayDate } from './peek-state.js';

export function labeled(label, control) {
  const wrap = el('label', 'field');
  wrap.append(el('span', 'field__label', label), control);
  return wrap;
}

export function selectBox(select) {
  return enhanceSelect(select);
}

function initTimeMode(b) {
  if (!b.day_end) return 'none';
  if (b.day_times && Object.keys(b.day_times).length) return 'custom';
  if (b.start_min !== null && b.start_min !== undefined) return 'same';
  return 'none';
}

function slotToPair(slot) {
  if (!slot || slot.start_min === null || slot.start_min === undefined) return { start: '', end: '' };
  const s = Number(slot.start_min);
  const d = slot.duration_min ? Number(slot.duration_min) : null;
  const end = d ? (s + d >= 1440 ? '23:59' : clockLabel(s + d)) : '';
  return { start: clockLabel(s), end };
}

// block: { day, day_end, start_min, duration_min, day_times, repeat_kind, repeat_n, repeat_days, repeat_until }; day — значение поля «День»
// (у серии повтора это день повтора). onChange(имя) вызывается после любой правки поля, кроме включения «Несколько дней»:
// оно только открывает поле «По какой день»; имя — ключ поля из fields (data-wf у самого поля), у кнопок режима и дней недели его нет.
export function createWhenForm({ block: b, day: dayValue, onChange = () => {} }) {
  const root = el('div', 'pk__form');
  let many = Boolean(b.day_end);
  let timeMode = initTimeMode(b);

  const mk = (type, value) => {
    const n = el('input', 'input');
    n.type = type;
    n.value = value ?? '';
    return n;
  };
  const day = mk('date', dayValue ?? b.day);
  const dayEnd = mk('date', b.day_end);
  const initStart = timeMode === 'custom' ? '' : (b.start_min !== null && b.start_min !== undefined ? clockLabel(b.start_min) : '');
  const initDur = timeMode === 'custom' ? '' : (b.duration_min ? String(b.duration_min) : '');
  const start = mk('time', initStart);
  start.step = '300';
  const duration = el('select', 'input');
  const durations = [...new Set([...DURATIONS, ...(initDur ? [Number(initDur)] : [])])].sort((x, y) => x - y);
  const none = new Option('Не указана', '');
  duration.append(none, ...durations.map((n) => new Option(minutesLabel(n), String(n))));
  duration.value = initDur;
  const kind = el('select', 'input');
  REPEATS.forEach(([value, label]) => kind.append(new Option(label, value)));
  kind.value = b.repeat_kind ?? '';
  const every = mk('number', b.repeat_n ?? 2);
  every.min = '1';
  every.max = '365';
  every.step = '1';
  every.inputMode = 'numeric';
  const until = mk('date', b.repeat_until);

  const mask = b.repeat_days ?? 0;
  const week = el('div', 'pk__wd');
  week.setAttribute('role', 'group');
  week.setAttribute('aria-label', 'Дни недели');
  const wd = WEEKDAYS.map((name, i) => {
    const w = el('button', '', name[0].toUpperCase() + name.slice(1));
    w.type = 'button';
    w.setAttribute('aria-pressed', String(Boolean(mask & (1 << i))));
    w.addEventListener('click', () => {
      w.setAttribute('aria-pressed', String(w.getAttribute('aria-pressed') !== 'true'));
      sync();
      onChange();
    });
    return w;
  });
  week.append(...wd);

  // Черновик времени по дням: { [YYYY-MM-DD]: { start: 'HH:MM', end: 'HH:MM' } }
  const dayDraft = new Map();
  if (b.day_times && typeof b.day_times === 'object') {
    Object.entries(b.day_times).forEach(([d, slot]) => {
      dayDraft.set(d, slotToPair(slot));
    });
  }
  const dayInputs = new Map();
  let renderedRange = '';

  const dayLabelEl = el('span', 'field__label', 'День');
  const dayField = el('label', 'field');
  dayField.append(dayLabelEl, day);
  const dayEndField = labeled('По какой день', dayEnd);
  const startField = labeled('Начало', start);
  const durationField = labeled('Длительность', selectBox(duration));
  const kindField = labeled('Повтор', selectBox(kind));
  const everyLabel = el('span', 'field__label');
  const everyField = el('label', 'field');
  everyField.append(everyLabel, every);
  const untilField = labeled('Повторять до', until);
  const hint = el('p', 'pk__hint');
  const msg = el('p', 'pk__msg');
  msg.setAttribute('role', 'alert');
  msg.hidden = true;
  const show = (value) => {
    msg.textContent = value;
    msg.hidden = !value;
  };

  const seg = el('div', 'pk__seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'Сколько дней');
  const modes = [['one', 'Один день'], ['many', 'Несколько дней']].map(([mode, label]) => {
    const m = el('button', '', label);
    m.type = 'button';
    m.dataset.mode = mode;
    return m;
  });
  seg.append(...modes);

  const timeSeg = el('div', 'pk__seg pk__seg--tri pk__span-all');
  timeSeg.setAttribute('role', 'group');
  timeSeg.setAttribute('aria-label', 'Время по дням');
  const timeModes = [['none', 'Весь день'], ['same', 'Одно время'], ['custom', 'По дням']].map(([mode, label]) => {
    const m = el('button', '', label);
    m.type = 'button';
    m.dataset.tmode = mode;
    return m;
  });
  timeSeg.append(...timeModes);

  const daysBox = el('div', 'pk__days pk__span-all');
  daysBox.setAttribute('aria-label', 'Время для каждого дня');

  const grid = el('div', 'pk__grid');
  grid.append(dayField, dayEndField, timeSeg, startField, durationField, daysBox);

  root.append(el('p', 'pk__sec', 'Когда'), seg, grid, kindField, everyField, week, untilField, hint, msg);

  function rangeDates() {
    if (!isDate(day.value) || !isDate(dayEnd.value) || dayEnd.value <= day.value) return [];
    const list = [];
    for (let d = day.value; d <= dayEnd.value; d = addDays(d, 1)) {
      list.push(d);
      if (list.length > DAY_TIMES_UI_MAX) break;
    }
    return list;
  }

  function renderDayRows(force = false) {
    const dates = rangeDates();
    const key = `${dates[0] ?? ''}:${dates[dates.length - 1] ?? ''}:${dates.length}`;
    if (!force && key === renderedRange) return;
    renderedRange = key;
    dayInputs.clear();
    daysBox.replaceChildren();
    if (!dates.length) {
      daysBox.append(el('p', 'pk__hint', 'Сначала выбери даты «С какого дня» и «По какой день».'));
      return;
    }
    if (dates.length > DAY_TIMES_UI_MAX) {
      daysBox.append(el('p', 'pk__hint', `Своё время по дням можно настроить для диапазона до ${DAY_TIMES_UI_MAX} дней.`));
      return;
    }
    dates.forEach((d) => {
      const pair = dayDraft.get(d) ?? { start: '', end: '' };
      const st = mk('time', pair.start);
      st.step = '300';
      st.dataset.wf = `dt:${d}:start`;
      st.setAttribute('aria-label', `${weekdayDate(d)}, начало`);
      const en = mk('time', pair.end);
      en.step = '300';
      en.dataset.wf = `dt:${d}:end`;
      en.setAttribute('aria-label', `${weekdayDate(d)}, конец`);
      const onDayChange = (which) => {
        dayDraft.set(d, { start: st.value, end: en.value });
        onChange(`dt:${d}:${which}`);
      };
      st.addEventListener('change', () => onDayChange('start'));
      en.addEventListener('change', () => onDayChange('end'));
      dayInputs.set(d, { start: st, end: en });
      const row = el('div', 'pk__drow');
      row.dataset.day = d;
      row.append(
        el('span', 'pk__drow-d', weekdayDate(d)),
        st,
        el('span', 'pk__drow-s', '–'),
        en,
      );
      daysBox.append(row);
    });
  }

  function sync() {
    modes.forEach((m) => m.setAttribute('aria-pressed', String((m.dataset.mode === 'many') === many)));
    timeModes.forEach((m) => m.setAttribute('aria-pressed', String(m.dataset.tmode === timeMode)));
    grid.dataset.mode = many ? 'many' : 'one';
    dayLabelEl.textContent = many ? 'С какого дня' : 'День';
    dayEndField.hidden = !many;
    timeSeg.hidden = !many;
    const showTime = !many || timeMode === 'same';
    startField.hidden = !showTime;
    durationField.hidden = !showTime;
    duration.disabled = false;
    none.text = 'Не указана';
    daysBox.hidden = !many || timeMode !== 'custom';
    if (many && timeMode === 'custom') renderDayRows();
    kindField.hidden = many;
    const rep = many ? '' : kind.value;
    everyField.hidden = rep !== 'days' && rep !== 'weeks';
    everyLabel.textContent = rep === 'weeks' ? 'Число недель' : 'Число дней';
    week.hidden = rep !== 'weekdays';
    untilField.hidden = !rep;
    if (!week.hidden && !wd.some((w) => w.getAttribute('aria-pressed') === 'true') && day.value) {
      wd[weekdayOf(day.value)]?.setAttribute('aria-pressed', 'true');
    }
    const notes = [];
    if (many && timeMode === 'none') notes.push('Дело без времени стоит сверху в полосе на все дни.');
    if (many && timeMode === 'same') notes.push('Дело встанет в сетку времени каждого дня диапазона.');
    if (many && timeMode === 'custom') notes.push('Укажи время для нужных дней; пустой день останется сверху.');
    if (rep === 'monthly' && Number(day.value.slice(8)) > 28) notes.push(`В месяце, где нет ${Number(day.value.slice(8))}-го числа, повтор встанет на последний день.`);
    hint.textContent = notes.join(' ');
    hint.hidden = !notes.length;
  }

  // { fields } или { error, field } — как blockFields (calendar-text.js).
  function collect() {
    if (many && !dayEnd.value) return { error: '«По какой день»: выбери дату.', field: 'dayEnd' };
    if (many && timeMode === 'none') {
      return blockFields({ day: day.value, dayEnd: dayEnd.value });
    }
    if (many && timeMode === 'same') {
      if (!start.value && duration.value) return { error: 'Укажи время начала.', field: 'start' };
      return blockFields({
        day: day.value,
        dayEnd: dayEnd.value,
        start: start.value,
        duration: duration.value,
      });
    }
    if (many && timeMode === 'custom') {
      const dates = rangeDates();
      if (dates.length > DAY_TIMES_UI_MAX) {
        return { error: `Своё время по дням можно настроить для диапазона до ${DAY_TIMES_UI_MAX} дней.`, field: 'dayEnd' };
      }
      const dayTimes = {};
      dates.forEach((d) => {
        const pair = dayInputs.get(d) ? { start: dayInputs.get(d).start.value, end: dayInputs.get(d).end.value } : (dayDraft.get(d) ?? { start: '', end: '' });
        if (pair.start || pair.end) dayTimes[d] = pair;
      });
      return blockFields({ day: day.value, dayEnd: dayEnd.value, dayTimes });
    }
    return blockFields({
      day: day.value,
      dayEnd: '',
      start: start.value,
      duration: duration.value,
      kind: kind.value,
      n: every.value,
      days: wd.reduce((sum, w, i) => sum + (w.getAttribute('aria-pressed') === 'true' ? 1 << i : 0), 0),
      until: until.value,
    });
  }

  modes.forEach((m) => m.addEventListener('click', () => {
    const next = m.dataset.mode === 'many';
    if (next === many) return;
    many = next;
    if (!many) {
      dayEnd.value = '';
    } else if (start.value) {
      timeMode = 'same';
    } else {
      timeMode = 'none';
    }
    sync();
    if (many) {
      show('');
      dayEnd.focus();
    }
    onChange();
  }));

  timeModes.forEach((m) => m.addEventListener('click', () => {
    const next = m.dataset.tmode;
    if (next === timeMode) return;
    const prev = timeMode;
    timeMode = next;
    show('');
    if (next === 'custom' && prev === 'same' && start.value && clockMinutes(start.value) !== null) {
      const s = clockMinutes(start.value);
      const dur = duration.value ? Number(duration.value) : null;
      const end = dur ? (s + dur >= 1440 ? '23:59' : clockLabel(s + dur)) : '';
      rangeDates().forEach((d) => {
        dayDraft.set(d, { start: start.value, end });
      });
      renderedRange = '';
    }
    sync();
    if (next === 'same' && !start.value) {
      start.focus();
    } else if (next === 'custom') {
      const first = daysBox.querySelector('input[data-wf]');
      if (first) first.focus();
    }
    onChange(next === 'same' && start.value ? 'start' : undefined);
  }));

  Object.entries({ day, dayEnd, start, duration, kind, every, until }).forEach(([key, n]) => {
    n.dataset.wf = key;
    n.addEventListener('change', () => {
      sync();
      onChange(key);
    });
  });
  every.addEventListener('input', () => {
    sync();
    onChange('every');
  });
  sync();
  return { root, collect, show, sync, fields: { day, dayEnd, start, duration, kind, every, until } };
}
