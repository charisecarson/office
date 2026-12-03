// Сценарий в headless Chrome шага «Мастер, часть 2»: мастер до раскладки, предпросмотр по дням (загрузка, перегруз, срок,
// без оценки, деление по дням, «Уже в календаре»), правка дня, длительности и «Ставить», «Пропустить» без записи,
// «Разложить» и блок в календаре, повтор без дублей, состояния загрузки, пусто, ошибка и отказ, три темы, 1440, 1920, 390.
// Запуск: STAND_DIR=... node tools/stand/browser-layout.mjs
import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

process.on('uncaughtException', (e) => {
  console.log(`  FAIL сценарий оборвался → ${String(e).slice(0, 400)}`);
  process.exit(1);
});

const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', '--default-character-set=utf8mb4', 'office', '-N', '-e', q], { encoding: 'utf8' }).trim();
const add = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const wd = (date) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
const dmy = (iso) => iso.split('-').reverse().join('.');
const { chromium } = loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const oldCal = (await s.api('/settings')).data.calendar;
await s.api('/settings', { method: 'PATCH', body: { calendar: { limits_min: [360, 360, 360, 360, 360, 0, 0], reserve_min: 0 } } });
const today = (await s.api('/calendar/today')).data.today;
// Свободный понедельник через полгода — для предпросмотра; для «Разложить» — ближайший понедельник (виден в календаре).
let far = add(today, 180);
while (wd(far) !== 0) far = add(far, 1);
let near = add(today, 1);
while (wd(near) !== 0) near = add(near, 1);

const G = (await s.api('/groups')).data[0].id;
const P = (await s.api('/projects', { method: 'POST', body: { title: `Раскладка ${uw}`, group_id: G } })).data;
// Срок проекта далеко: подсказка мастера (ближайшая дата задач) его не перезаписывает, «после срока» только у «Срочной».
await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { due_on: add(far, 90) } });
const dir = Number(sql(`select id from wp_office_nodes where parent_id = ${P.id} and depth = 1 order by position, id limit 1`));
const mk = async (title, extra) => {
  const node = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir, title } })).data;
  if (extra) await s.api(`/nodes/${node.id}`, { method: 'PATCH', body: extra });
  return node;
};
const T = [
  await mk(`Срочная ${uw}`, { estimate_min: 120, due_on: today }),
  await mk(`Вёрстка ${uw}`, { estimate_min: 240 }),
  await mk(`Тексты ${uw}`, { estimate_min: 180 }),
  await mk(`Большая ${uw}`, { estimate_min: 600 }),
  await mk(`Без оценки ${uw}`),
  await mk(`Фото ${uw}`, { estimate_min: 60 }),
  await mk(`Уже стоит ${uw}`, { estimate_min: 60 }),
];
await s.api('/blocks', { method: 'POST', body: { node_id: T[6].id, day: add(today, 2), duration_min: 60 } });
let r = await s.api('/plan/sort', { method: 'POST', body: { rows: [{ project_id: P.id, sector: 'do', tasks: T.map((t) => ({ id: t.id })) }] } });
check('прежний разбор: проект с семью задачами', r.status === 200, r);
const blocks = () => Number(sql('select count(*) from wp_office_blocks where user_id = 1'));
const mine = () => Number(sql(`select count(*) from wp_office_blocks where node_id in (${T.map((t) => t.id).join(',')})`));

const browser = await chromium.launch();
const errors = [];
const watch = (pg) => {
  pg.on('pageerror', (e) => errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/status of (500|403)/.test(m.text())) errors.push(m.text()); });
};
const login = async (pg) => {
  await pg.goto(`${BASE}/wp-login.php`);
  await pg.fill('#user_login', 'admin');
  await pg.fill('#user_pass', 'admin-pass-1');
  await Promise.all([pg.waitForURL((u) => !u.pathname.includes('wp-login')), pg.click('#wp-submit')]);
};
const until = async (fn, ms = 8000, pg = null) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await (pg ?? page).waitForTimeout(100); } return false; };
const open = async (pg) => { await pg.goto(`${BASE}/calendar/`); await pg.waitForLoadState('networkidle'); };

