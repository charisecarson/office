import Sortable from 'sortablejs/modular/sortable.core.esm.js';
import { api } from './api.js';
import { toast } from './toast.js';
import { confirmDialog, editorDialog, customDialog, button as dialogButton } from './dialog.js';
import { startEdit, hasOpenEditor } from './note-edit.js';
import { initHead } from './project-head.js';
import { initProjectSide } from './project-side.js';
import { copy } from './prompt.js';
import { openMenu } from './action-menu.js';
import { CARD_TYPES } from './cards.js';
import { icon, el, count } from './text.js';

// Запас над потолком тела свёрнутой карточки (--clamp в project.css: 200 px, у справочника при 3 и 2 колонках 366 px): не даёт прятать пару строк.
const CUT_GAP = 20;
const MIN_COL = 320;
const GAP = 16;

// Стена карточек: сводная проекта и справочник. Правка в окне, порядок перетаскиванием и с клавиатуры.
export function initWall() {
  const main = document.querySelector('[data-wall]');
  if (!main) return;
  const scope = main.dataset.wall;
  const projectId = Number(main.dataset.project || 0);
  const grid = main.querySelector('[data-wall-grid]');
  const template = document.querySelector('[data-card-template]');
  const empty = main.querySelector('[data-wall-empty]');
  const nomatch = main.querySelector('[data-wall-nomatch]');
  const cards = () => [...grid.querySelectorAll(':scope > .wc')];
  const isReference = scope === 'reference';
  const sections = JSON.parse(main.dataset.sections || '[]');

  if (scope === 'wall') {
    initHead(main, projectId, { titlePrefix: 'Информация: ' });
    initProjectSide(projectId);
  }

  // Выключатель «Развернуть все» / «Свернуть все»: подпись по тому, развёрнуты ли все длинные карточки
  const foldBtn = main.querySelector('[data-fold-all]');
  const tallCards = () => cards().filter((a) => !a.hidden && !a.querySelector('[data-card-more]').hidden);
  function syncFold() {
    if (!foldBtn) return;
    const tall = tallCards();
    const open = tall.length > 0 && tall.every((a) => a.hasAttribute('data-expanded'));
    const text = open ? 'Свернуть все' : 'Развернуть все';
    foldBtn.setAttribute('aria-pressed', String(open));
    foldBtn.setAttribute('aria-label', text);
    foldBtn.title = open ? 'Свернуть все развёрнутые карточки' : 'Развернуть все длинные карточки';
    foldBtn.querySelector('.lbl').textContent = text;
    foldBtn.disabled = tall.length === 0;
  }

  // Сворачивание длинных карточек
  const clampPx = () => parseFloat(getComputedStyle(grid).getPropertyValue('--clamp')) || 200;
  const fit = (article) => {
    const body = article.querySelector('[data-card-body]');
    const more = article.querySelector('[data-card-more]');
    const expanded = article.hasAttribute('data-expanded');
    body.removeAttribute('data-collapsed');
    if (body.hidden || article.hidden) {
      more.hidden = true;
      return;
    }
    const tall = body.scrollHeight > clampPx() + CUT_GAP;
    more.hidden = !tall;
    if (tall && !expanded) body.dataset.collapsed = '';
    more.textContent = expanded ? 'Свернуть' : 'Показать целиком';
    more.setAttribute('aria-expanded', String(expanded));
    syncFold();
  };
  const fitAll = () => cards().forEach(fit);

  const paint = (article, card) => {
    const type = card.card_type in CARD_TYPES ? card.card_type : 'data';
    article.id = `card-${card.id}`;
    article.dataset.card = String(card.id);
    article.dataset.type = type;
    article.dataset.section = String(card.section_id ?? 0);
    if (isReference) {
      article.toggleAttribute('data-fav', Boolean(card.favorite));
      article.querySelector('[data-card-fav]').hidden = !card.favorite;
    }
    article.setAttribute('aria-label', card.title);
    const badge = article.querySelector('[data-card-type]');
    const span = document.createElement('span');
    span.textContent = CARD_TYPES[type].label;
    badge.replaceChildren(icon(CARD_TYPES[type].icon, 'icon--sm'), span);
    article.querySelector('[data-card-title]').textContent = card.title;
    article.querySelector('[data-card-grip]').setAttribute('aria-label', `Порядок карточки «${card.title}»: Alt + ↑ / ↓`);
    article.querySelector('[data-card-menu]').setAttribute('aria-label', `Действия с карточкой «${card.title}»`);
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
  const favOnly = () => Boolean(main.querySelector('[data-fav-filter]:checked'));
  const apply = () => {
    const value = filter();
    const fav = favOnly();
    cards().forEach((c) => { c.hidden = !inSection(c) || (value !== 'all' && c.dataset.type !== value) || (fav && !c.hasAttribute('data-fav')); });
    const filtered = value !== 'all' || sectionFilter() !== 'all' || fav;
    grid.toggleAttribute('data-filtered', filtered);
    if (nomatch) nomatch.hidden = !filtered || cards().some((c) => !c.hidden);
    fitAll();
  };
  const recount = () => {
    const all = cards();
    const here = all.filter(inSection);
    main.querySelectorAll('[data-wall-stat]').forEach((e) => { e.textContent = count(all.length, 'карточка', 'карточки', 'карточек'); });
    const counts = Object.fromEntries(Object.keys(CARD_TYPES).map((t) => [t, here.filter((c) => c.dataset.type === t).length]));
    main.querySelector('[data-type-count="all"]').textContent = String(here.length);
    Object.entries(counts).forEach(([type, n]) => {
      main.querySelector(`[data-type-count="${type}"]`).textContent = String(n);
      main.querySelector(`[data-type-pill="${type}"]`).hidden = n === 0;
    });
    if (filter() !== 'all' && counts[filter()] === 0) {
      main.querySelector('[data-type-filter][value="all"]').checked = true;
    }
    if (isReference) {
      const favs = here.filter((c) => c.hasAttribute('data-fav')).length;
      main.querySelector('[data-fav-count]').textContent = String(favs);
      if (favs === 0) main.querySelector('[data-fav-filter]').checked = false;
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
  main.querySelectorAll('[data-type-filter], [data-fav-filter]').forEach((input) => input.addEventListener('change', apply));

  // Число колонок: наибольшее; на узком окне колонок меньше (CSS). Выбор помнится в браузере, у каждого экрана свой.
  // У справочника варианты 5 / 4 / 3 / 2: те, что в это окно не помещаются (колонка не уже 320 px), недоступны, отмечен ближайший из доступных.
  const colsKey = `office-wall-cols-${scope}`;
  const colsInputs = [...main.querySelectorAll('[data-wall-cols]')];
  const allowed = isReference ? [2, 3, 4, 5] : [3, 4, 5];
  const fitsCols = () => Math.max(1, Math.floor((grid.clientWidth + GAP) / (MIN_COL + GAP)));
  let chosen = 5;
  const showCols = () => {
    const room = fitsCols();
    const phone = window.matchMedia('(max-width: 760px)').matches;
    const eff = phone ? 1 : Math.max(2, Math.min(chosen, room));
    grid.style.setProperty('--wall-cols', String(chosen));
    if (isReference) grid.dataset.cols = String(eff);
    colsInputs.forEach((i) => {
      const n = Number(i.value);
      const off = isReference && !phone && n > room;
      i.disabled = off;
      i.checked = isReference ? n === eff : n === chosen;
      const label = i.closest('label');
      label.classList.toggle('is-off', off);
      if (isReference) {
        if (off) label.title = `В это окно ${n} колонок не помещаются`; else label.removeAttribute('title');
      }
    });
    fitAll();
  };
  try {
    const v = Number(window.localStorage.getItem(colsKey));
    if (allowed.includes(v)) chosen = v;
  } catch { /* память браузера закрыта: остаётся 5 */ }
  colsInputs.forEach((i) => {
    i.addEventListener('change', () => {
      chosen = Number(i.value);
      showCols();
      try { window.localStorage.setItem(colsKey, i.value); } catch { /* не страшно */ }
    });
  });
  showCols();
  main.querySelectorAll('[data-section-filter]').forEach((input) => input.addEventListener('change', recount));

  // Раздел: выпадающий список в плашке. Подпись кнопки — выбранный раздел; Escape и щелчок мимо закрывают.
  const secBtn = main.querySelector('[data-section-btn]');
  const secList = main.querySelector('[data-section-list]');
  if (secBtn && secList) {
    const setOpen = (open, back = false) => {
      secList.hidden = !open;
      secBtn.setAttribute('aria-expanded', String(open));
      if (open) (secList.querySelector('[data-section-filter]:checked') ?? secList.querySelector('input'))?.focus();
      else if (back) secBtn.focus();
    };
    const label = () => {
      const on = main.querySelector('[data-section-filter]:checked');
      main.querySelector('[data-section-cur]').textContent = on?.closest('label').querySelector('span').textContent ?? 'Все';
    };
    secBtn.addEventListener('click', () => setOpen(secList.hidden));
    secList.addEventListener('change', () => { label(); setOpen(false, true); });
    secList.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); setOpen(false, true); } else if (e.key === 'Tab') setOpen(false);
    });
    document.addEventListener('pointerdown', (e) => {
      if (!secList.hidden && !secList.contains(e.target) && !secBtn.contains(e.target)) setOpen(false);
    });
    secList.querySelector('[data-sections-menu]').addEventListener('click', () => {
      setOpen(false);
      manageSections();
    });
    label();
  }

  // «Развернуть все» / «Свернуть все» и «Сбросить фильтры» в пустом результате
  foldBtn?.addEventListener('click', () => {
    const open = foldBtn.getAttribute('aria-pressed') !== 'true';
    tallCards().forEach((a) => { a.toggleAttribute('data-expanded', open); fit(a); });
  });
  main.querySelector('[data-wall-reset]')?.addEventListener('click', () => {
    main.querySelector('[data-type-filter][value="all"]').checked = true;
    const all = main.querySelector('[data-section-filter][value="all"]');
    if (all) { all.checked = true; all.dispatchEvent(new Event('change', { bubbles: true })); }
    const fav = main.querySelector('[data-fav-filter]');
    if (fav) fav.checked = false;
    recount();
  });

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

  const editCard = async (article, id) => {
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
  };

  const deleteCard = async (article, id) => {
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
  };

  const copyCard = async (article) => {
    try {
      await copy(article.querySelector('[data-card-body]').innerText.trim());
      toast('Текст карточки скопирован.');
    } catch {
      toast('Не удалось скопировать. Выдели текст и скопируй вручную.', 'error');
    }
  };

  grid.addEventListener('click', (e) => {
    const article = e.target.closest('.wc');
    if (!article) return;
    const id = Number(article.dataset.card);
    const menu = e.target.closest('[data-card-menu]');

    if (menu) {
      const title = article.querySelector('[data-card-title]').textContent;
      openMenu(menu, [
        { icon: 'pencil', label: 'Править', run: () => editCard(article, id) },
        ...(isReference ? [{ icon: 'star', label: article.hasAttribute('data-fav') ? 'Убрать из избранного' : 'В избранное', run: () => toggleFavorite(article, id) }] : []),
        ...(sections.length ? [{ icon: 'move', label: 'Переместить в раздел', run: () => moveToSection(article, id) }] : []),
        { icon: 'copy', label: 'Копировать текст', run: () => copyCard(article) },
        '-',
        { icon: 'trash', label: 'Удалить', danger: true, run: () => deleteCard(article, id) },
      ], { label: `Действия с карточкой «${title}»` });
    } else if (e.target.closest('[data-card-copy]')) {
      copyCard(article);
    } else if (e.target.closest('[data-card-more]')) {
      article.toggleAttribute('data-expanded');
      fit(article);
    } else if (e.target.closest('[data-card-fold]')) {
      article.removeAttribute('data-expanded');
      fit(article);
      article.scrollIntoView({ block: 'nearest' });
      article.querySelector('[data-card-more]').focus();
    }
  });

  // Избранное: меняет только отметку; текст и время правки не трогает.
  const toggleFavorite = async (article, id) => {
    const next = !article.hasAttribute('data-fav');
    try {
      const saved = await api(`/reference/cards/${id}/favorite`, { method: 'POST', body: { favorite: next } });
      article.toggleAttribute('data-fav', Boolean(saved.favorite));
      article.querySelector('[data-card-fav]').hidden = !saved.favorite;
      recount();
    } catch (err) {
      toast(err.message, 'error');
      if (err.status === 404) {
        article.remove();
        recount();
      }
    }
  };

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
        const endpoint = isReference ? `/reference/cards/${id}/section` : `/projects/${projectId}/wall/cards/${id}/section`;
        const saved = await api(endpoint, { method: 'POST', body: { section_id: Number(select.value) } });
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
    draggable: '.wc',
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

  // Порядок с клавиатуры: Alt + стрелки на карточке или стрелки на ручке, среди видимых соседей.
  main.addEventListener('keydown', (e) => {
    if (!e.key.startsWith('Arrow')) return;
    const article = e.target.closest?.('.wc');
    if (!article || !grid.contains(article) || (!e.altKey && !e.target.closest('[data-card-grip]'))) return;
    e.preventDefault();
    const up = e.key === 'ArrowUp' || e.key === 'ArrowLeft';
    let sibling = up ? article.previousElementSibling : article.nextElementSibling;
    while (sibling?.hidden) sibling = up ? sibling.previousElementSibling : sibling.nextElementSibling;
    if (!sibling) return;
    const next = article.nextElementSibling;
    const target = e.target;
    if (up) sibling.before(article); else sibling.after(article);
    target.focus();
    save(() => grid.insertBefore(article, next));
  });

  // Высота меняется, когда догружаются картинки и когда меняется ширина окна.
  grid.addEventListener('load', (e) => {
    const article = e.target.closest?.('.wc');
    if (article) fit(article);
  }, true);
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(showCols, 150);
  });

  // Управление разделами: переименование, порядок, удаление, новый раздел. Список сохраняется целиком, страница обновляется.
  const manageSections = () => {
    const { dialog, form, body, foot } = customDialog(isReference ? 'Разделы справочника' : 'Разделы проекта');
    body.append(el('p', 'dialog__text', isReference
      ? 'Удалённый раздел исчезнет, его карточки останутся в справочнике без раздела.'
      : 'Удалённый раздел исчезнет, его карточки останутся в информации проекта без раздела.'));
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
        const endpoint = isReference ? '/reference/sections' : `/projects/${projectId}/wall/sections`;
        await api(endpoint, { method: 'PUT', body: { sections: payload } });
        location.reload();
      } catch (err) {
        save.disabled = false;
        toast(err.message, 'error');
      }
    });
    dialog.showModal();
    (list.querySelector('input') ?? add).focus();
  };
  main.querySelector('[data-sections-manage]')?.addEventListener('click', manageSections);

  fitAll();
}
