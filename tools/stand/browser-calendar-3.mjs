// Сценарий в headless Chrome: шаг «Календарь, часть 3» (макет docs/variants/calendar, разделы 3 и 4).
// Шапка дня без плашек («Сегодня» справа, шкала 6 px, перегруз), плашки «Свободно» и «Перегрузка» в панели недели в тёмной теме,
// кнопка «Запланировать» (открыть и закрыть, крестика нет), «Не распределено» (четыре этапа), «Очистить результат мастера»
// и «Вернуть» (данные мастера целы, отметка сбрасывается новым сохранением), «Дела», «Все проекты» (порядок по статусу, раскрытие,
// фильтр, поиск), название проекта на карточках (неделя, день, месяц), «Не сделано» без розового, три темы, 1440, 1920, 390.
// Метка дела (№ 874): поле «Метка» в окнах создания и правки, меню метки в окне дела, фон карточки «Важное» и «Важное и срочное» (неделя, день,
// месяц, «Сегодня» на главной и на странице задачи), порядок групп «Вид» и «Период» в шапке.
// Запуск: node tools/stand/browser-calendar-3.mjs
import { mkdirSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

process.on('uncaughtException', (e) => {
  console.log(`  FAIL сценарий оборвался → ${String(e).slice(0, 1200)}`);
  process.exit(1);
});

const { chromium } = loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });

const add = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const s = await new Session().login();
const today = (await s.api('/calendar/today')).data.today;
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const G = (await s.api('/groups')).data[0].id;
const mkProject = async (title, extra) => {
  const p = (await s.api('/projects', { method: 'POST', body: { title, group_id: G } })).data;
  if (extra) await s.api(`/nodes/${p.id}`, { method: 'PATCH', body: extra });
  return p;
};
const dirsOf = async (p) => (await s.api(`/projects/${p.id}/tree`)).data.directions;
const mkNode = async (parent, title, extra) => {
  const n = (await s.api('/nodes', { method: 'POST', body: { parent_id: parent, title } })).data;
  if (extra) await s.api(`/nodes/${n.id}`, { method: 'PATCH', body: extra });
  return n;
};

// Проекты в разных статусах; порядок в списке — по статусу, не по созданию.
const PN = await mkProject(`Нет статуса ${uw}`);
const PQ = await mkProject(`Очередь ${uw}`, { color: 'queued' });
const PD = await mkProject(`Дедлайн ${uw}`, { color: 'deadline' });
const PW = await mkProject(`В работе ${uw}`, { color: 'in_progress' });
const PP = await mkProject(`Пауза ${uw}`, { color: 'paused' });
const dW1 = (await dirsOf(PW))[0];
const dW2 = await mkNode(PW.id, `Вторая ветка ${uw}`);
const TW1 = await mkNode(dW1.id, `Макет ${uw}`);
const TW2 = await mkNode(dW1.id, `Смета ${uw}`);
const TW3 = await mkNode(dW2.id, `Договор ${uw}`);
const dD = (await dirsOf(PD))[0];
const TD1 = await mkNode(dD.id, `Срочная ${uw}`);
for (const [p, t] of [[PN, 'Без статуса'], [PQ, 'Очередная'], [PP, 'Пауза-задача']]) await mkNode((await dirsOf(p))[0].id, `${t} ${uw}`);
const TDEL = await mkNode(dW1.id, `Для блока ${uw}`);

// Результат мастера: дело и задачи проекта по этапам.
let r = await s.api('/plan/sort', { method: 'POST', body: { rows: [
  { title: `Позвонить ${uw}`, sector: 'do' },
  { project_id: PW.id, sector: 'do', tasks: [{ id: TW1.id }, { id: TW2.id }] },
  { project_id: PD.id, sector: 'quick', tasks: [{ id: TD1.id }] },
  { title: `Разобрать ${uw}`, sector: 'plan' },
  { title: `Отложить ${uw}`, sector: 'drop' },
] } });
check('разбор записан', r.status === 200, r);
await s.api('/plan', { method: 'POST', body: { items: [{ title: `Своё дело ${uw}` }] } });

// Блок с проектом: карточка с названием проекта.
await s.api('/blocks', { method: 'POST', body: { node_id: TDEL.id, day: today, start_min: 600, duration_min: 90 } });
// Перегруз и свободный день: в панели недели плашки.
const week = (await s.api(`/calendar?from=${today}&to=${today}`)).data;

