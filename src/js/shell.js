import { initTheme } from './theme.js';

export function initShell() {
  initNavPanel();
  initMenus();
  initTheme();
}

function initNavPanel() {
  const panel = document.getElementById('nav-panel');
  if (!panel) return;

  const toggles = [...document.querySelectorAll('[data-nav-toggle]')];
  let opener = null;
  const isOpen = () => panel.hasAttribute('data-open');

  const set = (open) => {
    panel.toggleAttribute('data-open', open);
    toggles.forEach((t) => t.setAttribute('aria-expanded', String(open)));
    if (open) panel.querySelector('a, button')?.focus({ preventScroll: true });
  };

  toggles.forEach((t) => t.addEventListener('click', () => {
    opener = t;
    set(!isOpen());
  }));

  panel.querySelector('[data-nav-close]')?.addEventListener('click', () => {
    set(false);
    opener?.focus();
  });

  initNavGroups(panel);

  panel.querySelector('[data-new-project-link]')?.addEventListener('click', () => set(false));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen()) {
      set(false);
      opener?.focus();
    }
  });

  document.addEventListener('pointerdown', (e) => {
    if (!isOpen() || panel.contains(e.target) || e.target.closest('.rail, [data-nav-toggle]')) return;
    set(false);
  });
}

function initMenus() {
  document.addEventListener('click', (e) => {
    document.querySelectorAll('details.menu[open], details.when[open]').forEach((menu) => {
      if (!menu.contains(e.target)) menu.open = false;
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const menu = e.target.closest?.('details.menu[open], details.when[open]') ?? document.querySelector('details.menu[open], details.when[open]');
    if (!menu) return;
    menu.open = false;
    menu.querySelector('summary')?.focus();
  });
}

// Категории проектов сворачиваются; свёрнутые помнит браузер. Группа с текущим проектом всегда раскрыта.
function initNavGroups(panel) {
  const KEY = 'office-nav-closed';
  let closed = [];
  try {
    closed = JSON.parse(localStorage.getItem(KEY) || '[]');
  } catch {
    closed = [];
  }
  const paint = (group, open) => {
    group.toggleAttribute('data-open', open);
    group.querySelector('[data-nav-group-toggle]').setAttribute('aria-expanded', String(open));
  };
  panel.querySelectorAll('[data-nav-group]').forEach((group) => {
    if (closed.includes(group.dataset.navGroup) && !group.querySelector('[aria-current]')) paint(group, false);
  });
  panel.addEventListener('click', (e) => {
    const toggle = e.target.closest('[data-nav-group-toggle]');
    if (!toggle) return;
    const group = toggle.closest('[data-nav-group]');
    const open = !group.hasAttribute('data-open');
    paint(group, open);
    const set = new Set(closed);
    if (open) set.delete(group.dataset.navGroup); else set.add(group.dataset.navGroup);
    closed = [...set];
    try {
      localStorage.setItem(KEY, JSON.stringify(closed));
    } catch {
      /* память браузера недоступна: состояние не сохраняется */
    }
  });
}
