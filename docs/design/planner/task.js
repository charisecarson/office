(() => {
'use strict';
const { $, $$, h, ic, store, toast, pop, STATUSES, stIcon, setStatus } = window.UI;

/* вкладки: на узком экране сюда же переезжают чек-лист, подзадачи и файлы */
const SIDE = ['check', 'subs', 'files'], wide = matchMedia('(min-width:1101px)');
function setView(v) {
  if (wide.matches && SIDE.includes(v)) v = 'posts';
  document.body.dataset.view = v;
  $$('#tabs [data-v]').forEach(b => { b.setAttribute('aria-pressed', String(b.dataset.v === v)); b.setAttribute('aria-selected', String(b.dataset.v === v)); });
}
$('#tabs').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) setView(b.dataset.v); });
wide.addEventListener('change', () => setView(document.body.dataset.view));
setView('posts');

/* быстрый переход по задачам направления */
$('#qnav').addEventListener('click', e => pop.open(e.currentTarget, $('#qnT').content.firstElementChild.cloneNode(true)));
document.addEventListener('keydown', e => {
  if (!e.altKey) return;
  if (e.key === 'ArrowRight') { e.preventDefault(); toast('Следующая задача: «Блок «Работы»: сетка и подписи»'); }
});
$('#nextT').addEventListener('click', () => toast('Следующая задача — в макете не открывается'));

/* статус и метка */
const FLAGS = [[null, 'Без метки'], ['imp', 'Важное'], ['urgent', 'Важное и срочное']];
$('#chipS').addEventListener('click', e => {
  const b = e.currentTarget;
  pop.menu(b, STATUSES.map(([k, n]) => ({ label: n, lead: h('span', { class: 'st', 'data-s': k }, stIcon(k)), current: b.dataset.s === k, fn: () => {
    b.dataset.s = k; const s = b.querySelector('.st'); s.dataset.s = k; s.replaceChildren(stIcon(k)); $('.mchip__t', b).textContent = n;
  } })));
});
$('#chipF').addEventListener('click', e => {
  const b = e.currentTarget, cur = b.dataset.f || '';
  pop.menu(b, FLAGS.map(([k, n]) => ({ label: n, icon: 'flag', current: (k || '') === cur, fn: () => {
    if (k) b.dataset.f = k; else delete b.dataset.f; $('.mchip__t', b).textContent = n;
  } })));
});

/* фокус */
let mins = 25, timer = null, left = 0;
const go = $('#focusGo'), gt = $('#focusT');
const fmt = s => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
function stopFocus(msg) { clearInterval(timer); timer = null; go.classList.remove('is-run'); gt.textContent = 'Фокус'; go.querySelector('use').setAttribute('href', '#i-play'); if (msg) toast(msg); }
go.addEventListener('click', () => {
  if (timer) { stopFocus('Фокус остановлен'); return; }
  left = mins * 60; gt.textContent = fmt(left) + ' · Остановить'; go.classList.add('is-run'); go.querySelector('use').setAttribute('href', '#i-x');
  timer = setInterval(() => { left--; if (left <= 0) stopFocus('Время вышло. Передохни: посмотри вдаль и выпей воды.'); else gt.textContent = fmt(left) + ' · Остановить'; }, 1000);
});
$('#focusDur').addEventListener('click', e => pop.menu(e.currentTarget, [5, 10, 15, 20, 25, 30, 35, 40, 45].map(m => ({ label: m + ' минут', current: m === mins, fn: () => {
  mins = m; $('#focusMin').textContent = m + ' мин'; e.currentTarget.title = 'Длительность: ' + m + ' минут'; e.currentTarget.setAttribute('aria-label', 'Длительность фокуса: ' + m + ' минут');
} }))));

/* прочие действия */
$('#mdBtn').addEventListener('click', e => pop.menu(e.currentTarget, [
  { icon: 'list', label: 'Структура', small: 'Дерево, статусы, метки, чек-листы', fn: () => toast('Скопировано как Markdown (в макете не копируется)') },
  { icon: 'doc', label: 'Полностью', small: 'Плюс посты', fn: () => toast('Скопировано как Markdown (в макете не копируется)') }]));
$('#hideBtn').addEventListener('click', e => {
  const b = e.currentTarget, on = b.getAttribute('aria-pressed') !== 'true';
  b.setAttribute('aria-pressed', String(on)); $('span', b).textContent = on ? 'Скрыта от клиентов' : 'Скрыть от клиентов';
  toast(on ? 'Задача скрыта от клиентов' : 'Задача снова видна клиентам');
});
$('#moreBtn').addEventListener('click', e => pop.menu(e.currentTarget, [
  { icon: 'upload', label: 'Импорт из Markdown', fn: () => toast('Вне макета') },
  { icon: 'board', label: 'Добавить доску промтов', fn: () => toast('Вне макета') },
  { icon: 'move', label: 'Переместить', fn: () => toast('Вне макета') },
  '-', { icon: 'archive', label: 'Отправить в архив', danger: true, fn: () => toast('В архив (в макете не сохраняется)') }], { align: 'end' }));
$$('[data-copy]').forEach(b => b.addEventListener('click', () => { navigator.clipboard?.writeText($('pre', b.closest('.prompt')).textContent).catch(() => {}); toast('Промт скопирован'); }));
$('#title').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } });
$('[data-pane-btn=posts]').addEventListener('click', () => toast('Новый пост — вне макета'));
$('#cm').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); toast('Комментарий отправлен (в макете не сохраняется)'); e.currentTarget.value = ''; } });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.addrow input') && e.target.value.trim()) { toast('Добавлено: ' + e.target.value.trim()); e.target.value = ''; } });
$$('.sub .ibtn[aria-label^="Запланировать"]').forEach(b => b.addEventListener('click', () => toast('Окно «Когда» — как в календаре')));
document.addEventListener('statuschange', e => { const li = e.target.closest('.sub'); if (li) li.dataset.s = e.detail; });
})();
