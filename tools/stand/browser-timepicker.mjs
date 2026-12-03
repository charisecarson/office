// Сценарий в headless Chrome: шаг Ж («Календарь, окно создания дела»). (1) Поле «День»: кнопка календаря не прыгает при нажатии
// (положение поля и центр кнопки до нажатия, при нажатии, при открытом календаре и после закрытия). (2) Поле «Начало»: системного
// выбора времени нет, вместо него своё окно (часы 0–23, минуты шагом 5 кнопками, итог и линия внизу, 24 часа, клавиатура, ввод цифрами в поле,
// «Убрать», без движения при наведении, цвета из токенов). Формы: «Добавить дело» и окно дела в календаре, «Запланировать» на
// странице задачи и в списке «Все проекты», быстрое добавление задачи на главной. Три темы, 1440 и 390 (с «клавиатурой»).
// Запуск: node tools/stand/browser-timepicker.mjs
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

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const today = (await s.api('/calendar/today')).data.today;
const G = (await s.api('/groups')).data[0].id;
const P = (await s.api('/projects', { method: 'POST', body: { title: `Время ${uw}`, group_id: G } })).data;
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const T = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir.id, title: `Задача времени ${uw}` } })).data;
// Задача, уже стоящая в календаре, в списке показывает «В календаре» вместо «Запланировать» (№ 880), поэтому для списка своя, ещё не запланированная.
const T2 = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir.id, title: `Задача списка ${uw}` } })).data;
const B = (await s.api('/blocks', { method: 'POST', body: { node_id: T.id, day: today, start_min: 600, duration_min: 60 } })).data;

const errors = [];
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const theme = (name) => ctx.addCookies([{ name: 'office_theme', value: name, url: BASE }]);
await theme('light');
await ctx.addInitScript(() => {
  try {
    localStorage.setItem('office-pj-view', 'list');
    localStorage.removeItem('office-pj-fold');
  } catch { /* без хранилища вид остаётся карточками */ }
});
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
await page.goto(`${BASE}/wp-login.php`);
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await Promise.all([page.waitForURL((u) => !u.pathname.includes('wp-login')), page.click('#wp-submit')]);

const go = async (path) => {
  await page.goto(BASE + path);
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
};
const settle = (ms = 250) => page.waitForTimeout(ms);
const isOpen = (sel) => page.evaluate((q) => Boolean(document.querySelector(q)?.matches(':popover-open')), sel);
const active = () => page.evaluate(() => {
  const a = document.activeElement;
  return { cls: a?.className ?? '', in: a?.closest?.('.timepop__grid')?.getAttribute('aria-label') ?? (a?.closest?.('.timepop') ? 'pop' : ''), text: a?.textContent ?? '', field: a?.classList?.contains('datefield__input') ?? false, v: a?.value };
});

// Формы, где встречаются поля «День» и «Начало»: открыть → корень поиска.
const forms = [
  ['окно «Добавить дело» (календарь)', async () => {
    await go('/calendar/');
    await page.locator('[data-add-open]').first().click();
    await page.waitForSelector('dialog[open] .timefield');
    return 'dialog[open]';
  }, async () => { await page.keyboard.press('Escape'); await settle(); }],
  ['окно дела (календарь, «Время и повтор»)', async () => {
    await go('/calendar/');
    await page.locator('.t__btn', { hasText: `Задача времени ${uw}` }).first().evaluate((e) => e.click());
    await page.locator('[data-pk="time"]').click();
    await page.waitForSelector('#cal-peek-when .timefield');
    return '#cal-peek-when';
  }, async () => { await page.keyboard.press('Escape'); await settle(); }],
  ['«Запланировать» на странице задачи', async () => {
    await go(`/task/${T.id}/`);
    await page.locator('[data-cal-add]').click();
    await page.waitForSelector('dialog[open] .timefield');
    return 'dialog[open]';
  }, async () => { await page.keyboard.press('Escape'); await settle(); }],
  ['«Запланировать» в списке «Все проекты»', async () => {
    await go('/projects/');
    const tg = page.locator(`#pjs .pj[data-id="${P.id}"] .pj__tg`);
    if ((await tg.getAttribute('aria-expanded')) !== 'true') await tg.click();
    const btn = page.locator(`#pjs .pj[data-id="${P.id}"] .ptree__task[data-id="${T2.id}"] > .ptree__row [data-tree-plan]`);
    await btn.waitFor({ state: 'attached' });
    await btn.click({ force: true });
    await page.waitForSelector('dialog[open] .timefield');
    return 'dialog[open]';
  }, async () => { await page.keyboard.press('Escape'); await settle(); }],
  ['быстрое добавление задачи (главная)', async () => {
    await go('/');
    await page.locator('[data-quick-open]').click();
    await page.locator('[data-when="date"]').click();
    await page.waitForSelector('dialog[open] .timefield');
    return 'dialog[open]';
  }, async () => { await page.keyboard.press('Escape'); await settle(); }],
];