// Мастер от первого экрана до шага «Раскладка» (ответы на срок и последствия обязательны).
async function toLayout(pg) {
  const wz = pg.locator('dialog.wz');
  const title = () => wz.locator('.wz__t').textContent();
  const next = (label) => wz.locator('.wz__f .btn', { hasText: label }).click();
  await pg.evaluate(() => localStorage.removeItem('office-cal-wiz'));
  await open(pg);
  await pg.click('[data-cal-wizard]');
  await until(() => wz.isVisible(), 8000, pg);
  if ((await title()) === 'Что из прежнего ещё актуально') await next('Дальше');
  await until(async () => (await title()) === 'Выпиши всё, что висит над тобой', 8000, pg);
  await next('Разобрать');
  await until(async () => (await title()) === `Раскладка ${uw}`, 8000, pg);
  await wz.locator('.chip', { hasText: 'Критично' }).click();
  if (!(await wz.locator('#wz-date').inputValue())) await wz.locator('.chip', { hasText: 'Сегодня' }).click();
  await next('К итогу');
  await until(async () => (await title()) === 'План из хаоса', 8000, pg);
  await next('Сохранить и разложить по дням');
  await until(async () => (await title()) === 'Раскладка по дням', 8000, pg);
  await until(async () => (await wz.locator('.lay__d, .lay__state').count()) > 0 && !(await wz.locator('.lay__state', { hasText: 'Считаю' }).count()), 8000, pg);
  return wz;
}
async function setStart(pg, wz, date) {
  const f = wz.locator('.lay__start .datefield__input');
  await f.fill(dmy(date));
  await pg.keyboard.press('Tab');
  await wz.locator('.lay__start .btn', { hasText: 'Показать раскладку' }).click();
  await pg.waitForTimeout(150);
  await until(async () => (await wz.locator('.lay').getAttribute('aria-busy')) === 'false' && !(await wz.locator('.lay__state', { hasText: 'Считаю' }).count()), 8000, pg);
}

const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
watch(page);
await login(page);

console.log('Мастер до раскладки, предпросмотр');
const before = blocks();
let wz = await toLayout(page);
check('после «Сохранить и разложить по дням» — шаг «Раскладка по дням» в том же окне', await wz.isVisible() && (await wz.locator('.wz__t').textContent()) === 'Раскладка по дням');
check('кнопки «Назад», «Пропустить», «Разложить» (залитая)', (await wz.locator('.wz__f .btn').allTextContents()).join('|') === 'Назад|Пропустить|Разложить' && await wz.locator('.wz__f .btn--ink', { hasText: 'Разложить' }).count() === 1);
check('начало по умолчанию — сегодня', await wz.locator('#wz-lstart').inputValue() === today);
await setStart(page, wz, far);
check('после «Показать раскладку» — дни от выбранной даты', (await wz.locator('#wz-lstart').inputValue()) === far && await wz.locator('.lay__d').count() >= 3);
check('предпросмотр ничего не записал', blocks() === before);
const heads = await wz.locator('.lay__d .lay__load').allTextContents();
check('у дня загрузка «N из 6 ч»', heads.every((t) => / из 6 ч$/.test(t)), heads);
check('первый день — пн, задачи по порядку: срок, затем оценка', (await wz.locator('.lay__d h3').first().textContent()).startsWith('пн') && (await wz.locator('.lay__d').first().locator('.lay__n').first().textContent()) === `Срочная ${uw}`);
const row = (name) => wz.locator('.lay__b', { has: page.locator('.lay__n', { hasText: name }) });
check('срок прошёл — пометка «после срока» только у «Срочной»', await row(`Срочная ${uw}`).locator('.lay__tag--late').count() === 1 && await wz.locator('.lay__tag--late').count() === 1);
check('без оценки — пометка «без оценки» и «Без длительности»', await row(`Без оценки ${uw}`).locator('.lay__tag--no_estimate').count() === 1 && await row(`Без оценки ${uw}`).locator('.lay__dur').inputValue() === '');
const big = await row(`Большая ${uw}`).count();
check('длинная задача (10 ч) делится по дням: «часть 1 из N»', big >= 2 && (await row(`Большая ${uw}`).first().locator('.lay__m').textContent()).includes(`часть 1 из ${big}`) && (await row(`Большая ${uw}`).last().locator('.lay__m').textContent()).includes(`часть ${big} из ${big}`), big);
check('у блока проект над названием', (await row(`Вёрстка ${uw}`).locator('.lay__p').textContent()) === `Раскладка ${uw}`);
check('«Уже в календаре» — задача с будущим блоком', await wz.locator('.lay__side', { hasText: 'Уже в календаре' }).locator('.lay__n', { hasText: `Уже стоит ${uw}` }).count() === 1);
check('выходных в днях нет', (await wz.locator('.lay__d h3').allTextContents()).every((t) => !/^(сб|вс)/.test(t)));
check('перегруза нет', await wz.locator('.lay__d.is-over').count() === 0);
await page.screenshot({ path: `${SHOTS}/layout-light-1440.png` });

