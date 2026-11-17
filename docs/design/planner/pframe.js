/* Общее для вкладок проекта (Задачи, Канбан, Информация): демо-данные, статистика внизу, настройки, правая колонка, быстрый переход. Даёт window.PF. */
(() => {
'use strict';
const { $, $$, h, ic, store, toast, pop, STATUSES, sdot, plural, ck, rck, taskHead } = window.UI;
const LAUNCH_LEFT = 12;

/* d: срок, dc: late / soon; kids: подзадачи [название, статус]; hid: скрыто от клиентов (у направления — вместе со всеми задачами внутри) */
const K = a => a.map(([n, s]) => ({ n, s }));
const DIRS = [
  { id: 'd-markup', name: 'Вёрстка', tasks: [
    { n: 'Главная страница', s: 'in_progress', d: '21 нояб.', kids: K([['Первый экран и заголовок', 'done'], ['Блок «Работы»', 'done'], ['Блок «Отзывы»', 'in_progress'], ['Подвал сайта', 'none'], ['Проверка на телефоне', 'none']]) },
    { n: 'Шапка и меню', s: 'done' },
    { n: 'Блок «Работы»: сетка и подписи', s: 'in_progress', f: 'urgent', d: 'сегодня', dc: 'soon' },
    { n: 'Адаптив для телефона', s: 'none', f: 'imp', hid: true, kids: K([['Главная', 'none'], ['Каталог работ', 'none'], ['Контакты', 'none']]) },
    { n: 'Страница контактов', s: 'in_progress', d: '24 нояб.', kids: K([['Форма заявки', 'done'], ['Карта проезда', 'in_progress'], ['Тексты и телефон', 'none']]) },
    { n: 'Страница услуг', s: 'none' } ] },
  { id: 'd-content', name: 'Контент', tasks: [
    { n: 'Тексты о студии', s: 'in_progress', f: 'imp', d: '19 нояб.', dc: 'soon' },
    { n: 'Фотографии проектов', s: 'paused' },
    { n: 'Описания к карточкам работ', s: 'none', d: '25 нояб.' },
    { n: 'SEO-заголовки и описания страниц', s: 'none' } ] },
  { id: 'd-design', name: 'Дизайн', tasks: [
    { n: 'Макет главной страницы', s: 'done' },
    { n: 'Макеты внутренних страниц', s: 'done' },
    { n: 'Согласование макетов с клиентом', s: 'in_progress', f: 'urgent', d: '17 нояб.', dc: 'late' },
    { n: 'Иконки и фавикон', s: 'done' } ] },
  { id: 'd-launch', name: 'Запуск', tasks: [
    { n: 'Подключить домен', s: 'in_progress', d: '28 нояб.', kids: K([['Купить домен', 'done'], ['Настроить DNS', 'in_progress'], ['Выпустить сертификат', 'none']]) },
    { n: 'Проверка на телефонах и в разных браузерах', s: 'none' },
    { n: 'Перенос на боевой хостинг', s: 'none', d: '30 нояб.' } ] },
  { id: 'd-stat', name: 'Аналитика', hid: true, tasks: [
    { n: 'Подключить счётчик посещений', s: 'paused' },
    { n: 'Цели: заявка и звонок', s: 'none' } ] },
  { id: 'd-fix', name: 'Правки клиента', tasks: [
    { n: 'Увеличить заголовок', s: 'done' },
    { n: 'Заменить фото в первом блоке', s: 'in_progress', d: '20 нояб.' },
    { n: 'Кнопку заявки сделать заметнее', s: 'none', f: 'imp' },
    { n: 'Исправить опечатки на странице «О студии»', s: 'done' } ] }
];
const WEEKS = [['12.10', 0], ['19.10', 1], ['26.10', 1], ['2.11', 0], ['9.11', 1], ['16.11', 3]];
function donut(parts, total) {
  const R = 30, C = 2 * Math.PI * R, ns = 'http://www.w3.org/2000/svg', pct = Math.round(parts[0][1] / total * 100);
  let off = 0, g = '<circle cx="38" cy="38" r="30" stroke="var(--lane-2)"/>';
  parts.forEach(([col, n]) => { const len = C * n / total; g += `<circle cx="38" cy="38" r="30" stroke="${col}" stroke-dasharray="${len.toFixed(1)} ${C.toFixed(1)}" stroke-dashoffset="${(-off).toFixed(1)}"/>`; off += len; });
  const s = document.createElementNS(ns, 'svg'); s.setAttribute('viewBox', '0 0 76 76'); s.setAttribute('class', 'donut'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<g transform="rotate(-90 38 38)" fill="none" stroke-width="9">${g}</g><text x="38" y="43" text-anchor="middle" font-size="15" font-weight="500" fill="var(--ink)" font-family="Jost,sans-serif">${pct}%</text>`;
  return s;
}
function chart() {
  const ns = 'http://www.w3.org/2000/svg', W = 200, X0 = 8, X1 = 192, Y0 = 64, YT = 14, max = Math.max(...WEEKS.map(w => w[1]), 3);
  const pts = WEEKS.map((w, i) => [X0 + i * (X1 - X0) / (WEEKS.length - 1), Y0 - w[1] / max * (Y0 - YT)]);
  const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('');
  const s = document.createElementNS(ns, 'svg'); s.setAttribute('viewBox', '0 0 200 80'); s.setAttribute('class', 'lchart'); s.setAttribute('role', 'img');
  s.setAttribute('aria-label', 'Закрыто задач по неделям: ' + WEEKS.map(w => w[0] + ' — ' + w[1]).join(', '));
  s.innerHTML = `<path d="M${X0} ${Y0}H${X1}" stroke="var(--lane-2)"/><path d="${line}L${X1} ${Y0}L${X0} ${Y0}Z" fill="var(--ink-3)" opacity=".13"/><path d="${line}" fill="none" stroke="var(--ink-3)" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>`
    + pts.map((p, i) => i === pts.length - 1 ? `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="var(--solid)"/>` : `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="var(--surface)" stroke="var(--ink-3)" stroke-width="1.8"/>`).join('')
    + pts.map((p, i) => `<text x="${i === pts.length - 1 ? p[0] - 6 : p[0]}" y="77" text-anchor="middle" font-size="9" fill="var(--ink-3)" font-family="Jost,sans-serif">${WEEKS[i][0]}</text>`).join('');
  return s;
}
function stats(tasks) {
  const cnt = s => tasks.filter(t => t.s === s).length;
  const total = tasks.length, done = cnt('done'), late = tasks.filter(x => x.dc === 'late').length, week = WEEKS[WEEKS.length - 1][1];
  const legend = ['done', 'in_progress', 'paused', 'none'].map(k => h('li', {}, sdot(k), STATUSES.find(x => x[0] === k)[1], h('b', {}, String(cnt(k)))));
  const colors = { done: 'var(--st-done)', in_progress: 'var(--accent)', paused: 'var(--st-pause)' };
  $('#stats').classList.toggle('stats--2', !late);
  $('#stats').replaceChildren(...[
    h('section', { class: 'pc', 'aria-label': 'Задачи' }, h('h2', { class: 'pc__l' }, 'Задачи'),
      h('div', { class: 'pc__row' }, donut([[colors.done, done], [colors.in_progress, cnt('in_progress')], [colors.paused, cnt('paused')]], total), h('ul', { class: 'lg' }, legend))),
    h('section', { class: 'pc', 'aria-label': 'Закрыто по неделям' }, h('h2', { class: 'pc__l' }, 'Закрыто по неделям'),
      h('div', { class: 'pc__row' },
        h('div', { class: 'pc__sum' }, h('div', { class: 'pc__big' }, String(week), h('i', {}, 'за эту неделю')), h('span', { class: 'badge badge--free' }, 'До дедлайна: ' + LAUNCH_LEFT + ' дней')),
        chart())),
    late ? h('button', { class: 'pc pc--red', type: 'button', 'data-stub': 'Список просроченных — в макете не открывается' },
      h('span', { class: 'pc__l' }, 'Просрочено'), h('span', { class: 'pc__big' }, String(late)),
      h('span', { class: 'pc__s' }, 'Показать список'), h('span', { class: 'pc__go' }, ic('arrow'))) : null].filter(Boolean));
}

function initFrame({ onExport } = {}) {
$('#projMenu').addEventListener('click', e => pop.menu(e.currentTarget, [
  { icon: 'copy', label: 'Скопировать как Markdown', small: 'Структура или полностью', fn: () => toast('Скопировано (в макете не копируется)') },
  { icon: 'upload', label: 'Импорт из Markdown', fn: () => toast('Вне макета') },
  '-', { icon: 'archive', label: 'Отправить в архив', danger: true, fn: () => toast('Вне макета') }]));

/* настройки проекта */
const pick = (btn, items, cur) => pop.menu(btn, items.map(n => ({ label: n, current: n === cur(), fn: () => { btn.querySelector('span').textContent = n; } })));
$('#pGroup').addEventListener('click', e => pick(e.currentTarget, ['Клиентские', 'Свои', 'Обучение', 'Другое'], () => e.currentTarget.querySelector('span').textContent));
$('#pCat').addEventListener('click', e => pick(e.currentTarget, ['Работа', 'Спорт', 'Другое', 'Без категории'], () => e.currentTarget.querySelector('span').textContent));
$('#pCal').addEventListener('click', e => { const b = e.currentTarget, on = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(on)); $('span', b).textContent = on ? 'Показывать' : 'Не показывать'; });
/* правая колонка */
const side = $('#rcol'), sb = $('#sideToggle');
function setSide(on) { side.hidden = !on; const t = sb.querySelector('span'); if (t) t.textContent = on ? 'Свернуть колонку' : 'Развернуть колонку'; sb.setAttribute('aria-pressed', String(on)); sb.setAttribute('aria-expanded', String(on)); store.set('planner.side', on ? '1' : '0'); }
sb.addEventListener('click', () => setSide(side.hidden));
setSide(store.get('planner.side') !== '0' && !matchMedia('(max-width:760px)').matches);

window.UI.mountToday();
const PCL = [['Согласовать бриф', true], ['Получить доступ к хостингу', false], ['Собрать логотипы клиента', false]];
$('#pcl').replaceChildren(...PCL.map(([t, on]) => ck(t, on)));
$('#pclAdd').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.value.trim()) { $('#pcl').append(ck(e.target.value.trim(), false)); e.target.value = ''; } });
const TCL = [['Вёрстка', 'Главная страница', [['Проверить заголовки', false], ['Подписи к фото', false]]], ['Запуск', 'Подключить домен', [['Купить домен', true], ['Настроить DNS', false], ['Выпустить сертификат', false]]]];
$('#tcl').replaceChildren(...TCL.map(([dir, t, items]) => rck(taskHead('in_progress', dir, t, items.filter(x => x[1]).length, items.length, 'task.html'), t, items.map(([x, on]) => ck(x, on)))));
/* быстрый переход по проектам из хлебных крошек */
$('#qnav').addEventListener('click', e => {
  const { PROJECTS } = window.UI;
  const el = h('nav', { class: 'qn', 'aria-label': 'Проекты' },
    PROJECTS.flatMap(([g, list]) => [h('p', { class: 'pop__h' }, g), ...list.map(([name, st, n, live]) => h(live ? 'a' : 'button', { class: 'pop__i', type: live ? null : 'button', href: live ? 'project.html' : null, 'aria-current': live ? 'true' : null, onclick: live ? null : () => { pop.close(false); toast('Макет проекта показан на примере «Сайт студии «Лён»»'); } },
      sdot(st), h('span', {}, name), live ? ic('check') : h('span', { class: 'qn__n' }, plural(n))))]),
    h('p', { class: 'qn__f' }, h('a', { href: 'projects.html' }, 'Все проекты', ic('arrow', 'ic--s'))));
  pop.open(e.currentTarget, el);
});
}
window.PF = { DIRS, WEEKS, LAUNCH_LEFT, stats, initFrame };
})();
