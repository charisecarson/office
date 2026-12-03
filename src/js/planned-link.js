import { api, config } from './api.js';
import { el, icon } from './text.js';
import { shortDate } from './peek-state.js';

// «В календаре» у строки задачи (экран «Все проекты» и вкладка «Задачи» проекта): вместо «Запланировать» стоит ссылка на
// календарь. Какие задачи в календаре, отдаёт один запрос на список (GET /calendar/planned); правило то же, что у блока
// «В календаре» на экране задачи. Рядом со строкой лежат обе вещи (кнопка и ссылка), состояние переключает атрибут hidden.
export async function loadPlanned() {
  try {
    return await api('/calendar/planned');
  } catch {
    return null;
  }
}

const dayText = (date, today) => `${shortDate(date)}${String(date).slice(0, 4) === String(today).slice(0, 4) ? '' : ` ${String(date).slice(0, 4)}`}`;

export function plannedText(info, today) {
  const more = info.blocks > 1 ? ` и ещё ${info.blocks - 1}` : '';
  return { when: info.next ? dayText(info.next, today) : '', more };
}

export function plannedLink(prefix) {
  const a = el('a', `${prefix} ${prefix}--on`);
  a.href = `${config.home}calendar/`;
  a.dataset.planLink = '';
  a.hidden = true;
  a.append(icon('calendar'), el('span', `${prefix}-t`, 'В календаре'), el('span', `${prefix}-d`));
  return a;
}

// Переставляет кнопку и ссылку во всех строках scope. selector кнопки — тот, на который вешает клик экран.
export function syncPlanned(scope, data, { button, title }) {
  scope.querySelectorAll('[data-plan-link]').forEach((a) => {
    const li = a.closest('li[data-id]');
    const info = li ? data.nodes?.[li.dataset.id] : null;
    const btn = a.parentElement.querySelector(button);
    a.hidden = !info;
    if (btn) btn.hidden = Boolean(info);
    if (!info) return;
    const { when, more } = plannedText(info, data.today);
    const name = title(li);
    a.querySelector('[class$="-d"]').textContent = when ? `· ${when}` : '';
    const label = `В календаре${when ? ` · ${when}${more}` : ''}`;
    a.title = label;
    a.setAttribute('aria-label', `В календаре: «${name}»${when ? `, ${when}${more}` : ''}. Открыть календарь`);
  });
}