// Положение поля и центр кнопки: до нажатия, при нажатой кнопке мыши, при открытом окне, после закрытия.
const geo = (scope, kind) => page.evaluate(([sc, k]) => {
  const w = document.querySelector(`${sc} .${k === 'time' ? 'timefield' : 'datefield:not(.timefield)'}`);
  const b = w.querySelector('.datefield__cal');
  const r = w.getBoundingClientRect();
  const c = b.getBoundingClientRect();
  return { top: +r.top.toFixed(1), h: +r.height.toFixed(1), left: +r.left.toFixed(1), w: +r.width.toFixed(1), cy: +(c.top + c.height / 2).toFixed(1), cx: +(c.left + c.width / 2).toFixed(1) };
}, [scope, kind]);
const same = (a, b) => Object.keys(a).every((k) => Math.abs(a[k] - b[k]) <= 0.6);

async function pressNoJump(scope, kind, name) {
  const btn = page.locator(`${scope} .${kind === 'time' ? 'timefield' : 'datefield:not(.timefield)'} .datefield__cal`).first();
  const popSel = `${scope} .${kind === 'time' ? 'timefield' : 'datefield:not(.timefield)'} .${kind === 'time' ? 'timepop' : 'datepop'}`;
  const before = await geo(scope, kind);
  const box = await btn.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await settle(150);
  const pressed = await geo(scope, kind);
  const tr = await btn.evaluate((e) => getComputedStyle(e).transform);
  await page.mouse.up();
  await settle(400);
  const opened = await geo(scope, kind);
  const wasOpen = await isOpen(popSel);
  await page.keyboard.press('Escape');
  await settle(400);
  const after = await geo(scope, kind);
  check(`${name}: ${kind === 'time' ? 'часы' : 'календарь'} — поле и центр кнопки не сдвигаются (до, нажатие, окно открыто, после)`, same(before, pressed) && same(before, opened) && same(before, after), { before, pressed, opened, after, tr });
  check(`${name}: ${kind === 'time' ? 'окно времени' : 'календарь'} по нажатию открылся`, wasOpen);
}

const clickCell = (scope, group, text) => page.locator(`${scope} .timepop[popover]:popover-open [aria-label="${group}"] .timepop__cell`, { hasText: new RegExp(`^${text}$`) }).first().click();

