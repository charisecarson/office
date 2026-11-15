// Сценарий в headless Chrome (шаг 7.16): свободный фокус-таймер с целью, без привязки к задаче. Запуск: node tools/stand/browser-7.16.mjs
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
const project = (await s.api('/projects', { method: 'POST', body: { title: `Таймер ${stamp}`, group_id: groups[0].id } })).data;
const task = (await s.api('/nodes', { method: 'POST', body: { parent_id: project.directions[0].id, title: 'Задача для таймера' } })).data;
const login = `c${stamp.slice(-8)}`;
await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент', password: `Pw-${stamp}-ok`, projects: [project.id] } });

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const signIn = async (context, user, pass) => {
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(BASE + '/wp-login.php');
  await page.fill('#user_login', user);
  await page.fill('#user_pass', pass);
  await Promise.all([page.waitForURL((u) => !u.pathname.includes('wp-login')), page.click('#wp-submit')]);
  await page.waitForLoadState('networkidle');
  return page;
};
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await signIn(context, 'admin', 'admin-pass-1');
const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('office-focus') ?? 'null'));

console.log('Запуск без задачи');
await page.goto(`${BASE}/`);
check('в колонке значков есть кнопка «Фокус-таймер»', (await page.locator('.rail [data-focus-free]').count()) === 1);
check('окошка сессии пока нет', (await page.locator('.focus:visible').count()) === 0);
await page.click('.rail [data-focus-free]');
await page.waitForSelector('dialog[open]');
check('окно: поле цели и длина по умолчанию 25', (await page.locator('dialog[open] input[type=text]').count()) === 1 && (await page.locator('dialog[open] select').inputValue()) === '25');
await page.keyboard.press('Escape');
check('Escape закрывает окно, сессия не началась', (await page.locator('dialog[open]').count()) === 0 && (await stored()) === null);
await page.click('.rail [data-focus-free]');
await page.fill('dialog[open] input[type=text]', 'Составить план <b>недели</b>');
await page.selectOption('dialog[open] select', '10');
await page.click('dialog[open] button[type=submit]');
await page.waitForSelector('.focus:not([hidden])');
const st = await stored();
check('сохранено: без задачи и адреса, цель, 10 минут', st && st.task === null && st.url === null && st.title === 'Составить план <b>недели</b>' && st.end - st.start === 600000);
check('в окошке цель текстом (не разметкой), без ссылки', (await page.locator('.focus__task').innerText()) === 'Составить план <b>недели</b>' && (await page.locator('.focus__task').getAttribute('href')) === null);
check('кнопок «Внимание ушло» и «Мысль мешает» нет', (await page.locator('.focus__run').isHidden()));
check('время около 10:00 и стоит растение', /^(10:00|09:5\d)$/.test((await page.locator('.focus__time').innerText()).trim()) && (await page.locator('.focus__plant').count()) === 1);

console.log('Между страницами');
await page.goto(`${BASE}/task/${task.id}/`);
await page.waitForSelector('.focus:not([hidden])');
check('сессия живёт на другой странице', (await page.locator('.focus__task').innerText()).includes('Составить план'));
await page.click('.page-head__title-row details:has([aria-label^="Фокус"]) > summary');
await page.click('[data-focus-start="5"]');
check('вторую сессию запустить нельзя, первая не затёрта', (await stored()).task === null && (await page.locator('.toast, [data-toast]').count()) >= 1);
await page.click('.rail [data-focus-free]');
await page.waitForTimeout(300);
check('кнопка таймера при идущей сессии окна не открывает', (await page.locator('dialog[open]').count()) === 0);
await page.screenshot({ path: `${SHOTS}/7.16-running.png` });

console.log('Остановка и сессия над задачей');
await page.click('.focus__stop');
check('остановка убирает окошко и запись', (await page.locator('.focus').isHidden()) && (await stored()) === null);
await page.click('.page-head__title-row details:has([aria-label^="Фокус"]) > summary');
await page.click('[data-focus-start="5"]');
await page.waitForSelector('.focus:not([hidden])');
check('сессия над задачей работает как прежде: ссылка и кнопки', (await page.locator('.focus__task').getAttribute('href')) === `/task/${task.id}/` && (await page.locator('.focus__run').isVisible()));
await page.click('.focus__stop');

console.log('Подмена записи');
const bad = [{ task: null, title: 'x', url: 'https://evil.example/', start: 1, end: 2, miss: 0 }, { task: null, title: 5, url: null, start: 1, end: 2, miss: 0 }];
for (const v of bad) {
  await page.evaluate((x) => localStorage.setItem('office-focus', JSON.stringify(x)), v);
  await page.reload();
  check('битая запись не показывает окошко', (await page.locator('.focus:visible').count()) === 0);
}
await page.evaluate(() => localStorage.removeItem('office-focus'));

console.log('Окончание');
await page.evaluate(() => localStorage.setItem('office-focus', JSON.stringify({ task: null, title: 'Анализ', url: null, start: Date.now() - 600000, end: Date.now() - 1000, miss: 0 })));
await page.reload();
await page.waitForSelector('.focus:not([hidden])');
check('по окончании: «Время вышло», продолжить и закончить, мысли нет', (await page.locator('.focus__done').isVisible()) && (await page.locator('.focus__run').isHidden()) && (await page.locator('.focus__thought').isHidden()));
await page.click('.focus__done button:has-text("Продолжить")');
check('продолжение запускает новый отрезок без привязки', (await stored()).task === null && (await page.locator('.focus__done').isHidden()));
await page.click('.focus__stop');

console.log('Телефон');
const phone = await browser.newContext({ viewport: { width: 375, height: 800 }, hasTouch: true, isMobile: true });
const pp = await signIn(phone, 'admin', 'admin-pass-1');
await pp.goto(`${BASE}/`);
await pp.tap('[data-nav-toggle]:visible');
await pp.waitForSelector('#nav-panel[data-open]');
check('в панели проектов есть «Фокус-таймер»', await pp.locator('#nav-panel [data-focus-free]').isVisible());
await pp.tap('#nav-panel [data-focus-free]');
await pp.waitForSelector('dialog[open]');
check('панель закрылась, окно открылось', (await pp.locator('#nav-panel[data-open]').count()) === 0);
await pp.fill('dialog[open] input[type=text]', 'Настроиться');
await pp.tap('dialog[open] button[type=submit]');
await pp.waitForSelector('.focus:not([hidden])');
const fb = await pp.locator('.focus').boundingBox();
check('окошко на телефоне в пределах экрана', fb.x >= 0 && fb.x + fb.width <= 375);
check('горизонтальной прокрутки нет', await pp.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
await pp.screenshot({ path: `${SHOTS}/7.16-phone.png` });

console.log('Клиент');
const cc = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const cp = await signIn(cc, login, `Pw-${stamp}-ok`);
check('у клиента кнопки таймера нет, окошка нет', (await cp.locator('[data-focus-free]').count()) === 0 && (await cp.locator('.focus').count()) === 0);
await cp.evaluate(() => localStorage.setItem('office-focus', JSON.stringify({ task: null, title: 'x', url: null, start: Date.now(), end: Date.now() + 60000, miss: 0 })));
await cp.reload();
check('запись в памяти клиента окошка не создаёт', (await cp.locator('.focus').count()) === 0);

check('ошибок в консоли нет', errors.length === 0);
if (errors.length) console.log(errors);
await browser.close();
summary();
