export function initShell() {
  initNavPanel();
  initMenus();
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
    document.querySelectorAll('details.menu[open]').forEach((menu) => {
      if (!menu.contains(e.target)) menu.open = false;
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const menu = e.target.closest?.('details.menu[open]') ?? document.querySelector('details.menu[open]');
    if (!menu) return;
    menu.open = false;
    menu.querySelector('summary')?.focus();
  });
}
