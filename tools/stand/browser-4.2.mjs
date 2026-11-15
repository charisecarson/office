// Сценарий в headless Chrome: канбан проекта шага 4.2. Запуск: node tools/stand/browser-4.2.mjs
// Снимки экранов кладёт в SHOTS (по умолчанию /tmp/shots).
import { mkdirSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

const { chromium } = loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });

const s = await new Session().login();
const stamp = Date.now();
const groups = (await s.api('/groups')).data;
const mk = async (parent_id, title, extra) => {
  const node = (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
  if (extra) await s.api(`/nodes/${node.id}`, { method: 'PATCH', body: extra });
  return node;
};

const project = (await s.api('/projects', { method: 'POST', body: { title: `Канбан браузер ${stamp}`, group_id: groups[0].id } })).data;
const dirOne = project.directions[0].id;
await s.api(`/nodes/${dirOne}`, { method: 'PATCH', body: { title: 'Вёрстка' } });
const dirTwo = (await mk(project.id, 'Контент')).id;
const main = await mk(dirOne, 'Макет главной', { flag: 'important' });
const doctors = await mk(dirOne, 'Страница врачей');
const photos = await mk(dirTwo, 'Фото врачей', { flag: 'urgent' });
const policy = await mk(dirTwo, 'Политика конфиденциальности');
const contacts = await mk(dirOne, 'Страница контактов', { status: 'in_progress' });
const footer = await mk(dirOne, 'Шапка и подвал', { status: 'done' });
const reviews = await mk(dirTwo, 'Отзывы пациентов', { status: 'done' });
await mk(main.id, 'Адаптив');
await mk(main.id, 'Тексты', { status: 'done' });
const list = (await s.api('/checklists', { method: 'POST', body: { node_id: main.id, title: 'Блоки' } })).data;
for (const t of ['Шапка', 'Форма', 'Подвал']) await s.api('/checklist-items', { method: 'POST', body: { checklist_id: list.id, text: t } });
const first = (await s.api(`/nodes/${main.id}/checklists`)).data[0].items[0];
await s.api(`/checklist-items/${first.id}`, { method: 'PATCH', body: { done: true } });
await s.api('/notes', { method: 'POST', body: { node_id: project.id, title: 'Стенд', content_html: '<p>dent.example.com/stage</p>', content_md: 'dent.example.com/stage' } });
const empty = (await s.api('/projects', { method: 'POST', body: { title: `Пустая доска ${stamp}`, group_id: groups[0].id } })).data;
const gone = (await s.api('/projects', { method: 'POST', body: { title: `Архивная доска ${stamp}`, group_id: groups[0].id } })).data;
await s.api(`/nodes/${gone.id}/archive`, { method: 'POST' });

const board = async () => (await s.api(`/projects/${project.id}/board`)).data;
const order = async (status) => (await board()).columns.find((c) => c.status === status).cards.map((c) => c.title);
const statusOf = async (id) => (await s.api(`/projects/${project.id}/tree`)).data.directions.flatMap((d) => d.children).find((t) => t.id === id)?.status;

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, permissions: ['clipboard-read', 'clipboard-write'] });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
// 409 и 404 в консоли ждём сами: ответ подменён в проверке ошибки, архивный проект отдаёт 404.
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource.*\b(409|404)\b/.test(m.text())) errors.push(m.text()); });
await context.addInitScript(() => { window.__rejections = []; window.addEventListener('unhandledrejection', (e) => window.__rejections.push(String(e.reason))); });

await page.goto(BASE + '/wp-login.php');
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await page.click('#wp-submit');
await page.waitForLoadState('networkidle');

const url = `${BASE}/project/${project.id}/board/`;
const col = (status) => page.locator(`[data-column="${status}"]`);
const card = (title) => page.locator('.board .card', { hasText: title });
const colTitles = (status) => col(status).locator(':scope > li:not([hidden]) .card__title').allInnerTexts();
const count = async (status) => Number(await col(status).locator('xpath=ancestor::section').locator('[data-col-count]').innerText());
const toastText = () => page.locator('[data-toasts] .toast').allInnerTexts();

// Перетаскивание мышью: берём карточку за середину, ведём к цели и отпускаем.
async function drag(source, target, { at = 'top' } = {}) {
  const a = await source.boundingBox();
  const b = await target.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 6, a.y + a.height / 2 + 10, { steps: 4 });
  const tx = b.x + b.width / 2;
  const ty = at === 'top' ? b.y + 6 : at === 'bottom' ? b.y + b.height - 6 : b.y + b.height / 2;
  await page.mouse.move(tx, ty - 8, { steps: 10 });
  await page.mouse.move(tx, ty, { steps: 6 });
  await page.waitForTimeout(250);
  await page.mouse.up();
  await page.waitForTimeout(500);
}

