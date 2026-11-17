/* Общее для новых экранов: всплывающие у кнопки, меню статуса, окна. Подключается после nav.js. */
(() => {
'use strict';
const { $, $$, h, ic, NS } = window.UI;
const STATUSES = [['none', 'Без статуса'], ['in_progress', 'В работе'], ['paused', 'Пауза'], ['done', 'Готово']];
const nameOf = s => STATUSES.find(x => x[0] === s)[1];
let cur = null;

function place(anchor, el, align) {
  const r = anchor.getBoundingClientRect(), w = el.offsetWidth, hh = el.offsetHeight;
  let left = align === 'end' ? r.right - w : r.left;
  left = Math.max(8, Math.min(left, innerWidth - w - 8));
  let top = r.bottom + 6;
  if (top + hh > innerHeight - 8 && r.top - hh - 6 > 8) top = r.top - hh - 6;
  el.style.left = left + 'px'; el.style.top = Math.max(8, top) + 'px';
}
function closePop(back = true) {
  if (!cur) return;
  const { el, anchor, off } = cur; cur = null; off(); el.remove();
  anchor.setAttribute('aria-expanded', 'false'); if (back) anchor.focus({ preventScroll: true });
}
function openPop(anchor, el, { align = 'start', width } = {}) {
  if (cur && cur.anchor === anchor) { closePop(); return null; }
  closePop(false);
  el.classList.add('pop'); if (width) el.style.width = typeof width === 'number' ? width + 'px' : width;
  (document.querySelector('dialog[open]') || document.body).append(el); place(anchor, el, align); anchor.setAttribute('aria-expanded', 'true');
  const onDoc = e => { if (!el.contains(e.target) && !anchor.contains(e.target)) closePop(false); };
  const onKey = e => {
    if (e.key === 'Escape') { e.preventDefault(); closePop(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const it = $$('.pop__i', el), i = it.indexOf(document.activeElement);
      if (!it.length) return; e.preventDefault();
      it[(i + (e.key === 'ArrowDown' ? 1 : -1) + it.length) % it.length].focus();
    }
  };
  const onScroll = e => { if (!el.contains(e.target)) closePop(false); };
  const onSize = () => place(anchor, el, align);
  document.addEventListener('pointerdown', onDoc, true); document.addEventListener('keydown', onKey);
  addEventListener('scroll', onScroll, true); addEventListener('resize', onSize);
  cur = { el, anchor, off: () => { document.removeEventListener('pointerdown', onDoc, true); document.removeEventListener('keydown', onKey); removeEventListener('scroll', onScroll, true); removeEventListener('resize', onSize); } };
  (el.querySelector('[aria-current=true]') || el.querySelector('.pop__i'))?.focus({ preventScroll: true });
  return el;
}
function menu(anchor, items, opts) {
  const el = h('div', { role: 'menu' }, items.map(it => it === '-' ? h('div', { class: 'pop__sep' }) : it.head ? h('p', { class: 'pop__h' }, it.head) :
    h(it.href ? 'a' : 'button', { class: 'pop__i' + (it.danger ? ' pop__i--danger' : ''), role: 'menuitem', type: it.href ? null : 'button', href: it.href, 'aria-current': it.current ? 'true' : null,
      onclick: () => { closePop(); it.fn?.(); } }, it.lead, it.icon && ic(it.icon), h('span', {}, it.label, it.small && h('small', {}, it.small)))));
  return openPop(anchor, el, opts);
}
const stIcon = s => h('span', { class: 'sdot', 'data-s': s, 'aria-hidden': 'true' });
const stBtn = (s, extra = {}) => h('button', { class: 'st', type: 'button', 'data-s': s, 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: nameOf(s), 'aria-label': 'Статус: ' + nameOf(s) + '. Изменить', ...extra }, stIcon(s));
function setStatus(btn, s) {
  btn.dataset.s = s;
  btn.replaceChildren(stIcon(s));
  btn.setAttribute('aria-label', 'Статус: ' + nameOf(s) + '. Изменить'); btn.title = nameOf(s);
  btn.dispatchEvent(new CustomEvent('statuschange', { bubbles: true, detail: s }));
}
document.addEventListener('click', e => {
  const b = e.target.closest('button.st'); if (!b) return;
  menu(b, STATUSES.map(([k, n]) => ({ label: n, lead: h('span', { class: 'st', 'data-s': k }, stIcon(k)), current: b.dataset.s === k, fn: () => setStatus(b, k) })));
});

/* Окна: [data-dialog=id] открывает, [data-close] закрывает, щелчок мимо окна закрывает */
document.addEventListener('click', e => {
  const o = e.target.closest('[data-dialog]'); if (o) { document.getElementById(o.dataset.dialog)?.showModal(); return; }
  const c = e.target.closest('[data-close]'); if (c) { c.closest('dialog')?.close(); return; }
  const d = e.target;
  if (d.tagName === 'DIALOG' && d.open) { const r = d.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close(); }
});

/* Метка: кнопка-флажок с меню «Без метки / Важное / Важное и срочное» */
const FLAGS = [['none', 'Без метки'], ['imp', 'Важное'], ['urgent', 'Важное и срочное']];
const flagOf = f => FLAGS.find(x => x[0] === f)[1];
const flagLabel = f => 'Метка: ' + flagOf(f) + '. Изменить';
const setFlag = (b, f) => { b.dataset.f = f; b.textContent = f === 'none' ? 'Метка' : flagOf(f); b.title = 'Метка: ' + flagOf(f); b.setAttribute('aria-label', flagLabel(f)); };
const flagBtn = (f = 'none') => { const b = h('button', { class: 'flb', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }); setFlag(b, f); return b; };
document.addEventListener('click', e => {
  const b = e.target.closest('button.flb'); if (!b) return;
  menu(b, FLAGS.map(([k, n]) => ({ label: n, current: b.dataset.f === k, fn: () => setFlag(b, k) })));
});
const newBadge = n => h('span', { class: 'newc', title: 'Новых комментариев клиента: ' + n }, ic('message'), n + ' ' + (n % 10 === 1 && n % 100 !== 11 ? 'новый' : 'новых'));
const hidIcon = () => h('span', { class: 'hid', role: 'img', title: 'Скрыто от клиентов', 'aria-label': 'Скрыто от клиентов' }, ic('eye-off'));
/* Шапка чек-листа задачи в правой колонке: направление, статус, название-ссылка, счётчик, переход к задаче */
const taskHead = (s, dir, name, done, total, href) => h('div', { class: 'rb__th' }, h('span', { class: 'rb__sub' }, dir),
  h('div', { class: 'rb__tr' }, stIcon(s), h('a', { class: 'rb__tn', href }, name), h('span', { class: 'rb__c', title: 'Чек-лист: ' + done + ' из ' + total }, done + '/' + total),
    h('a', { class: 'ibtn', href, 'aria-label': 'Открыть задачу «' + name + '»', title: 'Открыть задачу' }, ic('open'))));

/* Чек-лист задачи в правой колонке: чекбокс и сворачиваемый блок «шапка задачи + пункты» */
const ck = (t, on) => h('label', { class: 'ck' }, h('input', { type: 'checkbox', checked: on }), h('i', {}, ic('check')), h('span', {}, t));
const rck = (head, name, items) => {
  const b = h('button', { class: 'rck__b', type: 'button', 'aria-expanded': 'true', 'aria-label': 'Чек-лист «' + name + '»: свернуть', title: 'Свернуть' }, ic('chev-d', 'ic--s'));
  const l = h('div', { class: 'rck__l' }, items);
  b.addEventListener('click', () => { const on = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', String(on)); l.hidden = !on; b.title = on ? 'Свернуть' : 'Развернуть'; b.setAttribute('aria-label', 'Чек-лист «' + name + '»: ' + (on ? 'свернуть' : 'развернуть')); });
  return h('div', { class: 'rck' }, h('div', { class: 'rck__h' }, head, b), l);
};

Object.assign(window.UI, { pop: { open: openPop, close: closePop, menu }, STATUSES, setStatus, stBtn, stIcon, flagBtn, newBadge, hidIcon, taskHead, ck, rck });
})();
