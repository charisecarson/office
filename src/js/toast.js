export function toast(message, kind = 'info', action = null) {
  const region = document.querySelector('[data-toasts]');
  if (!region || !message) return;

  const el = document.createElement('div');
  el.className = kind === 'error' ? 'toast toast--error' : 'toast';
  const text = document.createElement('span');
  text.textContent = message;
  el.append(text);

  const leave = () => {
    if (el.classList.contains('is-leaving')) return;
    el.classList.add('is-leaving');
    el.addEventListener('transitionend', () => el.remove(), { once: true });
    setTimeout(() => el.remove(), 600);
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

  region.append(el);
  setTimeout(leave, action ? 8000 : kind === 'error' ? 6000 : 2800);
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