console.log('Правка: длительность, перенос, «Ставить»');
const v = row(`Вёрстка ${uw}`);
const day0 = await v.locator('.lay__day-sel').inputValue();
await v.locator('.lay__dur').selectOption('480');
const vd = wz.locator('.lay__d', { has: page.locator('.lay__n', { hasText: `Вёрстка ${uw}` }) });
check('длительность 8 ч — день перегружен, пометки «перегруз» и «не помещается»', await vd.evaluate((e) => e.classList.contains('is-over')) && (await vd.locator('.lay__over').textContent()).startsWith('перегруз +') && await v.locator('.lay__tag--over').count() === 1);
check('фокус остался на списке длительности', await page.evaluate(() => document.activeElement?.classList.contains('lay__dur')));
await v.locator('.lay__dur').selectOption('240');
check('вернул 4 ч — перегруза нет', await wz.locator('.lay__d.is-over').count() === 0);
await v.locator('.lay__arr[title="На день позже"]').click();
const day1 = await row(`Вёрстка ${uw}`).locator('.lay__day-sel').inputValue();
check('«На день позже» — блок в следующем дне', day1 > day0 && await page.evaluate(() => document.activeElement?.title === 'На день позже'), [day0, day1]);
await row(`Вёрстка ${uw}`).locator('.lay__day-sel').selectOption(day0);
check('выбор дня из списка — блок вернулся', await row(`Вёрстка ${uw}`).locator('.lay__day-sel').inputValue() === day0);
const sum0 = await wz.locator('.lay__sum').textContent();
await row(`Фото ${uw}`).locator('.lay__on').click();
check('снял «Ставить» — число блоков уменьшилось, строка бледнее', (await wz.locator('.lay__sum').textContent()) !== sum0 && await row(`Фото ${uw}`).evaluate((e) => e.classList.contains('is-off')));
await row(`Фото ${uw}`).locator('.lay__on').click();
check('ничего не записано до «Разложить»', blocks() === before);
await wz.locator('.lay__arr').first().scrollIntoViewIfNeeded();
const hov = await wz.locator('.lay__arr').first().evaluate((e) => { const a = e.getBoundingClientRect(); return [a.x, a.y]; });
await wz.locator('.lay__arr').first().hover();
const hov2 = await wz.locator('.lay__arr').first().evaluate((e) => { const a = e.getBoundingClientRect(); return [a.x, a.y]; });
check('наведение не двигает кнопку', hov[0] === hov2[0] && hov[1] === hov2[1], [hov, hov2]);

console.log('«Назад» и «Пропустить»');
await wz.locator('.wz__f .btn', { hasText: 'Назад' }).click();
check('«Назад» — сохранённый итог без «Изменить», кнопка «К раскладке»', await until(async () => (await wz.locator('.wz__t').textContent()) === 'План из хаоса') && await wz.locator('.wz__node .btn', { hasText: 'Изменить' }).count() === 0 && await wz.locator('.wz__f .btn', { hasText: 'К раскладке' }).count() === 1);
await wz.locator('.wz__f .btn', { hasText: 'К раскладке' }).click();
check('«К раскладке» — правки на месте', await until(async () => (await wz.locator('.wz__t').textContent()) === 'Раскладка по дням') && (await wz.locator('#wz-lstart').inputValue()) === far);
await wz.locator('.wz__f .btn', { hasText: 'Пропустить' }).click();
check('«Пропустить» закрывает окно и открывает колонку', await until(async () => !(await wz.isVisible()) && await page.locator('#cal-side[data-open]').count() === 1));
check('«Пропустить» ничего не создаёт', blocks() === before);
check('результат мастера сохранён («Не распределено»)', await until(async () => (await page.locator('#cal-pool').count()) === 1));

