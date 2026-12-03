// Сценарий в headless Chrome: шаг 9.5. Тип проекта (меню в шапке, список в настройках), блок «Сбор материалов» (пункты,
// состояния, файлы, порядок) и блок «Оплаты по этапам» (этапы, итоги, состояния) на странице проекта; 1440 и 390 px,
// светлая и тёмная тема. Нужен клиент mariadb на порту 3307. Запуск: node tools/stand/browser-9.5.mjs
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

process.on('uncaughtException', (e) => {
  console.log(`  FAIL сценарий оборвался → ${String(e).slice(0, 400)}`);
  process.exit(1);
});

const { chromium } = loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });
const sql = (q) => execFileSync('mariadb', ['--default-character-set=utf8mb4', '-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q], { encoding: 'utf8' }).trim();

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const G = (await s.api('/groups')).data[0].id;
const P = (await s.api('/projects', { method: 'POST', body: { title: `Сайт клиента ${uw}`, group_id: G } })).data;
// С версии 1.78 блоки правой колонки по умолчанию скрыты (№ 579): сценарий проверяет сами блоки, поэтому включает их в проекте.
await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { blocks: { materials: true, payments: true, fact: true, links: true } } });
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
await s.api('/nodes', { method: 'POST', body: { parent_id: dir.id, title: `Главная ${uw}` } });
const site = (await s.api('/project-types')).data.find((t) => t.name === 'Сайт');
const mats = () => sql(`select ifnull(group_concat(concat(title, ':', state) order by position, id separator '|'), '') from wp_office_materials where project_id = ${P.id}`);
const pays = () => sql(`select ifnull(group_concat(concat(title, ':', amount, ':', state, ':', ifnull(paid_on, '-')) order by position, id separator '|'), '') from wp_office_payments where project_id = ${P.id}`);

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

const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
watch(page);
await login(page);

// ---------------------------------------------------------------------------------------------------------------------
console.log('Настройки: типы проектов');
await open(page, '/settings/');
const types = page.locator('[data-project-types]');
check('раздел «Типы проектов» со списком, «Сайт» в нём', (await page.locator('#set-types-title').innerText()).startsWith('Типы проектов') && (await types.locator('[data-project-type-name]').evaluateAll((a) => a.map((i) => i.value))).includes('Сайт'));
const countBefore = await types.locator('li').count();
await page.fill('[data-project-type-add] input', `Лендинг ${uw}`);
await page.press('[data-project-type-add] input', 'Enter');
check('новый тип добавляется Enter, счётчик растёт', await until(async () => (await types.locator('li').count()) === countBefore + 1) && sql(`select count(*) from wp_office_project_types where name = 'Лендинг ${uw}'`) === '1' && (await page.locator('[data-project-types-count]').innerText()) === String(countBefore + 1));
const row = types.locator('li').last();
await row.locator('[data-project-type-name]').fill(`Магазин ${uw}`);
await row.locator('[data-project-type-name]').press('Enter');
check('переименование: сообщение и запись', await until(async () => sql(`select count(*) from wp_office_project_types where name = 'Магазин ${uw}'`) === '1') && (await toasts(page)).includes('Тип переименован'));
await row.locator('[data-project-type-delete]').click();
check('тип без проектов удаляется сразу', await until(async () => sql(`select count(*) from wp_office_project_types where name = 'Магазин ${uw}'`) === '0') && (await types.locator('li').count()) === countBefore);
await page.screenshot({ path: `${SHOTS}/9.5-settings.png`, fullPage: false });

// ---------------------------------------------------------------------------------------------------------------------
console.log('Настройки проекта: тип');
await open(page, `/project/${P.id}/`);
await page.locator('.pathbar [data-settings-open]').click();
const chip = page.locator('[data-type-menu] > summary');
check('тип не задан: приглушённая пилюля', (await chip.innerText()).trim() === 'Тип не задан' && (await chip.getAttribute('data-type')) === null);
await chip.click();
check('меню: «Без типа» отмечено, «Сайт» в списке', (await page.locator('[data-type-menu] [aria-current]').innerText()).includes('Без типа') && (await page.locator('[data-type-menu] [data-type-id]').allInnerTexts()).some((t) => t.includes('Сайт')));
await page.locator(`[data-type-menu] [data-type-id="${site.id}"]`).click();
check('выбор «Сайт»: пилюля, запись, меню закрыто', await until(async () => (await chip.innerText()).trim() === 'Сайт') && sql(`select type_id from wp_office_nodes where id = ${P.id}`) === String(site.id) && (await page.locator('[data-type-menu]').getAttribute('open')) === null);
check('пилюля с типом — обычным цветом, подпись для чтения с экрана', (await chip.getAttribute('data-type')) !== null && (await chip.getAttribute('aria-label')) === 'Тип проекта: Сайт. Изменить');
await open(page, `/project/${P.id}/`);
await page.locator('.pathbar [data-settings-open]').click();
check('после перезагрузки тип на месте', (await page.locator('[data-type-menu] [data-type-name]').innerText()) === 'Сайт');
await page.keyboard.press('Escape');

