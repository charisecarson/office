import { api } from './api.js';
import { toast } from './toast.js';
import { confirmDialog } from './dialog.js';
import { size, when, day } from './text.js';

// Общая часть вкладок «Файлы» задачи и проекта (шаг К1в): отрисовка строки, выбор файлов чекбоксами, «Удалить файлы (N)» и удаление одного.
// Различие вкладок — только мета-строка файла (у задачи «в посте», у проекта откуда файл), её даёт mode.

export function paintFile(li, file, mode) {
  li.dataset.file = String(file.id);
  li.dataset.note = String(file.note_id ?? 0);
  li.dataset.created = file.created_at ?? '';
  const icon = li.querySelector('.file__icon');
  icon.replaceChildren();
  if (file.is_image) {
    const img = document.createElement('img');
    img.src = file.url;
    img.alt = '';
    img.loading = 'lazy';
    icon.append(img);
  } else {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(svgNS, 'use');
    use.setAttribute('href', /^(application\/pdf|text\/)/.test(file.mime) ? '#i-file-text' : '#i-file');
    svg.append(use);
    icon.append(svg);
  }
  const name = li.querySelector('.file__name');
  name.href = file.url;
  name.textContent = file.name;
  const meta = li.querySelector('.file__meta');
  meta.replaceChildren();
  if (mode === 'project') {
    const src = file.source ?? { kind: 'project', title: '', url: '#' };
    if (src.kind === 'material') {
      meta.append(src.title ? `Сбор материалов: ${src.title}` : 'Сбор материалов');
    } else {
      const a = document.createElement('a');
      a.href = src.url;
      a.dataset.fileSource = '';
      a.textContent = src.kind === 'task' ? src.title : 'Проект';
      meta.append(a);
    }
    meta.append(` · ${size(file.size)}, ${when(file.created_at)}`);
  } else {
    meta.append(`${size(file.size)}, ${day(file.created_at)}`);
    if (file.note_id) {
      const a = document.createElement('a');
      a.href = `#note-${file.note_id}`;
      a.dataset.filePost = '';
      a.textContent = 'в посте';
      meta.append(', ', a);
    }
  }
  const dl = li.querySelector('a[download]');
  dl.href = file.url;
  dl.setAttribute('download', file.name);
  dl.setAttribute('aria-label', `Скачать «${file.name}»`);
  li.querySelector('[data-file-delete]').setAttribute('aria-label', `Удалить файл «${file.name}»`);
  li.querySelector('[data-file-select]').setAttribute('aria-label', `Выбрать файл «${file.name}»`);
}

// root — контейнер вкладки с «Выбрать все» и списком; bar — плашка с кнопками; refresh() перечитывает список с сервера.
// scopeId — id задачи или проекта для массового удаления; target(): текст «из задачи «…»» для окна подтверждения.
export function initFileSelect({ root, bar, list, scopeId, target, refresh, onChange }) {
  const all = root.querySelector('[data-files-all]');
  const allRow = root.querySelector('[data-files-all-row]');
  const delBtn = bar.querySelector('[data-files-delete-selected]');
  const delLabel = delBtn.querySelector('[data-files-delete-label]');
  const rows = () => [...list.querySelectorAll('li[data-file]')];
  const checked = () => rows().filter((li) => li.querySelector('[data-file-select]').checked);

  const sync = () => {
    const items = rows();
    const picked = checked();
    items.forEach((li) => li.classList.toggle('is-selected', li.querySelector('[data-file-select]').checked));
    allRow.hidden = items.length < 2;
    all.checked = items.length > 0 && picked.length === items.length;
    all.indeterminate = picked.length > 0 && picked.length < items.length;
    delBtn.hidden = picked.length === 0;
    delLabel.textContent = picked.length ? `Удалить файлы (${picked.length})` : 'Удалить файлы';
    onChange?.(items.length);
  };

  list.addEventListener('change', (e) => {
    if (e.target.closest('[data-file-select]')) sync();
  });
  all.addEventListener('change', () => {
    rows().forEach((li) => { li.querySelector('[data-file-select]').checked = all.checked; });
    sync();
  });

  delBtn.addEventListener('click', async () => {
    const picked = checked();
    if (!picked.length) return;
    const n = picked.length;
    const inPosts = picked.some((li) => Number(li.dataset.note) > 0);
    const ok = await confirmDialog({
      title: `Удалить выбранные файлы (${n})?`,
      text: `Будут удалены выбранные файлы (${n}) ${target()}.${inPosts ? ' Картинки, вставленные в посты, пропадут из постов.' : ''} Вернуть файлы будет нельзя.`,
      ok: `Удалить файлы (${n})`,
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await api('/files/bulk-delete', { method: 'POST', body: { node_id: scopeId, ids: picked.map((li) => Number(li.dataset.file)) } });
      toast(`Удалено файлов: ${res.deleted}.`);
    } catch (err) {
      toast(err.message, 'error');
    }
    await refresh();
    const left = rows();
    (left.length > 1 ? all : left[0]?.querySelector('[data-file-select]') ?? bar.querySelector('[data-file-pick]'))?.focus();
  });

  return { sync };
}

// Удаление одного файла кнопкой в строке. after() — обновить счётчики; фокус уходит на соседнюю строку или на «Выбрать файлы».
export function initFileDelete({ list, bar, after, sync }) {
  list.addEventListener('click', async (e) => {
    const li = e.target.closest('li[data-file]');
    if (!li || !e.target.closest('[data-file-delete]')) return;
    const name = li.querySelector('.file__name').textContent;
    const inNote = Number(li.dataset.note) > 0;
    const ok = await confirmDialog({
      title: `Удалить файл «${name}»?`,
      text: inNote ? 'Файл вставлен в пост: после удаления там останется пустое место вместо изображения. Вернуть файл будет нельзя.' : 'Вернуть файл будет нельзя.',
      ok: 'Удалить',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/files/${li.dataset.file}`, { method: 'DELETE' });
      const next = li.nextElementSibling ?? li.previousElementSibling;
      li.remove();
      sync();
      after();
      (next?.querySelector('[data-file-delete]') ?? bar.querySelector('[data-file-pick]'))?.focus();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}
