import { line } from './text.js';
import { toast } from './toast.js';

function makeEditable(el) {
  try {
    el.contentEditable = 'plaintext-only';
  } catch {
    el.contentEditable = 'true';
  }
}

// Название, которое правится на месте. save(value) возвращает сохранённое значение.
// temporary: поле становится редактируемым только на время правки (переименование из меню).
export function editTitle(el, save, { max = 255, temporary = false } = {}) {
  let saved = el.textContent;
  let busy = false;

  const finish = () => {
    if (temporary) el.removeAttribute('contenteditable');
  };

  const onKey = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      el.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      el.textContent = saved;
      el.blur();
    }
  };

  const onPaste = (e) => {
    e.preventDefault();
    const text = line(e.clipboardData?.getData('text/plain'));
    const sel = window.getSelection();
    if (!sel?.rangeCount) return;
    const range = sel.getRangeAt(0);
    range.deleteContents();
    range.insertNode(document.createTextNode(text));
    range.collapse(false);
  };

  const onBlur = async () => {
    const value = line(el.textContent).slice(0, max);
    if (!value || value === saved || busy) {
      el.textContent = saved;
      finish();
      return;
    }
    busy = true;
    el.classList.add('is-saving');
    try {
      saved = (await save(value)) ?? value;
      el.textContent = saved;
    } catch (err) {
      el.textContent = saved;
      toast(err.message, 'error');
    } finally {
      busy = false;
      el.classList.remove('is-saving');
      finish();
    }
  };

  el.addEventListener('keydown', onKey);
  el.addEventListener('paste', onPaste);
  el.addEventListener('blur', onBlur);

  if (!temporary) {
    makeEditable(el);
    el.spellcheck = false;
    el.title = 'Нажми, чтобы переименовать';
  }

  return {
    start() {
      saved = el.textContent;
      makeEditable(el);
      el.focus();
      const range = document.createRange();
      range.selectNodeContents(el);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    },
    set(value) {
      saved = value;
      el.textContent = value;
    },
  };
}
