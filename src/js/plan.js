import { api, config } from './api.js';
import { toast, flash } from './toast.js';
import { confirmDialog } from './dialog.js';
import Sortable from 'sortablejs/modular/sortable.core.esm.js';
import { editTitle } from './edit.js';
import { el, count, icon, line } from './text.js';
import * as P from './plan-sort.js';

const DRAFT = 'office-plan-draft';

function loadDraft() {
  try {
    const raw = localStorage.getItem(DRAFT);
    return raw ? P.parseDraft(raw) : null;
  } catch {
    return null;
  }
}

function saveDraft(text, ans) {
  try {
    localStorage.setItem(DRAFT, P.serializeDraft(text, ans));
  } catch {
    // Память недоступна: мастер работает до закрытия страницы.
  }
}

function clearDraft() {
  try {
    localStorage.removeItem(DRAFT);
  } catch {
    // Память недоступна.
  }
}

export function initPlan() {
  const root = document.querySelector('[data-plan]');
  if (!root) return;
  initList(root);
  initWizard(root);
}

// ---------- Список плана ----------

function initList(root) {
  const mainList = root.querySelector('[data-plan-main]');
  const lateList = root.querySelector('[data-plan-late]');
  const rows = (list) => [...list.querySelectorAll(':scope > [data-plan-item]')];
  const idOf = (item) => Number(item.dataset.planItem);

  const refresh = () => {
    const mainN = rows(mainList).length;
    const lateN = rows(lateList).length;
    const done = root.querySelectorAll('[data-plan-item][data-done]').length;
    root.querySelector('[data-plan-count="main"]').textContent = String(mainN);
    root.querySelector('[data-plan-count="late"]').textContent = String(lateN);
    root.querySelector('[data-plan-empty-all]').hidden = mainN + lateN > 0;
    root.querySelector('[data-plan-empty-main]').hidden = !(mainN === 0 && lateN > 0);
    root.querySelector('[data-plan-late-block]').hidden = lateN === 0;
    root.querySelector('[data-plan-done-count]').textContent = String(done);
    root.querySelector('[data-plan-clear]').hidden = done === 0;
  };

  const lateBlock = root.querySelector('[data-plan-late-block]');
  const isLate = (item) => item.dataset.sector === 'drop';
  const label = (item, title) => {
    const move = isLate(item) ? 'Вернуть в работу' : 'Отложить';
    item.querySelector('[data-plan-done]').setAttribute('aria-label', `Сделано: ${title}`);
    item.querySelector('[data-plan-grip]').setAttribute('aria-label', `Порядок: ${title}`);
    item.querySelector('[data-plan-delete]').setAttribute('aria-label', `Убрать из плана: ${title}`);
    item.querySelector('[data-plan-step-add]').setAttribute('aria-label', `Добавить шаг: ${title}`);
    const button = item.querySelector('[data-plan-move]');
    button.setAttribute('aria-label', `${move}: ${title}`);
    button.title = move;
  };

  // Сектор дела: подпись, кнопка переноса и значок. «Отложить» ставит «Можно отложить», возврат — «Запланировать».
  const applySector = (item, sector) => {
    item.dataset.sector = sector;
    item.querySelector('.pitem__sector').textContent = P.SECTORS[sector] ?? '';
    item.querySelector('[data-plan-move] use').setAttribute('href', `#i-${sector === 'drop' ? 'arrow-up-right' : 'clock'}`);
    label(item, item.querySelector('[data-plan-title]').textContent);
  };

  const bindStep = (step) => {
    const text = step.querySelector('[data-plan-step-text]');
    editTitle(text, async (value) => {
      const saved = await api(`/plan-steps/${step.dataset.planStep}`, { method: 'PATCH', body: { text: value } });
      stepLabels(step, saved.text);
      return saved.text;
    }, { max: P.STEP_MAX });
    text.title = 'Нажми, чтобы изменить';
  };

  const stepLabels = (step, text) => {
    step.querySelector('[data-plan-step-done]').setAttribute('aria-label', `Шаг: ${text}`);
    step.querySelector('[data-plan-step-grip]').setAttribute('aria-label', `Порядок шага: ${text}`);
    step.querySelector('[data-plan-step-delete]').setAttribute('aria-label', `Убрать шаг: ${text}`);
  };

  const buildStep = (data) => {
    const step = el('li', 'row pstep');
    step.dataset.planStep = String(data.id);
    const grip = el('button', 'icon-btn icon-btn--sm pstep__grip');
    grip.type = 'button';
    grip.dataset.planStepGrip = '';
    grip.title = 'Перетащить. Alt + ↑ / ↓ — порядок';
    grip.append(icon('grip', 'icon--sm'));
    const box = el('input', 'check');
    box.type = 'checkbox';
    box.dataset.planStepDone = '';
    box.checked = Boolean(data.done);
    step.toggleAttribute('data-done', Boolean(data.done));
    const text = el('span', 'row__text', data.text);
    text.dataset.planStepText = '';
    const del = el('button', 'icon-btn icon-btn--sm');
    del.type = 'button';
    del.dataset.planStepDelete = '';
    del.title = 'Убрать шаг';
    del.append(icon('trash'));
    step.append(grip, box, text, del);
    stepLabels(step, data.text);
    bindStep(step);
    return step;
  };

  // Порядок дел и шагов: запросы идут по общей очереди, при ошибке всё возвращается на место.
  let saving = Promise.resolve();
  // Порядок шагов: в пределах одного дела.
  const stepRows = (item) => [...item.querySelectorAll('[data-plan-steps] > [data-plan-step]')];
  const saveSteps = (item, undo) => {
    saving = saving.then(async () => {
      try {
        await api(`/plan/${idOf(item)}/steps/reorder`, { method: 'POST', body: { ids: stepRows(item).map((n) => Number(n.dataset.planStep)) } });
      } catch (err) {
        undo();
        toast(err.message, 'error');
      }
    });
  };

  const sortSteps = (item) => {
    const list = item.querySelector('[data-plan-steps]');
    let next = null;
    Sortable.create(list, {
      draggable: '[data-plan-step]',
      handle: '[data-plan-step-grip]',
      animation: 180,
      ghostClass: 'is-ghost',
      dragClass: 'is-drag',
      fallbackOnBody: true,
      delay: 200,
      delayOnTouchOnly: true,
      touchStartThreshold: 8,
      onStart: (e) => { next = e.item.nextElementSibling; },
      onEnd: (e) => {
        if (e.oldIndex === e.newIndex) return;
        const before = next;
        saveSteps(item, () => list.insertBefore(e.item, before));
      },
    });
  };

  const bindRow = (item) => {
    item.querySelectorAll('[data-plan-step]').forEach(bindStep);
    sortSteps(item);
    editTitle(item.querySelector('[data-plan-title]'), async (value) => {
      const saved = await api(`/plan/${idOf(item)}`, { method: 'PATCH', body: { title: value } });
      label(item, saved.title);
      return saved.title;
    });
  };

  const progress = (item) => {
    const prog = item.querySelector('[data-plan-prog]');
    const steps = item.querySelectorAll('[data-plan-step]');
    prog.hidden = steps.length === 0;
    prog.textContent = `${item.querySelectorAll('[data-plan-step][data-done]').length}/${steps.length}`;
  };

  const buildRow = (data) => {
    const item = el('li', 'pitem');
    item.dataset.planItem = String(data.id);
    item.dataset.sector = data.sector;
    const head = el('div', 'pitem__head');
    const grip = el('button', 'icon-btn icon-btn--sm pitem__grip');
    grip.type = 'button';
    grip.dataset.planGrip = '';
    grip.title = 'Перетащить. Alt + ↑ / ↓ — порядок';
    grip.append(icon('grip', 'icon--sm'));
    const box = el('input', 'check');
    box.type = 'checkbox';
    box.dataset.planDone = '';
    const prog = el('span', 'pitem__prog', '0/0');
    prog.dataset.planProg = '';
    prog.hidden = true;
    const sector = el('span', 'pitem__sector');
    const addStep = el('button', 'icon-btn icon-btn--sm');
    addStep.type = 'button';
    addStep.dataset.planStepAdd = '';
    addStep.title = 'Добавить шаг';
    addStep.append(icon('plus'));
    const move = el('button', 'icon-btn icon-btn--sm');
    move.type = 'button';
    move.dataset.planMove = '';
    move.append(icon('clock'));
    const del = el('button', 'icon-btn icon-btn--sm');
    del.type = 'button';
    del.dataset.planDelete = '';
    del.title = 'Убрать из плана';
    del.append(icon('trash'));
    const title = el('span', 'row__text pitem__title', data.title);
    title.dataset.planTitle = '';
    head.append(grip, box, el('span', 'pitem__num'), title, prog, sector, addStep, move, del);
    head.querySelector('.pitem__num').setAttribute('aria-hidden', 'true');
    const steps = el('ul', 'pitem__steps');
    steps.dataset.planSteps = '';
    item.append(head, steps);
    applySector(item, data.sector);
    bindRow(item);
    return item;
  };

  rows(mainList).concat(rows(lateList)).forEach(bindRow);

  // Порядок: на сервер уходит порядок одного списка; запросы идут по очереди, при ошибке дело возвращается на место.
  const saveOrder = (list, undo, move = null) => {
    saving = saving.then(async () => {
      try {
        const body = { ids: rows(list).map(idOf) };
        if (move) body.move = move;
        await api('/plan/reorder', { method: 'POST', body });
      } catch (err) {
        undo();
        toast(err.message, 'error');
      }
    });
  };

  // Перенос между списками: дело встаёт в список назначения, сектор меняется вместе с порядком одним запросом.
  const moveItem = (item, to, before = null) => {
    const from = item.parentElement;
    const was = item.dataset.sector;
    const next = item.nextElementSibling;
    const sector = to === lateList ? 'drop' : 'plan';
    to.insertBefore(item, before);
    applySector(item, sector);
    refresh();
    saveOrder(to, () => {
      from.insertBefore(item, next);
      applySector(item, was);
      refresh();
    }, { id: idOf(item), sector });
  };

  [mainList, lateList].forEach((list) => {
    let next = null;
    Sortable.create(list, {
      group: 'plan',
      draggable: '.pitem',
      handle: '[data-plan-grip]',
      animation: 180,
      ghostClass: 'is-ghost',
      dragClass: 'is-drag',
      fallbackOnBody: true,
      delay: 200,
      delayOnTouchOnly: true,
      touchStartThreshold: 8,
      onStart: (e) => {
        next = e.item.nextElementSibling;
        root.dataset.dragging = '';
        lateBlock.hidden = false;
      },
      onEnd: (e) => {
        delete root.dataset.dragging;
        if (e.from === e.to) {
          refresh();
          if (e.oldIndex === e.newIndex) return;
          const before = next;
          saveOrder(list, () => list.insertBefore(e.item, before));
          return;
        }
        const before = next;
        const was = e.item.dataset.sector;
        const sector = e.to === lateList ? 'drop' : 'plan';
        applySector(e.item, sector);
        refresh();
        saveOrder(e.to, () => {
          e.from.insertBefore(e.item, before);
          applySector(e.item, was);
          refresh();
        }, { id: idOf(e.item), sector });
      },
    });
  });

  // Порядок с клавиатуры: Alt + ↑ / ↓ на ручке.
  root.addEventListener('keydown', (e) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    const stepGrip = e.target.closest?.('[data-plan-step-grip]');
    if (stepGrip) {
      e.preventDefault();
      const step = stepGrip.closest('[data-plan-step]');
      const owner = step.closest('[data-plan-item]');
      const near = e.key === 'ArrowUp' ? step.previousElementSibling : step.nextElementSibling;
      if (!near || !near.matches('[data-plan-step]')) return;
      const following = step.nextElementSibling;
      if (e.key === 'ArrowUp') near.before(step); else near.after(step);
      stepGrip.focus();
      saveSteps(owner, () => step.parentElement.insertBefore(step, following));
      return;
    }
    const grip = e.target.closest?.('[data-plan-grip]');
    if (!grip) return;
    e.preventDefault();
    const item = grip.closest('[data-plan-item]');
    const list = item.parentElement;
    const sibling = e.key === 'ArrowUp' ? item.previousElementSibling : item.nextElementSibling;
    if (!sibling) return;
    const before = item.nextElementSibling;
    if (e.key === 'ArrowUp') sibling.before(item); else sibling.after(item);
    grip.focus();
    saveOrder(list, () => list.insertBefore(item, before));
  });

  root.addEventListener('change', async (e) => {
    const box = e.target;
    const item = box.closest('[data-plan-item]');
    if (!item) return;
    const step = box.closest('[data-plan-step]');
    const done = box.checked;
    try {
      if (box.matches('[data-plan-step-done]') && step) {
        await api(`/plan-steps/${step.dataset.planStep}`, { method: 'PATCH', body: { done } });
        step.toggleAttribute('data-done', done);
        progress(item);
      } else if (box.matches('[data-plan-done]')) {
        await api(`/plan/${idOf(item)}`, { method: 'PATCH', body: { done } });
        item.toggleAttribute('data-done', done);
        refresh();
      }
    } catch (err) {
      box.checked = !done;
      toast(err.message, 'error');
    }
  });

  // Новый шаг: поле в конце списка шагов. Enter добавляет и оставляет поле для следующего шага, Escape закрывает,
  // уход из поля с текстом сохраняет его.
  const startStep = (item) => {
    const list = item.querySelector('[data-plan-steps]');
    const open = list.querySelector('[data-plan-step-new]');
    if (open) {
      open.querySelector('input').focus();
      return;
    }
    const row = el('li', 'row pstep pstep--new');
    row.dataset.planStepNew = '';
    const input = el('input', 'input');
    input.type = 'text';
    input.maxLength = P.STEP_MAX;
    input.autocomplete = 'off';
    input.placeholder = 'Новый шаг';
    input.setAttribute('aria-label', `Новый шаг: ${item.querySelector('[data-plan-title]').textContent}`);
    row.append(input);
    list.append(row);
    input.focus();
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      row.remove();
    };
    const submit = async (keep) => {
      const text = line(input.value);
      if (!text) {
        if (!keep) close();
        return;
      }
      input.value = '';
      if (!keep) close();
      try {
        const saved = await api(`/plan/${idOf(item)}/steps`, { method: 'POST', body: { text } });
        const step = buildStep(saved);
        if (closed) list.append(step); else row.before(step);
        progress(item);
      } catch (err) {
        if (!closed) input.value = text;
        toast(err.message, 'error');
      }
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        submit(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        input.value = '';
        close();
      }
    });
    input.addEventListener('blur', () => submit(false));
  };

  root.addEventListener('click', async (e) => {
    const del = e.target.closest('[data-plan-delete]');
    const item = e.target.closest('[data-plan-item]');
    if (e.target.closest('[data-plan-step-add]') && item) {
      startStep(item);
      return;
    }
    const stepDel = e.target.closest('[data-plan-step-delete]');
    if (stepDel && item) {
      const step = stepDel.closest('[data-plan-step]');
      try {
        await api(`/plan-steps/${step.dataset.planStep}`, { method: 'DELETE' });
        step.remove();
        progress(item);
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }
    if (e.target.closest('[data-plan-move]') && item) {
      moveItem(item, isLate(item) ? mainList : lateList);
      return;
    }
    if (del && item) {
      const title = item.querySelector('.pitem__title').textContent;
      if (!(await confirmDialog({ title: 'Убрать из плана?', text: `«${title}» исчезнет из плана вместе с шагами.`, ok: 'Убрать', danger: true }))) return;
      try {
        await api(`/plan/${idOf(item)}`, { method: 'DELETE' });
        item.remove();
        refresh();
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }
    if (e.target.closest('[data-plan-clear]')) {
      try {
        await api('/plan/clear-done', { method: 'POST' });
        root.querySelectorAll('[data-plan-item][data-done]').forEach((n) => n.remove());
        refresh();
      } catch (err) {
        toast(err.message, 'error');
      }
    }
  });

  // Быстрое добавление одного дела: в конец основного списка, сектор «Запланировать».
  const form = root.querySelector('[data-plan-add]');
  const input = root.querySelector('[data-plan-add-input]');
  let adding = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = line(input.value);
    if (!title || adding) return;
    adding = true;
    try {
      const data = await api('/plan', { method: 'POST', body: { items: [{ title, sector: 'plan', steps: [] }] } });
      const created = data.items.reduce((max, i) => (i.id > max.id ? i : max));
      mainList.append(buildRow(created));
      input.value = '';
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      adding = false;
      input.focus();
    }
  });
}

