import Sortable from 'sortablejs/modular/sortable.core.esm.js';
import { api } from './api.js';
import { toast } from './toast.js';
import { customDialog, confirmDialog, button } from './dialog.js';
import { el, icon, size } from './text.js';
import { dayLabel, isDate } from './calendar-text.js';
import { MATERIAL_STATES, PAYMENT_STATES, formatRub, parseAmount, parseState, receivedText } from './project-info-state.js';

// Страница проекта, правая колонка: «Сбор материалов» и «Оплаты по этапам» (шаг 9.5). Только владелица.
export function initProjectInfo(projectId) {
  const materials = document.querySelector('[data-materials]');
  if (materials) initMaterials(materials, projectId);
  const payments = document.querySelector('[data-payments]');
  if (payments) initPayments(payments, projectId);
}

const EMPTY = { items: [], received: 0, total: 0 };

// Общее для обоих блоков: состояние со страницы, запрос с показом ошибки, порядок перетаскиванием и Alt + ↑ / ↓.
function makeBlock(root, projectId, kind, paint) {
  const list = root.querySelector('[data-list]');
  const empty = root.querySelector('[data-empty]');
  let state = parseState(root.dataset.state, EMPTY);

  const render = (next) => {
    state = next;
    list.replaceChildren(...state.items.map((item) => paint(item, state)));
    empty.hidden = state.items.length > 0;
    root.dispatchEvent(new CustomEvent('info:render', { detail: state }));
  };

  // Любой ответ блока — его новое состояние целиком.
  const call = async (method, path, body) => {
    const next = await api(path, { method, body });
    render(next);
    return next;
  };

  const saveOrder = async () => {
    const ids = [...list.children].map((li) => Number(li.dataset.id));
    try {
      render(await api(`/projects/${projectId}/${kind}/reorder`, { method: 'POST', body: { ids } }));
    } catch (err) {
      toast(err.message, 'error');
      render(state);
    }
  };

  Sortable.create(list, {
    handle: '[data-grip]',
    animation: 180,
    ghostClass: 'is-ghost',
    dragClass: 'is-drag',
    onEnd: (e) => { if (e.oldIndex !== e.newIndex) saveOrder(); },
  });
  list.addEventListener('keydown', (e) => {
    const title = e.target.closest('[data-edit]');
    if (!title || !e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const li = title.closest('li');
    const sibling = e.key === 'ArrowUp' ? li.previousElementSibling : li.nextElementSibling;
    if (!sibling) return;
    if (e.key === 'ArrowUp') sibling.before(li); else sibling.after(li);
    title.focus();
    saveOrder();
  });

  render(state);
  return { root, list, render, call, get state() { return state; } };
}

function stateMenu(states, current, label, pick, end = true) {
  const menu = el('details', end ? 'menu menu--end' : 'menu');
  const summary = el('summary', 'chip chip--sm state');
  summary.dataset.state = current;
  summary.setAttribute('aria-label', `${label}: ${states[current]}. Изменить`);
  summary.append(el('span', '', states[current]), icon('chev-down', 'icon--sm icon--chev'));
  const menuList = el('div', 'menu__list');
  Object.entries(states).forEach(([key, name]) => {
    const item = el('button', 'menu__item', name);
    item.type = 'button';
    item.dataset.pick = key;
    if (key === current) item.setAttribute('aria-current', 'true');
    item.append(icon('check', 'icon--current'));
    item.addEventListener('click', () => {
      menu.open = false;
      if (key !== current) pick(key);
    });
    menuList.append(item);
  });
  menu.append(summary, menuList);
  return menu;
}

function grip() {
  const g = el('span', 'grip');
  g.dataset.grip = '';
  g.title = 'Перетащи, чтобы изменить порядок. С клавиатуры: Alt + ↑ / ↓ на названии';
  g.append(icon('grip'));
  return g;
}

function actions(...extra) {
  const box = el('div', 'info__act');
  box.append(...extra, grip());
  return box;
}

function textField(label, { name, value = '', max = 255, inputmode = '', hint = '' }) {
  const field = el('label', 'field');
  const input = el('input', 'input');
  input.type = 'text';
  input.name = name;
  input.value = value;
  input.maxLength = max;
  input.autocomplete = 'off';
  if (inputmode) input.inputMode = inputmode;
  field.append(el('span', 'field__label', label), input);
  if (hint) field.append(el('span', 'field__hint', hint));
  return { field, input };
}

function dateField(label, name, value) {
  const field = el('label', 'field');
  const input = el('input', 'input');
  input.type = 'date';
  input.name = name;
  input.value = value ?? '';
  field.append(el('span', 'field__label', label), input);
  return { field, input };
}

function messageLine(body) {
  const msg = el('p', 'form-msg');
  msg.setAttribute('role', 'alert');
  msg.hidden = true;
  body.append(msg);
  return (text) => {
    msg.textContent = text;
    msg.hidden = !text;
  };
}

// Окно правки: build(body) возвращает { read() → значения | текст ошибки в виде строки, focus }.
// save(values) бросает ошибку API — она показывается в окне.
function formDialog({ title, build, save, remove = null }) {
  const { dialog, form, body, foot } = customDialog(title);
  const { read, focus } = build(body);
  const show = messageLine(body);
  const cancel = button('Отменить');
  const submit = button('Сохранить', 'primary', 'submit');
  const del = remove ? button('Удалить') : null;
  if (del) {
    del.classList.add('dialog__aside');
    foot.append(del);
  }
  foot.append(cancel, submit);
  const lock = (on) => [submit, del].forEach((b) => { if (b) b.disabled = on; });
  cancel.addEventListener('click', () => dialog.close());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = read();
    if (typeof values === 'string') {
      show(values);
      return;
    }
    lock(true);
    show('');
    try {
      await save(values);
      dialog.close();
    } catch (err) {
      show(err.message);
      lock(false);
    }
  });
  del?.addEventListener('click', async () => {
    const ok = await remove.confirm();
    if (!ok) return;
    lock(true);
    try {
      await remove.run();
      dialog.close();
    } catch (err) {
      show(err.message);
      lock(false);
    }
  });
  dialog.showModal();
  focus?.();
}

