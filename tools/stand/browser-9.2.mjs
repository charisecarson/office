// Сценарий в headless Chrome: шаг 9.2. Экран задачи: пилюли «Срок» и «Оценка», строка «В календаре», кнопка «Запланировать»
// и окно «Когда» (новый блок, правка, «Убрать из календаря», отказы). Проект: «Срок проекта…», «Категория…», «Не показывать
// в календаре» на всех трёх вкладках. Настройки: лимиты, резерв и категории; группы проектов после общей правки списка.
// Клиенту ничего из календаря не показано. Нужен клиент mariadb на порту 3307.
// Запуск: node tools/stand/browser-9.2.mjs
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

process.on('uncaughtException', (e) => {
  console.log(`  FAIL сценарий оборвался → ${String(e).slice(0, 400)}`);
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
const P = (await s.api('/projects', { method: 'POST', body: { title: `Календарь ${uw}`, group_id: G } })).data;
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const node = async (parent_id, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
const T = await node(dir.id, `Задача ${uw}`);
const today = (await s.api('/calendar?from=2027-01-01&to=2027-01-01')).data.today;
const add = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const human = (date) => `${Number(date.slice(8))} ${MONTHS[Number(date.slice(5, 7)) - 1]}${date.slice(0, 4) === today.slice(0, 4) ? '' : ` ${date.slice(0, 4)}`}`;
const nodeRow = (id) => sql(`select concat_ws('|', ifnull(due_on, ''), ifnull(estimate_min, ''), ifnull(category_id, ''), calendar_off) from wp_office_nodes where id = ${id}`);
const blocks = (id) => sql(`select group_concat(concat_ws('/', day, ifnull(start_min, '-'), ifnull(duration_min, '-')) order by day, id separator ';') from wp_office_blocks where node_id = ${id}`);
await s.api('/settings', { method: 'PATCH', body: { calendar: { limits_min: [360, 360, 360, 360, 360, 0, 0], reserve_min: 0 } } });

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
const text = (pg, sel) => pg.locator(sel).first().innerText();
const lastToast = async (pg) => (await pg.locator('.toast').allInnerTexts()).at(-1) ?? '';

const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await ctx.newPage();
watch(page);
await login(page, 'admin', 'admin-pass-1');

// ---------------------------------------------------------------------------------------------------------------------
console.log('Задача: пилюли «Срок» и «Оценка»');
await open(page, `/task/${T.id}/`);
check('пилюли стоят в шапке после «Фокус»: «Срок» и «Оценка» без значений', (await text(page, '[data-due-menu] summary')) === 'Срок' && (await text(page, '[data-estimate-menu] summary')) === 'Оценка');
check('строка «В календаре»: не запланирована, кнопка «Запланировать»', /В календаре:\s*не запланирована/.test(await text(page, '[data-cal-line]')) && (await text(page, '[data-cal-add]')).trim() === 'Запланировать', await text(page, '[data-cal-line]'));
check('без оценки «распределено» не показано', await page.locator('[data-cal-sum]').isHidden());

await page.click('[data-due-menu] summary');
check('в форме срока кнопки «Убрать срок» нет, пока срока нет', await page.locator('[data-due-clear]').isHidden());
await page.click('[data-due-menu] [type="submit"]');
check('пустая дата: сообщение в форме, запроса нет', (await text(page, '[data-due-menu] [data-form-msg]')) === 'Выбери дату.' && nodeRow(T.id).startsWith('|'));
await page.fill('[data-due-menu] input[name="due_on"]', add(today, 5));
await page.click('[data-due-menu] [type="submit"]');
await until(async () => (await text(page, '[data-due-menu] summary')) !== 'Срок');
check('срок сохранён: подпись пилюли, меню закрыто, запись в базе', (await text(page, '[data-due-menu] summary')) === `Срок: ${human(add(today, 5))}` && !(await page.locator('[data-due-menu]').getAttribute('open') !== null) && nodeRow(T.id).startsWith(`${add(today, 5)}|`), [await text(page, '[data-due-menu] summary'), nodeRow(T.id)]);
check('подпись для чтения с экрана обновлена', (await page.locator('[data-due-menu] summary').getAttribute('aria-label')) === `Срок: ${human(add(today, 5))}. Изменить`);
await page.click('[data-due-menu] summary');
await page.fill('[data-due-menu] input[name="due_on"]', add(today, -1));
await page.click('[data-due-menu] [type="submit"]');
await until(async () => (await page.locator('[data-due-menu] summary').getAttribute('data-overdue')) !== null);
check('прошедший срок: значок пилюли красный', (await page.locator('[data-due-menu] summary').getAttribute('data-overdue')) !== null
  && (await page.evaluate(() => getComputedStyle(document.querySelector('[data-due-menu] summary .icon')).color === getComputedStyle(document.documentElement).getPropertyValue('--urgent').trim().replace(/^#(..)(..)(..)$/, (_, r, g, b) => `rgb(${parseInt(r, 16)}, ${parseInt(g, 16)}, ${parseInt(b, 16)})`))));
await page.click('[data-due-menu] summary');
await page.fill('[data-due-menu] input[name="due_on"]', today);
await page.click('[data-due-menu] [type="submit"]');
await until(async () => (await text(page, '[data-due-menu] summary')) === 'Срок: сегодня');
check('срок на сегодня подписан словом «сегодня»', (await text(page, '[data-due-menu] summary')) === 'Срок: сегодня');
await page.click('[data-due-menu] summary');
await page.click('[data-due-clear]');
await until(async () => (await text(page, '[data-due-menu] summary')) === 'Срок');
check('«Убрать срок» очищает срок', (await text(page, '[data-due-menu] summary')) === 'Срок' && nodeRow(T.id).startsWith('|'), nodeRow(T.id));

await page.click('[data-estimate-menu] summary');
check('в меню оценки шесть быстрых значений, «Другая…» и «Без оценки»', (await page.locator('[data-estimate-menu] .menu__item').allInnerTexts()).map((x) => x.trim()).join('|') === '15 минут|30 минут|1 час|2 часа|4 часа|День (8 часов)|Другая…|Без оценки');
await page.click('[data-set-estimate="120"]');
await until(async () => (await text(page, '[data-estimate-menu] summary')) === 'Оценка: 2 ч');
check('оценка 2 часа: пилюля, отметка в меню, база', (await text(page, '[data-estimate-menu] summary')) === 'Оценка: 2 ч' && (await page.locator('[data-set-estimate="120"]').getAttribute('aria-current')) !== null && (await page.locator('[data-estimate-menu] [aria-current]').count()) === 1 && nodeRow(T.id).split('|')[1] === '120', nodeRow(T.id));
check('в строке появилось «распределено 0 ч из 2 ч»', (await text(page, '[data-cal-sum]')) === 'распределено 0 ч из 2 ч', await text(page, '[data-cal-sum]'));
await page.click('[data-estimate-menu] summary');
await page.click('[data-estimate-own]');
await page.waitForSelector('dialog[open]');
check('«Другая…» открывает окно с нынешней оценкой в часах', (await page.inputValue('dialog[open] input')) === '2');
await page.fill('dialog[open] input', 'много');
await page.click('dialog[open] [type="submit"]');
await until(async () => /Оценка: число часов/.test(await lastToast(page)));
check('не число: сообщение об ошибке, оценка прежняя', /Оценка: число часов/.test(await lastToast(page)) && nodeRow(T.id).split('|')[1] === '120');
await page.click('[data-estimate-menu] summary');
await page.click('[data-estimate-own]');
await page.fill('dialog[open] input', '4,5');
await page.click('dialog[open] [type="submit"]');
await until(async () => (await text(page, '[data-estimate-menu] summary')) === 'Оценка: 4 ч 30 мин');
check('«4,5» часа сохраняются как 4 ч 30 мин', (await text(page, '[data-estimate-menu] summary')) === 'Оценка: 4 ч 30 мин' && nodeRow(T.id).split('|')[1] === '270', nodeRow(T.id));

// ---------------------------------------------------------------------------------------------------------------------
console.log('\nЗадача: «Запланировать» и окно «Когда»');
await page.click('[data-cal-add]');
await page.waitForSelector('dialog[open]');
const dlg = 'dialog[open]';
check('окно «Когда»: заголовок, название задачи, поля «День», «По какой день», «Время начала», «Длительность», «Повтор»', (await text(page, `${dlg} .dialog__title`)) === 'Когда' && (await text(page, `${dlg} .dialog__text`)) === T.title
  && (await page.locator(`${dlg} .field__label:visible`).allInnerTexts()).join('|') === 'День|По какой день|Время начала|Длительность|Повтор');
check('день — сегодня, времени нет, длительность — остаток оценки', (await page.inputValue(`${dlg} [name="day"]`)) === today && (await page.inputValue(`${dlg} [name="start"]`)) === '' && (await page.inputValue(`${dlg} [name="duration"]`)) === '270');
check('остаток не из списка подписан как остаток оценки', /4 ч 30 мин — остаток оценки/.test(await page.locator(`${dlg} [name="duration"] option:checked`).innerText()));
check('у нового блока кнопки: «Отменить» и «Запланировать», «Убрать из календаря» нет', (await page.locator(`${dlg} .dialog__foot .btn`).allInnerTexts()).map((x) => x.trim()).join('|') === 'Отменить|Запланировать');
await page.fill(`${dlg} [name="day"]`, '');
await page.click(`${dlg} [type="submit"]`);
check('без дня: сообщение в окне, блок не создан', (await text(page, `${dlg} .form-msg`)) === 'Выбери день.' && blocks(T.id) === 'NULL', blocks(T.id));
await page.fill(`${dlg} [name="day"]`, add(today, 1));
await page.fill(`${dlg} [name="start"]`, '10:00');
await page.selectOption(`${dlg} [name="duration"]`, '120');
await page.click(`${dlg} [type="submit"]`);
await page.waitForSelector('[data-cal-block]');
check('блок создан: в базе день, время и длительность', blocks(T.id) === `${add(today, 1)}/600/120`, blocks(T.id));
check('окно закрылось, в строке блок «завтра, 10:00 · 2 ч»', (await page.locator('dialog[open]').count()) === 0 && (await text(page, '[data-cal-block]')) === 'завтра, 10:00 · 2 ч', await text(page, '[data-cal-block]'));
check('«распределено 2 ч из 4 ч 30 мин»', (await text(page, '[data-cal-sum]')) === 'распределено 2 ч из 4 ч 30 мин', await text(page, '[data-cal-sum]'));
check('сообщение «Запланировано: …»', /^Запланировано: завтра, 10:00 · 2 ч\.$/.test(await lastToast(page)), await lastToast(page));
await page.screenshot({ path: `${SHOTS}/9.2-task.png` });

await page.click('[data-cal-add]');
await page.waitForSelector(dlg);
check('у второго блока длительность по умолчанию — новый остаток (2 ч 30 мин)', (await page.inputValue(`${dlg} [name="duration"]`)) === '150');
await page.selectOption(`${dlg} [name="duration"]`, '');
await page.fill(`${dlg} [name="day"]`, add(today, 3));
await page.click(`${dlg} [type="submit"]`);
await until(async () => (await page.locator('[data-cal-block]').count()) === 2);
check('блок только с датой: без времени и длительности', blocks(T.id) === `${add(today, 1)}/600/120;${add(today, 3)}/-/-` && (await page.locator('[data-cal-block]').nth(1).innerText()) === human(add(today, 3)), blocks(T.id));

await page.locator('[data-cal-block]').first().click();
await page.waitForSelector(dlg);
check('правка: поля заполнены значениями блока, кнопки «Убрать из календаря», «Отменить», «Сохранить»', (await page.inputValue(`${dlg} [name="day"]`)) === add(today, 1) && (await page.inputValue(`${dlg} [name="start"]`)) === '10:00' && (await page.inputValue(`${dlg} [name="duration"]`)) === '120'
  && (await page.locator(`${dlg} .dialog__foot .btn`).allInnerTexts()).map((x) => x.trim()).join('|') === 'Убрать из календаря|Отменить|Сохранить');
await page.screenshot({ path: `${SHOTS}/9.2-when.png` });
await page.keyboard.press('Escape');
check('Escape закрывает окно без изменений', (await page.locator('dialog[open]').count()) === 0 && blocks(T.id).startsWith(`${add(today, 1)}/600/120`));
await page.locator('[data-cal-block]').first().click();
await page.fill(`${dlg} [name="day"]`, add(today, 2));
await page.fill(`${dlg} [name="start"]`, '');
await page.selectOption(`${dlg} [name="duration"]`, '60');
await page.click(`${dlg} [type="submit"]`);
await until(async () => (await page.locator('[data-cal-block]').first().innerText()) === `${human(add(today, 2))} · 1 ч`);
check('правка сохранена: новая дата, времени нет, 1 час; счётчик переносов вырос', blocks(T.id).startsWith(`${add(today, 2)}/-/60`) && sql(`select max(moved) from wp_office_blocks where node_id = ${T.id}`) === '1', blocks(T.id));
check('строка и «распределено» обновились без перезагрузки', (await page.locator('[data-cal-block]').first().innerText()) === `${human(add(today, 2))} · 1 ч` && (await text(page, '[data-cal-sum]')) === 'распределено 1 ч из 4 ч 30 мин');

// Сервер отказал: задача ушла в архив в другой вкладке.
const A = await node(dir.id, `Уйдёт в архив ${uw}`);
const page2 = await ctx.newPage();
watch(page2);
await open(page2, `/task/${A.id}/`);
await s.api(`/nodes/${A.id}/archive`, { method: 'POST' });
await page2.click('[data-cal-add]');
await page2.click(`${dlg} [type="submit"]`);
await until(async () => (await page2.locator(`${dlg} .form-msg`).isVisible()));
check('отказ сервера показан в окне, окно остаётся открытым, кнопка снова доступна', /архив/i.test(await text(page2, `${dlg} .form-msg`)) && (await page2.locator(`${dlg} [type="submit"]`).isEnabled()), await text(page2, `${dlg} .form-msg`));
await page2.close();

await page.locator('[data-cal-block]').nth(1).click();
await page.click(`${dlg} .dialog__aside`);
await until(async () => (await page.locator('[data-cal-block]').count()) === 1);
check('«Убрать из календаря» удаляет блок', blocks(T.id) === `${add(today, 2)}/-/60` && /Убрано из календаря/.test(await lastToast(page)), blocks(T.id));

// Прошедший блок, сделанный блок, серия повтора и многодневный блок приходят с сервера.
const userId = sql(`select user_id from wp_office_blocks where node_id = ${T.id} limit 1`);
sql(`insert into wp_office_blocks (user_id, node_id, day, position, created_at, updated_at) values (${userId}, ${T.id}, '${add(today, -2)}', 1, now(), now())`);
sql(`insert into wp_office_blocks (user_id, node_id, day, duration_min, is_done, position, created_at, updated_at) values (${userId}, ${T.id}, '${add(today, -3)}', 30, 1, 1, now(), now())`);
await s.api('/blocks', { method: 'POST', body: { node_id: T.id, day: add(today, 4), repeat_kind: 'daily', start_min: 480 } });
await s.api('/blocks', { method: 'POST', body: { node_id: T.id, day: add(today, 6), day_end: add(today, 8) } });
await open(page, `/task/${T.id}/`);
const lineText = await text(page, '[data-cal-line]');
check('прошедший блок без отметки подписан «не сделано» и открывается', /не сделано/.test(await page.locator('[data-cal-block]').first().innerText()), await page.locator('[data-cal-block]').allInnerTexts());
check('сделанный блок в списке не стоит, а считается: «сделано блоков: 1»', /сделано блоков: 1/.test(lineText) && (await page.locator('[data-cal-block]').count()) === 4, lineText);
check('повтор и многодневный блок стоят в строке кнопками (их правка — browser-9.2.1)', (await page.locator('[data-cal-block]').count()) === 4 && lineText.includes(`с ${human(add(today, 4))}, каждый день, 08:00`) && lineText.includes(`${human(add(today, 6))} – ${human(add(today, 8))}`), lineText);
check('«распределено» считает все блоки: 1 ч 30 мин', (await text(page, '[data-cal-sum]')) === 'распределено 1 ч 30 мин из 4 ч 30 мин', await text(page, '[data-cal-sum]'));
check('шапка не прыгает: строка занимает место до скрипта', (await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('[data-cal-line]')).minHeight))) >= 32);

// Клавиатура: пилюля и окно доступны без мыши.
await page.focus('[data-cal-add]');
await page.keyboard.press('Enter');
await page.waitForSelector(dlg);
check('окно открывается с клавиатуры, фокус в поле «День»', (await page.evaluate(() => document.activeElement?.getAttribute('name'))) === 'day');
await page.keyboard.press('Escape');

// ---------------------------------------------------------------------------------------------------------------------
console.log('\nТелефон');
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
const mob = await phone.newPage();
watch(mob);
await login(mob, 'admin', 'admin-pass-1');
await open(mob, `/task/${T.id}/`);
check('строка «В календаре» и блоки видны на телефоне', (await mob.locator('[data-cal-line]').isVisible()) && (await mob.locator('[data-cal-block]').first().isVisible()));
check('страница не шире экрана', (await mob.evaluate(() => document.documentElement.scrollWidth)) <= 390, await mob.evaluate(() => document.documentElement.scrollWidth));
await mob.click('[data-cal-add]');
await mob.waitForSelector(dlg);
const box = await mob.locator(dlg).boundingBox();
check('окно «Когда» помещается в экран', box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 844, box);
await mob.screenshot({ path: `${SHOTS}/9.2-when-phone.png` });
await mob.keyboard.press('Escape');
await mob.click('[data-due-menu] summary');
const pop = await mob.locator('[data-due-menu] .menu__list').boundingBox();
check('форма срока помещается в экран', pop.x >= 0 && pop.x + pop.width <= 390, pop);
await phone.close();

// ---------------------------------------------------------------------------------------------------------------------
console.log('\nПроект: срок, категория, «не показывать в календаре»');
const cats = (await s.api('/categories')).data;
await open(page, `/project/${P.id}/`);
const menu = '.page-head__actions details.menu:last-child';
await page.click(`${menu} summary`);
check('в меню проекта три новых пункта с нынешними значениями', (await text(page, '[data-project-due]')).replace(/\s+/g, ' ') === 'Срок проекта… не задан' && (await text(page, '[data-project-category]')).replace(/\s+/g, ' ') === `Категория… ${cats[0].name}` && (await text(page, '[data-project-calendar]')).trim() === 'Не показывать в календаре', [await text(page, '[data-project-due]'), await text(page, '[data-project-category]')]);
const row = await page.locator('[data-project-calendar]').boundingBox();
check('длинный пункт стоит в одну строку', row.height <= 40, row);
await page.screenshot({ path: `${SHOTS}/9.2-project-menu.png` });
await page.click('[data-project-due]');
await page.waitForSelector(dlg);
check('окно «Срок проекта»: кнопки «Отменить» и «Сохранить»', (await text(page, `${dlg} .dialog__title`)) === 'Срок проекта' && (await page.locator(`${dlg} .dialog__foot .btn`).allInnerTexts()).map((x) => x.trim()).join('|') === 'Отменить|Сохранить');
await page.click(`${dlg} [type="submit"]`);
check('пустая дата: сообщение в окне', (await text(page, `${dlg} .form-msg`)) === 'Выбери дату.');
await page.fill(`${dlg} [name="due_on"]`, add(today, 20));
await page.click(`${dlg} [type="submit"]`);
await until(async () => (await page.locator('dialog[open]').count()) === 0);
check('срок проекта сохранён', nodeRow(P.id).startsWith(`${add(today, 20)}|`), nodeRow(P.id));
await page.click(`${menu} summary`);
check('в меню подпись срока обновилась', (await text(page, '[data-project-due-label]')) === human(add(today, 20)), await text(page, '[data-project-due-label]'));
await page.click('[data-project-due]');
check('у окна с заданным сроком есть «Убрать срок»', (await text(page, `${dlg} .dialog__aside`)).trim() === 'Убрать срок' && (await page.inputValue(`${dlg} [name="due_on"]`)) === add(today, 20));
await page.click(`${dlg} .dialog__aside`);
await until(async () => (await page.locator('dialog[open]').count()) === 0);
check('«Убрать срок» очищает срок проекта', nodeRow(P.id).startsWith('|'), nodeRow(P.id));

await page.click(`${menu} summary`);
await page.click('[data-project-category]');
await page.waitForSelector(dlg);
check('окно «Категория проекта»: все категории и «Без категории», отмечена нынешняя', (await page.locator(`${dlg} .dest__item`).allInnerTexts()).map((x) => x.trim()).join('|') === [...cats.map((c) => c.name), 'Без категории'].join('|') && (await page.inputValue(`${dlg} input:checked`)) === String(cats[0].id));
await page.screenshot({ path: `${SHOTS}/9.2-category.png` });
await page.check(`${dlg} input[value="${cats[1].id}"]`);
await page.click(`${dlg} [type="submit"]`);
await until(async () => (await page.locator('dialog[open]').count()) === 0);
check('категория проекта сменилась', nodeRow(P.id).split('|')[2] === String(cats[1].id) && new RegExp(cats[1].name).test(await lastToast(page)), nodeRow(P.id));
await page.click(`${menu} summary`);
check('в меню подпись категории обновилась', (await text(page, '[data-project-category-label]')) === cats[1].name);
await page.click('[data-project-category]');
await page.check(`${dlg} input[value="0"]`);
await page.click(`${dlg} [type="submit"]`);
await until(async () => (await page.locator('dialog[open]').count()) === 0);
check('«Без категории» снимает категорию', nodeRow(P.id).split('|')[2] === '', nodeRow(P.id));

await page.click(`${menu} summary`);
await page.click('[data-project-calendar]');
await until(async () => nodeRow(P.id).endsWith('|1'));
await page.click(`${menu} summary`);
check('«Не показывать в календаре»: признак сохранён, пункт стал «Показывать в календаре»', nodeRow(P.id).endsWith('|1') && (await text(page, '[data-project-calendar]')).trim() === 'Показывать в календаре', nodeRow(P.id));
await page.click('[data-project-calendar]');
await until(async () => nodeRow(P.id).endsWith('|0'));
check('обратно: проект снова предлагается в календаре', nodeRow(P.id).endsWith('|0'));
for (const [name, path] of [['канбане', 'board/'], ['информации', 'wall/']]) {
  await open(page, `/project/${P.id}/${path}`);
  await page.click(`${menu} summary`);
  await page.click('[data-project-category]');
  await page.waitForSelector(dlg);
  await page.check(`${dlg} input[value="${cats[0].id}"]`);
  await page.click(`${dlg} [type="submit"]`);
  await until(async () => (await page.locator('dialog[open]').count()) === 0);
  check(`на ${name} пункты меню работают так же`, nodeRow(P.id).split('|')[2] === String(cats[0].id), nodeRow(P.id));
  await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { category_id: null } });
}
await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { category_id: cats[0].id } });

