// Макет серии 9 «Календарь» (шаг 9.1): собирает docs/design/calendar.html и две телефонные страницы.
// Запуск: node tools/design/calendar-mock.mjs
// С ключом --standalone <файл> дополнительно пишет одну самодостаточную страницу (стили внутри) для показа вне репозитория.
// Скриптов в макете нет: раскрытие работает на details, переключатели — на radio и :has.

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const at = (p) => path.join(root, p);

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const icon = (name, cls = '') => `<svg class="icon${cls ? ` ${cls}` : ''}" aria-hidden="true" focusable="false"><use href="#i-${name}"></use></svg>`;
const dot = (status) => `<span class="st-dot" data-status="${status}"></span>`;
const STATUS = { none: 'Без статуса', in_progress: 'В работе', paused: 'Пауза', done: 'Готово' };

// Спрайт берётся из темы; три новых значка серии 9 (Lucide 1.72) добавляются здесь и на шаге 9.3 переедут в icons.php.
async function sprite() {
  const php = await readFile(at('theme/office-app/templates/parts/icons.php'), 'utf8');
  const svg = php.slice(php.indexOf('<svg'), php.indexOf('</svg>'));
  const extra = [
    '<symbol id="i-calendar" viewBox="0 0 24 24"><path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/></symbol>',
    '<symbol id="i-repeat" viewBox="0 0 24 24"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></symbol>',
    '<symbol id="i-chev-left" viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></symbol>',
  ].join('\n\t');
  return `${svg}\t${extra}\n</svg>`;
}

// ---------- Каркас ----------

function rail(current) {
  const item = (key, label, ico) => `<a class="rail__item" href="#" aria-label="${label}" data-tip="${label}" data-tip-side="right"${key === current ? ' aria-current="page"' : ''}>${icon(ico)}</a>`;
  return `<nav class="rail" aria-label="Разделы">
	<a class="rail__logo" href="#" aria-label="Онлайн-офис, на главную"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.2" y="3.2" width="17.6" height="17.6" rx="6.4" fill="none" stroke="currentColor" stroke-width="2.4"></rect><circle cx="12" cy="12" r="2.7" fill="currentColor"></circle></svg></a>
	${item('home', 'Главная', 'home')}
	<button class="rail__item" type="button" aria-label="Проекты" data-tip="Проекты" data-tip-side="right">${icon('projects')}</button>
	${item('calendar', 'Календарь', 'calendar')}
	${item('reference', 'Справочник', 'reference')}
	<button class="rail__item" type="button" aria-label="Фокус-таймер" data-tip="Фокус-таймер" data-tip-side="right">${icon('timer')}</button>
	${item('search', 'Поиск', 'search')}
	<span class="rail__gap"></span>
	${item('archive', 'Архив', 'archive')}
	<span class="rail__spacer"></span>
	<button class="rail__item rail__item--theme" type="button" aria-label="Тёмная тема" data-tip="Тема" data-tip-side="right">${icon('moon', 'icon--to-dark')}${icon('sun', 'icon--to-light')}</button>
	${item('settings', 'Настройки', 'settings')}
</nav>`;
}

const navToggle = `<button class="icon-btn nav-toggle" type="button" aria-label="Меню">${icon('menu')}</button>`;

function calHead({ view, period, side = true, phone = false }) {
  const views = phone ? [['day', '3 дня'], ['month', 'Месяц']] : [['day', 'День'], ['week', 'Неделя'], ['month', 'Месяц']];
  const picks = views.map(([v, label]) => `<label class="chip chip--pick"><input class="sr" type="radio" name="view-${view}${phone ? '-p' : ''}"${v === view ? ' checked' : ''}>${label}</label>`).join('');
  return `<header class="page-head">
	<div class="page-head__top">
		${navToggle}
		<div class="page-head__actions">
			${phone ? '' : `<button class="btn btn--soft btn--sm" type="button" aria-pressed="${side}" aria-label="Не распределено и не сделано" title="Показать или скрыть правую колонку">${icon('panel-right', 'icon--sm')}<span class="btn__label">Не распределено</span></button>`}
			<button class="btn btn--primary btn--sm" type="button" aria-label="Разобрать дела" title="Разобрать дела">${icon('plus', 'icon--sm')}<span class="btn__label">Разобрать дела</span></button>
		</div>
	</div>
	<div class="page-head__title-row"><h1 class="page-title">Календарь</h1></div>
	<div class="filters">
		<div class="cal-nav">
			<button class="icon-btn" type="button" aria-label="Раньше" title="Раньше">${icon('chev-left')}</button>
			<button class="btn btn--soft btn--sm" type="button">Сегодня</button>
			<button class="icon-btn" type="button" aria-label="Позже" title="Позже">${icon('chev-right')}</button>
			<span class="cal-nav__period">${period}</span>
		</div>
		<div class="picks" role="radiogroup" aria-label="Вид">${picks}</div>
	</div>
</header>`;
}

// ---------- Данные макета: неделя 16–22 ноября 2026, «сегодня» — среда 18-е ----------

const P = { len: 'Сайт студии «Лён»', cafe: 'Фирменный стиль кофейни', blog: 'Личный блог' };
const DOW = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

// Блок: t — название, p — проект (нет — дело), st — статус задачи, time, dur — минуты, rep — повтор, done, missed, moved, flag
const WEEK = [
  { n: 16, limit: 360, past: true, blocks: [
    { t: 'Главная страница: шапка и первый экран', p: P.len, st: 'in_progress', time: '10:00', dur: 120, done: true },
    { t: 'Спорт', time: '19:00', dur: 60, rep: 'пн, ср, пт', done: true },
    { t: 'Меню и ценники: собрать тексты', p: P.cafe, st: 'none', dur: 60, missed: true },
    { t: 'Покормить кота', rep: 'каждый день', done: true },
  ] },
  { n: 17, limit: 360, past: true, blocks: [
    { t: 'Логотип: три варианта', p: P.cafe, st: 'in_progress', dur: 180, done: true, flag: 'important' },
    { t: 'Статья про сетки: план', p: P.blog, st: 'none', dur: 60, missed: true, moved: 2 },
    { t: 'Покормить кота', rep: 'каждый день', done: true },
  ] },
  { n: 18, limit: 360, today: true, blocks: [
    { t: 'Главная страница: блок «Работы»', p: P.len, st: 'in_progress', time: '10:00', dur: 120, flag: 'urgent' },
    { t: 'Созвон с клиентом', time: '16:00', dur: 30 },
    { t: 'Спорт', time: '19:00', dur: 60, rep: 'пн, ср, пт' },
    { t: 'Страница контактов', p: P.len, st: 'in_progress', dur: 90 },
    { t: 'Заказать продукты', rep: 'каждую неделю' },
    { t: 'Покормить кота', rep: 'каждый день', done: true },
  ] },
  { n: 19, limit: 360, blocks: [
    { t: 'Стоматолог', time: '15:00', dur: 60 },
    { t: 'Страница услуг', p: P.len, st: 'none', dur: 180 },
    { t: 'Адаптив шапки', p: P.len, st: 'paused', dur: 120 },
    { t: 'Презентация для клиента', p: P.cafe, st: 'none', dur: 120, flag: 'important' },
    { t: 'Покормить кота', rep: 'каждый день' },
  ] },
  { n: 20, limit: 360, dues: [{ t: 'Главная страница', p: P.len }, { t: 'Оплатить хостинг' }], blocks: [
    { t: 'Бэкап сайтов', dur: 30, rep: 'каждую пятницу' },
    { t: 'Спорт', time: '19:00', dur: 60, rep: 'пн, ср, пт' },
    { t: 'Презентация для клиента', p: P.cafe, st: 'none', dur: 60, flag: 'important' },
    { t: 'Покормить кота', rep: 'каждый день' },
  ] },
  { n: 21, limit: 0, off: true, blocks: [
    { t: 'Покормить кота', rep: 'каждый день' },
  ] },
  { n: 22, limit: 0, off: true, blocks: [
    { t: 'Статья про сетки: черновик', p: P.blog, st: 'none', dur: 120 },
    { t: 'Покормить кота', rep: 'каждый день' },
  ] },
];

