// Сценарий в headless Chrome: шаг 9.3. Блок «Сегодня» в правой колонке главной, проекта и задачи (канбан — по настройке):
// «Сейчас» и «Далее», план дня с отметками, «Не сделано»; напоминание о начале блока; «Фокус» из блока; настройки показа.
// Клиенту ни блока, ни данных дня. Нужен клиент mariadb на порту 3307. Часы страницы подменяются (page.clock).
// Запуск: node tools/stand/browser-9.3.mjs
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

let cleanup = () => {};
let zoneBack = () => {};
process.on('uncaughtException', (e) => {
  console.log(`  FAIL сценарий оборвался → ${String(e).slice(0, 400)}`);
  cleanup();
  zoneBack();
  process.exit(1);
});

const { chromium } = loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });
const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q], { encoding: 'utf8' }).trim();

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const G = (await s.api('/groups')).data[0].id;
const P = (await s.api('/projects', { method: 'POST', body: { title: `Сегодня ${uw}`, group_id: G } })).data;
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const node = async (title, fields = null) => {
  const n = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir.id, title } })).data;
  if (fields) await s.api(`/nodes/${n.id}`, { method: 'PATCH', body: fields });
  return n;
};
const blockFor = async (target, fields) => (await s.api('/blocks', { method: 'POST', body: { ...target, ...fields } })).data;
const add = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const clock = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

const before = (await s.api('/settings')).data.calendar;
const restore = () => s.api('/settings', { method: 'PATCH', body: { calendar: before } });
await s.api('/settings', { method: 'PATCH', body: { calendar: { limits_min: [360, 360, 360, 360, 360, 360, 360], reserve_min: 0, today_parts: { now: true, plan: true, missed: true }, today_screens: { projects: true, project: true, task: true, board: false }, reminders: true } } });

// Время сайта идёт по часовому поясу WordPress (wp_date), и страница считает часы от now_sec сервера. Блоки ставятся вокруг
// «сейчас», поэтому на время прогона пояс сайта выбирается так, чтобы на сайте был полдень: блоки не переходят через полночь,
// и сценарий идёт в любое время суток (DECISIONS № 570). В конце и при обрыве прежний пояс возвращается.
const zoneRows = sql("select option_name, option_value from wp_options where option_name in ('timezone_string', 'gmt_offset')").split('\n').map((l) => { const [k, v = ''] = l.split('\t'); return [k, v]; });
if (zoneRows.length !== 2 || zoneRows.some(([, v]) => !/^[A-Za-z0-9_/+.-]*$/.test(v))) throw new Error(`Неожиданные настройки пояса: ${JSON.stringify(zoneRows)}`);
zoneBack = () => { for (const [k, v] of zoneRows) sql(`update wp_options set option_value = '${v}' where option_name = '${k}'`); };
sql(`update wp_options set option_value = '' where option_name = 'timezone_string'; update wp_options set option_value = '${12 - new Date().getUTCHours()}' where option_name = 'gmt_offset'`);
const first = (await s.api('/calendar/today')).data;
const today = first.today;
const nowMin = Math.floor(first.now_sec / 60);
if (nowMin < 20 || nowMin > 1380) {
  console.log(`Сценарий ставит блоки вокруг текущего времени сайта, а после смены пояса на сайте ${clock(nowMin)} вместо полудня.`);
  zoneBack();
  await restore();
  process.exit(1);
}
// Блоки других сценариев мешают «Сейчас», «Далее» и загрузке дня: на время прогона они прячутся (user_id = 0) и возвращаются в конце.
const U = sql("select ID from wp_users where user_login = 'admin'");
const foreign = sql(`select ifnull(group_concat(id), '') from wp_office_blocks where user_id = ${U}`);
if (foreign) sql(`update wp_office_blocks set user_id = 0 where id in (${foreign})`);
cleanup = () => { if (foreign) sql(`update wp_office_blocks set user_id = ${U} where id in (${foreign})`); };
const giveBack = () => { if (foreign) sql(`update wp_office_blocks set user_id = ${U} where id in (${foreign})`); };

