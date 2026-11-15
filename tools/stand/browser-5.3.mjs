// Сценарий в headless Chrome: доска промтов. Пункт меню задачи, вкладки, импорт из Markdown с предпросмотром, общие,
// частные и дополнительные промты, «Копировать», текст и заметка с автосохранением, отметки с датами, фильтр, ссылка на чат,
// смена вида, удаление, телефон, клиент. Запуск: node tools/stand/browser-5.3.mjs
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
const P = (await s.api('/projects', { method: 'POST', body: { title: `Доска ${uw}`, group_id: groups[0].id } })).data;
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const mk = async (parent_id, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
const task = await mk(dir.id, `Лендинги ${uw}`);
const plain = await mk(dir.id, `Обычная ${uw}`);
const items = async () => (await s.api(`/nodes/${task.id}/prompts`)).data.items;

const MD = [
  '#### Промт: Базовый промт [общий]',
  'Сделай лендинг частного психолога: один HTML-файл, русский язык, адаптив от 360 px.',
  '',
  '# Роль',
  'Ты дизайнер и редактор.',
  '',
  '#### Промт: КПТ, тревога [запущен]',
  'Женщина, 33–36 лет, КПТ-психолог, только онлайн.',
  '',
  '#### Промт: Мужчина для мужчин',
  'Мужчина, 44–48 лет, вторая профессия.',
  '',
  '#### Промт: Гламур: холодный люкс [улучшен]',
  'Женщина, 38–42 года, Москва.',
  '',
  '#### Промт: Промт на улучшение [дополнительный]',
  'Лендинг готов в первом приближении. Доведи его до уровня работы сильной студии.',
].join('\n');

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const login = async (pg, user, pass) => {
  await pg.goto(BASE + '/wp-login.php');
  await pg.fill('#user_login', user);
  await pg.fill('#user_pass', pass);
  await Promise.all([pg.waitForURL((u) => !u.pathname.includes('wp-login')), pg.click('#wp-submit')]);
  await pg.waitForLoadState('networkidle');
};
await login(page, 'admin', 'admin-pass-1');
const clip = () => page.evaluate(() => navigator.clipboard.readText());
const row = (title) => page.locator('.pitem--row', { has: page.locator('[data-prompt-title]', { hasText: title }) });
const card = (title) => page.locator('.pitem--card', { has: page.locator('[data-prompt-title]', { hasText: title }) });
const saved = () => page.waitForResponse((r) => r.url().includes('/prompts/') && r.request().method() === 'PATCH');

console.log('Задача без доски');
await page.goto(`${BASE}/task/${task.id}/`);
check('вкладок задачи нет', await page.locator('nav.tabs').count() === 0);
await page.click('summary[aria-label="Действия с задачей"]');
check('в меню есть «Добавить доску промтов»', await page.locator('[data-board-add]').isVisible());
await Promise.all([page.waitForURL(/\/prompts\/$/), page.click('[data-board-add]')]);
await page.waitForLoadState('networkidle');

console.log('\nПустая доска');
check('открыта вкладка «Доска промтов»', (await page.locator('nav.tabs [aria-current="page"]').textContent()) === 'Доска промтов');
check('три раздела с подсказками', await page.locator('[data-prompt-empty]:visible').count() === 3);
check('фильтр и прогресс скрыты, пока частных нет', await page.locator('[data-prompt-filters]').isHidden() && await page.locator('[data-prompt-progress]').isHidden());
await page.screenshot({ path: `${SHOTS}/5.3-empty.png` });

console.log('\nИмпорт из Markdown');
await page.click('.page-head__actions [data-import]');
await page.fill('.dialog--import textarea', MD);
await page.waitForSelector('.import__summary strong');
const sum = await page.locator('.import__summary').textContent();
check('предпросмотр: пять промтов на доске', sum.includes('5 промтов на доске'), sum);
check('в дереве предпросмотра промты с видом и отметкой', (await page.locator('.import__tree').textContent()).includes('Промт «КПТ, тревога»') && (await page.locator('.import__tree').textContent()).includes('частный, запущен'));
await page.screenshot({ path: `${SHOTS}/5.3-import.png` });
await Promise.all([page.waitForNavigation(), page.click('.dialog--import .btn--primary')]);
await page.waitForLoadState('networkidle');
check('после импорта: 1 общий, 3 частных, 1 дополнительный', (await page.locator('[data-prompt-count]').allTextContents()).join() === '1,3,1');
check('прогресс: запущено 2 из 3, улучшено 1 из 3', (await page.locator('[data-prompt-progress]').textContent()).replace(/\s+/g, ' ').includes('Запущено 2 из 3 Улучшено 1 из 3'));
check('счётчики фильтра', (await page.locator('[data-filter-count]').allTextContents()).join() === '3,1,1,1');
check('состояния строк', (await page.locator('.pitem--row').evaluateAll((els) => els.map((e) => e.dataset.state))).join() === 'work,new,done');
check('у запущенного стоит дата', (await row('КПТ, тревога').locator('[data-prompt-date="used"]').textContent()).startsWith('сегодня'));
await page.screenshot({ path: `${SHOTS}/5.3-board-1440.png`, fullPage: true });
check('стили плана не ломают карточки доски: у карточки есть поля, без нижней черты, ручка видна', await page.locator('.pitem--card').first().evaluate((e) => { const c = getComputedStyle(e); return parseFloat(c.paddingLeft) >= 14 && c.borderBottomWidth === '0px' && getComputedStyle(e.querySelector('.pitem__grip')).opacity === '1'; }));

console.log('\nКопирование и текст');
await card('Базовый промт').locator('[data-prompt-copy]').click();
check('общий промт копируется целиком, заголовок «# Роль» внутри текста', (await clip()).startsWith('Сделай лендинг частного психолога') && (await clip()).includes('\n# Роль\nТы дизайнер'), await clip());
await row('Мужчина для мужчин').locator('[data-prompt-copy]').click();
check('частный копируется без общего', (await clip()) === 'Мужчина, 44–48 лет, вторая профессия.', await clip());
const r2 = row('Мужчина для мужчин');
check('текст свёрнут', await r2.locator('[data-prompt-body]').isHidden());
await r2.locator('[data-prompt-toggle]').click();
check('«Текст» раскрывает поле', await r2.locator('[data-prompt-body]').isVisible() && (await r2.locator('[data-prompt-toggle]').textContent()) === 'Скрыть');
const area = r2.locator('[data-prompt-field="text"]');
await area.fill('Мужчина, 44–48 лет.\n<b>Новосибирск</b> и онлайн.');
await Promise.all([saved(), area.blur()]);
check('текст сохранён как набран', (await items()).find((i) => i.title === 'Мужчина для мужчин').text === 'Мужчина, 44–48 лет.\n<b>Новосибирск</b> и онлайн.');
await area.pressSequentially(' Ещё.');
await saved();
check('текст сохраняется сам после паузы в наборе', (await items()).find((i) => i.title === 'Мужчина для мужчин').text.endsWith('онлайн. Ещё.'));
await r2.locator('[data-prompt-copy]').click();
check('копируется то, что в поле', (await clip()).endsWith('онлайн. Ещё.'));
await page.screenshot({ path: `${SHOTS}/5.3-text-open.png` });
await r2.locator('[data-prompt-toggle]').click();

console.log('\nОтметки и фильтр');
await Promise.all([saved(), r2.locator('[data-prompt-field="improved"]').check()]);
await page.waitForFunction(() => document.querySelectorAll('.pitem--row[data-state="done"]').length === 2);
check('«улучшен» ставит и «запущен», обе даты', await r2.locator('[data-prompt-field="used"]').isChecked() && (await r2.locator('[data-prompt-date="improved"]').textContent()).startsWith('сегодня'));
check('прогресс пересчитан', (await page.locator('[data-progress-improved]').textContent()) === 'Улучшено 2 из 3');
await Promise.all([saved(), r2.locator('[data-prompt-field="used"]').uncheck()]);
await page.waitForFunction(() => document.querySelectorAll('.pitem--row[data-state="new"]').length === 1);
check('снятие «запущен» снимает «улучшен» и даты', !(await r2.locator('[data-prompt-field="improved"]').isChecked()) && (await r2.locator('[data-prompt-date="used"]').textContent()) === '');
await page.locator('.chip--pick', { hasText: 'В работе' }).click();
check('фильтр «В работе» оставляет одну строку', await page.locator('.pitem--row:visible').count() === 1 && await row('КПТ, тревога').isVisible());
await page.locator('.chip--pick', { hasText: 'Все' }).click();
check('«Все» возвращает три строки', await page.locator('.pitem--row:visible').count() === 3);

console.log('\nСсылка, заметка, название');
const r1 = row('КПТ, тревога');
const link = r1.locator('[data-prompt-field="chat_url"]');
check('кнопки «Открыть чат» без ссылки нет', await r1.locator('[data-prompt-open]').isHidden());
await link.fill('claude.ai/chat/abc');
await Promise.all([saved(), link.blur()]);
await r1.locator('[data-prompt-open]').waitFor({ state: 'visible' });
check('к адресу без схемы добавлен https://', (await link.inputValue()) === 'https://claude.ai/chat/abc' && (await r1.locator('[data-prompt-open]').getAttribute('href')) === 'https://claude.ai/chat/abc');
check('ссылка открывается в новой вкладке без доступа к окну', (await r1.locator('[data-prompt-open]').getAttribute('rel')) === 'noopener noreferrer');
await link.fill('https://');
await Promise.all([page.waitForResponse((r) => r.status() === 400), link.blur()]);
check('неверный адрес отмечен и не сохранён', (await link.getAttribute('aria-invalid')) === 'true' && (await items()).find((i) => i.title === 'КПТ, тревога').chat_url === 'https://claude.ai/chat/abc');
await link.fill('https://claude.ai/chat/abc');
await Promise.all([saved(), link.blur()]);
const note = r1.locator('[data-prompt-field="note"]');
await note.fill('Fraunces + Inter, винный и песочный');
await Promise.all([saved(), note.blur()]);
check('заметка сохранена', (await items()).find((i) => i.title === 'КПТ, тревога').note === 'Fraunces + Inter, винный и песочный');
const title = r1.locator('[data-prompt-title]');
await title.click();
await page.keyboard.press('ControlOrMeta+a');
await page.keyboard.type('КПТ и тревога');
await Promise.all([saved(), page.keyboard.press('Enter')]);
check('название правится на месте', (await items()).some((i) => i.title === 'КПТ и тревога'));

console.log('\nДобавление, смена вида, удаление');
await page.click('[data-prompt-add="private"]');
await page.fill('dialog[open] input', 'РПП');
await Promise.all([page.waitForResponse((r) => r.url().endsWith('/prompts') && r.status() === 201), page.click('dialog[open] [type="submit"]')]);
await row('РПП').waitFor();
check('новый частный промт в конце списка, поле текста открыто и в фокусе', await page.locator('.pitem--row').last().locator('[data-prompt-title]').textContent() === 'РПП' && await row('РПП').locator('[data-prompt-field="text"]').evaluate((el) => el === document.activeElement));
check('счётчики после добавления', (await page.locator('[data-filter-count="all"]').textContent()) === '4' && (await page.locator('[data-progress-used]').textContent()) === 'Запущено 2 из 4');
await row('РПП').locator('summary').click();
await Promise.all([page.waitForNavigation(), row('РПП').locator('[data-prompt-kind="extra"]').click()]);
await page.waitForLoadState('networkidle');
check('«Сделать дополнительным» переносит промт в свой раздел', await card('РПП').count() === 1 && (await page.locator('[data-prompt-count]').allTextContents()).join() === '1,3,2');
await card('РПП').locator('summary').click();
await card('РПП').locator('[data-prompt-delete]').click();
check('удаление спрашивает подтверждение', (await page.locator('dialog[open] .dialog__title').textContent()) === 'Удалить промт «РПП»?');
await Promise.all([page.waitForResponse((r) => r.request().method() === 'DELETE'), page.click('dialog[open] .btn--danger')]);
await card('РПП').waitFor({ state: 'detached' });
check('промт удалён, счётчик раздела обновлён', (await page.locator('[data-prompt-count]').allTextContents()).join() === '1,3,1' && (await items()).length === 5);
await page.screenshot({ path: `${SHOTS}/5.3-board-final-1440.png`, fullPage: true });

console.log('\nВыгрузка и вкладки');
await page.click('[data-export-menu] summary');
await page.click('[data-export-mode="full"]');
await page.locator('.toast', { hasText: 'Скопировано (полностью)' }).waitFor();
check('«Скопировать как Markdown → Полностью» содержит промты', (await clip()).includes('#### Промт: Базовый промт [общий]') && (await clip()).includes('#### Промт: КПТ и тревога [частный] [запущен]'), await clip());
await Promise.all([page.waitForNavigation(), page.locator('nav.tabs a', { hasText: 'Задача' }).click()]);
check('вкладка «Задача» ведёт на экран задачи, вкладки на месте', page.url().endsWith(`/task/${task.id}/`) && await page.locator('nav.tabs a').count() === 2);
await page.screenshot({ path: `${SHOTS}/5.3-task-tabs.png` });
await page.click('summary[aria-label="Действия с задачей"]');
check('в меню теперь «Убрать доску промтов»', await page.locator('[data-board-remove]').isVisible() && await page.locator('[data-board-add]').count() === 0);
await page.keyboard.press('Escape');

console.log('\nШирина 1100 и телефон');
await page.setViewportSize({ width: 1100, height: 900 });
await page.goto(`${BASE}/task/${task.id}/prompts/`);
check('на 1100 px страница не шире окна', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
await page.screenshot({ path: `${SHOTS}/5.3-board-1100.png`, fullPage: true });
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const pp = await phone.newPage();
pp.on('pageerror', (e) => errors.push(String(e)));
await login(pp, 'admin', 'admin-pass-1');
await pp.goto(`${BASE}/task/${task.id}/prompts/`);
await pp.waitForLoadState('networkidle');
check('телефон: страница не шире окна', await pp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
check('телефон: кнопки «Копировать» не ниже 36 px', await pp.locator('.pitem--row [data-prompt-copy]').first().evaluate((el) => el.getBoundingClientRect().height >= 36));
await pp.locator('.pitem--row [data-prompt-toggle]').first().tap();
await pp.screenshot({ path: `${SHOTS}/5.3-board-390.png`, fullPage: true });
await pp.goto(`${BASE}/task/${task.id}/`);
await pp.waitForLoadState('networkidle');
check('телефон: на задаче видны вкладки и переключатель блоков', await pp.locator('nav.tabs').isVisible() && await pp.locator('.view-switch').isVisible());
await pp.screenshot({ path: `${SHOTS}/5.3-task-390.png` });
await phone.close();

console.log('\nСнятие доски и задача без неё');
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${BASE}/task/${task.id}/`);
await page.click('summary[aria-label="Действия с задачей"]');
await page.click('[data-board-remove]');
await Promise.all([page.waitForNavigation(), page.click('dialog[open] .btn--primary')]);
await page.waitForLoadState('networkidle');
check('после «Убрать» вкладок нет, промты в базе целы', await page.locator('nav.tabs').count() === 0 && (await items()).length === 5);
await page.goto(`${BASE}/task/${task.id}/prompts/`);
check('адрес доски без признака уводит на задачу', page.url().endsWith(`/task/${task.id}/`));
await page.goto(`${BASE}/task/${plain.id}/`);
check('у обычной задачи вкладок нет', await page.locator('nav.tabs').count() === 0);

// Один ответ 400 ожидаем: проверка неверной ссылки на чат.
check('ошибок в консоли нет, кроме ожидаемого отказа ссылке', errors.filter((e) => !e.includes('status of 400')).length === 0 && errors.length === 1, errors);
await browser.close();
summary();
