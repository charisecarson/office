/* Телефон: плашка настроек сворачивается в строку «название + главные значения», кнопка правой колонки уходит в верхнюю строку. */
(() => {
'use strict';
const { $, $$, h, ic } = window.UI;
const mq = matchMedia('(max-width:760px)');
const page = document.body.dataset.page;
$$('.setp').forEach((sp, n) => {
  const p = $(':scope > .setp__p', sp);
  if (!p || p.id === 'att') return;
  p.id = p.id || 'setp-' + n;
  const sum = h('small', {});
  const tg = h('button', { class: 'setp__tg', type: 'button', 'aria-expanded': 'false', 'aria-controls': p.id }, h('b', {}, sp.getAttribute('aria-label') || 'Настройки'), sum, ic('chev-d', 'ic--s'));
  const fill = () => { sum.textContent = $$('.prop__v .prop__t', sp).slice(0, 3).map(e => e.textContent.trim()).filter(Boolean).join(' · '); };
  fill();
  new MutationObserver(fill).observe(p, { subtree: true, childList: true, characterData: true });
  tg.addEventListener('click', () => { const folded = sp.toggleAttribute('data-fold'); tg.setAttribute('aria-expanded', String(!folded)); });
  sp.dataset.fold = '';
  sp.prepend(tg);
});
const sb = $('#sideToggle'), bar = $('.mbar');
if (sb && bar && ['home', 'projects', 'project', 'board', 'wall'].includes(page)) {
  const mark = document.createComment('side');
  sb.before(mark);
  const put = () => { if (mq.matches) bar.append(sb); else mark.after(sb); };
  put();
  mq.addEventListener('change', put);
}

const rc = $('#rcol');
if (rc && sb && ['home', 'projects', 'project', 'board', 'wall'].includes(page)) {
  const x = h('button', { class: 'ibtn rcol__x', type: 'button', 'aria-label': 'Закрыть колонку', title: 'Закрыть колонку' }, ic('x'));
  x.addEventListener('click', () => { if (!rc.hidden) sb.click(); });
  rc.prepend(h('div', { class: 'rcol__xw' }, x));
  addEventListener('keydown', e => { if (e.key === 'Escape' && mq.matches && !rc.hidden && !document.querySelector('dialog[open],.menu:not([hidden])')) sb.click(); });
}
})();