const mins = (m) => {
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r} мин`;
  return r ? `${h} ч ${r} мин` : `${h} ч`;
};
const short = (m) => (m % 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : `${m / 60}`);
const load = (day) => day.blocks.reduce((sum, b) => sum + (b.dur || 0), 0);

// ---------- Блок, день ----------

let uid = 0;

function card(b, { acts = true } = {}) {
  const id = `b${++uid}`;
  const attrs = `${b.done ? ' data-done' : ''}${b.missed ? ' data-missed' : ''}`;
  const dir = b.p
    ? `<div class="card__dir"><button class="st-btn" type="button" aria-label="Статус: ${STATUS[b.st]}. Изменить" title="${STATUS[b.st]}">${dot(b.st)}</button>${esc(b.p)}</div>`
    : '';
  const meta = [
    b.time ? `<span class="cal-card__tag cal-card__time">${b.time}</span>` : '',
    b.dur ? `<span class="cal-card__tag">${mins(b.dur)}</span>` : '',
    b.rep ? `<span class="cal-card__tag" title="Повтор: ${b.rep}">${icon('repeat')}${b.rep}</span>` : '',
    b.missed ? '<span class="cal-card__tag warn">не сделано</span>' : '',
    b.moved ? `<span class="cal-card__tag" title="Переносилась ${b.moved} раза">перенос ×${b.moved}</span>` : '',
  ].filter(Boolean).join('');
  const flag = b.flag ? `<span class="row__flag" title="${b.flag === 'urgent' ? 'Важное и срочное' : 'Важное'}"><svg class="icon icon--sm flag" data-flag="${b.flag}" aria-hidden="true"><use href="#i-flag"></use></svg></span>` : '';
  const title = b.p ? `<a class="card__title" href="#">${esc(b.t)}</a>` : `<span class="card__title">${esc(b.t)}</span>`;
  return `<article class="card cal-card"${attrs}>
	<div class="card__top"><input class="check" type="checkbox" id="${id}" aria-label="Сделано: ${esc(b.t)}"${b.done ? ' checked' : ''}>${title}${flag}</div>
	${dir}${meta ? `<div class="card__meta">${meta}</div>` : ''}
	${acts ? `<div class="cal-card__acts">${b.p ? `<button class="icon-btn icon-btn--sm" type="button" aria-label="Фокус-сессия" title="Фокус-сессия">${icon('timer', 'icon--sm')}</button>` : ''}<button class="icon-btn icon-btn--sm" type="button" aria-label="Действия с блоком" title="Когда, перенести, убрать">${icon('more', 'icon--sm')}</button></div>` : ''}
</article>`;
}

function dayColumn(day, i, { add = true, parts = false } = {}) {
  const used = load(day);
  const over = day.limit > 0 && used > day.limit;
  const meta = day.limit > 0
    ? `<span class="block__meta"${over ? ' data-over' : ''} title="Запланировано ${mins(used)} из ${mins(day.limit)}">${short(used)} / ${short(day.limit)} ч</span>`
    : `<span class="block__meta">${used ? `${short(used)} ч` : 'выходной'}</span>`;
  const bar = day.limit > 0
    ? `<div class="progress cal-load"${over ? ' data-over' : ''} role="progressbar" aria-label="Загрузка дня" aria-valuemin="0" aria-valuemax="${day.limit}" aria-valuenow="${Math.min(used, day.limit)}"><span class="progress__bar" style="width:${Math.min(100, Math.round((used / day.limit) * 100))}%"></span></div>`
    : '';
  const dues = day.dues
    ? `<ul class="cal-dues" aria-label="Сроки">${day.dues.map((d) => `<li class="cal-due">Срок: ${d.p ? `<a href="#" title="${esc(d.p)}">${esc(d.t)}</a>` : `<a href="#">${esc(d.t)}</a>`}</li>`).join('')}</ul>`
    : '';
  const timed = day.blocks.filter((b) => b.time);
  const free = day.blocks.filter((b) => !b.time);
  const list = parts
    ? `<p class="cal-part">По времени</p><div class="board__list">${timed.map((b) => card(b)).join('')}</div><p class="cal-part">В течение дня</p><div class="board__list">${free.map((b) => card(b)).join('')}</div>`
    : `<div class="board__list">${[...timed, ...free].map((b) => card(b)).join('')}</div>`;
  const state = `${day.today ? ' data-today' : ''}${day.past ? ' data-past' : ''}${day.off ? ' data-off' : ''}`;
  return `<section class="board__col cal-day"${state} aria-label="${DOW[i]}, ${day.n} ноября">
	<div class="block__head"><h2 class="section-title"><span class="cal-day__dow">${DOW[i]}</span><span class="cal-day__num">${day.n}</span></h2>${meta}</div>
	${bar}${dues}${list}
	${add ? `<label class="add-row">${icon('plus', 'icon--sm')}<input type="text" placeholder="Добавить дело" aria-label="Добавить дело на ${day.n} ноября"></label>` : ''}
</section>`;
}

// ---------- Правая колонка календаря ----------

function missedItem({ t, meta, link = true, remove = true }) {
  return `<li class="cal-missed">
	<div>${link ? `<a class="cal-missed__title" href="#">${esc(t)}</a>` : `<span class="cal-missed__title">${esc(t)}</span>`}<div class="cal-missed__meta">${meta}</div></div>
	<div class="cal-missed__acts"><button class="btn btn--soft btn--sm" type="button">На сегодня</button><button class="btn btn--soft btn--sm" type="button">На завтра</button>${remove ? `<button class="icon-btn icon-btn--sm" type="button" aria-label="Убрать из календаря" title="Убрать из календаря">${icon('x', 'icon--sm')}</button>` : ''}</div>
