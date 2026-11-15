import { api } from './api.js';
import { toast } from './toast.js';
import { confirmDialog, editorDialog } from './dialog.js';
import { startEdit, hasOpenEditor } from './note-edit.js';
import { setClientFlag } from './client-flag.js';

const esc = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Заметки проекта в правой колонке: правка в окне, быстрое добавление строкой.
export function initProjectNotes(projectId) {
  const block = document.querySelector('[data-project-notes]');
  if (!block) return;
  const list = block.querySelector('[data-snotes]');
  const template = document.querySelector('[data-snote-template]');
  const count = () => {};

  const paint = (article, note) => {
    article.dataset.note = String(note.id);
    const title = article.querySelector('.snote__title');
    title.textContent = note.title ?? '';
    title.hidden = !note.title;
    article.querySelector('[data-note-body]').innerHTML = note.view;
    setClientFlag(article, note.client_visible);
  };

  const make = (note) => {
    const article = template.content.firstElementChild.cloneNode(true);
    paint(article, note);
    return article;
  };

  const editInDialog = async (note, done) => {
    if (hasOpenEditor()) {
      toast('Сначала сохрани или отмени открытый пост.', 'error');
      return;
    }
    const { dialog, host } = editorDialog(note ? 'Пост проекта' : 'Новый пост проекта');
    const controller = await startEdit(host, note, {
      nodeId: projectId,
      onSaved: (saved) => {
        dialog.close();
        done(saved);
      },
      onCancel: () => dialog.close(),
    });
    if (!controller) dialog.close();
  };

  list.addEventListener('click', async (e) => {
    const article = e.target.closest('article.snote');
    if (!article) return;
    const id = Number(article.dataset.note);
    if (e.target.closest('[data-note-edit]')) {
      try {
        const fresh = await api(`/notes/${id}`);
        await editInDialog(fresh, (saved) => paint(article, saved));
      } catch (err) {
        toast(err.message, 'error');
        if (err.status === 404) {
          article.remove();
          count();
        }
      }
    } else if (e.target.closest('[data-note-delete]')) {
      const ok = await confirmDialog({
        title: 'Удалить пост проекта?',
        text: 'Пост удалится вместе с историей версий. Вернуть будет нельзя.',
        ok: 'Удалить',
        danger: true,
      });
      if (!ok) return;
      try {
        await api(`/notes/${id}`, { method: 'DELETE' });
        article.remove();
        count();
      } catch (err) {
        toast(err.message, 'error');
      }
    }
  });

  const input = block.querySelector('[data-snote-add] input');
  input?.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    const text = input.value.replace(/\s+/g, ' ').trim();
    if (!text) return;
    input.disabled = true;
    try {
      const note = await api('/notes', { method: 'POST', body: { node_id: projectId, content_html: `<p>${esc(text)}</p>`, content_md: text } });
      list.append(make(note));
      count();
      input.value = '';
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      input.disabled = false;
      input.focus();
    }
  });

  block.querySelector('[data-snote-full]').addEventListener('click', () => {
    editInDialog(null, (saved) => {
      list.append(make(saved));
      count();
    });
  });


}
