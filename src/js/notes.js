import Sortable from 'sortablejs/modular/sortable.core.esm.js';
import { api } from './api.js';
import { toast } from './toast.js';
import { confirmDialog } from './dialog.js';
import { startEdit, hasOpenEditor } from './note-edit.js';
import { openMenu } from './action-menu.js';
import { when } from './text.js';
import { setView } from './task-view.js';
import { navList } from './pn-nav.js';

const changed = () => document.dispatchEvent(new CustomEvent('office:notes-changed'));

// Длинный пост сворачивается (макет: выше 260 px — до 200 px и «Показать целиком»), закреплённый — нет.
const TALL = 260;
const heights = new ResizeObserver((entries) => entries.forEach(({ target }) => measure(target.closest('.post'))));

function measure(article) {
  const body = article?.querySelector('.post__b');
  const more = article?.querySelector('[data-note-more]');
  if (!body || !more) return;
  const tall = !article.hasAttribute('data-pinned') && body.firstElementChild.offsetHeight > TALL;
  if (!tall) {
    body.removeAttribute('data-clamped');
    more.hidden = true;
    return;
  }
  const open = article.hasAttribute('data-expanded');
  body.toggleAttribute('data-clamped', !open);
  more.hidden = false;
  more.textContent = open ? 'Свернуть' : 'Показать целиком';
  more.setAttribute('aria-expanded', String(open));
}

