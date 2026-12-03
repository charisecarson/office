// Сценарий в headless Chrome: поиск шага 4.4 (строка в панели, страница /search/, переходы к объектам, архив, телефон).
// Запуск: node tools/stand/browser-4.4.mjs. Снимки экранов кладёт в SHOTS (по умолчанию /tmp/shots).
import '../../tests/dom.mjs';
import { mkdirSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';
import { noteFromMarkdown, disposeConverter } from '../../src/js/editor/convert.js';

const { chromium } = loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const groups = (await s.api('/groups')).data;
const mkProject = async (title) => (await s.api('/projects', { method: 'POST', body: { title, group_id: groups[0].id } })).data;
const mk = async (parent_id, title, extra) => {
  const node = (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
  if (extra) await s.api(`/nodes/${node.id}`, { method: 'PATCH', body: extra });
  return node;
};
const note = async (node_id, title, md) => {
  const c = noteFromMarkdown(md);
  return (await s.api('/notes', { method: 'POST', body: { node_id, title, content_html: c.html, content_md: c.md } })).data;
};
const card = async (scope, node_id, title, card_type, md) => {
  const c = noteFromMarkdown(md);
  const body = { scope, title, card_type, content_html: c.html, content_md: c.md };
  if (node_id) body.node_id = node_id;
  return (await s.api('/notes', { method: 'POST', body })).data;
};

const P = await mkProject(`Сайт ${uw}`);
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const t1 = await mk(dir.id, `Главная страница ${uw}`, { status: 'in_progress' });
const t2 = await mk(dir.id, `Блок <header> ${uw}`);
const t3 = await mk(dir.id, `Старая задача ${uw}`);
const n1 = await note(t1.id, 'Поля формы', `Проверить страницы по ТЗ заказчика. ${uw}`);
const w1 = await card('wall', P.id, `Доступы ${uw}`, 'data', `Панель хостинга ${uw}`);
const r1 = await card('reference', null, `Справочник ${uw}`, 'link', `[Документация](https://developer.wordpress.org) ${uw}`);
await s.api(`/nodes/${t3.id}/archive`, { method: 'POST' });

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
// 404 в консоли ждём сами: архивная задача по прямой ссылке отвечает 404.
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource.*\b404\b/.test(m.text())) errors.push(m.text()); });
await context.addInitScript(() => { window.__rejections = []; window.addEventListener('unhandledrejection', (e) => window.__rejections.push(String(e.reason))); });

await page.goto(BASE + '/wp-login.php');
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await page.click('#wp-submit');
await page.waitForLoadState('networkidle');

const search = (q, archive = false) => `${BASE}/search/?q=${encodeURIComponent(q)}${archive ? '&archive=1' : ''}`;
const hits = (g) => page.locator(`[data-search-group="${g}"] .hit`);
const hitTitles = (g) => page.locator(`[data-search-group="${g}"] .hit__title`).allInnerTexts();
const marks = () => page.locator('.hit mark').allInnerTexts();

console.log('\nСтрока в боковой панели');
await page.goto(BASE + '/');
await page.hover('.rail__item--projects');
await page.waitForTimeout(500);
check('панель проектов открыта, в ней строка поиска с подписью для читалки', await page.locator('.nav-panel[data-open] input[name="q"]').isVisible() && (await page.locator('label[for="nav-search-q"]').innerText()).length > 0);
await page.fill('.nav-panel input[name="q"]', 'страницу');
await page.screenshot({ path: `${SHOTS}/search-nav-1920.png` });
await page.press('.nav-panel input[name="q"]', 'Enter');
await page.waitForURL(/\/search\/\?q=/);
check('Enter в панели открывает страницу поиска с запросом', new URL(page.url()).searchParams.get('q') === 'страницу', page.url());

console.log('\nПустая страница');
await page.goto(BASE + '/search/');
check('заголовок окна «Поиск»', /^Поиск ·/.test(await page.title()), await page.title());
check('фокус сразу в строке запроса', await page.evaluate(() => document.activeElement?.id === 'search-q'));
check('подсказка вместо результатов, без «ничего не найдено»', (await page.locator('[data-search-hint]').count()) === 1 && (await page.locator('[data-search-none]').count()) === 0 && (await page.locator('[data-search-group]').count()) === 0);
check('значок «Поиск» в колонке текущий', (await page.locator('.rail__item[aria-current="page"]').getAttribute('aria-label')) === 'Поиск');
check('флажок архива выключен', !(await page.locator('[data-search-archive]').isChecked()));