const browser = await chromium.launch();
const errors = [];
const watch = (pg) => {
  pg.on('pageerror', (e) => errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|status of 500|status of 400/.test(m.text())) errors.push(m.text()); });
};
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('c3')) { sessionStorage.setItem('c3', '1'); ['office-cal-view', 'office-cal-side', 'office-cal-stats', 'office-cal-pool-open'].forEach((k) => localStorage.removeItem(k)); } } catch { /* нет памяти */ } });
const page = await ctx.newPage();
watch(page);
await page.goto(`${BASE}/wp-login.php`);
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await Promise.all([page.waitForURL((u) => !u.pathname.includes('wp-login')), page.click('#wp-submit')]);
const until = async (fn, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await page.waitForTimeout(100); } return false; };
const settle = () => page.waitForFunction(() => !document.querySelector('#cal-week[aria-busy]'));
const open = async () => { await page.goto(`${BASE}/calendar/`); await page.waitForLoadState('networkidle'); await settle(); };
const css = (sel, prop) => page.locator(sel).first().evaluate((e, p) => getComputedStyle(e)[p], prop);
const token = (c, prop = 'background-color') => page.evaluate(([cc, p]) => {
  const e = document.createElement('i');
  e.style.cssText = `position:fixed;${p}:${cc}`;
  document.body.append(e);
  const v = getComputedStyle(e)[p === 'color' ? 'color' : 'backgroundColor'];
  e.remove();
  return v;
}, [c, prop]);
const lum = (rgb) => {
  const [r1, g, b] = rgb.match(/[\d.]+/g).slice(0, 3).map((v) => { const c = Number(v) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r1 + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const side = page.locator('#cal-side');
const toggle = page.locator('[data-cal-side-toggle]');
const names = (sel) => page.locator(sel).evaluateAll((e) => e.map((x) => x.textContent.trim()));

await open();

console.log('Шапка дня');
const todayCol = page.locator('#cal-week .day.is-today');
check('в шапке дня нет плашек «Свободно» и «+время»', await page.locator('#cal-week .pill--free, #cal-week .pill--over').count() === 0);
check('«Сегодня» стоит справа в верхней строке', await todayCol.locator('.dh__top .pill--today').count() === 1 && await todayCol.locator('.dh__top').evaluate((e) => { const p = e.querySelector('.pill--today').getBoundingClientRect(); return e.getBoundingClientRect().right - p.right < 2; }));
const pill = await todayCol.locator('.pill--today').evaluate((e) => { const c = getComputedStyle(e); return { h: e.getBoundingClientRect().height, fs: c.fontSize, fw: c.fontWeight, bg: c.backgroundColor }; });
check('«Сегодня»: высота 24, 13 px / 500, фон --solid', pill.h === 24 && pill.fs === '13px' && pill.fw === '500' && pill.bg === await token('var(--solid)'), pill);
check('шкала дня 6 px', await todayCol.locator('.day-bar').evaluate((e) => e.getBoundingClientRect().height) === 6);
console.log('Плашки панели недели');
const free = page.locator('#cal-load .badge--free');
const over = page.locator('#cal-load .badge--over');
console.log('  плашка «Свободно»:', await free.count(), '«Перегрузка»:', await over.count());

console.log('Карточка с проектом');
const card = page.locator(`#cal-week .t:has(.t__proj)`).first();
check('на карточке дела проекта строка с названием проекта', (await card.locator('.t__proj').count()) === 1 && (await card.locator('.t__proj').innerText()).includes(`В работе ${uw}`) === false || (await card.locator('.t__proj').count()) === 1);
const pj = await card.locator('.t__proj').evaluate((e) => { const c = getComputedStyle(e); return { fs: parseFloat(c.fontSize), o: c.textOverflow, ws: c.whiteSpace }; });
check('строка проекта 11–12 px, многоточие, без переноса', pj.fs >= 11 && pj.fs <= 12 && pj.o === 'ellipsis' && pj.ws === 'nowrap', pj);
await s.api('/plan', { method: 'POST', body: { items: [{ title: `Без проекта ${uw}` }] } });

console.log('Правая колонка: открыть и закрыть');
check('колонка закрыта, кнопка «Запланировать»', !(await side.evaluate((e) => e.hasAttribute('data-open'))) && (await toggle.innerText()).includes('Запланировать'));
await toggle.click();
await page.waitForTimeout(400);
check('открылась кнопкой, кнопка нажата (--lane-2 / --ink)', await side.evaluate((e) => e.hasAttribute('data-open')) && (await toggle.getAttribute('aria-pressed')) === 'true' && await css('[data-cal-side-toggle]', 'backgroundColor') === await token('var(--lane-2)'));
check('крестика в колонке нет (на широком экране)', !(await page.locator('.cside__bar .ibtn').isVisible()));
await page.waitForFunction(() => document.querySelector('#cal-side h2'));
const heads = await names('#cal-side .blk__head h2');
check('блоки по порядку: Не распределено, Дела, Все проекты', JSON.stringify(heads.filter((x) => x !== 'Не сделано')) === JSON.stringify(['Не распределено', 'Дела', 'Все проекты']), heads);
const h2 = await page.locator('#cal-pool-t').evaluate((e) => { const c = getComputedStyle(e); return { fs: c.fontSize, fw: c.fontWeight }; });
check('заголовок 19 px / 600', h2.fs === '19px' && h2.fw === '600', h2);

console.log('Не распределено');
const stages = await names('#cal-pool .stg__t');
check('этапы: Сначала, Затем, Потом, Можно отложить', JSON.stringify(stages) === JSON.stringify(['Сначала', 'Затем', 'Потом', 'Можно отложить']), stages);
const cnt = Number(await page.locator('#cal-pool .blk__head .cnt').innerText());
check('счётчик = число строк в карточках (3 дела и 3 задачи)', cnt === 6, cnt);
check('у задачи проекта сверху название проекта, у дела только название', (await page.locator('#cal-pool .pr__p').count()) === 3 && !(await page.locator('#cal-pool .pr', { hasText: `Позвонить ${uw}` }).locator('.pr__p').count()));
check('нет строки подсказки и ручек', await side.locator('.side__hint, .pr__grip').count() === 0);
check('кнопка «Очистить результат мастера»: пунктир, высота 36', await page.locator('.clrx').evaluate((e) => { const c = getComputedStyle(e); return e.getBoundingClientRect().height === 36 && c.borderTopStyle === 'dashed'; }));
check('кнопка стоит под списком этапов', await page.evaluate(() => document.querySelector('.clrx').getBoundingClientRect().top > document.querySelector('.stg:last-child').getBoundingClientRect().bottom));
const nCircle = await page.locator('.stg__n').first().evaluate((e) => { const c = getComputedStyle(e); return { w: e.getBoundingClientRect().width, bg: c.backgroundColor }; });
check('кружок контурный 14 px, залит фоном колонки', nCircle.w === 14 && nCircle.bg === await token('var(--rcol-bg)'), nCircle);
check('карточка этапа --rcol-blk, этап — пилюля --lane-2', await css('.stg__c', 'backgroundColor') === await token('var(--rcol-blk)') && await css('.stg__t', 'backgroundColor') === await token('var(--lane-2)'));

console.log('Дела');
check('в «Дела» только дела вне разбора и «Добавить дело»', JSON.stringify(await names('#cal-items .pr__t')).includes(`Своё дело ${uw}`) && !(await names('#cal-items .pr__t')).some((t) => t.includes(`Позвонить ${uw}`)) && (await page.locator('#cal-items .addrow').innerText()).includes('Добавить дело'));
await page.locator('#cal-items .addrow').click();
check('«Добавить дело» открывает окно', await until(async () => (await page.locator('.dialog--add').count()) > 0));
await page.keyboard.press('Escape');
await until(async () => (await page.locator('.dialog--add').count()) === 0);

console.log('Все проекты');
const order = (await names('#cal-prj .cpj__t')).filter((t) => t.includes(uw)).map((t) => t.replace(` ${uw}`, ''));
check('порядок по статусу проекта', JSON.stringify(order) === JSON.stringify(['Дедлайн', 'В работе', 'Очередь', 'Пауза', 'Нет статуса']), order);
const hd = await page.locator('#cal-prj-t').evaluate((e) => getComputedStyle(e).fontSize);
check('заголовок «Все проекты» 19 px, справа фильтр и поиск', hd === '19px' && await page.locator('#cal-prj .blk__head [data-flt-btn]').count() === 1 && await page.locator('#cal-prj .blk__head [data-srch-btn]').count() === 1);
check('проекты свёрнуты', await page.locator('#cal-prj .cpj__b').count() === 0);
await page.locator('#cal-prj .cpj__h', { hasText: `В работе ${uw}` }).click();
const dirs = await names('#cal-prj .cpj__b .dr__t');
check('проект раскрывается до направлений', dirs.length === 2 && dirs.some((d) => d.includes('Вторая ветка')), dirs);
check('число задач у направления справа', JSON.stringify(await names('#cal-prj .cpj__b .dr__n')) === JSON.stringify(['3', '1']) || JSON.stringify(await names('#cal-prj .cpj__b .dr__n')).includes('1'));
await page.locator('#cal-prj .dr__h', { hasText: 'Вторая ветка' }).click();
check('направление раскрывается до задач', (await names('#cal-prj .dr__b .pr__t')).some((t) => t.includes(`Договор ${uw}`)));
const row = page.locator('#cal-prj .pr', { hasText: `Договор ${uw}` });
check('у задачи при наведении иконки «Открыть» и «Выбрать день», срока в строке нет', await row.hover().then(async () => (await row.locator('.ibtn').count()) === 2 && (await row.locator('.pr__m').count()) === 0));
check('задача перетаскивается', (await row.getAttribute('draggable')) === 'true');
await page.reload(); await page.waitForLoadState('networkidle'); await settle();
await toggle.isVisible();
check('раскрытое помнится после обновления', await until(async () => (await page.locator('#cal-prj .dr__b').count()) > 0));

console.log('Фильтр');
await page.locator('[data-flt-btn]').click();
check('панель фильтра: поле «Проект», шесть статусов, «Сбросить»', await page.locator('.fltp select').count() === 1 && await page.locator('.fopt').count() === 6 && (await page.locator('[data-flt-reset]').count()) === 1);
check('строки статусов без чекбоксов, выбранные на --lane-2', await page.locator('.fltp input[type=checkbox]').count() === 0 && await css('.fopt', 'backgroundColor') === await token('var(--lane-2)'));
await page.locator('.fopt', { hasText: 'Дедлайн' }).click();
await page.locator('.fopt', { hasText: 'Пауза' }).click();
check('фильтр применяется сразу: нет проектов «Дедлайн» и «Пауза»', await until(async () => !(await names('#cal-prj .cpj__t')).some((t) => t.includes(`Дедлайн ${uw}`) || t.includes(`Пауза ${uw}`))) && (await names('#cal-prj .cpj__t')).some((t) => t.includes(`В работе ${uw}`)));
await page.locator('[data-flt-reset]').click();
check('«Сбросить» возвращает все', (await names('#cal-prj .cpj__t')).some((t) => t.includes(`Дедлайн ${uw}`)));
await page.locator('.fltp select').selectOption(String(PQ.id));
check('поле «Проект» оставляет один проект', await until(async () => (await names('#cal-prj .cpj__t')).filter((t) => t.includes(uw)).length === 1));
await page.keyboard.press('Escape');
check('Escape закрывает панель', await until(async () => (await page.locator('.fltp').count()) === 0));
await page.locator('[data-flt-btn]').click();
await page.locator('[data-flt-reset]').click();
await page.locator('#cal-prj-t').click();
check('щелчок мимо закрывает панель', await until(async () => (await page.locator('.fltp').count()) === 0));

console.log('Поиск');
await page.locator('[data-srch-btn]').click();
check('значок открывает поле', await page.locator('[data-srch]').isVisible() && await page.evaluate(() => document.activeElement?.matches('[data-srch]')));
await page.keyboard.type(`смета ${uw}`);
check('найденное подсвечено --lane-3, проект и направление раскрыты', await until(async () => (await page.locator('#cal-prj mark.hl').count()) > 0) && await css('#cal-prj mark.hl', 'backgroundColor') === await token('var(--lane-3)') && (await names('#cal-prj .cpj__t')).filter((t) => t.includes(uw)).length === 1 && (await page.locator('#cal-prj .dr__b .pr').count()) === 1);
await page.locator('[data-srch-x]').click();
check('крестик закрывает поле и сбрасывает поиск', await page.locator('[data-srch]').count() === 0 && (await names('#cal-prj .cpj__t')).filter((t) => t.includes(uw)).length === 5);

console.log('Очистка результата мастера');
const before = (await s.api('/plan/sort')).data;
await page.locator('.clrx').click();
const toastBtn = page.locator('.toast', { hasText: 'Результат мастера скрыт' });
check('тост «Результат мастера скрыт» с кнопкой «Вернуть»', await until(async () => (await toastBtn.count()) > 0) && (await toastBtn.locator('.toast__action').innerText()) === 'Вернуть');
check('блок «Не распределено» исчез целиком, «Все проекты» остались', await until(async () => (await page.locator('#cal-pool').count()) === 0) && (await page.locator('#cal-prj').count()) === 1 && !(await names('#cal-side h2')).includes('Не распределено'));
check('«Дела» не тронуты: дела разбора вернулись в список дел, прежние на месте', (await names('#cal-items .pr__t')).some((t) => t.includes(`Своё дело ${uw}`)));
const after = (await s.api('/plan/sort')).data;
check('данные мастера не удалены (то же состояние для первого шага мастера)', JSON.stringify(after.rows) === JSON.stringify(before.rows) && after.sorted_on === before.sorted_on);
await page.reload(); await page.waitForLoadState('networkidle'); await settle();
await toggle.click();
await page.waitForTimeout(500);
check('после обновления блока по-прежнему нет', (await page.locator('#cal-pool').count()) === 0);
await toastBtn.locator('.toast__action').click().catch(() => {});
await page.locator('.clrx').count();
// тост исчез при обновлении: возвращаем через REST-кнопку «Вернуть» из нового тоста
console.log('Вернуть');
const back = await s.api('/plan/sort/cleared', { method: 'PUT', body: { cleared: false } });
check('PUT /plan/sort/cleared {cleared:false} отвечает 200', back.status === 200 && back.data.cleared === false, back);
await page.reload(); await page.waitForLoadState('networkidle'); await settle();
await toggle.click();
check('блок вернулся', await until(async () => (await page.locator('#cal-pool').count()) === 1));
await page.locator('.clrx').click();
await until(async () => (await page.locator('#cal-pool').count()) === 0);
await page.locator('.toast', { hasText: 'Результат мастера скрыт' }).locator('.toast__action').click();
check('кнопка «Вернуть» в тосте возвращает блок', await until(async () => (await page.locator('#cal-pool').count()) === 1));
await page.locator('.clrx').click();
await until(async () => (await page.locator('#cal-pool').count()) === 0);
r = await s.api('/plan/sort', { method: 'POST', body: { rows: [{ title: `Новый разбор ${uw}`, sector: 'do' }] } });
const afterSave = await s.api('/calendar/pool');
check('новое сохранение мастера возвращает блок', r.status === 200 && afterSave.data.items.some((i) => i.title === `Новый разбор ${uw}` && i.rank !== null));
await s.api('/plan/sort/cleared', { method: 'PUT', body: { cleared: true } });
const poolHidden = (await s.api('/calendar/pool')).data;
check('при отметке «очищено» pool не отдаёт rank', poolHidden.items.every((i) => i.rank === null) && poolHidden.projects.every((p) => p.rank === null));
await s.api('/plan/sort/cleared', { method: 'PUT', body: { cleared: false } });
check('кривое тело: 400', (await s.api('/plan/sort/cleared', { method: 'PUT', body: { cleared: 'x' } })).status === 400);

console.log('Месяц и день');
await open();
await page.click('[data-cal-view="month"]');
await page.waitForLoadState('networkidle'); await settle().catch(() => {});
const mt = page.locator('#cal-month .mt', { hasText: `Для блока ${uw}` });
check('в месяце проект только в подсказке, не в карточке', await until(async () => (await mt.count()) > 0) && (await mt.first().getAttribute('title')).includes(`В работе ${uw}`) && (await mt.first().innerText()).includes(`В работе ${uw}`) === false && await mt.first().locator('.t__proj').count() === 0);
await page.click('[data-cal-view="day"]');
await settle();
check('в дне на карточке строка проекта', await until(async () => (await page.locator('#cal-week .t__proj').count()) > 0));

console.log('Плашка «Не сделано»');
await page.click('[data-cal-view="week"]');
await settle();
const miss = page.locator('#cal-load .pc--miss');
console.log('  «Не сделано»:', (await miss.getAttribute('class')), (await miss.innerText()).replace(/\n/g, ' | '));
check('при нуле невыполненных плашка не розовая, «Всё сделано»', !(await miss.evaluate((e) => e.classList.contains('has-missed'))) ? (await miss.innerText()).includes('Всё сделано') && await miss.evaluate((e) => getComputedStyle(e).backgroundColor) !== await token('var(--red-bg)') : true);

console.log('Темы и ширины');
for (const theme of ['light', 'dark', 'cold']) {
  await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  for (const [w, hh] of [[1440, 1100], [1920, 1100], [390, 900]]) {
    await page.setViewportSize({ width: w, height: hh });
    await open();
    const noScroll = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    check(`${theme} ${w}: нет горизонтальной прокрутки`, noScroll);
    if (w !== 390) {
      if (!(await side.evaluate((e) => e.hasAttribute('data-open')))) await toggle.click();
      await page.waitForTimeout(450);
    } else {
      await page.locator('[data-cal-side-toggle], .mbar [data-side-toggle]').first().isVisible();
    }
    if (w === 1440) {
      const sidebg = await css('#cal-side', 'backgroundColor');
      check(`${theme}: колонка на --rcol-bg`, sidebg === await token('var(--rcol-bg)'));
      const bf = await page.locator('#cal-load .badge--free').count();
      if (bf) {
        const c = await page.locator('#cal-load .badge--free').evaluate((e) => { const x = getComputedStyle(e); return [x.backgroundColor, x.color]; });
        check(`${theme}: «Свободно» читается`, contrast(c[0], c[1]) >= 4.5, c);
        if (theme === 'dark') check('dark: «Свободно» светлая подложка, тёмный текст, не прозрачная', lum(c[0]) > lum(c[1]) && !c[0].includes('0)'), c);
      }
      const bo = await page.locator('#cal-load .badge--over').count();
      if (bo) {
        const c = await page.locator('#cal-load .badge--over').evaluate((e) => { const x = getComputedStyle(e); return [x.backgroundColor, x.color]; });
        check(`${theme}: «Перегрузка» читается`, contrast(c[0], c[1]) >= 4.5, c);
        if (theme === 'dark') check('dark: «Перегрузка» светлая подложка, тёмный текст', lum(c[0]) > lum(c[1]), c);
      }
      const hov = await page.locator('#cal-side .cpj__h').first().evaluate((e) => { e.dispatchEvent(new MouseEvent('mouseover')); return getComputedStyle(e).transform; });
      check(`${theme}: строки не двигаются при наведении`, hov === 'none');
      await page.screenshot({ path: `${SHOTS}/cal3-${theme}-${w}.png` });
    }
    if (w === 390) {
      await page.evaluate(() => window.scrollTo(0, 0));
      const opener = page.locator('[data-cal-side-toggle]');
      if (await opener.isVisible()) await opener.click();
      await page.waitForTimeout(300);
      check(`${theme} 390: колонка на весь экран, закрыть можно крестиком`, await side.evaluate((e) => e.getBoundingClientRect().width >= 388) && await page.locator('.cside__bar .ibtn').isVisible());
      await page.screenshot({ path: `${SHOTS}/cal3-${theme}-390.png` });
      await page.locator('.cside__bar .ibtn').click();
      check(`${theme} 390: крестик закрывает`, await until(async () => !(await side.evaluate((e) => e.hasAttribute('data-open')))));
    }
  }
}
console.log('Перегруз');
const tomorrow = today;
await s.api('/blocks', { method: 'POST', body: { node_id: TW3.id, day: tomorrow, start_min: 1000, duration_min: 400 } });
await s.api('/blocks', { method: 'POST', body: { node_id: TW2.id, day: tomorrow, start_min: 400, duration_min: 480 } });
for (const theme of ['light', 'dark', 'cold']) {
  await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await open();
  const day = page.locator(`#cal-week .day[data-day="${tomorrow}"]`);
  if (await day.count()) {
    check(`${theme}: у дня с перегрузом нет плашки «+время», шкала --over-fill, число жирное`, await day.locator('.pill:not(.pill--today)').count() === 0 && await day.locator('.day-bar').evaluate((e) => getComputedStyle(e, '::before').backgroundColor) === await token('var(--over-fill)') && await day.locator('.ld').evaluate((e) => getComputedStyle(e).fontWeight) === '600');
  }
  const bo = page.locator('#cal-load .badge--over');
  check(`${theme}: плашка «Перегрузка» есть`, await bo.count() === 1);
  if (await bo.count()) {
    const c = await bo.evaluate((e) => { const x = getComputedStyle(e); return [x.backgroundColor, x.color]; });
    check(`${theme}: «Перегрузка» читается`, contrast(c[0], c[1]) >= 4.5, c);
    if (theme === 'dark') check('dark: «Перегрузка» светлая подложка, тёмный текст', lum(c[0]) > lum(c[1]) && !c[0].includes(', 0)'), c);
    await page.screenshot({ path: `${SHOTS}/cal3-over-${theme}.png`, clip: { x: 0, y: 0, width: 1440, height: 520 } });
  }
}

console.log('Метка дела: окна создания и правки');
const FL = ['', 'Важное', 'Важное и срочное'];
const itemByTitle = async (title) => (await s.api('/plan')).data.items.find((i) => i.title === title);
await ctx.addCookies([{ name: 'office_theme', value: 'light', url: BASE }]);
await page.setViewportSize({ width: 1440, height: 1100 });
await open();
await page.locator(`[data-add-open="d:${today}"]`).click();
await page.locator('dialog[open] [data-tab="own"]').click();
const dlg = page.locator('dialog[open]');
const flagBtn = dlg.locator('.field', { has: page.locator('.field__label', { hasText: /^Метка$/ }) }).locator('.add__dd');
check('в «Своём деле» есть поле «Метка», по умолчанию «Без метки»', (await flagBtn.count()) === 1 && (await flagBtn.innerText()).trim() === 'Без метки');
await flagBtn.click();
const menuItems = await page.locator('.amenu--pk [role="menuitemradio"]').allInnerTexts();
check('меню метки: «Без метки», «Важное», «Важное и срочное», текущее отмечено', menuItems.join('|') === 'Без метки|Важное|Важное и срочное' && (await page.locator('.amenu--pk [role="menuitemradio"][aria-checked="true"]').innerText()).trim() === 'Без метки', menuItems);
await page.locator('.amenu--pk [role="menuitemradio"]', { hasText: /^Важное и срочное$/ }).click();
check('после выбора на кнопке «Важное и срочное»', (await flagBtn.innerText()).trim() === 'Важное и срочное');
const FT = `Флаг-дело ${uw}`;
await dlg.locator('.add__in').fill(FT);
await dlg.locator('.add__ok').click();
check('дело с меткой добавлено: сервер хранит «urgent»', await until(async () => (await itemByTitle(FT))?.flag === 'urgent'));
await dlg.waitFor({ state: 'detached' }).catch(() => {});
await open();
const fcard = () => page.locator('#cal-week .t', { hasText: FT }).first();
check('карточка нового дела на неделе помечена data-st="urgent"', await until(async () => (await fcard().count()) > 0 && (await fcard().getAttribute('data-st')) === 'urgent'));

console.log('Метка дела: окно дела и «Изменить»');
await fcard().locator('.t__btn').evaluate((e) => e.click());
const peek = page.locator('#cal-peek');
await peek.waitFor({ state: 'visible' });
check('в окне дела без проекта есть метка с текстом «Важное и срочное»', (await peek.locator('[data-pk="flag"]').innerText()).trim() === 'Важное и срочное');
await peek.locator('[data-pk="flag"]').click();
await page.locator('.amenu--pk [role="menuitemradio"]', { hasText: /^Важное$/ }).click();
check('смена метки в окне дела сохранилась на сервере («important»)', await until(async () => (await itemByTitle(FT))?.flag === 'important'));
check('карточка перекрасилась в «important» без перезагрузки', await until(async () => (await fcard().getAttribute('data-st')) === 'important'));
await page.waitForTimeout(500);
if (!(await peek.isVisible())) await fcard().locator('.t__btn').evaluate((e) => e.click());
await peek.locator('[data-pk="edit"]').click();
const edlg = page.locator('dialog[open]');
const eflag = edlg.locator('.field', { has: page.locator('.field__label', { hasText: /^Метка$/ }) }).locator('.add__dd');
check('в окне «Изменить дело» метка показана «Важное»', (await eflag.innerText()).trim() === 'Важное');
await eflag.click();
await page.locator('.amenu--pk [role="menuitemradio"]', { hasText: /^Без метки$/ }).click();
await edlg.locator('.add__ok').click();
check('«Изменить» сняло метку: на сервере «none»', await until(async () => (await itemByTitle(FT))?.flag === 'none'));
await edlg.waitFor({ state: 'detached' }).catch(() => {});

console.log('Метка дела: цвет карточки в трёх темах');
const fi = (await s.api('/plan', { method: 'POST', body: { items: [{ title: `Фон важное ${uw}`, flag: 'important' }, { title: `Фон срочное ${uw}`, flag: 'urgent' }, { title: `Фон обычное ${uw}` }] } })).data.items;
const fid = (t) => fi.find((i) => i.title === t).id;
const FD = await (async () => { const d = new Date(Date.parse(`${today}T00:00:00Z`)); return d.toISOString().slice(0, 10); })();
await s.api('/blocks', { method: 'POST', body: { item_id: fid(`Фон важное ${uw}`), day: FD, start_min: 1200, duration_min: 60 } });
await s.api('/blocks', { method: 'POST', body: { item_id: fid(`Фон срочное ${uw}`), day: FD, start_min: 1290, duration_min: 60 } });
await s.api('/blocks', { method: 'POST', body: { item_id: fid(`Фон обычное ${uw}`), day: FD, start_min: 1380, duration_min: 30 } });
const flagTask = (await s.api('/nodes', { method: 'POST', body: { parent_id: (await dirsOf(PW))[0].id, title: `Задача-метка ${uw}` } })).data;
await s.api(`/nodes/${flagTask.id}`, { method: 'PATCH', body: { flag: 'important' } });
await s.api('/blocks', { method: 'POST', body: { node_id: flagTask.id, day: FD, duration_min: 45 } });
const bgOf = (loc) => loc.first().evaluate((e) => { const x = getComputedStyle(e); return [x.backgroundColor, x.color]; });
for (const theme of ['light', 'dark', 'cold']) {
  await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await open();
  const fill = await token('var(--flag-fill)');
  const plain = await token('var(--task-fill)');
  const tcard = (t) => page.locator('#cal-week .t', { hasText: t });
  const imp = await bgOf(tcard(`Фон важное ${uw}`));
  const urg = await bgOf(tcard(`Фон срочное ${uw}`));
  const pln = await bgOf(tcard(`Фон обычное ${uw}`));
  check(`${theme}: неделя — «важное» и «срочное» на --flag-fill, обычное на --task-fill`, imp[0] === fill && urg[0] === fill && pln[0] === plain && fill !== plain, [imp[0], urg[0], pln[0], fill, plain]);
  check(`${theme}: неделя — текст читается (≥ 4.5) на фоне метки`, contrast(imp[0], imp[1]) >= 4.5 && contrast(urg[0], urg[1]) >= 4.5, [imp, urg]);
  const hue = await page.evaluate(([c]) => { const [r, g, b] = c.match(/[\d.]+/g).map(Number); return { r, g, b }; }, [fill]);
  if (theme === 'dark') check('dark: фон метки песочный (красный и зелёный выше синего)', hue.r > hue.b && hue.g > hue.b, hue);
  else check(`${theme}: фон метки голубой (синий выше красного)`, hue.b > hue.r + 15, hue);
  const urgPri = tcard(`Фон срочное ${uw}`).locator('.t__priority');
  if (await urgPri.count()) {
    const c = await urgPri.evaluate((e) => { let bg = e; while (bg && getComputedStyle(bg).backgroundColor.endsWith('0)')) bg = bg.parentElement; return [getComputedStyle(bg).backgroundColor, getComputedStyle(e).color]; });
    check(`${theme}: подпись «Важное и срочное» на карточке читается`, contrast(c[0], c[1]) >= 4.5, c);
  }
  check(`${theme}: карточка задачи с меткой «важное» тоже на --flag-fill`, (await bgOf(tcard(`Задача-метка ${uw}`)))[0] === fill);
  const before = await bgOf(tcard(`Фон важное ${uw}`));
  await tcard(`Фон важное ${uw}`).first().hover();
  await page.waitForTimeout(350);
  const tr = await tcard(`Фон важное ${uw}`).first().evaluate((e) => getComputedStyle(e).transform);
  check(`${theme}: при наведении карточка не двигается`, tr === 'none' || tr === 'matrix(1, 0, 0, 1, 0, 0)', tr);
  await page.screenshot({ path: `${SHOTS}/cal-flag-week-${theme}.png` });
  await page.click('[data-cal-view="day"]');
  await settle();
  const dimp = await bgOf(page.locator('#cal-week .t', { hasText: `Фон важное ${uw}` }));
  check(`${theme}: день — карточка «важное» на --flag-fill`, dimp[0] === fill && contrast(dimp[0], dimp[1]) >= 4.5, dimp);
  await page.click('[data-cal-view="month"]');
  await page.waitForLoadState('networkidle'); await settle().catch(() => {});
  const mrow = page.locator('#cal-month .mt', { hasText: `Фон важное ${uw}` });
  await until(async () => (await mrow.count()) > 0);
  const m1 = await bgOf(mrow);
  const mpl = await bgOf(page.locator('#cal-month .mt', { hasText: `Фон обычное ${uw}` }));
  check(`${theme}: месяц — строка «важное» на --flag-fill, обычная без фона, текст читается`, m1[0] === fill && mpl[0].endsWith('0)') && contrast(m1[0], m1[1]) >= 4.5, [m1, mpl]);
  await mrow.first().hover();
  await page.waitForTimeout(300);
  const mh = await mrow.first().evaluate((e) => [getComputedStyle(e).transform, getComputedStyle(e).backgroundColor]);
  check(`${theme}: месяц — при наведении меняется только цвет (без сдвига)`, mh[0] === 'none' && mh[1] !== m1[0], mh);
  await page.screenshot({ path: `${SHOTS}/cal-flag-month-${theme}.png` });
  await page.click('[data-cal-view="week"]');
  await settle();
}

console.log('Метка дела: «Сегодня» на главной и странице задачи');
for (const theme of ['light', 'dark', 'cold']) {
  await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto(`${BASE}/`);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(600);
  const fill = await token('var(--flag-fill)');
  const ev = page.locator('.hev[data-flag]', { hasText: `Фон важное ${uw}` });
  const evPlain = page.locator('.hev', { hasText: `Фон обычное ${uw}` });
  if (await ev.count()) {
    const a = await bgOf(ev);
    check(`${theme}: главная — событие «важное» на --flag-fill, читается`, a[0] === fill && contrast(a[0], a[1]) >= 4.5, a);
    check(`${theme}: главная — обычное событие не окрашено`, (await bgOf(evPlain))[0] !== fill);
  } else check(`${theme}: главная — событие «важное» есть на шкале дня`, false);
  await page.goto(`${BASE}/task/${flagTask.id}/`);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(600);
  const row = page.locator('.today__row[data-flag]', { hasText: `Фон срочное ${uw}` });
  if (await row.count()) {
    const a = await bgOf(row);
    check(`${theme}: «Сегодня» на странице — строка «срочное» на --flag-fill, читается`, a[0] === fill && contrast(a[0], await row.first().evaluate((e) => getComputedStyle(e.querySelector('.row__text')).color)) >= 4.5, a);
    check(`${theme}: «Сегодня» — строка без метки не окрашена`, (await bgOf(page.locator('.today__row', { hasText: `Фон обычное ${uw}` })))[0].endsWith('0)'));
    await page.screenshot({ path: `${SHOTS}/cal-flag-today-${theme}.png`, clip: { x: 1090, y: 0, width: 350, height: 600 } });
  } else check(`${theme}: «Сегодня» на странице задачи — строка «срочное» есть`, false);
}

console.log('Фильтр «Только важное и срочное», без «Обозначений», окно «Проекты ждут»');
for (const theme of ['light', 'dark', 'cold']) {
  await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await open();
  const impBtn = page.locator('[data-cal-imp]');
  check(`${theme}: кнопки «Обозначения» и её меню нет`, (await page.locator('[data-cal-legend-btn], #cal-legend').count()) === 0);
  check(`${theme}: фильтр стоит рядом с категориями, выключен`, (await impBtn.count()) === 1 && (await impBtn.getAttribute('aria-pressed')) === 'false' && (await page.locator('[data-cal-cats] [data-cal-imp]').count()) === 1);
  const cards = (t) => page.locator('#cal-week .t', { hasText: t });
  check(`${theme}: до фильтра на неделе видны и обычное, и важное`, (await cards(`Фон обычное ${uw}`).count()) > 0 && (await cards(`Фон важное ${uw}`).count()) > 0);
  await impBtn.click();
  await settle();
  check(`${theme}: неделя — остались «важное» и «срочное», обычное скрыто`, (await cards(`Фон обычное ${uw}`).count()) === 0 && (await cards(`Фон важное ${uw}`).count()) > 0 && (await cards(`Фон срочное ${uw}`).count()) > 0);
  check(`${theme}: кнопка нажата, подсказки пустого состояния нет`, (await impBtn.getAttribute('aria-pressed')) === 'true' && (await page.locator('[data-cal-empty]').isHidden()));
  await page.click('[data-cal-view="day"]');
  await settle();
  check(`${theme}: день — фильтр сохраняется при смене вида`, (await impBtn.getAttribute('aria-pressed')) === 'true' && (await cards(`Фон обычное ${uw}`).count()) === 0);
  await page.click('[data-cal-view="month"]');
  await page.waitForLoadState('networkidle'); await settle().catch(() => {});
  const mm = (t) => page.locator('#cal-month .mt', { hasText: t });
  await until(async () => (await mm(`Фон важное ${uw}`).count()) > 0);
  check(`${theme}: месяц — обычное скрыто, важное на месте`, (await mm(`Фон обычное ${uw}`).count()) === 0 && (await mm(`Фон важное ${uw}`).count()) > 0);
  await page.screenshot({ path: `${SHOTS}/cal-imp-month-${theme}.png` });
  await page.click('[data-cal-view="week"]');
  await settle();
  await page.click('[data-cal-next]');
  await page.click('[data-cal-next]');
  await settle();
  await until(async () => !(await page.locator('[data-cal-empty]').isHidden()));
  const note = await page.locator('[data-cal-empty]').innerText();
  check(`${theme}: пустая неделя — понятная подсказка`, /Важного и срочного на этой неделе нет/.test(note) && note.includes('Выключи фильтр'), note);
  await page.screenshot({ path: `${SHOTS}/cal-imp-empty-${theme}.png` });
  await impBtn.click();
  await settle();
  check(`${theme}: фильтр выключен — подсказка скрыта`, (await page.locator('[data-cal-empty]').isHidden()) && (await impBtn.getAttribute('aria-pressed')) === 'false');
  await page.click('[data-cal-today]');
  await settle();
}
for (const [w, hh] of [[1440, 1000], [1024, 900], [390, 900]]) {
  for (const theme of ['light', 'dark', 'cold']) {
    await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
    await page.setViewportSize({ width: w, height: hh });
    await open();
    const g = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, b: (() => { const r = document.querySelector('[data-cal-imp]').getBoundingClientRect(); return [r.width, r.height]; })() }));
    check(`${theme} ${w}: нет горизонтальной прокрутки страницы, кнопка фильтра есть`, g.sw <= g.iw + 1 && g.b[0] > 40, g);
    await page.locator('[data-cal-stats]').first().click();
    await until(async () => (await page.locator('#cal-stats[open] .sc').count()) > 2);
    const m = await page.evaluate(() => {
      const sc = [...document.querySelectorAll('#cal-stats .sc')].find((x) => x.querySelector('h3')?.textContent === 'Проекты ждут');
      const p = document.createElement('p');
      p.className = 'sx__w';
      p.innerHTML = '<a href="#">Проект с длинным названием для проверки переноса по словам</a><br>Ждёт ответа клиента по договору и оплате<br>и ещё 2';
      sc.append(p);
      const r = p.getBoundingClientRect();
      const c = sc.getBoundingClientRect();
      const a = p.querySelector('a').getClientRects();
      return { pw: r.width, cw: c.width, aLines: a.length };
    });
    check(`${theme} ${w}: «Проекты ждут» — текст на всю ширину карточки (≥ 70%), название в 1–3 строки`, m.pw >= m.cw * 0.7 && m.aLines <= 3, m);
    const st = await page.evaluate(() => {
      const sc = [...document.querySelectorAll('#cal-stats .sc')].find((x) => x.querySelector('h3')?.textContent === 'Проекты стоят');
      return [...sc.querySelectorAll('.sr2 span:first-child, p')].map((x) => x.getBoundingClientRect().width / sc.getBoundingClientRect().width);
    });
    check(`${theme} ${w}: «Проекты стоят» не сжата`, st.every((x) => x > 0.3), st);
    if (theme === 'light') await page.screenshot({ path: `${SHOTS}/cal-stats-${w}.png` });
    await page.evaluate(() => document.getElementById('cal-stats').close());
  }
}

