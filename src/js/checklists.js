import Sortable from 'sortablejs/modular/sortable.core.esm.js';
import { api } from './api.js';
import { toast } from './toast.js';
import { confirmDialog, inputDialog, infoDialog } from './dialog.js';
import { el, icon } from './text.js';

const NOTES = '[data-notes-feed] article.note[data-note]';

function noteChoices() {
  return [...document.querySelectorAll(NOTES)]
    .filter((a) => a.dataset.note !== '0')
    .map((a) => ({
      id: Number(a.dataset.note),
      label: a.querySelector('.note__title').textContent || a.dataset.excerpt || 'Без названия',
    }));
}

export function updateProgress(block) {
  const items = [...block.querySelectorAll('[data-items] > li')];
  const done = items.filter((li) => li.querySelector('.check').checked).length;
  const total = items.length;
  block.querySelector('[data-list-meta]').textContent = total ? `${done} из ${total}` : '';
  const bar = block.querySelector('.progress');
  bar.setAttribute('aria-valuemax', String(total));
  bar.setAttribute('aria-valuenow', String(done));
  bar.firstElementChild.style.width = `${total ? ((done / total) * 100).toFixed(2) : 0}%`;
}

// Чек-листы задачи в правой колонке: пункты, порядок, связь с заметками, сами списки.
export function initChecklists(nodeId) {
  const root = document.querySelector('[data-checklists]');
  if (!root) return;
  const blockTemplate = document.querySelector('[data-block-template]');
  const itemTemplate = document.querySelector('[data-item-template]');
  const empty = document.querySelector('[data-checklist-empty]');

  const syncEmpty = () => {
    empty.hidden = root.children.length > 0;
  };

  const makeItem = (item) => {
    const li = itemTemplate.content.firstElementChild.cloneNode(true);
    paintItem(li, item);
    return li;
  };

  const paintItem = (li, item) => {
    li.dataset.item = String(item.id);
    li.dataset.note = String(item.note_id ?? 0);
    const check = li.querySelector('.check');
    check.id = `ci-${item.id}`;
    check.checked = Boolean(item.done);
    const text = li.querySelector('[data-item-text]');
    text.htmlFor = check.id;
    text.textContent = item.text;
    const slot = li.querySelector('[data-item-link], [data-item-note]');
    const next = item.note_id ? linkEl(item) : linkButton();
    slot.replaceWith(next);
  };

  const linkEl = (item) => {
    const a = el('a', 'row__link');
    a.href = `#note-${item.note_id}`;
    a.dataset.itemNote = '';
    a.setAttribute('aria-label', `Открыть заметку «${item.note_title}»`);
    a.title = `Заметка «${item.note_title}»`;
    a.append(icon('note', 'icon--sm'));
    return a;
  };

  const linkButton = () => {
    const b = el('button', 'icon-btn icon-btn--sm row__ghost');
    b.type = 'button';
    b.dataset.itemLink = '';
    b.setAttribute('aria-label', 'Связать с заметкой');
    b.title = 'Связать с заметкой';
    b.append(icon('note', 'icon--sm'));
    return b;
  };

  const bindSort = (block) => {
    const list = block.querySelector('[data-items]');
    Sortable.create(list, {
      handle: '.grip',
      draggable: '> li',
      animation: 180,
      ghostClass: 'is-ghost',
      dragClass: 'is-drag',
      fallbackOnBody: true,
      onEnd: async (e) => {
        if (e.oldIndex === e.newIndex) return;
        const ids = [...list.children].map((li) => Number(li.dataset.item));
        try {
          await api('/checklist-items/reorder', { method: 'POST', body: { checklist_id: Number(block.dataset.checklist), ids } });
        } catch (err) {
          list.insertBefore(e.item, list.children[e.oldIndex] ?? null);
          toast(err.message, 'error');
        }
      },
    });
  };

  const makeBlock = (list) => {
    const block = blockTemplate.content.firstElementChild.cloneNode(true);
    block.dataset.checklist = String(list.id);
    const title = block.querySelector('[data-list-title]');
    title.id = `cl-title-${list.id}`;
    title.textContent = list.title;
    block.setAttribute('aria-labelledby', title.id);
    const items = block.querySelector('[data-items]');
    list.items.forEach((i) => items.append(makeItem(i)));
    updateProgress(block);
    bindSort(block);
    return block;
  };

  root.querySelectorAll('[data-checklist]').forEach(bindSort);

  const addList = async () => {
    const title = await inputDialog({ title: 'Новый чек-лист', label: 'Название', placeholder: 'Например, Блоки главной', ok: 'Создать', maxLength: 255 });
    if (!title?.trim()) return;
    try {
      const list = await api('/checklists', { method: 'POST', body: { node_id: nodeId, title: title.trim() } });
      root.append(makeBlock(list));
      syncEmpty();
      root.lastElementChild.querySelector('[data-item-add]').focus();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  document.querySelector('[data-list-create]')?.addEventListener('click', addList);

  document.querySelector('.side').addEventListener('change', async (e) => {
    const check = e.target.closest('[data-checklists] .check');
    if (!check) return;
    const li = check.closest('li');
    const block = check.closest('[data-checklist]');
    updateProgress(block);
    try {
      await api(`/checklist-items/${li.dataset.item}`, { method: 'PATCH', body: { done: check.checked } });
    } catch (err) {
      check.checked = !check.checked;
      updateProgress(block);
      toast(err.message, 'error');
    }
  });

  root.addEventListener('keydown', async (e) => {
    const input = e.target.closest('[data-item-add]');
    if (!input || e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    const text = input.value.replace(/\s+/g, ' ').trim();
    if (!text) return;
    const block = input.closest('[data-checklist]');
    input.disabled = true;
    try {
      const item = await api('/checklist-items', { method: 'POST', body: { checklist_id: Number(block.dataset.checklist), text } });
      block.querySelector('[data-items]').append(makeItem(item));
      updateProgress(block);
      input.value = '';
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      input.disabled = false;
      input.focus();
    }
  });

  root.addEventListener('click', async (e) => {
    const block = e.target.closest('[data-checklist]');
    if (!block) return;
    const li = e.target.closest('li[data-item]');
    const id = Number(block.dataset.checklist);

    if (e.target.closest('[data-list-add]')) {
      e.target.closest('details').open = false;
      await addList();
    } else if (e.target.closest('[data-list-rename]')) {
      e.target.closest('details').open = false;
      const current = block.querySelector('[data-list-title]');
      const title = await inputDialog({ title: 'Переименовать чек-лист', label: 'Название', value: current.textContent, ok: 'Сохранить', maxLength: 255 });
      if (!title?.trim() || title.trim() === current.textContent) return;
      try {
        const list = await api(`/checklists/${id}`, { method: 'PATCH', body: { title: title.trim() } });
        current.textContent = list.title;
      } catch (err) {
        toast(err.message, 'error');
      }
    } else if (e.target.closest('[data-list-delete]')) {
      e.target.closest('details').open = false;
      const n = block.querySelectorAll('[data-items] > li').length;
      const ok = await confirmDialog({
        title: `Удалить чек-лист «${block.querySelector('[data-list-title]').textContent}»?`,
        text: n ? `Вместе с ним удалятся пункты (${n}). Вернуть будет нельзя.` : 'Вернуть будет нельзя.',
        ok: 'Удалить',
        danger: true,
      });
      if (!ok) return;
      try {
        await api(`/checklists/${id}`, { method: 'DELETE' });
        block.remove();
        syncEmpty();
      } catch (err) {
        toast(err.message, 'error');
      }
    } else if (li && e.target.closest('[data-item-delete]')) {
      try {
        await api(`/checklist-items/${li.dataset.item}`, { method: 'DELETE' });
        li.remove();
        updateProgress(block);
      } catch (err) {
        toast(err.message, 'error');
      }
    } else if (li && e.target.closest('[data-item-edit]')) {
      editItem(li, block);
    } else if (li && e.target.closest('[data-item-link]')) {
      linkNote(li);
    } else if (li && e.target.closest('[data-item-note]')) {
      e.preventDefault();
      const target = document.getElementById(`note-${li.dataset.note}`);
      if (target) {
        document.querySelector('[data-view-switch] input[value="notes"]')?.click();
        target.scrollIntoView({ block: 'start' });
      }
    }
  });

  const editItem = (li) => {
    const label = li.querySelector('[data-item-text]');
    const input = el('input', 'input');
    input.type = 'text';
    input.maxLength = 500;
    input.value = label.textContent;
    input.setAttribute('aria-label', 'Текст пункта');
    label.hidden = true;
    label.after(input);
    input.focus();
    input.select();
    let done = false;
    const finish = async (save) => {
      if (done) return;
      done = true;
      const text = input.value.replace(/\s+/g, ' ').trim();
      input.remove();
      label.hidden = false;
      if (!save || !text || text === label.textContent) return;
      try {
        const item = await api(`/checklist-items/${li.dataset.item}`, { method: 'PATCH', body: { text } });
        label.textContent = item.text;
      } catch (err) {
        toast(err.message, 'error');
      }
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        finish(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      }
    });
    input.addEventListener('blur', () => finish(true));
  };

  const linkNote = (li) => {
    const notes = noteChoices();
    infoDialog({
      title: 'Связать пункт с заметкой',
      build: (box, close) => {
        const list = el('div', 'dest');
        const choose = async (noteId) => {
          close();
          try {
            const item = await api(`/checklist-items/${li.dataset.item}`, { method: 'PATCH', body: { note_id: noteId } });
            paintItem(li, item);
          } catch (err) {
            toast(err.message, 'error');
          }
        };
        if (!notes.length) box.append(el('p', 'dialog__text', 'В задаче пока нет заметок.'));
        notes.forEach((n) => {
          const b = el('button', 'dest__item', n.label);
          b.type = 'button';
          b.addEventListener('click', () => choose(n.id));
          list.append(b);
        });
        box.append(list);
      },
    });
  };

  document.addEventListener('office:notes-changed', async () => {
    try {
      const lists = await api(`/nodes/${nodeId}/checklists`);
      const byId = new Map(lists.flatMap((l) => l.items).map((i) => [i.id, i]));
      root.querySelectorAll('li[data-item]').forEach((li) => {
        const item = byId.get(Number(li.dataset.item));
        if (item && (item.note_id ?? 0) !== Number(li.dataset.note)) paintItem(li, item);
        else if (item?.note_id) {
          const link = li.querySelector('[data-item-note]');
          if (link) {
            link.setAttribute('aria-label', `Открыть заметку «${item.note_title}»`);
            link.title = `Заметка «${item.note_title}»`;
          }
        }
      });
    } catch {
      // Связи обновятся при следующей загрузке страницы.
    }
  });

  syncEmpty();
}
