// Сценарий в headless Chrome: шаг К2 (№ 885–887). Плашка задачи: вкладка «Посты задачи» стоит на месте проектной «Задачи», дальше ссылки
// на остальные вкладки проекта (те же, что в проекте: основные, страницы-инструменты, «Файлы» по настройке; скрытые не показываются),
// «Обсуждение» (по настройке) после разделителя; файлов задачи (вкладки, блока) нет, «Файлы» — общая вкладка проекта; клавиатура,
// наведение без движения, замер каркаса 20 / 75.3 / 130 в трёх темах на 1440, 1920, 1024 и 390.
// Запуск: node tools/stand/browser-task-project-tabs.mjs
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
const G = (await s.api('/groups')).data[0].id;
const P = (await s.api('/projects', { method: 'POST', body: { title: `Вкладки ${word.slice(-5)}`, group_id: G } })).data;
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const task = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir.id, title: `Задача ${word.slice(-4)}` } })).data;
await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { tabs: { files: true } } });
const tool = await s.api(`/projects/${P.id}/tools/goal-path`, { method: 'PATCH', body: { enabled: true } }).catch(() => null);

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !/status of 50[03]|status of 409|net::ERR_FAILED/.test(m.text())) errors.push(m.text()); });
await page.goto(BASE + '/wp-login.php');
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await Promise.all([page.waitForURL((u) => !u.pathname.includes('wp-login')), page.click('#wp-submit')]);
const open = async (path) => {
  await page.goto(BASE + path);
  await page.waitForLoadState('networkidle');
};
const links = () => page.$$eval('[data-task-tabs] > a.navg__a', (a) => a.map((x) => ({ t: x.textContent.trim(), h: x.getAttribute('href'), c: x.getAttribute('aria-current') })));
const projectTabs = async () => {
  await open(`/project/${P.id}/`);
  return page.$$eval('.navg__t .navg__a:not([hidden])', (a) => a.map((x) => ({ t: x.textContent.trim(), h: x.getAttribute('href') })));
};
const same = (row, proj) => JSON.stringify(row.map(({ t, h }) => ({ t, h }))) === JSON.stringify(proj.filter((x) => x.t !== 'Задачи'));
const views = () => page.$$eval('[data-task-tabs] [data-v]', (b) => b.map((x) => x.dataset.v));

console.log('Состав');
let proj = await projectTabs();
await open(`/task/${task.id}/`);
let row = await links();
check('первой стоит «Посты задачи» (на месте «Задачи»), активная', (await page.locator('[data-task-tabs] > :first-child').getAttribute('data-v')) === 'posts' && (await page.locator('[data-task-tabs] > :first-child').getAttribute('aria-current')) === 'true');
check('вкладки «Задачи» в плашке нет, остальные вкладки проекта те же, что в проекте, и с теми же адресами', !row.some((r) => r.t === 'Задачи') && same(row, proj), JSON.stringify({ row, proj }));
check('«Файлы» проекта — ссылка последней среди вкладок проекта', row.at(-1).t === 'Файлы' && row.at(-1).h.endsWith(`/project/${P.id}/files/`));
check('ссылки не отмечены aria-current', row.every((r) => !r.c));
check('файлов задачи нет: ни вкладки, ни блока, ни строки действий', (await page.locator('[data-v="files"], #files, [data-files], [data-pane="files"]').count()) === 0);
check('вкладки задачи: только «Посты задачи» (обсуждение выключено), отдельного ряда нет', JSON.stringify(await views()) === JSON.stringify(['posts', 'cal', 'check', 'subs']) && (await page.locator('.navg__p').count()) === 0);
check('разделитель при выключенном обсуждении на 1440 скрыт', !(await page.locator('.navg__sep').isVisible()));
const geo = (sel) => page.$$eval(sel, (a) => a.map((x) => { const r = x.getBoundingClientRect(); return [Math.round(r.top * 10) / 10, Math.round(r.height * 10) / 10]; }));
const onTask = await geo('[data-task-tabs] > :is(a, button[data-v="posts"])');
await open(`/project/${P.id}/`);
const onProject = await geo('.navg__t .navg__a:not([hidden])');
check('все вкладки на задаче в проекте на той же высоте и с той же высотой, что в проекте', JSON.stringify(onTask) === JSON.stringify(onProject), JSON.stringify({ onTask, onProject }));
await open(`/task/${task.id}/`);

console.log('Настройки показа');
await s.api(`/projects/${P.id}/tools/tab-board`, { method: 'PATCH', body: { enabled: false } });
await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { tabs: { files: false } } });
proj = await projectTabs();
await open(`/task/${task.id}/`);
row = await links();
check('скрытые «Канбан» и «Файлы» проекта в плашке задачи отсутствуют, набор совпадает с проектом', !row.some((r) => ['Канбан', 'Файлы'].includes(r.t)) && same(row, proj), JSON.stringify({ row, proj }));
await s.api(`/projects/${P.id}/tools/tab-tasks`, { method: 'PATCH', body: { enabled: false } }).catch(() => null);
await open(`/task/${task.id}/`);
check('даже если «Задачи» скрыты в проекте, «Посты задачи» на месте', (await page.locator('[data-task-tabs] > [data-v="posts"]').count()) === 1);
await s.api(`/projects/${P.id}/tools/tab-tasks`, { method: 'PATCH', body: { enabled: true } }).catch(() => null);
await s.api(`/projects/${P.id}/tools/tab-board`, { method: 'PATCH', body: { enabled: true } });
await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { tabs: { files: true, talk: true } } });
proj = await projectTabs();
await open(`/task/${task.id}/`);
row = await links();
check(`после включения набор снова совпадает с проектом (${row.length + 1} вкладок${tool ? ', со страницей-инструментом' : ''})`, same(row, proj), JSON.stringify({ row, proj }));
check('«Обсуждение» включено: вкладка после ссылок проекта, разделитель виден', JSON.stringify(await views()) === JSON.stringify(['posts', 'talk', 'cal', 'check', 'subs']) && (await page.locator('.navg__sep').isVisible()));
await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { tabs: { talk: false } } });