console.log('\nРезультаты');
await page.fill('#search-q', `страницу ${uw}`);
await page.press('#search-q', 'Enter');
await page.waitForURL(/\/search\/\?q=/);
check('в строке остался запрос', (await page.inputValue('#search-q')) === `страницу ${uw}`);
check('итог: «Найдено 2: 1 проект или задача, 1 пост»', (await page.locator('[data-search-meta]').innerText()).trim() === 'Найдено 2: 1 проект или задача, 1 пост', await page.locator('[data-search-meta]').innerText());
check('две группы: «Проекты и задачи», «Заметки»; карточек нет', (await page.locator('[data-search-group]').count()) === 2 && (await page.locator('[data-search-group="cards"]').count()) === 0);
check('задача «Главная страница»: слово «страницу» нашло «страница»', (await hitTitles('nodes')).join('|') === `Главная страница ${uw}`, await hitTitles('nodes'));
check('заметка «Поля формы» найдена по тексту', (await hitTitles('notes')).join('|') === 'Поля формы', await hitTitles('notes'));
const m = await marks();
check('подсвечены слова целиком: «страница» в названии, «страницы» во фрагменте, уникальное слово', m.some((x) => x.toLowerCase() === 'страница') && m.some((x) => x.toLowerCase() === 'страницы') && m.some((x) => x === uw), m);
check('у задачи кружок статуса «В работе», вид «Задача»', (await hits('nodes').first().locator('.st-dot').getAttribute('data-status')) === 'in_progress' && (await hits('nodes').first().locator('.hit__kind').innerText()) === 'Задача');
// В проекте одно «Общее»: оно неявное, в пути его нет (DECISIONS № 719).
check('путь до задачи: проект ссылкой, без неявного «Общее»', (await hits('nodes').first().locator('.hit__crumb').allInnerTexts()).join('|') === `Сайт ${uw}`);
check('путь до заметки заканчивается задачей', (await hits('notes').first().locator('.hit__crumb').allInnerTexts()).join('|') === `Сайт ${uw}|Главная страница ${uw}`);
await page.screenshot({ path: `${SHOTS}/search-1920.png` });

console.log('\nПереходы');
await hits('nodes').first().locator('.hit__crumb').first().click();
await page.waitForURL(`${BASE}/project/${P.id}/`);
check('звено пути «проект» ведёт на проект', (await page.locator('.page-title').innerText()).includes(`Сайт ${uw}`));
await page.goto(search(`страницу ${uw}`));
await hits('notes').first().locator('.hit__title').click();
await page.waitForURL(`${BASE}/task/${t1.id}/#note-${n1.id}`);
check('заметка открывается на экране задачи с якорем', await page.evaluate((id) => document.querySelector(':target')?.id === `note-${id}`, n1.id));
check('заметка на экране видна', await page.locator(`#note-${n1.id}`).isVisible());
await page.goto(search(uw));
await hits('cards').filter({ hasText: `Доступы ${uw}` }).locator('.hit__title').click();
await page.waitForURL(`${BASE}/project/${P.id}/wall/#card-${w1.id}`);
check('карточка сводной открывается на стене и подсвечена якорем', await page.evaluate((id) => document.querySelector(':target')?.id === `card-${id}` && document.querySelector(':target').getBoundingClientRect().top >= 0, w1.id));
await page.goto(search(uw));
await hits('cards').filter({ hasText: `Справочник ${uw}` }).locator('.hit__title').click();
await page.waitForURL(`${BASE}/reference/#card-${r1.id}`);
check('карточка справочника открывается в справочнике с якорем', await page.evaluate((id) => document.querySelector(':target')?.id === `card-${id}`, r1.id));
await page.goto(search(uw));
await page.locator('.hit', { hasText: `Справочник ${uw}` }).locator('.hit__crumb').click();
await page.waitForURL(`${BASE}/reference/`);
check('звено «Справочник» ведёт в справочник', (await page.locator('.page-title').innerText()) === 'Справочник');