// Посты задачи (макет `task.*`): порядок задаёт владелица (перетаскивание, ручка ↑ / ↓, Alt + ↑ / ↓, «Выше» / «Ниже» в меню;
// новый пост внизу), закреплённые первыми целиком (порядок меняется внутри группы), фильтры «Все / Для клиентов / Только для меня»,
// меню «…» у поста. Редактор, версии, картинки и черновики — note-edit.js.
export function initNotes(nodeId) {
  const feed = document.querySelector('[data-notes-feed]');
  if (!feed) return;
  const template = document.querySelector('[data-note-template]');
  const empty = feed.querySelector('[data-notes-empty]');
  const none = feed.querySelector('[data-notes-none]');
  const fold = document.querySelector('[data-notes-fold][aria-controls="task-feed"]') ?? document.querySelector('[data-notes-fold]');
  const filters = document.querySelector('[data-post-filters]');
  const counter = document.querySelector('[data-tab-count="posts"]');
  const pnav = document.querySelector('[data-pnp-nav]');
  const pnavEmpty = document.querySelector('[data-pnp-empty]');
  const articles = () => [...feed.querySelectorAll(':scope > article.post[data-note]')].filter((a) => a.dataset.note !== '0');
  let filter = 'all';
  let seq = 0;

  const fits = (a) => filter === 'all' || (filter === 'cl' ? a.hasAttribute('data-client-visible') : !a.hasAttribute('data-client-visible'));

  // Новый пост в редакторе всегда последний: остальные встают перед ним.
  const order = () => {
    const anchor = feed.querySelector(':scope > .post.is-new') ?? empty;
    articles()
      .sort((a, b) => Number(b.hasAttribute('data-pinned')) - Number(a.hasAttribute('data-pinned')) || Number(a.dataset.i) - Number(b.dataset.i))
      .forEach((a) => feed.insertBefore(a, anchor));
  };

  // Порядок: у каждого поста номер data-i (место в списке владелицы). Закреплённые показываются первыми, но номера общие, поэтому
  // открепление возвращает пост на прежнее место. Двигать можно только внутри своей группы (закреплённые / остальные).
  const ranked = () => articles().sort((a, b) => Number(a.dataset.i) - Number(b.dataset.i));
  const sameGroup = (a, b) => a.hasAttribute('data-pinned') === b.hasAttribute('data-pinned');
  const renumber = () => ranked().forEach((a, i) => { a.dataset.i = String(i + 1); });
  let good = [];
  let lastSent = [];
  let epoch = 0;
  let queue = Promise.resolve();
  const restore = () => {
    const rank = new Map(good.map((id, i) => [String(id), i + 1]));
    let tail = good.length;
    articles().forEach((a) => { a.dataset.i = String(rank.get(a.dataset.note) ?? (tail += 1)); });
    renumber();
    lastSent = ranked().map((a) => Number(a.dataset.note));
    sync();
  };
  const sendOrder = () => {
    const sent = ranked().map((a) => Number(a.dataset.note));
    if (sent.join() === lastSent.join()) return;
    lastSent = sent;
    const mine = epoch;
    queue = queue.then(async () => {
      if (mine !== epoch) return;
      try {
        await api(`/nodes/${nodeId}/notes/reorder`, { method: 'POST', body: { ids: sent } });
        good = sent;
      } catch (err) {
        epoch += 1;
        restore();
        toast(err.message, 'error');
      }
    });
  };
  const neighbour = (article, up) => {
    const group = articles().filter((a) => !a.hidden && sameGroup(a, article));
    return group[group.indexOf(article) + (up ? -1 : 1)] ?? null;
  };
  const move = (article, up) => {
    const other = neighbour(article, up);
    if (!other) return false;
    [article.dataset.i, other.dataset.i] = [other.dataset.i, article.dataset.i];
    sync();
    sendOrder();
    return true;
  };

  // Навигатор по постам в правой колонке: названия постов в порядке на экране (закреплённые первыми); у поста без названия — начало текста.
  // Подсветка текущего поста идёт по прокрутке: текущий — последний, чей верх выше линии на середине высоты окна.
  const NONE = 'Без названия';
  const nameOf = (a) => a.querySelector('[data-note-title]')?.textContent.trim() || a.dataset.excerpt?.trim() || NONE;
  let current = '';
  const mark = () => {
    if (!pnav || pnav.hidden) return;
    const shown = articles().filter((a) => !a.hidden && a.offsetParent);
    const line = window.innerHeight * 0.5;
    let cur = shown[0] ?? null;
    shown.forEach((a) => { if (a.getBoundingClientRect().top <= line) cur = a; });
    const id = cur?.dataset.note ?? '';
    if (id === current) return;
    current = id;
    let active = null;
    pnav.querySelectorAll('a[data-pn-go]').forEach((link) => {
      const on = link.dataset.pnGo === id;
      if (on) {
        link.setAttribute('aria-current', 'location');
        active = link;
      } else {
        link.removeAttribute('aria-current');
      }
    });
    const ul = pnav.querySelector('ul');
    if (!active || !ul || ul.scrollHeight <= ul.clientHeight) return;
    const box = ul.getBoundingClientRect();
    const at = active.getBoundingClientRect();
    if (at.top < box.top) ul.scrollTop -= box.top - at.top;
    else if (at.bottom > box.bottom) ul.scrollTop += at.bottom - box.bottom;
  };
  let frame = 0;
  const schedule = () => {
    if (!pnav || frame) return;
    frame = requestAnimationFrame(() => { frame = 0; mark(); });
  };
  const renderPostsNav = () => {
    if (!pnav) return;
    const all = articles();
    pnav.replaceChildren();
    pnav.hidden = all.length === 0;
    if (pnavEmpty) pnavEmpty.hidden = all.length > 0;
    current = '';
    if (all.length) pnav.append(navList(all.map((a) => ({ id: a.dataset.note, href: `#note-${a.dataset.note}`, label: nameOf(a), title: nameOf(a) }))));
    schedule();
  };

  const sync = () => {
    order();
    const all = articles();
    all.forEach((a) => { a.hidden = !fits(a); });
    const slot = feed.querySelector('.post.is-new');
    empty.hidden = all.length > 0 || Boolean(slot);
    none.hidden = !all.length || all.some((a) => !a.hidden);
    if (fold) fold.hidden = !all.some((a) => !a.hidden);
    if (counter) counter.textContent = String(all.length);
    renderPostsNav();
  };

  const setFilter = (k) => {
    filter = k;
    filters?.querySelectorAll('[data-post-filter]').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.postFilter === k)));
    sync();
  };

  const paintPin = (article, pinned) => {
    article.toggleAttribute('data-pinned', pinned);
    article.querySelector('[data-pin-mark]').hidden = !pinned;
    if (pinned) article.removeAttribute('data-expanded');
    measure(article);
  };

  const paintVisible = (article, visible) => {
    article.toggleAttribute('data-client-visible', visible);
    article.querySelector('[data-note-hidden]').hidden = visible;
  };

  const paint = (article, note) => {
    article.id = `note-${note.id}`;
    article.dataset.note = String(note.id);
    article.dataset.excerpt = note.excerpt;
    const title = article.querySelector('[data-note-title]');
    title.textContent = note.title ?? '';
    title.hidden = !note.title;
    article.querySelector('[data-note-body]').innerHTML = note.view;
    const date = article.querySelector('[data-note-date]');
    if (date && note.created_at) {
      date.dateTime = note.created_at;
      date.textContent = when(note.created_at);
    }
    article.querySelector('[data-note-menu]').setAttribute('aria-label', note.title ? `Действия с постом «${note.title}»` : 'Действия с постом');
    article.querySelector('[data-note-grip]')?.setAttribute('aria-label', note.title ? `Порядок поста «${note.title}»: Alt + ↑ / ↓` : 'Порядок поста: Alt + ↑ / ↓');
    paintVisible(article, Boolean(note.client_visible));
    paintPin(article, Boolean(note.pinned));
    heights.observe(article.querySelector('[data-note-body]'));
  };

  const makeArticle = (note) => {
    const article = template.content.firstElementChild.cloneNode(true);
    article.dataset.i = String(seq += 1);
    article.setAttribute('data-expanded', '');
    paint(article, note);
    return article;
  };

  const goPost = (article, block = 'center') => {
    if (!article) return;
    setView('posts');
    if (!fits(article)) setFilter('all');
    article.setAttribute('data-expanded', '');
    measure(article);
    article.scrollIntoView({ block });
    article.focus({ preventScroll: true });
  };

  const withEditor = async (host, note, restore) => {
    const controller = await startEdit(host, note, {
      nodeId,
      onSaved: (saved) => restore(saved),
      onCancel: () => restore(null),
    });
    if (!controller) restore(null);
  };

  const edit = async (article) => {
    if (hasOpenEditor()) {
      toast('Сначала сохрани или отмени открытый пост.', 'error');
      return;
    }
    const id = Number(article.dataset.note);
    let fresh;
    try {
      fresh = await api(`/notes/${id}`);
    } catch (err) {
      toast(err.message, 'error');
      if (err.status === 404) {
        article.remove();
        sync();
      }
      return;
    }
    const sheet = article.querySelector('[data-note-sheet]');
    const host = document.createElement('div');
    sheet.hidden = true;
    article.append(host);
    article.scrollIntoView({ block: 'nearest' });
    await withEditor(host, fresh, (saved) => {
      host.remove();
      sheet.hidden = false;
      if (saved) {
        article.setAttribute('data-expanded', '');
        paint(article, saved);
        sync();
        changed();
      }
    });
  };

  const patch = async (article, body, done) => {
    try {
      const saved = await api(`/notes/${article.dataset.note}`, { method: 'PATCH', body });
      done(saved);
      sync();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const remove = async (article) => {
    const title = article.querySelector('[data-note-title]').textContent;
    const ok = await confirmDialog({
      title: 'Удалить пост?',
      text: `${title ? `«${title}» удалится` : 'Пост удалится'} вместе с историей версий. Файлы останутся в списке файлов задачи, связи чек-листа с постом пропадут. Вернуть будет нельзя.`,
      ok: 'Удалить',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/notes/${article.dataset.note}`, { method: 'DELETE' });
      const gone = Number(article.dataset.note);
      good = good.filter((n) => n !== gone);
      lastSent = lastSent.filter((n) => n !== gone);
      article.remove();
      renumber();
      sync();
      changed();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  feed.addEventListener('click', (e) => {
    const more = e.target.closest('[data-note-more]');
    if (more) {
      const article = more.closest('.post');
      article.toggleAttribute('data-expanded');
      measure(article);
      return;
    }
    const button = e.target.closest('[data-note-menu]');
    if (!button) return;
    const article = button.closest('article.post');
    const pinned = article.hasAttribute('data-pinned');
    const visible = article.hasAttribute('data-client-visible');
    openMenu(button, [
      { icon: 'pencil', label: 'Править', run: () => edit(article) },
      ...(neighbour(article, true) ? [{ icon: 'chev-up', label: 'Выше', run: () => move(article, true) }] : []),
      ...(neighbour(article, false) ? [{ icon: 'chev-down', label: 'Ниже', run: () => move(article, false) }] : []),
      { icon: 'pin', label: pinned ? 'Открепить' : 'Закрепить', run: () => patch(article, { is_pinned: !pinned }, (saved) => {
        paintPin(article, Boolean(saved.pinned));
        toast(saved.pinned ? 'Пост закреплён наверху.' : 'Пост откреплён.');
      }) },
      { icon: visible ? 'eye-off' : 'user', label: visible ? 'Скрыть от клиентов' : 'Показать клиентам', run: () => patch(article, { client_visible: !visible }, (saved) => {
        paintVisible(article, Boolean(saved.client_visible));
        toast(saved.client_visible ? 'Пост виден клиентам проекта.' : 'Пост скрыт от клиентов.');
      }) },
      '-',
      { icon: 'trash', label: 'Удалить пост', danger: true, run: () => remove(article) },
    ], { label: button.getAttribute('aria-label') });
  });

  document.querySelectorAll('[data-note-new]').forEach((b) => b.addEventListener('click', async () => {
    if (hasOpenEditor()) {
      toast('Сначала сохрани или отмени открытый пост.', 'error');
      return;
    }
    setView('posts');
    if (filter !== 'all') setFilter('all');
    const slot = document.createElement('article');
    slot.className = 'post is-new';
    slot.dataset.note = '0';
    feed.insertBefore(slot, empty);
    sync();
    slot.scrollIntoView({ block: 'nearest' });
    await withEditor(slot, null, (saved) => {
      if (saved) {
        slot.replaceWith(makeArticle(saved));
        good = [...good, saved.id];
        lastSent = [...lastSent, saved.id];
        changed();
      } else {
        slot.remove();
      }
      sync();
    });
  }));

  filters?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-post-filter]');
    if (chip) setFilter(chip.dataset.postFilter);
  });

  // «Развернуть / свернуть посты»: все посты разом; выбор запоминается для всего сайта.
  const FOLD_KEY = 'office-notes-expanded';
  const readFold = () => {
    try { return localStorage.getItem(FOLD_KEY) === '1'; } catch { return false; }
  };
  const saveFold = (open) => {
    try { localStorage.setItem(FOLD_KEY, open ? '1' : '0'); } catch {}
  };
  const paintFold = (open) => {
    if (!fold) return;
    fold.setAttribute('aria-expanded', String(open));
    fold.querySelector('[data-fold-text]').textContent = open ? 'Свернуть посты' : 'Развернуть посты';
    fold.querySelector('use').setAttribute('href', open ? '#i-chev-up' : '#i-chev-down');
  };
  const applyFold = (open) => {
    articles().forEach((a) => {
      a.toggleAttribute('data-expanded', open);
      measure(a);
    });
    paintFold(open);
  };
  fold?.addEventListener('click', () => {
    const open = fold.getAttribute('aria-expanded') !== 'true';
    saveFold(open);
    applyFold(open);
  });

  // Ссылки на пост («в посте» у файла, пункт чек-листа, адрес #note-N) открывают вкладку «Посты» и подсвечивают пост.
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#note-"]');
    if (!a || e.defaultPrevented) return;
    const article = document.querySelector(a.getAttribute('href'));
    if (!article?.matches('article.post')) return;
    e.preventDefault();
    history.replaceState(null, '', a.getAttribute('href'));
    goPost(article, a.closest('[data-pnp-nav]') ? 'start' : 'center');
  });
  const fromHash = () => {
    const article = /^#note-\d+$/.test(location.hash) ? document.querySelector(location.hash) : null;
    if (article?.matches('article.post')) goPost(article);
  };
  window.addEventListener('hashchange', fromHash);
  document.addEventListener('scroll', schedule, { capture: true, passive: true });
  window.addEventListener('resize', schedule);

  const initialOpen = readFold();
  articles().forEach((a) => {
    a.dataset.i = String(seq += 1);
    if (initialOpen) a.setAttribute('data-expanded', '');
    heights.observe(a.querySelector('[data-note-body]'));
  });
  paintFold(initialOpen);
  good = ranked().map((a) => Number(a.dataset.note));
  lastSent = good;
  sync();
  fromHash();

  // Перетаскивание мышью и касанием за ручку (на касании после короткой задержки, чтобы страница прокручивалась) и клавиатура:
  // ↑ / ↓ на ручке, Alt + ↑ / ↓ на любой кнопке шапки поста. Через границу закрепа пост не уходит.
  Sortable.create(feed, {
    handle: '[data-note-grip]',
    draggable: 'article.post[data-note]:not(.is-new)',
    animation: 180,
    ghostClass: 'is-ghost',
    fallbackOnBody: true,
    swapThreshold: 0.65,
    delay: 200,
    delayOnTouchOnly: true,
    touchStartThreshold: 8,
    onMove: (e) => e.related.matches('article.post[data-note]:not(.is-new)') && sameGroup(e.dragged, e.related),
    onEnd: (e) => {
      const group = articles().filter((a) => sameGroup(a, e.item));
      const numbers = group.map((a) => Number(a.dataset.i)).sort((a, b) => a - b);
      group.forEach((a, i) => { a.dataset.i = String(numbers[i]); });
      sync();
      sendOrder();
    },
  });
  feed.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    const grip = e.target.closest?.('[data-note-grip]');
    if (!grip && !(e.altKey && e.target.closest?.('.post__h'))) return;
    e.preventDefault();
    const target = e.target;
    if (move(target.closest('article.post'), e.key === 'ArrowUp')) target.focus();
  });
}
