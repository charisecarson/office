import { Editor, createDocument } from '@tiptap/core';
import { createExtensions } from './schema.js';
import { cleanHtml, htmlText, bareText, prettyHtml, MAX_HTML, CELL_BG } from './clean.js';
import { createVoice, speechApi, joinFragment, errorInfo, micEnv } from './voice.js';
import { voicePlugin, voiceKey } from './voice-plugin.js';
import { mergeWith, splitVertical, splitHorizontal, inHeaderRow } from './table.js';
import { api } from '../api.js';
import { toast } from '../toast.js';
import { el, icon } from '../text.js';
import { inputDialog, infoDialog, button, choose, customDialog } from '../dialog.js';
import { safeUrl } from '../tool-link.js';
import { parseGoogleUrl, googleKindMeta } from '../google-url.js';

export const CELL_BG_NAMES = { grey: 'Серый', yellow: 'Жёлтый', sand: 'Песочный', red: 'Красный', green: 'Зелёный', teal: 'Бирюзовый', blue: 'Синий', violet: 'Фиолетовый' };

const MAX_UPLOAD = 20 * 1024 * 1024;

function tool(name, label, tip, run, { active, text, blockOnly, glyph } = {}) {
  const b = el('button', text ? 'tool tool--text' : 'tool');
  b.type = 'button';
  b.dataset.tool = name;
  if (text) {
    b.append(icon(name === 'table' ? 'table' : name));
    b.append(document.createTextNode(label));
  } else {
    b.setAttribute('aria-label', label);
    b.append(icon(glyph ?? name));
  }
  b.dataset.tip = tip || label;
  if (blockOnly) b.dataset.blockOnly = '';
  b.addEventListener('mousedown', (e) => e.preventDefault());
  b.addEventListener('click', run);
  b._active = active;
  return b;
}

function gap() {
  return el('span', 'toolbar__gap');
}

function normalizeUrl(raw) {
  const value = raw.trim();
  if (!value) return '';
  if (/^tel:[+\d().\-\s]{3,30}$/i.test(value)) return value;
  if (/^(https?:|mailto:)/i.test(value)) return safeUrl(value);
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return null;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return safeUrl(`mailto:${value}`);
  return safeUrl(`https://${value}`);
}

/**
 * Монтирует редактор в host: панель, таблица, тело.
 * opts: nodeId, html, onChange(), onSubmit(); images: false — без изображений (справочник: у него нет файлов);
 * where: ['задачи', 'задаче'] — чьи файлы показывает окно выбора изображения; minimal: true — для комментариев: без выделения,
 * линии, картинок, таблицы, сворачиваемого блока, промта, галочек и исходного кода; label — подпись поля для чтения с экрана;
 * light: true — для «Общего списка»: абзацы, списки, галочки, ссылки, выделение; панель короткая и ставится в opts.toolbarHost
 * (если он есть), без таблицы, картинок, промтов, сворачиваемых блоков и исходного кода; voice: true добавляет к лёгкой панели
 * голосовой ввод (без параметра его нет ни у лёгкого, ни у минимального вида); prompt: true добавляет к лёгкому виду блок промта.
 */
