// Окно дела в календаре (шаг «Календарь, часть 1», макет docs/variants/calendar, раздел 1): открывается по клику на дело.
// Сверху вниз: проект и название, описание, статус (у дела — группа) и метка, время, действия (включая «Убрать из календаря»), «Дело сделано» и «Закрыть».
// Правки блока «Когда» применяются по клику на «Сохранить» (кнопка заменяет «Закрыть» при наличии изменений); остальные действия — сразу.
import { api } from './api.js';
import { toast } from './toast.js';
import { choose, customDialog, button as dialogButton } from './dialog.js';
import { openMenu } from './action-menu.js';
import { el, icon, STATUSES, FLAGS, FLAG_ORDER, FLAG_CLASS } from './text.js';
import { hasWhenChanges, saveWhen } from './block-save.js';
import { createWhenForm, labeled } from './when-form.js';
import { peekKind, summaryText, scheduleLines, spanCaption, moveChoices } from './peek-state.js';
import { parseDoc, renderRich } from './tools/goal-path-rich.js';
import { toggleTask } from './tools/goal-path-notes-lib.js';

const text = (tag, cls, value) => el(tag, cls, value);

// host: { S, categories, today(), run, patchBlock, removeBlock, tick, edit, askScope, blockById, anchorOf, focusMinutes, dayLabel }
export function createPeek(host) {
  const { S } = host;
  const peekEl = () => document.querySelector('#cal-peek');
  const phoneQ = matchMedia('(max-width: 720px)');
  let whenOpen = false;
  let whenForm = null;
  let whenDirty = false;
  let pos = { x: 0, y: 0 };

  const kindOf = (b) => peekKind(b);
  const titleOf = (b) => b.target?.title ?? '';

  // Перерисовка периода прячет окно, но не отменяет его: после правки оно открывается заново (reopen). Закрытие
  // по воле владелицы (hide) снимает желание, поэтому запоздалый ответ сервера окно не вернёт.
  let wanted = '';
  const keyOf = (b) => `${b.id}:${b.date}`;

  function hideSoft() {
    const p = peekEl();
    if (!p || p.hidden) return;
    p.hidden = true;
    S.peek = null;
    document.querySelectorAll('.is-open:is(.t, .mt)').forEach((n) => n.classList.remove('is-open'));
  }

  function hide() {
    wanted = '';
    whenForm = null;
    whenDirty = false;
    hideSoft();
  }

  function closeFocus() {
    const back = S.peek ? host.anchorOf(S.peek.id, S.peek.date) : null;
    hide();
    back?.querySelector('.t__btn')?.focus({ preventScroll: true });
    if (back?.matches('.mt')) back.focus({ preventScroll: true });
  }

  // На время запроса кнопки и поля окна отключены (opacity .4, как у :disabled на сайте).
  function setBusy(on) {
    const p = peekEl();
    p.classList.toggle('is-busy', on);
    p.querySelectorAll('button, input, select').forEach((n) => {
      if (on) {
        if (!n.disabled) {
          n.disabled = true;
          n.dataset.pkOff = '1';
        }
      } else if (n.dataset.pkOff) {
        n.disabled = false;
        delete n.dataset.pkOff;
      }
    });
  }

  async function act(work) {
    const p = peekEl();
    if (p.classList.contains('is-busy')) return null;
    const key = document.activeElement?.closest?.('#cal-peek [data-pk]')?.dataset.pk ?? '';
    p._focusKey = key;
    setBusy(true);
    try {
      return await work();
    } finally {
      setBusy(false);
    }
  }

  function reopen(b) {
    if (wanted !== keyOf(b)) return;
    const fresh = host.blockById(b.id, b.date) ?? host.blockById(b.id);
    const anchor = fresh ? host.anchorOf(fresh.id, fresh.date) : null;
    if (!fresh || !anchor) {
      hide();
      return;
    }
    const key = peekEl()._focusKey;
    show(fresh, anchor, { keep: true });
    if (key) peekEl().querySelector(`[data-pk="${key}"]`)?.focus({ preventScroll: true });
  }

  // ---------- Сборка ----------

  function head(b) {
    const kind = kindOf(b);
    const row = el('div', 'pk__head');
    const where = kind === 'task' || (kind === 'item' && b.target.project) ? (b.target.project?.title ?? '') : (kind === 'project' ? 'Проект' : 'Дело без проекта');
    const close = el('button', 'ibtn pk__x');
    close.type = 'button';
    close.dataset.pk = 'close';
    close.setAttribute('aria-label', 'Закрыть');
    close.title = 'Закрыть';
    close.append(icon('x'));
    row.append(text('span', 'peek__p', where), close);
    const title = text('h2', 'peek__t', titleOf(b));
    title.id = 'cal-peek-t';
    title.tabIndex = -1;
    const box = el('div', 'pk__top');
    box.append(row, title);
    return box;
  }

  function dropdown(kind, label, dot) {
    const btn = el('button', 'pk__dd');
    btn.type = 'button';
    btn.dataset.pk = kind;
    btn.setAttribute('aria-haspopup', 'menu');
    btn.setAttribute('aria-expanded', 'false');
    if (dot) {
      const d = el('span', 'dot');
      d.dataset.s = dot;
      btn.append(d);
    } else btn.classList.add('pk__dd--plain');
    btn.append(label, icon('chev-down', 'icon--sm'));
    return btn;
  }

  function controls(b) {
    const kind = kindOf(b);
    const t = b.target;
    const row = el('div', 'pk__ctl');
    if (kind === 'item') {
      const cat = (host.categories || []).find((c) => c.id === t.category_id);
      row.append(dropdown('group', cat?.name ?? 'Без группы', null));
    } else {
      const status = t.status || 'none';
      const btn = dropdown('status', STATUSES[status] ?? STATUSES.none, status);
      btn.setAttribute('aria-label', `Статус: ${STATUSES[status] ?? STATUSES.none}`);
      row.append(btn);
    }
    if (kind === 'task' || kind === 'item') {
      const flag = t.flag && FLAGS[t.flag] ? t.flag : 'none';
      const tag = el('button', `pk__tag ${FLAG_CLASS[flag]}`);
      tag.type = 'button';
      tag.dataset.pk = 'flag';
      tag.setAttribute('aria-haspopup', 'menu');
      tag.setAttribute('aria-expanded', 'false');
      tag.setAttribute('aria-label', `Метка: ${FLAGS[flag]}`);
      tag.append(FLAGS[flag], icon('chev-down', 'icon--sm'));
      row.append(tag);
    }
    const span = spanCaption(b);
    if (span) row.append(text('span', 'pk__span', span));
    return row;
  }

  function timeRow(b) {
    const row = el('div', 'pk__when');
    const sum = el('div', 'pk__sum');
    sum.append(icon(b.repeat_kind ? 'repeat' : 'clock', 'icon--sm'), text('span', '', summaryText(b, host.today())));
    const btn = el('button', 'pk__time');
    btn.type = 'button';
    btn.dataset.pk = 'time';
    btn.setAttribute('aria-expanded', String(whenOpen));
    btn.setAttribute('aria-controls', 'cal-peek-when');
    btn.append(icon('clock', 'icon--sm'), whenOpen ? 'Скрыть' : 'Время и повтор');
    row.append(sum, btn);
    return row;
  }

  function scheduleBox(b) {
    const lines = scheduleLines(b);
    if (!lines.length) return null;
    const ul = el('ul', 'pk__sched');
    ul.setAttribute('aria-label', 'Расписание по дням');
    lines.forEach((line) => {
      const li = el('li', line.current ? 'is-cur' : '');
      li.append(text('span', '', line.label), text('span', 'pk__sched-t', line.time));
      ul.append(li);
    });
    return ul;
  }

  function actions(b) {
    const kind = kindOf(b);
    const list = el('div', 'pk__list');
    const row = (tag, label, ic, hint) => {
      const r = el(tag, 'pk__row');
      if (tag === 'button') r.type = 'button';
      r.append(icon(ic), text('span', '', label));
      if (hint) r.append(text('small', '', hint));
      return r;
    };
    const edit = row('button', 'Изменить', 'pencil');
    edit.dataset.pk = 'edit';
    list.append(edit);
    if (kind !== 'item' || b.target.url) {
      const open = row('a', kind === 'task' ? 'Открыть задачу' : (kind === 'item' ? 'Открыть шаг' : 'Открыть проект'), 'open');
      open.href = b.target.url;
      list.append(open);
    }
    if (kind === 'task') {
      const f = row('button', 'Начать фокус-сессию', 'play', `${host.focusMinutes()} мин`);
      f.dataset.focusStart = String(host.focusMinutes());
      list.append(f);
    } else if (kind === 'item') {
      const f = row('button', 'Начать фокус-сессию', 'play');
      f.dataset.focusFree = '';
      f.dataset.focusGoal = titleOf(b);
      list.append(f);
    }
    const mv = row('button', 'Перенести…', 'arrow', 'завтра, пн, дата');
    mv.dataset.pk = 'move';
    mv.setAttribute('aria-haspopup', 'menu');
    mv.setAttribute('aria-expanded', 'false');
    list.append(mv);
    const remove = row('button', 'Убрать из календаря', 'trash');
    remove.classList.add('pk__row--danger');
    remove.dataset.pk = 'remove';
    list.append(remove);
    return list;
  }

  function bar(b) {
    const box = el('div', 'pk__bar');
    if (kindOf(b) !== 'project') {
      const done = el('button', `pk__done${b.done ? ' pk__done--off' : ''}`);
      done.type = 'button';
      done.dataset.pk = 'done';
      done.append(icon('check', 'icon--sm'), b.done ? 'Снять отметку' : 'Дело сделано');
      box.append(done);
    }
    const close = el('button', 'pk__close');
    close.type = 'button';
    close.dataset.pk = 'close';
    close.textContent = 'Закрыть';
    close.hidden = whenDirty;
    box.append(close);
    const save = el('button', 'pk__save');
    save.type = 'button';
    save.dataset.pk = 'save';
    save.textContent = 'Сохранить';
    save.hidden = !whenDirty;
    box.append(save);
    return box;
  }

  function syncBar() {
    const p = peekEl();
    if (!p) return;
    const close = p.querySelector('.pk__bar [data-pk="close"]');
    const save = p.querySelector('.pk__bar [data-pk="save"]');
    if (close) close.hidden = whenDirty;
    if (save) save.hidden = !whenDirty;
  }

  // ---------- Блок «Когда» ----------

  function isWhenDirty(b, form) {
    const read = form.collect();
    if (read.error) return true;
    return hasWhenChanges(b, read.fields);
  }

  function whenBlock(b) {
    if (!whenForm) {
      whenForm = createWhenForm({
        block: b,
        day: (b.repeat_kind && b.date) || b.day,
        onChange: () => {
          whenForm.show('');
          whenDirty = isWhenDirty(b, whenForm);
          syncBar();
        },
      });
      whenForm.root.id = 'cal-peek-when';
    }
    return whenForm.root;
  }

  async function saveWhenForm(b) {
    if (!whenForm) {
      hide();
      return;
    }
    const read = whenForm.collect();
    if (read.error) {
      if (!whenOpen) {
        const btn = peekEl().querySelector('[data-pk="time"]');
        if (btn) toggleWhen(btn, b);
      }
      whenForm.show(read.error);
      return;
    }
    whenForm.show('');
    if (!hasWhenChanges(b, read.fields)) {
      hide();
      return;
    }
    const patch = (body) => host.run(() => api(`/blocks/${b.id}`, { method: 'PATCH', body }));
    const ok = await act(() => saveWhen({ block: b, fields: read.fields, patch, askScope: host.askScope, dayLabel: host.dayLabel }));
    if (ok) hide();
  }

  // ---------- Меню и действия ----------

  const menuOpts = { align: 'start', cls: 'amenu--pk' };

  function statusMenu(btn, b) {
    const cur = b.target.status || 'none';
    openMenu(btn, Object.entries(STATUSES).map(([k, label]) => {
      const dot = el('span', 'dot');
      dot.dataset.s = k;
      return { label, lead: dot, current: cur === k, run: () => setStatus(b, k) };
    }), { label: 'Статус', ...menuOpts });
  }

  function flagMenu(btn, b) {
    const cur = b.target.flag && FLAGS[b.target.flag] ? b.target.flag : 'none';
    openMenu(btn, FLAG_ORDER.map((k) => {
      const chip = el('span', `pk__chp ${FLAG_CLASS[k]}`);
      return { label: FLAGS[k], lead: chip, current: cur === k, run: () => setFlag(b, k) };
    }), { label: 'Метка', ...menuOpts });
  }

  function groupMenu(btn, b) {
    const cur = b.target.category_id ?? null;
    const items = [{ id: null, name: 'Без группы' }, ...(host.categories || [])];
    openMenu(btn, items.map((c) => ({ label: c.name, current: (c.id ?? null) === cur, run: () => setGroup(b, c.id ?? null) })), { label: 'Группа', ...menuOpts });
  }

  async function setStatus(b, k) {
    if ((b.target.status || 'none') === k) return;
    await act(async () => {
      if (k === 'done' && b.repeat_kind && !b.done) {
        const pick = await choose({
          title: titleOf(b),
          text: 'Отметить только этот повтор или закончить задачу целиком?',
          choices: [
            { label: 'Отменить', value: null },
            { label: 'Задача готова', value: 'task' },
            { label: 'Сделано сегодня', value: 'day', kind: 'primary' },
          ],
        });
        if (!pick) return;
        if (pick === 'day') {
          if (await host.run(() => api(`/blocks/${b.id}/done`, { method: 'POST', body: { done: true, date: b.date, finish: false } }))) reopen(b);
          return;
        }
      }
      const ok = await host.run(() => api(`/nodes/${b.target.id}`, { method: 'PATCH', body: { status: k } }), `Статус: ${STATUSES[k].toLowerCase()} · «${titleOf(b)}»`);
      if (ok) reopen(b);
    });
  }

  async function setFlag(b, k) {
    if ((b.target.flag || 'none') === k) return;
    await act(async () => {
      const url = kindOf(b) === 'item' ? `/plan/${b.item_id}` : `/nodes/${b.target.id}`;
      const ok = await host.run(() => api(url, { method: 'PATCH', body: { flag: k } }));
      if (ok) reopen(b);
    });
  }

  async function setGroup(b, id) {
    if ((b.target.category_id ?? null) === id) return;
    await act(async () => {
      const ok = await host.run(() => api(`/plan/${b.item_id}`, { method: 'PATCH', body: { category_id: id } }));
      if (ok) reopen(b);
    });
  }

  async function moveTo(b, date) {
    if (date === b.date) return;
    const ok = await act(() => host.patchBlock(b, { date }));
    if (!ok) return;
    hide();
    toast(`«${titleOf(b)}» · ${host.dayLabel(date)}`);
  }

  // «Выбрать дату…»: небольшое окно с одним полем даты (тот же выбор даты, что в окне «Когда»).
  function pickDate(b) {
    const { dialog, form, body, foot } = customDialog('Перенести');
    const field = el('input', 'input');
    field.type = 'date';
    field.required = true;
    field.value = b.date;
    body.append(labeled('На какой день', field));
    const cancel = dialogButton('Отменить');
    const go = dialogButton('Перенести', 'primary', 'submit');
    foot.append(cancel, go);
    cancel.addEventListener('click', () => dialog.close());
    let picked = '';
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!field.value) return;
      picked = field.value;
      dialog.close();
    });
    dialog.addEventListener('close', () => {
      if (picked) moveTo(b, picked);
    });
    dialog.showModal();
    field.focus();
  }

  function moveMenu(btn, b) {
    const items = moveChoices(host.today()).map((c) => ({ label: c.label, side: c.hint, run: () => moveTo(b, c.date) }));
    items.push({ label: 'Выбрать дату…', icon: 'calendar', noFocus: true, run: () => pickDate(b) });
    openMenu(btn, items, { label: 'Перенести', ...menuOpts });
  }

  async function done(b) {
    const ok = await act(() => host.tick(b));
    if (ok) hide();
  }

  function toggleWhen(btn, b) {
    whenOpen = !whenOpen;
    const p = peekEl();
    p.querySelector('#cal-peek-when')?.remove();
    p.querySelector('.pk__sched')?.remove();
    btn.setAttribute('aria-expanded', String(whenOpen));
    btn.replaceChildren(icon('clock', 'icon--sm'), whenOpen ? 'Скрыть' : 'Время и повтор');
    if (whenOpen) {
      p.querySelector('.pk__when').after(whenBlock(b));
    } else {
      const sched = scheduleBox(b);
      if (sched) p.querySelector('.pk__when').after(sched);
    }
    place();
  }

  async function onClick(e) {
    const p = peekEl();
    const b = p._block;
    if (!b) return;
    if (e.target.closest('[data-focus-start], [data-focus-free]')) {
      setTimeout(hide, 0);
      return;
    }
    const btn = e.target.closest('[data-pk]');
    if (!btn || btn.disabled) return;
    switch (btn.dataset.pk) {
      case 'close': closeFocus(); break;
      case 'save': await saveWhenForm(b); break;
      case 'status': statusMenu(btn, b); break;
      case 'flag': flagMenu(btn, b); break;
      case 'group': groupMenu(btn, b); break;
      case 'time': toggleWhen(btn, b); break;
      case 'move': moveMenu(btn, b); break;
      case 'edit': host.edit(b); break;
      case 'done': await done(b); break;
      case 'remove': await host.removeBlock(b); break;
      default:
    }
  }

  // ---------- Показ ----------

  function place(anchor) {
    const p = peekEl();
    if (phoneQ.matches) {
      p.style.left = '';
      p.style.top = '';
      return;
    }
    if (anchor) {
      const r = anchor.getBoundingClientRect();
      const pw = p.offsetWidth;
      const ph = p.offsetHeight;
      let x = r.right + 8;
      let y = r.top;
      if (r.width > innerWidth / 2) {
        x = r.left;
        y = r.bottom + 8;
        if (y + ph > innerHeight - 8) y = r.top - ph - 8;
      } else if (x + pw > innerWidth - 8) x = r.left - pw - 8;
      pos = { x, y };
    }
    const pw = p.offsetWidth;
    const ph = p.offsetHeight;
    p.style.left = `${Math.max(8, Math.min(pos.x, innerWidth - pw - 8))}px`;
    p.style.top = `${Math.max(8, Math.min(pos.y, innerHeight - ph - 8))}px`;
  }

  function show(b, anchor, { keyboard = false, keep = false } = {}) {
    document.querySelectorAll('.is-open:is(.t, .mt)').forEach((n) => n.classList.remove('is-open'));
    anchor.classList.add('is-open');
    if (!keep) whenOpen = false;
    whenForm = null;
    whenDirty = false;
    S.peek = { id: b.id, date: b.date, anchor: anchor.matches('.mt') ? 'mt' : 't' };
    wanted = keyOf(b);
    const p = peekEl();
    const kind = kindOf(b);
    const scroll = el('div', 'pk__scroll');
    scroll.append(head(b));
    if (kind === 'item' && b.target.description_html) {
      const box = el('div', 'pk__ex pk__ex--rich');
      box.append(renderRich(b.target.description_html, async (index, checked) => {
        const nextHtml = toggleTask(b.target.description_html, index, checked, parseDoc);
        b.target.description_html = nextHtml;
        await act(() => host.run(() => api(`/plan/${b.item_id}`, { method: 'PATCH', body: { description_html: nextHtml } })));
        reopen(b);
      }));
      scroll.append(box);
    } else if (b.target.description) scroll.append(text('p', 'pk__ex', b.target.description));
    scroll.append(controls(b), el('hr', 'pk__hr'), timeRow(b));
    if (whenOpen) {
      scroll.append(whenBlock(b));
    } else {
      const sched = scheduleBox(b);
      if (sched) scroll.append(sched);
    }
    scroll.append(el('hr', 'pk__hr'), actions(b));
    p.replaceChildren(scroll, bar(b));
    p.setAttribute('aria-labelledby', 'cal-peek-t');
    if (kind === 'task') {
      p.dataset.focusTask = String(b.target.id);
      p.dataset.focusTitle = titleOf(b);
      p.dataset.focusUrl = b.target.url;
    } else {
      delete p.dataset.focusTask;
      delete p.dataset.focusTitle;
      delete p.dataset.focusUrl;
    }
    p._block = b;
    p.hidden = false;
    place(anchor);
    if (keyboard) p.querySelector('#cal-peek-t').focus({ preventScroll: true });
  }

  function bind() {
    peekEl().addEventListener('click', onClick);
    phoneQ.addEventListener('change', hide);
  }

  return { show, hide, hideSoft, reopen, bind, closeFocus, place };
}
