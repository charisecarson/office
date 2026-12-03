// Сценарий в headless Chrome: клиентский доступ шага 5.1. Владелица: блок «Клиенты» в настройках, переключатель «виден клиенту».
// Клиент: главная, проект, задача, поиск на 1920, 1366 и 390 px, без элементов правки и без горизонтальной прокрутки.
// Запуск: node tools/stand/browser-5.1.mjs. Снимки экранов кладёт в SHOTS (по умолчанию /tmp/shots).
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
const P = (await s.api('/projects', { method: 'POST', body: { title: `Сайт клиники ${uw}`, group_id: groups[0].id } })).data;
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const mk = async (parent_id, title, extra) => {
  const node = (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
  if (extra) await s.api(`/nodes/${node.id}`, { method: 'PATCH', body: extra });
  return node;
};
const note = async (node_id, title, html, visible) => {
  const n = (await s.api('/notes', { method: 'POST', body: { node_id, title, content_html: html, content_md: html.replace(/<[^>]+>/g, '') } })).data;
  if (typeof visible === 'boolean') await s.api(`/notes/${n.id}`, { method: 'PATCH', body: { client_visible: visible } });
  return n;
};
const task = await mk(dir.id, `Страницы услуг ${uw}`, { status: 'in_progress', flag: 'urgent' });
const sub1 = await mk(task.id, 'Макет главной', { status: 'done' });
await mk(task.id, 'Тексты для врачей');
await mk(dir.id, 'Форма записи', { status: 'paused' });
const nVisible = await note(task.id, 'Что согласовать', `<p>Макет страницы услуг ${uw}</p><ul><li>цвета</li><li>шрифты</li></ul>`, true);
const nHidden = await note(task.id, 'Внутреннее', `<p>Не для клиента ${uw}секрет</p>`, false);
await note(P.id, null, `<p>Сроки: запуск через месяц ${uw}</p>`, true);
await note(P.id, null, `<p>Внутренняя оценка ${uw}секрет</p>`, false);
const list = (await s.api('/checklists', { method: 'POST', body: { node_id: P.id, task_id: task.id } })).data;
for (const text of ['Макет', 'Вёрстка', 'Запуск']) {
  const item = (await s.api('/checklist-items', { method: 'POST', body: { checklist_id: list.id, text } })).data;
  if (text === 'Макет') await s.api(`/checklist-items/${item.id}`, { method: 'PATCH', body: { done: true } });
}

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const watch = (page) => {
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource.*\b(403|404)\b/.test(m.text())) errors.push(m.text()); });
};
const signIn = async (page, user, pass) => {
  await page.goto(BASE + '/wp-login.php');
  await page.fill('#user_login', user);
  await page.fill('#user_pass', pass);
  await page.click('#wp-submit');
  await page.waitForLoadState('networkidle');
};

