import { api, BLOCKS_EVENT } from './api.js';
import { toast } from './toast.js';
import { el, icon } from './text.js';
import { inputDialog } from './dialog.js';
import { whenDialog } from './when.js';
import { blockLabel, dateText, dayLabel, hoursToMinutes, isDate, leftMinutes, minutesLabel, minutesToHours } from './calendar-text.js';

// Экран задачи: пилюли «Срок» и «Оценка», блок «В календаре» с кнопкой «Запланировать» (шаги 9.2, 9.2.1, 10.4).
export function initTaskPlan(main, id, title, onEstimate = () => {}) {
  const line = document.querySelector('[data-cal-line]');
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
      date: block?.next ?? null,
      today: plan.today,
      suggest: leftMinutes(plan.estimate_min, plan.planned_min),
    });
    if (!result) return;
    toast({
      created: `Запланировано: ${blockLabel(result.block, plan.today)}.`,
      saved: `Сохранено: ${blockLabel(result.block, plan.today)}.`,
      removed: 'Убрано из календаря.',
      skipped: `Убрано из календаря: ${dateText(result.date, plan.today)}.`,
    }[result.action]);
    await reload();
    document.dispatchEvent(new CustomEvent(BLOCKS_EVENT, { detail: { source: 'task' } }));
  };

  // Блок «В календаре» правой колонки (макет `task.*`): строки блоков с днём, временем и длительностью, сводка, «Запланировать».
  const render = () => {
    // Серия повтора видна, пока у неё есть повторы впереди; обычный блок — пока не отмечен.
    const todo = plan.blocks.filter((b) => (b.repeat_kind ? b.open : !b.done));
    const done = plan.blocks.filter((b) => !b.repeat_kind && b.done).length;
    const items = todo.map((b) => {
      const text = blockLabel(b, plan.today);
      const missed = !b.repeat_kind && !b.open;
      const item = el('button', `cal__b${missed ? ' is-missed' : ''}`);
      item.type = 'button';
      item.dataset.calBlock = String(b.id);
      item.setAttribute('aria-label', `${b.repeat_kind ? 'Повтор' : 'Блок'}: ${text}${missed ? ', не сделано' : ''}. Изменить`);
      item.append(icon(b.repeat_kind ? 'repeat' : 'calendar', 'icon--sm'), el('span', '', missed ? `${text} · не сделано` : text));
      item.addEventListener('click', () => open(b));
      return item;
    });
    if (!items.length) items.push(el('p', 'cal__e', done ? 'Всё запланированное сделано.' : 'Не запланирована.'));
    list.replaceChildren(...items);
    const parts = [];
    if (done) parts.push(`Сделано блоков: ${done}`);
    if (plan.estimate_min) parts.push(`распределено ${minutesLabel(plan.planned_min) || '0 ч'} из ${minutesLabel(plan.estimate_min)}`);
    sum.textContent = parts.join(' · ');
    sum.hidden = !parts.length;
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
  document.addEventListener(BLOCKS_EVENT, (e) => {
    if (e.detail?.source !== 'task') reload();
  });
  render();

  initDue(main, id, () => plan.today, status);
  initEstimate(main, id, (minutes) => {
    plan.estimate_min = minutes || null;
    render();
    onEstimate(minutes);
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
      summary.querySelector('[data-chip-label]').textContent = due ? dayLabel(due, today()) : 'Не задан';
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
      summary.querySelector('[data-chip-label]').textContent = value ? minutesLabel(value) : 'Нет';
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
