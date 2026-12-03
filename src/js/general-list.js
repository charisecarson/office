import { api, config } from './api.js';
import { el, when } from './text.js';
import { choose } from './dialog.js';
import { diffView } from './diff.js';
import { toast } from './toast.js';
import { loadDraft, saveDraft, clearDraft } from './drafts.js';

// «Заметки» (прежний «Общий список»): один текст владелицы в правой колонке главной, «Всех проектов», проекта, задачи, страниц-инструментов
// и в панели календаря. Страница отдаёт карточку с готовым текстом и данные (#office-general-list). Название и «свернуть» работают сразу
// и хранятся на сервере; облегчённый редактор подключается, когда карточку видно (в закрытой колонке и в свёрнутом виде его не грузим),
// сохраняет сам (через 0,8 с после правки и при уходе из блока), держит черновик в браузере и при конфликте версий показывает окно, как у постов.

const SAVE_DELAY = 800;
const DRAFT_DELAY = 300;
const RETRY_DELAY = 8000;
const DEFAULT_TITLE = 'Заметки';

function readData() {
  try {
    return JSON.parse(document.getElementById('office-general-list')?.textContent || 'null');
  } catch {
    return null;
  }
}

export function initGeneralList() {
  const data = readData();
  const slots = [...document.querySelectorAll('[data-gl-slot]')];
  if (!data || !slots.length) return;

  // Место блока: на главной колонка или низ страницы (телефон). Лишние копии убираются.
  const phone = matchMedia('(max-width: 760px)');
  const byName = (name) => slots.find((s) => s.dataset.glSlot === name);
  const place = () => (byName('phone') && byName('rcol') ? byName(phone.matches ? 'phone' : 'rcol') : slots[0]);
  const card = place().querySelector('[data-gl]');
  slots.forEach((slot) => {
    if (slot !== place()) slot.replaceChildren();
  });
  if (!card) return;
  phone.addEventListener('change', () => {
    if (byName('phone') && byName('rcol')) place().append(card);
  });

  initChrome(card, data);
  const main = card.querySelector('[data-gl-main]');
  if (!('IntersectionObserver' in window)) {
    start(card, data);
    return;
  }
  const watch = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    watch.disconnect();
    start(card, data);
  });
  watch.observe(main);
}

const patchView = (body) => api('/general-list', { method: 'PATCH', body });

// Название и «свернуть»: не зависят от редактора и от версии текста.
function initChrome(card, data) {
  const input = card.querySelector('[data-gl-title]');
  const toggle = card.querySelector('[data-gl-toggle]');
  const main = card.querySelector('[data-gl-main]');
  let title = data.title || DEFAULT_TITLE;
  input.value = title;

  const commit = async () => {
    const next = input.value.replace(/\s+/g, ' ').trim();
    if (next === title || (next === '' && title === DEFAULT_TITLE)) {
      input.value = title;
      return;
    }
    try {
      const saved = await patchView({ title: next });
      title = saved.title || DEFAULT_TITLE;
    } catch (err) {
      toast(err.status === 0 ? 'Название не сохранено: нет связи' : `Название не сохранено: ${err.message}`, 'error');
    }
    input.value = title;
  };
  input.addEventListener('blur', commit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      input.blur();
    } else if (e.key === 'Escape') {
      input.value = title;
      input.blur();
    }
  });

  toggle.addEventListener('click', async () => {
    const shut = !main.hidden;
    paint(shut);
    try {
      await patchView({ collapsed: shut });
    } catch (err) {
      paint(!shut);
      toast(err.status === 0 ? 'Не сохранено: нет связи' : `Не сохранено: ${err.message}`, 'error');
    }
  });

  function paint(shut) {
    main.hidden = shut;
    card.classList.toggle('is-collapsed', shut);
    const label = shut ? 'Развернуть' : 'Свернуть';
    toggle.setAttribute('aria-expanded', String(!shut));
    toggle.setAttribute('aria-label', label);
    toggle.title = label;
  }
}

