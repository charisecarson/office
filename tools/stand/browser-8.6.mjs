// Сценарий в headless Chrome: шаг 8.6. Один чек-лист проекта при одновременном первом пункте из двух вкладок (текст и кнопка
// «В чек-лист проекта»), порядок пунктов на экране задачи (ручка-кнопка, Alt + ↑ / ↓, перетаскивание, касание с задержкой 200 мс,
// отказ сервера, новый пункт, телефон, клиент), стрелка сворачивания группы анимируется и при prefers-reduced-motion: reduce.
// Запуск: node tools/stand/browser-8.6.mjs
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

// ---------------------------------------------------------------------------------------------------------------------
console.log('Две вкладки: первый пункт одновременно');
const wrap = '[data-project-checklist]';
const tab2 = await ctx.newPage();
watch(tab2);
await watchToasts(tab2);
const bodies = [];
for (const pg of [page, tab2]) pg.on('request', (rq) => { if (rq.method() === 'POST' && /checklist-items$|checklists$/.test(rq.url().split('?')[0])) bodies.push(rq.postDataJSON()); });
const typeEnter = (pg, text) => pg.evaluate((t) => {
  const input = document.querySelector('[data-project-checklist] [data-item-add]');
  input.value = t;
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
}, text);
const pressRow = (pg, id) => pg.evaluate((i) => document.querySelector(`li[data-id="${i}"] [data-row-list]`).click(), id);
let rounds = 0;
let pagesOk = 0;
let reloadOk = 0;
for (let round = 0; round < 3; round += 1) {
  const E = await project(`Две вкладки ${round} ${uw}`);
  const eTask = await node((await dirOf(E)).id, `Задача вкладки ${round} ${uw}`);
  await open(page, `/project/${E.id}/`);
  await open(tab2, `/project/${E.id}/`);
  bodies.length = 0;
  // Раунд 0: текст и текст; раунды 1–2: текст в одной вкладке, кнопка задачи в другой.
  await Promise.all([typeEnter(page, `Из первой ${round}`), round === 0 ? typeEnter(tab2, `Из второй ${round}`) : pressRow(tab2, eTask.id)]);
  const settled = await until(async () => (await lists(E.id)).reduce((n, l) => n + l.items.length, 0) === 2);
  await page.waitForTimeout(400);
  const server = await lists(E.id);
  if (settled && server.length === 1 && server[0].items.length === 2) rounds += 1;
  const shown = await Promise.all([page, tab2].map((pg) => pg.evaluate((sel) => [...document.querySelectorAll(`${sel} > section[data-checklist]`)].map((b) => b.dataset.checklist), wrap)));
  if (shown.every((ids) => ids.length === 1 && ids[0] === String(server[0]?.id))) pagesOk += 1;
  await open(page, `/project/${E.id}/`);
  if (await page.locator(`${wrap} > section[data-checklist]`).count() === 1 && await page.locator(`${wrap} [data-items] > li`).count() === 2) reloadOk += 1;
  if (round === 0) {
    check('первый пункт уходит с node_id проекта, POST /checklists со страницы не отправляется', bodies.length === 2 && bodies.every((b) => b.node_id === E.id && !('checklist_id' in b)), bodies);
  }
}
check('3 раунда: на сервере у проекта один чек-лист и в нём оба пункта', rounds === 3, rounds);
check('в обеих вкладках один блок с номером этого чек-листа', pagesOk === 3, pagesOk);
check('после обновления страницы один блок и два пункта', reloadOk === 3, reloadOk);
const E2 = await project(`Следующий пункт ${uw}`);
await open(page, `/project/${E2.id}/`);
await typeEnter(page, 'Первый');
await until(async () => (await lists(E2.id)).length === 1);
bodies.length = 0;
await page.locator(`${wrap} [data-item-add]`).fill('Второй');
await page.keyboard.press('Enter');
await until(async () => texts((await lists(E2.id))[0]).length === 2);
check('следующие пункты идут по номеру чек-листа', bodies.length === 1 && bodies[0].checklist_id === (await lists(E2.id))[0].id && !('node_id' in bodies[0]), bodies);
check('фокус в строке ввода настоящего блока', await page.evaluate(() => document.activeElement?.matches('[data-project-checklist] section[data-checklist]:not([data-checklist="0"]) [data-item-add]')));
await tab2.close();

