// Сценарий в headless Chrome: быстрый переход между проектами в крошках (шаг «Быстрая навигация по проектам»): меню у «Проектов»
// на «Задачах», «Канбане», «Информации» и странице-инструменте, порядок как в списке, текущий отмечен, архивный не показан,
// переход по клику, Escape, три темы, ширины 1440, 1920, 390, замеры каркаса, консоль.
// Запуск: node tools/stand/browser-projnav.mjs
import { mkdirSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

process.on('uncaughtException', (e) => {
  console.log(`  FAIL сценарий оборвался → ${String(e).slice(0, 1600)}`);
  process.exit(1);
});

const { chromium } = loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });
const s = await new Session().login();
const word = [...String(Date.now())].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const groups = (await s.api('/groups')).data;
const mk = async (t) => (await s.api('/projects', { method: 'POST', body: { title: `${t} ${word}`, group_id: groups[0].id } })).data;
const A = await mk('Навигация А');
const B = await mk('Навигация Б');
const C = await mk('Навигация В');
await s.api(`/nodes/${C.id}/archive`, { method: 'POST', body: {} }).catch(() => null);
const archived = (await s.api('/projects')).data.every((p) => p.id !== C.id);

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const theme = (name) => ctx.addCookies([{ name: 'office_theme', value: name, url: BASE }]);
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !/status of 40[34]|Failed to load resource/.test(m.text())) errors.push(m.text()); });
await page.goto(`${BASE}/wp-login.php`);
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await Promise.all([page.waitForURL((u) => !u.pathname.includes('wp-login')), page.click('#wp-submit')]);

const menu = '.crumbs [data-crumb-menu]';
const tabs = ['', 'board/', 'wall/'];
for (const name of ['light', 'dark', 'cool']) {
  await theme(name);
  console.log(`Тема ${name}`);
  for (const t of tabs) {
    await page.goto(`${BASE}/project/${A.id}/${t}`);
    await page.waitForLoadState('networkidle');
    check(`${name} /${t}: меню проектов есть`, (await page.locator(menu).count()) === 1);
    await page.locator(`${menu} > summary`).click();
    const items = await page.locator(`${menu} .menu__item`).evaluateAll((els) => els.map((e) => ({ h: e.getAttribute('href'), cur: e.getAttribute('aria-current') })));
    const ids = items.map((i) => Number(/project\/(\d+)/.exec(i.h)?.[1]));
    check(`${name} /${t}: три проекта (архивный не показан: ${archived})`, ids.includes(A.id) && ids.includes(B.id) && !ids.includes(C.id), JSON.stringify(ids));
    check(`${name} /${t}: текущий отмечен`, items.filter((i) => i.cur).length === 1 && items.find((i) => i.cur).h.includes(`/project/${A.id}/`));
    check(`${name} /${t}: Б идёт раньше А (новый сверху)`, ids.indexOf(B.id) < ids.indexOf(A.id));
    await page.keyboard.press('Escape');
    check(`${name} /${t}: Escape закрывает`, !(await page.locator(`${menu}[open]`).count()));
  }
}

console.log('Переход и замеры');
await theme('light');
await page.goto(`${BASE}/project/${A.id}/`);
await page.locator(`${menu} > summary`).click();
await Promise.all([page.waitForURL(`**/project/${B.id}/`), page.locator(`${menu} .menu__item[href*="/project/${B.id}/"]`).click()]);
check('клик ведёт к проекту Б', (await page.locator('h1').innerText()).includes('Навигация Б'));
for (const w of [1440, 1920, 390]) {
  await page.setViewportSize({ width: w, height: 900 });
  await page.goto(`${BASE}/project/${B.id}/`);
  await page.waitForLoadState('networkidle');
  const top = await page.evaluate(() => ['.crumbs', 'h1', '.navg'].map((q) => Math.round(document.querySelector(q).getBoundingClientRect().top * 10) / 10));
  console.log(`  ${w}: top crumbs/h1/navg = ${top}`);
  check(`${w}: каркас не сдвинулся`, w === 390 ? top[0] === 72 && top[1] === 126 : top[0] === 20 && top[1] === 75.3 && top[2] === 130, JSON.stringify(top));
  await page.locator(`${menu} > summary`).click();
  const box = await page.locator(`${menu} .menu__list`).boundingBox();
  check(`${w}: список в окне`, box && box.x >= 0 && box.x + box.width <= w, JSON.stringify(box));
  await page.screenshot({ path: `${SHOTS}/projnav-${w}.png` });
  await page.keyboard.press('Escape');
}

console.log("Состав списка");
const only = (await s.api('/projects')).data.length;
check('проектов больше одного (меню не прячется)', only > 1);
check('консоль без ошибок', errors.length === 0, errors.join(' | ').slice(0, 400));
await browser.close();
summary();
