import { api, config } from './api.js';
import { toast, flash } from './toast.js';
import { editTitle } from './edit.js';

// Шапка проекта: название и группа правятся на месте, проект уходит в архив. Общая для задач и канбана.
export function initHead(main, projectId, { titlePrefix = '' } = {}) {
  const title = main.querySelector('[data-edit-title]');
  editTitle(title, async (value) => {
    const node = await api(`/nodes/${projectId}`, { method: 'PATCH', body: { title: value } });
    document.title = document.title.replace(/^.*?(\s·\s)/, `${titlePrefix}${node.title}$1`);
    const link = document.querySelector('.nav-link[aria-current]');
    if (link?.firstChild?.nodeType === Node.TEXT_NODE) link.firstChild.nodeValue = `${node.title} `;
    return node.title;
  });

  const groupMenu = main.querySelector('[data-group-menu]');
  groupMenu?.addEventListener('click', async (e) => {
    const item = e.target.closest('[data-group-id]');
    if (!item) return;
    groupMenu.open = false;
    if (item.hasAttribute('aria-current')) return;
    try {
      await api(`/nodes/${projectId}`, { method: 'PATCH', body: { group_id: Number(item.dataset.groupId) } });
      groupMenu.querySelectorAll('[data-group-id]').forEach((b) => b.toggleAttribute('aria-current', b === item));
      const name = item.textContent.trim();
      groupMenu.querySelector('[data-group-name]').textContent = name;
      groupMenu.querySelector('summary').setAttribute('aria-label', `Группа: ${name}. Изменить`);
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  main.querySelector('[data-project-archive]')?.addEventListener('click', async (e) => {
    e.target.closest('details').open = false;
    try {
      await api(`/nodes/${projectId}/archive`, { method: 'POST' });
      flash(`Проект «${title.textContent}» в архиве. Вернуть можно в разделе «Архив».`);
      location.assign(config.home);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}