async function timeFlow(scope, name, { remote = false, enterSafe = false } = {}) {
  const f = `${scope} .timefield .datefield__input`;
  const hidden = `${scope} input[data-timefield]`;
  const btn = `${scope} .timefield .datefield__cal`;
  const pop = `${scope} .timefield .timepop`;
  const value = () => page.locator(hidden).inputValue();
  const server = async () => {
    const day = (await s.api(`/calendar?from=${today}&to=${today}`)).data.days.find((d) => d.date === today);
    const b = day.blocks.find((x) => x.id === B.id);
    return b?.start_min ?? -1;
  };

  check(`${name}: системного выбора времени нет (input[type=time] на странице: 0, поле набора — текст)`,
    (await page.locator('input[type="time"]').count()) === 0 && (await page.locator(f).getAttribute('type')) === 'text' && (await page.locator(hidden).getAttribute('type')) === 'text');
  check(`${name}: подписи поля и кнопки`, /чч:мм/.test(await page.locator(f).getAttribute('aria-label')) && /Открыть выбор времени/.test(await page.locator(btn).getAttribute('aria-label')));

  // Мышью: часы, затем минуты.
  await page.locator(btn).click();
  await settle();
  const a0 = await active();
  check(`${name}: окно открылось, фокус на сетке часов`, (await isOpen(pop)) && a0.in === 'Часы', a0);
  await clickCell(scope, 'Часы', '14');
  await settle(100);
  check(`${name}: выбор часа не закрывает окно и переводит фокус на минуты`, (await isOpen(pop)) && (await active()).in.startsWith('Минуты'));
  await page.keyboard.press('ArrowRight');
  const a1 = await active();
  check(`${name}: стрелка вправо в минутах: 00 → 05`, a1.text === '05', a1);
  await page.keyboard.press('Enter');
  await settle(500);
  const a2 = await active();
  check(`${name}: Enter на минуте: время 14:05 записано, окно закрыто, фокус в поле`, (await value()) === '14:05' && (await page.locator(f).inputValue()) === '14:05' && !(await isOpen(pop)) && a2.field, { v: await value(), a2 });
  if (remote) check(`${name}: время сохранено на сервере сразу (14:05 = 845 мин)`, (await server()) === 845, await server());

  // Мышью: оба клика.
  await page.locator(btn).click();
  await settle();
  const sel = await page.evaluate((q) => [...document.querySelectorAll(`${q} [data-selected]`)].map((e) => e.textContent).join(), pop);
  check(`${name}: при повторном открытии выбраны 14 и 05, фокус на выбранном часе`, sel === '14,05' && (await active()).text === '14', sel);
  await clickCell(scope, 'Часы', '09');
  await clickCell(scope, 'Минуты, шаг 5', '30');
  await settle(500);
  check(`${name}: клик по часу и минуте: 09:30`, (await value()) === '09:30' && !(await isOpen(pop)), await value());

  // Escape: ничего не меняет.
  await page.locator(btn).click();
  await settle();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await settle(400);
  const a3 = await active();
  check(`${name}: Escape закрывает окно без изменения, фокус возвращается в поле`, !(await isOpen(pop)) && (await value()) === '09:30' && a3.field, { v: await value(), a3 });

  // Tab ходит по кругу внутри окна.
  await page.locator(btn).click();
  await settle();
  const stops = await page.evaluate((q) => [...document.querySelector(q).querySelectorAll('button, input')].filter((n) => !n.hidden && !n.disabled && n.tabIndex >= 0).map((n) => n.className.split(' ')[0] + ':' + (n.getAttribute('aria-label') ?? n.textContent)), pop);
  check(`${name}: в табуляции окна: час, минута, «Убрать», «Готово» (${stops.length})`, stops.length === 4 && /Убрать/.test(stops[2]) && /Готово/.test(stops[3]), stops);
  for (let i = 0; i < stops.length; i += 1) await page.keyboard.press('Tab');
  check(`${name}: Tab по кругу возвращает на сетку часов`, (await active()).in === 'Часы');
  await page.keyboard.press('Shift+Tab');
  check(`${name}: Shift+Tab с часов уходит на «Готово», окно не теряется`, (await active()).text === 'Готово' && (await isOpen(pop)));

  // Стрелки по часам: вверх/вниз на ряд, Home/End.
  await page.keyboard.press('Tab');
  const h0 = Number((await active()).text);
  await page.keyboard.press('ArrowDown');
  const h1 = Number((await active()).text);
  await page.keyboard.press('Home');
  const h2 = Number((await active()).text);
  await page.keyboard.press('End');
  const h3 = Number((await active()).text);
  check(`${name}: стрелка вниз: на ряд (+6, у нижнего ряда остаётся), Home и End — края ряда`, (h0 + 6 > 23 ? h1 === h0 : h1 === h0 + 6) && h2 % 6 === 0 && h3 === h2 + 5, { h0, h1, h2, h3 });

  // Точное время вводится в самом поле; окно показывает его в итоге и не теряет.
  await page.keyboard.press('Escape');
  await settle(300);
  await page.locator(f).fill('14:37');
  await page.locator(f).blur();
  await settle(150);
  check(`${name}: 14:37, введённое в поле, принято`, (await value()) === '14:37', await value());
  await page.locator(btn).click();
  await settle();
  const sumOf = () => page.evaluate((q) => document.querySelector(`${q} .timepop__sum`).textContent, pop);
  const selOf = () => page.evaluate((q) => [...document.querySelectorAll(`${q} [data-selected]`)].map((e) => e.textContent).join(), pop);
  check(`${name}: в итоге внизу окна 14:37, выбран час 14, сетка минут не выделена, фокус минут у 35`, (await sumOf()) === '14:37' && (await selOf()) === '14' && (await page.evaluate((q) => document.querySelector(`${q} [aria-label="Минуты, шаг 5"] [tabindex="0"]`)?.textContent, pop)) === '35', { sum: await sumOf(), sel: await selOf() });
  await page.keyboard.press('Escape');
  await settle(300);
  check(`${name}: закрытие Escape не теряет 14:37`, (await value()) === '14:37' && (await page.locator(f).inputValue()) === '14:37');
  await page.locator(btn).click();
  await settle();
  await clickCell(scope, 'Часы', '15');
  await settle(100);
  check(`${name}: выбор часа 15 обновляет итог: 15:37 (минута 37 сохранена)`, (await sumOf()) === '15:37', await sumOf());
  await page.locator(`${pop} .btn`, { hasText: 'Готово' }).click();
  await settle(400);
  check(`${name}: «Готово» записывает 15:37`, (await value()) === '15:37', await value());
  await page.locator(btn).click();
  await settle();
  await clickCell(scope, 'Часы', '09');
  await clickCell(scope, 'Минуты, шаг 5', '30');
  await settle(500);
  check(`${name}: выбор минуты кнопкой записывает 09:30`, (await value()) === '09:30', await value());
  await page.locator(btn).click();
  await settle();
  await clickCell(scope, 'Минуты, шаг 5', '45');
  await settle(500);
  check(`${name}: минута 45 при выбранном часе 09: 09:45, итог обновлялся по ходу`, (await value()) === '09:45', await value());
  check(`${name}: в окне нет поля ввода минут, только кнопки`, (await page.locator(`${pop} input`).count()) === 0);
  await page.locator(btn).click();
  await settle();
  const ln = await page.evaluate((q) => { const f = document.querySelector(`${q} .timepop__foot`); const c = getComputedStyle(f); const d = document.createElement('div'); d.style.borderTopColor = 'var(--line)'; document.body.append(d); const t = getComputedStyle(d).borderTopColor; d.remove(); return { w: c.borderTopWidth, st: c.borderTopStyle, col: c.borderTopColor, tok: t, sum: f.querySelector('.timepop__sum').textContent, hasOk: !!f.querySelector('.btn--primary') }; }, pop);
  check(`${name}: нижняя строка (итог и «Готово») отделена линией цвета --line`, ln.w === '1px' && ln.st === 'solid' && ln.col === ln.tok && ln.sum === '09:45' && ln.hasOk, ln);
  await page.keyboard.press('Escape');
  await settle(300);

  // Ввод цифрами в поле.
  // Enter в поле внутри окна с кнопкой «Запланировать» отправляет форму (как у поля даты): там набор подтверждается уходом из поля.
  const typed = async (text, key = 'Enter') => {
    if (key === 'Enter' && !enterSafe) key = 'Tab';
    await page.locator(f).click();
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');
    await page.keyboard.type(text);
    if (key) await page.keyboard.press(key);
    await settle(150);
  };
  await typed('1015', null);
  check(`${name}: набор 1015 — маска «10:15», значение принято сразу`, (await page.locator(f).inputValue()) === '10:15' && (await value()) === '10:15', { f: await page.locator(f).inputValue(), v: await value() });
  await typed('930');
  check(`${name}: набор 930 + ${enterSafe ? 'Enter' : 'уход из поля'} — «09:30»`, (await value()) === '09:30' && (await page.locator(f).inputValue()) === '09:30', { f: await page.locator(f).inputValue(), v: await value() });
  await typed('9');
  check(`${name}: набор «9» + ${enterSafe ? 'Enter' : 'уход из поля'} — «09:00»`, (await value()) === '09:00');
  await typed('23:59', null);
  check(`${name}: 23:59 принимается, 24 часа`, (await value()) === '23:59');
  await typed('23:99', null);
  check(`${name}: 23:99 — ошибка, прежнее значение не тронуто`, (await page.locator(f).getAttribute('aria-invalid')) === 'true' && (await value()) === '23:59');
  await page.keyboard.press('Tab');
  await settle(150);
  check(`${name}: после ухода из поля с ошибкой возвращается 23:59`, (await page.locator(f).inputValue()) === '23:59' && (await page.locator(f).getAttribute('aria-invalid')) === null);
  await typed('2', null);
  await page.keyboard.press('Escape');
  check(`${name}: Escape в поле отменяет набор`, (await page.locator(f).inputValue()) === '23:59');

  // Стрелка вниз в поле открывает окно (как у выбора даты).
  await page.locator(f).focus();
  await page.keyboard.press('ArrowDown');
  await settle();
  check(`${name}: стрелка вниз в поле открывает окно, выбран час 23`, (await isOpen(pop)) && (await active()).text === '23');

  // Наведение: только цвет.
  const cell = page.locator(`${pop} .timepop__cell`, { hasText: /^05$/ }).first();
  const meta = () => cell.evaluate((e) => { const r = e.getBoundingClientRect(); const c = getComputedStyle(e); return { r: [r.left, r.top, r.width, r.height].map((x) => +x.toFixed(2)).join(), tf: c.transform, bg: c.backgroundColor, color: c.color }; });
  await page.mouse.move(2, 2);
  await settle(300);
  const m0 = await meta();
  const cb = await cell.boundingBox();
  await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2);
  await settle(400);
  const m1 = await meta();
  check(`${name}: наведение на ячейку — размер и положение те же, transform нет, меняется только фон`, m0.r === m1.r && m1.tf === 'none' && m0.bg !== m1.bg, { m0, m1 });

  // «Убрать».
  await page.locator(`${pop} .btn`, { hasText: 'Убрать' }).click();
  await settle(400);
  check(`${name}: «Убрать» очищает время`, (await value()) === '' && (await page.locator(f).inputValue()) === '' && !(await isOpen(pop)));
  if (remote) check(`${name}: на сервере время убрано`, (await server()) === -1, await server());
  await page.locator(btn).click();
  await settle();
  check(`${name}: у пустого поля нет «Убрать»`, await page.locator(`${pop} .btn`, { hasText: 'Убрать' }).isHidden());
  await clickCell(scope, 'Часы', '08');
  await settle(100);
  check(`${name}: у пустого поля час выбран, минута 00 подставлена, «Готово» включена`, (await page.evaluate((q) => [...document.querySelectorAll(`${q} [data-selected]`)].map((e) => e.textContent).join(), pop)) === '08,00');
  await page.locator(`${pop} .btn`, { hasText: 'Готово' }).click();
  await settle(400);
  check(`${name}: «Готово» записывает 08:00`, (await value()) === '08:00');
  if (remote) check(`${name}: на сервере 08:00 = 480 мин`, (await server()) === 480, await server());
}

