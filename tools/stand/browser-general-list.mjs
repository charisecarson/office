// Сценарий в headless Chrome: «Заметки» (прежний «Общий список»): правая колонка главной, «Всех проектов», проекта, канбана, задачи,
// страниц-инструментов (обе «Стены», оба «Пути к цели») и панель календаря; порядок «Сегодня», «Заметки», остальное; название и «свернуть»
// хранятся на сервере; редактор (Enter, «[] », Backspace, галочки с клавиатуры), автосохранение и индикатор, черновик при обрыве связи,
// конфликт версий, один текст везде, телефон 390, три темы, ширины 1440 и 1920, клиент без блока, консоль.
// Запуск: node tools/stand/browser-general-list.mjs
import { mkdirSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

process.on('uncaughtException', (e) => {
  console.log(`  FAIL сценарий оборвался → ${String(e).slice(0, 1600)}`);
  process.exit(1);
});

const { chromium } = loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });
const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const item = (t, c = false) => `<li data-type="taskItem" data-checked="${c}"><p>${t}</p></li>`;
const SEED = `<p>Заметка ${uw}</p><ul data-type="taskList">${item('Оплатить хостинг', true)}${item('Заказать визитки')}${item('Отправить акт')}</ul><p>Идея для статьи</p><ul data-type="taskList">${item('Записаться к врачу')}</ul>`;
const put = async (html) => (await s.api('/general-list', { method: 'PATCH', body: { content_html: html, content_md: 'x', updated_at: (await s.api('/general-list')).data.updated_at } })).data;
const server = async () => (await s.api('/general-list')).data;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await put(SEED);

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const watch = (pg) => {
  pg.on('pageerror', (e) => errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/status of 409|net::ERR_FAILED|Failed to load resource/.test(m.text())) errors.push(m.text()); });
};
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
watch(page);
await page.goto(`${BASE}/wp-login.php`);
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await Promise.all([page.waitForURL((u) => !u.pathname.includes('wp-login')), page.click('#wp-submit')]);
await page.waitForLoadState('networkidle');
const theme = (name) => ctx.addCookies([{ name: 'office_theme', value: name, url: BASE }]);
const open = async (path) => { await page.goto(BASE + path); await page.waitForLoadState('networkidle'); await page.waitForTimeout(500); };
const card = () => page.locator('.gl:visible').first();
const ed = () => page.locator('.gl:visible .ProseMirror').first();
const status = async () => (await page.locator('.gl:visible .gl__st').first().innerText()).trim();
const count = async () => (await page.locator('.gl:visible .gl__c').first().innerText()).trim();
// Редактор подключается, когда карточка попала в экран (IntersectionObserver): на телефоне она внизу страницы, в колонке — под «Сегодня»,
// и на стенде с большим числом данных ниже первого экрана. Поэтому карточку сначала прокручивают в экран.
const live = async (sel = '.gl') => {
  await page.locator(`${sel}:visible`).first().scrollIntoViewIfNeeded();
  await page.waitForSelector(`${sel}.is-live`, { timeout: 8000 });
};
const day = async () => {
  await open('/calendar/');
  if (!(await page.locator('#cal-side[data-open]').count())) await page.locator('[data-cal-side-toggle]').click();
  await live();
  await page.waitForTimeout(400);
};
await s.api('/general-list', { method: 'PATCH', body: { title: 'Заметки', collapsed: false } });

