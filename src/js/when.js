import { api } from './api.js';
import { choose, customDialog, button } from './dialog.js';
import { el } from './text.js';
import { DURATIONS, REPEATS, WEEKDAYS, blockFields, blockLabel, clockLabel, dateText, minutesLabel, seriesChange, weekdayName, weekdayOf } from './calendar-text.js';

function field(label, input) {
  const wrap = el('label', 'field');
  wrap.append(el('span', 'field__label', label), input);
  return wrap;
}

function input(type, name, value = '') {
  const node = el('input', 'input');
  node.type = type;
  node.name = name;
  node.value = value ?? '';
  return node;
}

// Окно «Когда»: день, «по какой день», время начала, длительность, повтор, «повторять до». Новый блок или правка
// существующего (тогда есть «Убрать из календаря»). У серии повтора date — день повтора, с которым открыто окно:
// правка дня, времени и длительности и удаление спрашивают «Только этот день» или «Вся серия».
// Возвращает { action: 'created' | 'saved' | 'removed' | 'skipped', block, date } или null.
// plan: { project } — оформление «Запланировать» (экран «Все проекты»): название проекта и задачи в шапке, переключатель
// «Один день / Несколько дней», поля в ряд. Только для нового блока; логика полей и маршруты те же.
export function whenDialog({ title, target, block = null, date = null, today, suggest = null, plan = null }) {
  return new Promise((resolve) => {
    const planned = Boolean(plan) && !block;
    const { dialog, form, body, foot } = customDialog(planned ? 'Запланировать' : 'Когда');
    form.noValidate = true;
    if (planned) {
      dialog.classList.add('dialog--plan');
      body.firstElementChild.remove();
      body.append(el('p', 'plan__pj', plan.project ?? ''), el('h2', 'plan__tt', title ?? ''), el('hr', 'plan__hr'), el('p', 'plan__sec', 'Когда'));
    } else if (title) body.append(el('p', 'dialog__text', title));
    const series = Boolean(block?.repeat_kind);
    if (series) body.append(el('p', 'field__hint', `Повтор: ${blockLabel(block, today)}.${date ? ' В поле «День» — ближайший повтор.' : ''}`));

    const day = input('date', 'day', (series && date) || block?.day || today);
    day.required = true;
    const dayEnd = input('date', 'day_end', block?.day_end);

    const start = input('time', 'start', block && block.start_min !== null ? clockLabel(block.start_min) : '');
    start.step = '300';

    const duration = el('select', 'input');
    duration.name = 'duration';
    const current = block ? block.duration_min : suggest;
    const values = [...new Set([...DURATIONS, ...(current ? [current] : [])])].sort((a, b) => a - b);
    duration.append(new Option(planned ? 'Не указана' : 'Без длительности', ''));
    values.forEach((n) => duration.append(new Option(!block && n === suggest && !DURATIONS.includes(n) ? `${minutesLabel(n)} — остаток оценки` : minutesLabel(n), String(n))));
    duration.value = current ? String(current) : '';

    const kind = el('select', 'input');
    kind.name = 'repeat_kind';
    REPEATS.forEach(([value, label]) => kind.append(new Option(label, value)));
    kind.value = block?.repeat_kind ?? '';

    const every = input('number', 'repeat_n', block?.repeat_n ?? 2);
    every.min = '1';
    every.max = '365';
    every.step = '1';
    every.inputMode = 'numeric';
    every.classList.add('input--num');
    const everyLabel = el('span', 'field__label');
    const everyField = el('label', 'field');
    everyField.append(everyLabel, every);

    const week = el('fieldset', 'field');
    const picks = el('div', 'picks');
    const mask = block?.repeat_days ?? 0;
    const boxes = WEEKDAYS.map((name, i) => {
      const label = el('label', 'chip chip--pick');
      const box = el('input', 'sr');
      box.type = 'checkbox';
      box.name = 'repeat_days';
      box.value = String(i);
      box.checked = Boolean(mask & (1 << i));
      box.setAttribute('aria-label', weekdayName(i));
      label.append(box, document.createTextNode(name));
      picks.append(label);
      return box;
    });
    week.append(el('legend', 'field__label', 'Дни недели'), picks);

    const until = input('date', 'repeat_until', block?.repeat_until);
    const untilField = field('Повторять до', until);

    const hint = el('p', 'field__hint');
    const msg = el('p', 'form-msg');
    msg.setAttribute('role', 'alert');
    msg.hidden = true;
    const show = (text) => {
      msg.textContent = text;
      msg.hidden = !text;
    };

    const pair = (...fields) => {
      const row = el('div', 'field-pair');
      row.append(...fields);
      return row;
    };
    // В оформлении «Запланировать» режим задаёт переключатель, а не заполненное «По какой день».
    let many = Boolean(block?.day_end);
    const select = (node) => {
      const wrap = el('span', 'plan__sel');
      wrap.append(node);
      return wrap;
    };
    const dayField = field('День', day);
    const dayEndField = field('По какой день', dayEnd);
    const startField = field(planned ? 'Начало' : 'Время начала', start);
    const durationField = field('Длительность', planned ? select(duration) : duration);
    const seg = el('div', 'plan__seg');
    const modes = [['one', 'Один день'], ['many', 'Несколько дней']].map(([mode, label]) => {
      const b = button(label, 'ghost');
      b.dataset.mode = mode;
      return b;
    });
    if (planned) {
      seg.setAttribute('role', 'group');
      seg.setAttribute('aria-label', 'Сколько дней');
      seg.append(...modes);
      const row = el('div', 'plan__row');
      row.append(dayField, dayEndField, startField, durationField);
      body.append(seg, row, field('Повтор', select(kind)), everyField, week, untilField, hint, msg);
      modes.forEach((b) => b.addEventListener('click', () => {
        many = b.dataset.mode === 'many';
        if (!many) dayEnd.value = '';
        sync();
        (many ? dayEnd : day).focus();
      }));
    } else {
      body.append(
        pair(dayField, dayEndField),
        pair(startField, durationField),
        field('Повтор', kind),
        everyField,
        week,
        untilField,
        hint,
        msg,
      );
    }

    // Блок на несколько дней не повторяется, но может иметь общее время; у повтора нет «по какой день».
    const sync = () => {
      if (!planned) many = Boolean(dayEnd.value);
      if (planned) {
        modes.forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.mode === 'many') === many)));
        dayEndField.hidden = !many;
        startField.hidden = false;
        durationField.hidden = false;
        dayField.closest('.plan__row').dataset.mode = many ? 'many' : 'one';
        kind.closest('.field').hidden = many;
      }
      const repeat = many ? '' : kind.value;
      duration.disabled = false;
      kind.disabled = many;
      dayEnd.disabled = planned ? !many : !many && Boolean(repeat);
      everyField.hidden = repeat !== 'days' && repeat !== 'weeks';
      everyLabel.textContent = repeat === 'weeks' ? 'Число недель' : 'Число дней';
      week.hidden = repeat !== 'weekdays';
      untilField.hidden = !repeat;
      if (!week.hidden && !boxes.some((b) => b.checked) && day.value) boxes[weekdayOf(day.value)].checked = true;
      const notes = [];
      if (many && !planned) notes.push('Блок на несколько дней не повторяется; если указать время, оно встанет на каждый день диапазона.');
      if (dayEnd.disabled && !planned) notes.push('У повтора «по какой день» не ставится: каждый повтор занимает один день.');
      if (repeat === 'monthly' && Number(day.value.slice(8)) > 28) notes.push(`В месяце, где нет ${Number(day.value.slice(8))}-го числа, повтор встанет на последний день.`);
      hint.textContent = notes.join(' ');
      hint.hidden = !notes.length;
    };
    [day, dayEnd, kind].forEach((node) => node.addEventListener('change', sync));
    form.addEventListener('input', () => show(''));
    sync();

    const cancel = button(planned ? 'Отмена' : 'Отменить');
    const submit = button(block ? 'Сохранить' : 'Запланировать', 'primary', 'submit');
    const remove = block ? button('Убрать из календаря') : null;
    if (remove) {
      remove.classList.add('dialog__aside');
      foot.append(remove);
    }
    foot.append(cancel, submit);

    let result = null;
    const busy = (on) => [submit, remove].forEach((b) => { if (b) b.disabled = on; });
    const run = async (work) => {
      busy(true);
      show('');
      try {
        result = await work();
        dialog.close();
      } catch (err) {
        show(err.message);
        busy(false);
      }
    };
    const patch = (fields) => api(`/blocks/${block.id}`, { method: 'PATCH', body: fields });
    const scope = (heading, text) => choose({
      title: heading,
      text,
      choices: [
        { label: 'Отменить', value: null },
        { label: 'Только этот день', value: 'one' },
        { label: 'Вся серия', value: 'series' },
      ],
    });

    cancel.addEventListener('click', () => dialog.close());
    remove?.addEventListener('click', async () => {
      const pick = series && date ? await scope('Убрать из календаря', `Убрать только ${dateText(date, today)} или всю серию повтора?`) : 'series';
      if (!pick) return;
      run(async () => {
        await api(`/blocks/${block.id}`, { method: 'DELETE', body: series ? { scope: pick, date: date ?? undefined } : undefined });
        return pick === 'one' ? { action: 'skipped', block, date } : { action: 'removed', block };
      });
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (planned && many && !dayEnd.value) {
        show('«По какой день»: выбери дату.');
        dayEnd.focus();
        return;
      }
      if (many && !start.value && duration.value) {
        show('Укажи время начала.');
        start.focus();
        return;
      }
      const read = blockFields({
        day: day.value,
        dayEnd: dayEnd.disabled ? '' : dayEnd.value,
        start: start.value,
        duration: duration.value,
        kind: kind.disabled ? '' : kind.value,
        n: every.value,
        days: boxes.reduce((sum, b, i) => sum + (b.checked ? 1 << i : 0), 0),
        until: until.value,
      });
      if (read.error) {
        show(read.error);
        ({ day, dayEnd, start, duration, n: every, days: boxes[0], until })[read.field]?.focus();
        return;
      }
      const { fields } = read;
      if (!block) {
        run(async () => ({ action: 'created', block: await api('/blocks', { method: 'POST', body: { ...target, ...fields } }) }));
        return;
      }
      if (!series) {
        run(async () => ({ action: 'saved', block: await patch(fields) }));
        return;
      }
      // Серия: день в окне — один из повторов, а не начало серии, поэтому в правку серии он уходит, только если его сменили.
      const changed = seriesChange(block, date ?? block.day, fields);
      if (!changed.rule && !changed.when) {
        dialog.close();
        return;
      }
      const moved = fields.day !== (date ?? block.day);
      const { day: newDay, ...rest } = fields;
      const whole = () => run(async () => ({ action: 'saved', block: await patch({ ...rest, ...(moved || !fields.repeat_kind ? { day: newDay } : {}), scope: 'series' }) }));
      if (changed.rule || !date) {
        whole();
        return;
      }
      const pick = await scope('Изменить повтор', [
        `«Только этот день» — изменится один повтор, ${dateText(date, today)}${moved ? `: он переедет на ${dateText(newDay, today)}` : ''}; остальные останутся как есть.`,
        `«Вся серия» — изменятся все повторы${moved ? `, серия начнётся с ${dateText(newDay, today)}` : ''}.`,
      ].join(' '));
      if (pick === 'series') whole();
      if (pick === 'one') {
        run(async () => ({
          action: 'saved',
          block: await patch({ day: newDay, start_min: fields.start_min, duration_min: fields.duration_min, scope: 'one', date }),
        }));
      }
    });
    dialog.addEventListener('close', () => resolve(result));
    dialog.showModal();
    day.focus();
  });
}
