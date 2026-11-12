export function toast(message, kind = 'info') {
  const region = document.querySelector('[data-toasts]');
  if (!region || !message) return;

  const el = document.createElement('div');
  el.className = kind === 'error' ? 'toast toast--error' : 'toast';
  el.textContent = message;
  region.append(el);

  setTimeout(() => {
    el.classList.add('is-leaving');
    el.addEventListener('transitionend', () => el.remove(), { once: true });
    setTimeout(() => el.remove(), 600);
  }, kind === 'error' ? 6000 : 2800);
}
