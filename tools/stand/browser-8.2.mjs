// Сценарий в headless Chrome: шаг 8.2. Главная: ручной порядок проектов (перетаскивание за ручку, Alt + ↑ / ↓, отказ сервера,
// панель «Проекты»), раскрытие проекта деревом «направление → задача → подзадача» с подгрузкой по раскрытию и запоминанием
// в localStorage (владелица и клиент, скрытое и архивное, ошибка загрузки), анимация стрелки при prefers-reduced-motion, телефон.
// Запуск: node tools/stand/browser-8.2.mjs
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
const G = groups[0].id;
const create = async (title) => (await s.api('/projects', { method: 'POST', body: { title, group_id: G } })).data;
const node = async (parent_id, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
const E = await create(`Пустой ${uw}`);
const A = await create(`Альфа ${uw}`);
const B = await create(`Бета ${uw}`);
const T = await create(`Дерево ${uw}`);
const dirMain = (await s.api(`/projects/${T.id}/tree`)).data.directions[0];
const dirEmpty = (await s.api('/nodes', { method: 'POST', body: { parent_id: T.id, title: `Пустое направление ${uw}` } })).data;
const dirTwo = (await s.api('/nodes', { method: 'POST', body: { parent_id: T.id, title: `Второе ${uw}` } })).data;
const t1 = await node(dirMain.id, `Задача один ${uw}`);
const sub = await node(t1.id, `Подзадача ${uw}`);
const hidden = await node(dirMain.id, `Скрытая ${uw}`);
const gone = await node(dirMain.id, `Архивная ${uw}`);
const t2 = await node(dirTwo.id, `Задача два ${uw}`);
await s.api(`/nodes/${t1.id}`, { method: 'PATCH', body: { status: 'in_progress', flag: 'urgent' } });
await s.api(`/nodes/${hidden.id}`, { method: 'PATCH', body: { client_hidden: true } });
await s.api(`/nodes/${gone.id}/archive`, { method: 'POST' });
const clogin = `kt${stamp.slice(-7)}`;
const cpass = `Pw-${stamp}-ok`;
await s.api('/clients', { method: 'POST', body: { login: clogin, email: `${clogin}@example.com`, name: 'Клиент Дерева', password: cpass, projects: [T.id, A.id] } });

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const watch = (pg) => {
  pg.on('pageerror', (e) => errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/status of 50[03]|status of 409/.test(m.text())) errors.push(m.text()); });
};
const login = async (pg, user, pass) => {
  await pg.goto(BASE + '/wp-login.php');
  await pg.fill('#user_login', user);
  await pg.fill('#user_pass', pass);
  await Promise.all([pg.waitForURL((u) => !u.pathname.includes('wp-login')), pg.click('#wp-submit')]);
  await pg.waitForLoadState('networkidle');
};
const until = async (test) => {
  for (let i = 0; i < 50; i += 1) {
    if (await test()) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
};
const serverOrder = async () => (await s.api(`/projects?group=${G}`)).data.map((p) => p.id);
const mine = [E.id, A.id, B.id, T.id];
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await ctx.newPage();
watch(page);
const trees = [];
page.on('request', (r) => { if (/\/projects\/\d+\/tree/.test(r.url())) trees.push(r.url()); });
await login(page, 'admin', 'admin-pass-1');
await page.goto(BASE + '/');
await page.waitForLoadState('networkidle');
const row = (id, pg = page) => pg.locator(`li[data-id="${id}"]`).first();
const toggle = (id, pg = page) => row(id, pg).locator(':scope > .row [data-tree-toggle]');
const box = (id, pg = page) => row(id, pg).locator(':scope > [data-ptree]');
const domOrder = async (pg = page) => (await pg.locator(`section[data-group="${G}"] > .dcard__list > li`).evaluateAll((els) => els.map((el) => Number(el.dataset.id))));
const mineOf = (list) => list.filter((id) => mine.includes(id));
const stored = async (pg = page) => pg.evaluate(() => localStorage.getItem('office-home-open'));

console.log('Строка проекта');
check('новые проекты первыми в группе, последний созданный сверху', JSON.stringify(mineOf(await domOrder()).slice(0, 4)) === JSON.stringify([T.id, B.id, A.id, E.id]) && (await domOrder())[0] === T.id, (await domOrder()).slice(0, 5));
const parts = await row(T.id).locator(':scope > .row > *').evaluateAll((els) => els.map((el) => el.dataset.treeToggle !== undefined ? 'toggle' : el.matches('[data-color-btn]') ? 'color' : el.matches('a') ? 'link' : el.matches('[data-flag-btn]') ? 'flag' : el.matches('[data-project-grip]') ? 'grip' : el.className));
check('порядок в строке: стрелка, цвет, название, метка, ручка', JSON.stringify(parts) === JSON.stringify(['toggle', 'color', 'link', 'flag', 'grip']), parts);
check('стрелка свёрнута, дерево скрыто, дерево не запрашивалось', await toggle(T.id).getAttribute('aria-expanded') === 'false' && await box(T.id).isHidden() && trees.length === 0, trees);
const gripOpacity = () => row(T.id).locator('[data-project-grip]').evaluate((el) => getComputedStyle(el).opacity);
check('ручка видна при наведении на строку', await gripOpacity() === '0' && (await row(T.id).locator(':scope > .row').hover(), await page.waitForTimeout(250), await gripOpacity()) === '1');

console.log('\nРаскрытие дерева');
await toggle(T.id).click();
await box(T.id).locator('.ptree__dir').first().waitFor();
check('по клику: aria-expanded true, дерево видно, один запрос дерева этого проекта', await toggle(T.id).getAttribute('aria-expanded') === 'true' && await box(T.id).isVisible() && trees.length === 1 && trees[0].includes(`/projects/${T.id}/tree`), trees);
const dirTitles = await box(T.id).locator('.ptree__dir-title').allTextContents();
check('направления с задачами по порядку, пустое не показано', JSON.stringify(dirTitles) === JSON.stringify(['Общее', `Второе ${uw}`]), dirTitles);
check('ссылка направления ведёт на его секцию в проекте', (await box(T.id).locator('.ptree__dir-title').nth(1).getAttribute('href')).endsWith(`/project/${T.id}/#d${dirTwo.id}`));
const tlink = box(T.id).locator(`li[data-id="${t1.id}"] > .ptree__row a`);
check('задача: ссылка на экран задачи, кружок статуса «В работе», флажок «Важное и срочное»', (await tlink.getAttribute('href')).endsWith(`/task/${t1.id}/`) && await box(T.id).locator(`li[data-id="${t1.id}"] > .ptree__row .st-dot[data-status="in_progress"]`).count() === 1 && await box(T.id).locator(`li[data-id="${t1.id}"] > .ptree__row .flag[data-flag="urgent"]`).count() === 1);
check('подзадача вложена в задачу', await box(T.id).locator(`li[data-id="${t1.id}"] > ul li[data-id="${sub.id}"]`).count() === 1);
check('скрытая от клиента видна владелице со значком', await box(T.id).locator(`li[data-id="${hidden.id}"] .hide-mark`).isVisible() && await box(T.id).locator(`li[data-id="${t1.id}"] > .ptree__row .hide-mark`).isHidden());
check('архивной нет', await box(T.id).locator(`li[data-id="${gone.id}"]`).count() === 0);
check('значка «i» (peek) в дереве нет', await box(T.id).locator('[data-peek], .row__peek').count() === 0);
check('раскрытие запомнено в localStorage', JSON.parse(await stored()).includes(T.id), await stored());
await page.screenshot({ path: `${SHOTS}/8.2-tree-1440.png`, fullPage: true });
await toggle(T.id).click();
check('повторный клик сворачивает без нового запроса', await box(T.id).isHidden() && await toggle(T.id).getAttribute('aria-expanded') === 'false' && trees.length === 1);
check('свёрнутое убрано из localStorage', !(JSON.parse((await stored()) ?? '[]')).includes(T.id));
await toggle(T.id).click();
await toggle(E.id).click();
check('проект без задач: «Задач пока нет.»', await box(E.id).getByText('Задач пока нет.').waitFor({ timeout: 5000 }).then(() => true, () => false), await box(E.id).textContent());
await page.reload();
await page.waitForLoadState('networkidle');
check('после обновления раскрытые раскрыты и загружены, остальные свёрнуты', await box(T.id).locator(`li[data-id="${t2.id}"]`).isVisible() && await box(E.id).isVisible() && await box(A.id).isHidden());
await tlink.click();
await page.waitForURL((u) => u.pathname === `/task/${t1.id}/`);
check('клик по задаче ведёт на её экран', page.url().endsWith(`/task/${t1.id}/`));
await page.goto(T.url);
await page.waitForLoadState('networkidle');
check('экран проекта открывается без ошибок: ссылки панели не путаются с main[data-project]', await page.locator('main[data-project] [data-edit-title]').isVisible() && errors.length === 0, errors);
await page.goto(BASE + '/');
await page.waitForLoadState('networkidle');
await toggle(E.id).click();

console.log('\nОшибка загрузки');
await page.route(/\/projects\/\d+\/tree/, (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'x', message: 'Сервер не ответил.' }) }));
await toggle(A.id).click();
await box(A.id).locator('.ptree__note--error').waitFor();
check('отказ сервера: сообщение и «Повторить»', (await box(A.id).textContent()).includes('Сервер не ответил.') && await box(A.id).getByRole('button', { name: 'Повторить' }).isVisible());
await page.unroute(/\/projects\/\d+\/tree/);
await box(A.id).getByRole('button', { name: 'Повторить' }).click();
check('«Повторить» загружает дерево', await box(A.id).getByText('Задач пока нет.').waitFor({ timeout: 5000 }).then(() => true, () => false), await box(A.id).textContent());
await toggle(A.id).click();
await page.evaluate(() => localStorage.setItem('office-home-open', '[1e309, "<img src=x onerror=alert(1)>", -5]'));
await page.reload();
await page.waitForLoadState('networkidle');
check('подменённая запись в localStorage ничего не раскрывает и не ломает страницу', await page.locator('li[data-open]').count() === 0 && await toggle(T.id).isVisible());
await toggle(T.id).click();
await box(T.id).locator('.ptree__dir').first().waitFor();

