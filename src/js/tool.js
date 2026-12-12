import { api } from './api.js';
import { toast } from './toast.js';
import { customDialog, button } from './dialog.js';
import { el, count } from './text.js';
import { initHead } from './project-head.js';
import { initProjectSide } from './project-side.js';
import { bindIo, ioItems } from './io-menu.js';
import { copyFromApi } from './copy-data.js';

// Скрипты страниц-инструментов: ключ страницы => загрузка модуля из tools/. Новая страница — строка здесь и файл в tools/
// (CSP запрещает встроенные скрипты, поэтому код страницы всегда файлом в сборке). Модуль экспортирует init(tool).
const PAGES = {
  'goal-path': () => import('./tools/goal-path.js'),
  wall: () => import('./tools/wall-page.js'),
  workouts: () => import('./tools/workouts.js'),
  promo: () => import('./tools/promo.js'),
  concepts: () => import('./tools/concepts.js'),
  google: () => import('./tools/google-page.js'),
  html: () => import('./tools/html-page.js'),
  'dev-sample': () => import('./tools/dev-sample.js'),
};

const toolTypeOf = (key, explicit = '') => {
  if (explicit) return explicit;
  if (key === 'wall' || key.startsWith('wall-')) return 'wall';
  if (key === 'goal-path' || key.startsWith('goal-path-')) return 'goal-path';
  if (key === 'workouts' || key.startsWith('workouts-')) return 'workouts';
  if (key === 'promo' || key.startsWith('promo-')) return 'promo';
  if (key === 'concepts' || key.startsWith('concepts-')) return 'concepts';
  if (key === 'google' || key.startsWith('google-')) return 'google';
  if (key === 'html' || key.startsWith('html-')) return 'html';
  return key;
};

// Подсказка под полем импорта: у каждой страницы своё правило, что импорт меняет. Без записи в списке — общая.
const IMPORT_HINT_TAIL = ' Ничего не записывается, пока ты не нажмёшь «Импортировать».';
const IMPORT_HINTS = {
  wall:
    'Импорт читает файл, который выгружает эта страница: разделы «## Поле: …» и «## Карточка: …», настройки в начале. Новые поля, карточки и настройки добавляются. Уже существующие с другим содержимым меняются, только если отметить «Заменить»; старые значения сохранятся файлом. Поле, значение списка и карточку импорт узнаёт по номеру, без номера — по названию; в карточке значения полей указаны по названию. Строки, которых нет на странице (чужое поле, значение не из списка), пропускаются с предупреждением.' +
    IMPORT_HINT_TAIL,
  'goal-path':
    'Импорт читает строки «- ключ: значение» (цели, этапы, шаги, записи результата, заметки, теги, название и формулировка), как их выгружает эта страница. Новое добавляется; цели, этапы, шаги, записи, заметки и теги с другим текстом меняются, только если отметить «Заменить»; старые значения сохранятся файлом. Запись результата не принимается без своей цели, шаг — без своего этапа, заметка — с тегом, которого нет. Повторный импорт дублей не создаёт.' +
    IMPORT_HINT_TAIL,
  workouts:
    'Импорт читает строки «- ключ: значение» (настройки cfg.*, шаблоны tpl.*, тренировки wkt.*, заморозки frz.*, замеры body.*), как их выгружает эта страница. Новое добавляется; существующие записи с другим содержимым меняются, только если отметить «Заменить»; старые значения сохранятся файлом. Повторный импорт дублей не создаёт.' +
    IMPORT_HINT_TAIL,
  promo:
    'Импорт читает строки «- ключ: значение» (настройки cfg.*, площадки pl.*, публикации post.*, комментарии cmt.*, лиды lead.*, практика продаж pr.*, дни day.*, итоги недель wk.*), как их выгружает эта страница. Новое добавляется; существующие записи с другим содержимым меняются, только если отметить «Заменить»; старые значения сохранятся файлом. Повторный импорт дублей не создаёт.' +
    IMPORT_HINT_TAIL,
  concepts:
    'Импорт читает строки «- ключ: значение» (настройки cfg.*, общие промпты prm.*, доп. поля fld.*, типажи arch.*, концепты item.*), как их выгружает эта страница. Новое добавляется; существующие записи с другим содержимым меняются, только если отметить «Заменить»; старые значения сохранятся файлом. Повторный импорт дублей не создаёт.' +
    IMPORT_HINT_TAIL,
};
// Что считает предпросмотр: у «Стены» это настройки, поля и карточки, а не «поля».
const IMPORT_UNITS = { wall: ['запись', 'записи', 'записей'] };

