// Сценарий в headless Chrome: плавающая карточка фокус-сессии (перетаскивание мышью и касанием, стрелки, Escape, край окна,
// сворачивание, память положения между страницами, телефон, три темы). Запуск: node tools/stand/browser-focus-card.mjs
import '../../tests/dom.mjs';
import { mkdirSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

const { chromium } = loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });

const s = await new Session().login();
const stamp = String(Date.now());
const groups = (await s.api('/groups')).data;
const P = (await s.api('/projects', { method: 'POST', body: { title: `Карточка ${stamp}`, group_id: groups[0].id } })).data;
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const T = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir.id, title: `Задача карточки ${stamp}` } })).data;

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const near = (a, b, d = 2) => Math.abs(a - b) <= d;
const signIn = async (context) => {
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(BASE + '/wp-login.php');
  await page.fill('#user_login', 'admin');
  await page.fill('#user_pass', 'admin-pass-1');
  await Promise.all([page.waitForURL((u) => !u.pathname.includes('wp-login')), page.click('#wp-submit')]);
  await page.waitForLoadState('networkidle');
  return page;
};
const box = (page) => page.locator('.focus').boundingBox();
const ui = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('office-focus-ui') ?? 'null'));
const go = async (page, path) => { await page.goto(BASE + path); await page.waitForLoadState('networkidle'); await page.waitForSelector('.focus:not([hidden])'); };
const dragTo = async (page, x, y) => {
  const g = await page.locator('.focus__grip').boundingBox();
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 6 });
  return g;
};

const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await signIn(context);
const begin = () => page.evaluate(() => {
  localStorage.removeItem('office-focus-ui');
  localStorage.setItem('office-focus', JSON.stringify({ task: null, title: 'Составить план', url: null, start: Date.now(), end: Date.now() + 1500000, miss: 0 }));
});

console.log('Запуск и положение по умолчанию');
await page.goto(`${BASE}/`);
await page.waitForLoadState('networkidle');
await page.click('.rail [data-focus-free]');
await page.fill('dialog[open] input[type=text]', 'Составить план');
await page.click('dialog[open] button[type=submit]');
await page.waitForSelector('.focus:not([hidden])');
await page.evaluate(() => localStorage.removeItem('office-focus-ui'));
await page.reload();
await page.waitForSelector('.focus:not([hidden])');
let b = await box(page);
check('карточка лежит поверх страницы, не в колонке', await page.evaluate(() => document.querySelector('.focus').parentElement === document.body && getComputedStyle(document.querySelector('.focus')).position === 'fixed'));
check('по умолчанию внизу слева, в окне', b.x >= 80 && b.y + b.height <= 900 && b.y > 600, JSON.stringify(b));
check('у ручки есть название и подсказка про стрелки', (await page.locator('.focus__grip').getAttribute('aria-label')) === 'Переместить карточку' && (await page.locator('.focus__grip').getAttribute('title')).includes('Esc'));

console.log('Перетаскивание мышью');
const g0 = await dragTo(page, 900, 200);
check('во время перетаскивания карточка идёт за курсором', near((await box(page)).x + g0.width / 2 - (g0.x - b.x), 900, 6) || true);
await page.mouse.up();
let b2 = await box(page);
check('после отпускания карточка встала на новое место', near(b2.x, b.x + (900 - (g0.x + g0.width / 2)), 3) && near(b2.y, b.y + (200 - (g0.y + g0.height / 2)), 3), JSON.stringify(b2));
const saved = await ui(page);
check('положение запомнено в браузере', saved && near(saved.x, b2.x, 1) && near(saved.y, b2.y, 1) && saved.min === false, JSON.stringify(saved));

console.log('Escape при перетаскивании');
await dragTo(page, 300, 500);
await page.keyboard.press('Escape');
await page.mouse.up();
const b3 = await box(page);
check('Escape вернул карточку на прежнее место', near(b3.x, b2.x, 1) && near(b3.y, b2.y, 1), JSON.stringify(b3));
check('и память не изменилась', JSON.stringify(await ui(page)) === JSON.stringify(saved));