console.log('Состояния: загрузка, ошибка, отказ, пусто');
let hold = null;
await page.route(/plan\/layout($|\?|%3F)|plan%2Flayout$/, async (route) => {
  if (hold === 'slow') { await new Promise((res) => setTimeout(res, 1500)); return route.continue(); }
  if (hold === 'err') return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'x', message: `Сбой расчёта ${uw}`, data: { status: 500 } }) });
  if (hold === 'deny') return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: 'rest_forbidden', message: 'Нет прав.', data: { status: 403 } }) });
  if (hold === 'empty') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ today, start: today, end: add(today, 55), total: 0, days: [], blocks: [], unfit: [], placed: [] }) });
  return route.continue();
});
hold = 'slow';
wz = await toLayout(page);
await setStart(page, wz, far).catch(() => {});
hold = 'slow';
await wz.locator('.lay__start .btn', { hasText: 'Показать раскладку' }).click();
await page.waitForTimeout(300);
const busy = await wz.evaluate((w) => [...w.querySelectorAll('.wz__f .btn')].map((b) => [b.disabled, getComputedStyle(b).opacity]));
check('загрузка: кнопки отключены, прозрачность .4, «Считаю раскладку…»', busy.every(([d, o]) => d && o === '0.4') && await wz.locator('.lay__state', { hasText: 'Считаю раскладку' }).count() === 1, busy);
await page.keyboard.press('Escape');
check('загрузка: Escape окно не закрывает', await wz.isVisible());
await until(async () => !(await wz.locator('.lay__state', { hasText: 'Считаю' }).count()));
hold = 'err';
await wz.locator('.lay__start .btn', { hasText: 'Показать раскладку' }).click();
check('ошибка сервера: текст ответа и «Повторить»', await until(async () => (await wz.locator('.lay__err').textContent()).includes(`Сбой расчёта ${uw}`)) && await wz.locator('.lay__err .btn', { hasText: 'Повторить' }).count() === 1 && await wz.locator('[data-lay-apply]').isDisabled());
hold = 'deny';
await wz.locator('.lay__err .btn', { hasText: 'Повторить' }).click();
check('отказ: «Нет доступа к раскладке»', await until(async () => (await wz.locator('.lay__err').textContent()).startsWith('Нет доступа к раскладке')));
hold = 'empty';
await wz.locator('.lay__start .btn', { hasText: 'Показать раскладку' }).click();
check('пусто: «Нечего раскладывать: выбери задачи в мастере», «Разложить» недоступна', await until(async () => (await wz.locator('.lay__empty').textContent()) === 'Нечего раскладывать: выбери задачи в мастере') && await wz.locator('[data-lay-apply]').isDisabled());
hold = null;
await page.route(/plan\/layout\/apply|plan%2Flayout%2Fapply/, (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'x', message: `Сбой записи ${uw}`, data: { status: 500 } }) }));
await wz.locator('.lay__start .btn', { hasText: 'Показать раскладку' }).click();
await until(async () => await wz.locator('.lay__d').count() > 0);
await wz.locator('[data-lay-apply]').click();
check('ошибка «Разложить»: красный тост с текстом сервера, окно открыто', await until(async () => await page.locator('[data-toasts] .toast--error').filter({ hasText: `Сбой записи ${uw}` }).count() === 1) && await wz.isVisible() && !(await wz.locator('[data-lay-apply]').isDisabled()));
check('после ошибки блоков нет', blocks() === before);
await page.unroute(/plan\/layout\/apply|plan%2Flayout%2Fapply/);
await page.unroute(/plan\/layout($|\?|%3F)|plan%2Flayout$/);
await page.keyboard.press('Escape');

console.log('Темы и ширины');
for (const [theme, width] of [['dark', 1440], ['cold', 1920], ['light', 1920]]) {
  await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  await page.setViewportSize({ width, height: 1000 });
  wz = await toLayout(page);
  await setStart(page, wz, far);
  const look = await wz.evaluate((w) => {
    const st = (e) => getComputedStyle(e);
    const d = w.querySelector('.lay__d');
    const b = w.querySelector('.lay__b');
    return { win: st(w).backgroundColor, day: st(d).backgroundColor, blk: st(b).backgroundColor, ink: st(b.querySelector('.lay__n')).color, wide: w.querySelector('.wz__b').scrollWidth <= w.querySelector('.wz__b').clientWidth };
  });
  check(`${theme} ${width}: день, блок и окно различаются, без прокрутки вбок`, look.day !== look.win && look.blk !== look.day && look.ink !== look.blk && look.wide, look);
  await page.screenshot({ path: `${SHOTS}/layout-${theme}-${width}.png` });
  await wz.locator('.wz__f .btn', { hasText: 'Пропустить' }).click();
  await until(async () => !(await wz.isVisible()));
}
check('проходы по темам ничего не создали', blocks() === before);

console.log('Телефон 390');
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await phone.addCookies([{ name: 'office_theme', value: 'light', url: BASE }]);
const mp = await phone.newPage();
watch(mp);
await login(mp);
const mw = await toLayout(mp);
await setStart(mp, mw, far);
const pd = await mp.evaluate(() => {
  const d = document.querySelector('dialog.wz').getBoundingClientRect();
  const f = document.querySelector('.wz__f').getBoundingClientRect();
  const b = document.querySelector('.wz__b');
  return { w: d.width, h: d.height, iw: innerWidth, ih: innerHeight, foot: Math.round(f.bottom), wide: b.scrollWidth <= b.clientWidth, days: [...document.querySelectorAll('.lay__d')].map((x) => Math.round(x.getBoundingClientRect().left)) };
});
check('телефон: окно на весь экран, кнопки закреплены внизу, без прокрутки вбок', Math.round(pd.w) === pd.iw && Math.round(pd.h) === pd.ih && pd.foot === pd.ih && pd.wide, pd);
check('телефон: дни списком в одну колонку', new Set(pd.days).size === 1, pd.days);
await mw.locator('.wz__b').evaluate((e) => { e.scrollTop = e.scrollHeight; });
const foot2 = await mp.evaluate(() => Math.round(document.querySelector('.wz__f').getBoundingClientRect().bottom));
check('телефон: при прокрутке кнопки на месте', foot2 === pd.ih, foot2);
await mp.screenshot({ path: `${SHOTS}/layout-light-390.png` });
await mw.locator('.wz__f .btn', { hasText: 'Пропустить' }).click();
await phone.close();