const A = await node(`Идёт ${uw}`);
const B = await node(`Скоро ${uw}`);
const C = await node(`Один блок ${uw}`);
const D = await node(`Два блока ${uw}`);
const E = await node(`Вчерашний блок ${uw}`);
const F = await node(`Срок прошёл ${uw}`, { due_on: add(today, -1) });
const H = await node(`Срок сегодня ${uw}`, { due_on: today });
const item = (await s.api('/plan', { method: 'POST', body: { items: [{ title: `Зарядка ${uw}`, sector: 'do' }] } })).data.items?.at(-1);
const startA = nowMin - 5;
// Запас в три минуты: под нагрузкой подготовка и вход занимают больше минуты, и «Далее» успевало стать «Сейчас».
const startB = nowMin + 3;
const bA = await blockFor({ node_id: A.id }, { day: today, start_min: startA, duration_min: 60 });
const bB = await blockFor({ node_id: B.id }, { day: today, start_min: startB, duration_min: 30 });
const bC = await blockFor({ node_id: C.id }, { day: today });
const bD = await blockFor({ node_id: D.id }, { day: today, duration_min: 45 });
await blockFor({ node_id: D.id }, { day: add(today, 1) });
await blockFor({ node_id: E.id }, { day: add(today, -1) });
const bI = item?.id ? await blockFor({ item_id: item.id }, { day: today, repeat_kind: 'daily' }) : null;
check('данные заведены: задачи, дело и блоки', [bA, bB, bC, bD].every((b) => b?.id) && Boolean(bI?.id), { item, bI });