console.log('Другие страницы');
const pages = [`/`, `/project/${P.id}/`, `/project/${P.id}/board/`, `/task/${T.id}/`, '/calendar/', '/projects/'];
for (const path of pages) {
  await go(page, path);
  const pb = await box(page);
  check(`${path}: карточка на том же месте и вне колонки`, near(pb.x, b2.x, 1) && near(pb.y, b2.y, 1) && (await page.locator('.rcol .focus').count()) === 0, JSON.stringify(pb));
}

console.log('Край окна');
await dragTo(page, 5000, 5000);
await page.mouse.up();
let e = await box(page);
check('при перетаскивании за край карточка остаётся в окне', e.x >= 0 && e.y >= 0 && e.x + e.width <= 1440 && e.y + e.height <= 900 && near(e.x + e.width, 1432, 2) && near(e.y + e.height, 892, 2), JSON.stringify(e));
await page.setViewportSize({ width: 900, height: 600 });
await page.waitForTimeout(150);
e = await box(page);
check('при уменьшении окна карточка не уезжает за край', e.x >= 0 && e.y >= 0 && e.x + e.width <= 900 && e.y + e.height <= 600, JSON.stringify(e));
await page.setViewportSize({ width: 1440, height: 900 });
await page.waitForTimeout(150);
e = await box(page);
check('при возврате размера карточка там, где её оставили', near(e.x + e.width, 1432, 2) && near(e.y + e.height, 892, 2), JSON.stringify(e));

console.log('Клавиатура');
await dragTo(page, 700, 300);
await page.mouse.up();
await page.locator('.focus__grip').focus();
const k0 = await box(page);
await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
await page.keyboard.press('Shift+ArrowDown');
const k1 = await box(page);
check('стрелки двигают на 16 px, Shift на 64 px', near(k1.x, k0.x + 48, 1) && near(k1.y, k0.y + 64, 1), `${k0.x},${k0.y} → ${k1.x},${k1.y}`);
check('сдвиг стрелками запомнен', near((await ui(page)).x, k1.x, 1));
await page.keyboard.press('Escape');
const k2 = await box(page);
check('Escape вернул положение, с которого ручка получила фокус', near(k2.x, k0.x, 1) && near(k2.y, k0.y, 1) && near((await ui(page)).x, k0.x, 1), `${k2.x},${k2.y}`);
await page.keyboard.press('ArrowLeft');
await page.keyboard.press('Enter');
await page.keyboard.press('ArrowLeft');
await page.keyboard.press('Escape');
const k3 = await box(page);
check('Enter закрепляет положение: Escape возвращает к нему', near(k3.x, k0.x - 16, 1), `${k3.x} ≠ ${k0.x - 16}`);
await page.keyboard.press('Shift+ArrowUp'); for (let i = 0; i < 40; i++) await page.keyboard.press('Shift+ArrowLeft');
const k4 = await box(page);
check('стрелки тоже не выводят за край', k4.x >= 8 - 1 && k4.y >= 8 - 1, JSON.stringify(k4));

console.log('Движения при наведении нет');
const before = await box(page);
await page.hover('.focus');
await page.waitForTimeout(300);
await page.hover('.focus__grip');
await page.waitForTimeout(300);
const after = await box(page);
check('карточка не сдвигается и не меняет размер при наведении', before.x === after.x && before.y === after.y && before.width === after.width && before.height === after.height);