// ---------------------------------------------------------------------------------------------------------------------
console.log('Сбор материалов');
const mat = page.locator('[data-materials]');
const order = await page.evaluate(() => [...document.querySelector('.rcol__in').children].map((n) => (n.matches('[data-today-block]') ? 'today' : n.matches('[data-checklists]') ? 'lists' : n.matches('[data-materials]') ? 'mat' : n.matches('[data-payments]') ? 'pay' : n.matches('[data-project-notes]') ? 'notes' : 'x')).filter((x) => x !== 'x'));
check('блоки в правой колонке: чек-лист проекта, материалы, оплаты (заметок проекта в колонке нет, шаг 3а)', order.join(',').replace(/^today,/, '') === 'lists,mat,pay', order);
check('пусто: подсказка, итога нет', await mat.locator('[data-empty]').isVisible() && (await mat.locator('[data-count]').innerText()) === '');
await mat.locator('[data-add]').click();
check('«+» открывает окно «Новый пункт»', (await dlg(page).locator('.dialog__title').innerText()) === 'Новый пункт');
await dlg(page).getByRole('button', { name: 'Сохранить' }).click();
check('пустое название: сообщение в окне, окно открыто', (await dlg(page).locator('.form-msg').innerText()).includes('Напиши, что нужно получить') && (await dlg(page).count()) === 1);
await dlg(page).getByLabel('Что нужно получить').fill(`Логотип ${uw}`);
await dlg(page).getByLabel('Пояснение').fill('Вектор или PNG от 1000 px');
await dlg(page).getByRole('button', { name: 'Сохранить' }).click();
check('пункт добавлен: строка, пояснение, «Ждём», «0 из 1 получено»', await until(async () => (await mat.locator('li[data-id]').count()) === 1) && (await mat.locator('.info__note').innerText()) === 'Вектор или PNG от 1000 px' && (await mat.locator('summary.state').innerText()).trim() === 'Ждём' && (await mat.locator('[data-count]').innerText()) === '0 из 1 получено' && !(await mat.locator('[data-empty]').isVisible()));
for (const title of [`Тексты ${uw}`, `Доступы ${uw}`]) {
  await mat.locator('[data-add]').click();
  await dlg(page).getByLabel('Что нужно получить').fill(title);
  await dlg(page).getByRole('button', { name: 'Сохранить' }).click();
  await until(async () => (await dlg(page).count()) === 0);
}
check('три пункта по порядку добавления', mats() === `Логотип ${uw}:waiting|Тексты ${uw}:waiting|Доступы ${uw}:waiting`, mats());
await mat.locator('li[data-id]').nth(1).locator('summary.state').click();
check('меню состояния: три пункта, текущий отмечен', (await mat.locator('li[data-id]').nth(1).locator('.menu__item').allInnerTexts()).map((t) => t.trim()).join() === 'Ждём,Получено,Нужна замена' && (await mat.locator('li[data-id]').nth(1).locator('.menu__item[aria-current]').innerText()).includes('Ждём'));
await mat.locator('li[data-id]').nth(1).locator('[data-pick="received"]').click();
check('«Получено»: запись и «1 из 3 получено»', await until(async () => (await mat.locator('[data-count]').innerText()) === '1 из 3 получено') && mats().includes(`Тексты ${uw}:received`));
await mat.locator('li[data-id]').nth(2).locator('summary.state').click();
await mat.locator('li[data-id]').nth(2).locator('[data-pick="replace"]').click();
check('«Нужна замена»: запись, получено не растёт', await until(async () => mats().includes(`Доступы ${uw}:replace`)) && (await mat.locator('[data-count]').innerText()) === '1 из 3 получено');
// Файл
const chooser = page.waitForEvent('filechooser');
await mat.locator('li[data-id]').first().locator('button[aria-label^="Прикрепить файл"]').click();
await (await chooser).setFiles({ name: 'logo.txt', mimeType: 'text/plain', buffer: Buffer.from('логотип') });
check('файл прикреплён: ссылка с именем под пунктом', await until(async () => (await mat.locator('li[data-id]').first().locator('.info__file a').count()) === 1) && (await mat.locator('li[data-id]').first().locator('.info__file a').innerText()) === 'logo.txt' && sql(`select count(*) from wp_office_files where project_id = ${P.id} and material_id is not null`) === '1');
const href = await mat.locator('.info__file a').getAttribute('href');
const fileRes = await ctx.request.get(BASE + href);
check('ссылка открывает файл владелице', fileRes.status() === 200 && (await fileRes.text()) === 'логотип');
await mat.locator('.info__file button').click();
await dlg(page).getByRole('button', { name: 'Удалить' }).click();
check('удаление файла с подтверждением', await until(async () => (await mat.locator('.info__file').count()) === 0) && sql(`select count(*) from wp_office_files where project_id = ${P.id} and material_id is not null`) === '0');
// Правка
await mat.locator('.info__title').first().click();
await dlg(page).getByLabel('Что нужно получить').fill(`Логотип и брендбук ${uw}`);
await dlg(page).getByRole('button', { name: 'Сохранить' }).click();
check('правка названия через окно пункта', await until(async () => mats().startsWith(`Логотип и брендбук ${uw}:waiting`)));
// Порядок с клавиатуры
await mat.locator('.info__title').first().focus();
await page.keyboard.press('Alt+ArrowDown');
check('Alt + ↓ на названии переставляет пункт и сохраняет порядок', await until(async () => mats().split('|')[1].startsWith('Логотип и брендбук')) && (await mat.locator('.info__title').nth(1).innerText()).startsWith('Логотип и брендбук'));

