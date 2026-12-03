import { clampPlace } from './focus-state.js';

const STEP = 16;
const STEP_BIG = 64;
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

// Положение карточки: переменные --fx, --fy действуют только в CSS для планшета и компьютера; без положения карточка
// стоит по умолчанию (внизу слева). Положение показывается поправленным под размер окна, а в памяти остаётся выбранное.
export function paintPlace(root, place, enabled) {
  if (!enabled || place.x === null || root.hidden) {
    root.removeAttribute('data-placed');
    root.style.removeProperty('--fx');
    root.style.removeProperty('--fy');
    return;
  }
  const p = clampPlace(place.x, place.y, root.offsetWidth, root.offsetHeight, document.documentElement.clientWidth, document.documentElement.clientHeight);
  root.style.setProperty('--fx', `${p.x}px`);
  root.style.setProperty('--fy', `${p.y}px`);
  root.dataset.placed = '';
}

// Ручка: мышь, касание и перо (pointer events), стрелки с клавиатуры (Shift — крупный шаг), Escape возвращает положение,
// с которого начали (при перетаскивании — до нажатия, при стрелках — до фокуса на ручке или последнего Enter).
export function attachDrag({ root, handle, enabled, get, set }) {
  let drag = null;
  let base = null;

  const current = () => {
    const r = root.getBoundingClientRect();
    return { x: r.left, y: r.top };
  };
  const fit = (x, y) => clampPlace(x, y, root.offsetWidth, root.offsetHeight, document.documentElement.clientWidth, document.documentElement.clientHeight);
  const live = (x, y) => {
    const p = fit(x, y);
    root.style.setProperty('--fx', `${p.x}px`);
    root.style.setProperty('--fy', `${p.y}px`);
    root.dataset.placed = '';
    return p;
  };

  const finish = (commit) => {
    if (!drag) return;
    const { id, last, from } = drag;
    drag = null;
    document.removeEventListener('keydown', onEscape, true);
    root.removeAttribute('data-dragging');
    if (handle.hasPointerCapture?.(id)) handle.releasePointerCapture(id);
    if (commit && last) set({ ...get(), x: last.x, y: last.y });
    else paintPlace(root, { ...get(), x: from.x, y: from.y }, enabled());
    if (document.activeElement === handle) base = { ...get() };
  };

  function onEscape(e) {
    if (e.key !== 'Escape' || !drag) return;
    e.preventDefault();
    e.stopPropagation();
    finish(false);
  }

  handle.addEventListener('pointerdown', (e) => {
    if (!enabled() || (e.pointerType === 'mouse' && e.button !== 0) || drag) return;
    e.preventDefault();
    const at = current();
    drag = { id: e.pointerId, ox: e.clientX - at.x, oy: e.clientY - at.y, from: { x: get().x, y: get().y }, last: null };
    handle.setPointerCapture(e.pointerId);
    root.dataset.dragging = 'true';
    document.addEventListener('keydown', onEscape, true);
    handle.focus({ preventScroll: true });
  });
  handle.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.last = live(e.clientX - drag.ox, e.clientY - drag.oy);
  });
  handle.addEventListener('pointerup', (e) => {
    if (drag && e.pointerId === drag.id) finish(true);
  });
  handle.addEventListener('pointercancel', (e) => {
    if (drag && e.pointerId === drag.id) finish(false);
  });

  handle.addEventListener('focus', () => {
    base = { ...get() };
  });
  handle.addEventListener('blur', () => {
    base = null;
  });
  handle.addEventListener('keydown', (e) => {
    if (drag || !enabled()) return;
    const dir = ARROWS[e.key];
    if (dir) {
      e.preventDefault();
      const step = e.shiftKey ? STEP_BIG : STEP;
      const at = current();
      const p = fit(at.x + dir[0] * step, at.y + dir[1] * step);
      set({ ...get(), x: p.x, y: p.y });
    } else if (e.key === 'Escape' && base && (base.x !== get().x || base.y !== get().y)) {
      e.preventDefault();
      e.stopPropagation();
      set({ ...get(), x: base.x, y: base.y });
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      base = { ...get() };
    }
  });
}
