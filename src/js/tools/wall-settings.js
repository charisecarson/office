import { api } from '../api.js';
import { el, icon, count } from '../text.js';
import { toast } from '../toast.js';
import { button, confirmDialog, customDialog } from '../dialog.js';
import { iconPicker, paintTabIcon } from './tool-icon.js';
import { enhanceSelect } from './goal-path-select.js';
import { TYPES, typeOf, canGroup, checkName, countFilters, filledCount, freeName, isFilterable, isPick, moveItem, nextColor, optionUsed } from './wall-lib.js';

// Окно «Поля и фильтры» (вариант A из рисунков): сверху настройки страницы, ниже слева список полей, справа правка выбранного поля.
// Каждое изменение сразу уходит на сервер и перечитывает страницу; пределы (16 полей, 5 фильтров, 12 значений) делают кнопки недоступными
// с подсказкой, а смена типа и удаление, при которых у карточек пропадут значения, спрашивают подтверждение с числом затронутых карточек.
// Все названия приходят от пользователя и выводятся только через textContent и value.

const noun = (n) => count(n, 'карточки', 'карточек', 'карточек');
const sw = (on, label, onClick, off = false, key = '') => {
  const b = el('button', 'wl-sw');
  b.type = 'button';
  if (key) b.dataset.k = key;
  b.setAttribute('role', 'switch');
  b.setAttribute('aria-checked', String(on));
  if (off) b.disabled = true;
  b.append(el('i'), document.createTextNode(label));
  b.addEventListener('click', onClick);
  return b;
};
const ibtn = (name, label, onClick, disabled = false, key = '') => {
  const b = el('button', 'wl-ib');
  b.type = 'button';
  if (key) b.dataset.k = key;
  b.setAttribute('aria-label', label);
  b.title = label;
  b.disabled = disabled;
  b.append(icon(name, 'icon--sm'));
  b.addEventListener('click', onClick);
  return b;
};
const dotEl = (color) => {
  const d = el('span', 'wl-dot');
  d.dataset.c = color;
  return d;
};
const section = (title, ...extra) => {
  const sec = el('section', 'wl-set__sec');
  const h = el('div', 'wl-set__h');
  h.append(el('h3', '', title), ...extra);
  sec.append(h);
  return sec;
};
const counter = (n, max) => {
  const c = el('span', 'wl-set__cnt', `${n} из ${max}`);
  if (n >= max) c.dataset.full = '1';
  return c;
};
const field = (label, node, hint = '') => {
  const wrap = el('div', 'wl-set__f');
  wrap.append(el('span', 'field__label', label), node);
  if (hint) wrap.append(el('span', 'field__hint', hint));
  return wrap;
};
const input = (value, max, key, label) => {
  const i = el('input', 'input');
  i.type = 'text';
  i.value = value;
  i.maxLength = max;
  i.autocomplete = 'off';
  i.dataset.k = key;
  i.setAttribute('aria-label', label);
  return i;
};

const paintTabLabel = (key, name, fallback) => {
  const a = document.querySelector(`[data-tool-tab="${key}"]`);
  const label = String(name ?? '').replace(/\s+/g, ' ').trim() || fallback;
  if (a?.lastChild?.nodeType === 3) a.lastChild.textContent = label;
};

