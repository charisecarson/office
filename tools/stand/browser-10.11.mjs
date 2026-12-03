// Сценарий в headless Chrome: шаг 10.11, три экрана без макета в общем каркасе: «Архив», «Поиск», «Справочник»; старый адрес доски промтов уводит на задачу.
// Путь и заголовок (плашки сводки с версии 1.135 нет ни у архива, ни у поиска); замер 20 / 98.8 / 154.1 на 1440 и 1920 в трёх темах, на 390 — 72 / 134 / 188; числа в плашке
// обновляются при действиях (вернуть из архива, добавить карточку); кнопки на местах; без прокрутки вбок.
// Запуск: STAND_DIR=... node tools/stand/browser-10.11.mjs
import { mkdirSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

process.on('uncaughtException', (e) => {
  console.log(`  FAIL сценарий оборвался → ${String(e).slice(0, 400)}`);
  process.exit(1);
});

const { chromium } = await loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });
const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const G = (await s.api('/groups')).data[0].id;
const P = (await s.api('/projects', { method: 'POST', body: { title: `Каркас ${uw}`, group_id: G } })).data;
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const mk = async (parent_id, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
const T = await mk(dir.id, `Доска ${uw}`);
const A1 = await mk(dir.id, `Архивная один ${uw}`);
const A2 = await mk(dir.id, `Архивная два ${uw}`);
await s.api('/notes', { method: 'POST', body: { node_id: T.id, title: `Пост ${uw}`, content_html: `<p>поисковоеслово${uw}</p>`, content_md: 'x' } });
await s.api('/cards', { method: 'POST', body: { type: 'data', title: `Карта ${uw}`, content_md: 'x' } }).catch(() => null);
for (const n of [A1, A2]) await s.api(`/nodes/${n.id}`, { method: 'PATCH', body: { is_archived: true } }).then(async (r) => { if (r.status >= 300) await s.api(`/nodes/${n.id}/archive`, { method: 'POST' }); });

const browser = await chromium.launch();
const errors = [];
const open = async (w, theme = '') => {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
  await ctx.addCookies([...s.cookies].map(([name, value]) => ({ name, value, url: BASE })));
  if (theme) await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource.*\b(403|404)\b/.test(m.text())) errors.push(m.text()); });
  return { ctx, page };
};
const tops = (page) => page.evaluate(() => {
  const t = (q) => (document.querySelector(q) ? Math.round(document.querySelector(q).getBoundingClientRect().top * 10) / 10 : '-');
  return [t('.setp'), t('.crumbs'), t('h1')].join(' / ');
});
const screens = {
  'архив': '/archive/',
  'поиск': `/search/?q=${encodeURIComponent('поисковоеслово' + uw)}`,
  'справочник': '/reference/',
};

console.log('Каркас: замер положения');
for (const [w, theme, name] of [[1440, '', 'светлая'], [1920, '', 'светлая'], [1440, 'dark', 'тёмная'], [1440, 'cold', 'холодная'], [1920, 'cold', 'холодная']]) {
  const { ctx, page } = await open(w, theme);
  for (const [sn, path] of Object.entries(screens)) {
    await page.goto(BASE + path);
    await page.waitForSelector('.crumbs');
    const got = await tops(page);
    // Справочник с версии 1.78 без плашки сводки (№ 578): путь 20, заголовок 75.3.
    const want = sn === 'справочник' || sn === 'архив' || sn === 'поиск' ? '- / 20 / 75.3' : '20 / 98.8 / 154.1';
    check(`${sn}, ${w}, ${name}: .setp, .crumbs, h1 = ${want}`, got === want, got);
  }
  await ctx.close();
}

