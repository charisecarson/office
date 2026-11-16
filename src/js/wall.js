import Sortable from 'sortablejs/modular/sortable.core.esm.js';
import { api } from './api.js';
import { toast } from './toast.js';
import { confirmDialog, editorDialog, customDialog, button as dialogButton } from './dialog.js';
import { startEdit, hasOpenEditor } from './note-edit.js';
import { initHead } from './project-head.js';
import { initProjectSide } from './project-side.js';
import { initExchange } from './markdown/exchange.js';
import { copy } from './prompt.js';
import { CARD_TYPES } from './cards.js';
import { icon, el } from './text.js';

// Высота, выше которой карточка сворачивается; совпадает с --wcard-cut в app.css плюс запас, чтобы не прятать пару строк.
const CUT = 300;

// Стена карточек: сводная проекта и справочник. Правка в окне, порядок перетаскиванием и с клавиатуры.
export function initWall() {
  const main = document.querySelector('[data-wall]');
  if (!main) return;
  const scope = main.dataset.wall;
  const projectId = Number(main.dataset.project || 0);
  const grid = main.querySelector('[data-wall-grid]');
  const template = document.querySelector('[data-card-template]');
  const empty = main.querySelector('[data-wall-empty]');
  const cards = () => [...grid.querySelectorAll(':scope > .wcard')];
  const sections = scope === 'reference' ? JSON.parse(main.dataset.sections || '[]') : [];

  if (scope === 'wall') {
    initHead(main, projectId, { titlePrefix: 'Информация: ' });
    initExchange();
    initProjectSide(main, projectId);
  }

  // Сворачивание длинных карточек
  const fit = (article) => {
    const body = article.querySelector('[data-card-body]');
    const more = article.querySelector('[data-card-more]');
    const expanded = article.hasAttribute('data-expanded');
    body.removeAttribute('data-collapsed');
    if (body.hidden || article.hidden) {
      more.hidden = true;
      return;
    }
    const tall = body.scrollHeight > CUT;
    more.hidden = !tall;
    if (tall && !expanded) body.dataset.collapsed = '';
    more.textContent = expanded ? 'Свернуть' : 'Показать целиком';
    more.setAttribute('aria-expanded', String(expanded));
  };
  const fitAll = () => cards().forEach(fit);

  const paint = (article, card) => {
    const type = card.card_type in CARD_TYPES ? card.card_type : 'data';
    article.id = `card-${card.id}`;
    article.dataset.card = String(card.id);
    article.dataset.type = type;
    if (scope === 'reference') article.dataset.section = String(card.section_id ?? 0);
    article.setAttribute('aria-label', card.title);
    const badge = article.querySelector('[data-card-type]');
    const span = document.createElement('span');
    span.textContent = CARD_TYPES[type].label;
    badge.replaceChildren(icon(CARD_TYPES[type].icon, 'icon--sm'), span);
    article.querySelector('[data-card-title]').textContent = card.title;
    article.querySelector('[data-card-grip]').setAttribute('aria-label', `Порядок карточки «${card.title}»: Alt + ↑ / ↓`);
    const body = article.querySelector('[data-card-body]');
    body.innerHTML = card.view;
    body.hidden = !card.view;
    article.querySelector('[data-card-copy]').hidden = type !== 'prompt' || !card.view || Boolean(body.querySelector('.prompt'));
    fit(article);
  };

  const make = (card) => {
    const article = template.content.firstElementChild.cloneNode(true);
    paint(article, card);
    return article;
  };

  // Фильтры: раздел (справочник) и тип; тип считается внутри выбранного раздела.
  const filter = () => main.querySelector('[data-type-filter]:checked')?.value ?? 'all';
  const sectionFilter = () => main.querySelector('[data-section-filter]:checked')?.value ?? 'all';
  const inSection = (c) => {
    const v = sectionFilter();
    return v === 'all' || (v === 'none' ? c.dataset.section === '0' : c.dataset.section === v);
  };
  const apply = () => {
    const value = filter();
    cards().forEach((c) => { c.hidden = !inSection(c) || (value !== 'all' && c.dataset.type !== value); });
    grid.toggleAttribute('data-filtered', value !== 'all' || sectionFilter() !== 'all');
    fitAll();
  };
  const recount = () => {
    const all = cards();
    const here = all.filter(inSection);
    const counts = Object.fromEntries(Object.keys(CARD_TYPES).map((t) => [t, here.filter((c) => c.dataset.type === t).length]));
    main.querySelector('[data-type-count="all"]').textContent = String(here.length);
    Object.entries(counts).forEach(([type, n]) => {
      main.querySelector(`[data-type-count="${type}"]`).textContent = String(n);
      main.querySelector(`[data-type-pill="${type}"]`).hidden = n === 0;
    });
    if (filter() !== 'all' && counts[filter()] === 0) {
      main.querySelector('[data-type-filter][value="all"]').checked = true;
    }
    if (sections.length) {
      main.querySelector('[data-section-count="all"]').textContent = String(all.length);
      sections.forEach((s) => {
        main.querySelector(`[data-section-count="${s.id}"]`).textContent = String(all.filter((c) => c.dataset.section === String(s.id)).length);
      });
      const none = all.filter((c) => c.dataset.section === '0').length;
      main.querySelector('[data-section-count="none"]').textContent = String(none);
      main.querySelector('[data-section-pill="none"]').hidden = none === 0;
      if (sectionFilter() === 'none' && none === 0) main.querySelector('[data-section-filter][value="all"]').checked = true;
    }
    empty.hidden = all.length > 0;
    apply();
  };
  main.querySelectorAll('[data-type-filter]').forEach((input) => input.addEventListener('change', apply));
  main.querySelectorAll('[data-section-filter]').forEach((input) => input.addEventListener('change', recount));

  // Правка и создание в окне
  const editInDialog = async (card, done) => {
    if (hasOpenEditor()) {
      toast('Сначала сохрани или отмени открытый пост.', 'error');
      return;
    }
    const { dialog, host } = editorDialog(card ? 'Карточка' : 'Новая карточка');
    const type = filter() in CARD_TYPES ? filter() : 'data';
    const controller = await startEdit(host, card, {
      nodeId: scope === 'wall' ? projectId : null,
      card: { scope, type, section: Number(sectionFilter()) || 0, sections },
      onSaved: (saved) => {
        dialog.close();
        done(saved);
      },
      onCancel: () => dialog.close(),
    });
    if (!controller) dialog.close();
  };

  main.querySelector('[data-card-new]').addEventListener('click', () => {
    editInDialog(null, (saved) => {
      const article = make(saved);
      grid.append(article);
      recount();
      apply();
      article.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  });

  grid.addEventListener('click', async (e) => {
    const article = e.target.closest('.wcard');
    if (!article) return;
    const id = Number(article.dataset.card);

    if (e.target.closest('[data-card-edit]')) {
      let fresh;
      try {
        fresh = await api(`/notes/${id}`);
      } catch (err) {
        toast(err.message, 'error');
        if (err.status === 404) {
          article.remove();
          recount();
        }
        return;
      }
      await editInDialog(fresh, (saved) => {
        paint(article, saved);
        recount();
        apply();
      });
    } else if (e.target.closest('[data-card-section]')) {
      moveToSection(article, id);
    } else if (e.target.closest('[data-card-delete]')) {
      const ok = await confirmDialog({
        title: 'Удалить карточку?',
        text: `Карточка «${article.querySelector('[data-card-title]').textContent}» удалится вместе с историей версий и вставленными картинками. Вернуть будет нельзя.`,
        ok: 'Удалить',
        danger: true,
      });
      if (!ok) return;
      try {
        await api(`/notes/${id}`, { method: 'DELETE' });
        article.remove();
        recount();
      } catch (err) {
        toast(err.message, 'error');
        if (err.status === 404) {
          article.remove();
          recount();
        }
      }
    } else if (e.target.closest('[data-card-copy]')) {
      try {
        await copy(article.querySelector('[data-card-body]').innerText.trim());
        toast('Текст карточки скопирован.');
      } catch {
        toast('Не удалось скопировать. Выдели текст и скопируй вручную.', 'error');
      }
    } else if (e.target.closest('[data-card-more]')) {
      article.toggleAttribute('data-expanded');
      fit(article);
    }
  });

  // Перенос карточки в раздел: окно с выбором, запрос меняет только раздел, текст и время правки не трогает.
  const moveToSection = (article, id) => {
    const { dialog, form, body, foot } = customDialog('Переместить в раздел');
    const field = el('label', 'field');
    field.append(el('span', 'field__label', 'Раздел'));
    const select = el('select', 'input');
    select.append(new Option('Без раздела', '0'));
    sections.forEach((s) => select.append(new Option(s.name, String(s.id))));
    select.value = article.dataset.section;
    field.append(select);
    body.append(field);
    const cancel = dialogButton('Отменить');
    const go = dialogButton('Переместить', 'primary', 'submit');
    foot.append(cancel, go);
    cancel.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      go.disabled = true;
      try {
        const saved = await api(`/reference/cards/${id}/section`, { method: 'POST', body: { section_id: Number(select.value) } });
        article.dataset.section = String(saved.section_id);
        dialog.close();
        recount();
      } catch (err) {
        go.disabled = false;
        toast(err.message, 'error');
      }
    });
    dialog.showModal();
    select.focus();
  };

  // Порядок: полный список id уходит одним запросом, запросы идут по очереди. При ошибке карточка встаёт на прежнее место.
  let queue = Promise.resolve();
  const save = (revert) => {
    const ids = cards().map((c) => Number(c.dataset.card));
    queue = queue.then(async () => {
      try {
        await api('/notes/reorder', { method: 'POST', body: { scope, ids, ...(scope === 'wall' ? { project_id: projectId } : {}) } });
      } catch (err) {
        revert();
        toast(err.message, 'error');
      }
    });
  };

  let origin = null;
  Sortable.create(grid, {
    draggable: '.wcard',
    handle: '[data-card-grip]',
    animation: 180,
    ghostClass: 'is-ghost',
    dragClass: 'is-drag',
    fallbackOnBody: true,
    delay: 200,
    delayOnTouchOnly: true,
    touchStartThreshold: 8,
    onStart: (e) => {
      origin = { next: e.item.nextElementSibling };
    },
    onEnd: (e) => {
      if (e.oldIndex === e.newIndex) return;
      const { next } = origin;
      save(() => grid.insertBefore(e.item, next));
    },
  });

  // Порядок с клавиатуры: Alt + ↑ / ↓ на карточке, среди видимых соседей.
  main.addEventListener('keydown', (e) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    const article = e.target.closest?.('.wcard');
    if (!article || !grid.contains(article)) return;
    e.preventDefault();
    const up = e.key === 'ArrowUp';
    let sibling = up ? article.previousElementSibling : article.nextElementSibling;
    while (sibling?.hidden) sibling = up ? sibling.previousElementSibling : sibling.nextElementSibling;
    if (!sibling) return;
    const next = article.nextElementSibling;
    if (up) sibling.before(article); else sibling.after(article);
    e.target.focus();
    save(() => grid.insertBefore(article, next));
  });

  // Высота меняется, когда догружаются картинки и когда меняется ширина окна.
  grid.addEventListener('load', (e) => {
    const article = e.target.closest?.('.wcard');
    if (article) fit(article);
  }, true);
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(fitAll, 150);
  });

  // Управление разделами: переименование, порядок, удаление, новый раздел. Список сохраняется целиком, страница обновляется.
  main.querySelector('[data-sections-manage]')?.addEventListener('click', () => {
    const { dialog, form, body, foot } = customDialog('Разделы справочника');
    body.append(el('p', 'dialog__text', 'Удалённый раздел исчезнет, его карточки останутся в справочнике без раздела.'));
    const list = el('ul', 'sec-list');
    const row = (section) => {
      const li = el('li', 'sec-row');
      if (section) li.dataset.id = String(section.id);
      const input = el('input', 'input');
      input.type = 'text';
      input.maxLength = 40;
      input.autocomplete = 'off';
      input.value = section?.name ?? '';
      input.setAttribute('aria-label', 'Название раздела');
      const mk = (label, text) => {
        const b = el('button', 'icon-btn icon-btn--sm', text);
        b.type = 'button';
        b.setAttribute('aria-label', label);
        b.title = label;
        return b;
      };
      const up = mk('Выше', '↑');
      const down = mk('Ниже', '↓');
      const del = mk('Удалить раздел', '');
      del.append(icon('trash', 'icon--sm'));
      up.addEventListener('click', () => {
        if (li.previousElementSibling) li.previousElementSibling.before(li);
        up.focus();
      });
      down.addEventListener('click', () => {
        if (li.nextElementSibling) li.nextElementSibling.after(li);
        down.focus();
      });
      del.addEventListener('click', () => li.remove());
      li.append(input, up, down, del);
      return li;
    };
    sections.forEach((s) => list.append(row(s)));
    const add = dialogButton('Добавить раздел', 'soft');
    add.addEventListener('click', () => {
      const li = row(null);
      list.append(li);
      li.querySelector('input').focus();
    });
    body.append(list, add);
    const cancel = dialogButton('Отменить');
    const save = dialogButton('Сохранить', 'primary', 'submit');
    foot.append(cancel, save);
    cancel.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = [...list.children].map((li) => ({ ...(li.dataset.id ? { id: Number(li.dataset.id) } : {}), name: li.querySelector('input').value }));
      save.disabled = true;
      try {
        await api('/reference/sections', { method: 'PUT', body: { sections: payload } });
        location.reload();
      } catch (err) {
        save.disabled = false;
        toast(err.message, 'error');
      }
    });
    dialog.showModal();
    (list.querySelector('input') ?? add).focus();
  });

  fitAll();
}