console.log('\nЭкран и состав');
await page.goto(url);
await page.waitForSelector('.board');
check('заголовок окна с «Канбан»', /^Канбан: /.test(await page.title()), await page.title());
check('четыре колонки с подписями по порядку', (await page.locator('.board__col .section-title').allInnerTexts()).map((t) => t.replace(/\s*\d+$/, '')).join('|') === 'Без статуса|В работе|Пауза|Готово');
check('«Без статуса»: порядок создания', (await colTitles('none')).join('|') === 'Макет главной|Страница врачей|Фото врачей|Политика конфиденциальности', await colTitles('none'));
check('счётчики колонок 4, 1, 0, 2', [await count('none'), await count('in_progress'), await count('paused'), await count('done')].join() === '4,1,0,2');
check('вкладка «Канбан» текущая', (await page.locator('.tabs__item[aria-current="page"]').innerText()) === 'Канбан');
check('подзадачи карточками не выводятся', (await page.locator('.board .card').count()) === 7 && (await page.locator('.board').innerText()).indexOf('Адаптив') === -1);
const mainCard = card('Макет главной');
check('карточка: направление, метка, прогресс чек-листа, подзадачи', (await mainCard.locator('.card__dir').innerText()) === 'Вёрстка'
  && (await mainCard.locator('[data-flag="important"]').count()) === 1
  && (await mainCard.locator('[data-card-check]').innerText()).trim() === '1/3'
  && (await mainCard.locator('.row__sub--tree').innerText()).trim() === '1/2');
check('карточка без чек-листа и подзадач без полосы', (await card('Страница врачей').locator('.card__meta').count()) === 0);
check('карточка «Готово» помечена', (await card('Шапка и подвал').getAttribute('data-done')) !== null);
check('пустая колонка показывает «Нет задач»', await page.evaluate(() => getComputedStyle(document.querySelector('[data-column="paused"]'), '::before').content.includes('Нет задач')));
check('правая колонка открыта по умолчанию, кнопка нажата', await page.evaluate(() => getComputedStyle(document.querySelector('.side')).visibility === 'visible' && document.querySelector('.shell').dataset.side === 'open' && document.querySelector('[data-side-toggle]').getAttribute('aria-pressed') === 'true'));
const narrow = await page.locator('.board').boundingBox();
await page.screenshot({ path: `${SHOTS}/board-1920.png` });

console.log('\nПравая колонка');
await page.click('[data-side-toggle]');
await page.waitForTimeout(500);
check('колонка закрылась, кнопка отжата', (await page.locator('[data-side-toggle]').getAttribute('aria-pressed')) === 'false' && !(await page.locator('.side').isVisible()));
const wideBefore = await page.locator('.board').boundingBox();
check('доска стала шире на ширину колонки', narrow.width < wideBefore.width - 200 && narrow.width > 900, [wideBefore.width, narrow.width]);
await page.click('[data-side-toggle]');
await page.waitForTimeout(500);
check('колонка открылась снова, кнопка нажата', (await page.locator('[data-side-toggle]').getAttribute('aria-pressed')) === 'true' && (await page.locator('.side').isVisible()));
check('в колонке заметка проекта и чек-лист задачи', (await page.locator('.side [data-snotes] .snote').count()) === 1 && (await page.locator('.side [data-column-checklists] li[data-task]').count()) === 1);
await page.screenshot({ path: `${SHOTS}/board-side-1920.png` });
await page.locator('.side [data-task] summary').click();
await page.locator('.side li[data-item] .check').nth(1).check();
await page.waitForTimeout(400);
check('отметка в колонке обновила прогресс на карточке', (await mainCard.locator('[data-card-check]').innerText()).trim() === '2/3');
check('и сохранилась на сервере', (await s.api(`/projects/${project.id}/board`)).data.columns[0].cards.find((c) => c.id === main.id).checklist.done === 2);
await page.click('[data-side-toggle]');
await page.waitForTimeout(500);
check('колонка закрылась', !(await page.locator('.side').isVisible()));

console.log('\nФильтр по направлению');
await page.locator('.picks label', { hasText: 'Контент' }).click();
check('видны только карточки направления «Контент»', (await colTitles('none')).join('|') === 'Фото врачей|Политика конфиденциальности' && (await colTitles('done')).join('|') === 'Отзывы пациентов');
check('счётчики колонок — по видимым', [await count('none'), await count('in_progress'), await count('done')].join() === '2,0,1');
check('в опустевшей колонке подсказка «Нет задач»', await page.evaluate(() => getComputedStyle(document.querySelector('[data-column="in_progress"]'), '::before').content.includes('Нет задач')));
await page.locator('.picks label', { hasText: 'Все' }).click();
check('«Все» возвращает карточки', [await count('none'), await count('in_progress'), await count('done')].join() === '4,1,2');

