// Сценарий в headless Chrome: меню «Импорт и экспорт» единообразное на всех страницах (шаг Б, № 868): кнопка в строке .navg__f,
// одинаковые подписи, порядок и значки у одинаковых пунктов, вставка сверху, линия, копирование и скачивание, линия, «Подробнее», Enter, стрелки, End и Escape; три темы, 1440 и 390.
// Запуск: STAND_DIR=... node tools/stand/browser-io-menu.mjs
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

process.on('uncaughtException', (e) => {
  console.log(`  FAIL сценарий оборвался → ${String(e).slice(0, 800)}`);
  process.exit(1);
});
const { chromium } = loadPlaywright();
const s = await new Session().login();
const G = (await s.api('/groups')).data[0].id;
const uw = String(Date.now()).slice(-6);
const P = (await s.api('/projects', { method: 'POST', body: { title: `Меню ${uw}`, group_id: G } })).data;
for (const k of ['wall', 'wall-2', 'goal-path', 'goal-path-2']) await s.api(`/projects/${P.id}/tools/${k}`, { method: 'PATCH', body: { enabled: true } });
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const T = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir.id, title: `Задача ${uw}` } })).data;

const SEP = '—';
const PROMPT = '#i-prompt Скопировать промпт для ИИ';
const SAMPLE = '#i-download Скачать образец структуры';
const PASTE = '#i-paste Вставить данные из чата с ИИ';
const MORE = '#i-info Подробнее';
const TOOL = [PASTE, SEP, '#i-copy Скопировать все данные', PROMPT, SAMPLE, SEP, MORE];
const PROJECT = [PASTE, SEP, '#i-copy Скопировать проект', '#i-copy Скопировать все данные проекта', PROMPT, SAMPLE, SEP, MORE];
const PAGES = {
  'проект: задачи': [`/project/${P.id}/`, PROJECT],
  'проект: канбан': [`/project/${P.id}/board/`, PROJECT],
  'проект: информация': [`/project/${P.id}/wall/`, PROJECT],
  'путь к цели': [`/project/${P.id}/tool/goal-path/`, TOOL],
  'путь к цели 2': [`/project/${P.id}/tool/goal-path-2/`, TOOL],
  'стена': [`/project/${P.id}/tool/wall/`, TOOL],
  'стена 2': [`/project/${P.id}/tool/wall-2/`, TOOL],
  задача: [`/task/${T.id}/`, [PASTE, SEP, '#i-copy Скопировать данные задачи', PROMPT, SAMPLE, SEP, MORE]],
};

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
for (const theme of ['light', 'dark', 'cold']) {
  for (const w of [1440, 390]) {
    console.log(`${theme} ${w}`);
    const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, timezoneId: 'UTC' });
    await ctx.addCookies([...s.cookies].map(([name, value]) => ({ name, value, url: BASE })).concat([{ name: 'office_theme', value: theme, url: BASE }]));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    for (const [name, [url, expected]] of Object.entries(PAGES)) {
      await page.goto(BASE + url);
      await page.waitForLoadState('networkidle');
      const btn = page.locator('.navg__f [data-io]:visible').first();
      check(`${name}: кнопка «Импорт и экспорт» в строке .navg__f`, (await btn.count()) === 1 && /Импорт и экспорт/.test(await btn.textContent()));
      check(`${name}: нет горизонтальной прокрутки`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await btn.focus();
      await page.keyboard.press('Enter');
      check(`${name}: Enter открывает меню`, (await page.locator('.amenu:not([hidden])').count()) === 1);
      const items = await page.locator('.amenu:not([hidden]) > :not(.amenu__more)').evaluateAll((els) => els.map((e) => (e.className.includes('sep') ? '—' : `${e.querySelector('use')?.getAttribute('href')} ${e.textContent.trim()}`)));
      check(`${name}: пункты, значки и линия как в задании`, items.join('|') === expected.join('|'), items);
      check(`${name}: меню целиком в окне`, await page.evaluate(() => { const r = document.querySelector('.amenu').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; }));
      const first = await page.evaluate(() => document.activeElement?.textContent.trim());
      await page.keyboard.press('ArrowDown');
      const second = await page.evaluate(() => document.activeElement?.textContent.trim());
      await page.keyboard.press('End');
      const last = await page.evaluate(() => document.activeElement?.textContent.trim());
      check(`${name}: стрелки и End двигают фокус; первым в фокусе «Вставить…», последним «Подробнее»`, first === 'Вставить данные из чата с ИИ' && first !== second && last === 'Подробнее', [first, second, last]);
      const h0 = await page.evaluate(() => document.querySelector('.amenu').getBoundingClientRect().height);
      await page.keyboard.press('Enter');
      const more = await page.evaluate(() => ({ open: document.querySelector('.amenu__i--more').getAttribute('aria-expanded'), shown: !document.querySelector('.amenu__more').hidden, h: document.querySelector('.amenu').getBoundingClientRect().height, text: document.querySelector('.amenu__more').textContent, inside: (() => { const r = document.querySelector('.amenu').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; })() }));
      check(`${name}: «Подробнее» раскрывается внутри меню, оно становится выше и остаётся в окне`, more.open === 'true' && more.shown && more.h > h0 && more.inside && /Вставить данные из чата с ИИ — /.test(more.text) && more.text.includes('Скопировать'), more);
      await page.keyboard.press('Enter');
      check(`${name}: повторное нажатие сворачивает пояснение`, await page.evaluate(() => document.querySelector('.amenu__more').hidden) && (await page.locator('.amenu:not([hidden])').count()) === 1);
      await page.keyboard.press('Escape');
      check(`${name}: Escape закрывает меню, фокус на кнопке`, (await page.locator('.amenu:not([hidden])').count()) === 0 && await page.evaluate(() => document.activeElement?.hasAttribute('data-io')));
    }
    await ctx.close();
  }
}
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.addCookies([...s.cookies].map(([name, value]) => ({ name, value, url: BASE })));
const page = await ctx.newPage();
await page.goto(`${BASE}/task/${T.id}/`);
await page.waitForLoadState('networkidle');
await page.click('.pathbar [data-settings-open]');
check('окно настроек задачи: кнопок импорта, экспорта, промпта и образца нет', (await page.locator('#item-settings button').allTextContents()).every((t) => !/Markdown|промпт|образец|Импорт|Скопировать/i.test(t)));
await ctx.close();
check('ошибок скриптов нет', errors.length === 0, errors.slice(0, 3));
await browser.close();
summary();
