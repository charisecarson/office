// Сценарий в headless Chrome: шаг 9.6. Экран задачи: блок «Карта зависимостей» и окно «Зависимости» (меню задачи и «+»):
// поиск по всем проектам, добавление в обе стороны, круг, уже связанные, снятие, статус, архив, телефон.
// Нужен клиент mariadb на порту 3307. Запуск: node tools/stand/browser-9.6.mjs
import { execFileSync } from 'node:child_process';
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
const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q], { encoding: 'utf8' }).trim();

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const G = (await s.api('/groups')).data[0].id;
// С версии 1.78 блоки правой колонки по умолчанию скрыты (№ 579): сценарий проверяет сами блоки, поэтому включает их в проекте.
const proj = async (title) => {
  const p = (await s.api('/projects', { method: 'POST', body: { title: `${title} ${uw}`, group_id: G } })).data;
  await s.api(`/nodes/${p.id}`, { method: 'PATCH', body: { blocks: { materials: true, payments: true, fact: true, links: true } } });
  return p;
};
const P = await proj('Сайт студии');
const Q = await proj('Другой проект');
const dirOf = async (p) => (await s.api(`/projects/${p.id}/tree`)).data.directions[0];
const dir = await dirOf(P);
const dirQ = await dirOf(Q);
const mk = async (parent_id, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id, title: `${title} ${uw}` } })).data;
const A = await mk(dir.id, 'Вёрстка главной');
const B = await mk(dir.id, 'Дизайн главной');
const C = await mk(dir.id, 'Запуск сайта');
const D = await mk(dirQ.id, 'Тексты для сайта');
const rows = () => sql(`select group_concat(concat(before_id, '>', after_id) order by id) from wp_office_links where before_id in (${A.id}, ${B.id}, ${C.id}, ${D.id}) or after_id in (${A.id}, ${B.id}, ${C.id}, ${D.id})`);

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const watch = (pg) => {
  pg.on('pageerror', (e) => errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/status of 40[049]|net::ERR_FAILED/.test(m.text())) errors.push(m.text()); });
};
const login = async (pg) => {
  await pg.goto(BASE + '/wp-login.php');
  await pg.fill('#user_login', 'admin');
  await pg.fill('#user_pass', 'admin-pass-1');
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
const open = async (pg, path) => {
  await pg.goto(BASE + path);
  await pg.waitForLoadState('networkidle');
};
const toasts = async (pg) => (await pg.locator('.toast').allInnerTexts()).join(' | ');
const dlg = (pg) => pg.locator('dialog[open]');
const noOverflow = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const texts = (loc) => loc.allInnerTexts().then((a) => a.map((t) => t.replace(/\s+/g, ' ').trim()));

const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
watch(page);
await login(page);
const block = page.locator('[data-links]');

// Ищет задачу в окне и отмечает её; возвращает подписи найденного.
const find = async (query, pick) => {
  const d = dlg(page);
  await d.locator('input[type="search"]').fill(query);
  await d.page().waitForTimeout(450);
  await d.page().waitForLoadState('networkidle');
  await until(async () => (await d.locator('input[name="other"], .dest__empty').count()) > 0);
  const labels = await texts(d.locator('[data-links-found] label'));
  if (pick) await d.locator('[data-links-found] label', { hasText: pick }).locator('input').check();
  return labels;
};

// ---------------------------------------------------------------------------------------------------------------------
console.log('Пустой блок');
await open(page, `/task/${A.id}/`);
check('блок «Карта зависимостей» в правой колонке последним, после подзадач (шаг 10.4)', (await block.locator('.section-title').innerText()) === 'Карта зависимостей' && await page.evaluate(() => document.querySelector('[data-subtasks]').nextElementSibling.matches('[data-links]')));
check('связей нет: подсказка, колонок и «Ждёт» нет', await block.locator('[data-links-empty]').isVisible() && !(await block.locator('[data-links-map]').isVisible()) && (await block.locator('[data-links-meta]').innerText()) === '', [await block.locator('[data-links-empty]').isVisible(), await block.locator('[data-links-map]').isVisible(), await block.locator('[data-links-meta]').innerText()]);
check('есть и «+» в блоке, и пункт «Зависимости…» в меню задачи', await block.locator('[data-links-open]').isVisible() && (await page.locator('[data-task-links]').count()) === 1);

// ---------------------------------------------------------------------------------------------------------------------
console.log('Окно: поиск и добавление «до»');
await page.click('.pathbar [data-settings-open]');
await page.locator('[data-task-links]').click();
check('меню закрылось, окно «Зависимости» открыто с названием задачи', (await dlg(page).locator('.dialog__title').innerText()) === 'Зависимости' && (await dlg(page).innerText()).includes(`«Вёрстка главной ${uw}»`) && (await page.locator('details.menu--end[open]').count()) === 0);
check('связей нет, кнопка «Добавить связь» не нажимается, направление по умолчанию — «сначала другая»', (await dlg(page).locator('.links__edit-none').innerText()) === 'Связей пока нет.' && await dlg(page).getByRole('button', { name: 'Добавить связь' }).isDisabled() && await dlg(page).locator('input[name="direction"]').first().isChecked());
await dlg(page).locator('[data-links-tree] label').first().waitFor();
// Единственное «Общее» неявное: заголовка группы нет (DECISIONS № 719).
check('по умолчанию в окне дерево этого проекта: без заголовка «Общее», задачи Дизайн и Запуск; самой задачи нет', await dlg(page).locator('[data-links-tree]').isVisible() && (await dlg(page).locator('[data-links-tree] summary').count()) === 0 && (await texts(dlg(page).locator('[data-links-tree] label'))).join('|') === `Дизайн главной ${uw}|Запуск сайта ${uw}`, await texts(dlg(page).locator('[data-links-tree] label')));
check('у списка нет своей высоты и прокрутки: окно прокручивается целиком', await dlg(page).locator('[data-links-tree] .links__pick').evaluate((n) => { const c = getComputedStyle(n); return c.maxHeight === 'none' && c.overflowY === 'visible'; }));
await dlg(page).locator('input[type="search"]').fill('д');
await page.waitForTimeout(500);
check('одна буква не ищется: остаётся дерево, найденного нет', await dlg(page).locator('[data-links-tree]').isVisible() && !(await dlg(page).locator('[data-links-found]').isVisible()));
await dlg(page).locator('input[type="search"]').fill('');
let labels = await find(`Дизайн главной ${uw}`);
check('при поиске дерево уступает место найденному', !(await dlg(page).locator('[data-links-tree]').isVisible()) && await dlg(page).locator('[data-links-found]').isVisible());
check('найдена нужная задача с путём «проект › направление»', labels.length === 1 && labels[0].includes(`Дизайн главной ${uw}`) && labels[0].includes(`Сайт студии ${uw}`), labels);
labels = await find(`Вёрстка главной ${uw}`);
check('сама текущая задача в результатах не показана', labels.length === 0 && (await dlg(page).locator('.dest__empty').innerText()).includes('Задач с таким названием нет'), labels);
labels = await find(`главной ${uw}`, `Дизайн главной ${uw}`);
check('по общей части названия находятся другие задачи; выбор включает кнопку', labels.length === 1 && await dlg(page).getByRole('button', { name: 'Добавить связь' }).isEnabled(), labels);
await dlg(page).getByRole('button', { name: 'Добавить связь' }).click();
check('связь добавлена: окно закрыто, сообщение', await until(async () => (await dlg(page).count()) === 0) && (await toasts(page)).includes('Связь добавлена'));
check('в базе: Дизайн → Вёрстка', rows() === `${B.id}>${A.id}`, rows());
check('блок: «Дизайн» слева, текущая посередине, справа «Нет»', (await texts(block.locator('[data-links-before] .dep'))).join('|').startsWith(`Дизайн главной ${uw}`) && (await block.locator('[data-links-now] .dep__title').innerText()) === `Вёрстка главной ${uw}` && (await texts(block.locator('[data-links-after]'))).join('') === 'Нет', await texts(block));
check('«Ждёт 1 задачу», подсказка и «+» не мешают', (await block.locator('[data-links-meta]').innerText()) === 'Ждёт 1 задачу' && !(await block.locator('[data-links-empty]').isVisible()));
check('у задачи того же проекта названия проекта в карточке нет', (await block.locator('[data-links-before] .dep__project').count()) === 0);

// ---------------------------------------------------------------------------------------------------------------------
console.log('Кнопка «+», «после», другой проект');
await block.locator('[data-links-open]').click();
check('в окне уже стоящая связь: «До этой» и «Снять»', (await texts(dlg(page).locator('.links__edit-row'))).join('|').startsWith(`До этой Дизайн главной ${uw}`));
await dlg(page).locator('input[name="direction"]').nth(1).check();
await dlg(page).locator('[data-links-tree] label', { hasText: `Запуск сайта ${uw}` }).locator('input').check();
await dlg(page).getByRole('button', { name: 'Добавить связь' }).click();
await until(async () => (await dlg(page).count()) === 0);
check('«после»: Запуск справа, в базе A → C', (await texts(block.locator('[data-links-after] .dep'))).join('|').startsWith(`Запуск сайта ${uw}`) && rows() === `${B.id}>${A.id},${A.id}>${C.id}`, rows());
await block.locator('[data-links-open]').click();
await dlg(page).locator('input[name="direction"]').nth(1).check();
labels = await find(`Тексты для сайта ${uw}`);
check('задача другого проекта находится поиском; в пути — её проект', labels.length === 1 && labels[0].includes(`Другой проект ${uw}`), labels);
await dlg(page).locator('[data-links-found] input').check();
await dlg(page).getByRole('button', { name: 'Добавить связь' }).click();
await until(async () => (await dlg(page).count()) === 0);
const dep = block.locator('[data-links-after] .dep', { hasText: 'Тексты для сайта' });
check('карточка из другого проекта с названием проекта', await dep.count() === 1 && (await dep.locator('.dep__project').innerText()) === `Другой проект ${uw}`);
await block.locator('[data-links-open]').click();
labels = await find(`сайта ${uw}`);
check('уже связанные в поиске помечены и не выбираются', labels.some((t) => t.includes(`Запуск сайта ${uw} — уже связана`)) && (await dlg(page).locator('label:has-text("уже связана") input').first().isDisabled()), labels);
await dlg(page).getByRole('button', { name: 'Закрыть' }).click();
await page.screenshot({ path: `${SHOTS}/9.6-task.png` });

// ---------------------------------------------------------------------------------------------------------------------
console.log('Круг');
await open(page, `/task/${C.id}/`);
await block.locator('[data-links-open]').click();
await dlg(page).locator('input[name="direction"]').nth(1).check();
await find(`Дизайн главной ${uw}`, `Дизайн главной ${uw}`);
await dlg(page).getByRole('button', { name: 'Добавить связь' }).click();
check('«Дизайн после Запуска» замкнул бы круг: сообщение в окне, окно открыто, ничего не записано', await until(async () => (await dlg(page).locator('.form-msg:not([hidden])').count()) === 1) && (await dlg(page).locator('.form-msg').innerText()).includes('Так получится круг') && (await dlg(page).count()) === 1 && rows() === `${B.id}>${A.id},${A.id}>${C.id},${A.id}>${D.id}`, rows());
await page.keyboard.press('Escape');
check('Escape закрывает окно', await until(async () => (await dlg(page).count()) === 0));

// ---------------------------------------------------------------------------------------------------------------------
console.log('Закрытие по фону');
await block.locator('[data-links-open]').click();
await dlg(page).locator('.dialog__title').click();
check('щелчок внутри окна его не закрывает', (await dlg(page).count()) === 1);
await page.mouse.click(5, 5);
check('щелчок по фону вне окна закрывает окно', await until(async () => (await dlg(page).count()) === 0));
await block.locator('[data-links-open]').click();
const winBox = await dlg(page).boundingBox();
await page.mouse.move(winBox.x + 40, winBox.y + 30);
await page.mouse.down();
await page.mouse.move(5, 5);
await page.mouse.up();
check('нажатие внутри окна и отпускание на фоне (выделение текста) окно не закрывает', (await dlg(page).count()) === 1);
await page.keyboard.press('Escape');

console.log('Статус, переход, снятие');
await open(page, `/task/${A.id}/`);
await page.locator('[data-chip-menu="status"] > summary').click();
await page.locator('[data-chip-menu="status"] [data-set-status="in_progress"]').click();
check('статус на странице меняет карточку текущей задачи', await until(async () => (await block.locator('[data-links-now] .dep__status').innerText()).trim() === 'В работе'));
await s.api(`/nodes/${B.id}`, { method: 'PATCH', body: { status: 'done' } });
await open(page, `/task/${A.id}/`);
check('«Дизайн» готов: у него статус «Готово», «Ждёт» нет', (await block.locator('[data-links-before] .dep__status').first().innerText()).trim() === 'Готово' && (await block.locator('[data-links-meta]').innerText()) === '');
await block.locator('[data-links-before] .dep').first().click();
await page.waitForLoadState('networkidle');
check('щелчок по карточке открывает ту задачу', page.url().endsWith(`/task/${B.id}/`));
check('у Дизайна «Вёрстка» справа, слева «Нет»', (await texts(block.locator('[data-links-after] .dep'))).join('|').startsWith(`Вёрстка главной ${uw}`) && (await texts(block.locator('[data-links-before]'))).join('') === 'Нет');
await open(page, `/task/${A.id}/`);
await block.locator('[data-links-open]').click();
const rowsIn = dlg(page).locator('.links__edit-row');
check('в окне три строки: до, после, после', (await rowsIn.count()) === 3);
await rowsIn.filter({ hasText: 'Тексты для сайта' }).getByRole('button', { name: /Снять связь/ }).click();
check('«Снять»: строка ушла, сообщение, блок и база обновились', await until(async () => (await rowsIn.count()) === 2) && (await toasts(page)).includes('Связь снята') && (await block.locator('[data-links-after] .dep').count()) === 1 && rows() === `${B.id}>${A.id},${A.id}>${C.id}`, rows());
await dlg(page).getByRole('button', { name: 'Закрыть' }).click();

console.log('Архив');
await s.api(`/nodes/${C.id}/archive`, { method: 'POST' });
await open(page, `/task/${A.id}/`);
check('задача в архиве из блока ушла', (await texts(block.locator('[data-links-after]'))).join('') === 'Нет');
await s.api(`/nodes/${C.id}/restore`, { method: 'POST' });
await open(page, `/task/${A.id}/`);
check('после возврата связь снова видна', (await block.locator('[data-links-after] .dep').count()) === 1);

// ---------------------------------------------------------------------------------------------------------------------
console.log('Тёмная тема и узкий экран');
await page.emulateMedia({ colorScheme: 'dark' });
await page.screenshot({ path: `${SHOTS}/9.6-task-dark.png` });
await page.emulateMedia({ colorScheme: 'light' });
await page.setViewportSize({ width: 1101, height: 900 });
check('1101 px (колонка ещё справа): без горизонтальной прокрутки, в колонке 344 px три блока друг под другом', await noOverflow(page) && await page.evaluate(() => { const c = [...document.querySelectorAll('.links__col')].map((e) => e.getBoundingClientRect().top); return c.length === 3 && c[0] < c[1] && c[1] < c[2]; }));
await page.setViewportSize({ width: 1440, height: 1000 });

console.log('Телефон 390 px');
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const mp = await phone.newPage();
watch(mp);
await login(mp);
await open(mp, `/task/${A.id}/`);
await mp.click('[data-task-tabs] [data-v="subs"]');
const mblock = mp.locator('[data-links]');
check('блок виден, без горизонтальной прокрутки', await mblock.isVisible() && await noOverflow(mp));
const tops = await mp.evaluate(() => [...document.querySelectorAll('.links__col')].map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.left)]; }));
check('колонки друг под другом: «До», «Текущая», «Дальше»', tops.length === 3 && tops[0][0] < tops[1][0] && tops[1][0] < tops[2][0] && tops[0][1] === tops[1][1], tops);
await mblock.scrollIntoViewIfNeeded();
await mp.screenshot({ path: `${SHOTS}/9.6-phone.png` });
await mblock.locator('[data-links-open]').tap();
const box = await dlg(mp).boundingBox();
check('окно на телефоне помещается, без прокрутки в стороны', box && box.x >= 0 && box.x + box.width <= 391 && await noOverflow(mp), box);
await mp.waitForTimeout(500);
await mp.screenshot({ path: `${SHOTS}/9.6-phone-dialog.png` });

check('ошибок в консоли нет', errors.length === 0, errors.slice(0, 3));
await browser.close();
summary();
