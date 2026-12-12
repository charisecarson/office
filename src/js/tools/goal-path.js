import { api, BLOCKS_EVENT, config } from '../api.js';
import { blockLabel, dateText } from '../calendar-text.js';
import { el, icon } from '../text.js';
import { toast, flash } from '../toast.js';
import { whenDialog } from '../when.js';
import { confirmDialog, customDialog, button, guardClose } from '../dialog.js';
import { compactHtml, isNotesKey, toggleTask } from './goal-path-notes-lib.js';
import { parseDoc, renderRich } from './goal-path-rich.js';
import { renderPlate } from './goal-path-plate.js';
import { iconPicker, paintTabIcon } from './tool-icon.js';
import {
  COLORS, GOALS_MAX, LOG_MAX, NUM_MAX, STAGES_MAX, STEPS_MAX, STEP_DESC_MAX,
  fmt, goalJson, isDay, localDay, moveOrder, newId, readState,
} from './goal-path-lib.js';
import { dayShort, parseResult, unitOf } from './goal-path-stats.js';

// Страница «Путь к цели». Значения страницы (см. Goal_Path на сервере): cfg.title, cfg.goal, goal.<id> (JSON цели), stage.<id>, step.<этап>.<id>,
// log.<цель>.<id> = «ГГГГ-ММ-ДД N»; заметки и теги (note.*, tag.*, cfg.seed) ведёт goal-path-notes.js. Всё из значений выводится через textContent и value; innerHTML не применяется.
// Срок плана один на весь план: cfg.start и cfg.end (решение № 841). Плашка со сводкой стоит над вкладками (goal-path-plate.js).
// В браузере (localStorage) только удобство: вкладка, вкладка и вид плашки, раскрытые этапы.
const PREFS = `office.gp.v1.`;
const TABS = [
  ['path', 'Путь'],
  ['stats', 'Статистика'],
  ['notes', 'Заметки'],
];
const PLATE_TABS = ['goals', 'days', 'term'];
const DEFAULT_ICON = 'checks';
// Название по умолчанию у второго пути «Путь к цели 2» (ключ goal-path-2, решение № 859).
const defaultTab = (key) => (key === 'goal-path-2' ? 'Путь к цели 2' : 'Путь к цели');
const paintTab = (key, name) => {
  const a = document.querySelector(`[data-tool-tab="${key}"]`);
  const label = name.replace(/\s+/g, ' ').trim() || defaultTab(key);
  if (a?.lastChild?.nodeType === 3) a.lastChild.textContent = label;
};

const stepJson = (s) => JSON.stringify({ t: s.t, o: s.o, d: s.d ? 1 : 0, ...(s.h ? { h: s.h } : {}), ...(s.x ? { x: s.x } : {}) });
const stageJson = (s) => JSON.stringify({ t: s.t, o: s.o });
const nextOrder = (list) => Math.max(0, ...list.map((i) => i.o)) + 1;