// ---------------------------------------------------------------------------------------------------------------------
console.log('\nНастройки: календарь');
await open(page, '/settings/');
const form = '[data-calendar-form]';
const limits = () => page.locator(`${form} .week-fields input`).evaluateAll((list) => list.map((i) => i.value).join());
check('блок «Календарь» стоит после «Тегов карточек»', (await page.locator('.group > .block__head .section-title').allInnerTexts()).map((x) => x.replace(/\s*\d+$/, '').trim()).join('|').includes('Теги карточек|Календарь|Категории|Клиенты'), await page.locator('.group > .block__head .section-title').allInnerTexts());
check('лимиты по умолчанию 6 часов в будни и 0 в выходные, резерв 0', (await limits()) === '6,6,6,6,6,0,0' && (await page.inputValue(`${form} [name="reserve"]`)) === '0', await limits());
await page.fill(`${form} [name="limit_4"]`, '4.5');
await page.fill(`${form} [name="limit_5"]`, '2');
await page.fill(`${form} [name="reserve"]`, '1');
await page.click(`${form} [type="submit"]`);
await until(async () => /Сохранено/.test(await lastToast(page)));
let saved = (await s.api('/settings')).data.calendar;
check('лимиты и резерв сохранены в минутах', saved.limits_min.join() === '360,360,360,360,270,120,0' && saved.reserve_min === 60, saved);
await open(page, '/settings/');
check('после перезагрузки в форме те же часы', (await limits()) === '6,6,6,6,4.5,2,0' && (await page.inputValue(`${form} [name="reserve"]`)) === '1', await limits());
await page.fill(`${form} [name="reserve"]`, '3');
await page.click(`${form} [type="submit"]`);
check('резерв больше лимита рабочего дня: сообщение в форме, на сервер не ушло', (await text(page, `${form} [data-form-msg]`)) === 'Резерв не может быть больше лимита рабочего дня.' && (await s.api('/settings')).data.calendar.reserve_min === 60);
await page.fill(`${form} [name="reserve"]`, '1');
await page.fill(`${form} [name="limit_0"]`, '25');
await page.click(`${form} [type="submit"]`);
check('лимит больше суток: сообщение в форме', (await text(page, `${form} [data-form-msg]`)) === 'Лимит дня: число часов от 0 до 24.');
await page.fill(`${form} [name="limit_0"]`, '');
await page.click(`${form} [type="submit"]`);
check('пустой лимит: сообщение в форме', (await text(page, `${form} [data-form-msg]`)) === 'Лимит дня: число часов от 0 до 24.' && (await s.api('/settings')).data.calendar.limits_min[0] === 360);
await page.screenshot({ path: `${SHOTS}/9.2-settings.png`, fullPage: true });
await s.api('/settings', { method: 'PATCH', body: { calendar: { limits_min: [360, 360, 360, 360, 360, 0, 0], reserve_min: 0 } } });