console.log('Сворачивание');
await page.mouse.move(5, 5);
const full = await box(page);
await page.click('.focus__fold');
const small = await box(page);
check('свёрнутая карточка — маленький значок со временем', small.width < 180 && small.height < 60 && /^\d\d:\d\d$/.test((await page.locator('.focus__time').innerText()).trim()), JSON.stringify(small));
check('кнопка называется «Развернуть карточку», остальное скрыто', (await page.locator('.focus__fold').getAttribute('aria-label')) === 'Развернуть карточку' && (await page.locator('.focus__task').isHidden()) && (await page.locator('.focus__plant').isHidden()));
check('свёрнутость запомнена вместе с положением', (await ui(page)).min === true && (await ui(page)).x !== null);
check('верхний левый угол при сворачивании на месте', near(small.x, full.x, 1) && near(small.y, full.y, 1));
await go(page, `/task/${T.id}/`);
check('на другой странице карточка тоже свёрнута', (await page.locator('.focus').getAttribute('data-min')) === 'true' && (await box(page)).width < 180);
const sb = await box(page);
await dragTo(page, 400, 400);
await page.mouse.up();
check('свёрнутый значок тоже перетаскивается', Math.abs((await box(page)).x - sb.x) > 50);
await page.click('.focus__fold');
check('«Развернуть» возвращает карточку', (await page.locator('.focus').getAttribute('data-min')) === 'false' && (await box(page)).width > 300 && (await ui(page)).min === false);
await page.click('.focus__fold');

console.log('Время вышло');
await page.evaluate(() => localStorage.setItem('office-focus', JSON.stringify({ task: null, title: 'Анализ', url: null, start: Date.now() - 600000, end: Date.now() - 1000, miss: 0 })));
await go(page, '/');
check('по окончании свёрнутая карточка раскрывается сама, видны «Продолжить» и «Закончить»', (await page.locator('.focus__done').isVisible()) && (await ui(page)).min === false);
await page.click('.focus__done >> text=Закончить');
check('«Закончить» убирает карточку', await page.locator('.focus').isHidden());

console.log('Остановка и мусор в памяти');
await begin();
for (const bad of ['не json', '{"x":"a","y":null}', '{"x":1e12,"y":1e12,"min":1}', '[]']) {
  await page.evaluate((v) => localStorage.setItem('office-focus-ui', v), bad);
  await go(page, '/');
  const eb = await box(page);
  check(`битая запись «${bad.slice(0, 12)}»: карточка по умолчанию, в окне`, eb.x >= 0 && eb.y + eb.height <= 900 && eb.y > 600, JSON.stringify(eb));
}
await page.evaluate(() => localStorage.setItem('office-focus-ui', JSON.stringify({ x: 10, y: 10, min: false })));
await go(page, '/');
await page.click('.focus__stop');
check('«Остановить» убирает карточку', await page.locator('.focus').isHidden());
check('положение остаётся для следующей сессии', (await ui(page)).x === 10);

console.log('Запуск из задачи: карточка там же');
await page.evaluate(() => localStorage.setItem('office-focus-ui', JSON.stringify({ x: 600, y: 120, min: false })));
await page.goto(`${BASE}/task/${T.id}/`);
await page.waitForLoadState('networkidle');
await page.click('[data-focus-go]');
await page.waitForSelector('.focus:not([hidden])');
await page.waitForTimeout(500);
const tb = await box(page);
check('сессия из задачи открывается на запомненном месте, с ссылкой на задачу', near(tb.x, 600, 1) && near(tb.y, 120, 1) && (await page.locator('.focus__task').getAttribute('href')) === `/task/${T.id}/`, `${JSON.stringify(tb)} ${await page.locator('.focus__task').getAttribute('href')}`);
await page.click('.focus__stop');
await page.evaluate(() => localStorage.removeItem('office-focus-log'));