</li>`;
}

function poolRow({ t, st, sub = '', late = false, link = true }) {
  return `<li class="row row--task trow"><span class="grip" aria-hidden="true">${icon('grip')}</span>${st ? dot(st) : ''}<span class="row__title"><span class="row__text">${esc(t)}</span></span>${sub ? `<span class="row__sub"${late ? ' data-late' : ''}>${sub}</span>` : ''}${link ? `<a class="row__link" href="#" aria-label="Открыть задачу «${esc(t)}»" title="Открыть задачу">${icon('arrow-up-right', 'icon--sm')}</a>` : ''}</li>`;
}

function poolProject({ n, t, sector, rows, open = true }) {
  return `<li><details class="tnode"${open ? ' open' : ''}><summary class="row row--task trow">${n ? `<span class="cal-pool__num">${n}.</span>` : ''}<span class="row__title"><span class="row__text">${esc(t)}</span><span class="twist">${icon('chev-right', 'icon--sm')}</span></span>${sector ? `<span class="cal-pool__sector">${sector}</span>` : `<span class="row__sub">${rows.length}</span>`}</summary><ul>${rows.map(poolRow).join('')}</ul></details></li>`;
}

function calendarSide() {
  return `<aside class="side side--toggle" aria-label="Не сделано и не распределено">
	<div class="side__scroll">
		<section class="block block--col" aria-labelledby="missed-title">
			<div class="block__head"><h2 class="section-title" id="missed-title">Не сделано <span class="count">3</span></h2></div>
			<ul>
				${missedItem({ t: 'Статья про сетки: план', meta: 'Личный блог · вт, 17 ноября · переносилась 2 раза' })}
				${missedItem({ t: 'Меню и ценники: собрать тексты', meta: 'Фирменный стиль кофейни · пн, 16 ноября' })}
				${missedItem({ t: 'Счёт подрядчику', meta: '<span class="warn">срок был 14 ноября</span>', link: false, remove: false })}
			</ul>
		</section>
		<section class="block block--col cal-pool" aria-labelledby="pool-title">
			<div class="block__head"><h2 class="section-title" id="pool-title">Не распределено</h2></div>
			<div class="cal-pool__filters">
				<select class="input" aria-label="Проект"><option>Все проекты и дела</option><option>Сайт студии «Лён»</option><option>Фирменный стиль кофейни</option><option>Личный блог</option><option>Только дела</option></select>
				<div class="picks" role="group" aria-label="Статус"><label class="chip chip--pick"><input class="sr" type="checkbox" checked>${dot('in_progress')}В работе</label><label class="chip chip--pick"><input class="sr" type="checkbox" checked>${dot('none')}Без статуса</label><label class="chip chip--pick"><input class="sr" type="checkbox">${dot('paused')}Пауза</label></div>
			</div>
			<p class="cal-pool__group">Из разбора 16 ноября</p>
			<ul>
				${poolProject({ n: 1, t: P.len, sector: 'Делать сейчас', rows: [
    { t: 'Форма заявки', st: 'none', sub: 'без оценки' },
    { t: 'Страница услуг', st: 'none', sub: 'осталось 1 из 4 ч' },
    { t: 'Тексты для «О студии»', st: 'in_progress', sub: '2 ч · срок 24.11' },
  ] })}
				${poolRow({ t: 'Оплатить хостинг', sub: 'срок 20.11', late: true, link: false })}
				${poolProject({ n: 3, t: P.cafe, sector: 'Запланировать', rows: [
    { t: 'Меню и ценники', st: 'none', sub: 'осталось 2 из 3 ч' },
    { t: 'Вывеска', st: 'none', sub: '4 ч' },
  ] })}
			</ul>
			<p class="cal-pool__group">Дела</p>
			<ul>
				${poolRow({ t: 'Записаться на техосмотр', link: false })}
				${poolRow({ t: 'Подарок маме', sub: 'срок 28.11', link: false })}
			</ul>
			<label class="add-row">${icon('plus', 'icon--sm')}<input type="text" placeholder="Добавить дело" aria-label="Добавить дело"></label>
			<p class="cal-pool__group">Остальные проекты</p>
			<ul>
				${poolProject({ t: P.blog, open: false, rows: [{ t: 'Статья про сетки', st: 'none' }, { t: 'Обновить «Обо мне»', st: 'none' }] })}
				${poolProject({ t: 'Курс по типографике', open: false, rows: [{ t: 'Урок 4', st: 'none' }, { t: 'Урок 5', st: 'none' }, { t: 'Домашняя работа', st: 'none' }] })}
			</ul>
		</section>
	</div>
</aside>`;
}

// ---------- Экраны календаря ----------

function weekScreen() {
  const band = '<div class="cal-band" style="grid-column: 2 / span 3"><a href="#">Наполнение сайта контентом</a><span class="cal-band__when">вт 17 – чт 19 · Сайт студии «Лён»</span></div>';
  return `<div class="shell" data-side="open">
${rail('calendar')}
<main class="main main--board" id="main">
	<div class="page page--wide">
		${calHead({ view: 'week', period: '16–22 ноября 2026' })}
		<div class="cal-week">
			${band}
			${WEEK.map((d, i) => dayColumn(d, i)).join('\n')}
		</div>
	</div>
</main>
${calendarSide()}
</div>`;
}

function dayScreen() {
  return `<div class="shell">
${rail('calendar')}
<main class="main main--board" id="main-day">
	<div class="page page--wide">
		${calHead({ view: 'day', period: 'Среда, 18 ноября 2026', side: false })}
		<div class="cal-dayview">
			<div class="cal-band"><a href="#">Наполнение сайта контентом</a><span class="cal-band__when">вт 17 – чт 19 · Сайт студии «Лён»</span></div>
			${dayColumn(WEEK[2], 2, { parts: true })}
		</div>
	</div>
</main>
</div>`;
}

function monthScreen() {
  // Ноябрь 2026: 1-е — воскресенье. Сетка с понедельника 26 октября по воскресенье 6 декабря.
  const lines = {
    2: [['none', 'Урок 4']], 4: [['in_progress', 'Логотип: эскизы']], 6: [[null, 'Бэкап сайтов']],
    9: [['in_progress', 'Главная страница']], 10: [['in_progress', 'Главная страница'], [null, 'Счёт подрядчику']], 12: [['none', 'Урок 5']], 13: [[null, 'Бэкап сайтов']],
    23: [['none', 'Форма заявки'], ['none', 'Вывеска']], 24: [['none', 'Вывеска']], 25: [[null, 'Спорт']], 27: [[null, 'Бэкап сайтов'], [null, 'Спорт']],
    30: [['none', 'Урок 6']],
  };
  const dues = { 14: 'Счёт подрядчику', 20: 'Главная страница', 24: 'Тексты для «О студии»', 28: 'Подарок маме' };
  const loads = { 2: 60, 4: 180, 6: 30, 9: 240, 10: 300, 12: 60, 13: 30, 23: 300, 24: 240, 25: 60, 27: 90, 30: 60 };
  const cells = [];
  for (let k = 0; k < 42; k++) {
    const out = k < 6 || k > 35;
    const n = k < 6 ? 26 + k : k > 35 ? k - 35 : k - 5;
    const week = WEEK.find((d) => d.n === n && !out);
    let body = '';
    let used = loads[n] && !out ? loads[n] : 0;
    let limit = k % 7 > 4 ? 0 : 360;
    if (week) {
      used = load(week);
      limit = week.limit;
      const shown = week.blocks.filter((b) => b.t !== 'Покормить кота').slice(0, 3);
      body = shown.map((b) => `<li class="cal-line"${b.done ? ' data-done' : ''}>${b.p ? dot(b.st) : ''}<span>${b.time ? `${b.time} ` : ''}${esc(b.t)}</span></li>`).join('');
      const rest = week.blocks.length - shown.length;
      if (n >= 17 && n <= 19) body = `<li class="cal-line" data-band><span>Наполнение сайта</span></li>${body}`;
      if (rest > 0) body += `<li class="cal-cell__more">ещё ${rest}</li>`;
    } else if (!out && lines[n]) {
      body = lines[n].map(([st, t]) => `<li class="cal-line"${n < 18 ? ' data-done' : ''}>${st ? dot(n < 18 ? 'done' : st) : ''}<span>${esc(t)}</span></li>`).join('');
    }
    if (!out && dues[n]) body = `<li class="cal-line" data-due><span${n < 18 ? ' class="warn"' : ''}>Срок: ${esc(dues[n])}</span></li>${body}`;
    const over = limit > 0 && used > limit;
    cells.push(`<div class="cal-cell"${out ? ' data-out' : ''}${n === 18 && !out ? ' data-today' : ''}><div class="cal-cell__head"><a class="cal-cell__num" href="#" aria-label="${n}: открыть день">${n}</a>${used ? `<span class="cal-cell__load"${over ? ' data-over' : ''}>${short(used)} ч</span>` : ''}</div><ul>${body}</ul></div>`);
  }
  return `<div class="shell">
${rail('calendar')}
<main class="main main--board" id="main-month">
	<div class="page page--wide">
		${calHead({ view: 'month', period: 'Ноябрь 2026', side: false })}
		<div class="cal-month">
			${DOW.map((d) => `<div class="cal-month__dow">${d}</div>`).join('')}
			${cells.join('\n')}
		</div>
	</div>
