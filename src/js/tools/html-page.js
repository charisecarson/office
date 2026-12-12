import { api, config } from '../api.js';
import { toast, flash } from '../toast.js';
import { customDialog, confirmDialog, button } from '../dialog.js';
import { el } from '../text.js';
import { iconPicker } from './tool-icon.js';

const MAX_HTML_CHARS = 3145728;
const MAX_STATE_CHARS = 1048576;

function makeToken() {
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}

export function init(tool) {
  const root = document.querySelector('[data-hpage]');
  if (!root) return;

  const emptyEl = root.querySelector('[data-hpage-empty]');
  const stageEl = root.querySelector('[data-hpage-stage]');
  const fbarEl = root.querySelector('[data-hpage-fbar]');
  const ftitleEl = root.querySelector('[data-hpage-ftitle]');
  const exitBtn = root.querySelector('[data-hpage-exit]');
  const fullBtn = document.querySelector('[data-hpage-full]');
  const sandboxBase = root.dataset.sandboxUrl || '';

  let frame = null;
  let frameToken = '';
  let cachedHtml = null;
  let isFull = false;

  const isPersist = () => tool.get('cfg.persist') === '1';
  const hasHtml = () => Number(tool.get('_html_len') || 0) > 0 || Boolean(cachedHtml && cachedHtml.trim());

  function setFullscreen(next) {
    const want = Boolean(next) && hasHtml();
    if (want === isFull) return;
    isFull = want;
    root.classList.toggle('is-full', isFull);
    if (fbarEl) fbarEl.hidden = !isFull;
    if (fullBtn) fullBtn.setAttribute('aria-pressed', String(isFull));
    document.body.classList.toggle('lock', isFull);
    if (isFull) exitBtn?.focus();
    else fullBtn?.focus();
  }

  function mountFrame() {
    if (!hasHtml()) {
      if (isFull) setFullscreen(false);
      if (emptyEl) emptyEl.hidden = false;
      if (stageEl) {
        stageEl.hidden = true;
        stageEl.replaceChildren();
      }
      if (fullBtn) fullBtn.hidden = true;
      frame = null;
      frameToken = '';
      return;
    }

    if (emptyEl) emptyEl.hidden = true;
    if (stageEl) stageEl.hidden = false;
    if (fullBtn) fullBtn.hidden = false;

    frameToken = makeToken();
    const iframe = document.createElement('iframe');
    iframe.className = 'hpage__frame';
    iframe.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals allow-downloads');
    iframe.referrerPolicy = 'no-referrer';
    iframe.title = tool.get('cfg.title') || tool.get('cfg.tab') || 'Своя страница';
    const sep = sandboxBase.includes('?') ? '&' : '?';
    iframe.src = `${sandboxBase}${sep}t=${encodeURIComponent(frameToken)}&v=${Date.now()}`;
    stageEl.replaceChildren(iframe);
    frame = iframe;
  }

  // Мост window.officeState (postMessage <-> БД проекта tool_values['page.state'])
  window.addEventListener('message', async (e) => {
    if (!frame || e.source !== frame.contentWindow) return;
    const d = e.data;
    if (!d || d.channel !== 'office-sandbox' || d.token !== frameToken) return;

    const reply = (ok, payload, error = '') => {
      if (!frame?.contentWindow) return;
      frame.contentWindow.postMessage(
        { channel: 'office-sandbox', token: frameToken, id: d.id, ok, payload, error },
        '*',
      );
    };

    if (d.type === 'state:load') {
      const raw = tool.get('page.state') || '';
      if (!raw) {
        reply(true, null);
        return;
      }
      try {
        reply(true, JSON.parse(raw));
      } catch {
        reply(true, null);
      }
      return;
    }

    if (d.type === 'state:save') {
      if (!isPersist()) {
        reply(false, null, 'Сохранение состояния в БД выключено для этой вкладки.');
        return;
      }
      let serialized = '';
      try {
        serialized = JSON.stringify(d.payload ?? null);
      } catch {
        reply(false, null, 'Состояние должно быть сериализуемым в JSON.');
        return;
      }
      if (serialized.length > MAX_STATE_CHARS) {
        reply(false, null, 'Состояние превышает лимит 1 МБ.');
        return;
      }
      tool.set('page.state', serialized);
      const ok = await tool.flush();
      if (ok) reply(true, true);
      else reply(false, null, 'Не удалось сохранить состояние в базу.');
      return;
    }

    if (d.type === 'state:clear') {
      if (!isPersist()) {
        reply(false, null, 'Сохранение состояния в БД выключено для этой вкладки.');
        return;
      }
      tool.set('page.state', null);
      const ok = await tool.flush();
      if (ok) reply(true, true);
      else reply(false, null, 'Не удалось очистить состояние.');
    }
  });

  async function ensureHtmlLoaded() {
    if (cachedHtml !== null) return cachedHtml;
    try {
      const res = await api(`/projects/${tool.projectId}/tools/${tool.key}/values`);
      cachedHtml = res?.values?.['page.html'] ?? '';
      return cachedHtml;
    } catch (err) {
      toast(err.message, 'error');
      return '';
    }
  }

  async function openCodeDialog() {
    const { dialog, form, body, foot } = customDialog('Код страницы (HTML + CSS + JS)');
    dialog.classList.add('hpage-dlg');

    const fileRow = el('div', 'hpage-dlg__file');
    const uploadBtn = button('Загрузить .html файл', 'raised');
    const fileInput = el('input');
    fileInput.type = 'file';
    fileInput.accept = '.html,.htm,text/html';
    fileInput.hidden = true;
    const fileMeta = el('span', 'field__hint', tool.get('cfg.filename') ? `Файл: ${tool.get('cfg.filename')}` : 'До 3 МБ');
    fileRow.append(uploadBtn, fileInput, fileMeta);

    const codeWrap = el('label', 'field');
    const codeLabelRow = el('span', 'field__label', 'Исходный код');
    const area = el('textarea', 'input hpage-dlg__code');
    area.rows = 16;
    area.spellcheck = false;
    area.placeholder = '<!doctype html>\n<html>\n  <head>...</head>\n  <body>...</body>\n</html>';
    const sizeHint = el('p', 'field__hint', 'Загружаю код…');
    codeWrap.append(codeLabelRow, area, sizeHint);

    let chosenFilename = tool.get('cfg.filename') || '';

    const updateSize = () => {
      const len = area.value.length;
      const pct = Math.round((len / MAX_HTML_CHARS) * 100);
      sizeHint.textContent = `Размер: ${formatSize(len)} из 3 МБ (${pct}%). Поддерживаются Google Fonts и популярные CDN (jsDelivr, unpkg, cdnjs, Tailwind CDN).`;
      sizeHint.classList.toggle('is-err', len > MAX_HTML_CHARS);
    };

    uploadBtn.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', async () => {
      const [file] = fileInput.files;
      if (!file) return;
      if (file.size > MAX_HTML_CHARS) {
        toast('Файл больше 3 МБ.', 'error');
        fileInput.value = '';
        return;
      }
      try {
        const text = await file.text();
        area.value = text;
        chosenFilename = file.name;
        fileMeta.textContent = `Файл: ${file.name} (${formatSize(file.size)})`;
        updateSize();
      } catch {
        toast('Не удалось прочитать файл.', 'error');
      }
    });
    area.addEventListener('input', updateSize);

    body.append(fileRow, codeWrap);

    const cancel = button('Отменить');
    const save = button('Сохранить и запустить', 'primary', 'submit');
    cancel.addEventListener('click', () => dialog.close());
    foot.append(cancel, save);

    dialog.showModal();
    save.disabled = true;
    area.disabled = true;
    const current = await ensureHtmlLoaded();
    area.value = current;
    area.disabled = false;
    save.disabled = false;
    updateSize();
    area.focus();

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (area.value.length > MAX_HTML_CHARS) {
        toast('Код страницы больше 3 МБ. Сократи его.', 'error');
        return;
      }
      save.disabled = true;
      try {
        const nextHtml = area.value;
        await api(`/projects/${tool.projectId}/tools/${tool.key}/values`, {
          method: 'PATCH',
          body: {
            values: {
              'page.html': nextHtml || null,
              'cfg.filename': chosenFilename || null,
            },
          },
        });
        cachedHtml = nextHtml;
        tool.values._html_len = String(nextHtml.length);
        tool.values['cfg.filename'] = chosenFilename;
        dialog.close();
        mountFrame();
        toast('Код страницы сохранён.');
      } catch (err) {
        save.disabled = false;
        toast(err.message, 'error');
      }
    });
  }

  function openSettingsDialog() {
    const { dialog, form, body, foot } = customDialog('Настройки вкладки');

    const titleField = el('label', 'field');
    titleField.append(el('span', 'field__label', 'Название вкладки'));
    const titleInput = el('input', 'input');
    titleInput.type = 'text';
    titleInput.value = tool.get('cfg.tab') || tool.get('cfg.title') || '';
    titleInput.placeholder = 'Своя страница';
    titleField.append(titleInput);

    let chosenIcon = tool.get('cfg.icon') || 'code';
    const iconWrap = el('div', 'field');
    iconWrap.append(el('span', 'field__label', 'Значок'));
    iconWrap.append(iconPicker(chosenIcon, (name) => { chosenIcon = name; }, 'Значок вкладки'));

    const persistLabel = el('label', 'check-row');
    const persistBox = el('input');
    persistBox.type = 'checkbox';
    persistBox.checked = isPersist();
    persistLabel.append(persistBox, el('span', '', 'Сохранять состояние страницы в БД проекта (window.officeState)'));
    const persistHint = el('p', 'field__hint', 'Внутри кода доступны await window.officeState.load() и await window.officeState.save(data) — до 1 МБ JSON.');

    const stateRaw = tool.get('page.state') || '';
    const stateActions = el('div', 'hpage-dlg__state');
    if (stateRaw) {
      const clearBtn = button(`Очистить сохранённое состояние (${formatSize(stateRaw.length)})`);
      clearBtn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Очистить состояние?',
          text: 'Сохранённые в БД данные этой страницы будут удалены. Сам HTML-код останется.',
          ok: 'Очистить',
          danger: true,
        });
        if (!ok) return;
        tool.set('page.state', null);
        if (await tool.flush()) {
          clearBtn.remove();
          mountFrame();
          toast('Состояние очищено.');
        }
      });
      stateActions.append(clearBtn);
    }

    const delWrap = el('div', 'field');
    const delBtn = button('Удалить вкладку', 'danger');
    delBtn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Удалить вкладку?',
        text: 'Вкладка, её HTML-код и сохранённое состояние будут удалены без возможности вернуть.',
        ok: 'Удалить',
        danger: true,
      });
      if (!ok) return;
      try {
        await tool.deletePage();
        dialog.close();
        flash('Вкладка удалена.');
        location.assign(`${config.home}project/${tool.projectId}/`);
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    delWrap.append(delBtn);

    body.append(titleField, iconWrap, persistLabel, persistHint, ...(stateRaw ? [stateActions] : []), delWrap);

    const cancel = button('Отменить');
    const save = button('Сохранить', 'primary', 'submit');
    cancel.addEventListener('click', () => dialog.close());
    foot.append(cancel, save);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      save.disabled = true;
      const nextTitle = titleInput.value.trim();
      const nextPersist = persistBox.checked ? '1' : '0';
      const persistChanged = nextPersist !== (tool.get('cfg.persist') || '0');
      tool.set('cfg.tab', nextTitle || null);
      tool.set('cfg.title', nextTitle || null);
      tool.set('cfg.icon', chosenIcon || null);
      tool.set('cfg.persist', nextPersist);
      const ok = await tool.flush();
      if (ok) {
        const displayTitle = nextTitle || 'Своя страница';
        const tabSpan = document.querySelector(`[data-tool-tab="${CSS.escape(tool.key)}"] > span`);
        if (tabSpan) tabSpan.textContent = displayTitle;
        const tabIcon = document.querySelector(`[data-tool-tab="${CSS.escape(tool.key)}"] use`);
        if (tabIcon && chosenIcon) tabIcon.setAttribute('href', `#i-${chosenIcon}`);
        if (ftitleEl) ftitleEl.textContent = displayTitle;
        root.dataset.persist = nextPersist;
        if (persistChanged && hasHtml()) mountFrame();
        dialog.close();
        toast('Настройки сохранены.');
      } else {
        save.disabled = false;
      }
    });

    dialog.showModal();
  }

  document.querySelectorAll('[data-hpage-edit-code]').forEach((btn) => {
    btn.addEventListener('click', openCodeDialog);
  });
  document.querySelectorAll('[data-hpage-reload]').forEach((btn) => {
    btn.addEventListener('click', () => {
      mountFrame();
      toast('Страница обновлена.');
    });
  });
  document.querySelector('[data-hpage-settings]')?.addEventListener('click', openSettingsDialog);
  fullBtn?.addEventListener('click', () => setFullscreen(!isFull));
  exitBtn?.addEventListener('click', () => setFullscreen(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isFull && !document.querySelector('dialog[open]')) {
      setFullscreen(false);
    }
  });

  mountFrame();
}
