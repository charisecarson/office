// Сценарий в headless Chrome: фокус-сессия. Запуск: node tools/stand/browser-7.4.mjs
import '../../tests/dom.mjs';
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
const P = (await s.api('/projects', { method: 'POST', body: { title: `Фокус ${uw}`, group_id: groups[0].id } })).data;
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const mk = async (title) => (await s.api('/nodes', { method: 'POST', body: { parent_id: dir.id, title } })).data;
const T = await mk(`Задача фокуса ${uw}`);
const T2 = await mk(`Другая ${uw}`);

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(BASE + '/wp-login.php');
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await Promise.all([page.waitForURL((u) => !u.pathname.includes('wp-login')), page.click('#wp-submit')]);
await page.waitForLoadState('networkidle');

console.log('Старт на экране задачи');
await page.goto(`${BASE}/task/${T.id}/`);
await page.waitForLoadState('networkidle');
check('без сессии окошка нет', (await page.locator('.focus').count()) === 0);
const items = await page.locator('[data-focus-start]').evaluateAll((els) => els.map((e) => e.dataset.focusStart).join(','));
check('длины 5–45 с шагом 5', items === '5,10,15,20,25,30,35,40,45');
await page.click('summary[aria-label^="Фокус-сессия"]');
await page.click('[data-focus-start="25"]');
check('окошко показано, время около 25:00', /^2[45]:\d\d$/.test(await page.locator('.focus__time').innerText()));
check('окошко в правой колонке сверху', await page.evaluate(() => document.querySelector('.side .side__scroll')?.firstElementChild?.classList.contains('focus') === true));
check('в окошке название задачи ссылкой', (await page.locator('.focus__task').getAttribute('href')) === `/task/${T.id}/`);
check('время в заголовке вкладки', /^2[45]:\d\d · /.test(await page.title()));
await page.screenshot({ path: `${SHOTS}/focus-run.png` });

console.log('Таймер между страницами');
await page.goto(`${BASE}/`);
await page.waitForLoadState('networkidle');
await page.click('.focus__stop'); await page.waitForTimeout(100); check('«Остановить» крестиком убирает сессию', await page.locator('.focus').isHidden()); await page.evaluate(() => localStorage.clear()); await page.goto(`${BASE}/task/${T.id}/`); await page.click('summary[aria-label^="Фокус-сессия"]'); await page.click('[data-focus-start="25"]'); await page.goto(BASE + '/'); await page.waitForLoadState('networkidle');
check('на главной окошко на месте', await page.locator('.focus').isVisible());
await page.click('.focus__run .btn >> nth=0');
await page.click('.focus__run .btn >> nth=0');
check('«Внимание ушло» считает', (await page.locator('.focus__run .btn').first().innerText()) === 'Внимание ушло · 2');
await page.goto(`${BASE}/task/${T2.id}/`);
await page.waitForLoadState('networkidle');
check('счётчик пережил переход', (await page.locator('.focus__run .btn').first().innerText()) === 'Внимание ушло · 2');
await page.click('summary[aria-label^="Фокус-сессия"]');
await page.click('[data-focus-start="5"]');
check('вторая сессия не стартует, пока идёт первая', /^2[45]:\d\d$/.test(await page.locator('.focus__time').innerText()) && (await page.locator('.toast').count()) > 0);

console.log('Мысль мешает');
await page.click('text=Мысль мешает');
await page.fill('.focus__area', `Купить хлеб ${uw}\n\nи <b>молоко</b>`);
await page.click('.focus__thought button[type="submit"]');
await page.waitForTimeout(700);
const notes = (await s.api(`/nodes/${T.id}/notes`)).data;
const posted = notes.find((n) => n.title === 'Мысль');
check('мысль сохранена постом в задаче сессии, не в открытой', Boolean(posted) && (await s.api(`/nodes/${T2.id}/notes`)).data.length === 0);
check('текст экранирован, без тегов', Boolean(posted) && !posted.view.includes('<b>') && posted.view.includes('&lt;b&gt;'));