async function start(card, data) {
  const key = `office-draft:${config.user ?? 0}:general-list`;
  const body = card.querySelector('[data-gl-body]');
  const foot = card.querySelector('[data-gl-foot]');
  const count = card.querySelector('[data-gl-count]');

  const bar = el('div', 'gl__tb');
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Форматирование заметок');
  const status = el('span', 'gl__st');
  status.setAttribute('role', 'status');
  foot.replaceChildren(bar, status);

  let chunk;
  try {
    chunk = await import('./editor/editor.js');
  } catch {
    status.textContent = 'Редактор не загрузился. Обнови страницу.';
    return;
  }

  let base = data.updated_at ?? null;
  let sent = '';
  let saving = false;
  let again = false;
  let applying = false;
  let paused = false;
  let resolving = false;
  let timer = 0;
  let draftTimer = 0;
  let retry = 0;
  let ed = null;

  const cur = () => (ed.isEmpty() ? '' : ed.html());
  const dirty = () => cur() !== sent;
  const say = (text, bad = false) => {
    status.textContent = text;
    status.classList.toggle('is-bad', bad);
  };
  const recount = () => {
    const { done, total } = ed.checks();
    count.textContent = total ? `${done} из ${total}` : '';
  };

  body.replaceChildren();
  body.classList.remove('prose');
  card.classList.add('is-live');
  ed = chunk.mountEditor(body, { light: true, toolbarHost: bar, html: data.html, label: 'Заметки', onChange: changed, onSubmit: () => save() });
  sent = cur();
  recount();

  function remember() {
    window.clearTimeout(draftTimer);
    draftTimer = window.setTimeout(writeDraft, DRAFT_DELAY);
  }

  function writeDraft() {
    window.clearTimeout(draftTimer);
    if (!dirty()) {
      clearDraft(key);
      return;
    }
    saveDraft(key, { html: cur(), md: ed.markdown(), base, at: new Date().toISOString() });
  }

  function changed() {
    recount();
    if (applying) return;
    if (!dirty()) {
      say('');
      return;
    }
    paused = false;
    say('Не сохранено');
    remember();
    window.clearTimeout(timer);
    timer = window.setTimeout(() => save(), SAVE_DELAY);
  }

  async function save(force = null) {
    window.clearTimeout(timer);
    window.clearTimeout(retry);
    if (paused && force === null) return;
    if (saving || (resolving && force === null)) {
      if (!resolving) again = true;
      return;
    }
    if (!dirty()) return;
    const html = cur();
    const md = ed.markdown();
    saving = true;
    say('Сохраняю…');
    try {
      const saved = await api('/general-list', { method: 'PATCH', body: { content_html: html, content_md: ed.isEmpty() ? '' : md, updated_at: force ?? base } });
      base = saved.updated_at ?? base;
      sent = html;
      saving = false;
      if (dirty()) {
        again = false;
        changed();
      } else {
        clearDraft(key);
        say('Сохранено');
      }
    } catch (err) {
      saving = false;
      if (err.status === 409 && err.data?.current) {
        resolving = true;
        try {
          await resolveConflict(err.data.current);
        } finally {
          resolving = false;
        }
      } else {
        say(err.status === 0 ? 'Не сохранено: нет связи' : `Не сохранено: ${err.message}`, true);
        writeDraft();
        retry = window.setTimeout(() => save(), RETRY_DELAY);
      }
    }
    if (again && !saving) {
      again = false;
      save();
    }
  }

  async function resolveConflict(current) {
    const diff = diffView('Версия на сервере', current.md || current.text || '', 'Моя версия', ed.markdown());
    diff.classList.add('diff--dialog');
    const choice = await choose({
      title: 'Заметки уже изменили',
      text: `Пока ты правил, заметки сохранены в ${when(current.updated_at)} в другом окне. Сравни версии и выбери, какая останется.`,
      content: diff,
      wide: true,
      choices: [
        { label: 'Обновить', value: 'server' },
        { label: 'Оставить мою', value: 'mine', kind: 'primary' },
      ],
    });
    if (choice === 'mine') {
      base = current.updated_at;
      await save(current.updated_at);
    } else if (choice === 'server') {
      apply(current.html, current.updated_at);
    } else {
      paused = true;
      say('Не сохранено: заметки изменили в другом окне', true);
    }
  }

  function apply(html, version) {
    applying = true;
    ed.setHtml(html);
    applying = false;
    base = version ?? null;
    sent = cur();
    clearDraft(key);
    recount();
    say('Обновлено');
  }

  const draft = loadDraft(key);
  if (draft && draft.html !== sent && !(draft.html === '' && sent === '')) {
    if (draft.base === base) {
      applying = true;
      ed.setHtml(draft.html);
      applying = false;
      changed();
    } else {
      const choice = await choose({
        title: 'Найден черновик заметок',
        text: `Черновик от ${when(draft.at)} не был сохранён, а заметки с тех пор изменились. Что оставить?`,
        choices: [
          { label: 'Взять сохранённую версию', value: 'server' },
          { label: 'Восстановить черновик', value: 'draft', kind: 'primary' },
        ],
      });
      if (choice === 'draft') {
        applying = true;
        ed.setHtml(draft.html);
        applying = false;
        base = data.updated_at ?? null;
        paused = false;
        say('Не сохранено');
        remember();
        timer = window.setTimeout(() => save(), SAVE_DELAY);
      } else {
        clearDraft(key);
      }
    }
  } else if (draft) {
    clearDraft(key);
  }

  // Уход из блока сохраняет сразу; закрытие страницы кладёт черновик: при следующем открытии его предложат или восстановят.
  card.addEventListener('focusout', (e) => {
    if (!card.contains(e.relatedTarget)) save();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') save();
  });
  window.addEventListener('pagehide', () => {
    if (dirty()) writeDraft();
  });
}
