import { el, icon } from '../text.js';

// Свой выпадающий список вместо системного: исходный <select> остаётся источником значения (value, change, data-fk работают как прежде),
// на экране кнопка и список из его пунктов. Возвращает элемент, который нужно вставить в страницу вместо select.
const valueSet = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
let seq = 0;

export function enhanceSelect(sel) {
  const wrap = el('span', `gs ${sel.className.replace(/\binput\b/, '').trim()}`);
  const btn = el('button', 'input gs__b');
  btn.type = 'button';
  btn.setAttribute('aria-haspopup', 'listbox');
  btn.setAttribute('aria-expanded', 'false');
  const label = el('span', 'gs__t');
  btn.append(label, icon('chev-down', 'icon--sm'));
  const list = el('ul', 'gs__l');
  list.setAttribute('role', 'listbox');
  list.id = `gs-${++seq}`;
  list.hidden = true;
  list.tabIndex = -1;
  btn.setAttribute('aria-controls', list.id);
  sel.hidden = true;
  sel.removeAttribute('class');
  wrap.append(sel, btn, list);

  const opts = () => [...sel.options];
  const paint = () => {
    const o = sel.selectedOptions[0];
    label.textContent = o ? o.textContent : '';
    const name = sel.getAttribute('aria-label');
    if (name) btn.setAttribute('aria-label', `${name}: ${label.textContent}`);
  };
  Object.defineProperty(sel, 'value', {
    get() {
      return Reflect.apply(valueSet.get, sel, []);
    },
    set(v) {
      Reflect.apply(valueSet.set, sel, [v]);
      paint();
    },
  });
  new MutationObserver(paint).observe(sel, { childList: true, subtree: true });
  paint();

  let items = [];
  let cur = 0;
  const mark = (i, scroll = true) => {
    cur = Math.max(0, Math.min(items.length - 1, i));
    items.forEach((li, k) => li.classList.toggle('is-cur', k === cur));
    if (scroll) items[cur]?.scrollIntoView({ block: 'nearest' });
    btn.setAttribute('aria-activedescendant', items[cur]?.id ?? '');
  };
  const close = (focus = true) => {
    if (list.hidden) return;
    list.hidden = true;
    wrap.classList.remove('is-open', 'is-up');
    btn.setAttribute('aria-expanded', 'false');
    btn.removeAttribute('aria-activedescendant');
    document.removeEventListener('pointerdown', away, true);
    if (focus) btn.focus({ preventScroll: true });
  };
  const away = (e) => {
    if (!wrap.contains(e.target)) close(false);
  };
  const choose = (i) => {
    const v = opts()[i]?.value;
    close();
    if (v === undefined || v === sel.value) return;
    sel.value = v;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const open = () => {
    if (!list.hidden || sel.disabled) return;
    list.replaceChildren();
    items = opts().map((o, i) => {
      const li = el('li', `gs__o${o.selected ? ' is-on' : ''}`);
      li.id = `${list.id}-${i}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', String(o.selected));
      li.append(el('span', '', o.textContent));
      if (o.selected) li.append(icon('check', 'icon--sm'));
      li.addEventListener('pointerdown', (e) => e.preventDefault());
      li.addEventListener('click', () => choose(i));
      return li;
    });
    list.append(...items);
    list.hidden = false;
    wrap.classList.add('is-open');
    btn.setAttribute('aria-expanded', 'true');
    const r = btn.getBoundingClientRect();
    const h = Math.min(list.scrollHeight, 280);
    if (r.bottom + h + 8 > innerHeight && r.top > innerHeight - r.bottom) wrap.classList.add('is-up');
    mark(Math.max(0, sel.selectedIndex));
    document.addEventListener('pointerdown', away, true);
  };
  btn.addEventListener('click', () => (list.hidden ? open() : close()));
  btn.addEventListener('keydown', (e) => {
    const k = e.key;
    if (list.hidden) {
      if (k === 'ArrowDown' || k === 'ArrowUp') {
        e.preventDefault();
        open();
      }
      return;
    }
    if (k === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (k === 'ArrowDown') {
      e.preventDefault();
      mark(cur + 1);
    } else if (k === 'ArrowUp') {
      e.preventDefault();
      mark(cur - 1);
    } else if (k === 'Home' || k === 'End') {
      e.preventDefault();
      mark(k === 'Home' ? 0 : items.length - 1);
    } else if (k === 'Enter' || k === ' ') {
      e.preventDefault();
      choose(cur);
    } else if (k === 'Tab') {
      close(false);
    }
  });
  btn.addEventListener('blur', () => {
    if (!list.hidden && !wrap.matches(':hover')) close(false);
  });
  return wrap;
}
