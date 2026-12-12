import { config } from '../api.js';
import { toast, flash } from '../toast.js';
import { customDialog, confirmDialog, button } from '../dialog.js';
import { el } from '../text.js';
import { parseGoogleUrl, googleKindMeta } from '../google-url.js';
import { iconPicker } from './tool-icon.js';

export function init(tool) {
  const root = document.querySelector('[data-gpage]');
  if (!root) return;

  const emptyEl = root.querySelector('[data-gpage-empty]');
  const stageEl = root.querySelector('[data-gpage-stage]');
  const modeGroup = document.querySelector('[data-gpage-mode-group]');
  const modeBtns = [...document.querySelectorAll('[data-gpage-mode]')];
  const openLink = document.querySelector('[data-gpage-open]');

  let currentSrc = '';

  const getMode = () => (tool.get('cfg.mode') === 'edit' ? 'edit' : 'preview');

  function syncUi() {
    const rawUrl = tool.get('cfg.url') || '';
    const parsed = parseGoogleUrl(rawUrl);
    const mode = getMode();

    root.dataset.mode = mode;
    modeBtns.forEach((b) => {
      const isEdit = b.dataset.gpageMode === 'edit';
      b.setAttribute('aria-pressed', String(b.dataset.gpageMode === mode));
      b.disabled = !parsed || (isEdit && parsed.published);
      if (isEdit && parsed?.published) {
        b.title = 'Опубликованная ссылка открывается только в режиме просмотра';
      } else {
        b.removeAttribute('title');
      }
    });
    if (modeGroup) modeGroup.hidden = !parsed;

    if (!parsed) {
      if (emptyEl) emptyEl.hidden = false;
      if (stageEl) {
        stageEl.hidden = true;
        stageEl.replaceChildren();
      }
      if (openLink) openLink.hidden = true;
      currentSrc = '';
      return;
    }

    if (emptyEl) emptyEl.hidden = true;
    if (stageEl) stageEl.hidden = false;
    if (openLink) {
      openLink.href = parsed.url;
      openLink.hidden = false;
    }

    const nextSrc = mode === 'edit' && !parsed.published ? parsed.embedEdit : parsed.embedPreview;
    if (nextSrc !== currentSrc) {
      currentSrc = nextSrc;
      const iframe = document.createElement('iframe');
      iframe.className = 'gpage__frame';
      iframe.src = nextSrc;
      iframe.referrerPolicy = 'no-referrer';
      iframe.allowFullscreen = true;
      const meta = googleKindMeta(parsed.kind);
      iframe.title = tool.get('cfg.title') || tool.get('cfg.tab') || meta.label;
      stageEl.replaceChildren(iframe);
    }
  }

  function openUrlDialog() {
    const { dialog, form, body, foot } = customDialog('Ссылка на Google Документ');
    const field = el('label', 'field');
    field.append(el('span', 'field__label', 'Ссылка docs.google.com'));
    const input = el('input', 'input');
    input.type = 'url';
    input.value = tool.get('cfg.url') || '';
    input.placeholder = 'https://docs.google.com/spreadsheets/d/...';
    input.maxLength = 2000;
    const hint = el('p', 'field__hint', 'Поддерживаются Google Документы, Таблицы и Презентации (обычные и опубликованные ссылки).');
    field.append(input, hint);
    body.append(field);

    const syncHint = () => {
      const val = input.value.trim();
      if (!val) {
        hint.textContent = 'Поддерживаются Google Документы, Таблицы и Презентации.';
        return;
      }
      const p = parseGoogleUrl(val);
      if (p) {
        hint.textContent = `Распознано: ${googleKindMeta(p.kind).label}${p.published ? ' (опубликованная)' : ''}.`;
      } else {
        hint.textContent = 'Нужна ссылка вида https://docs.google.com/document/d/… или /spreadsheets/d/…';
      }
    };
    input.addEventListener('input', syncHint);
    syncHint();

    const cancel = button('Отменить');
    const save = button('Сохранить', 'primary', 'submit');
    cancel.addEventListener('click', () => dialog.close());
    foot.append(cancel, save);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const val = input.value.trim();
      if (val && !parseGoogleUrl(val)) {
        toast('Вставь корректную ссылку docs.google.com.', 'error');
        input.focus();
        return;
      }
      save.disabled = true;
      tool.set('cfg.url', val || null);
      const ok = await tool.flush();
      if (ok) {
        dialog.close();
        syncUi();
        toast(val ? 'Ссылка обновлена.' : 'Ссылка очищена.');
      } else {
        save.disabled = false;
      }
    });

    dialog.showModal();
    input.focus();
    input.select();
  }

  function openSettingsDialog() {
    const { dialog, form, body, foot } = customDialog('Настройки вкладки');
    const titleField = el('label', 'field');
    titleField.append(el('span', 'field__label', 'Название вкладки'));
    const titleInput = el('input', 'input');
    titleInput.type = 'text';
    titleInput.maxLength = 30;
    titleInput.value = tool.get('cfg.tab') || tool.get('cfg.title') || '';
    titleInput.placeholder = 'Google Документ';
    titleField.append(titleInput);

    let chosenIcon = tool.get('cfg.icon') || 'doc';
    const iconWrap = el('div', 'field');
    iconWrap.append(el('span', 'field__label', 'Значок'));
    iconWrap.append(iconPicker(chosenIcon, (name) => { chosenIcon = name; }, 'Значок вкладки'));

    const dangerWrap = el('div', 'field');
    const delBtn = button('Удалить вкладку', 'danger');
    delBtn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Удалить вкладку?',
        text: 'Вкладка будет удалена из проекта. Сам файл в Google останется нетронутым.',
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
    dangerWrap.append(delBtn);

    body.append(titleField, iconWrap, dangerWrap);

    const cancel = button('Отменить');
    const save = button('Сохранить', 'primary', 'submit');
    cancel.addEventListener('click', () => dialog.close());
    foot.append(cancel, save);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      save.disabled = true;
      const nextTitle = titleInput.value.trim();
      tool.set('cfg.tab', nextTitle || null);
      tool.set('cfg.title', nextTitle || null);
      tool.set('cfg.icon', chosenIcon || null);
      const ok = await tool.flush();
      if (ok) {
        const tabSpan = document.querySelector(`[data-tool-tab="${CSS.escape(tool.key)}"] > span`);
        if (tabSpan) tabSpan.textContent = nextTitle || 'Google Документ';
        const tabIcon = document.querySelector(`[data-tool-tab="${CSS.escape(tool.key)}"] use`);
        if (tabIcon && chosenIcon) tabIcon.setAttribute('href', `#i-${chosenIcon}`);
        dialog.close();
        toast('Настройки сохранены.');
      } else {
        save.disabled = false;
      }
    });

    dialog.showModal();
  }

  modeBtns.forEach((b) => {
    b.addEventListener('click', async () => {
      const mode = b.dataset.gpageMode === 'edit' ? 'edit' : 'preview';
      if (mode === getMode()) return;
      tool.set('cfg.mode', mode);
      syncUi();
      await tool.flush();
    });
  });

  document.querySelectorAll('[data-gpage-set-url]').forEach((btn) => {
    btn.addEventListener('click', openUrlDialog);
  });
  document.querySelector('[data-gpage-settings]')?.addEventListener('click', openSettingsDialog);

  syncUi();
}