const SAVE_DELAY = 400;
const BATCH = 500;

export function initTool() {
  const main = document.querySelector('main[data-tool-page]');
  if (!main) return;
  const projectId = Number(main.dataset.project);
  const title = main.querySelector('.tpage')?.getAttribute('aria-label') ?? '';
  initHead(main, projectId, { titlePrefix: `${title}: ` });
  initProjectSide(projectId);
  // Вкладка страницы — четвёртая и дальше: на узком экране ряд вкладок прокручивается к ней.
  const tabs = main.querySelector('.navg__t');
  const current = tabs?.querySelector('[aria-current]');
  if (tabs && current && current.offsetLeft + current.offsetWidth > tabs.clientWidth) tabs.scrollLeft = current.offsetLeft - 14;

  const tool = createTool(main, projectId, main.dataset.toolPage);
  const io = main.querySelector('[data-io="tool"]');
  if (io) {
    bindIo(io, () => ioItems({
      copy: [['copyAll', () => tool.copyAll()]],
      guide: { kind: tool.key, fields: () => tool.importFields?.() },
      paste: () => openImport(tool),
    }));
  }

  const load = PAGES[tool.type];
  if (!load) return;
  load().then((m) => m.init(tool)).catch(() => toast('Скрипт страницы не загрузился. Обнови страницу.', 'error'));
}

// Общая часть для скрипта страницы: значения с сервера, запись с задержкой пачкой, выгрузка, перечитывание после импорта.
// Значения — строки; на экран их выводить только как текст (textContent, value), не как HTML.
const asMap = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

