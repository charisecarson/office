// Сценарий в headless Chrome: шаг 8.4. Чек-лист проекта в правой колонке (блок над «Заметками», пустой блок и создание чек-листа
// при первом пункте, гонка двух запросов, кнопка «В чек-лист проекта» в строке задачи, правка и порядок пунктов, несколько
// чек-листов, удаление последнего), порядок пунктов в чек-листах задач на главной и в проекте (перетаскивание, Alt + ↑ / ↓,
// касание с задержкой 200 мс, отказ сервера), канбан и информация, телефон, клиент (ни разметки, ни данных).
// Запуск: node tools/stand/browser-8.4.mjs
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
const project = async (title) => (await s.api('/projects', { method: 'POST', body: { title, group_id: G } })).data;
const dirOf = async (p) => (await s.api(`/projects/${p.id}/tree`)).data.directions[0];
const node = async (parent_id, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
const list = async (node_id, title) => (await s.api('/checklists', { method: 'POST', body: { node_id, title } })).data;
const item = async (checklist_id, text) => (await s.api('/checklist-items', { method: 'POST', body: { checklist_id, text } })).data;
const lists = async (id) => (await s.api(`/nodes/${id}/checklists`)).data;
const texts = (l) => l.items.map((i) => i.text);

// Проект P: задача в работе с двумя чек-листами (колонка). Q: пустой, для создания чек-листа. R: два чек-листа проекта.
const P = await project(`Колонка ${uw}`);
const pDir = await dirOf(P);
const tA = await node(pDir.id, `Задача в работе ${uw}`);
await s.api(`/nodes/${tA.id}`, { method: 'PATCH', body: { status: 'in_progress' } });
const L1 = await list(tA.id, 'Первый');
const L2 = await list(tA.id, 'Второй');
const a = [];
for (const t of ['а1', 'а2', 'а3']) a.push(await item(L1.id, t));
const b = [];
for (const t of ['б1', 'б2']) b.push(await item(L2.id, t));

const Q = await project(`Пустой ${uw}`);
const qDir = await dirOf(Q);
const qa = await node(qDir.id, `Первая ${uw}`);
const qb = await node(qDir.id, `Вторая ${uw}`);
const qs = await node(qb.id, `Подзадача ${uw}`);

const R = await project(`Два списка ${uw}`);
const R1 = await list(R.id, 'Запуск');
const R2 = await list(R.id, 'После запуска');
const r = [];
for (const t of ['р1', 'р2', 'р3']) r.push(await item(R1.id, t));
await item(R2.id, 'с1');

const clogin = `kc${stamp.slice(-7)}`;
const cpass = `Pw-${stamp}-ok`;
await s.api('/clients', { method: 'POST', body: { login: clogin, email: `${clogin}@example.com`, name: 'Клиент Списка', password: cpass, projects: [P.id, R.id] } });

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const watch = (pg) => {
  pg.on('pageerror', (e) => errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/status of 50[03]|status of 409|net::ERR_FAILED/.test(m.text())) errors.push(m.text()); });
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
const watchToasts = (pg) => pg.addInitScript(() => {
  window.__toasts = [];
  new MutationObserver((rows) => rows.forEach((r) => r.addedNodes.forEach((n) => { if (n.classList?.contains('toast')) window.__toasts.push(n.textContent); }))).observe(document, { childList: true, subtree: true });
});
const toasts = (pg) => pg.evaluate(() => window.__toasts ?? []);
const open = async (pg, path) => {
  await pg.goto(BASE + path);
  await pg.waitForLoadState('networkidle');
};

const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await ctx.newPage();
watch(page);
await watchToasts(page);
await login(page, 'admin', 'admin-pass-1');

const wrap = '[data-project-checklist]';
const blocks = () => page.locator(`${wrap} > section[data-checklist]`);
const items = (block) => block.locator('[data-items] > li');
const itemTexts = async (block) => (await items(block).locator('[data-item-text]').allTextContents());
const rowButton = (id) => page.locator(`li[data-id="${id}"] [data-row-list]`).first();