console.log('\nПорядок: перетаскивание');
const drag = async (from, to, at) => {
  await row(from).locator(':scope > .row').hover();
  const a = await row(from).locator('[data-project-grip]').boundingBox();
  const b = await row(to).locator(':scope > .row').boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 - 6, a.y + a.height / 2 + 10, { steps: 4 });
  const tx = b.x + b.width / 2;
  const ty = at === 'top' ? b.y + 6 : b.y + b.height - 6;
  await page.mouse.move(tx, ty - 8, { steps: 10 });
  await page.mouse.move(tx, ty, { steps: 6 });
  await page.waitForTimeout(300);
  await page.mouse.up();
  await page.waitForTimeout(400);
};
await drag(E.id, T.id, 'top');
let dom = await domOrder();
check('проект перетащен вверх за ручку (вместе с раскрытым деревом соседа)', dom.indexOf(E.id) < dom.indexOf(T.id), mineOf(dom));
check('порядок сохранён на сервере', await until(async () => JSON.stringify(await serverOrder()) === JSON.stringify(dom)), [mineOf(await serverOrder()), mineOf(dom)]);
const nav = async () => page.locator(`[data-nav-group="${G}"] [data-nav-project]`).evaluateAll((els) => els.map((el) => Number(el.dataset.navProject)));
check('панель «Проекты» переставлена без обновления', JSON.stringify(await nav()) === JSON.stringify(dom), [mineOf(await nav()), mineOf(dom)]);
await page.reload();
await page.waitForLoadState('networkidle');
check('после обновления порядок тот же, дерево раскрыто', JSON.stringify(await domOrder()) === JSON.stringify(dom) && await box(T.id).locator('.ptree__dir').first().isVisible());

