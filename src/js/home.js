import Sortable from 'sortablejs/modular/sortable.core.esm.js';
import { api } from './api.js';
import { initColumnChecklists } from './column.js';
import { initStatusMenu, openStatusMenu } from './status-menu.js';
import { toast } from './toast.js';
import { STATUSES, FLAGS, flagIcon } from './text.js';
import { initHomeTree } from './home-tree.js';

export function initHome() {
  const form = initCreate();
  initFilter(form);
  initProjectRows();
  initProjectOrder();
  initHomeTree();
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

// Ручной порядок проектов внутри группы (DECISIONS № 385): ручка, касание с задержкой, Alt + ↑ / ↓ в строке.
// На сервер уходит весь список группы; при отказе строка возвращается на место.
function initProjectOrder() {
  const main = document.getElementById('main');
  if (!main) return;
  let queue = Promise.resolve();

  const syncPanel = (group, ids) => {
    const box = document.querySelector(`[data-nav-group="${group}"]`);
    if (!box) return;
    for (const id of ids) {
      const a = box.querySelector(`[data-nav-project="${id}"]`);
      if (a) box.append(a);
    }
  };

  const send = (list, revert) => {
    const group = Number(list.closest('section[data-group]').dataset.group);
    const ids = [...list.children].map((li) => Number(li.dataset.id));
    queue = queue.then(async () => {
      try {
        await api('/projects/reorder', { method: 'POST', body: { group_id: group, ids } });
        syncPanel(group, ids);
      } catch (err) {
        revert();
        toast(err.message, 'error');
      }
    });
  };

  main.querySelectorAll('section[data-group] > .dcard__list').forEach((list) => {
    let next = null;
    Sortable.create(list, {
      handle: '[data-project-grip]',
      draggable: '> li',
      animation: 180,
      ghostClass: 'is-ghost',
      dragClass: 'is-drag',
      delay: 200,
      delayOnTouchOnly: true,
      onStart: (e) => {
        next = e.item.nextElementSibling;
      },
      onEnd: (e) => {
        if (e.oldIndex === e.newIndex) return;
        const back = next;
        send(list, () => list.insertBefore(e.item, back));
      },
    });
  });

  main.addEventListener('keydown', (e) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    const row = e.target.closest?.('.row--project');
    const li = row?.parentElement;
    const list = li?.parentElement;
    if (!list?.matches('section[data-group] > .dcard__list')) return;
    e.preventDefault();
    const up = e.key === 'ArrowUp';
    const sibling = up ? li.previousElementSibling : li.nextElementSibling;
    if (!sibling) return;
    const back = li.nextElementSibling;
    if (up) sibling.before(li); else sibling.after(li);
    e.target.focus();
    send(list, () => list.insertBefore(li, back));
  });
}