console.log('Пустой блок проекта');
await open(page, `/project/${Q.id}/`);
check('блок «Чек-лист проекта» стоит в правой колонке первым, над «Заметками»', await page.evaluate((sel) => {
  const scroll = document.querySelector('.side__scroll');
  const block = document.querySelector(sel);
  const notes = document.querySelector('[data-project-notes]');
  return scroll.firstElementChild === block && block.getBoundingClientRect().top < notes.getBoundingClientRect().top;
}, wrap));
check('у проекта без чек-листа: заголовок «Чек-лист проекта», строка добавления, меню скрыто, пунктов нет', await blocks().count() === 1 && (await blocks().first().locator('[data-list-title]').textContent()) === 'Чек-лист проекта' && await blocks().first().locator('[data-item-add]').isVisible() && await blocks().first().locator('details.menu').isHidden() && await items(blocks().first()).count() === 0 && (await blocks().first().getAttribute('data-checklist')) === '0');
check('на сервере чек-листа у проекта нет (показан только пустой блок)', (await lists(Q.id)).length === 0);
check('у строки задачи кнопка «В чек-лист проекта», у подзадачи тоже', await rowButton(qa.id).getAttribute('aria-label') === `В чек-лист проекта: ${qa.title}` && await rowButton(qs.id).count() === 1);

console.log('\nГонка: пункт текстом и задача одновременно');
await page.evaluate(({ id }) => {
  const input = document.querySelector('[data-project-checklist] [data-item-add]');
  input.value = 'Купить домен';
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  const button = document.querySelector(`li[data-id="${id}"] [data-row-list]`);
  button.click();
  button.click();
}, { id: qa.id });
check('в блоке два пункта', await until(async () => (await items(blocks().first()).count()) === 2));
await page.waitForTimeout(300);
const afterRace = await lists(Q.id);
check('на сервере один чек-лист «Чек-лист проекта» и в нём два пункта в порядке нажатий, задача один раз', afterRace.length === 1 && afterRace[0].title === 'Чек-лист проекта' && JSON.stringify(texts(afterRace[0])) === JSON.stringify(['Купить домен', qa.title]), afterRace);
check('пункт-ссылка: task_id у задачи, у текстового нет', afterRace[0].items[1].task_id === qa.id && afterRace[0].items[0].task_id === null);
check('пустой блок заменён настоящим: номер чек-листа, меню видно', await blocks().count() === 1 && (await blocks().first().getAttribute('data-checklist')) === String(afterRace[0].id) && await blocks().first().locator('details.menu').isVisible());
check('у пункта-задачи ссылка на задачу, у текстового скрыта', (await items(blocks().first()).nth(1).locator('[data-item-task]').getAttribute('href')).endsWith(`/task/${qa.id}/`) && await items(blocks().first()).nth(0).locator('[data-item-task]').isHidden());
check('сообщение об одной добавленной задаче и о повторе', (await toasts(page)).some((t) => t.includes(`Добавлено в чек-лист проекта: «${qa.title}»`)) && (await toasts(page)).some((t) => t.includes('уже в чек-листе проекта')), await toasts(page));
check('прогресс «0 из 2»', (await blocks().first().locator('[data-list-meta]').textContent()) === '0 из 2');

console.log('\nКнопка в строке задачи');
await rowButton(qb.id).click();
check('задача с подзадачами добавлена пунктом, её строка при этом не раскрылась', await until(async () => (await items(blocks().first()).count()) === 3) && (await lists(Q.id))[0].items[2].task_id === qb.id && await page.locator(`li[data-id="${qb.id}"] > details`).evaluate((d) => !d.open));
await page.locator(`li[data-id="${qb.id}"] > details`).evaluate((d) => { d.open = true; });
await rowButton(qs.id).click();
check('подзадача добавлена пунктом', await until(async () => (await items(blocks().first()).count()) === 4) && (await lists(Q.id))[0].items[3].task_id === qs.id);
await rowButton(qa.id).click();
await page.waitForTimeout(300);
check('та же задача второй раз не добавляется', (await lists(Q.id))[0].items.length === 4 && await items(blocks().first()).count() === 4);
await page.screenshot({ path: `${SHOTS}/8.4-project-1440.png`, fullPage: true });