</main>
</div>`;
}

// ---------- Карточка блока, меню, окно «Когда» ----------

function whenDialog() {
  const dur = ['15 мин', '30 мин', '1 ч', '2 ч', '4 ч', 'Своё'];
  const days = DOW.map((d, i) => `<label class="chip chip--pick"><input class="sr" type="checkbox"${[0, 2, 4].includes(i) ? ' checked' : ''}>${d}</label>`).join('');
  return `<div class="dialog" role="dialog" aria-labelledby="when-title" style="position:static;margin:0;display:block">
	<form class="dialog__form">
		<div class="dialog__body">
			<h2 class="dialog__title" id="when-title">Когда: «Спорт»</h2>
			<div class="when-grid">
				<label class="field"><span class="field__label">День</span><input class="input" type="date" value="2026-11-18"></label>
				<label class="field"><span class="field__label">По какой день <span class="count">необязательно</span></span><input class="input" type="date"></label>
			</div>
			<label class="field"><span class="field__label">Время начала <span class="count">необязательно</span></span><input class="input input--num" type="time" value="19:00"></label>
			<fieldset class="field"><legend class="field__label">Сколько отвожу <span class="count">необязательно</span></legend><div class="picks">${dur.map((d) => `<label class="chip chip--pick"><input class="sr" type="radio" name="dur"${d === '1 ч' ? ' checked' : ''}>${d}</label>`).join('')}</div></fieldset>
			<label class="field"><span class="field__label">Повтор</span><select class="input"><option>Не повторять</option><option>Каждый день</option><option selected>По дням недели</option><option>Раз в несколько дней</option><option>Раз в несколько недель</option><option>Каждый месяц</option><option>Каждый год</option></select></label>
			<div class="when-days" role="group" aria-label="Дни недели">${days}</div>
			<label class="field"><span class="field__label">Повторять до <span class="count">необязательно</span></span><input class="input" type="date"></label>
		</div>
		<div class="dialog__foot"><button class="btn btn--ghost" type="button" style="margin-right:auto">Убрать из календаря</button><button class="btn btn--ghost" type="button">Отменить</button><button class="btn btn--primary" type="button">Сохранить</button></div>
	</form>
</div>`;
}

function blockSection() {
  const menu = (items) => `<div class="menu__list" style="position:static;animation:none;width:264px">${items.map(([ico, text, gap]) => `<button class="menu__item${gap ? ' menu__item--gap' : ''}" type="button">${ico ? icon(ico) : ''}${text}</button>`).join('')}</div>`;
  return `<div class="fx__row fx__row--cards">
	<div><p class="fx__label">Задача проекта: время, метка, статус</p>${card(WEEK[2].blocks[0], { acts: false })}</div>
	<div><p class="fx__label">Задача без времени: стоит в дне по порядку</p>${card(WEEK[2].blocks[3], { acts: false })}</div>
	<div><p class="fx__label">Дело с повтором, без длительности</p>${card({ t: 'Покормить кота', rep: 'каждый день' }, { acts: false })}</div>
	<div><p class="fx__label">Сделано</p>${card(WEEK[0].blocks[0], { acts: false })}</div>
	<div><p class="fx__label">Прошло без отметки</p>${card(WEEK[1].blocks[1], { acts: false })}</div>
</div>
<div class="fx__row" style="margin-top:28px">
	<div style="flex:0 0 264px"><p class="fx__label">Галочка у повтора или у задачи с несколькими блоками</p>${menu([['check', 'Сделано сегодня'], ['check', 'Задача готова']])}</div>
	<div style="flex:0 0 264px"><p class="fx__label">Меню блока (три точки)</p>${menu([['calendar', 'Когда…'], ['arrow-up-right', 'Открыть задачу'], ['timer', 'Фокус-сессия'], ['chev-right', 'На завтра'], ['x', 'Убрать из календаря', true]])}</div>
	<div style="flex:0 0 460px"><p class="fx__label">Окно «Когда»: открывается из меню блока, из задачи и на телефоне вместо перетаскивания</p>${whenDialog()}</div>
</div>`;
}

// ---------- Мастер ----------

function wizHead(kicker, title, progress = null) {
  return `<div class="wiz__head"><div class="wiz__top"><span class="wiz__kicker">${kicker}</span><button class="btn btn--ghost btn--sm" type="button">К календарю</button></div>${progress === null ? '' : `<div class="wiz__bar" aria-hidden="true"><span style="width:${progress}%"></span></div>`}<h2 class="wiz__title">${title}</h2></div>`;
}

function wizardSection() {
  const keepRow = (id, t, note, checked = true) => `<li class="row"><input class="check" type="checkbox" id="${id}"${checked ? ' checked' : ''}><label class="row__text" for="${id}">${t}<span class="wiz-keep__note">${note}</span></label></li>`;
  const taskRow = (id, t, st, sub, checked, late = false) => `<li class="row"><input class="check" type="checkbox" id="${id}"${checked ? ' checked' : ''}>${dot(st)}<label class="row__text" for="${id}">${t}</label>${sub ? `<span class="row__sub"${late ? ' data-late' : ''}>${sub}</span>` : ''}</li>`;
  const est = (name, on) => `<div class="wiz-est" role="radiogroup" aria-label="Оценка">${['15 мин', '30 мин', '1 ч', '2 ч', '4 ч', 'день'].map((d) => `<label class="chip chip--pick"><input class="sr" type="radio" name="${name}"${d === on ? ' checked' : ''}>${d}</label>`).join('')}</div>`;
  const due = ['Сегодня', '1–2 дня', '3–5 дней', '2 недели', 'Без срока'];
  const impact = ['Ничего', 'Буду нервничать', 'Потеря времени/денег', 'Не смогу двигаться дальше', 'Критично', 'Свой вариант'];

  const s0 = `<div class="wiz__screen">
	${wizHead('Разобрать дела', 'Что из прежнего ещё актуально')}
	<p class="wiz__lead">Это несделанное из разбора 12 ноября. Сними отметку с того, что больше не нужно. Блоки в календаре от этого не меняются.</p>
	<ul class="wiz-proj wiz-keep">
		${keepRow('k1', 'Сайт студии «Лён»', 'Проект · 3 задачи в разборе, 2 уже в календаре')}
		${keepRow('k2', 'Оплатить хостинг', 'Дело · срок 20 ноября')}
		${keepRow('k3', 'Разобрать фотоархив', 'Дело · снятое дело удалится вместе со своими блоками', false)}
		${keepRow('k4', 'Фирменный стиль кофейни', 'Проект · снятый проект уходит только из разбора')}
	</ul>
	<div class="wiz__actions"><button class="btn btn--ghost" type="button" style="margin-right:auto">Снять все</button><button class="btn btn--primary" type="button">Дальше</button></div>
</div>`;

  const s1 = `<div class="wiz__screen">
	${wizHead('Разобрать дела', 'Выпиши всё, что висит над тобой')}
	<p class="wiz__lead">Дела без проекта — по одному в строке. Проекты выбери из списка: их задачи станут шагами.</p>
	<label class="field"><span class="field__label">Какие у тебя дела?</span><textarea class="input wiz__area" rows="4">записаться на техосмотр
подарок маме</textarea></label>
	<fieldset class="field"><legend class="field__label">Какие проекты давят?</legend>
		<div class="picks"><label class="chip chip--pick"><input class="sr" type="checkbox" checked>Сайт студии «Лён»</label><label class="chip chip--pick"><input class="sr" type="checkbox" checked>Фирменный стиль кофейни</label><label class="chip chip--pick"><input class="sr" type="checkbox">Личный блог</label><label class="chip chip--pick"><input class="sr" type="checkbox">Курс по типографике</label></div>
	</fieldset>
	<p class="wiz__counter">Записано: 2 дела и 2 проекта</p>
	<div class="wiz__actions"><button class="btn btn--ghost" type="button">Назад</button><button class="btn btn--primary" type="button">Разобрать</button></div>
