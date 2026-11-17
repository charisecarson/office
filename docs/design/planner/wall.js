/* Информация проекта: стена карточек (данные, ссылки, контакты, промты). Состав и порядок запоминаются (localStorage). */
(() => {
'use strict';
const { $, $$, h, ic, store, toast, pop } = window.UI;
const KEY = 'planner.wall.len';
const CUT = 200;
const TYPES = { data: ['Данные', 'database', 'Данные'], link: ['Ссылка', 'link', 'Ссылки'], contact: ['Контакт', 'user', 'Контакты'], prompt: ['Промт', 'prompt', 'Промты'] };
const TKEYS = Object.keys(TYPES);

/* демо-карточки: текст — строки, строка с адресом становится ссылкой */
const DEFAULT = [
  { id: 1, k: 'data', t: 'Доступы к хостингу', b: ['Панель: https://hosting.example.com', 'Логин: len-admin', 'Пароль — в менеджере паролей студии.'] },
  { id: 2, k: 'link', t: 'Макеты в Figma', b: ['https://figma.com/file/len-site', 'Доступ на просмотр у клиента.'] },
  { id: 3, k: 'contact', t: 'Анна Лёнова, владелица студии', b: ['Телефон: +7 (900) 000-00-00', 'Почта: anna@len-studio.example.com', 'Пишет в мессенджер, звонит после 12:00.'] },
  { id: 4, k: 'prompt', t: 'Описание работы для карточки портфолио', b: ['Ты — редактор студии. Опиши работу в 3–4 предложениях: задача клиента, что сделали, результат.', 'Тон спокойный, без восклицаний и слов «уникальный», «инновационный».', 'Не выдумывай цифры: используй только те, что даны в брифе.', 'Структура ответа: заголовок до 60 знаков, абзац, одна строка с перечнем услуг.', 'Если данных не хватает, перечисли, чего именно, и остановись.', 'Язык — русский, обращение на «вы» не используй.', 'Не пересказывай бриф целиком: выбери главное, что видно в работе.', 'Название проекта пиши в кавычках-ёлочках, как в брифе.', 'Перед ответом проверь, что в тексте нет слов из списка запрещённых.'] },
  { id: 5, k: 'link', t: 'Тестовый сайт', b: ['https://test.len-studio.example.com', 'Закрыт паролем, пароль в доступах к хостингу.'] },
  { id: 6, k: 'data', t: 'Домен и DNS', b: ['Регистратор: reg.example.com', 'Продление домена — до 14 марта.', 'DNS-записи менять только через регистратора.'] },
  { id: 7, k: 'contact', t: 'Фотограф проекта', b: ['Иван Светлов', 'Почта: ivan@photo.example.com', 'Исходники фото — по запросу.'] },
  { id: 8, k: 'prompt', t: 'Проверка текста на опечатки', b: ['Проверь текст ниже: исправь только орфографию и пунктуацию, смысл и стиль не меняй. Верни исправленный текст и список правок.'] },
  { id: 9, k: 'link', t: 'Репозиторий сайта', b: ['https://git.example.com/len/site'] }
];
let cards = load(), filter = 'all', editing = null, nextId = 100;
function load() {
  try {
    const v = JSON.parse(store.get(KEY));
    if (Array.isArray(v)) return v.filter(c => c && TYPES[c.k] && typeof c.t === 'string' && Array.isArray(c.b)).map(c => ({ id: Number(c.id) || 0, k: c.k, t: c.t, b: c.b.map(String) }));
  } catch {}
  return DEFAULT.map(c => ({ ...c, b: [...c.b] }));
}
const same = () => JSON.stringify(cards) === JSON.stringify(DEFAULT);
const save = () => { store.set(KEY, JSON.stringify(cards)); $('#resetLayout').hidden = same(); };
const live = msg => { $('#live').textContent = msg; };
const shown = () => cards.filter(c => filter === 'all' || c.k === filter);
nextId = Math.max(100, ...cards.map(c => c.id + 1));

/* ---- отрисовка ---- */
const line = s => (/^https?:\/\/\S+$/.test(s) ? h('p', {}, h('a', { href: s, target: '_blank', rel: 'noopener noreferrer' }, s)) : h('p', {}, s));
function card(c) {
  const [label, icon] = TYPES[c.k];
  const grip = h('button', { class: 'wc__grip', type: 'button', 'data-grip': '', 'aria-label': 'Порядок карточки «' + c.t + '»: перетащить; стрелки ↑ ↓ ← → меняют место', title: 'Перетащить; с клавиатуры Alt + стрелки' }, ic('grip'));
  return h('article', { class: 'wc', role: 'listitem', 'data-id': c.id, 'data-k': c.k, 'aria-label': c.t },
    h('div', { class: 'wc__h' }, grip,
      h('span', { class: 'wc__k' }, ic(icon), label), h('span', { class: 'wc__sp' }),
      c.k === 'prompt' && h('button', { class: 'sbtn wc__copy', type: 'button', 'data-copy': '' }, ic('copy', 'ic--s'), 'Копировать'),
      h('button', { class: 'ibtn wc__more', type: 'button', 'data-cmenu': c.id, 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': 'Действия с карточкой «' + c.t + '»', title: 'Действия' }, ic('more'))),
    h('h3', { class: 'wc__t' }, c.t),
    c.b.length > 0 && h('div', { class: 'wc__b', 'data-body': '' }, c.b.map(line)),
    h('button', { class: 'wc__more2', type: 'button', 'data-expand': '', 'aria-expanded': 'false', hidden: true }, 'Показать целиком'));
}
function fit(a) {
  const b = a.querySelector('[data-body]'), m = a.querySelector('[data-expand]'); if (!b) return;
  const open = a.hasAttribute('data-open');
  b.removeAttribute('data-cut');
  const tall = b.scrollHeight > CUT + 24;
  m.hidden = !tall; if (tall && !open) b.dataset.cut = '';
  m.textContent = open ? 'Свернуть' : 'Показать целиком'; m.setAttribute('aria-expanded', String(open));
}
const fitAll = () => $$('.wc').forEach(fit);
const opened = new Set();
function render() {
  const keys = TKEYS.filter(k => cards.some(c => c.k === k));
  if (filter !== 'all' && !keys.includes(filter)) filter = 'all';
  $('#flt').replaceChildren(...[['all', 'Все'], ...keys.map(k => [k, TYPES[k][2]])].map(([k, n]) => h('button', { class: 'chip', type: 'button', 'data-f': k, 'aria-pressed': String(filter === k) }, n)));
  const list = shown();
  $('#wall').replaceChildren(...list.map(c => { const a = card(c); if (opened.has(c.id)) a.setAttribute('data-open', ''); return a; }));
  const em = $('#empty');
  em.hidden = list.length > 0;
  em.textContent = cards.length ? 'Карточек этого типа нет.' : 'В информации проекта пока нет карточек: доступы, ссылки, контакты и промты. Добавь первую кнопкой «Новая карточка». Короткие заметки — в правой колонке.';
  window.PF.stats(window.PF.DIRS.flatMap(d => d.tasks));
  $('#resetLayout').hidden = same();
  fitAll();
}

/* ---- окна ---- */
const dlg = $('#cd'), form = $('#cdf');
let kind = 'data';
const kindBtns = () => $('#cd-k').replaceChildren(...TKEYS.map(k => h('button', { class: 'chip', type: 'button', 'data-k': k, 'aria-pressed': String(k === kind) }, ic(TYPES[k][1]), TYPES[k][0])));
$('#cd-k').addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) { kind = b.dataset.k; $$('#cd-k .chip').forEach(x => x.setAttribute('aria-pressed', String(x === b))); } });
function openEdit(c) {
  editing = c || null; kind = c ? c.k : (TKEYS.includes(filter) ? filter : 'data'); kindBtns();
  $('#cd-t').textContent = c ? 'Карточка' : 'Новая карточка';
  $('#cd-n').value = c ? c.t : ''; $('#cd-b').value = c ? c.b.join('\n') : '';
  dlg.showModal(); $('#cd-n').focus();
}
form.addEventListener('submit', () => {
  const t = $('#cd-n').value.trim(); if (!t) return;
  const b = $('#cd-b').value.split('\n').map(x => x.trim()).filter(Boolean);
  if (editing) Object.assign(editing, { t, b, k: kind });
  else { const c = { id: nextId++, k: kind, t, b }; cards.push(c); if (filter !== 'all' && filter !== kind) filter = 'all'; opened.delete(c.id); setTimeout(() => $(`.wc[data-id="${c.id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 50); }
  save(); render(); toast(editing ? 'Карточка сохранена' : 'Карточка добавлена');
});
$('#newCard').addEventListener('click', () => openEdit(null));
let delCard = null;
$('#ddf').addEventListener('submit', () => { if (!delCard) return; cards = cards.filter(c => c !== delCard); const t = delCard.t; delCard = null; save(); render(); toast('Карточка «' + t + '» удалена'); });

/* ---- действия ---- */
const byId = id => cards.find(c => c.id === Number(id));
async function copyText(c) {
  const txt = c.b.join('\n');
  try { await navigator.clipboard.writeText(txt); toast('Текст карточки скопирован'); } catch { toast('Не удалось скопировать: выдели текст и скопируй вручную'); }
}
const wall = $('#wall');
wall.addEventListener('click', e => {
  const a = e.target.closest('.wc'); if (!a) return;
  const c = byId(a.dataset.id);
  if (e.target.closest('[data-copy]')) { copyText(c); return; }
  if (e.target.closest('[data-expand]')) { a.toggleAttribute('data-open'); a.hasAttribute('data-open') ? opened.add(c.id) : opened.delete(c.id); fit(a); return; }
  const m = e.target.closest('[data-cmenu]');
  if (m) pop.menu(m, [
    { icon: 'edit', label: 'Править', fn: () => openEdit(c) },
    { icon: 'copy', label: 'Копировать текст', fn: () => copyText(c) },
    '-', { icon: 'trash', label: 'Удалить', danger: true, fn: () => { delCard = c; $('#dd-p').textContent = 'Карточка «' + c.t + '» удалится без возможности вернуть.'; $('#dd').showModal(); } }], { align: 'end' });
});
$('#flt').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b) { filter = b.dataset.f; render(); } });
$('#resetLayout').addEventListener('click', () => { cards = DEFAULT.map(c => ({ ...c, b: [...c.b] })); nextId = 100; opened.clear(); filter = 'all'; save(); render(); toast('Раскладка возвращена'); });
addEventListener('resize', (() => { let t = 0; return () => { clearTimeout(t); t = setTimeout(fitAll, 150); }; })());

/* ---- порядок ---- */
function put(id, beforeId) {
  const c = byId(id), i = cards.indexOf(c); cards.splice(i, 1);
  const at = beforeId ? cards.indexOf(byId(beforeId)) : cards.length;
  cards.splice(at < 0 ? cards.length : at, 0, c);
  save(); render();
  live('«' + c.t + '»: место ' + (shown().indexOf(c) + 1) + ' из ' + shown().length);
  $(`.wc[data-id="${c.id}"] .wc__grip`)?.focus({ preventScroll: true });
}
function stepBy(id, d) {
  const vis = shown(), c = byId(id), i = vis.indexOf(c), n = vis[i + d]; if (!n) return;
  if (d < 0) put(id, n.id); else { const after = vis[i + d + 1]; put(id, after ? after.id : null); }
}
wall.addEventListener('keydown', e => {
  const a = e.target.closest('.wc'); if (!a || !e.key.startsWith('Arrow')) return;
  if (!e.altKey && !e.target.closest('.wc__grip')) return;
  e.preventDefault();
  stepBy(a.dataset.id, e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 1);
});
let drag = null, tgt = null;
wall.addEventListener('pointerdown', e => { const g = e.target.closest('.wc__grip'); if (g) g.closest('.wc').draggable = true; });
document.addEventListener('pointerup', () => $$('.wc[draggable]').forEach(x => { if (!drag) x.removeAttribute('draggable'); }));
wall.addEventListener('dragstart', e => {
  const a = e.target.closest?.('.wc'); if (!a || e.target !== a) return;
  drag = a; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', a.dataset.id);
  requestAnimationFrame(() => a.classList.add('is-drag'));
});
function mark(e) {
  $$('.is-ins,.is-ins-after').forEach(x => x.classList.remove('is-ins', 'is-ins-after'));
  let best = null, bd = 1e9;
  for (const a of $$('.wc:not(.is-drag)', wall)) { const r = a.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, d = Math.hypot(e.clientX - cx, (e.clientY - cy) * .6); if (d < bd) { bd = d; best = { a, r }; } }
  tgt = null; if (!best) return;
  const before = e.clientX < best.r.left + best.r.width / 2;
  if (before) { best.a.classList.add('is-ins'); tgt = best.a.dataset.id; }
  else { let nx = best.a.nextElementSibling; if (nx?.classList.contains('is-drag')) nx = nx.nextElementSibling; best.a.classList.add('is-ins-after'); tgt = nx ? nx.dataset.id : null; }
}
wall.addEventListener('dragover', e => { if (!drag) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; mark(e); });
wall.addEventListener('drop', e => { if (!drag) return; e.preventDefault(); const id = drag.dataset.id, t = tgt; end(); if (t !== id) put(id, t); });
wall.addEventListener('dragend', end);
function end() { drag = null; tgt = null; $$('.is-ins,.is-ins-after,.is-drag').forEach(x => x.classList.remove('is-ins', 'is-ins-after', 'is-drag')); $$('.wc[draggable]').forEach(x => x.removeAttribute('draggable')); }

render();
window.PF.initFrame();
})();