console.log('\nПеретаскивание');
await drag(card('Страница врачей'), card('Страница контактов'), { at: 'top' });
check('карточка перешла в «В работе» перед контактами', (await colTitles('in_progress')).join('|') === 'Страница врачей|Страница контактов', await colTitles('in_progress'));
check('статус на карточке обновился', (await card('Страница врачей').getAttribute('data-status')) === 'in_progress');
check('счётчики пересчитаны', [await count('none'), await count('in_progress')].join() === '3,2');
check('сервер: порядок и статус', (await order('in_progress')).join('|') === 'Страница врачей|Страница контактов' && (await statusOf(doctors.id)) === 'in_progress', await order('in_progress'));

await drag(card('Макет главной'), col('paused'), { at: 'middle' });
check('в пустую колонку «Пауза»: карточка встала', (await colTitles('paused')).join('|') === 'Макет главной', await colTitles('paused'));
check('сервер: «Пауза» — Макет главной', (await order('paused')).join('|') === 'Макет главной' && (await statusOf(main.id)) === 'paused');

await drag(card('Политика конфиденциальности'), card('Фото врачей'), { at: 'top' });
check('порядок внутри колонки: Политика выше Фото', (await colTitles('none')).join('|') === 'Политика конфиденциальности|Фото врачей', await colTitles('none'));
check('сервер: порядок «Без статуса»', (await order('none')).join('|') === 'Политика конфиденциальности|Фото врачей', await order('none'));
await page.screenshot({ path: `${SHOTS}/board-drag-1920.png` });

console.log('\nМеню карточки');
await card('Фото врачей').hover();
const menuBtn = card('Фото врачей').locator('[data-card-menu]');
check('кнопка меню появляется при наведении', (await menuBtn.evaluate((b) => getComputedStyle(b).opacity)) === '1');
await menuBtn.click();
await page.waitForSelector('[data-status-menu]:not([hidden])');
const items = await page.locator('[data-status-menu] [data-set-status]').allInnerTexts();
check('в меню четыре статуса, без меток', items.map((t) => t.trim()).join('|') === 'Без статуса|В работе|Пауза|Готово' && (await page.locator('[data-status-menu] [data-set-flag]:visible').count()) === 0, items);
check('текущий статус отмечен', (await page.locator('[data-status-menu] [aria-checked="true"]').getAttribute('data-set-status')) === 'none');
await page.screenshot({ path: `${SHOTS}/board-menu-1920.png`, clip: { x: 60, y: 300, width: 900, height: 500 } });
await page.click('[data-status-menu] [data-set-status="paused"]');
await page.waitForTimeout(400);
check('из меню: карточка ушла в конец «Пауза»', (await colTitles('paused')).join('|') === 'Макет главной|Фото врачей', await colTitles('paused'));
check('фокус остался на кнопке меню карточки', await page.evaluate(() => document.activeElement?.matches('[data-card-menu]') && document.activeElement.closest('.card').querySelector('.card__title').textContent === 'Фото врачей'));
check('сервер: «Пауза» и статус', (await order('paused')).join('|') === 'Макет главной|Фото врачей' && (await statusOf(photos.id)) === 'paused');
await card('Фото врачей').locator('[data-card-menu]').focus();
await page.keyboard.press('Enter');
await page.waitForSelector('[data-status-menu]:not([hidden])');
await page.keyboard.press('Escape');
check('Escape закрывает меню и возвращает фокус', await page.evaluate(() => document.querySelector('[data-status-menu]').hidden && document.activeElement?.matches('[data-card-menu]')));

console.log('\nКлавиатура');
await card('Фото врачей').locator('.card__title').focus();
await page.keyboard.press('Alt+ArrowUp');
await page.waitForTimeout(400);
check('Alt + ↑ поднял карточку', (await colTitles('paused')).join('|') === 'Фото врачей|Макет главной', await colTitles('paused'));
check('фокус остался на карточке', await page.evaluate(() => document.activeElement?.classList.contains('card__title')));
check('сервер знает новый порядок', (await order('paused')).join('|') === 'Фото врачей|Макет главной', await order('paused'));
await page.keyboard.press('Alt+ArrowDown');
await page.waitForTimeout(400);
check('Alt + ↓ вернул', (await colTitles('paused')).join('|') === 'Макет главной|Фото врачей' && (await order('paused')).join('|') === 'Макет главной|Фото врачей');

