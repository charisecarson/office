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

/* Фокус-сессия: общая для всех экранов, состояние в localStorage. Плашка сверху правой колонки, если она на экране; иначе плавающая. */
(() => {
'use strict';
const { $, h, ic, store, toast, NS } = window.UI;
const KEY = 'planner.focus', MIN = 5, MAX = 45;
const base = document.title;
let state = null, ui = null, timer = 0;
const clock = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
const stage = p => p >= 1 ? 4 : p >= .75 ? 3 : p >= .5 ? 2 : p >= .25 ? 1 : 0;
function load() { try { const v = JSON.parse(store.get(KEY)); return v && Number.isFinite(v.start) && Number.isFinite(v.end) && v.end > v.start && v.end - v.start <= MAX * 60000 && typeof v.title === 'string' ? { title: v.title.slice(0, 300), url: v.url === 'task.html' ? 'task.html' : null, start: v.start, end: v.end, miss: Math.max(0, v.miss | 0) } : null; } catch { return null; } }
function save(v) { state = v; if (v) store.set(KEY, JSON.stringify(v)); else store.set(KEY, ''); }
function plant() {
  const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 32 40'); s.setAttribute('class', 'focus__plant'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = '<path d="M8 37h16" class="focus__ground"/><path d="M16 37V13" class="focus__stem" pathLength="100"/><ellipse cx="10.5" cy="27" rx="5" ry="2.6" transform="rotate(-28 10.5 27)" class="focus__leaf focus__leaf--1"/><ellipse cx="21.5" cy="21" rx="5" ry="2.6" transform="rotate(28 21.5 21)" class="focus__leaf focus__leaf--2"/><ellipse cx="10.5" cy="16" rx="4.4" ry="2.3" transform="rotate(-28 10.5 16)" class="focus__leaf focus__leaf--3"/><circle cx="16" cy="10" r="4" class="focus__bloom"/>';
  return s;
}
function build() {
  const time = h('div', { class: 'focus__time' }, '00:00'), task = h('a', { class: 'focus__task' });
  const stop = h('button', { class: 'ibtn focus__stop', type: 'button', 'aria-label': 'Остановить сессию', title: 'Остановить сессию' }, ic('x', 'ic--s'));
  const miss = h('button', { class: 'fbtn', type: 'button' }), thought = h('button', { class: 'fbtn', type: 'button' }, 'Мысль мешает');
  const run = h('div', { class: 'focus__run' }, miss, thought);
  const area = h('textarea', { class: 'inp focus__area', rows: 3, maxlength: 2000, placeholder: 'Что мешает? Запишу постом в задаче', 'aria-label': 'Мысль, которая мешает' });
  const cancel = h('button', { class: 'fbtn', type: 'button' }, 'Отмена');
  const form = h('form', { class: 'focus__thought' }, area, h('div', { class: 'focus__row' }, h('button', { class: 'fbtn fbtn--ink', type: 'submit' }, 'Отложить'), cancel));
  form.hidden = true;
  const sel = h('select', { class: 'sel', 'aria-label': 'Сколько минут ещё' }); for (let m = MIN; m <= MAX; m += 5) sel.append(new Option(m + ' мин', String(m))); sel.value = '25';
  const again = h('button', { class: 'fbtn fbtn--ink', type: 'button' }, 'Продолжить ещё'), fin = h('button', { class: 'fbtn', type: 'button' }, 'Закончить');
  const done = h('div', { class: 'focus__done' }, h('p', { class: 'focus__msg', role: 'status' }, 'Время вышло. Передохни: посмотри вдаль, сделай три длинных выдоха или выпей воды.'), h('div', { class: 'focus__row' }, again, sel, fin));
  done.hidden = true;
  const root = h('aside', { class: 'focus', 'aria-label': 'Фокус-сессия' }, h('div', { class: 'focus__head' }, plant(), h('div', { class: 'focus__text' }, time, task), stop), run, form, done);
  root.hidden = true; document.body.append(root);
  miss.addEventListener('click', () => { if (state) { save({ ...state, miss: state.miss + 1 }); render(); } });
  thought.addEventListener('click', () => { form.hidden = !form.hidden; if (!form.hidden) area.focus(); });
  cancel.addEventListener('click', () => { form.hidden = true; });
  area.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); form.requestSubmit(); } });
  form.addEventListener('submit', e => { e.preventDefault(); if (!area.value.trim()) return; area.value = ''; form.hidden = true; toast('Мысль отложена: добавлена постом в задачу (в макете не сохраняется)'); });
  stop.addEventListener('click', end); fin.addEventListener('click', end);
  again.addEventListener('click', () => { const now = Date.now(); save({ ...state, start: now, end: now + Number(sel.value) * 60000 }); render(); });
  return { root, time, task, run, miss, form, done };
}
function place() {
  if (!ui) return;
  const rc = document.getElementById('rcol'), inner = rc && rc.querySelector('.rcol__in');
  const side = inner && !rc.hidden && getComputedStyle(rc).display !== 'none' && getComputedStyle(rc).position !== 'fixed';
  if (side) { if (inner.firstElementChild !== ui.root) inner.prepend(ui.root); }
  else if (ui.root.parentElement !== document.body) document.body.append(ui.root);
  ui.root.classList.toggle('focus--side', !!side);
}
function end() { save(null); render(); }
function render() {
  if (!state) { if (ui) ui.root.hidden = true; document.title = base; clearInterval(timer); timer = 0; return; }
  ui ??= build(); place();
  const now = Date.now(), left = state.end - now, over = left <= 0, p = Math.min(1, Math.max(0, (now - state.start) / (state.end - state.start)));
  ui.root.hidden = false; ui.root.dataset.stage = String(stage(p)); ui.root.dataset.over = String(over); ui.root.style.setProperty('--p', String(p));
  ui.time.textContent = over ? '00:00' : clock(left);
  ui.task.textContent = state.title || 'Фокус без задачи';
  if (state.url) ui.task.href = state.url; else ui.task.removeAttribute('href');
  ui.miss.textContent = state.miss ? 'Внимание ушло · ' + state.miss : 'Внимание ушло';
  ui.run.hidden = over || !state.url; ui.done.hidden = !over;
  if (over || !state.url) ui.form.hidden = true;
  document.title = over ? (Math.floor(now / 1000) % 2 ? '⏰ Время вышло' : base) : clock(left) + ' · ' + base;
  if (!timer) timer = setInterval(render, 1000);
}
function start(minutes, title, url) {
  if (state) { toast('Фокус-сессия уже идёт. Закончи её в окошке сессии.'); return; }
  const now = Date.now(); save({ title, url, start: now, end: now + minutes * 60000, miss: 0 }); render();
}
window.UI.focus = { start };
state = load();
addEventListener('resize', place);
addEventListener('storage', e => { if (e.key === KEY) { state = load(); render(); } });
const rc = document.getElementById('rcol');
if (rc) new MutationObserver(place).observe(rc, { attributes: true, attributeFilter: ['hidden'] });
new MutationObserver(place).observe(document.body, { attributes: true, attributeFilter: ['data-view'] });
render();
})();

