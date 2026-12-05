import { initTheme } from './theme.js';
import { initSideToggle } from './side-toggle.js';
import { initSideWide } from './side-wide.js';
import { initSetp } from './setp.js';
import { initToolbarTip } from './toolbar-tip.js';
import { initMobileFilters } from './mobile-filters.js';

export function initShell() {
  initRail();
  initNavPanel();
  initSideToggle();
  initSideWide();
  initSetp();
  initToolbarTip();
  initMenus();
  initMobileFilters();
  initTheme();
}

// На телефоне рельса выезжает слева по кнопке меню, поверх неё открывается список проектов.
function initRail() {
  const rail = document.getElementById('rail');
  if (!rail) return;
  const scrim = document.querySelector('.scrim');
  const narrow = matchMedia('(max-width: 760px)');
  const set = (open) => {
    rail.toggleAttribute('data-open', open);
    document.body.classList.toggle('lock', narrow.matches && open);
    rail.inert = narrow.matches && !open;
    document.querySelectorAll('[data-rail-open]').forEach((b) => b.setAttribute('aria-expanded', String(open)));
    if (!open) document.getElementById('nav-panel')?.dispatchEvent(new CustomEvent('office:nav-close'));
  };
  document.querySelectorAll('[data-rail-open]').forEach((b) => b.addEventListener('click', () => set(true)));
  scrim?.addEventListener('click', () => set(false));
  narrow.addEventListener('change', () => set(false));
  set(false);
}

// Панель проектов: на экране с мышью открывается наведением на пункт «Проекты» (с задержкой при открытии и закрытии),
// клик ведёт на «Все проекты». На телефоне и без наведения клик по пункту открывает панель. Клавиатура: Enter, пробел
// и стрелки открывают панель и ведут в список, Escape закрывает.
const OPEN_DELAY = 140;
const CLOSE_DELAY = 320;

function initNavPanel() {
  const panel = document.getElementById('nav-panel');
  if (!panel) return;

  const toggles = [...document.querySelectorAll('[data-nav-toggle]')];
  const pointer = matchMedia('(hover: hover) and (pointer: fine) and (min-width: 761px)');
  let opener = toggles[0] ?? null;
  let timer = 0;
  const isOpen = () => panel.hasAttribute('data-open');
  const links = () => [...panel.querySelectorAll('.nav-link, .nav-panel__foot a, .nav-panel__foot button')].filter((el) => el.offsetParent !== null);

  const set = (open, focus = false) => {
    clearTimeout(timer);
    panel.toggleAttribute('data-open', open);
    toggles.forEach((t) => t.setAttribute('aria-expanded', String(open)));
    if (open && focus) (panel.querySelector('.nav-link[aria-current]') ?? links()[0])?.focus({ preventScroll: true });
  };
  const later = (open, delay) => {
    clearTimeout(timer);
    timer = setTimeout(() => set(open), delay);
  };

  toggles.forEach((t) => {
    t.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse' && pointer.matches && !isOpen()) later(true, OPEN_DELAY);
    });
    t.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse' && pointer.matches && isOpen()) later(false, CLOSE_DELAY);
      else if (e.pointerType === 'mouse') clearTimeout(timer);
    });
    t.addEventListener('click', (e) => {
      opener = t;
      const byKeyboard = e.detail === 0;
      if (byKeyboard || !pointer.matches) {
        e.preventDefault();
        set(!isOpen(), byKeyboard && !isOpen());
        return;
      }
      clearTimeout(timer);
    });
    t.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      opener = t;
      set(true, true);
    });
  });

  panel.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'mouse' && pointer.matches) clearTimeout(timer);
  });
  panel.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse' && pointer.matches && isOpen() && !panel.contains(document.activeElement)) later(false, CLOSE_DELAY);
  });

  panel.addEventListener('keydown', (e) => {
    const items = links();
    const at = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (document.activeElement?.matches('input')) {
        if (e.key === 'ArrowUp') return;
      }
      e.preventDefault();
      const all = [panel.querySelector('.nav-search .input'), ...items].filter(Boolean);
      const i = all.indexOf(document.activeElement);
      all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
    } else if (e.key === 'ArrowLeft' && at >= 0) {
      e.preventDefault();
      set(false);
      opener?.focus();
    }
  });

  panel.querySelector('[data-nav-close]')?.addEventListener('click', () => {
    set(false);
    opener?.focus();
  });

  initNavGroups(panel);
  panel.addEventListener('office:nav-close', () => set(false));

  panel.querySelector('[data-new-project-link]')?.addEventListener('click', () => set(false));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen()) {
      set(false);
      opener?.focus();
    }
  });

  document.addEventListener('pointerdown', (e) => {
    if (!isOpen() || panel.contains(e.target) || e.target.closest('.rail, [data-nav-toggle], [data-rail-open]')) return;
    set(false);
  });
}

function initMenus() {
  const narrow = matchMedia('(max-width: 760px)');
  const clampMenu = (menu) => {
    const list = menu.querySelector(':scope > .menu__list, :scope > .when__pop');
    if (!list) return;
    list.style.translate = '';
    if (!narrow.matches || !menu.open) return;
    const rect = list.getBoundingClientRect();
    const edge = 12;
    const vw = document.documentElement.clientWidth;
    let dx = 0;
    if (rect.right > vw - edge) dx = (vw - edge) - rect.right;
    if (rect.left + dx < edge) dx = edge - rect.left;
    if (dx !== 0) list.style.translate = `${Math.round(dx)}px 0`;
  };

  document.addEventListener('toggle', (e) => {
    if (e.target instanceof HTMLDetailsElement && e.target.matches('details.menu, details.when')) {
      clampMenu(e.target);
    }
  }, true);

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
