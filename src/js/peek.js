// Окошко с началом поста у значка «i» в строке задачи: по наведению и по фокусу. HTML берётся из <template data-peek>
// той же строки; он очищен на сервере (Sanitizer), отдаётся только владелице. На телефоне значок скрыт стилями.
let box = null;
let current = null;
let timer = 0;

const templateOf = (li) => li.querySelector(':scope > template[data-peek], :scope > details > template[data-peek]');

function ensureBox() {
  if (box) return box;
  box = document.createElement('div');
  box.className = 'peek prose';
  box.id = 'peek-box';
  box.setAttribute('role', 'tooltip');
  box.hidden = true;
  document.body.append(box);
  return box;
}

function show(btn) {
  const tpl = templateOf(btn.closest('li[data-id]'));
  if (!tpl) return;
  const el = ensureBox();
  el.replaceChildren(tpl.content.cloneNode(true));
  el.hidden = false;
  current = btn;
  btn.setAttribute('aria-describedby', el.id);

  const r = btn.getBoundingClientRect();
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const left = Math.max(8, Math.min(r.left - 8, innerWidth - w - 8));
  const top = r.bottom + 8 + h > innerHeight - 8 ? Math.max(8, r.top - h - 8) : r.bottom + 8;
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
}

function hide() {
  clearTimeout(timer);
  if (!box || !current) return;
  box.hidden = true;
  box.replaceChildren();
  current.removeAttribute('aria-describedby');
  current = null;
}

export function initPeek(root) {
  const open = (e) => {
    const btn = e.target.closest?.('[data-peek-btn]');
    if (!btn || !root.contains(btn) || btn === current) return;
    clearTimeout(timer);
    timer = setTimeout(() => show(btn), e.type === 'focusin' ? 0 : 150);
  };
  const close = (e) => {
    if (e.target.closest?.('[data-peek-btn]')) hide();
  };
  root.addEventListener('mouseover', open);
  root.addEventListener('mouseout', close);
  root.addEventListener('focusin', open);
  root.addEventListener('focusout', close);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hide();
  });
  window.addEventListener('scroll', hide, { capture: true, passive: true });
  window.addEventListener('resize', hide);
}
