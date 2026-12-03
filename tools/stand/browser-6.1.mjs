// Сценарий в headless Chrome: шаг 6.1. Скрытие группы и задачи от клиентов в меню, значки на дереве и на экране задачи,
// настройки клиентов (последний вход, число скрытого), клиентский экран без скрытого, телефон. Запуск: node tools/stand/browser-6.1.mjs
import { mkdirSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

const { chromium } = loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const groups = (await s.api('/groups')).data;
const P = (await s.api('/projects', { method: 'POST', body: { title: `Скрытие ${uw}`, group_id: groups[0].id } })).data;
const dirA = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const mk = async (parent_id, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
const dirB = await mk(P.id, `Внутренняя группа ${uw}`);
const open = await mk(dirA.id, `Открытая ${uw}`);
const secret = await mk(dirA.id, `Секретная ${uw}`);
const secretSub = await mk(secret.id, `Подзадача секретной ${uw}`);
const inB = await mk(dirB.id, `В группе ${uw}`);
const clogin = `kh${stamp.slice(-7)}`;
const cpass = `Pw-${stamp}-ok`;
await s.api('/clients', { method: 'POST', body: { login: clogin, email: `${clogin}@example.com`, name: 'Клиент', password: cpass, projects: [P.id] } });

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const watch = (pg) => {
  pg.on('pageerror', (e) => errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
};
const login = async (pg, user, pass) => {
  await pg.goto(BASE + '/wp-login.php');
  await pg.fill('#user_login', user);
  await pg.fill('#user_pass', pass);
  await Promise.all([pg.waitForURL((u) => !u.pathname.includes('wp-login')), pg.click('#wp-submit')]);
  await pg.waitForLoadState('networkidle');
};
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
watch(page);
await login(page, 'admin', 'admin-pass-1');

const section = (id) => page.locator(`[data-dir="${id}"]`);
// Значки считаются по стилю, а не по видимости: подзадачи внутри свёрнутой строки не отображаются, но значок у них включён.
const marks = (loc) => loc.locator('[data-hide-mark]').evaluateAll((els) => els.filter((el) => getComputedStyle(el).display !== 'none').length);

console.log('Экран проекта: меню группы');
await page.goto(`${BASE}/project/${P.id}/`);
check('пока ничего не скрыто: значков нет', await marks(page.locator('main')) === 0);
await section(dirB.id).locator('summary[aria-label^="Действия с направлением"]').click();
check('в меню группы только «Скрыть от клиентов»', await section(dirB.id).locator('[data-dir-hide]').isVisible() && await section(dirB.id).locator('[data-dir-show]').isHidden());
await Promise.all([page.waitForResponse((r) => r.url().includes(`/nodes/${dirB.id}`) && r.request().method() === 'PATCH'), section(dirB.id).locator('[data-dir-hide]').click()]);
check('у группы атрибут и значок', await section(dirB.id).evaluate((el) => el.hasAttribute('data-client-hidden')) && await marks(section(dirB.id).locator('.dir__h')) === 1);
check('значок и у задачи внутри группы', await marks(section(dirB.id).locator('.tree')) === 1);
check('в другой группе значков нет', await marks(section(dirA.id)) === 0);
check('показано сообщение', (await page.locator('[data-toasts] > *').allInnerTexts()).join(' ').includes('скрыто от клиентов'));
await section(dirB.id).locator('summary[aria-label^="Действия с направлением"]').click();
check('в меню группы теперь «Показать клиентам»', await section(dirB.id).locator('[data-dir-show]').isVisible() && await section(dirB.id).locator('[data-dir-hide]').isHidden());
await page.keyboard.press('Escape');
check('сервер: флаг группы стоит', (await s.api(`/projects/${P.id}/tree`)).data.directions.find((d) => d.id === dirB.id).client_hidden === true);
await page.screenshot({ path: `${SHOTS}/6.1-project-dir.png` });

console.log('\nЭкран задачи: скрыть и показать');
await page.goto(`${BASE}/task/${secret.id}/`);
check('подписи нет', await page.locator('[data-hide-note]').count() === 0);
await page.click('.pathbar [data-settings-open]');
check('в окне настроек «Клиентам» — переключатель «Показана»', (await page.locator('#item-settings [data-task-hide]').getAttribute('aria-checked')) === 'true' && (await page.locator('#item-settings [data-task-hide]').textContent()).includes('Показана'));
await Promise.all([page.waitForNavigation(), page.click('#item-settings [data-task-hide]')]);
await page.waitForLoadState('networkidle');
check('страница перечитана: подпись «Скрыта от клиентов»', (await page.locator('[data-hide-note]').textContent()).includes('Скрыта от клиентов'));
check('переключатель «Клиентам» выключен, подпись «Скрыта»', (await page.locator('#item-settings [data-task-hide]').getAttribute('aria-checked')) === 'false' && (await page.locator('#item-settings [data-task-hide]').textContent()).includes('Скрыта'));
await page.keyboard.press('Escape');
check('подзадачи в боковом списке со значком', await marks(page.locator('.rcol')) === 1);
check('сервер: у подзадачи только унаследованное', await (async () => { const n = (await s.api(`/projects/${P.id}/tree`)).data.directions[0].children.find((x) => x.id === secret.id).children[0]; return n.client_hidden === false && n.client_closed === true; })());
await page.screenshot({ path: `${SHOTS}/6.1-task-hidden.png` });
await page.goto(`${BASE}/task/${secretSub.id}/`);
check('подзадача: подпись с названием родителя', (await page.locator('[data-hide-note]').textContent()).includes(`вместе с «Секретная ${uw}»`));

console.log('\nЭкран проекта: значки задач');
await page.goto(`${BASE}/project/${P.id}/`);
check('у секретной задачи и её подзадачи значки, у открытой нет', await marks(page.locator(`li[data-id="${secret.id}"]`)) === 2 && await marks(page.locator(`li[data-id="${open.id}"]`)) === 0);

console.log('\nНастройки клиентов');
await page.goto(`${BASE}/settings/`);
check('чип проекта несёт число скрытого', await page.locator(`input[name="projects"][value="${P.id}"]`).first().getAttribute('data-hidden').then((v) => Number(v) >= 2));
check('у клиента «ещё не входил»', (await page.locator('[data-client]', { hasText: clogin }).locator('[data-client-login]').textContent()).includes('ещё не входил'));

console.log('\nКлиент');
const cctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const cpage = await cctx.newPage();
watch(cpage);
await login(cpage, clogin, cpass);
await cpage.goto(`${BASE}/project/${P.id}/`);
const html = await cpage.content();
check('клиент: открытая задача есть', html.includes(`Открытая ${uw}`));
check('клиент: нет скрытой задачи, подзадачи, группы и её задачи', !html.includes(`Секретная ${uw}`) && !html.includes(`Подзадача секретной ${uw}`) && !html.includes(`Внутренняя группа ${uw}`) && !html.includes(`В группе ${uw}`));
check('клиент: в разметке нет значков и меню скрытия', !/data-hide-mark|data-dir-hide|data-task-hide/.test(html));
const resp = await cpage.goto(`${BASE}/task/${secret.id}/`);
check('клиент: скрытая задача — 404', resp.status() === 404);
await cpage.screenshot({ path: `${SHOTS}/6.1-client-project.png` });
await cpage.goto(`${BASE}/project/${P.id}/`);
await page.goto(`${BASE}/settings/`);
check('после входа у клиента время последнего входа', (await page.locator('[data-client]', { hasText: clogin }).locator('[data-client-login]').textContent()).includes('вход: сегодня'));
await page.locator('[data-client]', { hasText: clogin }).locator('summary').click();
check('в раскрытой карточке: «Последний вход» и число входов', (await page.locator('[data-client]', { hasText: clogin }).locator('.client__login').textContent()).includes('Входов по логину и паролю: 1'));

console.log('\nСнятие скрытия в интерфейсе');
await page.goto(`${BASE}/project/${P.id}/`);
await section(dirB.id).locator('summary[aria-label^="Действия с направлением"]').click();
await Promise.all([page.waitForResponse((r) => r.url().includes(`/nodes/${dirB.id}`) && r.request().method() === 'PATCH'), section(dirB.id).locator('[data-dir-show]').click()]);
check('значки группы исчезли', await marks(section(dirB.id)) === 0 && !(await section(dirB.id).evaluate((el) => el.hasAttribute('data-client-hidden'))));
await cpage.goto(`${BASE}/project/${P.id}/`);
check('клиент теперь видит группу и её задачу', (await cpage.content()).includes(`В группе ${uw}`));

console.log('\nТелефон');
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const mp = await phone.newPage();
watch(mp);
await login(mp, 'admin', 'admin-pass-1');
await mp.goto(`${BASE}/task/${secret.id}/`);
check('телефон: подпись видна, страница не шире экрана', await mp.locator('[data-hide-note]').isVisible() && await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
await mp.screenshot({ path: `${SHOTS}/6.1-phone-task.png` });

check('ошибок в консоли нет', errors.filter((e) => !/status of 404/.test(e)).length === 0, errors);
await browser.close();
summary();
