import { api } from './api.js';
import { toast } from './toast.js';
import { el, icon, clock, when } from './text.js';
import { choose, infoDialog } from './dialog.js';
import { diffView } from './diff.js';
import { draftKey, loadDraft, saveDraft, clearDraft } from './drafts.js';
import { CARD_TYPES } from './cards.js';

const open = new Set();

window.addEventListener('beforeunload', (e) => {
  if ([...open].some((c) => c.isDirty())) {
    e.preventDefault();
    e.returnValue = '';
  }
});

export function hasOpenEditor() {
  return open.size > 0;
}

function loadEditorChunk() {
  return import('./editor/editor.js');
}

/**
 * Редактор заметки внутри host.
 * note: свежая заметка или null (новая). Возвращает управление: isDirty, destroy.
 * opts: nodeId, onSaved(note), onCancel(); card: { scope: 'wall' | 'reference', type, section?, sections? } — карточка стены (sections — разделы справочника для выбора при создании):
 * заголовок обязателен, тело может быть пустым, у карточки есть тип; у справочника (nodeId нет) нет и изображений.
 */
export async function startEdit(host, note, opts) {
  const card = opts.card ?? null;
  const noun = card ? 'карточки' : 'поста';
  const key = draftKey(note, card ? `${card.scope}${opts.nodeId ?? ''}` : opts.nodeId);
  let base = note ? note.updated_at : null;
  let baseline = '';
  let baselineTitle = note?.title ?? '';
  let baselineType = note?.card_type ?? card?.type ?? 'data';
  const baselineSection = note ? Number(note.section_id ?? 0) : Number(card?.section ?? 0);
  let saving = false;
  let timer = 0;
  let ed = null;
  let destroyed = false;

  const root = el('div', 'editor');
  const title = el('input', 'editor__title');
  title.type = 'text';
  title.maxLength = 255;
  title.placeholder = card ? 'Заголовок карточки' : 'Заголовок, если нужен';
  title.setAttribute('aria-label', `Заголовок ${noun}`);
  if (card) title.required = true;
  title.value = baselineTitle;

  let typeRow = null;
  let typeInputs = [];
  if (card) {
    typeRow = el('div', 'editor__type picks');
    typeRow.setAttribute('role', 'radiogroup');
    typeRow.setAttribute('aria-label', 'Тип карточки');
    typeInputs = Object.entries(CARD_TYPES).map(([value, meta]) => {
      const label = el('label', 'chip chip--pick');
      const input = el('input', 'sr');
      input.type = 'radio';
      input.name = 'card-type';
      input.value = value;
      input.checked = value === baselineType;
      label.append(input, icon(meta.icon, 'icon--sm'), document.createTextNode(meta.label));
      typeRow.append(label);
      return input;
    });
  }
  let sectionRow = null;
  let sectionInputs = [];
  if (card && card.sections?.length) {
    sectionRow = el('div', 'editor__type picks');
    sectionRow.setAttribute('role', 'radiogroup');
    sectionRow.setAttribute('aria-label', card.scope === 'reference' ? 'Раздел справочника' : 'Раздел проекта');
    sectionInputs = [{ id: 0, name: 'Без раздела' }, ...card.sections].map((section) => {
      const label = el('label', 'chip chip--pick');
      const input = el('input', 'sr');
      input.type = 'radio';
      input.name = 'card-section';
      input.value = String(section.id);
      input.checked = section.id === baselineSection;
      label.append(input, document.createTextNode(section.name));
      sectionRow.append(label);
      return input;
    });
  }
  const currentSection = () => Number(sectionInputs.find((i) => i.checked)?.value ?? baselineSection);
  const currentType = () => typeInputs.find((i) => i.checked)?.value ?? baselineType;
  const setType = (value) => typeInputs.forEach((i) => { i.checked = i.value === value; });
  const surface = el('div');
  const foot = el('div', 'editor__foot');
  const info = el('p', 'editor__info');
  const infoMeta = el('span', 'editor__when');
  const infoDraft = el('span');
  info.append(infoMeta, infoDraft);
  const versions = el('button', 'btn btn--ghost', 'Версии');
  versions.type = 'button';
  const cancel = el('button', 'btn btn--ghost', 'Отменить');
  cancel.type = 'button';
  cancel.dataset.editorCancel = '';
  const submit = el('button', 'btn btn--primary');
  submit.type = 'button';
  const what = card ? 'карточку' : 'пост';
  submit.append(document.createTextNode(note ? `Сохранить ${what} ` : `Добавить ${what} `), el('kbd', '', 'Ctrl+Enter'));
  foot.append(info, ...(note ? [versions] : []), cancel, submit);
  const scroll = el('div', 'editor__scroll');
  scroll.append(...(sectionRow ? [sectionRow] : []), ...(typeRow ? [typeRow] : []), title, surface);
  root.append(scroll, foot);
  host.replaceChildren(root);

  // Одна дата у значка часов: изменения, если пост правили, иначе создания; обе — в подсказке.
  const setMeta = () => {
    if (!note) {
      infoMeta.replaceChildren(document.createTextNode(card ? 'Новая карточка' : 'Новый пост'));
      infoMeta.removeAttribute('data-tip');
      infoMeta.removeAttribute('tabindex');
      infoMeta.removeAttribute('aria-label');
      return;
    }
    const edited = Boolean(note.updated_at) && note.updated_at !== note.created_at;
    const full = `Создана ${when(note.created_at)}${edited ? `, изменена ${when(note.updated_at)}` : ''}`;
    infoMeta.replaceChildren(icon('clock', 'icon--sm'), document.createTextNode(when(edited ? note.updated_at : note.created_at)));
    infoMeta.dataset.tip = full;
    infoMeta.tabIndex = 0;
    infoMeta.setAttribute('aria-label', full);
  };
  setMeta();

  const chunk = await loadEditorChunk();
  if (destroyed) return null;

  const isDirty = () => !saving && ed && (title.value.trim() !== baselineTitle.trim() || ed.html() !== baseline || currentType() !== baselineType || (Boolean(card?.sections?.length) && currentSection() !== baselineSection));

  const remember = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (!ed || destroyed) return;
      if (!isDirty()) {
        clearDraft(key);
        infoDraft.replaceChildren();
        return;
      }
      const code = ed.source();
      const ok = saveDraft(key, { title: title.value, html: ed.html(), md: ed.markdown(), type: currentType(), base, at: new Date().toISOString(), ...(code !== null ? { source: code } : {}) });
      infoDraft.replaceChildren(icon('check', 'icon--sm'), document.createTextNode(ok ? `Черновик сохранён в ${clock(new Date())}` : 'Черновик не сохранён: нет места в браузере'));
    }, 500);
  };

  ed = chunk.mountEditor(surface, {
    nodeId: opts.nodeId,
    images: card?.scope !== 'reference',
    where: card ? ['проекта', 'проекте'] : undefined,
    html: note?.html ?? '',
    onChange: remember,
    onSubmit: () => doSave(),
  });
  baseline = ed.html();

  const controller = {
    isDirty,
    destroy() {
      destroyed = true;
      window.clearTimeout(timer);
      open.delete(controller);
      ed?.destroy();
    },
  };
  open.add(controller);

  title.addEventListener('input', remember);
  typeInputs.forEach((input) => input.addEventListener('change', remember));
  sectionInputs.forEach((input) => input.addEventListener('change', remember));
  title.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) doSave();
      else ed.focus();
    }
  });

  const draft = loadDraft(key);
  if (draft && (draft.html !== baseline || (draft.title ?? '') !== baselineTitle || (card && (draft.type ?? baselineType) !== baselineType))) {
    const stale = note && draft.base && draft.base !== note.updated_at;
    const choice = await choose({
      title: 'Найден черновик',
      text: `Черновик от ${when(draft.at)} не был сохранён.${stale ? ` С тех пор ${card ? 'карточку' : 'пост'} изменили: при сохранении покажу, чем версии отличаются.` : ''}`,
      choices: [
        { label: 'Взять сохранённую версию', value: 'server' },
        { label: 'Восстановить черновик', value: 'draft', kind: 'primary' },
      ],
    });
    if (choice === 'draft') {
      title.value = draft.title ?? '';
      if (card && draft.type in CARD_TYPES) setType(draft.type);
      if (typeof draft.source === 'string') ed.setSource(draft.source);
      else ed.setHtml(draft.html);
    } else if (choice === 'server') {
      clearDraft(key);
    }
  }
  ed.focus(true);

  const finish = (saved) => {
    clearDraft(key);
    controller.destroy();
    if (saved) opts.onSaved(saved);
    else opts.onCancel();
  };

  async function doSave(force = null) {
    if (saving) return;
    ed.stopVoice();
    if (!(await ed.leaveSource())) return;
    const html = ed.html();
    if (card && !title.value.trim()) {
      toast('У карточки должен быть заголовок.', 'error');
      title.focus();
      return;
    }
    if (!card && ed.isEmpty()) {
      toast('Пост пустой: напиши текст.', 'error');
      return;
    }
    saving = true;
    submit.disabled = true;
    const body = { title: title.value.trim(), content_html: ed.isEmpty() ? '' : html, content_md: ed.markdown() };
    if (card) body.card_type = currentType();
    try {
      let saved;
      if (note) {
        const sec = card && card.sections?.length ? { section_id: currentSection() } : {};
        saved = await api(`/notes/${note.id}`, { method: 'PATCH', body: { ...body, ...sec, updated_at: force ?? base } });
      } else {
        const extra = card ? { scope: card.scope, ...(opts.nodeId ? { node_id: opts.nodeId } : {}), ...(currentSection() ? { section_id: currentSection() } : {}) } : { node_id: opts.nodeId };
        saved = await api('/notes', { method: 'POST', body: { ...body, ...extra } });
      }
      saving = false;
      finish(saved);
    } catch (err) {
      saving = false;
      submit.disabled = false;
      if (err.status === 409 && err.data?.current) {
        await resolveConflict(err.data.current);
      } else {
        toast(err.message, 'error');
      }
    }
  }

  async function resolveConflict(current) {
    const diff = diffView('Версия на сервере', current.md, 'Моя версия', ed.markdown());
    diff.classList.add('diff--dialog');
    const choice = await choose({
      title: card ? 'Карточку уже изменили' : 'Пост уже изменили',
      text: `Пока ты правил, ${card ? 'карточка сохранена' : 'пост сохранён'} в ${when(current.updated_at)}. Сравни версии и выбери, какая останется. Затёртая версия сохранится в «Версиях».`,
      content: diff,
      wide: true,
      choices: [
        { label: 'Остаться в редакторе', value: 'stay' },
        { label: 'Взять с сервера', value: 'server' },
        { label: 'Оставить мою', value: 'mine', kind: 'primary' },
      ],
    });
    if (choice === 'mine') {
      base = current.updated_at;
      await doSave(current.updated_at);
    } else if (choice === 'server') {
      note = current;
      base = current.updated_at;
      baselineTitle = current.title ?? '';
      baselineType = current.card_type ?? baselineType;
      title.value = baselineTitle;
      if (card) setType(baselineType);
      ed.setHtml(current.html);
      baseline = ed.html();
      clearDraft(key);
      infoDraft.replaceChildren();
      setMeta();
    }
  }

  submit.addEventListener('click', () => doSave());

  cancel.addEventListener('click', async () => {
    if (isDirty()) {
      const ok = await choose({
        title: 'Отменить правки?',
        text: 'Несохранённые изменения и черновик пропадут.',
        choices: [
          { label: 'Продолжить править', value: false },
          { label: 'Отменить правки', value: true, kind: 'danger' },
        ],
      });
      if (!ok) return;
    }
    finish(null);
  });

  versions.addEventListener('click', () => showVersions(note, (html, versionTitle) => {
    title.value = versionTitle ?? '';
    ed.setHtml(html);
    remember();
  }));

  return controller;
}

function showVersions(note, restore) {
  infoDialog({
    title: 'Версии поста',
    wide: true,
    build: (box, close) => {
      const status = el('p', 'dialog__text', 'Загружаю…');
      const list = el('ul', 'versions');
      box.append(status, list);
      api(`/notes/${note.id}/revisions`)
        .then((items) => {
          status.textContent = items.length ? 'Хранятся десять последних версий. Восстановление кладёт текст в редактор, сохранять нужно самому.' : 'Прошлых версий пока нет: они появляются после первой правки.';
          items.forEach((v) => {
            const li = el('li', 'versions__item');
            const head = el('div', 'versions__head');
            head.append(el('span', 'versions__when', when(v.created_at)));
            const b = el('button', 'btn btn--soft', 'Восстановить в редактор');
            b.type = 'button';
            b.addEventListener('click', () => {
              close();
              restore(v.html, v.title);
            });
            head.append(b);
            li.append(head, el('p', 'versions__text', (v.title ? `${v.title}. ` : '') + v.excerpt));
            list.append(li);
          });
        })
        .catch((err) => {
          status.textContent = err.message;
        });
    },
  });
}
