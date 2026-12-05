// Экран активной тренировки: запись одной рукой с телефона, степперы «− / +», подсказка прошлой тренировки,
// мягкий бейдж PR, компактный таймер отдыха, автосохранение черновика в localStorage и экран завершения.
import { el, icon } from '../text.js';
import { customDialog, confirmDialog, button } from '../dialog.js';
import {
  BLOCKS_MAX,
  FEEL_INFO,
  FEEL_ORDER,
  KIND_INFO,
  KIND_ORDER,
  PRESET_TAGS,
  SETS_MAX,
  STEPS,
  TAGS_MAX,
  exerciseBest,
  fmtNum,
  fmtPace,
  fmtSec,
  isSetPr,
  lastExerciseHint,
  todayIso,
  uid,
} from './workouts-lib.js';

export function draftStorageKey(projectId, toolKey) {
  return `office.wkt.draft.${projectId}.${toolKey}`;
}

export function loadDraft(projectId, toolKey) {
  try {
    const raw = localStorage.getItem(draftStorageKey(projectId, toolKey));
    if (!raw) return null;
    const obj = JSON.parse(raw);
    return obj && typeof obj === 'object' && Array.isArray(obj.b) ? obj : null;
  } catch {
    return null;
  }
}

export function saveDraft(projectId, toolKey, draft) {
  try {
    if (!draft) localStorage.removeItem(draftStorageKey(projectId, toolKey));
    else localStorage.setItem(draftStorageKey(projectId, toolKey), JSON.stringify(draft));
  } catch {
    // localStorage может быть недоступен в приватном режиме
  }
}

function defaultSetFor(kind, prevSet, tplBlock) {
  if (kind === 'wr') {
    return {
      w: prevSet ? Number(prevSet.w) || 0 : Number(tplBlock?.w) || 0,
      r: prevSet ? Number(prevSet.r) || 10 : Number(tplBlock?.p) || 10,
      ok: 0,
    };
  }
  if (kind === 'rp') {
    return { r: prevSet ? Number(prevSet.r) || 10 : Number(tplBlock?.p) || 10, ok: 0 };
  }
  if (kind === 'tm') {
    return { t: prevSet ? Number(prevSet.t) || 60 : Number(tplBlock?.t) || 60, ok: 0 };
  }
  return {
    d: prevSet ? Number(prevSet.d) || 5 : Number(tplBlock?.d) || 5,
    t: prevSet ? Number(prevSet.t) || 1800 : Number(tplBlock?.t) || 1800,
    ok: 0,
  };
}

export function createDraftFromTemplate(tpl, defaultStep) {
  const blocks = (tpl?.b || []).map((b) => {
    const count = Math.max(1, Math.min(20, Number(b.sets) || 1));
    const sets = [];
    for (let i = 0; i < count; i += 1) sets.push(defaultSetFor(b.k, null, b));
    return {
      id: uid(),
      n: b.n,
      k: b.k,
      s: b.s || defaultStep,
      r: b.r || 0,
      sets,
    };
  });
  return {
    startedAt: Date.now(),
    d: todayIso(),
    n: tpl ? tpl.n : 'Тренировка',
    tpl: tpl ? tpl.id : '',
    f: 'norm',
    g: [],
    x: '',
    b: blocks,
  };
}

export function createDraftFromWorkout(wkt, defaultStep) {
  return {
    startedAt: Date.now(),
    d: todayIso(),
    n: wkt.n,
    tpl: wkt.tpl || '',
    f: 'norm',
    g: [],
    x: '',
    b: (wkt.b || []).map((b) => ({
      id: uid(),
      n: b.n,
      k: b.k,
      s: b.s || defaultStep,
      sets: (b.sets || []).map((s) => ({ ...s, ok: 0 })),
    })),
  };
}

