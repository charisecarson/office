/* Задача: свойства, фокус, посты, обсуждение, чек-листы, подзадачи, файлы. Данные условные, ничего не сохраняется. */
(() => {
'use strict';
const { $, $$, h, ic, store, toast, pop, STATUSES, stBtn, stIcon, sdot } = window.UI;

/* ---- данные ---- */
const SUBS = [
  { n: 'Сетка карточек на десктопе', s: 'done', d: 'вчера' },
  { n: 'Подписи под фото', s: 'in_progress', f: 'imp', d: 'сегодня' },
  { n: 'Проверка на телефоне', s: 'none' }
];
const CL = [
  { t: 'Чек-лист', items: [{ x: 'Согласовать сетку с клиентом', on: true }, { x: 'Выбрать шрифт подписей', on: true }, { x: 'Подобрать 6 фото', post: 'post-2' }, { x: 'Проверить в Safari' }, { x: 'Отправить ссылку на тест' }] },
  { t: 'Перед запуском', items: [{ x: 'Проверить подписи на телефоне' }, { x: 'Обновить карту сайта' }] }
];
const FILES = [
  { n: 'grid-референс.pdf', s: '1,2 МБ, вчера', i: 'doc', post: 'post-1' },
  { n: 'фото-для-карточек.zip', s: '18 МБ, сегодня', i: 'clip' }
];
const ask = (title, text, ok) => new Promise(res => {
  const d = $('#cf'); $('#cf-t').textContent = title; $('#cf-x').textContent = text; $('#cf-ok').textContent = ok;
  d.returnValue = ''; d.showModal(); d.addEventListener('close', () => res(d.returnValue === 'ok'), { once: true });
});

/* ---- разделы: на узком экране сюда же переезжают чек-лист, подзадачи и файлы ---- */
const SIDE = ['check', 'subs', 'files'], wide = matchMedia('(min-width:1101px)');
let tkTimer = 0;
function setView(v) {
  if (wide.matches && SIDE.includes(v)) v = 'posts';
  document.body.dataset.view = v;
  $$('#tabs [data-v]').forEach(b => { if (b.dataset.v === v) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
  clearTimeout(tkTimer);
  if (v === 'talk') tkTimer = setTimeout(markRead, 1000);
}
$('#tabs').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) setView(b.dataset.v); });
wide.addEventListener('change', () => setView(document.body.dataset.view));

/* ---- посты ---- */
const feed = $('#feed'), pf = { k: 'all' };
const posts = () => $$('.post', feed);
const ptitle = p => $('.post__t', p).textContent;
function syncPosts() {
  const all = posts(); $('#nPosts').textContent = all.length;
  const vis = p => pf.k === 'all' || (pf.k === 'cl' ? p.dataset.vis === '1' : p.dataset.vis !== '1');
  all.forEach(p => { p.hidden = !vis(p); });
  $('#feedE').hidden = all.some(p => !p.hidden);
  $('#lastPost').hidden = !all.length;
  renderPins();
}
function renderPins() {
  const pins = posts().filter(p => p.dataset.pinned === '1').map(p => {
    const d = h('details', { class: 'pin' },
      h('summary', {}, ic('pin', 'ic--s pin__m'), h('span', { class: 'pin__t' }, ptitle(p)), h('span', { class: 'pin__x' }, $('.post__b', p).innerText.trim().replace(/\s+/g, ' ')), ic('chev-d', 'ic--s pin__c')),
      h('div', { class: 'pin__b' }, ...[...$('.post__b', p).children].map(c => c.cloneNode(true)), h('button', { class: 'pin__go', type: 'button', onclick: () => goPost(p.id) }, 'Показать в ленте')));
    return d;
  });
  $('#pins').replaceChildren(...pins);
}
function goPost(id) {
  const p = document.getElementById(id); if (!p) return;
  if (document.body.dataset.view !== 'posts') setView('posts');
  if (pf.k !== 'all') setFilter('all');
  p.scrollIntoView({ block: 'center' }); p.classList.add('is-hl'); setTimeout(() => p.classList.remove('is-hl'), 1600);
}
function setFilter(k) { pf.k = k; $$('#pf .chip').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.k === k))); syncPosts(); }
$('#pf').addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) setFilter(b.dataset.k); });
$('#lastPost').addEventListener('click', () => { const v = posts().filter(p => !p.hidden); if (v.length) goPost(v[v.length - 1].id); });
function setPin(p, on) {
  p.dataset.pinned = on ? '1' : '0';
  $('.post__h .tr__pin', p)?.remove();
  if (on) $('.post__d', p).after(h('span', { class: 'tr__pin', role: 'img', title: 'Закреплён', 'aria-label': 'Закреплён' }, ic('pin', 'ic--s')));
  renderPins(); toast(on ? 'Пост закреплён наверху' : 'Пост откреплён');
}
function setVis(p, on) {
  p.dataset.vis = on ? '1' : '0';
  $('.post__fl', p)?.remove();
  if (on) $('.post__m', p).before(h('span', { class: 'flag post__fl' }, ic('user'), 'Видно клиенту'));
  syncPosts(); toast(on ? 'Пост виден клиентам' : 'Пост скрыт от клиентов');
}
feed.addEventListener('click', e => {
  const b = e.target.closest('.post__m'); if (!b) return;
  const p = b.closest('.post'), pinned = p.dataset.pinned === '1', vis = p.dataset.vis === '1';
  pop.menu(b, [
    { icon: 'edit', label: 'Править', fn: () => toast('Редактор поста — вне макета') },
    { icon: 'pin', label: pinned ? 'Открепить' : 'Закрепить', fn: () => setPin(p, !pinned) },
    { icon: 'user', label: vis ? 'Скрыть от клиентов' : 'Показать клиентам', fn: () => setVis(p, !vis) },
    '-',
    { icon: 'trash', label: 'Удалить пост', danger: true, fn: async () => { if (await ask('Удалить пост?', '«' + ptitle(p) + '» исчезнет вместе с версиями.', 'Удалить')) { p.remove(); syncPosts(); toast('Пост удалён (в макете не сохраняется)'); } } }
  ], { align: 'end' });
});
$('#newPost').addEventListener('click', () => toast('Редактор поста — вне макета'));
$$('[data-copy]').forEach(b => b.addEventListener('click', () => { navigator.clipboard?.writeText($('pre', b.closest('.prompt')).textContent).catch(() => {}); toast('Промт скопирован'); }));
/* длинный пост сворачивается */
function clamp() {
  posts().forEach(p => {
    const b = $('.post__b', p); if (!b || p.dataset.cl) return;
    if (b.scrollHeight > 260) {
      p.dataset.cl = '1'; b.classList.add('is-clamp');
      const m = h('button', { class: 'post__more', type: 'button', 'aria-expanded': 'false' }, 'Показать целиком');
      m.addEventListener('click', () => { const on = b.classList.toggle('is-clamp'); m.textContent = on ? 'Показать целиком' : 'Свернуть'; m.setAttribute('aria-expanded', String(!on)); });
      b.after(m);
    }
  });
}

