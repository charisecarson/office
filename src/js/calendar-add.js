// Окно «Добавить дело» в календаре (шаг «Календарь, часть 2», макет docs/variants/calendar, раздел 2, вариант A, две вкладки).
// «Задача проекта»: проект → направление → задача (дерево — GET /projects/{id}/tree). «Своё дело»: название и группа.
// Блок «Когда» тот же, что в окне дела (when-form.js). Задача: POST /blocks с node_id; дело: POST /plan (название и метка), затем POST /blocks с item_id.
// У своего дела есть метка «Важное» / «Важное и срочное» (как у задач проектов): поле «Метка» рядом с «Группой».
import { api } from './api.js';
import { toast } from './toast.js';
import { customDialog, button as dialogButton } from './dialog.js';
import { openMenu } from './action-menu.js';
import { el, icon, count, FLAGS, FLAG_ORDER, FLAG_CLASS } from './text.js';
import { isDate } from './calendar-text.js';
import { createWhenForm } from './when-form.js';
import { forDayText, directionTasks, locateTask, stepAfterProject, canAdd } from './add-state.js';
import { saveWhen } from './block-save.js';
import { compactHtml } from './tools/goal-path-notes-lib.js';

const TITLE_MAX = 255;
const EMPTY_BLOCK = { day_end: null, start_min: null, duration_min: null, day_times: null, repeat_kind: null, repeat_n: null, repeat_days: 0, repeat_until: null };

