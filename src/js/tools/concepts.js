// Страница «Промты и концепты»:
// 1) Общие промпты (перетаскивание, карточки в стиле «Стены», широкое окно правки) + «Уже использовано» и «Памятка» с редактором
// 2) Таблица типажей психологов (Вариант Б: клик по всей строке, форматы Мини/Медиум, дата продажи, rich-text заметки)
// 3) Статистика внизу (итоги, разбивка Мини / Медиум, воронка статусов, типажи без сайта)
// 4) Настройки: название/значок, статусы воронки, гибкие доп. поля для типажа и концепта.

import Sortable from 'sortablejs/modular/sortable.core.esm.js';
import { toast } from '../toast.js';
import { customDialog, confirmDialog, button } from '../dialog.js';
import { el, icon } from '../text.js';
import { linkEl, safeUrl } from '../tool-link.js';
import { enhanceSelect } from '../selectpop.js';
import { renderRich, unescapeRichHtml } from './goal-path-rich.js';
import { iconPicker, paintTabIcon } from './tool-icon.js';
import {
  ARCH_MAX,
  COLORS,
  CONCEPT_KINDS,
  CONCEPT_KIND_LABEL,
  FIELD_SCOPES,
  FIELD_TYPES,
  FLD_MAX,
  ITEM_MAX,
  PRM_MAX,
  STATUSES_MAX,
  STATUS_ROLES,
  allTags,
  archetypeCounts,
  computeStats,
  filterArchetypes,
  formatFieldValue,
  itemsByArchetype,
  normalizeUrlInput,
  parseState,
  statusMap,
  stripHtml,
  toEditorHtml,
  todayIso,
  uid,
} from './concepts-lib.js';

const DEFAULT_TAB = 'Промты и концепты';