console.log('\nПравка пунктов');
const b0 = blocks().first();
await items(b0).nth(0).locator('label').click();
check('отметка пункта сохраняется, прогресс «1 из 4»', await until(async () => (await lists(Q.id))[0].items[0].done === true) && (await b0.locator('[data-list-meta]').textContent()) === '1 из 4');
await items(b0).nth(0).hover();
await items(b0).nth(0).locator('[data-item-edit]').click();
await items(b0).nth(0).locator('input.input').fill('Купить домен и почту');
await page.keyboard.press('Enter');
check('текст пункта правится на месте и сохраняется, подпись ручки обновлена', await until(async () => (await lists(Q.id))[0].items[0].text === 'Купить домен и почту') && await until(async () => (await items(b0).nth(0).locator('[data-item-grip]').getAttribute('aria-label')).includes('Купить домен и почту')));
check('текст пункта-задачи правится отдельно от названия задачи', await (async () => {
  await items(b0).nth(1).hover();
  await items(b0).nth(1).locator('[data-item-edit]').click();
  await items(b0).nth(1).locator('input.input').fill('Моё название');
  await page.keyboard.press('Enter');
  const ok = await until(async () => (await lists(Q.id))[0].items[1].text === 'Моё название');
  const tree = (await s.api(`/projects/${Q.id}/tree`)).data.directions[0].children;
  return ok && tree.find((t) => t.id === qa.id).title === qa.title && (await lists(Q.id))[0].items[1].task_id === qa.id;
})());
for (const left of [3, 2]) {
  await items(b0).nth(2).hover();
  await items(b0).nth(2).locator('[data-item-delete]').click();
  await until(async () => (await lists(Q.id))[0].items.length === left);
}
check('удаление пунктов', (await lists(Q.id))[0].items.length === 2 && await items(b0).count() === 2 && (await b0.locator('[data-list-meta]').textContent()) === '1 из 2');

console.log('\nПорядок пунктов в блоке проекта');
for (const t of ['третий', 'четвёртый']) {
  await b0.locator('[data-item-add]').fill(t);
  await page.keyboard.press('Enter');
  await until(async () => (await lists(Q.id))[0].items.length === 2 + (t === 'третий' ? 1 : 2));
}
const qOrder = async () => texts((await lists(Q.id))[0]);
const domTexts = () => itemTexts(blocks().first());
check('четыре пункта на экране и на сервере', (await qOrder()).length === 4 && (await domTexts()).length === 4, await qOrder());
const startOrder = await qOrder();
const gripOf = (n) => items(blocks().first()).nth(n).locator('[data-item-grip]');
await items(blocks().first()).nth(3).hover();
await gripOf(3).focus();
await page.keyboard.press('Alt+ArrowUp');
const expectUp = [startOrder[0], startOrder[1], startOrder[3], startOrder[2]];
check('Alt + ↑ поднимает пункт, фокус остаётся на ручке', JSON.stringify(await domTexts()) === JSON.stringify(expectUp) && await page.evaluate(() => document.activeElement?.matches('[data-item-grip]')), await domTexts());
check('порядок сохранён на сервере', await until(async () => JSON.stringify(await qOrder()) === JSON.stringify(expectUp)), await qOrder());
await gripOf(2).focus();
await page.keyboard.press('Alt+ArrowDown');
await page.keyboard.press('Alt+ArrowDown');
check('Alt + ↓ опускает пункт, на последнем месте он остаётся', JSON.stringify(await domTexts()) === JSON.stringify(startOrder), await domTexts());
await gripOf(0).focus();
await page.keyboard.press('Alt+ArrowUp');
check('Alt + ↑ на первом пункте ничего не меняет', (await domTexts())[0] === startOrder[0]);
await page.waitForTimeout(400);
const drag = async (from, to) => {
  const g = await gripOf(from).boundingBox();
  const t = await items(blocks().first()).nth(to).boundingBox();
  await items(blocks().first()).nth(from).hover();
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(g.x + g.width / 2 - 4, g.y + g.height / 2 + 8, { steps: 4 });
  await page.mouse.move(t.x + t.width / 2, t.y + 4, { steps: 10 });
  await page.mouse.move(t.x + t.width / 2, t.y + 2, { steps: 6 });
  await page.waitForTimeout(300);
  await page.mouse.up();
  await page.waitForTimeout(400);
};
const before = await domTexts();
await drag(3, 0);
const dragged = await domTexts();
check('перетаскивание за ручку: последний пункт стал первым', dragged[0] === before[3] && dragged.length === 4, dragged);
check('порядок после перетаскивания сохранён на сервере', await until(async () => JSON.stringify(await qOrder()) === JSON.stringify(dragged)), await qOrder());
check('ручка — кнопка с подписью и подсказкой про Alt', await gripOf(0).evaluate((el) => el.tagName === 'BUTTON' && el.getAttribute('aria-label').includes('Alt') && el.title.includes('Alt')));

console.log('\nОтказ сервера при перестановке');
await page.route('**/checklist-items/reorder*', (route) => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'office_stale', message: 'Список пунктов изменился. Обнови страницу.' }) }));
const keep = await domTexts();
await gripOf(1).focus();
await page.keyboard.press('Alt+ArrowDown');
check('при отказе пункт возвращается на место и показано сообщение сервера', await until(async () => JSON.stringify(await domTexts()) === JSON.stringify(keep)) && (await toasts(page)).some((t) => t.includes('Список пунктов изменился')), await domTexts());
await page.unroute('**/checklist-items/reorder*');

