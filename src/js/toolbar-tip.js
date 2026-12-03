// Подсказки кнопок панели редактора: один элемент в верхнем слое (popover), поэтому их не режут ни overflow родителей
// (окна, колонки), ни край панели. Позиция считается по окну: над кнопкой, при нехватке места — под ней, по ширине — внутри окна.
const SELECTOR = '.toolbar [data-tip], .table-tools [data-tip]';
const DELAY = 300;
const GAP = 6;
const EDGE = 8;

let tip = null;
let timer = 0;
let current = null;

const off = () => window.matchMedia('(max-width: 760px), (hover: none)').matches;

function element() {
  if (tip) return tip;
  tip = document.createElement('div');
  tip.className = 'tbtip';
  tip.setAttribute('popover', 'manual');
  tip.setAttribute('aria-hidden', 'true');
  document.body.append(tip);
  return tip;
}

function hide() {
  clearTimeout(timer);
  current = null;
  if (tip?.matches(':popover-open')) tip.hidePopover();
}

function place(target) {
  const el = element();
  el.textContent = target.dataset.tip ?? '';
  if (!el.textContent) return;
  if (!el.matches(':popover-open')) el.showPopover();
  const r = target.getBoundingClientRect();
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const left = Math.min(Math.max(r.left + r.width / 2 - w / 2, EDGE), Math.max(EDGE, window.innerWidth - w - EDGE));
  const above = r.top - h - GAP;
  el.style.left = `${Math.round(left)}px`;
  el.style.top = `${Math.round(above >= EDGE ? above : r.bottom + GAP)}px`;
}

function arm(target) {
  if (off() || target === current) return;
  hide();
  current = target;
  timer = window.setTimeout(() => {
    if (current === target && target.isConnected) place(target);
  }, DELAY);
}

export function initToolbarTip() {
  document.addEventListener('pointerover', (e) => {
    const target = e.target instanceof Element ? e.target.closest(SELECTOR) : null;
    if (target) arm(target);
    else if (current) hide();
  });
  document.addEventListener('focusin', (e) => {
    const target = e.target instanceof Element ? e.target.closest(SELECTOR) : null;
    if (target?.matches(':focus-visible')) arm(target);
  });
  document.addEventListener('focusout', hide);
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('keydown', hide, true);
  document.addEventListener('scroll', hide, true);
  window.addEventListener('blur', hide);
}