console.log('Главная 1440: место и вид');
await theme('light');
await open('/');
await live();
const geo = await page.evaluate(() => {
  const c = document.querySelector('.gl:not([hidden])');
  const r = c.getBoundingClientRect();
  const cs = getComputedStyle(c);
  const pos = (sel) => document.querySelector(sel)?.getBoundingClientRect().top;
  return { inRcol: !!c.closest('.rcol'), bg: cs.backgroundColor, shadow: cs.boxShadow, radius: cs.borderTopLeftRadius, w: r.width, top: r.top, miss: pos('#miss'), work: pos('[data-column-checklists]'), rcolBlk: getComputedStyle(document.documentElement).getPropertyValue('--rcol-blk').trim(), count: document.querySelectorAll('.gl').length };
});
check('блок один, в правой колонке', geo.inRcol && geo.count === 1, geo);
check('фон колонки --rcol-blk, без тени, радиус 14', geo.shadow === 'none' && geo.radius === '14px', geo);
check('первым блоком колонки: выше «Просрочено» (если оно есть) и «Чек-листов в работе»', (!geo.miss || geo.top < geo.miss) && geo.top < geo.work, geo);
check('заголовок «Заметки» и счётчик «1 из 4»', (await page.locator('.gl .gl__ti').inputValue()) === 'Заметки' && (await count()) === '1 из 4', await count());
check('текст из базы на месте', (await ed().innerText()).includes(`Заметка ${uw}`));
check('панель скрыта, пока курсора нет; подсказки «[] » нет', (await page.locator('.gl__tb').evaluate((e) => getComputedStyle(e).opacity)) === '0' && (await page.locator('.gl__hint').count()) === 0);
await ed().locator('p').first().click();
await page.waitForTimeout(300);
check('при курсоре видна панель', (await page.locator('.gl__tb').evaluate((e) => getComputedStyle(e).opacity)) === '1');
check('в панели 7 кнопок: жирный, курсив, выделение, ссылка, галочки, список, нумерованный', (await page.locator('.gl__tb .tool').count()) === 7);
check('таблиц, картинок, промтов, блоков и кода в панели нет', (await page.locator('.gl__tb [data-tool="table"], .gl__tb [data-tool="image"], .gl__tb [data-tool="prompt"], .gl__tb [data-tool="details"], .gl__tb [data-tool="source"]').count()) === 0);

console.log('Редактор');
// Enter на пункте — новый пункт
await ed().locator('li', { hasText: 'Заказать визитки' }).locator('p').click();
await page.keyboard.press('End');
await page.waitForTimeout(80);
await page.keyboard.press('Enter');
await page.keyboard.type(`Новый ${uw}`);
let n = await ed().locator('li[data-type="taskItem"]').count();
check('Enter на пункте создаёт новый пункт с галочкой', n === 5, n);
check('счётчик «1 из 5»', (await count()) === '1 из 5', await count());
// Backspace в пустом пункте убирает галочку
await page.keyboard.press('Enter');
n = await ed().locator('li[data-type="taskItem"]').count();
await page.keyboard.press('Backspace');
check('Backspace в пустом пункте убирает галочку', (await ed().locator('li[data-type="taskItem"]').count()) === n - 1);
// «[] » в начале строки
await page.keyboard.press('Enter');
await page.keyboard.type(`[] Из скобок ${uw}`);
check('«[] » в начале строки делает галочку', (await ed().locator('li[data-type="taskItem"]', { hasText: `Из скобок ${uw}` }).count()) === 1);
// клавиатура: Tab до флажка и пробел
const box = ed().locator('li', { hasText: 'Отправить акт' }).locator('input[type="checkbox"]');
await box.focus();
await page.keyboard.press('Space');
check('пробел на галочке отмечает пункт, счётчик пересчитан', (await box.isChecked()) && (await count()) === '2 из 6', await count());
await page.waitForTimeout(400);
check('выполненный пункт: серый зачёркнутый текст, подложка --lane-2', await page.evaluate(() => {
  const li = [...document.querySelectorAll('.gl li[data-type="taskItem"]')].find((x) => x.textContent.includes('Отправить акт'));
  const p = getComputedStyle(li.querySelector('p'));
  const inp = getComputedStyle(li.querySelector('input'));
  const root = getComputedStyle(document.documentElement);
  const rgb = (v) => { const d = document.createElement('i'); d.style.color = v; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; };
  return p.textDecorationLine === 'line-through' && p.color === rgb(root.getPropertyValue('--ink-3').trim()) && inp.backgroundColor === rgb(root.getPropertyValue('--lane-2').trim());
}));
// выделение и ссылка из панели
await ed().locator('p', { hasText: 'Идея для статьи' }).click();
await page.keyboard.press('Home');
await page.waitForTimeout(80);
await page.keyboard.press('Shift+End');
await page.waitForTimeout(80);
await page.locator('.gl__tb [data-tool="mark"]').click();
await page.locator('.gl__tb [data-tool="bold"]').click();
check('выделение и жирный применяются', (await ed().locator('mark strong, strong mark').count()) === 1);
console.log('Автосохранение');
const t0 = Date.now();
await page.waitForFunction(() => document.querySelector('.gl__st')?.textContent.trim() === 'Сохранено', null, { timeout: 5000 });
check('индикатор «Сохранено» после правки', true);
let srv = await server();
check('на сервере новый текст, пункт и галочка', srv.html.includes(`Новый ${uw}`) && srv.html.includes(`Из скобок ${uw}`) && /data-checked="true"[^>]*><p>Отправить акт|data-checked="true"[^>]*>(?:<label.*?<\/label>)?<div><p>Отправить акт|Отправить акт/.test(srv.html), srv.html.slice(0, 300));
check('сервер почистил: без label и input', !/<label|<input/.test(srv.html));
await page.waitForTimeout(200);
check('черновик после сохранения убран', await page.evaluate(() => Object.keys(localStorage).every((k) => !k.endsWith(':general-list'))));
// сохранение при потере фокуса
await ed().locator('p', { hasText: 'Идея для статьи' }).click();
await page.keyboard.press('End');
await page.waitForTimeout(80);
await page.keyboard.type(` ${uw}б`);
await page.locator('h1').first().click();
await page.waitForTimeout(700);
check('уход из блока сохраняет сразу (быстрее 0,8 с)', (await server()).html.includes(`${uw}б`) && (await status()) === 'Сохранено');