const status = (id) => sql(`select ifnull(status, 'none') from wp_office_nodes where id = ${id}`);
const done = (id) => sql(`select is_done from wp_office_blocks where id = ${id}`);

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const watch = (pg) => {
  pg.on('pageerror', (e) => errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/status of 40[049]|net::ERR_FAILED/.test(m.text())) errors.push(m.text()); });
};
const login = async (pg, user, pass) => {
  await pg.goto(BASE + '/wp-login.php');
  await pg.fill('#user_login', user);
  await pg.fill('#user_pass', pass);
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
const firstInSide = (pg) => pg.evaluate(() => {
  const scroll = document.querySelector('.rcol__in');
  return [...scroll.children].find((n) => !n.classList.contains('focus'))?.matches('[data-today-block]') ?? false;
});
// Строки плана этого прогона: срок «на сегодня» от прошлого прогона остаётся в дне и в счёт не идёт.
const rows = async (pg) => (await pg.locator('.today__plan .today__row').allInnerTexts()).filter((t) => t.includes(uw));
const row = (pg, b) => pg.locator(`.today__row[data-today-row="${b.id}"]`);
const sticky = (pg) => pg.locator('.toast--sticky');

const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await ctx.newPage();
watch(page);
await page.clock.install({ time: new Date() });
await login(page, 'admin', 'admin-pass-1');
// После входа открывается главная, и напоминание показывается уже там: память о нём стирается, чтобы проверить его с начала.
await page.evaluate(() => localStorage.removeItem('office-reminded'));

// ---------------------------------------------------------------------------------------------------------------------
console.log('Проект: блок «Сегодня» (с шага 10.2 на главной его нет)');
await open(page, `/project/${P.id}/`);
check('«Сегодня» стоит первым в правой колонке, над «Чек-листами»', await firstInSide(page));
check('в заголовке дата и день недели', /^Сегодня\s+\d{1,2} [а-я]+, (пн|вт|ср|чт|пт|сб|вс)$/.test((await page.locator('#today-title').innerText()).replace(/\s+/g, ' ')), await page.locator('#today-title').innerText());
// Блок на 30 минут стоит внутри часового (№ 575): считается один раз, плюс 45 минут блока без времени.
check('загрузка дня: параллельные дела считаются один раз, против лимита', (await page.locator('[data-today-load]').innerText()) === '1 ч 45 мин из 6 ч', await page.locator('[data-today-load]').innerText());
check('«Сейчас»: блок, время которого идёт, со временем', (await page.locator('.today__now .today__label').innerText()) === `Сейчас · ${clock(startA)}–${clock(startA + 60)}` && (await page.locator('.today__now .today__title').innerText()) === A.title, await page.locator('.today__now').innerText());
check('у «Сейчас» название ведёт в задачу и есть «Фокус»', (await page.locator('.today__now .today__title').getAttribute('href')).endsWith(`/task/${A.id}/`) && (await page.locator('.today__now summary').innerText()).trim() === 'Фокус');
check('«Далее»: следующий блок со временем', (await page.locator('.today__next .today__label').innerText()) === `Далее · ${clock(startB)}–${clock(startB + 30)}` && (await page.locator('.today__next .today__title').innerText()) === B.title, await page.locator('.today__next').innerText());
const plan = await rows(page);
check('план дня: срок, затем блоки по времени, затем без времени', plan.length === 6 && plan[0].includes(H.title) && plan[1].includes(A.title) && plan[2].includes(B.title) && plan.slice(3).join('|').includes(C.title) && plan.slice(3).join('|').includes(item.title), plan);
check('в строке плана время и длительность', plan[1].replace(/\s+/g, ' ').startsWith(clock(startA)) && plan[1].includes('1 ч') && plan.find((r) => r.includes(D.title)).includes('45 мин'), plan);
check('у срока галочки нет', (await page.locator('.today__row--due .check').count()) === 0);
const missed = page.locator('.today__missed');
check('«Не сделано»: число блоков и прошедших сроков', /^Не сделано: \d+ блок(а|ов)?, сроков прошло: \d+$/.test(await missed.locator('summary').innerText()), await missed.locator('summary').innerText());
await missed.locator('summary').click();
const missedText = await missed.locator('.today__missed-list').innerText();
check('список раскрывается: вчерашний блок и прошедший срок со ссылками', missedText.includes(E.title) && missedText.includes(F.title) && (await missed.locator(`a[href$="/task/${F.id}/"]`).count()) === 1, missedText);
await page.screenshot({ path: `${SHOTS}/9.3-home-1440.png` });

// ---------------------------------------------------------------------------------------------------------------------
console.log('Напоминание');
check('блок начался 5 минут назад: сообщение внизу экрана «время · название» с кнопкой «Открыть»', (await sticky(page).count()) === 1 && (await sticky(page).innerText()).replace(/\s+/g, ' ').startsWith(`${clock(startA)} · ${A.title}`) && (await sticky(page).locator('.toast__action').first().innerText()) === 'Открыть', await sticky(page).allInnerTexts());
check('«Сейчас» подсвечено', (await page.locator('.today__now[data-remind]').count()) === 1);
const titles = new Set();
for (let i = 0; i < 4; i += 1) {
  titles.add(await page.title());
  await page.clock.runFor(1000);
}
check('заголовок вкладки мигает', titles.size === 2 && [...titles].some((t) => t.startsWith(`⏰ ${clock(startA)}`)), [...titles]);
await sticky(page).locator('.toast__close').click();
check('крестик закрывает: подсветка и мигание уходят', await until(async () => (await page.locator('.today__now[data-remind]').count()) === 0) && !(await page.title()).startsWith('⏰'));
await open(page, `/project/${P.id}/`);
check('после перезагрузки то же напоминание не повторяется', (await sticky(page).count()) === 0);
await page.clock.runFor(245000);
check('наступило время следующего блока: новое напоминание без перезагрузки', await until(async () => (await sticky(page).count()) === 1) && (await sticky(page).innerText()).includes(B.title), await sticky(page).allInnerTexts());
check('он же стал «Сейчас»', (await page.locator('.today__now .today__title').innerText()) === B.title);
await Promise.all([page.waitForURL((u) => u.pathname === `/task/${B.id}/`), sticky(page).locator('.toast__action').first().click()]);
await page.waitForLoadState('networkidle');
check('«Открыть» ведёт в задачу блока', new URL(page.url()).pathname === `/task/${B.id}/`);

// ---------------------------------------------------------------------------------------------------------------------
console.log('Задача и проект');
check('задача: «Сегодня» первым в правой колонке', await firstInSide(page));
check('на экране задачи напоминание не повторилось', (await sticky(page).count()) === 0);
await page.screenshot({ path: `${SHOTS}/9.3-task-1440.png` });
await page.click('[data-chip-menu="status"] summary');
await page.click('[data-chip-menu="status"] [data-set-status="done"]');
check('статус «Готово» у задачи отмечает её блок в «Сегодня» без перезагрузки', await until(async () => row(page, bB).locator('.check').isChecked()));
check('и «Сейчас» с ним уходит', (await page.locator('.today__now .today__title').innerText()) === A.title);
await open(page, `/project/${P.id}/`);
check('проект: «Сегодня» первым в правой колонке', await firstInSide(page));
await open(page, `/project/${P.id}/board/`);
check('канбан: по умолчанию блока нет', (await page.locator('[data-today-block]').count()) === 0 && (await page.locator('#office-today').count()) === 1);

// ---------------------------------------------------------------------------------------------------------------------
console.log('Отметки');
await open(page, `/project/${P.id}/`);
await row(page, bC).locator('.check').click();
check('единственный блок задачи: галочка без вопроса', await until(async () => (await page.locator('.toast').allInnerTexts()).some((t) => t.includes('Задача получила статус «Готово»'))) && (await page.locator('dialog[open]').count()) === 0);
check('блок отмечен, задача «Готово»', done(bC.id) === '1' && status(C.id) === 'done' && await row(page, bC).locator('.check').isChecked());
await row(page, bD).locator('.check').click();
await page.waitForSelector('dialog[open]');
check('у задачи с двумя блоками — выбор', (await page.locator('dialog[open] .dialog__foot .btn').allInnerTexts()).join('|') === 'Отменить|Задача готова|Сделано сегодня', await page.locator('dialog[open] .dialog__foot .btn').allInnerTexts());
await page.click('dialog[open] .btn:has-text("Отменить")');
check('«Отменить» снимает галочку и ничего не пишет', await until(async () => !(await row(page, bD).locator('.check').isChecked())) && done(bD.id) === '0');
await row(page, bD).locator('.check').click();
await page.click('dialog[open] .btn:has-text("Сделано сегодня")');
check('«Сделано сегодня»: блок отмечен, статус не тронут', await until(() => done(bD.id) === '1') && status(D.id) === 'none', [done(bD.id), status(D.id)]);
await until(async () => !(await row(page, bD).locator('.check').isDisabled()));
await row(page, bD).locator('.check').click();
check('снятая галочка возвращает блок', await until(() => done(bD.id) === '0'));
await row(page, bI).locator('.check').click();
await page.waitForSelector('dialog[open]');
check('у повтора дела — «Дело закрыто» или «Сделано сегодня»', (await page.locator('dialog[open] .dialog__foot .btn').allInnerTexts()).join('|') === 'Отменить|Дело закрыто|Сделано сегодня');
await page.click('dialog[open] .btn:has-text("Сделано сегодня")');
check('повтор отмечен на сегодня, дело не закрыто', await until(() => sql(`select count(*) from wp_office_block_marks where block_id = ${bI.id} and day = '${today}' and state = 'done'`) === '1') && sql(`select is_done from wp_office_plan_items where id = ${item.id}`) === '0');
check('дело ведёт в календарь', (await row(page, bI).locator('a.row__text').getAttribute('href')).endsWith('/calendar/'));

// ---------------------------------------------------------------------------------------------------------------------
console.log('«Фокус» из блока');
await page.click('.today__now summary');
await page.click('.today__now [data-focus-start="25"]');
check('фокус-сессия запущена над задачей блока, не уходя с главной', await until(async () => page.locator('.focus__task').isVisible()) && (await page.locator('.focus__task').innerText()) === A.title && (await page.locator('.focus__task').getAttribute('href')) === `/task/${A.id}/`);
check('карточка сессии плавающая, вне правой колонки', await page.evaluate(() => document.querySelector('.focus')?.parentElement === document.body && !document.querySelector('.rcol .focus')));
await page.click('.focus__stop');

// ---------------------------------------------------------------------------------------------------------------------
console.log('Настройки показа');
await open(page, '/settings/');
const flag = (key, value) => page.locator(value ? `[data-today-flag="${key}"][value="${value}"]` : `[data-today-flag="${key}"]`);
check('в блоке «Календарь» восемь переключателей «Сегодня» и напоминаний', (await page.locator('[data-today-settings] [data-today-flag]').count()) === 8);
check('как задано в начале сценария: три части, три экрана («Все проекты», проект, задача), канбан выключен, напоминания включены', (await page.locator('[data-today-settings] [data-today-flag]:checked').count()) === 7 && !(await flag('today_screens', 'board').isChecked()));
await page.screenshot({ path: `${SHOTS}/9.3-settings-1440.png`, fullPage: true });
const saved = async () => (await s.api('/settings')).data.calendar;
await flag('today_parts', 'now').click();
await flag('today_parts', 'missed').click();
await flag('today_screens', 'board').click();
check('переключатели сохраняются сразу', await until(async () => { const c = await saved(); return !c.today_parts.now && !c.today_parts.missed && c.today_parts.plan && c.today_screens.board; }), await saved());
await open(page, `/project/${P.id}/`);
check('проект: остался только план дня', (await page.locator('.today__plan').count()) === 1 && (await page.locator('.today__now, .today__next, .today__missed').count()) === 0);
await open(page, `/project/${P.id}/board/`);
check('канбан: блок появился', (await page.locator('[data-today-block]').count()) === 1);
await open(page, '/settings/');
await flag('today_screens', 'project').click();
await flag('reminders').click();
await until(async () => { const c = await saved(); return !c.today_screens.project && !c.reminders; });
const bR = await blockFor({ node_id: D.id }, { day: today, start_min: Math.floor((await s.api('/calendar/today')).data.now_sec / 60) });
await open(page, `/project/${P.id}/`);
check('проект выключен: блока нет, правая колонка на месте', (await page.locator('[data-today-block]').count()) === 0 && (await page.locator('.rcol').count()) === 1);
check('напоминания выключены: о начавшемся блоке страница молчит', (await sticky(page).count()) === 0);
await s.api('/settings', { method: 'PATCH', body: { calendar: { reminders: true } } });
await open(page, '/settings/');
check('на странице без блока напоминание приходит', await until(async () => (await sticky(page).count()) === 1) && (await sticky(page).innerText()).includes(D.title));
await s.api(`/blocks/${bR.id}`, { method: 'DELETE' });
await s.api('/settings', { method: 'PATCH', body: { calendar: { today_parts: { now: true, plan: true, missed: true }, today_screens: { projects: true, project: true, task: true, board: false } } } });
await ctx.close();

// ---------------------------------------------------------------------------------------------------------------------
console.log('Тёмная тема и телефон');
const dark = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'dark' });
const dp = await dark.newPage();
watch(dp);
await login(dp, 'admin', 'admin-pass-1');
await open(dp, `/project/${P.id}/`);
await dp.screenshot({ path: `${SHOTS}/9.3-home-1440-dark.png` });
await dark.close();
// Строки плана с меткой и без: чекбоксы, время и названия стоят на одних вертикалях во всех темах и на двух ширинах
// (DECISIONS № 880). Узлы с метками заводятся здесь, чтобы не менять счёт строк выше.
const X1 = await node(`Метка важное ${uw}`, { flag: 'important' });
const X2 = await node(`Метка срочное ${uw}`, { flag: 'urgent' });
const X3 = await node(`Без метки со временем ${uw}`);
await blockFor({ node_id: X1.id }, { day: today, start_min: nowMin + 120, duration_min: 30 });
await blockFor({ node_id: X2.id }, { day: today });
await blockFor({ node_id: X3.id }, { day: today, start_min: nowMin + 150, duration_min: 60 });
const columns = (pg) => pg.evaluate((tag) => [...document.querySelectorAll('.today__plan .today__row')].filter((r) => r.textContent.includes(tag) || r.classList.contains('today__row--due')).map((r) => {
  const x = (sel) => { const e = r.querySelector(sel); return e ? Math.round(e.getBoundingClientRect().left * 10) / 10 : null; };
  const b = r.getBoundingClientRect();
  return { t: r.textContent.trim().slice(0, 28), flag: r.dataset.flag ?? '', box: x('.check') ?? x('.icon'), time: x('.today__time'), name: x('.row__text'), left: Math.round(b.left * 10) / 10, right: Math.round(b.right * 10) / 10, bg: getComputedStyle(r).backgroundColor, radius: getComputedStyle(r).borderTopLeftRadius, pl: getComputedStyle(r).paddingLeft };
}), uw);
const aligned = (list, key) => new Set(list.map((r) => r[key])).size === 1;
for (const [width, label] of [[1440, '1440'], [390, '390']]) {
  const c = await browser.newContext({ viewport: { width, height: 1000 } });
  const pg = await c.newPage();
  watch(pg);
  await login(pg, 'admin', 'admin-pass-1');
  for (const theme of ['light', 'dark', 'cold']) {
    await c.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
    await open(pg, `/project/${P.id}/`);
    if (width < 761) await pg.locator('.mbar [data-side-toggle]').click();
    await pg.locator('.today__plan .today__row').first().waitFor();
    const list = await columns(pg);
    const plain = list.filter((r) => !r.flag && r.box !== null);
    check(`${theme} ${label}: в плане есть строки с меткой и без`, list.some((r) => r.flag === 'important') && list.some((r) => r.flag === 'urgent') && plain.length >= 2, list);
    const blocks = list.filter((r) => r.time !== null && r.t !== undefined);
    check(`${theme} ${label}: чекбоксы и значок срока на одной вертикали`, aligned(list, 'box'), list.map((r) => r.box));
    check(`${theme} ${label}: время на одной вертикали`, aligned(list, 'time'), list.map((r) => r.time));
    check(`${theme} ${label}: названия на одной вертикали`, aligned(list, 'name'), list.map((r) => r.name));
    check(`${theme} ${label}: у всех строк те же отступы, края и скругление`, aligned(list, 'pl') && aligned(list, 'left') && aligned(list, 'right') && aligned(list, 'radius'), list.map((r) => [r.pl, r.left, r.right, r.radius]));
    check(`${theme} ${label}: без метки фон прозрачный, с меткой окрашен`, plain.every((r) => r.bg === 'rgba(0, 0, 0, 0)') && list.filter((r) => r.flag).every((r) => r.bg !== 'rgba(0, 0, 0, 0)'), list.map((r) => [r.flag, r.bg]));
    check(`${theme} ${label}: отступ слева 8 px у всех строк, чекбокс не примыкает к краю фона`, list.every((r) => r.pl === '8px' && (r.box === null || r.box - r.left >= 8)), list.map((r) => [r.pl, r.box - r.left]));
    if (width > 760) {
      const flagged = pg.locator('.today__row[data-flag]').first();
      const before = await flagged.evaluate((e) => getComputedStyle(e).backgroundColor);
      await flagged.hover();
      await pg.waitForTimeout(400);
      check(`${theme} ${label}: при наведении голубой фон строки с меткой остаётся`, (await flagged.evaluate((e) => getComputedStyle(e).backgroundColor)) === before, before);
      await pg.mouse.move(5, 5);
    }
    if (theme === 'light') await pg.locator('[data-today-block]').screenshot({ path: `${SHOTS}/9.3-rows-${label}.png` });
    void blocks;
  }
  await c.close();
}
const phone = await browser.newContext({ viewport: { width: 390, height: 844 } });
const pp = await phone.newPage();
watch(pp);
await login(pp, 'admin', 'admin-pass-1');
for (const [name, path] of [['задача', `/task/${A.id}/`], ['проект', `/project/${P.id}/`]]) {
  await open(pp, path);
  check(`телефон, ${name}: блок есть, страница не шире экрана`, (await pp.locator('[data-today-block]').count()) === 1 && (await pp.evaluate(() => document.documentElement.scrollWidth)) <= 390, await pp.evaluate(() => document.documentElement.scrollWidth));
}
await open(pp, `/project/${P.id}/`);
await pp.locator('.mbar [data-side-toggle]').click();
check('телефон: строки плана с галочками видны', await pp.locator('.today__row .check').first().isVisible());
await pp.locator('[data-today-block]').scrollIntoViewIfNeeded();
await pp.screenshot({ path: `${SHOTS}/9.3-home-390.png` });
await phone.close();

// ---------------------------------------------------------------------------------------------------------------------
console.log('Клиент');
const cl = `today${stamp}`;
const pw = `Pass-${stamp}-x`;
await s.api('/clients', { method: 'POST', body: { login: cl, email: `${cl}@example.com`, name: 'Клиент сегодня', password: pw, projects: [P.id] } });
const cctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const cp = await cctx.newPage();
watch(cp);
await login(cp, cl, pw);
await open(cp, `/project/${P.id}/`);
const html = await cp.content();
check('клиент видит проект, но ни блока «Сегодня», ни данных дня', html.includes(A.title) && !/office-today|data-today|today__/.test(html));
await cctx.close();

giveBack();
zoneBack();
await restore();
check('ошибок в консоли нет', errors.length === 0, errors);
await browser.close();
summary();
