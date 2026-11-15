import { api, config } from './api.js';
import { toast } from './toast.js';
import { el, icon, clock, when } from './text.js';
import { confirmDialog } from './dialog.js';
import { loadDraft, saveDraft, clearDraft } from './drafts.js';

const READ_DELAY = 1000;

function editorChunk() {
  return import('./editor/editor.js');
}

// Обсуждение задачи: лента, новый комментарий, правка и удаление своего, отметка «прочитано».
export function initComments() {
  const root = document.querySelector('[data-talk]');
  if (!root) return;
  const nodeId = Number(root.dataset.talk);
  const manage = root.dataset.manage === '1';
  const list = root.querySelector('[data-talk-list]');
  const host = root.querySelector('[data-talk-compose]');
  const draftKey = `office-draft:${config.user ?? 0}:comment${nodeId}`;

  const state = { lastId: Number(root.dataset.lastId), lastRead: Number(root.dataset.lastRead) };

  // ---- Разметка комментария: та же, что у сервера (theme/inc/comments.php) ----
  const button = (name, label, attr) => {
    const b = el('button', 'icon-btn icon-btn--sm');
    b.type = 'button';
    b.setAttribute(attr, '');
    b.setAttribute('aria-label', label);
    b.dataset.tip = label;
    b.append(icon(name));
    return b;
  };
  const meta = (item) => {
    const box = [];
    if (item.mine && item.read) {
      const state = el('span', 'cmt__state');
      state.append(icon('check', 'icon--sm'), document.createTextNode('Прочитано'));
      box.push(state);
    } else {
      if (item.mine) box.push(el('span', 'cmt__state', 'Не прочитано'), button('pencil', 'Править', 'data-cmt-edit'));
      if (item.mine || manage) box.push(button('trash', 'Удалить', 'data-cmt-delete'));
    }
    if (item.mine && item.read && manage) box.push(button('trash', 'Удалить', 'data-cmt-delete'));
    return box;
  };
  const render = (item) => {
    const art = el('article', `cmt${item.mine ? ' cmt--own' : ''}${item.new ? ' is-new' : ''}`);
    art.dataset.comment = String(item.id);
    const bar = el('div', 'cmt__bar');
    const author = el('span', 'cmt__author', item.mine && !manage ? 'Вы' : item.author.name);
    if (manage && item.author.client) author.append(el('span', 'cmt__role', 'клиент'));
    author.append(el('small', '', when(item.created_at)));
    const metaBox = el('span', 'cmt__meta');
    metaBox.dataset.cmtMeta = '';
    metaBox.append(...meta(item));
    bar.append(author, metaBox);
    const body = el('div', 'cmt__body prose');
    body.dataset.cmtBody = '';
    body.innerHTML = item.view;
    art.append(bar, body);
    return art;
  };
  const items = () => [...list.querySelectorAll('[data-comment]')];

  // ---- Новый комментарий ----
  const mountComposer = async () => {
    if (!host) return;
    const chunk = await editorChunk();
    host.replaceChildren();
    const box = el('div', 'editor compose');
    box.append(el('p', 'compose__label', 'Новый комментарий'));
    const surface = el('div');
    const foot = el('div', 'editor__foot');
    const info = el('p', 'editor__info');
    const hint = el('span', '', `${host.dataset.hint}. Ctrl + Enter — отправить`);
    const draftInfo = el('span');
    info.append(hint, draftInfo);
    const send = el('button', 'btn btn--primary');
    send.type = 'button';
    send.append(icon('send', 'icon--sm'), document.createTextNode('Отправить'));
    foot.append(info, send);
    box.append(surface, foot);
    host.append(box);

    let timer = 0;
    let sending = false;
    const ed = chunk.mountEditor(surface, {
      minimal: true,
      label: 'Текст комментария',
      onChange: () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          if (ed.isEmpty()) {
            clearDraft(draftKey);
            draftInfo.replaceChildren();
            return;
          }
          const ok = saveDraft(draftKey, { html: ed.html(), at: new Date().toISOString() });
          draftInfo.textContent = ok ? `Черновик сохранён в ${clock(new Date())}` : '';
        }, 500);
      },
      onSubmit: () => post(),
    });
    const draft = loadDraft(draftKey);
    if (draft?.html) ed.setHtml(draft.html);

    async function post() {
      if (sending) return;
      if (ed.isEmpty()) {
        toast('Комментарий пустой: напиши текст.', 'error');
        return;
      }
      sending = true;
      send.disabled = true;
      try {
        const item = await api(`/nodes/${nodeId}/comments`, { method: 'POST', body: { content_html: ed.html() } });
        window.clearTimeout(timer);
        clearDraft(draftKey);
        draftInfo.replaceChildren();
        list.querySelector('[data-talk-empty]')?.remove();
        list.append(render(item));
        state.lastId = Math.max(state.lastId, item.id);
        ed.setHtml('');
        ed.focus();
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        sending = false;
        send.disabled = false;
      }
    }
    send.addEventListener('click', post);
  };
  mountComposer();

  // ---- Правка и удаление ----
  list.addEventListener('click', async (e) => {
    const art = e.target.closest('[data-comment]');
    if (!art) return;
    const id = Number(art.dataset.comment);

    if (e.target.closest('[data-cmt-delete]')) {
      const ok = await confirmDialog({ title: 'Удалить комментарий?', text: 'Его не смогут прочитать ни вы, ни собеседник.', ok: 'Удалить', danger: true });
      if (!ok) return;
      try {
        await api(`/comments/${id}`, { method: 'DELETE' });
        art.remove();
        if (!items().length) {
          list.querySelector('[data-talk-sep]')?.remove();
        }
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }

    if (e.target.closest('[data-cmt-edit]')) {
      await edit(art, id);
    }
  });

  async function edit(art, id) {
    let current;
    try {
      current = (await api(`/nodes/${nodeId}/comments`)).items.find((i) => i.id === id);
    } catch (err) {
      toast(err.message, 'error');
      return;
    }
    if (!current || current.read) {
      toast('Комментарий уже прочитали: его нельзя менять.', 'error');
      return;
    }
    const chunk = await editorChunk();
    const body = art.querySelector('[data-cmt-body]');
    const holder = el('div', 'editor compose');
    const surface = el('div');
    const foot = el('div', 'editor__foot');
    const cancel = el('button', 'btn btn--ghost', 'Отменить');
    cancel.type = 'button';
    const save = el('button', 'btn btn--primary', 'Сохранить');
    save.type = 'button';
    foot.append(el('p', 'editor__info'), cancel, save);
    holder.append(surface, foot);
    body.hidden = true;
    body.after(holder);
    const ed = chunk.mountEditor(surface, { minimal: true, label: 'Текст комментария', html: current.html, onSubmit: () => commit() });
    ed.focus(true);
    const close = () => {
      ed.destroy();
      holder.remove();
      body.hidden = false;
    };
    cancel.addEventListener('click', close);
    async function commit() {
      if (ed.isEmpty()) {
        toast('Комментарий пустой: напиши текст.', 'error');
        return;
      }
      save.disabled = true;
      try {
        const item = await api(`/comments/${id}`, { method: 'PATCH', body: { content_html: ed.html() } });
        body.innerHTML = item.view;
        close();
      } catch (err) {
        save.disabled = false;
        toast(err.message, 'error');
      }
    }
    save.addEventListener('click', commit);
  }

  root.querySelector('[data-talk-jump]')?.addEventListener('click', (e) => {
    e.preventDefault();
    list.querySelector('[data-talk-sep]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  // ---- «Прочитано»: блок побыл на экране около секунды ----
  let readTimer = 0;
  const mark = async () => {
    if (state.lastId <= state.lastRead) return;
    const upTo = state.lastId;
    try {
      const done = await api(`/nodes/${nodeId}/comments/read`, { method: 'POST', body: { last_id: upTo } });
      state.lastRead = Math.max(state.lastRead, done.last_read);
      root.querySelector('[data-talk-pill]')?.replaceChildren();
    } catch {
      // Отметка не прошла: повторится при следующем показе блока.
    }
  };
  if (state.lastId > state.lastRead && 'IntersectionObserver' in window) {
    const seen = new IntersectionObserver((entries) => {
      window.clearTimeout(readTimer);
      if (entries.some((entry) => entry.isIntersecting)) readTimer = window.setTimeout(mark, READ_DELAY);
    }, { threshold: 0.3 });
    seen.observe(root);
  }
}