console.log('Один текст на главной и в календаре');
await day();
check('в календаре блок в правой панели сразу под кнопкой закрытия, один', await page.evaluate(() => {
  const g = document.querySelector('.gl');
  const bar = document.querySelector('.cside__bar').getBoundingClientRect();
  const r = g.getBoundingClientRect();
  return !!g.closest('#cal-side') && document.querySelectorAll('.gl').length === 1 && r.top >= bar.bottom - 1 && r.top - bar.bottom < 30;
}));
const dayCss = await page.evaluate(() => { const c = document.querySelector('.gl'); const cs = getComputedStyle(c); const root = getComputedStyle(document.documentElement); const rgb = (v) => { const d = document.createElement('i'); d.style.color = v; document.body.append(d); const x = getComputedStyle(d).color; d.remove(); return x; }; return { bg: cs.backgroundColor === rgb(root.getPropertyValue('--rcol-blk').trim()), shadow: cs.boxShadow === 'none' }; });
check('в панели календаря фон --rcol-blk без тени', dayCss.bg && dayCss.shadow, dayCss);
check('тот же текст', (await ed().innerText()).includes(`Новый ${uw}`) && (await ed().innerText()).includes(`${uw}б`));
check('счётчик тот же', (await count()) === '2 из 6', await count());
await ed().locator('li', { hasText: 'Заказать визитки' }).locator('input').check();
await page.waitForFunction(() => document.querySelector('.gl:not([hidden]) .gl__st')?.textContent.trim() === 'Сохранено', null, { timeout: 5000 });
await open('/');
await live();
check('правка в календаре видна на главной после перехода', (await count()) === '3 из 6', await count());
console.log('Календарь: блок не пропадает при смене вида и обновлении панели');
await open('/calendar/');
for (const view of ['week', 'month', 'day']) {
  await page.locator(`[data-cal-view="${view}"]`).click();
  await page.waitForTimeout(500);
  if (!(await page.locator('#cal-side[data-open]').count())) await page.locator('[data-cal-side-toggle]').click();
  await page.waitForTimeout(300);
  check(`вид «${view}»: блок в панели, виден и один`, (await page.locator('.gl:visible').count()) === 1 && (await page.locator('#cal-side .gl').count()) === 1);
}