// ---------------------------------------------------------------------------------------------------------------------
console.log('\nЭкран задачи: порядок пунктов');
const P = await project(`Порядок задачи ${uw}`);
const T = await node((await dirOf(P)).id, `Задача с чек-листом ${uw}`);
const L1 = await list(T.id, 'Этапы');
const L2 = await list(T.id, 'Проверки');
for (const t of ['э1', 'э2', 'э3', 'э4']) await item(L1.id, t);
for (const t of ['п1', 'п2']) await item(L2.id, t);
await open(page, `/task/${T.id}/`);
const blocks = page.locator('[data-checklists] > section[data-checklist]');
const rows = (n) => blocks.nth(n).locator('[data-items] > li');
const grip = (n, i) => rows(n).nth(i).locator('[data-item-grip]');
const domTexts = (n) => rows(n).locator('[data-item-text]').allTextContents();
const order = async (n) => texts((await lists(T.id))[n]);

check('у каждого пункта ручка-кнопка, спанов-ручек нет', await page.locator('[data-checklists] li[data-item] > button.grip--btn[data-item-grip]').count() === 6 && await page.locator('[data-checklists] li[data-item] > span.grip').count() === 0);
check('подпись ручки с текстом пункта и Alt, подсказка про Alt', (await grip(0, 1).getAttribute('aria-label')) === 'Порядок пункта «э2»: Alt + ↑ / ↓' && (await grip(0, 1).getAttribute('title')).includes('Alt'));
check('ручка справа в строке, как в правой колонке проекта', await rows(0).nth(0).evaluate((li) => li.querySelector('[data-item-grip]').getBoundingClientRect().left > li.querySelector('[data-item-text]').getBoundingClientRect().left));
check('ручка видна только при наведении и фокусе', await grip(0, 0).evaluate((el) => getComputedStyle(el).opacity === '0'));
await rows(0).nth(0).hover();
check('при наведении ручка видна', await until(async () => grip(0, 0).evaluate((el) => getComputedStyle(el).opacity === '1')));

await grip(0, 2).focus();
check('ручка видна при фокусе с клавиатуры', await until(async () => grip(0, 2).evaluate((el) => getComputedStyle(el).opacity === '1')));
await page.keyboard.press('Alt+ArrowUp');
check('Alt + ↑ поднимает пункт, фокус остаётся на его ручке', (await domTexts(0)).join() === 'э1,э3,э2,э4' && await page.evaluate(() => document.activeElement?.closest('li')?.querySelector('[data-item-text]')?.textContent === 'э3' && document.activeElement.matches('[data-item-grip]')), await domTexts(0));
check('порядок сохранён на сервере', await until(async () => (await order(0)).join() === 'э1,э3,э2,э4'), await order(0));
await page.keyboard.press('Alt+ArrowUp');
await page.keyboard.press('Alt+ArrowUp');
check('Alt + ↑ на первом месте ничего не меняет', (await domTexts(0)).join() === 'э3,э1,э2,э4', await domTexts(0));
await grip(0, 3).focus();
await page.keyboard.press('Alt+ArrowDown');
check('Alt + ↓ на последнем пункте не переносит в другой чек-лист', (await domTexts(0)).join() === 'э3,э1,э2,э4' && (await domTexts(1)).join() === 'п1,п2');
await grip(1, 0).focus();
await page.keyboard.press('Alt+ArrowDown');
check('Alt + ↓ во втором чек-листе: свой порядок, первый не тронут', await until(async () => (await order(1)).join() === 'п2,п1') && (await order(0)).join() === 'э3,э1,э2,э4');
await page.keyboard.press('ArrowUp');
check('стрелка без Alt порядок не меняет', (await domTexts(1)).join() === 'п2,п1');

let reorderBody = null;
page.on('request', (rq) => { if (rq.url().includes('checklist-items/reorder')) reorderBody = rq.postDataJSON(); });
const drag = async (n, from, to) => {
  await rows(n).nth(from).hover();
  const g = await grip(n, from).boundingBox();
  const t = await rows(n).nth(to).boundingBox();
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(g.x + g.width / 2 - 4, g.y + g.height / 2 + 8, { steps: 4 });
  await page.mouse.move(t.x + t.width / 2, t.y + 4, { steps: 10 });
  await page.mouse.move(t.x + t.width / 2, t.y + 2, { steps: 6 });
  await page.waitForTimeout(300);
  await page.mouse.up();
  await page.waitForTimeout(400);
};
await drag(0, 3, 0);
check('перетаскивание мышью за ручку: последний пункт стал первым', (await domTexts(0)).join() === 'э4,э3,э1,э2', await domTexts(0));
check('на сервер ушёл полный список своего чек-листа, порядок сохранён', reorderBody?.checklist_id === L1.id && reorderBody.ids.length === 4 && await until(async () => (await order(0)).join() === 'э4,э3,э1,э2'), reorderBody);