console.log('\nУдаление последнего чек-листа');
await blocks().first().locator('details.menu > summary').click();
await blocks().first().locator('[data-list-delete]').click();
await page.locator('dialog[open] button', { hasText: 'Удалить' }).click();
check('блок снова пустой, на сервере чек-листов нет', await until(async () => (await lists(Q.id)).length === 0) && await blocks().count() === 1 && (await blocks().first().getAttribute('data-checklist')) === '0' && await blocks().first().locator('details.menu').isHidden());
await blocks().first().locator('[data-item-add]').fill('Опять первый');
await page.keyboard.press('Enter');
check('первый пункт снова создаёт чек-лист', await until(async () => { const l = await lists(Q.id); return l.length === 1 && texts(l[0]).join() === 'Опять первый'; }));

console.log('\nЧек-лист создан в другой вкладке');
await open(page, `/project/${Q.id}/`);
await s.api(`/checklists/${(await lists(Q.id))[0].id}`, { method: 'DELETE' });
await open(page, `/project/${Q.id}/`);
const stale = await ctx.newPage();
watch(stale);
await stale.goto(BASE + `/project/${Q.id}/`);
await stale.waitForLoadState('networkidle');
await list(Q.id, 'Из другой вкладки').then(async (l) => item(l.id, 'уже здесь'));
await stale.locator(`${wrap} [data-item-add]`).fill('новый');
await stale.keyboard.press('Enter');
await until(async () => (await lists(Q.id)).length >= 1 && (await lists(Q.id))[0].items.length === 2);
const merged = await lists(Q.id);
check('устаревшая страница подхватила существующий чек-лист, второй не создан', merged.length === 1 && merged[0].title === 'Из другой вкладки' && texts(merged[0]).join() === 'уже здесь,новый', merged);
check('на устаревшей странице видны оба пункта', await stale.locator(`${wrap} [data-items] > li`).count() === 2);
await stale.close();

console.log('\nНесколько чек-листов проекта');
await open(page, `/project/${R.id}/`);
check('оба чек-листа над «Заметками», по порядку, с пунктами', await blocks().count() === 2 && (await blocks().nth(0).locator('[data-list-title]').textContent()) === 'Запуск' && (await blocks().nth(1).locator('[data-list-title]').textContent()) === 'После запуска' && (await itemTexts(blocks().nth(0))).join() === 'р1,р2,р3');
check('пустого блока рядом с настоящими нет', await page.locator(`${wrap} [data-checklist="0"]`).count() === 0);
let reorderBody = null;
page.on('request', (rq) => { if (rq.url().includes('checklist-items/reorder')) reorderBody = rq.postDataJSON(); });
await blocks().nth(0).locator('[data-items] > li').nth(2).hover();
await blocks().nth(0).locator('[data-items] > li').nth(2).locator('[data-item-grip]').focus();
await page.keyboard.press('Alt+ArrowUp');
await until(async () => reorderBody !== null);
check('на сервер уходит только пункты своего чек-листа', reorderBody.checklist_id === R1.id && JSON.stringify(reorderBody.ids) === JSON.stringify([r[0].id, r[2].id, r[1].id]), reorderBody);
await page.screenshot({ path: `${SHOTS}/8.4-project-two-lists.png`, fullPage: true });