// host: { projects() → [{ id, title, dirs }], categories, today(), defaultCategory() → id | null, dayLabel(date), added(day) → Promise, askScope, saved() → Promise }
// Правка дела (opts.edit — блок календаря): то же окно, «Сохранить». Название и группа — только у дела без проекта; у задачи проекта
// меняются время и повтор, название и статус остаются на странице задачи, связь с задачей не трогается. Править может только владелец (сервер).
export function createAdd(host) {
  let openNow = false;

  // opts: { date, tab: 'task' | 'own', project: { id, title }, taskId, opener, edit: блок }
  function open(opts) {
    if (openNow) return;
    openNow = true;
    const today = host.today();
    const editing = opts.edit ?? null;
    const editKind = editing ? (editing.target?.kind ?? 'item') : '';
    const startDay = editing ? ((editing.repeat_kind && editing.date) || editing.day) : (isDate(opts.date) ? opts.date : today);
    const trees = new Map();
    const st = {
      tab: editing || opts.tab === 'own' ? 'own' : 'task',
      step: 'project',
      project: null,
      direction: null,
      task: null,
      category: editing ? (editing.target?.category_id ?? null) : host.defaultCategory(),
      flag: editing && FLAGS[editing.target?.flag] ? editing.target.flag : 'none',
      busy: false,
      seq: 0,
    };

    const { dialog, form, body, foot } = customDialog(editing ? 'Изменить дело' : 'Добавить дело');
    dialog.classList.add('dialog--add');
    form.noValidate = true;
    body.firstElementChild.remove();

    // ---------- Шапка и вкладки ----------

    const title = el('h2', 'add__t', editing ? 'Изменить дело' : 'Добавить дело');
    const close = el('button', 'add__x');
    close.type = 'button';
    close.setAttribute('aria-label', 'Закрыть');
    close.title = 'Закрыть';
    close.append(icon('x'));
    const head = el('div', 'add__head');
    head.append(title, close);
    const sub = el('p', 'add__for', forDayText(startDay, today));

    const tabs = el('div', 'pk__seg add__tabs');
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', 'Что добавить');
    const tabBtns = [['task', 'Задача проекта'], ['own', 'Своё дело']].map(([key, label]) => {
      const b = el('button', '', label);
      b.type = 'button';
      b.id = `add-tab-${key}`;
      b.dataset.tab = key;
      b.setAttribute('aria-controls', `add-panel-${key}`);
      return b;
    });
    tabs.append(...tabBtns);

    // ---------- Задача проекта ----------

    const panelTask = el('div', 'add__panel');
    panelTask.id = 'add-panel-task';
    panelTask.setAttribute('role', 'region');
    panelTask.setAttribute('aria-labelledby', 'add-tab-task');
    const chain = el('div', 'add__chain');
    const heading = el('h3', 'add__h');
    const list = el('div', 'add__list');
    list.setAttribute('role', 'listbox');
    const note = el('div', 'add__note');
    note.setAttribute('role', 'status');
    panelTask.append(chain, heading, list, note);

    // ---------- Своё дело ----------

    const panelOwn = el('div', 'add__panel pk__form');
    panelOwn.id = 'add-panel-own';
    panelOwn.setAttribute('role', 'region');
    panelOwn.setAttribute('aria-labelledby', 'add-tab-own');
    const text = el('input', 'input add__in');
    text.type = 'text';
    text.maxLength = TITLE_MAX;
    text.autocomplete = 'off';
    if (editing && editKind === 'item') text.value = editing.target?.title ?? '';
    const textField = el('label', 'field');
    textField.append(el('span', 'field__label', 'Что надо сделать'), text);
    const initDesc = editing && editKind === 'item' ? (editing.target?.description_html ?? '') : '';
    const descWrap = el('div', 'gn-ed add__ed');
    const descBar = el('div', 'gn-ed__tb');
    descBar.setAttribute('role', 'toolbar');
    descBar.setAttribute('aria-label', 'Форматирование описания');
    const descBody = el('div', 'gn-ed__b');
    descWrap.append(descBar, descBody);
    const descField = el('div', 'field');
    descField.append(el('span', 'field__label', 'Описание'), descWrap);
    let descEd = null;
    let descLoading = false;
    let closed = false;
    const ensureDescEditor = () => {
      if (descEd || descLoading || closed) return;
      descLoading = true;
      import('./editor/editor.js').then((chunk) => {
        if (closed) return;
        descEd = chunk.mountEditor(descBody, {
          light: true,
          plan: true,
          toolbarHost: descBar,
          html: initDesc,
          label: 'Описание дела',
        });
      }).catch(() => {
        descLoading = false;
      });
    };
    const readDesc = () => compactHtml(descEd ? descEd.html() : initDesc);
    const group = el('button', 'add__dd');
    group.type = 'button';
    group.setAttribute('aria-haspopup', 'menu');
    group.setAttribute('aria-expanded', 'false');
    const groupName = el('span', 'add__ddt');
    group.append(groupName, icon('chev-down', 'icon--sm'));
    const groupField = el('div', 'field');
    groupField.append(el('span', 'field__label', 'Группа'), group);
    const flagBtn = el('button', 'add__dd');
    flagBtn.type = 'button';
    flagBtn.setAttribute('aria-haspopup', 'menu');
    flagBtn.setAttribute('aria-expanded', 'false');
    const flagName = el('span', 'add__ddt');
    flagBtn.append(flagName, icon('chev-down', 'icon--sm'));
    const flagField = el('div', 'field');
    flagField.append(el('span', 'field__label', 'Метка'), flagBtn);
    panelOwn.append(textField, descField, groupField, flagField);

    // Задача или проект в правке: название не меняется здесь.
    const panelFixed = el('div', 'add__panel add__fixed');
    if (editing && editKind !== 'item') {
      const t = editing.target;
      panelFixed.append(el('p', 'add__fixed-p', editKind === 'task' ? (t.project?.title ?? '') : 'Проект'), el('h3', 'add__h', t.title ?? ''));
      const link = el('a', 'add__fixed-a', editKind === 'task' ? 'Название и статус — на странице задачи' : 'Название и статус — на странице проекта');
      link.href = t.url;
      panelFixed.append(link);
    }

    // ---------- Когда, низ ----------


    const initBlock = editing ?? {
      ...EMPTY_BLOCK,
      day: startDay,
      start_min: Number.isInteger(opts.startMin) && opts.startMin >= 0 && opts.startMin < 1440 ? opts.startMin : null,
      duration_min: Number.isInteger(opts.durationMin) && opts.durationMin > 0 ? opts.durationMin : null,
    };
    const when = createWhenForm({ block: initBlock, day: startDay, onChange: () => when.show('') });
    const { day: dayInput } = when.fields;
    dayInput.addEventListener('change', () => {
      sub.textContent = isDate(dayInput.value) ? forDayText(dayInput.value, today) : forDayText(startDay, today);
    });
    const cancel = dialogButton('Отмена', 'ghost');
    cancel.classList.add('add__cancel');
    const submit = dialogButton(editing ? 'Сохранить' : 'Добавить', 'primary', 'submit');
    submit.classList.add('add__ok');
    foot.append(cancel, submit);
    body.append(head, ...(editing ? [] : [sub, tabs]), ...(editing && editKind !== 'item' ? [panelFixed] : [panelTask]), panelOwn, when.root);

    // ---------- Отрисовка ----------

    const sync = () => {
      tabBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === st.tab)));
      panelTask.hidden = st.tab !== 'task';
      panelOwn.hidden = st.tab !== 'own' || (Boolean(editing) && editKind !== 'item');
      if (!panelOwn.hidden) ensureDescEditor();
      groupName.textContent = (host.categories || []).find((c) => c.id === st.category)?.name ?? 'Без группы';
      flagName.textContent = FLAGS[st.flag];
      const ready = editing ? (editKind !== 'item' || text.value.trim() !== '') : canAdd({ tab: st.tab, taskId: st.task?.id, text: text.value });
      submit.classList.toggle('is-off', !ready);
      submit.setAttribute('aria-disabled', String(!ready));
    };

    const pill = (label, what, step) => {
      const p = el('span', 'add__pill');
      const x = el('button', 'add__pillx');
      x.type = 'button';
      x.dataset.back = step;
      x.setAttribute('aria-label', `Сменить: ${what} «${label}»`);
      x.append(icon('x'));
      p.append(el('span', 'add__pillt', label), x);
      return p;
    };

    const row = (label, { sub: caption = '', selected = false, depth = 0, key }) => {
      const r = el('button', 'add__row');
      r.type = 'button';
      r.dataset.key = String(key);
      r.setAttribute('role', 'option');
      r.setAttribute('aria-selected', String(selected));
      r.tabIndex = -1;
      if (depth) r.style.setProperty('--depth', String(depth));
      const dot = el('span', 'add__dot');
      dot.setAttribute('aria-hidden', 'true');
      const t = el('span', 'add__rt', label);
      r.append(dot, t);
      if (caption) r.append(el('small', 'add__rc', caption));
      return r;
    };

    const setRows = (rows, label) => {
      list.setAttribute('aria-label', label);
      list.replaceChildren(...rows);
      list.hidden = !rows.length;
      const first = rows.find((r) => r.getAttribute('aria-selected') === 'true') ?? rows[0];
      if (first) first.tabIndex = 0;
    };
    const setNote = (message, retry = false) => {
      note.replaceChildren();
      note.hidden = !message;
      if (!message) return;
      note.append(el('p', '', message));
      if (retry) {
        const again = el('button', 'add__retry', 'Повторить');
        again.type = 'button';
        again.dataset.retry = '1';
        note.append(again);
      }
    };

    const treeOf = async (project) => {
      if (trees.has(project.id)) return trees.get(project.id);
      const data = await api(`/projects/${project.id}/tree`);
      trees.set(project.id, data);
      return data;
    };

    function draw(focus = false) {
      sync();
      const tree = st.project ? trees.get(st.project.id) : null;
      chain.replaceChildren();
      if (st.project) chain.append(pill(st.project.title, 'проект', 'project'));
      // Неявное «Общее» (№ 719) в цепочке не показывается: задача выглядит лежащей прямо в проекте.
      if (st.direction && !st.direction.implicit) chain.append(el('span', 'add__sep', '›'), pill(st.direction.title, 'направление', 'direction'));
      chain.hidden = !st.project;
      setNote('');
      if (st.step === 'project') {
        heading.textContent = 'Выбери проект';
        const projects = host.projects();
        setRows(projects.map((p) => row(p.title, { key: p.id, sub: p.dirs ? count(p.dirs, 'направление', 'направления', 'направлений') : '' })), 'Проекты');
        if (!projects.length) setNote('Нет проектов, из которых можно взять задачу.');
      } else if (!tree) {
        heading.textContent = st.step === 'task' ? 'Выбери задачу' : 'Выбери направление';
        setRows([], '');
        setNote('Загрузка…');
      } else if (st.step === 'direction') {
        heading.textContent = 'Выбери направление';
        const dirs = tree.directions ?? [];
        setRows(dirs.map((d) => row(d.title, { key: d.id, sub: count(directionTasks(d).length, 'задача', 'задачи', 'задач') })), 'Направления');
        if (!dirs.length) setNote('В проекте нет направлений. Добавь направление на странице проекта.');
      } else {
        heading.textContent = 'Выбери задачу';
        const tasks = directionTasks(st.direction);
        setRows(tasks.map((t) => row(t.title, { key: t.id, depth: t.depth, selected: st.task?.id === t.id })), 'Задачи');
        if (!tasks.length) setNote('В направлении нет задач.');
      }
      if (focus) (list.querySelector('[tabindex="0"]') ?? chain.querySelector('button') ?? tabBtns.find((b) => b.tabIndex === 0))?.focus({ preventScroll: true });
    }

    async function goProject(project, { direction = null, taskId = null, focus = true } = {}) {
      const token = ++st.seq;
      st.project = project;
      st.direction = null;
      st.task = null;
      st.step = 'direction';
      draw(false);
      try {
        const tree = await treeOf(project);
        if (token !== st.seq) return;
        if (direction) {
          st.direction = direction;
          st.step = 'task';
        } else if (taskId) {
          const found = locateTask(tree, taskId);
          if (found) {
            st.direction = found.direction;
            st.task = found.task;
            st.step = 'task';
          }
        } else {
          const next = stepAfterProject(tree);
          st.step = next.step;
          st.direction = next.direction;
        }
        draw(focus);
        list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
      } catch (err) {
        if (token !== st.seq) return;
        setNote(err.message || 'Не удалось загрузить проект.', true);
        setRows([], '');
      }
    }

    function back(to) {
      st.seq += 1;
      st.task = null;
      if (to === 'project') {
        st.project = null;
        st.direction = null;
        st.step = 'project';
      } else {
        st.direction = null;
        st.step = 'direction';
      }
      draw(true);
    }

    // ---------- События ----------

    const pick = (key) => {
      if (st.step === 'project') {
        const project = host.projects().find((p) => String(p.id) === key);
        if (project) goProject(project);
        return;
      }
      const tree = trees.get(st.project?.id);
      if (st.step === 'direction') {
        const direction = (tree?.directions ?? []).find((d) => String(d.id) === key);
        if (!direction) return;
        st.direction = direction;
        st.step = 'task';
        draw(true);
        return;
      }
      const task = directionTasks(st.direction).find((t) => String(t.id) === key);
      if (!task) return;
      st.task = task;
      list.querySelectorAll('.add__row').forEach((r) => r.setAttribute('aria-selected', String(r.dataset.key === key)));
      sync();
    };

    list.addEventListener('click', (e) => {
      const r = e.target.closest('.add__row');
      if (r) pick(r.dataset.key);
    });
    list.addEventListener('keydown', (e) => {
      const rows = [...list.querySelectorAll('.add__row')];
      const i = rows.indexOf(document.activeElement);
      if (i < 0) return;
      const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: rows.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      const next = rows[Math.max(0, Math.min(rows.length - 1, to))];
      rows.forEach((r) => { r.tabIndex = r === next ? 0 : -1; });
      next.focus();
    });
    chain.addEventListener('click', (e) => {
      const b = e.target.closest('[data-back]');
      if (b) back(b.dataset.back);
    });
    note.addEventListener('click', (e) => {
      if (!e.target.closest('[data-retry]') || !st.project) return;
      goProject(st.project, { direction: st.direction });
    });

    const setTab = (key, focus = false) => {
      st.tab = key;
      when.show('');
      sync();
      if (focus) (key === 'own' ? text : (list.querySelector('[tabindex="0"]') ?? tabBtns[0])).focus({ preventScroll: true });
    };
    tabs.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tab]');
      if (b && b.dataset.tab !== st.tab) setTab(b.dataset.tab);
    });
    tabs.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const next = tabBtns[(tabBtns.findIndex((b) => b.dataset.tab === st.tab) + (e.key === 'ArrowRight' ? 1 : -1) + tabBtns.length) % tabBtns.length];
      setTab(next.dataset.tab);
      next.focus();
    });

    text.addEventListener('input', sync);
    group.addEventListener('click', () => {
      const items = [{ id: null, name: 'Без группы' }, ...(host.categories || [])];
      openMenu(group, items.map((c) => ({
        label: c.name,
        current: (c.id ?? null) === st.category,
        run: () => {
          st.category = c.id ?? null;
          sync();
        },
      })), { label: 'Группа', align: 'start', cls: 'amenu--pk' });
    });

    flagBtn.addEventListener('click', () => {
      openMenu(flagBtn, FLAG_ORDER.map((k) => ({
        label: FLAGS[k],
        lead: el('span', `pk__chp ${FLAG_CLASS[k]}`),
        current: st.flag === k,
        run: () => {
          st.flag = k;
          sync();
        },
      })), { label: 'Метка', align: 'start', cls: 'amenu--pk' });
    });

    // ---------- Закрытие, запрос ----------

    const setBusy = (on) => {
      st.busy = on;
      dialog.classList.toggle('is-busy', on);
      dialog.querySelectorAll('button, input, select').forEach((n) => {
        if (on) {
          if (!n.disabled) {
            n.disabled = true;
            n.dataset.addOff = '1';
          }
        } else if (n.dataset.addOff) {
          n.disabled = false;
          delete n.dataset.addOff;
        }
      });
    };

    const selector = opts.opener?.dataset?.addOpen ? `[data-add-open="${opts.opener.dataset.addOpen}"]` : '';
    const refocus = () => {
      const back2 = opts.opener?.isConnected ? opts.opener : (selector ? document.querySelector(selector) : null);
      back2?.focus({ preventScroll: true });
    };
    let added = null;
    close.addEventListener('click', () => dialog.close());
    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('cancel', (e) => {
      if (st.busy) e.preventDefault();
    });
    dialog.addEventListener('close', () => {
      closed = true;
      descEd?.destroy();
      descEd = null;
      openNow = false;
      refocus();
      if (added) (editing ? host.saved() : host.added(added.day)).then(refocus);
    });

    // Сначала время (у серии спрашивает «Только этот день» / «Вся серия»; отказ ничего не меняет), затем название и группа дела.
    async function saveEdit() {
      const b = editing;
      const label = editKind === 'item' ? text.value.trim().slice(0, TITLE_MAX) : (b.target?.title ?? '');
      if (editKind === 'item' && !label) {
        text.focus();
        return;
      }
      const read = when.collect();
      if (read.error) {
        when.show(read.error);
        (when.fields[read.field] ?? when.root.querySelector(`[data-wf="${read.field}"]`))?.focus?.();
        return;
      }
      when.show('');
      setBusy(true);
      try {
        const patch = (body) => api(`/blocks/${b.id}`, { method: 'PATCH', body });
        const res = await saveWhen({ block: b, fields: read.fields, patch, askScope: host.askScope, dayLabel: host.dayLabel });
        if (res === false) {
          setBusy(false);
          return;
        }
        const fields = {};
        if (editKind === 'item') {
          const descHtml = readDesc();
          if (label !== (b.target?.title ?? '')) fields.title = label;
          if (descHtml !== (b.target?.description_html ?? '')) fields.description_html = descHtml;
          if (st.category !== (b.target?.category_id ?? null)) fields.category_id = st.category;
          if (st.flag !== (FLAGS[b.target?.flag] ? b.target.flag : 'none')) fields.flag = st.flag;
        }
        if (Object.keys(fields).length) await api(`/plan/${b.item_id}`, { method: 'PATCH', body: fields });
        if (res !== null || Object.keys(fields).length) toast(`Сохранено: ${label}`);
      } catch (err) {
        toast(err.message, 'error');
        setBusy(false);
        return;
      }
      added = { day: read.fields.day };
      setBusy(false);
      dialog.close();
    }

    let itemId = null;
    let itemGrouped = false;
    let itemFlag = 'none';
    let itemDesc = '';
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (st.busy) return;
      if (editing) {
        await saveEdit();
        return;
      }
      if (!canAdd({ tab: st.tab, taskId: st.task?.id, text: text.value })) {
        (st.tab === 'own' ? text : list.querySelector('[tabindex="0"]') ?? chain.querySelector('button'))?.focus();
        return;
      }
      const read = when.collect();
      if (read.error) {
        when.show(read.error);
        (when.fields[read.field] ?? when.root.querySelector(`[data-wf="${read.field}"]`))?.focus?.();
        return;
      }
      const { fields } = read;
      when.show('');
      setBusy(true);
      let label;
      try {
        if (st.tab === 'task') {
          label = st.task.title;
          await api('/blocks', { method: 'POST', body: { node_id: st.task.id, ...fields } });
        } else {
          label = text.value.trim().slice(0, TITLE_MAX);
          const descHtml = readDesc();
          if (itemId === null) {
            const res = await api('/plan', { method: 'POST', body: { items: [{ title: label, ...(st.flag === 'none' ? {} : { flag: st.flag }), ...(descHtml ? { description_html: descHtml } : {}) }] } });
            itemId = res.items.reduce((a, b) => (b.id > a.id ? b : a)).id;
            itemFlag = st.flag;
            itemDesc = descHtml;
          }
          if (st.flag !== itemFlag || descHtml !== itemDesc) {
            const patch = {};
            if (st.flag !== itemFlag) patch.flag = st.flag;
            if (descHtml !== itemDesc) patch.description_html = descHtml;
            await api(`/plan/${itemId}`, { method: 'PATCH', body: patch });
            itemFlag = st.flag;
            itemDesc = descHtml;
          }
          if (st.category !== null && !itemGrouped) {
            await api(`/plan/${itemId}`, { method: 'PATCH', body: { category_id: st.category } });
            itemGrouped = true;
          }
          await api('/blocks', { method: 'POST', body: { item_id: itemId, ...fields } });
        }
      } catch (err) {
        toast(err.message, 'error');
        setBusy(false);
        return;
      }
      added = { day: fields.day };
      toast(`Добавлено: ${label} · ${host.dayLabel(fields.day)}`);
      setBusy(false);
      dialog.close();
    });

    sync();
    dialog.showModal();
    if (editing) {
      draw(false);
      (editKind === 'item' ? text : dayInput).focus();
    } else if (st.tab === 'own') {
      draw(false);
      text.focus();
    } else if (opts.project) {
      goProject(opts.project, { taskId: opts.taskId });
    } else {
      draw(true);
    }
  }

  return { open };
}
