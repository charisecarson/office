// Сценарий в headless Chrome: шаг 8.5. Снятие привязки пункта чек-листа проекта к задаче: кнопка только у пункта-ссылки, нажатие,
// фокус и сообщение, повторное нажатие, отказ сервера, пункт после обновления страницы, возврат задачи кнопкой «В чек-лист проекта»,
// клавиатура, телефон, чек-листы задач и клиент (кнопки нет).
// Запуск: node tools/stand/browser-8.5.mjs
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
const node = async (parent_id, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
const list = async (node_id, title) => (await s.api('/checklists', { method: 'POST', body: { node_id, title } })).data;
const item = async (checklist_id, body) => (await s.api('/checklist-items', { method: 'POST', body: { checklist_id, ...body } })).data;
const lists = async (id) => (await s.api(`/nodes/${id}/checklists`)).data;
const itemOnServer = async (projectId, id) => (await lists(projectId)).flatMap((l) => l.items).find((i) => i.id === id);

// Проект P: чек-лист с пунктом текстом и тремя пунктами-ссылками. Проект T: задача с обычным чек-листом (кнопки быть не должно).
const P = await project(`Отвязка ${uw}`);
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const tA = await node(dir.id, `Задача А ${uw}`);
const tB = await node(dir.id, `Задача Б ${uw}`);
const tC = await node(dir.id, `Задача В ${uw}`);
const tD = await node(dir.id, `Задача Г ${uw}`);
await s.api(`/nodes/${tA.id}`, { method: 'PATCH', body: { status: 'in_progress' } });
const L = await list(P.id, 'Чек-лист проекта');
const free = await item(L.id, { text: 'Купить домен' });
const iA = await item(L.id, { task_id: tA.id });
const iB = await item(L.id, { task_id: tB.id });
const iC = await item(L.id, { task_id: tC.id });
const doneLinked = await item(L.id, { task_id: tD.id });
await s.api(`/checklist-items/${doneLinked.id}`, { method: 'PATCH', body: { done: true } });

const T = await project(`Обычный ${uw}`);
const tDir = (await s.api(`/projects/${T.id}/tree`)).data.directions[0];
const tTask = await node(tDir.id, `Задача проекта Т ${uw}`);
const tList = await list(tTask.id, 'Список задачи');
await item(tList.id, { text: 'Обычный пункт' });

const clogin = `ku${stamp.slice(-7)}`;
const cpass = `Pw-${stamp}-ok`;
await s.api('/clients', { method: 'POST', body: { login: clogin, email: `${clogin}@example.com`, name: 'Клиент Отвязки', password: cpass, projects: [P.id, T.id] } });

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
const row = (id) => page.locator(`${wrap} li[data-item="${id}"]`);
const unlinkBtn = (id) => row(id).locator('[data-item-unlink]');
const visible = (locator) => locator.evaluate((e) => !e.hidden && getComputedStyle(e).display !== 'none');
const opacity = (locator) => locator.evaluate((e) => Number(getComputedStyle(e).opacity));

console.log('Кнопка в строке');
await open(page, `/project/${P.id}/`);
check('у пункта-ссылки кнопка «Снять привязку к задаче» есть, у пункта текстом нет', await visible(unlinkBtn(iA.id)) && !(await visible(unlinkBtn(free.id))));
check('подпись кнопки называет задачу', (await unlinkBtn(iA.id).getAttribute('aria-label')) === `Снять привязку к задаче «Задача А ${uw}»` && (await unlinkBtn(iA.id).getAttribute('title')) === `Снять привязку к задаче «Задача А ${uw}»`);
check('кнопка стоит между стрелкой «Открыть задачу» и корзиной', await row(iA.id).evaluate((li) => {
  const kids = [...li.children].map((c) => (c.hasAttribute('data-item-task') ? 'task' : c.hasAttribute('data-item-unlink') ? 'unlink' : c.hasAttribute('data-item-delete') ? 'del' : ''));
  return kids.join(',').replace(/,+/g, ',').includes('task,unlink,del');
}));
check('значок кнопки — «разорванная ссылка»', (await unlinkBtn(iA.id).locator('use').getAttribute('href')) === '#i-unlink');
check('выполненный пункт-ссылка тоже с кнопкой', await visible(unlinkBtn(doneLinked.id)));
await page.mouse.move(5, 5);
check('на компьютере кнопка скрыта (прозрачна), пока строка не под курсором', (await opacity(unlinkBtn(iA.id))) === 0);
await row(iA.id).hover();
check('при наведении на строку кнопка видна', await until(async () => (await opacity(unlinkBtn(iA.id))) === 1));
check('текст длинного названия не выходит за колонку (нет горизонтальной прокрутки)', await page.evaluate(() => {
  const side = document.querySelector('.side__scroll');
  return side.scrollWidth <= side.clientWidth + 1;
}));
await page.screenshot({ path: `${SHOTS}/8.5-row.png` });

console.log('\nСнятие привязки');
await page.evaluate(() => { window.__toasts = []; });
await unlinkBtn(iA.id).click();
check('на сервере task_id пункта null, текст прежний (название задачи на момент добавления)', await until(async () => {
  const v = await itemOnServer(P.id, iA.id);
  return v && v.task_id === null && v.task_url === null && v.text === `Задача А ${uw}`;
}));
check('в строке нет стрелки на задачу и кнопки отвязки, data-task = 0', await until(async () => !(await visible(row(iA.id).locator('[data-item-task]'))) && !(await visible(unlinkBtn(iA.id))) && (await row(iA.id).getAttribute('data-task')) === '0'));
check('текст пункта на экране прежний', (await row(iA.id).locator('[data-item-text]').textContent()) === `Задача А ${uw}`);
check('фокус перешёл на кнопку правки текста этой строки', await row(iA.id).locator('[data-item-edit]').evaluate((e) => e === document.activeElement));
check('сообщение называет задачу', (await toasts(page)).some((t) => t.includes('больше не привязан к задаче') && t.includes(`«Задача А ${uw}»`)), await toasts(page));
check('сама задача на месте: статус и название прежние', await (async () => {
  const n = (await s.api(`/projects/${P.id}/tree`)).data.directions.flatMap((d) => d.tasks ?? d.children ?? []).find((t) => t.id === tA.id);
  return Boolean(n) && n.status === 'in_progress' && n.title === `Задача А ${uw}`;
})());
check('соседние пункты не тронуты: ссылки Б и В на месте', (await itemOnServer(P.id, iB.id)).task_id === tB.id && (await itemOnServer(P.id, iC.id)).task_id === tC.id);
check('порядок и отметки пунктов прежние', (await lists(P.id))[0].items.map((i) => i.id).join() === [free.id, iA.id, iB.id, iC.id, doneLinked.id].join() && (await itemOnServer(P.id, doneLinked.id)).done === true);

console.log('\nПосле обновления страницы');
await open(page, `/project/${P.id}/`);
check('пункт без привязки: нет стрелки и кнопки отвязки, у остальных они есть', !(await visible(unlinkBtn(iA.id))) && !(await visible(row(iA.id).locator('[data-item-task]'))) && await visible(unlinkBtn(iB.id)) && await visible(row(iB.id).locator('[data-item-task]')));
check('кнопка у пункта со ссылкой в разметке без hidden, у свободного с hidden', await page.evaluate(({ a, b }) => document.querySelector(`li[data-item="${a}"] [data-item-unlink]`).hidden && !document.querySelector(`li[data-item="${b}"] [data-item-unlink]`).hidden, { a: free.id, b: iB.id }));

console.log('\nВозврат задачи кнопкой «В чек-лист проекта»');
const before = (await lists(P.id))[0].items.length;
await page.locator(`li[data-id="${tA.id}"] [data-row-list]`).first().click();
check('снятая задача добавляется снова: новый пункт-ссылка, а не «уже в чек-листе»', await until(async () => (await lists(P.id))[0].items.length === before + 1) && (await lists(P.id))[0].items.at(-1).task_id === tA.id);
check('у нового пункта кнопка отвязки показана (пункт создан из шаблона)', await until(async () => visible(page.locator(`${wrap} li[data-task="${tA.id}"] [data-item-unlink]`))));
await page.locator(`li[data-id="${tA.id}"] [data-row-list]`).first().click();
check('повторное нажатие по-прежнему не создаёт дубль', (await toasts(page)).some((t) => t.includes('уже в чек-листе проекта')) && (await lists(P.id))[0].items.length === before + 1);

console.log('\nКлавиатура и двойное нажатие');
const patches = [];
page.on('request', (r) => { if (r.method() === 'PATCH' && /checklist-items/.test(r.url())) patches.push(r.url()); });
await unlinkBtn(iB.id).focus();
await page.keyboard.press('Enter');
check('Enter на сфокусированной кнопке снимает привязку', await until(async () => (await itemOnServer(P.id, iB.id)).task_id === null));
check('фокус остаётся в строке, на кнопке правки', await row(iB.id).locator('[data-item-edit]').evaluate((e) => e === document.activeElement));
patches.length = 0;
await row(iC.id).hover();
await unlinkBtn(iC.id).dblclick();
check('двойной щелчок даёт один запрос, пункт отвязан', await until(async () => (await itemOnServer(P.id, iC.id)).task_id === null) && patches.length === 1, patches.length);

console.log('\nОтказ сервера');
await page.reload();
await page.waitForLoadState('networkidle');
await page.route('**/checklist-items/**', (route) => {
  if (route.request().method() === 'PATCH') route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'office_fail', message: 'Не удалось сохранить' }) });
  else route.continue();
});
await page.evaluate(() => { window.__toasts = []; });
await row(doneLinked.id).hover();
await unlinkBtn(doneLinked.id).click();
check('при отказе пункт остаётся со ссылкой и кнопкой, показано сообщение сервера', await until(async () => (await toasts(page)).includes('Не удалось сохранить')) && await visible(unlinkBtn(doneLinked.id)) && await visible(row(doneLinked.id).locator('[data-item-task]')) && (await row(doneLinked.id).getAttribute('data-task')) === String(tD.id));
check('после отказа кнопка снова доступна', !(await unlinkBtn(doneLinked.id).isDisabled()));
check('на сервере ссылка осталась', (await itemOnServer(P.id, doneLinked.id)).task_id === tD.id);
await page.unroute('**/checklist-items/**');
await unlinkBtn(doneLinked.id).click();
check('повтор после восстановления связи проходит', await until(async () => (await itemOnServer(P.id, doneLinked.id)).task_id === null));
check('выполненный пункт после отвязки остаётся выполненным', (await itemOnServer(P.id, doneLinked.id)).done === true && await row(doneLinked.id).locator('.check').isChecked());

