import { api } from './api.js';
import { toast } from './toast.js';
import { confirmDialog } from './dialog.js';
import { size, day } from './text.js';

const MAX = 20 * 1024 * 1024;

export function initFiles(nodeId) {
  const block = document.querySelector('[data-files]');
  if (!block) return;
  const list = block.querySelector('[data-files-list]');
  const template = document.querySelector('[data-file-template]');
  const drop = block.querySelector('[data-drop]');
  const input = block.querySelector('[data-file-input]');
  const counter = block.querySelector('[data-files-count]');

  const count = () => {
    if (counter) counter.textContent = String(list.children.length);
  };

  const paint = (li, file) => {
    li.dataset.file = String(file.id);
    li.dataset.note = String(file.note_id ?? 0);
    li.querySelector('.file__icon').innerHTML = '';
    const icon = li.querySelector('.file__icon');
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
    meta.textContent = `${size(file.size)}, ${day(file.created_at)}`;
    if (file.note_id) {
      const a = document.createElement('a');
      a.href = `#note-${file.note_id}`;
      a.textContent = 'в посте';
      meta.append(', ', a);
    }
    const dl = li.querySelector('a[download]');
    dl.href = file.url;
    dl.setAttribute('download', file.name);
  };

  const render = (files) => {
    list.replaceChildren(...files.map((f) => {
      const li = template.content.firstElementChild.cloneNode(true);
      paint(li, f);
      return li;
    }));
    count();
  };

  const refresh = async () => {
    try {
      render(await api(`/nodes/${nodeId}/files`));
    } catch {
      // Список обновится при следующей загрузке страницы.
    }
  };

  const upload = async (files) => {
    for (const file of files) {
      if (file.size > MAX) {
        toast(`«${file.name}» больше 20 МБ.`, 'error');
        continue;
      }
      const form = new FormData();
      form.append('node_id', String(nodeId));
      form.append('file', file, file.name);
      try {
        await api('/files', { method: 'POST', form });
      } catch (err) {
        toast(`«${file.name}»: ${err.message}`, 'error');
      }
    }
    await refresh();
  };

  block.querySelector('[data-file-pick]').addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const files = [...input.files];
    input.value = '';
    await upload(files);
  });

  ['dragenter', 'dragover'].forEach((type) => drop.addEventListener(type, (e) => {
    if (![...(e.dataTransfer?.types ?? [])].includes('Files')) return;
    e.preventDefault();
    drop.classList.add('is-over');
  }));
  ['dragleave', 'drop'].forEach((type) => drop.addEventListener(type, () => drop.classList.remove('is-over')));
  drop.addEventListener('drop', async (e) => {
    e.preventDefault();
    await upload([...(e.dataTransfer?.files ?? [])]);
  });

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
      li.remove();
      count();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  document.addEventListener('office:notes-changed', refresh);
  document.addEventListener('office:files-changed', refresh);
}
