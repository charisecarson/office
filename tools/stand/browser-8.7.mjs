// Сценарий в headless Chrome: шаг 8.7. Главная: сворачивание направлений в дереве (запоминается); --fz-base 16 px на компьютере и 15 px на телефоне;
// задача: заголовок и пилюли в разных строках; пилюли задачи, проекта и справочника на --soft; раздел при создании карточки справочника.
// Запуск: node tools/stand/browser-8.7.mjs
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
const P = (await s.api('/projects', { method: 'POST', body: { title: `Свёртка ${uw}`, group_id: G } })).data;
const dirA = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const dirB = (await s.api('/nodes', { method: 'POST', body: { parent_id: P.id, title: `Второе ${uw}` } })).data;
const taskA = (await s.api('/nodes', { method: 'POST', body: { parent_id: dirA.id, title: `Задача А ${uw}` } })).data;
await s.api('/nodes', { method: 'POST', body: { parent_id: dirB.id, title: `Задача Б ${uw}` } });
await s.api('/reference/sections', { method: 'PUT', body: { sections: [{ name: `Раздел один ${uw}` }, { name: `Раздел два ${uw}` }] } });
const sections = (await s.api('/reference')).data.sections;
const second = sections.find((x) => x.name.startsWith('Раздел два'));

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(BASE + '/wp-login.php');
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await Promise.all([page.waitForURL((u) => !u.pathname.includes('wp-login')), page.click('#wp-submit')]);
await page.waitForLoadState('networkidle');
const bg = (sel) => page.locator(sel).first().evaluate((n) => getComputedStyle(n).backgroundColor);
const SOFT = 'rgb(225, 217, 201)';

console.log('Главная: сворачивание направлений');
await page.goto(BASE + '/');
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForLoadState('networkidle');
const row = page.locator(`li[data-id="${P.id}"]`).first();
await row.locator(':scope > .row [data-tree-toggle]').click();
await row.locator('.ptree__dir').first().waitFor();
const dir = (id) => row.locator(`.ptree__dir[data-dir="${id}"]`);
check('у каждого направления есть кнопка и число задач', (await row.locator('[data-dir-fold]').count()) === 2 && (await dir(dirA.id).locator('.ptree__count').innerText()) === '1');
check('направления развёрнуты, число скрыто', (await dir(dirA.id).locator('.ptree__list').isVisible()) && (await dir(dirA.id).locator('.ptree__count').isHidden()));
await dir(dirA.id).locator('[data-dir-fold]').click();
check('свёрнутое: задачи скрыты, число видно, aria-expanded=false', (await dir(dirA.id).locator('.ptree__list').isHidden()) && (await dir(dirA.id).locator('.ptree__count').isVisible()) && (await dir(dirA.id).locator('[data-dir-fold]').getAttribute('aria-expanded')) === 'false');
check('соседнее направление не затронуто', await dir(dirB.id).locator('.ptree__list').isVisible());
check('подпись кнопки «Развернуть направление»', (await dir(dirA.id).locator('[data-dir-fold]').getAttribute('aria-label')).startsWith('Развернуть направление'));
await page.reload();
await page.waitForLoadState('networkidle');
await row.locator('.ptree__dir').first().waitFor();
check('после обновления направление свёрнуто, проект раскрыт', (await dir(dirA.id).locator('.ptree__list').isHidden()) && (await dir(dirB.id).locator('.ptree__list').isVisible()));
await page.screenshot({ path: `${SHOTS}/8.7-home.png` });
await dir(dirA.id).locator('[data-dir-fold]').focus();
await page.keyboard.press('Enter');
check('с клавиатуры: Enter разворачивает', await dir(dirA.id).locator('.ptree__list').isVisible());
check('ссылка направления по-прежнему ведёт в проект', (await dir(dirA.id).locator('.ptree__dir-title').getAttribute('href')).includes(`/project/${P.id}/`));

console.log('\nШрифт');
check('--fz-base 16 px на компьютере', (await page.evaluate(() => getComputedStyle(document.body).fontSize)) === '16px');

