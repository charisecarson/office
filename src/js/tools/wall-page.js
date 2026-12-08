import Sortable from 'sortablejs/modular/sortable.core.esm.js';
import { api, config } from '../api.js';
import { el, icon, plural } from '../text.js';
import { toast, flash } from '../toast.js';
import { openMenu } from '../action-menu.js';
import { buildCard, buildReadBody, fit } from './wall-view.js';
import { buildRow, buildTable, formRow, groupBody, updateHead } from './wall-table.js';
import { editForm } from './wall-edit.js';
import { openSettings as openSettingsDialog } from './wall-settings.js';
import {
  MANUAL, BY_TITLE, TITLE_KEY, COLS, anySelected, counts, effectiveCols, filterFields, fitCols, groupCards, groupFields, loadPrefs, nextSort, passes, readRange, savePrefs, shownFields, sortCards, splitPinned,
} from './wall-lib.js';

// Страница «Стена»: слева фильтры со счётчиками, над карточками поиск, сортировка, группировка, колонки, «Свернуть все»; карточка свёрнута или развёрнута,
// правка на месте, избранное, порядок вручную. Данные приходят с сервера одним запросом (GET …/wall: настройки, поля, карточки), запись — по одной карточке.
// Вид «Таблица» (wall-table.js): те же данные строками, колонки по полям, сортировка по шапке; выбор вида помнит браузер по странице, на телефоне всегда карточки.
// Всё из данных выводится через textContent и value (см. wall-view.js, wall-table.js и wall-edit.js). Окно «Поля и фильтры» — wall-settings.js; выгрузка и импорт
// Markdown — общие для страниц-инструментов (tool.js), здесь только пункты меню «⋯» и перечитывание страницы после импорта.

