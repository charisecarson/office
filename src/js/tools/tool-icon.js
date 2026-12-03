import { el, icon } from '../text.js';
import { config } from '../api.js';

// Значок страницы-инструмента: выбор в настройках страницы (cfg.icon) и перерисовка вкладки в разделах проекта.
// Список приходит с сервера (Tools::ICONS), чтобы клиент и проверка на сервере не расходились.
const names = () => config.toolIcons ?? {};

// Ряд кнопок-значков; текущий отмечен aria-pressed. onPick получает имя значка.
export function iconPicker(current, onPick, label = 'Значок страницы') {
  const box = el('div', 'icons-pick tool-icons');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', label);
  for (const [name, title] of Object.entries(names())) {
    const b = el('button', 'icon-btn icon-btn--sm');
    b.type = 'button';
    b.dataset.icon = name;
    b.setAttribute('aria-pressed', String(name === current));
    b.setAttribute('aria-label', title);
    b.title = title;
    b.append(icon(name, 'icon--sm'));
    b.addEventListener('click', () => {
      box.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      onPick(name);
    });
    box.append(b);
  }
  return box;
}

// Значок вкладки страницы key в разделах проекта: name не из списка не применяется.
export function paintTabIcon(key, name) {
  const use = document.querySelector(`[data-tool-tab="${key}"] use`);
  if (use && name in names()) use.setAttribute('href', `#i-${name}`);
}
