// Сценарий в headless Chrome (шаг 7.15): меню задач направления в крошках страницы задачи, порядок кнопок «Даты» и «Фокус», телефон.
// Запуск: node tools/stand/browser-7.15.mjs
import '../../tests/dom.mjs';
import { mkdirSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

const { chromium } = loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });

const s = await new Session().login();
const stamp = String(Date.now());
const groups = (await s.api('/groups')).data;
const mk = async (parent, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id: parent, title } })).data;
const project = (await s.api('/projects', { method: 'POST', body: { title: `Крошки ${stamp}`, group_id: groups[0].id } })).data;
const dir = project.directions[0].id;
const other = await mk(project.id, `Второе направление ${stamp}`);
const T = {};
for (const t of ['А', 'Б', 'В', 'Г']) T[t] = await mk(dir, t === 'Б' ? 'Б'.repeat(90) : t);
const sub = await mk(T['А'].id, 'вложенная');
const foreign = await mk(other.id, 'Чужая');
await s.api(`/nodes/${T['Г'].id}`, { method: 'PATCH', body: { status: 'done' } });
await s.api(`/nodes/${T['В'].id}`, { method: 'PATCH', body: { pinned: true } });
const gone = await mk(dir, 'Архивная');
await s.api(`/nodes/${gone.id}/archive`, { method: 'POST' });

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(BASE + '/wp-login.php');
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await Promise.all([page.waitForURL((u) => !u.pathname.includes('wp-login')), page.click('#wp-submit')]);
await page.waitForLoadState('networkidle');

const crumb = '[data-crumb-menu]';
const open = async () => { await page.click(`${crumb} > summary`); await page.waitForSelector(`${crumb}[open] .crumbs__list`); };
const items = () => page.locator(`${crumb} .crumbs__list a`);

console.log('Страница задачи');
await page.goto(`${BASE}/task/${T['Б'].id}/`);
check('меню в крошках одно, у направления, не у проекта', (await page.locator(crumb).count()) === 1 && (await page.locator('.crumbs li').nth(1).locator(crumb).count()) === 1);
check('у кнопки подпись с названием направления', ((await page.locator(`${crumb} > summary`).getAttribute('aria-label')) ?? '').startsWith('Задачи направления'));
check('список закрыт, пока не нажали', !(await page.locator(`${crumb} .crumbs__list`).isVisible()));
await open();
const names = (await items().allInnerTexts()).map((t) => t.trim());
check('в списке все активные задачи направления, закреплённая первой, готовая последней', names.length === 4 && names[0] === 'В' && names[3] === 'Г' && names.includes('А'));
check('архивной и чужого направления нет', !names.includes('Архивная') && !names.includes('Чужая'));
check('текущая задача отмечена', (await page.locator(`${crumb} a[aria-current="true"]`).count()) === 1 && (await page.locator(`${crumb} a[aria-current="true"]`).innerText()).trim().startsWith('Б'));
check('у каждой задачи точка статуса', (await page.locator(`${crumb} a .st-dot`).count()) === 4 && (await page.locator(`${crumb} a`).last().locator('.st-dot').getAttribute('data-status')) === 'done');
const box = await page.locator(`${crumb} .crumbs__list`).boundingBox();
check('длинное название не растягивает список за экран', box.x >= 0 && box.x + box.width <= 1440 && box.width <= 361);
await page.waitForTimeout(400);
await page.screenshot({ path: `${SHOTS}/7.15-menu.png` });
await page.keyboard.press('Escape');
check('Escape закрывает', !(await page.locator(`${crumb}[open]`).count()));
await open();
await page.mouse.click(700, 600);
check('клик вне окошка закрывает', !(await page.locator(`${crumb}[open]`).count()));
await open();
await Promise.all([page.waitForURL(`**/task/${T['А'].id}/`), items().filter({ hasText: /^А$/ }).click()]);
check('клик по задаче открывает её страницу', (await page.locator('[data-edit-title]').innerText()).trim() === 'А');

console.log('Подзадача');
await page.goto(`${BASE}/task/${sub.id}/`);
await open();
check('у подзадачи отмечена родительская задача', (await page.locator(`${crumb} a[aria-current="true"]`).innerText()).trim().startsWith('А'));
await page.keyboard.press('Escape');

console.log('Кнопки в строке заголовка');
await page.goto(`${BASE}/task/${T['А'].id}/`);
// С шага 9.2 между «Фокус» и датами стоят пилюли «Срок» и «Оценка».
const order = await page.locator('.page-head__pills > *').evaluateAll((els) => els.map((e) => (e.matches('[data-when-menu]') ? 'when' : e.matches('[data-due-menu]') ? 'due' : e.matches('[data-estimate-menu]') ? 'estimate' : e.querySelector('[aria-label^="Фокус"]') ? 'focus' : e.dataset.chipMenu ?? e.tagName)));
check('порядок: статус, метка, фокус, срок, оценка, даты', order.join() === 'status,flag,focus,due,estimate,when', order);
await page.click('.page-head__pills [data-when-menu] > summary');
check('окошко дат открывается и показывает «Создана»', (await page.locator('.when__pop').innerText()).includes('Создана'));
await page.keyboard.press('Escape');
await page.click('.page-head__pills details:has([aria-label^="Фокус"]) > summary');
check('меню «Фокус» открывается', await page.locator('[data-focus-start="25"]').isVisible());
await page.keyboard.press('Escape');

console.log('Телефон');
const phone = await browser.newContext({ viewport: { width: 375, height: 800 }, hasTouch: true, isMobile: true });
const pp = await phone.newPage();
pp.on('pageerror', (e) => errors.push(String(e)));
await pp.goto(BASE + '/wp-login.php');
await pp.fill('#user_login', 'admin');
await pp.fill('#user_pass', 'admin-pass-1');
await Promise.all([pp.waitForURL((u) => !u.pathname.includes('wp-login')), pp.click('#wp-submit')]);
await pp.goto(`${BASE}/task/${T['Б'].id}/`);
await pp.tap(`${crumb} > summary`);
await pp.waitForSelector(`${crumb}[open] .crumbs__list`);
const pb = await pp.locator(`${crumb} .crumbs__list`).boundingBox();
check('на телефоне окошко целиком на экране', pb.x >= 0 && pb.x + pb.width <= 375 && pb.height > 40);
await pp.waitForTimeout(400);
await pp.screenshot({ path: `${SHOTS}/7.15-phone.png` });
check('горизонтальной прокрутки страницы нет', await pp.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

check('ошибок в консоли нет', errors.length === 0);
if (errors.length) console.log(errors);
await browser.close();
summary();
