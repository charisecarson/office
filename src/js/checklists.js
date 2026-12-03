import { api } from './api.js';
import { toast } from './toast.js';
import { confirmDialog, inputDialog } from './dialog.js';
import { el, STATUSES } from './text.js';
import { bindItemSort } from './item-sort.js';

const SECTION = '[data-checklist]';

function ratio(done, total) {
  return `${total ? ((done / total) * 100).toFixed(2) : 0}%`;
}

// Прогресс раздела: тонкая полоска без числа; «сделано / всего» остаётся текстом для чтения с экрана.
export function updateSection(section) {
  const checks = [...section.querySelectorAll('[data-items] .check')];
  const done = checks.filter((c) => c.checked).length;
  const sub = section.querySelector('[data-list-sub]');
  const label = `Сделано: ${done} из ${checks.length}`;
  sub.title = label;
  sub.setAttribute('aria-label', label);
  sub.setAttribute('aria-valuemax', String(checks.length));
  sub.setAttribute('aria-valuenow', String(done));
  sub.classList.toggle('sect__bar--full', checks.length > 0 && done === checks.length);
  sub.querySelector('[data-list-sub-text]').textContent = `${done}/${checks.length}`;
  sub.querySelector('.sect__fill').style.width = ratio(done, checks.length);
  return { done, total: checks.length };
}

