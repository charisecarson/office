// Правая колонка экранов проекта и задачи: «Свернуть колонку» / «Развернуть колонку». На компьютере выбор общий на всём сайте
// и хранится в куке office_side (0 — свёрнута; сервер сразу рисует нужное состояние), на телефоне колонка по умолчанию закрыта
// и открывается на весь экран.
const COOKIE = 'office_side';

export function initSideToggle() {
  const rcol = document.querySelector('.rcol');
  const buttons = [...document.querySelectorAll('[data-side-toggle]')];
  if (!rcol || !buttons.length) return;
  const phone = matchMedia('(max-width: 760px)');

  const isOpen = () => (phone.matches ? rcol.hasAttribute('data-phone-open') : !rcol.hidden);

  const paint = () => {
    const open = isOpen();
    const label = open ? 'Свернуть колонку' : 'Развернуть колонку';
    buttons.forEach((b) => {
      b.setAttribute('aria-pressed', String(open));
      b.setAttribute('aria-expanded', String(open));
      if (b.dataset.sideLabel) return;
      b.setAttribute('aria-label', label);
      b.title = label;
      const text = b.querySelector('span');
      if (text) text.textContent = label;
    });
  };

  const toggle = () => {
    if (phone.matches) {
      rcol.toggleAttribute('data-phone-open');
    } else {
      rcol.hidden = !rcol.hidden;
      const secure = location.protocol === 'https:' ? '; Secure' : '';
      document.cookie = `${COOKIE}=${rcol.hidden ? 0 : 1}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
    }
    paint();
  };

  buttons.forEach((b) => b.addEventListener('click', toggle));
  rcol.querySelector('[data-side-close]')?.addEventListener('click', () => {
    if (isOpen()) toggle();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && phone.matches && isOpen() && !document.querySelector('dialog[open], details[open]')) toggle();
  });
  phone.addEventListener('change', () => {
    rcol.removeAttribute('data-phone-open');
    paint();
  });
  paint();
}