console.log('«Разложить» и блок в календаре');
await page.setViewportSize({ width: 1440, height: 900 });
wz = await toLayout(page);
await setStart(page, wz, near);
const planned = await wz.locator('.lay__b:not(.is-off)').count();
await wz.locator('[data-lay-apply]').click();
check('тост «Разложено: N блоков», окно закрыто', await until(async () => (await page.locator('[data-toasts] .toast').allInnerTexts()).some((t) => t.startsWith(`Разложено: ${planned} блок`))) && !(await wz.isVisible()), await page.locator('[data-toasts] .toast').allInnerTexts());
check('в базе новые блоки по числу предложенных', mine() === 1 + planned, [mine(), planned]);
const firstId = Number(sql(`select id from wp_office_blocks where node_id = ${T[0].id} order by id limit 1`));
const firstDay = sql(`select day from wp_office_blocks where id = ${firstId}`);
const thisMon = add(today, -wd(today));
if (firstDay >= add(thisMon, 7)) await page.click('[data-cal-next]');
check('блок виден в календаре без перезагрузки', await until(async () => (await page.locator(`article[data-id="${firstId}"]`).count()) > 0), firstDay);
await page.screenshot({ path: `${SHOTS}/layout-applied.png` });

console.log('Повтор без дублей');
const after = blocks();
wz = await toLayout(page);
await setStart(page, wz, near);
check('повтор: новых блоков нет, всё в «Уже в календаре», «Разложить» недоступна', await wz.locator('.lay__b').count() === 0 && await wz.locator('.lay__side', { hasText: 'Уже в календаре' }).locator('.lay__r').count() === T.length && await wz.locator('[data-lay-apply]').isDisabled());
await wz.locator('.wz__f .btn', { hasText: 'Пропустить' }).click();
check('повтор не создал блоков', blocks() === after);

console.log('Сброс разбора в мастере');
await page.setViewportSize({ width: 1440, height: 900 });
await ctx.addCookies([{ name: 'office_theme', value: 'light', url: BASE }]);
await page.evaluate(() => localStorage.removeItem('office-cal-wiz'));
await open(page);
await page.click('[data-cal-wizard]');
wz = page.locator('dialog.wz');
await until(() => wz.isVisible());
check('сброс: на чистом первом шаге кнопка скрыта', !(await wz.locator('[data-wz-reset]').isVisible()));
await wz.locator('.wz__f .btn', { hasText: 'Дальше' }).click();
await until(async () => (await wz.locator('.wz__t').textContent()) === 'Выпиши всё, что висит над тобой');
check('сброс: на шаге списка кнопка видна', await wz.locator('[data-wz-reset]').isVisible());
const chaosText = `Хаос для сброса ${uw}`;
await wz.locator('#wz-ta').fill(chaosText);
await wz.locator('.wz__f .btn', { hasText: 'Разобрать' }).click();
await until(async () => (await wz.locator('.wz__t').textContent()) === `Раскладка ${uw}`);
await wz.locator('.chip', { hasText: 'Критично' }).click();
if (!(await wz.locator('#wz-date').inputValue())) await wz.locator('.chip', { hasText: 'Сегодня' }).click();
await wz.locator('.wz__f .btn', { hasText: 'Далее' }).click();
await until(async () => (await wz.locator('.wz__t').textContent()) === chaosText);
await wz.locator('.chip', { hasText: 'Сегодня' }).click();
await wz.locator('.chip', { hasText: 'Буду нервничать' }).click();
await wz.locator('.wz__f .btn', { hasText: 'К зависимостям' }).click();
await until(async () => (await wz.locator('.wz__t').textContent()) === 'Что от чего зависит');
await wz.locator('.wz__f .btn', { hasText: 'К итогу' }).click();
await until(async () => (await wz.locator('.wz__t').textContent()) === 'План из хаоса');
check('сброс: на «Плане из хаоса» кнопка видна', await wz.locator('[data-wz-reset]').isVisible());

// Наведение без движения.
const rb0 = await wz.locator('[data-wz-reset]').boundingBox();
await wz.locator('[data-wz-reset]').hover();
await page.waitForTimeout(200);
const rb1 = await wz.locator('[data-wz-reset]').boundingBox();
check('сброс: при наведении кнопка не двигается', rb0 && rb1 && Math.abs(rb0.x - rb1.x) < 0.5 && Math.abs(rb0.y - rb1.y) < 0.5 && Math.abs(rb0.width - rb1.width) < 0.5 && Math.abs(rb0.height - rb1.height) < 0.5, { rb0, rb1 });
await page.mouse.move(0, 0);