// st — состояние страницы (меняется на месте), base — адрес API страницы, key — ключ страницы, onClose — страница перерисуется по нему.
export function openSettings({ st, base, key, onClose, onClear, onDelete }) {
  const { dialog, form, body, foot } = customDialog('Поля и фильтры', { wide: true });
  dialog.classList.add('wl-set');
  const { limits } = st;
  const colorName = (c) => st.color_names?.[c] ?? c;
  let sel = st.fields[0]?.id ?? '';
  let adding = st.fields.length === 0;
  let addType = '';
  let addName = '';
  let palette = '';
  let queue = Promise.resolve();
  let dirty = false;

  const current = () => st.fields.find((f) => f.id === sel) ?? null;
  const url = (path) => `${base}${path}`;

  const refresh = async () => {
    const fresh = await api(base);
    Object.assign(st, fresh);
    if (!current()) sel = st.fields[0]?.id ?? '';
    if (!st.fields.length) adding = true;
    dirty = true;
  };

  // Одна запись за раз: следующая ждёт предыдущую; ошибка показывается и состояние перечитывается с сервера.
  const run = (job) => {
    queue = queue.then(async () => {
      try {
        await job();
      } catch (err) {
        toast(err.message, 'error');
      }
      try {
        await refresh();
      } catch {
        // состояние не перечиталось: окно остаётся как было
      }
      draw();
    });
    return queue;
  };

  // Запрос, у которого сервер может потребовать подтверждение (у карточек пропадут значения): спрашивает и повторяет с confirm.
  const confirmed = async (send, ask) => {
    try {
      return await send(false);
    } catch (err) {
      if (err.status === 409 && err.data?.need_confirm) {
        const ok = await confirmDialog({ ...ask(err.data.affected), danger: true });
        return ok ? send(true) : null;
      }
      throw err;
    }
  };

  const patchField = (fid, patch, ask = null) => run(async () => {
    await confirmed((confirm) => api(url(`/fields/${fid}`), { method: 'PATCH', body: confirm ? { ...patch, confirm: true } : patch }), ask ?? (() => ({ title: 'Подтверди', text: 'У карточек пропадут значения. Вернуть их нельзя.', ok: 'Продолжить' })));
  });

  const patchSettings = (patch) => run(async () => {
    const r = await api(url('/settings'), { method: 'PATCH', body: patch });
    st.settings = r;
    if ('icon' in patch) paintTabIcon(key, r.icon);
    if ('tab' in patch) paintTabLabel(key, r.tab, r.tab_default);
  });

  // ——— настройки страницы ———
  const pageSection = () => {
    const sec = section('Страница');
    const grid = el('div', 'wl-set__pg');
    const title = input(st.settings.title, limits.title, 'title', 'Название страницы');
    title.addEventListener('change', () => {
      const t = title.value.replace(/\s+/g, ' ').trim();
      if (t === st.settings.title) return;
      patchSettings({ title: t || null });
    });
    const tab = input(st.settings.tab, limits.tab, 'tab', 'Название вкладки');
    tab.placeholder = st.settings.tab_default;
    tab.addEventListener('change', () => {
      const t = tab.value.replace(/\s+/g, ' ').trim();
      if (t === st.settings.tab) return;
      patchSettings({ tab: t || null });
    });
    const group = el('select', 'input');
    group.setAttribute('aria-label', 'Группировка по умолчанию');
    group.append(new Option('Без группировки', ''));
    st.fields.filter(canGroup).forEach((f) => group.append(new Option(f.name, f.id)));
    group.value = st.settings.group ?? '';
    group.addEventListener('change', () => patchSettings({ group: group.value || null }));
    const groupCtl = enhanceSelect(group);
    groupCtl.querySelector('.gs__b').dataset.k = 'group';
    const icons = el('div', 'wl-set__f wl-set__f--w');
    icons.append(el('span', 'field__label', 'Значок вкладки'), iconPicker(st.settings.icon, (name) => patchSettings({ icon: name })));
    grid.append(
      field('Название страницы', title),
      field(`Название вкладки (до ${limits.tab} знаков)`, tab, 'Пусто — вкладка называется как страница.'),
      field('Группировка по умолчанию', groupCtl, 'Её можно поменять и на самой странице.'),
      icons,
    );
    sec.append(grid);
    return sec;
  };

  // ——— список полей ———
  const move = (f, delta) => {
    const i = st.fields.findIndex((x) => x.id === f.id);
    const ids = moveItem(st.fields, i, delta).map((x) => x.id);
    run(async () => {
      await api(url('/order/fields'), { method: 'PUT', body: { ids } });
    });
  };

  const rowEl = (f) => {
    const on = !adding && f.id === sel;
    const row = el('div', 'wl-setrow');
    row.setAttribute('aria-current', String(on));
    const main = el('button', 'wl-setrow__b');
    main.type = 'button';
    main.dataset.k = `row:${f.id}`;
    main.append(icon(typeOf(f.type).icon, 'icon--sm'), el('span', 'wl-setrow__n', f.name));
    main.addEventListener('click', () => {
      sel = f.id;
      adding = false;
      palette = '';
      draw();
    });
    row.append(main);
    const right = el('span', 'wl-setrow__r');
    if (on) {
      const i = st.fields.indexOf(f);
      right.append(ibtn('chev-up', 'Выше', () => move(f, -1), i === 0, 'mv:up'), ibtn('chev-down', 'Ниже', () => move(f, 1), i === st.fields.length - 1, 'mv:down'));
    } else {
      if (f.filter) right.append(el('span', 'wl-set__tag', 'Фильтр'));
      if (f.card) right.append(el('span', 'wl-set__tag', 'На карточке'));
    }
    row.append(right);
    return row;
  };

  const listSection = () => {
    const sec = section('Поля', counter(st.fields.length, limits.fields), el('span', 'wl-set__sp'), el('span', 'wl-set__cap', 'Фильтры'), counter(countFilters(st.fields), limits.filters));
    const list = el('div', 'wl-set__list');
    const lock = el('div', 'wl-setrow wl-setrow--lock');
    lock.append(icon('pin', 'icon--sm'), el('span', 'wl-setrow__n', 'Название'), el('span', 'wl-set__tag', 'всегда первое'));
    list.append(lock, ...st.fields.map(rowEl));
    sec.append(list);
    const add = el('div', 'wl-set__add');
    const full = st.fields.length >= limits.fields;
    const addBtn = button('Добавить поле', 'soft');
    addBtn.classList.add('btn--sm');
    addBtn.dataset.k = 'add';
    addBtn.prepend(icon('plus', 'icon--sm'));
    addBtn.disabled = full;
    if (full) addBtn.title = `Полей уже ${limits.fields} из ${limits.fields}: удали ненужное.`;
    addBtn.addEventListener('click', () => {
      adding = true;
      addType = '';
      addName = '';
      draw();
    });
    add.append(addBtn);
    if (full) add.append(el('span', 'wl-set__warn', `Поля закончились: ${limits.fields} из ${limits.fields}. Удали ненужное.`));
    sec.append(add);
    return sec;
  };

  // ——— новое поле ———
  const typeTiles = (chosen, onPick, small) => {
    const box = el('div', small ? 'wl-types wl-types--sm' : 'wl-types');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Тип поля');
    for (const t of TYPES) {
      const b = el('button', 'wl-ty');
      b.type = 'button';
      b.dataset.k = `type:${t.id}`;
      b.setAttribute('aria-pressed', String(chosen === t.id));
      b.append(icon(t.icon, 'icon--sm'), el('b', '', t.name));
      if (!small) b.append(el('span', '', t.note));
      b.addEventListener('click', () => onPick(t.id));
      box.append(b);
    }
    return box;
  };

  const newPane = () => {
    const pane = el('div', 'wl-set__pane');
    pane.append(el('h3', 'wl-set__ph', 'Новое поле'), el('p', 'wl-note', 'Выбери тип, потом назови поле. Название «Название» у карточки уже есть.'));
    pane.append(typeTiles(addType, (id) => {
      addType = id;
      draw();
      dialog.querySelector('[data-k="new-name"]')?.focus();
    }, false));
    const name = input(addName, limits.name, 'new-name', 'Название поля');
    name.placeholder = 'Например, «Контакт»';
    name.addEventListener('input', () => {
      addName = name.value;
      ok.disabled = !addType || !name.value.trim();
    });
    const ok = button('Добавить поле', 'ink');
    ok.disabled = !addType || !addName.trim();
    const create = () => {
      const bad = checkName(st.fields, name.value, '', limits.name, 'Поле');
      if (bad) {
        toast(bad, 'error');
        name.focus();
        return;
      }
      const type = addType;
      const nm = name.value.replace(/\s+/g, ' ').trim();
      run(async () => {
        const r = await api(url('/fields'), { method: 'POST', body: { name: nm, type } });
        sel = r.field.id;
        adding = false;
        addType = '';
        addName = '';
      });
    };
    ok.addEventListener('click', create);
    name.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!ok.disabled) create();
      }
    });
    const row = el('div', 'wl-set__newrow');
    row.append(field('Название поля', name), ok);
    if (st.fields.length) {
      const cancel = button('Отмена', 'ghost');
      cancel.addEventListener('click', () => {
        adding = false;
        draw();
      });
      row.append(cancel);
    }
    pane.append(row);
    return pane;
  };

  // ——— значения списка ———
  const optionsList = (f) => f.options.map((o) => ({ id: o.id, name: o.name, color: o.color }));
  const saveOptions = (f, list, ask = null) => patchField(f.id, { options: list }, ask);

  const valuesSection = (f) => {
    const sec = section('Значения', counter(f.options.length, limits.options), el('span', 'wl-set__hint', f.type === 'tags' ? 'теги без цвета' : 'цвет — из палитры темы'));
    const box = el('div', 'wl-vals');
    f.options.forEach((o, i) => {
      const row = el('div', 'wl-val');
      const sw1 = el('button', 'wl-val__c');
      sw1.type = 'button';
      sw1.dataset.k = `color:${o.id}`;
      sw1.setAttribute('aria-label', `Цвет значения «${o.name}»: ${colorName(o.color)}`);
      sw1.setAttribute('aria-expanded', String(palette === o.id));
      sw1.append(dotEl(o.color), icon('chev-down', 'icon--sm'));
      sw1.addEventListener('click', () => {
        palette = palette === o.id ? '' : o.id;
        draw();
      });
      const name = input(o.name, limits.name, `opt:${o.id}`, `Значение ${i + 1}`);
      name.addEventListener('change', () => {
        const others = f.options.filter((x) => x.id !== o.id);
        const bad = checkName(others, name.value, '', limits.name, 'Значение');
        if (bad) {
          toast(bad, 'error');
          name.value = o.name;
          return;
        }
        const t = name.value.replace(/\s+/g, ' ').trim();
        if (t === o.name) return;
        saveOptions(f, optionsList(f).map((x) => (x.id === o.id ? { ...x, name: t } : x)));
      });
      const acts = el('span', 'wl-val__a');
      acts.append(
        ibtn('chev-up', 'Выше', () => saveOptions(f, moveItem(optionsList(f), i, -1)), i === 0, `oup:${o.id}`),
        ibtn('chev-down', 'Ниже', () => saveOptions(f, moveItem(optionsList(f), i, 1)), i === f.options.length - 1, `odn:${o.id}`),
        ibtn('x', `Удалить значение «${o.name}»`, () => {
          const used = optionUsed(st.cards, f, o.id);
          saveOptions(f, optionsList(f).filter((x) => x.id !== o.id), (n) => ({
            title: `Удалить значение «${o.name}»?`,
            text: `Оно выбрано у ${noun(n ?? used)}: там значение пропадёт. Вернуть его нельзя.`,
            ok: 'Удалить',
          }));
        }),
      );
      if (f.type === 'tags') row.append(name, acts);
      else row.append(sw1, name, acts);
      box.append(row);
      if (palette === o.id && f.type !== 'tags') {
        const pal = el('div', 'wl-pal');
        pal.setAttribute('role', 'group');
        pal.setAttribute('aria-label', 'Цвет значения');
        for (const c of st.colors) {
          const b = el('button', 'wl-pal__b');
          b.type = 'button';
          b.dataset.k = `pal:${c}`;
          b.setAttribute('aria-pressed', String(c === o.color));
          b.setAttribute('aria-label', colorName(c));
          b.title = colorName(c);
          b.append(dotEl(c));
          b.addEventListener('click', () => {
            palette = '';
            saveOptions(f, optionsList(f).map((x) => (x.id === o.id ? { ...x, color: c } : x)));
          });
          pal.append(b);
        }
        box.append(pal);
      }
    });
    if (!f.options.length) box.append(el('p', 'wl-note', 'Значений пока нет. Добавь первое: без них поле нечем заполнить.'));
    sec.append(box);
    const full = f.options.length >= limits.options;
    const add = button('Значение', 'soft');
    add.classList.add('btn--sm');
    add.dataset.k = 'add-opt';
    add.prepend(icon('plus', 'icon--sm'));
    add.disabled = full;
    if (full) add.title = `Значений уже ${limits.options} из ${limits.options}: удали ненужное.`;
    add.addEventListener('click', () => {
      const list = optionsList(f);
      saveOptions(f, [...list, { name: freeName(list), color: nextColor(st.colors, list.length) }]).then(() => {
        const last = dialog.querySelectorAll('[data-k^="opt:"]');
        const tail = last[last.length - 1];
        tail?.focus();
        tail?.select();
      });
    });
    const addRow = el('div', 'wl-set__add');
    addRow.append(add);
    if (full) addRow.append(el('span', 'wl-set__warn', `Значения закончились: ${limits.options} из ${limits.options}.`));
    sec.append(addRow);
    return sec;
  };

  // ——— правка поля ———
  const changeType = (f, id) => {
    if (id === f.type) return;
    const word = typeOf(id).name;
    patchField(f.id, { type: id }, (n) => ({
      title: `Сменить тип на «${word}»?`,
      text: `У ${noun(n)} значения поля «${f.name}» не подойдут новому типу и будут очищены. Вернуть их нельзя.`,
      ok: 'Сменить и очистить',
    }));
  };

  const removeField = async (f) => {
    const n = filledCount(st.cards, f);
    const ok = await confirmDialog({
      title: `Удалить поле «${f.name}»?`,
      text: n ? `У ${noun(n)} пропадут значения этого поля. Вернуть их нельзя.` : 'Ни у одной карточки в этом поле нет значения: ничего не потеряется.',
      ok: 'Удалить поле',
      danger: true,
    });
    if (!ok) return;
    run(async () => {
      const done = await confirmed((confirm) => api(url(`/fields/${f.id}${confirm ? '?confirm=1' : ''}`), { method: 'DELETE' }), (count) => ({
        title: `Удалить поле «${f.name}»?`,
        text: `У ${noun(count)} пропадут значения этого поля. Вернуть их нельзя.`,
        ok: 'Удалить поле',
      }));
      if (done !== null) sel = '';
    });
  };

  const editPane = (f) => {
    const pane = el('div', 'wl-set__pane');
    pane.append(el('h3', 'wl-set__ph', `Поле «${f.name}»`));
    const name = input(f.name, limits.name, 'name', 'Название поля');
    name.addEventListener('change', () => {
      const bad = checkName(st.fields, name.value, f.id, limits.name, 'Поле');
      if (bad) {
        toast(bad, 'error');
        name.value = f.name;
        return;
      }
      const t = name.value.replace(/\s+/g, ' ').trim();
      if (t !== f.name) patchField(f.id, { name: t });
    });
    pane.append(field('Название поля', name), field('Тип', typeTiles(f.type, (id) => changeType(f, id), true)));
    if (isPick(f)) pane.append(valuesSection(f));

    const show = section('Показ');
    const swBox = el('div', 'wl-set__sws');
    if (isFilterable(f)) {
      const nf = countFilters(st.fields);
      const off = !f.filter && nf >= limits.filters;
      const rowF = el('div', 'wl-set__swr');
      rowF.append(sw(f.filter, 'Фильтр в левой панели', () => patchField(f.id, { filter: !f.filter }), off, 'sw:filter'));
      rowF.append(el('span', off ? 'wl-set__warn' : 'wl-set__hint', off ? `Фильтров уже ${limits.filters} из ${limits.filters}: выключи другой.` : `${nf} из ${limits.filters}`));
      swBox.append(rowF);
    } else {
      swBox.append(el('p', 'wl-set__hint', 'Фильтром могут быть поля «Выбор из списка», «Теги», «Число» и «Галочка».'));
    }
    const rowC = el('div', 'wl-set__swr');
    rowC.append(sw(f.card, 'Видно на свёрнутой карточке', () => patchField(f.id, { card: !f.card }), false, 'sw:card'));
    swBox.append(rowC);
    show.append(swBox);
    pane.append(show);

    const danger = el('div', 'wl-set__danger');
    const del = button('Удалить поле', 'danger');
    del.classList.add('btn--sm');
    del.prepend(icon('trash', 'icon--sm'));
    del.addEventListener('click', () => removeField(f));
    const n = filledCount(st.cards, f);
    danger.append(del, el('span', n ? 'wl-set__warn' : 'wl-set__hint', n ? `Значения поля пропадут у ${noun(n)}. Сначала спросим подтверждение.` : 'Значений у карточек нет, ничего не потеряется.'));
    pane.append(danger);
    return pane;
  };

  // ——— сборка ———
  const draw = () => {
    const active = document.activeElement;
    const key0 = dialog.contains(active) ? active?.dataset?.k ?? '' : '';
    const iconName = dialog.contains(active) ? active?.dataset?.icon ?? '' : '';
    const focusKey = key0 || (iconName ? `icon:${iconName}` : '');
    const caret = focusKey && active instanceof HTMLInputElement ? [active.selectionStart, active.selectionEnd] : null;
    [...body.children].slice(1).forEach((n) => n.remove());
    const split = el('div', 'wl-set__split');
    const f = current();
    split.append(listSection(), adding || !f ? newPane() : editPane(f));
    const clearSec = el('div', 'wl-set__danger');
    const clearBtn = button('Очистить данные', 'danger');
    clearBtn.classList.add('btn--sm');
    clearBtn.dataset.k = 'wall-clear';
    clearBtn.prepend(icon('trash', 'icon--sm'));
    clearBtn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Очистить данные?',
        text: 'Все карточки, поля, фильтры и настройки этой страницы будут удалены без возможности вернуть.',
        ok: 'Очистить данные',
        danger: true,
      });
      if (!ok) return;
      clearBtn.disabled = true;
      try {
        await onClear();
        await refresh();
        paintTabLabel(key, '', st.settings.tab_default);
        paintTabIcon(key, st.settings.icon);
        dirty = true;
        dialog.close();
        toast('Данные страницы очищены.');
      } catch (err) {
        clearBtn.disabled = false;
        toast(err.message, 'error');
      }
    });
    const delBtn = button('Удалить вкладку', 'danger');
    delBtn.classList.add('btn--sm');
    delBtn.dataset.k = 'wall-delete';
    delBtn.prepend(icon('trash', 'icon--sm'));
    delBtn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Удалить вкладку?',
        text: 'Вкладка и все её карточки, поля, фильтры и настройки будут удалены без возможности вернуть.',
        ok: 'Удалить вкладку',
        danger: true,
      });
      if (!ok) return;
      delBtn.disabled = true;
      try {
        await onDelete();
      } catch (err) {
        delBtn.disabled = false;
        toast(err.message, 'error');
      }
    });
    clearSec.append(clearBtn, delBtn, el('span', 'wl-set__hint', 'Очистка удалит все данные, оставив пустую вкладку. Удаление уберёт вкладку целиком.'));
    body.append(pageSection(), split, clearSec);
    if (focusKey) {
      const safe = focusKey.replace(/"/g, '');
      const again = dialog.querySelector(safe.startsWith('icon:') ? `[data-icon="${safe.slice(5)}"]` : `[data-k="${safe}"]`);
      again?.focus({ preventScroll: true });
      if (caret && again instanceof HTMLInputElement) again.setSelectionRange(caret[0], caret[1]);
    }
  };

  const done = button('Готово', 'primary');
  foot.append(el('span', 'wl-set__foot', 'Изменения сохраняются сразу.'), done);
  done.addEventListener('click', () => dialog.close());
  // Escape и щелчок по фону: поле, которое ещё правится, сначала отдаёт значение (change), потом окно закрывается.
  dialog.addEventListener('cancel', () => {
    if (document.activeElement instanceof HTMLElement && dialog.contains(document.activeElement)) document.activeElement.blur();
  });
  dialog.addEventListener('close', () => {
    queue.then(() => onClose(dirty));
  });
  form.addEventListener('submit', (e) => e.preventDefault());
  draw();
  dialog.showModal();
  (dialog.querySelector('[data-k="new-name"], [data-k="title"]'))?.focus();
  return dialog;
}