await page.route('**/checklist-items/reorder*', (route) => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'office_stale', message: 'Список пунктов изменился. Обнови страницу.' }) }));
await grip(0, 1).focus();
await page.keyboard.press('Alt+ArrowDown');
check('отказ сервера: пункт возвращается, сообщение сервера показано', await until(async () => (await domTexts(0)).join() === 'э4,э3,э1,э2') && (await toasts(page)).some((t) => t.includes('Список пунктов изменился')), await domTexts(0));
await page.unroute('**/checklist-items/reorder*');

await blocks.nth(0).locator('[data-item-add]').fill('новый');
await page.keyboard.press('Enter');
check('новый пункт из шаблона с ручкой-кнопкой и подписью', await until(async () => (await rows(0).count()) === 5) && (await grip(0, 4).getAttribute('aria-label')) === 'Порядок пункта «новый»: Alt + ↑ / ↓');
await grip(0, 4).focus();
await page.keyboard.press('Alt+ArrowUp');
check('Alt + ↑ у нового пункта работает и сохраняется', await until(async () => (await order(0)).join() === 'э4,э3,э1,новый,э2'), await order(0));
await rows(0).nth(0).hover();
await rows(0).nth(0).locator('[data-item-edit]').click();
await rows(0).nth(0).locator('input.input').fill('э4 правка');
await page.keyboard.press('Enter');
check('после правки текста подпись ручки обновлена', await until(async () => (await grip(0, 0).getAttribute('aria-label')) === 'Порядок пункта «э4 правка»: Alt + ↑ / ↓'));
check('связь с постом у пункта на месте (кнопка «Связать с постом»)', await rows(0).nth(0).locator('[data-item-link]').count() === 1);
await rows(0).nth(1).locator('label').click();
check('отметка пункта работает', await until(async () => (await lists(T.id))[0].items[1].done === true));

const touchDrag = (hold) => page.evaluate(async (wait) => {
  const rowsEl = document.querySelectorAll('[data-checklists] section[data-checklist] [data-items]')[1].children;
  const g = rowsEl[0].querySelector('[data-item-grip]');
  const box = g.getBoundingClientRect();
  const last = rowsEl[rowsEl.length - 1].getBoundingClientRect();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const ev = (type, cx, cy) => new PointerEvent(type, { pointerType: 'touch', pointerId: 7, isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: cx, clientY: cy, bubbles: true, cancelable: true, composed: true });
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  g.dispatchEvent(ev('pointerdown', x, y));
  await sleep(wait);
  for (let i = 1; i <= 14; i += 1) {
    const cy = y + ((last.bottom - 3 - y) * i) / 14;
    (document.elementFromPoint(x, cy) ?? document).dispatchEvent(ev('pointermove', x, cy));
    document.dispatchEvent(ev('pointermove', x, cy));
    await sleep(25);
  }
  await sleep(250);
  document.dispatchEvent(ev('pointerup', x, last.bottom - 3));
  await sleep(400);
  return [...rowsEl].map((n) => n.querySelector('[data-item-text]').textContent);
}, hold);
const quick = await touchDrag(60);
check('касание короче 200 мс порядок не меняет', quick.join() === 'п2,п1', quick);
const held = await touchDrag(350);
check('касание дольше 200 мс перетаскивает пункт и порядок сохраняется', held.join() === 'п1,п2' && await until(async () => (await order(1)).join() === 'п1,п2'), held);

await open(page, `/task/${T.id}/`);
check('после обновления страницы порядок тот же', (await domTexts(0)).join() === 'э4 правка,э3,э1,новый,э2' && (await domTexts(1)).join() === 'п1,п2', await domTexts(0));
const T2 = await node((await dirOf(P)).id, `Пустая задача ${uw}`);
await open(page, `/task/${T2.id}/`);
await page.locator('[data-list-create]').click();
await page.locator('dialog[open] input').fill('Новый список');
await page.locator('dialog[open] button', { hasText: 'Создать' }).click();
await until(async () => (await lists(T2.id)).length === 1);
for (const t of ['н1', 'н2']) {
  await page.locator('[data-checklists] [data-item-add]').fill(t);
  await page.keyboard.press('Enter');
  await until(async () => (await lists(T2.id))[0].items.some((i) => i.text === t));
}
await page.locator('[data-checklists] [data-items] > li').nth(1).locator('[data-item-grip]').focus();
await page.keyboard.press('Alt+ArrowUp');
check('новый чек-лист из пустого блока: Alt + ↑ работает', await until(async () => texts((await lists(T2.id))[0]).join() === 'н2,н1'));
await open(page, `/task/${T.id}/`);
await page.screenshot({ path: `${SHOTS}/8.6-task-1440.png`, fullPage: true });