// Закрыть, перезагрузить, открыть — прошлый разбор подхватился.
await wz.locator('.wz__x').click();
await until(async () => !(await wz.isVisible()));
await open(page);
await page.click('[data-cal-wizard]');
await until(() => wz.isVisible());
check('сброс: после перезагрузки подхватился «План из хаоса» и кнопка видна', (await wz.locator('.wz__t').textContent()) === 'План из хаоса' && await wz.locator('[data-wz-reset]').isVisible());

// Проверка в трёх темах на «Плане из хаоса» (кнопка видна и не выходит за пределы шапки).
for (const theme of ['dark', 'cold', 'light']) {
  await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  await open(page);
  await page.click('[data-cal-wizard]');
  await until(() => wz.isVisible());
  const box = await wz.evaluate((w) => {
    const row = w.querySelector('.wz__row').getBoundingClientRect();
    const r = w.querySelector('[data-wz-reset]').getBoundingClientRect();
    const x = w.querySelector('.wz__x').getBoundingClientRect();
    const st = getComputedStyle(w.querySelector('[data-wz-reset]'));
    return { ok: r.width > 40 && r.height > 20 && r.right <= x.left + 1 && r.right <= row.right + 1, color: st.color };
  });
  check(`сброс (${theme}): кнопка в шапке без наложения и обрезки`, box.ok, box);
  if (theme !== 'light') {
    await wz.locator('.wz__x').click();
    await until(async () => !(await wz.isVisible()));
  }
}

// Проверка на 390 px.
await page.setViewportSize({ width: 390, height: 844 });
const mobReset = await wz.evaluate((w) => {
  const row = w.querySelector('.wz__row');
  const rr = row.getBoundingClientRect();
  const r = w.querySelector('[data-wz-reset]').getBoundingClientRect();
  const x = w.querySelector('.wz__x').getBoundingClientRect();
  return { noOverflow: row.scrollWidth <= row.clientWidth + 1, ok: r.width > 40 && r.right <= x.left + 1 && r.right <= rr.right + 1 };
});
check('сброс (390 px): шапка с кнопкой и крестиком без переполнения и наложения', mobReset.noOverflow && mobReset.ok, mobReset);
await page.setViewportSize({ width: 1440, height: 900 });

// Отмена подтверждения ничего не сбрасывает.
await wz.locator('[data-wz-reset]').click();
const cfm = page.locator('dialog.dialog');
await until(() => cfm.isVisible());
await cfm.locator('.btn', { hasText: 'Отменить' }).click();
await until(async () => !(await cfm.isVisible()));
const draftAfterCancel = await page.evaluate(() => localStorage.getItem('office-cal-wiz'));
check('сброс: «Отменить» оставляет «План из хаоса» и черновик', (await wz.locator('.wz__t').textContent()) === 'План из хаоса' && Boolean(draftAfterCancel && draftAfterCancel.includes(chaosText)));

// Подтверждение сбрасывает состояние и localStorage, возвращает на первый шаг.
await wz.locator('[data-wz-reset]').click();
await until(() => cfm.isVisible());
await cfm.locator('.btn--danger', { hasText: 'Сбросить разбор' }).click();
await until(async () => !(await cfm.isVisible()));
await until(async () => (await wz.locator('.wz__t').textContent()) === 'Что из прежнего ещё актуально');
const draftAfterReset = await page.evaluate(() => localStorage.getItem('office-cal-wiz'));
check('сброс: подтверждение очистило хранилище, вернуло на первый шаг и скрыло кнопку', draftAfterReset === null && !(await wz.locator('[data-wz-reset]').isVisible()), { draftAfterReset });
check('сброс: тост «Разбор сброшен»', await until(async () => (await page.locator('[data-toasts] .toast').allInnerTexts()).some((t) => t.includes('Разбор сброшен'))));

// Повторное открытие после перезагрузки не восстанавливает старый разбор.
await wz.locator('.wz__x').click();
await until(async () => !(await wz.isVisible()));
await open(page);
await page.click('[data-cal-wizard]');
await until(() => wz.isVisible());
const firstTitle = await wz.locator('.wz__t').textContent();
await wz.locator('.wz__f .btn', { hasText: 'Дальше' }).click();
await until(async () => (await wz.locator('.wz__t').textContent()) === 'Выпиши всё, что висит над тобой');
const taVal = await wz.locator('#wz-ta').inputValue();
check('сброс: после повторного открытия старый разбор и текст хаоса не восстановились', firstTitle === 'Что из прежнего ещё актуально' && !taVal.includes(chaosText), { firstTitle, taVal });
await wz.locator('.wz__x').click();
await until(async () => !(await wz.isVisible()));
await page.evaluate(() => localStorage.removeItem('office-cal-wiz'));