console.log('\nПорядок: клавиатура');
dom = await domOrder();
const gripB = row(B.id).locator('[data-project-grip]');
await gripB.focus();
await page.keyboard.press('Alt+ArrowUp');
let now = await domOrder();
check('Alt + ↑ на ручке поднимает на одну строку', now.indexOf(B.id) === dom.indexOf(B.id) - 1, [mineOf(dom), mineOf(now)]);
check('фокус остался на ручке', await gripB.evaluate((el) => el === document.activeElement));
check('сервер получил порядок', await until(async () => JSON.stringify(await serverOrder()) === JSON.stringify(now)));
await toggle(B.id).focus();
await page.keyboard.press('Alt+ArrowDown');
const now2 = await domOrder();
check('Alt + ↓ со стрелки дерева тоже работает', now2.indexOf(B.id) === now.indexOf(B.id) + 1 && await until(async () => JSON.stringify(await serverOrder()) === JSON.stringify(now2)));
const last = now2.at(-1);
await row(last).locator('[data-project-grip]').focus();
await page.keyboard.press('Alt+ArrowDown');
check('у последнего Alt + ↓ ничего не делает', JSON.stringify(await domOrder()) === JSON.stringify(now2));
await page.keyboard.press('Alt+ArrowUp');
await until(async () => (await serverOrder()).at(-2) === last);
await page.keyboard.press('Alt+ArrowDown');
await until(async () => (await serverOrder()).at(-1) === last);