console.log('\nПривязку уже снял другой экран');
await page.reload();
await page.waitForLoadState('networkidle');
const iE = await item(L.id, { task_id: tD.id });
await page.reload();
await page.waitForLoadState('networkidle');
await s.api(`/checklist-items/${iE.id}`, { method: 'PATCH', body: { task_id: null } });
await row(iE.id).hover();
await unlinkBtn(iE.id).click();
check('нажатие по уже снятой ссылке не ломает строку: ответ без ошибки, кнопка и стрелка скрыты', await until(async () => !(await visible(unlinkBtn(iE.id)))) && !(await visible(row(iE.id).locator('[data-item-task]'))));

console.log('\nЧек-лист задачи');
await open(page, `/task/${tTask.id}/`);
check('у чек-листа задачи кнопки отвязки нет, связь с постом на месте', await page.locator('[data-item-unlink]').count() === 0 && await page.locator('[data-item-link], [data-item-note]').count() > 0);
await open(page, `/project/${T.id}/`);
check('в колонке проекта у чек-листов задач кнопки отвязки нет', await page.locator('[data-item-unlink]').count() === 0);

console.log('\nКанбан и информация');
for (const sub of ['board/', 'wall/']) {
  await open(page, `/project/${P.id}/${sub}`);
  const n = await page.locator(`${wrap} [data-item-unlink]`).count();
  check(`/${sub}: кнопка в блоке проекта есть у пунктов (в разметке), скрыта у свободных`, n === (await lists(P.id))[0].items.length && await page.locator(`${wrap} li[data-task="0"] [data-item-unlink]:not([hidden])`).count() === 0);
}

