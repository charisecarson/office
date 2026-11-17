// Сценарий в headless Chrome: шаг 9.2.1. Окно «Когда» целиком: «по какой день», повтор шести видов, «повторять до», отказы;
// правка и удаление повтора с вопросом «Только этот день» или «Вся серия»; серия и многодневный блок в строке «В календаре» —
// кнопки; срок задачи в строке дерева проекта. Нужен клиент mariadb на порту 3307.
// Запуск: node tools/stand/browser-9.2.1.mjs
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
const P = (await s.api('/projects', { method: 'POST', body: { title: `Повторы ${uw}`, group_id: G } })).data;
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const node = async (parent_id, title, fields = null) => {
  const n = (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
  if (fields) await s.api(`/nodes/${n.id}`, { method: 'PATCH', body: fields });
  return n;
};
const today = (await s.api('/calendar?from=2027-01-01&to=2027-01-01')).data.today;
const add = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const human = (date) => `${Number(date.slice(8))} ${MONTHS[Number(date.slice(5, 7)) - 1]}${date.slice(0, 4) === today.slice(0, 4) ? '' : ` ${date.slice(0, 4)}`}`;
const weekday = (date) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

const T = await node(dir.id, `Задача ${uw}`, { estimate_min: 240 });
const COLS = "day, ifnull(day_end, '-'), ifnull(start_min, '-'), ifnull(duration_min, '-'), ifnull(repeat_kind, '-'), ifnull(repeat_n, '-'), ifnull(repeat_days, '-'), ifnull(repeat_until, '-')";
const blocks = (id = T.id) => sql(`select group_concat(concat_ws('/', ${COLS}) order by id separator ';') from wp_office_blocks where node_id = ${id}`);
const block = (id) => sql(`select concat_ws('/', ${COLS}) from wp_office_blocks where id = ${id}`);
const marks = (id) => sql(`select ifnull(group_concat(concat(day, ':', state) order by day separator ';'), '') from wp_office_block_marks where block_id = ${id}`);
const lastId = () => Number(sql(`select max(id) from wp_office_blocks where node_id = ${T.id}`));
const wipe = () => sql(`delete m from wp_office_block_marks m join wp_office_blocks b on b.id = m.block_id where b.node_id = ${T.id}; delete from wp_office_blocks where node_id = ${T.id}`);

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

// Окно «Когда» — нижнее из открытых; вопрос «Только этот день / Вся серия» — окно поверх него.
const dlg = 'dialog[open][aria-label="Когда"]';
const ask = 'dialog[open]:not([aria-label="Когда"])';
const closed = () => until(async () => (await page.locator('dialog[open]').count()) === 0);
const labels = async () => (await page.locator(`${dlg} .field__label:visible`).allInnerTexts()).join('|');
const submit = () => page.click(`${dlg} [type="submit"]`);
const msg = () => text(page, `${dlg} .form-msg`);
const openNew = async () => {
  await page.click('[data-cal-add]');
  await page.waitForSelector(dlg);
};
const openBlock = async (id) => {
  await page.click(`[data-cal-block="${id}"]`);
  await page.waitForSelector(dlg);
};
const lineButtons = () => page.locator('[data-cal-block]').allInnerTexts();

// ---------------------------------------------------------------------------------------------------------------------
console.log('Окно «Когда»: «по какой день»');
await open(page, `/task/${T.id}/`);
await openNew();
check('поля нового блока: день, по какой день, время начала, длительность, повтор', (await labels()) === 'День|По какой день|Время начала|Длительность|Повтор', await labels());
check('виды повтора по порядку', (await page.locator(`${dlg} [name="repeat_kind"] option`).allInnerTexts()).join('|') === 'Не повторять|Каждый день|По дням недели|Раз в N дней|Раз в N недель|Каждый месяц|Каждый год');
check('подсказки под полями нет, пока она не нужна', !(await page.locator(`${dlg} .field__hint`).isVisible()));
await page.fill(`${dlg} [name="day"]`, add(today, 2));
await page.fill(`${dlg} [name="day_end"]`, add(today, 2));
await page.locator(`${dlg} [name="day_end"]`).dispatchEvent('change');
check('с «по какой день» длительность и повтор выключены, подсказка говорит почему', (await page.locator(`${dlg} [name="duration"]`).isDisabled()) && (await page.locator(`${dlg} [name="repeat_kind"]`).isDisabled())
  && /на несколько дней идёт без длительности и без повтора/.test(await text(page, `${dlg} .field__hint`)));
await submit();
check('«по какой день» не позже дня: отказ в окне, блока нет', (await msg()) === '«По какой день»: дата позже дня начала.' && blocks() === 'NULL', await msg());
await page.fill(`${dlg} [name="day_end"]`, add(today, 4));
await page.fill(`${dlg} [name="start"]`, '09:00');
await page.waitForTimeout(400);
await page.screenshot({ path: `${SHOTS}/9.2.1-when-span.png` });
await submit();
await closed();
const span = lastId();
check('блок на несколько дней создан без длительности, остаток оценки в него не попал', block(span) === `${add(today, 2)}/${add(today, 4)}/540/-/-/-/-/-`, block(span));
check('в строке он кнопка «с – по, время»', (await lineButtons()).join('|') === `${human(add(today, 2))} – ${human(add(today, 4))}, 09:00`, await lineButtons());
check('сообщение о постановке', /^Запланировано: /.test(await lastToast(page)), await lastToast(page));
await openBlock(span);
check('многодневный блок открывается из строки: оба дня на месте, есть «Убрать из календаря»', (await page.inputValue(`${dlg} [name="day"]`)) === add(today, 2) && (await page.inputValue(`${dlg} [name="day_end"]`)) === add(today, 4)
  && (await page.locator(`${dlg} .dialog__aside`).innerText()).trim() === 'Убрать из календаря');
await page.fill(`${dlg} [name="day_end"]`, add(today, 6));
await submit();
await closed();
check('«по какой день» меняется', block(span) === `${add(today, 2)}/${add(today, 6)}/540/-/-/-/-/-`, block(span));
await openBlock(span);
await page.fill(`${dlg} [name="day_end"]`, '');
await page.locator(`${dlg} [name="day_end"]`).dispatchEvent('change');
check('без «по какой день» длительность и повтор снова доступны', !(await page.locator(`${dlg} [name="duration"]`).isDisabled()) && !(await page.locator(`${dlg} [name="repeat_kind"]`).isDisabled()));
await page.selectOption(`${dlg} [name="duration"]`, '60');
await submit();
await closed();
check('многодневный блок становится обычным с длительностью', block(span) === `${add(today, 2)}/-/540/60/-/-/-/-`, block(span));
await openBlock(span);
await page.click(`${dlg} .dialog__aside`);
await closed();
check('блок без повтора убирается без вопроса', blocks() === 'NULL' && (await lastToast(page)) === 'Убрано из календаря.', blocks());

// ---------------------------------------------------------------------------------------------------------------------
console.log('\nОкно «Когда»: повтор');
await openNew();
await page.selectOption(`${dlg} [name="repeat_kind"]`, 'daily');
check('у повтора появляется «Повторять до», «по какой день» выключено с подсказкой', (await labels()) === 'День|По какой день|Время начала|Длительность|Повтор|Повторять до'
  && (await page.locator(`${dlg} [name="day_end"]`).isDisabled()) && /У повтора «по какой день» не ставится/.test(await text(page, `${dlg} .field__hint`)), await labels());
await page.fill(`${dlg} [name="repeat_until"]`, add(today, -1));
await submit();
check('«повторять до» раньше дня: отказ', (await msg()) === '«Повторять до»: дата не раньше дня начала.' && blocks() === 'NULL', await msg());
await page.fill(`${dlg} [name="repeat_until"]`, add(today, 10));
await page.selectOption(`${dlg} [name="duration"]`, '30');
await submit();
await closed();
check('каждый день до даты', blocks() === `${today}/-/-/30/daily/-/-/${add(today, 10)}`, blocks());
check('серия в строке — кнопка «с …, каждый день до …»', (await lineButtons()).join('|') === `с ${human(today)}, каждый день до ${human(add(today, 10))} · 30 мин`, await lineButtons());
wipe();

await open(page, `/task/${T.id}/`);
await openNew();
await page.selectOption(`${dlg} [name="repeat_kind"]`, 'weekdays');
const boxes = page.locator(`${dlg} [name="repeat_days"]`);
check('по дням недели: семь дней, отмечен день недели блока', (await labels()).includes('Дни недели') && (await boxes.count()) === 7
  && (await boxes.evaluateAll((list) => list.map((b) => (b.checked ? 1 : 0)).join(''))) === [...'0000000'].map((c, i) => (i === weekday(today) ? '1' : c)).join(''));
check('дни подписаны для чтения с экрана', (await boxes.first().getAttribute('aria-label')) === 'Понедельник' && (await page.locator(`${dlg} .picks .chip`).allInnerTexts()).join(' ') === 'пн вт ср чт пт сб вс');
await page.locator(`${dlg} .picks .chip`).nth(weekday(today)).click();
await submit();
check('ни одного дня недели: отказ', (await msg()) === 'Отметь хотя бы один день недели.' && blocks() === 'NULL', await msg());
await page.locator(`${dlg} .picks .chip`).nth(0).click();
check('правка поля убирает сообщение об отказе', !(await page.locator(`${dlg} .form-msg`).isVisible()));
await boxes.nth(2).focus();
await page.keyboard.press('Space');
await page.waitForTimeout(400);
await page.screenshot({ path: `${SHOTS}/9.2.1-when-weekdays.png` });
await submit();
await closed();
check('по дням недели: понедельник и среда (с клавиатуры) — маска 5', blocks() === `${today}/-/-/240/weekdays/-/5/-`, blocks());
check('подпись серии «по пн, ср»', /по пн, ср/.test((await lineButtons()).join('|')), await lineButtons());
wipe();

await open(page, `/task/${T.id}/`);
await openNew();
await page.selectOption(`${dlg} [name="repeat_kind"]`, 'days');
check('раз в N дней: поле «Число дней», по умолчанию 2', (await labels()).includes('|Число дней|') && (await page.inputValue(`${dlg} [name="repeat_n"]`)) === '2', await labels());
await page.fill(`${dlg} [name="repeat_n"]`, '0');
await submit();
check('число дней 0: отказ', (await msg()) === 'Число дней: целое от 1 до 365.' && blocks() === 'NULL', await msg());
await page.fill(`${dlg} [name="repeat_n"]`, '3');
await submit();
await closed();
check('раз в 3 дня', blocks() === `${today}/-/-/240/days/3/-/-`, blocks());
wipe();

await open(page, `/task/${T.id}/`);
await openNew();
await page.selectOption(`${dlg} [name="repeat_kind"]`, 'weeks');
check('раз в N недель: поле «Число недель»', (await labels()).includes('|Число недель|'), await labels());
await page.fill(`${dlg} [name="repeat_n"]`, '2');
await page.selectOption(`${dlg} [name="duration"]`, '');
await submit();
await closed();
await openNew();
await page.fill(`${dlg} [name="day"]`, `${today.slice(0, 4)}-12-31`);
await page.selectOption(`${dlg} [name="repeat_kind"]`, 'monthly');
check('каждый месяц 31-го: подсказка про короткие месяцы', /нет 31-го числа, повтор встанет на последний день/.test(await text(page, `${dlg} .field__hint`)), await text(page, `${dlg} .field__hint`));
await page.selectOption(`${dlg} [name="duration"]`, '');
await submit();
await closed();
await openNew();
await page.selectOption(`${dlg} [name="repeat_kind"]`, 'yearly');
await page.selectOption(`${dlg} [name="duration"]`, '');
await submit();
await closed();
check('раз в 2 недели, каждый месяц, каждый год', blocks() === `${today}/-/-/-/weeks/2/-/-;${today.slice(0, 4)}-12-31/-/-/-/monthly/-/-/-;${today}/-/-/-/yearly/-/-/-`, blocks());
check('в строке три кнопки серий', (await page.locator('[data-cal-block]').count()) === 3 && (await page.locator('[data-cal-block]').first().getAttribute('aria-label')).startsWith('Повтор: '), await lineButtons());
wipe();

// ---------------------------------------------------------------------------------------------------------------------
console.log('\nПравка повтора: «Только этот день» или «Вся серия»');
const S = (await s.api('/blocks', { method: 'POST', body: { node_id: T.id, day: add(today, -2), repeat_kind: 'daily', start_min: 600, duration_min: 60 } })).data.id;
await open(page, `/task/${T.id}/`);
await openBlock(S);
check('серия открыта на ближайшем повторе — сегодня; сказано, что это повтор', (await page.inputValue(`${dlg} [name="day"]`)) === today && (await text(page, `${dlg} .field__hint`)) === `Повтор: с ${human(add(today, -2))}, каждый день, 10:00 · 1 ч. В поле «День» — ближайший повтор.`, await text(page, `${dlg} .field__hint`));
const stampOf = () => sql(`select updated_at from wp_office_blocks where id = ${S}`);
const before = stampOf();
await submit();
await closed();
check('без правок окно закрывается, ничего не спрашивает и не сохраняет', blocks() === `${add(today, -2)}/-/600/60/daily/-/-/-` && stampOf() === before && marks(S) === '');
await openBlock(S);
await page.fill(`${dlg} [name="start"]`, '11:00');
await submit();
await page.waitForSelector(ask);
check('вопрос: «Отменить», «Только этот день», «Вся серия»', (await page.locator(`${ask} .dialog__foot .btn`).allInnerTexts()).map((x) => x.trim()).join('|') === 'Отменить|Только этот день|Вся серия'
  && (await text(page, `${ask} .dialog__title`)) === 'Изменить повтор' && (await text(page, `${ask} .dialog__text`)).includes(human(today)), await text(page, `${ask} .dialog__text`));
await page.waitForTimeout(400);
await page.screenshot({ path: `${SHOTS}/9.2.1-ask.png` });
await page.locator(`${ask} .btn`, { hasText: 'Отменить' }).click();
await until(async () => (await page.locator(ask).count()) === 0);
check('«Отменить» возвращает в окно «Когда», правка не потеряна, в базе ничего', (await page.locator(dlg).count()) === 1 && (await page.inputValue(`${dlg} [name="start"]`)) === '11:00' && marks(S) === '');
await submit();
await page.waitForSelector(ask);
await page.locator(`${ask} .btn`, { hasText: 'Только этот день' }).click();
await closed();
const one = lastId();
check('«Только этот день»: сегодняшний повтор пропущен, на его месте отдельный блок 11:00, серия прежняя', marks(S) === `${today}:skipped` && one !== S && block(one) === `${today}/-/660/60/-/-/-/-` && block(S) === `${add(today, -2)}/-/600/60/daily/-/-/-`, [marks(S), block(one), block(S)]);
check('в строке серия и отдельный блок', (await page.locator('[data-cal-block]').count()) === 2 && (await text(page, `[data-cal-block="${one}"]`)) === 'сегодня, 11:00 · 1 ч', await lineButtons());
await openBlock(S);
check('серия теперь открывается на следующем повторе — завтра', (await page.inputValue(`${dlg} [name="day"]`)) === add(today, 1));
await page.fill(`${dlg} [name="day"]`, add(today, 3));
await submit();
await page.waitForSelector(ask);
check('при переносе вопрос говорит, куда переедет день и откуда начнётся серия', (await text(page, `${ask} .dialog__text`)).includes(`он переедет на ${human(add(today, 3))}`) && (await text(page, `${ask} .dialog__text`)).includes(`серия начнётся с ${human(add(today, 3))}`), await text(page, `${ask} .dialog__text`));
await page.locator(`${ask} .btn`, { hasText: 'Только этот день' }).click();
await closed();
const moved = lastId();
check('перенос одного дня: завтрашний повтор пропущен, отдельный блок через три дня со счётчиком переносов 1', marks(S) === `${today}:skipped;${add(today, 1)}:skipped` && block(moved) === `${add(today, 3)}/-/600/60/-/-/-/-` && sql(`select moved from wp_office_blocks where id = ${moved}`) === '1', [marks(S), block(moved)]);
await openBlock(S);
await page.selectOption(`${dlg} [name="duration"]`, '30');
await submit();
await page.waitForSelector(ask);
await page.locator(`${ask} .btn`, { hasText: 'Вся серия' }).click();
await closed();
check('«Вся серия»: длительность у серии, начало и отметки прежние', block(S) === `${add(today, -2)}/-/600/30/daily/-/-/-` && marks(S) === `${today}:skipped;${add(today, 1)}:skipped` && /^Сохранено: /.test(await lastToast(page)), [block(S), marks(S)]);
await openBlock(S);
await page.selectOption(`${dlg} [name="repeat_kind"]`, 'days');
await page.fill(`${dlg} [name="repeat_n"]`, '2');
await submit();
await closed();
check('смена правила правит всю серию без вопроса; день в окне началом серии не становится', block(S) === `${add(today, -2)}/-/600/30/days/2/-/-`, block(S));
await openBlock(S);
const nextDay = await page.inputValue(`${dlg} [name="day"]`);
await page.fill(`${dlg} [name="day"]`, add(nextDay, 1));
await submit();
await page.waitForSelector(ask);
await page.locator(`${ask} .btn`, { hasText: 'Вся серия' }).click();
await closed();
check('«Вся серия» с новым днём: серия начинается с него', block(S) === `${add(nextDay, 1)}/-/600/30/days/2/-/-`, block(S));
await openBlock(S);
await page.selectOption(`${dlg} [name="repeat_kind"]`, '');
await submit();
await closed();
check('«Не повторять»: серия становится обычным блоком на дне из окна', block(S) === `${add(nextDay, 1)}/-/600/30/-/-/-/-` && marks(S) === '', [block(S), marks(S)]);
wipe();

// ---------------------------------------------------------------------------------------------------------------------
console.log('\nУдаление повтора');
const D = (await s.api('/blocks', { method: 'POST', body: { node_id: T.id, day: today, repeat_kind: 'weeks', repeat_n: 1 } })).data.id;
await open(page, `/task/${T.id}/`);
await openBlock(D);
await page.click(`${dlg} .dialog__aside`);
await page.waitForSelector(ask);
check('удаление спрашивает то же, с датой повтора', (await text(page, `${ask} .dialog__title`)) === 'Убрать из календаря' && (await text(page, `${ask} .dialog__text`)) === `Убрать только ${human(today)} или всю серию повтора?`
  && (await page.locator(`${ask} .dialog__foot .btn`).allInnerTexts()).map((x) => x.trim()).join('|') === 'Отменить|Только этот день|Вся серия', await text(page, `${ask} .dialog__text`));
await page.keyboard.press('Escape');
await until(async () => (await page.locator(ask).count()) === 0);
check('Escape в вопросе ничего не убирает и оставляет окно «Когда»', (await page.locator(dlg).count()) === 1 && marks(D) === '' && block(D) !== '');
await page.click(`${dlg} .dialog__aside`);
await page.waitForSelector(ask);
await page.locator(`${ask} .btn`, { hasText: 'Только этот день' }).click();
await closed();
check('«Только этот день»: повтор пропущен, серия осталась, сообщение с датой', marks(D) === `${today}:skipped` && block(D) === `${today}/-/-/-/weeks/1/-/-` && (await lastToast(page)) === `Убрано из календаря: ${human(today)}.`, [marks(D), await lastToast(page)]);
check('серия осталась в строке', (await page.locator(`[data-cal-block="${D}"]`).count()) === 1);
await openBlock(D);
check('после пропуска окно открыто на следующем повторе', (await page.inputValue(`${dlg} [name="day"]`)) === add(today, 7));
await page.click(`${dlg} .dialog__aside`);
await page.waitForSelector(ask);
await page.locator(`${ask} .btn`, { hasText: 'Вся серия' }).click();
await closed();
check('«Вся серия»: серия и её отметки удалены, строка пуста', blocks() === 'NULL' && sql(`select count(*) from wp_office_block_marks where block_id = ${D}`) === '0' && /не запланирована/.test(await text(page, '[data-cal-line]')), blocks());

// ---------------------------------------------------------------------------------------------------------------------
console.log('\nСрок в строке дерева проекта');
const late = await node(dir.id, `Просрочена ${uw}`, { due_on: add(today, -3) });
const soon = await node(dir.id, `Завтра ${uw}`, { due_on: add(today, 1) });
const far = await node(dir.id, `Через год ${uw}`, { due_on: add(today, 400) });
const done = await node(dir.id, `Готова ${uw}`, { due_on: add(today, -5), status: 'done' });
const sub = await node(late.id, `Подзадача ${uw}`, { due_on: today });
await open(page, `/project/${P.id}/`);
const due = (id) => page.locator(`li[data-id="${id}"] > .row [data-due], li[data-id="${id}"] > details > summary [data-due]`);
const colour = (id) => due(id).evaluate((n) => getComputedStyle(n).color);
const urgent = await page.evaluate(() => {
  const probe = document.createElement('span');
  probe.style.color = 'var(--urgent)';
  document.body.append(probe);
  const c = getComputedStyle(probe).color;
  probe.remove();
  return c;
});
check('срок стоит в строке задачи: «завтра», дата с годом', (await due(soon.id).innerText()).trim() === 'завтра' && (await due(far.id).innerText()).trim() === human(add(today, 400)), [await due(soon.id).innerText(), await due(far.id).innerText()]);
check('прошедший срок незавершённой задачи красный, с подсказкой «Срок прошёл»', (await colour(late.id)) === urgent && (await due(late.id).getAttribute('title')) === `Срок прошёл: ${human(add(today, -3))}`, [await colour(late.id), urgent]);
check('у готовой задачи прошедший срок не красный', (await colour(done.id)) !== urgent && (await due(done.id).getAttribute('title')) === `Срок: ${human(add(today, -5))}`);
check('будущий срок не красный', (await colour(soon.id)) !== urgent);
check('у задачи без срока колонка пуста, но место держит: строки выровнены', (await due(T.id).innerText()).trim() === '' && (await due(T.id).evaluate((n) => n.getBoundingClientRect().width)) === (await due(soon.id).evaluate((n) => n.getBoundingClientRect().width)));
await page.locator(`li[data-id="${late.id}"] > details > summary`).click();
check('срок есть и у подзадачи', (await due(sub.id).innerText()).trim() === 'сегодня', await due(sub.id).innerText());
await page.locator(`li[data-id="${late.id}"] > details > summary [data-status-btn]`).click();
await page.locator('[data-status-menu] [data-set-status="done"]').click();
await until(async () => (await colour(late.id)) !== urgent);
check('задача стала «Готово» — срок перестал быть красным без перезагрузки', (await colour(late.id)) !== urgent && (await due(late.id).getAttribute('title')) === `Срок: ${human(add(today, -3))}`);
await page.locator(`li[data-id="${late.id}"] [data-status-btn]`).first().click();
await page.locator('[data-status-menu] [data-set-status="in_progress"]').click();
await until(async () => (await colour(late.id)) === urgent);
check('вернулась в работу — срок снова красный', (await colour(late.id)) === urgent && (await due(late.id).getAttribute('title')) === `Срок прошёл: ${human(add(today, -3))}`);
await page.fill(`form[data-add][data-parent="${dir.id}"] input`, `Новая ${uw}`).catch(() => {});
await page.waitForTimeout(400);
await page.screenshot({ path: `${SHOTS}/9.2.1-tree.png` });
check('страница проекта не шире окна', (await page.evaluate(() => document.documentElement.scrollWidth)) <= 1440);
await open(page, `/task/${late.id}/`);
check('в списке подзадач на экране задачи колонки срока нет', (await page.locator('.tree--flat [data-due]').count()) === 0 && (await page.locator('.tree--flat li[data-id]').count()) === 1);

// ---------------------------------------------------------------------------------------------------------------------
console.log('\nТелефон');
await s.api('/blocks', { method: 'POST', body: { node_id: T.id, day: today, repeat_kind: 'weekdays', repeat_days: 21, repeat_until: add(today, 60), start_min: 600, duration_min: 90 } });
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
const mob = await phone.newPage();
watch(mob);
await login(mob, 'admin', 'admin-pass-1');
await open(mob, `/task/${T.id}/`);
check('страница задачи с длинной кнопкой серии не шире экрана', (await mob.evaluate(() => document.documentElement.scrollWidth)) <= 390, await mob.evaluate(() => document.documentElement.scrollWidth));
await mob.locator('[data-cal-block]').first().click();
await mob.waitForSelector(dlg);
const fit = async (sel) => {
  const box = await mob.locator(sel).boundingBox();
  return box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 844;
};
check('окно «Когда» с повтором по дням недели помещается в экран', await fit(dlg));
check('в окне нет прокрутки вбок', await mob.locator(`${dlg} .dialog__body`).evaluate((n) => n.scrollWidth <= n.clientWidth));
await mob.waitForTimeout(400);
await mob.screenshot({ path: `${SHOTS}/9.2.1-when-phone.png` });
await mob.click(`${dlg} .dialog__aside`);
await mob.waitForSelector(ask);
check('вопрос помещается в экран, три кнопки видны', (await fit(ask)) && (await mob.locator(`${ask} .dialog__foot .btn:visible`).count()) === 3);
await mob.waitForTimeout(400);
await mob.screenshot({ path: `${SHOTS}/9.2.1-ask-phone.png` });
await mob.keyboard.press('Escape');
await mob.keyboard.press('Escape');
await open(mob, `/project/${P.id}/`);
check('проект на телефоне не шире экрана, срок в строке виден', (await mob.evaluate(() => document.documentElement.scrollWidth)) <= 390 && (await mob.locator(`li[data-id="${soon.id}"] [data-due]`).isVisible()), await mob.evaluate(() => document.documentElement.scrollWidth));
check('название задачи на телефоне не сжато в ноль', (await mob.locator(`li[data-id="${far.id}"] [data-title]`).evaluate((n) => n.getBoundingClientRect().width)) >= 80, await mob.locator(`li[data-id="${far.id}"] [data-title]`).evaluate((n) => n.getBoundingClientRect().width));
await mob.waitForTimeout(400);
await mob.screenshot({ path: `${SHOTS}/9.2.1-tree-phone.png` });
await phone.close();

// Тёмная тема: снимки для просмотра глазами.
const dark = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'dark' });
const dp = await dark.newPage();
watch(dp);
await login(dp, 'admin', 'admin-pass-1');
await open(dp, `/project/${P.id}/`);
await dp.waitForTimeout(400);
await dp.screenshot({ path: `${SHOTS}/9.2.1-tree-dark.png` });
await open(dp, `/task/${T.id}/`);
await dp.locator('[data-cal-block]').first().click();
await dp.waitForSelector(dlg);
await dp.waitForTimeout(400);
await dp.screenshot({ path: `${SHOTS}/9.2.1-when-dark.png` });
await dark.close();

// ---------------------------------------------------------------------------------------------------------------------
console.log('\nКлиент');
const cl = `r${stamp.slice(-8)}`;
const pw = `Pw-${stamp}-ok`;
await s.api('/clients', { method: 'POST', body: { login: cl, email: `${cl}@example.com`, name: 'Клиент повторов', password: pw, projects: [P.id] } });
const cctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const cp = await cctx.newPage();
watch(cp);
await login(cp, cl, pw);
await open(cp, `/project/${P.id}/`);
const html = await cp.content();
check('клиент видит проект, но ни сроков задач, ни колонки срока', html.includes(soon.title) && !/data-due|row__sub--due|Срок/.test(html));
await cctx.close();

check('ошибок в консоли нет', errors.length === 0, errors);
await browser.close();
summary();