export function mountEditor(host, opts) {
  const minimal = opts.minimal === true;
  const light = opts.light === true;
  const images = opts.images !== false && !minimal && !light;
  const [whereOf, whereIn] = opts.where ?? ['проекта', 'проекте'];
  const toolbar = el('div', 'toolbar');
  toolbar.setAttribute('role', 'toolbar');
  toolbar.setAttribute('aria-label', 'Форматирование');
  const tableTools = el('div', 'table-tools');
  tableTools.setAttribute('role', 'toolbar');
  tableTools.setAttribute('aria-label', 'Таблица');
  tableTools.hidden = true;
  const body = el('div', 'editor__body prose');
  const code = el('textarea', 'editor__source');
  code.hidden = true;
  code.spellcheck = false;
  code.setAttribute('aria-label', 'Исходный код (HTML)');
  if (light) {
    (opts.toolbarHost ?? host).append(toolbar);
    host.append(...(opts.prompt === true ? [tableTools] : []), body);
  } else if (opts.toolbarHost) {
    opts.toolbarHost.append(toolbar);
    host.append(tableTools, body, code);
  } else {
    host.append(toolbar, tableTools, body, code);
  }

  let editor;
  const chain = () => editor.chain().focus();

  const uploadImage = async (file) => {
    if (!file.type.startsWith('image/')) return;
    if (!images) {
      toast(minimal ? 'В комментариях изображения не вставляются.' : 'Изображения здесь не вставляются: у справочника нет своих файлов.', 'error');
      return;
    }
    if (file.size > MAX_UPLOAD) {
      toast('Файл больше 20 МБ.', 'error');
      return;
    }
    const form = new FormData();
    form.append('node_id', String(opts.nodeId));
    form.append('file', file, file.name || 'image.png');
    try {
      const saved = await api('/files', { method: 'POST', form });
      if (!saved.is_image) {
        toast('Файл загружен, но это не изображение: вставить в текст нельзя.', 'error');
      } else {
        chain().setImage({ src: saved.url, alt: saved.name.replace(/\.[^.]+$/, '') }).run();
      }
      document.dispatchEvent(new CustomEvent('office:files-changed'));
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const pickImage = () => {
    infoDialog({
      title: `Изображение из файлов ${whereOf}`,
      build: (box, close) => {
        const list = el('div', 'pick-grid');
        const status = el('p', 'dialog__text', 'Загружаю список…');
        const upload = button('Загрузить новое', 'raised');
        const input = el('input');
        input.type = 'file';
        input.accept = 'image/jpeg,image/png,image/gif,image/webp,image/avif';
        input.hidden = true;
        upload.addEventListener('click', () => input.click());
        input.addEventListener('change', async () => {
          const [file] = input.files;
          if (file) {
            close();
            await uploadImage(file);
          }
        });
        box.append(status, list, upload, input);
        api(`/nodes/${opts.nodeId}/files?scope=project`)
          .then((files) => {
            const cur = Number(opts.nodeId);
            const pictures = files
              .filter((f) => f.is_image)
              .sort((a, b) => (Number(b.node_id) === cur ? 1 : 0) - (Number(a.node_id) === cur ? 1 : 0));
            status.textContent = pictures.length ? '' : `В ${whereIn} пока нет изображений.`;
            pictures.forEach((f) => {
              const b = el('button', 'pick');
              b.type = 'button';
              const img = el('img');
              img.src = f.url;
              img.alt = '';
              img.loading = 'lazy';
              const parts = [img, el('span', 'pick__name', f.name)];
              const srcTitle = f.source?.title
                || (f.source?.kind === 'project' && Number(f.node_id) !== cur ? 'Файлы проекта' : '');
              if (srcTitle) parts.push(el('span', 'pick__src', srcTitle));
              b.append(...parts);
              b.addEventListener('click', () => {
                close();
                chain().setImage({ src: f.url, alt: f.name.replace(/\.[^.]+$/, '') }).run();
              });
              list.append(b);
            });
          })
          .catch((err) => {
            status.textContent = err.message;
          });
      },
    });
  };

  const editLink = async () => {
    const current = editor.getAttributes('link').href || '';
    const raw = await inputDialog({ title: 'Ссылка', label: 'Адрес', value: current, placeholder: 'https://example.com', ok: 'Сохранить', maxLength: 2000 });
    if (raw === null) {
      editor.commands.focus();
      return;
    }
    const url = normalizeUrl(raw);
    if (url === null) {
      toast('Ссылка должна начинаться с http://, https:// или mailto:.', 'error');
      return;
    }
    if (url === '') {
      chain().extendMarkRange('link').unsetLink().run();
      return;
    }
    if (editor.state.selection.empty && !editor.isActive('link')) {
      chain().insertContent({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href: url } }] }).run();
    } else {
      chain().extendMarkRange('link').setLink({ href: url }).run();
    }
  };

  const insertGoogleEmbed = () => {
    const { dialog, form, body: dlgBody, foot } = customDialog('Вставить из Google');
    const urlField = el('label', 'field');
    urlField.append(el('span', 'field__label', 'Ссылка docs.google.com'));
    const urlInput = el('input', 'input');
    urlInput.type = 'url';
    urlInput.placeholder = 'https://docs.google.com/document/d/...';
    urlInput.maxLength = 2000;
    urlInput.required = true;
    const hint = el('p', 'field__hint', 'Google Документ, Таблица или Презентация.');
    urlField.append(urlInput, hint);

    const titleField = el('label', 'field');
    titleField.append(el('span', 'field__label', 'Подпись (необязательно)'));
    const titleInput = el('input', 'input');
    titleInput.type = 'text';
    titleInput.placeholder = 'Например: Медиаплан Q1';
    titleInput.maxLength = 160;
    titleField.append(titleInput);

    urlInput.addEventListener('input', () => {
      const val = urlInput.value.trim();
      if (!val) {
        hint.textContent = 'Google Документ, Таблица или Презентация.';
        return;
      }
      const parsed = parseGoogleUrl(val);
      hint.textContent = parsed
        ? `Распознано: ${googleKindMeta(parsed.kind).label}.`
        : 'Нужна ссылка вида https://docs.google.com/document/d/… или /spreadsheets/d/…';
    });

    dlgBody.append(urlField, titleField);
    const cancel = button('Отменить');
    const ok = button('Вставить', 'primary', 'submit');
    cancel.addEventListener('click', () => {
      dialog.close();
      editor.commands.focus();
    });
    foot.append(cancel, ok);

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const parsed = parseGoogleUrl(urlInput.value);
      if (!parsed) {
        toast('Нужна ссылка на Google Документ, Таблицу или Презентацию (docs.google.com).', 'error');
        urlInput.focus();
        return;
      }
      dialog.close();
      chain().setGoogleEmbed({ url: parsed.url, title: titleInput.value }).run();
    });
    dialog.showModal();
    urlInput.focus();
  };

  const styleMenu = el('details', 'menu');
  const styleSummary = el('summary', 'tool tool--text');
  const styleLabel = el('span', '', 'Абзац');
  styleSummary.append(styleLabel, icon('chev-down', 'icon--sm'));
  styleSummary.dataset.tip = 'Стиль текста';
  styleSummary.addEventListener('click', (e) => {
    if (styleSummary.hasAttribute('aria-disabled')) e.preventDefault();
  });
  const styleList = el('div', 'menu__list');
  const styles = [
    ['Абзац', () => chain().setParagraph().run(), () => editor.isActive('paragraph')],
    ['Заголовок 1', () => chain().setHeading({ level: 2 }).run(), () => editor.isActive('heading', { level: 2 })],
    ['Заголовок 2', () => chain().setHeading({ level: 3 }).run(), () => editor.isActive('heading', { level: 3 })],
    ['Заголовок 3', () => chain().setHeading({ level: 4 }).run(), () => editor.isActive('heading', { level: 4 })],
  ];
  styles.forEach(([label, run]) => {
    const item = el('button', 'menu__item', label);
    item.type = 'button';
    item.addEventListener('mousedown', (e) => e.preventDefault());
    item.addEventListener('click', () => {
      styleMenu.open = false;
      run();
    });
    styleList.append(item);
  });
  styleMenu.append(styleSummary, styleList);
  const onStyleDocClick = (e) => {
    if (!styleMenu.contains(e.target)) styleMenu.open = false;
  };
  document.addEventListener('click', onStyleDocClick);

  // Голосовой ввод: только в полном редакторе и только если браузер умеет распознавать речь.
  const Recognition = minimal || (light && opts.voice !== true) ? null : speechApi();
  const voiceTool = Recognition
    ? tool('voice', 'Голосовой ввод', 'Голосовой ввод. Распознавание выполняет браузер', () => toggleVoice(), { active: () => voice?.active === true, glyph: 'mic' })
    : null;
  const voiceDot = el('span', 'voice-dot');
  voiceDot.hidden = true;
  voiceDot.setAttribute('aria-hidden', 'true');
  voiceDot.append(el('i', 'voice-dot__pulse'), document.createTextNode('Говорите…'));
  const voiceLive = el('span', 'sr');
  voiceLive.setAttribute('role', 'status');
  voiceLive.setAttribute('aria-live', 'polite');
  let voice = null;
  const setInterim = (text) => {
    if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(voiceKey, text).setMeta('addToHistory', false));
  };
  const stopVoice = () => voice?.stop();
  const toggleVoice = () => {
    if (!voice) {
      voice = createVoice({
        Recognition,
        onFinal: (text) => {
          if (source !== null || editor.isDestroyed) return;
          const { $from } = editor.state.selection;
          const before = $from.parent.textBetween(0, $from.parentOffset, '\n', ' ');
          const piece = joinFragment(before, text, { code: $from.parent.type.spec.code === true });
          if (piece) editor.commands.insertContent({ type: 'text', text: piece });
        },
        onInterim: (text) => setInterim(text),
        onState: (on) => {
          voiceDot.hidden = !on;
          voiceLive.textContent = on ? 'Говорите… Идёт запись голоса' : 'Запись остановлена';
          syncToolbar();
        },
        onError: async (code) => {
          const info = errorInfo(code, code === 'not-allowed' ? await micEnv() : {});
          if (info) toast(info.text, 'error', null, { sticky: code !== 'no-speech', code: info.code });
        },
      });
    }
    if (voice.active) voice.stop();
    else if (source === null) voice.start();
  };
  host.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !voice?.active) return;
    e.preventDefault();
    e.stopPropagation();
    voice.stop();
  });

  const tools = [
    tool('bold', 'Жирный', 'Жирный, Ctrl+B', () => chain().toggleBold().run(), { active: () => editor.isActive('bold') }),
    tool('italic', 'Курсив', 'Курсив, Ctrl+I', () => chain().toggleItalic().run(), { active: () => editor.isActive('italic') }),
    tool('strike', 'Зачёркнутый', 'Зачёркнутый', () => chain().toggleStrike().run(), { active: () => editor.isActive('strike') }),
    ...(minimal ? [] : [tool('mark', 'Выделение', 'Выделение', () => chain().toggleHighlight().run(), { active: () => editor.isActive('highlight') })]),
    tool('code', 'Код в строке', 'Код в строке', () => chain().toggleCode().run(), { active: () => editor.isActive('code') }),
    tool('link', 'Ссылка', 'Ссылка, Ctrl+K', editLink, { active: () => editor.isActive('link') }),
    gap(),
    tool('list', 'Список', 'Список', () => chain().toggleBulletList().run(), { active: () => editor.isActive('bulletList') }),
    tool('list-ol', 'Нумерованный список', 'Нумерованный список', () => chain().toggleOrderedList().run(), { active: () => editor.isActive('orderedList') }),
    ...(minimal ? [] : [tool('checks', 'Список с галочками', 'Список с галочками', () => chain().toggleTaskList().run(), { active: () => editor.isActive('taskList'), blockOnly: true })]),
    tool('quote', 'Цитата', 'Цитата', () => chain().toggleBlockquote().run(), { active: () => editor.isActive('blockquote'), blockOnly: true }),
    tool('codeblock', 'Блок кода', 'Блок кода', () => chain().toggleCodeBlock().run(), { active: () => editor.isActive('codeBlock'), blockOnly: true }),
    ...(minimal ? [] : [tool('hr', 'Линия', 'Линия', () => chain().setHorizontalRule().run(), { blockOnly: true })]),
    ...(images ? [tool('image', 'Изображение', 'Изображение из файлов', pickImage, { blockOnly: true })] : []),
    gap(),
  ];
  const blocks = el('span', 'toolbar__group');
  blocks.append(
    tool('table', 'Таблица', 'Таблица', () => {
      if (editor.isActive('table')) chain().deleteTable().run();
      else chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
    }, { text: true, active: () => editor.isActive('table') }),
    tool('details', 'Сворачиваемый блок', 'Сворачиваемый блок', () => {
      if (editor.isActive('details')) chain().unsetDetails().run();
      else chain().setDetails().run();
    }, { text: true, blockOnly: true, active: () => editor.isActive('details') }),
    tool('prompt', 'Промт', 'Блок промта с кнопкой копирования', () => chain().togglePrompt().run(), { text: true, blockOnly: true, active: () => editor.isActive('prompt') }),
    tool('doc', 'Google', 'Вставить Google Документ, Таблицу или Презентацию', insertGoogleEmbed, { text: true, blockOnly: true, active: () => editor.isActive('googleEmbed') }),
  );
  const sourceTool = tool('source', 'Исходный код (HTML)', 'Исходный код (HTML)', () => toggleSource(), { active: () => source !== null });
  sourceTool.replaceChildren(document.createTextNode('HTML'));
  const planTools = [
    tool('bold', 'Жирный', 'Жирный, Ctrl+B', () => chain().toggleBold().run(), { active: () => editor.isActive('bold') }),
    tool('strike', 'Зачёркнутый', 'Зачёркнутый', () => chain().toggleStrike().run(), { active: () => editor.isActive('strike') }),
    tool('mark', 'Маркер', 'Маркер', () => chain().toggleHighlight().run(), { active: () => editor.isActive('highlight') }),
    gap(),
    tool('list', 'Список', 'Список', () => chain().toggleBulletList().run(), { active: () => editor.isActive('bulletList') }),
    tool('list-ol', 'Нумерованный список', 'Нумерованный список', () => chain().toggleOrderedList().run(), { active: () => editor.isActive('orderedList') }),
    tool('checks', 'Список с галочками', 'Список с галочками', () => chain().toggleTaskList().run(), { active: () => editor.isActive('taskList') }),
  ];
  const lightTools = [
    tool('bold', 'Жирный', 'Жирный, Ctrl+B', () => chain().toggleBold().run(), { active: () => editor.isActive('bold') }),
    tool('italic', 'Курсив', 'Курсив, Ctrl+I', () => chain().toggleItalic().run(), { active: () => editor.isActive('italic') }),
    tool('mark', 'Выделение', 'Выделение', () => chain().toggleHighlight().run(), { active: () => editor.isActive('highlight') }),
    tool('link', 'Ссылка', 'Ссылка, Ctrl+K', editLink, { active: () => editor.isActive('link') }),
    gap(),
    tool('checks', 'Список с галочками', 'Список с галочками', () => chain().toggleTaskList().run(), { active: () => editor.isActive('taskList') }),
    tool('list', 'Список', 'Список', () => chain().toggleBulletList().run(), { active: () => editor.isActive('bulletList') }),
    tool('list-ol', 'Нумерованный список', 'Нумерованный список', () => chain().toggleOrderedList().run(), { active: () => editor.isActive('orderedList') }),
    ...(opts.prompt === true ? [gap(), tool('table', 'Таблица', 'Таблица', () => {
      if (editor.isActive('table')) chain().deleteTable().run();
      else chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
    }, { text: true, active: () => editor.isActive('table') }), tool('prompt', 'Промт', 'Блок промта с кнопкой копирования', () => chain().togglePrompt().run(), { text: true, blockOnly: true, active: () => editor.isActive('prompt') }), tool('doc', 'Google', 'Вставить Google Документ, Таблицу или Презентацию', insertGoogleEmbed, { text: true, blockOnly: true, active: () => editor.isActive('googleEmbed') })] : []),
  ];
  // Микрофон — последний в панели; надпись «Говорите…» лежит поверх (position: absolute) и остальные кнопки не сдвигает.
  const voiceGroup = voiceTool ? el('span', 'toolbar__voice') : null;
  voiceGroup?.append(voiceTool, voiceDot, voiceLive);
  if (opts.plan) toolbar.append(...planTools, ...(voiceGroup ? [gap(), voiceGroup] : []));
  else if (light) toolbar.append(...(opts.prompt === true ? [styleMenu, gap()] : []), ...lightTools, ...(voiceGroup ? [gap(), voiceGroup] : []));
  else toolbar.append(styleMenu, gap(), ...tools, ...(minimal ? [] : [blocks, sourceTool]), ...(voiceGroup ? [gap(), voiceGroup] : []));

  const menus = [];
  const closeMenus = (except = null) => menus.forEach((m) => {
    if (m !== except) m.open = false;
  });
  const tableMenu = (name, label, items) => {
    const menu = el('details', 'menu');
    menu.dataset.tool = name;
    const summary = el('summary', 'tool tool--text');
    summary.append(document.createTextNode(label), icon('chev-down', 'icon--sm'));
    const list = el('div', 'menu__list');
    const buttons = items.map(([key, text, run, can]) => {
      const item = el('button', 'menu__item', text);
      item.type = 'button';
      item.dataset.tool = key;
      item.addEventListener('mousedown', (e) => e.preventDefault());
      item.addEventListener('click', () => {
        menu.open = false;
        run();
      });
      list.append(item);
      return [item, can];
    });
    const refresh = () => buttons.forEach(([item, test]) => {
      item.disabled = test ? !test() : false;
    });
    summary.addEventListener('click', refresh);
    menu.addEventListener('toggle', () => {
      if (!menu.open) return;
      closeMenus(menu);
      refresh();
    });
    menu.append(summary, list);
    menus.push(menu);
    return menu;
  };
  const can = (command) => () => command(editor.state);
  const runCommand = (command, fail) => () => {
    if (!command(editor.state, editor.view.dispatch)) toast(fail, 'error');
    editor.commands.focus();
  };
  tableTools.append(
    tableMenu('table-row', 'Строка', [
      ['row-above', 'Вставить строку выше', () => chain().addRowBefore().run()],
      ['row-below', 'Вставить строку ниже', () => chain().addRowAfter().run()],
      ['row-del', 'Удалить строку', () => chain().deleteRow().run()],
    ]),
    tableMenu('table-col', 'Столбец', [
      ['col-left', 'Вставить столбец слева', () => chain().addColumnBefore().run()],
      ['col-right', 'Вставить столбец справа', () => chain().addColumnAfter().run()],
      ['col-del', 'Удалить столбец', () => chain().deleteColumn().run()],
    ]),
    tableMenu('table-cell', 'Ячейка', [
      ['merge-right', 'Объединить с правой', runCommand(mergeWith('right'), 'Справа нет ячейки той же высоты.'), can(mergeWith('right'))],
      ['merge-down', 'Объединить с нижней', runCommand(mergeWith('down'), 'Снизу нет ячейки той же ширины.'), can(mergeWith('down'))],
      ['split-h', 'Разделить по горизонтали', runCommand(splitHorizontal(), 'Ячейку не удалось разделить.')],
      ['split-v', 'Разделить по вертикали', runCommand(splitVertical(), 'Ячейку не удалось разделить.')],
      ['cell-props', 'Свойства ячейки…', () => cellProps()],
    ]),
    tableMenu('table-table', 'Таблица', [
      ['table-props', 'Свойства таблицы…', () => tableProps()],
      ['table-del', 'Удалить таблицу', () => chain().deleteTable().run()],
    ]),
  );
  const onTableDocClick = (e) => {
    if (!tableTools.contains(e.target)) closeMenus();
  };
  document.addEventListener('click', onTableDocClick);

  const pick = (name, value, label, checked, swatch = null) => {
    const wrap = el('label', 'chip chip--pick');
    const input = el('input', 'sr');
    input.type = 'radio';
    input.name = name;
    input.value = value;
    input.checked = checked;
    wrap.append(input);
    if (swatch !== null) {
      const dot = el('span', 'swatch');
      if (swatch) dot.dataset.bg = swatch;
      wrap.append(dot);
    }
    wrap.append(document.createTextNode(label));
    return wrap;
  };
  const fieldset = (legend, kids) => {
    const box = el('fieldset', 'field');
    box.append(el('legend', 'field__label', legend));
    const row = el('div', 'picks');
    row.append(...kids);
    box.append(row);
    return box;
  };
  const formDialog = (title, fill, apply) => {
    closeMenus();
    const { dialog, form, body: box, foot } = customDialog(title);
    dialog.classList.add('dialog--table');
    fill(box);
    const cancel = button('Отменить');
    const submit = button('Применить', 'primary', 'submit');
    foot.append(cancel, submit);
    cancel.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      apply(new FormData(form));
      dialog.close();
    });
    dialog.addEventListener('close', () => editor.commands.focus());
    dialog.showModal();
    submit.focus();
  };
  const cellProps = () => {
    const attrs = editor.getAttributes(editor.isActive('tableHeader') ? 'tableHeader' : 'tableCell');
    formDialog('Свойства ячейки', (box) => {
      box.append(
        fieldset('Выравнивание текста', [
          pick('align', '', 'По левому краю', !attrs.align || attrs.align === 'left'),
          pick('align', 'center', 'По центру', attrs.align === 'center'),
          pick('align', 'right', 'По правому краю', attrs.align === 'right'),
        ]),
        fieldset('Цвет фона', [
          pick('bg', '', 'Без фона', !attrs.background, ''),
          ...CELL_BG.map((key) => pick('bg', key, CELL_BG_NAMES[key], attrs.background === key, key)),
        ]),
      );
    }, (data) => {
      chain().setCellAttribute('align', data.get('align') || null).setCellAttribute('background', data.get('bg') || null).run();
    });
  };
  const tableProps = () => {
    const header = inHeaderRow(editor.state);
    formDialog('Свойства таблицы', (box) => {
      const row = el('label', 'check-row');
      const input = el('input', 'check');
      input.type = 'checkbox';
      input.name = 'header';
      input.checked = header;
      row.append(input, el('span', '', 'Первая строка — заголовки столбцов'));
      box.append(row, el('p', 'dialog__text', 'Таблица всегда во всю ширину поста.'));
    }, (data) => {
      if (Boolean(data.get('header')) !== header) chain().toggleHeaderRow().run();
    });
  };

  let source = null;

  // Backspace в пустом пункте с галочкой убирает галочку: пункт становится абзацем.
  const removeEmptyCheck = () => {
    const { selection } = editor.state;
    if (!selection.empty || !editor.isActive('taskItem') || selection.$from.parent.content.size > 0) return false;
    return editor.commands.liftListItem('taskItem');
  };

  const syncToolbar = () => {
    const all = [...toolbar.querySelectorAll('[data-tool]')];
    all.forEach((b) => {
      if (b._active) b.setAttribute('aria-pressed', String(Boolean(b._active())));
    });
    const current = styles.find(([, , test]) => test());
    styleLabel.textContent = current ? current[0] : 'Абзац';
    const inTable = editor.isActive('table');
    tableTools.hidden = !inTable || source !== null;
    if (tableTools.hidden) closeMenus();
    all.forEach((b) => {
      if (b !== sourceTool) b.disabled = source !== null || (inTable && 'blockOnly' in b.dataset);
    });
    styleSummary.toggleAttribute('aria-disabled', source !== null);
    if (source !== null && voice?.active) voice.stop();
  };

  // Режим «Исходный код»: поле с HTML вместо редактора. Возврат проверяет код той же очисткой, что у сервера:
  // если что-то пришлось бы убрать или текст не помещается в редактор, код остаётся как есть и показывается сообщение.
  const showSource = (text, initial = text) => {
    source = { initial };
    code.value = text;
    body.hidden = true;
    code.hidden = false;
    styleMenu.open = false;
    syncToolbar();
  };
  const hideSource = () => {
    source = null;
    code.hidden = true;
    body.hidden = false;
    syncToolbar();
  };
  const enterSource = () => {
    const text = prettyHtml(cleanHtml(editor.getHTML()).html);
    showSource(text);
    code.focus();
    code.setSelectionRange(0, 0);
    code.scrollTop = 0;
  };
  const check = (text) => {
    if (text.length > MAX_HTML) return { fatal: 'Код длиннее миллиона знаков: столько в пост не помещается.' };
    const { html, removed } = cleanHtml(text);
    let doc;
    try {
      doc = createDocument(html, editor.schema);
    } catch {
      return { fatal: 'Код не удалось разобрать.' };
    }
    if (bareText(doc.textContent) !== htmlText(html)) {
      return { fatal: 'Часть текста пропала бы: она стоит там, где редактор текст не держит (например, абзац внутри блока промта рядом с <pre>).', removed };
    }
    return { html, removed };
  };
  const leaveSource = async () => {
    if (source === null) return true;
    if (code.value === source.initial) {
      hideSource();
      return true;
    }
    const result = check(code.value);
    if (!result.fatal && !result.removed.length) {
      editor.commands.setContent(result.html, { emitUpdate: true });
      hideSource();
      return true;
    }
    const list = el('ul', 'dialog__list');
    (result.removed ?? []).forEach((r) => list.append(el('li', '', r)));
    const text = result.fatal ?? 'В коде есть то, чего пост не хранит. Это будет убрано:';
    const choice = await choose({
      title: 'Код не применён',
      text: result.fatal && result.removed?.length ? `${text} Кроме того, будет убрано:` : text,
      content: list.childElementCount ? list : null,
      choices: [
        { label: 'Вернуться к коду', value: 'stay', kind: result.fatal ? 'primary' : 'ghost' },
        ...(result.fatal ? [] : [{ label: 'Убрать и применить', value: 'apply', kind: 'primary' }]),
      ],
    });
    if (choice === 'apply') {
      editor.commands.setContent(result.html, { emitUpdate: true });
      hideSource();
      return true;
    }
    code.focus();
    return false;
  };
  const toggleSource = () => {
    if (source === null) enterSource();
    else leaveSource().then((ok) => {
      if (ok) editor.commands.focus();
    });
  };
  code.addEventListener('input', () => opts.onChange?.());
  code.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      opts.onSubmit?.();
    }
  });

  editor = new Editor({
    element: body,
    extensions: createExtensions({ nodeViews: true, light, minimal, prompt: opts.prompt === true }),
    content: opts.html || '',
    editorProps: {
      attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': opts.label ?? 'Текст поста', spellcheck: 'false' },
      handleKeyDown: (_view, event) => {
        if (light && event.key === 'Backspace' && !event.ctrlKey && !event.metaKey && !event.altKey && removeEmptyCheck()) {
          event.preventDefault();
          return true;
        }
        if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
          event.preventDefault();
          opts.onSubmit?.();
          return true;
        }
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
          event.preventDefault();
          editLink();
          return true;
        }
        return false;
      },
      handlePaste: (_view, event) => {
        const files = [...(event.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
        if (files.length) {
          event.preventDefault();
          files.forEach(uploadImage);
          return true;
        }
        if (!editor.isActive('codeBlock') && !editor.isActive('prompt')) {
          let plain = (event.clipboardData?.getData('text/plain') || '').trim();
          const fence = /^```(?:html)?\s*\r?\n([\s\S]*?)\r?\n?```\s*$/i.exec(plain);
          if (fence) plain = fence[1].trim();
          const hasOpen = /<(?:p|br|hr|h[1-6]|strong|b|em|i|s|del|mark|ul|ol|li|blockquote|a|table|thead|tbody|tr|th|td|details|summary|div)(?:\s[^>]*)?\/?>/i.test(plain);
          const hasClose = /<\/(?:p|h[1-6]|strong|b|em|i|s|del|mark|ul|ol|li|blockquote|a|table|thead|tbody|tr|th|td|details|summary|div)\s*>/i.test(plain);
          if (plain && hasOpen && (hasClose || /<br\s*\/?>/i.test(plain))) {
            const norm = plain
              .replace(/<b\b[^>]*>/gi, '<strong>').replace(/<\/b>/gi, '</strong>')
              .replace(/<i\b[^>]*>/gi, '<em>').replace(/<\/i>/gi, '</em>')
              .replace(/<del\b[^>]*>/gi, '<s>').replace(/<\/del>/gi, '</s>')
              .replace(/<h1\b[^>]*>/gi, '<h2>').replace(/<\/h1>/gi, '</h2>');
            const { html } = cleanHtml(norm);
            if (html) {
              event.preventDefault();
              editor.commands.insertContent(html);
              return true;
            }
          }
        }
        return false;
      },
      handleDrop: (_view, event) => {
        const files = [...(event.dataTransfer?.files || [])].filter((f) => f.type.startsWith('image/'));
        if (!files.length) return false;
        event.preventDefault();
        files.forEach(uploadImage);
        return true;
      },
    },
    onTransaction: syncToolbar,
    onUpdate: () => opts.onChange?.(),
  });
  editor.registerPlugin(voicePlugin());
  syncToolbar();

  return {
    // В режиме кода, пока его правят, html() — сам код: по нему видно, что пост изменён, и он уходит в черновик.
    html: () => (source !== null && code.value !== source.initial ? code.value : editor.getHTML()),
    markdown: () => editor.getMarkdown(),
    isEmpty: () => (source !== null ? code.value.trim() === '' : editor.isEmpty),
    // «Общий список»: сколько пунктов с галочками и сколько из них отмечено.
    checks: () => {
      let done = 0;
      let total = 0;
      editor.state.doc.descendants((node) => {
        if (node.type.name === 'taskItem') {
          total += 1;
          if (node.attrs.checked) done += 1;
        }
      });
      return { done, total };
    },
    setHtml: (html) => {
      if (source !== null) hideSource();
      editor.commands.setContent(html || '', { emitUpdate: true });
    },
    // Код из черновика: открывается в режиме кода без проверки, проверка — при возврате.
    setSource: (text) => {
      if (source === null) enterSource();
      code.value = String(text ?? '');
      opts.onChange?.();
    },
    source: () => (source !== null && code.value !== source.initial ? code.value : null),
    leaveSource,
    focus: (end = false) => (source !== null ? code.focus() : editor.commands.focus(end ? 'end' : 'start')),
    stopVoice,
    destroy: () => {
      document.removeEventListener('click', onStyleDocClick);
      document.removeEventListener('click', onTableDocClick);
      stopVoice();
      editor.destroy();
    },
  };
}

