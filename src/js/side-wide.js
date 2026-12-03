// Ширина правой колонки проекта и задачи: кнопка «Развернуть шире» / «Сделать уже» в футере колонки (не зависит от чек-листа).
// Выбор общий для всех страниц и хранится в браузере; на телефоне кнопки нет.
const KEY = 'office-checklist-wide';

const stored = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};

export function initSideWide() {
  const rcol = document.querySelector('.rcol');
  const button = rcol?.querySelector('[data-side-wide]');
  if (!rcol || !button) return;
  const text = button.querySelector('span');
  const paint = (on) => {
    rcol.toggleAttribute('data-wide', on);
    button.setAttribute('aria-pressed', String(on));
    if (text) text.textContent = on ? 'Сделать уже' : 'Развернуть шире';
  };
  paint(stored());
  button.addEventListener('click', () => {
    const on = !rcol.hasAttribute('data-wide');
    paint(on);
    try {
      localStorage.setItem(KEY, on ? '1' : '0');
    } catch {
      /* память браузера недоступна: выбор не сохраняется */
    }
  });
}
