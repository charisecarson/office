// Сценарий в headless Chrome: шаги 8.8 и 10.1. Темы (светлая, тёмная, холодная): кнопка в рельсе между «Архивом» и «Настройками» по кругу, кука office_theme
// на устройстве, без куки тема следует за системой, атрибут data-theme приходит с сервера, страница входа, мусор в куке игнорируется.
// Запуск: node tools/stand/browser-8.8.mjs
import { mkdirSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

process.on('uncaughtException', (e) => {
  console.log(`  FAIL сценарий оборвался → ${String(e).slice(0, 400)}`);
  process.exit(1);
});

const { chromium } = loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const G = (await s.api('/groups')).data[0].id;
const P = (await s.api('/projects', { method: 'POST', body: { title: `Тема ${uw}`, group_id: G } })).data;
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const task = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir.id, title: `Задача ${uw}` } })).data;

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const LIGHT = 'rgb(244, 239, 230)';
const DARK = 'rgb(36, 37, 41)';
const COLD = 'rgb(243, 244, 246)';

async function open(colorScheme, viewport = { width: 1440, height: 1000 }) {
  const ctx = await browser.newContext({ viewport, colorScheme });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(BASE + '/wp-login.php');
  return { ctx, page };
}
async function login(page) {
  await page.fill('#user_login', 'admin');
  await page.fill('#user_pass', 'admin-pass-1');
  await Promise.all([page.waitForURL((u) => !u.pathname.includes('wp-login')), page.click('#wp-submit')]);
  await page.waitForLoadState('networkidle');
}
const bodyBg = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const attr = (page) => page.evaluate(() => document.documentElement.getAttribute('data-theme'));
const cookie = async (ctx) => (await ctx.cookies()).find((c) => c.name === 'office_theme')?.value ?? null;
const btn = (page) => page.locator('[data-theme-toggle]');

console.log('Вход: без куки тема по системе');
{
  const { ctx, page } = await open('dark');
  check('страница входа при тёмной системе тёмная', (await bodyBg(page)) === DARK);
  check('на странице входа нет атрибута data-theme', (await attr(page)) === null);
  const logo = await page.locator('.login h1 a').evaluate((n) => getComputedStyle(n, '::before').backgroundColor);
  check('логотип входа рисуется цветом текста (виден в тёмной теме)', logo === 'rgb(243, 241, 234)');
  await page.screenshot({ path: `${SHOTS}/8.8-login-dark.png` });
  await ctx.close();
}
{
  const { ctx, page } = await open('light');
  check('страница входа при светлой системе светлая', (await bodyBg(page)) === LIGHT);
  await ctx.close();
}

