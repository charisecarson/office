import { api } from './api.js';
import { initColumnChecklists } from './column.js';
import { initStatusMenu, openStatusMenu } from './status-menu.js';
import { toast } from './toast.js';
import { STATUSES, FLAGS, flagIcon } from './text.js';

export function initHome() {
  const form = initCreate();
  initFilter(form);
  initProjectRows();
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

// Строка проекта: <li data-id data-color data-flag data-title>. Кнопка цвета и кнопка метки открывают общее меню страницы.
function initProjectRows() {
  initStatusMenu();
  const main = document.getElementById('main');
  if (!main) return;

  const apply = (li, { color, flag }) => {
    if (color) {
      li.dataset.color = color;
      const btn = li.querySelector('[data-color-btn]');
      btn.querySelector('.st-dot').dataset.status = color;
      btn.setAttribute('aria-label', `Цвет проекта «${li.dataset.title}»: ${STATUSES[color]}. Изменить`);
      btn.title = `Цвет: ${STATUSES[color]}`;
    }
    if (flag) {
      li.dataset.flag = flag;
      const slot = li.querySelector('[data-flag-slot]');
      slot.replaceChildren(flagIcon(flag));
      slot.setAttribute('aria-label', `Метка проекта «${li.dataset.title}»: ${FLAGS[flag]}. Изменить`);
      slot.title = FLAGS[flag];
    }
  };

  const save = async (li, pick) => {
    const prev = { color: li.dataset.color, flag: li.dataset.flag };
    apply(li, pick);
    try {
      apply(li, await api(`/nodes/${li.dataset.id}`, { method: 'PATCH', body: pick }));
    } catch (err) {
      apply(li, prev);
      toast(err.message, 'error');
    }
  };

  main.addEventListener('click', (e) => {
    const colorBtn = e.target.closest('[data-color-btn]');
    if (colorBtn) {
      const li = colorBtn.closest('li[data-id]');
      openStatusMenu(colorBtn, { status: li.dataset.color }, (pick) => save(li, { color: pick.status }), { flags: false, label: 'Цвет проекта' });
      return;
    }
    const flagBtn = e.target.closest('[data-flag-btn]');
    if (flagBtn) {
      const li = flagBtn.closest('li[data-id]');
      openStatusMenu(flagBtn, { flag: li.dataset.flag }, (pick) => save(li, { flag: pick.flag }), { statuses: false });
    }
  });
}
