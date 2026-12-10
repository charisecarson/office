// Вкладка «Трекер тренировок»: Обзор, Активная тренировка, История, Прогресс, Шаблоны, Настройки и планирование в Календарь.
import { api, BLOCKS_EVENT, config } from '../api.js';
import { toast, flash } from '../toast.js';
import { customDialog, confirmDialog, button } from '../dialog.js';
import { el, icon, count } from '../text.js';
import { blockLabel } from '../calendar-text.js';
import { createWhenForm } from '../when-form.js';
import { iconPicker } from './tool-icon.js';
import {
  BLOCKS_MAX,
  BODY_MAX,
  COLORS,
  FEEL_INFO,
  FRZ_MAX,
  KIND_INFO,
  KIND_ORDER,
  STARTER_TEMPLATES,
  STEPS,
  TPL_MAX,
  WKT_MAX,
  dayShort,
  exerciseCatalog,
  fmtDuration,
  fmtNum,
  fmtPace,
  fmtSec,
  parseWorkouts,
  progressSeries,
  todayIso,
  uid,
  weekSummary,
  workoutDistance,
  workoutKinds,
  workoutTonnage,
} from './workouts-lib.js';
import { progressChart, renderBodySection, weekDonut } from './workouts-charts.js';
import {
  createDraftFromTemplate,
  createDraftFromWorkout,
  loadDraft,
  renderActiveSession,
  saveDraft,
} from './workouts-active.js';

const DEFAULT_TAB = 'Трекер тренировок';
const TABS = [
  ['overview', 'Обзор'],
  ['history', 'История'],
  ['progress', 'Прогресс'],
  ['templates', 'Шаблоны'],
];
const PERIODS = [
  ['4w', '4 недели'],
  ['3m', '3 месяца'],
  ['1y', 'Год'],
];
const METRICS = [
  ['maxWeight', 'Макс. вес'],
  ['tonnage', 'Тоннаж'],
  ['distance', 'Дистанция'],
  ['pace', 'Темп'],
  ['hours', 'Часы / нед.'],
];