console.log('\nТелефон');
const pctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const pp = await pctx.newPage();
watch(pp);
await login(pp, 'admin', 'admin-pass-1');
await open(pp, `/project/${P.id}/`);
const linkedLeft = (await lists(P.id))[0].items.find((i) => i.task_id !== null);
check('на телефоне у пункта-ссылки есть кнопка, она видна без наведения, не уже 32 px, страница не шире экрана', await (async () => {
  if (!linkedLeft) return true;
  const b = pp.locator(`${wrap} li[data-item="${linkedLeft.id}"] [data-item-unlink]`);
  const box = await b.boundingBox();
  const op = await opacity(b);
  return op === 1 && box && box.width >= 32 && box.height >= 32 && await pp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
})());
await pp.screenshot({ path: `${SHOTS}/8.5-phone.png`, fullPage: true });
await pctx.close();

console.log('\nКлиент');
const cs = await new Session().login(clogin, cpass);
const html = await (await cs.raw(`/project/${P.id}/`)).text();
check('клиент: в странице проекта нет ни кнопки отвязки, ни чек-листа проекта', html.includes('<html') && !/data-item-unlink|data-project-checklist|Купить домен/.test(html));
const tHtml = await (await cs.raw(`/task/${tTask.id}/`)).text();
check('клиент: в задаче кнопки отвязки нет', !/data-item-unlink/.test(tHtml));
check('клиент: PATCH пункта проекта — 403, чек-лист проекта — 404', (await cs.api(`/checklist-items/${free.id}`, { method: 'PATCH', body: { task_id: null } })).status === 403 && (await cs.api(`/nodes/${P.id}/checklists`)).status === 404);
check('ссылка у пунктов после попытки клиента не изменилась', (await itemOnServer(P.id, iA.id)).task_id === null && (await itemOnServer(P.id, free.id)).task_id === null);

check('ошибок в консоли нет', errors.length === 0, errors);
await browser.close();
summary();
