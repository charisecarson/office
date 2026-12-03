import Sortable from 'sortablejs/modular/sortable.core.esm.js';
import { api } from './api.js';
import { toast } from './toast.js';
import { count } from './text.js';
import { confirmDialog } from './dialog.js';
import { initClients } from './clients.js';
import { initTags } from './tags.js';

export function initSettings() {
  initSections();
  document.querySelector('[data-comment-mail]')?.addEventListener('change', async (e) => {
    const box = e.target;
    try {
      const saved = await api('/settings', { method: 'PATCH', body: { comment_mail: box.checked } });
      box.checked = saved.comment_mail;
      toast(saved.comment_mail ? 'Письма о комментариях включены.' : 'Письма о комментариях выключены.');
    } catch (err) {
      box.checked = !box.checked;
      toast(err.message, 'error');
    }
  });

  initGroups();
  initCategories();
  initProjectTypes();
  initCalendar();
  initTodaySettings();
  initTags();
  initLimit();
  initFilesCheck();
  initClients();
}

// Группы проектов и категории календаря — один и тот же список: порядок ручкой и Alt + ↑ / ↓, название правится на месте,
// новая строка добавляется формой внизу. Различия — в конфигурации: адрес REST, подписи, условие удаления.
function initNameList({ key, path, meta, deleteLabel, renamed, deleted, confirmDelete = null, onAdd = null }) {
  const list = document.querySelector(`[data-${key}]`);
  if (!list) return;
  const one = key.replace(/ies$/, 'y').replace(/s$/, '');
  const nameSel = `[data-${one}-name]`;
  const deleteSel = `[data-${one}-delete]`;

  const counter = document.querySelector(`[data-${key}-count]`);
  const template = document.querySelector(`[data-${one}-template]`);
  const addForm = document.querySelector(`[data-${one}-add]`);
  const updateCounter = () => { counter.textContent = String(list.children.length); };

  const saveOrder = async () => {
    const ids = [...list.children].map((li) => Number(li.dataset.id));
    try {
      await api(`${path}/reorder`, { method: 'POST', body: { ids } });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  Sortable.create(list, {
    handle: '[data-grip]',
    animation: 180,
    ghostClass: 'is-ghost',
    dragClass: 'is-drag',
    onEnd: (e) => { if (e.oldIndex !== e.newIndex) saveOrder(); },
  });

  list.addEventListener('keydown', (e) => {
    const input = e.target.closest(nameSel);
    if (!input) return;
    const li = input.closest('li');

    if (e.key === 'Enter') {
      e.preventDefault();
      input.blur();
    } else if (e.key === 'Escape') {
      input.value = input.dataset.saved;
      input.blur();
    } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      const sibling = e.key === 'ArrowUp' ? li.previousElementSibling : li.nextElementSibling;
      if (!sibling) return;
      if (e.key === 'ArrowUp') sibling.before(li); else sibling.after(li);
      input.focus();
      saveOrder();
    }
  });

  list.addEventListener('focusout', async (e) => {
    const input = e.target.closest(nameSel);
    if (!input) return;
    const value = input.value.trim();
    if (!value || value === input.dataset.saved) {
      input.value = input.dataset.saved;
      return;
    }
    try {
      const entity = await api(`${path}/${input.closest('li').dataset.id}`, { method: 'PATCH', body: { name: value } });
      input.value = entity.name;
      input.dataset.saved = entity.name;
      input.closest('li').querySelector(deleteSel).setAttribute('aria-label', deleteLabel(entity.name));
      toast(renamed);
    } catch (err) {
      input.value = input.dataset.saved;
      toast(err.message, 'error');
    }
  });

  list.addEventListener('click', async (e) => {
    const button = e.target.closest(deleteSel);
    if (!button || button.disabled) return;
    const li = button.closest('li');
    if (confirmDelete && !(await confirmDelete(li))) return;
    button.disabled = true;
    try {
      await api(`${path}/${li.dataset.id}`, { method: 'DELETE' });
      li.remove();
      updateCounter();
      toast(deleted);
    } catch (err) {
      button.disabled = false;
      toast(err.message, 'error');
    }
  });

  addForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = addForm.elements.name;
    const name = input.value.trim();
    if (!name) return;
    input.disabled = true;
    try {
      const entity = await api(path, { method: 'POST', body: { name } });
      const li = template.content.firstElementChild.cloneNode(true);
      li.dataset.id = String(entity.id);
      const field = li.querySelector(nameSel);
      field.value = entity.name;
      field.dataset.saved = entity.name;
      li.querySelector(deleteSel).setAttribute('aria-label', deleteLabel(entity.name));
      li.querySelector(`[data-${one}-count]`).textContent = meta(entity);
      onAdd?.(li, entity);
      list.append(li);
      updateCounter();
      input.value = '';
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      input.disabled = false;
      input.focus();
    }
  });
}