console.log('\nВиды результатов');
await page.goto(search(uw));
check('три группы: проекты и задачи, заметки, карточки', (await page.locator('[data-search-group]').count()) === 3);
check('в «Проектах и задачах»: проект и две неархивные задачи', (await hitTitles('nodes')).length === 3, await hitTitles('nodes'));
check('карточки: «Информация · Данные» и «Справочник · Ссылка»', (await page.locator('[data-search-group="cards"] .hit__kind').allInnerTexts()).sort().join('|') === 'Информация · Данные|Справочник · Ссылка', await page.locator('[data-search-group="cards"] .hit__kind').allInnerTexts());
check('счётчик у заголовка группы', (await page.locator('[data-search-group="nodes"] .section-title .count').innerText()) === '3');
const none = page.locator('.hit__title--none');
check('нет заметок без названия среди результатов этого запроса', (await none.count()) === 0);

console.log('\nЭкранирование');
await page.goto(search(`header ${uw}`));
check('название «Блок <header>» показано текстом, тег не вставлен', (await hitTitles('nodes')).join('|') === `Блок <header> ${uw}` && (await page.locator('.hits header').count()) === 0, await hitTitles('nodes'));
check('слово «header» подсвечено внутри названия', (await marks()).includes('header'), await marks());
const evil = '"><img src=x onerror="window.__xss=1"> <script>window.__xss=2</script>';
await page.goto(search(evil + ' ' + uw));
await page.waitForTimeout(300);
check('запрос с разметкой не выполняется и не вставляется', (await page.evaluate(() => window.__xss)) === undefined && (await page.locator('.page img').count()) === 0 && (await page.inputValue('#search-q')).includes('<img'), await page.evaluate(() => window.__xss));

console.log('\nАрхив');
await page.goto(search(`старая ${uw}`));
check('архивная задача по умолчанию не находится, сказано, что искать в архиве можно', (await page.locator('[data-search-none]').count()) === 1 && /Искать и в архиве/.test(await page.locator('[data-search-none]').innerText()));
await page.locator('.switch', { hasText: 'Искать и в архиве' }).click();
await page.waitForURL(/archive=1/);
check('флажок сразу повторяет поиск, остался включённым', (await page.locator('[data-search-archive]').isChecked()) && (await hitTitles('nodes')).join('|') === `Старая задача ${uw}`, await hitTitles('nodes'));
check('результат помечен «в архиве»', (await hits('nodes').first().locator('.hit__tag').innerText()) === 'в архиве' && (await hits('nodes').first().getAttribute('data-archived')) !== null);
await hits('nodes').first().locator('.hit__title').click();
await page.waitForLoadState('load');
check('ссылка на архивную задачу ведёт на экран «в архиве» со ссылкой на архив', /в архиве/i.test(await page.locator('main').innerText()) && (await page.locator('main a[href$="/archive/"]').count()) > 0);
await page.goto(search(uw, true));
await page.locator('.switch', { hasText: 'Искать и в архиве' }).click();
await page.waitForURL((u) => !u.search.includes('archive=1'));
check('выключение флажка убирает архив из результатов', (await hitTitles('nodes')).length === 3 && !(await page.locator('[data-search-archive]').isChecked()));

console.log('\nОшибки и пустой результат');
await page.goto(search('я'));
check('одна буква: сообщение с советом, не результаты', /хотя бы два знака/.test(await page.locator('[data-search-error]').innerText()) && (await page.locator('[data-search-group]').count()) === 0);
await page.goto(search('несуществующееслово'));
check('ничего не найдено: сообщение с запросом', /«несуществующееслово» ничего нет/.test(await page.locator('[data-search-none]').innerText()));
await page.goto(search('а'.repeat(250)));
check('слишком длинный запрос: сообщение, страница цела', /не длиннее 200/.test(await page.locator('[data-search-error]').innerText()));
await page.goto(`${BASE}/search/?q[]=x`);
check('q массивом не ломает страницу', (await page.locator('.page-title').innerText()) === 'Поиск' && (await page.locator('[data-search-hint]').count()) === 1);

console.log('\nНастройки');
await page.goto(`${BASE}/settings/`);
check('в настройках: поиск с полнотекстовым индексом', /Поиск\s+полнотекстовый индекс создан/.test((await page.locator('.facts').innerText()).replace(/\n/g, ' ')), await page.locator('.facts').innerText());