for (const [name, open, close] of forms) {
  console.log(name);
  const scope = await open();
  await settle(700);
  const remote = scope === '#cal-peek-when';
  const enterSafe = remote || name.includes('Добавить дело');
  await pressNoJump(scope, 'date', name);
  await pressNoJump(scope, 'time', name);
  await timeFlow(scope, name, { remote, enterSafe });
  await close();
  await settle(300);
}

// Быстрое добавление: сброс формы очищает и видимое поле времени.
console.log('быстрое добавление: сброс');
{
  await go('/');
  await page.locator('[data-quick-open]').click();
  await page.locator('[data-when="date"]').click();
  await page.locator('dialog[open] .timefield .datefield__input').fill('11:11');
  await page.keyboard.press('Tab');
  check('быстрое добавление: время 11:11 принято', (await page.locator('dialog[open] input[data-timefield]').inputValue()) === '11:11');
  await page.keyboard.press('Escape');
  await settle(300);
  await page.locator('[data-quick-open]').click();
  await page.locator('[data-when="date"]').click();
  check('после закрытия и нового открытия окна быстрого добавления время пустое', (await page.locator('dialog[open] .timefield .datefield__input').inputValue()) === '' && (await page.locator('dialog[open] input[data-timefield]').inputValue()) === '');
  await page.keyboard.press('Escape');
}