console.log('Владелица: блок «Клиенты»');
const ownerCtx = await browser.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 1 });
const owner = await ownerCtx.newPage();
watch(owner);
await signIn(owner, 'admin', 'admin-pass-1');
await owner.goto(BASE + '/settings/');
check('блок «Клиенты» на экране настроек', await owner.locator('[data-clients]').isVisible());
await owner.click('[data-client-new] > summary');
const login = `kl${stamp.slice(-7)}`;
const form = owner.locator('[data-client-create]');
await form.locator('input[name="login"]').fill(login);
await form.locator('input[name="name"]').fill('Анна Клиентова');
await form.locator('input[name="email"]').fill(`${login}@example.com`);
await form.locator('[data-pass-generate]').click();
const password = await form.locator('input[name="password"]').inputValue();
check('«Придумать пароль» заполняет поле: 16 знаков без похожих', /^[a-zA-Z2-9]{16}$/.test(password) && !/[lIO01]/.test(password), password);
await form.locator('.chip--pick', { hasText: `Сайт клиники ${uw}` }).click();
check('подсказка «клиент сразу увидит N заметок» показана', (await form.locator('[data-client-open]').isVisible()) && /сразу увидит \d+ пост/.test(await form.locator('[data-client-open]').innerText()), await form.locator('[data-client-open]').innerText());
await owner.screenshot({ path: `${SHOTS}/clients-form-1366.png` });
await form.locator('[type="submit"]').click();
await owner.waitForSelector('dialog[open]');
check('перед выдачей доступа — подтверждение с числом заметок', /Открыть посты клиенту/.test(await owner.locator('dialog[open]').innerText()) && /«Сайт клиники/.test(await owner.locator('dialog[open]').innerText()));
await owner.click('dialog[open] button:has-text("Выдать доступ")');
await owner.waitForLoadState('networkidle');
await owner.waitForSelector(`[data-client] :text("${login}")`);
check('клиент создан, страница обновилась, в списке один проект', (await owner.locator('[data-client] [data-client-count]').allInnerTexts()).includes('1 проект'));
check('показано сообщение о создании', (await owner.locator('.toast, [data-toasts] > *').allInnerTexts()).join(' ').includes(login));
await owner.locator(`[data-client] summary:has-text("${login}")`).click();
await owner.screenshot({ path: `${SHOTS}/clients-open-1366.png` });
const li = owner.locator('[data-client]', { hasText: login });
await li.locator('.chip--pick', { hasText: `Сайт клиники ${uw}` }).click();
await li.locator('[data-client-access] [type="submit"]').click();
await owner.waitForFunction((l) => document.querySelector(`[data-client] [data-client-count]`) && [...document.querySelectorAll('[data-client]')].find((x) => x.textContent.includes(l))?.querySelector('[data-client-count]').textContent === 'нет проектов', login);
check('снял галочку → «нет проектов»', true);
await li.locator('.chip--pick', { hasText: `Сайт клиники ${uw}` }).click();
await li.locator('[data-client-access] [type="submit"]').click();
await owner.waitForSelector('dialog[open]');
await owner.click('dialog[open] button:has-text("Отменить")');
check('отмена подтверждения: доступ не выдан', (await li.locator('[data-client-count]').innerText()) === 'нет проектов');
await li.locator('[data-client-access] [type="submit"]').click();
await owner.waitForSelector('dialog[open]');
await owner.click('dialog[open] button:has-text("Выдать доступ")');
await owner.waitForFunction((l) => [...document.querySelectorAll('[data-client]')].find((x) => x.textContent.includes(l))?.querySelector('[data-client-count]').textContent === '1 проект', login);
check('вернул галочку → «1 проект»', true);
await li.locator('[data-client-password] [type="submit"]').click();
check('короткий пароль: сообщение об ошибке', (await li.locator('[data-client-msg]').innerText()).includes('не короче 12'));
await li.locator('[data-client-password] [data-pass-generate]').click();
const newPassword = await li.locator('[data-client-password] input[name="password"]').inputValue();
await li.locator('[data-client-password] [type="submit"]').click();
await owner.waitForFunction((l) => [...document.querySelectorAll('[data-client]')].find((x) => x.textContent.includes(l))?.querySelector('[data-client-password] input').value === '', login);
check('пароль сменён: поле очищено', true);

