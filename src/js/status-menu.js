// Одно меню статуса и метки на страницу: встаёт к нажатому кружку в строке дерева.
let menu = null;
let opener = null;
let onPick = null;

export function initStatusMenu() {
  if (menu) return;
  menu = document.querySelector('[data-status-menu]');
  if (!menu) return;
  document.body.append(menu);

  menu.addEventListener('click', (e) => {
    const item = e.target.closest('button');
    if (!item) return;
    const pick = item.dataset.setStatus ? { status: item.dataset.setStatus } : { flag: item.dataset.setFlag };
    const cb = onPick;
    close(true);
    cb?.(pick);
  });

  menu.addEventListener('keydown', (e) => {
    const items = [...menu.querySelectorAll('button')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next].focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      items[e.key === 'Home' ? 0 : items.length - 1].focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === 'Tab') {
      close(false);
    }
  });

  document.addEventListener('pointerdown', (e) => {
    if (opener && !menu.contains(e.target) && !opener.contains(e.target)) close(false);
  });
  window.addEventListener('resize', () => close(false));
  window.addEventListener('scroll', () => close(false), { capture: true, passive: true });
}

// flags: false — только статусы (список, меню карточки канбана); statuses: false — только метки (отдельное меню метки);
// label — своя подпись меню (цвет проекта на главной: те же четыре кружка, но это не статус).
export function openStatusMenu(button, { status, flag }, cb, { flags = true, statuses = true, label = '' } = {}) {
  if (!menu) return;
  if (opener === button) {
    close(true);
    return;
  }
  close(false);
  opener = button;
  onPick = cb;

  menu.classList.toggle('status-menu--flags', !statuses);
  menu.setAttribute('aria-label', label || (statuses ? (flags ? 'Статус и метка' : 'Статус') : 'Метка'));
  menu.querySelectorAll('[data-set-status]').forEach((b) => {
    b.hidden = !statuses;
    b.setAttribute('aria-checked', String(b.dataset.setStatus === status));
  });
  menu.querySelectorAll('[data-set-flag]').forEach((b) => {
    b.hidden = !flags;
    b.setAttribute('aria-checked', String(b.dataset.setFlag === flag));
  });

  menu.hidden = false;
  button.setAttribute('aria-expanded', 'true');

  const r = button.getBoundingClientRect();
  const w = menu.offsetWidth;
  const h = menu.offsetHeight;
  const left = Math.max(8, Math.min(r.left - 6, innerWidth - w - 8));
  const top = r.bottom + 6 + h > innerHeight - 8 ? Math.max(8, r.top - h - 6) : r.bottom + 6;
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  menu.style.animation = 'none';
  void menu.offsetWidth;
  menu.style.animation = '';

  (menu.querySelector('[aria-checked="true"]') ?? menu.querySelector('button'))?.focus({ preventScroll: true });
}

function close(restoreFocus) {
  if (!opener) return;
  menu.hidden = true;
  opener.setAttribute('aria-expanded', 'false');
  if (restoreFocus) opener.focus({ preventScroll: true });
  opener = null;
  onPick = null;
}
