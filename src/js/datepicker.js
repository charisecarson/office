import { config } from './api.js';
import { el, icon } from './text.js';
import { placePopover } from './popover-place.js';
import { isDate } from './calendar-text.js';
import {
  MONTHS_SHORT, WEEKDAYS, daysIn, monthGrid, moveFocus, shiftMonth, clampIso, longText, longTextWeekday, monthTitle, parseIso, makeIso,
  formatTyped, parseTyped, maskTyped, withinLimits,
} from './datepicker-state.js';

// Свой выбор даты вместо системного (шаги 9.6.1 и 9.6.2). Каждое поле input[type=date] на странице, в том числе созданное позже
// в окне, получает строку для ввода даты с клавиатуры (17.11.2026) и кнопку календаря. Само поле остаётся источником значения «ГГГГ-ММ-ДД» (скрыто от
// глаз и клавиатуры): value, min, max, required, disabled и события input и change работают, как у обычного поля.
export function initDatePickers() {
  const scan = (root) => root.querySelectorAll?.('input[type="date"]').forEach(enhance);
  scan(document);
  new MutationObserver((records) => {
    records.forEach((r) => r.addedNodes.forEach((n) => {
      if (n.nodeType !== 1) return;
      if (n.matches('input[type="date"]')) enhance(n);
      else scan(n);
    }));
  }).observe(document.documentElement, { childList: true, subtree: true });
}

const valueProp = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
const todayIso = () => (isDate(config.today) ? config.today : new Date().toLocaleDateString('sv-SE'));