console.log('\nОшибка сервера возвращает карточку');
await page.route('**/board/move**', (route) => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'office_stale', message: 'Порядок устарел. Обнови страницу.', data: { status: 409 } }) }));
const beforeNone = await colTitles('none');
await drag(card('Политика конфиденциальности'), col('done'), { at: 'middle' });
await page.waitForTimeout(500);
check('карточка вернулась на прежнее место', (await colTitles('none')).join('|') === beforeNone.join('|') && !(await colTitles('done')).includes('Политика конфиденциальности'), [await colTitles('none'), await colTitles('done')]);
check('статус на карточке прежний, счётчики прежние', (await card('Политика конфиденциальности').getAttribute('data-status')) === 'none' && (await count('none')) === beforeNone.length);
check('плашка с ошибкой', (await toastText()).some((t) => /Порядок устарел/.test(t)), await toastText());
await page.unroute('**/board/move**');
check('на сервере ничего не изменилось', (await order('none')).join('|') === beforeNone.join('|'));

console.log('\nСогласованность с экраном проекта и задачи');
await page.goto(`${BASE}/project/${project.id}/`);
await page.waitForSelector('[data-dirs]');
check('экран проекта: «Страница врачей» в работе', (await page.locator(`li[data-id="${doctors.id}"]`).getAttribute('data-status')) === 'in_progress');
check('экран проекта: «Макет главной» на паузе', (await page.locator(`li[data-id="${main.id}"]`).getAttribute('data-status')) === 'paused');
check('вкладка «Задачи» текущая, колонка видна всегда', (await page.locator('.tabs__item[aria-current="page"]').innerText()) === 'Задачи' && (await page.locator('.side').isVisible()));
await page.locator(`li[data-id="${footer.id}"] [data-status-btn]`).click();
await page.click('[data-status-menu] [data-set-status="in_progress"]');
await page.waitForTimeout(400);
await page.locator('.tabs__item', { hasText: 'Канбан' }).click();
await page.waitForSelector('.board');
check('статус из дерева виден на доске: «Шапка и подвал» в работе, в конце колонки', (await colTitles('in_progress')).join('|') === 'Страница врачей|Страница контактов|Шапка и подвал', await colTitles('in_progress'));
check('и не «сделана»', (await card('Шапка и подвал').getAttribute('data-done')) === null);
await card('Страница контактов').locator('.card__title').click();
await page.waitForURL(`**/task/${contacts.id}/`);
check('название карточки ведёт в задачу', page.url().endsWith(`/task/${contacts.id}/`));
await page.goBack();
await page.waitForSelector('.board');

console.log('\nШапка проекта на канбане');
const title = page.locator('[data-edit-title]');
await title.click();
await page.keyboard.press('Control+A');
await page.keyboard.type('Канбан переименован');
await page.keyboard.press('Enter');
await page.waitForTimeout(500);
check('название правится на месте', (await s.api(`/projects/${project.id}/board`)).status === 200 && (await title.innerText()) === 'Канбан переименован' && (await s.api('/projects')).data.some((p) => p.title === 'Канбан переименован'));
check('в заголовке окна остался «Канбан: »', /^Канбан: Канбан переименован/.test(await page.title()), await page.title());
await s.api(`/nodes/${project.id}`, { method: 'PATCH', body: { title: `Канбан браузер ${stamp}` } });
await page.click('.page-head [data-export-menu] summary');
await page.click('.page-head [data-export-menu] [data-export-mode="structure"]');
await page.waitForSelector('[data-toasts] .toast');
check('копирование Markdown работает с доски', /^<!-- office-export v1 -->/.test(await page.evaluate(() => navigator.clipboard.readText())));
await page.click('.page-head details.menu:not([data-export-menu], [data-crumb-menu]) summary');
await page.click('.page-head [data-import]');
await page.waitForSelector('dialog.dialog--import[open]');
await page.waitForSelector('dialog.dialog--import select:not([disabled])');
check('окно импорта открывается, «Куда» — проект', (await page.locator('dialog.dialog--import select').inputValue()) === String(project.id));
await page.keyboard.press('Escape');

console.log('\nЭкраны без доски');
await page.goto(`${BASE}/project/${empty.id}/board/`);
await page.waitForSelector('.board');
check('пустой проект: подсказка и четыре пустые колонки', (await page.locator('[data-board-empty]').count()) === 1 && (await page.locator('.board__col').count()) === 4 && (await page.locator('.board .card').count()) === 0);
await page.goto(`${BASE}/project/${gone.id}/board/`);
check('архивный проект: экран «в архиве» с кодом 404', (await page.locator('.board').count()) === 0 && (await page.content()).includes('архив'));
const guest = await browser.newContext();
const gp = await guest.newPage();
await gp.goto(url);
check('гость уходит на вход', /wp-login\.php/.test(gp.url()), gp.url());
await guest.close();

