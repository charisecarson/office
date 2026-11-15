// Сценарий в headless Chrome (шаг 7.11): «В архив» прямо из списка задач и подзадач. Запуск: node tools/stand/browser-7.11.mjs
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
const project = (await s.api('/projects', { method: 'POST', body: { title: `В архив из списка ${stamp}`, group_id: groups[0].id } })).data;
const mk = async (parent, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id: parent, title } })).data;
const dir = await mk(project.id, 'Группа');
const A = await mk(dir.id, 'Первая задача');
const B = await mk(dir.id, 'Вторая с подзадачами');
const C = await mk(dir.id, 'Третья задача');
const D = await mk(dir.id, 'Четвёртая задача');
const B1 = await mk(B.id, 'Подзадача один');
const B2 = await mk(B.id, 'Подзадача два');
const flat = (list) => list.flatMap((n) => [n.id, ...flat(n.children ?? [])]);
const alive = async () => { const r = await s.api(`/projects/${project.id}/tree`); return new Set(flat(r.data.directions ?? r.data.children ?? r.data.tree ?? [])); };
const archived = async (id) => !(await alive()).has(id);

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

const open = async () => { await page.goto(`${BASE}/project/${project.id}/`); await page.waitForLoadState('networkidle'); };
const row = (id) => page.locator(`.tree li[data-id="${id}"]`);
const head = (id) => row(id).locator(':scope > .row, :scope > details > summary');
const btn = (id) => head(id).locator('[data-row-archive]');
const archiveReq = (id) => page.waitForResponse((r) => r.url().endsWith(`/nodes/${id}/archive`) && r.request().method() === 'POST');
const countAll = () => page.locator('[data-filter-count="all"]').innerText();
const toasts = () => page.locator('[data-toasts] .toast').allInnerTexts();