function initGroups() {
  initNameList({
    key: 'groups',
    path: '/groups',
    meta: (g) => (g.total ? count(g.total, 'проект', 'проекта', 'проектов') : 'нет проектов'),
    deleteLabel: (name) => `Удалить группу «${name}»`,
    renamed: 'Группа переименована.',
    deleted: 'Группа удалена.',
  });
}

// Категории календаря (№ 451): занятую категорию удалить можно, её проекты и дела останутся без категории.
function initCategories() {
  initNameList({
    key: 'categories',
    path: '/categories',
    meta: () => 'не используется',
    deleteLabel: (name) => `Удалить категорию «${name}»`,
    renamed: 'Категория переименована.',
    deleted: 'Категория удалена.',
    onAdd: (li) => { li.dataset.used = '0'; },
    confirmDelete: (li) => (Number(li.dataset.used) > 0
      ? confirmDialog({
        title: `Удалить категорию «${li.querySelector('[data-category-name]').dataset.saved}»?`,
        text: `Она занята: ${li.querySelector('[data-category-count]').textContent}. Проекты и дела останутся без категории и в календаре будут видны только при фильтре «Всё».`,
        ok: 'Удалить',
        danger: true,
      })
      : true),
  });
}

function initProjectTypes() {
  initNameList({
    key: 'project-types',
    path: '/project-types',
    meta: () => 'не используется',
    deleteLabel: (name) => `Удалить тип «${name}»`,
    renamed: 'Тип переименован.',
    deleted: 'Тип удалён.',
    onAdd: (li) => { li.dataset.used = '0'; },
    confirmDelete: (li) => (Number(li.dataset.used) > 0
      ? confirmDialog({
        title: `Удалить тип «${li.querySelector('[data-project-type-name]').dataset.saved}»?`,
        text: `Он указан у проектов: ${li.querySelector('[data-project-type-count]').textContent}. Они останутся без типа.`,
        ok: 'Удалить',
        danger: true,
      })
      : true),
  });
}

// Лимит часов на каждый день недели и резерв: в форме часы, на сервере минуты.
function initCalendar() {
  const form = document.querySelector('[data-calendar-form]');
  if (!form) return;
  const msg = form.querySelector('[data-form-msg]');
  const button = form.querySelector('[type="submit"]');
  const days = Array.from({ length: 7 }, (_, i) => form.elements[`limit_${i}`]);
  const reserve = form.elements.reserve;
  const hours = (minutes) => String(Math.round((minutes / 60) * 100) / 100);
  const show = (text) => {
    msg.textContent = text;
    msg.hidden = !text;
  };
  const minutes = (input) => {
    const value = Number(String(input.value).replace(',', '.'));
    return input.value.trim() !== '' && Number.isFinite(value) && value >= 0 && value <= 24 ? Math.round(value * 60) : null;
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const limits = days.map(minutes);
    const bad = limits.indexOf(null);
    if (bad !== -1) {
      show('Лимит дня: число часов от 0 до 24.');
      days[bad].focus();
      return;
    }
    const spare = minutes(reserve);
    const working = limits.filter((n) => n > 0);
    if (spare === null) {
      show('Резерв: число часов от 0 до 24.');
      reserve.focus();
      return;
    }
    if (working.length && spare > Math.min(...working)) {
      show('Резерв не может быть больше лимита рабочего дня.');
      reserve.focus();
      return;
    }
    button.disabled = true;
    show('');
    try {
      const saved = await api('/settings', { method: 'PATCH', body: { calendar: { limits_min: limits, reserve_min: spare } } });
      saved.calendar.limits_min.forEach((n, i) => { days[i].value = hours(n); });
      reserve.value = hours(saved.calendar.reserve_min);
      toast('Сохранено.');
    } catch (err) {
      show(err.message);
    } finally {
      button.disabled = false;
    }
  });
}