function initMaterials(root, projectId) {
  const count = root.querySelector('[data-count]');
  const base = `/projects/${projectId}/materials`;
  let block = null;

  const upload = async (item, files) => {
    const li = block.list.querySelector(`[data-id="${item.id}"]`);
    li?.setAttribute('aria-busy', 'true');
    for (const file of files) {
      const form = new FormData();
      form.append('file', file, file.name);
      try {
        block.render(await api(`/materials/${item.id}/files`, { method: 'POST', form }));
      } catch (err) {
        toast(`«${file.name}»: ${err.message}`, 'error');
      }
    }
    block.list.querySelector(`[data-id="${item.id}"]`)?.removeAttribute('aria-busy');
  };

  const removeFile = async (file) => {
    const ok = await confirmDialog({ title: `Удалить файл «${file.name}»?`, text: 'Вернуть файл будет нельзя.', ok: 'Удалить', danger: true });
    if (!ok) return;
    try {
      await api(`/files/${file.id}`, { method: 'DELETE' });
      block.render(await api(base));
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const edit = (item) => formDialog({
    title: item ? 'Пункт сбора материалов' : 'Новый пункт',
    build: (body) => {
      const title = textField('Что нужно получить', { name: 'title', value: item?.title ?? '' });
      const note = textField('Пояснение', { name: 'note', value: item?.note ?? '', max: 1000, hint: 'Необязательно: формат, срок, от кого.' });
      body.append(title.field, note.field);
      return {
        focus: () => title.input.focus(),
        read: () => (title.input.value.trim() ? { title: title.input.value, note: note.input.value } : 'Напиши, что нужно получить.'),
      };
    },
    save: (values) => (item ? block.call('PATCH', `/materials/${item.id}`, values) : block.call('POST', base, values)),
    remove: item ? {
      confirm: () => confirmDialog({
        title: `Удалить пункт «${item.title}»?`,
        text: item.files.length ? 'Прикреплённые файлы тоже удалятся. Вернуть их будет нельзя.' : 'Вернуть пункт будет нельзя.',
        ok: 'Удалить',
        danger: true,
      }),
      run: () => block.call('DELETE', `/materials/${item.id}`),
    } : null,
  });

  const paint = (item) => {
    const li = el('li', 'info__row');
    li.dataset.id = String(item.id);
    li.dataset.state = item.state;
    const main = el('div', 'info__main');
    const title = el('button', 'info__title', item.title);
    title.type = 'button';
    title.dataset.edit = '';
    title.title = item.title;
    title.addEventListener('click', () => edit(item));
    main.append(title);
    const line = el('div', 'info__line');
    main.append(line);
    if (item.note) main.append(el('span', 'info__note', item.note));
    if (item.files.length) {
      const files = el('ul', 'info__files');
      item.files.forEach((file) => {
        const f = el('li', 'info__file');
        const link = el('a', '', file.name);
        link.href = file.url;
        link.target = '_blank';
        link.rel = 'noopener';
        link.title = `${file.name}, ${size(file.size)}`;
        const del = el('button', 'icon-btn icon-btn--sm');
        del.type = 'button';
        del.title = 'Удалить файл';
        del.setAttribute('aria-label', `Удалить файл «${file.name}»`);
        del.append(icon('x', 'icon--sm'));
        del.addEventListener('click', () => removeFile(file));
        f.append(icon('file', 'icon--sm'), link, del);
        files.append(f);
      });
      main.append(files);
    }
    const attach = el('button', 'icon-btn icon-btn--sm info__attach');
    attach.type = 'button';
    attach.title = 'Прикрепить файл';
    attach.setAttribute('aria-label', `Прикрепить файл к пункту «${item.title}»`);
    attach.append(icon('upload', 'icon--sm'));
    attach.addEventListener('click', () => {
      const input = el('input');
      input.type = 'file';
      input.multiple = true;
      input.addEventListener('change', () => upload(item, [...input.files]));
      input.click();
    });
    const menu = stateMenu(MATERIAL_STATES, item.state, `Пункт «${item.title}»`, async (state) => {
      try {
        await block.call('PATCH', `/materials/${item.id}`, { state });
      } catch (err) {
        toast(err.message, 'error');
      }
    }, false);
    line.append(menu);
    li.append(main, actions(attach));
    return li;
  };

  block = makeBlock(root, projectId, 'materials', paint);
  root.addEventListener('info:render', (e) => { count.textContent = receivedText(e.detail); });
  root.querySelector('[data-add]').addEventListener('click', () => edit(null));
}

function initPayments(root, projectId) {
  const received = root.querySelector('[data-received]');
  const total = root.querySelector('[data-total]');
  const sum = root.querySelector('[data-sum]');
  const fill = root.querySelector('[data-fill]');
  const bar = root.querySelector('.info__bar');
  const base = `/projects/${projectId}/payments`;
  let block = null;

  const edit = (item) => formDialog({
    title: item ? 'Этап оплаты' : 'Новый этап оплаты',
    build: (body) => {
      const today = block.state.today;
      const title = textField('Название', { name: 'title', value: item?.title ?? '', hint: 'Например, «Предоплата» или «Дизайн и вёрстка».' });
      const amount = textField('Сумма, ₽', { name: 'amount', value: item ? String(item.amount) : '', max: 16, inputmode: 'numeric' });
      const due = dateField('Срок', 'due_on', item?.due_on);
      const stateGroup = el('fieldset', 'field');
      stateGroup.append(el('legend', 'field__label', 'Состояние'));
      const radios = el('div', 'dest');
      radios.setAttribute('role', 'radiogroup');
      radios.setAttribute('aria-label', 'Состояние этапа');
      Object.entries(PAYMENT_STATES).forEach(([key, name]) => {
        const label = el('label', 'dest__item');
        const input = el('input');
        input.type = 'radio';
        input.name = 'state';
        input.value = key;
        input.checked = key === (item?.state ?? 'planned');
        label.append(input, el('span', '', name));
        radios.append(label);
      });
      stateGroup.append(radios);
      const paid = dateField('Дата оплаты', 'paid_on', item?.paid_on ?? today);
      const sync = () => { paid.field.hidden = radios.querySelector('input:checked').value !== 'paid'; };
      radios.addEventListener('change', sync);
      sync();
      body.append(title.field, amount.field, due.field, stateGroup, paid.field);
      return {
        focus: () => title.input.focus(),
        read: () => {
          if (!title.input.value.trim()) return 'Напиши название этапа.';
          const rub = parseAmount(amount.input.value);
          if (!rub) return 'Сумма: целое число рублей, например 30 000.';
          if (due.input.value && !isDate(due.input.value)) return 'Срок: выбери дату.';
          const state = radios.querySelector('input:checked').value;
          if (state === 'paid') {
            if (!isDate(paid.input.value)) return 'Дата оплаты: выбери дату.';
            if (paid.input.value > today) return 'Дата оплаты не может быть в будущем.';
          }
          return {
            title: title.input.value,
            amount: rub,
            due_on: due.input.value || null,
            state,
            paid_on: state === 'paid' ? paid.input.value : null,
          };
        },
      };
    },
    save: (values) => (item ? block.call('PATCH', `/payments/${item.id}`, values) : block.call('POST', base, values)),
    remove: item ? {
      confirm: () => confirmDialog({ title: `Удалить этап «${item.title}»?`, text: 'Вернуть этап будет нельзя.', ok: 'Удалить', danger: true }),
      run: () => block.call('DELETE', `/payments/${item.id}`),
    } : null,
  });

  const paint = (item, state) => {
    const li = el('li', 'info__row');
    li.dataset.id = String(item.id);
    li.dataset.state = item.state;
    const main = el('div', 'info__main');
    const title = el('button', 'info__title', item.title);
    title.type = 'button';
    title.dataset.edit = '';
    title.title = item.title;
    title.addEventListener('click', () => edit(item));
    main.append(title);
    const meta = [];
    if (item.state === 'paid' && item.paid_on) meta.push(`оплачено ${dayLabel(item.paid_on, state.today)}`);
    else if (item.due_on) meta.push(`срок ${dayLabel(item.due_on, state.today)}`);
    const amount = el('span', 'info__amount', formatRub(item.amount));
    const menu = stateMenu(PAYMENT_STATES, item.state, `Этап «${item.title}»`, async (next) => {
      try {
        await block.call('PATCH', `/payments/${item.id}`, { state: next });
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    const side = el('div', 'info__side');
    side.append(menu);
    if (meta.length) side.append(el('span', 'info__note', meta.join(' · ')));
    const line = el('div', 'info__line');
    line.append(amount, side);
    main.append(line);
    li.append(main, actions());
    return li;
  };

  block = makeBlock(root, projectId, 'payments', paint);
  root.addEventListener('info:render', (e) => {
    sum.hidden = !e.detail.items.length;
    received.textContent = formatRub(e.detail.received);
    total.textContent = formatRub(e.detail.total);
    const pct = e.detail.total ? Math.min(100, Math.round((e.detail.received / e.detail.total) * 100)) : 0;
    fill.style.width = `${pct}%`;
    bar.classList.toggle('sect__bar--full', pct === 100);
  });
  block.render(block.state);
  root.querySelector('[data-add]').addEventListener('click', () => edit(null));
}
