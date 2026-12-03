import Sortable from 'sortablejs/modular/sortable.core.esm.js';
import { api } from './api.js';
import { toast } from './toast.js';
import { confirmDialog, editorDialog } from './dialog.js';
import { startEdit, hasOpenEditor } from './note-edit.js';
import { setClientFlag } from './client-flag.js';
import { navList } from './pn-nav.js';

const store = {
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
    } catch {
      // Хранилище недоступно: состояние живёт до закрытия страницы.
    }
  },
};

// Блок «Заметки проекта»: правка в окне, порядок (перетаскивание, Alt + ↑ / ↓, пункты «Выше» / «Ниже»), сворачивание заметок
// и всего блока. Блок самодостаточен: ищет разметку внутри root. На странице задачи (шаг 3б) тот же блок стоит липкой колонкой
// справа от постов и получает навигатор: ссылки на заметки, клик раскрывает заметку, прокручивает к ней и ставит на неё фокус.
export function initProjectNotes(projectId, root = document) {
  const block = root.querySelector('[data-project-notes]');
  if (!block) return;
  const list = block.querySelector('[data-snotes]');
  const empty = block.querySelector('[data-snotes-empty]');
  const template = root.querySelector('[data-snote-template]');
  const articles = () => [...list.querySelectorAll(':scope > .snote[data-note]')];
  const ids = () => articles().map((a) => Number(a.dataset.note));
  const nav = block.querySelector('[data-pn-nav]');
  const nameOf = (article) => article.querySelector('.snote__title')?.textContent.trim() || '';
  const NONE = 'Без названия';

  // Навигатор: названия заметок по порядку на экране; меньше двух заметок — не показывается.
  const renderNav = () => {
    if (!nav) return;
    const items = articles();
    nav.replaceChildren();
    nav.hidden = items.length < 2;
    if (nav.hidden) return;
    nav.append(navList(items.map((article) => {
      const name = nameOf(article);
      const lead = article.querySelector('.snote__x')?.textContent.trim();
      return {
        id: article.dataset.note,
        href: `#pnote-${article.dataset.note}`,
        label: name || NONE,
        title: name || (lead ? `${NONE}: ${lead}` : NONE),
      };
    })));
  };
  const sync = () => {
    if (empty) empty.hidden = articles().length > 0;
    paintFold();
    renderNav();
  };

  // Свёрнутость хранит браузер по проекту: заметки — список номеров, блок целиком — отдельный ключ.
  const noteKey = `office-pnotes-collapsed-${projectId}`;
  const blockKey = `office-pnotes-block-${projectId}`;
  const readCollapsed = () => {
    try {
      const raw = JSON.parse(store.get(noteKey) ?? '[]');
      return Array.isArray(raw) ? raw.map(String) : [];
    } catch {
      return [];
    }
  };
  const writeCollapsed = () => {
    const open = articles().filter((a) => a.hasAttribute('data-collapsed')).map((a) => a.dataset.note);
    store.set(noteKey, open.length ? JSON.stringify(open) : null);
  };
  const labelOf = (article) => nameOf(article) || 'без заголовка';

  const setCollapsed = (article, collapsed) => {
    article.toggleAttribute('data-collapsed', collapsed);
    const button = article.querySelector('[data-snote-toggle]');
    button.setAttribute('aria-expanded', String(!collapsed));
    button.setAttribute('aria-label', `${collapsed ? 'Развернуть' : 'Свернуть'} заметку «${labelOf(article)}»`);
    button.title = collapsed ? 'Развернуть' : 'Свернуть';
    paintFold();
  };
  // «Свернуть / развернуть заметки»: все заметки разом; подпись зависит от того, свёрнуты ли все. Свёрнутость, как и раньше, помнит браузер.
  const fold = block.querySelector('[data-notes-fold]');
  function paintFold() {
    if (!fold) return;
    const items = articles();
    const all = items.length > 0 && items.every((a) => a.hasAttribute('data-collapsed'));
    fold.hidden = items.length === 0;
    fold.setAttribute('aria-expanded', String(!all));
    fold.querySelector('[data-fold-text]').textContent = all ? 'Развернуть заметки' : 'Свернуть заметки';
    fold.querySelector('use').setAttribute('href', all ? '#i-chev-down' : '#i-chev-up');
  }
  const setBlockCollapsed = (collapsed) => {
    block.toggleAttribute('data-collapsed', collapsed);
    const button = block.querySelector('[data-pn-toggle]');
    button.setAttribute('aria-expanded', String(!collapsed));
    button.setAttribute('aria-label', `${collapsed ? 'Развернуть' : 'Свернуть'} заметки проекта`);
    button.title = collapsed ? 'Развернуть' : 'Свернуть';
  };

  const paint = (article, note) => {
    article.dataset.note = String(note.id);
    article.id = `pnote-${note.id}`;
    const title = article.querySelector('.snote__title');
    title.textContent = note.title ?? '';
    title.hidden = !note.title;
    const lead = article.querySelector('.snote__x');
    lead.textContent = note.excerpt ?? '';
    lead.hidden = Boolean(note.title);
    article.querySelector('[data-note-body]').innerHTML = note.view;
    setClientFlag(article, note.client_visible);
    setCollapsed(article, article.hasAttribute('data-collapsed'));
    renderNav();
  };

  const make = (note) => {
    const article = template.content.firstElementChild.cloneNode(true);
    paint(article, note);
    return article;
  };

  const saved = new Set(readCollapsed());
  articles().forEach((a) => setCollapsed(a, saved.has(a.dataset.note)));
  setBlockCollapsed(store.get(blockKey) === '1');
  renderNav();

  fold?.addEventListener('click', () => {
    const collapse = fold.getAttribute('aria-expanded') === 'true';
    articles().forEach((a) => setCollapsed(a, collapse));
    writeCollapsed();
  });

  block.querySelector('[data-pn-head]').addEventListener('click', () => {
    setBlockCollapsed(!block.hasAttribute('data-collapsed'));
    store.set(blockKey, block.hasAttribute('data-collapsed') ? '1' : null);
  });

  // Порядок: последний принятый сервером — точка возврата, если запрос не прошёл. Запросы идут по очереди; после отказа
  // уже поставленные в очередь запросы отменяются, чтобы сервер и страница не разошлись.
  let good = ids();
  let last = good;
  let epoch = 0;
  let queue = Promise.resolve();
  const restore = () => {
    const byId = new Map(articles().map((a) => [Number(a.dataset.note), a]));
    const known = good.filter((id) => byId.has(id));
    const rest = [...byId.keys()].filter((id) => !known.includes(id));
    list.append(...[...known, ...rest].map((id) => byId.get(id)));
    last = ids();
    renderNav();
  };
  const sendOrder = () => {
    renderNav();
    const sent = ids();
    if (sent.join() === last.join()) return;
    last = sent;
    const mine = epoch;
    queue = queue.then(async () => {
      if (mine !== epoch) return;
      try {
        await api(`/projects/${projectId}/notes/reorder`, { method: 'POST', body: { ids: sent } });
        good = sent;
      } catch (err) {
        epoch += 1;
        restore();
        toast(err.message, 'error');
      }
    });
  };

  const move = (article, up) => {
    const sibling = up ? article.previousElementSibling : article.nextElementSibling;
    if (!sibling) return false;
    if (up) sibling.before(article); else sibling.after(article);
    sendOrder();
    return true;
  };

  Sortable.create(list, {
    handle: '[data-snote-grip]',
    draggable: '.snote',
    animation: 180,
    ghostClass: 'is-ghost',
    fallbackOnBody: true,
    swapThreshold: 0.65,
    delay: 200,
    delayOnTouchOnly: true,
    touchStartThreshold: 8,
    onEnd: sendOrder,
  });

  // С клавиатуры: ↑ / ↓ на ручке и Alt + ↑ / ↓ на любой кнопке шапки заметки.
  list.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    const grip = e.target.closest?.('[data-snote-grip]');
    if (!grip && !(e.altKey && e.target.closest?.('.snote__h'))) return;
    e.preventDefault();
    const target = e.target;
    if (move(target.closest('.snote'), e.key === 'ArrowUp')) target.focus();
  });

  const editInDialog = async (note, done) => {
    if (hasOpenEditor()) {
      toast('Сначала сохрани или отмени открытый пост.', 'error');
      return;
    }
    const { dialog, host } = editorDialog(note ? 'Заметка проекта' : 'Новая заметка проекта');
    const controller = await startEdit(host, note, {
      nodeId: projectId,
      onSaved: (savedNote) => {
        dialog.close();
        done(savedNote);
      },
      onCancel: () => dialog.close(),
    });
    if (!controller) dialog.close();
  };

  list.addEventListener('click', async (e) => {
    const article = e.target.closest('article.snote');
    if (!article) return;
    const id = Number(article.dataset.note);
    const step = e.target.closest('[data-snote-move]');
    if (step) {
      article.querySelector('details.menu')?.removeAttribute('open');
      move(article, step.dataset.snoteMove === 'up');
    } else if (e.target.closest('[data-note-edit]')) {
      try {
        const fresh = await api(`/notes/${id}`);
        await editInDialog(fresh, (savedNote) => paint(article, savedNote));
      } catch (err) {
        toast(err.message, 'error');
        if (err.status === 404) {
          article.remove();
          sync();
        }
      }
    } else if (e.target.closest('[data-note-delete]')) {
      article.querySelector('details.menu')?.removeAttribute('open');
      const ok = await confirmDialog({
        title: 'Удалить заметку проекта?',
        text: 'Заметка удалится вместе с историей версий. Вернуть будет нельзя.',
        ok: 'Удалить',
        danger: true,
      });
      if (!ok) return;
      try {
        await api(`/notes/${id}`, { method: 'DELETE' });
        article.remove();
        good = good.filter((n) => n !== id);
        last = last.filter((n) => n !== id);
        writeCollapsed();
        sync();
      } catch (err) {
        toast(err.message, 'error');
      }
    } else if (e.target.closest('[data-snote-head]') && !e.target.closest('a')) {
      setCollapsed(article, !article.hasAttribute('data-collapsed'));
      writeCollapsed();
    }
  });

  // Новая заметка встаёт в конец списка (как на сервере) и открыта; если блок был свёрнут, раскрывается.
  const append = (note) => {
    const article = make(note);
    list.append(article);
    good = [...good.filter((n) => n !== note.id), note.id];
    last = [...last.filter((n) => n !== note.id), note.id];
    sync();
    if (block.hasAttribute('data-collapsed')) {
      setBlockCollapsed(false);
      store.set(blockKey, null);
    }
  };

  block.querySelectorAll('[data-snote-full]').forEach((button) => button.addEventListener('click', () => {
    editInDialog(null, append);
  }));

  // Переход по навигатору. В липкой колонке с собственной прокруткой прокручивается только она, страница стоит на месте;
  // в одной колонке (телефон, узкий экран) — страница.
  nav?.addEventListener('click', (e) => {
    const link = e.target.closest('[data-pn-go]');
    if (!link) return;
    e.preventDefault();
    const article = articles().find((a) => a.dataset.note === link.dataset.pnGo);
    if (!article) return;
    if (block.hasAttribute('data-collapsed')) {
      setBlockCollapsed(false);
      store.set(blockKey, null);
    }
    if (article.hasAttribute('data-collapsed')) {
      setCollapsed(article, false);
      writeCollapsed();
    }
    const scroller = block.closest('[data-pn-scroll]');
    const inner = scroller && scroller.scrollHeight > scroller.clientHeight + 1 && getComputedStyle(scroller).overflowY !== 'visible';
    if (inner) {
      const gap = nav.getBoundingClientRect().height + 8;
      const top = article.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - gap;
      scroller.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    } else if (!scroller || getComputedStyle(scroller).position !== 'sticky') {
      article.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    article.focus({ preventScroll: true });
    article.classList.add('is-hl');
    setTimeout(() => article.classList.remove('is-hl'), 1600);
  });
}