</div>`;

  const s2 = `<div class="wiz__screen">
	${wizHead('Дело 1 из 4 · проект', 'Сайт студии «Лён»', 25)}
	<fieldset class="field"><legend class="field__label">Какие задачи берёшь?</legend>
		<p class="wiz__hint">2 задачи с меткой «Важное». Время по выбранным: ≈ 6 ч, у 1 задачи оценки нет.</p>
		<ul class="wiz-proj">
			${taskRow('t1', 'Главная страница', 'in_progress', 'срок 20.11 · в календаре: ср 18.11', true)}
			${est('e1', '2 ч')}
			${taskRow('t2', 'Страница услуг', 'none', 'в календаре: чт 19.11', true)}
			${est('e2', '4 ч')}
			${taskRow('t3', 'Форма заявки', 'none', '', true)}
			${est('e3', '')}
			${taskRow('t4', 'Адаптив шапки', 'paused', '', false)}
			<li class="row"><label class="add-row" style="flex:1">${icon('plus', 'icon--sm')}<input type="text" placeholder="Новая задача в этом проекте" aria-label="Новая задача"></label></li>
		</ul>
	</fieldset>
	<fieldset class="field"><legend class="field__label">Когда нужно сделать?</legend>
		<p class="wiz__hint">Подставлен ближайший срок из задач: 20 ноября. Можно изменить.</p>
		<div class="picks">${due.map((d) => `<label class="chip chip--pick"><input class="sr" type="radio" name="due">${d}</label>`).join('')}</div>
		<label class="field wiz__date"><span class="field__label">Или точный дедлайн</span><input class="input" type="date" value="2026-11-20"></label>
	</fieldset>
	<fieldset class="field"><legend class="field__label">Что будет, если не сделать?</legend><p class="wiz__hint">Можно выбрать несколько</p>
		<div class="picks">${impact.map((d) => `<label class="chip chip--pick"><input class="sr" type="checkbox"${d === 'Потеря времени/денег' ? ' checked' : ''}>${d}</label>`).join('')}</div>
	</fieldset>
	<div class="wiz__actions"><button class="btn btn--ghost" type="button">Назад</button><button class="btn btn--primary" type="button">Далее</button></div>
</div>`;

  const s4 = `<div class="wiz__screen">
	${wizHead('Итог', 'План из хаоса')}
	<div class="wiz__summary"><b>4 дела: 2 проекта и 2 дела без проекта</b><span>Сохранится: порядок, важность и срочность, сроки, оценки задач. Блоки календаря не меняются.</span></div>
	<ol class="wiz-list">
		<li class="wcard"><div class="wcard__top"><span class="wcard__num">1.</span><span class="wcard__title">Сайт студии «Лён»</span><button class="btn btn--ghost btn--sm" type="button">Изменить</button></div><p class="wcard__meta">Делать сейчас · срок 20 ноября · ≈ 6 ч</p><ol class="wcard__steps"><li>Главная страница</li><li>Страница услуг</li><li>Форма заявки</li></ol></li>
		<li class="wcard"><div class="wcard__top"><span class="wcard__num">2.</span><span class="wcard__title">Оплатить хостинг</span><button class="btn btn--ghost btn--sm" type="button">Изменить</button></div><p class="wcard__meta">Быстро закрыть · срок 20 ноября · 15 мин</p></li>
		<li class="wcard"><div class="wcard__top"><span class="wcard__num">3.</span><span class="wcard__title">Фирменный стиль кофейни</span><button class="btn btn--ghost btn--sm" type="button">Изменить</button></div><p class="wcard__meta">Запланировать · срок 2 недели · ≈ 7 ч</p><ol class="wcard__steps"><li>Меню и ценники</li><li>Вывеска</li></ol></li>
	</ol>
	<p class="wiz__note">Матрица и «Можно отложить» остаются как сейчас.</p>
	<div class="wiz__actions"><button class="btn btn--ghost" type="button">Назад</button><button class="btn btn--soft" type="button">Сохранить</button><button class="btn btn--primary" type="button">Сохранить и разложить по дням</button></div>
</div>`;

  return `<div class="fx__row fx__row--wiz">
	<div><p class="fx__label">Экран 1 (новый). Показывается, если с прошлого разбора осталось несделанное</p><div class="plan wiz">${s0}</div></div>
	<div><p class="fx__label">Экран 2. Дела текстом и проекты из списка</p><div class="plan wiz">${s1}</div></div>
</div>
<div class="fx__row fx__row--wiz" style="margin-top:36px">
	<div><p class="fx__label">Экран 3. Оценка проекта: задачи вместо шагов, срок подставлен, время посчитано</p><div class="plan wiz">${s2}</div></div>
	<div><p class="fx__label">Экран 5. Итог (экран зависимостей не меняется)</p><div class="plan wiz">${s4}</div></div>
</div>`;
}

// ---------- Блок «Сегодня», единый чек-лист ----------

function todayBlock({ now = true } = {}) {
  const row = (id, time, t, done = false, link = true) => `<li class="row"><input class="check" type="checkbox" id="${id}"${done ? ' checked' : ''}><span class="today__time">${time}</span>${link ? `<a class="row__text" href="#">${esc(t)}</a>` : `<label class="row__text" for="${id}">${esc(t)}</label>`}</li>`;
  return `<section class="block block--col today" aria-labelledby="today-title-${++uid}">
	<div class="block__head"><h2 class="section-title" id="today-title-${uid}">Сегодня</h2><span class="block__meta">ср, 18 ноября · 5 из 6 ч</span><a class="row__link" href="#" aria-label="Открыть календарь" title="Открыть календарь">${icon('arrow-up-right', 'icon--sm')}</a></div>
	${now ? `<div class="today__now"><span class="today__label">Сейчас · до 12:00</span><a class="today__title" href="#">Главная страница: блок «Работы»</a><button class="btn btn--raised btn--sm" type="button">${icon('timer', 'icon--sm')}Фокус</button></div>
	<p class="today__next">Далее в 16:00 — Созвон с клиентом</p>` : ''}
	<ul>
		${row(`td${uid}a`, '10:00', 'Главная страница: блок «Работы»')}
		${row(`td${uid}b`, '16:00', 'Созвон с клиентом', false, false)}
		${row(`td${uid}c`, '19:00', 'Спорт', false, false)}
		${row(`td${uid}d`, '', 'Страница контактов')}
		${row(`td${uid}e`, '', 'Заказать продукты', false, false)}
		${row(`td${uid}f`, '', 'Покормить кота', true, false)}
	</ul>
	<p class="today__late"><a class="warn" href="#">1 срок прошёл</a><a href="#">2 блока не сделаны</a></p>
</section>`;
}

function clSection({ id, t, st, done, total, items, open = false, current = false, link = true }) {
  const pct = total ? ((done / total) * 100).toFixed(0) : 0;
  const rows = items.map(([text, ok, task], k) => `<li class="row"><input class="check" type="checkbox" id="${id}-${k}"${ok ? ' checked' : ''}>${task ? `<a class="row__text" href="#" title="Пункт-ссылка на задачу">${esc(text)}</a>` : `<label class="row__text" for="${id}-${k}">${esc(text)}</label>`}</li>`).join('');
  return `<details class="tnode cl-sec"${open ? ' open' : ''}${current ? ' data-current' : ''}><summary class="row row--task trow">${st ? dot(st) : ''}<span class="row__title"><span class="row__text">${esc(t)}</span><span class="twist">${icon('chev-right', 'icon--sm')}</span></span><span class="row__sub row__sub--check"><span class="progress progress--mini"><span class="progress__bar" style="width:${pct}%"></span></span>${done}/${total}</span>${link ? `<a class="row__link" href="#" aria-label="Открыть задачу" title="Открыть задачу">${icon('arrow-up-right', 'icon--sm')}</a>` : '<span class="row__link" aria-hidden="true"></span>'}</summary><ul>${rows}<li><label class="add-row">${icon('plus', 'icon--sm')}<input type="text" placeholder="Добавить пункт" aria-label="Добавить пункт"></label></li></ul></details>`;
}

function projectChecklist({ current }) {
  const main = clSection({ id: 'cs1', t: 'Главная страница', st: 'in_progress', done: 2, total: 5, open: true, current: current === 'main', items: [['Согласовать макет с клиентом', true], ['Свёрстать шапку и подвал', true], ['Подключить шрифты', false], ['Блок «Работы»: сетка и подписи', false], ['Проверить на телефоне', false]] });
  const launch = clSection({ id: 'cs2', t: 'Запуск', done: 1, total: 4, link: false, open: current !== 'main', items: [['Домен и почта', true], ['Страница контактов', false, true], ['Счётчик и вебмастер', false], ['Резервная копия', false]] });
  const contacts = clSection({ id: 'cs3', t: 'Страница контактов', st: 'in_progress', done: 1, total: 3, items: [['Карта проезда', true], ['Форма', false], ['Реквизиты', false]] });
  return `<section class="block block--col" aria-labelledby="pcl-${++uid}">
	<div class="block__head"><h2 class="section-title" id="pcl-${uid}">Чек-лист проекта</h2><span class="block__meta">4 из 12</span><button class="icon-btn icon-btn--sm" type="button" aria-label="Действия с чек-листом" title="Добавить раздел, переименовать">${icon('more')}</button></div>
	<div class="progress" role="progressbar" aria-label="Выполнено пунктов" aria-valuemin="0" aria-valuemax="12" aria-valuenow="4"><span class="progress__bar" style="width:33%"></span></div>
	${current === 'main' ? main + launch + contacts : launch + main + contacts}
	<label class="add-row add-row--section">${icon('plus', 'icon--sm')}<input type="text" placeholder="Добавить раздел: название или задача" aria-label="Добавить раздел"></label>