// ---------------------------------------------------------------------------------------------------------------------
console.log('Оплаты по этапам');
const pay = page.locator('[data-payments]');
check('пусто: подсказка, итогов нет', await pay.locator('[data-empty]').isVisible() && !(await pay.locator('[data-sum]').isVisible()));
await pay.locator('[data-add]').click();
check('окно «Новый этап оплаты»: «Дата оплаты» скрыта', (await dlg(page).locator('.dialog__title').innerText()) === 'Новый этап оплаты' && !(await dlg(page).locator('input[name="paid_on"]').isVisible()));
await dlg(page).getByLabel('Название').fill('Предоплата');
await dlg(page).getByLabel('Сумма, ₽').fill('много');
await dlg(page).getByRole('button', { name: 'Сохранить' }).click();
check('сумма не числом: сообщение, окно открыто', (await dlg(page).locator('.form-msg').innerText()).includes('Сумма') && (await dlg(page).count()) === 1);
await dlg(page).getByLabel('Сумма, ₽').fill('30 000');
await dlg(page).locator('input[name="due_on"]').fill('2031-02-10');
await dlg(page).getByRole('button', { name: 'Сохранить' }).click();
check('этап добавлен: «Запланировано», сумма с разрядами, срок', await until(async () => (await pay.locator('li[data-id]').count()) === 1) && (await pay.locator('.info__amount').innerText()) === '30 000 ₽' && (await pay.locator('summary.state').innerText()).trim() === 'Запланировано' && (await pay.locator('.info__note').innerText()).startsWith('срок 10 февраля 2031') && pays() === 'Предоплата:30000:planned:-', pays());
check('итоги: «Получено» 0 ₽, «Всего по этапам» 30 000 ₽', (await pay.locator('[data-received]').innerText()) === '0 ₽' && (await pay.locator('[data-total]').innerText()) === '30 000 ₽' && await pay.locator('[data-sum]').isVisible());
await pay.locator('[data-add]').click();
await dlg(page).getByLabel('Название').fill('Дизайн и вёрстка');
await dlg(page).getByLabel('Сумма, ₽').fill('70000');
await dlg(page).getByText('Оплачено', { exact: true }).click();
check('выбор «Оплачено» показывает «Дата оплаты» с датой', await dlg(page).locator('input[name="paid_on"]').isVisible() && /^\d{4}-\d{2}-\d{2}$/.test(await dlg(page).locator('input[name="paid_on"]').inputValue()));
await dlg(page).getByRole('button', { name: 'Сохранить' }).click();
check('оплаченный этап: «Получено» 70 000 ₽, «Всего» 100 000 ₽, «оплачено сегодня»', await until(async () => (await pay.locator('[data-total]').innerText()) === '100 000 ₽') && (await pay.locator('[data-received]').innerText()) === '70 000 ₽' && (await pay.locator('li[data-id]').nth(1).locator('.info__note').innerText()) === 'оплачено сегодня', pays());
await pay.locator('li[data-id]').first().locator('summary.state').click();
await pay.locator('li[data-id]').first().locator('[data-pick="invoiced"]').click();
check('«Счёт выставлен» из меню: запись, получено прежнее', await until(async () => pays().startsWith('Предоплата:30000:invoiced:-')) && (await pay.locator('[data-received]').innerText()) === '70 000 ₽');
await pay.locator('li[data-id]').first().locator('summary.state').click();
await pay.locator('li[data-id]').first().locator('[data-pick="paid"]').click();
check('«Оплачено» из меню: дата оплаты — сегодня, «Получено» 100 000 ₽', await until(async () => (await pay.locator('[data-received]').innerText()) === '100 000 ₽') && /^Предоплата:30000:paid:\d{4}-\d{2}-\d{2}/.test(pays()));
await pay.locator('.info__title').first().click();
check('окно правки: «Удалить» слева, поля заполнены', (await dlg(page).locator('.dialog__title').innerText()) === 'Этап оплаты' && (await dlg(page).getByLabel('Сумма, ₽').inputValue()) === '30000' && await dlg(page).getByRole('button', { name: 'Удалить' }).isVisible());
await dlg(page).getByRole('button', { name: 'Удалить' }).click();
await dlg(page).getByRole('button', { name: 'Удалить' }).last().click();
check('удаление этапа с подтверждением: итоги пересчитаны', await until(async () => (await pay.locator('li[data-id]').count()) === 1) && (await pay.locator('[data-total]').innerText()) === '70 000 ₽' && pays().startsWith('Дизайн и вёрстка:70000:paid'));