export function init(tool) {
  const root = tool.main.querySelector('[data-wk-root]');
  if (!root) return;

  let st = parseWorkouts(tool.values);
  let draft = loadDraft(tool.projectId, tool.key);

  const ui = {
    tab: 'overview',
    activeOpen: false,
    filterKind: 'all',
    filterTpl: 'all',
    expandedWkt: new Set(),
    period: '3m',
    metric: 'maxWeight',
    exercise: '',
    chartPoint: -1,
    bodyOpen: false,
    bodyPoint: -1,
  };

  const restState = { left: 0, timer: 0 };

  const stopRestTimer = () => {
    if (restState.timer) {
      clearInterval(restState.timer);
      restState.timer = 0;
    }
    restState.left = 0;
  };

  const syncRestDom = () => {
    const valNode = root.querySelector('[data-wk-rest-val] .wk-rest__val');
    const bar = root.querySelector('.wk-rest');
    if (valNode) valNode.textContent = restState.left > 0 ? fmtSec(restState.left) : 'Отдых';
    if (bar) bar.classList.toggle('is-on', restState.left > 0);
  };

  const tickRest = () => {
    if (restState.left <= 1) {
      stopRestTimer();
      syncRestDom();
      toast('Отдых завершён — можно к следующему подходу.');
      return;
    }
    restState.left -= 1;
    syncRestDom();
  };

  const handleRestAction = (action, sec) => {
    if (action === 'reset') {
      stopRestTimer();
      syncRestDom();
      return;
    }
    if (action === 'add') {
      restState.left = Math.min(600, (restState.left || 0) + sec);
    } else {
      restState.left = Math.max(1, Math.min(600, sec));
    }
    if (!restState.timer) restState.timer = setInterval(tickRest, 1000);
    syncRestDom();
  };

  // Обновление минутного таймера активной сессии без перерисовки DOM.
  setInterval(() => {
    if (document.hidden || !ui.activeOpen || !draft) return;
    const node = root.querySelector('[data-wk-elapsed]');
    if (node) {
      const m = Math.max(0, Math.round((Date.now() - (draft.startedAt || Date.now())) / 60000));
      node.textContent = `${m} мин`;
    }
  }, 15000);

  const syncHeader = () => {
    const tabTitle = st.tab || DEFAULT_TAB;
    const tabLink = document.querySelector(`.navg__t [data-tool-tab="${CSS.escape(tool.key)}"] span`);
    if (tabLink) tabLink.textContent = tabTitle;
  };

  const startSession = (newDraft) => {
    draft = newDraft;
    saveDraft(tool.projectId, tool.key, draft);
    ui.activeOpen = true;
    repaint();
  };

  const finishSession = async () => {
    if (!draft) return;
    if (st.workouts.length >= WKT_MAX) {
      toast(`Достигнут предел тренировок (${WKT_MAX}).`, 'error');
      return;
    }
    const cleanName = (draft.n || '').replace(/\s+/g, ' ').trim() || 'Тренировка';
    const dur = Math.max(1, Math.min(1440, Math.round((Date.now() - (draft.startedAt || Date.now())) / 60000) || 1));
    const payload = {
      d: draft.d || todayIso(),
      n: cleanName.slice(0, 80),
      m: dur,
      ...(draft.tpl ? { tpl: draft.tpl } : {}),
      ...(draft.f ? { f: draft.f } : {}),
      ...(draft.g?.length ? { g: draft.g } : {}),
      ...(draft.x?.trim() ? { x: draft.x.trim().slice(0, 1000) } : {}),
      b: (draft.b || []).map((b) => ({
        n: b.n,
        k: b.k,
        ...(b.s ? { s: b.s } : {}),
        sets: (b.sets || []).map((s) => {
          if (b.k === 'wr') return { w: Number(s.w) || 0, r: Math.round(Number(s.r) || 0), ok: s.ok ? 1 : 0 };
          if (b.k === 'rp') return { r: Math.round(Number(s.r) || 0), ok: s.ok ? 1 : 0 };
          if (b.k === 'tm') return { t: Math.round(Number(s.t) || 0), ok: s.ok ? 1 : 0 };
          return { d: Number(s.d) || 0, t: Math.round(Number(s.t) || 0), ok: s.ok ? 1 : 0 };
        }),
      })),
    };
    const id = uid();
    await tool.set(`wkt.${id}`, JSON.stringify(payload), { now: true });
    stopRestTimer();
    draft = null;
    saveDraft(tool.projectId, tool.key, null);
    ui.activeOpen = false;
    ui.tab = 'history';
    st = parseWorkouts(tool.values);
    toast(`Тренировка «${cleanName}» сохранена.`);
    repaint();
  };

  // ---------- Диалоги: Заморозка недели, Календарь, Замер тела, Шаблон, Настройки ----------

  const openFreezeDialog = (week) => {
    if (week.frozen) {
      tool.set(`frz.${week.weekKey}`, null, { now: true }).then(() => {
        st = parseWorkouts(tool.values);
        toast('Заморозка недели снята.');
        repaint();
      });
      return;
    }
    if (st.freezes.size >= FRZ_MAX) {
      toast(`Предел заморозок недель (${FRZ_MAX}).`, 'error');
      return;
    }
    const { dialog, form, body, foot } = customDialog('Заморозить неделю');
    body.append(el('p', 'dialog__text', 'Пропущенная неделя не сломает серию и не испортит статистику. Причину можно оставить пустой.'));
    const fld = el('label', 'field');
    fld.append(el('span', 'field__label', 'Причина (необязательно)'));
    const inp = el('input', 'input');
    inp.type = 'text';
    inp.maxLength = 80;
    inp.placeholder = 'Например: болезнь, отпуск, командировка';
    fld.append(inp);
    body.append(fld);

    const cancel = button('Отменить');
    const submit = button('Заморозить', 'primary', 'submit');
    cancel.addEventListener('click', () => dialog.close());
    foot.append(cancel, submit);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const reason = inp.value.replace(/\s+/g, ' ').trim() || '1';
      await tool.set(`frz.${week.weekKey}`, reason, { now: true });
      st = parseWorkouts(tool.values);
      dialog.close();
      toast('Неделя заморожена.');
      repaint();
    });
    dialog.showModal();
    inp.focus();
  };

  const openScheduleDialog = (initialTitle = '') => {
    const today = todayIso();
    const { dialog, form, body, foot } = customDialog('Запланировать тренировку');
    dialog.classList.add('dialog--wk');
    form.noValidate = true;

    const titleField = el('label', 'field');
    titleField.append(el('span', 'field__label', 'Название в календаре'));
    const titleIn = el('input', 'input');
    titleIn.type = 'text';
    titleIn.maxLength = 200;
    titleIn.value = initialTitle || (st.templates[0]?.n ? `Тренировка: ${st.templates[0].n}` : 'Тренировка');
    titleField.append(titleIn);

    if (st.templates.length) {
      const picks = el('div', 'wk-picks');
      st.templates.slice(0, 8).forEach((t) => {
        const b = el('button', 'wk-tag', t.n);
        b.type = 'button';
        b.addEventListener('click', () => {
          titleIn.value = `Тренировка: ${t.n}`;
        });
        picks.append(b);
      });
      body.append(titleField, picks);
    } else {
      body.append(titleField);
    }

    const when = createWhenForm({
      block: { day: today, day_end: null, start_min: null, duration_min: 60, day_times: null, repeat_kind: null, repeat_n: null, repeat_days: 0, repeat_until: null },
      day: today,
      onChange: () => when.show(''),
    });
    body.append(when.root);

    const cancel = button('Отменить');
    const submit = button('В календарь', 'primary', 'submit');
    cancel.addEventListener('click', () => dialog.close());
    foot.append(cancel, submit);

    let busy = false;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      const label = titleIn.value.replace(/\s+/g, ' ').trim();
      if (!label) {
        when.show('Укажи название тренировки.');
        titleIn.focus();
        return;
      }
      const read = when.collect();
      if (read.error) {
        when.show(read.error);
        return;
      }
      busy = true;
      submit.disabled = true;
      try {
        const planRes = await api('/plan', { method: 'POST', body: { items: [{ title: label }] } });
        const item = planRes.items.reduce((a, b) => (b.id > a.id ? b : a));
        const block = await api('/blocks', { method: 'POST', body: { item_id: item.id, ...read.fields } });
        document.dispatchEvent(new CustomEvent(BLOCKS_EVENT, { detail: { source: 'workouts' } }));
        dialog.close();
        toast(`Запланировано: ${label} · ${blockLabel(block, today)}.`);
      } catch (err) {
        when.show(err.message || 'Не удалось поставить в календарь.');
        busy = false;
        submit.disabled = false;
      }
    });

    dialog.showModal();
    titleIn.focus();
  };

  const openBodyDialog = () => {
    if (st.body.length >= BODY_MAX) {
      toast(`Достигнут предел замеров (${BODY_MAX}).`, 'error');
      return;
    }
    const { dialog, form, body, foot } = customDialog('Новый замер тела');
    dialog.classList.add('dialog--wk');

    const dateIn = el('input', 'input');
    dateIn.type = 'date';
    dateIn.value = todayIso();
    dateIn.max = todayIso();
    const dateF = el('label', 'field');
    dateF.append(el('span', 'field__label', 'Дата'), dateIn);

    const grid = el('div', 'wk-bgrid');
    const fields = {};
    [
      ['w', 'Вес, кг', '65.5'],
      ['wa', 'Талия, см', '72'],
      ['ch', 'Грудь, см', '92'],
      ['hi', 'Бёдра, см', '96'],
      ['ar', 'Рука, см', '30'],
      ['th', 'Бедро, см', '55'],
    ].forEach(([k, lbl, ph]) => {
      const f = el('label', 'field');
      const inp = el('input', 'input');
      inp.type = 'text';
      inp.inputMode = 'decimal';
      inp.placeholder = ph;
      f.append(el('span', 'field__label', lbl), inp);
      fields[k] = inp;
      grid.append(f);
    });

    const noteIn = el('input', 'input');
    noteIn.type = 'text';
    noteIn.maxLength = 200;
    noteIn.placeholder = 'Утром натощак…';
    const noteF = el('label', 'field');
    noteF.append(el('span', 'field__label', 'Заметка (необязательно)'), noteIn);

    const err = el('p', 'form-msg');
    err.setAttribute('role', 'alert');
    err.hidden = true;
    body.append(dateF, grid, noteF, err);

    const cancel = button('Отменить');
    const submit = button('Сохранить', 'primary', 'submit');
    cancel.addEventListener('click', () => dialog.close());
    foot.append(cancel, submit);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = { d: dateIn.value || todayIso() };
      let hasAny = false;
      for (const [k, inp] of Object.entries(fields)) {
        const raw = inp.value.replace(',', '.').trim();
        if (!raw) continue;
        const num = Number(raw);
        if (!Number.isFinite(num) || num <= 0) {
          err.textContent = 'Проверь числа в полях замеров.';
          err.hidden = false;
          inp.focus();
          return;
        }
        data[k] = Math.round(num * 10) / 10;
        hasAny = true;
      }
      if (!hasAny) {
        err.textContent = 'Укажи вес или хотя бы один обхват.';
        err.hidden = false;
        fields.w.focus();
        return;
      }
      const note = noteIn.value.replace(/\s+/g, ' ').trim();
      if (note) data.x = note;
      await tool.set(`body.${uid()}`, JSON.stringify(data), { now: true });
      st = parseWorkouts(tool.values);
      ui.bodyOpen = true;
      dialog.close();
      toast('Замер сохранён.');
      repaint();
    });
    dialog.showModal();
    fields.w.focus();
  };

  const openTemplateDialog = (existing = null) => {
    if (!existing && st.templates.length >= TPL_MAX) {
      toast(`Шаблонов не больше ${TPL_MAX}.`, 'error');
      return;
    }
    const { dialog, form, body, foot } = customDialog(existing ? 'Редактировать шаблон' : 'Новый шаблон', { wide: true });
    dialog.classList.add('dialog--wk');

    const nameIn = el('input', 'input');
    nameIn.type = 'text';
    nameIn.maxLength = 80;
    nameIn.placeholder = 'Например: Зал · Верх, Пробежка, Йога';
    nameIn.value = existing?.n || '';
    const nameF = el('label', 'field');
    nameF.append(el('span', 'field__label', 'Название шаблона'), nameIn);

    let color = existing?.c || 2;
    const colorWrap = el('div', 'field');
    colorWrap.append(el('span', 'field__label', 'Цвет'));
    const colorRow = el('div', 'wk-colors');
    const colorBtns = [];
    for (let c = 1; c <= COLORS; c += 1) {
      const b = el('button', `wk-col wk-c${c}`);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(c === color));
      b.setAttribute('aria-label', `Цвет ${c}`);
      b.addEventListener('click', () => {
        color = c;
        colorBtns.forEach((x, idx) => x.setAttribute('aria-pressed', String(idx + 1 === color)));
      });
      colorBtns.push(b);
      colorRow.append(b);
    }
    colorWrap.append(colorRow);

    const blocks = (existing?.b || []).map((b) => ({ ...b }));
    const listWrap = el('div', 'wk-tpl-ed');
    const renderRows = () => {
      listWrap.replaceChildren();
      blocks.forEach((b, idx) => {
        const row = el('div', 'wk-tpl-row');
        const exIn = el('input', 'input wk-tpl-row__n');
        exIn.type = 'text';
        exIn.maxLength = 80;
        exIn.placeholder = 'Упражнение или блок';
        exIn.value = b.n || '';
        exIn.addEventListener('input', () => { b.n = exIn.value; });

        const kindSel = el('select', 'input wk-tpl-row__k');
        KIND_ORDER.forEach((k) => {
          const o = el('option', '', KIND_INFO[k].short);
          o.value = k;
          kindSel.append(o);
        });
        kindSel.value = b.k || 'wr';
        kindSel.addEventListener('change', () => {
          b.k = kindSel.value;
          renderRows();
        });

        const setsIn = el('input', 'input wk-tpl-row__s');
        setsIn.type = 'number';
        setsIn.min = '1';
        setsIn.max = '20';
        setsIn.value = String(b.sets || (b.k === 'dt' || b.k === 'tm' ? 1 : 3));
        setsIn.title = 'Подходов';
        setsIn.setAttribute('aria-label', 'Подходов');
        setsIn.addEventListener('input', () => { b.sets = Math.max(1, Math.min(20, Number(setsIn.value) || 1)); });

        const del = el('button', 'wk-ib wk-ib--d');
        del.type = 'button';
        del.setAttribute('aria-label', 'Удалить блок');
        del.append(icon('trash', 'icon--sm'));
        del.addEventListener('click', () => {
          blocks.splice(idx, 1);
          renderRows();
        });

        row.append(exIn, kindSel, setsIn, del);
        listWrap.append(row);
      });
    };
    renderRows();

    const addRowBtn = el('button', 'btn btn--soft btn--sm');
    addRowBtn.type = 'button';
    addRowBtn.append(icon('plus', 'icon--sm'), el('span', '', 'Добавить упражнение'));
    addRowBtn.addEventListener('click', () => {
      if (blocks.length >= BLOCKS_MAX) return;
      blocks.push({ n: '', k: 'wr', sets: 3 });
      renderRows();
      listWrap.lastElementChild?.querySelector('input')?.focus();
    });

    const err = el('p', 'form-msg');
    err.setAttribute('role', 'alert');
    err.hidden = true;
    body.append(nameF, colorWrap, el('span', 'field__label', 'Упражнения и форматы'), listWrap, addRowBtn, err);

    const cancel = button('Отменить');
    const submit = button('Сохранить', 'primary', 'submit');
    cancel.addEventListener('click', () => dialog.close());
    foot.append(cancel, submit);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const n = nameIn.value.replace(/\s+/g, ' ').trim();
      if (!n) {
        err.textContent = 'Введи название шаблона.';
        err.hidden = false;
        nameIn.focus();
        return;
      }
      const cleanBlocks = blocks
        .map((b) => ({
          n: (b.n || '').replace(/\s+/g, ' ').trim(),
          k: b.k || 'wr',
          sets: Math.max(1, Math.min(20, Number(b.sets) || 1)),
          ...(b.s ? { s: b.s } : {}),
          ...(b.w ? { w: b.w } : {}),
          ...(b.p ? { p: b.p } : {}),
          ...(b.t ? { t: b.t } : {}),
          ...(b.d ? { d: b.d } : {}),
        }))
        .filter((b) => b.n);
      const id = existing?.id || uid();
      const order = existing ? existing.o : st.templates.length;
      await tool.set(`tpl.${id}`, JSON.stringify({ n, c: color, o: order, b: cleanBlocks }), { now: true });
      st = parseWorkouts(tool.values);
      dialog.close();
      toast(existing ? 'Шаблон обновлён.' : 'Шаблон создан.');
      repaint();
    });
    dialog.showModal();
    nameIn.focus();
  };

  const openSettingsDialog = () => {
    const { dialog, form, body, foot } = customDialog('Настройки трекера');
    dialog.classList.add('dialog--wk');

    const tabIn = el('input', 'input');
    tabIn.type = 'text';
    tabIn.maxLength = 30;
    tabIn.value = st.tab || DEFAULT_TAB;
    const tabF = el('label', 'field');
    tabF.append(el('span', 'field__label', 'Название вкладки'), tabIn);

    let chosenIcon = st.icon || 'timer';
    const iconWrap = el('div', 'field');
    iconWrap.append(el('span', 'field__label', 'Значок вкладки'), iconPicker(chosenIcon, (name) => { chosenIcon = name; }, 'Значок вкладки'));

    const goalIn = el('input', 'input');
    goalIn.type = 'number';
    goalIn.min = '1';
    goalIn.max = '14';
    goalIn.value = String(st.goal);
    const goalF = el('label', 'field');
    goalF.append(el('span', 'field__label', 'Цель тренировок в неделю'), goalIn);

    const stepSel = el('select', 'input');
    STEPS.forEach((s) => {
      const o = el('option', '', `${s.replace('.', ',')} кг`);
      o.value = s;
      stepSel.append(o);
    });
    stepSel.value = st.step;
    const stepF = el('label', 'field');
    stepF.append(el('span', 'field__label', 'Шаг веса по умолчанию'), stepSel);

    const restSel = el('select', 'input');
    [
      [60, '60 секунд'],
      [90, '90 секунд'],
      [120, '2 минуты'],
    ].forEach(([sec, lbl]) => {
      const o = el('option', '', lbl);
      o.value = String(sec);
      restSel.append(o);
    });
    restSel.value = String(st.rest);
    const restF = el('label', 'field');
    restF.append(el('span', 'field__label', 'Таймер отдыха по умолчанию'), restSel);

    const dangerRow = el('div', 'wk-set-danger');
    const clearBtn = button('Очистить данные', 'ghost');
    clearBtn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Очистить все данные трекера?',
        text: 'Все шаблоны, история тренировок, заморозки и замеры тела на этой вкладке будут удалены.',
        ok: 'Очистить',
        danger: true,
      });
      if (!ok) return;
      await tool.clear();
      draft = null;
      saveDraft(tool.projectId, tool.key, null);
      st = parseWorkouts(tool.values);
      dialog.close();
      toast('Данные трекера очищены.');
      repaint();
    });
    const delBtn = button('Удалить вкладку', 'ghost');
    delBtn.classList.add('is-danger');
    delBtn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: `Удалить вкладку «${st.tab || DEFAULT_TAB}»?`,
        text: 'Вкладка и все её данные будут удалены без возможности вернуть.',
        ok: 'Удалить вкладку',
        danger: true,
      });
      if (!ok) return;
      await tool.deletePage();
      saveDraft(tool.projectId, tool.key, null);
      flash('Вкладка удалена.');
      location.assign(`${config.home}project/${tool.projectId}/`);
    });
    dangerRow.append(clearBtn, delBtn);

    body.append(tabF, iconWrap, goalF, stepF, restF, dangerRow);

    const cancel = button('Отменить');
    const submit = button('Сохранить', 'primary', 'submit');
    cancel.addEventListener('click', () => dialog.close());
    foot.append(cancel, submit);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const tabVal = tabIn.value.replace(/\s+/g, ' ').trim();
      const goalVal = Math.max(1, Math.min(14, Math.round(Number(goalIn.value) || 3)));
      tool.set('cfg.tab', tabVal || null);
      tool.set('cfg.title', tabVal || null);
      tool.set('cfg.icon', chosenIcon === 'timer' ? null : chosenIcon);
      tool.set('cfg.goal', String(goalVal));
      tool.set('cfg.step', stepSel.value);
      tool.set('cfg.rest', restSel.value);
      await tool.flush();
      st = parseWorkouts(tool.values);
      syncHeader();
      dialog.close();
      toast('Настройки сохранены.');
      repaint();
    });
    dialog.showModal();
  };

  tool.main.querySelector('[data-wk-settings]')?.addEventListener('click', openSettingsDialog);

  // ---------- Вкладки контента: Обзор, История, Прогресс, Шаблоны ----------

  const renderOverview = () => {
    const wrap = el('div', 'wk-ov');
    const week = weekSummary(st.workouts, st.freezes, st.goal);

    // Верхняя сводка недели в стиле Календаря.
    const topCard = el('section', 'wk-card wk-week');
    const wLeft = el('div', 'wk-week__ring');
    wLeft.append(weekDonut(week));

    const wMid = el('div', 'wk-week__info');
    const wHead = el('div', 'wk-week__h');
    wHead.append(
      el('h2', 'wk-week__title', week.frozen ? 'Неделя на паузе' : 'Эта неделя'),
      el('span', 'wk-week__streak', `Серия: ${count(week.streak, 'неделя', 'недели', 'недель')}`)
    );
    const wStats = el('p', 'wk-week__meta', `Время за неделю: ${fmtDuration(week.totalMin)} · Цель: ${count(week.goal, 'тренировка', 'тренировки', 'тренировок')}`);

    const strip = el('div', 'wk-days');
    strip.setAttribute('aria-label', 'Дни текущей недели');
    week.days.forEach((d) => {
      const cell = el('div', `wk-day${d.count ? ' is-done' : ''}${d.isToday ? ' is-today' : ''}${week.frozen ? ' is-frozen' : ''}`);
      cell.title = `${dayShort(d.iso)}: ${d.count ? count(d.count, 'тренировка', 'тренировки', 'тренировок') : 'отдых'}`;
      cell.append(el('span', 'wk-day__w', d.wd), el('b', 'wk-day__n', String(d.num)), el('i', 'wk-day__dot'));
      strip.append(cell);
    });
    wMid.append(wHead, wStats, strip);

    const wActs = el('div', 'wk-week__acts');
    const frzBtn = el('button', `btn btn--soft btn--sm${week.frozen ? ' is-frozen' : ''}`);
    frzBtn.type = 'button';
    frzBtn.append(icon('snow', 'icon--sm'), el('span', '', week.frozen ? 'Снять паузу' : 'Пауза недели'));
    frzBtn.addEventListener('click', () => openFreezeDialog(week));

    const planBtn = el('button', 'btn btn--soft btn--sm');
    planBtn.type = 'button';
    planBtn.append(icon('calplus', 'icon--sm'), el('span', '', 'Запланировать'));
    planBtn.addEventListener('click', () => openScheduleDialog());

    wActs.append(planBtn, frzBtn);
    topCard.append(wLeft, wMid, wActs);
    wrap.append(topCard);

    // Быстрый старт тренировки.
    const startSec = el('section', 'wk-sec');
    const sHead = el('div', 'wk-sec__h');
    sHead.append(el('h3', 'wk-sec__t', 'Быстрый старт'));
    const emptyBtn = el('button', 'btn btn--ink btn--sm');
    emptyBtn.type = 'button';
    emptyBtn.append(icon('play', 'icon--sm'), el('span', '', 'Пустая тренировка'));
    emptyBtn.addEventListener('click', () => startSession(createDraftFromTemplate(null, st.step)));
    sHead.append(emptyBtn);
    startSec.append(sHead);

    if (!st.templates.length) {
      const box = el('div', 'wk-card wk-starter');
      box.append(el('p', '', 'Шаблонов пока нет. Создай свой или добавь готовые примеры («Зал · Верх», «Пробежка», «Йога»).'));
      const acts = el('div', 'wk-starter__a');
      const seedBtn = el('button', 'btn btn--soft btn--sm', 'Добавить 3 примера');
      seedBtn.type = 'button';
      seedBtn.addEventListener('click', async () => {
        STARTER_TEMPLATES.forEach((tpl, idx) => {
          tool.set(`tpl.${uid()}`, JSON.stringify({ ...tpl, o: idx }));
        });
        await tool.flush();
        st = parseWorkouts(tool.values);
        toast('Стартовые шаблоны добавлены.');
        repaint();
      });
      const newBtn = el('button', 'btn btn--ghost btn--sm', 'Создать шаблон');
      newBtn.type = 'button';
      newBtn.addEventListener('click', () => openTemplateDialog());
      acts.append(seedBtn, newBtn);
      box.append(acts);
      startSec.append(box);
    } else {
      const grid = el('div', 'wk-tgrid');
      st.templates.forEach((tpl) => {
        const card = el('article', `wk-card wk-tpl wk-c${tpl.c}`);
        const top = el('div', 'wk-tpl__h');
        top.append(el('i', 'wk-sw'), el('b', 'wk-tpl__n', tpl.n));
        const sub = el('p', 'wk-tpl__sub', tpl.b.length ? tpl.b.map((b) => b.n).slice(0, 4).join(' · ') : 'Без упражнений');
        const go = el('button', 'btn btn--soft btn--sm wk-tpl__go');
        go.type = 'button';
        go.append(icon('play', 'icon--sm'), el('span', '', 'Начать'));
        go.addEventListener('click', () => startSession(createDraftFromTemplate(tpl, st.step)));
        card.append(top, sub, go);
        grid.append(card);
      });
      startSec.append(grid);
    }
    wrap.append(startSec);

    // Последние тренировки.
    if (st.workouts.length) {
      const rec = el('section', 'wk-sec');
      const rHead = el('div', 'wk-sec__h');
      rHead.append(el('h3', 'wk-sec__t', 'Последние тренировки'));
      const allLink = el('button', 'btn btn--ghost btn--sm', 'Вся история');
      allLink.type = 'button';
      allLink.addEventListener('click', () => {
        ui.tab = 'history';
        repaint();
      });
      rHead.append(allLink);
      rec.append(rHead);
      const list = el('div', 'wk-hlist');
      st.workouts.slice(0, 3).forEach((w) => list.append(renderWorkoutCard(w)));
      rec.append(list);
      wrap.append(rec);
    }

    return wrap;
  };

  const renderWorkoutCard = (w) => {
    const open = ui.expandedWkt.has(w.id);
    const card = el('article', 'wk-card wk-hist');
    const head = el('div', 'wk-hist__h');
    const info = el('button', 'wk-hist__btn');
    info.type = 'button';
    info.setAttribute('aria-expanded', String(open));

    const titleRow = el('div', 'wk-hist__trow');
    titleRow.append(el('span', 'wk-hist__d', dayShort(w.d)), el('b', 'wk-hist__n', w.n));
    if (w.f && FEEL_INFO[w.f]) titleRow.append(el('span', `wk-feel ${FEEL_INFO[w.f].cls}`, FEEL_INFO[w.f].label));

    const metaParts = [];
    if (w.m) metaParts.push(fmtDuration(w.m));
    const ton = workoutTonnage(w);
    if (ton > 0) metaParts.push(`${fmtNum(ton, 0)} кг`);
    const dist = workoutDistance(w);
    if (dist > 0) metaParts.push(`${fmtNum(dist)} км`);
    metaParts.push(count(w.b.length, 'блок', 'блока', 'блоков'));

    info.append(titleRow, el('span', 'wk-hist__meta', metaParts.join(' · ')));
    info.addEventListener('click', () => {
      if (open) ui.expandedWkt.delete(w.id);
      else ui.expandedWkt.add(w.id);
      repaint();
    });

    const acts = el('div', 'wk-hist__acts');
    const rep = el('button', 'btn btn--soft btn--sm');
    rep.type = 'button';
    rep.append(icon('repeat', 'icon--sm'), el('span', '', 'Повторить'));
    rep.addEventListener('click', () => startSession(createDraftFromWorkout(w, st.step)));

    const del = el('button', 'wk-ib wk-ib--d');
    del.type = 'button';
    del.setAttribute('aria-label', `Удалить тренировку «${w.n}»`);
    del.append(icon('trash', 'icon--sm'));
    del.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: `Удалить тренировку «${w.n}»?`,
        text: `Запись за ${dayShort(w.d)} будет удалена из истории.`,
        ok: 'Удалить',
        danger: true,
      });
      if (!ok) return;
      await tool.set(`wkt.${w.id}`, null, { now: true });
      st = parseWorkouts(tool.values);
      toast('Тренировка удалена.');
      repaint();
    });

    acts.append(rep, del);
    head.append(info, acts);
    card.append(head);

    if (w.g?.length) {
      const tags = el('div', 'wk-tags wk-hist__tags');
      w.g.forEach((t) => tags.append(el('span', 'wk-tag-s', t)));
      card.append(tags);
    }

    if (open) {
      const det = el('div', 'wk-hist__det');
      w.b.forEach((b) => {
        const line = el('div', 'wk-hist__ex');
        line.append(el('b', '', b.n), el('span', 'wk-pill', KIND_INFO[b.k]?.short || b.k));
        const okSets = (b.sets || []).filter((s) => s.ok !== 0);
        let desc = 'нет выполненных подходов';
        if (okSets.length) {
          if (b.k === 'wr') desc = okSets.map((s) => `${fmtNum(s.w)} кг × ${s.r}`).join(' · ');
          else if (b.k === 'rp') desc = okSets.map((s) => `${s.r} повт.`).join(' · ');
          else if (b.k === 'tm') desc = okSets.map((s) => fmtSec(s.t)).join(' · ');
          else desc = okSets.map((s) => `${fmtNum(s.d)} км · ${fmtSec(s.t)}${fmtPace(s.d, s.t) ? ` (${fmtPace(s.d, s.t)})` : ''}`).join(' · ');
        }
        line.append(el('span', 'wk-hist__sets', desc));
        det.append(line);
      });
      if (w.x) det.append(el('p', 'wk-hist__note', w.x));
      card.append(det);
    }

    return card;
  };

  const renderHistory = () => {
    const wrap = el('div', 'wk-hist-view');
    const bar = el('div', 'wk-flt');
    const kinds = [['all', 'Все'], ...KIND_ORDER.map((k) => [k, KIND_INFO[k].short])];
    kinds.forEach(([k, lbl]) => {
      const b = el('button', `wk-chip${ui.filterKind === k ? ' is-on' : ''}`, lbl);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(ui.filterKind === k));
      b.addEventListener('click', () => {
        ui.filterKind = k;
        repaint();
      });
      bar.append(b);
    });
    if (st.templates.length) {
      const sel = el('select', 'input wk-flt__sel');
      sel.setAttribute('aria-label', 'Фильтр по шаблону');
      sel.append(new Option('Все шаблоны', 'all'));
      st.templates.forEach((t) => sel.append(new Option(t.n, t.id)));
      sel.value = ui.filterTpl;
      sel.addEventListener('change', () => {
        ui.filterTpl = sel.value;
        repaint();
      });
      bar.append(sel);
    }
    wrap.append(bar);

    const filtered = st.workouts.filter((w) => {
      if (ui.filterKind !== 'all' && !workoutKinds(w).includes(ui.filterKind)) return false;
      if (ui.filterTpl !== 'all' && w.tpl !== ui.filterTpl) return false;
      return true;
    });

    if (!filtered.length) {
      wrap.append(el('p', 'wk-empty-note', st.workouts.length ? 'По выбранному фильтру тренировок нет.' : 'История пуста — заверши первую тренировку на вкладке «Обзор».'));
    } else {
      const list = el('div', 'wk-hlist');
      filtered.forEach((w) => list.append(renderWorkoutCard(w)));
      wrap.append(list);
    }
    return wrap;
  };

  const renderProgress = () => {
    const wrap = el('div', 'wk-prog');
    const card = el('section', 'wk-card wk-pcard');

    const ctrl = el('div', 'wk-pctrl');
    const pSeg = el('div', 'wk-seg');
    pSeg.setAttribute('role', 'group');
    pSeg.setAttribute('aria-label', 'Период');
    PERIODS.forEach(([id, lbl]) => {
      const b = el('button', 'wk-seg__b', lbl);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(ui.period === id));
      b.addEventListener('click', () => {
        ui.period = id;
        ui.chartPoint = -1;
        repaint();
      });
      pSeg.append(b);
    });

    const mSeg = el('div', 'wk-seg');
    mSeg.setAttribute('role', 'group');
    mSeg.setAttribute('aria-label', 'Метрика');
    METRICS.forEach(([id, lbl]) => {
      const b = el('button', 'wk-seg__b', lbl);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(ui.metric === id));
      b.addEventListener('click', () => {
        ui.metric = id;
        ui.chartPoint = -1;
        repaint();
      });
      mSeg.append(b);
    });
    ctrl.append(pSeg, mSeg);
    card.append(ctrl);

    const wrExercises = exerciseCatalog(st.workouts, st.templates).filter((e) => e.kind === 'wr');
    if (ui.metric === 'maxWeight' || ui.metric === 'tonnage') {
      if (wrExercises.length) {
        if (!ui.exercise || !wrExercises.some((e) => e.name === ui.exercise)) {
          ui.exercise = wrExercises[0].name;
        }
        const exRow = el('label', 'wk-ex-pick');
        exRow.append(el('span', 'field__label', 'Упражнение'));
        const sel = el('select', 'input');
        sel.append(new Option('Все упражнения (общий)', ''));
        wrExercises.forEach((e) => sel.append(new Option(e.name, e.name)));
        sel.value = ui.exercise;
        sel.addEventListener('change', () => {
          ui.exercise = sel.value;
          ui.chartPoint = -1;
          repaint();
        });
        exRow.append(sel);
        card.append(exRow);
      }
    }

    const series = progressSeries(st.workouts, {
      period: ui.period,
      metric: ui.metric,
      exercise: ui.exercise,
    });
    card.append(
      progressChart(series, {
        selectedIdx: ui.chartPoint,
        onSelect: (idx) => {
          ui.chartPoint = idx;
          repaint();
        },
        ariaLabel: 'График прогресса тренировок',
      })
    );
    wrap.append(card);

    wrap.append(
      renderBodySection(st.body, {
        open: ui.bodyOpen,
        period: ui.period,
        selectedIdx: ui.bodyPoint,
        onToggle: () => {
          ui.bodyOpen = !ui.bodyOpen;
          repaint();
        },
        onAdd: openBodyDialog,
        onSelectPoint: (idx) => {
          ui.bodyPoint = idx;
          repaint();
        },
        onDelete: async (item) => {
          await tool.set(`body.${item.id}`, null, { now: true });
          st = parseWorkouts(tool.values);
          toast('Замер удалён.');
          repaint();
        },
      })
    );

    return wrap;
  };

  const renderTemplates = () => {
    const wrap = el('div', 'wk-tpls');
    const head = el('div', 'wk-sec__h');
    head.append(el('h3', 'wk-sec__t', `Шаблоны (${st.templates.length})`));
    const addBtn = el('button', 'btn btn--ink btn--sm');
    addBtn.type = 'button';
    addBtn.append(icon('plus', 'icon--sm'), el('span', '', 'Новый шаблон'));
    addBtn.addEventListener('click', () => openTemplateDialog());
    head.append(addBtn);
    wrap.append(head);

    if (!st.templates.length) {
      wrap.append(el('p', 'wk-empty-note', 'Создай шаблон для частых тренировок (например, «Зал · Верх», «Пробежка», «Йога»). В одном шаблоне можно смешивать любые форматы.'));
      return wrap;
    }

    const list = el('div', 'wk-tlist');
    st.templates.forEach((tpl) => {
      const card = el('article', `wk-card wk-titem wk-c${tpl.c}`);
      const main = el('div', 'wk-titem__m');
      const top = el('div', 'wk-tpl__h');
      top.append(el('i', 'wk-sw'), el('b', 'wk-tpl__n', tpl.n));
      const exList = el('ul', 'wk-titem__ex');
      tpl.b.forEach((b) => {
        const li = el('li');
        li.append(el('span', '', b.n), el('span', 'wk-pill', `${KIND_INFO[b.k]?.short || b.k}${b.sets > 1 ? ` · ${b.sets}` : ''}`));
        exList.append(li);
      });
      main.append(top, exList);

      const acts = el('div', 'wk-titem__a');
      const go = el('button', 'btn btn--ink btn--sm');
      go.type = 'button';
      go.append(icon('play', 'icon--sm'), el('span', '', 'Начать'));
      go.addEventListener('click', () => startSession(createDraftFromTemplate(tpl, st.step)));

      const plan = el('button', 'btn btn--soft btn--sm');
      plan.type = 'button';
      plan.append(icon('calplus', 'icon--sm'), el('span', '', 'В календарь'));
      plan.addEventListener('click', () => openScheduleDialog(`Тренировка: ${tpl.n}`));

      const edit = el('button', 'wk-ib');
      edit.type = 'button';
      edit.setAttribute('aria-label', `Редактировать шаблон «${tpl.n}»`);
      edit.append(icon('pencil', 'icon--sm'));
      edit.addEventListener('click', () => openTemplateDialog(tpl));

      const del = el('button', 'wk-ib wk-ib--d');
      del.type = 'button';
      del.setAttribute('aria-label', `Удалить шаблон «${tpl.n}»`);
      del.append(icon('trash', 'icon--sm'));
      del.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: `Удалить шаблон «${tpl.n}»?`,
          text: 'История прошлых тренировок по этому шаблону останется.',
          ok: 'Удалить',
          danger: true,
        });
        if (!ok) return;
        await tool.set(`tpl.${tpl.id}`, null, { now: true });
        st = parseWorkouts(tool.values);
        toast('Шаблон удалён.');
        repaint();
      });

      acts.append(go, plan, edit, del);
      card.append(main, acts);
      list.append(card);
    });
    wrap.append(list);
    return wrap;
  };

  // ---------- Основной рендер ----------

  const repaint = () => {
    root.replaceChildren();
    if (ui.activeOpen && draft) {
      renderActiveSession(root, {
        draft,
        state: st,
        restState,
        catalog: exerciseCatalog(st.workouts, st.templates),
        onChange: (shouldRedraw) => {
          saveDraft(tool.projectId, tool.key, draft);
          if (shouldRedraw) repaint();
        },
        onFinish: finishSession,
        onDiscard: () => {
          stopRestTimer();
          draft = null;
          saveDraft(tool.projectId, tool.key, null);
          ui.activeOpen = false;
          repaint();
        },
        onBack: () => {
          ui.activeOpen = false;
          repaint();
        },
        onRestAction: handleRestAction,
      });
      return;
    }

    // Плашка незавершённой тренировки (если пользователь свернул активную сессию или перезагрузил страницу).
    if (draft) {
      const banner = el('div', 'wk-draft-bar');
      banner.append(
        el('span', 'wk-draft-bar__t', `Идёт тренировка: ${draft.n || 'Без названия'}`),
        (() => {
          const b = el('button', 'btn btn--ink btn--sm', 'Продолжить');
          b.type = 'button';
          b.addEventListener('click', () => {
            ui.activeOpen = true;
            repaint();
          });
          return b;
        })()
      );
      root.append(banner);
    }

    // Внутренние вкладки раздела.
    const nav = el('div', 'wk-tabs');
    nav.setAttribute('role', 'tablist');
    nav.setAttribute('aria-label', 'Разделы трекера');
    TABS.forEach(([id, label]) => {
      const b = el('button', 'wk-tab', label);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(ui.tab === id));
      b.addEventListener('click', () => {
        ui.tab = id;
        repaint();
      });
      nav.append(b);
    });
    root.append(nav);

    const body = el('div', 'wk-body-wrap');
    if (ui.tab === 'overview') body.append(renderOverview());
    else if (ui.tab === 'history') body.append(renderHistory());
    else if (ui.tab === 'progress') body.append(renderProgress());
    else body.append(renderTemplates());
    root.append(body);
  };

  tool.onChange(() => {
    st = parseWorkouts(tool.values);
    syncHeader();
    if (!ui.activeOpen) repaint();
  });

  repaint();
}
