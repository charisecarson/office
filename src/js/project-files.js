import { api } from './api.js';
import { toast } from './toast.js';
import { confirmDialog } from './dialog.js';
import { paintFile, initFileSelect, initFileDelete } from './file-list.js';
import { initHead } from './project-head.js';
import { initProjectSide } from './project-side.js';

const MAX = 20 * 1024 * 1024;

// Вкладка «Файлы» проекта: шапка и правая колонка проекта, сортировка по дате, загрузка нескольких файлов (кнопка и перетаскивание;
// файлы прикрепляются к самому проекту), удаление одного файла и «Удалить все файлы в проекте». Список после каждого действия
// читается с сервера заново, чтобы показать ровно то, что там лежит.
export function initProjectFiles() {
  const main = document.querySelector('[data-project-files]');
  if (!main) return;
  const projectId = Number(main.dataset.project);
  initHead(main, projectId, { titlePrefix: 'Файлы: ' });
  initProjectSide(projectId);

  const list = main.querySelector('[data-pfiles-list]');
  const empty = main.querySelector('[data-pfiles-empty]');
  const label = main.querySelector('[data-pfiles-label]');
  const sortBtn = main.querySelector('[data-pfiles-sort]');
  const sortLabel = main.querySelector('[data-pfiles-sort-label]');
  const clearBtn = main.querySelector('[data-pfiles-clear]');
  const drop = main.querySelector('[data-drop]');
  const input = main.querySelector('[data-file-input]');
  const template = document.querySelector('[data-pfile-template]');
  let newest = true;
  let select;

  const count = () => {
    const n = list.children.length;
    label.textContent = n ? `Файлов в проекте: ${n}` : 'Файлов пока нет';
    empty.hidden = n > 0;
    clearBtn.hidden = n === 0;
    sortBtn.hidden = n < 2;
  };

  const render = (files) => {
    const rows = files.map((f) => {
      const li = template.content.firstElementChild.cloneNode(true);
      paintFile(li, f, 'project');
      return li;
    });
    list.replaceChildren(...(newest ? rows : rows.reverse()));
    count();
    select.sync();
  };

  const refresh = async () => {
    try {
      render(await api(`/projects/${projectId}/files`));
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  sortBtn.addEventListener('click', () => {
    newest = !newest;
    [...list.children].reverse().forEach((row) => list.append(row));
    sortLabel.textContent = newest ? 'Сначала новые' : 'Сначала старые';
    sortBtn.setAttribute('aria-label', `Сортировка по дате: ${sortLabel.textContent.toLowerCase()}`);
    sortBtn.dataset.order = newest ? 'new' : 'old';
  });

  // ---- загрузка ----
  const upload = async (files) => {
    for (const file of files) {
      if (file.size > MAX) {
        toast(`«${file.name}» больше 20 МБ.`, 'error');
        continue;
      }
      const form = new FormData();
      form.append('node_id', String(projectId));
      form.append('file', file, file.name);
      try {
        await api('/files', { method: 'POST', form });
      } catch (err) {
        toast(`«${file.name}»: ${err.message}`, 'error');
      }
    }
    await refresh();
  };

  main.querySelectorAll('[data-file-pick]').forEach((b) => b.addEventListener('click', () => input.click()));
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

  // ---- удаление ----
  const bar = main.querySelector('.navg__f');
  const projectTitle = () => main.querySelector('[data-edit-title]')?.textContent.trim() ?? '';
  select = initFileSelect({ root: main, bar, list, scopeId: projectId, target: () => `из проекта «${projectTitle()}»`, refresh, onChange: count });
  initFileDelete({ list, bar, after: count, sync: select.sync });

  clearBtn.addEventListener('click', async () => {
    const n = list.children.length;
    if (!n) return;
    const ok = await confirmDialog({
      title: 'Удалить все файлы в проекте?',
      text: `Будут удалены все файлы, которые показаны здесь (${n}): файлы проекта, его задач и пунктов сбора материалов. Картинки, вставленные в посты, пропадут из постов. Вернуть файлы будет нельзя.`,
      ok: 'Удалить все файлы',
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await api(`/projects/${projectId}/files`, { method: 'DELETE' });
      toast(`Удалено файлов: ${res.deleted}.`);
      await refresh();
      bar.querySelector('[data-file-pick]')?.focus();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}
