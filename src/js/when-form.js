// Блок «Когда» без привязки к блоку календаря: день или «несколько дней», время, длительность, повтор. Общий для окна дела
// (calendar-peek.js: правки сохраняются сразу) и окна «Добавить дело» (calendar-add.js: поля читаются при нажатии «Добавить»).
// Правила полей те же, что в окне «Когда» (when.js); оформление — классы pk__* (calendar.css).
import { el } from './text.js';
import { DURATIONS, REPEATS, WEEKDAYS, blockFields, clockLabel, minutesLabel, weekdayOf } from './calendar-text.js';

export function labeled(label, control) {
  const wrap = el('label', 'field');
  wrap.append(el('span', 'field__label', label), control);
  return wrap;
}

export function selectBox(select) {
  const wrap = el('span', 'plan__sel');
  wrap.append(select);
  return wrap;
}

// block: { day, day_end, start_min, duration_min, repeat_kind, repeat_n, repeat_days, repeat_until }; day — значение поля «День»
// (у серии повтора это день повтора). onChange(имя) вызывается после любой правки поля, кроме включения «Несколько дней»:
// оно только открывает поле «По какой день»; имя — ключ поля из fields (data-wf у самого поля), у кнопок режима и дней недели его нет.
export function createWhenForm({ block: b, day: dayValue, onChange = () => {} }) {
  const root = el('div', 'pk__form');
  let many = Boolean(b.day_end);

  const mk = (type, value) => {
    const n = el('input', 'input');
    n.type = type;
    n.value = value ?? '';
    return n;
  };
  const day = mk('date', dayValue ?? b.day);
  const dayEnd = mk('date', b.day_end);
  const start = mk('time', b.start_min !== null && b.start_min !== undefined ? clockLabel(b.start_min) : '');
  start.step = '300';
  const duration = el('select', 'input');
  const durations = [...new Set([...DURATIONS, ...(b.duration_min ? [b.duration_min] : [])])].sort((x, y) => x - y);
  const none = new Option('Не указана', '');
  duration.append(none, ...durations.map((n) => new Option(minutesLabel(n), String(n))));
  duration.value = b.duration_min ? String(b.duration_min) : '';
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
  const grid = el('div', 'pk__grid');
  grid.append(dayField, dayEndField, startField, durationField);

  root.append(el('p', 'pk__sec', 'Когда'), seg, grid, kindField, everyField, week, untilField, hint, msg);

  function sync() {
    modes.forEach((m) => m.setAttribute('aria-pressed', String((m.dataset.mode === 'many') === many)));
    grid.dataset.mode = many ? 'many' : 'one';
    dayLabelEl.textContent = many ? 'С какого дня' : 'День';
    dayEndField.hidden = !many;
    duration.disabled = many;
    none.text = many ? 'Без длительности' : 'Не указана';
    if (many) duration.value = '';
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
    if (many) notes.push('Блок на несколько дней идёт без длительности и без повтора.');
    if (rep === 'monthly' && Number(day.value.slice(8)) > 28) notes.push(`В месяце, где нет ${Number(day.value.slice(8))}-го числа, повтор встанет на последний день.`);
    hint.textContent = notes.join(' ');
    hint.hidden = !notes.length;
  }

  // { fields } или { error, field } — как blockFields (calendar-text.js).
  function collect() {
    if (many && !dayEnd.value) return { error: '«По какой день»: выбери дату.', field: 'dayEnd' };
    return blockFields({
      day: day.value,
      dayEnd: many ? dayEnd.value : '',
      start: start.value,
      duration: many ? '' : duration.value,
      kind: many ? '' : kind.value,
      n: every.value,
      days: wd.reduce((sum, w, i) => sum + (w.getAttribute('aria-pressed') === 'true' ? 1 << i : 0), 0),
      until: until.value,
    });
  }

  modes.forEach((m) => m.addEventListener('click', () => {
    const next = m.dataset.mode === 'many';
    if (next === many) return;
    many = next;
    if (!many) dayEnd.value = '';
    sync();
    if (many) {
      show('');
      dayEnd.focus();
    } else onChange();
  }));
  Object.entries({ day, dayEnd, start, duration, kind, every, until }).forEach(([key, n]) => {
    n.dataset.wf = key;
    n.addEventListener('change', () => {
      sync();
      onChange(key);
    });
  });
  sync();
  return { root, collect, show, sync, fields: { day, dayEnd, start, duration, kind, every, until } };
}