console.log('\nКолонка: чек-листы задач в проекте');
await open(page, `/project/${P.id}/`);
await page.locator('[data-column-checklists] details').first().evaluate((d) => { d.open = true; });
const cols = page.locator(`li[data-task="${tA.id}"] ul[data-col-items]`);
check('у задачи по списку на каждый чек-лист, у каждого свой номер', await cols.count() === 2 && (await cols.nth(0).getAttribute('data-checklist')) === String(L1.id) && (await cols.nth(1).getAttribute('data-checklist')) === String(L2.id));
check('названия чек-листов показаны, когда их несколько', (await page.locator(`li[data-task="${tA.id}"] .tnode__list`).allTextContents()).join() === 'Первый,Второй');
check('в колонке нет блока проекта в списке задач: чек-лист проекта отдельно, над заметками', await page.locator(`[data-column-checklists] ${wrap}`).count() === 0);
const colGrip = (list, n) => cols.nth(list).locator('li[data-item]').nth(n).locator('[data-item-grip]');
const colTexts = async (n) => cols.nth(n).locator('li[data-item] label').allTextContents();
check('у каждого пункта ручка-кнопка', await cols.nth(0).locator('li[data-item] > button[data-item-grip]').count() === 3 && await cols.nth(1).locator('li[data-item] > button[data-item-grip]').count() === 2);
await cols.nth(0).locator('li[data-item]').nth(2).hover();
await colGrip(0, 2).focus();
await page.keyboard.press('Alt+ArrowUp');
check('Alt + ↑ в колонке меняет порядок внутри чек-листа', (await colTexts(0)).join() === 'а1,а3,а2' && (await colTexts(1)).join() === 'б1,б2', await colTexts(0));
check('порядок сохранён на сервере, второй чек-лист не тронут', await until(async () => { const l = await lists(tA.id); return texts(l[0]).join() === 'а1,а3,а2' && texts(l[1]).join() === 'б1,б2'; }));
await colGrip(1, 1).focus();
await page.keyboard.press('Alt+ArrowDown');
check('Alt + ↓ на последнем пункте колонки ничего не меняет', (await colTexts(1)).join() === 'б1,б2');
const colDrag = async (n, from, to) => {
  await cols.nth(n).locator('li[data-item]').nth(from).hover();
  const g = await colGrip(n, from).boundingBox();
  const t = await cols.nth(n).locator('li[data-item]').nth(to).boundingBox();
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(g.x + g.width / 2 - 4, g.y + g.height / 2 + 8, { steps: 4 });
  await page.mouse.move(t.x + t.width / 2, t.y + 4, { steps: 10 });
  await page.mouse.move(t.x + t.width / 2, t.y + 2, { steps: 6 });
  await page.waitForTimeout(300);
  await page.mouse.up();
  await page.waitForTimeout(400);
};
await colDrag(0, 2, 0);
check('перетаскивание в колонке: пункт стал первым и сохранён на сервере', (await colTexts(0)).join() === 'а2,а1,а3' && await until(async () => texts((await lists(tA.id))[0]).join() === 'а2,а1,а3'), await colTexts(0));
check('перенос в другой чек-лист невозможен: пункты второго списка на месте', (await colTexts(1)).join() === 'б1,б2');
await page.locator(`li[data-task="${tA.id}"] li[data-item] label`).first().click();
check('отметка пункта в колонке по-прежнему работает', await until(async () => (await lists(tA.id))[0].items[0].done === true));
await page.route('**/checklist-items/reorder*', (route) => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'office_stale', message: 'Список пунктов изменился. Обнови страницу.' }) }));
await colGrip(1, 0).focus();
await page.keyboard.press('Alt+ArrowDown');
check('отказ сервера в колонке: пункт возвращается', await until(async () => (await colTexts(1)).join() === 'б1,б2'));
await page.unroute('**/checklist-items/reorder*');
await page.screenshot({ path: `${SHOTS}/8.4-column.png`, fullPage: true });

console.log('\nГлавная');
await open(page, '/');
await page.locator(`li[data-task="${tA.id}"] > details`).evaluate((d) => { d.open = true; });
const hcols = page.locator(`li[data-task="${tA.id}"] ul[data-col-items]`);
check('на главной у задачи «В работе» те же списки и ручки', await hcols.count() === 2 && await hcols.locator('[data-item-grip]').count() === 5);
const before2 = (await lists(tA.id))[1];
await hcols.nth(1).locator('li[data-item]').nth(1).hover();
await hcols.nth(1).locator('li[data-item]').nth(1).locator('[data-item-grip]').focus();
await page.keyboard.press('Alt+ArrowUp');
check('Alt + ↑ на главной: порядок меняется и сохраняется', await until(async () => texts((await lists(tA.id))[1]).join() === 'б2,б1') && texts(before2).join() === 'б1,б2');
check('чек-листа проекта на главной нет', await page.locator(wrap).count() === 0);