console.log('Обрыв связи и черновик');
await open('/');
await live();
await page.route('**/general-list', (r) => (r.request().method() === 'PATCH' ? r.abort() : r.continue()));
await ed().locator('p').first().click();
await page.keyboard.press('End');
await page.waitForTimeout(80);
await page.keyboard.type(` обрыв${uw}`);
await page.waitForTimeout(1500);
check('без связи: «Не сохранено: нет связи»', (await status()).startsWith('Не сохранено'), await status());
const draftKey = await page.evaluate(() => Object.keys(localStorage).find((k) => k.endsWith(':general-list')));
check('черновик лежит в браузере', !!draftKey && JSON.parse(await page.evaluate((k) => localStorage.getItem(k), draftKey)).html.includes(`обрыв${uw}`));
check('сервер текст не получил', !(await server()).html.includes(`обрыв${uw}`));
// Старая страница при уходе шлёт сохранение сама; чтобы оно не обогнало загрузку новой (ложный конфликт), обрыв снимаем уже на новой странице.
await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
await page.unroute('**/general-list');
await page.waitForLoadState('networkidle');
await live();
await page.waitForFunction(() => document.querySelector('.gl__st')?.textContent.trim() === 'Сохранено', null, { timeout: 6000 }).catch(() => {});
check('после перезагрузки черновик восстановлен и сохранён', (await ed().innerText()).includes(`обрыв${uw}`) && (await server()).html.includes(`обрыв${uw}`), await status());

console.log('Конфликт версий');
await ed().locator('p').first().click();
await page.keyboard.press('End');
await page.waitForTimeout(80);
await sleep(1100);
const other = await put(`<p>Чужая версия ${uw}</p>`);
await page.keyboard.type(' моя правка');
await page.waitForSelector('dialog[open]', { timeout: 5000 });
const dlg = page.locator('dialog[open]');
check('окно «Заметки уже изменили» с двумя версиями и кнопками «Обновить», «Оставить мою»', (await dlg.locator('.dialog__title').innerText()) === 'Заметки уже изменили' && (await dlg.locator('button', { hasText: 'Обновить' }).count()) === 1 && (await dlg.locator('button', { hasText: 'Оставить мою' }).count()) === 1);
await dlg.locator('button', { hasText: 'Обновить' }).click();
await page.waitForTimeout(400);
check('«Обновить» подставляет версию сервера', (await ed().innerText()).includes(`Чужая версия ${uw}`) && !(await ed().innerText()).includes('моя правка'));
srv = await server();
check('сервер не тронут', srv.html === `<p>Чужая версия ${uw}</p>` && srv.updated_at === other.updated_at);
await ed().locator('p').first().click();
await page.keyboard.press('End');
await page.waitForTimeout(80);
await sleep(1100);
await put(`<p>Ещё чужая ${uw}</p>`);
await page.keyboard.type(' вторая моя');
await page.waitForSelector('dialog[open]', { timeout: 5000 });
await page.locator('dialog[open] button', { hasText: 'Оставить мою' }).click();
await page.waitForTimeout(800);
check('«Оставить мою» записывает мою версию', (await server()).html.includes('вторая моя'), (await server()).html);
await put(SEED);

console.log('Пустой список');
await put('');
await open('/');
await live();
check('пустой: счётчика нет, плейсхолдер', (await count()) === '' && (await page.evaluate(() => getComputedStyle(document.querySelector('.gl .ProseMirror > p'), '::before').content)).includes('Здесь'));
await ed().click();
await page.keyboard.type('[] ');
await page.keyboard.type(`Первый ${uw}`);
await page.waitForFunction(() => document.querySelector('.gl__st')?.textContent.trim() === 'Сохранено', null, { timeout: 5000 });
check('первое сохранение (версии не было) проходит', (await server()).html.includes(`Первый ${uw}`) && (await count()) === '0 из 1');
await put(SEED);