</section>`;
}

// ---------- Экран задачи ----------

function taskScreen() {
  const chip = (label, body, extra = '') => `<button class="chip" type="button"${extra}>${body}<span>${label}</span>${icon('chev-down', 'icon--sm icon--chev')}</button>`;
  const note = (author, title, text) => `<article class="note"><div class="note__sheet"><div class="note__bar"><span class="note__author">${author}</span></div><h3 class="note__title">${title}</h3><div class="prose"><p>${text}</p></div></div></article>`;
  const file = (name, meta) => `<li class="row file"><span class="file__icon">${icon('file')}</span><span class="file__body"><a class="file__name" href="#">${name}</a><span class="file__meta">${meta}</span></span></li>`;
  return `<div class="shell">
${rail('')}
<main class="main main--side main--soft" id="main-task">
	<div class="page">
		<header class="page-head">
			<div class="page-head__top">
				${navToggle}
				<nav aria-label="Путь"><ol class="crumbs"><li><a href="#">Сайт студии «Лён»</a></li><li><a href="#">Вёрстка</a></li></ol></nav>
				<div class="page-head__actions"><button class="icon-btn" type="button" aria-label="Действия с задачей">${icon('more')}</button></div>
			</div>
			<div class="page-head__title-row"><h1 class="page-title">Главная страница</h1></div>
			<div class="page-head__pills">
				${chip('В работе', dot('in_progress'))}
				${chip('Важное и срочное', '<svg class="icon icon--sm flag" data-flag="urgent" aria-hidden="true"><use href="#i-flag"></use></svg>')}
				${chip('Срок 20 ноября', icon('calendar', 'icon--sm'), ' aria-label="Срок: 20 ноября. Изменить"')}
				${chip('Оценка 6 ч', icon('clock', 'icon--sm'), ' aria-label="Оценка: 6 часов. Изменить"')}
				${chip('Фокус', icon('timer', 'icon--sm'))}
				<a class="chip chip--static" href="#files" style="text-decoration:none">${icon('file', 'icon--sm')}<span>Файлы</span><span class="count">3</span></a>
			</div>
			<p class="task-plan">${icon('calendar', 'icon--sm')}<span>В календаре: <b>пн 16.11</b> 2 ч (сделано), <b>ср 18.11</b> 10:00, 2 ч · распределено 4 из 6 ч</span><button class="btn btn--soft btn--sm" type="button">Запланировать</button></p>
		</header>
		<section class="feed" aria-labelledby="feed-title">
			<div class="feed__head"><h2 class="section-title" id="feed-title">Посты</h2></div>
			${note('Вы · сегодня в 09:40', 'Правки по первому экрану', 'Заголовок короче, кнопку «Обсудить проект» вынести в шапку. Фото заменить на серию из трёх работ.')}
			${note('Вы · вчера в 18:15', 'Сетка блока «Работы»', 'Три колонки на компьютере, одна на телефоне, подписи под фото в две строки.')}
		</section>
		<details class="files-fold" id="files" open>
			<summary><span class="twist">${icon('chev-right', 'icon--sm')}</span><h2 class="section-title">Файлы <span class="count">3</span></h2></summary>
			<div class="files-fold__body">
				<ul>
					${file('maket-glavnaya-v3.fig', '4,2 МБ · 14 ноября')}
					${file('teksty-pervyj-ekran.docx', '38 КБ · 12 ноября')}
					${file('foto-rabot.zip', '18,6 МБ · 10 ноября')}
				</ul>
				<div class="drop">${icon('upload')}<span class="drop__text">Перетащи файлы сюда<small>до 20 МБ каждый</small></span><button class="btn btn--raised" type="button">Выбрать файлы</button></div>
			</div>
		</details>
	</div>
</main>
<aside class="side" aria-label="Сегодня, чек-лист проекта и подзадачи">
	<div class="side__scroll">
		${todayBlock()}
		${projectChecklist({ current: 'main' })}
		<section class="block block--col" aria-labelledby="sub-title-m">
			<div class="block__head"><h2 class="section-title" id="sub-title-m">Подзадачи</h2><span class="block__meta">1 из 2</span></div>
			<ul class="tree tree--flat">
				<li class="row row--task trow">${dot('done')}<span class="row__title"><a class="row__text" href="#">Шапка и первый экран</a></span></li>
				<li class="row row--task trow">${dot('in_progress')}<span class="row__title"><a class="row__text" href="#">Блок «Работы»</a></span><span class="row__sub">срок 19.11</span></li>
			</ul>
		</section>
	</div>
</aside>
</div>`;
}

// ---------- Главная: правая колонка ----------

function homeSide() {
  const task = (t, done, total, items) => `<li><details class="tnode" open><summary class="row row--task trow">${dot('in_progress')}<span class="row__title"><span class="row__text">${t}</span><span class="twist">${icon('chev-right', 'icon--sm')}</span></span><span class="row__sub row__sub--check"><span class="progress progress--mini"><span class="progress__bar" style="width:${Math.round((done / total) * 100)}%"></span></span>${done}/${total}</span><a class="row__link" href="#" aria-label="Открыть задачу" title="Открыть задачу">${icon('arrow-up-right', 'icon--sm')}</a></summary><ul>${items.map(([text, ok], k) => `<li class="row"><input class="check" type="checkbox" id="h-${t.length}-${k}"${ok ? ' checked' : ''}><label class="row__text" for="h-${t.length}-${k}">${text}</label></li>`).join('')}</ul></details></li>`;
  return `<aside class="side" aria-label="Сегодня и чек-листы задач в работе" style="position:static;max-height:none">
	<div class="side__scroll" style="mask-image:none;padding-bottom:12px">
		${todayBlock()}
		<section class="block block--col" aria-labelledby="work-title-m">
			<div class="block__head"><h2 class="section-title" id="work-title-m">Чек-листы</h2></div>
			<div class="nav-group"><h3 class="nav-group__name"><a href="#">Сайт студии «Лён»</a></h3>
				<ul>
					${task('Главная страница', 2, 5, [['Согласовать макет с клиентом', true], ['Свёрстать шапку и подвал', true], ['Подключить шрифты', false], ['Блок «Работы»: сетка и подписи', false], ['Проверить на телефоне', false]])}
					${task('Страница контактов', 1, 3, [['Карта проезда', true], ['Форма', false], ['Реквизиты', false]])}
				</ul>
			</div>
		</section>
	</div>