console.log('\nКасание: задержка 200 мс');
// Касание — события указателя типа touch (задержка действует только на них): удержание меньше 200 мс порядок не меняет, дольше — тянет пункт.
await open(page, `/project/${R.id}/`);
const touchDrag = (wait) => page.evaluate(async (hold) => {
  const rows = document.querySelectorAll('[data-project-checklist] section[data-checklist] [data-items]')[0].children;
  const grip = rows[0].querySelector('[data-item-grip]');
  const g = grip.getBoundingClientRect();
  const last = rows[rows.length - 1].getBoundingClientRect();
  const x = g.x + g.width / 2;
  const y = g.y + g.height / 2;
  const ev = (type, cx, cy) => new PointerEvent(type, { pointerType: 'touch', pointerId: 7, isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: cx, clientY: cy, bubbles: true, cancelable: true, composed: true });
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  grip.dispatchEvent(ev('pointerdown', x, y));
  await sleep(hold);
  for (let i = 1; i <= 14; i += 1) {
    const cy = y + ((last.bottom - 3 - y) * i) / 14;
    (document.elementFromPoint(x, cy) ?? document).dispatchEvent(ev('pointermove', x, cy));
    document.dispatchEvent(ev('pointermove', x, cy));
    await sleep(25);
  }
  await sleep(250);
  document.dispatchEvent(ev('pointerup', x, last.bottom - 3));
  await sleep(400);
  return [...rows].map((n) => n.querySelector('[data-item-text]').textContent);
}, wait);
const quick = await touchDrag(60);
check('касание короче 200 мс порядок не меняет', quick.join() === 'р1,р3,р2', quick);
const held = await touchDrag(350);
check('касание, удержанное дольше 200 мс, перетаскивает пункт', held[0] !== 'р1' && held.length === 3, held);
check('после касания порядок сохранён на сервере', await until(async () => texts((await lists(R.id))[0]).join() === held.join()), held);

console.log('\nКанбан и информация');
await open(page, `/project/${P.id}/board/`);
check('на канбане блок проекта есть в колонке (она свёрнута, открывается кнопкой)', await page.locator(wrap).count() === 1 && await page.locator('.side--toggle').count() === 1);
await page.locator('[data-side-toggle]').click();
check('после открытия колонки блок виден и первым', await page.locator(`${wrap} [data-item-add]`).isVisible() && await page.evaluate((sel) => document.querySelector('.side__scroll').firstElementChild === document.querySelector(sel), wrap));
await page.locator(`${wrap} [data-item-add]`).fill('С канбана');
await page.keyboard.press('Enter');
check('с канбана пункт добавляется и чек-лист создаётся один раз', await until(async () => { const l = await lists(P.id); return l.length === 1 && texts(l[0]).join() === 'С канбана'; }));
await open(page, `/project/${P.id}/wall/`);
check('на информации блок есть, с пунктом, созданным на канбане', await page.locator(`${wrap} [data-items] > li`).count() === 1);

console.log('\nТелефон');
const pctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const pp = await pctx.newPage();
watch(pp);
await login(pp, 'admin', 'admin-pass-1');
await open(pp, `/project/${Q.id}/`);
check('на телефоне блок проекта, кнопка в строке и ручки видны, страница не шире экрана', await pp.locator(wrap).isVisible() && await pp.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && await pp.locator('[data-row-list]').first().evaluate((el) => getComputedStyle(el).opacity === '1'));
await pp.screenshot({ path: `${SHOTS}/8.4-phone.png`, fullPage: true });
await pctx.close();

console.log('\nКлиент');
const cs = await new Session().login(clogin, cpass);
const projectHtml = await (await cs.raw(`/project/${P.id}/`)).text();
check('клиент: экран проекта открыт, но чек-листа проекта нет ни в разметке, ни в данных', projectHtml.includes('<html') && !/data-project-checklist|Чек-лист проекта|data-row-list|data-item-grip/.test(projectHtml));
const rHtml = await (await cs.raw(`/project/${R.id}/`)).text();
check('клиент: у проекта с двумя чек-листами их названий нет в странице', !rHtml.includes('После запуска') && !rHtml.includes('р1'));
for (const sub of ['board/', 'wall/']) {
  const res = await cs.raw(`/project/${P.id}/${sub}`);
  const body = res.status === 200 ? await res.text() : '';
  check(`клиент: /${sub} не отдаёт блок`, !/data-project-checklist|Чек-лист проекта|data-item-grip/.test(body), res.status);
}
const home = await (await cs.raw('/')).text();
check('клиент: на главной нет ручек порядка пунктов и кнопок', !/data-item-grip|data-row-list/.test(home));
check('клиент: чек-лист проекта по REST — 404, чужой запрос на запись — 403', (await cs.api(`/nodes/${R.id}/checklists`)).status === 404 && (await cs.api('/checklist-items/reorder', { method: 'POST', body: { checklist_id: R1.id, ids: [] } })).status === 403);

check('ошибок в консоли нет', errors.length === 0, errors);
await browser.close();
summary();
