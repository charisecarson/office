import { el, icon } from './text.js';
import { placePopover } from './popover-place.js';
import {
  HOURS, MINUTES, GRID_COLS, isClock, splitClock, makeClock, parseClock, maskClock, nearestMinute, moveGrid, hoursText, minutesText,
} from './timepicker-state.js';

// Свой выбор времени вместо системного (24 часа). Каждое поле input[type=time] на странице, в том числе созданное позже в окне,
// получает строку для ввода «ЧЧ:ММ» и кнопку часов. Само поле остаётся источником значения «ЧЧ:ММ» (скрыто от глаз и клавиатуры):
// value, disabled, required и события input и change работают, как у обычного поля. Окно устроено как выбор даты (datepicker.js):
// те же popover, поверхность и ячейки (datepop*), положение у поля — popover-place.js.
export function initTimePickers() {
  const scan = (root) => root.querySelectorAll?.('input[type="time"]').forEach(enhance);
  scan(document);
  new MutationObserver((records) => {
    records.forEach((r) => r.addedNodes.forEach((n) => {
      if (n.nodeType !== 1) return;
      if (n.matches('input[type="time"]')) enhance(n);
      else scan(n);
    }));
  }).observe(document.documentElement, { childList: true, subtree: true });
}

const valueProp = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');