console.log('\nНастройки: категории');
await open(page, '/settings/');
const catNames = () => page.locator('[data-categories] [data-category-name]').evaluateAll((list) => list.map((i) => i.value));
const before = await catNames();
check('список категорий со счётчиком и занятостью', before.join('|') === cats.map((c) => c.name).join('|') && (await text(page, '[data-categories-count]')) === String(cats.length) && /проект/.test(await page.locator('[data-categories] li').first().locator('[data-category-count]').innerText()), before);
await page.fill('[data-category-add] input', `Новая ${uw}`);
await page.press('[data-category-add] input', 'Enter');
await until(async () => (await catNames()).length === before.length + 1);
check('новая категория встала в конец, счётчик вырос, «не используется»', (await catNames()).at(-1) === `Новая ${uw}` && (await text(page, '[data-categories-count]')) === String(before.length + 1) && (await page.locator('[data-categories] li').last().locator('[data-category-count]').innerText()) === 'не используется');
const last = page.locator('[data-categories] li').last().locator('[data-category-name]');
await last.fill(`Другое имя ${uw}`);
await last.press('Enter');
await until(async () => /переименована/.test(await lastToast(page)));
let serverCats = (await s.api('/categories')).data;
check('переименование по Enter', serverCats.at(-1).name === `Другое имя ${uw}` && /Категория переименована/.test(await lastToast(page)), serverCats.at(-1));
await last.fill(before[0]);
await last.press('Enter');
await until(async () => /уже есть/.test(await lastToast(page)));
check('занятое название: отказ, в поле прежнее имя', (await last.inputValue()) === `Другое имя ${uw}` && /уже есть/.test(await lastToast(page)));
await last.focus();
await page.keyboard.press('Alt+ArrowUp');
await until(async () => (await s.api('/categories')).data.at(-2).name === `Другое имя ${uw}`);
check('Alt + ↑ переставляет категорию и сохраняет порядок', (await s.api('/categories')).data.at(-2).name === `Другое имя ${uw}` && (await catNames()).at(-2) === `Другое имя ${uw}`);
const mine = page.locator('[data-categories] li', { has: page.locator(`[data-category-name][data-saved="Другое имя ${uw}"]`) });
await mine.hover();
await mine.locator('[data-category-delete]').click();
await until(async () => (await catNames()).length === before.length);
check('свободная категория удаляется сразу', (await page.locator('dialog[open]').count()) === 0 && !(await s.api('/categories')).data.some((c) => c.name === `Другое имя ${uw}`) && /Категория удалена/.test(await lastToast(page)));
const used = (await s.api('/categories', { method: 'POST', body: { name: `Занятая ${uw}` } })).data;
await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { category_id: used.id } });
await open(page, '/settings/');
const busy = page.locator(`[data-categories] li[data-id="${used.id}"]`);
check('занятая категория: «1 проект»', (await busy.locator('[data-category-count]').innerText()) === '1 проект');
await busy.hover();
await busy.locator('[data-category-delete]').click();
await page.waitForSelector(dlg);
check('удаление занятой категории спрашивает подтверждение с числом проектов', /Удалить категорию «Занятая/.test(await text(page, `${dlg} .dialog__title`)) && /1 проект/.test(await text(page, `${dlg} .dialog__text`)), await text(page, `${dlg} .dialog__text`));
await page.click(`${dlg} .btn--ghost`);
check('«Отменить»: категория на месте', (await s.api('/categories')).data.some((c) => c.id === used.id) && (await busy.count()) === 1);
await busy.locator('[data-category-delete]').click();
await page.click(`${dlg} .btn--danger`);
await until(async () => (await busy.count()) === 0);
check('после подтверждения категория удалена, проект остался без категории', !(await s.api('/categories')).data.some((c) => c.id === used.id) && nodeRow(P.id).split('|')[2] === '', nodeRow(P.id));
await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { category_id: cats[0].id } });