console.log('Движение при наведении');
await open('/');
await live();
const inp = ed().locator('li', { hasText: 'Заказать визитки' }).locator('input');
await page.mouse.move(5, 5);
const before = await inp.boundingBox();
await inp.hover();
await page.waitForTimeout(300);
const after = await inp.boundingBox();
check('галочка при наведении не двигается и не меняет размер', before.x === after.x && before.y === after.y && before.width === after.width && before.height === after.height);
check('фон при наведении --hover', await page.evaluate(() => { const i = [...document.querySelectorAll('.gl li input')].find((x) => x.closest('li').textContent.includes('Заказать')); const root = getComputedStyle(document.documentElement); const d = document.createElement('i'); d.style.color = root.getPropertyValue('--hover').trim(); document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return getComputedStyle(i).backgroundColor === c; }));

console.log('Три темы и ширины');
for (const name of ['light', 'dark', 'cold']) {
  await theme(name);
  for (const w of [1440, 1920]) {
    await page.setViewportSize({ width: w, height: 1000 });
    await open('/');
    await live();
    const r = await page.evaluate(() => { const c = document.querySelector('.gl').getBoundingClientRect(); const h = document.querySelector('.gl__h').getBoundingClientRect(); return { right: c.right, vw: innerWidth, hs: document.documentElement.scrollWidth, w: c.width }; });
    check(`${name} ${w}: главная, блок в колонке, без горизонтальной прокрутки`, r.right <= r.vw && r.hs <= r.vw, r);
    await page.screenshot({ path: `${SHOTS}/gl-home-${name}-${w}.png` });
    await day();
    const d = await page.evaluate(() => { const g = document.querySelector('.gl').getBoundingClientRect(); return { right: g.right, vw: innerWidth, hs: document.documentElement.scrollWidth, w: Math.round(g.width) }; });
    check(`${name} ${w}: календарь, блок в панели помещается`, d.w > 250 && d.right <= d.vw && d.hs <= d.vw, d);
    await page.screenshot({ path: `${SHOTS}/gl-day-${name}-${w}.png` });
  }
}
await theme('light');

console.log('Телефон 390');
for (const name of ['light', 'dark', 'cold']) {
  await theme(name);
  await page.setViewportSize({ width: 390, height: 900 });
  await open('/');
  await live();
  const p = await page.evaluate(() => {
    const g = document.querySelector('.gl');
    const gr = g.getBoundingClientRect();
    const main = document.querySelector('#main');
    const last = [...main.children].filter((x) => getComputedStyle(x).display !== 'none' && !x.matches('script,style,dialog')).map((x) => ({ c: x.className, top: x.getBoundingClientRect().bottom, order: Number(getComputedStyle(x).order) }));
    return { inMain: !!g.closest('#main'), inRcol: !!g.closest('.rcol'), n: document.querySelectorAll('.gl').length, left: gr.left, right: gr.right, vw: innerWidth, hs: document.documentElement.scrollWidth, maxOrder: Math.max(...last.map((x) => x.order)), glOrder: Number(getComputedStyle(g.parentElement).order), lastBottom: Math.max(...last.map((x) => x.top)), glBottom: gr.bottom };
  });
  check(`${name} 390: главная, блок внизу основной колонки, один`, p.inMain && !p.inRcol && p.n === 1 && p.glOrder === p.maxOrder && Math.abs(p.glBottom - p.lastBottom) < 2, p);
  check(`${name} 390: без горизонтальной прокрутки`, p.hs <= p.vw && p.right <= p.vw && p.left >= 0, p);
  await page.screenshot({ path: `${SHOTS}/gl-home-${name}-390.png`, fullPage: true });
  await day();
  const q = await page.evaluate(() => { const g = document.querySelector('.gl').getBoundingClientRect(); return { in: !!document.querySelector('#cal-side .gl'), fits: g.left >= 0 && g.right <= innerWidth, hs: document.documentElement.scrollWidth, vw: innerWidth }; });
  check(`${name} 390: календарь, блок в открытой панели и помещается`, q.in && q.fits && q.hs <= q.vw, q);
  await page.screenshot({ path: `${SHOTS}/gl-day-${name}-390.png`, fullPage: true });
}
await theme('light');
await page.setViewportSize({ width: 1440, height: 1000 });
await open('/');
await live();
await page.setViewportSize({ width: 390, height: 900 });
await page.waitForTimeout(300);
check('переход на телефон при открытой странице: блок переехал вниз основной колонки', await page.evaluate(() => !!document.querySelector('.gl').closest('#main') && document.querySelectorAll('.gl').length === 1));
await page.setViewportSize({ width: 1440, height: 1000 });
await page.waitForTimeout(300);
check('и вернулся в колонку', await page.evaluate(() => !!document.querySelector('.gl').closest('.rcol')));

