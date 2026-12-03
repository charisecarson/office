// Положение всплывающего окна (popover) у поля: под ним, а если не умещается, то над ним; в пределах видимой области,
// которую экранная клавиатура на телефоне сужает (visualViewport). Окно выше видимой области получает прокрутку.
export function placePopover(pop, anchor, { gap = 6, edge = 12 } = {}) {
  const vv = window.visualViewport;
  const vh = vv ? vv.height : window.innerHeight;
  const top0 = vv ? vv.offsetTop : 0;
  const vw = document.documentElement.clientWidth;
  pop.style.maxHeight = `${Math.max(120, vh - edge * 2)}px`;
  pop.style.overflowY = 'auto';
  const rect = anchor.getBoundingClientRect();
  const w = pop.offsetWidth;
  const h = pop.offsetHeight;
  const left = Math.max(edge, Math.min(rect.left, vw - w - edge));
  let top = rect.bottom + gap;
  if (top + h > top0 + vh - edge && rect.top - gap - h > top0 + edge) top = rect.top - gap - h;
  top = Math.max(top0 + edge, Math.min(top, top0 + vh - h - edge));
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
}