</aside>`;
}

// ---------- Настройки ----------

function settingsSection() {
  const sw = (label, on = true) => `<label class="switch"><input type="checkbox"${on ? ' checked' : ''}>${label}</label>`;
  const hours = DOW.map((d, i) => `<label class="field"><span class="field__label">${d}</span><input class="input" type="number" min="0" max="24" step="0.5" value="${i > 4 ? 0 : 6}"></label>`).join('');
  return `<div class="fx__row">
	<div style="flex:1 1 560px">
		<p class="fx__label">Настройки: новый блок «Календарь»</p>
		<section class="panel">
			<div class="block__head" style="padding:10px 12px 0"><h2 class="section-title">Календарь</h2></div>
			<div class="settings-form">
				<fieldset class="field"><legend class="field__label">Сколько часов планировать на день (0 — выходной)</legend><div class="hours">${hours}</div></fieldset>
				<fieldset class="field"><legend class="field__label">Блок «Сегодня» в правой колонке показывает</legend>${sw('Сейчас и далее')}${sw('План на день')}${sw('Просроченное и несделанное')}</fieldset>
				<fieldset class="field"><legend class="field__label">Блок «Сегодня» виден на экранах</legend>${sw('Главная')}${sw('Проект')}${sw('Задача')}${sw('Канбан', false)}</fieldset>
				<fieldset class="field"><legend class="field__label">Напоминания</legend>${sw('Напоминать на сайте, когда подошло время блока')}<span class="field__hint">Сообщение внизу экрана и мигание заголовка вкладки. Работает, пока сайт открыт.</span></fieldset>
			</div>
		</section>
	</div>
	<div style="flex:0 0 320px">
		<p class="fx__label">Меню проекта: новый пункт</p>
		<div class="menu__list" style="position:static;animation:none">
			<button class="menu__item" type="button">${icon('import')}Импорт из Markdown</button>
			<button class="menu__item" type="button">${icon('calendar')}Срок проекта…</button>
			<button class="menu__item" type="button">${icon('eye-off')}Не показывать в календаре</button>
			<button class="menu__item menu__item--gap" type="button">${icon('archive')}Отправить в архив</button>
		</div>
		<p class="fx__label" style="margin-top:20px">Напоминание, когда подошло время</p>
		<div class="toast" style="animation:none;display:inline-flex;gap:14px;align-items:center">16:00 · Созвон с клиентом<button class="btn btn--sm" type="button" style="background:var(--sheet);color:var(--ink)">Открыть</button></div>
	</div>
</div>`;
}

// ---------- Телефон ----------

function phonePage({ view, sprites, head }) {
  const days = WEEK.slice(2, 5).map((d, i) => dayColumn(d, i + 2)).join('\n');
  const tab = (v, label) => `<label class="tabs__item"><input class="sr" type="radio" name="pv"${v === view ? ' checked' : ''} data-pv="${v}">${label}</label>`;
  return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Календарь на телефоне · макет · Онлайн-офис</title>
<meta name="robots" content="noindex, nofollow">
${head}
<style>
/* Только для макета: вкладки у нижнего края переключают части страницы без скрипта */
.shell:has([data-pv="cal"]:checked) .side, .shell:has([data-pv="pool"]:checked) .cal-week, .shell:has([data-pv="pool"]:checked) .filters,
.shell:has([data-pv="pool"]:checked) [aria-labelledby="missed-title"], .shell:has([data-pv="missed"]:checked) .cal-week, .shell:has([data-pv="missed"]:checked) .filters,
.shell:has([data-pv="missed"]:checked) .cal-pool { display: none; }
</style>
</head>
<body>
${sprites}
<div class="shell" data-side="open">
<main class="main main--board">
	<div class="page page--wide">
		${calHead({ view: 'day', period: '18–20 ноября', phone: true })}
		<div class="cal-week">
			<div class="cal-band"><a href="#">Наполнение сайта контентом</a><span class="cal-band__when">вт 17 – чт 19</span></div>
			${days}
		</div>
	</div>
</main>
${calendarSide()}
<div class="tabs view-switch" role="radiogroup" aria-label="Что показать">${tab('cal', 'Календарь')}${tab('pool', 'Не распределено')}${tab('missed', 'Не сделано · 3')}</div>
</div>
</body>
</html>`;
}

// ---------- Страница макета ----------

const QUESTIONS = [
  ['Телефон: три дня идут сверху вниз списком, а не тремя колонками.', 'На ширине 390 px колонка в 120 px не вмещает название задачи. Если хочешь именно колонки с прокруткой вбок, как на канбане, — скажи.'],
  ['Многодневный блок — полоса над днями, в загрузку часов не входит.', 'У него нет длительности в часах. Если нужно делить его часы по дням, это отдельное правило.'],
  ['«Не сделано» показывает и блоки без отметки, и задачи с прошедшим сроком.', 'У задачи с прошедшим сроком кнопки те же: поставить блок на сегодня или завтра.'],
  ['Блок «Сегодня» стоит первым в правой колонке, над фокус-сессией ничего не меняется.', 'На экране задачи колонка получается длинной: «Сегодня», чек-лист проекта, подзадачи. В настройках «Сегодня» для задачи можно выключить.'],
  ['Файлы задачи: блок под постами и обсуждением, открыт по умолчанию, состояние запоминает браузер.', 'В шапке — пилюля «Файлы 3», она прокручивает к блоку.'],
  ['Чек-лист проекта на экране задачи: раздел этой задачи раскрыт и стоит первым.', 'Остальные разделы свёрнуты. Пункты можно отмечать в любом разделе, не уходя из задачи.'],
  ['В мастере оценка задачи — шесть кнопок от 15 минут до дня, можно не ставить.', 'Точную длительность блока выбираешь при раскладке в окне «Когда».'],
  ['Из мастера сроком становится только точная дата.', 'Ответы «1–2 дня», «2 недели» и подобные влияют на срочность в разборе, но срок задаче, проекту или делу не ставят: иначе в календаре появятся дедлайны, которых на самом деле нет.'],
  ['У повторяющегося блока в «Не сделано» попадает только последний пропуск.', 'Иначе неделя без отметок у «Покормить кота» дала бы семь строк. Более ранние пропуски просто остаются неотмеченными в своих днях.'],
  ['На экране уже 1600 px правая колонка календаря по умолчанию свёрнута.', 'С открытой колонкой семь дней не помещаются и неделя листается вбок. Кнопка «Не распределено» открывает колонку, выбор запоминается.'],
];

function fx(n, title, note, body, { frame = 0, id = '' } = {}) {
  const inner = frame ? `<div class="fx__scroll"><div class="frame" style="height:${frame}px">${body}</div></div>` : `<div class="fx__stage">${body}</div>`;
  return `<section class="fx"${id ? ` id="${id}"` : ''}>
	<h2 class="fx__cap">${n}. ${title}</h2>
	<p class="fx__note">${note}</p>
	${inner}
</section>`;
}

const MOCK_CSS = `/* Только для макета: рамки экранов. В тему не переезжает. */
body { padding: 32px 24px 80px; }
.doc-head, .fx { max-width: 1840px; margin-inline: auto; }
.doc-head { margin-bottom: 56px; }
.doc-head h1 { font-size: var(--fz-title); font-weight: 600; line-height: 1.15; color: var(--title); }
.doc-head p { max-width: 80ch; margin-top: 10px; color: var(--ink-2); }
.doc-head__mark { display: inline-block; margin-top: 14px; padding: 4px 12px; border-radius: var(--r-pill); background: var(--soft); font-size: var(--fz-sm); }
.fx { margin-bottom: 72px; }
.fx__cap { margin: 0 0 4px; font-size: 26px; font-weight: 600; line-height: 1.2; color: var(--title); }
.fx__note { max-width: 86ch; margin: 0 0 20px; color: var(--ink-2); }
.fx__note b { color: var(--ink); font-weight: 600; }
.fx__stage { padding: 24px; border-radius: var(--r-panel); background: var(--paper); box-shadow: inset 0 0 0 1px var(--line-strong); }
.fx__label { margin: 0 0 12px; color: var(--ink-3); font-size: var(--fz-sm); }
.fx__row { display: flex; flex-wrap: wrap; gap: 24px; align-items: flex-start; }
.fx__row > * { min-width: 0; }
.fx__row--cards > * { flex: 0 0 236px; }
.fx__row--wiz > * { flex: 1 1 440px; }
.fx__row--wiz .wiz { margin-top: 0; padding: 20px; border-radius: var(--r-sheet); box-shadow: inset 0 0 0 1px var(--line); }
.fx__row--wiz .wiz__screen { animation: none; }
.fx__scroll { overflow-x: auto; border-radius: var(--r-panel); box-shadow: inset 0 0 0 1px var(--line-strong); }
/* Рамка экрана: transform делает её опорой для position: fixed, поэтому колонка значков и правая колонка встают внутри рамки */
.frame { position: relative; min-width: 1280px; overflow: hidden; background: var(--paper); transform: translate(0); }
.frame .shell { height: 100%; overflow-y: auto; }
.frame .side { max-height: calc(100% - 32px); }
.frame .main { padding-bottom: 48px; }
.phones { display: flex; flex-wrap: wrap; gap: 32px; }
.phones figure { margin: 0; }
.phones figcaption { margin-bottom: 12px; color: var(--ink-3); font-size: var(--fz-sm); }
.phones iframe { display: block; width: 390px; height: 780px; border: 0; border-radius: 32px; background: var(--paper); box-shadow: 0 0 0 8px var(--ink), var(--shadow-lift); }
.qs { display: grid; gap: 14px; max-width: 86ch; counter-reset: q; }
.qs li { padding: 14px 18px; border-radius: var(--r-block); background: var(--sheet); box-shadow: var(--shadow-sheet); }
.qs b { display: block; font-weight: 600; }
.qs span { color: var(--ink-2); }
@media (max-width: 720px) {
  body { padding: 20px 16px 60px; }
  .fx__stage { padding: 14px; overflow-x: auto; }
  .fx__row > * { flex: 1 1 100% !important; }
  .fx .dialog { width: auto; max-width: 100%; }
  .fx__row--wiz .wiz { padding: 12px; }
  .phones iframe { width: 100%; max-width: 390px; }
}`;

