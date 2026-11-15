import { el } from './text.js';

function shell(title, wide) {
  const dialog = el('dialog', 'dialog');
  if (wide) dialog.style.width = 'min(920px, calc(100vw - 24px))';
  dialog.setAttribute('aria-label', title);
  const form = el('form', 'dialog__form');
  form.method = 'dialog';
  const body = el('div', 'dialog__body');
  body.append(el('h2', 'dialog__title', title));
  const foot = el('div', 'dialog__foot');
  form.append(body, foot);
  dialog.append(form);
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  return { dialog, form, body, foot };
}

export function button(label, kind = 'ghost', type = 'button') {
  const b = el('button', `btn btn--${kind}`, label);
  b.type = type;
  return b;
}

// choices: [{ label, value, kind }]; Escape и крестик дают null.
export function choose({ title, text, choices, content = null, wide = false }) {
  return new Promise((resolve) => {
    const { dialog, body, foot } = shell(title, wide);
    if (text) body.append(el('p', 'dialog__text', text));
    if (content) body.append(content);
    let result = null;
    choices.forEach((c) => {
      const b = button(c.label, c.kind || 'ghost');
      b.addEventListener('click', () => {
        result = c.value;
        dialog.close();
      });
      foot.append(b);
    });
    dialog.addEventListener('close', () => resolve(result));
    dialog.showModal();
  });
}

export async function confirmDialog({ title, text, ok = 'Готово', danger = false }) {
  const value = await choose({
    title,
    text,
    choices: [
      { label: 'Отменить', value: false },
      { label: ok, value: true, kind: danger ? 'danger' : 'primary' },
    ],
  });
  return value === true;
}

// Одна строка ввода. Возвращает строку или null.
export function inputDialog({ title, label, value = '', ok = 'Готово', placeholder = '', type = 'text', maxLength = 500 }) {
  return new Promise((resolve) => {
    const { dialog, form, body, foot } = shell(title, false);
    const field = el('label', 'field');
    field.append(el('span', 'field__label', label));
    const input = el('input', 'input');
    input.type = type;
    input.value = value;
    input.placeholder = placeholder;
    input.maxLength = maxLength;
    input.autocomplete = 'off';
    field.append(input);
    body.append(field);
    const cancel = button('Отменить');
    const submit = button(ok, 'primary', 'submit');
    foot.append(cancel, submit);
    let result = null;
    cancel.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      result = input.value;
      dialog.close();
    });
    dialog.addEventListener('close', () => resolve(result));
    dialog.showModal();
    input.focus();
    input.select();
  });
}

// Пустое окно: заголовок, тело и подвал. Содержимое, кнопки и showModal() — на вызывающем.
export function customDialog(title, { wide = false } = {}) {
  return shell(title, wide);
}

// Окно с произвольным содержимым и одной кнопкой «Закрыть». build(body, close) заполняет body.
export function infoDialog({ title, build, wide = false }) {
  const { dialog, body, foot } = shell(title, wide);
  const close = button('Закрыть');
  close.addEventListener('click', () => dialog.close());
  foot.append(close);
  build(body, () => dialog.close());
  dialog.showModal();
  return dialog;
}

// Окно под редактор заметки: содержимое строит сам редактор. Escape идёт через «Отменить» редактора.
export function editorDialog(title) {
  const dialog = el('dialog', 'dialog dialog--editor');
  dialog.setAttribute('aria-label', title);
  const host = el('div', 'dialog__editor');
  dialog.append(host);
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    host.querySelector('[data-editor-cancel]')?.click();
  });
  dialog.showModal();
  return { dialog, host };
}
