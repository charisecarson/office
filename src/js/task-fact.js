import { api, FOCUS_EVENT } from './api.js';
import { toast } from './toast.js';
import { el, icon, count } from './text.js';
import { confirmDialog } from './dialog.js';
import { dayLabel, minutesLabel } from './calendar-text.js';

// Экран задачи: блок «План и факт» — оценка, сумма минут по фокус-сессиям, список сессий с удалением (шаг 9.4).
// Возвращает setEstimate: пилюля «Оценка» меняет число в блоке без перезагрузки.
export function initTaskFact(id) {
  const block = document.querySelector('[data-fact]');
  if (!block) return null;
  let fact = {};
  try {
    fact = JSON.parse(block.dataset.fact || '{}');
  } catch {
    fact = {};
  }
  fact.sessions = fact.sessions ?? [];

  const estimate = block.querySelector('[data-fact-estimate]');
  const total = block.querySelector('[data-fact-total]');
  const more = block.querySelector('[data-fact-more]');
  const sum = block.querySelector('[data-fact-count]');
  const list = block.querySelector('[data-fact-list]');
  const note = block.querySelector('[data-fact-note]');
  const empty = block.querySelector('[data-fact-empty]');

  const figure = (node, minutes, none) => {
    node.textContent = minutes ? minutesLabel(minutes) : none;
    node.toggleAttribute('data-none', !minutes);
  };

  const remove = async (session, label) => {
    const ok = await confirmDialog({
      title: 'Удалить запись о фокус-сессии?',
      text: `${label}. Эти минуты уйдут из суммы «По фокус-сессиям». Вернуть запись нельзя.`,
      ok: 'Удалить',
      danger: true,
    });
    if (!ok) return;
    try {
      fact = await api(`/focus-sessions/${session.id}`, { method: 'DELETE' });
      render();
      toast('Запись удалена.');
    } catch (err) {
      toast(err.message, 'error');
      if (err.status === 404) reload();
    }
  };

  const row = (session) => {
    const day = dayLabel(session.day, fact.today);
    const label = `${day}, ${minutesLabel(session.minutes)}`;
    const li = el('li', 'fact__row');
    li.dataset.factSession = String(session.id);
    const del = el('button', 'icon-btn icon-btn--sm');
    del.type = 'button';
    del.title = 'Удалить запись';
    del.setAttribute('aria-label', `Удалить запись: ${label}`);
    del.append(icon('x', 'icon--sm'));
    del.addEventListener('click', () => remove(session, label));
    li.append(el('span', 'fact__day', day), el('span', 'fact__min', minutesLabel(session.minutes)), del);
    return li;
  };

  function render() {
    figure(estimate, fact.estimate_min, 'нет');
    figure(total, fact.total_min, '0 мин');
    const n = fact.count ?? 0;
    more.hidden = !n;
    empty.hidden = Boolean(n);
    if (!n) more.open = false;
    sum.textContent = count(n, 'сессия', 'сессии', 'сессий');
    list.replaceChildren(...fact.sessions.map(row));
    note.hidden = n <= fact.sessions.length;
    note.textContent = `Показаны последние ${fact.sessions.length} из ${n}.`;
  }

  async function reload() {
    try {
      fact = await api(`/nodes/${id}/focus-sessions`);
      render();
    } catch {
      // Нет связи: блок остаётся с прежними числами.
    }
  }

  document.addEventListener(FOCUS_EVENT, (e) => {
    if (e.detail?.node_id === id) reload();
  });
  // Сессия могла записаться с другой вкладки или страницы.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) reload();
  });
  render();

  return {
    setEstimate(minutes) {
      fact.estimate_min = minutes || null;
      render();
    },
  };
}