/* ---- обсуждение ---- */
const tk = $('#tkList');
function syncTalk() {
  const n = $$('.msg', tk).length; $('#nTalk').textContent = n;
  const fresh = $('#tabNew'), left = $('#tkSep') ? 1 : 0;
  fresh.hidden = !left; $('#tkL').textContent = left ? 'Новых: 1' : 'Новых нет'; $('#tkJump').hidden = !left;
}
function markRead() { $('#tabNew').hidden = true; $('#tkL').textContent = 'Новых нет'; $('#tkJump').hidden = true; }
$('#tkJump').addEventListener('click', () => $('#tkSep')?.scrollIntoView({ block: 'center' }));
const send = () => {
  const v = $('#cm').value.trim(); if (!v) return;
  $('#tkSep')?.remove();
  tk.append(h('div', { class: 'msg msg--me' }, h('span', { class: 'av' }, 'Я'), h('div', {}, h('div', { class: 'msg__h' }, h('b', {}, 'Ты'), h('span', {}, 'сейчас'), h('button', { class: 'ibtn msg__m', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': 'Действия с комментарием', title: 'Действия с комментарием' }, ic('more'))), h('p', {}, v))));
  $('#cm').value = ''; syncTalk(); toast('Комментарий отправлен (в макете не сохраняется)');
};
$('#cm').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } });
$('#cmSend').addEventListener('click', send);
tk.addEventListener('click', e => {
  const b = e.target.closest('.msg__m'); if (!b) return;
  const m = b.closest('.msg'), p = $('p', m);
  pop.menu(b, [
    { icon: 'edit', label: 'Править', fn: () => {
      const old = p.textContent; p.contentEditable = 'plaintext-only'; p.focus();
      const done = ok => { p.contentEditable = 'false'; p.removeAttribute('contenteditable'); if (!ok) p.textContent = old; else toast('Комментарий изменён (в макете не сохраняется)'); p.removeEventListener('keydown', key); p.removeEventListener('blur', blur); };
      const key = ev => { if (ev.key === 'Enter') { ev.preventDefault(); done(true); } else if (ev.key === 'Escape') { ev.preventDefault(); done(false); } };
      const blur = () => done(true);
      p.addEventListener('keydown', key); p.addEventListener('blur', blur); toast('Enter — сохранить, Esc — отмена');
    } },
    { icon: 'trash', label: 'Удалить', danger: true, fn: async () => { if (await ask('Удалить комментарий?', 'Клиент перестанет его видеть.', 'Удалить')) { m.remove(); syncTalk(); toast('Комментарий удалён (в макете не сохраняется)'); } } }
  ], { align: 'end' });
});

/* ---- чек-листы ---- */
const ck = (t, on) => h('label', { class: 'ck' }, h('input', { type: 'checkbox', checked: on }), h('i', {}, ic('check')), h('span', {}, t));
function counts() {
  const all = CL.flatMap(l => l.items), d = all.filter(i => i.on).length;
  $('#nCheck').textContent = d + '/' + all.length;
}
function renderCl() {
  $('#cls').replaceChildren(...CL.map((l, li) => {
    const done = l.items.filter(i => i.on).length, tot = l.items.length;
    const more = h('button', { class: 'ibtn', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': 'Действия с чек-листом «' + l.t + '»', title: 'Переименовать, добавить чек-лист, удалить' }, ic('more'));
    more.addEventListener('click', () => pop.menu(more, [
      { label: 'Переименовать', fn: () => rename(li) },
      { label: 'Добавить чек-лист', fn: () => { CL.push({ t: 'Новый чек-лист', items: [] }); renderCl(); rename(CL.length - 1); } },
      '-', { label: 'Удалить чек-лист', danger: true, fn: async () => { if (await ask('Удалить чек-лист?', '«' + l.t + '» исчезнет вместе с пунктами.', 'Удалить')) { CL.splice(li, 1); renderCl(); toast('Чек-лист удалён (в макете не сохраняется)'); } } }], { align: 'end' }));
    const add = h('label', { class: 'addf' }, ic('plus'), h('input', { placeholder: 'Новый пункт', 'aria-label': 'Новый пункт чек-листа «' + l.t + '»' }), h('kbd', {}, 'Enter'));
    $('input', add).addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.value.trim()) { l.items.push({ x: e.target.value.trim() }); renderCl(); $$('.cl')[li]?.querySelector('.addf input').focus(); } });
    return h('section', { class: 'cl', 'aria-label': l.t },
      h('div', { class: 'cl__h' }, h('h2', { class: 'cl__t' }, l.t), tot ? h('span', { class: 'cl__c' }, done + ' из ' + tot) : null, more),
      tot ? h('span', { class: 'bar', role: 'img', 'aria-label': 'Выполнено ' + done + ' из ' + tot }, h('i', { style: 'width:' + Math.round(done / tot * 100) + '%' })) : null,
      h('div', { class: 'rck__l' }, l.items.map((it, ii) => {
        const lnk = it.post ? h('button', { class: 'ibtn', type: 'button', 'aria-label': 'Открыть пост «' + ptitle(document.getElementById(it.post)) + '»', title: 'Открыть пост', onclick: () => goPost(it.post) }, ic('doc')) : null;
        const del = h('button', { class: 'ibtn ckr__d', type: 'button', 'aria-label': 'Удалить пункт «' + it.x + '»', title: 'Удалить пункт', onclick: () => { l.items.splice(ii, 1); renderCl(); } }, ic('trash'));
        const row = h('div', { class: 'ckr' }, ck(it.x, !!it.on), lnk, del);
        $('input', row).addEventListener('change', e => { it.on = e.target.checked; renderCl(); });
        return row;
      })), add);
  }));
  counts();
}
function rename(li) {
  const t = $$('.cl__t')[li], l = CL[li], inp = h('input', { value: l.t, maxlength: 255, 'aria-label': 'Название чек-листа' });
  t.replaceChildren(inp); inp.focus(); inp.select();
  let fin = false;
  const end = ok => { if (fin) return; fin = true; if (ok && inp.value.trim()) l.t = inp.value.trim(); renderCl(); };
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') end(true); else if (e.key === 'Escape') end(false); });
  inp.addEventListener('blur', () => end(true));
}

/* ---- подзадачи ---- */
function renderSubs() {
  $('#subs').replaceChildren(...SUBS.map(x => h('div', { class: 'sub', 'data-s': x.s },
    stBtn(x.s),
    h('div', {}, h('a', { class: 'sub__t', href: 'task.html' }, x.n),
      h('div', { class: 'sub__acts' },
        x.f && h('span', { class: 'flag flag--imp' }, 'Важное'),
        x.d && h('span', { class: 'due' }, ic('clock'), x.d),
        h('span', { class: 'sub__sp' }),
        h('button', { class: 'ibtn', type: 'button', 'aria-label': 'Запланировать «' + x.n + '»', title: 'Запланировать' }, ic('calplus')))))));
  const d = SUBS.filter(x => x.s === 'done').length;
  $('#nSubs').textContent = d + '/' + SUBS.length; $('#subsC').textContent = d + ' из ' + SUBS.length;
}
$('#subs').addEventListener('statuschange', e => { const i = [...$('#subs').children].indexOf(e.target.closest('.sub')); if (i >= 0) { SUBS[i].s = e.detail; renderSubs(); } });
$('#subs').addEventListener('click', e => { if (e.target.closest('[aria-label^="Запланировать"]')) toast('Окно «Когда» — как в календаре'); });
$('#subAdd').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.value.trim()) { SUBS.push({ n: e.target.value.trim(), s: 'none' }); e.target.value = ''; renderSubs(); } });