function createTool(main, projectId, key) {
  const base = `/projects/${projectId}/tools/${key}`;
  let data = { values: {}, meta: {} };
  try {
    const raw = JSON.parse(document.getElementById('tool-data')?.textContent || '{}');
    data = { values: asMap(raw.values), meta: asMap(raw.meta) };
  } catch {
    // пусто: страница перечитает значения сама
  }
  const saved = { ...data.values };
  const pending = new Map();
  const listeners = new Set();
  let timer = 0;
  let inflight = null;
  let gen = 0;
  let lastFailed = false;

  // Признак «запись ещё идёт» для сценариев проверки; на экране не показывается.
  const busy = () => {
    if (pending.size || inflight) main.dataset.saving = '1';
    else delete main.dataset.saving;
  };
  const emit = (keys) => listeners.forEach((fn) => fn(keys));

  let waiters = [];

  const send = () => {
    const batch = Object.fromEntries([...pending].slice(0, BATCH));
    Object.keys(batch).forEach((k) => pending.delete(k));
    inflight = api(`${base}/values`, { method: 'PATCH', body: { values: batch } })
      .then((res) => {
        Object.entries(res.values).forEach(([k, v]) => {
          if (v === null) {
            delete saved[k];
            delete data.meta[k];
          } else {
            saved[k] = v;
            data.meta[k] = res.meta[k];
          }
          if (!pending.has(k)) {
            if (v === null) delete data.values[k];
            else data.values[k] = v;
          }
        });
        emit(Object.keys(batch));
      })
      .catch((err) => {
        lastFailed = true;
        Object.keys(batch).forEach((k) => {
          if (pending.has(k)) return;
          if (k in saved) data.values[k] = saved[k];
          else delete data.values[k];
        });
        toast(err.message, 'error');
        emit(Object.keys(batch));
      })
      .finally(() => {
        inflight = null;
        busy();
      });
    busy();
  };

  // Отправляет всё накопленное (пачками по BATCH, по одному запросу за раз) и будит всех, кто ждал записи.
  const flush = async () => {
    clearTimeout(timer);
    const wake = waiters;
    waiters = [];
    lastFailed = false;
    try {
      while (inflight || pending.size) {
        if (!inflight) send();
        await inflight;
      }
    } finally {
      const ok = !lastFailed;
      wake.forEach((fn) => fn(ok));
    }
    return !lastFailed;
  };

  window.addEventListener('beforeunload', (e) => {
    if (pending.size || inflight) e.preventDefault();
  });

  // Вернулся на вкладку: если ничего не ждёт записи, перечитать значения (изменения из другой вкладки не затрутся).
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !pending.size && !inflight) self.reload().catch(() => {});
  });

  const type = toolTypeOf(key, main.dataset.toolType || '');
  const self = {
    main,
    key,
    type,
    projectId,
    get values() {
      return data.values;
    },
    get meta() {
      return data.meta;
    },
    get(k) {
      return data.values[k];
    },
    // Значение null удаляет поле. Запись уходит пачкой через SAVE_DELAY; возвращает обещание сохранения.
    set(k, value, { now = false } = {}) {
      gen += 1;
      if (value === null) delete data.values[k];
      else data.values[k] = String(value);
      pending.set(k, value === null ? null : String(value));
      busy();
      clearTimeout(timer);
      if (now) return flush();
      timer = setTimeout(flush, SAVE_DELAY);
      return new Promise((resolve) => waiters.push(resolve));
    },
    flush,
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    async reload() {
      const ok = await flush();
      if (!ok) return;
      const before = gen;
      const res = await api(`${base}/values`);
      const values = asMap(res.values);
      Object.keys(saved).forEach((k) => delete saved[k]);
      Object.assign(saved, values);
      const merged = { ...values };
      if (gen !== before || pending.size) {
        pending.forEach((v, k) => {
          if (v === null) delete merged[k];
          else merged[k] = v;
        });
      }
      data = { values: merged, meta: asMap(res.meta) };
      emit(null);
    },
    async clear() {
      gen += 1;
      clearTimeout(timer);
      pending.clear();
      if (inflight) await inflight.catch(() => {});
      const res = await api(`${base}/values`, { method: 'DELETE' });
      data = { values: {}, meta: {} };
      Object.keys(saved).forEach((k) => delete saved[k]);
      busy();
      emit(null);
      return res;
    },
    async deletePage() {
      clearTimeout(timer);
      pending.clear();
      if (inflight) await inflight.catch(() => {});
      const res = await api(base, { method: 'DELETE' });
      busy();
      return res;
    },
    download(markdown, filename) {
      const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }));
      const a = el('a');
      a.href = url;
      a.download = filename;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    copyAll() {
      return copyFromApi(`${base}/export`, { before: flush });
    },
    afterImport: null,
    importFields: null,
    beforeImport: null,
    openImport() {
      openImport(this);
    },
    importUrl: `${base}/import`,
    importMax: Number(main.dataset.importMax) || 1000000,
  };
  return self;
}