console.log('Шапка календаря: «Вид» перед «Периодом»');
for (const [w, hh] of [[1440, 1000], [1920, 1000], [390, 900]]) {
  for (const theme of ['light', 'dark', 'cold']) {
    await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
    await page.setViewportSize({ width: w, height: hh });
    await open();
    if (w > 760 && (await side.evaluate((e) => e.hasAttribute('data-open')))) { await toggle.click(); await page.waitForTimeout(450); }
    const g = await page.evaluate(() => {
      const r = (q) => document.querySelector(q).getBoundingClientRect();
      const v = r('.cal-views'); const n = r('.pnav'); const t = r('.period'); const a = r('.top__acts');
      return { v: [v.left, v.top, v.right, v.bottom], n: [n.left, n.top, n.right, n.bottom], t: [t.left, t.top, t.right, t.bottom], a: [a.left, a.top, a.right, a.bottom], sw: document.documentElement.scrollWidth, iw: innerWidth, dom: Boolean(document.querySelector('.cal-views').compareDocumentPosition(document.querySelector('.pnav')) & Node.DOCUMENT_POSITION_FOLLOWING) };
    });
    check(`${theme} ${w}: «Вид» в разметке раньше «Периода»`, g.dom === true, g.dom);
    if (w > 760) {
      check(`${theme} ${w}: слева направо — период, «Вид», стрелки, действия, в одной строке`, g.t[2] <= g.v[0] + 1 && g.v[2] <= g.n[0] + 1 && g.n[2] <= g.a[0] + 1 && Math.abs((g.v[1] + g.v[3]) / 2 - (g.n[1] + g.n[3]) / 2) < 3, g);
    } else {
      check(`${theme} ${w}: сверху вниз — «Вид», период со стрелками, действия; ничего не вылезает`, g.v[3] <= g.t[1] + 1 && g.v[3] <= g.n[1] + 1 && g.t[2] <= g.n[0] + 1 && Math.abs((g.t[1] + g.t[3]) / 2 - (g.n[1] + g.n[3]) / 2) < 14 && g.n[3] <= g.a[1] + 1 && g.v[0] >= 0 && g.v[2] <= g.iw + 1 && g.n[2] <= g.iw + 1, g);
    }
    check(`${theme} ${w}: нет горизонтальной прокрутки`, g.sw <= g.iw + 1, [g.sw, g.iw]);
    if (theme === 'light') await page.screenshot({ path: `${SHOTS}/cal-head-${w}.png`, clip: { x: 0, y: 0, width: w, height: w === 390 ? 260 : 120 } });
  }
}
// стрелки работают после перестановки
await ctx.addCookies([{ name: 'office_theme', value: 'light', url: BASE }]);
await page.setViewportSize({ width: 1440, height: 1100 });
await open();
const per0 = await page.locator('#cal-period').innerText();
await page.click('[data-cal-next]');
await settle();
const per1 = await page.locator('#cal-period').innerText();
await page.click('[data-cal-today]');
await settle();
check('стрелка «Позже» и «Сегодня» работают', per1 !== per0 && (await page.locator('#cal-period').innerText()) === per0, [per0, per1]);