export function init(tool) {
  const root = tool.main.querySelector('[data-gp-root]');
  if (!root) return;
  const DEFAULT_TAB = defaultTab(tool.key);
  const prefsKey = PREFS + (tool.key === 'goal-path' ? '' : tool.key === 'goal-path-2' ? 'p2.' : `${tool.key}.`) + tool.projectId;
  const prefs = { tab: 'path', open: {}, plate: null, inner: 'goals', view: 'rows' };
  try {
    const p = JSON.parse(localStorage.getItem(prefsKey) ?? 'null') ?? {};
    if (TABS.some((t) => t[0] === p.tab)) prefs.tab = p.tab;
    if (typeof p.plate === 'boolean') prefs.plate = p.plate;
    if (PLATE_TABS.includes(p.inner)) prefs.inner = p.inner;
    if (p.view === 'rows' || p.view === 'cards') prefs.view = p.view;
    if (p.open && typeof p.open === 'object') for (const [k, v] of Object.entries(p.open)) if (/^[a-z0-9]{4,16}$/.test(k) && typeof v === 'boolean') prefs.open[k] = v;
  } catch {
    // без сохранённого выбора страница открывается на «Пути»
  }
  const savePrefs = () => {
    try {
      localStorage.setItem(prefsKey, JSON.stringify(prefs));
    } catch {
      // хранилище недоступно: выбор действует до перезагрузки
    }
  };

  let st = readState(tool.values);
  let drawn = { ...tool.values };
  let editing = '';
  let settings = null;
  // Шаги, которые я поставил в календарь: «этап.шаг» → { item_id, blocks, next }; today — сегодня по серверу (нужен окну «Запланировать»).
  let planned = {};
  let today = localDay();

  const put = (key, value) => tool.set(key, value);
  const commit = () => {
    tool.flush();
    repaint();
  };
  const iconBtn = (name, label, onClick, disabled = false) => {
    const b = el('button', 'gp-ib');
    b.type = 'button';
    b.append(icon(name));
    b.setAttribute('aria-label', label);
    b.title = label;
    b.disabled = disabled;
    b.addEventListener('click', onClick);
    return b;
  };
  const planBtn = (stage, s) => {
    const p = planned[`${stage.id}.${s.id}`];
    if (!p) return iconBtn('calendar', 'Запланировать', () => planStep(stage, s));
    const a = el('a', 'gp-ib is-planned');
    const label = p.next ? `В календаре · ${dateText(p.next, today)}${p.blocks > 1 ? ` и ещё ${p.blocks - 1}` : ''}. Открыть календарь` : 'В календаре. Открыть календарь';
    a.href = `${config.home}calendar/`;
    a.append(icon('calendar'));
    a.setAttribute('aria-label', label);
    a.title = label;
    return a;
  };
  const textBtn = (label, cls, onClick) => {
    const b = el('button', cls, label);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  };
  const input = (fk, { value = '', max = 200, label, mode = 'text', type = 'text' }) => {
    const i = el('input', 'input gp-in');
    i.type = type;
    i.value = value;
    if (type === 'text' && max) i.maxLength = max;
    if (mode !== 'text') i.inputMode = mode;
    i.autocomplete = 'off';
    i.dataset.fk = fk;
    i.setAttribute('aria-label', label);
    return i;
  };
  const msg = (text) => {
    const m = el('p', 'gp-msg', text);
    m.setAttribute('role', 'alert');
    return m;
  };

  // ——— шапка и вкладки ———
  const head = el('section', 'gp-head');
  const plate = el('section', 'gst');
  const ui = { open: true, fixed: false, inner: prefs.inner, view: prefs.view, addFor: '', addDay: 'today', addOther: '', addValue: '', day: '', dayAdd: false, dayGoal: '', edit: '', editValue: '' };
  const tabList = el('div', 'gz-tabs');
  tabList.setAttribute('role', 'tablist');
  tabList.setAttribute('aria-label', 'Разделы страницы');
  const tabBtn = {};
  const panels = {};
  for (const [id, label] of TABS) {
    const b = el('button', 'gz-tab', label);
    b.type = 'button';
    b.id = `gp-tab-${id}`;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', `gp-panel-${id}`);
    b.addEventListener('click', () => selectTab(id, false));
    tabList.append(b);
    tabBtn[id] = b;
    const p = el('div', 'gz-panel');
    p.id = `gp-panel-${id}`;
    p.setAttribute('role', 'tabpanel');
    p.setAttribute('aria-labelledby', b.id);
    p.hidden = true;
    panels[id] = p;
  }
  // Вкладки разной высоты: страница на миг становится короче и браузер сбрасывает прокрутку. Запоминаем позицию, а если новая вкладка
  // короче, добавляем ей минимальную высоту, чтобы страница осталась на месте.
  const selectTab = (id, focus) => {
    const y = window.scrollY;
    prefs.tab = id;
    savePrefs();
    for (const [key] of TABS) {
      const on = key === id;
      tabBtn[key].setAttribute('aria-selected', String(on));
      tabBtn[key].tabIndex = on ? 0 : -1;
      panels[key].hidden = !on;
      panels[key].style.minHeight = '';
    }
    paintPlate();
    if (id === 'notes') openNotes();
    if (y > 0) {
      const short = y + window.innerHeight - document.documentElement.scrollHeight;
      if (short > 0) panels[id].style.minHeight = `${panels[id].offsetHeight + short}px`;
      window.scrollTo({ top: y, behavior: 'instant' });
    }
    if (focus) tabBtn[id].focus({ preventScroll: true });
  };
  tabList.addEventListener('keydown', (e) => {
    const i = TABS.findIndex((t) => t[0] === prefs.tab);
    const to = { ArrowRight: (i + 1) % TABS.length, ArrowLeft: (i + TABS.length - 1) % TABS.length, Home: 0, End: TABS.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    selectTab(TABS[to][0], true);
  });
  head.append(el('div', 'gp-head__t'), el('div', 'gp-head__a'));
  head.lastElementChild.append(tabList);
  root.append(head, plate, panels.path, panels.stats, panels.notes);

  // Вкладка «Заметки» грузится при первом открытии (редактор и модуль заметок не тянутся на «Путь» и «Статистику»).
  let notesLoad = null;
  const openNotes = () => {
    if (notesLoad) return;
    notesLoad = import('./goal-path-notes.js')
      .then((m) => m.initNotes(tool, panels.notes))
      .catch(() => {
        notesLoad = null;
        panels.notes.replaceChildren(msg('Вкладка «Заметки» не загрузилась. Обнови страницу.'));
      });
  };

  const headText = head.firstElementChild;
  document.querySelector('[data-gp-settings]')?.addEventListener('click', () => openSettings());
  const renderHead = () => {
    headText.replaceChildren(el('h2', 'gp-title', st.title || DEFAULT_TAB), el('p', st.intro ? 'gp-intro' : 'gp-intro is-empty', st.intro || 'Цель в общем виде пока не задана: открой «Настройки».'));
    paintTab(tool.key, st.tab);
    paintTabIcon(tool.key, st.icon || DEFAULT_ICON);
  };

  // ——— «Путь» ———
  const rename = (key, current, max, build) => {
    const f = el('form', 'gp-edit');
    const i = input(`ed-${key}`, { value: current, max, label: 'Название' });
    const ok = el('button', 'gz-btn', 'Сохранить');
    ok.type = 'submit';
    f.append(i, ok, textBtn('Отменить', 'gz-btn', () => cancelEdit()));
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = i.value.replace(/\s+/g, ' ').trim();
      if (!v) {
        i.focus();
        return;
      }
      editing = '';
      build(v);
      commit();
    });
    f.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        cancelEdit();
      }
    });
    return f;
  };
  const cancelEdit = () => {
    editing = '';
    commit();
  };
  const addForm = (fk, placeholder, label, max, onAdd) => {
    const f = el('form', 'gp-add');
    const i = input(fk, { max, label });
    i.placeholder = placeholder;
    const ok = el('button', 'gz-btn', 'Добавить');
    ok.type = 'submit';
    f.append(i, ok);
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = i.value.replace(/\s+/g, ' ').trim();
      if (!v) {
        i.focus();
        return;
      }
      i.value = '';
      onAdd(v);
      commit();
      document.querySelector(`[data-fk="${fk}"]`)?.focus({ preventScroll: true });
    });
    return f;
  };

  const moveStages = (index, delta) => {
    moveOrder(st.stages, index, delta).forEach(([id, o]) => {
      const s = st.stages.find((x) => x.id === id);
      put(`stage.${id}`, stageJson({ ...s, o }));
    });
    commit();
  };
  const moveSteps = (stage, index, delta) => {
    moveOrder(stage.steps, index, delta).forEach(([id, o]) => {
      const s = stage.steps.find((x) => x.id === id);
      put(`step.${stage.id}.${id}`, stepJson({ ...s, o }));
    });
    commit();
  };
  const dropStage = async (stage) => {
    const ok = await confirmDialog({
      title: 'Удалить этап?',
      text: `Этап «${stage.t}»${stage.steps.length ? ` и его шаги (${stage.steps.length})` : ''} будут удалены без возможности вернуть.`,
      ok: 'Удалить',
      danger: true,
    });
    if (!ok) return;
    stage.steps.forEach((s) => tool.set(`step.${stage.id}.${s.id}`, null));
    put(`stage.${stage.id}`, null);
    commit();
  };

  const loadPlanned = async () => {
    try {
      const res = await api(`/projects/${tool.projectId}/tools/${tool.key}/planned`);
      planned = res.steps ?? {};
      if (isDay(res.today)) today = res.today;
    } catch {
      planned = {};
    }
  };
  const planStep = async (stage, s) => {
    await tool.flush();
    const result = await whenDialog({
      title: s.t,
      plan: { project: st.title || DEFAULT_TAB },
      target: { step: `${tool.projectId}.${stage.id}.${s.id}${tool.key.startsWith('goal-path-') ? `@${tool.key.slice('goal-path-'.length)}` : ''}` },
      today,
    });
    if (!result?.block) return;
    toast(`Запланировано: ${blockLabel(result.block, today)}.`);
    document.dispatchEvent(new CustomEvent(BLOCKS_EVENT, { detail: { source: 'goal-path' } }));
    await loadPlanned();
    repaint();
  };
  // Шаг: окно с названием (простой текст в одну строку) и необязательным описанием в облегчённом редакторе (абзацы, списки, галочки, ссылки, выделение).
  const stepDialog = ({ title, name, html, ok, save }) => {
    const { dialog, body, foot } = customDialog(title, { wide: true });
    dialog.classList.add('dialog--gp');
    const nameBox = el('label', 'field');
    nameBox.append(el('span', 'field__label', 'Название'));
    const nameIn = input('step-title', { value: name, max: 200, label: 'Название шага' });
    nameBox.append(nameIn);
    const descBox = el('div', 'field');
    descBox.append(el('span', 'field__label', 'Описание (необязательно)'));
    const bar = el('div', 'gn-ed__tb');
    bar.setAttribute('aria-label', 'Форматирование описания');
    const host = el('div', 'gn-ed__b', 'Загружаю редактор…');
    const wrap = el('div', 'gn-ed');
    wrap.append(bar, host);
    descBox.append(wrap);
    const err = el('p', 'gp-msg');
    err.setAttribute('role', 'alert');
    err.hidden = true;
    body.append(nameBox, descBox, err);
    const saveBtn = button(ok, 'primary');
    const cancel = button('Отменить');
    cancel.addEventListener('click', () => dialog.close());
    foot.append(saveBtn, cancel);
    let ed = null;
    let start = '';
    const current = () => (ed.isEmpty() ? '' : compactHtml(ed.html()));
    const problem = (t) => {
      err.textContent = t;
      err.hidden = t === '';
    };
    const title1 = () => nameIn.value.replace(/\s+/g, ' ').trim();
    const read = () => {
      const t = title1();
      if (!t) {
        problem('Введи название шага.');
        nameIn.focus();
        return null;
      }
      if (!ed) {
        problem('Редактор ещё загружается: подожди секунду.');
        return null;
      }
      const x = current();
      if (x.length > STEP_DESC_MAX) {
        problem(`Описание слишком длинное: ${x.length} знаков из ${STEP_DESC_MAX} (считается вместе с разметкой). Сократи текст.`);
        return null;
      }
      return { t, x };
    };
    const submit = () => {
      const r = read();
      if (!r) return;
      dialog.close();
      save(r);
    };
    nameIn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submit();
      }
    });
    // Escape и щелчок по фону при изменённом шаге спрашивают «Сохранить / Не сохранять / Остаться»; «Отменить» отказывается сразу.
    guardClose(dialog, {
      dirty: () => title1() !== name.replace(/\s+/g, ' ').trim() || (ed !== null && current() !== start),
      save: () => {
        const r = read();
        if (r) save(r);
        return r !== null;
      },
      title: 'Сохранить шаг?',
      text: 'Шаг изменён и ещё не сохранён.',
    });
    saveBtn.addEventListener('click', submit);
    dialog.addEventListener('close', () => ed?.destroy());
    dialog.showModal();
    nameIn.focus();
    import('../editor/editor.js').then((chunk) => {
      if (!dialog.open) return;
      host.replaceChildren();
      host.classList.remove('gn-ed__b');
      ed = chunk.mountEditor(host, { light: true, voice: true, toolbarHost: bar, html, label: 'Описание шага', onSubmit: submit });
      start = current();
      wrap.classList.add('is-live');
    }).catch(() => {
      host.textContent = 'Редактор не загрузился. Обнови страницу.';
    });
  };

  // Прежний текст шага (h) может быть списком или с галочками: при правке он не теряется, а попадает в описание.
  const legacyBody = (s) => {
    if (!s.h) return '';
    const kids = parseDoc(s.h).body.children;
    return kids.length > 1 || (kids.length === 1 && kids[0].tagName !== 'P') ? s.h : '';
  };

  const renderPath = () => {
    const box = panels.path;
    box.replaceChildren();
    const cur = st.stages.findIndex((s) => s.steps.some((x) => !x.d));
    if (!st.stages.length) box.append(el('p', 'gp-empty', 'Этапов пока нет. Добавь первый этап — например «Подготовка» — и шаги внутри него.'));
    const tl = el('div', 'gz-tl');
    st.stages.forEach((stage, i) => {
      const done = stage.steps.filter((s) => s.d).length;
      const full = stage.steps.length > 0 && done === stage.steps.length;
      const wrap = el('div', `gz-n${full ? ' is-done' : ''}${i === cur ? ' is-cur' : ''}`);
      const dot = el('span', 'gz-dot', full ? '✓' : String(i + 1));
      dot.setAttribute('aria-hidden', 'true');
      const details = el('details', 'gz-stage');
      details.open = prefs.open[stage.id] ?? i === cur;
      const summary = el('summary');
      summary.append(el('span', 'gz-stage__n', `${stage.t} · ${done}/${stage.steps.length}`));
      if (i === cur) summary.append(el('span', 'gz-tag is-now', 'сейчас'));
      if (full) summary.append(el('span', 'gz-tag is-done', 'готово'));
      summary.addEventListener('click', () => {
        prefs.open[stage.id] = !details.open;
        savePrefs();
      });
      details.append(summary);

      const total = st.stages.reduce((sum, x) => sum + x.steps.length, 0);
      const bar = el('div', 'gp-acts');
      if (editing === `stage:${stage.id}`) {
        bar.classList.add('gp-acts--edit');
        bar.append(rename(`stage-${stage.id}`, stage.t, 100, (v) => put(`stage.${stage.id}`, stageJson({ ...stage, t: v }))));
      } else {
        bar.append(
          iconBtn('chev-up', 'Этап выше', () => moveStages(i, -1), i === 0),
          iconBtn('chev-down', 'Этап ниже', () => moveStages(i, 1), i === st.stages.length - 1),
          total >= STEPS_MAX
            ? el('span', 'gp-acts__m', `Шагов не больше ${STEPS_MAX}`)
            : textBtn('Добавить шаг', 'gp-act gp-addstep', () => stepDialog({
              title: `Новый шаг этапа «${stage.t}»`,
              name: '',
              html: '',
              ok: 'Добавить',
              save: ({ t, x }) => {
                put(`step.${stage.id}.${newId()}`, stepJson({ t, x, o: nextOrder(stage.steps), d: false }));
                commit();
              },
            })),
          textBtn('Переименовать', 'gp-act', () => {
            editing = `stage:${stage.id}`;
            commit();
          }),
          textBtn('Удалить этап', 'gp-act gp-danger', () => dropStage(stage)),
        );
      }
      details.append(bar);

      stage.steps.forEach((s, n) => {
        const row = el('div', `gz-t${s.d ? ' is-done' : ''}`);
        const line = el('div', 'gp-step');
        const key = `step.${stage.id}.${s.id}`;
        const box = el('input', 'check');
        box.type = 'checkbox';
        box.dataset.fk = `chk-${s.id}`;
        box.checked = s.d;
        box.addEventListener('change', () => {
          put(key, stepJson({ ...s, d: box.checked }));
          commit();
        });
        if (s.h) {
          const rowEl = el('div', 'gz-tl-row gz-tl-row--rich');
          const text = renderRich(s.h, (index, checked) => {
            put(key, stepJson({ ...s, h: toggleTask(s.h, index, checked, parseDoc) }));
            commit();
          });
          text.classList.add('gz-tt');
          rowEl.append(box, text);
          line.append(rowEl);
        } else {
          const label = el('label', 'gz-tl-row');
          label.append(box, el('span', 'gz-tt', s.t));
          line.append(label);
        }
        line.append(
          ...(s.d ? [] : [planBtn(stage, s)]),
          iconBtn('chev-up', 'Шаг выше', () => moveSteps(stage, n, -1), n === 0),
          iconBtn('chev-down', 'Шаг ниже', () => moveSteps(stage, n, 1), n === stage.steps.length - 1),
          iconBtn('pencil', 'Изменить шаг', () => {
            stepDialog({ title: 'Шаг', name: s.t, html: legacyBody(s) + s.x, ok: 'Сохранить', save: ({ t, x }) => {
              put(key, stepJson({ ...s, t, x, h: '' }));
              commit();
            } });
          }),
          iconBtn('trash', 'Удалить шаг', () => {
            put(key, null);
            commit();
          }),
        );
        row.append(line);
        if (s.x) {
          const desc = renderRich(s.x, (index, checked) => {
            put(key, stepJson({ ...s, x: toggleTask(s.x, index, checked, parseDoc) }));
            commit();
          });
          desc.classList.add('gp-desc');
          row.append(desc);
        }
        details.append(row);
      });
      wrap.append(dot, details);
      tl.append(wrap);
    });
    box.append(tl);
    box.append(
      st.stages.length >= STAGES_MAX
        ? el('p', 'gz-m', `Этапов не больше ${STAGES_MAX}.`)
        : addForm('add-stage', 'Новый этап', 'Новый этап', 100, (v) => put(`stage.${newId()}`, stageJson({ t: v, o: nextOrder(st.stages) }))),
    );
  };

  // ——— плашка: «Цели», «Дни», «Срок» ———
  // Плашка всегда над вкладками «Путь» и «Статистика» (на «Статистике» развёрнута и без «Свернуть»), на «Заметках» её нет. На телефоне
  // по умолчанию свёрнута до одной строки.
  const phone = () => window.matchMedia('(max-width: 760px)').matches;
  const paintPlate = (focus = '') => {
    const a = document.activeElement;
    const was = a && plate.contains(a) && a.dataset.gs ? { key: a.dataset.gs, from: a.selectionStart, to: a.selectionEnd } : null;
    ui.fixed = prefs.tab === 'stats';
    ui.open = ui.fixed || (prefs.plate ?? !phone());
    if (ui.day && ui.day > localDay()) ui.day = '';
    if (ui.addFor && !st.goals.some((g) => g.id === ui.addFor)) ui.addFor = '';
    plate.hidden = prefs.tab === 'notes';
    renderPlate(plate, st, localDay(), ui, plateH);
    const key = focus || was?.key;
    const n = key ? plate.querySelector(`[data-gs="${key}"]`) : null;
    if (!n) return;
    if (n.matches('[data-datefield]')) {
      // Общий датапикер подменяет поле даты после вставки: фокус ставим на видимое поле.
      setTimeout(() => (n.previousElementSibling?.querySelector('input') ?? n).focus({ preventScroll: true }), 0);
      return;
    }
    n.focus({ preventScroll: !focus });
    if (!focus && was && was.from !== null) {
      try {
        n.setSelectionRange(was.from, was.to);
      } catch {
        // у поля даты выделения нет
      }
    }
  };
  const resultError = (g, raw, day) => {
    const v = parseResult(raw, day, localDay(), NUM_MAX);
    if (typeof v === 'string') return v;
    if ((st.logs.get(g.id)?.length ?? 0) >= LOG_MAX) return `Записей у одной цели не больше ${LOG_MAX}.`;
    return v;
  };
  const plateH = {
    settings: () => openSettings(),
    toggle: () => {
      prefs.plate = !ui.open;
      savePrefs();
      paintPlate();
    },
    pick: ({ focus = '', ...patch }) => {
      Object.assign(ui, patch);
      if ('inner' in patch || 'view' in patch) {
        prefs.inner = ui.inner;
        prefs.view = ui.view;
        savePrefs();
      }
      if ('inner' in patch) Object.assign(ui, { addFor: '', dayAdd: false, edit: '' });
      paintPlate(focus);
    },
    add: (g, day, raw, fromDays = false) => {
      const v = resultError(g, raw, day);
      if (typeof v === 'string') return v;
      put(`log.${g.id}.${newId()}`, `${v.day} ${v.n}`);
      Object.assign(ui, { addFor: '', addValue: '', dayAdd: false });
      if (fromDays) ui.day = v.day;
      commit();
      toast(`Записано: ${g.n}, +${fmt(v.n)}${unitOf(g)} за ${dayShort(v.day)}.`);
      return '';
    },
    save: (g, e, raw) => {
      const v = parseResult(raw, e.day, localDay(), NUM_MAX);
      if (typeof v === 'string') return v;
      put(`log.${g.id}.${e.id}`, `${e.day} ${v.n}`);
      ui.edit = '';
      commit();
      return '';
    },
    drop: (g, e) => {
      const key = `log.${g.id}.${e.id}`;
      const value = `${e.day} ${e.n}`;
      put(key, null);
      ui.edit = '';
      commit();
      toast(`Результат удалён: ${g.n}, ${fmt(e.n)}${unitOf(g)}, ${dayShort(e.day)}.`, 'info', {
        label: 'Вернуть',
        run: () => {
          if (!st.goals.some((x) => x.id === g.id) || key in tool.values) return;
          put(key, value);
          commit();
        },
      });
    },
  };
  let wasPhone = phone();
  window.addEventListener('resize', () => {
    if (phone() === wasPhone) return;
    wasPhone = phone();
    paintPlate();
  });
  const renderStats = () => {
    panels.stats.replaceChildren(el('p', 'gz-m', 'Сводка по шагам, целям, дням и сроку — в плашке выше. Она здесь всегда развёрнута.'));
  };

  // ——— настройки ———
  function openSettings() {
    if (settings) return;
    const { dialog, form, body, foot } = customDialog('Настройки страницы', { wide: true });
    dialog.classList.add('dialog--gp');
    settings = { dialog, body, view: 'list', id: '', dirty: () => false, save: () => true };
    const leave = guardClose(dialog, {
      dirty: () => settings?.dirty() ?? false,
      save: () => settings.save(),
      title: 'Сохранить цель?',
      text: 'В окне есть данные цели, которые ещё не сохранены.',
    });
    settings.leave = leave;
    const done = button('Готово', 'primary');
    done.addEventListener('click', async () => {
      if (await leave()) dialog.close();
    });
    foot.append(done);
    // Неявная отправка формы (Enter с экранной клавиатуры, голосовой ввод) не закрывает окно: сохраняет цель, если открыта форма цели.
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (settings?.view === 'goal') settings.save();
    });
    dialog.addEventListener('close', () => {
      const cleared = Boolean(settings?.cleared);
      settings = null;
      if (!cleared) commit();
    });
    drawSettings();
    dialog.showModal();
  }

  const field = (label, control, hint = '') => {
    const f = el('label', 'field');
    f.append(el('span', 'field__label', label), control);
    if (hint) f.append(el('span', 'field__hint', hint));
    return f;
  };

  const goalEntries = (g) => st.logs.get(g.id) ?? [];
  const dropGoal = async (g) => {
    const n = goalEntries(g).length;
    const ok = await confirmDialog({
      title: 'Удалить цель?',
      text: `Цель «${g.n}» и все её записи результата (${n}) будут удалены без возможности вернуть.`,
      ok: 'Удалить',
      danger: true,
    });
    if (!ok) return;
    goalEntries(g).forEach((e) => tool.set(`log.${g.id}.${e.id}`, null));
    put(`goal.${g.id}`, null);
    commit();
  };

  const moveGoals = (index, delta) => {
    moveOrder(st.goals, index, delta).forEach(([id, o]) => {
      const g = st.goals.find((x) => x.id === id);
      put(`goal.${id}`, goalJson({ ...g, o }));
    });
    commit();
  };

  const duplicate = (g) => {
    if (st.goals.length >= GOALS_MAX) return;
    const name = `${g.n.slice(0, 73)} (копия)`;
    put(`goal.${newId()}`, goalJson({ ...g, n: name, o: nextOrder(st.goals) }));
    commit();
  };

  function drawSettings() {
    const { body } = settings;
    [...body.children].slice(1).forEach((n) => n.remove());
    settings.dirty = () => false;
    settings.save = () => true;
    if (settings.view === 'goal') {
      drawGoalForm();
      return;
    }
    const title = input('cfg-title', { value: st.title, max: 120, label: 'Название страницы' });
    title.placeholder = DEFAULT_TAB;
    title.addEventListener('input', () => tool.set('cfg.title', title.value.trim() === '' ? null : title.value));
    title.addEventListener('blur', () => tool.flush());
    const tabName = input('cfg-tab', { value: st.tab, max: 0, label: 'Название вкладки' });
    tabName.placeholder = DEFAULT_TAB;
    tabName.addEventListener('input', () => {
      tool.set('cfg.tab', tabName.value.trim() === '' ? null : tabName.value);
      paintTab(tool.key, tabName.value);
    });
    tabName.addEventListener('blur', () => tool.flush());
    const iconField = el('div', 'field');
    iconField.append(
      el('span', 'field__label', 'Значок страницы'),
      iconPicker(st.icon || DEFAULT_ICON, (name) => {
        tool.set('cfg.icon', name === DEFAULT_ICON ? null : name);
        paintTabIcon(tool.key, name);
        tool.flush();
      }),
      el('span', 'field__hint', 'Показывается в разделах проекта рядом с названием вкладки.'),
    );
    const intro = el('textarea', 'input gp-intro-in');
    intro.rows = 3;
    intro.maxLength = 1000;
    intro.value = st.intro;
    intro.dataset.fk = 'cfg-goal';
    intro.placeholder = 'Например: выйти на 10 заказов в месяц';
    intro.addEventListener('input', () => tool.set('cfg.goal', intro.value.trim() === '' ? null : intro.value));
    intro.addEventListener('blur', () => tool.flush());
    const termBox = el('div', 'gp-term');
    const termMsg = el('div', 'gp-term__m');
    const dateIn = (fk, key, label, value) => {
      const i = input(fk, { value, label, type: 'date' });
      i.min = '2020-01-01';
      i.addEventListener('change', () => {
        if (i.value !== '' && !isDay(i.value)) {
          i.value = '';
        }
        tool.set(key, i.value === '' ? null : i.value);
        tool.flush();
        termMsg.replaceChildren(...(startIn.value && endIn.value && startIn.value > endIn.value ? [msg('Начало не позже конца: пока даты неверны, срок не учитывается.')] : []));
      });
      return i;
    };
    const startIn = dateIn('cfg-start', 'cfg.start', 'Начало срока плана', st.start);
    const endIn = dateIn('cfg-end', 'cfg.end', 'Конец срока плана', st.end);
    termBox.append(field('Начало срока', startIn), field('Конец срока', endIn));
    const termField = el('div', 'field');
    termField.append(el('span', 'field__label', 'Срок всего плана'), termBox, termMsg, el('span', 'field__hint', 'Один срок на весь путь: по нему плашка считает «Осталось дней», «Срок» и состояние целей. Без дат плашка показывает только шаги, этапы и цели.'));
    if (st.start && st.end && st.start > st.end) termMsg.append(msg('Начало не позже конца: пока даты неверны, срок не учитывается.'));
    body.append(field('Название страницы', title), field('Название вкладки', tabName, 'Показывается в разделах проекта вместо «Путь к цели».'), iconField, field('Цель в общем виде (общая для всего пути)', intro), termField);

    const head2 = el('div', 'gp-set__h');
    head2.append(el('h3', 'gp-sub', `Числовые цели: ${st.goals.length} из ${GOALS_MAX}`));
    const addBtn = textBtn('Добавить цель', 'gz-btn', () => {
      settings.view = 'goal';
      settings.id = '';
      drawSettings();
    });
    addBtn.disabled = st.goals.length >= GOALS_MAX;
    head2.append(addBtn);
    body.append(head2);
    if (!st.goals.length) body.append(el('p', 'gz-m', 'Цели считаются отдельно: у каждой своя строка и свои записи. Общей суммы нет. Срок у всех общий (см. выше).'));
    const list = el('ul', 'gp-set');
    st.goals.forEach((g, i) => {
      const r = el('li', `gp-set__r gp-c${g.c}`);
      const name = el('span', 'gp-set__n');
      name.append(el('i', 'gp-swatch'), el('b', '', g.n), el('span', 'gz-m', ` ${fmt(g.t)}${unitOf(g)}`));
      const act = el('span', 'gp-set__a');
      act.append(
        iconBtn('chev-up', `Цель «${g.n}» выше`, () => moveGoals(i, -1), i === 0),
        iconBtn('chev-down', `Цель «${g.n}» ниже`, () => moveGoals(i, 1), i === st.goals.length - 1),
        iconBtn('pencil', `Изменить цель «${g.n}»`, () => {
          settings.view = 'goal';
          settings.id = g.id;
          drawSettings();
        }),
        iconBtn('copy', `Дублировать цель «${g.n}»`, () => duplicate(g), st.goals.length >= GOALS_MAX),
        iconBtn('trash', `Удалить цель «${g.n}»`, () => dropGoal(g)),
      );
      r.append(name, act);
      list.append(r);
    });
    body.append(list);
    const clearSec = el('div', 'wl-set__danger');
    const clearBtn = button('Очистить данные', 'danger');
    clearBtn.classList.add('btn--sm');
    clearBtn.dataset.k = 'gp-clear';
    clearBtn.prepend(icon('trash', 'icon--sm'));
    clearBtn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Очистить данные?',
        text: 'Все цели, этапы, шаги, записи результата, заметки, теги и настройки этой страницы будут удалены без возможности вернуть. Связанные с шагами дела тоже уйдут из календаря.',
        ok: 'Очистить данные',
        danger: true,
      });
      if (!ok) return;
      clearBtn.disabled = true;
      try {
        await tool.clear();
        paintTab(tool.key, '');
        paintTabIcon(tool.key, DEFAULT_ICON);
        planned = {};
        if (settings) settings.cleared = true;
        settings?.dialog.close();
        repaint();
        toast('Данные страницы очищены.');
      } catch (err) {
        clearBtn.disabled = false;
        toast(err.message, 'error');
      }
    });
    const delBtn = button('Удалить вкладку', 'danger');
    delBtn.classList.add('btn--sm');
    delBtn.dataset.k = 'gp-delete';
    delBtn.prepend(icon('trash', 'icon--sm'));
    delBtn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Удалить вкладку?',
        text: 'Вкладка и все её данные (цели, этапы, шаги, записи результата, заметки, теги, настройки и связанные дела в календаре) будут удалены без возможности вернуть.',
        ok: 'Удалить вкладку',
        danger: true,
      });
      if (!ok) return;
      delBtn.disabled = true;
      try {
        await tool.deletePage();
        try {
          localStorage.removeItem(prefsKey);
          const notesSuffix = tool.key === 'goal-path' ? '' : tool.key === 'goal-path-2' ? 'p2.' : `${tool.key}.`;
          localStorage.removeItem(`office.gp.notes.v1.${notesSuffix}${tool.projectId}`);
        } catch {
          // игнорируем недоступность хранилища
        }
        flash('Вкладка удалена.');
        location.assign(`${config.home}project/${tool.projectId}/`);
      } catch (err) {
        delBtn.disabled = false;
        toast(err.message, 'error');
      }
    });
    clearSec.append(clearBtn, delBtn, el('span', 'wl-set__hint', 'Очистка удалит все данные, оставив пустую вкладку. Удаление уберёт вкладку целиком.'));
    body.append(clearSec);
  }

  function drawGoalForm() {
    const { body } = settings;
    const old = st.goals.find((g) => g.id === settings.id);
    // Период цели в интерфейсе не задаётся (срок общий, № 841); у старых целей он остаётся в данных как есть.
    const g = old ?? { n: '', t: 0, u: '', p: 'm', s: '', e: '', c: 1, o: 0 };
    const form = el('div', 'gp-form');
    const name = input('g-name', { value: g.n, max: 80, label: 'Название цели' });
    name.placeholder = 'Заказы за месяц';
    const target = input('g-target', { value: g.t ? String(g.t) : '', label: 'Число-цель', mode: 'numeric', max: 7 });
    target.placeholder = '10';
    const unit = input('g-unit', { value: g.u, max: 20, label: 'Единица' });
    unit.placeholder = 'заказов';
    let color = g.c;
    const swatches = el('div', 'gp-colors');
    swatches.setAttribute('role', 'radiogroup');
    swatches.setAttribute('aria-label', 'Цвет цели');
    const dots = [];
    for (let c = 1; c <= COLORS; c += 1) {
      const b = el('button', `gp-color gp-c${c}`, String(c));
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', `Цвет ${c}`);
      b.addEventListener('click', () => {
        color = c;
        paintColors();
      });
      dots.push(b);
      swatches.append(b);
    }
    const paintColors = () => dots.forEach((b, i) => {
      b.setAttribute('aria-checked', String(i + 1 === color));
      b.classList.toggle('is-on', i + 1 === color);
      b.textContent = i + 1 === color ? '✓' : String(i + 1);
    });
    paintColors();

    const colorField = el('div', 'field');
    colorField.append(el('span', 'field__label', 'Цвет'), swatches);
    const err = el('div', 'gp-form__err');
    form.append(
      field('Название', name),
      el('div', 'gp-form__row'),
      colorField,
      err,
    );
    form.children[1].append(field('План на весь срок', target), field('Единица', unit));
    const actions = el('div', 'gp-form__act');
    const save = button(old ? 'Сохранить цель' : 'Добавить цель', 'primary');
    actions.append(save, textBtn('Назад к списку', 'btn btn--ghost', async () => {
      if (!(await settings.leave())) return;
      settings.view = 'list';
      drawSettings();
    }));
    form.append(actions);
    form.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || e.target.tagName !== 'INPUT') return;
      e.preventDefault();
      submit();
    });
    save.addEventListener('click', () => submit());
    const snap = () => JSON.stringify([name.value, target.value, unit.value, color]);
    const start = snap();
    settings.dirty = () => snap() !== start;
    settings.save = () => submit();
    const clear = () => {
      form.querySelectorAll('.gp-msg').forEach((n) => n.remove());
      form.querySelectorAll('[aria-invalid]').forEach((n) => n.removeAttribute('aria-invalid'));
    };
    form.addEventListener('input', clear);
    const fail = (control, text) => {
      clear();
      if (control === err) {
        err.append(msg(text));
        return false;
      }
      const focus = control.matches('input,button') ? control : control.querySelector('button');
      focus.setAttribute('aria-invalid', 'true');
      (control.closest('.field') ?? err).append(msg(text));
      focus.focus();
      return false;
    };
    const submit = () => {
      const t = /^\d{1,7}$/.test(target.value.trim()) ? Number(target.value.trim()) : 0;
      const n = name.value.replace(/\s+/g, ' ').trim();
      if (!n) return fail(name, 'Введи название цели.');
      if (t < 1 || t > NUM_MAX) return fail(target, `Число-цель — целое от 1 до ${fmt(NUM_MAX)}.`);
      if (!old && st.goals.length >= GOALS_MAX) return fail(err, `Целей не больше ${GOALS_MAX}.`);
      clear();
      const next = { n, t, u: unit.value.replace(/\s+/g, ' ').trim().slice(0, 20), p: g.p, s: g.s, e: g.e, c: color, o: old ? old.o : nextOrder(st.goals) };
      const id = old ? old.id : newId();
      put(`goal.${id}`, goalJson(next));
      settings.view = 'list';
      commit();
      return true;
    };
    body.append(form);
    name.focus();
  }

  // ——— общая перерисовка ———
  // Тексты в полях и фокус переживают перерисовку (по data-fk): запись с сервера или чужой ввод не стирает недописанное.
  const repaint = () => {
    const keep = new Map();
    document.querySelectorAll('[data-fk]').forEach((n) => {
      keep.set(n.dataset.fk, { value: n.value, focus: n === document.activeElement, from: n.selectionStart, to: n.selectionEnd });
    });
    drawn = { ...tool.values };
    st = readState(tool.values);
    renderHead();
    renderPath();
    paintPlate();
    if (settings) drawSettings();
    document.querySelectorAll('[data-fk]').forEach((n) => {
      const k = keep.get(n.dataset.fk);
      if (!k) return;
      n.value = k.value;
      if (k.focus) {
        n.focus({ preventScroll: true });
        try {
          n.setSelectionRange(k.from, k.to);
        } catch {
          // у поля даты выделения нет
        }
      }
    });
    if (!editing) return;
    const ed = document.querySelector('.gp-edit [data-fk]');
    if (ed && !keep.has(ed.dataset.fk)) ed.focus({ preventScroll: true });
  };

  tool.onChange((keys) => {
    if (keys && !keys.some((k) => !isNotesKey(k) && drawn[k] !== tool.values[k])) return;
    repaint();
  });
  renderStats();
  renderHead();
  renderPath();
  selectTab(prefs.tab, false);
  commit();
  root.dataset.ready = '1';
  loadPlanned().then(() => repaint());
}
