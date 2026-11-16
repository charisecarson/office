import { api } from './api.js';
import { customDialog, button } from './dialog.js';
import { el } from './text.js';
import { DURATIONS, clockLabel, clockMinutes, isDate, minutesLabel } from './calendar-text.js';

function field(label, input) {
  const wrap = el('label', 'field');
  wrap.append(el('span', 'field__label', label), input);
  return wrap;
}

// Окно «Когда»: день, время начала, длительность. Новый блок или правка существующего (тогда есть «Убрать из календаря»).
// «По какой день» и повтор — шаг 9.2.1. Возвращает { action: 'created' | 'saved' | 'removed', block } или null.
export function whenDialog({ title, target, block = null, today, suggest = null }) {
  return new Promise((resolve) => {
    const { dialog, form, body, foot } = customDialog('Когда');
    form.noValidate = true;
    if (title) body.append(el('p', 'dialog__text', title));

    const day = el('input', 'input');
    day.type = 'date';
    day.name = 'day';
    day.required = true;
    day.value = block?.day ?? today;

    const start = el('input', 'input');
    start.type = 'time';
    start.name = 'start';
    start.step = '300';
    start.value = block && block.start_min !== null ? clockLabel(block.start_min) : '';

    const duration = el('select', 'input');
    duration.name = 'duration';
    const current = block ? block.duration_min : suggest;
    const values = [...new Set([...DURATIONS, ...(current ? [current] : [])])].sort((a, b) => a - b);
    duration.append(new Option('Без длительности', ''));
    values.forEach((n) => duration.append(new Option(!block && n === suggest && !DURATIONS.includes(n) ? `${minutesLabel(n)} — остаток оценки` : minutesLabel(n), String(n))));
    duration.value = current ? String(current) : '';

    const msg = el('p', 'form-msg');
    msg.setAttribute('role', 'alert');
    msg.hidden = true;
    const show = (text) => {
      msg.textContent = text;
      msg.hidden = !text;
    };

    body.append(field('День', day), field('Время начала', start), field('Длительность', duration), msg);

    const cancel = button('Отменить');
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

    cancel.addEventListener('click', () => dialog.close());
    remove?.addEventListener('click', () => run(async () => {
      await api(`/blocks/${block.id}`, { method: 'DELETE' });
      return { action: 'removed', block };
    }));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!isDate(day.value)) {
        show('Выбери день.');
        day.focus();
        return;
      }
      if (start.value && clockMinutes(start.value) === null) {
        show('Время начала: часы и минуты, например 10:00.');
        start.focus();
        return;
      }
      const fields = {
        day: day.value,
        start_min: start.value ? clockMinutes(start.value) : null,
        duration_min: duration.value ? Number(duration.value) : null,
      };
      run(async () => (block
        ? { action: 'saved', block: await api(`/blocks/${block.id}`, { method: 'PATCH', body: fields }) }
        : { action: 'created', block: await api('/blocks', { method: 'POST', body: { ...target, ...fields } }) }));
    });
    dialog.addEventListener('close', () => resolve(result));
    dialog.showModal();
    day.focus();
  });
}