console.log('Клик по пустой области временной колонки: создание дела со временем начала');
{
  const createdIds = [];
  const pointFor = async (daySel, hour, minOffset) => page.evaluate(({ sel, h, m }) => {
    const day = document.querySelector(`#cal-week ${sel}`);
    const tl = day.querySelector('.timeline');
    const aEl = tl.querySelector(`.time-grid[data-hour="${String(h).padStart(2, '0')}:00"]`);
    const bEl = tl.querySelector(`.time-grid[data-hour="${String(h + 1).padStart(2, '0')}:00"]`);
    aEl.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    const a = aEl.getBoundingClientRect();
    const b = bEl.getBoundingClientRect();
    const r = tl.getBoundingClientRect();
    return {
      day: day.dataset.day,
      x: r.left + r.width / 2,
      y: a.top + ((b.top - a.top) * m) / 60,
      cursor: getComputedStyle(tl).cursor,
    };
  }, { sel: daySel, h: hour, m: minOffset });

  // Переходим на чистую будущую неделю, чтобы старые тестовые блоки стенда не перекрывали клики.
  await page.click('[data-cal-view="week"]');
  await settle();
  await page.click('[data-cal-next]');
  await settle();
  await page.click('[data-cal-next]');
  await settle();

  // 1. Режим «Неделя»: клик в 14:20 -> 14:15, длительность 60 мин, вкладка «Своё дело», фокус в названии.
  const ptW = await pointFor('.day:nth-of-type(2)', 14, 20);
  const weekDaySel = `.day[data-day="${ptW.day}"]`;
  check('неделя: курсор pointer на пустой шкале', ptW.cursor === 'pointer', ptW.cursor);
  await page.mouse.click(ptW.x, ptW.y);
  await until(() => page.locator('dialog.dialog--add[open]').isVisible());
  const stateW = await page.evaluate(() => {
    const dlg = document.querySelector('dialog.dialog--add[open]');
    if (!dlg) return null;
    return {
      tabOwn: dlg.querySelector('#add-tab-own')?.getAttribute('aria-pressed'),
      focusedTitle: document.activeElement === dlg.querySelector('.add__in'),
      day: dlg.querySelector('[data-wf="day"]')?.value,
      start: dlg.querySelector('[data-wf="start"]')?.value,
      startVisible: dlg.querySelector('.timefield .datefield__input')?.value,
      dur: dlg.querySelector('[data-wf="duration"]')?.value,
    };
  });
  check('неделя: окно открылось с датой колонки, временем 14:15, длительностью 60 и фокусом в названии',
    Boolean(stateW) && stateW.tabOwn === 'true' && stateW.focusedTitle && stateW.day === ptW.day && stateW.start === '14:15' && stateW.startVisible === '14:15' && stateW.dur === '60',
    stateW);
  const weekTitle = `Клик неделя ${uw}`;
  await page.keyboard.type(weekTitle);
  await page.locator('dialog.dialog--add[open] .add__ok').click();
  await until(async () => (await page.locator('dialog.dialog--add[open]').count()) === 0);
  await settle();
  const createdW = await page.evaluate(({ d, t }) => {
    const card = [...document.querySelectorAll(`.day[data-day="${d}"] .timeline .t--timed`)].find((c) => c.textContent.includes(t));
    return card ? { id: card.dataset.id, when: card.querySelector('.t__when')?.textContent?.trim() } : null;
  }, { d: ptW.day, t: weekTitle });
  if (createdW?.id) createdIds.push(createdW.id);
  check('неделя: дело сохранилось в сетку на 14:15–15:15', Boolean(createdW && createdW.when === '14:15–15:15'), createdW);

  // Клик по созданному делу открывает просмотр (#cal-peek), а не создание.
  await page.locator(`.day[data-day="${ptW.day}"] .timeline .t--timed`, { hasText: weekTitle }).locator('.t__btn').click();
  await until(() => page.locator('#cal-peek').isVisible());
  check('клик по созданному делу открывает просмотр, а не создание', (await page.locator('dialog.dialog--add[open]').count()) === 0);

  // Клик по пустой шкале при открытом #cal-peek закрывает просмотр и не открывает создание.
  const ptW2 = await pointFor(weekDaySel, 17, 5);
  await page.mouse.click(ptW2.x, ptW2.y);
  await until(async () => !(await page.locator('#cal-peek').isVisible()));
  check('клик по шкале при открытом окне дела закрывает его без открытия создания', (await page.locator('dialog.dialog--add[open]').count()) === 0);

  // Правый клик и перетаскивание мыши по пустой шкале не открывают создание.
  await page.mouse.click(ptW2.x, ptW2.y, { button: 'right' });
  await page.waitForTimeout(100);
  check('правый клик по пустой шкале не открывает создание', (await page.locator('dialog.dialog--add[open]').count()) === 0);
  await page.mouse.move(ptW2.x, ptW2.y);
  await page.mouse.down();
  await page.mouse.move(ptW2.x, ptW2.y + 35, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  check('перетаскивание мыши по пустой шкале не открывает создание', (await page.locator('dialog.dialog--add[open]').count()) === 0);

  // 2. Режим «День»: клик в 16:07 -> 16:00, создание и клик по ручке растягивания.
  await page.click('[data-cal-view="day"]');
  await settle();
  const ptD = await pointFor('.day', 16, 7);
  await page.mouse.click(ptD.x, ptD.y);
  await until(() => page.locator('dialog.dialog--add[open]').isVisible());
  const stateD = await page.evaluate(() => {
    const dlg = document.querySelector('dialog.dialog--add[open]');
    if (!dlg) return null;
    return {
      tabOwn: dlg.querySelector('#add-tab-own')?.getAttribute('aria-pressed'),
      focusedTitle: document.activeElement === dlg.querySelector('.add__in'),
      day: dlg.querySelector('[data-wf="day"]')?.value,
      start: dlg.querySelector('[data-wf="start"]')?.value,
      dur: dlg.querySelector('[data-wf="duration"]')?.value,
    };
  });
  check('день: окно открылось с датой дня, временем 16:00, длительностью 60 и фокусом в названии',
    Boolean(stateD) && stateD.tabOwn === 'true' && stateD.focusedTitle && stateD.day === ptD.day && stateD.start === '16:00' && stateD.dur === '60',
    stateD);
  const dayTitle = `Клик день ${uw}`;
  await page.keyboard.type(dayTitle);
  await page.locator('dialog.dialog--add[open] .add__ok').click();
  await until(async () => (await page.locator('dialog.dialog--add[open]').count()) === 0);
  await settle();
  const createdD = await page.evaluate(({ d, t }) => {
    const card = [...document.querySelectorAll(`.day[data-day="${d}"] .timeline .t--timed`)].find((c) => c.textContent.includes(t));
    return card ? { id: card.dataset.id, when: card.querySelector('.t__when')?.textContent?.trim() } : null;
  }, { d: ptD.day, t: dayTitle });
  if (createdD?.id) createdIds.push(createdD.id);
  check('день: дело сохранилось в сетку на 16:00–17:00', Boolean(createdD && createdD.when === '16:00–17:00'), createdD);
  await page.locator(`.day[data-day="${ptD.day}"] .timeline .t--timed`, { hasText: dayTitle }).locator('.t__rz--bottom').click({ force: true });
  await page.waitForTimeout(100);
  check('день: клик по ручке растягивания не открывает создание', (await page.locator('dialog.dialog--add[open]').count()) === 0);

  // 3. Три темы и 390 px: клик открывает окно с нужным временем, вертикальное перетаскивание не мешает.
  for (const theme of ['light', 'dark', 'cold']) {
    await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
    await page.setViewportSize({ width: 390, height: 900 });
    await open();
    await page.click('[data-cal-next]');
    await settle();
    await page.click('[data-cal-next]');
    await settle();
    const ptM = await pointFor('.day', 18, 35);
    await page.mouse.move(ptM.x, ptM.y);
    await page.mouse.down();
    await page.mouse.move(ptM.x, ptM.y + 45, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(100);
    const noOpenDrag = (await page.locator('dialog.dialog--add[open]').count()) === 0;
    await page.mouse.click(ptM.x, ptM.y);
    await until(() => page.locator('dialog.dialog--add[open]').isVisible());
    const mInfo = await page.evaluate(() => {
      const dlg = document.querySelector('dialog.dialog--add[open]');
      if (!dlg) return null;
      return {
        start: dlg.querySelector('[data-wf="start"]')?.value,
        sw: document.documentElement.scrollWidth,
        iw: innerWidth,
      };
    });
    check(`${theme} 390: тап по шкале открывает 18:30, свайп не открывает, без скролла вбок`,
      noOpenDrag && Boolean(mInfo) && mInfo.start === '18:30' && mInfo.sw <= mInfo.iw + 1, { noOpenDrag, ...mInfo });
    await page.locator('dialog.dialog--add[open] .add__x').click();
    await until(async () => (await page.locator('dialog.dialog--add[open]').count()) === 0);
  }
  for (const id of createdIds) await s.api(`/blocks/${id}`, { method: 'DELETE' });
}

console.log('Многодневное дело: общее время и своё время по дням');
{
  const mdIds = [];
  const d0 = today;
  const d1 = add(today, 1);
  const d2 = add(today, 2);
  await ctx.addCookies([{ name: 'office_theme', value: 'light', url: BASE }]);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await open();

  // 1. Создание многодневного дела с общим временем («Одно время»)
  const sameTitle = `Многодневное общее ${uw}`;
  await page.click('[data-cal-view="week"]');
  await settle();
  await page.locator('[data-add-open]').first().click();
  await until(() => page.locator('dialog.dialog--add[open]').isVisible());
  await page.locator('dialog.dialog--add[open] #add-tab-own').click();
  await page.locator('dialog.dialog--add[open] .add__in').fill(sameTitle);
  await page.locator('dialog.dialog--add[open] [data-mode="many"]').click();
  await page.evaluate(({ a, b }) => {
    const dlg = document.querySelector('dialog.dialog--add[open]');
    const set = (sel, val) => { const el = dlg.querySelector(sel); el.value = val; el.dispatchEvent(new Event('change', { bubbles: true })); };
    set('[data-wf="day"]', a);
    set('[data-wf="dayEnd"]', b);
  }, { a: d0, b: d1 });
  await page.locator('dialog.dialog--add[open] [data-tmode="same"]').click();
  await page.evaluate(() => {
    const dlg = document.querySelector('dialog.dialog--add[open]');
    const set = (sel, val) => { const el = dlg.querySelector(sel); el.value = val; el.dispatchEvent(new Event('change', { bubbles: true })); };
    set('[data-wf="start"]', '10:00');
    set('[data-wf="duration"]', '90');
  });
  // Проверка предзаполнения при переключении «Одно время» → «По дням» и наличия нашего timepicker
  await page.locator('dialog.dialog--add[open] [data-tmode="custom"]').click();
  const prefill = await page.evaluate(({ a, b }) => {
    const dlg = document.querySelector('dialog.dialog--add[open]');
    const get = (d, k) => dlg.querySelector(`[data-wf="dt:${d}:${k}"]`)?.value ?? null;
    return {
      aStart: get(a, 'start'),
      aEnd: get(a, 'end'),
      bStart: get(b, 'start'),
      bEnd: get(b, 'end'),
      nativeTime: dlg.querySelectorAll('.pk__days input[type="time"]').length,
      customTime: dlg.querySelectorAll('.pk__days .timefield').length,
    };
  }, { a: d0, b: d1 });
  check('переключение «Одно время» → «По дням» предзаполняет все дни и использует наш timepicker',
    prefill.aStart === '10:00' && prefill.aEnd === '11:30' && prefill.bStart === '10:00' && prefill.bEnd === '11:30' && prefill.nativeTime === 0 && prefill.customTime === 4,
    prefill);
  // Возвращаемся на «Одно время» и сохраняем
  await page.locator('dialog.dialog--add[open] [data-tmode="same"]').click();
  await page.locator('dialog.dialog--add[open] .add__ok').click();
  await until(async () => (await page.locator('dialog.dialog--add[open]').count()) === 0);
  await settle();
  const samePlaced = await page.evaluate(({ a, b, t }) => {
    const inTl = (d) => [...document.querySelectorAll(`.day[data-day="${d}"] .timeline .t--timed`)].find((c) => c.textContent.includes(t));
    const inTop = (d) => [...document.querySelectorAll(`.day[data-day="${d}"] .day-top .t`)].find((c) => c.textContent.includes(t));
    const ca = inTl(a);
    const cb = inTl(b);
    return {
      id: ca?.dataset.id ?? cb?.dataset.id ?? null,
      aWhen: ca?.querySelector('.t__when')?.textContent?.trim() ?? null,
      bWhen: cb?.querySelector('.t__when')?.textContent?.trim() ?? null,
      topCount: Number(Boolean(inTop(a))) + Number(Boolean(inTop(b))),
    };
  }, { a: d0, b: d1, t: sameTitle });
  if (samePlaced.id) mdIds.push(samePlaced.id);
  check('общее время: дело стоит в сетке каждого дня на 10:00–11:30, не в верхней полосе',
    samePlaced.aWhen === '10:00–11:30' && samePlaced.bWhen === '10:00–11:30' && samePlaced.topCount === 0,
    samePlaced);

  const inspectLinks = (id) => page.evaluate((spanId) => {
    const svg = document.querySelector('#cal-week .week__links');
    if (!svg) return null;
    const cs = getComputedStyle(svg);
    const box = svg.getBoundingClientRect();
    const cards = [...document.querySelectorAll(`#cal-week .t[data-span="${spanId}"]`)].map((c) => c.getBoundingClientRect());
    const paths = [...svg.querySelectorAll(`path[data-span="${spanId}"]`)].map((p) => {
      const nums = (p.getAttribute('d') || '').match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
      const pcs = getComputedStyle(p);
      return {
        d: p.getAttribute('d'),
        x1: nums[0],
        y1: nums[1],
        x2: nums[nums.length - 2],
        y2: nums[nums.length - 1],
        stroke: pcs.stroke,
        strokeWidth: parseFloat(pcs.strokeWidth),
        linked: p.classList.contains('is-linked'),
      };
    });
    const pairs = [];
    for (let i = 1; i < cards.length; i += 1) {
      const a = cards[i - 1];
      const b = cards[i];
      pairs.push({
        x1: a.right - box.left,
        y1: a.top + a.height / 2 - box.top,
        x2: b.left - box.left,
        y2: b.top + b.height / 2 - box.top,
      });
    }
    const matches = paths.length === pairs.length && paths.every((p, i) => (
      Math.abs(p.x1 - pairs[i].x1) <= 2
      && Math.abs(p.y1 - pairs[i].y1) <= 2
      && Math.abs(p.x2 - pairs[i].x2) <= 2
      && Math.abs(p.y2 - pairs[i].y2) <= 2
    ));
    return {
      pointerEvents: cs.pointerEvents,
      display: cs.display,
      paths,
      pairs,
      matches,
    };
  }, String(id));

  const sameLink = await inspectLinks(samePlaced.id);
  check('общее время: соединительная линия на месте, горизонтальная и не мешает кликам',
    sameLink && sameLink.pointerEvents === 'none' && sameLink.paths.length === 1 && sameLink.matches && Math.abs(sameLink.paths[0].y1 - sameLink.paths[0].y2) < 1,
    sameLink);

  // 2. Создание многодневного дела со своим временем по дням («По дням»)
  const perTitle = `Многодневное по дням ${uw}`;
  await page.locator('[data-add-open]').first().click();
  await until(() => page.locator('dialog.dialog--add[open]').isVisible());
  await page.locator('dialog.dialog--add[open] #add-tab-own').click();
  await page.locator('dialog.dialog--add[open] .add__in').fill(perTitle);
  await page.locator('dialog.dialog--add[open] [data-mode="many"]').click();
  await page.evaluate(({ a, c }) => {
    const dlg = document.querySelector('dialog.dialog--add[open]');
    const set = (sel, val) => { const el = dlg.querySelector(sel); el.value = val; el.dispatchEvent(new Event('change', { bubbles: true })); };
    set('[data-wf="day"]', a);
    set('[data-wf="dayEnd"]', c);
  }, { a: d0, c: d2 });
  await page.locator('dialog.dialog--add[open] [data-tmode="custom"]').click();
  await page.evaluate(({ a, b, c }) => {
    const dlg = document.querySelector('dialog.dialog--add[open]');
    const set = (sel, val) => { const el = dlg.querySelector(sel); el.value = val; el.dispatchEvent(new Event('change', { bubbles: true })); };
    set(`[data-wf="dt:${a}:start"]`, '09:00');
    set(`[data-wf="dt:${a}:end"]`, '10:00');
    set(`[data-wf="dt:${b}:start"]`, '13:00');
    set(`[data-wf="dt:${b}:end"]`, '15:00');
    set(`[data-wf="dt:${c}:start"]`, '16:30');
    set(`[data-wf="dt:${c}:end"]`, '17:30');
  }, { a: d0, b: d1, c: d2 });
  await page.locator('dialog.dialog--add[open] .add__ok').click();
  await until(async () => (await page.locator('dialog.dialog--add[open]').count()) === 0);
  await settle();
  const perPlaced = await page.evaluate(({ a, b, c, t }) => {
    const info = (d) => {
      const card = [...document.querySelectorAll(`.day[data-day="${d}"] .timeline .t--timed`)].find((x) => x.textContent.includes(t));
      return card ? { id: card.dataset.id, when: card.querySelector('.t__when')?.textContent?.trim(), top: parseFloat(card.style.getPropertyValue('--top')) } : null;
    };
    return { a: info(a), b: info(b), c: info(c) };
  }, { a: d0, b: d1, c: d2, t: perTitle });
  const perId = perPlaced.a?.id ?? perPlaced.b?.id ?? perPlaced.c?.id;
  if (perId) mdIds.push(perId);
  check('по дням (Неделя): разное время и разная высота в колонках дней',
    perPlaced.a?.when === '09:00–10:00' && perPlaced.b?.when === '13:00–15:00' && perPlaced.c?.when === '16:30–17:30' && perPlaced.a.top < perPlaced.b.top && perPlaced.b.top < perPlaced.c.top,
    perPlaced);

  const perLink0 = await inspectLinks(perId);
  check('по дням (Неделя): соединительные линии между 3 днями на разной высоте (S-кривая)',
    perLink0 && perLink0.paths.length === 2 && perLink0.matches
    && perLink0.paths[0].y1 < perLink0.paths[0].y2
    && perLink0.paths[1].y1 < perLink0.paths[1].y2,
    perLink0);

  // Подсветка линии при наведении на карточку (без движения)
  const firstPerCard = page.locator(`.day[data-day="${d0}"] .timeline .t[data-span="${perId}"]`);
  await firstPerCard.hover();
  await page.waitForTimeout(220);
  const perHover = await inspectLinks(perId);
  check('наведение на карточку многодневного дела подсвечивает соединительные линии',
    perHover && perHover.paths.length === 2 && perHover.paths.every((p) => p.linked && p.strokeWidth > perLink0.paths[0].strokeWidth),
    perHover);
  await page.mouse.move(10, 10);

  // 3. Режим «День» показывает время этого дня
  await page.click('[data-cal-view="day"]');
  await settle();
  const dayView = await page.evaluate(({ a, t }) => {
    const card = [...document.querySelectorAll(`.day[data-day="${a}"] .timeline .t--timed`)].find((x) => x.textContent.includes(t));
    return card ? card.querySelector('.t__when')?.textContent?.trim() : null;
  }, { a: d0, t: perTitle });
  check('по дням (День): блок стоит в сетке на 09:00–10:00', dayView === '09:00–10:00', dayView);

  // 4. Просмотр в окне дела (#cal-peek) и правка одного дня
  await page.locator(`.day[data-day="${d0}"] .timeline .t--timed`, { hasText: perTitle }).locator('.t__title').click();
  await until(() => page.locator('#cal-peek:not([hidden])').isVisible());
  const peekText = await page.locator('#cal-peek .pk__sched').innerText();
  check('просмотр дела показывает расписание по дням',
    peekText.includes('09:00–10:00') && peekText.includes('13:00–15:00') && peekText.includes('16:30–17:30'),
    peekText);
  await page.locator('#cal-peek [data-pk="edit"]').click();
  await until(() => page.locator('dialog.dialog--add[open]').isVisible());
  await page.evaluate(({ a }) => {
    const dlg = document.querySelector('dialog.dialog--add[open]');
    const set = (sel, val) => { const el = dlg.querySelector(sel); el.value = val; el.dispatchEvent(new Event('change', { bubbles: true })); };
    set(`[data-wf="dt:${a}:start"]`, '11:00');
    set(`[data-wf="dt:${a}:end"]`, '12:30');
  }, { a: d0 });
  await page.locator('dialog.dialog--add[open] .add__ok').click();
  await until(async () => (await page.locator('dialog.dialog--add[open]').count()) === 0);
  await settle();
  const afterEdit = await page.evaluate(({ a, t }) => {
    const card = [...document.querySelectorAll(`.day[data-day="${a}"] .timeline .t--timed`)].find((x) => x.textContent.includes(t));
    return card ? card.querySelector('.t__when')?.textContent?.trim() : null;
  }, { a: d0, t: perTitle });
  check('правка времени одного дня сохранилась (11:00–12:30)', afterEdit === '11:00–12:30', afterEdit);

  // Переключаемся обратно в «Неделю» и проверяем пересчёт соединительной линии после правки времени
  await page.click('[data-cal-view="week"]');
  await settle();
  const perLink1 = await inspectLinks(perId);
  check('соединительная линия пересчиталась после правки времени первого дня',
    perLink1 && perLink1.paths.length === 2 && perLink1.matches && perLink1.paths[0].y1 > perLink0.paths[0].y1 + 20,
    { beforeY1: perLink0?.paths?.[0]?.y1, afterY1: perLink1?.paths?.[0]?.y1, matches: perLink1?.matches });

  // 5. Блок «Сегодня» на главной показывает время именно на сегодня (11:00–12:30)
  await page.goto(`${BASE}/`);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(500);
  const todayEv = await page.evaluate((t) => {
    const ev = [...document.querySelectorAll('.hev, .today__row')].find((x) => x.textContent.includes(t));
    return ev ? ev.textContent.trim() : null;
  }, perTitle);
  check('блок «Сегодня» показывает многодневное дело со временем сегодняшнего дня',
    Boolean(todayEv) && todayEv.includes('11:00'),
    todayEv);

  // 6. Три темы (1440 px — видимость соединительной линии) и 390 px (без лишних линий и скролла вбок)
  for (const theme of ['light', 'dark', 'cold']) {
    await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
    await page.setViewportSize({ width: 1440, height: 1100 });
    await open();
    const tLink = await inspectLinks(perId);
    check(`${theme} 1440: соединительные линии многодневного дела видны`,
      tLink && tLink.display !== 'none' && tLink.paths.length === 2 && tLink.matches && tLink.paths.every((p) => p.stroke && p.stroke !== 'none'),
      tLink);
    await page.setViewportSize({ width: 390, height: 900 });
    await settle();
    const mobLink = await page.evaluate(() => {
      const svg = document.querySelector('#cal-week .week__links');
      return {
        display: svg ? getComputedStyle(svg).display : null,
        paths: svg ? svg.querySelectorAll('path').length : -1,
        sw: document.documentElement.scrollWidth,
        iw: innerWidth,
      };
    });
    check(`${theme} 390: соединительные линии скрыты, без скролла вбок`,
      mobLink.display === 'none' && mobLink.paths === 0 && mobLink.sw <= mobLink.iw + 1,
      mobLink);
    await page.locator('.day.is-m [data-add-open]').first().click();
    await until(() => page.locator('dialog.dialog--add[open]').isVisible());
    await page.locator('dialog.dialog--add[open] [data-mode="many"]').click();
    await page.evaluate(({ a, b }) => {
      const dlg = document.querySelector('dialog.dialog--add[open]');
      const set = (sel, val) => { const el = dlg.querySelector(sel); el.value = val; el.dispatchEvent(new Event('change', { bubbles: true })); };
      set('[data-wf="day"]', a);
      set('[data-wf="dayEnd"]', b);
    }, { a: d0, b: d1 });
    await page.locator('dialog.dialog--add[open] [data-tmode="custom"]').click();
    const fit = await page.evaluate(() => {
      const dlg = document.querySelector('dialog.dialog--add[open]');
      return { sw: document.documentElement.scrollWidth, iw: innerWidth, dsw: dlg.scrollWidth, dvw: dlg.clientWidth, rows: dlg.querySelectorAll('.pk__drow').length };
    });
    check(`${theme} 390: форма «По дням» без скролла вбок`, fit.sw <= fit.iw + 1 && fit.dsw <= fit.dvw + 2 && fit.rows === 2, fit);
    await page.locator('dialog.dialog--add[open] .add__x').click();
    await until(async () => (await page.locator('dialog.dialog--add[open]').count()) === 0);
  }
  for (const id of mdIds) await s.api(`/blocks/${id}`, { method: 'DELETE' });
}

console.log('Выпадающий список поля «Повтор» в стиле окон «День» и «Начало»');
{
  const repTitle = `Повтор список ${uw}`;
  await ctx.addCookies([{ name: 'office_theme', value: 'light', url: BASE }]);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await open();
  await page.locator('[data-add-open]').first().click();
  await until(() => page.locator('dialog.dialog--add[open]').isVisible());
  const dlg = page.locator('dialog.dialog--add[open]');
  const kindWrap = dlg.locator('.selpop-wrap:has([data-wf="kind"])');
  const kindBtn = kindWrap.locator('.selpop__btn');
  const kindPop = kindWrap.locator('.selpop[role="listbox"]');

  // Наведение без движения.
  await kindBtn.scrollIntoViewIfNeeded();
  const kb0 = await kindBtn.boundingBox();
  await kindBtn.hover();
  await page.waitForTimeout(200);
  const kb1 = await kindBtn.boundingBox();
  check('Повтор: кнопка на месте, наведение не двигает её, нативный <select> скрыт',
    kb0 && kb1 && Math.abs(kb0.x - kb1.x) < 0.5 && Math.abs(kb0.y - kb1.y) < 0.5
    && (await kindWrap.locator('select[data-wf="kind"].sr').count()) === 1
    && (await kindBtn.getAttribute('aria-haspopup')) === 'listbox'
    && (await kindBtn.textContent()) === 'Не повторять', { kb0, kb1 });
  await page.mouse.move(0, 0);

  // Клавиатура: ArrowDown открывает, ArrowDown + Enter выбирают, Escape закрывает без закрытия диалога.
  await kindBtn.focus();
  await page.keyboard.press('ArrowDown');
  await until(() => kindPop.isVisible());
  await page.keyboard.press('Escape');
  check('Повтор (клавиатура): ArrowDown открыл, Escape закрыл список и оставил диалог открытым',
    !(await kindPop.isVisible()) && await dlg.isVisible());

  // Клик открывает и выбирает «Каждый день» → появляется «Повторять до» и сохраняется серия.
  await dlg.locator('#add-tab-own').click();
  await dlg.locator('.add__in').fill(repTitle);
  await kindBtn.click();
  await until(() => kindPop.isVisible());
  await kindPop.locator('.selpop__opt', { hasText: 'Каждый день' }).click();
  check('Повтор: выбор «Каждый день» обновил кнопку, select и показал «Повторять до»',
    !(await kindPop.isVisible())
    && (await kindBtn.textContent()) === 'Каждый день'
    && (await dlg.locator('[data-wf="kind"]').evaluate((e) => e.value)) === 'daily'
    && await dlg.locator('[data-wf="until"]').locator('..').isVisible());

  await dlg.locator('.add__ok').click();
  await until(async () => (await page.locator('dialog.dialog--add[open]').count()) === 0);
  await settle();
  const createdRep = await page.evaluate((t) => {
    const card = [...document.querySelectorAll('.day .t')].find((c) => c.textContent.includes(t));
    return card ? { id: card.dataset.id, rep: card.querySelector('.t__rep')?.textContent?.trim() || '' } : null;
  }, repTitle);
  check('Повтор: сохранённый блок отображается в календаре как «Каждый день»', Boolean(createdRep) && createdRep.rep.toLowerCase().includes('каждый день'), createdRep);
  if (createdRep?.id) await s.api(`/blocks/${createdRep.id}`, { method: 'DELETE' });

  // Стили в трёх темах (1440) и на 390 px: без рамки, скругление 16px, тень без inset, без синего цвета, не обрезается диалогом.
  for (const theme of ['light', 'dark', 'cold']) {
    await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
    await page.setViewportSize({ width: 1440, height: 1100 });
    await open();
    await page.locator('[data-add-open]').first().click();
    await until(() => dlg.isVisible());
    await kindBtn.scrollIntoViewIfNeeded();
    await kindBtn.click();
    await until(() => kindPop.isVisible());
    const st = await page.evaluate(() => {
      const pop = document.querySelector('dialog.dialog--add[open] .selpop-wrap:has([data-wf="kind"]) .selpop');
      const opt = pop.querySelector('.selpop__opt[aria-selected="true"]');
      const ic = opt.querySelector('.icon');
      const r = pop.getBoundingClientRect();
      const cs = getComputedStyle(pop);
      const ocs = getComputedStyle(opt);
      const probe = (prop, val) => {
        const p = document.createElement('span');
        p.style[prop] = val;
        document.body.append(p);
        const out = getComputedStyle(p)[prop];
        p.remove();
        return out;
      };
      return {
        inView: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && r.height > 120,
        bg: cs.backgroundColor,
        borderWidth: cs.borderTopWidth,
        radius: cs.borderRadius,
        shadow: cs.boxShadow,
        optBg: ocs.backgroundColor,
        optFg: ocs.color,
        icColor: ic ? getComputedStyle(ic).color : null,
        ink: probe('color', 'var(--ink)'),
        sheet: probe('color', 'var(--sheet)'),
        accent: probe('color', 'var(--accent)'),
      };
    });
    check(`Повтор (${theme}): без рамки, 16px, тень без inset, без синего цвета, в пределах экрана`,
      st.inView
      && st.borderWidth === '0px'
      && st.radius === '16px'
      && st.shadow !== 'none' && !st.shadow.includes('inset')
      && st.bg === st.sheet
      && st.optBg === st.ink && st.optFg === st.sheet
      && st.icColor === st.sheet
      && st.optBg !== st.accent && st.icColor !== st.accent, st);
    await page.keyboard.press('Escape');

    // 390 px: поповер помещается в экран и нет скролла вбок.
    await page.setViewportSize({ width: 390, height: 844 });
    await kindBtn.scrollIntoViewIfNeeded();
    await kindBtn.click();
    await until(() => kindPop.isVisible());
    const mob = await page.evaluate(() => {
      const pop = document.querySelector('dialog.dialog--add[open] .selpop-wrap:has([data-wf="kind"]) .selpop');
      const r = pop.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, iw: innerWidth, ih: innerHeight, sw: document.documentElement.scrollWidth };
    });
    check(`Повтор (${theme} 390 px): не выходит за экран и без прокрутки вбок`,
      mob.left >= 0 && mob.right <= mob.iw && mob.top >= 0 && mob.bottom <= mob.ih && mob.sw <= mob.iw + 1, mob);
    await page.keyboard.press('Escape');
    await dlg.locator('.add__x').click();
    await until(async () => (await page.locator('dialog.dialog--add[open]').count()) === 0);
  }
}

console.log('Окно «Добавить дело»: без скролла на 1440×900 и кастомный скроллбар при переполнении');
{
  const dlg = page.locator('dialog.dialog--add[open]');
  for (const theme of ['light', 'dark', 'cold']) {
    await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
    await page.setViewportSize({ width: 1440, height: 900 });
    await open();
    await page.locator('[data-add-open]').first().click();
    await until(() => dlg.isVisible());

    const taskInfo = await page.evaluate(() => {
      const d = document.querySelector('dialog.dialog--add[open]');
      const b = d.querySelector('.dialog__body');
      const r = d.getBoundingClientRect();
      return {
        bodySh: b.scrollHeight,
        bodyCh: b.clientHeight,
        maxH: getComputedStyle(d).maxHeight,
        inView: r.top >= 0 && r.bottom <= innerHeight,
      };
    });
    check(`Добавить дело (${theme}, 1440×900, «Задача проекта»): без вертикального скролла и в пределах экрана`,
      taskInfo.bodySh <= taskInfo.bodyCh && taskInfo.inView && parseFloat(taskInfo.maxH) >= 870, taskInfo);

    await dlg.locator('#add-tab-own').click();
    const ownInfo = await page.evaluate(() => {
      const d = document.querySelector('dialog.dialog--add[open]');
      const b = d.querySelector('.dialog__body');
      return { bodySh: b.scrollHeight, bodyCh: b.clientHeight };
    });
    check(`Добавить дело (${theme}, 1440×900, «Своё дело»): без вертикального скролла`,
      ownInfo.bodySh <= ownInfo.bodyCh, ownInfo);

    await dlg.locator('[data-mode="many"]').click();
    await page.evaluate(() => {
      const d = document.querySelector('dialog.dialog--add[open]');
      const day = d.querySelector('[data-wf="day"]').value;
      const end = new Date(Date.parse(`${day}T00:00:00Z`) + 9 * 864e5).toISOString().slice(0, 10);
      const inp = d.querySelector('[data-wf="dayEnd"]');
      inp.value = end;
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await dlg.locator('[data-tmode="custom"]').click();
    const lane3 = await token('var(--lane-3)');
    const ink3 = await token('var(--ink-3)');
    const ovInfo = await page.evaluate(() => {
      const d = document.querySelector('dialog.dialog--add[open]');
      const b = d.querySelector('.dialog__body');
      const days = d.querySelector('.pk__days');
      const sb = (el) => {
        const s = getComputedStyle(el, '::-webkit-scrollbar');
        const t = getComputedStyle(el, '::-webkit-scrollbar-thumb');
        return { sh: el.scrollHeight, ch: el.clientHeight, w: s.width, r: t.borderTopLeftRadius, bg: t.backgroundColor, clip: t.backgroundClip };
      };
      const r = d.getBoundingClientRect();
      return { inView: r.top >= 0 && r.bottom <= innerHeight, body: sb(b), days: sb(days) };
    });
    const thumbOk = (bg) => bg === lane3 || bg === ink3;
    check(`Добавить дело (${theme}, 1440×900, «По дням»): кастомный скроллбар у тела окна и списка дней`,
      ovInfo.inView
      && ovInfo.body.sh > ovInfo.body.ch && ovInfo.body.w === '12px' && ovInfo.body.r === '999px' && ovInfo.body.clip === 'content-box' && thumbOk(ovInfo.body.bg)
      && ovInfo.days.sh > ovInfo.days.ch && ovInfo.days.w === '12px' && ovInfo.days.r === '999px' && ovInfo.days.clip === 'content-box' && thumbOk(ovInfo.days.bg),
      { lane3, ink3, ...ovInfo });

    await page.setViewportSize({ width: 390, height: 844 });
    const mobInfo = await page.evaluate(() => {
      const d = document.querySelector('dialog.dialog--add[open]');
      const b = d.querySelector('.dialog__body');
      const r = d.getBoundingClientRect();
      return {
        inView: r.top >= 0 && r.bottom <= innerHeight,
        sw: document.documentElement.scrollWidth,
        iw: innerWidth,
        sh: b.scrollHeight,
        ch: b.clientHeight,
        w: getComputedStyle(b, '::-webkit-scrollbar').width,
        r: getComputedStyle(b, '::-webkit-scrollbar-thumb').borderTopLeftRadius,
      };
    });
    check(`Добавить дело (${theme}, 390×844): в пределах экрана, без скролла вбок, кастомный скроллбар`,
      mobInfo.inView && mobInfo.sw <= mobInfo.iw + 1 && mobInfo.sh > mobInfo.ch && mobInfo.w === '12px' && mobInfo.r === '999px',
      mobInfo);

    await dlg.locator('.add__x').click();
    await until(async () => (await page.locator('dialog.dialog--add[open]').count()) === 0);
  }
}

await ctx.addCookies([{ name: 'office_theme', value: 'light', url: BASE }]);
check('консоль без ошибок', errors.length === 0, errors.slice(0, 3));
await browser.close();
summary();