function mainPage({ sprites, head, phones }) {
  const sections = [
    fx(1, 'Неделя', 'Основной вид. Семь колонок дней; у каждой — загрузка против лимита из настроек, сроки, блоки. <b>Среда — сегодня</b>, понедельник и вторник прошли: сделанное приглушено, несделанное помечено и собрано справа в «Не сделано». Четверг перегружен. Задачи перетаскиваются из «Не распределено» в день и между днями; то же делает окно «Когда».', weekScreen(), { frame: 1060, id: 'week' }),
    fx(2, 'День', 'Тот же день подробнее: сначала блоки со временем, потом те, что «в течение дня». Правая колонка свёрнута кнопкой «Не распределено».', dayScreen(), { frame: 980, id: 'day' }),
    fx(3, 'Месяц', 'Обзор: в ячейке загрузка, сроки и до трёх блоков, остальное — «ещё N». Число открывает день. Блоки переносятся между ячейками.', monthScreen(), { frame: 1120, id: 'month' }),
    fx(4, 'Блок, его меню и окно «Когда»', 'Обязательна только дата. Время и длительность можно не указывать: блок без времени стоит в дне по порядку, без длительности не считается в загрузку.', blockSection(), { id: 'block' }),
    `<section class="fx" id="phone">
	<h2 class="fx__cap">5. Телефон</h2>
	<p class="fx__note">Вместо недели — три дня списком сверху вниз. Вкладки у нижнего края переключают календарь, «Не распределено» и «Не сделано» (в макете они нажимаются). Перетаскивания между вкладками нет: задача ставится на день через окно «Когда».</p>
	<div class="phones">${phones}</div>
</section>`,
    fx(6, 'Мастер «Разобрать дела»', 'Мастер открывается кнопкой на странице календаря и необязателен. Строка разбора — проект (шаги выбираются из его задач) или дело без проекта. Блоки календаря мастер не меняет.', wizardSection(), { id: 'wizard' }),
    fx(7, 'Задача: срок, оценка, файлы, единый чек-лист', 'В шапке новые пилюли «Срок», «Оценка» и «Файлы» и строка «В календаре». Файлы переехали из правой колонки под посты. В правой колонке — «Сегодня», единый чек-лист проекта (раздел этой задачи раскрыт первым) и подзадачи.', taskScreen(), { frame: 1240, id: 'task' }),
    fx(8, 'Главная: правая колонка', 'Сверху блок «Сегодня»: что делать сейчас, что дальше, план дня с отметками, просроченное. Ниже, как и раньше, чек-листы задач в работе — теперь это разделы чек-листов проектов, привязанные к задачам «В работе».', `<div style="max-width:424px">${homeSide()}</div>`, { id: 'home' }),
    fx(9, 'Настройки и меню проекта', 'Лимит часов по дням недели, состав блока «Сегодня», экраны, где он виден, и выключатель напоминаний. У проекта — срок и «Не показывать в календаре».', settingsSection(), { id: 'settings' }),
    `<section class="fx" id="questions">
	<h2 class="fx__cap">10. Что я решил сам и что стоит подтвердить</h2>
	<p class="fx__note">Каждый пункт — моё решение по умолчанию. Если возражений нет, так и будет сделано.</p>
	<ol class="qs">${QUESTIONS.map(([q, a]) => `<li><b>${q}</b><span>${a}</span></li>`).join('')}</ol>
</section>`,
  ];
  return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Календарь · макет · Онлайн-офис</title>
<meta name="robots" content="noindex, nofollow">
${head}
<style>
${MOCK_CSS}
</style>
</head>
<body>
${sprites}
<header class="doc-head">
	<h1>Календарь: макет серии 9</h1>
	<p>Статический макет на принятых стилях приложения: поверх них только новое (<code>css/calendar.css</code>). Скриптов нет, данные условные: неделя 16–22 ноября 2026, «сегодня» — среда 18-е. Раскрытие списков и вкладки на телефоне работают, остальное нарисовано.</p>
	<span class="doc-head__mark">Шаг 9.1 · на согласование · код не написан</span>
</header>
${sections.join('\n\n')}
</body>
</html>`;
}

// ---------- Сборка ----------

const repoHead = (phone = false) => `<link rel="stylesheet" href="css/fonts.css">
<link rel="stylesheet" href="../../src/css/tokens.css">
<link rel="stylesheet" href="../../src/css/app.css">
<link rel="stylesheet" href="css/calendar.css">${phone ? '\n<link rel="stylesheet" href="../../src/css/phone.css" media="(max-width: 720px)">' : ''}`;

async function standaloneHead(phone = false) {
  const read = (p) => readFile(at(p), 'utf8');
  const [tokens, app, cal, ph] = await Promise.all([read('src/css/tokens.css'), read('src/css/app.css'), read('docs/design/css/calendar.css'), read('src/css/phone.css')]);
  return `<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Jost:wght@100..900&family=JetBrains+Mono:wght@100..800&display=swap">
<style>
${tokens}
${app}
${cal}
${phone ? `@media (max-width: 720px) {\n${ph}\n}` : ''}
</style>`;
}

const sprites = await sprite();
const out = (name) => at(`docs/design/${name}`);
const figure = (caption, frame) => `<figure><figcaption>${caption}</figcaption>${frame}</figure>`;

await writeFile(out('calendar-phone.html'), phonePage({ view: 'cal', sprites, head: repoHead(true) }));
await writeFile(out('calendar-phone-pool.html'), phonePage({ view: 'pool', sprites, head: repoHead(true) }));
uid = 0;
await writeFile(out('calendar.html'), mainPage({
  sprites,
  head: repoHead(),
  phones: figure('Календарь: три дня', '<iframe src="calendar-phone.html" title="Календарь на телефоне" loading="lazy"></iframe>')
    + figure('Вкладка «Не распределено»', '<iframe src="calendar-phone-pool.html" title="Не распределено на телефоне" loading="lazy"></iframe>'),
}));

const flag = process.argv.indexOf('--standalone');
if (flag !== -1 && process.argv[flag + 1]) {
  const phoneHead = await standaloneHead(true);
  const doc = (view) => esc(phonePage({ view, sprites, head: phoneHead }));
  uid = 0;
  await writeFile(path.resolve(process.argv[flag + 1]), mainPage({
    sprites,
    head: await standaloneHead(),
    phones: figure('Календарь: три дня', `<iframe srcdoc="${doc('cal')}" title="Календарь на телефоне" loading="lazy"></iframe>`)
      + figure('Вкладка «Не распределено»', `<iframe srcdoc="${doc('pool')}" title="Не распределено на телефоне" loading="lazy"></iframe>`),
  }));
}
console.log('Макет собран: docs/design/calendar.html, calendar-phone.html, calendar-phone-pool.html');