console.log('\nБез полнотекстового индекса');
if (process.env.STAND_DIR) {
  const { execFileSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const install = (phase) => execFileSync('php', [fileURLToPath(new URL('./install.php', import.meta.url)), `${process.env.STAND_DIR}/wp`, BASE, phase], { stdio: 'pipe' });
  install('fulltext-drop');
  await page.goto(search(`страницу ${uw}`));
  check('без индекса результаты те же, а в итоговой строке сказано про индекс', (await hitTitles('nodes')).join('|') === `Главная страница ${uw}` && /Полнотекстового индекса нет/.test(await page.locator('[data-search-meta]').innerText()), await page.locator('[data-search-meta]').innerText());
  check('подсветка работает и без индекса', (await marks()).length >= 2, await marks());
  install('fulltext');
  await page.goto(search(`страницу ${uw}`));
  check('индекс вернулся: подсказки про индекс нет', !/Полнотекстового индекса нет/.test(await page.locator('[data-search-meta]').innerText()) && (await hitTitles('nodes')).length === 1);
} else {
  console.log('  (STAND_DIR не задан: проверка без индекса пропущена)');
}

console.log('\nГость');
const guestCtx = await browser.newContext();
const guest = await guestCtx.newPage();
await guest.goto(search(uw));
check('гостя поиск уводит на вход', /wp-login\.php/.test(guest.url()), guest.url());
await guestCtx.close();

console.log('\nШирина экрана');
const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
for (const w of [1366, 1100, 800]) {
  await page.setViewportSize({ width: w, height: 900 });
  await page.goto(search(uw));
  check(`${w} px: страница не шире экрана`, await noOverflow());
  await page.screenshot({ path: `${SHOTS}/search-${w}.png` });
}
await page.setViewportSize({ width: 1920, height: 1080 });

console.log('\nТелефон 390 px');
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const pp = await phone.newPage();
const phoneErrors = [];
pp.on('pageerror', (e) => phoneErrors.push(String(e)));
await pp.goto(BASE + '/wp-login.php');
await pp.fill('#user_login', 'admin');
await pp.fill('#user_pass', 'admin-pass-1');
await pp.click('#wp-submit');
await pp.waitForLoadState('networkidle');
await pp.goto(BASE + '/');
await pp.locator('.nav-toggle').first().tap();
await pp.locator('.rail__item--projects').tap();
await pp.waitForTimeout(500);
check('телефон: в меню есть строка поиска, она не уже экрана', await pp.evaluate(() => { const r = document.querySelector('.nav-panel[data-open] input[name="q"]')?.getBoundingClientRect(); return !!r && r.width > 250 && r.right <= window.innerWidth; }));
await pp.screenshot({ path: `${SHOTS}/search-nav-phone-390.png` });
await pp.fill('.nav-panel input[name="q"]', `страницу ${uw}`);
await pp.press('.nav-panel input[name="q"]', 'Enter');
await pp.waitForURL(/\/search\/\?q=/);
check('телефон: результаты показаны, страница не шире экрана', (await pp.locator('.hit').count()) === 2 && await pp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
check('телефон: строка запроса на всю ширину, кнопка ниже', await pp.evaluate(() => { const i = document.querySelector('.search-form__input').getBoundingClientRect(); const b = document.querySelector('.search-form .btn').getBoundingClientRect(); return i.width > 300 && b.top >= i.bottom - 1; }));
await pp.screenshot({ path: `${SHOTS}/search-phone-390.png` });
await pp.locator('.hit__title').first().tap();
await pp.waitForURL(/\/task\/\d+\//);
check('телефон: переход по результату работает', /\/task\/\d+\//.test(pp.url()), pp.url());
check('телефон: ошибок скриптов нет', phoneErrors.length === 0, phoneErrors);
await phone.close();

console.log('\nКонсоль');
const rejected = await page.evaluate(() => window.__rejections);
check('в консоли нет ошибок', errors.length === 0, errors);
check('нет необработанных отказов', rejected.length === 0, rejected);

await s.api(`/notes/${r1.id}`, { method: 'DELETE' });
void t2;
disposeConverter();
await browser.close();
summary();