console.log('\nНастройки: группы проектов после общей правки списка');
const groupNames = () => page.locator('[data-groups] [data-group-name]').evaluateAll((list) => list.map((i) => i.value));
const g0 = await groupNames();
await page.fill('[data-group-add] input', `Группа ${uw}`);
await page.press('[data-group-add] input', 'Enter');
await until(async () => (await groupNames()).length === g0.length + 1);
check('новая группа добавляется', (await groupNames()).at(-1) === `Группа ${uw}` && (await text(page, '[data-groups-count]')) === String(g0.length + 1) && (await page.locator('[data-groups] li').last().locator('[data-group-count]').innerText()) === 'нет проектов');
const gl = page.locator('[data-groups] li').last();
await gl.locator('[data-group-name]').fill(`Группа два ${uw}`);
await gl.locator('[data-group-name]').press('Enter');
await until(async () => /Группа переименована/.test(await lastToast(page)));
check('группа переименовывается', (await s.api('/groups')).data.at(-1).name === `Группа два ${uw}`);
await gl.locator('[data-group-name]').focus();
await page.keyboard.press('Alt+ArrowUp');
await until(async () => (await s.api('/groups')).data.at(-2).name === `Группа два ${uw}`);
check('Alt + ↑ переставляет группу', (await s.api('/groups')).data.at(-2).name === `Группа два ${uw}`);
const gm = page.locator('[data-groups] li', { has: page.locator(`[data-group-name][data-saved="Группа два ${uw}"]`) });
await gm.hover();
await gm.locator('[data-group-delete]').click();
await until(async () => (await groupNames()).length === g0.length);
check('пустая группа удаляется, группа с проектами — нет (кнопка выключена)', !(await s.api('/groups')).data.some((g) => g.name === `Группа два ${uw}`) && (await page.locator('[data-groups] li').first().locator('[data-group-delete]').isDisabled()));

// ---------------------------------------------------------------------------------------------------------------------
console.log('\nКлиент');
const cl = `q${stamp.slice(-8)}`;
const pw = `Pw-${stamp}-ok`;
await s.api('/clients', { method: 'POST', body: { login: cl, email: `${cl}@example.com`, name: 'Клиент календаря', password: pw, projects: [P.id] } });
await s.api(`/nodes/${T.id}`, { method: 'PATCH', body: { due_on: add(today, 5) } });
const cctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const cp = await cctx.newPage();
watch(cp);
await login(cp, cl, pw);
await open(cp, `/task/${T.id}/`);
const html = await cp.content();
check('клиент видит задачу', html.includes(T.title));
check('у клиента нет пилюль срока и оценки, строки «В календаре» и данных блоков', !/data-due-menu|data-estimate-menu|data-cal-line|data-plan|В календаре|Запланировать/.test(html));
await open(cp, `/project/${P.id}/`);
check('в проекте клиента нет пунктов срока, категории и календаря', !/data-project-due|data-project-category|data-project-calendar/.test(await cp.content()));
await cctx.close();

check('ошибок в консоли нет', errors.length === 0, errors);
await browser.close();
summary();