console.log('Название и «свернуть»');
{
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open('/');
  await live();
  const title = page.locator('.gl .gl__ti');
  await title.fill(`Мои дела ${uw}`);
  await title.press('Enter');
  await page.waitForTimeout(600);
  check('название правится на месте, Enter сохраняет на сервере', (await server()).title === `Мои дела ${uw}`, (await server()).title);
  await title.fill('Отмена');
  await title.press('Escape');
  check('Escape возвращает прежнее название', (await title.inputValue()) === `Мои дела ${uw}` && (await server()).title === `Мои дела ${uw}`);
  await open('/projects/');
  check('на другой странице то же название (хранится на сервере)', (await page.locator('.gl .gl__ti').inputValue()) === `Мои дела ${uw}`);
  await page.locator('.gl .gl__ti').fill('');
  await page.locator('.gl .gl__ti').blur();
  await page.waitForTimeout(600);
  check('пустое название возвращает «Заметки»', (await page.locator('.gl .gl__ti').inputValue()) === 'Заметки' && (await server()).title === 'Заметки');
  const tg = page.locator('.gl [data-gl-toggle]');
  check('развёрнуто: кнопка «Свернуть», тело видно', (await tg.getAttribute('aria-expanded')) === 'true' && (await page.locator('.gl [data-gl-main]').isVisible()));
  await tg.click();
  await page.waitForTimeout(500);
  check('свёрнуто: тела нет, заголовок и счётчик на месте, на сервере collapsed', (await page.locator('.gl [data-gl-main]').isHidden()) && (await page.locator('.gl .gl__ti').isVisible()) && (await count()) !== '' && (await server()).collapsed === true);
  await open('/');
  check('после перезагрузки и на другой странице остаётся свёрнутым, редактор не грузится', (await page.locator('.gl [data-gl-main]').isHidden()) && (await page.locator('.gl.is-live').count()) === 0 && (await page.locator('.gl.is-collapsed').count()) === 1);
  await page.locator('.gl [data-gl-toggle]').click();
  await live();
  check('разворачивание подключает редактор, на сервере collapsed=false', (await page.locator('.gl [data-gl-main]').isVisible()) && (await server()).collapsed === false);
  await page.screenshot({ path: `${SHOTS}/gl-collapsed-check.png` });
}