console.log('\nТелефон');
const pctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const pp = await pctx.newPage();
watch(pp);
await login(pp, 'admin', 'admin-pass-1');
await open(pp, `/task/${T.id}/`);
await pp.locator('[data-view-switch] input[value="checklist"]').evaluate((el) => el.click());
const pgrip = pp.locator('[data-checklists] [data-item-grip]').first();
check('на телефоне ручка видна без наведения, не меньше 28 × 32, страница не шире экрана', await pgrip.isVisible() && await pgrip.evaluate((el) => getComputedStyle(el).opacity === '1' && el.getBoundingClientRect().width >= 28 && el.getBoundingClientRect().height >= 32) && await pp.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
check('на телефоне пустой блок «Создать чек-лист» скрыт, когда чек-листы есть', await pp.locator('[data-checklist-empty]').isHidden() && await pp.locator('[data-list-create]').isHidden());
await pp.screenshot({ path: `${SHOTS}/8.6-task-phone.png`, fullPage: true });
await pctx.close();

console.log('\nКлиент');
const clogin = `ks${stamp.slice(-7)}`;
const cpass = `Pw-${stamp}-ok`;
await s.api('/clients', { method: 'POST', body: { login: clogin, email: `${clogin}@example.com`, name: 'Клиент порядка', password: cpass, projects: [P.id] } });
const cs = await new Session().login(clogin, cpass);
const taskHtml = await (await cs.raw(`/task/${T.id}/`)).text();
check('клиент: экран задачи с чек-листом открыт, ручек порядка и строки добавления нет', taskHtml.includes('э3') && !/data-item-grip|data-item-add|class="grip/.test(taskHtml));
check('клиент: порядок и новый пункт по REST — 403', (await cs.api('/checklist-items/reorder', { method: 'POST', body: { checklist_id: L1.id, ids: (await lists(T.id))[0].items.map((i) => i.id) } })).status === 403 && (await cs.api('/checklist-items', { method: 'POST', body: { node_id: P.id, text: 'x' } })).status === 403);
check('порядок у сервера не изменился', (await order(0)).join() === 'э4 правка,э3,э1,новый,э2');

// ---------------------------------------------------------------------------------------------------------------------
console.log('\nАнимация при prefers-reduced-motion: reduce');
const mctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const mp = await mctx.newPage();
watch(mp);
await login(mp, 'admin', 'admin-pass-1');
await mp.emulateMedia({ reducedMotion: 'reduce' });
await open(mp, `/project/${P.id}/`);
check('браузер сообщает prefers-reduced-motion: reduce', await mp.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches));
check('в стилях страницы нет правил prefers-reduced-motion', await mp.evaluate(() => {
  const walk = (rules) => [...rules].some((r) => (r.media && /reduced-motion/.test(r.media.mediaText)) || (r.cssRules && walk(r.cssRules)));
  return ![...document.styleSheets].some((sh) => { try { return walk(sh.cssRules); } catch { return false; } });
}));
const toggle = mp.locator('[data-dir-toggle]').first();
const arrow = toggle.locator('.icon');
check('у стрелки сворачивания задан переход transform', await arrow.evaluate((el) => { const c = getComputedStyle(el); return /transform|all/.test(c.transitionProperty) && parseFloat(c.transitionDuration) > 0; }), await arrow.evaluate((el) => [getComputedStyle(el).transitionProperty, getComputedStyle(el).transitionDuration]));
await toggle.click();
const running = await arrow.evaluate((el) => el.getAnimations().map((a) => a.transitionProperty ?? a.constructor.name));
check('после нажатия стрелка поворачивается анимацией (CSS-переход идёт)', running.includes('transform'), running);
const mid = await arrow.evaluate((el) => getComputedStyle(el).transform);
await mp.waitForTimeout(600);
const end = await arrow.evaluate((el) => getComputedStyle(el).transform);
check('к концу перехода стрелка повёрнута на −90°, по пути было промежуточное положение', /matrix\((-?0(\.0+)?|[-0-9.e]+), -1, 1, (-?0(\.0+)?|[-0-9.e]+), 0, 0\)/.test(end) && mid !== end, [mid, end]);
check('группа свёрнута', await toggle.getAttribute('aria-expanded') === 'false');
await toggle.click();
await mp.waitForTimeout(400);
check('развёрнута обратно', await toggle.getAttribute('aria-expanded') === 'true');
await mctx.close();

check('ошибок в консоли нет', errors.length === 0, errors);
await browser.close();
summary();