// ---------- Мастер ----------

function initWizard(root) {
  const host = root.querySelector('[data-plan-wizard]');
  const view = [root.querySelector('[data-plan-list]')];
  const startButton = root.querySelector('.page-head [data-plan-start]');

  const S = { text: '', ans: new Map(), tasks: [], i: 0, back: 'list', open: false };

  const today = () => new Date();
  const todayIso = () => {
    const d = today();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const answer = (key) => {
    if (!S.ans.has(key)) S.ans.set(key, P.emptyAnswer());
    return S.ans.get(key);
  };
  const persist = () => saveDraft(S.text, S.ans);

  const open = () => {
    const draft = loadDraft();
    if (draft) {
      S.text = draft.text;
      S.ans = draft.ans;
    }
    S.open = true;
    root.dataset.wizard = '';
    view.forEach((n) => { n.dataset.hiddenByWizard = n.hidden ? '1' : ''; n.hidden = true; });
    host.hidden = false;
    startButton.hidden = true;
    screenList();
  };

  const close = () => {
    S.open = false;
    delete root.dataset.wizard;
    host.hidden = true;
    host.replaceChildren();
    view.forEach((n) => { n.hidden = n.dataset.hiddenByWizard === '1'; });
    startButton.hidden = false;
  };

  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-plan-start]')) open();
  });

  const show = (...nodes) => {
    const screen = el('div', 'wiz__screen');
    screen.append(...nodes);
    host.replaceChildren(screen);
    const heading = screen.querySelector('.wiz__title');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
    host.scrollIntoView({ block: 'start' });
    return screen;
  };

  const head = (kicker, title, progress = null) => {
    const wrap = el('div', 'wiz__head');
    const top = el('div', 'wiz__top');
    top.append(el('span', 'wiz__kicker', kicker));
    const quit = el('button', 'btn btn--ghost btn--sm', 'К плану');
    quit.type = 'button';
    quit.addEventListener('click', close);
    top.append(quit);
    wrap.append(top);
    if (progress !== null) {
      const bar = el('div', 'wiz__bar');
      bar.setAttribute('aria-hidden', 'true');
      const fill = el('span');
      fill.style.width = `${Math.round(progress * 100)}%`;
      bar.append(fill);
      wrap.append(bar);
    }
    wrap.append(el('h2', 'wiz__title', title));
    return wrap;
  };

  const button = (label, kind = 'ghost', handler = null) => {
    const b = el('button', `btn btn--${kind}`, label);
    b.type = 'button';
    if (handler) b.addEventListener('click', handler);
    return b;
  };

  const pick = (type, name, value, label, checked) => {
    const l = el('label', 'chip chip--pick');
    const input = el('input', 'sr');
    input.type = type;
    input.name = name;
    input.value = value;
    input.checked = checked;
    l.append(input, document.createTextNode(label));
    return { label: l, input };
  };

  const pruneAnswers = () => {
    const keys = new Set(S.tasks.map((t) => t.key));
    for (const key of [...S.ans.keys()]) if (!keys.has(key)) S.ans.delete(key);
    for (const a of S.ans.values()) a.dep = a.dep.filter((k) => keys.has(k));
  };

  // 1. Список дел
  function screenList() {
    const field = el('label', 'field');
    field.append(el('span', 'field__label', 'Какие у тебя дела?'));
    const area = el('textarea', 'input wiz__area');
    area.rows = 7;
    area.value = S.text;
    area.maxLength = P.TEXT_MAX;
    area.placeholder = 'сдать отчёт\nоплатить счета\nзаписаться к врачу';
    area.setAttribute('aria-describedby', 'wiz-counter');
    field.append(area);

    const counter = el('p', 'wiz__counter');
    counter.id = 'wiz-counter';
    const go = button('Разобрать', 'primary');
    const sync = () => {
      const { tasks, extra, cut } = P.parseList(area.value);
      let text = tasks.length ? `Записано: ${count(tasks.length, 'дело', 'дела', 'дел')}` : 'Пока пусто';
      if (extra > 0) text += `. Ещё ${extra} не учтено — начнём с первых ${P.MAX_TASKS}.`;
      if (cut > 0) text += ` Длинные строки обрезаны до ${P.TITLE_MAX} знаков.`;
      counter.textContent = text;
      go.disabled = tasks.length === 0;
    };
    area.addEventListener('input', () => {
      S.text = area.value;
      persist();
      sync();
    });
    go.addEventListener('click', () => {
      S.tasks = P.parseList(area.value).tasks;
      pruneAnswers();
      persist();
      const first = S.tasks.findIndex((t) => !P.complete(answer(t.key)));
      if (first === -1) screenResult();
      else screenRate(first, 'list');
    });

    const actions = el('div', 'wiz__actions');
    actions.append(go);
    show(
      head('Разобрать дела', 'Выпиши всё, что висит над тобой'),
      el('p', 'wiz__lead', 'По одному делу в строке. Потом по каждому отметим срок, важность и время, укажем шаги и зависимости. В конце получится порядок действий.'),
      field,
      counter,
      actions,
    );
    sync();
    area.focus();
  }

  // 2. Оценка одного дела
  function screenRate(i, back) {
    S.i = i;
    S.back = back;
    const t = S.tasks[i];
    const a = answer(t.key);
    const n = S.tasks.length;

    const due = el('fieldset', 'field');
    due.append(el('legend', 'field__label', 'Когда нужно сделать?'));
    const duePicks = el('div', 'picks');
    const dueInputs = P.DUE.map((x) => {
      const p = pick('radio', 'due', x.v, x.label, a.u === x.v);
      p.input.addEventListener('change', () => {
        a.u = x.v;
        a.d = '';
        update();
      });
      duePicks.append(p.label);
      return p;
    });
    const dateLabel = el('label', 'field wiz__date');
    dateLabel.append(el('span', 'field__label', 'Или точный дедлайн'));
    const date = el('input', 'input');
    date.type = 'date';
    date.min = todayIso();
    date.value = a.d;
    date.addEventListener('input', () => {
      a.d = P.dateValid(date.value) ? date.value : '';
      if (a.d) a.u = '';
      update();
    });
    dateLabel.append(date);
    due.append(duePicks, dateLabel);

    const impact = el('fieldset', 'field');
    impact.append(el('legend', 'field__label', 'Что будет, если не сделать?'), el('p', 'wiz__hint', 'Можно выбрать несколько'));
    const impactPicks = el('div', 'picks');
    const impactInputs = P.IMPACT.map((x) => {
      const p = pick('checkbox', 'impact', x.v, x.label, a.im.includes(x.v));
      p.input.addEventListener('change', () => {
        if (p.input.checked) a.im = x.v === '0' ? ['0'] : [...a.im.filter((v) => v !== '0'), x.v];
        else a.im = a.im.filter((v) => v !== x.v);
        update();
      });
      impactPicks.append(p.label);
      return { ...p, v: x.v };
    });
    const own = el('input', 'input wiz__own');
    own.type = 'text';
    own.maxLength = P.OWN_MAX;
    own.value = a.ix;
    own.placeholder = 'Свой вариант';
    own.setAttribute('aria-label', 'Свой вариант последствия');
    own.addEventListener('input', () => {
      a.ix = own.value;
      persist();
    });
    impact.append(impactPicks, own);

    const time = el('fieldset', 'field');
    time.append(el('legend', 'field__label', 'Сколько времени займёт?'));
    const selects = el('div', 'wiz__time');
    const select = (label, options, value) => {
      const wrap = el('label', 'field');
      wrap.append(el('span', 'field__label', label));
      const s = el('select', 'input');
      options.forEach(([v, text]) => {
        const o = el('option', '', text);
        o.value = v;
        s.append(o);
      });
      s.value = value;
      wrap.append(s);
      return { wrap, s };
    };
    const from = select('От', [['', 'Выбери'], ...P.MINUTES.map((m) => [m.v, m.label])], a.f);
    const to = select('До', P.MINUTES.filter((m) => m.min !== null).map((m) => [m.v, m.label]), a.t || a.f);
    from.s.addEventListener('change', () => {
      a.f = from.s.value;
      const lo = P.MINUTES.find((m) => m.v === a.f)?.min ?? null;
      const hi = P.MINUTES.find((m) => m.v === a.t)?.min ?? null;
      a.t = lo === null ? '' : hi === null || hi < lo ? a.f : a.t;
      update();
    });
    to.s.addEventListener('change', () => {
      a.t = to.s.value;
      update();
    });
    selects.append(from.wrap, to.wrap);
    time.append(selects);

    const stepsLabel = el('label', 'field');
    const stepsText = el('span', 'field__label');
    stepsText.append('Шаги ', el('span', 'count', 'необязательно'));
    const steps = el('textarea', 'input wiz__area');
    steps.rows = 4;
    steps.maxLength = P.TEXT_MAX;
    steps.value = a.s;
    steps.addEventListener('input', () => {
      a.s = steps.value;
      persist();
    });
    stepsLabel.append(stepsText, steps, el('span', 'wiz__hint', 'Каждая строка станет шагом в чек-листе плана.'));

    const prev = button('Назад', 'ghost', () => {
      if (back === 'result') screenResult();
      else if (i > 0) screenRate(i - 1, back);
      else screenList();
    });
    const last = i === n - 1;
    const label = back === 'result' ? 'Готово' : last ? (n > 1 ? 'К зависимостям' : 'К итогу') : 'Далее';
    const next = button(label, 'primary', () => {
      if (back === 'result') screenResult();
      else if (!last) screenRate(i + 1, back);
      else if (n > 1) screenDeps();
      else screenResult();
    });
    const need = el('p', 'wiz__need');
    need.setAttribute('aria-live', 'polite');
    const actions = el('div', 'wiz__actions');
    actions.append(prev, next);

    function update() {
      dueInputs.forEach((p, k) => { p.input.checked = a.u === P.DUE[k].v; });
      date.value = a.d;
      impactInputs.forEach((p) => { p.input.checked = a.im.includes(p.v); });
      own.hidden = !a.im.includes('x');
      from.s.value = a.f;
      to.wrap.hidden = a.f === '' || a.f === '?';
      const lo = P.MINUTES.find((m) => m.v === a.f)?.min ?? 0;
      [...to.s.options].forEach((o) => { o.disabled = (P.MINUTES.find((m) => m.v === o.value)?.min ?? 0) < lo; });
      to.s.value = a.t || a.f;
      next.disabled = !P.complete(a);
      const miss = P.missing(a);
      need.textContent = miss.length ? `Осталось отметить: ${miss.join(', ')}.` : '';
      persist();
    }

    show(head(`Дело ${i + 1} из ${n}`, t.title, (i + 1) / n), due, impact, time, stepsLabel, need, actions);
    update();
  }

  // 3. Зависимости
  function screenDeps() {
    const boxes = [];
    const blocks = S.tasks.map((t) => {
      const a = answer(t.key);
      const set = el('div', 'dep');
      set.setAttribute('role', 'group');
      const name = el('p', 'dep__title', t.title);
      name.id = `dep-${S.tasks.indexOf(t)}`;
      set.setAttribute('aria-labelledby', name.id);
      set.append(name);
      const picks = el('div', 'picks');
      S.tasks.filter((o) => o.key !== t.key).forEach((o) => {
        const text = Array.from(o.title).length > 47 ? `${Array.from(o.title).slice(0, 47).join('')}…` : o.title;
        const p = pick('checkbox', `dep-${t.key}`, o.key, text, a.dep.includes(o.key));
        p.label.title = o.title;
        p.input.addEventListener('change', () => {
          a.dep = p.input.checked ? [...a.dep, o.key] : a.dep.filter((k) => k !== o.key);
          persist();
          sync();
        });
        boxes.push({ input: p.input, from: t.key, to: o.key });
        picks.append(p.label);
      });
      set.append(picks);
      return set;
    });
    const deps = el('div', 'wiz__deps');
    deps.append(...blocks);
    const sync = () => {
      for (const b of boxes) b.input.disabled = !b.input.checked && !P.canDepend(S.ans, b.from, b.to);
    };

    const actions = el('div', 'wiz__actions');
    actions.append(button('Назад', 'ghost', () => screenRate(S.tasks.length - 1, 'list')), button('К итогу', 'primary', screenResult));
    show(
      head('Зависимости', 'Что от чего зависит'),
      el('p', 'wiz__lead', 'Под каждым делом отметь то, что нужно сделать раньше него. Если зависимостей нет, просто иди дальше.'),
      deps,
      actions,
    );
    sync();
  }

  // 4. Итог
  function screenResult() {
    const result = P.analyse(S.tasks, S.ans, today());
    const total = S.tasks.length;
    const urgent = result.rows.filter((r) => r.q === 'do').length;

    const summary = el('div', 'wiz__summary');
    summary.append(el('p', '', `Было ${count(total, 'дело', 'дела', 'дел')}.`));
    summary.append(el('p', '', urgent
      ? `${urgent} из них ${urgent === 1 ? 'важное и срочное' : 'важных и срочных'} — с них и начнём.`
      : 'Ничего важного и срочного одновременно — можно выдохнуть.'));
    const t = P.totalTime(result.main);
    const parts = [];
    if (t.hi > 0) parts.push(`В плане: ${t.lo === t.hi ? P.formatMinutes(t.lo) : `${P.formatMinutes(t.lo)} – ${P.formatMinutes(t.hi)}`}`);
    if (t.unknown) parts.push(t.hi > 0 ? `плюс ${count(t.unknown, 'дело', 'дела', 'дел')} без оценки` : `${count(t.unknown, 'дело', 'дела', 'дел')} без оценки`);
    if (parts.length) summary.append(el('p', '', `${parts.join(', ')}.`));
    if (result.late.length) {
      summary.append(el('p', '', `${count(result.late.length, 'дело', 'дела', 'дел')} можно отложить.`));
    }

    const cells = { plan: 'Запланировать', do: 'Делать сейчас', drop: 'Можно отложить', quick: 'Быстро закрыть' };
    const grid = el('div', 'matrix');
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', 'Срочность и важность дел');
    const cards = new Map();
    for (const [q, title] of Object.entries(cells)) {
      const cell = el('div', 'matrix__cell');
      cell.dataset.q = q;
      cell.append(el('h3', 'matrix__name', title));
      const nums = el('div', 'matrix__nums');
      result.rows.filter((r) => r.q === q).forEach((r) => {
        const b = el('button', 'matrix__num', String(r.num));
        b.type = 'button';
        b.setAttribute('aria-label', `Дело ${r.num}: ${r.title}`);
        b.title = r.title;
        b.addEventListener('click', () => {
          const card = cards.get(r.num);
          const on = !card.classList.contains('is-lit');
          cards.forEach((c) => c.classList.remove('is-lit'));
          card.classList.toggle('is-lit', on);
          if (on) card.scrollIntoView({ block: 'center', behavior: 'smooth' });
        });
        nums.append(b);
      });
      cell.append(nums);
      grid.append(cell);
    }
    const axes = el('div', 'matrix-wrap');
    axes.append(
      el('span', 'matrix__axis matrix__axis--y', 'важнее ↑'),
      grid,
      el('span', 'matrix__axis matrix__axis--x', 'срочнее →'),
    );

    const card = (r) => {
      const li = el('li', 'wcard');
      li.value = r.num;
      li.dataset.q = r.q;
      const top = el('div', 'wcard__top');
      top.append(el('span', 'wcard__num', String(r.num)), el('span', 'wcard__title', r.title));
      const edit = button('Изменить', 'ghost', () => screenRate(r.n, 'result'));
      edit.classList.add('btn--sm');
      edit.setAttribute('aria-label', `Изменить ответы: ${r.title}`);
      top.append(edit);
      const meta = [P.SECTORS[r.q]];
      if (r.a.d) meta.push(`до ${r.a.d.slice(8, 10)}.${r.a.d.slice(5, 7)}`);
      meta.push(P.timeText(r.a));
      if (r.after.length) meta.push(`после ${r.after.map((x) => `№${x}`).join(', ')}`);
      li.append(top, el('p', 'wcard__meta', meta.join(' · ')));
      const steps = P.parseSteps(r.a.s);
      if (steps.length) {
        const ul = el('ul', 'wcard__steps');
        steps.forEach((s) => ul.append(el('li', '', s)));
        li.append(ul);
      }
      cards.set(r.num, li);
      return li;
    };

    const list = el('ol', 'wiz-list');
    result.main.forEach((r) => list.append(card(r)));
    const lateList = el('ol', 'wiz-list');
    result.late.forEach((r) => lateList.append(card(r)));

    const save = button('Сохранить в план', 'primary');
    save.addEventListener('click', async () => {
      save.disabled = true;
      save.textContent = 'Сохраняю…';
      try {
        await api('/plan', { method: 'POST', body: { items: P.planPayload(result) } });
        clearDraft();
        flash('Дела добавлены в план.');
        location.assign(`${config.home}plan/`);
      } catch (err) {
        save.disabled = false;
        save.textContent = 'Сохранить в план';
        toast(err.message || 'Не получилось сохранить. Попробуй ещё раз.', 'error');
      }
    });
    const actions = el('div', 'wiz__actions');
    const note = el('p', 'wiz__note', 'В план попадут названия, шаги и порядок. Срок и время остаются только здесь.');
    if (total > 1) actions.append(button('Зависимости', 'ghost', screenDeps));
    actions.append(
      button('Начать заново', 'ghost', async () => {
        if (!(await confirmDialog({ title: 'Начать заново?', text: 'Список дел и все ответы мастера будут сброшены.', ok: 'Сбросить', danger: true }))) return;
        S.text = '';
        S.ans = new Map();
        clearDraft();
        screenList();
      }),
      save,
    );

    const nodes = [head('Итог', 'План из хаоса'), summary, el('p', 'wiz__hint', 'Выше — важнее, правее — срочнее. Номера — порядок выполнения.'), axes];
    nodes.push(el('h3', 'section-title', 'Порядок выполнения'), list);
    if (result.late.length) nodes.push(el('h3', 'section-title', 'Можно отложить'), el('p', 'wiz__hint', 'не срочно и не так важно'), lateList);
    nodes.push(note, actions);
    show(...nodes);
  }
}