function enhance(input) {
  if (input.dataset.datefield) return;
  input.dataset.datefield = '1';
  const initial = isDate(input.value) ? input.value : '';
  input.type = 'text';
  valueProp.set.call(input, initial);
  input.classList.add('sr');
  input.tabIndex = -1;
  input.setAttribute('aria-hidden', 'true');
  input.autocomplete = 'off';

  const wrap = el('span', 'datefield');
  const field = el('input', 'input datefield__input');
  field.type = 'text';
  field.inputMode = 'numeric';
  field.maxLength = 10;
  field.autocomplete = 'off';
  field.placeholder = 'дд.мм.гггг';
  const button = el('button', 'icon-btn datefield__cal');
  button.type = 'button';
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-expanded', 'false');
  button.append(icon('calendar', 'icon--sm'));
  const pop = el('div', 'datepop');
  pop.setAttribute('popover', 'auto');
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Выбор даты');
  wrap.append(field, button, pop);
  input.before(wrap);

  const fieldLabel = () => input.closest('label')?.querySelector('.field__label')?.textContent?.trim() || 'Дата';
  let dirty = false;

  const paint = () => {
    const value = valueProp.get.call(input);
    if (!dirty) {
      field.value = formatTyped(value);
      field.removeAttribute('aria-invalid');
    }
    field.disabled = input.disabled;
    button.disabled = input.disabled;
    field.setAttribute('aria-label', `${fieldLabel()}, дд.мм.гггг`);
    button.setAttribute('aria-label', `${fieldLabel()}: ${isDate(value) ? longText(value) : 'не выбрана'}. Открыть календарь`);
  };
  Object.defineProperty(input, 'value', {
    configurable: true,
    get() { return valueProp.get.call(this); },
    set(v) {
      valueProp.set.call(this, isDate(v) ? v : '');
      dirty = false;
      paint();
    },
  });
  input.focus = () => field.focus();
  new MutationObserver(paint).observe(input, { attributes: true, attributeFilter: ['disabled', 'min', 'max', 'required'] });

  const commit = (value) => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };

  let view = { y: 0, m: 0 };
  let focus = '';
  let mode = 'days';

  const limits = () => ({ min: input.min, max: input.max });
  const close = () => {
    if (pop.matches(':popover-open')) pop.hidePopover();
  };
  const pick = (iso) => {
    commit(iso);
    close();
    field.focus();
  };

  const place = () => placePopover(pop, wrap);

  const nav = (label, rotate, onClick) => {
    const b = el('button', 'icon-btn icon-btn--sm datepop__nav');
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.append(icon('chev-right', rotate ? 'icon--sm icon--flip' : 'icon--sm'));
    b.addEventListener('click', onClick);
    return b;
  };

  const render = (keepFocus = false) => {
    const { min, max } = limits();
    const selected = valueProp.get.call(input);
    const today = todayIso();
    pop.replaceChildren();

    const head = el('div', 'datepop__head');
    const title = el('button', 'datepop__title');
    title.type = 'button';
    title.setAttribute('aria-live', 'polite');
    if (mode === 'days') {
      title.textContent = monthTitle(view.y, view.m);
      title.setAttribute('aria-label', `${title.textContent}. Выбрать месяц и год`);
      title.addEventListener('click', () => {
        mode = 'months';
        render();
        pop.querySelector('[aria-current], .datepop__month')?.focus();
      });
      head.append(
        nav('Предыдущий месяц', true, () => {
          view = shiftMonth(view.y, view.m, -1);
          render();
          pop.querySelector('.datepop__nav')?.focus();
        }),
        title,
        nav('Следующий месяц', false, () => {
          view = shiftMonth(view.y, view.m, 1);
          render();
          pop.querySelectorAll('.datepop__nav')[1]?.focus();
        }),
      );
    } else {
      title.textContent = String(view.y);
      title.setAttribute('aria-label', `${view.y} год. Вернуться к дням`);
      title.addEventListener('click', () => {
        mode = 'days';
        render();
        pop.querySelector('.datepop__title')?.focus();
      });
      head.append(
        nav('Предыдущий год', true, () => {
          view.y -= 1;
          render();
          pop.querySelector('.datepop__nav')?.focus();
        }),
        title,
        nav('Следующий год', false, () => {
          view.y += 1;
          render();
          pop.querySelectorAll('.datepop__nav')[1]?.focus();
        }),
      );
    }
    pop.append(head);

    if (mode === 'months') {
      const months = el('div', 'datepop__months');
      MONTHS_SHORT.forEach((name, i) => {
        const b = el('button', 'datepop__month', name);
        b.type = 'button';
        const p = parseIso(selected);
        if (p && p.y === view.y && p.m === i + 1) b.setAttribute('aria-current', 'true');
        b.disabled = (isDate(max) && makeIso(view.y, i + 1, 1) > max) || (isDate(min) && makeIso(view.y, i + 1, daysIn(view.y, i + 1)) < min);
        b.addEventListener('click', () => {
          view = { y: view.y, m: i + 1 };
          mode = 'days';
          focus = clampIso(makeIso(view.y, view.m, Math.min(parseIso(focus || today)?.d ?? 1, 28)), min, max);
          render();
          pop.querySelector('.datepop__day[tabindex="0"]')?.focus();
        });
        months.append(b);
      });
      pop.append(months);
    } else {
      const grid = el('div', 'datepop__grid');
      grid.setAttribute('role', 'grid');
      grid.setAttribute('aria-label', monthTitle(view.y, view.m));
      const heads = el('div', 'datepop__week');
      heads.setAttribute('role', 'row');
      WEEKDAYS.forEach((d) => {
        const c = el('span', 'datepop__wd', d);
        c.setAttribute('role', 'columnheader');
        heads.append(c);
      });
      grid.append(heads);
      const cells = monthGrid(view.y, view.m, { selected, today, min, max });
      const rovingIso = cells.some((c) => c.iso === focus && c.inMonth) ? focus : (cells.find((c) => c.selected && c.inMonth) ?? cells.find((c) => c.today && c.inMonth) ?? cells.find((c) => c.inMonth && !c.disabled) ?? cells.find((c) => c.inMonth)).iso;
      focus = rovingIso;
      for (let w = 0; w < 6; w += 1) {
        const row = el('div', 'datepop__row');
        row.setAttribute('role', 'row');
        cells.slice(w * 7, w * 7 + 7).forEach((c) => {
          const cell = el('span', 'datepop__cell');
          cell.setAttribute('role', 'gridcell');
          if (c.selected) cell.setAttribute('aria-selected', 'true');
          const b = el('button', 'datepop__day', String(c.day));
          b.type = 'button';
          b.dataset.iso = c.iso;
          b.tabIndex = c.iso === rovingIso ? 0 : -1;
          b.setAttribute('aria-label', longTextWeekday(c.iso));
          if (!c.inMonth) b.dataset.out = '1';
          if (c.today) {
            b.dataset.today = '1';
            b.setAttribute('aria-current', 'date');
          }
          if (c.selected) b.dataset.selected = '1';
          if (c.disabled) b.setAttribute('aria-disabled', 'true');
          b.addEventListener('click', () => {
            if (!c.disabled) pick(c.iso);
          });
          cell.append(b);
          row.append(cell);
        });
        grid.append(row);
      }
      pop.append(grid);

      const foot = el('div', 'datepop__foot');
      const now = el('button', 'btn btn--ghost btn--sm', 'Сегодня');
      now.type = 'button';
      now.disabled = (isDate(min) && today < min) || (isDate(max) && today > max);
      now.addEventListener('click', () => pick(today));
      foot.append(now);
      if (selected && !input.required) {
        const clear = el('button', 'btn btn--ghost btn--sm', 'Убрать');
        clear.type = 'button';
        clear.addEventListener('click', () => pick(''));
        foot.append(clear);
      }
      pop.append(foot);
    }
    if (keepFocus) pop.querySelector(`.datepop__day[data-iso="${focus}"]`)?.focus();
    if (pop.matches(':popover-open')) place();
  };

  const open = () => {
    if (button.disabled || pop.matches(':popover-open')) return;
    const value = valueProp.get.call(input);
    const { min, max } = limits();
    const start = isDate(value) ? value : clampIso(todayIso(), min, max);
    const p = parseIso(start);
    view = { y: p.y, m: p.m };
    focus = start;
    mode = 'days';
    render();
    pop.showPopover();
    place();
    pop.querySelector('.datepop__day[tabindex="0"]')?.focus();
  };

  const onScroll = () => {
    if (pop.matches(':popover-open')) place();
  };
  button.addEventListener('click', open);
  pop.addEventListener('toggle', (e) => {
    button.setAttribute('aria-expanded', String(e.newState === 'open'));
    if (e.newState === 'open') {
      window.addEventListener('resize', close);
      window.addEventListener('scroll', onScroll, true);
    } else {
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', onScroll, true);
      field.focus({ preventScroll: true });
    }
  });

  // Кнопки календаря перерисовываются при щелчке: к моменту, когда щелчок дойдёт до страницы, их уже нет в документе,
  // и меню вокруг поля сочло бы щелчок внешним и закрылось. Щелчок внутри календаря дальше не идёт.
  pop.addEventListener('click', (e) => e.stopPropagation());

  pop.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      field.focus();
      return;
    }
    const day = e.target.closest?.('.datepop__day');
    if (!day || mode !== 'days') return;
    const to = moveFocus(day.dataset.iso, e.key, e.shiftKey);
    if (!to) return;
    e.preventDefault();
    const p = parseIso(to);
    if (p.y !== view.y || p.m !== view.m) view = { y: p.y, m: p.m };
    focus = to;
    render(true);
  });
  pop.addEventListener('keydown', (e) => {
    const day = e.target.closest?.('.datepop__day');
    if (day && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      day.click();
    }
  });

  // Набор с клавиатуры. Полная дата, подходящая под min и max, принимается сразу; короткую запись (17.11.26) и пустую строку
  // принимают Enter и уход из поля; непонятное возвращается к прежней дате.
  const apply = () => {
    const text = field.value.trim();
    const { min, max } = limits();
    if (text === '') {
      if (input.required) return false;
      commit('');
      return true;
    }
    const iso = parseTyped(text);
    if (!iso || !withinLimits(iso, min, max)) return false;
    commit(iso);
    return true;
  };
  const settle = () => {
    dirty = false;
    paint();
  };
  field.addEventListener('input', (e) => {
    const masked = maskTyped(field.value, String(e.inputType).startsWith('delete'));
    if (masked !== field.value) field.value = masked;
    dirty = true;
    field.removeAttribute('aria-invalid');
    if (masked.length < 10) return;
    if (apply()) settle();
    else field.setAttribute('aria-invalid', 'true');
  });
  field.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && dirty) {
      if (apply()) settle();
      else {
        e.preventDefault();
        field.setAttribute('aria-invalid', 'true');
      }
    } else if (e.key === 'ArrowDown' || e.key === 'F4') {
      e.preventDefault();
      open();
    } else if (e.key === 'Escape' && dirty) {
      e.preventDefault();
      e.stopPropagation();
      settle();
    }
  });
  field.addEventListener('blur', () => {
    if (!dirty) return;
    if (!apply()) field.removeAttribute('aria-invalid');
    settle();
  });

  paint();
}