function stepper({ value, step, min = 0, max = 999, unit = '', decimals = 2, label, onChange }) {
  const wrap = el('div', 'wk-step');
  const minus = el('button', 'wk-step__btn', '−');
  minus.type = 'button';
  minus.setAttribute('aria-label', `${label}: уменьшить на ${step}`);
  const inp = el('input', 'wk-step__in');
  inp.type = 'text';
  inp.inputMode = decimals > 0 ? 'decimal' : 'numeric';
  inp.autocomplete = 'off';
  inp.setAttribute('aria-label', label);
  inp.value = fmtNum(value, decimals);
  const plus = el('button', 'wk-step__btn', '+');
  plus.type = 'button';
  plus.setAttribute('aria-label', `${label}: увеличить на ${step}`);

  const apply = (next) => {
    const clamped = Math.max(min, Math.min(max, Math.round(next * 10 ** decimals) / 10 ** decimals));
    inp.value = fmtNum(clamped, decimals);
    onChange(clamped);
  };
  minus.addEventListener('click', () => apply((Number(value) || 0) - step));
  plus.addEventListener('click', () => apply((Number(value) || 0) + step));
  inp.addEventListener('change', () => {
    const parsed = Number(inp.value.replace(',', '.').trim());
    if (Number.isFinite(parsed)) apply(parsed);
    else inp.value = fmtNum(value, decimals);
  });

  wrap.append(minus, inp);
  if (unit) wrap.append(el('span', 'wk-step__u', unit));
  wrap.append(plus);
  return wrap;
}

function addExerciseDialog(defaultStep, catalog, onAdd) {
  const { dialog, form, body, foot } = customDialog('Добавить упражнение');
  dialog.classList.add('dialog--wk');

  const nameField = el('label', 'field');
  nameField.append(el('span', 'field__label', 'Название'));
  const nameIn = el('input', 'input');
  nameIn.type = 'text';
  nameIn.maxLength = 80;
  nameIn.autocomplete = 'off';
  nameIn.placeholder = 'Например: Приседания, Планка, Бег';
  nameIn.setAttribute('list', 'wk-ex-datalist');
  nameField.append(nameIn);

  const dl = el('datalist');
  dl.id = 'wk-ex-datalist';
  catalog.slice(0, 60).forEach((c) => {
    const opt = el('option');
    opt.value = c.name;
    dl.append(opt);
  });

  const kindWrap = el('div', 'field');
  kindWrap.append(el('span', 'field__label', 'Формат учёта'));
  const kindSeg = el('div', 'wk-kinds');
  kindSeg.setAttribute('role', 'radiogroup');
  let kind = 'wr';
  const kindBtns = KIND_ORDER.map((k) => {
    const b = el('button', 'wk-kind', KIND_INFO[k].label);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(k === kind));
    b.addEventListener('click', () => {
      kind = k;
      kindBtns.forEach((x, idx) => x.setAttribute('aria-checked', String(KIND_ORDER[idx] === kind)));
    });
    kindSeg.append(b);
    return b;
  });
  kindWrap.append(kindSeg);

  nameIn.addEventListener('change', () => {
    const found = catalog.find((c) => c.name.toLowerCase() === nameIn.value.trim().toLowerCase());
    if (found) {
      kind = found.kind;
      kindBtns.forEach((x, idx) => x.setAttribute('aria-checked', String(KIND_ORDER[idx] === kind)));
    }
  });

  const err = el('p', 'form-msg');
  err.setAttribute('role', 'alert');
  err.hidden = true;
  body.append(nameField, dl, kindWrap, err);

  const cancel = button('Отменить');
  const submit = button('Добавить', 'primary', 'submit');
  cancel.addEventListener('click', () => dialog.close());
  foot.append(cancel, submit);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const n = nameIn.value.replace(/\s+/g, ' ').trim();
    if (!n) {
      err.textContent = 'Введи название упражнения.';
      err.hidden = false;
      nameIn.focus();
      return;
    }
    onAdd({
      id: uid(),
      n,
      k: kind,
      s: defaultStep,
      sets: [defaultSetFor(kind, null, null)],
    });
    dialog.close();
  });

  dialog.showModal();
  nameIn.focus();
}

