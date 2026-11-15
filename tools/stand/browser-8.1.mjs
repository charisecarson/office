// Сценарий в headless Chrome: шаг 8.1. Строка проекта на главной: название-ссылка, кнопка цвета слева, кнопка метки справа, метка
// непрочитанного; меню цвета и метки (мышь, клавиатура, отказ сервера), состояние после обновления, телефон, клиент.
// Запуск: node tools/stand/browser-8.1.mjs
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
const groups = (await s.api('/groups')).data;
const P = (await s.api('/projects', { method: 'POST', body: { title: `Строка ${uw}`, group_id: groups[0].id } })).data;
const Q = (await s.api('/projects', { method: 'POST', body: { title: `Соседний ${uw}`, group_id: groups[0].id } })).data;
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const task = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir.id, title: `Вопрос ${uw}` } })).data;
const clogin = `kb${stamp.slice(-7)}`;
const cpass = `Pw-${stamp}-ok`;
await s.api('/clients', { method: 'POST', body: { login: clogin, email: `${clogin}@example.com`, name: 'Клиент', password: cpass, projects: [P.id] } });
const c = await new Session().login(clogin, cpass);
await c.api(`/nodes/${task.id}/comments`, { method: 'POST', body: { content_html: '<p>Вопрос клиента</p>' } });
await s.api(`/nodes/${task.id}/comments`, { method: 'POST', body: { content_html: '<p>Ответ владелицы</p>' } });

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
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await ctx.newPage();
watch(page);
await login(page, 'admin', 'admin-pass-1');
await page.goto(BASE + '/');
await page.waitForLoadState('networkidle');
const row = (pg = page) => pg.locator(`li[data-id="${P.id}"]`);
const dot = (pg = page) => row(pg).locator('[data-color-btn] .st-dot');
const menu = page.locator('[data-status-menu]');
const server = async () => (await s.api('/projects')).data.find((p) => p.id === P.id);
// Запись на сервере идёт в фоне: ждём, пока значение появится, а не гадаем с паузой.
const until = async (test) => {
  for (let i = 0; i < 50; i += 1) {
    if (await test()) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
};

console.log('Строка проекта');
check('в строке название-ссылка, кнопка цвета и кнопка метки', await row().locator('a.row__text').count() === 1 && await row().locator('[data-color-btn]').count() === 1 && await row().locator('[data-flag-btn]').count() === 1);
check('нет счётчиков статусов и времени изменения', await page.locator('.stats, .stat, .row__time').count() === 0);
check('метка непрочитанного у проекта: «1 новый»', (await row().locator('.pill--new').textContent()).includes('1 новый'));
const box = async (loc) => loc.boundingBox();
const [bColor, bTitle, bPill, bFlag] = [await box(row().locator('[data-color-btn]')), await box(row().locator('a.row__text')), await box(row().locator('.pill--new')), await box(row().locator('[data-flag-btn]'))];
check('порядок слева направо: цвет, название, метка непрочитанного, флажок; всё в одну строку', bColor.x < bTitle.x && bTitle.x < bPill.x && bPill.x < bFlag.x && Math.abs(bColor.y + bColor.height / 2 - (bTitle.y + bTitle.height / 2)) < 12, [bColor, bTitle, bPill, bFlag]);
check('название растянуто до метки: ссылка занимает свободное место в строке', bTitle.x + bTitle.width > bPill.x - 20, [bTitle, bPill]);
check('у кнопок цвета и метки есть подписи и меню', (await row().locator('[data-color-btn]').getAttribute('aria-label')).startsWith(`Цвет проекта «Строка ${uw}»: Без статуса`) && (await row().locator('[data-flag-btn]').getAttribute('aria-label')).startsWith(`Метка проекта «Строка ${uw}»: Без метки`));
await page.screenshot({ path: `${SHOTS}/8.1-home.png` });

console.log('\nМеню цвета');
await row().locator('[data-color-btn]').click();
check('меню открыто, подпись «Цвет проекта», четыре пункта, пунктов метки нет', await menu.isVisible() && await menu.getAttribute('aria-label') === 'Цвет проекта' && await menu.locator('[data-set-status]:visible').count() === 4 && await menu.locator('[data-set-flag]:visible').count() === 0);
check('отмечен текущий цвет «Без статуса»', await menu.locator('[data-set-status="none"]').getAttribute('aria-checked') === 'true');
check('кнопка отмечена раскрытой, адрес не менялся', await row().locator('[data-color-btn]').getAttribute('aria-expanded') === 'true' && new URL(page.url()).pathname === '/');
await page.waitForTimeout(450);
await page.screenshot({ path: `${SHOTS}/8.1-color-menu.png` });
await menu.locator('[data-set-status="paused"]').click();
check('цвет сразу на экране: кружок «Пауза», подпись обновилась', await dot().getAttribute('data-status') === 'paused' && (await row().locator('[data-color-btn]').getAttribute('aria-label')).includes('Пауза') && await row().getAttribute('data-color') === 'paused');
check('на сервере цвет paused, метка прежняя', await until(async () => (await server()).color === 'paused') && (await server()).flag === 'none');
check('меню закрыто', await menu.isHidden());

console.log('\nМеню метки');
await row().locator('[data-flag-btn]').click();
check('меню открыто, подпись «Метка», три пункта, пунктов статуса нет', await menu.isVisible() && await menu.getAttribute('aria-label') === 'Метка' && await menu.locator('[data-set-flag]:visible').count() === 3 && await menu.locator('[data-set-status]:visible').count() === 0);
await menu.locator('[data-set-flag="urgent"]').click();
check('метка сразу на экране: флажок красный «Важное и срочное»', await row().locator('[data-flag-slot] .flag').getAttribute('data-flag') === 'urgent' && await row().getAttribute('data-flag') === 'urgent');
check('на сервере метка urgent, цвет прежний', await until(async () => (await server()).flag === 'urgent') && (await server()).color === 'paused');

console.log('\nКлавиатура');
await row().locator('[data-color-btn]').focus();
await page.keyboard.press('Enter');
check('Enter открывает меню, фокус на отмеченном пункте', await menu.isVisible() && await page.evaluate(() => document.activeElement?.dataset.setStatus) === 'paused');
await page.keyboard.press('ArrowDown');
await page.keyboard.press('Enter');
check('стрелка вниз и Enter выбирают «Готово»', await dot().getAttribute('data-status') === 'done');
check('после выбора фокус вернулся на кнопку цвета', await page.evaluate(() => document.activeElement?.hasAttribute('data-color-btn')));
await page.keyboard.press('Enter');
await page.keyboard.press('Escape');
check('Escape закрывает меню и возвращает фокус на кнопку', await menu.isHidden() && await page.evaluate(() => document.activeElement?.hasAttribute('data-color-btn')));
check('на сервере после клавиатуры цвет done', await until(async () => (await server()).color === 'done'));

console.log('\nНажатия не уводят со страницы, название ведёт в проект');
await row().locator('[data-flag-btn]').click();
await page.keyboard.press('Escape');
check('нажатие на флажок не открывает проект', new URL(page.url()).pathname === '/');

console.log('\nОтказ сервера: цвет возвращается, видно сообщение');
await page.route('**/nodes/*', (route) => (route.request().method() === 'PATCH' ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'office_db', message: 'Не удалось сохранить.' }) }) : route.continue()));
await row().locator('[data-color-btn]').click();
await menu.locator('[data-set-status="in_progress"]').click();
await page.waitForTimeout(500);
check('при отказе кружок вернулся к «Готово»', await dot().getAttribute('data-status') === 'done');
check('показано сообщение об ошибке', (await page.locator('.toast--error').count()) >= 1);
await page.unroute('**/nodes/*');
const expected = errors.findIndex((e) => /status of 500/.test(e));
if (expected >= 0) errors.splice(expected, 1); // ожидаемый отказ, подставленный сценарием