console.log('Главная: система светлая, куки нет');
{
  const { ctx, page } = await open('light');
  await login(page);
  check('фон светлый, data-theme нет', (await bodyBg(page)) === LIGHT && (await attr(page)) === null);
  check('theme-color: две метки по системе', (await page.locator('meta[name="theme-color"]').count()) === 2);
  check('кнопка одна, подпись «Тёмная тема», не нажата', (await btn(page).count()) === 1 && (await btn(page).getAttribute('aria-label')) === 'Тёмная тема' && (await btn(page).getAttribute('data-next')) === 'dark');
  const order = await page.evaluate(() => {
    const items = [...document.querySelectorAll('.rail > .rail__item, .rail > .rail__gap')];
    const i = (sel) => items.findIndex((n) => n.matches(sel));
    return [i('[href$="/archive/"]'), i('.rail__gap'), i('[data-theme-toggle]'), i('[href$="/settings/"]')];
  });
  check('порядок: архив → пустое место → тема → настройки', order[0] >= 0 && order[0] < order[1] && order[1] < order[2] && order[2] === order[3] - 1);
  const vis = await page.evaluate(() => ({
    moon: getComputedStyle(document.querySelector('.icon--moon')).display,
    sun: getComputedStyle(document.querySelector('.icon--sun')).display,
  }));
  check('в светлой теме видна луна, солнца нет', vis.moon !== 'none' && vis.sun === 'none');
  await page.screenshot({ path: `${SHOTS}/8.8-home-light.png` });

  await btn(page).click();
  check('после нажатия data-theme=dark, фон тёмный', (await attr(page)) === 'dark' && (await bodyBg(page)) === DARK);
  check('кука office_theme=dark на устройстве', (await cookie(ctx)) === 'dark');
  check('кнопка предлагает холодную, видна снежинка', (await btn(page).getAttribute('data-next')) === 'cold' && (await page.locator('.icon--snow').evaluate((n) => getComputedStyle(n).display)) !== 'none');
  check('theme-color: одна метка, тёмная', (await page.locator('meta[name="theme-color"]').count()) === 1 && (await page.locator('meta[name="theme-color"]').getAttribute('content')) === '#242529');
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${SHOTS}/8.8-home-dark.png` });

  const html = await (await ctx.request.get(BASE + '/')).text();
  check('сервер сам отдаёт data-theme="dark" (без мигания)', /<html[^>]*data-theme="dark"/.test(html));
  await page.reload();
  await page.waitForLoadState('networkidle');
  check('после перезагрузки тема сохранилась', (await attr(page)) === 'dark' && (await btn(page).getAttribute('data-next')) === 'cold');

  for (const [name, path] of [['project', `/project/${P.id}/`], ['settings', '/settings/'], ['calendar', '/calendar/'], ['reference', '/reference/'], ['search', '/search/']]) {
    await page.goto(BASE + path);
    await page.waitForLoadState('networkidle');
    check(`${name}: тёмный фон`, (await bodyBg(page)) === DARK);
    await page.screenshot({ path: `${SHOTS}/8.8-${name}-dark.png` });
  }
  const tabs = await page.goto(BASE + `/project/${P.id}/`).then(() => page.locator('.navg__a:not([aria-current])').first().evaluate((n) => ({ c: getComputedStyle(n).color, bg: getComputedStyle(n.parentElement).backgroundColor })));
  check('вкладки: текст отличается от фона плашки', tabs.c !== tabs.bg);
  const h1 = await page.locator('h1.page-title').first().evaluate((n) => getComputedStyle(n).color);
  check('заголовок H1 в тёмной теме цвета текста', h1 === 'rgb(243, 241, 234)');
  const taskUrl = (await s.api(`/nodes/${task.id}`)).data.url ?? `/task/${task.id}/`;
  await page.goto(taskUrl.startsWith('http') ? taskUrl : BASE + taskUrl);
  await page.waitForLoadState('networkidle');
  await page.screenshot({ path: `${SHOTS}/8.8-task-dark.png` });

  await btn(page).click();
  check('второе нажатие включает холодную тему и куку cold', (await attr(page)) === 'cold' && (await bodyBg(page)) === COLD && (await cookie(ctx)) === 'cold');
  await btn(page).click();
  check('третье нажатие возвращает светлую тему и куку light', (await attr(page)) === 'light' && (await bodyBg(page)) === LIGHT && (await cookie(ctx)) === 'light');
  check('в светлой теме H1 прежнего цвета (--ink)', (await page.locator('h1.page-title').first().evaluate((n) => getComputedStyle(n).color)) === 'rgb(30, 27, 22)');
  await ctx.close();
}

console.log('Система тёмная: кука решает, без куки — по системе');
{
  const { ctx, page } = await open('dark');
  await login(page);
  check('без куки при тёмной системе фон тёмный', (await bodyBg(page)) === DARK && (await attr(page)) === null);
  check('кнопка по системе предлагает холодную, видна снежинка', (await btn(page).getAttribute('data-next')) === 'cold' && (await page.locator('.icon--snow').evaluate((n) => getComputedStyle(n).display)) !== 'none');
  await btn(page).click();
  check('нажатие в тёмной системе включает холодную', (await attr(page)) === 'cold' && (await bodyBg(page)) === COLD && (await cookie(ctx)) === 'cold');
  await btn(page).click();
  check('следующее нажатие включает светлую', (await attr(page)) === 'light' && (await bodyBg(page)) === LIGHT && (await cookie(ctx)) === 'light');
  await page.reload();
  await page.waitForLoadState('networkidle');
  check('светлый выбор переживает перезагрузку при тёмной системе', (await bodyBg(page)) === LIGHT);
  await ctx.addCookies([{ name: 'office_theme', value: '"><script>x', url: BASE }]);
  await page.reload();
  await page.waitForLoadState('networkidle');
  check('мусор в куке игнорируется: data-theme нет, тема по системе', (await attr(page)) === null && (await bodyBg(page)) === DARK);
  await ctx.close();
}

console.log('Телефон, тёмная тема');
{
  const { ctx, page } = await open('dark', { width: 390, height: 800 });
  await login(page);
  await page.goto(BASE + '/');
  await page.waitForLoadState('networkidle');
  await page.locator('[data-rail-open]:visible').first().click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${SHOTS}/8.8-phone-dark.png` });
  check('на телефоне кнопка темы в верхней панели', await btn(page).isVisible());
  await btn(page).scrollIntoViewIfNeeded();
  const box = await btn(page).boundingBox();
  check('кнопка темы доступна на экране (панель прокручивается)', box.x >= 0 && box.x + box.width <= 390);
  await btn(page).click();
  check('на телефоне нажатие переключает на холодную', (await attr(page)) === 'cold');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/8.8-phone-light.png` });
  const noScroll = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  check('без горизонтальной прокрутки', noScroll);
  await ctx.close();
}

check('в консоли и страницах нет ошибок', errors.length === 0 || (console.log(errors.slice(0, 3)), false));
await browser.close();
summary();