async function copyClipboard(text, okMsg = 'Скопировано') {
  const val = String(text ?? '');
  if (!val.trim()) {
    toast('Нечего копировать: текст пустой.');
    return;
  }
  try {
    await navigator.clipboard.writeText(val);
    toast(okMsg);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = val;
    ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
    document.body.append(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    toast(ok ? okMsg : 'Не удалось скопировать, выдели текст вручную.', ok ? 'ok' : 'error');
  }
}

function makeIconBtn(iconName, label, onClick, extraClass = '') {
  const b = el('button', `wl-ib ${extraClass}`.trim());
  b.type = 'button';
  b.setAttribute('aria-label', label);
  b.title = label;
  b.append(icon(iconName, 'icon--sm'));
  b.addEventListener('click', onClick);
  return b;
}

function parseTagsString(raw) {
  return String(raw || '')
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .filter((v, i, arr) => arr.indexOf(v) === i)
    .slice(0, 15);
}

function colorStyle(colorToken) {
  const map = {
    rose: 'color-mix(in srgb, var(--red) 62%, var(--pj-5))',
    sky: 'color-mix(in srgb, var(--pj-2) 65%, var(--pj-6))',
    olive: 'color-mix(in srgb, var(--pj-3) 68%, var(--pj-4))',
  };
  return map[colorToken] || `var(--${colorToken || 'ink-3'})`;
}

// Сегментированный переключатель в стиле сайта (.seg-cols / .seg-cols__i).
function makeSegmented(name, options, current, onChange, ariaLabel = '') {
  const box = el('div', 'seg-cols cp-seg');
  box.setAttribute('role', 'radiogroup');
  if (ariaLabel) box.setAttribute('aria-label', ariaLabel);
  for (const [val, label] of options) {
    const lbl = el('label', 'seg-cols__i');
    const inp = el('input', 'sr');
    inp.type = 'radio';
    inp.name = name;
    inp.value = val;
    inp.checked = val === current;
    inp.addEventListener('change', () => {
      if (inp.checked) onChange(val);
    });
    lbl.append(inp, document.createTextNode(label));
    box.append(lbl);
  }
  return box;
}

// Монтирование встроенного редактора форматирования (light-режим, как в «Стене»).
function createRichField(initialHtml, { label, onChange, onSubmit } = {}) {
  const wrap = el('div', 'gn-ed cp-ed');
  const bar = el('div', 'gn-ed__tb cp-ed__bar');
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', `Форматирование: ${label || 'текст'}`);
  const body = el('div', 'gn-ed__b cp-ed__body', 'Загружаю редактор…');
  wrap.append(bar, body);

  const slot = { ed: null, failed: false, destroyed: false };
  const html = toEditorHtml(unescapeRichHtml(initialHtml || ''));

  import('../editor/editor.js')
    .then((m) => {
      if (slot.destroyed) return;
      body.replaceChildren();
      body.classList.remove('gn-ed__b');
      slot.ed = m.mountEditor(body, {
        light: true,
        toolbarHost: bar,
        html,
        label: label || 'Текст',
        onChange: onChange ? () => onChange(slot.ed.isEmpty() ? '' : slot.ed.html()) : undefined,
        onSubmit,
      });
      wrap.classList.add('is-live');
    })
    .catch(() => {
      slot.failed = true;
      body.replaceChildren(el('p', 'cp-muted', 'Редактор не загрузился. Обнови страницу.'));
    });

  return {
    node: wrap,
    get: () => {
      if (!slot.ed) return html;
      return slot.ed.isEmpty() ? '' : slot.ed.html();
    },
    destroy: () => {
      slot.destroyed = true;
      try {
        slot.ed?.destroy?.();
      } catch {
        // ignore
      }
      slot.ed = null;
    },
  };
}

export function init(tool) {
  const root = tool.main.querySelector('[data-cp-root]');
  if (!root) return;

  let state = parseState(tool.values);
  const openPrompts = new Set();
  const openArchs = new Set();
  const filters = { q: '', mode: 'all', kind: 'all', tag: '', cf: {} };
  let usedOpen = false;
  let memoOpen = false;
  let activePromptSortable = null;
  const pageEditors = [];

  const cleanupPageEditors = () => {
    while (pageEditors.length) {
      pageEditors.pop().destroy();
    }
    if (activePromptSortable) {
      activePromptSortable.destroy();
      activePromptSortable = null;
    }
  };

  const saveJson = (key, obj, opts) => tool.set(key, JSON.stringify(obj), opts);

  const syncTitleDom = () => {
    const tabText = state.cfg.tab || DEFAULT_TAB;
    const tabLink = document.querySelector(`[data-tool-tab="${tool.key}"]`);
    if (tabLink) {
      const span = tabLink.querySelector('span');
      if (span) span.textContent = tabText;
    }
    paintTabIcon(tool.key, state.cfg.icon);
  };

  const settingsBtn = tool.main.querySelector('[data-cp-settings]');
  if (settingsBtn) {
    settingsBtn.addEventListener('click', () => openSettingsDialog());
  }

  // ---------- Диалоги редактирования ----------

  function openPromptDialog(existing = null) {
    const isNew = !existing;
    if (isNew && state.prompts.length >= PRM_MAX) {
      toast(`Достигнут предел общих промптов (${PRM_MAX}).`, 'error');
      return;
    }
    const { dialog, form, body, foot } = customDialog(isNew ? 'Новый общий промпт' : 'Редактировать промпт', true);
    dialog.classList.add('cp-dlg-wide');

    const fName = el('label', 'field');
    fName.append(el('span', 'field__label', 'Название'));
    const inName = el('input', 'input');
    inName.type = 'text';
    inName.required = true;
    inName.maxLength = 120;
    inName.placeholder = 'Например: Базовый промпт для лендинга';
    inName.value = existing?.n || '';
    fName.append(inName);

    const fHint = el('label', 'field');
    fHint.append(el('span', 'field__label', 'Короткое пояснение (необязательно)'));
    const inHint = el('input', 'input');
    inHint.type = 'text';
    inHint.maxLength = 240;
    inHint.placeholder = 'Когда и как применять этот промпт';
    inHint.value = existing?.h || '';
    fHint.append(inHint);

    const fText = el('label', 'field');
    fText.append(el('span', 'field__label', 'Текст промпта'));
    const inText = el('textarea', 'input cp-ta cp-ta--xl cp-scroll');
    inText.placeholder = 'Вставь текст промпта…';
    inText.value = existing?.t || '';
    fText.append(inText);

    body.append(fName, fHint, fText);

    if (!isNew) {
      const delBtn = button('Удалить', 'danger');
      delBtn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Удалить промпт?',
          text: `Промпт «${existing.n}» будет удалён без восстановления.`,
          ok: 'Удалить',
          danger: true,
        });
        if (!ok) return;
        openPrompts.delete(existing.id);
        tool.set(`prm.${existing.id}`, null, { now: true });
        dialog.close();
        refresh();
      });
      foot.append(delBtn);
    }

    const cancelBtn = button('Отменить', 'ghost');
    cancelBtn.addEventListener('click', () => dialog.close());
    const saveBtn = button(isNew ? 'Добавить' : 'Сохранить', 'primary', 'submit');
    foot.append(cancelBtn, saveBtn);

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const n = inName.value.trim();
      if (!n) return;
      const id = existing ? existing.id : uid('p');
      const o = existing ? existing.o : (state.prompts.length ? Math.max(...state.prompts.map((p) => p.o)) + 1 : 0);
      const payload = { n, o };
      if (inHint.value.trim()) payload.h = inHint.value.trim();
      if (inText.value.trim()) payload.t = inText.value.trim();
      saveJson(`prm.${id}`, payload, { now: true });
      dialog.close();
      refresh();
    });

    dialog.showModal();
    inName.focus();
  }

  function buildCustomFieldsInputs(scope, currentCf = {}) {
    const scoped = state.fields.filter((f) => f.s === scope);
    if (!scoped.length) return { box: null, read: () => ({}) };

    const box = el('div', 'cp-cf-grid');
    const getters = [];

    for (const fld of scoped) {
      const val = currentCf[fld.id];
      const wrap = el('label', 'field');
      wrap.append(el('span', 'field__label', fld.n));

      if (fld.y === 'check') {
        const row = el('label', 'cp-check-row');
        const cb = el('input', 'check');
        cb.type = 'checkbox';
        cb.checked = Boolean(val);
        row.append(cb, el('span', '', fld.n));
        box.append(row);
        getters.push(() => [fld.id, cb.checked ? 1 : null]);
        continue;
      }

      if (fld.y === 'long') {
        const ta = el('textarea', 'input cp-ta cp-scroll');
        ta.value = typeof val === 'string' ? val : '';
        wrap.append(ta);
        box.append(wrap);
        getters.push(() => [fld.id, ta.value.trim() || null]);
        continue;
      }

      if (fld.y === 'select') {
        const sel = el('select', 'input');
        sel.setAttribute('aria-label', fld.n);
        sel.append(new Option('— Не выбрано —', ''));
        for (const opt of fld.v) sel.append(new Option(opt.n, opt.i));
        sel.value = typeof val === 'string' ? val : '';
        wrap.append(sel);
        enhanceSelect(sel);
        box.append(wrap);
        getters.push(() => [fld.id, sel.value || null]);
        continue;
      }

      if (fld.y === 'tags') {
        const picked = new Set(Array.isArray(val) ? val : []);
        const chips = el('div', 'cp-tag-pick');
        for (const opt of fld.v) {
          const b = el('button', 'cp-chip');
          b.type = 'button';
          b.textContent = opt.n;
          b.setAttribute('aria-pressed', String(picked.has(opt.i)));
          b.addEventListener('click', () => {
            if (picked.has(opt.i)) picked.delete(opt.i);
            else picked.add(opt.i);
            b.setAttribute('aria-pressed', String(picked.has(opt.i)));
          });
          chips.append(b);
        }
        const div = el('div', 'field');
        div.append(el('span', 'field__label', fld.n), chips);
        box.append(div);
        getters.push(() => [fld.id, picked.size ? [...picked] : null]);
        continue;
      }

      const inp = el('input', 'input');
      inp.type = fld.y === 'date' ? 'date' : fld.y === 'number' ? 'number' : fld.y === 'link' ? 'url' : 'text';
      if (fld.y === 'number') inp.step = 'any';
      if (fld.y === 'link') inp.placeholder = 'https://…';
      inp.value = val !== undefined && val !== null ? String(val) : '';
      wrap.append(inp);
      box.append(wrap);
      getters.push(() => {
        const v = fld.y === 'link' ? normalizeUrlInput(inp.value) : inp.value.trim();
        return [fld.id, v || null];
      });
    }

    return {
      box,
      read: () => {
        const cf = {};
        for (const get of getters) {
          const [id, v] = get();
          if (v !== null && v !== undefined && v !== '') cf[id] = v;
        }
        return cf;
      },
    };
  }

  function openArchetypeDialog(existing = null) {
    const isNew = !existing;
    if (isNew && state.archetypes.length >= ARCH_MAX) {
      toast(`Достигнут предел типажей (${ARCH_MAX}).`, 'error');
      return;
    }
    const { dialog, form, body, foot } = customDialog(isNew ? 'Новый типаж психолога' : 'Редактировать типаж', true);
    dialog.classList.add('cp-dlg-wide');

    const fName = el('label', 'field');
    fName.append(el('span', 'field__label', 'Название типажа'));
    const inName = el('input', 'input');
    inName.type = 'text';
    inName.required = true;
    inName.maxLength = 120;
    inName.placeholder = 'Например: КПТ, тревога';
    inName.value = existing?.n || '';
    fName.append(inName);

    const fSub = el('label', 'field');
    fSub.append(el('span', 'field__label', 'Короткое описание (подзаголовок)'));
    const inSub = el('input', 'input');
    inSub.type = 'text';
    inSub.maxLength = 240;
    inSub.placeholder = 'Например: Женщина, 33–36 · онлайн · GAD-7 и дыхание';
    inSub.value = existing?.sub || '';
    fSub.append(inSub);

    const rowMeta = el('div', 'cp-form-row');
    const fTags = el('label', 'field');
    fTags.append(el('span', 'field__label', 'Теги (через запятую)'));
    const inTags = el('input', 'input');
    inTags.type = 'text';
    inTags.placeholder = 'Нейтральный, Онлайн, Женщина';
    inTags.value = (existing?.tags || []).join(', ');
    fTags.append(inTags);

    const fRef = el('label', 'field');
    fRef.append(el('span', 'field__label', 'Ссылка на репо / диск с подборкой референсов'));
    const inRef = el('input', 'input');
    inRef.type = 'url';
    inRef.placeholder = 'https://…';
    inRef.value = existing?.ref || '';
    fRef.append(inRef);
    rowMeta.append(fTags, fRef);

    const fBrief = el('label', 'field');
    fBrief.append(el('span', 'field__label', 'Бриф типажа'));
    const inBrief = el('textarea', 'input cp-ta cp-ta--lg cp-scroll');
    inBrief.placeholder = 'Подробное описание персонажа, визуальной идеи и интерактивов…';
    inBrief.value = existing?.brief || '';
    fBrief.append(inBrief);

    const fNote = el('div', 'field');
    fNote.append(el('span', 'field__label', 'Заметка'));
    const noteEditor = createRichField(existing?.note || '', {
      label: 'Заметка по типажу',
      onSubmit: () => form.requestSubmit(),
    });
    fNote.append(noteEditor.node);

    dialog.addEventListener('close', () => noteEditor.destroy());

    body.append(fName, fSub, rowMeta, fBrief, fNote);

    const cfUi = buildCustomFieldsInputs('arch', existing?.cf || {});
    if (cfUi.box) {
      body.append(el('h3', 'cp-subh', 'Дополнительные поля'), cfUi.box);
    }

    if (!isNew) {
      const delBtn = button('Удалить типаж', 'danger');
      delBtn.addEventListener('click', async () => {
        const children = state.items.filter((it) => it.a === existing.id);
        const warn = children.length
          ? `Вместе с типажом «${existing.n}» будут удалены его концепты (${children.length}).`
          : `Типаж «${existing.n}» будет удалён.`;
        const ok = await confirmDialog({ title: 'Удалить типаж?', text: warn, ok: 'Удалить', danger: true });
        if (!ok) return;
        openArchs.delete(existing.id);
        for (const ch of children) tool.set(`item.${ch.id}`, null);
        tool.set(`arch.${existing.id}`, null, { now: true });
        dialog.close();
        refresh();
      });
      foot.append(delBtn);
    }

    const cancelBtn = button('Отменить', 'ghost');
    cancelBtn.addEventListener('click', () => dialog.close());
    const saveBtn = button(isNew ? 'Создать' : 'Сохранить', 'primary', 'submit');
    foot.append(cancelBtn, saveBtn);

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const n = inName.value.trim();
      if (!n) return;
      const refUrl = normalizeUrlInput(inRef.value);
      if (refUrl && !safeUrl(refUrl)) {
        toast('Ссылка на референсы должна начинаться с https:// или http://', 'error');
        return;
      }
      const id = existing ? existing.id : uid('a');
      const o = existing ? existing.o : (state.archetypes.length ? Math.max(...state.archetypes.map((a) => a.o)) + 1 : 0);
      const payload = { n, o };
      if (inSub.value.trim()) payload.sub = inSub.value.trim();
      const tags = parseTagsString(inTags.value);
      if (tags.length) payload.tags = tags;
      if (refUrl) payload.ref = refUrl;
      if (inBrief.value.trim()) payload.brief = inBrief.value.trim();
      const noteHtml = noteEditor.get().trim();
      if (noteHtml) payload.note = noteHtml;
      const cf = cfUi.read();
      if (Object.keys(cf).length) payload.cf = cf;

      saveJson(`arch.${id}`, payload, { now: true });
      if (isNew) openArchs.add(id);
      dialog.close();
      refresh();
    });

    dialog.showModal();
    inName.focus();
  }

  function openConceptDialog(arch, existing = null) {
    const isNew = !existing;
    if (isNew && state.items.length >= ITEM_MAX) {
      toast(`Достигнут предел концептов (${ITEM_MAX}).`, 'error');
      return;
    }
    const stMap = statusMap(state.cfg.statuses);
    const { dialog, form, body, foot } = customDialog(
      isNew ? `Новый концепт — ${arch.n}` : `Концепт — ${arch.n}`,
      true,
    );
    dialog.classList.add('cp-dlg-wide');

    let pickedKind = existing?.k === 'medium' ? 'medium' : 'mini';

    const fName = el('label', 'field');
    fName.append(el('span', 'field__label', 'Название концепта'));
    const inName = el('input', 'input');
    inName.type = 'text';
    inName.required = true;
    inName.maxLength = 120;
    inName.placeholder = 'Например: Светлый минимализм #1';
    inName.value = existing?.n || '';
    fName.append(inName);

    // Формат концепта: Мини / Медиум
    const fKind = el('div', 'field');
    fKind.append(el('span', 'field__label', 'Формат концепта'));
    const kindHint = el('p', 'field__hint cp-kind-hint', CONCEPT_KINDS.find(([id]) => id === pickedKind)?.[2] || '');
    const kindSeg = makeSegmented(
      `cp-kind-${uid('k')}`,
      CONCEPT_KINDS.map(([id, lbl]) => [id, lbl]),
      pickedKind,
      (val) => {
        pickedKind = val;
        kindHint.textContent = CONCEPT_KINDS.find(([id]) => id === val)?.[2] || '';
      },
      'Формат концепта',
    );
    fKind.append(kindSeg, kindHint);

    const row3 = el('div', 'cp-form-row cp-form-row--3');
    const fStatus = el('label', 'field');
    fStatus.append(el('span', 'field__label', 'Статус'));
    const inStatus = el('select', 'input');
    inStatus.setAttribute('aria-label', 'Статус');
    for (const st of state.cfg.statuses) inStatus.append(new Option(st.n, st.id));
    inStatus.value = existing?.st || state.cfg.statuses[0].id;
    fStatus.append(inStatus);
    enhanceSelect(inStatus);

    const fDate = el('label', 'field');
    fDate.append(el('span', 'field__label', 'Дата создания'));
    const inDate = el('input', 'input');
    inDate.type = 'date';
    inDate.value = existing?.d || (isNew ? todayIso() : '');
    fDate.append(inDate);

    const fSoldDate = el('label', 'field');
    fSoldDate.append(el('span', 'field__label', 'Дата продажи'));
    const inSoldDate = el('input', 'input');
    inSoldDate.type = 'date';
    inSoldDate.value = existing?.sd || '';
    fSoldDate.append(inSoldDate);

    inStatus.addEventListener('change', () => {
      if (stMap.get(inStatus.value)?.r === 'sold' && !inSoldDate.value) {
        inSoldDate.value = todayIso();
      }
    });

    row3.append(fStatus, fDate, fSoldDate);

    const fUrl = el('label', 'field');
    fUrl.append(el('span', 'field__label', 'Ссылка на концепт на сайте'));
    const inUrl = el('input', 'input');
    inUrl.type = 'url';
    inUrl.placeholder = 'https://…';
    inUrl.value = existing?.u || '';
    fUrl.append(inUrl);

    const fNote = el('div', 'field');
    fNote.append(el('span', 'field__label', 'Заметка'));
    const noteEditor = createRichField(existing?.note || '', {
      label: 'Заметка по концепту',
      onSubmit: () => form.requestSubmit(),
    });
    fNote.append(noteEditor.node);

    dialog.addEventListener('close', () => noteEditor.destroy());

    body.append(fName, fKind, row3, fUrl, fNote);

    const cfUi = buildCustomFieldsInputs('item', existing?.cf || {});
    if (cfUi.box) {
      body.append(el('h3', 'cp-subh', 'Дополнительные поля'), cfUi.box);
    }

    if (!isNew) {
      const delBtn = button('Удалить концепт', 'danger');
      delBtn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Удалить концепт?',
          text: `Концепт «${existing.n}» будет удалён.`,
          ok: 'Удалить',
          danger: true,
        });
        if (!ok) return;
        tool.set(`item.${existing.id}`, null, { now: true });
        dialog.close();
        refresh();
      });
      foot.append(delBtn);
    }

    const cancelBtn = button('Отменить', 'ghost');
    cancelBtn.addEventListener('click', () => dialog.close());
    const saveBtn = button(isNew ? 'Добавить' : 'Сохранить', 'primary', 'submit');
    foot.append(cancelBtn, saveBtn);

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const n = inName.value.trim();
      if (!n) return;
      const u = normalizeUrlInput(inUrl.value);
      if (u && !safeUrl(u)) {
        toast('Ссылка на сайт должна начинаться с https:// или http://', 'error');
        return;
      }
      const id = existing ? existing.id : uid('c');
      const siblings = state.items.filter((it) => it.a === arch.id);
      const o = existing ? existing.o : (siblings.length ? Math.max(...siblings.map((x) => x.o)) + 1 : 0);
      const stVal = inStatus.value || state.cfg.statuses[0].id;
      const payload = { a: arch.id, n, k: pickedKind, st: stVal, o };
      if (u) payload.u = u;
      if (inDate.value) payload.d = inDate.value;
      const sdVal = inSoldDate.value || (stMap.get(stVal)?.r === 'sold' ? todayIso() : '');
      if (sdVal) payload.sd = sdVal;
      const noteHtml = noteEditor.get().trim();
      if (noteHtml) payload.note = noteHtml;
      const cf = cfUi.read();
      if (Object.keys(cf).length) payload.cf = cf;

      saveJson(`item.${id}`, payload, { now: true });
      dialog.close();
      refresh();
    });

    dialog.showModal();
    inName.focus();
  }

  // ---------- Окно настроек (Основное / Статусы воронки / Доп. поля) ----------

  function openSettingsDialog() {
    const { dialog, form, body, foot } = customDialog('Настройки «Промты и концепты»', true);
    dialog.classList.add('cp-settings-dlg');

    let tab = 'general';
    let draftTitle = state.cfg.title;
    let draftTab = state.cfg.tab;
    let draftIcon = state.cfg.icon;
    let draftStatuses = state.cfg.statuses.map((s) => ({ ...s }));
    let draftFields = state.fields.map((f) => ({ ...f, v: f.v.map((o) => ({ ...o })) }));
    const deletedFieldIds = new Set();

    const tabsWrap = el('div', 'cp-dlg-tabs');
    const contentBox = el('div', 'cp-dlg-content');

    const TAB_ITEMS = [
      ['general', 'Основное'],
      ['statuses', 'Статусы воронки'],
      ['fields', 'Дополнительные поля'],
    ];

    const renderTabs = () => {
      tabsWrap.replaceChildren(
        makeSegmented(
          'cp-set-tab',
          TAB_ITEMS,
          tab,
          (val) => {
            tab = val;
            renderBody();
          },
          'Разделы настроек',
        ),
      );
    };

    const renderGeneral = () => {
      const fTitle = el('label', 'field');
      fTitle.append(el('span', 'field__label', 'Название страницы'));
      const inTitle = el('input', 'input');
      inTitle.type = 'text';
      inTitle.maxLength = 120;
      inTitle.value = draftTitle;
      inTitle.addEventListener('input', () => {
        draftTitle = inTitle.value;
      });
      fTitle.append(inTitle);

      const fTab = el('label', 'field');
      fTab.append(el('span', 'field__label', 'Название вкладки в меню проекта'));
      const inTab = el('input', 'input');
      inTab.type = 'text';
      inTab.maxLength = 30;
      inTab.value = draftTab;
      inTab.addEventListener('input', () => {
        draftTab = inTab.value;
      });
      fTab.append(inTab);

      const fIcon = el('div', 'field');
      fIcon.append(
        el('span', 'field__label', 'Значок вкладки'),
        iconPicker(draftIcon, (name) => {
          draftIcon = name;
        }),
      );

      contentBox.append(fTitle, fTab, fIcon);
    };

    const renderStatuses = () => {
      const hint = el(
        'p',
        'field__hint',
        'Настрой этапы воронки. Отметка «На сайте» и «Продан» используется в счётчиках таблицы и в статистике внизу.',
      );
      const list = el('div', 'cp-set-list');

      draftStatuses.forEach((st, idx) => {
        const row = el('div', 'cp-set-row');

        const inN = el('input', 'input');
        inN.type = 'text';
        inN.maxLength = 40;
        inN.placeholder = 'Название статуса';
        inN.value = st.n;
        inN.addEventListener('input', () => {
          st.n = inN.value;
        });

        const selC = el('select', 'input');
        selC.setAttribute('aria-label', 'Цвет статуса');
        for (const [cid, clabel] of COLORS) selC.append(new Option(clabel, cid));
        selC.value = st.c;
        selC.addEventListener('change', () => {
          st.c = selC.value;
        });

        const selR = el('select', 'input');
        selR.setAttribute('aria-label', 'Роль статуса');
        for (const [rid, rlabel] of STATUS_ROLES) selR.append(new Option(rlabel, rid));
        selR.value = st.r || '';
        selR.addEventListener('change', () => {
          st.r = selR.value;
        });

        const up = el('button', 'btn btn--ghost btn--sm', '↑');
        up.type = 'button';
        up.disabled = idx === 0;
        up.addEventListener('click', () => {
          [draftStatuses[idx - 1], draftStatuses[idx]] = [draftStatuses[idx], draftStatuses[idx - 1]];
          renderBody();
        });

        const dn = el('button', 'btn btn--ghost btn--sm', '↓');
        dn.type = 'button';
        dn.disabled = idx === draftStatuses.length - 1;
        dn.addEventListener('click', () => {
          [draftStatuses[idx + 1], draftStatuses[idx]] = [draftStatuses[idx], draftStatuses[idx + 1]];
          renderBody();
        });

        const del = makeIconBtn('trash', 'Удалить статус', () => {
          if (draftStatuses.length <= 1) {
            toast('Должен остаться хотя бы один статус.');
            return;
          }
          draftStatuses.splice(idx, 1);
          renderBody();
        });

        row.append(inN, selC, selR, up, dn, del);
        enhanceSelect(selC);
        enhanceSelect(selR);
        list.append(row);
      });

      const addBtn = button('+ Добавить статус', 'soft');
      addBtn.addEventListener('click', () => {
        if (draftStatuses.length >= STATUSES_MAX) {
          toast(`Максимум статусов: ${STATUSES_MAX}`);
          return;
        }
        draftStatuses.push({ id: uid('s'), n: 'Новый статус', c: 'ink-3', r: '' });
        renderBody();
      });

      contentBox.append(hint, list, addBtn);
    };

    const renderFields = () => {
      const hint = el(
        'p',
        'field__hint',
        'Добавляй любые поля для типажей или для конкретных концептов. Поля с галочкой «В таблице» видны сразу без раскрытия.',
      );
      const list = el('div', 'cp-set-list');

      if (!draftFields.length) {
        list.append(el('p', 'cp-empty-note', 'Дополнительных полей пока нет.'));
      }

      draftFields.forEach((fld, idx) => {
        const card = el('div', 'cp-fld-card');
        const top = el('div', 'cp-set-row');

        const inN = el('input', 'input');
        inN.type = 'text';
        inN.maxLength = 40;
        inN.placeholder = 'Название поля';
        inN.value = fld.n;
        inN.addEventListener('input', () => {
          fld.n = inN.value;
        });

        const selS = el('select', 'input');
        selS.setAttribute('aria-label', 'Куда относится поле');
        for (const [sid, slabel] of FIELD_SCOPES) selS.append(new Option(slabel, sid));
        selS.value = fld.s;
        selS.addEventListener('change', () => {
          fld.s = selS.value;
        });

        const selY = el('select', 'input');
        selY.setAttribute('aria-label', 'Тип поля');
        for (const [yid, ylabel] of FIELD_TYPES) selY.append(new Option(ylabel, yid));
        selY.value = fld.y;
        selY.addEventListener('change', () => {
          fld.y = selY.value;
          if (!['select', 'tags', 'check'].includes(fld.y)) fld.f = 0;
          renderBody();
        });

        const del = makeIconBtn('trash', 'Удалить поле', () => {
          deletedFieldIds.add(fld.id);
          draftFields.splice(idx, 1);
          renderBody();
        });

        top.append(inN, selS, selY, del);
        enhanceSelect(selS);
        enhanceSelect(selY);
        card.append(top);

        const optsRow = el('div', 'cp-fld-opts');
        const lShow = el('label', 'cp-check-row');
        const cbShow = el('input', 'check');
        cbShow.type = 'checkbox';
        cbShow.checked = Boolean(fld.k);
        cbShow.addEventListener('change', () => {
          fld.k = cbShow.checked ? 1 : 0;
        });
        lShow.append(cbShow, el('span', '', 'Показывать в таблице'));
        optsRow.append(lShow);

        if (['select', 'tags', 'check'].includes(fld.y)) {
          const lFilt = el('label', 'cp-check-row');
          const cbFilt = el('input', 'check');
          cbFilt.type = 'checkbox';
          cbFilt.checked = Boolean(fld.f);
          cbFilt.addEventListener('change', () => {
            fld.f = cbFilt.checked ? 1 : 0;
          });
          lFilt.append(cbFilt, el('span', '', 'Добавить в фильтры'));
          optsRow.append(lFilt);
        }
        card.append(optsRow);

        if (fld.y === 'select' || fld.y === 'tags') {
          const optLabel = el('label', 'field cp-fld-vals');
          optLabel.append(el('span', 'field__label', 'Варианты списка (через запятую)'));
          const inVals = el('input', 'input');
          inVals.type = 'text';
          inVals.placeholder = 'Вариант 1, Вариант 2, Вариант 3';
          inVals.value = fld.v.map((o) => o.n).join(', ');
          inVals.addEventListener('change', () => {
            const names = inVals.value
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
            const prevByName = new Map(fld.v.map((o) => [o.n.toLowerCase(), o]));
            fld.v = names.map((nm) => {
              const old = prevByName.get(nm.toLowerCase());
              return old ? { ...old, n: nm } : { i: uid('o'), n: nm, c: 'ink-3' };
            });
          });
          optLabel.append(inVals);
          card.append(optLabel);
        }

        list.append(card);
      });

      const addBtn = button('+ Добавить поле', 'soft');
      addBtn.addEventListener('click', () => {
        if (draftFields.length >= FLD_MAX) {
          toast(`Максимум доп. полей: ${FLD_MAX}`);
          return;
        }
        draftFields.push({
          id: uid('f'),
          n: '',
          s: 'item',
          y: 'text',
          o: draftFields.length,
          k: 1,
          f: 0,
          v: [],
        });
        renderBody();
      });

      contentBox.append(hint, list, addBtn);
    };

    const renderBody = () => {
      contentBox.replaceChildren();
      if (tab === 'general') renderGeneral();
      else if (tab === 'statuses') renderStatuses();
      else renderFields();
    };

    body.append(tabsWrap, contentBox);
    renderTabs();
    renderBody();

    const cancelBtn = button('Отменить', 'ghost');
    cancelBtn.addEventListener('click', () => dialog.close());
    const saveBtn = button('Сохранить', 'primary', 'submit');
    foot.append(cancelBtn, saveBtn);

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = draftTitle.trim() || DEFAULT_TAB;
      const tabName = draftTab.trim() || DEFAULT_TAB;
      tool.set('cfg.title', title);
      tool.set('cfg.tab', tabName);
      tool.set('cfg.icon', draftIcon);

      const cleanStatuses = draftStatuses
        .map((s) => ({ id: s.id, n: s.n.trim(), c: s.c, ...(s.r ? { r: s.r } : {}) }))
        .filter((s) => s.n);
      if (cleanStatuses.length) {
        saveJson('cfg.statuses', cleanStatuses);
      }

      for (const delId of deletedFieldIds) {
        tool.set(`fld.${delId}`, null);
      }
      draftFields.forEach((fld, idx) => {
        const name = fld.n.trim();
        if (!name) return;
        const payload = {
          n: name,
          s: fld.s,
          y: fld.y,
          o: idx,
          k: fld.k ? 1 : 0,
          f: fld.f ? 1 : 0,
        };
        if (fld.y === 'select' || fld.y === 'tags') payload.v = fld.v;
        saveJson(`fld.${fld.id}`, payload);
      });

      tool.flush();
      dialog.close();
      refresh();
      toast('Настройки сохранены');
    });

    dialog.showModal();
  }

  // ---------- Отрисовка секций ----------

  function renderPromptsSection() {
    const sec = el('section', 'cp-sec cp-prompts');
    const head = el('div', 'cp-sec-head');
    const h = el('h2', 'cp-sec-title', 'Общие промпты');
    const addBtn = button('+ Добавить промпт', 'soft');
    addBtn.classList.add('btn--sm');
    addBtn.addEventListener('click', () => openPromptDialog(null));
    head.append(h, addBtn);
    sec.append(head);

    if (!state.prompts.length) {
      const empty = el('div', 'cp-empty');
      empty.append(
        el('p', 'cp-empty__text', 'Общих промптов пока нет. Добавь базовый промпт, промпт на улучшение или любые шаблоны, которыми пользуешься.'),
      );
      sec.append(empty);
    } else {
      const grid = el('div', 'cp-pgrid');
      for (const prm of state.prompts) {
        const isOpen = openPrompts.has(prm.id);
        // Карточка по образцу «Стены»: заголовок во всю ширину с чертой, пояснение ниже, кнопки внизу под чертой.
        const card = el('article', 'cp-pcard');
        card.dataset.prmId = prm.id;

        const cHead = el('div', 'cp-pcard__h');
        cHead.append(el('h3', 'cp-pcard__name', prm.n));
        card.append(cHead);

        const cBody = el('div', 'cp-pcard__b');
        if (prm.h) {
          cBody.append(el('p', 'cp-pcard__hint', prm.h));
        }
        if (isOpen) {
          const ta = el('textarea', 'input cp-ta cp-ta--lg cp-pcard__ta cp-scroll');
          ta.value = prm.t;
          ta.placeholder = 'Текст промпта…';
          ta.setAttribute('aria-label', `Текст промпта: ${prm.n}`);
          ta.addEventListener('input', () => {
            prm.t = ta.value;
            const payload = { n: prm.n, o: prm.o };
            if (prm.h) payload.h = prm.h;
            if (ta.value.trim()) payload.t = ta.value.trim();
            saveJson(`prm.${prm.id}`, payload);
          });
          cBody.append(ta);
        }
        if (cBody.childNodes.length) card.append(cBody);

        const acts = el('div', 'cp-pcard__acts');
        const grip = el('button', 'wl-ib cp-grip');
        grip.type = 'button';
        grip.setAttribute('aria-label', `Перетащить «${prm.n}»`);
        grip.title = 'Перетащить для сортировки';
        grip.append(icon('grip', 'icon--sm'));

        const copyBtn = button('Копировать', 'soft');
        copyBtn.classList.add('btn--sm');
        copyBtn.addEventListener('click', () => copyClipboard(prm.t, `Скопирован промпт «${prm.n}»`));

        const toggleBtn = button(isOpen ? 'Свернуть' : 'Текст', 'ghost');
        toggleBtn.classList.add('btn--sm');
        toggleBtn.setAttribute('aria-expanded', String(isOpen));
        toggleBtn.addEventListener('click', () => {
          if (openPrompts.has(prm.id)) openPrompts.delete(prm.id);
          else openPrompts.add(prm.id);
          render();
        });

        const editBtn = makeIconBtn('pencil', `Редактировать «${prm.n}»`, () => openPromptDialog(prm), 'cp-pcard__edit');
        acts.append(grip, copyBtn, toggleBtn, editBtn);
        card.append(acts);

        grid.append(card);
      }

      activePromptSortable = Sortable.create(grid, {
        handle: '.cp-grip',
        animation: 150,
        ghostClass: 'is-ghost',
        onEnd: () => {
          const ids = [...grid.querySelectorAll('[data-prm-id]')].map((elNode) => elNode.dataset.prmId);
          const byId = new Map(state.prompts.map((p) => [p.id, p]));
          ids.forEach((id, idx) => {
            const p = byId.get(id);
            if (!p) return;
            p.o = idx;
            const payload = { n: p.n, o: idx };
            if (p.h) payload.h = p.h;
            if (p.t) payload.t = p.t;
            saveJson(`prm.${p.id}`, payload);
          });
          state.prompts.sort((a, b) => a.o - b.o);
          tool.flush();
        },
      });

      sec.append(grid);
    }

    // Компактные заметки с редактором форматирования: «Уже использовано» и «Памятка»
    const notesRow = el('div', 'cp-notes-row');

    const usedDet = el('details', 'cp-memo');
    usedDet.open = usedOpen;
    const usedBody = el('div', 'cp-memo__body');
    let usedEd = null;
    const mountUsed = () => {
      if (usedEd) return;
      usedEd = createRichField(state.cfg.used, {
        label: 'Уже использовано',
        onChange: (html) => {
          state.cfg.used = html;
          tool.set('cfg.used', html);
        },
      });
      pageEditors.push(usedEd);
      usedBody.replaceChildren(usedEd.node);
    };
    usedDet.addEventListener('toggle', () => {
      usedOpen = usedDet.open;
      if (usedOpen) mountUsed();
    });
    if (usedOpen) mountUsed();
    usedDet.append(el('summary', 'cp-memo__sum', 'Уже использовано (шрифты, палитры, приёмы)'), usedBody);

    const memoDet = el('details', 'cp-memo');
    memoDet.open = memoOpen;
    const memoBody = el('div', 'cp-memo__body');
    let memoEd = null;
    const mountMemo = () => {
      if (memoEd) return;
      memoEd = createRichField(state.cfg.memo, {
        label: 'Памятка',
        onChange: (html) => {
          state.cfg.memo = html;
          tool.set('cfg.memo', html);
        },
      });
      pageEditors.push(memoEd);
      memoBody.replaceChildren(memoEd.node);
    };
    memoDet.addEventListener('toggle', () => {
      memoOpen = memoDet.open;
      if (memoOpen) mountMemo();
    });
    if (memoOpen) mountMemo();
    memoDet.append(el('summary', 'cp-memo__sum', 'Памятка'), memoBody);

    notesRow.append(usedDet, memoDet);
    sec.append(notesRow);

    return sec;
  }

  function renderConceptRow(arch, item, stMap, itemCols) {
    const row = el('div', 'cp-item-row');

    const titleWrap = el('div', 'cp-item-head');
    const kindBadge = el(
      'span',
      `cp-kind-badge cp-kind-badge--${item.k}`,
      CONCEPT_KIND_LABEL[item.k] || 'Мини',
    );
    const titleBtn = el('button', 'cp-item-title', item.n);
    titleBtn.type = 'button';
    titleBtn.title = 'Открыть и редактировать концепт';
    titleBtn.addEventListener('click', () => openConceptDialog(arch, item));
    titleWrap.append(kindBadge, titleBtn);

    const stObj = stMap.get(item.st) || state.cfg.statuses[0];
    const stWrap = el('div', 'cp-status-wrap');
    const dot = el('span', 'cp-dot');
    dot.style.background = colorStyle(stObj?.c);
    const stSel = el('select', 'cp-status-sel');
    stSel.setAttribute('aria-label', `Статус: ${item.n}`);
    for (const s of state.cfg.statuses) stSel.append(new Option(s.n, s.id));
    stSel.value = stObj ? stObj.id : state.cfg.statuses[0].id;
    stSel.addEventListener('change', () => {
      item.st = stSel.value;
      if (stMap.get(item.st)?.r === 'sold' && !item.sd) {
        item.sd = todayIso();
      }
      const payload = { a: item.a, n: item.n, k: item.k, st: item.st, o: item.o };
      if (item.u) payload.u = item.u;
      if (item.d) payload.d = item.d;
      if (item.sd) payload.sd = item.sd;
      if (item.note) payload.note = item.note;
      if (item.cf && Object.keys(item.cf).length) payload.cf = item.cf;
      saveJson(`item.${item.id}`, payload, { now: true });
      refresh();
    });
    stWrap.append(dot, stSel);
    enhanceSelect(stSel);

    const linkCell = el('div', 'cp-item-link');
    if (item.u && safeUrl(item.u)) {
      linkCell.append(linkEl('На сайте ↗', item.u, 'cp-ext-link'));
    } else {
      linkCell.append(el('span', 'cp-muted', 'Нет ссылки'));
    }

    const metaCell = el('div', 'cp-item-meta');
    if (item.d) metaCell.append(el('span', 'cp-date', `Создан: ${item.d}`));
    if (item.sd) metaCell.append(el('span', 'cp-date cp-date--sold', `Продан: ${item.sd}`));
    const noteText = stripHtml(item.note);
    if (noteText) {
      const nSpan = el('span', 'cp-item-note', noteText.length > 90 ? `${noteText.slice(0, 90)}…` : noteText);
      metaCell.append(nSpan);
    }
    for (const fld of itemCols) {
      const fv = formatFieldValue(fld, item.cf?.[fld.id]);
      if (fv) {
        if (fld.y === 'link' && safeUrl(item.cf[fld.id])) {
          metaCell.append(linkEl(`${fld.n} ↗`, item.cf[fld.id], 'cp-ext-link'));
        } else {
          metaCell.append(el('span', 'cp-cf-pill', `${fld.n}: ${fv}`));
        }
      }
    }

    const acts = el('div', 'cp-item-acts');
    acts.append(makeIconBtn('pencil', `Редактировать «${item.n}»`, () => openConceptDialog(arch, item)));

    row.append(titleWrap, stWrap, linkCell, metaCell, acts);
    return row;
  }

  function renderArchetypesSection() {
    const sec = el('section', 'cp-sec cp-catalog');
    const stMap = statusMap(state.cfg.statuses);
    const byArch = itemsByArchetype(state.items);
    const archCols = state.fields.filter((f) => f.s === 'arch' && f.k);
    const itemCols = state.fields.filter((f) => f.s === 'item' && f.k);
    const filterFields = state.fields.filter((f) => f.f && ['select', 'tags', 'check'].includes(f.y));

    const head = el('div', 'cp-sec-head');
    const h = el('h2', 'cp-sec-title', 'Типажи психологов');
    const headRight = el('div', 'cp-head-right');
    const search = el('input', 'input cp-search');
    search.type = 'search';
    search.placeholder = 'Поиск по типажам, брифам и концептам…';
    search.value = filters.q;
    search.addEventListener('input', () => {
      filters.q = search.value;
      renderTableOnly();
    });

    const addArchBtn = button('+ Новый типаж', 'soft');
    addArchBtn.classList.add('btn--sm');
    addArchBtn.addEventListener('click', () => openArchetypeDialog(null));
    headRight.append(search, addArchBtn);
    head.append(h, headRight);
    sec.append(head);

    // Фильтры в стиле сайта (.seg-cols + enhanceSelect)
    const fBar = el('div', 'cp-filters');
    const MODES = [
      ['all', 'Все'],
      ['no-live', 'Нет на сайте'],
      ['has-live', 'Есть на сайте'],
      ['has-sold', 'Есть проданные'],
      ['empty', 'Без концептов'],
    ];
    fBar.append(
      makeSegmented(
        'cp-mode-flt',
        MODES,
        filters.mode,
        (val) => {
          filters.mode = val;
          renderTableOnly();
        },
        'Фильтр по статусу',
      ),
    );

    const KINDS = [
      ['all', 'Все форматы'],
      ['mini', 'Мини'],
      ['medium', 'Медиум'],
    ];
    fBar.append(
      makeSegmented(
        'cp-kind-flt',
        KINDS,
        filters.kind,
        (val) => {
          filters.kind = val;
          renderTableOnly();
        },
        'Фильтр по формату концепта',
      ),
    );

    const tags = allTags(state.archetypes);
    if (tags.length) {
      const tagSel = el('select', 'input cp-filter-sel');
      tagSel.setAttribute('aria-label', 'Фильтр по тегу');
      tagSel.append(new Option('Все теги', ''));
      for (const t of tags) tagSel.append(new Option(t, t));
      tagSel.value = filters.tag;
      tagSel.addEventListener('change', () => {
        filters.tag = tagSel.value;
        renderTableOnly();
      });
      fBar.append(tagSel);
      enhanceSelect(tagSel);
    }

    for (const fld of filterFields) {
      const sel = el('select', 'input cp-filter-sel');
      sel.setAttribute('aria-label', `Фильтр: ${fld.n}`);
      sel.append(new Option(`${fld.n}: все`, ''));
      if (fld.y === 'check') {
        sel.append(new Option('Да', 'yes'));
        sel.append(new Option('Нет', 'no'));
      } else {
        for (const opt of fld.v) sel.append(new Option(opt.n, opt.i));
      }
      sel.value = filters.cf[fld.id] || '';
      sel.addEventListener('change', () => {
        if (sel.value) filters.cf[fld.id] = sel.value;
        else delete filters.cf[fld.id];
        renderTableOnly();
      });
      fBar.append(sel);
      enhanceSelect(sel);
    }

    sec.append(fBar);

    const tableWrap = el('div', 'cp-table-wrap cp-scroll');
    sec.append(tableWrap);

    const renderTableOnly = () => {
      tableWrap.replaceChildren();
      const visible = filterArchetypes(state, filters);
      const colCount = 7 + archCols.length;

      if (!state.archetypes.length) {
        const empty = el('div', 'cp-empty');
        empty.append(
          el('p', 'cp-empty__text', 'Типажей пока нет. Добавь первый типаж психолога, а внутри сможешь вести его бриф, ссылку на референсы и список созданных концептов (Мини / Медиум).'),
        );
        tableWrap.append(empty);
        return;
      }

      if (!visible.length) {
        const empty = el('div', 'cp-empty');
        empty.append(el('p', 'cp-empty__text', 'По текущему фильтру ничего не найдено.'));
        tableWrap.append(empty);
        return;
      }

      const tbl = el('table', 'cp-tbl');
      const thead = el('thead');
      const trH = el('tr');
      trH.append(
        el('th', 'cp-col-name', 'Типаж'),
        el('th', 'cp-col-ref', 'Референсы'),
        el('th', 'cp-col-kinds', 'Мини / Медиум'),
        el('th', 'cp-col-num', 'Создано'),
        el('th', 'cp-col-num', 'На сайте'),
        el('th', 'cp-col-num', 'Продано'),
      );
      for (const fld of archCols) trH.append(el('th', '', fld.n));
      trH.append(el('th', 'cp-col-act', 'Действия'));
      thead.append(trH);
      tbl.append(thead);

      for (const arch of visible) {
        const allList = byArch.get(arch.id) || [];
        const list = filters.kind === 'all' ? allList : allList.filter((it) => it.k === filters.kind);
        const counts = archetypeCounts(allList, stMap);
        const isOpen = openArchs.has(arch.id);

        const tb = el('tbody', isOpen ? 'is-open' : '');
        tb.dataset.archId = arch.id;

        const tr = el('tr', 'cp-row');
        // Клик по любой части строки разворачивает/сворачивает типаж (кроме кнопок и ссылок).
        tr.addEventListener('click', (e) => {
          if (e.target.closest('a, button, input, select, textarea, .selpop-wrap')) return;
          if (openArchs.has(arch.id)) openArchs.delete(arch.id);
          else openArchs.add(arch.id);
          renderTableOnly();
        });

        const tdName = el('td', 'cp-col-name');
        const nameBtn = el('button', 'cp-arch-toggle');
        nameBtn.type = 'button';
        nameBtn.setAttribute('aria-expanded', String(isOpen));
        nameBtn.append(
          el('span', 'cp-chev', isOpen ? '▾' : '▸'),
          el('span', 'cp-arch-name', arch.n),
        );
        nameBtn.addEventListener('click', () => {
          if (openArchs.has(arch.id)) openArchs.delete(arch.id);
          else openArchs.add(arch.id);
          renderTableOnly();
        });
        tdName.append(nameBtn);
        if (arch.sub) tdName.append(el('div', 'cp-arch-sub', arch.sub));
        if (arch.tags.length) {
          const tagsBox = el('div', 'cp-tags');
          for (const t of arch.tags) tagsBox.append(el('span', 'cp-tag', t));
          tdName.append(tagsBox);
        }

        const tdRef = el('td', 'cp-col-ref');
        if (arch.ref && safeUrl(arch.ref)) {
          tdRef.append(linkEl('Референсы ↗', arch.ref, 'cp-ext-link'));
        } else {
          tdRef.append(el('span', 'cp-muted', '—'));
        }

        const tdKinds = el('td', 'cp-col-kinds');
        const kindPills = el('div', 'cp-kind-counts');
        if (counts.byKind.mini.total > 0) {
          kindPills.append(el('span', 'cp-kind-badge cp-kind-badge--mini', `Мини: ${counts.byKind.mini.total}`));
        }
        if (counts.byKind.medium.total > 0) {
          kindPills.append(el('span', 'cp-kind-badge cp-kind-badge--medium', `Медиум: ${counts.byKind.medium.total}`));
        }
        if (!kindPills.childNodes.length) {
          kindPills.append(el('span', 'cp-muted', '—'));
        }
        tdKinds.append(kindPills);

        const tdTotal = el('td', 'cp-col-num');
        tdTotal.append(el('span', 'cp-num', String(counts.total)));

        const tdLive = el('td', 'cp-col-num');
        tdLive.append(el('span', `cp-num ${counts.live > 0 ? 'cp-num--live' : 'cp-num--zero'}`, String(counts.live)));

        const tdSold = el('td', 'cp-col-num');
        tdSold.append(el('span', `cp-num ${counts.sold > 0 ? 'cp-num--sold' : ''}`, String(counts.sold)));

        tr.append(tdName, tdRef, tdKinds, tdTotal, tdLive, tdSold);

        for (const fld of archCols) {
          const tdCf = el('td', '');
          const fv = formatFieldValue(fld, arch.cf?.[fld.id]);
          if (fld.y === 'link' && fv && safeUrl(arch.cf[fld.id])) {
            tdCf.append(linkEl('Открыть ↗', arch.cf[fld.id], 'cp-ext-link'));
          } else {
            tdCf.textContent = fv || '—';
          }
          tr.append(tdCf);
        }

        const tdAct = el('td', 'cp-col-act');
        const actBox = el('div', 'cp-row-acts');
        const copyBriefBtn = button('Копировать бриф', 'soft');
        copyBriefBtn.classList.add('btn--sm');
        copyBriefBtn.addEventListener('click', () => copyClipboard(arch.brief, `Скопирован бриф «${arch.n}»`));
        const editBtn = makeIconBtn('pencil', `Редактировать типаж «${arch.n}»`, () => openArchetypeDialog(arch));
        actBox.append(copyBriefBtn, editBtn);
        tdAct.append(actBox);
        tr.append(tdAct);
        tb.append(tr);

        if (isOpen) {
          const trDet = el('tr', 'cp-detail');
          const tdDet = el('td');
          tdDet.colSpan = colCount;

          const inner = el('div', 'cp-detail-in');

          // Бриф и референсы типажа
          const briefBox = el('div', 'cp-brief-box');
          const briefHead = el('div', 'cp-brief-head');
          briefHead.append(el('strong', '', 'Бриф типажа'));
          const briefActs = el('div', 'cp-brief-acts');
          if (arch.ref && safeUrl(arch.ref)) {
            briefActs.append(linkEl('Открыть референсы ↗', arch.ref, 'btn btn--ghost btn--sm'));
          }
          const copyBtn2 = button('Копировать бриф', 'soft');
          copyBtn2.classList.add('btn--sm');
          copyBtn2.addEventListener('click', () => copyClipboard(arch.brief, `Скопирован бриф «${arch.n}»`));
          briefActs.append(copyBtn2);
          briefHead.append(briefActs);

          const briefTa = el('textarea', 'input cp-ta cp-brief-ta cp-scroll');
          briefTa.value = arch.brief;
          briefTa.placeholder = 'Опиши типаж психолога, визуальную идею, интерактивы…';
          briefTa.addEventListener('input', () => {
            arch.brief = briefTa.value;
            const payload = { n: arch.n, o: arch.o };
            if (arch.sub) payload.sub = arch.sub;
            if (arch.tags.length) payload.tags = arch.tags;
            if (arch.ref) payload.ref = arch.ref;
            if (briefTa.value.trim()) payload.brief = briefTa.value.trim();
            if (arch.note) payload.note = arch.note;
            if (arch.cf && Object.keys(arch.cf).length) payload.cf = arch.cf;
            saveJson(`arch.${arch.id}`, payload);
          });

          briefBox.append(briefHead, briefTa);
          if (arch.note && stripHtml(arch.note)) {
            const noteWrap = el('div', 'cp-arch-note-box');
            noteWrap.append(el('div', 'cp-arch-note-lbl', 'Заметка'), renderRich(toEditorHtml(unescapeRichHtml(arch.note))));
            briefBox.append(noteWrap);
          }
          inner.append(briefBox);

          // Вложенные концепты
          const itemsBox = el('div', 'cp-items-box');
          const itemsHead = el('div', 'cp-items-head');
          itemsHead.append(el('strong', '', `Концепты этого типажа (${list.length})`));
          const addItemBtn = button('+ Добавить концепт', 'soft');
          addItemBtn.classList.add('btn--sm');
          addItemBtn.addEventListener('click', () => openConceptDialog(arch, null));
          itemsHead.append(addItemBtn);
          itemsBox.append(itemsHead);

          if (!list.length) {
            itemsBox.append(el('p', 'cp-empty-note', 'Концептов по этому типажу пока нет.'));
          } else {
            const listEl = el('div', 'cp-items-list');
            for (const item of list) {
              listEl.append(renderConceptRow(arch, item, stMap, itemCols));
            }
            itemsBox.append(listEl);
          }

          inner.append(itemsBox);
          tdDet.append(inner);
          trDet.append(tdDet);
          tb.append(trDet);
        }

        tbl.append(tb);
      }

      tableWrap.append(tbl);
    };

    renderTableOnly();
    return sec;
  }

  function renderStatsSection() {
    const stats = computeStats(state);
    const sec = el('section', 'cp-sec cp-stats');
    const head = el('div', 'cp-sec-head');
    head.append(el('h2', 'cp-sec-title', 'Статистика'));
    sec.append(head);

    const kpis = el('div', 'cp-kpis');
    const makeKpi = (label, value, cls = '') => {
      const box = el('div', `cp-kpi ${cls}`.trim());
      box.append(el('div', 'cp-kpi__val', String(value)), el('div', 'cp-kpi__lbl', label));
      return box;
    };
    kpis.append(
      makeKpi('Типажей', stats.totalArchetypes),
      makeKpi('Всего концептов', stats.totalItems),
      makeKpi('Сейчас на сайте', stats.liveTotal, 'cp-kpi--live'),
      makeKpi('Продано', stats.soldTotal, 'cp-kpi--sold'),
      makeKpi('Типажей без сайта', stats.withoutLiveCount, stats.withoutLiveCount > 0 ? 'cp-kpi--warn' : ''),
    );
    sec.append(kpis);

    // Сводка по форматам Мини и Медиум
    const kindGrid = el('div', 'cp-kind-stats');
    for (const [kId, kLabel, kDesc] of CONCEPT_KINDS) {
      const kd = stats.byKind[kId];
      const box = el('div', 'cp-kind-stat');
      const kHead = el('div', 'cp-kind-stat__h');
      kHead.append(
        el('span', `cp-kind-badge cp-kind-badge--${kId}`, kLabel),
        el('span', 'cp-kind-stat__desc', kDesc),
      );
      const nums = el('div', 'cp-kind-stat__nums');
      nums.append(
        el('span', '', `Создано: ${kd.total}`),
        el('span', '', `На сайте: ${kd.live}`),
        el('span', '', `Продано: ${kd.sold}`),
      );
      box.append(kHead, nums);
      kindGrid.append(box);
    }
    sec.append(kindGrid);

    if (stats.totalItems > 0) {
      const bars = el('div', 'cp-st-bars');
      for (const s of stats.byStatus) {
        const pct = Math.round((s.count / stats.totalItems) * 100);
        const row = el('div', 'cp-st-bar');
        const lbl = el('div', 'cp-st-bar__lbl');
        const dot = el('span', 'cp-dot');
        dot.style.background = colorStyle(s.c);
        lbl.append(dot, el('span', '', s.n));

        const track = el('div', 'cp-st-bar__track');
        const fill = el('div', 'cp-st-bar__fill');
        fill.style.width = `${pct}%`;
        fill.style.background = colorStyle(s.c);
        track.append(fill);

        row.append(lbl, track, el('div', 'cp-st-bar__val', `${s.count}`));
        bars.append(row);
      }
      sec.append(bars);
    }

    if (stats.withoutLive.length > 0) {
      const gapBox = el('div', 'cp-gaps');
      gapBox.append(el('span', 'cp-gaps__lbl', 'Нет активного концепта на сайте: '));
      stats.withoutLive.forEach((g, idx) => {
        const btn = el('button', 'cp-gap-link', g.n);
        btn.type = 'button';
        btn.addEventListener('click', () => {
          openArchs.add(g.id);
          filters.mode = 'all';
          filters.kind = 'all';
          filters.q = '';
          filters.tag = '';
          render();
          const rowEl = root.querySelector(`tbody[data-arch-id="${g.id}"]`);
          rowEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
        gapBox.append(btn);
        if (idx < stats.withoutLive.length - 1) gapBox.append(document.createTextNode(', '));
      });
      sec.append(gapBox);
    }

    return sec;
  }

  function render() {
    cleanupPageEditors();
    syncTitleDom();
    root.replaceChildren(renderPromptsSection(), renderArchetypesSection(), renderStatsSection());
  }

  function refresh() {
    state = parseState(tool.values);
    render();
  }

  tool.onChange(() => {
    refresh();
  });

  render();
}