// Контроллер активной тренировки: рендерит экран, ведёт таймер сессии и таймер отдыха, автосохраняет черновик.
export function renderActiveSession(host, { draft, state, restState, onChange, onFinish, onDiscard, onBack, onRestAction, catalog }) {
  host.replaceChildren();
  const root = el('div', 'wk-act');

  // Верхняя строка: назад, редактируемое название, живой таймер сессии, завершить.
  const head = el('div', 'wk-act__head');
  const back = el('button', 'btn btn--ghost btn--sm');
  back.type = 'button';
  back.append(icon('chev-left', 'icon--sm'), el('span', '', 'К обзору'));
  back.addEventListener('click', onBack);

  const titleIn = el('input', 'wk-act__title');
  titleIn.type = 'text';
  titleIn.maxLength = 80;
  titleIn.value = draft.n;
  titleIn.setAttribute('aria-label', 'Название тренировки');
  titleIn.addEventListener('input', () => {
    draft.n = titleIn.value;
    onChange(false);
  });

  const elapsedMin = Math.max(0, Math.round((Date.now() - (draft.startedAt || Date.now())) / 60000));
  const timerBadge = el('span', 'wk-act__elapsed', `${elapsedMin} мин`);
  timerBadge.dataset.wkElapsed = '1';

  const doneCount = draft.b.reduce((acc, b) => acc + b.sets.filter((s) => s.ok === 1).length, 0);
  const allCount = draft.b.reduce((acc, b) => acc + b.sets.length, 0);
  const progressPill = el('span', 'wk-act__prog', `${doneCount}/${allCount}`);

  head.append(back, titleIn, progressPill, timerBadge);
  root.append(head);

  // Компактный липкий таймер отдыха (опциональный, 60 / 90 сек, +15с, сброс).
  const restBar = el('div', `wk-rest${restState.left > 0 ? ' is-on' : ''}`);
  const restTitle = el('span', 'wk-rest__t');
  restTitle.append(icon('timer', 'icon--sm'), el('b', 'wk-rest__val', restState.left > 0 ? fmtSec(restState.left) : 'Отдых'));
  restTitle.dataset.wkRestVal = '1';
  const restBtns = el('div', 'wk-rest__btns');
  [
    ['60 с', () => onRestAction('start', 60)],
    ['90 с', () => onRestAction('start', 90)],
    ['+15 с', () => onRestAction('add', 15)],
    ['Сброс', () => onRestAction('reset', 0)],
  ].forEach(([lbl, fn]) => {
    const b = el('button', 'wk-rest__b', lbl);
    b.type = 'button';
    b.addEventListener('click', fn);
    restBtns.append(b);
  });
  restBar.append(restTitle, restBtns);
  root.append(restBar);

  // Список блоков-упражнений.
  const blocksWrap = el('div', 'wk-blocks');
  if (!draft.b.length) {
    blocksWrap.append(el('p', 'wk-empty-note', 'Упражнений пока нет. Нажми «+ Упражнение», чтобы начать.'));
  }

  draft.b.forEach((blk, bIdx) => {
    const card = el('article', 'wk-card wk-ex');
    const exHead = el('div', 'wk-ex__h');
    const exInfo = el('div', 'wk-ex__info');
    const exName = el('h3', 'wk-ex__name', blk.n);
    const kindTag = el('span', 'wk-pill', KIND_INFO[blk.k]?.short || blk.k);
    exInfo.append(exName, kindTag);

    const exActs = el('div', 'wk-ex__acts');
    if (blk.k === 'wr') {
      const stepSel = el('select', 'wk-step-sel');
      stepSel.setAttribute('aria-label', 'Шаг веса, кг');
      STEPS.forEach((s) => {
        const o = el('option', '', `±${s.replace('.', ',')} кг`);
        o.value = s;
        stepSel.append(o);
      });
      stepSel.value = blk.s || state.step;
      stepSel.addEventListener('change', () => {
        blk.s = stepSel.value;
        onChange(true);
      });
      exActs.append(stepSel);
    }
    const delEx = el('button', 'wk-ib wk-ib--d');
    delEx.type = 'button';
    delEx.setAttribute('aria-label', `Удалить упражнение «${blk.n}»`);
    delEx.append(icon('trash', 'icon--sm'));
    delEx.addEventListener('click', () => {
      draft.b.splice(bIdx, 1);
      onChange(true);
    });
    exActs.append(delEx);
    exHead.append(exInfo, exActs);
    card.append(exHead);

    // Подсказка прошлой тренировки.
    const hint = lastExerciseHint(state.workouts, blk.n, blk.k);
    if (hint) card.append(el('p', 'wk-ex__prev', hint));

    const prevBest = exerciseBest(state.workouts, blk.n, blk.k);

    // Подходы.
    const setsList = el('div', 'wk-sets');
    const weightStep = Number(blk.s || state.step) || 2.5;

    blk.sets.forEach((s, sIdx) => {
      const pr = isSetPr(blk.k, s, prevBest);
      const row = el('div', `wk-set${s.ok ? ' is-done' : ''}${pr ? ' is-pr' : ''}`);
      row.append(el('span', 'wk-set__n', String(sIdx + 1)));

      const ctrls = el('div', 'wk-set__ctrls');
      if (blk.k === 'wr') {
        ctrls.append(
          stepper({
            value: s.w ?? 0,
            step: weightStep,
            min: 0,
            max: 999,
            unit: 'кг',
            decimals: 2,
            label: `Подход ${sIdx + 1}, вес`,
            onChange: (val) => {
              s.w = val;
              onChange(true);
            },
          }),
          stepper({
            value: s.r ?? 0,
            step: 1,
            min: 0,
            max: 999,
            unit: 'повт.',
            decimals: 0,
            label: `Подход ${sIdx + 1}, повторения`,
            onChange: (val) => {
              s.r = val;
              onChange(true);
            },
          })
        );
      } else if (blk.k === 'rp') {
        ctrls.append(
          stepper({
            value: s.r ?? 0,
            step: 1,
            min: 0,
            max: 999,
            unit: 'повт.',
            decimals: 0,
            label: `Подход ${sIdx + 1}, повторения`,
            onChange: (val) => {
              s.r = val;
              onChange(true);
            },
          })
        );
      } else if (blk.k === 'tm') {
        ctrls.append(
          stepper({
            value: s.t ?? 60,
            step: 15,
            min: 0,
            max: 86400,
            unit: 'сек',
            decimals: 0,
            label: `Подход ${sIdx + 1}, секунды`,
            onChange: (val) => {
              s.t = val;
              onChange(true);
            },
          }),
          el('span', 'wk-set__meta', fmtSec(s.t ?? 0))
        );
      } else {
        // dt: дистанция (км) + время (мин) с авторасчётом темпа.
        const mins = Math.round(((s.t ?? 0) / 60) * 10) / 10;
        ctrls.append(
          stepper({
            value: s.d ?? 0,
            step: 0.5,
            min: 0,
            max: 500,
            unit: 'км',
            decimals: 2,
            label: `Подход ${sIdx + 1}, дистанция`,
            onChange: (val) => {
              s.d = val;
              onChange(true);
            },
          }),
          stepper({
            value: mins,
            step: 1,
            min: 0,
            max: 1440,
            unit: 'мин',
            decimals: 1,
            label: `Подход ${sIdx + 1}, время в минутах`,
            onChange: (val) => {
              s.t = Math.round(val * 60);
              onChange(true);
            },
          })
        );
        const pace = fmtPace(s.d, s.t);
        if (pace) ctrls.append(el('span', 'wk-set__meta wk-set__pace', pace));
      }

      row.append(ctrls);

      const right = el('div', 'wk-set__end');
      if (pr) right.append(el('span', 'wk-pr', 'PR'));

      const okBtn = el('button', `wk-ok${s.ok ? ' is-on' : ''}`);
      okBtn.type = 'button';
      okBtn.setAttribute('aria-pressed', String(Boolean(s.ok)));
      okBtn.setAttribute('aria-label', s.ok ? `Снять отметку подхода ${sIdx + 1}` : `Отметить подход ${sIdx + 1} выполненным`);
      okBtn.append(icon('check', 'icon--sm'));
      okBtn.addEventListener('click', () => {
        s.ok = s.ok ? 0 : 1;
        if (s.ok && state.rest > 0) onRestAction('auto', blk.r || state.rest);
        onChange(true);
      });

      const delSet = el('button', 'wk-ib wk-set__del');
      delSet.type = 'button';
      delSet.setAttribute('aria-label', `Удалить подход ${sIdx + 1}`);
      delSet.append(icon('x', 'icon--sm'));
      delSet.addEventListener('click', () => {
        blk.sets.splice(sIdx, 1);
        onChange(true);
      });

      right.append(okBtn, delSet);
      row.append(right);
      setsList.append(row);
    });

    card.append(setsList);

    if (blk.sets.length < SETS_MAX) {
      const addSet = el('button', 'wk-add-set');
      addSet.type = 'button';
      addSet.append(icon('plus', 'icon--sm'), el('span', '', 'Подход'));
      addSet.addEventListener('click', () => {
        const last = blk.sets[blk.sets.length - 1] || null;
        blk.sets.push(defaultSetFor(blk.k, last, null));
        onChange(true);
      });
      card.append(addSet);
    }

    blocksWrap.append(card);
  });

  root.append(blocksWrap);

  if (draft.b.length < BLOCKS_MAX) {
    const addEx = el('button', 'btn btn--soft wk-add-ex');
    addEx.type = 'button';
    addEx.append(icon('plus', 'icon--sm'), el('span', '', 'Упражнение'));
    addEx.addEventListener('click', () => {
      addExerciseDialog(state.step, catalog, (newBlock) => {
        draft.b.push(newBlock);
        onChange(true);
      });
    });
    root.append(addEx);
  }

  // Блок завершения: самочувствие, теги сессии, заметка и кнопки «Завершить» / «Отменить».
  const fin = el('section', 'wk-card wk-fin');
  fin.append(el('h3', 'wk-fin__h', 'Итоги тренировки'));

  const feelRow = el('div', 'wk-fin__row');
  feelRow.append(el('span', 'field__label', 'Самочувствие'));
  const feelSeg = el('div', 'wk-seg');
  feelSeg.setAttribute('role', 'radiogroup');
  feelSeg.setAttribute('aria-label', 'Самочувствие');
  FEEL_ORDER.forEach((fKey) => {
    const b = el('button', `wk-seg__b ${FEEL_INFO[fKey].cls}`, FEEL_INFO[fKey].label);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(draft.f === fKey));
    b.addEventListener('click', () => {
      draft.f = fKey;
      onChange(true);
    });
    feelSeg.append(b);
  });
  feelRow.append(feelSeg);
  fin.append(feelRow);

  // Теги сессии.
  const tagsRow = el('div', 'wk-fin__row');
  tagsRow.append(el('span', 'field__label', 'Теги сессии'));
  const tagsBox = el('div', 'wk-tags');
  const allTags = [...new Set([...PRESET_TAGS, ...(draft.g || [])])];
  allTags.forEach((t) => {
    const on = (draft.g || []).includes(t);
    const chip = el('button', `wk-tag${on ? ' is-on' : ''}`, t);
    chip.type = 'button';
    chip.setAttribute('aria-pressed', String(on));
    chip.addEventListener('click', () => {
      if (on) draft.g = draft.g.filter((x) => x !== t);
      else if (draft.g.length < TAGS_MAX) draft.g = [...draft.g, t];
      onChange(true);
    });
    tagsBox.append(chip);
  });
  const tagAdd = el('input', 'input wk-tag-in');
  tagAdd.type = 'text';
  tagAdd.maxLength = 30;
  tagAdd.placeholder = '+ свой тег (Enter)';
  tagAdd.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const val = tagAdd.value.replace(/\s+/g, ' ').trim();
    if (!val || draft.g.length >= TAGS_MAX) return;
    if (!draft.g.some((x) => x.toLowerCase() === val.toLowerCase())) {
      draft.g = [...draft.g, val];
      onChange(true);
    }
    tagAdd.value = '';
  });
  tagsRow.append(tagsBox, tagAdd);
  fin.append(tagsRow);

  // Заметка.
  const noteField = el('label', 'field');
  noteField.append(el('span', 'field__label', 'Заметка'));
  const noteIn = el('textarea', 'input wk-fin__note');
  noteIn.rows = 2;
  noteIn.maxLength = 1000;
  noteIn.placeholder = 'Ощущения, техника, что учесть в следующий раз…';
  noteIn.value = draft.x || '';
  noteIn.addEventListener('input', () => {
    draft.x = noteIn.value;
    onChange(false);
  });
  noteField.append(noteIn);
  fin.append(noteField);

  const finActs = el('div', 'wk-fin__acts');
  const saveBtn = el('button', 'btn btn--ink wk-fin__save', 'Завершить и сохранить');
  saveBtn.type = 'button';
  saveBtn.addEventListener('click', () => onFinish());

  const cancelBtn = el('button', 'btn btn--ghost', 'Отменить тренировку');
  cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Отменить активную тренировку?',
      text: 'Черновик этой тренировки будет удалён без сохранения в историю.',
      ok: 'Удалить черновик',
      danger: true,
    });
    if (ok) onDiscard();
  });

  finActs.append(saveBtn, cancelBtn);
  fin.append(finActs);
  root.append(fin);

  host.append(root);
}
