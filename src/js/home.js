import { api } from './api.js';
import { initColumnChecklists } from './column.js';

export function initHome() {
  const form = initCreate();
  initFilter(form);
  const column = document.querySelector('[data-column-checklists]');
  if (column) initColumnChecklists(column);
}

function initFilter(form) {
  const sections = [...document.querySelectorAll('section[data-group]')];
  document.querySelectorAll('[data-group-filter]').forEach((radio) => {
    radio.addEventListener('change', () => {
      const value = radio.value;
      sections.forEach((s) => { s.hidden = value !== 'all' && s.dataset.group !== value; });
      const pick = form?.querySelector(`input[name="group_id"][value="${CSS.escape(value)}"]`);
      if (pick) pick.checked = true;
    });
  });
}

function initCreate() {
  const menu = document.querySelector('[data-new-project]');
  const form = menu?.querySelector('form');
  if (!menu) return null;

  const openFromHash = () => {
    if (location.hash !== '#new-project') return;
    menu.open = true;
    history.replaceState(null, '', location.pathname + location.search);
  };
  openFromHash();
  window.addEventListener('hashchange', openFromHash);

  if (!form) return null;

  const title = form.elements.title;
  const msg = form.querySelector('[data-form-msg]');
  const button = form.querySelector('[type="submit"]');
  const show = (text) => {
    msg.textContent = text;
    msg.hidden = !text;
  };

  menu.addEventListener('toggle', () => {
    if (menu.open) title.focus();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const value = title.value.trim();
    if (!value) {
      show('Введи название проекта.');
      title.focus();
      return;
    }

    const group = form.querySelector('input[name="group_id"]:checked');
    button.disabled = true;
    show('');
    try {
      const project = await api('/projects', {
        method: 'POST',
        body: { title: value, group_id: Number(group?.value) },
      });
      location.assign(project.url);
    } catch (err) {
      show(err.message);
      button.disabled = false;
    }
  });

  return form;
}