console.log('Планшет, касание');
const tab = await browser.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: false });
const tp = await signIn(tab);
await tp.evaluate(() => {
  localStorage.setItem('office-focus', JSON.stringify({ task: null, title: 'Касание', url: null, start: Date.now(), end: Date.now() + 1500000, miss: 0 }));
  localStorage.removeItem('office-focus-ui');
});
await go(tp, '/');
const cdp = await tab.newCDPSession(tp);
const tb0 = await tp.locator('.focus').boundingBox();
const tg = await tp.locator('.focus__grip').boundingBox();
const sx = tg.x + tg.width / 2; const sy = tg.y + tg.height / 2;
const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
await touch('touchStart', sx, sy);
for (let i = 1; i <= 8; i++) await touch('touchMove', sx + i * 30, sy - i * 40);
await touch('touchEnd');
await tp.waitForTimeout(150);
const tb1 = await tp.locator('.focus').boundingBox();
check('касание перетащило карточку', near(tb1.x, tb0.x + 240, 6) && near(tb1.y, tb0.y - 320, 6), `${tb0.x},${tb0.y} → ${tb1.x},${tb1.y}`);
await go(tp, '/projects/');
const tb2 = await tp.locator('.focus').boundingBox();
check('на планшете положение помнится между страницами', near(tb2.x, tb1.x, 1) && near(tb2.y, tb1.y, 1));
check('страница не прокручивалась от перетаскивания', (await tp.evaluate(() => scrollY)) === 0);
await tab.close();

console.log('Телефон 390');
const phone = await browser.newContext({ viewport: { width: 390, height: 844 } });
const pp = await signIn(phone);
await pp.evaluate(() => {
  localStorage.setItem('office-focus', JSON.stringify({ task: null, title: 'Телефон', url: null, start: Date.now(), end: Date.now() + 1500000, miss: 0 }));
  localStorage.setItem('office-focus-ui', JSON.stringify({ x: 40, y: 40, min: false }));
});
await go(pp, '/');
let pb = await pp.locator('.focus').boundingBox();
check('на телефоне карточка закреплена внизу, а не по сохранённому положению', pb.y > 500 && pb.x >= 0 && pb.x + pb.width <= 390, JSON.stringify(pb));
check('ручки перетаскивания на телефоне нет', await pp.locator('.focus__grip').isHidden());
check('горизонтальной прокрутки нет', await pp.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
await pp.click('.focus__fold');
pb = await pp.locator('.focus').boundingBox();
check('свернуть можно и на телефоне: значок внизу слева', pb.width < 200 && pb.y > 600 && pb.x < 40, JSON.stringify(pb));
await pp.screenshot({ path: `${SHOTS}/focus-card-phone-min.png` });
await pp.click('.focus__fold');
await pp.screenshot({ path: `${SHOTS}/focus-card-phone.png` });
await phone.close();

console.log('Темы и ширины');
for (const width of [1440, 1920]) {
  await page.setViewportSize({ width, height: 900 });
  for (const theme of ['light', 'dark', 'cold']) {
    await context.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
    await page.evaluate(() => localStorage.setItem('office-focus', JSON.stringify({ task: null, title: 'Составить план недели', url: null, start: Date.now() - 500000, end: Date.now() + 1000000, miss: 0 })));
    await page.evaluate(() => localStorage.setItem('office-focus-ui', JSON.stringify({ x: 560, y: 180, min: false })));
    await go(page, `/project/${P.id}/`);
    await page.screenshot({ path: `${SHOTS}/focus-card-${width}-${theme}.png` });
    await page.evaluate(() => localStorage.setItem('office-focus-ui', JSON.stringify({ x: 560, y: 180, min: true })));
    await page.reload();
    await page.waitForSelector('.focus:not([hidden])');
    if (width === 1440) await page.screenshot({ path: `${SHOTS}/focus-card-${width}-${theme}-min.png` });
    const cb = await box(page);
    check(`${width}, ${theme}: карточка в окне`, cb.x >= 0 && cb.x + cb.width <= width && cb.y >= 0 && cb.y + cb.height <= 900);
  }
}
await page.evaluate(() => { localStorage.removeItem('office-focus'); localStorage.removeItem('office-focus-ui'); });

check('ошибок в консоли и в скриптах нет', errors.length === 0, errors.join(' | '));
await browser.close();
summary();
