import { icon } from './text.js';

// sticky — сообщение не уходит само: у него крестик, onClose вызывается при любом закрытии. code — технический код мелко
// под текстом (его можно переслать при ошибке). Возвращает функцию закрытия.
export function toast(message, kind = 'info', action = null, { sticky = false, onClose = null, code = '' } = {}) {
  const region = document.querySelector('[data-toasts]');
  if (!region || !message) return () => {};

  const el = document.createElement('div');
  el.className = kind === 'error' ? 'toast toast--error' : 'toast';
  const text = document.createElement('span');
  text.textContent = message;
  if (code) {
    const small = document.createElement('small');
    small.className = 'toast__code';
    small.textContent = `Код: ${code}`;
    text.append(small);
  }
  el.append(text);

  const drop = () => {
    el.remove();
    if (!region.children.length && typeof region.hidePopover === 'function' && region.matches(':popover-open')) {
      try {
        region.hidePopover();
      } catch {
        // игнорируем, если popover уже закрыт
      }
    }
  };

  const leave = () => {
    if (el.classList.contains('is-leaving')) return;
    onClose?.();
    el.classList.add('is-leaving');
    el.addEventListener('transitionend', drop, { once: true });
    setTimeout(drop, 600);
  };

  if (action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'toast__action';
    button.textContent = action.label;
    button.addEventListener('click', () => {
      leave();
      action.run();
    });
    el.append(button);
  }

  if (sticky) {
    el.classList.add('toast--sticky');
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'toast__action toast__close';
    close.setAttribute('aria-label', 'Закрыть');
    close.title = 'Закрыть';
    close.append(icon('x', 'icon--sm'));
    close.addEventListener('click', leave);
    el.append(close);
  }

  region.append(el);
  if (typeof region.showPopover === 'function') {
    if (!region.hasAttribute('popover')) region.setAttribute('popover', 'manual');
    try {
      if (region.matches(':popover-open')) region.hidePopover();
      region.showPopover();
    } catch {
      // запасной путь — обычный position: fixed
    }
  }
  if (!sticky) setTimeout(leave, action ? 8000 : kind === 'error' ? 6000 : 2800);
  return leave;
}

// Сообщение для следующей страницы: показывается после перехода.
const FLASH = 'office-flash';

export function flash(message) {
  try {
    sessionStorage.setItem(FLASH, message);
  } catch {
    // Хранилище недоступно: сообщение не покажется, действие уже выполнено.
  }
}

export function showFlash() {
  try {
    const message = sessionStorage.getItem(FLASH);
    if (!message) return;
    sessionStorage.removeItem(FLASH);
    toast(message);
  } catch {
    // Хранилище недоступно.
  }
}
