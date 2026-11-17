/* Общая оболочка экранов: иконки, левое меню, тема, сообщения. Подключается перед скриптом экрана; даёт window.UI. */
(() => {
'use strict';
const NS = 'http://www.w3.org/2000/svg';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const ic = (n, c = '') => { const s = document.createElementNS(NS, 'svg'); s.setAttribute('class', 'ic ' + c); s.setAttribute('aria-hidden', 'true'); const u = document.createElementNS(NS, 'use'); u.setAttribute('href', '#i-' + n); s.appendChild(u); return s; };
const h = (tag, a = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(a)) { if (v == null || v === false) continue; if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v); } for (const c of kids.flat()) { if (c == null || c === false) continue; e.append(c.nodeType ? c : document.createTextNode(c)); } return e; };
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const narrow = matchMedia('(max-width:760px)');

const SPRITE = `  <symbol id="i-home" viewBox="0 0 24 24"><path d="M15 21v-8h-6v8"/><path d="M3 10l9-8 9 8v11H3z"/></symbol>
  <symbol id="i-projects" viewBox="0 0 24 24"><path d="M3 5h7l2 3h9v12H3z"/></symbol>
  <symbol id="i-calendar" viewBox="0 0 24 24"><path d="M8 2v4M16 2v4"/><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 10h18"/></symbol>
  <symbol id="i-calplus" viewBox="0 0 24 24"><path d="M8 2v4M16 2v4"/><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 10h18M12 13v5M9.5 15.5h5"/></symbol>
  <symbol id="i-reference" viewBox="0 0 24 24"><path d="M12 7v14"/><path d="M2 4h6a4 4 0 0 1 4 4 4 4 0 0 1 4-4h6v15h-6a4 4 0 0 0-4 2 4 4 0 0 0-4-2H2z"/></symbol>
  <symbol id="i-timer" viewBox="0 0 24 24"><path d="M10 2h4"/><path d="M12 14l3-3"/><circle cx="12" cy="14" r="8"/></symbol>
  <symbol id="i-search" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5"/></symbol>
  <symbol id="i-archive" viewBox="0 0 24 24"><rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v13h16V8"/><path d="M10 12h4"/></symbol>
  <symbol id="i-moon" viewBox="0 0 24 24"><path d="M20.985 12.486a9 9 0 1 1-9.473-9.472 6 6 0 0 0 9.473 9.472z"/></symbol>
  <symbol id="i-gear" viewBox="0 0 24 24"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></symbol>
  <symbol id="i-snow" viewBox="0 0 24 24"><path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7"/><path d="M9 3.5l3 2.5 3-2.5M9 20.5l3-2.5 3 2.5M2.5 10.5l3.7.8-.6-3.8M21.5 13.5l-3.7-.8.6 3.8M2.5 13.5l3.7-.8-.6 3.8M21.5 10.5l-3.7.8.6-3.8"/></symbol>
  <symbol id="i-sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/></symbol>
  <symbol id="i-chev-l" viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></symbol>
  <symbol id="i-chev-r" viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></symbol>
  <symbol id="i-plus" viewBox="0 0 24 24"><path d="M5 12h14M12 5v14"/></symbol>
  <symbol id="i-panel-r" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M15 3v18"/></symbol>
  <symbol id="i-panel-l" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/></symbol>
  <symbol id="i-menu" viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></symbol>
  <symbol id="i-sort" viewBox="0 0 24 24"><path d="M4 6h16M4 12h11M4 18h6"/></symbol>
  <symbol id="i-flag" viewBox="0 0 24 24"><path d="M4 22V3h16l-3 5.5L20 14H4"/></symbol>
  <symbol id="i-repeat" viewBox="0 0 24 24"><path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/></symbol>
  <symbol id="i-clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></symbol>
  <symbol id="i-x" viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12"/></symbol>
  <symbol id="i-grip" viewBox="0 0 24 24"><circle cx="9" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="18" r="1"/></symbol>
  <symbol id="i-open" viewBox="0 0 24 24"><path d="M7 7h10v10"/><path d="M7 17L17 7"/></symbol>
  <symbol id="i-arrow" viewBox="0 0 24 24"><path d="M5 12h14"/><path d="M12 5l7 7-7 7"/></symbol>
  <symbol id="i-sliders" viewBox="0 0 24 24"><path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4"/></symbol>
  <symbol id="i-help" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/></symbol>
  <symbol id="i-chart" viewBox="0 0 24 24"><path d="M3 3v18h18"/><path d="M18 17V9M13 17V5M8 17v-3"/></symbol>
  <symbol id="i-chart-off" viewBox="0 0 24 24"><path d="M3 3v18h18"/><path d="M18 17V9M13 17V5M8 17v-3"/><path d="M4 4l16 16"/></symbol>
  <symbol id="i-doc" viewBox="0 0 24 24"><path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6M9 13h8M9 17h8"/></symbol>
  <symbol id="i-check" viewBox="0 0 24 24"><path d="M20 6L9 17l-5-5"/></symbol>
  <symbol id="i-timeset" viewBox="0 0 24 24"><path d="M21 11.5A9 9 0 1 0 12.5 21"/><path d="M12 7v5l3 2"/><path d="M16 21.5l.5-2.5 4.3-4.3a1.4 1.4 0 0 1 2 2L18.5 21z"/></symbol>
  <symbol id="i-alert" viewBox="0 0 24 24"><path d="M21.7 18l-8-14a2 2 0 0 0-3.5 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3z"/><path d="M12 9v4M12 17h.01"/></symbol>
  <symbol id="i-link" viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></symbol>
  <symbol id="i-logo" viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="17" height="17" rx="5.5" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="12" cy="12" r="2.6" fill="currentColor"/></symbol>
  <symbol id="i-more" viewBox="0 0 24 24"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></symbol>
  <symbol id="i-chev-d" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></symbol>
  <symbol id="i-chev-u" viewBox="0 0 24 24"><path d="M18 15l-6-6-6 6"/></symbol>
  <symbol id="i-copy" viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></symbol>
  <symbol id="i-trash" viewBox="0 0 24 24"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></symbol>
  <symbol id="i-eye-off" viewBox="0 0 24 24"><path d="M9.9 4.2A9.1 9.1 0 0 1 12 4c7 0 10 8 10 8a13 13 0 0 1-1.7 2.7M6.6 6.6A13.5 13.5 0 0 0 2 12s3 8 10 8a9.7 9.7 0 0 0 5.4-1.6M2 2l20 20M14.1 14.1a3 3 0 0 1-4.2-4.2"/></symbol>
  <symbol id="i-play" viewBox="0 0 24 24"><path d="M6 3l14 9-14 9z"/></symbol>
  <symbol id="i-clip" viewBox="0 0 24 24"><path d="M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/></symbol>
  <symbol id="i-message" viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></symbol>
  <symbol id="i-checks" viewBox="0 0 24 24"><path d="M11 6h10M11 12h10M11 18h10M3 6l1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/></symbol>
  <symbol id="i-subs" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="6" rx="1.5"/><rect x="14" y="15" width="7" height="6" rx="1.5"/><path d="M6.5 9v6a3 3 0 0 0 3 3H14"/></symbol>
  <symbol id="i-edit" viewBox="0 0 24 24"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></symbol>
  <symbol id="i-upload" viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/></symbol>
  <symbol id="i-board" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v12"/></symbol>
  <symbol id="i-move" viewBox="0 0 24 24"><path d="M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20"/></symbol>
  <symbol id="i-bolt" viewBox="0 0 24 24"><path d="M13 2L3 14h9l-1 8 10-12h-9z"/></symbol>
  <symbol id="i-trend" viewBox="0 0 24 24"><path d="M22 7l-8.5 8.5-5-5L2 17M16 7h6v6"/></symbol>
  <symbol id="i-pin" viewBox="0 0 24 24"><path d="M12 17v5M9 10.8a2 2 0 0 1-1.1 1.8l-1.8.9A2 2 0 0 0 5 15.2V17h14v-1.8a2 2 0 0 0-1.1-1.8l-1.8-.9a2 2 0 0 1-1.1-1.8V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></symbol>
  <symbol id="i-arrow-l" viewBox="0 0 24 24"><path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/></symbol>
  <symbol id="i-grid" viewBox="0 0 24 24"><path d="M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z"/></symbol>
  <symbol id="i-list" viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></symbol>
  <symbol id="i-info" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></symbol>
  <symbol id="i-folder-plus" viewBox="0 0 24 24"><path d="M3 5h7l2 3h9v12H3z"/><path d="M12 11v6M9 14h6"/></symbol>
  <symbol id="i-user" viewBox="0 0 24 24"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></symbol>
  <symbol id="i-database" viewBox="0 0 24 24"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/></symbol>
  <symbol id="i-prompt" viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 9h8M8 13h5"/></symbol>
  <symbol id="i-st-none" viewBox="0 0 20 20"><circle cx="10" cy="10" r="7.25" fill="none" stroke="currentColor" stroke-width="1.5"/></symbol>
  <symbol id="i-st-progress" viewBox="0 0 20 20"><circle cx="10" cy="10" r="7.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 4.5a5.5 5.5 0 0 0 0 11z" fill="currentColor" stroke="none"/></symbol>
  <symbol id="i-st-paused" viewBox="0 0 20 20"><circle cx="10" cy="10" r="7.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 7.5v5M12 7.5v5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></symbol>
  <symbol id="i-st-done" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8" fill="currentColor" stroke="none"/><path d="M6.4 10.2l2.4 2.4 4.8-5" fill="none" stroke="var(--st-on,#fff)" stroke-width="1.7"/></symbol>`;