/* Блок «Сегодня» в правой колонке проекта и задачи (ТЗ 11.4): сейчас, далее, план дня с отметками, просрочено. Подключается вызовом UI.mountToday(). */
(() => {
'use strict';
const { $, h, ic, toast } = window.UI;
const LIMIT = 360;
const hm = m => (m >= 60 ? Math.floor(m / 60) + ' ч' : '') + (m % 60 ? (m >= 60 ? ' ' : '') + (m % 60) + ' мин' : '') || '0 ч';
const ITEMS = [
  { t: '10:00', e: '11:30', n: 'Страница контактов', p: 'Сайт студии «Лён»', m: 90, now: true },
  { t: '15:00', e: '16:00', n: 'Презентация для клиента', p: 'Фирменный стиль кофейни', m: 60 },
  { n: 'Блок «Работы»: сетка и подписи', p: 'Сайт студии «Лён»', day: true },
  { n: 'Покормить кота', rep: true, done: true },
  { n: 'Заказать продукты', rep: true }
];
const LATE = 3, MISSED = 2;
function mountToday() {
  const inner = $('#rcol .rcol__in'); if (!inner || $('.tdy', inner)) return;
  const root = h('section', { class: 'tdy', 'aria-labelledby': 'td-t' });
  const render = () => {
    const open = ITEMS.filter(i => !i.done), cur = open.find(i => i.now), nxt = open.find(i => i.t && !i.now);
    const plan = ITEMS.filter(i => i.m && !i.done).reduce((a, i) => a + i.m, 0), over = plan > LIMIT;
    const line = (lab, i) => i ? h('div', { class: 'tdy__r' }, h('span', { class: 'tdy__k' }, lab),
      h('div', { class: 'tdy__b' }, h('span', { class: 'tdy__t' }, i.t + (i.e ? '–' + i.e : '')), h('span', { class: 'tdy__n' }, i.n)),
      lab === 'Сейчас' ? h('button', { class: 'fbtn', type: 'button', onclick: () => window.UI.focus.start(25, i.n, 'task.html') }, ic('play', 'ic--s'), 'Фокус') : null)
      : h('div', { class: 'tdy__r' }, h('span', { class: 'tdy__k' }, lab), h('span', { class: 'tdy__e' }, lab === 'Сейчас' ? 'Сейчас блоков нет' : 'Дальше блоков нет'));
    root.replaceChildren(
      h('div', { class: 'tdy__h' }, h('h2', { id: 'td-t' }, 'Сегодня'), h('span', { class: 'tdy__d' }, 'вт, 17 нояб.'),
        h('a', { class: 'ibtn', href: 'calendar.html', 'aria-label': 'Открыть календарь', title: 'Открыть календарь' }, ic('calendar'))),
      h('div', { class: 'tdy__ld' }, h('span', {}, 'Загрузка: ' + hm(plan) + ' из ' + hm(LIMIT)), over ? h('span', { class: 'tdy__ov' }, 'сверх нормы') : null),
      h('span', { class: 'bar' + (over ? ' bar--over' : ''), role: 'img', 'aria-label': 'Загрузка дня: ' + hm(plan) + ' из ' + hm(LIMIT) }, h('i', { style: 'width:' + Math.min(100, Math.round(plan / LIMIT * 100)) + '%' })),
      line('Сейчас', cur), line('Далее', nxt),
      h('ul', { class: 'tdy__l', 'aria-label': 'План дня' }, ITEMS.map((i, k) => h('li', {}, h('label', { class: 'ck' }, (() => { const c = h('input', { type: 'checkbox', checked: !!i.done, 'aria-label': 'Отметить: ' + i.n }); c.addEventListener('change', () => { i.done = c.checked; render(); }); return c; })(), h('i', {}, ic('check')),
        h('span', {}, i.t ? h('time', {}, i.t + ' ') : null, i.n, i.rep ? h('em', {}, ' · повтор') : null))))),
      h('p', { class: 'tdy__f' }, h('a', { class: 'tdy__late', href: 'calendar.html' }, 'Просрочено: ' + LATE), h('a', { href: 'calendar.html' }, 'Не сделано блоков: ' + MISSED)));
  };
  render(); const f = $('.focus', inner); if (f) f.after(root); else inner.prepend(root);
}
window.UI.mountToday = mountToday;
})();