console.log('Конец сессии');
await page.evaluate(() => {
  const v = JSON.parse(localStorage.getItem('office-focus'));
  v.start = Date.now() - 301000; v.end = Date.now() - 1000;
  localStorage.setItem('office-focus', JSON.stringify(v));
});
await page.reload();
await page.waitForLoadState('networkidle');
check('показана подсказка про отдых и кнопки', (await page.locator('.focus__msg').innerText()).includes('три длинных выдоха') && await page.locator('text=Продолжить ещё').isVisible());
check('кнопок «Внимание ушло» и «Мысль мешает» нет', !(await page.locator('.focus__run').isVisible()));
check('звука нет: элементов audio нет', (await page.locator('audio').count()) === 0);
await page.screenshot({ path: `${SHOTS}/focus-over.png` });
await page.selectOption('.focus__select', '10');
await page.click('text=Продолжить ещё');
check('продолжение: около 10:00', /^(09|10):\d\d$/.test(await page.locator('.focus__time').innerText()));
await page.evaluate(() => {
  const v = JSON.parse(localStorage.getItem('office-focus'));
  v.start = Date.now() - 301000; v.end = Date.now() - 1000;
  localStorage.setItem('office-focus', JSON.stringify(v));
});
await page.reload();
await page.waitForLoadState('networkidle');
await page.click('.focus__done >> text=Закончить');
check('«Закончить» убирает окошко и запись', (await page.locator('.focus').isHidden()) && (await page.evaluate(() => localStorage.getItem('office-focus'))) === null);

console.log('Защита от подмены записи');
await page.evaluate(() => localStorage.setItem('office-focus', JSON.stringify({ task: 1, title: '<img src=x onerror=alert(1)>', url: 'https://evil.example/', start: Date.now(), end: Date.now() + 60000, miss: 0 })));
await page.goto(`${BASE}/`);
await page.waitForLoadState('networkidle');
check('чужой адрес в записи: окошка нет', (await page.locator('.focus').count()) === 0 || (await page.locator('.focus').isHidden()));
await page.evaluate(() => localStorage.setItem('office-focus', JSON.stringify({ task: 1, title: '<img src=x onerror=alert(1)>', url: '/task/1/', start: Date.now(), end: Date.now() + 60000, miss: 0 })));
await page.goto(`${BASE}/`);
await page.waitForLoadState('networkidle');
check('название выводится текстом, не разметкой', (await page.locator('.focus__task img').count()) === 0 && (await page.locator('.focus__task').innerText()).startsWith('<img'));
await page.evaluate(() => localStorage.removeItem('office-focus'));

console.log('Канбан');
await page.goto(`${BASE}/project/${P.id}/board/`);
await page.waitForLoadState('networkidle');
await page.evaluate(() => localStorage.setItem('office-focus', JSON.stringify({ task: 1, title: 'Т', url: '/task/1/', start: Date.now(), end: Date.now() + 60000, miss: 0 })));
await page.reload();
await page.waitForLoadState('networkidle');
check('на канбане (колонка свёрнута) окошко плавающее и видно', (await page.evaluate(() => document.querySelector('.focus')?.parentElement === document.body)) && (await page.locator('.focus').isVisible()));
await page.evaluate(() => localStorage.removeItem('office-focus'));

console.log('Телефон');
const phone = await browser.newContext({ viewport: { width: 390, height: 844 } });
const pp = await phone.newPage();
await pp.goto(BASE + '/wp-login.php');
await pp.fill('#user_login', 'admin');
await pp.fill('#user_pass', 'admin-pass-1');
await Promise.all([pp.waitForURL((u) => !u.pathname.includes('wp-login')), pp.click('#wp-submit')]);
await pp.goto(`${BASE}/task/${T.id}/`);
await pp.waitForLoadState('networkidle');
await pp.click('summary[aria-label^="Фокус-сессия"]');
await pp.click('[data-focus-start="15"]');
const box = await pp.locator('.focus').boundingBox();
check('на телефоне окошко плавающее, не в колонке', await pp.evaluate(() => document.querySelector('.focus')?.parentElement === document.body));
check('на телефоне окошко в экране, без горизонтальной прокрутки', box.x >= 0 && box.x + box.width <= 390 && (await pp.evaluate(() => document.documentElement.scrollWidth)) <= 390);
await pp.screenshot({ path: `${SHOTS}/focus-phone.png` });

check('ошибок в консоли и в скриптах нет', errors.length === 0, errors.join(' | '));
await browser.close();
summary();