/* Экраны меню. Ссылка появляется, когда экран есть в LIVE; остальные пока показывают заглушку. */
const LIVE = { home: 'home.html', projects: 'projects.html', calendar: 'calendar.html' };
/* проект: [название, статус, число задач, есть ли макет] */
const PROJECTS = [
  ['Клиентские', [['Фирменный стиль кофейни', 'in_progress', 12, false], ['Сайт студии «Лён»', 'in_progress', 25, true]]],
  ['Свои', [['Онлайн-офис', 'in_progress', 31, false], ['Шаблоны для заметок', 'paused', 9, false]]],
  ['Обучение', [['Курс по типографике', 'none', 14, false]]],
  ['Другое', [['Личный блог', 'done', 6, false]]]
];
const page = document.body.dataset.section || document.body.dataset.page;
const item = (key, label, icon) => {
  const href = LIVE[key];
  return h(href ? 'a' : 'button', { class: 'ni', type: href ? null : 'button', href, 'aria-current': key === page ? 'page' : null, 'data-stub': !href }, ic(icon), h('span', { class: 'ni__t' }, label));
};
const sprite = document.createElementNS(NS, 'svg');
sprite.setAttribute('class', 'sr'); sprite.setAttribute('aria-hidden', 'true'); sprite.setAttribute('focusable', 'false');
sprite.innerHTML = SPRITE;
const themeBtn = h('button', { class: 'ni', type: 'button', id: 'themeBtn' }, ic('moon'), h('span', { class: 'ni__t' }, 'Тёмная тема'));