function initLimit() {
  const form = document.querySelector('[data-settings-form]');
  if (!form) return;

  const input = form.elements.max_file_mb;
  const msg = form.querySelector('[data-form-msg]');
  const button = form.querySelector('[type="submit"]');
  const show = (text) => {
    msg.textContent = text;
    msg.hidden = !text;
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const value = Number(input.value);
    const max = Number(input.max);
    if (!Number.isInteger(value) || value < 1) {
      show('Нужно целое число от 1.');
      return;
    }
    if (max && value > max) {
      show(`Хостинг принимает файлы до ${max} МБ.`);
      return;
    }
    button.disabled = true;
    show('');
    try {
      const saved = await api('/settings', { method: 'PATCH', body: { max_file_mb: value } });
      input.value = String(saved.max_file_mb);
      toast('Сохранено.');
    } catch (err) {
      show(err.message);
    } finally {
      button.disabled = false;
    }
  });
}

function initFilesCheck() {
  const box = document.querySelector('[data-files-check]');
  if (!box) return;
  const button = box.querySelector('[data-files-check-run]');
  const msg = box.querySelector('[data-files-check-msg]');
  const show = (text, bad) => {
    msg.textContent = text;
    msg.hidden = false;
    msg.classList.toggle('form-msg--ok', !bad);
  };
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const res = await api('/settings/files-check', { method: 'POST' });
      if (res.state === 'closed') {
        show(`Каталог закрыт: прямая ссылка отвечает кодом ${res.status}. Файлы отдаются только после входа.`, false);
      } else if (res.state === 'open') {
        show('Каталог открыт: пробный файл доступен по прямой ссылке без входа. Любой, кто знает адрес файла, сможет его скачать. Что делать — в docs/INSTALL.md, раздел про защиту каталога.', true);
      } else {
        show('Проверить не удалось: сервер не смог обратиться к собственному адресу. Открой в новой вкладке без входа ссылку на пробный файл из docs/INSTALL.md: должна быть ошибка 403 или 404.', true);
      }
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      button.disabled = false;
    }
  });
}

// Блок «Сегодня» и напоминания: каждый переключатель сохраняется сразу, как письма о комментариях.
function initTodaySettings() {
  const box = document.querySelector('[data-today-settings]');
  if (!box) return;
  box.addEventListener('change', async (e) => {
    const input = e.target.closest('[data-today-flag]');
    if (!input) return;
    const key = input.dataset.todayFlag;
    const calendar = key === 'reminders' ? { reminders: input.checked } : { [key]: { [input.value]: input.checked } };
    input.disabled = true;
    try {
      const saved = (await api('/settings', { method: 'PATCH', body: { calendar } })).calendar;
      input.checked = key === 'reminders' ? saved.reminders : saved[key][input.value];
      toast('Сохранено.');
    } catch (err) {
      input.checked = !input.checked;
      toast(err.message, 'error');
    } finally {
      input.disabled = false;
    }
  });
}

// Плашка разделов: подсвечивает раздел, который сейчас у верха страницы; щелчок прокручивает к нему (ссылки-якоря).
function initSections() {
  const tabs = [...document.querySelectorAll('[data-set-tab]')];
  const pairs = tabs.map((tab) => [tab, document.getElementById(tab.dataset.setTab)]).filter(([, section]) => section);
  if (!pairs.length) return;
  let held = null;
  let release = 0;
  const mark = () => {
    let current = pairs[0][0];
    for (const [tab, section] of pairs) {
      if (section.getBoundingClientRect().top <= 120) current = tab;
    }
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) current = pairs.at(-1)[0];
    if (held) current = held;
    for (const [tab] of pairs) {
      if (tab === current) tab.setAttribute('aria-current', 'true');
      else tab.removeAttribute('aria-current');
    }
  };
  // После щелчка выбранный раздел остаётся подсвеченным до конца прокрутки (нижние разделы до верха не доходят). Плавная
  // прокрутка идёт тем дольше, чем дальше раздел (до 1,5 с), поэтому удержание снимается по scrollend, а не по таймеру
  // (№ 572). Запасные пути: прокрутки не было — 900 мс; браузер без scrollend — 300 мс после последнего события scroll.
  const letGo = () => {
    held = null;
    clearTimeout(release);
  };
  for (const [tab] of pairs) {
    tab.addEventListener('click', () => {
      held = tab;
      clearTimeout(release);
      release = setTimeout(letGo, 900);
      mark();
    });
  }
  window.addEventListener('scroll', () => {
    if (held) {
      clearTimeout(release);
      release = setTimeout(letGo, 300);
    }
    mark();
  }, { passive: true });
  window.addEventListener('scrollend', () => { if (held) letGo(); });
  window.addEventListener('resize', mark);
  mark();
}