console.log('\nВладелица: «виден клиенту» на постах (меню «…», шаг 10.4)');
await owner.goto(`${BASE}/task/${task.id}/`);
const art = owner.locator(`#note-${nHidden.id}`);
const mark = (id) => owner.locator(`#note-${id} [data-note-hidden]`);
const menuPick = async (id, label) => { await owner.click(`#note-${id} [data-note-menu]`); await owner.click(`.amenu__i:has-text("${label}")`); };
check('скрытый пост: метка «Скрыт от клиентов»', await mark(nHidden.id).isVisible());
check('открытый пост: метки нет', !(await mark(nVisible.id).isVisible()));
await owner.click(`#note-${nHidden.id} [data-note-menu]`);
check('в меню скрытого поста — «Показать клиентам»', await owner.locator('.amenu__i:has-text("Показать клиентам")').isVisible());
await owner.click('.amenu__i:has-text("Показать клиентам")');
await owner.waitForFunction((id) => document.querySelector(`#note-${id}`).hasAttribute('data-client-visible'), nHidden.id);
check('переключили: метка пропала', !(await mark(nHidden.id).isVisible()));
await owner.screenshot({ path: `${SHOTS}/note-flag-1366.png` });
await owner.reload();
check('после обновления состояние сохранилось', (await art.getAttribute('data-client-visible')) !== null);
await menuPick(nHidden.id, 'Скрыть от клиентов');
await owner.waitForFunction((id) => !document.querySelector(`#note-${id}`).hasAttribute('data-client-visible'), nHidden.id);
check('выключили обратно', await mark(nHidden.id).isVisible());
await owner.click('[data-post-filter="cl"]');
check('фильтр «Для клиентов»: скрытого нет, открытый есть', !(await art.isVisible()) && (await owner.locator(`#note-${nVisible.id}`).isVisible()));
await owner.click('[data-post-filter="me"]');
check('фильтр «Только для меня»: только скрытый', (await art.isVisible()) && !(await owner.locator(`#note-${nVisible.id}`).isVisible()));
await owner.click('[data-post-filter="all"]');
console.log('Новые заметки из интерфейса: по умолчанию (№ 236)');
await owner.click('[data-note-new]');
await owner.waitForSelector('.post.is-new .ProseMirror');
await owner.click('.post.is-new .ProseMirror');
await owner.keyboard.type(`Новая заметка ${uw}`);
await owner.keyboard.press('Control+Enter');
await owner.waitForSelector('.post.is-new', { state: 'detached' });
await owner.waitForSelector(`article.post:has-text("Новая заметка ${uw}")`);
const fresh = owner.locator(`article.post:has-text("Новая заметка ${uw}")`);
check('новая заметка задачи видна клиенту сразу', (await fresh.getAttribute('data-client-visible')) !== null && !(await fresh.locator('[data-note-hidden]').isVisible()));
await owner.goto(`${BASE}/project/${P.id}/`);
await owner.click('[data-snote-full]');
await owner.waitForSelector('dialog[open] .ProseMirror');
await owner.click('dialog[open] .ProseMirror');
await owner.keyboard.type(`Быстрая ${uw}`);
await owner.keyboard.press('Control+Enter');
await owner.waitForSelector(`[data-snotes] .snote:has-text("Быстрая ${uw}")`);
const quick = owner.locator(`[data-snotes] .snote:has-text("Быстрая ${uw}")`);
await quick.hover();
await owner.waitForTimeout(400);
check('новая заметка проекта скрыта, шильдика нет, кнопка на наведении темнеет', (await quick.getAttribute('data-client-visible')) === null && (await quick.locator('.client-badge').count()) === 0 && (await quick.locator('[data-note-client]').evaluate((b) => getComputedStyle(b).backgroundColor)) === 'rgb(214, 205, 187)');
const created = (await s.api(`/nodes/${task.id}/notes`)).data.filter((n) => n.excerpt.includes(`Новая заметка ${uw}`) || n.excerpt.includes(`Быстрая ${uw}`));
const createdRoot = (await s.api(`/nodes/${P.id}/notes`)).data.filter((n) => n.excerpt.includes(`Быстрая ${uw}`));
check('на сервере: заметка задачи видна, заметка проекта скрыта', created.length === 1 && created[0].client_visible === true && createdRoot.length === 1 && createdRoot[0].client_visible === false);
for (const n of [...created, ...createdRoot]) await s.api(`/notes/${n.id}`, { method: 'DELETE' });
await owner.goto(`${BASE}/project/${P.id}/`);
const snotes = owner.locator('[data-snotes] .snote');
check('заметки проекта: две, у одной метка', (await snotes.count()) === 2 && (await owner.locator('[data-snotes] .snote[data-client-visible]').count()) === 1);
await snotes.nth(1).hover();
await snotes.nth(1).locator('[data-note-client]').click();
await owner.waitForFunction(() => document.querySelectorAll('[data-snotes] .snote[data-client-visible]').length === 2);
check('у заметки проекта переключатель работает', true);
await snotes.nth(1).locator('[data-note-client]').click();
await owner.waitForFunction(() => document.querySelectorAll('[data-snotes] .snote[data-client-visible]').length === 1);