console.log('Работа вкладок');
await page.evaluate(() => sessionStorage.setItem('office-task-view', 'files'));
await open(`/task/${task.id}/#files`);
check('запомненная «files» и #files открывают посты', (await page.locator('.shell').getAttribute('data-view')) === 'posts');
await open(`/task/${task.id}/`);
await page.locator('[data-task-tabs] > a', { hasText: 'Информация' }).click();
await page.waitForURL(`**/project/${P.id}/wall/`);
check('ссылка «Информация» ведёт на страницу проекта', page.url().endsWith(`/project/${P.id}/wall/`));
await open(`/task/${task.id}/`);
await page.locator('[data-task-tabs] > a', { hasText: 'Файлы' }).click();
await page.waitForURL(`**/project/${P.id}/files/`);
check('ссылка «Файлы» ведёт на файлы проекта', page.url().endsWith(`/project/${P.id}/files/`));

console.log('Клавиатура и наведение');
await open(`/task/${task.id}/`);
await page.locator('[data-task-tabs] > button[data-v="posts"]').focus();
await page.keyboard.press('Tab');
check('Tab переходит от «Постов задачи» к следующей ссылке', await page.evaluate(() => document.activeElement === document.querySelector('[data-task-tabs] > a')));
const a1 = page.locator('[data-task-tabs] > a').nth(1);
const before = await a1.boundingBox();
await a1.hover();
await page.waitForTimeout(300);
const after = await a1.boundingBox();
check('наведение без движения, меняется фон', before.x === after.x && before.y === after.y && (await a1.evaluate((a) => getComputedStyle(a).backgroundColor)) !== 'rgba(0, 0, 0, 0)' && (await a1.evaluate((a) => getComputedStyle(a).transform)) === 'none');

console.log('Каркас и темы');
const FRAME = ['.crumbs', 'h1', '.navg'];
const frame = () => page.evaluate((sel) => sel.map((q) => Math.round(document.querySelector(`main ${q}`).getBoundingClientRect().top * 10) / 10), FRAME);
const near = (a, b) => Math.abs(a - b) <= 0.15;
for (const width of [1440, 1920, 1024]) {
  await page.setViewportSize({ width, height: 1000 });
  for (const theme of ['light', 'dark', 'cold']) {
    await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
    await open(`/task/${task.id}/`);
    const f = await frame();
    const m = await page.evaluate(() => ({ over: document.documentElement.scrollWidth > document.documentElement.clientWidth, act: (() => { const a = document.querySelector('[data-task-tabs] [data-v][aria-current]').getBoundingClientRect(); const r = document.querySelector('[data-task-tabs]').getBoundingClientRect(); return a.left >= r.left - 1 && a.right <= r.right + 1; })() }));
    check(`${width}, ${theme}: ${f.join(' / ')}, без горизонтальной прокрутки, активная вкладка видна`, (width === 1024 || [20, 75.3, 130].every((v, i) => near(f[i], v))) && !m.over && m.act, m);
    if (width === 1440 || width === 1024) await page.screenshot({ path: `${SHOTS}/k2-task-${width}-${theme}.png` });
  }
}
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const mp = await phone.newPage();
mp.on('pageerror', (e) => errors.push(String(e)));
await mp.goto(BASE + '/wp-login.php');
await mp.fill('#user_login', 'admin');
await mp.fill('#user_pass', 'admin-pass-1');
await Promise.all([mp.waitForURL((u) => !u.pathname.includes('wp-login')), mp.click('#wp-submit')]);
for (const theme of ['light', 'dark', 'cold']) {
  await phone.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  await mp.goto(BASE + `/task/${task.id}/`);
  await mp.waitForLoadState('networkidle');
  const m = await mp.evaluate(() => {
    const a = document.querySelector('[data-task-tabs] [data-v][aria-current]').getBoundingClientRect();
    const r = document.querySelector('[data-task-tabs]').getBoundingClientRect();
    return { noScroll: document.documentElement.scrollWidth <= document.documentElement.clientWidth, visible: a.left >= r.left - 1 && a.right <= r.right + 1 };
  });
  check(`390, ${theme}: без горизонтальной прокрутки страницы, «Посты задачи» видны в панели`, m.noScroll && m.visible, m);
  if (theme === 'light') await mp.screenshot({ path: `${SHOTS}/k2-task-390.png` });
}
check('консоль без ошибок', errors.length === 0, errors.slice(0, 3));
await browser.close();
summary();
