import { api } from './api.js';
import { toast } from './toast.js';
import { el } from './text.js';
import { inputDialog } from './dialog.js';
import { whenDialog } from './when.js';
import { blockLabel, dayLabel, hoursToMinutes, isDate, leftMinutes, minutesLabel, minutesToHours } from './calendar-text.js';

// Экран задачи: пилюли «Срок» и «Оценка», строка «В календаре» с кнопкой «Запланировать» (шаг 9.2).
export function initTaskPlan(main, id, title) {
  const line = main.querySelector('[data-cal-line]');
  if (!line) return;
  let plan = {};
  try {
    plan = JSON.parse(line.dataset.plan || '{}');
  } catch {
    plan = {};
  }
  plan.blocks = plan.blocks ?? [];

  const list = line.querySelector('[data-cal-list]');
  const sum = line.querySelector('[data-cal-sum]');
  const status = () => main.querySelector('[data-chip-menu="status"] .st-dot')?.dataset.status;

  const open = async (block) => {
    const result = await whenDialog({
      title: title.textContent,
      target: { node_id: id },
      block,
      today: plan.today,
      suggest: leftMinutes(plan.estimate_min, plan.planned_min),
    });
    if (!result) return;
    toast({
      created: `Запланировано: ${blockLabel(result.block, plan.today)}.`,
      saved: `Сохранено: ${blockLabel(result.block, plan.today)}.`,
      removed: 'Убрано из календаря.',
    }[result.action]);
    await reload();
  };

  const render = () => {
    // Серия повтора видна, пока у неё есть повторы впереди; обычный блок — пока не отмечен.
    const todo = plan.blocks.filter((b) => (b.repeat_kind ? b.open : !b.done));
    const done = plan.blocks.filter((b) => !b.repeat_kind && b.done).length;
    const items = todo.map((b) => {
      const text = blockLabel(b, plan.today);
      // Повтор и многодневный блок правятся окном «Когда» с шага 9.2.1; пока они показаны текстом.
      if (b.repeat_kind || b.day_end) return el('span', 'cal-line__text', text);
      const missed = !b.open;
      const item = el('button', 'btn btn--raised btn--sm', missed ? `${text} · не сделано` : text);
      item.type = 'button';
      item.dataset.calBlock = String(b.id);
      item.setAttribute('aria-label', `Блок: ${text}${missed ? ', не сделано' : ''}. Изменить`);
      item.addEventListener('click', () => open(b));
      return item;
    });
    if (!items.length) items.push(el('span', 'cal-line__text', done ? 'всё сделано' : 'не запланирована'));
    if (done) items.push(el('span', 'cal-line__text', `сделано блоков: ${done}`));
    list.replaceChildren(...items);
    sum.textContent = plan.estimate_min ? `распределено ${minutesLabel(plan.planned_min) || '0 ч'} из ${minutesLabel(plan.estimate_min)}` : '';
    sum.hidden = !plan.estimate_min;
  };

  const reload = async () => {
    try {
      plan = await api(`/nodes/${id}/blocks`);
      render();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  line.querySelector('[data-cal-add]').addEventListener('click', () => open(null));
  render();

  initDue(main, id, () => plan.today, status);
  initEstimate(main, id, (minutes) => {
    plan.estimate_min = minutes || null;
    render();
  });
}

function initDue(main, id, today, status) {
  const menu = main.querySelector('[data-due-menu]');
  if (!menu) return;
  const form = menu.querySelector('form');
  const input = form.elements.due_on;
  const msg = form.querySelector('[data-form-msg]');
  const clear = form.querySelector('[data-due-clear]');
  const submit = form.querySelector('[type="submit"]');
  const summary = menu.querySelector('summary');
  const show = (text) => {
    msg.textContent = text;
    msg.hidden = !text;
  };

  const save = async (value) => {
    [submit, clear].forEach((b) => { b.disabled = true; });
    show('');
    try {
      const node = await api(`/nodes/${id}`, { method: 'PATCH', body: { due_on: value } });
      const due = node.due_on ?? '';
      input.value = due;
      clear.hidden = !due;
      summary.querySelector('[data-chip-label]').textContent = due ? `Срок: ${dayLabel(due, today())}` : 'Срок';
      summary.setAttribute('aria-label', `Срок: ${due ? dayLabel(due, today()) : 'не задан'}. Изменить`);
      summary.toggleAttribute('data-overdue', Boolean(due) && due < today() && status() !== 'done');
      menu.open = false;
      toast(due ? `Срок: ${dayLabel(due, today())}.` : 'Срок убран.');
    } catch (err) {
      show(err.message);
    } finally {
      [submit, clear].forEach((b) => { b.disabled = false; });
    }
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!isDate(input.value)) {
      show('Выбери дату.');
      input.focus();
      return;
    }
    save(input.value);
  });
  clear.addEventListener('click', () => save(null));
}

function initEstimate(main, id, onChange) {
  const menu = main.querySelector('[data-estimate-menu]');
  if (!menu) return;
  const summary = menu.querySelector('summary');

  const save = async (minutes) => {
    try {
      const node = await api(`/nodes/${id}`, { method: 'PATCH', body: { estimate_min: minutes || null } });
      const value = node.estimate_min ?? 0;
      menu.dataset.estimate = String(value);
      menu.querySelectorAll('[data-set-estimate]').forEach((b) => b.toggleAttribute('aria-current', Number(b.dataset.setEstimate) === value));
      summary.querySelector('[data-chip-label]').textContent = value ? `Оценка: ${minutesLabel(value)}` : 'Оценка';
      summary.setAttribute('aria-label', `Оценка: ${value ? minutesLabel(value) : 'не задана'}. Изменить`);
      onChange(value);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  menu.addEventListener('click', async (e) => {
    const item = e.target.closest('[data-set-estimate]');
    if (item) {
      menu.open = false;
      if (!item.hasAttribute('aria-current')) save(Number(item.dataset.setEstimate));
      return;
    }
    if (!e.target.closest('[data-estimate-own]')) return;
    menu.open = false;
    const text = await inputDialog({
      title: 'Оценка',
      label: 'Сколько часов нужно на задачу: например, 1,5 или 12',
      value: minutesToHours(Number(menu.dataset.estimate)),
      ok: 'Сохранить',
      maxLength: 8,
    });
    if (text === null) return;
    const minutes = hoursToMinutes(text);
    if (minutes === null) {
      toast('Оценка: число часов от 0,1 до 1000, например 1,5.', 'error');
      return;
    }
    save(minutes);
  });
}
