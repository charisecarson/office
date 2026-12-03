import { el, icon } from './text.js';

// Меню действий у кнопки «…» (строка задачи, карточка канбана, карточка информации). Строится на лету: пункты —
// { label, icon, hint, side, danger, current, lead, run } и разделители '-'; { head } — подпись группы; side — подсказка справа. Одно меню на страницу,
// стрелки, Home / End, Escape возвращает фокус на кнопку, щелчок мимо и прокрутка закрывают.
let menu = null;
let opener = null;

function ensure() {
  if (menu) return menu;
  menu = el('div', 'amenu');
  menu.setAttribute('role', 'menu');
  menu.hidden = true;
  document.body.append(menu);

  menu.addEventListener('keydown', (e) => {
    const items = [...menu.querySelectorAll('.amenu__i')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      items[e.key === 'Home' ? 0 : items.length - 1]?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeMenu(true);
    } else if (e.key === 'Tab') {
      closeMenu(false);
    }
  });
  document.addEventListener('pointerdown', (e) => {
    if (opener && !menu.contains(e.target) && !opener.contains(e.target)) closeMenu(false);
  });
  window.addEventListener('resize', () => closeMenu(false));
  // Прокрутка страницы или области, в которой стоит кнопка, переносит меню за кнопкой; кнопка ушла за экран — меню закрывается.
  window.addEventListener('scroll', (e) => {
    if (!opener || menu.contains(e.target)) return;
    if (e.target !== document && !e.target.contains?.(opener)) return;
    const r = opener.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) closeMenu(false); else place(opener, menu.dataset.align);
  }, { capture: true, passive: true });
  return menu;
}

function place(button, align) {
  const r = button.getBoundingClientRect();
  const w = menu.offsetWidth;
  const h = menu.offsetHeight;
  const left = align === 'end' ? r.right - w : r.left;
  menu.style.left = `${Math.max(8, Math.min(left, innerWidth - w - 8))}px`;
  menu.style.top = `${r.bottom + 6 + h > innerHeight - 8 ? Math.max(8, r.top - h - 6) : r.bottom + 6}px`;
}

export function closeMenu(restoreFocus = false) {
  if (!opener) return;
  menu.hidden = true;
  opener.setAttribute('aria-expanded', 'false');
  if (restoreFocus) opener.focus({ preventScroll: true });
  opener = null;
}

// Пункт-раскрывашка { icon, label, more: [[заголовок, текст], …] }: пояснение показывается в самом меню, меню становится выше; меню не закрывается.
function appendMore(item) {
  const b = el('button', 'amenu__i amenu__i--more');
  b.type = 'button';
  b.setAttribute('role', 'menuitem');
  b.setAttribute('aria-expanded', 'false');
  const chev = icon('chev-down', 'icon--sm');
  b.append(icon(item.icon, 'icon--sm'), el('span', 'amenu__t', item.label));
  b.append(chev);
  const box = el('div', 'amenu__more');
  box.hidden = true;
  item.more.forEach(([title, text]) => {
    const p = el('p', 'amenu__p');
    p.append(el('b', '', title), ` — ${text}`);
    box.append(p);
  });
  b.addEventListener('click', () => {
    const open = box.hidden;
    box.hidden = !open;
    b.setAttribute('aria-expanded', String(open));
    chev.replaceChildren(...icon(open ? 'chev-up' : 'chev-down').childNodes);
    place(opener, menu.dataset.align);
  });
  menu.append(b, box);
}

export function openMenu(button, items, { label = 'Действия', align = 'end', cls = '' } = {}) {
  ensure();
  if (opener === button) {
    closeMenu(true);
    return;
  }
  closeMenu(false);
  opener = button;
  // У кнопки внутри открытого модального окна меню живёт в самом окне: иначе окно закрывает его и не даёт в него попасть.
  const host = button.closest('dialog[open]') ?? document.body;
  if (menu.parentNode !== host) host.append(menu);
  menu.setAttribute('aria-label', label);
  menu.className = cls ? `amenu ${cls}` : 'amenu';
  menu.replaceChildren();

  items.forEach((item) => {
    if (item === '-') {
      menu.append(el('div', 'amenu__sep'));
      return;
    }
    if (item.head) {
      menu.append(el('p', 'amenu__h', item.head));
      return;
    }
    if (item.more) {
      appendMore(item);
      return;
    }
    const b = el('button', `amenu__i${item.danger ? ' amenu__i--danger' : ''}`);
    b.type = 'button';
    b.setAttribute('role', item.current === undefined ? 'menuitem' : 'menuitemradio');
    if (item.current !== undefined) b.setAttribute('aria-checked', String(item.current));
    if (item.lead) b.append(item.lead);
    else if (item.icon) b.append(icon(item.icon, 'icon--sm'));
    const text = el('span', 'amenu__t');
    text.append(item.label);
    if (item.hint) text.append(el('small', '', item.hint));
    b.append(text);
    if (item.side) b.append(el('small', 'amenu__s', item.side));
    if (item.current !== undefined) b.append(icon('check', 'icon--sm icon--current'));
    b.addEventListener('click', () => {
      closeMenu(!item.noFocus);
      item.run?.();
    });
    menu.append(b);
  });

  menu.hidden = false;
  button.setAttribute('aria-expanded', 'true');
  menu.dataset.align = align;
  place(button, align);
  menu.style.animation = 'none';
  void menu.offsetWidth;
  menu.style.animation = '';
  (menu.querySelector('[aria-checked="true"]') ?? menu.querySelector('.amenu__i'))?.focus({ preventScroll: true });
}
