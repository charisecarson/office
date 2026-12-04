import { el, icon, count } from '../text.js';
import { toast } from '../toast.js';
import { confirmDialog, customDialog, button } from '../dialog.js';
import { newId } from './goal-path-lib.js';
import { enhanceSelect } from './goal-path-select.js';
import { parseDoc, renderRich } from './goal-path-rich.js';
import {
  DEFAULT_PREFS, HTML_MAX, NOTES_MAX, NOTE_TAGS_MAX, SORTS, STARTER, TAGS_MAX, TAG_NAME_MAX, TITLE_MAX, URGENCY, VALUE_MAX,
  cleanPrefs, compactHtml, htmlText, isNotesKey, nextOrder, noteJson, readNotes, reorderNotes, stampOf, tagJson, tagTaken, toggleTask, topOrder, visibleNotes,
} from './goal-path-notes-lib.js';

// Вкладка «Заметки» страницы «Путь к цели». Значения (см. Goal_Path): note.<id>, tag.<id>, cfg.seed. Описание — HTML облегчённого
// редактора, сервер его очищает при записи; на экран оно выводится только через разбор по белому списку (renderRich): элементы
// строятся createElement, innerHTML для значений не применяется. В браузере (localStorage) запоминаются сортировка и фильтры.
const PREFS = 'office.gp.notes.v1.';
const COLORS = 6;
const sp = (t) => document.createTextNode(t);