console.log('Выпадающие списки «Сколько времени займёт?»');
await page.setViewportSize({ width: 1440, height: 900 });
await ctx.addCookies([{ name: 'office_theme', value: 'light', url: BASE }]);
await open(page);
await page.click('[data-cal-wizard]');
await until(() => wz.isVisible());
if ((await wz.locator('.wz__t').textContent()) === 'Что из прежнего ещё актуально') {
  await wz.locator('.wz__f .btn', { hasText: 'Дальше' }).click();
}
await until(async () => (await wz.locator('.wz__t').textContent()) === 'Выпиши всё, что висит над тобой');
const timeTask = `Время списка ${uw}`;
await wz.locator('#wz-ta').fill(timeTask);
await wz.locator('.wz__f .btn', { hasText: 'Разобрать' }).click();
await until(async () => (await wz.locator('.wz__t').textContent()) === timeTask || (await wz.locator('.wz__t').textContent()) === `Раскладка ${uw}`);
if ((await wz.locator('.wz__t').textContent()) !== timeTask) {
  await wz.locator('.chip', { hasText: 'Критично' }).click();
  if (!(await wz.locator('#wz-date').inputValue())) await wz.locator('.chip', { hasText: 'Сегодня' }).click();
  await wz.locator('.wz__f .btn', { hasText: 'Далее' }).click();
  await until(async () => (await wz.locator('.wz__t').textContent()) === timeTask);
}
const fromBtn = wz.locator('[data-wz-time="from"]');
const toBtn = wz.locator('[data-wz-time="to"]');
check('время: нет нативного <select>, два кастомных списка с плейсхолдером «Выбери»',
  (await wz.locator('.wz__time select').count()) === 0
  && (await fromBtn.textContent()) === 'Выбери'
  && (await toBtn.textContent()) === 'Выбери'
  && (await fromBtn.getAttribute('aria-haspopup')) === 'listbox'
  && (await fromBtn.getAttribute('aria-expanded')) === 'false'
  && await fromBtn.evaluate((e) => e.classList.contains('is-empty')));

// Наведение без движения.
await fromBtn.scrollIntoViewIfNeeded();
const tb0 = await fromBtn.boundingBox();
await fromBtn.hover();
await page.waitForTimeout(200);
const tb1 = await fromBtn.boundingBox();
check('время: наведение на кнопку списка не двигает её', tb0 && tb1 && Math.abs(tb0.x - tb1.x) < 0.5 && Math.abs(tb0.y - tb1.y) < 0.5 && Math.abs(tb0.width - tb1.width) < 0.5 && Math.abs(tb0.height - tb1.height) < 0.5, { tb0, tb1 });
await page.mouse.move(0, 0);

// Открытие, выбор «От» → автоподстройка «До» и сохранение в черновик.
await fromBtn.click();
const ddPop = wz.locator('.wz__dd[role="listbox"]');
check('время: клик открывает listbox с пунктами внутри диалога и в пределах экрана',
  await ddPop.isVisible()
  && (await fromBtn.getAttribute('aria-expanded')) === 'true'
  && (await ddPop.locator('[role="option"]').count()) === 7
  && await ddPop.evaluate((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && r.height > 100; }));
await ddPop.locator('[role="option"]', { hasText: '2 ч' }).click();
check('время: выбор «От» = 2 ч подстроил «До» = 2 ч, вернул фокус и сохранил черновик',
  !(await ddPop.isVisible())
  && (await fromBtn.textContent()) === '2 ч'
  && (await toBtn.textContent()) === '2 ч'
  && (await fromBtn.getAttribute('data-val')) === '120'
  && (await toBtn.getAttribute('data-val')) === '120'
  && await page.evaluate(() => document.activeElement?.getAttribute('data-wz-time') === 'from')
  && await page.evaluate(() => { const d = JSON.parse(localStorage.getItem('office-cal-wiz') || '{}'); return Object.values(d.ans || {}).some((x) => x.f === 120 && x.t === 120); }));

// Выбор «До» меньше «От» → подстраивает «От».
await toBtn.click();
await until(() => ddPop.isVisible());
await ddPop.locator('[role="option"]', { hasText: '1 ч' }).click();
check('время: выбор «До» = 1 ч подстроил «От» = 1 ч',
  (await toBtn.textContent()) === '1 ч' && (await fromBtn.textContent()) === '1 ч' && (await fromBtn.getAttribute('data-val')) === '60');

