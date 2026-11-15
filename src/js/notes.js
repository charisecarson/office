import { api } from './api.js';
import { toast } from './toast.js';
import { confirmDialog } from './dialog.js';
import { startEdit, hasOpenEditor } from './note-edit.js';
import { setClientFlag } from './client-flag.js';

const changed = () => document.dispatchEvent(new CustomEvent('office:notes-changed'));

// Длинный пост обрезается по высоте; полный текст открывается по клику.
const LIMIT = 600;
const heights = new ResizeObserver((entries) => entries.forEach(({ target }) => measure(target.closest('.note'))));

function watchHeight(article) {
  const prose = article.querySelector('[data-note-body]');
  if (prose) heights.observe(prose);
}

function measure(article) {
  const body = article?.querySelector('.note__body');
  const more = article?.querySelector('[data-note-more]');
  if (!body || !more) return;
  const tall = body.firstElementChild.offsetHeight > LIMIT + 60;
  if (!tall) {
    body.removeAttribute('data-clamped');
    more.hidden = true;
    return;
  }
  const open = article.hasAttribute('data-expanded');
  body.toggleAttribute('data-clamped', !open);
  more.hidden = false;
  more.textContent = open ? 'Свернуть' : 'Показать полностью';
}

function expandTarget() {
  const article = /^#note-\d+$/.test(location.hash) ? document.querySelector(location.hash) : null;
  if (!article?.classList.contains('note')) return;
  article.setAttribute('data-expanded', '');
  measure(article);
}