export function init(tool) {
  const root = tool.main.querySelector('[data-wl-root]');
  if (!root) return;
  const base = `/projects/${tool.projectId}/tools/${tool.key}/wall`;
  const phone = window.matchMedia('(max-width: 760px)');
  let st = null;
  let prefs = null;
  let query = '';
  let editing = null; // 'new' или id правимой карточки
  let form = null;
  const expanded = new Set();
  let sortable = null;
  let tbl = null; // таблица: узлы собираются один раз на отрисовку страницы (поля не меняются, пока страница открыта)
  let tblSortable = null;
  let rows = new WeakMap(); // карточка → готовая строка таблицы: при поиске и сортировке строки переставляются, а не собираются заново
  let queue = Promise.resolve();

  const ctx = () => ({ fields: st.fields, prefs, query });
  const store = () => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  };
  const remember = () => savePrefs(store(), tool.projectId, tool.key, prefs);
  const asTable = () => prefs.view === 'table' && !phone.matches;
  const visible = () => shownFields(st.fields, prefs);
  const showTitle = () => !prefs.hidden.includes(TITLE_KEY);
  const groupField = () => {
    const id = prefs.group === null ? st.settings.group : prefs.group;
    return groupFields(st.fields).find((f) => f.id === id) ?? null;
  };

  const openSettings = () => {
    if (editing !== null) {
      toast('Сначала сохрани или отмени открытую карточку.', 'error');
      form?.focus();
      return;
    }
    openSettingsDialog({
      st,
      base,
      key: tool.key,
      onClear: async () => {
        await tool.clear();
        try {
          store()?.removeItem(`office.wall.v1.${tool.projectId}.${tool.key}`);
        } catch {
          // игнорируем недоступность хранилища
        }
      },
      onDelete: async () => {
        await tool.deletePage();
        try {
          store()?.removeItem(`office.wall.v1.${tool.projectId}.${tool.key}`);
        } catch {
          // игнорируем недоступность хранилища
        }
        flash('Вкладка удалена.');
        location.assign(`${config.home}project/${tool.projectId}/`);
      },
      onClose: (changed) => {
        if (changed) restart();
      },
    });
  };

  // ——— шапка ———
  const head = el('section', 'wl-head');
  const headText = el('div', 'wl-head__t');
  const title = el('h2', 'wl-title');
  const meta = el('p', 'wl-count');
  headText.append(title, meta);
  const headActs = el('div', 'wl-head__a');
  const addBtn = el('button', 'btn btn--primary wl-add');
  addBtn.type = 'button';
  addBtn.append(icon('plus', 'icon--sm'), document.createTextNode('Добавить карточку'));
  headActs.append(addBtn);
  head.append(headText, headActs);

  // ——— каркас результата ———
  const lay = el('div', 'wl-lay');
  const side = el('aside', 'ps-side wl-side');
  side.id = `wl-side-${tool.key}`;
  side.setAttribute('aria-label', 'Фильтры');
  const res = el('div', 'ps-res wl-res');
  const bar = el('div', 'wl-bar');
  const live = el('p', 'sr');
  live.setAttribute('role', 'status');
  const grid = el('div', 'wl-grid');
  const none = el('div', 'wl-none');
  none.hidden = true;
  res.append(bar, live, grid, none);
  lay.append(side, res);

  // панель: колонки, поиск, сортировка, группировка, «Свернуть все»
  const colsBox = el('div', 'wl-cols');
  colsBox.setAttribute('role', 'radiogroup');
  colsBox.setAttribute('aria-label', 'Колонок в ряду не больше');
  colsBox.append(el('span', 'wl-bar__cap', 'Колонок'));
  const seg = el('span', 'seg-cols');
  const colsInputs = COLS.map((n) => {
    const label = el('label', 'seg-cols__i');
    const input = el('input', 'sr');
    input.type = 'radio';
    input.name = 'wl-cols';
    input.value = String(n);
    label.append(input, el('span', '', String(n)));
    seg.append(label);
    input.addEventListener('change', () => {
      prefs.cols = n;
      remember();
      showCols();
    });
    return input;
  });
  colsBox.append(seg);
  const viewBox = el('div', 'wl-viewbox');
  viewBox.setAttribute('role', 'radiogroup');
  viewBox.setAttribute('aria-label', 'Вид страницы');
  const viewSeg = el('span', 'seg-cols wl-view');
  const viewInputs = [['cards', 'Карточки'], ['table', 'Таблица']].map(([id, name]) => {
    const label = el('label', 'seg-cols__i');
    const input = el('input', 'sr');
    input.type = 'radio';
    input.name = 'wl-view';
    input.value = id;
    label.append(input, el('span', '', name));
    viewSeg.append(label);
    input.addEventListener('change', () => {
      if (editing !== null) {
        viewInputs.forEach((i) => { i.checked = i.value === prefs.view; });
        toast('Сначала сохрани или отмени открытую карточку.', 'error');
        form?.focus();
        return;
      }
      prefs.view = id;
      remember();
      paint();
    });
    return input;
  });
  viewBox.append(viewSeg);
  const search = el('label', 'ps-search wl-search');
  const searchInput = el('input', 'input');
  searchInput.type = 'search';
  searchInput.placeholder = 'Поиск по карточкам';
  searchInput.maxLength = 100;
  searchInput.setAttribute('aria-label', 'Поиск по карточкам');
  search.append(icon('search', 'icon--sm'), searchInput);
  const pickBtn = (cap) => {
    const b = el('button', 'wl-sel');
    b.type = 'button';
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', 'false');
    const value = el('b');
    b.append(el('span', 'wl-sel__cap', cap), value, icon('chev-down', 'icon--sm'));
    return { b, value };
  };
  const sortPick = pickBtn('Сортировка');
  const groupPick = pickBtn('Группировка');
  const sortGroup = el('div', 'wl-sg');
  sortGroup.append(sortPick.b, groupPick.b);
  let mobileSideOpen = false;
  const sideBtn = el('button', 'wl-ib wl-sidebtn');
  sideBtn.type = 'button';
  sideBtn.setAttribute('aria-controls', side.id);
  const sideBtnText = el('span', 'wl-sidebtn__t', 'Фильтры');
  const sideBtnCnt = el('span', 'mflt__cnt');
  sideBtnCnt.hidden = true;
  sideBtn.append(icon('panel-right', 'icon--sm'), sideBtnText, sideBtnCnt);
  sideBtn.addEventListener('click', () => {
    if (phone.matches) {
      mobileSideOpen = !mobileSideOpen;
    } else {
      prefs.side = !prefs.side;
      remember();
    }
    paintSideToggle();
    showCols();
    sideBtn.focus();
  });

  // Временное скрытие полей : выбор помнит только браузер, по странице, для обоих видов;
  // скрытое поле остаётся в форме правки, в сортировке и в фильтрах.
  const fldWrap = el('div', 'wl-flds');
  const fldBtn = el('button', 'sbtn wl-fldbtn');
  fldBtn.type = 'button';
  fldBtn.setAttribute('aria-expanded', 'false');
  fldBtn.setAttribute('aria-controls', `wl-flds-${tool.key}`);
  const fldCount = el('small', 'wl-fldbtn__n');
  fldBtn.append(icon('eye', 'icon--sm'), el('span', '', 'Поля'), fldCount);
  const fldMenu = el('div', 'wl-flds__menu');
  fldMenu.id = `wl-flds-${tool.key}`;
  fldMenu.setAttribute('role', 'group');
  fldMenu.setAttribute('aria-label', 'Какие поля показывать');
  fldMenu.hidden = true;
  fldWrap.append(fldBtn, fldMenu);
  const fldBoxes = new Map();
  const fldToggle = (open) => {
    fldMenu.hidden = !open;
    fldBtn.setAttribute('aria-expanded', String(open));
  };
  const syncFldMenu = () => {
    for (const [id, box] of fldBoxes) box.checked = !prefs.hidden.includes(id);
  };
  const setHidden = (list) => {
    prefs.hidden = list;
    remember();
    syncFldMenu();
    paint();
  };
  const buildFldMenu = () => {
    fldBoxes.clear();
    const items = [];
    const filtered = new Set(filterFields(st.fields).map((f) => f.id));
    const addRow = (id, name, note = '') => {
      const row = el('label', 'wl-flds__i');
      const box = el('input', 'check');
      box.type = 'checkbox';
      box.value = id;
      box.addEventListener('change', () => {
        if (editing !== null) {
          syncFldMenu();
          toast('Сначала сохрани или отмени открытую карточку.', 'error');
          form?.focus();
          return;
        }
        setHidden(box.checked ? prefs.hidden.filter((x) => x !== id) : [...prefs.hidden, id]);
      });
      fldBoxes.set(id, box);
      row.append(box, el('span', 'wl-flds__n', name));
      if (note) row.append(el('small', '', note));
      items.push(row);
    };
    addRow(TITLE_KEY, 'Название');
    for (const f of st.fields) addRow(f.id, f.name, filtered.has(f.id) ? 'фильтр' : '');
    const all = el('button', 'wl-flds__all', 'Показать все');
    all.type = 'button';
    all.addEventListener('click', () => {
      if (editing !== null) {
        toast('Сначала сохрани или отмени открытую карточку.', 'error');
        form?.focus();
        return;
      }
      setHidden([]);
    });
    items.push(all);
    fldMenu.replaceChildren(...items);
    syncFldMenu();
  };
  fldBtn.addEventListener('click', () => fldToggle(fldMenu.hidden));
  document.addEventListener('click', (e) => {
    if (!fldMenu.hidden && !fldWrap.contains(e.target)) fldToggle(false);
  });
  fldMenu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      fldToggle(false);
      fldBtn.focus();
    }
  });
  const foldAll = el('button', 'sbtn wl-foldall');
  foldAll.type = 'button';
  const foldLabel = document.createTextNode('Развернуть все');
  foldAll.append(icon('chev-down', 'icon--sm'), foldLabel);
  bar.append(sideBtn, viewBox, fldWrap, colsBox, sortGroup, foldAll);

  // ——— колонки ———
  const showCols = () => {
    const width = res.clientWidth;
    const eff = effectiveCols(prefs.cols, width, phone.matches);
    const room = fitCols(width, phone.matches);
    grid.style.setProperty('--wl-cols', String(eff));
    colsInputs.forEach((i) => {
      const n = Number(i.value);
      const off = n > room;
      i.disabled = off;
      i.checked = n === eff;
      const label = i.closest('label');
      label.classList.toggle('is-off', off);
      if (off) label.title = `В это окно ${n} колонок не помещаются`;
      else label.removeAttribute('title');
    });
    fitAll();
  };

  const fitAll = () => grid.querySelectorAll('.wl-card:not(.wl-card--edit)').forEach(fit);

  // ——— левая колонка ———
  // Колонка собирается один раз на отрисовку страницы, дальше только обновляются отметки, счётчики и значения: поля ввода не теряют фокус.
  let sideRefs = null;
  const dotEl = (color) => {
    const d = el('span', 'wl-dot');
    d.dataset.c = color;
    return d;
  };
  const checkRow = (label, key, lead, onChange) => {
    const row = el('label', 'wl-ck');
    const box = el('input', 'check');
    box.type = 'checkbox';
    box.dataset.k = key;
    box.addEventListener('change', onChange);
    row.append(box);
    if (lead) row.append(lead);
    row.append(el('span', 'wl-ck__n', label));
    const n = el('small');
    row.append(n);
    return { row, box, n };
  };
  const groupHead = (f, bodyId, onToggle) => {
    const h = el('button', 'gz-m wl-fg__h');
    h.type = 'button';
    h.dataset.k = `fold:${f.id}`;
    h.setAttribute('aria-controls', bodyId);
    h.append(el('span', 'wl-fg__n', f.name));
    const hid = el('span', 'wl-fg__hid', 'скрыто в списке');
    hid.title = 'Поле скрыто в карточках и таблице, но фильтр по нему работает. Показать: «Поля» над списком.';
    hid.hidden = true;
    h.append(hid, icon('chev-down', 'icon--sm wl-fg__chev'));
    h.addEventListener('click', onToggle);
    return { h, hid };
  };
  const pick = (fid, oid) => {
    const list = new Set(prefs.f[fid] ?? []);
    if (list.has(oid)) list.delete(oid);
    else list.add(oid);
    if (list.size) prefs.f[fid] = [...list];
    else delete prefs.f[fid];
    remember();
    paint();
  };

  const buildSide = () => {
    const refs = { fav: null, lists: [], nums: [], checks: [], hids: [], folds: [], reset: null };
    const fav = checkRow('Избранные', 'fav', icon('star', 'icon--sm'), () => {
      prefs.fav = !prefs.fav;
      remember();
      paint();
    });
    fav.row.classList.add('wl-ck--fav');
    refs.fav = fav;
    const parts = [search, el('div', 'ps-fg')];
    parts[1].append(fav.row);
    for (const f of filterFields(st.fields)) {
      const g = el('div', 'ps-fg wl-fg');
      const bodyId = `wl-fg-${tool.key}-${f.id}`;
      const body = el('div', 'wl-fg__b');
      body.id = bodyId;
      const { h, hid } = groupHead(f, bodyId, () => {
        const set = new Set(prefs.folded);
        if (set.has(f.id)) set.delete(f.id);
        else set.add(f.id);
        prefs.folded = [...set];
        remember();
        paintSide();
      });
      refs.hids.push({ id: f.id, hid });
      refs.folds.push({ id: f.id, g, h, body });
      g.append(h, body);
      if (f.type === 'number') {
        const box = el('div', 'wl-rng');
        const err = el('p', 'wl-rng__e');
        err.setAttribute('role', 'alert');
        err.hidden = true;
        const mk = (side, word) => {
          const label = el('label', 'wl-rng__f');
          const input = el('input', 'input');
          input.type = 'text';
          input.inputMode = 'decimal';
          input.autocomplete = 'off';
          input.maxLength = 18;
          input.dataset.k = `${f.id}:${side}`;
          input.setAttribute('aria-label', `${f.name}: ${word}`);
          label.append(el('span', '', word), input);
          return { label, input };
        };
        const lo = mk('min', 'от');
        const hi = mk('max', 'до');
        const apply = () => {
          const r = readRange(lo.input.value, hi.input.value);
          const bad = Boolean(r.error);
          err.hidden = !bad;
          err.textContent = r.error ?? '';
          lo.input.toggleAttribute('aria-invalid', bad);
          hi.input.toggleAttribute('aria-invalid', bad);
          if (bad) return;
          if (r.min === null && r.max === null) delete prefs.num[f.id];
          else prefs.num[f.id] = { min: r.min, max: r.max };
          remember();
          paint();
        };
        for (const x of [lo, hi]) {
          x.input.addEventListener('change', apply);
          x.input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              apply();
            }
          });
        }
        box.append(lo.label, hi.label);
        body.append(box, err);
        refs.nums.push({ f, lo: lo.input, hi: hi.input, err });
      } else if (f.type === 'check') {
        const seg = el('span', 'seg-cols wl-seg');
        seg.setAttribute('role', 'radiogroup');
        seg.setAttribute('aria-label', f.name);
        const inputs = [['', 'Все'], ['yes', 'Да'], ['no', 'Нет']].map(([val, name]) => {
          const label = el('label', 'seg-cols__i');
          const input = el('input', 'sr');
          input.type = 'radio';
          input.name = `wl-chk-${f.id}`;
          input.value = val;
          input.dataset.k = `${f.id}:${val || 'all'}`;
          label.append(input, el('span', '', name));
          seg.append(label);
          input.addEventListener('change', () => {
            if (val) prefs.chk[f.id] = val;
            else delete prefs.chk[f.id];
            remember();
            paint();
          });
          return input;
        });
        body.append(seg);
        refs.checks.push({ f, inputs });
      } else {
        const list = el('div', 'wl-cks');
        const items = f.options.map((o) => {
          const it = checkRow(o.name, `${f.id}:${o.id}`, null, () => pick(f.id, o.id));
          list.append(it.row);
          return { o, ...it };
        });
        body.append(list);
        refs.lists.push({ f, items });
      }
      parts.push(g);
    }
    const reset = el('button', 'wl-reset', 'Сбросить');
    reset.type = 'button';
    reset.addEventListener('click', () => {
      resetFilters();
      query = '';
      searchInput.value = '';
      remember();
      paint();
      refs.fav.box.focus();
    });
    refs.reset = reset;
    parts.push(reset);
    sideRefs = refs;
    side.replaceChildren(...parts);
  };

  const resetFilters = () => {
    prefs.f = {};
    prefs.num = {};
    prefs.chk = {};
    prefs.fav = false;
  };

  const paintSide = () => {
    const r = sideRefs;
    const c = counts(st.cards, ctx());
    r.fav.box.checked = prefs.fav;
    r.fav.n.textContent = String(c.fav);
    for (const { f, items } of r.lists) {
      const on = new Set(prefs.f[f.id] ?? []);
      for (const it of items) {
        it.box.checked = on.has(it.o.id);
        it.n.textContent = String(c.by[f.id][it.o.id]);
      }
    }
    for (const { f, lo, hi, err } of r.nums) {
      const v = prefs.num[f.id];
      if (document.activeElement !== lo) lo.value = v?.min ?? '';
      if (document.activeElement !== hi) hi.value = v?.max ?? '';
      if (v || (!lo.value && !hi.value)) {
        err.hidden = true;
        lo.removeAttribute('aria-invalid');
        hi.removeAttribute('aria-invalid');
      }
    }
    for (const { f, inputs } of r.checks) for (const i of inputs) i.checked = i.value === (prefs.chk[f.id] ?? '');
    for (const { id, hid } of r.hids) hid.hidden = !prefs.hidden.includes(id);
    for (const { id, g, h, body } of r.folds) {
      const folded = prefs.folded.includes(id);
      g.toggleAttribute('data-folded', folded);
      h.setAttribute('aria-expanded', String(!folded));
      body.hidden = folded;
    }
    r.reset.hidden = !anySelected(prefs) && !query;
  };

  // ——— панель над карточками ———
  const sortLabel = () => {
    const s = prefs.sort;
    if (s.id === MANUAL) return 'Вручную';
    const name = s.id === BY_TITLE ? 'Название' : st.fields.find((f) => f.id === s.id)?.name ?? 'Вручную';
    return `${name} ${s.dir === 1 ? '↑' : '↓'}`;
  };
  const activeFilterCount = () => {
    let n = (prefs.fav ? 1 : 0) + (query ? 1 : 0);
    for (const arr of Object.values(prefs.f ?? {})) n += arr?.length ?? 0;
    for (const r of Object.values(prefs.num ?? {})) {
      if (r && (r.min !== undefined || r.max !== undefined)) n += 1;
    }
    for (const v of Object.values(prefs.chk ?? {})) {
      if (v === 'yes' || v === 'no') n += 1;
    }
    return n;
  };
  const paintSideToggle = () => {
    const open = phone.matches ? mobileSideOpen : prefs.side;
    lay.dataset.side = open ? '' : 'off';
    side.hidden = !open;
    sideBtn.hidden = false;
    sideBtn.setAttribute('aria-expanded', String(open));
    const n = activeFilterCount();
    sideBtnCnt.textContent = String(n);
    sideBtnCnt.hidden = n === 0;
    sideBtn.toggleAttribute('data-active', n > 0);
    const label = open ? 'Свернуть фильтры' : 'Развернуть фильтры';
    sideBtn.setAttribute('aria-label', n > 0 && phone.matches ? `Фильтры: ${n}` : label);
    sideBtn.title = label;
  };
  const paintBar = () => {
    paintSideToggle();
    const nh = prefs.hidden.length;
    fldCount.textContent = nh ? `скрыто ${nh}` : '';
    fldBtn.classList.toggle('is-on', nh > 0);
    sortPick.value.textContent = sortLabel();
    groupPick.value.textContent = groupField()?.name ?? 'Нет';
    groupPick.b.hidden = groupFields(st.fields).length === 0;
    const table = asTable();
    viewBox.hidden = phone.matches;
    viewInputs.forEach((i) => { i.checked = i.value === prefs.view; });
    colsBox.hidden = table;
    foldAll.hidden = table;
    const shown = [...grid.querySelectorAll('.wl-card:not(.wl-card--edit)')];
    const allOpen = shown.length > 0 && shown.every((a) => a.hasAttribute('data-expanded'));
    foldAll.disabled = shown.length === 0;
    foldAll.dataset.open = allOpen ? '1' : '';
    foldLabel.textContent = allOpen ? 'Свернуть все' : 'Развернуть все';
    foldAll.replaceChildren(icon(allOpen ? 'chev-up' : 'chev-down', 'icon--sm'), foldLabel);
  };

  const setSort = (id) => {
    const same = prefs.sort.id === id && id !== MANUAL;
    prefs.sort = { id, dir: same ? -prefs.sort.dir : 1 };
    remember();
    paint();
  };
  sortPick.b.addEventListener('click', () => {
    const cur = prefs.sort;
    const item = (id, label) => ({ label, current: cur.id === id, side: cur.id === id && id !== MANUAL ? (cur.dir === 1 ? '↑' : '↓') : undefined, run: () => setSort(id) });
    openMenu(sortPick.b, [item(MANUAL, 'Вручную'), item(BY_TITLE, 'Название'), ...st.fields.map((f) => item(f.id, f.name))], { label: 'Сортировка', align: 'start' });
  });
  groupPick.b.addEventListener('click', () => {
    const cur = groupField()?.id ?? '';
    const item = (id, label) => ({ label, current: cur === id, run: () => {
      prefs.group = id;
      remember();
      paint();
    } });
    openMenu(groupPick.b, [item('', 'Нет'), ...groupFields(st.fields).map((f) => item(f.id, f.name))], { label: 'Группировка', align: 'start' });
  });
  foldAll.addEventListener('click', () => {
    if (foldAll.dataset.open) expanded.clear();
    else for (const a of grid.querySelectorAll('.wl-card:not(.wl-card--edit)')) expanded.add(a.dataset.id);
    paint();
  });
  let timer = 0;
  searchInput.addEventListener('input', () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      query = searchInput.value.replace(/\s+/g, ' ').trim().toLowerCase();
      paint();
    }, 120);
  });
  document.querySelector('[data-wl-settings]')?.addEventListener('click', () => openSettings());

  // ——— карточки ———
  const canReorder = () => prefs.sort.id === MANUAL && !groupField() && editing === null;

  const cardEl = (card) => buildCard(card, visible(), { expanded: expanded.has(card.id), fav: Boolean(card.fav), pin: Boolean(card.pin), showTitle: showTitle() });

  const closeForm = () => {
    form?.destroy();
    form = null;
    editing = null;
  };

  const makeForm = (card) => editForm({
    card,
    fields: st.fields,
    limits: st.limits,
    cancel: () => {
      const id = card?.id;
      closeForm();
      paint();
      if (id) grid.querySelector(`[data-id="${id}"] [data-act="edit"]`)?.focus();
      else addBtn.focus();
    },
    save: async ({ title: name, values, fav, pin }) => {
      const sent = card ? values : Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null && v !== false));
      const r = card
        ? await api(`${base}/cards/${card.id}`, { method: 'PATCH', body: { title: name, values: sent, fav, pin } })
        : await api(`${base}/cards`, { method: 'POST', body: { title: name, values: sent, fav, pin } });
      const saved = r.card;
      st.cards = card ? st.cards.map((x) => (x.id === saved.id ? saved : x)) : [...st.cards, saved];
      closeForm();
      paint();
      const mine = grid.querySelector(`[data-id="${saved.id}"]`);
      mine?.querySelector('[data-act="edit"]')?.focus();
      mine?.scrollIntoView({ block: 'nearest' });
    },
    remove: card ? async () => {
      await api(`${base}/cards/${card.id}`, { method: 'DELETE' });
      st.cards = st.cards.filter((x) => x.id !== card.id);
      expanded.delete(card.id);
      closeForm();
      paint();
      addBtn.focus();
    } : null,
  });

  // Перетаскивать можно только внутри своего блока (закреплённые или нет); форма правки — не строка.
  const samePin = (a, b) => Boolean(b?.dataset?.id) && (a.dataset.pin ?? '') === (b.dataset.pin ?? '');

  const dropTable = () => {
    tblSortable?.destroy();
    tblSortable = null;
    tbl = null;
    rows = new WeakMap();
  };

  const ensureTable = () => {
    const key = prefs.hidden.join('|');
    if (tbl && tbl.key !== key) dropTable();
    if (tbl) return tbl;
    tbl = buildTable(visible(), showTitle());
    tbl.key = key;
    rows = new WeakMap();
    tblSortable = Sortable.create(tbl.main, {
      draggable: 'tr[data-id]',
      handle: '.wl-grip',
      animation: 180,
      ghostClass: 'is-ghost',
      dragClass: 'is-drag',
      delay: 200,
      delayOnTouchOnly: true,
      touchStartThreshold: 8,
      disabled: true,
      onMove: (e) => samePin(e.dragged, e.related),
      onEnd: (e) => {
        if (e.oldIndex === e.newIndex) return;
        saveOrder(() => paint(), e.item.dataset.pin ?? '');
      },
    });
    return tbl;
  };

  // Строки: готовая строка карточки берётся из кэша; карточка в нескольких группах (теги) получает копию строки.
  const paintTable = (parts, gf, count) => {
    const t = ensureTable();
    updateHead(t.head, prefs.sort);
    const used = new Set();
    const rowFor = (c) => {
      let r = rows.get(c);
      if (!r) {
        r = buildRow(c, visible(), showTitle());
        rows.set(c, r);
      }
      if (used.has(r)) return r.cloneNode(true);
      used.add(r);
      return r;
    };
    let formPlaced = false;
    const put = (c, into) => {
      if (editing === c.id) {
        if (!formPlaced) {
          form = makeForm(c);
          into.append(formRow(form.root, t.span));
          formPlaced = true;
        }
        return;
      }
      into.append(rowFor(c));
    };
    const bodies = [];
    if (gf) {
      for (const g of parts) {
        const body = groupBody(g, t.span, gf.type === 'select' ? dotEl : null);
        for (const c of g.cards) put(c, body);
        bodies.push(body);
      }
      if (editing === 'new') {
        form = makeForm(null);
        const body = el('tbody');
        body.append(formRow(form.root, t.span));
        bodies.unshift(body);
        formPlaced = true;
      }
    } else {
      t.main.replaceChildren();
      if (editing === 'new') {
        form = makeForm(null);
        t.main.append(formRow(form.root, t.span));
        formPlaced = true;
      }
      for (const c of parts[0].cards) put(c, t.main);
      bodies.push(t.main);
    }
    for (const b of [...t.table.tBodies]) b.remove();
    t.table.append(...bodies);
    if (grid.firstElementChild !== t.wrap || grid.childElementCount !== 1) grid.replaceChildren(t.wrap);
    t.wrap.hidden = count === 0 && editing !== 'new';
    grid.dataset.order = canReorder() ? '1' : '';
    tblSortable.option('disabled', !canReorder());
  };

  const paintGrid = () => {
    const shown = st.cards.filter((c) => passes(c, ctx()));
    const sorted = sortCards(shown, st.fields, prefs.sort);
    const editCard = editing && editing !== 'new' ? st.cards.find((c) => c.id === editing) : null;
    if (editCard && !sorted.includes(editCard)) sorted.unshift(editCard);
    const gf = groupField();
    // Закреплённые всегда сверху всего списка; при группировке они собраны в свой блок над группами и из групп убраны.
    const { pinned, rest } = splitPinned(sorted);
    const parts = gf
      ? [...(pinned.length ? [{ id: '__pin', name: 'Закреплённые', color: '', pin: true, cards: pinned }] : []), ...groupCards(rest, gf)]
      : [{ id: '', name: '', color: '', cards: [...pinned, ...rest] }];
    const table = asTable();
    grid.dataset.view = table ? 'table' : 'cards';
    if (table) {
      paintTable(parts, gf, sorted.length);
    } else {
      const nodes = [];
      let formPlaced = false;
      if (editing === 'new') {
        form = makeForm(null);
        nodes.push(form.root);
        formPlaced = true;
      }
      for (const g of parts) {
        if (gf) {
          const h = el('h3', g.pin ? 'wl-grp wl-grp--pin' : 'wl-grp');
          if (g.pin) h.append(icon('pin', 'icon--sm'));
          if (g.color && gf.type === 'select') h.append(dotEl(g.color));
          h.append(el('span', '', g.name), el('small', 'wl-grp__n', String(g.cards.length)));
          nodes.push(h);
        }
        for (const c of g.cards) {
          if (editing === c.id) {
            if (!formPlaced) {
              form = makeForm(c);
              nodes.push(form.root);
              formPlaced = true;
            }
            continue;
          }
          nodes.push(cardEl(c));
        }
      }
      grid.replaceChildren(...nodes);
      grid.dataset.order = canReorder() ? '1' : '';
      sortable?.option('disabled', !canReorder());
      fitAll();
    }
    const hasCards = st.cards.length > 0;
    const noMatch = hasCards && sorted.length === 0;
    none.hidden = editing === 'new' || (hasCards && !noMatch);
    none.replaceChildren();
    if (!hasCards) {
      none.append(el('p', '', 'Карточек пока нет. Нажми «Добавить карточку».'));
    } else if (noMatch) {
      none.append(el('p', '', 'Нет подходящих карточек'));
      const reset = el('button', 'sbtn', 'Сбросить');
      reset.type = 'button';
      reset.addEventListener('click', () => {
        resetFilters();
        query = '';
        searchInput.value = '';
        remember();
        paint();
      });
      none.append(reset);
    }
    const total = st.cards.length;
    meta.textContent = `${shown.length} из ${total} ${plural(total, 'карточки', 'карточек', 'карточек')}`;
    live.textContent = meta.textContent;
  };

  function paint() {
    paintSide();
    paintGrid();
    paintBar();
  }

  const replaceCard = (id) => {
    const card = st.cards.find((c) => c.id === id);
    if (!card) return null;
    let first = null;
    grid.querySelectorAll(`.wl-card[data-id="${id}"]:not(.wl-card--edit)`).forEach((old) => {
      const next = cardEl(card);
      old.replaceWith(next);
      fit(next);
      first ??= next;
    });
    return first;
  };

  const openRead = (id) => {
    const card = st.cards.find((c) => c.id === id);
    if (!card) return;
    const dialog = el('dialog', 'dialog wl-read');
    dialog.setAttribute('aria-label', card.title);
    const wrap = el('div', 'wl-read__wrap');
    const headRow = el('div', 'wl-read__head');
    headRow.append(el('h2', 'wl-read__title', card.title));
    const closeIcon = el('button', 'wl-ib wl-read__x');
    closeIcon.type = 'button';
    closeIcon.setAttribute('aria-label', 'Закрыть');
    closeIcon.title = 'Закрыть';
    closeIcon.append(icon('x', 'icon--sm'));
    closeIcon.addEventListener('click', () => dialog.close());
    headRow.append(closeIcon);

    const body = el('div', 'wl-read__body');
    body.append(buildReadBody(card, st.fields));

    const foot = el('div', 'wl-read__foot');
    let toEdit = false;
    const editBtn = el('button', 'btn btn--soft', 'Править');
    editBtn.type = 'button';
    editBtn.addEventListener('click', () => {
      toEdit = true;
      dialog.close();
      startEdit(id);
    });
    const closeBtn = el('button', 'btn btn--ghost', 'Закрыть');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', () => dialog.close());
    foot.append(editBtn, closeBtn);

    wrap.append(headRow, body, foot);
    dialog.append(wrap);
    document.body.append(dialog);
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (!toEdit) grid.querySelector(`[data-id="${id}"] [data-act="read"]`)?.focus();
    });
    dialog.showModal();
  };

  const startEdit = (id) => {
    if (editing !== null) {
      toast('Сначала сохрани или отмени открытую карточку.', 'error');
      form?.focus();
      return;
    }
    editing = id;
    paint();
    form?.focus();
    form?.root.scrollIntoView({ block: 'nearest' });
  };

  const toggleFav = async (id) => {
    const card = st.cards.find((c) => c.id === id);
    if (!card) return;
    try {
      const r = await api(`${base}/cards/${id}`, { method: 'PATCH', body: { fav: !card.fav } });
      st.cards = st.cards.map((x) => (x.id === id ? r.card : x));
      paint();
      grid.querySelector(`[data-id="${id}"] [data-act="fav"]`)?.focus();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const togglePin = async (id) => {
    const card = st.cards.find((c) => c.id === id);
    if (!card) return;
    try {
      const r = await api(`${base}/cards/${id}`, { method: 'PATCH', body: { pin: !card.pin } });
      st.cards = st.cards.map((x) => (x.id === id ? r.card : x));
      paint();
      const mine = grid.querySelector(`[data-id="${id}"]`);
      mine?.querySelector('[data-act="pin"]')?.focus();
      mine?.scrollIntoView({ block: 'nearest' });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  grid.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    const art = b?.closest('.wl-card');
    if (!b || !art || art.classList.contains('wl-card--edit')) return;
    const id = art.dataset.id;
    if (b.dataset.act === 'fav') toggleFav(id);
    else if (b.dataset.act === 'pin') togglePin(id);
    else if (b.dataset.act === 'edit') startEdit(id);
    else if (b.dataset.act === 'read') openRead(id);
    else if (b.dataset.act === 'open') {
      expanded.add(id);
      replaceCard(id)?.querySelector('.wl-fold')?.focus();
      paintBar();
    } else if (b.dataset.act === 'fold') {
      expanded.delete(id);
      const next = replaceCard(id);
      next?.scrollIntoView({ block: 'nearest' });
      next?.querySelector('[data-act="open"]')?.focus();
      paintBar();
    }
  });
  addBtn.addEventListener('click', () => startEdit('new'));

  // Таблица: щелчок по шапке сортирует (по возрастанию, по убыванию, снять), по строке открывает форму правки; ссылки, звезда и закреп работают сами.
  const headerSort = (id) => {
    if (editing !== null) {
      toast('Сначала сохрани или отмени открытую карточку.', 'error');
      form?.focus();
      return;
    }
    prefs.sort = nextSort(prefs.sort, id);
    remember();
    paint();
    tbl?.head.querySelector(`button[data-sort="${id}"]`)?.focus();
  };
  grid.addEventListener('click', (e) => {
    if (!asTable()) return;
    const sortBtn = e.target.closest('button[data-sort]');
    if (sortBtn) {
      headerSort(sortBtn.dataset.sort);
      return;
    }
    const row = e.target.closest('tr[data-id]');
    if (!row || e.target.closest('a')) return;
    const b = e.target.closest('[data-act]');
    const id = row.dataset.id;
    if (b?.dataset.act === 'fav') toggleFav(id);
    else if (b?.dataset.act === 'pin') togglePin(id);
    else if (b?.dataset.act === 'grip') return;
    else if (!window.getSelection()?.toString()) startEdit(id);
  });

  // ——— порядок вручную: ручка и перетаскивание, Alt + стрелки ———
  // Уходит порядок только того блока, где двигали (закреплённые или нет): остальные карточки остаются на своих местах в ручном порядке,
  // поэтому после снятия закрепа карточка возвращается туда, где стояла.
  const saveOrder = (revert, pinned) => {
    const nodes = asTable() ? tbl.main.querySelectorAll(':scope > tr[data-id]') : grid.querySelectorAll(':scope > .wl-card:not(.wl-card--edit)');
    const ids = [...nodes].filter((a) => (a.dataset.pin ?? '') === pinned).map((a) => a.dataset.id);
    queue = queue.then(async () => {
      try {
        const r = await api(`${base}/order/cards`, { method: 'PUT', body: { ids } });
        // Карточки остаются теми же объектами, если не изменились: их строки таблицы не собираются заново.
        const mine = new Map(st.cards.map((c) => [c.id, c]));
        st.cards = r.cards.map((c) => {
          const old = mine.get(c.id);
          if (!old || old.modified !== c.modified || old.fav !== c.fav || old.pin !== c.pin || old.title !== c.title) return c;
          old.order = c.order;
          return old;
        });
      } catch (err) {
        revert();
        toast(err.message, 'error');
      }
    });
  };
  sortable = Sortable.create(grid, {
    draggable: '.wl-card:not(.wl-card--edit)',
    handle: '.wl-grip',
    animation: 180,
    ghostClass: 'is-ghost',
    dragClass: 'is-drag',
    fallbackOnBody: true,
    delay: 200,
    delayOnTouchOnly: true,
    touchStartThreshold: 8,
    disabled: true,
    onMove: (e) => (e.dragged.dataset.pin ?? '') === (e.related.dataset?.pin ?? ''),
    onEnd: (e) => {
      if (e.oldIndex === e.newIndex) return;
      saveOrder(() => paint(), e.item.dataset.pin ?? '');
    },
  });
  grid.addEventListener('keydown', (e) => {
    if (!e.key.startsWith('Arrow') || !canReorder()) return;
    const art = e.target.closest?.('tr[data-id], .wl-card');
    if (!art || (!e.altKey && !e.target.closest('.wl-grip'))) return;
    e.preventDefault();
    const up = e.key === 'ArrowUp' || e.key === 'ArrowLeft';
    const sibling = up ? art.previousElementSibling : art.nextElementSibling;
    const row = art.tagName === 'TR';
    if (!sibling || (row ? !sibling.matches('tr[data-id]') : !sibling.classList.contains('wl-card') || sibling.classList.contains('wl-card--edit')) || (sibling.dataset.pin ?? '') !== (art.dataset.pin ?? '')) return;
    const target = e.target;
    if (up) sibling.before(art); else sibling.after(art);
    target.focus();
    saveOrder(() => paint(), art.dataset.pin ?? '');
  });

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(showCols, 150);
  });
  phone.addEventListener('change', () => {
    showCols();
    if (prefs) paint();
  });
  document.fonts?.ready.then(fitAll).catch(() => {});

  // ——— первая отрисовка ———
  const render = () => {
    root.replaceChildren();
    delete root.dataset.ready;
    dropTable();
    title.textContent = st.settings.title;
    if (!st.fields.length) {
      addBtn.hidden = true;
      meta.textContent = `Карточек: ${st.cards.length}. Полей: ${st.fields.length}.`;
      root.append(head);
      const emptyBox = el('section', 'wl-empty');
      emptyBox.append(el('p', 'wl-empty__t', 'На странице пока нет полей'));
      emptyBox.append(el('p', 'wl-note', 'Поля решают, что записано на карточке. Открой «Поля и фильтры» и добавь первое.'));
      const open = el('button', 'gz-btn', 'Открыть «Поля и фильтры»');
      open.type = 'button';
      open.addEventListener('click', openSettings);
      emptyBox.append(open);
      root.append(emptyBox);
      root.dataset.ready = '1';
      return;
    }
    addBtn.hidden = false;
    prefs = loadPrefs(store(), tool.projectId, tool.key, st.fields);
    root.append(head, lay);
    buildSide();
    buildFldMenu();
    paint();
    showCols();
    root.dataset.ready = '1';
  };

  // Страница заново по свежим данным сервера: после окна «Поля и фильтры» и после импорта (изменились поля, настройки, карточки).
  const restart = () => {
    closeForm();
    expanded.clear();
    render();
  };
  tool.importFields = () => st.fields;
  tool.beforeImport = () => {
    if (editing === null) return true;
    toast('Сначала сохрани или отмени открытую карточку.', 'error');
    form?.focus();
    return false;
  };
  tool.afterImport = async () => {
    Object.assign(st, await api(base));
    restart();
  };

  api(base)
    .then((r) => {
      st = r;
      render();
    })
    .catch((err) => {
      root.replaceChildren(el('p', 'wl-empty wl-note', 'Не удалось загрузить страницу. Обнови её.'));
      root.dataset.ready = 'error';
      toast(err.message, 'error');
    });
}