// Клавиатура: ArrowDown открывает, ArrowDown двигает выбор, Enter выбирает, Space открывает, Escape закрывает без закрытия диалога.
await toBtn.focus();
await page.keyboard.press('ArrowDown');
await until(() => ddPop.isVisible());
await page.keyboard.press('ArrowDown');
await page.keyboard.press('Enter');
check('время (клавиатура): ArrowDown + Enter выбрали 2 ч и вернули фокус на кнопку',
  !(await ddPop.isVisible()) && (await toBtn.textContent()) === '2 ч' && await page.evaluate(() => document.activeElement?.getAttribute('data-wz-time') === 'to'));
await page.keyboard.press('Space');
await until(() => ddPop.isVisible());
await page.keyboard.press('Escape');
check('время (клавиатура): Space открыл, Escape закрыл список, вернул фокус и оставил окно открытым',
  !(await ddPop.isVisible()) && await wz.isVisible() && await page.evaluate(() => document.activeElement?.getAttribute('data-wz-time') === 'to'));

// Клик снаружи закрывает список.
await fromBtn.click();
await until(() => ddPop.isVisible());
await wz.locator('.wz__t').click();
check('время: клик снаружи закрывает список', !(await ddPop.isVisible()));

// Три темы.
for (const theme of ['dark', 'cold', 'light']) {
  await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  await open(page);
  await page.click('[data-cal-wizard]');
  await until(() => wz.isVisible());
  await fromBtn.scrollIntoViewIfNeeded();
  await fromBtn.click();
  await until(() => ddPop.isVisible());
  const th = await wz.evaluate((w) => {
    const pop = w.querySelector('.wz__dd');
    const opt = w.querySelector('.wz__do[aria-selected="true"]');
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
    const ink = probe('color', 'var(--ink)');
    const sheet = probe('color', 'var(--sheet)');
    const accent = probe('color', 'var(--accent)');
    return {
      inView: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight,
      bg: cs.backgroundColor,
      borderWidth: cs.borderTopWidth,
      radius: cs.borderRadius,
      shadow: cs.boxShadow,
      optBg: ocs.backgroundColor,
      optFg: ocs.color,
      icColor: ic ? getComputedStyle(ic).color : null,
      ink,
      sheet,
      accent,
      wide: w.querySelector('.wz__b').scrollWidth <= w.querySelector('.wz__b').clientWidth + 1,
    };
  });
  check(`время (${theme}): список без рамки, скруглены углы 16px, тень без inset, без синего цвета, в пределах экрана`,
    th.inView && th.wide
    && th.borderWidth === '0px'
    && th.radius === '16px'
    && th.shadow !== 'none' && !th.shadow.includes('inset')
    && th.bg === th.sheet
    && th.optBg === th.ink && th.optFg === th.sheet
    && th.icColor === th.sheet
    && th.optBg !== th.accent && th.icColor !== th.accent, th);
  await page.keyboard.press('Escape');
  if (theme !== 'light') {
    await wz.locator('.wz__x').click();
    await until(async () => !(await wz.isVisible()));
  }
}

// Мобильная ширина 390 px.
await page.setViewportSize({ width: 390, height: 844 });
for (const [key, b] of [['from', fromBtn], ['to', toBtn]]) {
  await b.scrollIntoViewIfNeeded();
  await b.click();
  await until(() => ddPop.isVisible());
  const mob = await wz.evaluate((w) => {
    const r = w.querySelector('.wz__dd').getBoundingClientRect();
    const body = w.querySelector('.wz__b');
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, iw: innerWidth, ih: innerHeight, wide: body.scrollWidth <= body.clientWidth + 1 };
  });
  check(`время (390 px, ${key}): окошко не вылезает за экран и без прокрутки вбок`,
    mob.left >= 0 && mob.right <= mob.iw && mob.top >= 0 && mob.bottom <= mob.ih && mob.wide, mob);
  await page.keyboard.press('Escape');
}
await page.setViewportSize({ width: 1440, height: 900 });
await wz.locator('.wz__x').click();
await until(async () => !(await wz.isVisible()));
await page.evaluate(() => localStorage.removeItem('office-cal-wiz'));

check('ошибок в консоли нет', errors.length === 0, errors);
await browser.close();

console.log('Уборка');
await s.api('/settings', { method: 'PATCH', body: { calendar: { limits_min: oldCal.limits_min, reserve_min: oldCal.reserve_min } } });
sql(`delete from wp_office_plan_steps where item_id in (select id from wp_office_plan_items where node_id = ${P.id}); delete from wp_office_plan_items where node_id = ${P.id}`);
await s.api(`/nodes/${P.id}/archive`, { method: 'POST' });
await s.api(`/nodes/${P.id}`, { method: 'DELETE', body: { confirm: P.title } });
summary();
