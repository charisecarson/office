import { Editor } from '@tiptap/core';
import { createExtensions } from './schema.js';
import { api } from '../api.js';
import { toast } from '../toast.js';
import { el, icon } from '../text.js';
import { inputDialog, infoDialog, button } from '../dialog.js';

const MAX_UPLOAD = 20 * 1024 * 1024;

function tool(name, label, tip, run, { active, text, blockOnly } = {}) {
  const b = el('button', text ? 'tool tool--text' : 'tool');
  b.type = 'button';
  b.dataset.tool = name;
  if (text) {
    b.append(icon(name === 'table' ? 'table' : name));
    b.append(document.createTextNode(label));
  } else {
    b.setAttribute('aria-label', label);
    b.append(icon(name));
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
  if (/^(https?:|mailto:)/i.test(value)) return value;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return null;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return `mailto:${value}`;
  return `https://${value}`;
}

/**
 * Монтирует редактор в host: панель, таблица, тело.
 * opts: nodeId, html, onChange(), onSubmit(); images: false — без изображений (справочник: у него нет файлов);
 * where: ['задачи', 'задаче'] — чьи файлы показывает окно выбора изображения; minimal: true — для комментариев: без выделения,
 * линии, картинок, таблицы, сворачиваемого блока и промта; label — подпись поля для чтения с экрана.
 */
export function mountEditor(host, opts) {
  const minimal = opts.minimal === true;
  const images = opts.images !== false && !minimal;
  const [whereOf, whereIn] = opts.where ?? ['задачи', 'задаче'];
  const toolbar = el('div', 'toolbar');
  toolbar.setAttribute('role', 'toolbar');
  toolbar.setAttribute('aria-label', 'Форматирование');
  const tableTools = el('div', 'table-tools');
  tableTools.setAttribute('role', 'toolbar');
  tableTools.setAttribute('aria-label', 'Таблица');
  tableTools.hidden = true;
  const body = el('div', 'editor__body prose');
  host.append(toolbar, tableTools, body);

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
        api(`/nodes/${opts.nodeId}/files`)
          .then((files) => {
            const pictures = files.filter((f) => f.is_image);
            status.textContent = pictures.length ? '' : `В ${whereIn} пока нет изображений.`;
            pictures.forEach((f) => {
              const b = el('button', 'pick');
              b.type = 'button';
              const img = el('img');
              img.src = f.url;
              img.alt = '';
              img.loading = 'lazy';
              b.append(img, el('span', 'pick__name', f.name));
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

  const styleMenu = el('details', 'menu');
  const styleSummary = el('summary', 'tool tool--text');
  const styleLabel = el('span', '', 'Абзац');
  styleSummary.append(styleLabel, icon('chev-down', 'icon--sm'));
  styleSummary.dataset.tip = 'Стиль текста';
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
  document.addEventListener('click', (e) => {
    if (!styleMenu.contains(e.target)) styleMenu.open = false;
  });

  const tools = [
    tool('bold', 'Жирный', 'Жирный, Ctrl+B', () => chain().toggleBold().run(), { active: () => editor.isActive('bold') }),
    tool('italic', 'Курсив', 'Курсив, Ctrl+I', () => chain().toggleItalic().run(), { active: () => editor.isActive('italic') }),
    tool('strike', 'Зачёркнутый', 'Зачёркнутый', () => chain().toggleStrike().run(), { active: () => editor.isActive('strike') }),
    ...(minimal ? [] : [tool('mark', 'Выделение', 'Выделение', () => chain().toggleHighlight().run(), { active: () => editor.isActive('highlight') })]),
    tool('code', 'Код в строке', 'Код в строке', () => chain().toggleCode().run(), { active: () => editor.isActive('code') }),
    tool('link', 'Ссылка', 'Ссылка, Ctrl+K', editLink, { active: () => editor.isActive('link') }),
    gap(),
    tool('list', 'Список', 'Список', () => chain().toggleBulletList().run(), { active: () => editor.isActive('bulletList'), blockOnly: true }),
    tool('list-ol', 'Нумерованный список', 'Нумерованный список', () => chain().toggleOrderedList().run(), { active: () => editor.isActive('orderedList'), blockOnly: true }),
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
  );
  toolbar.append(styleMenu, gap(), ...tools, ...(minimal ? [] : [blocks]));

  const tableButtons = [
    ['row-add', 'Добавить строку', () => chain().addRowAfter().run()],
    ['col-add', 'Добавить столбец', () => chain().addColumnAfter().run()],
  ];
  tableButtons.forEach(([name, label, run]) => {
    const b = tool(name, label, label, run);
    tableTools.append(b);
  });
  tableTools.append(gap());
  [['Удалить строку', () => chain().deleteRow().run()], ['Удалить столбец', () => chain().deleteColumn().run()]].forEach(([label, run]) => {
    const b = el('button', 'tool tool--text', label);
    b.type = 'button';
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', run);
    tableTools.append(b);
  });
  tableTools.append(gap(), tool('trash', 'Удалить таблицу', 'Удалить таблицу', () => chain().deleteTable().run()));

  const syncToolbar = () => {
    const all = [...toolbar.querySelectorAll('[data-tool]')];
    all.forEach((b) => {
      if (b._active) b.setAttribute('aria-pressed', String(Boolean(b._active())));
    });
    const current = styles.find(([, , test]) => test());
    styleLabel.textContent = current ? current[0] : 'Абзац';
    const inTable = editor.isActive('table');
    tableTools.hidden = !inTable;
    toolbar.querySelectorAll('[data-block-only]').forEach((b) => {
      b.disabled = inTable;
    });
  };

  editor = new Editor({
    element: body,
    extensions: createExtensions({ nodeViews: true }),
    content: opts.html || '',
    editorProps: {
      attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': opts.label ?? 'Текст поста', spellcheck: 'false' },
      handleKeyDown: (_view, event) => {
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
        if (!files.length) return false;
        event.preventDefault();
        files.forEach(uploadImage);
        return true;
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
  syncToolbar();

  return {
    html: () => editor.getHTML(),
    markdown: () => editor.getMarkdown(),
    isEmpty: () => editor.isEmpty,
    setHtml: (html) => editor.commands.setContent(html || '', { emitUpdate: true }),
    focus: (end = false) => editor.commands.focus(end ? 'end' : 'start'),
    destroy: () => editor.destroy(),
  };
}