// Импорт Markdown страницы: разбирает сервер (формат у каждой страницы свой), окно показывает предпросмотр. Новое добавляется,
// уже заполненное с другим значением заменяется только с отметкой «Заменить» (по правилу импорта проекта: без явного
// подтверждения существующее не меняется). Ничего не пишется, пока не нажата «Импортировать». С «Заменить» запись уходит
// вместе с отпечатком предпросмотра (token): если данные успели измениться, сервер откажет; старые значения заменённых
// полей сервер возвращает .md-копией, окно сразу сохраняет её файлом.
function openImport(tool) {
  if (tool.beforeImport && !tool.beforeImport()) return;
  const unit = IMPORT_UNITS[tool.type] ?? ['поле', 'поля', 'полей'];
  const { dialog, body, foot } = customDialog('Импорт из Markdown', { wide: true });
  dialog.classList.add('dialog--import');

  const source = el('label', 'field');
  source.append(el('span', 'field__label', 'Markdown'));
  const area = el('textarea', 'input import__text');
  area.rows = 9;
  area.spellcheck = false;
  area.autocomplete = 'off';
  area.placeholder = 'Вставь текст или выбери файл .md';
  area.setAttribute('aria-describedby', 'tool-import-hint');
  source.append(area);

  const fileRow = el('div', 'tool-file');
  const file = el('input', 'sr');
  file.type = 'file';
  file.accept = '.md,.markdown,.txt,text/markdown,text/plain';
  file.id = 'tool-import-file';
  const fileBtn = el('label', 'btn btn--soft btn--sm', 'Выбрать файл');
  fileBtn.htmlFor = file.id;
  const fileName = el('span', 'tool-file__n');
  fileRow.append(file, fileBtn, fileName);

  const hint = el('p', 'field__hint', IMPORT_HINTS[tool.type] ?? `Импорт добавляет новое. Уже заполненное меняется, только если отметить «Заменить».${IMPORT_HINT_TAIL}`);
  hint.id = 'tool-import-hint';
  const preview = el('div', 'import__preview');
  preview.setAttribute('aria-live', 'polite');
  const replace = el('label', 'check-row tool-replace');
  const replaceBox = el('input', 'check');
  replaceBox.type = 'checkbox';
  const replaceText = el('span');
  replace.append(replaceBox, replaceText);
  replace.hidden = true;
  const message = el('p', 'form-msg');
  message.setAttribute('role', 'alert');
  message.hidden = true;
  body.append(source, fileRow, hint, preview, replace, message);

  const cancel = button('Отменить');
  const go = button('Импортировать', 'primary');
  go.disabled = true;
  foot.append(cancel, go);
  cancel.addEventListener('click', () => dialog.close());

  let result = null;
  let timer = 0;
  let serial = 0;
  let busy = false;

  const tooLong = () => {
    const max = tool.importMax;
    return area.value.length > max && [...area.value].length > max;
  };
  const ready = () => {
    if (!result || busy || result.blocked || tooLong()) return false;
    return result.add > 0 || result.fill > 0 || (replaceBox.checked && result.change > 0);
  };
  const refresh = () => {
    go.disabled = !ready();
  };

  const paint = () => {
    preview.replaceChildren();
    replace.hidden = true;
    if (!area.value.trim()) {
      result = null;
      preview.append(el('p', 'import__empty', 'Здесь появится предпросмотр: что добавится, что уже есть и что не так.'));
      refresh();
      return;
    }
    if (!result) return;
    const p = el('p', 'import__summary');
    if (result.blocked) {
      p.textContent = 'Импортировать пока нельзя: исправь отмеченное ниже.';
    } else {
      const parts = [`добавится ${count(result.add, ...unit)}`];
      if (result.fill) parts.push(`дополнятся описания: ${count(result.fill, 'шаг', 'шага', 'шагов')}`);
      if (result.change) parts.push(`отличается от текущего ${count(result.change, ...unit)}`);
      if (result.same) parts.push(`совпадает ${count(result.same, ...unit)}`);
      if (result.keep) parts.push(`не тронется ${count(result.keep, ...unit)}, уже заполненных на странице`);
      p.append(el('strong', '', 'В тексте: '), document.createTextNode(`${parts.join(', ')}.`));
    }
    preview.append(p);
    if (result.errors.length) preview.append(messages('Нужно исправить', result.errors, 'error'));
    if (result.warnings.length) preview.append(messages('Будет пропущено', result.warnings, 'warn'));
    if (result.add_list.length) preview.append(diff('Добавится', result.add_list, result.add, false));
    if (result.fills?.length) preview.append(diff('Дополнятся описания', result.fills, result.fill, false));
    if (result.chg_list.length) preview.append(diff('Уже заполнено, в тексте другое', result.chg_list, result.change, true));
    if (result.change && !result.blocked) {
      replace.hidden = false;
      replaceText.textContent = `Заменить уже заполненное значениями из текста (${count(result.change, ...unit)}); старые значения сохранятся файлом`;
    }
    refresh();
  };

  const check = async () => {
    const mine = ++serial;
    message.hidden = true;
    if (!area.value.trim()) {
      paint();
      return;
    }
    if (tooLong()) {
      result = null;
      message.textContent = `Текст слишком длинный: не больше ${tool.importMax.toLocaleString('ru-RU')} знаков. Раздели его на части.`;
      message.hidden = false;
      paint();
      return;
    }
    try {
      await tool.flush();
      if (mine !== serial) return;
      const res = await api(tool.importUrl, { method: 'POST', body: { markdown: area.value } });
      if (mine !== serial) return;
      result = res;
    } catch (err) {
      if (mine !== serial) return;
      result = null;
      message.textContent = err.message;
      message.hidden = false;
    }
    paint();
  };
  const schedule = () => {
    result = null;
    go.disabled = true;
    clearTimeout(timer);
    timer = setTimeout(check, 350);
  };

  area.addEventListener('input', schedule);
  replaceBox.addEventListener('change', refresh);
  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    if (!f) return;
    // В UTF-8 знак занимает до четырёх байт: файл больше этого предела заведомо длиннее допустимого текста.
    if (f.size > tool.importMax * 4) {
      message.textContent = `Файл слишком большой: в тексте не больше ${tool.importMax.toLocaleString('ru-RU')} знаков.`;
      message.hidden = false;
      return;
    }
    fileName.textContent = f.name;
    area.value = await f.text();
    schedule();
  });

  go.addEventListener('click', async () => {
    if (!ready()) return;
    busy = true;
    go.disabled = true;
    go.textContent = 'Импортирую…';
    message.hidden = true;
    try {
      await tool.flush();
      const res = await api(tool.importUrl, { method: 'POST', body: { markdown: area.value, apply: true, overwrite: replaceBox.checked, token: result.token } });
      const parts = [];
      if (res.added) parts.push(`добавлено ${count(res.added, ...unit)}`);
      if (res.filled) parts.push(`дополнены описания: ${count(res.filled, 'шаг', 'шага', 'шагов')}`);
      if (res.changed) parts.push(`заменено ${count(res.changed, ...unit)}`);
      if (res.skipped) parts.push(`не тронуто ${count(res.skipped, ...unit)}`);
      if (res.kept) parts.push(`оставлено заполненных на странице ${count(res.kept, ...unit)}`);
      if (res.backup) tool.download(res.backup.markdown, res.backup.filename);
      try {
        await tool.reload();
        await tool.afterImport?.();
      } catch (err) {
        dialog.close();
        toast(err.message || 'Импорт выполнен, но страницу не удалось обновить. Обнови её вручную.', 'error');
        return;
      }
      dialog.close();
      toast(`Импорт: ${parts.join(', ') || 'нового нет'}.${res.backup ? ` Старые значения сохранены в файле ${res.backup.filename}.` : ''}`);
    } catch (err) {
      busy = false;
      go.textContent = 'Импортировать';
      message.textContent = err.message;
      message.hidden = false;
      check();
    }
  });

  paint();
  dialog.showModal();
  area.focus();
}