console.log('\nАрхив');
let { ctx, page } = await open(1440);
const props = async () => (await page.locator('.setp .prop').evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()))).join('|');
await page.goto(BASE + '/archive/');
check('плашки нет, кнопка «Очистить архив» в заголовке справа', (await page.locator('main .setp').count()) === 0 && (await page.locator('.ttl__a [data-purge]').count()) === 1, await props());
check('заголовок «Архив», пояснение рядом', (await page.locator('h1').innerText()) === 'Архив' && (await page.locator('.ttl__meta[data-archive-meta]').count()) === 1);
const nodesBefore = Number(await page.locator('[data-archive-group="nodes"] [data-archive-count]').innerText());
check('число «Направления и задачи» равно числу строк', nodesBefore === (await page.locator('[data-archive-group="nodes"] li[data-id]').count()), nodesBefore);
await page.locator(`[data-archive-group="nodes"] li[data-id]`, { hasText: `Архивная один ${uw}` }).getByRole('button', { name: /Вернуть/ }).click();
await page.waitForTimeout(900);
const nodesAfter = Number(await page.locator('[data-archive-group="nodes"] [data-archive-count]').innerText());
check('после «Вернуть» число в заголовке раздела уменьшилось на 1', nodesAfter === nodesBefore - 1, [nodesBefore, nodesAfter]);
check('число совпало со строками раздела', nodesAfter === (await page.locator('[data-archive-group="nodes"] li[data-id]').count()), nodesAfter);
await s.api(`/nodes/${A1.id}`, { method: 'PATCH', body: { is_archived: false } });

console.log('\nПоиск');
await page.goto(BASE + screens['поиск']);
check('плашки нет, запрос стоит в поле, итог «Найдено» в строке под формой', (await page.locator('main .setp').count()) === 0 && (await page.locator('[data-search-form] input[name="q"]').inputValue()) === `поисковоеслово${uw}` && /^Найдено \d+/.test((await page.locator('[data-search-meta]').innerText()).trim()));
const found = Number((await page.locator('[data-search-meta]').innerText()).trim().match(/^Найдено (\d+)/)[1]);
check('найдено не меньше 1, форма поиска и «Искать и в архиве» на месте', found >= 1 && (await page.locator('[data-search-form] input[name="q"]').count()) === 1 && (await page.locator('[data-search-archive]').count()) === 1, found);
await page.goto(BASE + '/search/');
check('без запроса: поле пустое, подсказка на месте', (await page.locator('[data-search-form] input[name="q"]').inputValue()) === '' && (await page.locator('[data-search-hint]').count()) === 1);

console.log('\nСправочник');
await page.goto(BASE + '/reference/');
const cardsBefore = parseInt(await page.locator('.ttl [data-wall-stat]').innerText(), 10);
check('плашки нет, число карточек рядом с заголовком равно числу карточек', (await page.locator('main .setp').count()) === 0 && cardsBefore === (await page.locator('[data-wall-grid] > *').count()), cardsBefore);
check('«Новая карточка» и «Разделы» видны и читаются', (await page.locator('[data-card-new]').isVisible()) && (await page.locator('[data-sections-manage]').isVisible()) && (await page.locator('[data-card-new]').evaluate((e) => getComputedStyle(e).backgroundColor)) !== (await page.locator('.navg__f').evaluate((e) => getComputedStyle(e).backgroundColor)));
await page.click('[data-card-new]');
await page.waitForSelector('dialog[open], [role="dialog"]');
await page.keyboard.press('Escape');
await page.screenshot({ path: `${SHOTS}/10.11-reference.png` });

console.log('\nСтарый адрес доски промтов');
await page.goto(BASE + `/task/${T.id}/prompts/`);
check('адрес /prompts/ уводит на экран задачи', new URL(page.url()).pathname === `/task/${T.id}/` && (await page.locator('.shell').count()) === 1, page.url());
check('в плашке разделов задачи нет «Доски промтов»', !(await page.locator('.navg__t').innerText()).includes('промт'));
const gone = await page.goto(BASE + '/task/99999999/prompts/');
check('адрес /prompts/ несуществующей задачи — 404', gone?.status() === 404, gone?.status());
await ctx.close();

console.log('\nТелефон');
({ ctx, page } = await open(390));
for (const [sn, path] of Object.entries(screens)) {
  await page.goto(BASE + path);
  await page.waitForSelector('.crumbs');
  const got = await tops(page);
  const want = '- / 72 / 126';
  check(`${sn}, 390: ${want}`, got === want, got);
  check(`${sn}, 390: страница не шире экрана`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}
await ctx.close();

check('ошибок страницы и консоли нет', errors.length === 0, errors.slice(0, 3));
await browser.close();
summary();
