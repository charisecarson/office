import { api } from './api.js';
import { toast } from './toast.js';

const LABEL_ON = 'Виден клиенту. Скрыть';
const LABEL_OFF = 'Скрыт от клиента. Показать';

// Состояние переключателя «виден клиенту» на заметке: статья .note или .snote.
export function setClientFlag(article, on) {
  const visible = Boolean(on);
  article.toggleAttribute('data-client-visible', visible);
  const button = article.querySelector('[data-note-client]');
  if (!button) return;
  button.classList.toggle('is-on', visible);
  button.setAttribute('aria-pressed', String(visible));
  button.setAttribute('aria-label', visible ? LABEL_ON : LABEL_OFF);
  button.dataset.tip = visible ? LABEL_ON : LABEL_OFF;
  button.title = visible ? LABEL_ON : LABEL_OFF;
  button.querySelector('use')?.setAttribute('href', visible ? '#i-user' : '#i-eye-off');
}

document.addEventListener('click', async (e) => {
  const button = e.target.closest('[data-note-client]');
  if (!button || button.disabled) return;
  const article = button.closest('[data-note]');
  const id = Number(article?.dataset.note);
  if (!id) return;
  button.disabled = true;
  try {
    const saved = await api(`/notes/${id}`, { method: 'PATCH', body: { client_visible: !article.hasAttribute('data-client-visible') } });
    setClientFlag(article, saved.client_visible);
    toast(saved.client_visible ? 'Пост виден клиентам проекта.' : 'Пост скрыт от клиентов.');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    button.disabled = false;
  }
});