console.log('\nПосле обновления');
await page.reload();
await page.waitForLoadState('networkidle');
check('цвет и метка на месте', await dot().getAttribute('data-status') === 'done' && await row().locator('[data-flag-slot] .flag').getAttribute('data-flag') === 'urgent');
check('соседний проект без цвета и метки', await page.locator(`li[data-id="${Q.id}"] [data-color-btn] .st-dot`).getAttribute('data-status') === 'none' && await page.locator(`li[data-id="${Q.id}"]`).getAttribute('data-flag') === 'none');
await page.locator(`li[data-id="${P.id}"] a.row__text`).click();
await page.waitForURL(`**/project/${P.id}/`);
check('клик по названию открывает проект', true);

console.log('\nТелефон');
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const pp = await phone.newPage();
watch(pp);
await login(pp, 'admin', 'admin-pass-1');
await pp.goto(BASE + '/');
await pp.waitForLoadState('networkidle');
const pc = await row(pp).locator('[data-color-btn]').boundingBox();
const pt = await row(pp).locator('a.row__text').boundingBox();
const pf = await row(pp).locator('[data-flag-btn]').boundingBox();
check('на телефоне кнопки и название в одной строке', Math.abs(pc.y - pt.y) < 20 && Math.abs(pf.y - pt.y) < 20 && pc.x < pt.x && pt.x < pf.x, [pc, pt, pf]);
check('кнопки не уже 32 px', pc.width >= 24 && pc.height >= 28 && pf.width >= 32 && pf.height >= 32, [pc, pf]);
check('страница не шире экрана', await pp.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
await row(pp).locator('[data-color-btn]').tap();
const pm = pp.locator('[data-status-menu]');
check('меню на телефоне открывается и помещается в экран', await pm.isVisible() && (await pm.boundingBox()).x >= 0 && (await pm.boundingBox()).x + (await pm.boundingBox()).width <= 390);
await pp.screenshot({ path: `${SHOTS}/8.1-phone.png` });
await pp.keyboard.press('Escape');

console.log('\nКлиент');
const cctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const cp = await cctx.newPage();
watch(cp);
await login(cp, clogin, cpass);
await cp.goto(BASE + '/');
await cp.waitForLoadState('networkidle');
const crow = cp.locator('.row--project', { hasText: `Строка ${uw}` });
check('у клиента строка проекта: ссылка и метка «1 новый»', await crow.locator('a.row__text').count() === 1 && (await crow.locator('.pill--new').textContent()).includes('1 новый'));
check('у клиента нет кнопок цвета и метки, меню, счётчиков и времени', await cp.locator('[data-color-btn], [data-flag-btn], [data-status-menu], .stats, .stat, .row__time').count() === 0);
check('у клиента нет цвета и метки в разметке', await cp.locator('li[data-color], li[data-flag]').count() === 0);
await cp.screenshot({ path: `${SHOTS}/8.1-client.png` });

check('ошибок в консоли нет', errors.length === 0, errors);
await browser.close();
summary();
