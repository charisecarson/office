import Sortable from 'sortablejs/modular/sortable.core.esm.js';
import { api } from './api.js';
import { toast } from './toast.js';
import { confirmDialog, editorDialog, customDialog, button as dialogButton } from './dialog.js';
import { startEdit, hasOpenEditor } from './note-edit.js';
import { initHead } from './project-head.js';
import { initProjectSide } from './project-side.js';
import { copy, syncPrompts } from './prompt.js';
import { openMenu } from './action-menu.js';
import { enhanceSelect } from './selectpop.js';
import { CARD_TYPES } from './cards.js';
import { icon, el, count, day } from './text.js';
import {
  matchesCard,
  sortCards,
  computeCounts,
  hasActiveFilters,
  activeFilterCount,
} from './wall-state.js';

const MOBILE_MQ = '(max-width: 760px)';
const INTERACTIVE = 'button, a, input, select, textarea, label, .prompt__copy, .prompt__toggle, [data-card-copy]';

function getStored(key, fallback) {
  try {
    const val = localStorage.getItem(key);
    return val === null ? fallback : val;
  } catch {
    return fallback;
  }
}

function setStored(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Без доступа к localStorage (приватный режим) просто пропускаем
  }
}

function isEditableTarget(target) {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
}

// Блог-режим для «Справочника» и «Информации» проекта: 2 колонки, фильтры слева, 1/2/3 колонки, закрепление и всплывающее окно чтения.
export function initWall() {
  const main = document.querySelector('[data-wall]');
  if (!main) return;

  const scope = main.dataset.wall;
  const projectId = Number(main.dataset.project || 0);
  const isReference = scope === 'reference';
  const sections = JSON.parse(main.dataset.sections || '[]');
  const sectionMap = new Map(sections.map((s) => [String(s.id), s.name]));

  const lay = main.querySelector('[data-wall-lay]');
  const side = main.querySelector('[data-wall-side]');
  const sideToggle = main.querySelector('[data-wall-side-toggle]');
  const fcountBadge = main.querySelector('[data-wall-fcount]');
  const grid = main.querySelector('[data-wall-grid]');
  const template = document.querySelector('[data-card-template]');
  const empty = main.querySelector('[data-wall-empty]');
  const nomatch = main.querySelector('[data-wall-nomatch]');
  const shownEl = main.querySelector('[data-wall-shown]');
  const statEl = main.querySelector('[data-wall-stat]');
  const searchInput = main.querySelector('[data-wall-search]');
  const searchClear = main.querySelector('[data-wall-search-clear]');
  const sortSelect = main.querySelector('[data-wall-sort]');
  const resetSideBtn = main.querySelector('[data-wall-reset-side]');
  const resetEmptyBtn = main.querySelector('[data-wall-reset]');

  if (scope === 'wall') {
    initHead(main, projectId, { titlePrefix: 'Информация: ' });
    initProjectSide(projectId);
  }

  const cards = () => [...grid.querySelectorAll(':scope > .wc')];
  const visibleCards = () => cards().filter((c) => !c.hidden);

  // Состояние фильтров и отображения
  const state = {
    sections: new Set(),
    types: new Set(),
    favOnly: false,
    query: '',
  };

  const colsKey = `office-wall-cols-${scope}`;
  const sortKey = `office-wall-sort-${scope}`;
  const sideKey = `office-wall-side-${scope}`;

  const allowedCols = new Set(['1', '2', '3']);
  const allowedSort = new Set(['newest', 'oldest', 'manual', 'title']);

  let currentCols = getStored(colsKey, '2');
  if (!allowedCols.has(currentCols)) currentCols = '2';

  let currentSort = getStored(sortKey, 'newest');
  if (!allowedSort.has(currentSort)) currentSort = 'newest';

  // Выпадающий список сортировки — в стиле сайта (.selpop)
  if (sortSelect) {
    sortSelect.value = currentSort;
    enhanceSelect(sortSelect);
  }

  // Левая колонка фильтров: на десктопе запоминается в localStorage, на телефоне по умолчанию свёрнута
  const mobileMq = window.matchMedia(MOBILE_MQ);
  let desktopSideOpen = getStored(sideKey, '1') !== '0';
  let mobileSideOpen = false;

  function syncSidebar() {
    const isMob = mobileMq.matches;
    const open = isMob ? mobileSideOpen : desktopSideOpen;
    if (side) side.hidden = !open;
    if (lay) lay.dataset.side = open ? 'on' : 'off';
    if (sideToggle) {
      sideToggle.setAttribute('aria-expanded', String(open));
      const label = open ? 'Скрыть фильтры' : 'Показать фильтры';
      sideToggle.setAttribute('aria-label', label);
      sideToggle.title = label;
    }
  }

  sideToggle?.addEventListener('click', () => {
    if (mobileMq.matches) {
      mobileSideOpen = !mobileSideOpen;
    } else {
      desktopSideOpen = !desktopSideOpen;
      setStored(sideKey, desktopSideOpen ? '1' : '0');
    }
    syncSidebar();
  });
  mobileMq.addEventListener('change', syncSidebar);
  syncSidebar();

  // Вид сетки: Лента (1) / 2 колонки / 3 колонки
  function applyCols(cols, persist = true) {
    currentCols = allowedCols.has(String(cols)) ? String(cols) : '2';
    grid.dataset.cols = currentCols;
    main.querySelectorAll('[data-wall-cols]').forEach((radio) => {
      radio.checked = radio.value === currentCols;
    });
    if (persist) setStored(colsKey, currentCols);
  }
  applyCols(currentCols, false);

  main.querySelectorAll('[data-wall-cols]').forEach((radio) => {
    radio.addEventListener('change', () => {
      if (radio.checked) applyCols(radio.value, true);
    });
  });

  // Считывание данных карточки из DOM
  const cardData = (article) => ({
    id: Number(article.dataset.card),
    title: article.querySelector('[data-card-title]')?.textContent ?? '',
    text: article.querySelector('[data-card-body]')?.textContent ?? '',
    type: article.dataset.type || 'article',
    section: article.dataset.section || '0',
    fav: article.hasAttribute('data-fav'),
    pinned: article.hasAttribute('data-pinned'),
    created: article.dataset.created || '',
    pos: Number(article.dataset.pos || 0),
  });

  // Отрисовка тела карточки: для промта без блока .prompt оборачиваем в светлую рамку .prompt с кнопкой «Копировать»
  function renderBodyInto(container, type, viewHtml) {
    container.innerHTML = '';
    if (!viewHtml) {
      container.hidden = true;
      return;
    }
    container.hidden = false;
    const isPlainPrompt = type === 'prompt' && !viewHtml.includes('class="prompt"');
    if (isPlainPrompt) {
      const box = el('div', 'prompt');
      box.dataset.cardPlainPrompt = '';
      const bar = el('div', 'prompt__bar');
      const btn = el('button', 'sbtn wc__pcopy');
      btn.type = 'button';
      btn.dataset.cardCopy = '';
      btn.append(icon('copy', 'icon--sm'), el('span', '', 'Копировать'));
      bar.append(btn);
      const body = el('div', 'prompt__body');
      body.innerHTML = viewHtml;
      box.append(bar, body);
      container.append(box);
    } else {
      container.innerHTML = viewHtml;
      syncPrompts(container);
    }
  }

  function syncFavButton(btn, on) {
    if (!btn) return;
    btn.setAttribute('aria-pressed', String(on));
    const label = on ? 'Убрать из избранного' : 'В избранное';
    btn.setAttribute('aria-label', label);
    btn.title = label;
  }

  function syncPinButton(btn, on) {
    if (!btn) return;
    btn.setAttribute('aria-pressed', String(on));
    const label = on ? 'Открепить' : 'Закрепить';
    btn.setAttribute('aria-label', label);
    btn.title = label;
  }

  function paint(article, card) {
    const fallbackType = 'article' in CARD_TYPES ? 'article' : 'data';
    const type = card.card_type in CARD_TYPES ? card.card_type : fallbackType;
    const secId = Number(card.section_id ?? 0);
    const secName = secId > 0 ? (sectionMap.get(String(secId)) ?? '') : '';
    const fav = Boolean(card.favorite);
    const pinned = Boolean(card.pinned);
    const created = card.created_at || article.dataset.created || '';
    const pos = Number(card.position ?? article.dataset.pos ?? 0);

    article.id = `card-${card.id}`;
    article.dataset.card = String(card.id);
    article.dataset.type = type;
    article.dataset.section = String(secId);
    article.dataset.created = created;
    article.dataset.pos = String(pos);
    article.toggleAttribute('data-fav', fav);
    article.toggleAttribute('data-pinned', pinned);
    article.setAttribute('aria-label', card.title);

    article.querySelector('[data-card-title]').textContent = card.title;
    renderBodyInto(article.querySelector('[data-card-body]'), type, card.view || '');

    const badge = article.querySelector('[data-card-type]');
    const labelSpan = el('span', '', CARD_TYPES[type].label);
    badge.replaceChildren(icon(CARD_TYPES[type].icon, 'icon--sm'), labelSpan);

    const secEl = article.querySelector('[data-card-section]');
    if (secEl) {
      secEl.textContent = secName;
      secEl.hidden = !secName;
    }

    const dateEl = article.querySelector('[data-card-date]');
    if (dateEl) {
      const formatted = day(created);
      dateEl.dateTime = created;
      dateEl.textContent = formatted;
      dateEl.hidden = !formatted;
    }

    syncFavButton(article.querySelector('[data-card-fav]'), fav);
    syncPinButton(article.querySelector('[data-card-pin]'), pinned);
    article.querySelector('[data-card-grip]')?.setAttribute('aria-label', `Порядок записи «${card.title}»: Alt + ↑ / ↓`);
    article.querySelector('[data-card-menu]')?.setAttribute('aria-label', `Действия с записью «${card.title}»`);
  }

  function make(card) {
    const article = template.content.firstElementChild.cloneNode(true);
    paint(article, card);
    return article;
  }

  // Перетаскивание активно только при сортировке «Вручную»
  let sortable = null;

  function apply() {
    const allEls = cards();
    const byId = new Map(allEls.map((elCard) => [Number(elCard.dataset.card), elCard]));
    const items = allEls.map(cardData);

    // Сортировка DOM (закреплённые всегда наверху)
    const sorted = sortCards(items, currentSort);
    for (const item of sorted) {
      const node = byId.get(item.id);
      if (node) grid.append(node);
    }

    // Фильтрация видимости
    let visible = 0;
    for (const item of sorted) {
      const node = byId.get(item.id);
      if (!node) continue;
      const ok = matchesCard(item, state);
      node.hidden = !ok;
      if (ok) visible += 1;
    }

    const active = hasActiveFilters(state);
    const total = items.length;
    const fCount = activeFilterCount(state);

    grid.dataset.order = currentSort === 'manual' ? '1' : '0';
    if (sortable) sortable.option('disabled', currentSort !== 'manual');

    if (empty) empty.hidden = total > 0;
    if (nomatch) nomatch.hidden = total === 0 || visible > 0;
    if (resetSideBtn) resetSideBtn.hidden = !active;
    if (searchClear) searchClear.hidden = !state.query;

    if (fcountBadge) {
      fcountBadge.textContent = String(fCount);
      fcountBadge.hidden = fCount === 0;
    }
    sideToggle?.toggleAttribute('data-active', fCount > 0);

    if (shownEl) {
      shownEl.textContent = active
        ? `Найдено ${visible} из ${total}`
        : count(total, 'запись', 'записи', 'записей');
    }
    if (statEl) {
      statEl.textContent = count(total, 'запись', 'записи', 'записей');
    }

    // Обновление счётчиков в левой колонке
    const counts = computeCounts(items, state, sections.map((s) => s.id), Object.keys(CARD_TYPES));

    main.querySelectorAll('[data-section-count]').forEach((node) => {
      const key = node.dataset.sectionCount;
      node.textContent = String(counts.sections[key] ?? 0);
    });
    const noneRow = main.querySelector('[data-sec-row="none"]');
    if (noneRow) {
      const hasNone = items.some((c) => !c.section || c.section === '0');
      noneRow.hidden = !hasNone && !state.sections.has('none');
    }

    main.querySelectorAll('[data-type-pill]').forEach((row) => {
      const slug = row.dataset.typePill;
      const totalOfType = items.filter((c) => c.type === slug).length;
      row.hidden = totalOfType === 0 && !state.types.has(slug);
      const cntNode = row.querySelector('[data-type-count]');
      if (cntNode) cntNode.textContent = String(counts.types[slug] ?? 0);
    });

    const favCount = main.querySelector('[data-fav-count]');
    if (favCount) favCount.textContent = String(counts.fav);
  }

  function resetFilters() {
    state.sections.clear();
    state.types.clear();
    state.favOnly = false;
    state.query = '';
    if (searchInput) searchInput.value = '';
    main.querySelectorAll('[data-section-filter], [data-type-filter], [data-fav-filter]').forEach((cb) => {
      cb.checked = false;
    });
    apply();
  }

  // Слушатели фильтров
  main.querySelectorAll('[data-section-filter]').forEach((cb) => {
    cb.addEventListener('change', () => {
      if (cb.checked) state.sections.add(cb.value);
      else state.sections.delete(cb.value);
      apply();
    });
  });

  main.querySelectorAll('[data-type-filter]').forEach((cb) => {
    cb.addEventListener('change', () => {
      if (cb.checked) state.types.add(cb.value);
      else state.types.delete(cb.value);
      apply();
    });
  });

  main.querySelector('[data-fav-filter]')?.addEventListener('change', (e) => {
    state.favOnly = e.target.checked;
    apply();
  });

  searchInput?.addEventListener('input', () => {
    state.query = searchInput.value;
    apply();
  });

  searchClear?.addEventListener('click', () => {
    state.query = '';
    if (searchInput) {
      searchInput.value = '';
      searchInput.focus();
    }
    apply();
  });

  sortSelect?.addEventListener('change', () => {
    currentSort = allowedSort.has(sortSelect.value) ? sortSelect.value : 'newest';
    setStored(sortKey, currentSort);
    apply();
  });

  resetSideBtn?.addEventListener('click', resetFilters);
  resetEmptyBtn?.addEventListener('click', resetFilters);

  // Редактор записи в модальном окне
  const editInDialog = async (card, onDone) => {
    if (hasOpenEditor()) {
      toast('Сначала сохрани или отмени открытый редактор.', 'error');
      return;
    }
    const { dialog, host } = editorDialog(card ? `Изменить: ${card.title}` : 'Новая запись');
    const fallbackType = 'article' in CARD_TYPES ? 'article' : 'data';
    const defaultType = state.types.size === 1 ? [...state.types][0] : fallbackType;
    const defaultSection = state.sections.size === 1 && !state.sections.has('none')
      ? Number([...state.sections][0])
      : 0;

    const controller = await startEdit(host, card, {
      nodeId: scope === 'wall' ? projectId : null,
      card: {
        scope,
        type: card?.card_type ?? defaultType,
        section: card?.section_id ?? defaultSection,
        sections,
      },
      onSaved: (saved) => {
        dialog.close();
        onDone(saved);
      },
      onCancel: () => dialog.close(),
    });
    if (!controller) dialog.close();
  };

  main.querySelector('[data-card-new]')?.addEventListener('click', () => {
    editInDialog(null, (saved) => {
      const article = make(saved);
      grid.append(article);
      apply();
      article.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  });

  const editCard = async (article, id, onAfterSave = null) => {
    let fresh;
    try {
      fresh = await api(`/notes/${id}`);
    } catch (err) {
      toast(err.message, 'error');
      if (err.status === 404) {
        article.remove();
        apply();
      }
      return;
    }
    await editInDialog(fresh, (saved) => {
      paint(article, saved);
      apply();
      onAfterSave?.(article, saved);
    });
  };

  const deleteCard = async (article, id, onAfterDelete = null) => {
    const title = article.querySelector('[data-card-title]').textContent;
    const ok = await confirmDialog({
      title: 'Удалить запись?',
      text: `Запись «${title}» удалится вместе с историей версий и вставленными картинками. Вернуть будет нельзя.`,
      ok: 'Удалить',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/notes/${id}`, { method: 'DELETE' });
      article.remove();
      apply();
      onAfterDelete?.();
    } catch (err) {
      toast(err.message, 'error');
      if (err.status === 404) {
        article.remove();
        apply();
        onAfterDelete?.();
      }
    }
  };

  const copyCardText = async (container) => {
    const plainBody = container.querySelector('[data-card-plain-prompt] .prompt__body');
    const source = plainBody || container;
    try {
      await copy(source.innerText.trim());
      toast('Текст скопирован.');
    } catch {
      toast('Не удалось скопировать. Выдели текст и скопируй вручную.', 'error');
    }
  };

  // Избранное (для Справочника и Информации проекта)
  const toggleFavorite = async (article, id, onSynced = null) => {
    const next = !article.hasAttribute('data-fav');
    const endpoint = isReference
      ? `/reference/cards/${id}/favorite`
      : `/projects/${projectId}/wall/cards/${id}/favorite`;
    try {
      const saved = await api(endpoint, { method: 'POST', body: { favorite: next } });
      const on = Boolean(saved.favorite);
      article.toggleAttribute('data-fav', on);
      syncFavButton(article.querySelector('[data-card-fav]'), on);
      apply();
      onSynced?.(on);
    } catch (err) {
      toast(err.message, 'error');
      if (err.status === 404) {
        article.remove();
        apply();
      }
    }
  };

  // Закрепление наверху (для Справочника и Информации проекта)
  const togglePin = async (article, id, onSynced = null) => {
    const next = !article.hasAttribute('data-pinned');
    const endpoint = isReference
      ? `/reference/cards/${id}/pin`
      : `/projects/${projectId}/wall/cards/${id}/pin`;
    try {
      const saved = await api(endpoint, { method: 'POST', body: { pinned: next } });
      const on = Boolean(saved.pinned);
      article.toggleAttribute('data-pinned', on);
      syncPinButton(article.querySelector('[data-card-pin]'), on);
      apply();
      onSynced?.(on);
    } catch (err) {
      toast(err.message, 'error');
      if (err.status === 404) {
        article.remove();
        apply();
      }
    }
  };

  // Перенос записи в раздел (выпадающий список в стиле сайта .selpop)
  const moveToSection = (article, id) => {
    const { dialog, form, body, foot } = customDialog('Переместить в раздел');
    const field = el('label', 'field');
    field.append(el('span', 'field__label', 'Раздел'));
    const select = el('select', 'select');
    select.append(new Option('Без раздела', '0'));
    sections.forEach((s) => select.append(new Option(s.name, String(s.id))));
    select.value = article.dataset.section;
    field.append(select);
    body.append(field);
    enhanceSelect(select);
    const cancel = dialogButton('Отменить');
    const go = dialogButton('Переместить', 'primary', 'submit');
    foot.append(cancel, go);
    cancel.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      go.disabled = true;
      try {
        const endpoint = isReference
          ? `/reference/cards/${id}/section`
          : `/projects/${projectId}/wall/cards/${id}/section`;
        const saved = await api(endpoint, { method: 'POST', body: { section_id: Number(select.value) } });
        article.dataset.section = String(saved.section_id);
        const secName = saved.section_id > 0 ? (sectionMap.get(String(saved.section_id)) ?? '') : '';
        const secEl = article.querySelector('[data-card-section]');
        if (secEl) {
          secEl.textContent = secName;
          secEl.hidden = !secName;
        }
        dialog.close();
        apply();
      } catch (err) {
        go.disabled = false;
        toast(err.message, 'error');
      }
    });
    dialog.showModal();
  };

  // Всплывающее окно чтения фиксированной высоты с равными отступами и листанием стрелками
  function openReader(initialArticle) {
    let current = initialArticle;
    const dialog = el('dialog', 'dialog dialog--read');
    dialog.setAttribute('aria-label', 'Чтение записи');

    const wrap = el('div', 'wread');
    const head = el('header', 'wread__head');
    const meta = el('div', 'wread__meta');
    const acts = el('div', 'wread__acts');

    const favBtn = el('button', 'wc__ib wc__star');
    favBtn.type = 'button';
    favBtn.append(icon('star', 'icon--sm'));

    const pinBtn = el('button', 'wc__ib wc__pin');
    pinBtn.type = 'button';
    pinBtn.append(icon('pin', 'icon--sm'));

    const editBtn = el('button', 'btn btn--soft wread__edit');
    editBtn.type = 'button';
    editBtn.append(icon('pencil', 'icon--sm'), el('span', '', 'Изменить'));

    const closeBtn = el('button', 'icon-btn wread__x');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Закрыть');
    closeBtn.title = 'Закрыть';
    closeBtn.append(icon('x', 'icon--sm'));

    acts.append(favBtn, pinBtn, editBtn, closeBtn);
    head.append(meta, acts);

    const body = el('div', 'wread__body');
    const col = el('div', 'wread__col');
    const titleEl = el('h2', 'wread__title');
    const proseEl = el('div', 'wread__prose prose');
    col.append(titleEl, proseEl);
    body.append(col);

    const foot = el('footer', 'wread__foot');
    const prevBtn = el('button', 'btn btn--soft wread__nav');
    prevBtn.type = 'button';
    prevBtn.append(icon('chev-left', 'icon--sm'), el('span', '', 'Предыдущая'));

    const posEl = el('span', 'wread__pos');

    const nextBtn = el('button', 'btn btn--soft wread__nav');
    nextBtn.type = 'button';
    nextBtn.append(el('span', '', 'Следующая'), icon('chev-right', 'icon--sm'));

    foot.append(prevBtn, posEl, nextBtn);
    wrap.append(head, body, foot);
    dialog.append(wrap);
    document.body.append(dialog);

    const render = (article) => {
      current = article;
      const list = visibleCards();
      const idx = list.indexOf(article);
      const data = cardData(article);
      const typeInfo = CARD_TYPES[data.type] || CARD_TYPES.article || CARD_TYPES.data;
      const secName = data.section && data.section !== '0' ? (sectionMap.get(data.section) ?? '') : '';
      const formattedDate = day(data.created);

      dialog.setAttribute('aria-label', data.title || 'Чтение записи');
      meta.replaceChildren();
      const typeBadge = el('span', 'wc__k');
      typeBadge.append(icon(typeInfo.icon, 'icon--sm'), el('span', '', typeInfo.label));
      meta.append(typeBadge);
      if (secName) meta.append(el('span', 'wc__sec', secName));
      if (formattedDate) meta.append(el('time', 'wc__date', formattedDate));

      syncFavButton(favBtn, data.fav);
      syncPinButton(pinBtn, data.pinned);

      titleEl.textContent = data.title;
      const srcBody = article.querySelector('[data-card-body]');
      proseEl.innerHTML = srcBody && !srcBody.hidden ? srcBody.innerHTML : '';
      proseEl.hidden = !proseEl.innerHTML.trim();
      syncPrompts(proseEl);
      body.scrollTop = 0;

      if (idx >= 0 && list.length > 0) {
        posEl.textContent = `${idx + 1} из ${list.length}`;
        prevBtn.disabled = idx <= 0;
        nextBtn.disabled = idx >= list.length - 1;
      } else {
        posEl.textContent = '';
        prevBtn.disabled = true;
        nextBtn.disabled = true;
      }
    };

    const step = (delta) => {
      const list = visibleCards();
      const idx = list.indexOf(current);
      if (idx < 0) return;
      const target = list[idx + delta];
      if (target) render(target);
    };

    prevBtn.addEventListener('click', () => step(-1));
    nextBtn.addEventListener('click', () => step(1));
    closeBtn.addEventListener('click', () => dialog.close());

    favBtn.addEventListener('click', () => {
      toggleFavorite(current, Number(current.dataset.card), (on) => {
        syncFavButton(favBtn, on);
        if (current.isConnected) render(current);
      });
    });

    pinBtn.addEventListener('click', () => {
      togglePin(current, Number(current.dataset.card), (on) => {
        syncPinButton(pinBtn, on);
        if (current.isConnected) render(current);
      });
    });

    editBtn.addEventListener('click', () => {
      const target = current;
      const id = Number(target.dataset.card);
      editCard(target, id, () => {
        if (dialog.open && target.isConnected) render(target);
      });
    });

    proseEl.addEventListener('click', (e) => {
      if (e.target.closest('[data-card-copy]')) {
        e.stopPropagation();
        copyCardText(proseEl);
      }
    });

    const onKeyDown = (e) => {
      if (!dialog.open || hasOpenEditor() || isEditableTarget(e.target)) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        step(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        step(1);
      }
    };
    document.addEventListener('keydown', onKeyDown);

    dialog.addEventListener('close', () => {
      document.removeEventListener('keydown', onKeyDown);
      dialog.remove();
    });

    render(initialArticle);
    dialog.showModal();
  }

  // Клики по карточкам в сетке
  grid.addEventListener('click', (e) => {
    const article = e.target.closest('.wc');
    if (!article) return;
    const id = Number(article.dataset.card);

    const favBtn = e.target.closest('[data-card-fav]');
    if (favBtn) {
      e.stopPropagation();
      toggleFavorite(article, id);
      return;
    }

    const pinBtn = e.target.closest('[data-card-pin]');
    if (pinBtn) {
      e.stopPropagation();
      togglePin(article, id);
      return;
    }

    const copyBtn = e.target.closest('[data-card-copy]');
    if (copyBtn) {
      e.stopPropagation();
      copyCardText(article.querySelector('[data-card-body]'));
      return;
    }

    const menu = e.target.closest('[data-card-menu]');
    if (menu) {
      e.stopPropagation();
      const title = article.querySelector('[data-card-title]').textContent;
      openMenu(menu, [
        { icon: 'pencil', label: 'Изменить', run: () => editCard(article, id) },
        { icon: 'star', label: article.hasAttribute('data-fav') ? 'Убрать из избранного' : 'В избранное', run: () => toggleFavorite(article, id) },
        { icon: 'pin', label: article.hasAttribute('data-pinned') ? 'Открепить' : 'Закрепить', run: () => togglePin(article, id) },
        ...(sections.length ? [{ icon: 'move', label: 'Переместить в раздел', run: () => moveToSection(article, id) }] : []),
        { icon: 'copy', label: 'Копировать текст', run: () => copyCardText(article.querySelector('[data-card-body]')) },
        '-',
        { icon: 'trash', label: 'Удалить', danger: true, run: () => deleteCard(article, id) },
      ], { label: `Действия с записью «${title}»` });
      return;
    }

    if (e.target.closest(INTERACTIVE)) return;
    openReader(article);
  });

  // Открытие записи с клавиатуры (Enter / Пробел на карточке) и ручной порядок (Alt + стрелки)
  main.addEventListener('keydown', (e) => {
    const article = e.target.closest?.('.wc');
    if (!article || !grid.contains(article)) return;

    if ((e.key === 'Enter' || e.key === ' ') && e.target === article) {
      e.preventDefault();
      openReader(article);
      return;
    }

    if (currentSort !== 'manual' || !e.key.startsWith('Arrow')) return;
    if (!e.altKey && !e.target.closest('[data-card-grip]')) return;
    e.preventDefault();
    const up = e.key === 'ArrowUp' || e.key === 'ArrowLeft';
    let sibling = up ? article.previousElementSibling : article.nextElementSibling;
    while (sibling?.hidden) sibling = up ? sibling.previousElementSibling : sibling.nextElementSibling;
    if (!sibling) return;
    const next = article.nextElementSibling;
    const target = e.target;
    if (up) sibling.before(article); else sibling.after(article);
    syncManualPositions();
    target.focus();
    saveOrder(() => {
      grid.insertBefore(article, next);
      syncManualPositions();
    });
  });

  // Сохранение ручного порядка карточек
  let queue = Promise.resolve();
  function syncManualPositions() {
    cards().forEach((c, i) => {
      c.dataset.pos = String(i + 1);
    });
  }

  function saveOrder(revert) {
    const ids = cards().map((c) => Number(c.dataset.card));
    queue = queue.then(async () => {
      try {
        await api('/notes/reorder', { method: 'POST', body: { scope, ids, ...(scope === 'wall' ? { project_id: projectId } : {}) } });
      } catch (err) {
        revert();
        toast(err.message, 'error');
      }
    });
  }

  let origin = null;
  sortable = Sortable.create(grid, {
    draggable: '.wc',
    handle: '[data-card-grip]',
    disabled: currentSort !== 'manual',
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
      syncManualPositions();
      saveOrder(() => {
        grid.insertBefore(e.item, next);
        syncManualPositions();
      });
    },
  });

  // Управление разделами: переименование, порядок, удаление, новый раздел
  const manageSections = () => {
    const { dialog, form, body, foot } = customDialog(isReference ? 'Разделы справочника' : 'Разделы проекта');
    body.append(el('p', 'dialog__text', isReference
      ? 'Удалённый раздел исчезнет, его записи останутся в справочнике без раздела.'
      : 'Удалённый раздел исчезнет, его записи останутся в информации проекта без раздела.'));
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
    const saveBtn = dialogButton('Сохранить', 'primary', 'submit');
    foot.append(cancel, saveBtn);
    cancel.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = [...list.children].map((li) => ({ ...(li.dataset.id ? { id: Number(li.dataset.id) } : {}), name: li.querySelector('input').value }));
      saveBtn.disabled = true;
      try {
        const endpoint = isReference ? '/reference/sections' : `/projects/${projectId}/wall/sections`;
        await api(endpoint, { method: 'PUT', body: { sections: payload } });
        location.reload();
      } catch (err) {
        saveBtn.disabled = false;
        toast(err.message, 'error');
      }
    });
    dialog.showModal();
    (list.querySelector('input') ?? add).focus();
  };
  main.querySelectorAll('[data-sections-manage]').forEach((btn) => btn.addEventListener('click', manageSections));

  // Первичное применение фильтров/сортировки и открытие по #card-N
  apply();
  syncPrompts(grid);
  if (/^#card-\d+$/.test(location.hash)) {
    const target = grid.querySelector(location.hash);
    if (target) openReader(target);
  }
}