// Цвета только из токенов, темы, телефон.
const resolved = (name) => page.evaluate((n) => { const d = document.createElement('div'); d.style.color = `var(${n})`; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; }, name);
const resolvedBg = (name) => page.evaluate((n) => { const d = document.createElement('div'); d.style.backgroundColor = `var(${n})`; document.body.append(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c; }, name);

for (const [tname, w, h] of [['light', 1440, 1000], ['dark', 1440, 1000], ['cold', 1440, 1000], ['light', 390, 844], ['dark', 390, 844], ['cold', 390, 844]]) {
  await theme(tname);
  await page.setViewportSize({ width: w, height: h });
  await go('/calendar/');
  await page.locator('[data-add-open]:visible').first().click();
  await page.waitForSelector('dialog[open] .timefield');
  await settle(600);
  await page.locator('dialog[open] .timefield .datefield__input').fill('10:30');
  await page.locator('dialog[open] .timefield .datefield__cal').click();
  await settle(500);
  const info = await page.evaluate(() => {
    const p = document.querySelector('dialog[open] .timepop');
    const r = p.getBoundingClientRect();
    const sel = p.querySelector('[data-selected]');
    const cs = getComputedStyle(p);
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, vw: document.documentElement.clientWidth, vh: innerHeight, bg: cs.backgroundColor, color: cs.color, shadow: cs.boxShadow, selBg: getComputedStyle(sel).backgroundColor, selColor: getComputedStyle(sel).color, scroll: p.scrollHeight > p.clientHeight + 1, over: document.documentElement.scrollWidth > innerWidth };
  });
  check(`${tname} ${w}: окно времени целиком на экране`, info.l >= 0 && info.r <= info.vw && info.t >= 0 && info.b <= info.vh, info);
  check(`${tname} ${w}: фон окна — токен --sheet, текст — --ink, выбранная ячейка — --ink на --sheet`, info.bg === (await resolvedBg('--sheet')) && info.color === (await resolved('--ink')) && info.selBg === (await resolvedBg('--ink')) && info.selColor === (await resolved('--sheet')), { info, sheet: await resolvedBg('--sheet'), ink: await resolved('--ink') });
  check(`${tname} ${w}: страница не уехала вбок`, !info.over);
  await page.screenshot({ path: `${SHOTS}/timepop-${tname}-${w}.png` });
  if (w === 390) {
    // «Клавиатура» на телефоне: видимая область ниже; окно остаётся в ней, лишнее прокручивается внутри.
    await page.setViewportSize({ width: 390, height: 420 });
    await settle(500);
    const kb = await page.evaluate(() => {
      const p = document.querySelector('dialog[open] .timepop');
      const r = p.getBoundingClientRect();
      return { open: p.matches(':popover-open'), t: r.top, b: r.bottom, vh: innerHeight, scroll: p.scrollHeight > p.clientHeight };
    });
    check(`${tname} 390: при низкой видимой области (клавиатура) окно открыто и умещается, внутри прокрутка`, kb.open && kb.t >= 0 && kb.b <= kb.vh + 0.5, kb);
    await page.screenshot({ path: `${SHOTS}/timepop-${tname}-390-kb.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await settle(300);
  }
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await settle(200);
}

check('ошибок в консоли и на странице нет', errors.length === 0, errors.slice(0, 3));
await s.api(`/nodes/${P.id}/archive`, { method: 'POST' });
await browser.close();
summary();