console.log('\nКлиент');
const sizes = [[1920, 1080, 1920], [1366, 768, 1366], [390, 844, 390]];
for (const [w, h] of sizes) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: w < 500, hasTouch: w < 500 });
  const page = await ctx.newPage();
  watch(page);
  await signIn(page, login, newPassword);
  check(`${w}: после входа открыта главная приложения, не консоль`, new URL(page.url()).pathname === '/', page.url());
  const noOverflow = async (label) => check(`${w}: ${label} без горизонтальной прокрутки`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), await page.evaluate(() => document.documentElement.scrollWidth));
  const noEdit = async (label) => {
    const found = await page.locator('[data-grip], [data-add], [data-add-dir], [data-import], [data-export-menu], [data-status-btn], [data-note-edit], [data-note-new], [data-note-client], [data-item-add], [data-set-status], [data-new-project], [data-edit-title]').count();
    check(`${w}: ${label} без элементов правки`, found === 0, found);
  };

  await page.goto(BASE + '/');
  await page.waitForLoadState('networkidle');
  check(`${w}: главная: заголовок «Проекты», один проект`, (await page.locator('.page-title').innerText()) === 'Проекты' && (await page.locator('.panel li').count()) === 1);
  await noOverflow('главная'); await noEdit('главная');
  await page.screenshot({ path: `${SHOTS}/client-home-${w}.png` });

  await page.click('.panel li a');
  await page.waitForURL(`${BASE}/project/${P.id}/`);
  check(`${w}: проект: задачи со статусами, заметка проекта (одна)`, (await page.locator('.tree > li').count()) === 2 && (await page.locator('.snote, aside .note').count()) === 1);
  check(`${w}: у вложенных подзадач вложенный список`, (await page.locator('.crow-sub li').count()) === 2);
  await noOverflow('проект'); await noEdit('проект');
  await page.screenshot({ path: `${SHOTS}/client-project-${w}.png`, fullPage: true });

  await page.locator('.tree .row__text', { hasText: `Страницы услуг ${uw}` }).click();
  await page.waitForURL(`${BASE}/task/${task.id}/`);
  check(`${w}: задача: открытая заметка видна, скрытая нет`, (await page.locator('.note').count()) === 1 && (await page.locator('main').innerText()).includes(`Макет страницы услуг ${uw}`) && !(await page.content()).includes('секрет'));
  check(`${w}: чек-листа у клиента нет: ни флажков, ни блока`, (await page.locator('aside .check').count()) === 0 && (await page.locator('[data-checklist], [data-project-checklist]').count()) === 0);
  check(`${w}: в колонке клиента нет ссылок «Открыть задачу» чек-листа`, await page.locator('aside.rcol [data-item-task], aside.rcol [data-item-text]').count() === 0);
  check(`${w}: статус задачи показан, метки нет`, (await page.locator('.chip--static').innerText()).includes('В работе') && !(await page.content()).includes('Важное и срочное'));
  await noOverflow('задача'); await noEdit('задача');
  await page.screenshot({ path: `${SHOTS}/client-task-${w}.png`, fullPage: true });

  await page.goto(`${BASE}/search/?q=${encodeURIComponent(uw)}`);
  // Отказ этой проверки (№ 562) не воспроизвёлся (№ 570): при повторе видно, что именно показал поиск.
  const noteHits = await page.locator('[data-search-group="notes"] .hit').allInnerTexts();
  const secret = (await page.content()).includes('секрет');
  check(`${w}: поиск: найдена открытая заметка, секретная нет`, noteHits.length === 2 && !secret, { noteHits, secret, meta: await page.locator('[data-search-meta]').innerText().catch(() => null) });
  await noOverflow('поиск');
  await page.screenshot({ path: `${SHOTS}/client-search-${w}.png` });

  if (w === 390) {
    await page.goto(BASE + '/');
    await page.click('.nav-toggle');
    await page.click('.rail__item--projects');
    await page.waitForTimeout(400);
    check('390: панель проектов открывается, без групп и «Создать проект»', await page.locator('.nav-panel[data-open]').isVisible() && (await page.locator('.nav-group__name').count()) === 0 && (await page.locator('[data-new-project-link]').count()) === 0);
    await page.screenshot({ path: `${SHOTS}/client-nav-390.png` });
  }
  if (w === 1366) {
    // С шага 8.8 в колонке клиента есть кнопка темы (№ 409): пять значков.
    check('1366: в колонке значков: главная, проекты, поиск, тема, выход', (await page.locator('.rail__item').count()) === 5 && (await page.locator('.rail__item[data-theme-toggle]').count()) === 1, await page.locator('.rail__item').count());
    const out = await page.request.get(BASE + '/settings/');
    check('1366: /settings/ клиенту: 403', out.status() === 403, out.status());
  }
  await ctx.close();
}

console.log('\nВладелица: удаление клиента');
await owner.goto(BASE + '/settings/');
await owner.locator(`[data-client]:has-text("${login}") summary`).click();
await owner.locator(`[data-client]:has-text("${login}") [data-client-delete]`).click();
await owner.locator('dialog button', { hasText: 'Удалить' }).last().click();
await owner.waitForFunction((l) => ![...document.querySelectorAll('[data-client]')].some((x) => x.textContent.includes(l)), login);
check('клиент удалён из списка', true);
await owner.screenshot({ path: `${SHOTS}/clients-settings-1366.png`, fullPage: true });

check('ошибок в консоли и необработанных отказов нет', errors.length === 0, errors);
await browser.close();
summary();
