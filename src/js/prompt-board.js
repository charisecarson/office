import Sortable from 'sortablejs/modular/sortable.core.esm.js';
import { api } from './api.js';
import { toast } from './toast.js';
import { editTitle } from './edit.js';
import { copy } from './prompt.js';
import { confirmDialog, inputDialog } from './dialog.js';
import { when } from './text.js';
import { initExchange } from './markdown/exchange.js';

const SAVE_DELAY = 900;

// Доска промтов задачи: правка на месте, отметки «запущен» и «улучшен», копирование текста каждого промта, порядок внутри раздела.
export function initPromptBoard() {
  const main = document.querySelector('[data-prompts]');
  if (!main) return;
  const nodeId = Number(main.dataset.task);
  const pending = new Map();
  let filter = 'all';

  initExchange();

  const itemOf = (target) => target.closest('[data-prompt]');
  const idOf = (item) => Number(item.dataset.prompt);
  const stateOf = (data) => (data.improved ? 'done' : data.used ? 'work' : 'new');

  // Запросы одного промта идут по очереди: версия для следующего берётся из ответа предыдущего.
  const queues = new WeakMap();
  const patch = (item, body) => {
    const run = async () => {
      const versioned = 'title' in body || 'text' in body || 'note' in body;
      const data = await api(`/prompts/${idOf(item)}`, {
        method: 'PATCH',
        body: versioned ? { ...body, updated_at: item.dataset.version } : body,
      });
      // Версию даёт только ответ на правку текста: после отметки страница по-прежнему держит старый текст.
      if (versioned) item.dataset.version = data.updated_at;
      return data;
    };
    const next = (queues.get(item) ?? Promise.resolve()).then(run, run);
    queues.set(item, next.catch(() => {}));
    return next;
  };

  // Промт изменили с другого устройства: своё не отправляем, чтобы не затереть чужое, и не теряем — оно остаётся в поле.
  const conflict = (item, input) => {
    item.dataset.conflict = '';
    input?.setAttribute('aria-invalid', 'true');
  };

  // Текст и заметка сохраняются с задержкой после набора и сразу при уходе из поля.
  const flush = async (key) => {
    const job = pending.get(key);
    if (!job) return;
    clearTimeout(job.timer);
    pending.delete(key);
    if ('conflict' in job.item.dataset) return;
    job.item.classList.add('is-saving');
    try {
      await patch(job.item, { [job.field]: job.input.value });
    } catch (err) {
      if (err.status === 409 && err.code === 'office_conflict') conflict(job.item, job.input);
      toast(err.message, 'error');
    } finally {
      job.item.classList.remove('is-saving');
    }
  };
  const schedule = (item, input) => {
    const field = input.dataset.promptField;
    const key = `${idOf(item)}:${field}`;
    clearTimeout(pending.get(key)?.timer);
    pending.set(key, { item, input, field, timer: setTimeout(() => flush(key), SAVE_DELAY) });
    return key;
  };
  const flushAll = () => Promise.all([...pending.keys()].map(flush));

  const paint = (item, data) => {
    if (item.dataset.kind !== 'private') return;
    item.dataset.state = stateOf(data);
    ['used', 'improved'].forEach((field) => {
      item.querySelector(`[data-prompt-field="${field}"]`).checked = data[field];
      item.querySelector(`[data-prompt-date="${field}"]`).textContent = when(data[`${field}_at`]);
    });
    const link = item.querySelector('[data-prompt-open]');
    link.hidden = !data.chat_url;
    link.href = data.chat_url || '#';
  };

  const bind = (item) => {
    const title = item.querySelector('[data-prompt-title]');
    editTitle(title, async (value) => {
      const saved = await patch(item, { title: value });
      item.querySelector('[data-prompt-field="text"]').setAttribute('aria-label', `Текст промта: ${saved.title}`);
      return saved.title;
    });
  };

  const fill = (item, data) => {
    item.id = `prompt-${data.id}`;
    item.dataset.prompt = String(data.id);
    item.dataset.version = data.updated_at;
    item.dataset.kind = data.kind;
    item.querySelector('[data-prompt-title]').textContent = data.title;
    const area = item.querySelector('[data-prompt-field="text"]');
    area.value = data.text;
    area.setAttribute('aria-label', `Текст промта: ${data.title}`);
    item.querySelectorAll('[data-prompt-kind]').forEach((b) => {
      b.hidden = b.dataset.promptKind === data.kind;
    });
    paint(item, data);
  };

  const recount = () => {
    main.querySelectorAll('[data-prompt-section]').forEach((section) => {
      const items = [...section.querySelectorAll('[data-prompt]')];
      section.querySelector('[data-prompt-count]').textContent = String(items.length);
      section.querySelector('[data-prompt-empty]').hidden = items.length > 0;
      if (section.dataset.promptSection !== 'private') return;

      const total = items.length;
      const counts = { all: total, new: 0, work: 0, done: 0 };
      items.forEach((i) => { counts[i.dataset.state] += 1; });
      const used = counts.work + counts.done;
      section.querySelector('[data-prompt-progress]').hidden = total === 0;
      section.querySelector('[data-prompt-filters]').hidden = total === 0;
      section.querySelector('[data-progress-used]').textContent = `Запущено ${used} из ${total}`;
      section.querySelector('[data-progress-improved]').textContent = `Улучшено ${counts.done} из ${total}`;
      section.querySelector('[data-bar-done]').style.width = `${total ? (100 * counts.done) / total : 0}%`;
      section.querySelector('[data-bar-work]').style.width = `${total ? (100 * counts.work) / total : 0}%`;
      Object.entries(counts).forEach(([key, n]) => {
        section.querySelector(`[data-filter-count="${key}"]`).textContent = String(n);
      });
      let shown = 0;
      items.forEach((i) => {
        i.hidden = filter !== 'all' && i.dataset.state !== filter;
        if (!i.hidden) shown += 1;
      });
      section.querySelector('[data-prompt-filtered]').hidden = total === 0 || shown > 0;
    });
  };

  // Порядок: на сервер уходит полный список id доски, разделы идут в порядке экрана.
  const lists = [...main.querySelectorAll('[data-prompt-list]')];
  let saving = Promise.resolve();
  const saveOrder = (undo) => {
    saving = saving.then(async () => {
      try {
        const ids = lists.flatMap((list) => [...list.querySelectorAll(':scope > [data-prompt]')].map(idOf));
        await api('/prompts/reorder', { method: 'POST', body: { node_id: nodeId, ids } });
      } catch (err) {
        undo();
        toast(err.message, 'error');
      }
    });
  };
  lists.forEach((list) => {
    let next = null;
    Sortable.create(list, {
      draggable: '.pitem',
      handle: '[data-prompt-grip]',
      animation: 180,
      ghostClass: 'is-ghost',
      dragClass: 'is-drag',
      fallbackOnBody: true,
      delay: 200,
      delayOnTouchOnly: true,
      touchStartThreshold: 8,
      onStart: (e) => {
        next = e.item.nextElementSibling;
      },
      onEnd: (e) => {
        if (e.oldIndex === e.newIndex) return;
        const before = next;
        saveOrder(() => list.insertBefore(e.item, before));
      },
    });
  });

  // Порядок с клавиатуры: Alt + ↑ / ↓ на ручке, среди видимых соседей.
  main.addEventListener('keydown', (e) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    const grip = e.target.closest?.('[data-prompt-grip]');
    if (!grip) return;
    e.preventDefault();
    const item = itemOf(grip);
    const list = item.parentElement;
    const up = e.key === 'ArrowUp';
    let sibling = up ? item.previousElementSibling : item.nextElementSibling;
    while (sibling?.hidden) sibling = up ? sibling.previousElementSibling : sibling.nextElementSibling;
    if (!sibling) return;
    const before = item.nextElementSibling;
    if (up) sibling.before(item); else sibling.after(item);
    grip.focus();
    saveOrder(() => list.insertBefore(item, before));
  });

  const toggle = (item, open) => {
    const body = item.querySelector('[data-prompt-body]');
    const button = item.querySelector('[data-prompt-toggle]');
    body.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    button.textContent = open ? 'Скрыть' : 'Текст';
  };

  const add = async (kind) => {
    const title = await inputDialog({ title: 'Новый промт', label: 'Название', ok: 'Добавить', maxLength: 255 });
    if (!title?.trim()) return;
    try {
      const data = await api('/prompts', { method: 'POST', body: { node_id: nodeId, kind, title } });
      const template = document.querySelector(`[data-prompt-template="${kind === 'private' ? 'row' : 'card'}"]`);
      const item = template.content.firstElementChild.cloneNode(true);
      fill(item, data);
      main.querySelector(`[data-prompt-list="${kind}"]`).append(item);
      bind(item);
      if (kind === 'private' && filter !== 'all' && filter !== 'new') setFilter('all');
      recount();
      toggle(item, true);
      item.querySelector('[data-prompt-field="text"]').focus();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const setFilter = (value) => {
    filter = value;
    main.querySelectorAll('[name="prompt-filter"]').forEach((i) => {
      i.checked = i.value === value;
    });
  };

  main.addEventListener('click', async (e) => {
    const adder = e.target.closest('[data-prompt-add]');
    if (adder) {
      add(adder.dataset.promptAdd);
      return;
    }
    const item = itemOf(e.target);
    if (!item) return;

    if (e.target.closest('[data-prompt-toggle]')) {
      toggle(item, item.querySelector('[data-prompt-body]').hidden);
      return;
    }
    if (e.target.closest('[data-prompt-copy]')) {
      const text = item.querySelector('[data-prompt-field="text"]').value;
      if (!text.trim()) {
        toast('У промта пока нет текста. Открой «Текст» и вставь его.', 'error');
        return;
      }
      try {
        await copy(text);
        toast('Промт скопирован.');
      } catch {
        toast('Не удалось скопировать. Открой «Текст», выдели и скопируй вручную.', 'error');
      }
      return;
    }

    const kind = e.target.closest('[data-prompt-kind]');
    const remove = e.target.closest('[data-prompt-delete]');
    if (!kind && !remove) return;
    e.target.closest('details').open = false;
    const name = item.querySelector('[data-prompt-title]').textContent;
    try {
      if (kind) {
        await flushAll();
        await patch(item, { kind: kind.dataset.promptKind });
        location.reload();
        return;
      }
      const ok = await confirmDialog({ title: `Удалить промт «${name}»?`, text: 'Текст, отметки, ссылка и заметка удалятся без возврата.', ok: 'Удалить', danger: true });
      if (!ok) return;
      [...pending.keys()].filter((k) => k.startsWith(`${idOf(item)}:`)).forEach((k) => {
        clearTimeout(pending.get(k).timer);
        pending.delete(k);
      });
      await api(`/prompts/${idOf(item)}`, { method: 'DELETE' });
      item.remove();
      recount();
      toast('Промт удалён.');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  main.addEventListener('input', (e) => {
    const input = e.target.closest('[data-prompt-field="text"], [data-prompt-field="note"]');
    if (input) schedule(itemOf(input), input);
  });

  main.addEventListener('change', async (e) => {
    if (e.target.name === 'prompt-filter') {
      filter = e.target.value;
      recount();
      return;
    }
    const input = e.target.closest('[data-prompt-field]');
    if (!input) return;
    const item = itemOf(input);
    const field = input.dataset.promptField;

    if (field === 'text' || field === 'note') {
      flush(schedule(item, input));
      return;
    }
    try {
      if (field === 'chat_url') {
        let value = input.value.trim();
        if (value && !/^https?:\/\//i.test(value)) value = `https://${value}`;
        input.value = value;
        const data = await patch(item, { chat_url: value });
        input.value = data.chat_url;
        input.removeAttribute('aria-invalid');
        paint(item, data);
        return;
      }
      const data = await patch(item, { [field]: input.checked });
      paint(item, data);
      recount();
    } catch (err) {
      if (field === 'chat_url') input.setAttribute('aria-invalid', 'true');
      else input.checked = !input.checked;
      toast(err.message, 'error');
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushAll();
  });
  window.addEventListener('pagehide', flushAll);

  main.querySelectorAll('[data-prompt]').forEach(bind);
  recount();

  // Переход из поиска: промт раскрыт и подсвечен.
  const target = /^#prompt-\d+$/.test(location.hash) ? document.querySelector(location.hash) : null;
  if (target && main.contains(target)) {
    toggle(target, true);
    target.scrollIntoView({ block: 'center' });
  }
}