/* ---- файлы ---- */
function renderFiles() {
  $('#fl').replaceChildren(...FILES.map((f, i) => h('div', { class: 'file' }, ic(f.i),
    h('span', { class: 'file__b' }, h('a', { class: 'file__n', href: '#', 'data-stub': 'Открытие файла — вне макета' }, f.n),
      h('span', { class: 'file__s' }, f.s, f.post ? [', ', h('a', { href: '#' + f.post, onclick: ev => { ev.preventDefault(); goPost(f.post); } }, 'в посте')] : null)),
    h('button', { class: 'ibtn', type: 'button', 'aria-label': 'Скачать «' + f.n + '»', title: 'Скачать', 'data-stub': 'Скачивание — вне макета' }, ic('open')),
    h('button', { class: 'ibtn', type: 'button', 'aria-label': 'Удалить файл «' + f.n + '»', title: 'Удалить файл', onclick: async () => { if (await ask('Удалить файл?', '«' + f.n + '» будет удалён из задачи.', 'Удалить')) { FILES.splice(i, 1); renderFiles(); toast('Файл удалён (в макете не сохраняется)'); } } }, ic('trash')))));
  $('#nFiles').textContent = FILES.length; $('#filesC').textContent = FILES.length ? String(FILES.length) : '';
}