console.log('\nСтраница задачи');
await page.goto(`${BASE}/task/${taskA.id}/`);
await page.waitForLoadState('networkidle');
const h1 = await page.locator('.page-title').boundingBox();
const pills = await page.locator('.page-head__pills').boundingBox();
check('заголовок и пилюли в разных строках', pills.y >= h1.y + h1.height - 1);
check('в строке пилюль статус, метка, фокус, срок, оценка (шаг 9.2) и даты', (await page.locator('.page-head__pills > *').count()) === 6);
check('фон пилюль задачи --soft', (await bg('.page-head__pills .chip')) === SOFT && (await page.locator('.page-head__pills .chip').evaluateAll((l) => l.every((n) => getComputedStyle(n).backgroundColor === 'rgb(225, 217, 201)'))));
await page.screenshot({ path: `${SHOTS}/8.7-task.png` });

console.log('\nСтраница проекта');
await page.goto(`${BASE}/project/${P.id}/`);
await page.waitForLoadState('networkidle');
check('фон пилюли группы --soft', (await bg('.page-head__title-row .chip')) === SOFT);
check('фон пилюль фильтра статусов --soft (не выбранных)', (await page.locator('.filters .chip--pick:not(:has(:checked))').evaluateAll((l) => l.length > 0 && l.every((n) => getComputedStyle(n).backgroundColor === 'rgb(225, 217, 201)'))));
await page.screenshot({ path: `${SHOTS}/8.7-project.png` });

console.log('\nСправочник');
await page.goto(`${BASE}/reference/`);
await page.waitForSelector('[data-wall-grid]', { state: 'attached' });
check('фон пилюль справочника --soft (разделы, типы, значок типа карточки)', (await page.locator('.filters .chip--pick:not(:has(:checked))').evaluateAll((l) => l.length > 0 && l.every((n) => getComputedStyle(n).backgroundColor === 'rgb(225, 217, 201)'))));
await page.click('[data-card-new]');
await page.waitForSelector('dialog[open] [name="card-section"]', { state: 'attached' });
const picks = await page.locator('dialog[open] [name="card-section"]').evaluateAll((l) => l.map((i) => i.parentElement.textContent.trim()));
check('в окне создания выбор раздела: «Без раздела» и разделы', picks.length === 3 && picks[0] === 'Без раздела');
check('фон пилюль окна --soft', (await page.locator('dialog[open] .editor__type .chip--pick:not(:has(:checked))').evaluateAll((l) => l.length > 0 && l.every((n) => getComputedStyle(n).backgroundColor === 'rgb(225, 217, 201)'))));
check('выбранная пилюля остаётся тёмной (в окне и в фильтре)', (await bg('dialog[open] .editor__type .chip--pick:has(:checked)')) === 'rgb(30, 27, 22)' && (await bg('.filters .chip--pick:has(:checked)')) === 'rgb(30, 27, 22)');
await page.screenshot({ path: `${SHOTS}/8.7-dialog.png` });
await page.locator('dialog[open] [name="card-section"]').nth(2).evaluate((i) => i.click());
await page.fill('dialog[open] .editor__title', `Карточка ${uw}`);
await page.locator('dialog[open] .btn--primary').click();
await page.waitForSelector('dialog[open]', { state: 'detached' });
await page.waitForSelector(`.wcard:has-text("Карточка ${uw}")`);
const created = (await s.api('/reference')).data.cards.find((c) => c.title === `Карточка ${uw}`);
check('карточка создана в выбранном разделе', created?.section_id === second.id);
check('карточка на странице помечена выбранным разделом', (await page.locator(`.wcard:has-text("Карточка ${uw}")`).getAttribute('data-section')) === String(second.id));

console.log('\nТелефон');
const phone = await browser.newContext({ viewport: { width: 390, height: 800 } });
const pp = await phone.newPage();
await pp.goto(BASE + '/wp-login.php');
await pp.fill('#user_login', 'admin');
await pp.fill('#user_pass', 'admin-pass-1');
await Promise.all([pp.waitForURL((u) => !u.pathname.includes('wp-login')), pp.click('#wp-submit')]);
await pp.goto(`${BASE}/task/${taskA.id}/`);
await pp.waitForLoadState('networkidle');
check('--fz-base на телефоне 15 px', (await pp.evaluate(() => getComputedStyle(document.body).fontSize)) === '15px');
check('горизонтальной прокрутки нет', (await pp.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)));

await s.api('/reference/sections', { method: 'PUT', body: { sections: [] } });
await s.api(`/notes/${created.id}`, { method: 'DELETE' });
check('ошибок в консоли нет', errors.length === 0);
if (errors.length) console.log(errors.slice(0, 5));
await browser.close();
summary();
