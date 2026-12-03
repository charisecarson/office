import { el, icon } from './text.js';
import { placePopover } from './popover-place.js';

// Свой выпадающий список вместо системного <select>, в оформлении окон «День» (datepicker.js) и «Начало» (timepicker.js):
// нативный popover="auto" поверх <dialog>, те же скругления, тень и нейтральная палитра без рамки и синего цвета.
// Исходный <select> остаётся в DOM (скрыт классом sr): value, disabled, focus() и события input/change работают, как обычно.
const valueProp = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');

let seq = 0;

export function enhanceSelect(select) {
  if (select.dataset.selectpop) return select.closest('.selpop-wrap') || select;
  select.dataset.selectpop = '1';

  const wrap = el('span', 'selpop-wrap');
  const text = el('span', 'selpop__text');
  const btn = el('button', 'input selpop__btn');
  btn.type = 'button';
  btn.setAttribute('aria-haspopup', 'listbox');
  btn.setAttribute('aria-expanded', 'false');
  btn.append(text, icon('chev-down', 'icon--sm'));

  const popId = `selpop-${++seq}`;
  const pop = el('div', 'datepop selpop');
  pop.id = popId;
  pop.setAttribute('popover', 'auto');
  pop.setAttribute('role', 'listbox');
  pop.tabIndex = -1;

  if (select.parentNode) select.before(wrap);
  select.classList.add('sr');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  wrap.append(btn, pop, select);

  const fieldLabel = () => select.getAttribute('aria-label')
    || select.closest('label')?.querySelector('.field__label')?.textContent?.trim()
    || '';

  const paint = () => {
    const cur = valueProp.get.call(select);
    const opt = Array.from(select.options).find((o) => o.value === cur) || select.options[0];
    text.textContent = opt ? opt.textContent : '';
    btn.dataset.val = cur;
    btn.disabled = select.disabled;
  };

  Object.defineProperty(select, 'value', {
    configurable: true,
    get() { return valueProp.get.call(this); },
    set(v) {
      valueProp.set.call(this, v);
      paint();
    },
  });
  select.focus = (opts) => btn.focus(opts);
  select.addEventListener('change', paint);
  new MutationObserver(paint).observe(select, { attributes: true, attributeFilter: ['disabled'], childList: true, subtree: true });

  const close = () => {
    if (pop.matches(':popover-open')) pop.hidePopover();
  };

  const place = () => {
    const r = btn.getBoundingClientRect();
    pop.style.minWidth = `${Math.max(164, Math.round(r.width))}px`;
    placePopover(pop, btn, { gap: 6, edge: 12 });
  };

  const pick = (val) => {
    const prev = valueProp.get.call(select);
    valueProp.set.call(select, val);
    paint();
    close();
    btn.focus();
    if (val !== prev) {
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
  };

  const render = () => {
    const cur = valueProp.get.call(select);
    pop.setAttribute('aria-label', fieldLabel() || 'Выбор');
    pop.replaceChildren(...Array.from(select.options).map((o) => {
      const selected = o.value === cur;
      const item = el('button', 'selpop__opt');
      item.type = 'button';
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(selected));
      item.dataset.val = o.value;
      if (o.disabled) item.disabled = true;
      item.append(el('span', 'selpop__opt-t', o.textContent));
      if (selected) item.append(icon('check', 'icon--sm'));
      item.addEventListener('click', () => pick(o.value));
      return item;
    }));
  };

  const open = () => {
    if (btn.disabled || pop.matches(':popover-open')) return;
    render();
    pop.showPopover();
    place();
    const active = pop.querySelector('.selpop__opt[aria-selected="true"]') || pop.querySelector('.selpop__opt');
    active?.focus();
  };

  let wasOpen = false;
  btn.addEventListener('pointerdown', () => {
    wasOpen = pop.matches(':popover-open');
  });
  btn.addEventListener('click', () => {
    if (wasOpen) {
      wasOpen = false;
      return;
    }
    if (pop.matches(':popover-open')) close();
    else open();
  });
  btn.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      open();
    }
  });

  pop.addEventListener('toggle', (e) => {
    const isOpen = e.newState === 'open';
    btn.setAttribute('aria-expanded', String(isOpen));
    if (isOpen) btn.setAttribute('aria-controls', popId);
    else btn.removeAttribute('aria-controls');
  });

  pop.addEventListener('click', (e) => e.stopPropagation());

  pop.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      btn.focus();
      return;
    }
    if (e.key === 'Tab') {
      close();
      return;
    }
    const opts = Array.from(pop.querySelectorAll('.selpop__opt:not(:disabled)'));
    if (!opts.length) return;
    const i = opts.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      opts[(i + 1) % opts.length].focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      opts[(i - 1 + opts.length) % opts.length].focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      opts[0].focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      opts[opts.length - 1].focus();
    }
  });

  const onResize = () => {
    if (!pop.isConnected) {
      window.removeEventListener('resize', onResize);
      return;
    }
    close();
  };
  const onScroll = (e) => {
    if (!pop.isConnected) {
      window.removeEventListener('scroll', onScroll, true);
      return;
    }
    if (e.target !== pop && pop.matches(':popover-open')) place();
  };
  window.addEventListener('resize', onResize);
  window.addEventListener('scroll', onScroll, true);

  paint();
  return wrap;
}