function enhance(input) {
  if (input.dataset.timefield) return;
  input.dataset.timefield = '1';
  const initial = isClock(input.value) ? input.value : '';
  input.type = 'text';
  valueProp.set.call(input, initial);
  input.classList.add('sr');
  input.tabIndex = -1;
  input.setAttribute('aria-hidden', 'true');
  input.autocomplete = 'off';

  const wrap = el('span', 'datefield timefield');
  const field = el('input', 'input datefield__input');
  field.type = 'text';
  field.inputMode = 'numeric';
  field.maxLength = 5;
  field.autocomplete = 'off';
  field.placeholder = 'чч:мм';
  const button = el('button', 'icon-btn datefield__cal');
  button.type = 'button';
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-expanded', 'false');
  button.append(icon('clock', 'icon--sm'));
  const pop = el('div', 'datepop timepop');
  pop.setAttribute('popover', 'auto');
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Выбор времени');
  wrap.append(field, button, pop);
  input.before(wrap);

  const fieldLabel = () => input.getAttribute('aria-label') || input.closest('label')?.querySelector('.field__label')?.textContent?.trim() || 'Время';
  let dirty = false;

  const paint = () => {
    const value = valueProp.get.call(input);
    if (!dirty) {
      field.value = value;
      field.removeAttribute('aria-invalid');
    }
    field.disabled = input.disabled;
    button.disabled = input.disabled;
    field.setAttribute('aria-label', `${fieldLabel()}, чч:мм, 24 часа`);
    button.setAttribute('aria-label', `${fieldLabel()}: ${isClock(value) ? value : 'не выбрано'}. Открыть выбор времени`);
  };
  Object.defineProperty(input, 'value', {
    configurable: true,
    get() { return valueProp.get.call(this); },
    set(v) {
      valueProp.set.call(this, isClock(v) ? v : '');
      dirty = false;
      paint();
    },
  });
  input.focus = () => field.focus();
  new MutationObserver(paint).observe(input, { attributes: true, attributeFilter: ['disabled', 'required'] });
  input.form?.addEventListener('reset', () => setTimeout(() => {
    dirty = false;
    paint();
  }));

  const commit = (value) => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };

  // ---------- Окно ----------

  let hour = null;
  let minute = null;
  const group = (label, cells) => {
    const g = el('div', 'timepop__grid');
    g.setAttribute('role', 'group');
    g.setAttribute('aria-label', label);
    g.append(...cells);
    return g;
  };
  const cell = (text, label, onPick) => {
    const b = el('button', 'datepop__day timepop__cell', text);
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.addEventListener('click', () => onPick());
    return b;
  };
  const hourCells = HOURS.map((h) => cell(String(h).padStart(2, '0'), hoursText(h), () => {
    hour = h;
    minute ??= 0;
    sync();
    rove(minuteCells, minuteCells.findIndex((c) => Number(c.dataset.v) === nearestMinute(minute)), true);
  }));
  const minuteCells = MINUTES.map((m) => cell(String(m).padStart(2, '0'), minutesText(m), () => {
    minute = m;
    sync();
    if (hour === null) rove(hourCells, 0, true);
    else done();
  }));
  hourCells.forEach((c, i) => { c.dataset.v = String(HOURS[i]); });
  minuteCells.forEach((c, i) => { c.dataset.v = String(MINUTES[i]); });

  const clear = el('button', 'btn btn--ghost btn--sm', 'Убрать');
  clear.type = 'button';
  const ok = el('button', 'btn btn--primary btn--sm', 'Готово');
  ok.type = 'button';
  const sum = el('output', 'timepop__sum');
  const end = el('div', 'timepop__end');
  end.append(sum, ok);
  const foot = el('div', 'timepop__foot');
  foot.append(clear, end);
  pop.append(el('p', 'timepop__h', 'Часы'), group('Часы', hourCells), el('p', 'timepop__h timepop__h--min', 'Минуты, шаг 5'), group('Минуты, шаг 5', minuteCells), foot);

  // Одна кнопка сетки в табуляции (ту, где фокус или выбор); стрелки двигают её.
  const roved = (cells) => cells.findIndex((c) => c.getAttribute('tabindex') === '0');
  const rove = (cells, index, focus = false) => {
    cells.forEach((c, i) => { c.tabIndex = i === index ? 0 : -1; });
    if (focus) cells[index]?.focus();
  };
  const mark = (cells, value) => {
    let found = -1;
    cells.forEach((c, i) => {
      const on = value !== null && Number(c.dataset.v) === value;
      if (on) {
        c.dataset.selected = '1';
        found = i;
      } else delete c.dataset.selected;
      c.setAttribute('aria-pressed', String(on));
    });
    return found;
  };
  function sync() {
    const h = mark(hourCells, hour);
    const m = mark(minuteCells, minute);
    if (h >= 0) rove(hourCells, h);
    else if (roved(hourCells) < 0) rove(hourCells, new Date().getHours());
    if (m >= 0) rove(minuteCells, m);
    else if (minute !== null) rove(minuteCells, minuteCells.findIndex((c) => Number(c.dataset.v) === nearestMinute(minute)));
    else if (roved(minuteCells) < 0) rove(minuteCells, 0);
    sum.textContent = hour === null ? '—:—' : makeClock(hour, minute ?? 0);
    ok.disabled = hour === null;
    clear.hidden = input.required || !isClock(valueProp.get.call(input));
  }

  const close = () => {
    if (pop.matches(':popover-open')) pop.hidePopover();
  };
  const done = () => {
    if (hour === null) return;
    commit(makeClock(hour, minute ?? 0));
    close();
    field.focus();
  };
  const place = () => placePopover(pop, wrap);

  const open = () => {
    if (button.disabled || pop.matches(':popover-open')) return;
    const cur = splitClock(valueProp.get.call(input));
    hour = cur ? cur.h : null;
    minute = cur ? cur.m : null;
    pop.querySelectorAll('[tabindex]').forEach((n) => n.removeAttribute('tabindex'));
    sync();
    pop.showPopover();
    place();
    hourCells[roved(hourCells)]?.focus();
  };

  const onViewport = () => {
    if (pop.matches(':popover-open')) place();
  };
  button.addEventListener('click', open);
  pop.addEventListener('toggle', (e) => {
    button.setAttribute('aria-expanded', String(e.newState === 'open'));
    if (e.newState === 'open') {
      window.visualViewport?.addEventListener('resize', place);
      window.visualViewport?.addEventListener('scroll', place);
      window.addEventListener('resize', onViewport);
      window.addEventListener('scroll', onViewport, true);
    } else {
      window.visualViewport?.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('scroll', place);
      window.removeEventListener('resize', onViewport);
      window.removeEventListener('scroll', onViewport, true);
      field.focus({ preventScroll: true });
    }
  });
  clear.addEventListener('click', () => {
    commit('');
    close();
    field.focus();
  });
  ok.addEventListener('click', done);
  // Щелчок внутри окна дальше не идёт: окно вокруг поля сочло бы его внешним (как у выбора даты).
  pop.addEventListener('click', (e) => e.stopPropagation());

  // Клавиатура окна: Escape закрывает и возвращает фокус в поле; Tab ходит по кругу внутри окна;
  // стрелки, Home и End двигают фокус в сетке; Enter и пробел выбирают (кнопки делают это сами).
  pop.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      field.focus();
      return;
    }
    if (e.key === 'Tab') {
      const order = [hourCells[roved(hourCells)], minuteCells[roved(minuteCells)], clear, ok].filter((n) => n && !n.hidden && !n.disabled);
      const i = order.indexOf(document.activeElement);
      const next = order[(i + (e.shiftKey ? -1 : 1) + order.length) % order.length];
      e.preventDefault();
      next.focus();
      return;
    }
    const cells = hourCells.includes(e.target) ? hourCells : (minuteCells.includes(e.target) ? minuteCells : null);
    if (!cells) return;
    const to = moveGrid(cells.indexOf(e.target), e.key, cells.length, GRID_COLS);
    if (to === null) return;
    e.preventDefault();
    rove(cells, to, true);
  });

  // Набор с клавиатуры. Полное время принимается сразу; короткая запись (9:30, 930, 9) и пустая строка — по Enter и при уходе
  // из поля; непонятное возвращается к прежнему времени.
  const apply = () => {
    const text = field.value.trim();
    if (text === '') {
      if (input.required) return false;
      commit('');
      return true;
    }
    const clock = parseClock(text);
    if (!clock) return false;
    commit(clock);
    return true;
  };
  const settle = () => {
    dirty = false;
    paint();
  };
  field.addEventListener('input', (e) => {
    const masked = maskClock(field.value, String(e.inputType).startsWith('delete'));
    if (masked !== field.value) field.value = masked;
    dirty = true;
    field.removeAttribute('aria-invalid');
    if (masked.length < 5) return;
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