/* ---- быстрый переход по задачам направления ---- */
const SIBL = [['Главная страница', 'in_progress'], ['Шапка и меню', 'done'], ['Блок «Работы»: сетка и подписи', 'in_progress', true], ['Адаптив для телефона', 'none'], ['Страница контактов', 'in_progress'], ['Страница услуг', 'none']];
$('#qnav').addEventListener('click', e => pop.open(e.currentTarget, h('nav', { class: 'qn', 'aria-label': 'Задачи направления «Вёрстка»' },
  h('p', { class: 'pop__h' }, 'Вёрстка'),
  SIBL.map(([n, s, cur]) => h('a', { class: 'pop__i', href: cur ? 'task.html' : null, 'aria-current': cur ? 'true' : null, onclick: cur ? null : ev => { ev.preventDefault(); pop.close(false); toast('Эта задача в макете не открывается'); } }, sdot(s), h('span', {}, n), cur ? ic('check') : null)),
  h('p', { class: 'qn__f' }, h('a', { href: 'project.html' }, 'К проекту', ic('arrow', 'ic--s'))))));

/* ---- свойства ---- */
const FLAGS = [[null, 'Без метки'], ['imp', 'Важное'], ['urgent', 'Важное и срочное']];
$('#chipS').addEventListener('click', e => {
  const b = e.currentTarget;
  pop.menu(b, STATUSES.map(([k, n]) => ({ label: n, lead: h('span', { class: 'st', 'data-s': k }, stIcon(k)), current: b.dataset.s === k, fn: () => {
    b.dataset.s = k; b.querySelector('.sdot').dataset.s = k; $('.mchip__t', b).textContent = n;
  } })));
});
$('#chipF').addEventListener('click', e => {
  const b = e.currentTarget, cur = b.dataset.f || '';
  pop.menu(b, FLAGS.map(([k, n]) => ({ label: n, current: (k || '') === cur, fn: () => { if (k) b.dataset.f = k; else delete b.dataset.f; $('.mchip__t', b).textContent = n; } })));
});
/* срок: окошко с датой, «Убрать срок» и «Сохранить» */
const MON = ['янв.', 'февр.', 'марта', 'апр.', 'мая', 'июня', 'июля', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.'];
const TODAY = '2026-11-17';
function dayLabel(v) {
  if (!v) return 'не задан';
  const t = Date.parse(TODAY), d = Date.parse(v), k = Math.round((d - t) / 864e5);
  if (k === 0) return 'сегодня'; if (k === 1) return 'завтра';
  const [y, m, dd] = v.split('-').map(Number); return dd + ' ' + MON[m - 1] + (y !== 2026 ? ' ' + y : '');
}
let due = TODAY;
$('#pDue').addEventListener('click', e => {
  const b = e.currentTarget, inp = h('input', { class: 'inp', type: 'date', value: due, 'aria-label': 'Срок задачи' });
  const set = v => { due = v; $('span', b).textContent = dayLabel(v); pop.close(); toast(v ? 'Срок: ' + dayLabel(v) : 'Срок убран'); };
  pop.open(b, h('form', { class: 'dpop', 'aria-label': 'Срок задачи', onsubmit: ev => { ev.preventDefault(); if (!inp.value) { toast('Выбери дату'); return; } set(inp.value); } },
    inp, h('div', { class: 'dpop__f' },
      due ? h('button', { class: 'sbtn', type: 'button', onclick: () => set('') }, 'Убрать срок') : h('span'),
      h('button', { class: 'sbtn sbtn--ink', type: 'submit' }, 'Сохранить'))));
});
const EST = ['15 минут', '30 минут', '1 час', '2 часа', '4 часа', 'День (8 часов)'];
$('#pEst').addEventListener('click', e => {
  const b = e.currentTarget, cur = $('span', b).textContent, none = cur === 'Без оценки';
  pop.menu(b, [...EST.map(n => ({ label: n, current: cur === n, fn: () => { $('span', b).textContent = n; } })),
    { label: 'Другая…', fn: () => toast('Своя оценка — вне макета') }, '-',
    { label: 'Без оценки', current: none, fn: () => { $('span', b).textContent = 'Без оценки'; } }]);
});
/* видимость для клиентов; ?hid=dir — скрыта через направление, переключатель недоступен */
const hb = $('#hideBtn');
function hideState(on) { hb.setAttribute('aria-checked', String(on)); $('span', hb).textContent = on ? 'Видна' : 'Скрыта'; }
if (new URLSearchParams(location.search).get('hid') === 'dir') {
  hb.setAttribute('aria-checked', 'false'); hb.disabled = true; $('span', hb).textContent = 'Скрыта вместе с направлением';
  hb.title = 'Направление скрыто от клиентов: клиент не видит ни задачу, ни посты, ни чек-листы, ни файлы';
} else {
  hb.addEventListener('click', () => { const on = hb.getAttribute('aria-checked') !== 'true'; hideState(on); toast(on ? 'Задача снова видна клиентам' : 'Задача скрыта от клиентов'); });
}

/* ---- фокус ---- */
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

/* ---- действия, перенос ---- */
const DIRN = ['Вёрстка', 'Контент', 'Дизайн', 'Запуск', 'Аналитика', 'Правки клиента'];
function openMove() {
  const { PROJECTS } = window.UI, names = PROJECTS.flatMap(([, l]) => l.map(x => x[0]));
  $('#mv-t').textContent = 'Переместить «' + $('#title').textContent + '»';
  $('#mv-p').replaceChildren(...names.map(n => h('option', { value: n, selected: n === 'Сайт студии «Лён»' }, n)));
  $('#mv-d').replaceChildren(...['Корень проекта', ...DIRN].map(n => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(n === 'Вёрстка') }, n)));
  $('#mv').showModal();
}
$('#mv-d').addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) $$('#mv-d .chip').forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
$('#mv').addEventListener('close', () => { if ($('#mv').returnValue === 'ok') toast('Перенесено: ' + $('#mv-p').value + ' → ' + $('#mv-d .chip[aria-pressed=true]').textContent + ' (в макете не сохраняется)'); $('#mv').returnValue = ''; });
$('#moreBtn').addEventListener('click', e => pop.menu(e.currentTarget, [
  { icon: 'clock', label: 'Создана 12 нояб.', small: 'Изменена сегодня в 09:12' },
  '-',
  { icon: 'copy', label: 'Скопировать как Markdown: структура', small: 'Дерево, статусы, метки, чек-листы', fn: () => toast('Скопировано как Markdown (в макете не копируется)') },
  { icon: 'doc', label: 'Скопировать как Markdown: полностью', small: 'Плюс посты', fn: () => toast('Скопировано как Markdown (в макете не копируется)') },
  '-',
  { icon: 'upload', label: 'Импорт из Markdown', fn: () => toast('Вне макета') },
  { icon: 'prompt', label: 'Добавить доску промтов', fn: () => toast('Вне макета: у задачи с доской появятся вкладки «Задача» и «Доска промтов»') },
  { icon: 'move', label: 'Переместить', fn: openMove },
  '-', { icon: 'archive', label: 'Отправить в архив', danger: true, fn: async () => { if (await ask('Отправить в архив?', 'Задача и всё внутри скроются из списков. Вернуть можно из архива.', 'В архив')) toast('В архив (в макете не сохраняется)'); } }], { align: 'end' }));
$('#title').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } });

/* ---- правая колонка ---- */
const side = $('#rcol'), sb = $('#sideToggle');
function setSide(on) { side.hidden = !on; sb.setAttribute('aria-pressed', String(on)); sb.setAttribute('aria-expanded', String(on)); store.set('planner.side', on ? '1' : '0'); }
sb.addEventListener('click', () => setSide(side.hidden));
setSide(store.get('planner.side') !== '0' && !matchMedia('(max-width:760px)').matches);

renderCl(); renderSubs(); renderFiles(); syncPosts(); syncTalk(); setView('posts');
document.fonts?.ready.then(clamp); clamp();
})();