console.log('\nШирина экрана');
const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const boardFits = () => page.evaluate(() => { const b = document.querySelector('.board'); return b.scrollWidth <= b.clientWidth + 1; });
const widths = async (w) => (await page.locator('.board__col').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width))));
for (const w of [1366, 1100]) {
  await page.setViewportSize({ width: w, height: 900 });
  await page.goto(url);
  await page.waitForSelector('.board');
  check(`${w} px: четыре колонки без прокрутки, страница не шире экрана`, (await boardFits()) && (await noOverflow()), await widths(w));
  await page.screenshot({ path: `${SHOTS}/board-${w}.png` });
  await page.click('[data-side-toggle]');
  await page.waitForTimeout(500);
  check(`${w} px, колонка открыта: страница не шире экрана`, await noOverflow());
  await page.screenshot({ path: `${SHOTS}/board-side-${w}.png`, fullPage: true });
}
await page.setViewportSize({ width: 800, height: 900 });
await page.goto(url);
await page.waitForSelector('.board');
check('800 px: колонки листаются по горизонтали, страница не шире экрана', !(await boardFits()) && (await noOverflow()), await widths(800));
check('800 px: прокручиваемая доска доходит до края экрана', await page.evaluate(() => document.querySelector('.board').getBoundingClientRect().right >= window.innerWidth - 1));
await page.screenshot({ path: `${SHOTS}/board-800.png` });

console.log('\nТелефон 390 px');
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const pp = await phone.newPage();
const phoneErrors = [];
pp.on('pageerror', (e) => phoneErrors.push(String(e)));
await pp.goto(BASE + '/wp-login.php');
await pp.fill('#user_login', 'admin');
await pp.fill('#user_pass', 'admin-pass-1');
await pp.click('#wp-submit');
await pp.waitForLoadState('networkidle');
await pp.goto(url);
await pp.waitForSelector('.board');
check('телефон: страница не шире экрана', await pp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
const geo = await pp.evaluate(() => {
  const b = document.querySelector('.board');
  const cols = [...b.querySelectorAll('.board__col')].map((c) => c.getBoundingClientRect());
  return { scroll: b.scrollWidth > b.clientWidth, first: cols[0].width, second: cols[1].left, snap: getComputedStyle(b).scrollSnapType };
});
check('телефон: колонки листаются вбок, вторая выглядывает', geo.scroll && geo.first > 280 && geo.first < 360 && geo.second < 390, geo);
check('телефон: кнопка меню карточки видна без наведения', await pp.evaluate(() => getComputedStyle(document.querySelector('.card__menu')).opacity === '1'));
const menuBox = await pp.locator('.card__menu').first().boundingBox();
check('телефон: кнопка меню не меньше 32 px', menuBox.width >= 32 && menuBox.height >= 32, menuBox);
await pp.screenshot({ path: `${SHOTS}/board-phone-390.png` });
const pcard = pp.locator('.board .card', { hasText: 'Политика конфиденциальности' });
await pcard.locator('[data-card-menu]').tap();
await pp.waitForSelector('[data-status-menu]:not([hidden])');
await pp.screenshot({ path: `${SHOTS}/board-phone-menu-390.png` });
await pp.locator('[data-status-menu] [data-set-status="done"]').tap();
await pp.waitForTimeout(500);
check('телефон: статус из меню карточки', (await statusOf(policy.id)) === 'done' && (await order('done')).includes('Политика конфиденциальности'), await order('done'));
await pp.evaluate(() => document.querySelector('[data-side-toggle]').click());
await pp.waitForTimeout(400);
check('телефон: колонка открывается под доской', await pp.evaluate(() => {
  const side = document.querySelector('.side').getBoundingClientRect();
  const board = document.querySelector('.board').getBoundingClientRect();
  return side.top >= board.bottom - 1 && document.documentElement.scrollWidth <= window.innerWidth;
}));
await pp.screenshot({ path: `${SHOTS}/board-phone-side-390.png`, fullPage: true });
check('телефон: ошибок скриптов нет', phoneErrors.length === 0, phoneErrors);
await phone.close();

console.log('\nКонсоль');
const rejected = await page.evaluate(() => window.__rejections);
check('в консоли нет ошибок', errors.length === 0, errors);
check('нет необработанных отказов', rejected.length === 0, rejected);

await browser.close();
summary();