// Заметки в ленте задачи. Источник правды — разметка статей: закрепы собираются из неё.
export function initNotes(nodeId) {
  const feed = document.querySelector('[data-notes-feed]');
  if (!feed) return;
  const pins = document.querySelector('[data-pins]');
  const template = document.querySelector('[data-note-template]');
  const pinTemplate = document.querySelector('[data-pin-template]');
  const newButton = feed.querySelector('[data-note-new]');
  const articles = () => [...feed.querySelectorAll(':scope > article.note[data-note]')].filter((a) => a.dataset.note !== '0');

  const paint = (article, note) => {
    article.id = `note-${note.id}`;
    article.dataset.note = String(note.id);
    article.dataset.excerpt = note.excerpt;
    article.toggleAttribute('data-pinned', Boolean(note.pinned));
    const title = article.querySelector('.note__title');
    title.textContent = note.title ?? '';
    title.hidden = !note.title;
    article.querySelector('[data-note-body]').innerHTML = note.view;
    const author = article.querySelector('[data-note-author]');
    if (author && note.author) author.textContent = note.author;
    watchHeight(article);
    const pin = article.querySelector('[data-note-pin]');
    pin.classList.toggle('is-on', Boolean(note.pinned));
    pin.setAttribute('aria-pressed', String(Boolean(note.pinned)));
    pin.setAttribute('aria-label', note.pinned ? 'Открепить' : 'Закрепить');
    pin.dataset.tip = note.pinned ? 'Закреплён. Открепить' : 'Закрепить';
    setClientFlag(article, note.client_visible);
  };

  const makeArticle = (note) => {
    const article = template.content.firstElementChild.cloneNode(true);
    paint(article, note);
    return article;
  };

  const renderPins = () => {
    const openIds = new Set([...pins.querySelectorAll('.pin[open]')].map((p) => p.dataset.pin));
    pins.replaceChildren();
    articles().filter((a) => a.hasAttribute('data-pinned')).forEach((a) => {
      const pin = pinTemplate.content.firstElementChild.cloneNode(true);
      const title = a.querySelector('.note__title').textContent;
      const excerpt = a.dataset.excerpt || '';
      pin.dataset.pin = a.dataset.note;
      pin.querySelector('.pin__title').textContent = title || excerpt;
      let ex = pin.querySelector('.pin__excerpt');
      if (title && excerpt) {
        if (!ex) {
          ex = document.createElement('span');
          ex.className = 'pin__excerpt';
          pin.querySelector('.pin__title').after(ex);
        }
        ex.textContent = excerpt;
      } else {
        ex?.remove();
      }
      pin.querySelector('.pin__body').insertAdjacentHTML('afterbegin', a.querySelector('[data-note-body]').innerHTML);
      pin.querySelector('.pin__foot a').href = `#note-${a.dataset.note}`;
      pin.open = openIds.has(a.dataset.note);
      pins.append(pin);
    });
    pins.hidden = !pins.children.length;
  };

  const renderMeta = () => {
    const n = articles().length;
    feed.querySelector('[data-notes-empty]').hidden = n > 0 || feed.querySelector('.note.is-new') !== null;
    const last = feed.querySelector('[data-notes-last]');
    last.hidden = n === 0;
    if (n) last.href = `#note-${articles().at(-1).dataset.note}`;
  };

  const withEditor = async (host, note, restore) => {
    const controller = await startEdit(host, note, {
      nodeId,
      onSaved: (saved) => restore(saved),
      onCancel: () => restore(null),
    });
    if (!controller) restore(null);
  };

  feed.addEventListener('click', async (e) => {
    const article = e.target.closest('article.note');
    if (!article || article.classList.contains('is-new')) return;
    const id = Number(article.dataset.note);

    if (e.target.closest('[data-note-edit]')) {
      if (hasOpenEditor()) {
        toast('Сначала сохрани или отмени открытый пост.', 'error');
        return;
      }
      let fresh;
      try {
        fresh = await api(`/notes/${id}`);
      } catch (err) {
        toast(err.message, 'error');
        if (err.status === 404) {
          article.remove();
          renderPins();
          renderMeta();
        }
        return;
      }
      const sheet = article.querySelector('.note__sheet');
      const host = document.createElement('div');
      sheet.hidden = true;
      article.append(host);
      article.scrollIntoView({ block: 'nearest' });
      await withEditor(host, fresh, (saved) => {
        host.remove();
        sheet.hidden = false;
        if (saved) {
          paint(article, saved);
          renderPins();
          changed();
        }
      });
    } else if (e.target.closest('[data-note-delete]')) {
      const ok = await confirmDialog({
        title: 'Удалить пост?',
        text: 'Пост удалится вместе с историей версий. Файлы останутся в списке файлов задачи, связи чек-листа с постом пропадут. Вернуть будет нельзя.',
        ok: 'Удалить',
        danger: true,
      });
      if (!ok) return;
      try {
        await api(`/notes/${id}`, { method: 'DELETE' });
        article.remove();
        renderPins();
        renderMeta();
        changed();
      } catch (err) {
        toast(err.message, 'error');
      }
    } else if (e.target.closest('[data-note-pin]')) {
      const pin = !article.hasAttribute('data-pinned');
      try {
        const saved = await api(`/notes/${id}`, { method: 'PATCH', body: { is_pinned: pin } });
        article.toggleAttribute('data-pinned', Boolean(saved.pinned));
        const button = article.querySelector('[data-note-pin]');
        button.classList.toggle('is-on', Boolean(saved.pinned));
        button.setAttribute('aria-pressed', String(Boolean(saved.pinned)));
        button.setAttribute('aria-label', saved.pinned ? 'Открепить' : 'Закрепить');
        button.dataset.tip = saved.pinned ? 'Закреплён. Открепить' : 'Закрепить';
        renderPins();
      } catch (err) {
        toast(err.message, 'error');
      }
    }
  });

  newButton.addEventListener('click', async () => {
    if (hasOpenEditor()) {
      toast('Сначала сохрани или отмени открытый пост.', 'error');
      return;
    }
    const slot = document.createElement('article');
    slot.className = 'note is-new';
    slot.dataset.note = '0';
    feed.insertBefore(slot, newButton);
    feed.querySelector('[data-notes-empty]').hidden = true;
    slot.scrollIntoView({ block: 'nearest' });
    await withEditor(slot, null, (saved) => {
      if (saved) {
        const article = makeArticle(saved);
        slot.replaceWith(article);
        renderPins();
        renderMeta();
        changed();
      } else {
        slot.remove();
        renderMeta();
      }
    });
  });

  feed.querySelector('[data-notes-last]').addEventListener('click', (e) => {
    e.preventDefault();
    articles().at(-1)?.scrollIntoView({ block: 'start' });
  });

  feed.addEventListener('click', (e) => {
    const more = e.target.closest('[data-note-more]');
    if (!more) return;
    const article = more.closest('.note');
    article.toggleAttribute('data-expanded');
    measure(article);
  });
  articles().forEach(watchHeight);
  window.addEventListener('hashchange', expandTarget);
  expandTarget();

  feed.querySelector('[data-note-new-top]')?.addEventListener('click', () => {
    newButton.scrollIntoView({ block: 'center' });
    newButton.click();
  });

  renderMeta();
}
