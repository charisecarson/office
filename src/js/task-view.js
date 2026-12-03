// Вкладки экрана задачи (макет `task.*`): «Посты задачи», «Обсуждение»; до 1100 px ещё «Календарь», «Чек-лист», «Подзадачи» —
// туда переезжает правая колонка. Выбор ставится в data-view у .shell и помнится до закрытия вкладки браузера.
export const VIEW_EVENT = 'office:task-view';
const KEY = 'office-task-view';
const MAIN = ['posts', 'talk'];
const SIDE = ['cal', 'check', 'subs'];
const wide = matchMedia('(min-width: 1101px)');

const shell = () => document.querySelector('.shell');

export function currentView() {
  return shell()?.dataset.view ?? 'posts';
}

export function setView(value, { remember = true } = {}) {
  const root = shell();
  if (!root) return;
  let v = MAIN.includes(value) || SIDE.includes(value) ? value : 'posts';
  if (wide.matches && SIDE.includes(v)) v = 'posts';
  // Вкладки «Обсуждение» может не быть: в проекте оно выключено в настройках.
  if (!document.querySelector(`[data-task-tabs] [data-v="${v}"]`)) v = 'posts';
  const changed = root.dataset.view !== v;
  root.dataset.view = v;
  document.querySelectorAll('[data-task-tabs] [data-v]').forEach((b) => {
    if (b.dataset.v === v) {
      b.setAttribute('aria-current', 'true');
      if (b.parentElement.scrollWidth > b.parentElement.clientWidth) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } else b.removeAttribute('aria-current');
  });
  if (remember) {
    try {
      sessionStorage.setItem(KEY, v);
    } catch {
      // Хранилище недоступно: при перезагрузке откроются посты.
    }
  }
  if (changed) document.dispatchEvent(new CustomEvent(VIEW_EVENT, { detail: { view: v } }));
}

export function initTaskView() {
  const tabs = document.querySelector('[data-task-tabs]');
  if (!tabs) return;
  let saved = 'posts';
  try {
    saved = sessionStorage.getItem(KEY) || 'posts';
  } catch {
    saved = 'posts';
  }
  // Ссылка на пост, файлы или обсуждение открывает свою вкладку.
  const hash = location.hash;
  if (/^#note-\d+$/.test(hash)) saved = 'posts';
  else if (hash === '#talk') saved = 'talk';
  setView(saved, { remember: false });
  tabs.addEventListener('click', (e) => {
    const b = e.target.closest('[data-v]');
    if (b) setView(b.dataset.v);
  });
  wide.addEventListener('change', () => setView(currentView(), { remember: false }));
}