console.log('\nОтказ сервера');
const before = await domOrder();
await page.route(/\/projects\/reorder/, (route) => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'office_reorder_mismatch', message: 'Список проектов устарел. Обнови страницу.' }) }));
await gripB.focus();
await page.keyboard.press('Alt+ArrowUp');
check('при отказе строка вернулась на место', await until(async () => JSON.stringify(await domOrder()) === JSON.stringify(before)));
check('показано сообщение сервера', await page.locator('.toast--error', { hasText: 'Список проектов устарел' }).count() >= 1);
await page.unroute(/\/projects\/reorder/);
check('на сервере порядок прежний', JSON.stringify(await serverOrder()) === JSON.stringify(before));

console.log('\nАнимация');
await page.emulateMedia({ reducedMotion: 'reduce' });
const dur = await toggle(T.id).locator('.icon').evaluate((el) => getComputedStyle(el).transitionDuration);
check('поворот стрелки анимируется и при prefers-reduced-motion', dur !== '0s' && parseFloat(dur) > 0, dur);
await page.emulateMedia({ reducedMotion: null });

console.log('\nТелефон');
const pctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const pp = await pctx.newPage();
watch(pp);
await login(pp, 'admin', 'admin-pass-1');
await pp.evaluate(() => localStorage.removeItem('office-home-open'));
await pp.goto(BASE + '/');
await pp.waitForLoadState('networkidle');
const pgrip = await row(T.id, pp).locator('[data-project-grip]').evaluate((el) => [getComputedStyle(el).opacity, el.getBoundingClientRect().width, el.getBoundingClientRect().height]);
check('на телефоне ручка видна всегда и не меньше 28×32', pgrip[0] === '1' && pgrip[1] >= 28 && pgrip[2] >= 32, pgrip);
const ptog = await toggle(T.id, pp).boundingBox();
check('стрелка не меньше 32 px', ptog.width >= 32 && ptog.height >= 32, ptog);
await toggle(T.id, pp).tap();
await box(T.id, pp).locator('.ptree__dir').first().waitFor();
check('касание раскрывает дерево', await box(T.id, pp).locator(`li[data-id="${sub.id}"]`).isVisible());
check('страница не шире экрана', await pp.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
await pp.screenshot({ path: `${SHOTS}/8.2-phone.png`, fullPage: true });

console.log('\nКлиент');
const cctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const cp = await cctx.newPage();
watch(cp);
await login(cp, clogin, cpass);
await cp.goto(BASE + '/');
await cp.waitForLoadState('networkidle');
check('у клиента нет ручек порядка', await cp.locator('[data-project-grip], .grip').count() === 0);
const cOrder = await cp.locator('li[data-id]').evaluateAll((els) => els.map((el) => Number(el.dataset.id)));
const ownerOrder = (await serverOrder()).filter((id) => cOrder.includes(id));
check('у клиента тот же порядок проектов', cOrder.length === 2 && JSON.stringify(cOrder) === JSON.stringify(ownerOrder), [cOrder, ownerOrder]);
await toggle(T.id, cp).click();
await box(T.id, cp).locator('.ptree__dir').first().waitFor();
check('клиент: задача и подзадача видны', await box(T.id, cp).locator(`li[data-id="${t1.id}"] li[data-id="${sub.id}"]`).isVisible());
check('клиент: скрытой и архивной нет, значков скрытия нет', await box(T.id, cp).locator(`li[data-id="${hidden.id}"], li[data-id="${gone.id}"]`).count() === 0 && await box(T.id, cp).locator('.hide-mark:visible').count() === 0);
await cp.reload();
await cp.waitForLoadState('networkidle');
check('клиент: раскрытие запомнено после обновления', await box(T.id, cp).locator(`li[data-id="${t1.id}"]`).isVisible());
await cp.keyboard.press('Tab');
await toggle(T.id, cp).focus();
await cp.keyboard.press('Alt+ArrowDown');
check('клиент: Alt + ↓ порядок не меняет', JSON.stringify(await cp.locator('li[data-id]:not(.ptree__task)').evaluateAll((els) => els.map((el) => Number(el.dataset.id)))) === JSON.stringify(cOrder));
await cp.screenshot({ path: `${SHOTS}/8.2-client.png`, fullPage: true });

check('ошибок в консоли нет', errors.length === 0, errors);
await browser.close();
summary();