/* Проекты: кнопка на рельсе открывает панель рядом */
const projBtn = h('button', { class: 'ni', type: 'button', id: 'projBtn', 'aria-expanded': 'false', 'aria-controls': 'navp', 'aria-current': ['projects', 'project'].includes(page) ? 'page' : null }, ic('projects'), h('span', { class: 'ni__t' }, 'Проекты'));
const sdot = s => h('span', { class: 'sdot', 'data-s': s, 'aria-hidden': 'true' });
const plural = n => n + ' ' + (n % 10 === 1 && n % 100 !== 11 ? 'задача' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'задачи' : 'задач');
const panel = h('aside', { class: 'navp', id: 'navp', 'aria-label': 'Проекты', hidden: true },
  h('div', { class: 'navp__h' },
    h('h2', { class: 'navp__t' }, 'Проекты'),
    h('button', { class: 'navp__x', type: 'button', id: 'projClose', 'aria-label': 'Закрыть список проектов', title: 'Закрыть' }, ic('x'))),
  h('div', { class: 'navp__list' }, PROJECTS.map(([g, list]) => h('div', { class: 'navp__g' },
    h('button', { class: 'navp__gh', type: 'button', 'aria-expanded': 'true' }, h('span', {}, g), ic('chev-d', 'ic--s')),
    h('div', { class: 'navp__l' }, list.map(([name, st, n, live]) => h(live ? 'a' : 'button', { class: 'navp__i', type: live ? null : 'button', href: live ? 'project.html' : null, 'aria-current': live && page === 'project' ? 'page' : null, 'data-stub': live ? null : 'Макет проекта показан на примере «Сайт студии «Лён»»', title: plural(n) },
      sdot(st), h('span', { class: 'navp__tx' }, name), h('span', { class: 'navp__n' }, String(n)))))))),
  h('div', { class: 'navp__f' },
    h('a', { class: 'navp__all', href: 'projects.html' }, ic('grid', 'ic--s'), 'Все проекты'),
    h('button', { class: 'navp__add', type: 'button', 'data-stub': 'Форма создания проекта — на экране «Проекты»' }, ic('plus', 'ic--s'), 'Создать проект')));