// ---------------------------------------------------------------------------------------------------------------------
console.log('Вид');
await open(page, `/project/${P.id}/`);
check('после перезагрузки строки и итоги на месте', (await mat.locator('li[data-id]').count()) === 3 && (await mat.locator('[data-count]').innerText()) === '1 из 3 получено' && (await pay.locator('[data-received]').innerText()) === '70 000 ₽');
await pay.scrollIntoViewIfNeeded();
await page.screenshot({ path: `${SHOTS}/9.5-project-light.png` });
await page.emulateMedia({ colorScheme: 'dark' });
await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
await page.waitForTimeout(600);
await page.screenshot({ path: `${SHOTS}/9.5-project-dark.png` });
await page.evaluate(() => { delete document.documentElement.dataset.theme; });
await page.emulateMedia({ colorScheme: 'light' });
await mat.locator('li[data-id]').first().locator('summary.state').click();
await page.screenshot({ path: `${SHOTS}/9.5-state-menu.png` });
await page.keyboard.press('Escape');
await page.mouse.click(300, 600);
for (const path of [`/project/${P.id}/board/`, `/project/${P.id}/wall/`]) {
  await open(page, path);
  check(`на ${path.split('/').filter(Boolean).pop() === 'board' ? 'канбане' : 'в информации'} блоки в колонке тоже есть и рисуются`, (await page.locator('[data-materials] li[data-id]').count()) === 3 && (await page.locator('[data-payments] li[data-id]').count()) === 1);
}

console.log('Телефон 390 px');
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const mp = await phone.newPage();
watch(mp);
await login(mp);
await open(mp, `/project/${P.id}/`);
await mp.locator('.mbar [data-side-toggle]').tap();
check('без горизонтальной прокрутки', await noOverflow(mp));
check('блоки на странице, строки видны', (await mp.locator('[data-materials] li[data-id]').count()) === 3 && await mp.locator('[data-payments] li[data-id]').first().isVisible());
await mp.locator('[data-payments]').scrollIntoViewIfNeeded();
await mp.screenshot({ path: `${SHOTS}/9.5-phone-pay.png` });
await mp.locator('[data-materials]').scrollIntoViewIfNeeded();
await mp.screenshot({ path: `${SHOTS}/9.5-phone-mat.png` });
await mp.locator('[data-materials] li[data-id]').first().locator('summary.state').tap();
const menuBox = await mp.locator('[data-materials] li[data-id]').first().locator('.menu__list').boundingBox();
check('меню состояния на телефоне целиком в окне', menuBox && menuBox.x >= 0 && menuBox.x + menuBox.width <= 391, menuBox);
await mp.keyboard.press('Escape');
await mp.locator('[data-materials] [data-add]').tap();
const box = await dlg(mp).boundingBox();
check('окно пункта на телефоне помещается', box && box.width <= 390 && box.x >= 0, box);
await mp.waitForTimeout(600);
await mp.screenshot({ path: `${SHOTS}/9.5-phone-dialog.png` });
check('на телефоне нет горизонтальной прокрутки и с окном', await noOverflow(mp));

check('ошибок в консоли нет', errors.length === 0, errors.slice(0, 3));
await browser.close();
writeFileSync(`${SHOTS}/9.5.done`, 'ok');
summary();