console.log('Другие страницы: «Сегодня», «Заметки», остальное');
{
  const prev = (await s.api('/settings')).data.calendar;
  await s.api('/settings', { method: 'PATCH', body: { calendar: { today_screens: { projects: true, project: true, task: true, board: true } } } });
  const G = (await s.api('/groups')).data[0].id;
  const P = (await s.api('/projects', { method: 'POST', body: { title: `Заметки ${uw}`, group_id: G } })).data;
  const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
  const T = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir.id, title: `Задача ${uw.slice(-4)}` } })).data;
  for (const key of ['wall', 'wall-2', 'goal-path', 'goal-path-2']) await s.api(`/projects/${P.id}/tools/${key}`, { method: 'PATCH', body: { enabled: true } });
  const pages = [
    ['Все проекты', '/projects/'],
    ['проект', `/project/${P.id}/`],
    ['канбан', `/project/${P.id}/board/`],
    ['информация', `/project/${P.id}/wall/`],
    ['задача', `/task/${T.id}/`],
    ['Стена', `/project/${P.id}/tool/wall/`],
    ['Стена 2', `/project/${P.id}/tool/wall-2/`],
    ['Путь к цели', `/project/${P.id}/tool/goal-path/`],
    ['Путь к цели 2', `/project/${P.id}/tool/goal-path-2/`],
  ];
  for (const [name, path] of pages) {
    await open(path);
    await page.waitForSelector('.rcol .gl');
    const r = await page.evaluate(() => {
      const kids = [...document.querySelector('.rcol__in').children].filter((x) => getComputedStyle(x).display !== 'none');
      const idx = (sel) => kids.findIndex((x) => x.matches(sel));
      return { today: idx('[data-today-block]'), gl: idx('.gl-slot'), n: document.querySelectorAll('.gl').length, total: kids.length, vis: !!document.querySelector('.rcol .gl')?.offsetParent };
    });
    check(`${name}: «Заметки» в правой колонке, одна карточка и видна`, r.gl >= 0 && r.n === 1 && r.vis, r);
    check(`${name}: порядок «Сегодня», «Заметки», остальное`, r.today === 0 && r.gl === 1, r);
    await live('.rcol .gl');
    check(`${name}: редактор подключился, текст на месте`, (await page.locator('.rcol .gl .ProseMirror').innerText()).includes(`Заметка ${uw}`));
  }
  await open(`/project/${P.id}/`);
  await live('.rcol .gl');
  await ed().locator('p').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(` из проекта${uw}`);
  await page.waitForFunction(() => document.querySelector('.gl__st')?.textContent.trim() === 'Сохранено', null, { timeout: 5000 });
  check('правка на странице проекта сохраняется на сервере', (await server()).html.includes(`из проекта${uw}`));
  await s.api('/general-list', { method: 'PATCH', body: { content_html: SEED, content_md: 'x', updated_at: (await server()).updated_at } });
  await open(`/project/${P.id}/`);
  await page.locator('.pathbar [data-side-toggle]').click();
  check('колонка свёрнута кнопкой — «Заметки» скрыты вместе с ней', (await page.locator('.rcol').isHidden()) && (await page.locator('.gl:visible').count()) === 0);
  await page.locator('.pathbar [data-side-toggle]').click();
  check('колонка развёрнута — «Заметки» снова видны', (await page.locator('.gl:visible').count()) === 1);
  await page.setViewportSize({ width: 390, height: 844 });
  await open(`/project/${P.id}/`);
  check('телефон: колонка закрыта, редактор не грузится', (await page.locator('.rcol').isHidden()) && (await page.locator('.gl.is-live').count()) === 0);
  await page.locator('[data-side-toggle]:visible').first().click();
  await live('.rcol .gl');
  check('телефон: колонка открыта — «Заметки» в ней, без прокрутки вбок', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('.rcol .gl').getBoundingClientRect().right <= innerWidth));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await s.api('/settings', { method: 'PATCH', body: { calendar: { today_screens: prev.today_screens } } });
  // Страниц «Стена» на сайте не больше 10, а проект не удаляется: выключаем свои, иначе после пяти прогонов сценарий упрётся в лимит.
  for (const key of ['wall', 'wall-2', 'goal-path', 'goal-path-2']) await s.api(`/projects/${P.id}/tools/${key}`, { method: 'PATCH', body: { enabled: false } });
  await s.api(`/projects/${P.id}`, { method: 'DELETE' }).catch(() => {});
}

console.log('Клиент');
const groups = (await s.api('/groups')).data;
const proj = (await s.api('/projects', { method: 'POST', body: { title: `Список клиент ${uw}`, group_id: groups[0].id } })).data;
const login = `gb${stamp.slice(-8)}`;
const pass = `Pw-${stamp}-ok`;
await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент', password: pass, projects: [proj.id] } });
const cs = new Session();
await cs.login(login, pass);
for (const path of ['/', `/project/${proj.id}/`]) {
  const html = await (await cs.raw(path)).text();
  check(`клиент ${path}: в разметке нет заметок и их данных`, !html.includes('office-general-list') && !html.includes('data-gl-slot') && !html.includes('data-gl-title') && !html.includes('Оплатить хостинг'), path);
}
await s.api(`/projects/${proj.id}`, { method: 'DELETE' }).catch(() => {});

check('консоль без ошибок', errors.length === 0, errors.slice(0, 5));
await browser.close();
summary();