const nav = h('nav', { class: 'nav', id: 'nav', 'aria-label': 'Разделы' },
  item('home', 'Главная', 'home'), projBtn, item('calendar', 'Календарь', 'calendar'), item('reference', 'Справочник', 'reference'),
  h('div', { class: 'nav__sep' }),
  item('timer', 'Фокус-таймер', 'timer'), item('search', 'Поиск', 'search'), item('archive', 'Архив', 'archive'),
  h('div', { class: 'nav__gap' }),
  themeBtn, item('settings', 'Настройки', 'gear'));
const scrim = h('div', { class: 'scrim', id: 'scrim' });
document.body.prepend(sprite, nav, panel, scrim);

/* на узком экране меню выезжает; список проектов открывается поверх */
function setNav(on) {
  nav.toggleAttribute('data-open', on); document.body.classList.toggle('lock', narrow.matches && on);
  nav.inert = narrow.matches && !on;
  if (!on) setProj(false);
}
function setProj(on, focus = true) {
  if (!on && panel.hidden) return;
  if (on) panel.hidden = false;
  requestAnimationFrame(() => panel.toggleAttribute('data-open', on));
  projBtn.setAttribute('aria-expanded', String(on));
  document.body.classList.toggle('has-navp', on && narrow.matches);
  if (on && focus) (panel.querySelector('[aria-current]') || panel.querySelector('.navp__x')).focus({ preventScroll: true });
  if (!on) { setTimeout(() => { if (!panel.hasAttribute('data-open')) panel.hidden = true; }, 280); if (focus) projBtn.focus({ preventScroll: true }); }
}
projBtn.addEventListener('click', () => setProj(panel.hidden || !panel.hasAttribute('data-open')));
$('#projClose', panel).addEventListener('click', () => setProj(false));
panel.addEventListener('click', e => {
  const g = e.target.closest('.navp__gh');
  if (g) { const open = g.getAttribute('aria-expanded') !== 'true'; g.setAttribute('aria-expanded', String(open)); g.nextElementSibling.hidden = !open; }
});
document.addEventListener('pointerdown', e => { if (!panel.hidden && !panel.contains(e.target) && !projBtn.contains(e.target)) setProj(false, false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.hidden && panel.hasAttribute('data-open')) setProj(false); });
const THEMES = [['light', 'sun', 'Светлая тема'], ['dark', 'moon', 'Тёмная тема'], ['cold', 'snow', 'Холодная тема']];
const themeOf = v => THEMES.find(t => t[0] === v) || THEMES[0];
function applyTheme(name) {
  const cur = themeOf(name), next = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length];
  document.documentElement.dataset.theme = cur[0];
  themeBtn.querySelector('use').setAttribute('href', '#i-' + next[1]);
  themeBtn.querySelector('.ni__t').textContent = next[2];
  store.set('theme', cur[0]);
}
let toastT;
function toast(msg, action) {
  $('.toast')?.remove(); clearTimeout(toastT);
  const el = h('div', { class: 'toast', role: 'status' }, h('span', {}, msg), action && h('button', { type: 'button', onclick: () => { action.fn(); el.remove(); } }, action.label));
  (document.querySelector('dialog[open]') || document.body).append(el); toastT = setTimeout(() => el.remove(), 5000);
}

$('#navOpen')?.addEventListener('click', () => setNav(true));
scrim.addEventListener('click', () => setNav(false));
themeBtn.addEventListener('click', () => applyTheme(THEMES[(THEMES.indexOf(themeOf(document.documentElement.dataset.theme)) + 1) % THEMES.length][0]));
applyTheme(document.documentElement.dataset.theme);
narrow.addEventListener('change', () => setNav(false));
document.addEventListener('click', e => { const s = e.target.closest('[data-stub]'); if (s && !s.closest('#sideIn')) toast(s.dataset.stub && s.dataset.stub !== 'true' ? s.dataset.stub : 'Этот экран вне макета'); });
setNav(false);

window.UI = { $, $$, NS, ic, h, store, narrow, toast, setNav, PROJECTS, sdot, plural };
})();