// Единый чек-лист проекта (ТЗ, 11.6; DECISIONS № 428, 494): разделы, свободные или привязанные к задаче, и их пункты.
// На экране задачи раздел этой задачи стоит первым и раскрыт (data-focus-task), если его нет — кнопка «Создать раздел задачи».
// Ручка порядка пункта — кнопка с Alt + ↑ / ↓ (item-sort.js, DECISIONS № 396, 404).
// onChange({ task, done, total }) вызывается после отметки пункта в разделе задачи: по нему обновляются счётчики на странице.
export function initChecklists(projectId, { onChange } = {}) {
  const root = document.querySelector('[data-checklists]');
  if (!root) return;
  const list = root.querySelector('[data-sections]');
  const sectionTemplate = document.querySelector('[data-section-template]');
  const itemTemplate = document.querySelector('[data-item-template]');
  const empty = root.querySelector('[data-checklist-empty]');
  const rootAdd = root.querySelector('[data-root-add]');
  const create = root.querySelector('[data-task-create]');
  const meta = root.querySelector('[data-list-meta]');
  const focusTask = Number(root.dataset.focusTask ?? 0);
  const fetchId = focusTask || projectId;
  const projectTitle = root.dataset.projectChecklist ?? '';
  const tools = root.querySelector('[data-list-tools]');

  const sections = () => [...list.querySelectorAll(`:scope > ${SECTION}`)];
  const own = () => sections().filter((s) => focusTask && Number(s.dataset.task) === focusTask);

  // Какие разделы раскрыты, помнит браузер, отдельный набор на проект. Раздел этой задачи раскрыт всегда и в памяти не хранится.
  const key = `office-sections-open-${projectId}`;
  let open = new Set();
  try {
    open = new Set(JSON.parse(localStorage.getItem(key) || '[]').map(String));
  } catch {
    open = new Set();
  }
  const remember = () => {
    try {
      localStorage.setItem(key, JSON.stringify([...open]));
    } catch {
      /* память браузера недоступна: состояние не сохраняется */
    }
  };
  const applyOpen = (section) => {
    section.open = 'root' in section.dataset || (Number(section.dataset.task) === focusTask && focusTask > 0) ? true : open.has(section.dataset.checklist);
  };

  // «Скрыть выполненные» помнит браузер, общие для всех проектов.
  const stored = (name) => {
    try {
      return localStorage.getItem(name) === '1';
    } catch {
      return false;
    }
  };
  const store = (name, on) => {
    try {
      localStorage.setItem(name, on ? '1' : '0');
    } catch {
      /* память браузера недоступна: выбор не сохраняется */
    }
  };
  const paintHide = (on) => {
    root.toggleAttribute('data-hide-done', on);
    const button = root.querySelector('[data-list-hide]');
    button.setAttribute('aria-pressed', String(on));
    button.querySelector('[data-list-hide-text]').textContent = on ? 'Показать выполненные' : 'Скрыть выполненные';
  };
  // Чек-лист выключен в настройках проекта: кнопки «В чек-лист проекта» в строках и меню прячутся.
  const paintOff = () => {
    document.body.classList.toggle('checklist-off', root.hidden);
  };
  paintOff();
  document.addEventListener('office:side-blocks', (e) => {
    if (e.detail.key === 'checklist') paintOff();
  });
  paintHide(stored('office-checklist-hide-done'));

  const closeMenus = (except) => {
    root.querySelectorAll('[data-list-menu][aria-expanded="true"]').forEach((b) => {
      if (b === except) return;
      b.setAttribute('aria-expanded', 'false');
      b.closest('.sect__menu').querySelector('[data-list-menu-list]').hidden = true;
    });
  };
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.sect__menu')) closeMenus();
  });
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const button = root.querySelector('[data-list-menu][aria-expanded="true"]');
    if (!button) return;
    e.preventDefault();
    e.stopPropagation();
    closeMenus();
    button.focus();
  });

  const sync = () => {
    const all = sections();
    if (tools) tools.hidden = all.length === 0;
    if (empty) empty.hidden = all.length > 0;
    if (rootAdd) rootAdd.hidden = all.length > 0;
    if (create) create.hidden = own().length > 0;
    let done = 0;
    let total = 0;
    all.forEach((s) => {
      const info = updateSection(s);
      done += info.done;
      total += info.total;
    });
    meta.textContent = total ? `${done} из ${total}` : '';
  };

  // Добавления идут по очереди: порядок пунктов повторяет порядок нажатий, а первый раздел при гонке вкладок не создаётся дважды.
  let queue = Promise.resolve();
  const enqueue = (job) => {
    const run = queue.then(job);
    queue = run.catch(() => {});
    return run;
  };

  const makeItem = (item) => {
    const li = itemTemplate.content.firstElementChild.cloneNode(true);
    paintItem(li, item);
    return li;
  };

  const paintItem = (li, item) => {
    li.dataset.item = String(item.id);
    li.dataset.task = String(item.task_id ?? 0);
    const check = li.querySelector('.check');
    check.id = `ci-${item.id}`;
    check.checked = Boolean(item.done);
    const text = li.querySelector('[data-item-text]');
    text.htmlFor = check.id;
    text.textContent = item.text;
    text.title = item.text;
    li.classList.toggle('cl-it--task', Boolean(item.task_id));
    const link = li.querySelector('[data-item-task]');
    link.hidden = !item.task_id;
    const unlink = li.querySelector('[data-item-unlink]');
    unlink.hidden = !item.task_id;
    if (item.task_id) {
      link.href = item.task_url;
      link.setAttribute('aria-label', `Открыть задачу «${item.task_title}»`);
      link.title = `Открыть задачу «${item.task_title}»`;
      unlink.setAttribute('aria-label', `Снять привязку к задаче «${item.task_title}»`);
      unlink.title = `Снять привязку к задаче «${item.task_title}»`;
    }
    labelGrip(li);
  };

  const labelGrip = (li) => {
    li.querySelector('[data-item-grip]')?.setAttribute('aria-label', `Порядок пункта «${li.querySelector('[data-item-text]').textContent}»: Alt + ↑ / ↓`);
  };

  const paintDot = (dot, status) => {
    dot.dataset.status = status;
    dot.setAttribute('aria-label', STATUSES[status]);
    dot.title = STATUSES[status];
  };

  // Заголовок раздела: у привязанного кружок статуса и ссылка на задачу, у свободного только название.
  const paintSection = (section, data) => {
    section.dataset.checklist = String(data.id);
    section.dataset.task = String(data.task?.id ?? 0);
    section.querySelector('[data-list-title]').textContent = data.title;
    section.toggleAttribute('data-root', !data.task && data.title === projectTitle);
    const dot = section.querySelector('[data-list-dot]');
    dot.hidden = !data.task;
    const open = section.querySelector('[data-list-open]');
    open.hidden = !data.task;
    if (data.task) {
      paintDot(dot, data.task.status);
      open.href = data.task.url;
      open.setAttribute('aria-label', `Открыть задачу «${data.task.title}»`);
      open.title = `Открыть задачу «${data.task.title}»`;
      section.querySelector('[data-list-open-menu]').href = data.task.url;
    }
    section.querySelector('[data-list-open-menu]').hidden = !data.task;
    section.querySelector('[data-list-rename]').hidden = Boolean(data.task);
    section.querySelector('[data-list-detach]').hidden = !data.task;
  };

  const bindSort = (section) => bindItemSort(section.querySelector('[data-items]'));

  const makeSection = (data) => {
    const section = sectionTemplate.content.firstElementChild.cloneNode(true);
    paintSection(section, data);
    const items = section.querySelector('[data-items]');
    (data.items ?? []).forEach((i) => items.append(makeItem(i)));
    bindSort(section);
    applyOpen(section);
    return section;
  };

  sections().forEach((s) => {
    bindSort(s);
    applyOpen(s);
  });

  list.addEventListener('toggle', (e) => {
    const section = e.target;
    if (!section.matches?.(SECTION) || section.parentElement !== list) return;
    if (focusTask && Number(section.dataset.task) === focusTask) return;
    if (section.open) open.add(section.dataset.checklist); else open.delete(section.dataset.checklist);
    remember();
  }, true);

  // Разделы с сервера целиком: так подхватывается и то, что создано в другой вкладке.
  const reload = async () => {
    const data = await api(`/nodes/${fetchId}/checklists`);
    list.replaceChildren(...data.map(makeSection));
    sync();
  };

  const addItem = (section, body) => enqueue(async () => {
    if (section) {
      const item = await api('/checklist-items', { method: 'POST', body: { checklist_id: Number(section.dataset.checklist), ...body } });
      section.querySelector('[data-items]').append(makeItem(item));
      sync();
      return section;
    }
    const item = await api('/checklist-items', { method: 'POST', body: { node_id: projectId, ...body } });
    try {
      await reload();
    } catch {
      list.replaceChildren(makeSection({ id: item.checklist, title: projectTitle, task: null, items: [item] }));
      sync();
    }
    return list.querySelector(`[data-checklist="${item.checklist}"]`);
  });

  const addSection = async (body) => {
    const data = await api('/checklists', { method: 'POST', body: { node_id: projectId, ...body } });
    const section = makeSection(data);
    if (data.task_id && data.task_id === focusTask) list.prepend(section); else list.append(section);
    section.open = true;
    sync();
    return section;
  };

  const askSection = async () => {
    const title = await inputDialog({ title: 'Новый раздел', label: 'Название', placeholder: 'Например, Запуск', ok: 'Создать', maxLength: 255 });
    if (!title?.trim()) return;
    try {
      const section = await addSection({ title: title.trim() });
      section.querySelector('[data-item-add]').focus();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const createForTask = async () => {
    try {
      const section = await addSection({ task_id: focusTask });
      section.querySelector('[data-item-add]').focus();
    } catch (err) {
      toast(err.message, 'error');
      if (err.status === 409) reload().catch(() => {});
    }
  };

  create?.querySelector('[data-section-create]').addEventListener('click', createForTask);

  root.addEventListener('change', async (e) => {
    const check = e.target.closest('.check');
    if (!check) return;
    const li = check.closest('li[data-item]');
    const section = check.closest(SECTION);
    if (!li || !section) return;
    const report = () => {
      sync();
      const task = Number(section.dataset.task);
      if (task) onChange?.({ task, ...updateSection(section) });
    };
    report();
    try {
      await api(`/checklist-items/${li.dataset.item}`, { method: 'PATCH', body: { done: check.checked } });
    } catch (err) {
      check.checked = !check.checked;
      report();
      toast(err.message, 'error');
    }
  });

  root.addEventListener('keydown', async (e) => {
    const input = e.target.closest('[data-item-add]');
    if (!input || e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    const text = input.value.replace(/\s+/g, ' ').trim();
    if (!text) return;
    const section = input.closest(SECTION);
    input.disabled = true;
    let live = section;
    try {
      live = await addItem(section, { text });
      input.value = '';
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      input.disabled = false;
      // Первый пункт проекта без разделов создаёт раздел: фокус переходит в его строку ввода.
      const field = !section && live ? live.querySelector('[data-item-add]') : input;
      if (!section && live) live.open = true;
      (field ?? input).focus();
    }
  });

  root.addEventListener('click', async (e) => {
    const toggler = e.target.closest('[data-list-menu]');
    if (toggler) {
      e.preventDefault();
      const list = toggler.closest('.sect__menu').querySelector('[data-list-menu-list]');
      const show = list.hidden;
      closeMenus(toggler);
      list.hidden = !show;
      toggler.setAttribute('aria-expanded', String(show));
      return;
    }
    if (e.target.closest('[data-list-menu-list]')) {
      if (!e.target.closest('a')) e.preventDefault();
      closeMenus();
    }
    if (e.target.closest('[data-list-hide]')) {
      const on = !root.hasAttribute('data-hide-done');
      paintHide(on);
      store('office-checklist-hide-done', on);
      return;
    }
    if (e.target.closest('[data-list-add]')) {
      e.target.closest('details').open = false;
      await askSection();
      return;
    }
    const section = e.target.closest(SECTION);
    if (!section) return;
    const li = e.target.closest('li[data-item]');
    const id = Number(section.dataset.checklist);

    if (e.target.closest('[data-list-rename]')) {
      const current = section.querySelector('[data-list-title]');
      const title = await inputDialog({ title: 'Переименовать раздел', label: 'Название', value: current.textContent, ok: 'Сохранить', maxLength: 255 });
      if (!title?.trim() || title.trim() === current.textContent) return;
      try {
        const data = await api(`/checklists/${id}`, { method: 'PATCH', body: { title: title.trim() } });
        current.textContent = data.title;
      } catch (err) {
        toast(err.message, 'error');
      }
    } else if (e.target.closest('[data-list-detach]')) {
      try {
        const data = await api(`/checklists/${id}`, { method: 'PATCH', body: { task_id: null } });
        paintSection(section, data);
        sync();
        toast('Раздел больше не привязан к задаче. Название осталось прежним: его можно поменять.', 'info');
      } catch (err) {
        toast(err.message, 'error');
      }
    } else if (e.target.closest('[data-list-delete]')) {
      const n = section.querySelectorAll('[data-items] > li').length;
      const ok = await confirmDialog({
        title: `Удалить раздел «${section.querySelector('[data-list-title]').textContent}»?`,
        text: n ? `Вместе с ним удалятся пункты (${n}). Задача не удалится. Вернуть будет нельзя.` : 'Вернуть будет нельзя.',
        ok: 'Удалить',
        danger: true,
      });
      if (!ok) return;
      try {
        await api(`/checklists/${id}`, { method: 'DELETE' });
        section.remove();
        sync();
      } catch (err) {
        toast(err.message, 'error');
      }
    } else if (li && e.target.closest('[data-item-delete]')) {
      try {
        await api(`/checklist-items/${li.dataset.item}`, { method: 'DELETE' });
        li.remove();
        sync();
        const task = Number(section.dataset.task);
        if (task) onChange?.({ task, ...updateSection(section) });
      } catch (err) {
        toast(err.message, 'error');
      }
    } else if (li && e.target.closest('[data-item-unlink]')) {
      unlinkTask(li);
    } else if (li && e.target.closest('[data-item-edit]')) {
      editItem(li);
    }
  });

  const editItem = (li) => {
    const label = li.querySelector('[data-item-text]');
    const input = el('input', 'input');
    input.type = 'text';
    input.maxLength = 500;
    input.value = label.textContent;
    input.setAttribute('aria-label', 'Текст пункта');
    label.hidden = true;
    label.after(input);
    input.focus();
    input.select();
    let done = false;
    const finish = async (save) => {
      if (done) return;
      done = true;
      const text = input.value.replace(/\s+/g, ' ').trim();
      input.remove();
      label.hidden = false;
      if (!save || !text || text === label.textContent) return;
      try {
        const item = await api(`/checklist-items/${li.dataset.item}`, { method: 'PATCH', body: { text } });
        label.textContent = item.text;
        label.title = item.text;
        labelGrip(li);
      } catch (err) {
        toast(err.message, 'error');
      }
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        finish(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      }
    });
    input.addEventListener('blur', () => finish(true));
  };

  // Снять привязку пункта к задаче: пункт остаётся с тем же текстом, задача не трогается.
  const unlinkTask = async (li) => {
    const button = li.querySelector('[data-item-unlink]');
    if (button.disabled) return;
    const title = li.querySelector('[data-item-task]').title.replace(/^Открыть задачу /, '');
    button.disabled = true;
    try {
      const item = await api(`/checklist-items/${li.dataset.item}`, { method: 'PATCH', body: { task_id: null } });
      paintItem(li, item);
      li.querySelector('[data-item-edit]').focus();
      toast(`Пункт больше не привязан к задаче ${title}.`, 'info');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      button.disabled = false;
    }
  };

  // Кнопка «В чек-лист проекта» в строке задачи: пункт-ссылка на задачу в первый свободный раздел, название берётся у задачи.
  // Одна задача — один пункт.
  const pending = new Set();
  const addTask = async (id, title) => {
    if (pending.has(id) || root.querySelector(`li[data-item][data-task="${id}"]`)) {
      toast(`«${title}» уже в чек-листе проекта.`, 'info');
      return;
    }
    pending.add(id);
    try {
      await enqueue(async () => {
        await api('/checklist-items', { method: 'POST', body: { node_id: projectId, task_id: id } });
        await reload();
      });
      toast(`Добавлено в чек-лист проекта: «${title}».`, 'info');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      pending.delete(id);
    }
  };

  // Меню «…» строки проекта и карточки канбана присылает задачу событием.
  document.addEventListener('office:to-checklist', (e) => addTask(Number(e.detail.id), String(e.detail.title)));

  document.addEventListener('click', (e) => {
    const button = e.target.closest('[data-row-list]');
    const li = button?.closest('li[data-id]');
    if (!li) return;
    e.preventDefault();
    addTask(Number(li.dataset.id), li.querySelector('[data-title]').textContent.trim());
  });

  // Название и статус задачи меняются на её экране: раздел этой задачи показывает их живыми.
  document.addEventListener('office:task-changed', (e) => {
    const { id, title, status } = e.detail ?? {};
    list.querySelectorAll(`${SECTION}[data-task="${id}"]`).forEach((section) => {
      if (title != null) {
        section.querySelector('[data-list-title]').textContent = title;
        const link = section.querySelector('[data-list-open]');
        link.setAttribute('aria-label', `Открыть задачу «${title}»`);
        link.title = `Открыть задачу «${title}»`;
      }
      if (status) paintDot(section.querySelector('[data-list-dot]'), status);
    });
  });

  sync();
}