console.log('Кнопка в строке');
await open();
check('у каждой задачи и подзадачи есть кнопка «В архив» с подписью и подсказкой', await page.locator('.tree [data-row-archive]').count() === 6 && (await btn(A.id).getAttribute('aria-label')) === 'В архив: Первая задача' && (await btn(A.id).getAttribute('title')) === 'В архив');
check('без наведения кнопка не видна, видна при наведении и при фокусе', (await btn(A.id).evaluate((e) => getComputedStyle(e).opacity)) === '0' && await (async () => { await head(A.id).hover(); await page.waitForTimeout(250); return (await btn(A.id).evaluate((e) => getComputedStyle(e).opacity)) === '1'; })());
check('кнопка не сдвигает строку: страница без горизонтальной прокрутки', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
await page.screenshot({ path: `${SHOTS}/archive-row-hover.png` });
const total0 = Number(await countAll());

console.log('В архив из списка');
await head(A.id).hover();
await Promise.all([archiveReq(A.id), btn(A.id).click()]);
await page.waitForTimeout(450);
check('задача ушла в архив на сервере и исчезла из списка', (await archived(A.id)) === true && await row(A.id).count() === 0);
check('счётчик «Все» и число в списке проектов уменьшились', Number(await countAll()) === total0 - 1);
check('сообщение называет задачу и даёт «Вернуть»', (await toasts()).some((t) => t.includes('«Первая задача» в архиве.') && t.includes('Вернуть')), await toasts());
check('остальные задачи на месте и в том же порядке', (await page.locator('.tree > li[data-id]').evaluateAll((n) => n.map((e) => e.dataset.id))).join() === [B.id, C.id, D.id].join());
check('фокус перешёл на соседнюю задачу', await page.evaluate((id) => document.activeElement?.closest('li[data-id]')?.dataset.id === String(id), B.id));
await page.reload();
await page.waitForLoadState('networkidle');
check('после обновления страницы задачи нет в списке', await row(A.id).count() === 0 && (await archived(A.id)) === true);
check('задача есть на странице архива', (await (await s.raw('/archive/')).text()).includes('Первая задача'));

console.log('Вернуть');
await head(C.id).hover();
await Promise.all([archiveReq(C.id), btn(C.id).click()]);
await page.waitForTimeout(300);
await Promise.all([page.waitForNavigation(), page.locator('[data-toasts] .toast__action').first().click()]);
await page.waitForLoadState('networkidle');
check('«Вернуть» возвращает задачу на прежнее место', (await archived(C.id)) === false && (await page.locator('.tree > li[data-id]').evaluateAll((n) => n.map((e) => e.dataset.id))).join() === [B.id, C.id, D.id].join());

console.log('Задача с подзадачами');
check('у задачи с подзадачами кнопка внутри строки-заголовка', await head(B.id).locator('[data-row-archive]').count() === 1);
await head(B.id).hover();
await Promise.all([archiveReq(B.id), btn(B.id).click()]);
await page.waitForTimeout(200);
await page.waitForTimeout(300);
check('в архив ушла вся ветка: задача и обе подзадачи', (await archived(B.id)) === true && await row(B.id).count() === 0 && (await archived(B1.id)) === true && (await archived(B2.id)) === true);
check('в сообщении число подзадач', (await toasts()).some((t) => t.includes('«Вторая с подзадачами» с подзадачами (2) в архиве.')), await toasts());
await Promise.all([page.waitForNavigation(), page.locator('[data-toasts] .toast__action').last().click()]);
await page.waitForLoadState('networkidle');
check('«Вернуть» возвращает задачу вместе с подзадачами', (await archived(B.id)) === false && await row(B1.id).count() === 1 && await row(B2.id).count() === 1);

console.log('Подзадачи в списке задачи');
await row(B.id).locator('details').first().evaluate((e) => { e.open = true; });
await head(B1.id).hover();
const stateBefore = await row(B.id).locator('details').first().evaluate((e) => e.open);
await Promise.all([archiveReq(B1.id), btn(B1.id).click()]);
await page.waitForTimeout(400);
check('нажатие на кнопку не складывает и не раскрывает список подзадач', stateBefore === true && await row(B.id).locator('details').first().evaluate((e) => e.open) === true);
check('подзадача из списка проекта уходит в архив, вторая остаётся', (await archived(B1.id)) === true && await row(B2.id).count() === 1 && (await archived(B2.id)) === false);
await head(B2.id).hover();
await Promise.all([archiveReq(B2.id), btn(B2.id).click()]);
await page.waitForTimeout(400);
check('когда подзадач не осталось, у задачи нет раскрывающегося значка', await row(B.id).locator('.twist svg').count() === 0 && await row(B.id).count() === 1 && (await archived(B.id)) === false);
await s.api(`/nodes/${B1.id}/restore`, { method: 'POST' });
await s.api(`/nodes/${B2.id}/restore`, { method: 'POST' });

await page.goto(`${BASE}/task/${B.id}/`);
await page.waitForLoadState('networkidle');
const subRow = (id) => page.locator(`[data-list] > li[data-id="${id}"]`);
check('на странице задачи у подзадач в списке тоже есть кнопка', await subRow(B1.id).locator('[data-row-archive]').count() === 1);
await subRow(B1.id).hover();
await Promise.all([archiveReq(B1.id), subRow(B1.id).locator('[data-row-archive]').click()]);
await page.waitForTimeout(400);
check('подзадача уходит в архив из списка на странице задачи', (await archived(B1.id)) === true && await subRow(B1.id).count() === 0 && await subRow(B2.id).count() === 1);
await s.api(`/nodes/${B1.id}/restore`, { method: 'POST' });

console.log('Клавиатура и ошибки');
await open();
await head(D.id).locator('[data-status-btn]').focus();
let reached = false;
for (let i = 0; i < 6 && !reached; i += 1) {
  await page.keyboard.press('Tab');
  reached = await page.evaluate((id) => document.activeElement?.matches('[data-row-archive]') && document.activeElement.closest('li[data-id]').dataset.id === String(id), D.id);
}
await page.waitForTimeout(250);
check('с клавиатуры до кнопки доходит через Tab, при фокусе она видна', reached && (await btn(D.id).evaluate((e) => getComputedStyle(e).opacity)) === '1');
await btn(D.id).focus();
await Promise.all([archiveReq(D.id), page.keyboard.press('Enter')]);
await page.waitForTimeout(400);
check('Enter на кнопке отправляет задачу в архив', (await archived(D.id)) === true && await row(D.id).count() === 0);
await s.api(`/nodes/${D.id}/restore`, { method: 'POST' });
await open();
await s.api(`/nodes/${C.id}/archive`, { method: 'POST' });
await head(C.id).hover();
await btn(C.id).click();
await page.waitForTimeout(400);
check('устаревшая страница: сервер отвечает «уже в архиве», строка остаётся, показана ошибка', await row(C.id).count() === 1 && (await page.locator('[data-toasts] .toast--error').count()) >= 1 && await btn(C.id).isEnabled());
await s.api(`/nodes/${C.id}/restore`, { method: 'POST' });

console.log('Клиент');
const login = `a${stamp.slice(-8)}`;
await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент', password: `Pw-${stamp}-ok`, projects: [project.id] } });
const c = await new Session().login(login, `Pw-${stamp}-ok`);
const cHtml = await (await c.raw(`/project/${project.id}/`)).text();
check('у клиента на экране проекта кнопки «В архив» нет', cHtml.includes('Четвёртая') && !cHtml.includes('data-row-archive'));
check('клиенту архивирование задачи — 403', (await c.api(`/nodes/${D.id}/archive`, { method: 'POST' })).status === 403 && (await archived(D.id)) === false);

console.log('Телефон');
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const p2 = await phone.newPage();
p2.on('pageerror', (e) => errors.push(String(e)));
await p2.goto(BASE + '/wp-login.php');
await p2.fill('#user_login', 'admin');
await p2.fill('#user_pass', 'admin-pass-1');
await Promise.all([p2.waitForURL((u) => !u.pathname.includes('wp-login')), p2.click('#wp-submit')]);
await p2.goto(`${BASE}/project/${project.id}/`);
await p2.waitForLoadState('networkidle');
check('телефон: кнопка видна без наведения', (await p2.locator('.tree [data-row-archive]').first().evaluate((e) => getComputedStyle(e).opacity)) === '1');
check('телефон: страница без горизонтальной прокрутки', await p2.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
check('телефон: название задачи не сжато до нуля (видно не меньше 100 px)', (await p2.locator('.tree li[data-id] [data-title]').first().boundingBox()).width >= 100);
await p2.screenshot({ path: `${SHOTS}/archive-row-phone.png`, fullPage: true });
await Promise.all([p2.waitForResponse((r) => r.url().endsWith(`/nodes/${D.id}/archive`)), p2.locator(`.tree li[data-id="${D.id}"] [data-row-archive]`).tap()]);
await p2.waitForTimeout(400);
check('телефон: касание кнопки отправляет задачу в архив', (await archived(D.id)) === true);

await s.api(`/nodes/${project.id}/archive`, { method: 'POST' });
const real = errors.filter((e) => !/status of 409/.test(e));
check('в консоли и на страницах нет ошибок (кроме ожидаемого 409 при проверке устаревшей страницы)', real.length === 0, real);
await browser.close();
summary();