function messages(title, list, kind) {
  const box = el('div', `import__msgs import__msgs--${kind}`);
  box.append(el('h3', 'import__msgs-title', `${title} (${list.length})`));
  const ul = el('ul');
  list.forEach((m) => ul.append(el('li', '', m)));
  box.append(ul);
  return box;
}

function diff(title, rows, total, withOld) {
  const box = el('div', 'import__tree');
  box.append(el('h3', 'import__msgs-title', `${title} (${total})`));
  const wrap = el('div', 'tool-diff');
  const table = el('table');
  const head = el('tr');
  ['Ключ', ...(withOld ? ['Сейчас', 'В тексте'] : ['Значение'])].forEach((t) => {
    const th = el('th', '', t);
    th.scope = 'col';
    head.append(th);
  });
  table.append(el('thead'));
  table.tHead.append(head);
  const tbody = el('tbody');
  rows.forEach((r) => {
    const tr = el('tr');
    tr.append(el('td', 'tool-diff__k', r.key));
    if (withOld) tr.append(el('td', '', r.old ?? ''));
    tr.append(el('td', '', r.value));
    tbody.append(tr);
  });
  table.append(tbody);
  wrap.append(table);
  box.append(wrap);
  if (total > rows.length) box.append(el('p', 'import__empty', `…и ещё ${total - rows.length}.`));
  return box;
}