export function initNotes(tool, panel) {
  const prefsKey = PREFS + (tool.key === 'goal-path' ? '' : tool.key === 'goal-path-2' ? 'p2.' : `${tool.key}.`) + tool.projectId;
  let prefs = { ...DEFAULT_PREFS };
  try {
    prefs = cleanPrefs(JSON.parse(localStorage.getItem(prefsKey) ?? 'null'));
  } catch {
    // без сохранённого выбора: сортировка по срочности, фильтров нет
  }
  const savePrefs = () => {
    try {
      localStorage.setItem(prefsKey, JSON.stringify(prefs));
    } catch {
      // хранилище недоступно: выбор действует до перезагрузки
    }
  };

  let st = readNotes(tool.values);
  let query = '';
  let form = null;
  let tagsDialog = null;
  let drawn = {};
  const texts = new Map();
  const textOf = (n) => {
    if (!texts.has(n.h)) texts.set(n.h, htmlText(n.h));
    return texts.get(n.h);
  };
  const tagById = () => new Map(st.tags.map((t) => [t.id, t]));
  const noteById = (id) => st.notes.find((n) => n.id === id);

  const iconBtn = (name, label, onClick, cls = '') => {
    const b = el('button', `gp-ib ${cls}`.trim());
    b.type = 'button';
    b.append(icon(name));
    b.setAttribute('aria-label', label);
    b.title = label;
    b.addEventListener('click', onClick);
    return b;
  };
  const textBtn = (label, cls, onClick) => {
    const b = el('button', cls, label);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  };
  const field = (label, control) => {
    const f = el('label', 'field');
    f.append(el('span', 'field__label', label), control);
    return f;
  };
  const select = (label, options, value, onChange) => {
    const s = el('select', 'input gn-sel');
    s.setAttribute('aria-label', label);
    for (const [v, t] of options) {
      const o = el('option', '', t);
      o.value = String(v);
      s.append(o);
    }
    s.value = String(value);
    s.addEventListener('change', () => onChange(s.value));
    return s;
  };

  const put = (id, note) => tool.set(`note.${id}`, noteJson(note));
  const putTag = (id, tag) => tool.set(`tag.${id}`, tagJson(tag));
  const touch = (note) => {
    const now = stampOf();
    return { ...note, m: now < note.c ? note.c : now };
  };

  // ——— каркас ———
  const root = el('div', 'gn');
  const quick = el('form', 'gn-quick');
  const quickIn = el('input', 'input gn-in');
  quickIn.type = 'text';
  quickIn.maxLength = TITLE_MAX;
  quickIn.autocomplete = 'off';
  quickIn.placeholder = 'Быстрая заметка: название и Enter';
  quickIn.setAttribute('aria-label', 'Название новой заметки');
  const quickOk = el('button', 'gz-btn', 'Добавить');
  quickOk.type = 'submit';
  const fullBtn = textBtn('Подробная заметка', 'gz-btn', () => openForm(''));
  quick.append(quickIn, quickOk, fullBtn);

  const bar = el('div', 'gn-bar');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Поиск, фильтры и сортировка заметок');
  const search = el('input', 'input gn-in gn-search');
  search.type = 'search';
  search.autocomplete = 'off';
  search.placeholder = 'Поиск по тексту';
  search.setAttribute('aria-label', 'Поиск по заметкам');
  const sortSel = select('Сортировка', Object.entries(SORTS), prefs.sort, (v) => {
    prefs.sort = v;
    savePrefs();
    render();
  });
  const urgSel = select('Фильтр по срочности', [['', 'Любая срочность'], ...URGENCY.map((t, i) => [i, t])], prefs.urg, (v) => {
    prefs.urg = v === '' ? '' : Number(v);
    savePrefs();
    render();
  });
  const tagSel = el('select', 'input gn-sel');
  tagSel.setAttribute('aria-label', 'Фильтр по тегу');
  tagSel.addEventListener('change', () => {
    prefs.tag = tagSel.value;
    savePrefs();
    render();
  });
  const favBtn = el('button', 'gz-btn gn-fav');
  favBtn.type = 'button';
  favBtn.append(icon('star', 'icon--sm'), sp('Избранное'));
  favBtn.addEventListener('click', () => {
    prefs.fav = !prefs.fav;
    savePrefs();
    render();
  });
  const pinRow = el('label', 'check-row gn-pin');
  const pinBox = el('input', 'check');
  pinBox.type = 'checkbox';
  pinBox.checked = prefs.pin;
  pinBox.addEventListener('change', () => {
    prefs.pin = pinBox.checked;
    savePrefs();
    render();
  });
  pinRow.append(pinBox, el('span', '', 'Срочные сверху'));
  const tagsBtn = textBtn('Теги', 'gz-btn', () => openTags());
  tagsBtn.prepend(icon('tag', 'icon--sm'));
  const resetBtn = textBtn('Сбросить', 'gz-btn', () => {
    prefs = { ...prefs, tag: '', urg: '', fav: false };
    query = '';
    search.value = '';
    savePrefs();
    render();
  });
  const status = el('p', 'gn-count');
  status.setAttribute('role', 'status');
  bar.append(search, enhanceSelect(sortSel), enhanceSelect(urgSel), enhanceSelect(tagSel), pinRow, favBtn, tagsBtn, resetBtn);
  search.addEventListener('input', () => {
    query = search.value;
    render();
  });

  const slot = el('div', 'gn-slot');
  const list = el('ul', 'gn-list');
  const empty = el('p', 'gp-empty');
  const hint = el('p', 'gn-hint');
  root.append(quick, bar, status, hint, slot, list, empty);
  panel.append(root);

  // ——— быстрая заметка ———
  quick.addEventListener('submit', (e) => {
    e.preventDefault();
    const t = quickIn.value.replace(/\s+/g, ' ').trim();
    if (!t) {
      quickIn.focus();
      return;
    }
    if (st.notes.length >= NOTES_MAX) {
      toast(`Заметок не больше ${NOTES_MAX}: удали ненужные.`, 'error');
      return;
    }
    const now = stampOf();
    const id = newId();
    const note = { t, h: '', f: 0, u: 0, g: [], c: now, m: now, o: topOrder(st.notes) };
    quickIn.value = '';
    put(id, note);
    tool.flush();
    refresh();
    if (!visibleNotes([{ id, ...note }], prefs, query, textOf).length) toast('Заметка добавлена, но скрыта фильтром или поиском. Нажми «Сбросить».');
    quickIn.focus();
  });

  // ——— карточка ———
  const card = (n, tags, pos) => {
    const li = el('li', `gn-note gn-u${n.u}${n.f ? ' is-fav' : ''}`);
    li.dataset.id = n.id;
    li.append(el('h3', 'gn-note__t', n.t));
    const own = n.g.map((id) => tags.get(id)).filter(Boolean);
    if (own.length || n.u > 0) {
      const top = el('div', 'gn-note__f');
      if (n.u > 0) {
        const badge = el('span', `gn-urg gn-urg--${n.u}`);
        badge.append(icon('alert', 'icon--sm'), sp(URGENCY[n.u]));
        top.append(badge);
      }
      if (own.length) {
        const chips = el('span', 'gn-chips');
        own.forEach((t) => {
          const chip = el('span', `gn-chip gp-c${t.c}`);
          chip.append(el('i', 'gp-swatch'), sp(t.n));
          chips.append(chip);
        });
        top.append(chips);
      }
      li.append(top);
    }
    if (n.h) {
      li.append(renderRich(n.h, (index, checked) => {
        put(n.id, touch({ ...n, h: toggleTask(n.h, index, checked, parseDoc) }));
        tool.flush();
        refresh();
      }));
    }
    const acts = el('div', 'gn-note__a');
    const star = iconBtn('star', n.f ? `Убрать «${n.t}» из избранного` : `Добавить «${n.t}» в избранное`, () => {
      put(n.id, { ...n, f: n.f ? 0 : 1 });
      tool.flush();
      refresh();
    }, 'gn-star');
    star.setAttribute('aria-pressed', String(Boolean(n.f)));
    if (pos.manual) {
      const grip = iconBtn('grip', `Перетащить заметку «${n.t}»`, () => {}, 'gn-grip');
      grip.addEventListener('pointerdown', (e) => startDrag(e, n, li));
      acts.append(
        grip,
        iconBtn('chev-up', `Поднять заметку «${n.t}» выше`, () => moveNote(n.id, pos.i - 1, -1)),
        iconBtn('chev-down', `Опустить заметку «${n.t}» ниже`, () => moveNote(n.id, pos.i + 1, 1)),
      );
      acts.children[1].disabled = pos.i === 0;
      acts.children[2].disabled = pos.i === pos.size - 1;
    }
    acts.append(
      star,
      iconBtn('pencil', `Изменить заметку «${n.t}»`, () => openForm(n.id)),
      iconBtn('trash', `Удалить заметку «${n.t}»`, () => dropNote(n), 'gp-danger'),
    );
    li.append(acts);
    return li;
  };

  // ——— порядок «Вручную»: кнопки «выше/ниже» и перетаскивание за ручку (мышь, палец) ———
  let shownNow = [];
  const sameGroup = (a, b) => !prefs.pin || (a.u === 2) === (b.u === 2);
  const applyOrder = (changes) => {
    for (const [id, o] of changes) {
      const n = noteById(id);
      if (n) put(id, { ...n, o });
    }
    if (!changes.length) return false;
    tool.flush();
    refresh();
    return true;
  };
  const moveNote = (id, to, dir = 0) => {
    if (prefs.sort !== 'manual') return;
    const n = noteById(id);
    if (!n || !applyOrder(reorderNotes(st.notes, prefs, query, textOf, id, to))) return;
    const group = shownNow.filter((x) => sameGroup(x, n));
    if (dir) {
      const li = list.querySelector(`li[data-id="${id}"]`);
      const btns = [...(li?.querySelectorAll('.gn-note__a .gp-ib') ?? [])].filter((b) => /выше|ниже/.test(b.getAttribute('aria-label')));
      const want = btns.find((b) => b.getAttribute('aria-label').includes(dir < 0 ? 'выше' : 'ниже'));
      (want && !want.disabled ? want : btns.find((b) => !b.disabled))?.focus({ preventScroll: true });
    }
    status.textContent = `«${n.t}»: место ${Math.max(0, Math.min(group.length - 1, to)) + 1} из ${group.length}`;
  };
  function startDrag(e, n, li) {
    if (prefs.sort !== 'manual' || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    const handle = e.currentTarget;
    const group = shownNow.filter((x) => sameGroup(x, n));
    const ids = group.map((x) => x.id);
    let drop = null;
    handle.setPointerCapture(e.pointerId);
    li.classList.add('is-drag');
    const clear = () => list.querySelectorAll('.is-over, .is-over-end').forEach((x) => x.classList.remove('is-over', 'is-over-end'));
    const onMove = (m) => {
      if (m.clientY < 60) window.scrollBy(0, -14);
      else if (m.clientY > window.innerHeight - 60) window.scrollBy(0, 14);
      const over = document.elementFromPoint(m.clientX, m.clientY)?.closest('li.gn-note[data-id]');
      clear();
      drop = null;
      if (!over || over === li || !ids.includes(over.dataset.id)) return;
      const r = over.getBoundingClientRect();
      const row = li.getBoundingClientRect().top === r.top || Math.abs(li.getBoundingClientRect().top - r.top) < 4;
      const after = row ? m.clientX > r.left + r.width / 2 : m.clientY > r.top + r.height / 2;
      over.classList.add(after ? 'is-over-end' : 'is-over');
      drop = { id: over.dataset.id, after };
    };
    const end = (up) => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onCancel);
      clear();
      li.classList.remove('is-drag');
      return up;
    };
    const onUp = () => {
      end();
      if (!drop) return;
      const from = ids.indexOf(n.id);
      const at = ids.indexOf(drop.id);
      moveNote(n.id, at + (drop.after ? 1 : 0) - (from < at ? 1 : 0));
    };
    const onCancel = () => end();
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onCancel);
  }

  const dropNote = async (n) => {
    const ok = await confirmDialog({ title: 'Удалить заметку?', text: `«${n.t}» будет удалена, вернуть её нельзя.`, ok: 'Удалить', danger: true });
    if (!ok) return;
    if (form?.id === n.id) closeForm();
    tool.set(`note.${n.id}`, null);
    tool.flush();
    refresh();
  };

  // ——— общая перерисовка ———
  const filtersOn = () => prefs.tag !== '' || prefs.urg !== '' || prefs.fav || query.trim() !== '';
  function render() {
    const tags = tagById();
    if (prefs.tag && !tags.has(prefs.tag)) prefs.tag = '';
    tagSel.replaceChildren(...[['', 'Все теги'], ...st.tags.map((t) => [t.id, t.n])].map(([v, t]) => {
      const o = el('option', '', t);
      o.value = v;
      return o;
    }));
    tagSel.value = prefs.tag;
    sortSel.value = prefs.sort;
    urgSel.value = String(prefs.urg);
    pinBox.checked = prefs.pin;
    favBtn.setAttribute('aria-pressed', String(prefs.fav));
    favBtn.classList.toggle('is-on', prefs.fav);
    resetBtn.hidden = !filtersOn();
    const shown = visibleNotes(st.notes, prefs, query, textOf).filter((n) => n.id !== form?.id);
    const held = list.contains(document.activeElement) ? document.activeElement : null;
    const heldAt = held?.closest('li[data-id]');
    const heldKey = heldAt ? [heldAt.dataset.id, [...heldAt.querySelectorAll('button, input, a')].indexOf(held)] : null;
    shownNow = shown;
    const manual = prefs.sort === 'manual';
    const seen = { a: 0, b: 0 };
    const sizes = { a: shown.filter((n) => prefs.pin && n.u === 2).length };
    sizes.b = shown.length - sizes.a;
    list.replaceChildren(...shown.map((n) => {
      const k = prefs.pin && n.u === 2 ? 'a' : 'b';
      return card(n, tags, { manual, i: seen[k]++, size: sizes[k] });
    }));
    hint.textContent = manual ? '' : 'Порядок можно менять перетаскиванием только в сортировке «Вручную».';
    if (heldKey) list.querySelector(`li[data-id="${heldKey[0]}"]`)?.querySelectorAll('button, input, a')[heldKey[1]]?.focus({ preventScroll: true });
    const editingNow = form && form.id && noteById(form.id) ? 1 : 0;
    status.textContent = st.notes.length ? `Показано ${shown.length + editingNow} из ${count(st.notes.length, 'заметки', 'заметок', 'заметок')}` : '';
    if (!st.notes.length && !form) empty.textContent = 'Заметок пока нет. Запиши мысль в поле выше: название и Enter. Описание можно дописать позже.';
    else if (!shown.length && !form && filtersOn()) empty.textContent = 'По этим условиям ничего нет. Нажми «Сбросить».';
    else empty.textContent = '';
    empty.hidden = empty.textContent === '';
    if (tagsDialog) tagsDialog.draw();
    form?.repaintTags();
  }
  function refresh() {
    st = readNotes(tool.values);
    drawn = {};
    Object.keys(tool.values).forEach((k) => {
      if (isNotesKey(k)) drawn[k] = tool.values[k];
    });
    render();
  }

  // ——— форма заметки: название, описание в облегчённом редакторе с голосом, срочность, теги, избранное ———
  function closeForm() {
    if (!form) return;
    form.ed?.destroy();
    form.root.remove();
    const id = form.id;
    form = null;
    render();
    (list.querySelector(`[data-id="${id}"] .gn-star + .gp-ib`) ?? quickIn).focus({ preventScroll: true });
  }

  async function openForm(id) {
    if (form) {
      if (form.id === id) {
        form.title.focus();
        return;
      }
      if (form.dirty()) {
        const ok = await confirmDialog({ title: 'Закрыть правку?', text: 'В открытой заметке есть несохранённые изменения. Они пропадут.', ok: 'Закрыть без сохранения', danger: true });
        if (!ok) return;
      }
      closeForm();
    }
    const old = id ? noteById(id) : null;
    if (id && !old) return;
    if (!old && st.notes.length >= NOTES_MAX) {
      toast(`Заметок не больше ${NOTES_MAX}: удали ненужные.`, 'error');
      return;
    }
    const f = el('form', 'gn-form');
    f.noValidate = true;
    f.setAttribute('aria-label', old ? `Изменить заметку «${old.t}»` : 'Новая заметка');
    const title = el('input', 'input gn-in');
    title.type = 'text';
    title.maxLength = TITLE_MAX;
    title.autocomplete = 'off';
    title.value = old?.t ?? '';
    title.setAttribute('aria-label', 'Название заметки');
    const edBar = el('div', 'gn-ed__tb');
    edBar.setAttribute('role', 'toolbar');
    edBar.setAttribute('aria-label', 'Форматирование описания');
    const edBody = el('div', 'gn-ed__b', 'Загружаю редактор…');
    const edWrap = el('div', 'gn-ed');
    edWrap.append(edBar, edBody);
    const descField = el('div', 'field');
    descField.append(el('span', 'field__label', 'Описание'), edWrap);

    let urgency = old?.u ?? 0;
    const seg = el('div', 'gn-seg');
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', 'Срочность');
    const segBtns = URGENCY.map((t, i) => {
      const b = el('button', `gn-seg__b gn-seg--${i}`, t);
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.addEventListener('click', () => {
        urgency = i;
        paintSeg();
      });
      seg.append(b);
      return b;
    });
    const paintSeg = () => segBtns.forEach((b, i) => {
      b.setAttribute('aria-checked', String(i === urgency));
      b.tabIndex = i === urgency ? 0 : -1;
    });
    seg.addEventListener('keydown', (e) => {
      const to = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!to) return;
      e.preventDefault();
      urgency = (urgency + to + URGENCY.length) % URGENCY.length;
      paintSeg();
      segBtns[urgency].focus();
    });
    paintSeg();
    const urgField = el('div', 'field');
    urgField.append(el('span', 'field__label', 'Срочность'), seg);

    const chosen = new Set(old?.g.filter((t) => st.tags.some((x) => x.id === t)) ?? []);
    const tagBox = el('div', 'gn-chips gn-chips--pick');
    const tagMsg = el('p', 'field__hint');
    const paintTags = () => {
      tagBox.replaceChildren();
      st.tags.forEach((t) => {
        const b = el('button', `gn-chip gn-chip--pick gp-c${t.c}`);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(chosen.has(t.id)));
        b.append(el('i', 'gp-swatch'), sp(t.n));
        b.addEventListener('click', () => {
          if (chosen.has(t.id)) chosen.delete(t.id);
          else if (chosen.size >= NOTE_TAGS_MAX) {
            tagMsg.textContent = `Тегов на одной заметке не больше ${NOTE_TAGS_MAX}.`;
            return;
          } else chosen.add(t.id);
          tagMsg.textContent = '';
          paintTags();
          tagBox.querySelectorAll('button')[st.tags.findIndex((x) => x.id === t.id)]?.focus();
        });
        tagBox.append(b);
      });
      if (!st.tags.length) tagBox.append(el('span', 'gz-m', 'Тегов пока нет: создай их кнопкой «Теги» над списком.'));
    };
    paintTags();
    const tagField = el('div', 'field');
    tagField.append(el('span', 'field__label', 'Теги'), tagBox, tagMsg);

    const favRow = el('label', 'check-row');
    const favBox = el('input', 'check');
    favBox.type = 'checkbox';
    favBox.checked = Boolean(old?.f);
    favRow.append(favBox, el('span', '', 'В избранном'));

    const err = el('p', 'gp-msg');
    err.setAttribute('role', 'alert');
    err.hidden = true;
    const save = el('button', 'btn btn--primary', old ? 'Сохранить' : 'Добавить заметку');
    save.type = 'submit';
    const cancel = textBtn('Отменить', 'btn btn--ghost', () => closeForm());
    const acts = el('div', 'gp-form__act');
    acts.append(save, cancel);
    f.append(field('Название', title), descField, urgField, tagField, favRow, err, acts);

    const current = () => ({
      t: title.value.replace(/\s+/g, ' ').trim(),
      h: form?.ed ? (form.ed.isEmpty() ? '' : compactHtml(form.ed.html())) : (old?.h ?? ''),
      f: favBox.checked ? 1 : 0,
      u: urgency,
      g: st.tags.filter((t) => chosen.has(t.id)).map((t) => t.id),
    });
    const same = (a, b) => a.t === b.t && a.h === b.h && a.f === b.f && a.u === b.u && a.g.join() === b.g.join();
    const base = old ? { t: old.t, h: old.h, f: old.f, u: old.u, g: old.g.filter((t) => chosen.has(t)) } : { t: '', h: '', f: 0, u: 0, g: [] };
    const problem = (p) => {
      err.textContent = p;
      err.hidden = p === '';
    };

    const submit = () => {
      if (!form.ed) {
        problem('Редактор ещё загружается: подожди секунду.');
        return;
      }
      const next = current();
      if (!next.t) {
        problem('Введи название заметки.');
        title.focus();
        return;
      }
      if (next.h.length > HTML_MAX) {
        problem(`Описание слишком длинное: ${next.h.length} знаков из ${HTML_MAX} (считается вместе с разметкой). Сократи текст.`);
        return;
      }
      const now = stampOf();
      const note = { ...next, c: old?.c ?? now, m: now < (old?.c ?? '') ? old.c : now, o: old?.o ?? topOrder(st.notes) };
      if (Array.from(noteJson(note)).length > VALUE_MAX) {
        problem('Заметка слишком длинная: сократи описание.');
        return;
      }
      if (old && same(next, base)) {
        closeForm();
        return;
      }
      put(old?.id ?? newId(), note);
      tool.flush();
      form.ed?.destroy();
      form.root.remove();
      form = null;
      refresh();
      quickIn.focus();
    };
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      submit();
    });
    f.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target === title) {
        e.preventDefault();
        submit();
      } else if (e.key === 'Escape' && !e.defaultPrevented) {
        e.stopPropagation();
        closeForm();
      }
    });

    form = { id: old?.id ?? '', root: f, title, ed: null, dirty: () => !same(current(), base), repaintTags: paintTags };
    slot.replaceChildren(f);
    render();
    title.focus();
    try {
      const chunk = await import('../editor/editor.js');
      if (form?.root !== f) return;
      edBody.replaceChildren();
      edBody.classList.remove('gn-ed__b');
      form.ed = chunk.mountEditor(edBody, { light: true, voice: true, toolbarHost: edBar, html: old?.h ?? '', label: 'Описание заметки', onSubmit: submit });
      edWrap.classList.add('is-live');
    } catch {
      edBody.textContent = 'Редактор не загрузился. Обнови страницу.';
    }
  }

  // ——— теги: создать, переименовать, перекрасить, удалить ———
  function openTags() {
    const { dialog, body, foot } = customDialog('Теги заметок');
    dialog.classList.add('dialog--gp');
    const rows = el('ul', 'gp-set gn-tagrows');
    const addIn = el('input', 'input gn-in');
    addIn.type = 'text';
    addIn.maxLength = TAG_NAME_MAX;
    addIn.autocomplete = 'off';
    addIn.placeholder = 'Название нового тега';
    addIn.setAttribute('aria-label', 'Название нового тега');
    let newColor = 1;
    const addErr = el('p', 'gp-msg');
    addErr.setAttribute('role', 'alert');
    addErr.hidden = true;
    const say = (t) => {
      addErr.textContent = t;
      addErr.hidden = t === '';
    };
    const palette = (value, onPick, label) => {
      const box = el('div', 'gp-colors');
      box.setAttribute('role', 'radiogroup');
      box.setAttribute('aria-label', label);
      const dots = [];
      for (let c = 1; c <= COLORS; c += 1) {
        const b = el('button', `gp-color gp-c${c}`);
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-label', `Цвет ${c}`);
        b.addEventListener('click', () => {
          onPick(c);
          paint(c);
        });
        dots.push(b);
        box.append(b);
      }
      const paint = (cur) => dots.forEach((b, i) => {
        b.setAttribute('aria-checked', String(i + 1 === cur));
        b.classList.toggle('is-on', i + 1 === cur);
        b.textContent = i + 1 === cur ? '✓' : String(i + 1);
      });
      paint(value);
      return box;
    };
    const addBox = el('div', 'gn-tagadd');
    const addBtn = textBtn('Добавить тег', 'gz-btn', () => addTag());
    const addHead = el('div', 'gp-set__h');
    const addTitle = el('h3', 'gp-sub');
    addHead.append(addTitle);
    addBox.append(addIn, palette(newColor, (c) => {
      newColor = c;
    }, 'Цвет нового тега'), addBtn);
    body.append(rows, addHead, addBox, addErr);
    const close = button('Закрыть');
    close.addEventListener('click', () => dialog.close());
    foot.append(close);

    const addTag = () => {
      const n = addIn.value.replace(/\s+/g, ' ').trim();
      if (!n) {
        say('Введи название тега.');
        addIn.focus();
        return;
      }
      if (st.tags.length >= TAGS_MAX) {
        say(`Тегов не больше ${TAGS_MAX}.`);
        return;
      }
      if (tagTaken(st.tags, n)) {
        say('Тег с таким названием уже есть.');
        return;
      }
      say('');
      putTag(newId(), { n, c: newColor, o: nextOrder(st.tags) });
      addIn.value = '';
      tool.flush();
      refresh();
      addIn.focus();
    };
    addIn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addTag();
      }
    });

    const dropTag = async (t) => {
      const used = st.notes.filter((n) => n.g.includes(t.id));
      const ok = await confirmDialog({
        title: 'Удалить тег?',
        text: used.length ? `Тег «${t.n}» будет снят с ${count(used.length, 'заметки', 'заметок', 'заметок')}. Сами заметки останутся.` : `Тег «${t.n}» не стоит ни на одной заметке.`,
        ok: 'Удалить',
        danger: true,
      });
      if (!ok) return;
      used.forEach((n) => put(n.id, { ...n, g: n.g.filter((id) => id !== t.id) }));
      tool.set(`tag.${t.id}`, null);
      tool.flush();
      refresh();
    };

    const draw = () => {
      addTitle.textContent = `Теги: ${st.tags.length} из ${TAGS_MAX}`;
      addBtn.disabled = st.tags.length >= TAGS_MAX;
      rows.replaceChildren(...st.tags.map((t) => {
        const li = el('li', `gp-set__r gn-tagrow gp-c${t.c}`);
        const name = el('input', 'input gn-in gn-tagname');
        name.type = 'text';
        name.maxLength = TAG_NAME_MAX;
        name.value = t.n;
        name.autocomplete = 'off';
        name.setAttribute('aria-label', `Название тега «${t.n}»`);
        const rename = () => {
          const n = name.value.replace(/\s+/g, ' ').trim();
          if (n === t.n) return;
          if (!n || tagTaken(st.tags, n, t.id)) {
            say(!n ? 'Название тега не может быть пустым.' : 'Тег с таким названием уже есть.');
            name.value = t.n;
            return;
          }
          say('');
          putTag(t.id, { ...t, n });
          tool.flush();
          refresh();
        };
        name.addEventListener('change', rename);
        name.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            rename();
          }
        });
        const swatch = el('i', 'gp-swatch');
        const colors = palette(t.c, (c) => {
          putTag(t.id, { ...t, c });
          tool.flush();
          refresh();
        }, `Цвет тега «${t.n}»`);
        li.append(swatch, name, colors, iconBtn('trash', `Удалить тег «${t.n}»`, () => dropTag(t), 'gp-danger'));
        return li;
      }));
      if (!st.tags.length) rows.append(el('li', 'gz-m', 'Тегов нет. Создай первый ниже.'));
    };
    tagsDialog = { draw };
    draw();
    dialog.addEventListener('close', () => {
      tagsDialog = null;
      tagsBtn.focus();
    });
    dialog.showModal();
    addIn.focus();
  }

  // ——— запуск ———
  // Стартовые теги создаются один раз (отметка cfg.seed): удалённые не возвращаются.
  if (!st.seeded) {
    if (!st.tags.length) STARTER.forEach((t) => putTag(t.id, t));
    tool.set('cfg.seed', '1');
    tool.flush();
  }

  refresh();
  tool.onChange((keys) => {
    if (keys && !keys.some((k) => isNotesKey(k) && drawn[k] !== tool.values[k])) return;
    refresh();
  });
  return { refresh };
}
