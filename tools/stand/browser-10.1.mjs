// Сценарий в headless Chrome: шаг 10.1. Каркас по макету на «Проекте», «Канбане», «Информации» и «Задаче».
// Замер top у .crumbs, h1, .navg (20 / 75.3 / 130; верхней плашки нет с версии 1.78) на 1440 и 1920 в четырёх темах (три и по системе)
// и каркас на 390; рельса и панель
// «Проекты»; переключатель темы по кругу (кука office_theme, цвет строки состояния); тема по системе без куки; «Свернуть колонку»
// (кука office_side, общая для экранов); настройки в плашке; метки текстом (флажков нет); телефон; консоль.
// Запуск: node tools/stand/browser-10.1.mjs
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

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const G = (await s.api('/groups')).data[0].id;
const P = (await s.api('/projects', { method: 'POST', body: { title: `Каркас ${uw}`, group_id: G } })).data;
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const T = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir.id, title: `Задача ${uw.slice(-4)}` } })).data;
const flagOf = async (id) => (await s.api(`/projects/${P.id}/tree`)).data.directions[0].children.find((n) => n.id === id)?.flag;
await s.api(`/nodes/${T.id}`, { method: 'PATCH', body: { status: 'in_progress', flag: 'important' } });
const T2 = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir.id, title: `Вторая ${uw}` } })).data;
await s.api(`/nodes/${T2.id}`, { method: 'PATCH', body: { flag: 'urgent' } });

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const watch = (pg) => {
  pg.on('pageerror', (e) => errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/status of 50[03]|status of 409|net::ERR_FAILED/.test(m.text())) errors.push(m.text()); });
};
const login = async (pg) => {
  await pg.goto(BASE + '/wp-login.php');
  await pg.fill('#user_login', 'admin');
  await pg.fill('#user_pass', 'admin-pass-1');
  await Promise.all([pg.waitForURL((u) => !u.pathname.includes('wp-login')), pg.click('#wp-submit')]);
  await pg.waitForLoadState('networkidle');
};
const open = async (pg, path) => {
  await pg.goto(BASE + path);
  await pg.waitForLoadState('networkidle');
};
const near = (a, b) => Math.abs(a - b) <= 0.15;

const FRAME = ['.crumbs', 'h1', '.navg'];
const EXPECT = [20, 75.3, 130];
const screens = [
  ['Проект', `/project/${P.id}/`],
  ['Канбан', `/project/${P.id}/board/`],
  ['Информация', `/project/${P.id}/wall/`],
  ['Задача', `/task/${T.id}/`],
];
const tops = (pg) => pg.evaluate((sel) => sel.map((q) => Math.round(document.querySelector(`main ${q}`).getBoundingClientRect().top * 10) / 10), FRAME);

const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await ctx.newPage();
watch(page);
await login(page);

console.log('Каркас: замер положения на 1440 и 1920');
for (const width of [1440, 1920]) {
  await page.setViewportSize({ width, height: 1000 });
  for (const theme of ['light', 'dark', 'cold', 'system']) {
    if (theme === 'system') {
      await ctx.clearCookies({ name: 'office_theme' });
      await page.emulateMedia({ colorScheme: 'dark' });
    } else {
      await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
    }
    for (const [name, path] of screens) {
      await open(page, path);
      const t = await tops(page);
      check(`${name}, ${width}, ${theme}: ${t.join(' / ')}`, t.every((v, i) => near(v, EXPECT[i])) && await page.locator('main .setp').count() === 0);
      if (width === 1440) await page.screenshot({ path: `${SHOTS}/10.1-${name}-${theme}.png` });
    }
    await page.emulateMedia({ colorScheme: 'light' });
  }
}

console.log('Каркас: телефон 390');
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const mp = await phone.newPage();
watch(mp);
await login(mp);
const phoneTops = {};
for (const theme of ['light', 'dark', 'cold']) {
  await phone.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  for (const [name, path] of screens) {
    await open(mp, path);
    const t = await tops(mp);
    if (theme === 'light') phoneTops[`${name}`] = t.join(' / ');
    check(`${name}, 390, ${theme}: нет горизонтальной прокрутки`, await mp.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    await mp.screenshot({ path: `${SHOTS}/10.1-${name}-${theme}-390.png` });
  }
}
console.log('  замер на 390:', JSON.stringify(phoneTops));
// На 390 без верхней плашки: .crumbs 72, h1 126 (у задачи с коротким названием до 126.6: строку выравнивает чип статуса);
// .navg зависит от содержимого.
check('на 390 .crumbs = 72, h1 = 126', Object.values(phoneTops).every((t) => { const [c, h] = t.split(' / ').map(Number); return c === 72 && h >= 126 && h <= 126.6; }), JSON.stringify(phoneTops));

console.log('Рельса и панель «Проекты»');
await page.setViewportSize({ width: 1440, height: 1000 });
await ctx.addCookies([{ name: 'office_theme', value: 'light', url: BASE }]);
await open(page, `/project/${P.id}/`);
const rail = await page.locator('.rail').boundingBox();
check('рельса 64 px на всю высоту', rail.width === 64 && rail.height === 1000);
check('в рельсе нет подписей на виду, подсказка скрыта', (await page.locator('.rail__t').first().evaluate((e) => getComputedStyle(e).opacity)) === '0');
await page.locator('[data-nav-toggle]').hover();
await page.waitForTimeout(700);
const panel = await page.locator('.nav-panel').boundingBox();
check('панель проектов 304 px рядом с рельсой, на всю высоту', panel.width === 304 && panel.x === 64 && panel.height === 1000);
check('в панели есть проекты с точкой статуса и «Создать проект»', await page.locator('.nav-panel .nav-link .st-dot').count() > 0 && await page.locator('.nav-panel [data-new-project-link]').count() === 1);
check('текущий проект отмечен', await page.locator('.nav-panel .nav-link[aria-current] .nav-link__t').textContent() === `Каркас ${uw}`);
await page.screenshot({ path: `${SHOTS}/10.1-panel.png` });
await page.keyboard.press('Escape');
await page.waitForTimeout(400);
check('Esc закрывает панель', await page.locator('.nav-panel[data-open]').count() === 0);

console.log('Тема: светлая → тёмная → холодная');
await ctx.clearCookies({ name: 'office_theme' });
await open(page, '/');
const btn = page.locator('[data-theme-toggle]');
const theme = () => page.evaluate(() => document.documentElement.dataset.theme ?? '');
const cookie = async () => (await ctx.cookies()).find((c) => c.name === 'office_theme')?.value ?? '';
check('без куки атрибута темы нет, кнопка предлагает тёмную', (await theme()) === '' && (await btn.getAttribute('data-next')) === 'dark' && (await btn.getAttribute('aria-label')) === 'Тёмная тема');
await btn.click();
check('1-й клик: тёмная, кука dark, кнопка предлагает холодную', (await theme()) === 'dark' && (await cookie()) === 'dark' && (await btn.getAttribute('aria-label')) === 'Холодная тема');
await btn.click();
check('2-й клик: холодная, кука cold, цвет строки состояния', (await theme()) === 'cold' && (await cookie()) === 'cold' && (await page.locator('meta[name=theme-color]').getAttribute('content')) === '#F3F4F6');
await btn.click();
check('3-й клик: светлая, кука light', (await theme()) === 'light' && (await cookie()) === 'light' && (await btn.getAttribute('aria-label')) === 'Тёмная тема');
await open(page, '/');
check('после перезагрузки тема из куки (светлая), meta theme-color светлая', (await theme()) === 'light' && (await page.locator('meta[name=theme-color]').getAttribute('content')) === '#F4EFE6');
await ctx.addCookies([{ name: 'office_theme', value: 'cold', url: BASE }]);
await open(page, '/');
check('кука cold: сервер ставит data-theme=cold', (await theme()) === 'cold');

console.log('Тема по системе без куки');
const dark = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'dark' });
const dp = await dark.newPage();
watch(dp);
await login(dp);
await dark.clearCookies({ name: 'office_theme' });
await open(dp, `/project/${P.id}/`);
const canvas = await dp.evaluate(() => getComputedStyle(document.body).backgroundColor);
check('системная тёмная без куки: фон страницы тёмный', canvas === 'rgb(36, 37, 41)', canvas);
check('кнопка темы предлагает холодную', (await dp.locator('[data-theme-toggle]').getAttribute('data-next')) === 'cold');
await dark.close();

console.log('Правая колонка: «Свернуть колонку»');
await ctx.addCookies([{ name: 'office_theme', value: 'light', url: BASE }]);
await ctx.clearCookies({ name: 'office_side' });
await open(page, `/project/${P.id}/`);
const rcol = page.locator('.rcol');
const sideBtn = page.locator('.pathbar [data-side-toggle]');
const rb = await rcol.boundingBox();
check('колонка открыта: 344 px справа, белая', Math.round(rb.width) === 344 && Math.round(rb.x + rb.width) === 1440, JSON.stringify(rb));
check('кнопка: «Свернуть колонку», aria-pressed=true', (await sideBtn.getAttribute('aria-label')) === 'Свернуть колонку' && (await sideBtn.getAttribute('aria-pressed')) === 'true');
await sideBtn.click();
check('после нажатия колонка скрыта, кнопка «Развернуть колонку», кука office_side=0', await rcol.isHidden() && (await sideBtn.getAttribute('aria-label')) === 'Развернуть колонку' && (await ctx.cookies()).find((c) => c.name === 'office_side')?.value === '0');
for (const [name, path] of screens) {
  await open(page, path);
  check(`${name}: колонка осталась свёрнутой (общий выбор)`, await page.locator('.rcol').isHidden());
}
await open(page, `/project/${P.id}/board/`);
await page.locator('.pathbar [data-side-toggle]').click();
check('на канбане колонку можно развернуть', await page.locator('.rcol').isVisible() && (await ctx.cookies()).find((c) => c.name === 'office_side')?.value === '1');

console.log('Окно «Настройки проекта»');
await open(page, `/project/${P.id}/`);
check('в строке пути «Настройки» и «Свернуть колонку»', await page.locator('.pathbar [data-settings-open]').count() === 1 && await page.locator('.pathbar [data-side-toggle]').count() === 1);
await page.locator('.pathbar [data-settings-open]').click();
check('кнопка открывает окно настроек проекта', await page.locator('#item-settings[open]').isVisible() && (await page.textContent('#item-settings h2')) === 'Настройки проекта');
const labels = await page.locator('#item-settings .prop__l').allTextContents();
check('свойства по порядку', labels.join('|') === 'Группа|Тип|Категория|Срок|В календаре', labels.join('|'));
const groupBg0 = await page.locator('#item-settings [data-group-menu] summary').evaluate((e) => getComputedStyle(e).backgroundColor);
await page.locator('#item-settings [data-group-menu] summary').click();
const opened = await page.locator('#item-settings [data-group-menu] .menu__list').isVisible();
// Сразу после щелчка курсор на кнопке, и фон наведения проявляется за 120 мс: прежде фон читался посреди перехода
// (DECISIONS № 570). Проверяется открытое меню без курсора над кнопкой, после конца перехода.
await page.mouse.move(5, 5);
const groupBg = await page.locator('#item-settings [data-group-menu] summary').evaluate(async (e) => {
  void getComputedStyle(e).backgroundColor;
  await Promise.all(e.getAnimations().map((a) => a.finished));
  return getComputedStyle(e).backgroundColor;
});
check('меню группы открывается, фон кнопки не меняется', opened && (await page.locator('#item-settings [data-group-menu] .menu__list').isVisible()) && groupBg === groupBg0, `${groupBg0} → ${groupBg}`);
await page.keyboard.press('Escape');
check('Escape закрывает меню, окно остаётся', !(await page.locator('#item-settings [data-group-menu]').evaluate((d) => d.open)) && await page.locator('#item-settings[open]').isVisible());
await page.locator('#item-settings [data-project-calendar]').click();
await page.waitForTimeout(500);
check('переключатель «В календаре» меняет подпись', (await page.locator('#item-settings [data-project-calendar-label]').textContent()) === 'Не показывать' && (await page.locator('#item-settings [data-project-calendar]').getAttribute('aria-checked')) === 'false');
await page.locator('#item-settings [data-project-calendar]').click();
await page.waitForTimeout(500);
check('и обратно', (await page.locator('#item-settings [data-project-calendar-label]').textContent()) === 'Показывать');
check('в окне настроек нет «Импорт и экспорт», «Отправить в архив» отдельной кнопкой', await page.locator('#item-settings [data-export-menu]').count() === 0 && await page.locator('#item-settings > .dialog__form > .dialog__body [data-project-archive]').count() === 1);
check('«Создан … Изменён …» внизу, после архива', await page.locator('#item-settings .sets__acts ~ .sets__dates').count() === 1);
await page.locator('#item-settings .sets__h .itip__b').first().focus();
check('«i» по фокусу показывает пояснение', await page.locator('#item-settings .sets__h .itip__t').first().isVisible());
await page.keyboard.press('Escape');
check('Esc прячет пояснение, окно остаётся', !(await page.locator('#item-settings .sets__h .itip__t').first().isVisible()) && await page.locator('#item-settings').evaluate((d) => d.open));
await page.keyboard.press('Escape');
check('второй Escape закрывает окно', !(await page.locator('#item-settings').evaluate((d) => d.open)));

console.log('Метки текстом, флажков нет');
check('в дереве метка «Важное» текстом', await page.locator('.row__flag .flag-mark[data-flag="important"]').first().textContent() === 'Важное');
check('«Важное и срочное» текстом', (await page.locator('.row__flag .flag-mark[data-flag="urgent"]').first().textContent()) === 'Важное и срочное');
check('значка флажка в разметке нет', await page.locator('use[href="#i-flag"]').count() === 0);
await open(page, `/task/${T.id}/`);
check('на задаче статус — чип рядом с названием', (await page.textContent('.ttl [data-chip-menu="status"] summary')).trim() === 'В работе');
check('на задаче метка — чип справа от статуса, текст «Важное»', (await page.textContent('.ttl [data-chip-menu="flag"] summary')).trim() === 'Важное' && await page.evaluate(() => { const a = document.querySelector('.ttl [data-chip-menu="status"]').getBoundingClientRect(); const b = document.querySelector('.ttl [data-chip-menu="flag"]').getBoundingClientRect(); return b.left >= a.right && Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2) < 2; }));
check('метка: aria-label с текущим значением и «Изменить»', (await page.locator('.ttl [data-chip-menu="flag"] summary').getAttribute('aria-label')) === 'Метка: Важное. Изменить');
await page.locator('.pathbar [data-settings-open]').click();
check('в окне настроек задачи метки больше нет', await page.locator('#item-settings [data-chip-menu="flag"], #item-settings [data-set-flag]').count() === 0 && !(await page.locator('#item-settings .prop__l').allTextContents()).includes('Метка'));
await page.keyboard.press('Escape');
await page.locator('.ttl [data-chip-menu="flag"] summary').focus();
await page.keyboard.press('Enter');
check('с клавиатуры: Enter на метке открывает меню', await page.locator('.ttl [data-chip-menu="flag"] .menu__list').isVisible());
await page.locator('.ttl [data-set-flag="urgent"]').click();
await page.waitForTimeout(500);
check('смена метки меняет текст чипа и aria-label', (await page.textContent('.ttl [data-chip-menu="flag"] summary')).trim() === 'Важное и срочное' && (await page.locator('.ttl [data-chip-menu="flag"] summary').getAttribute('aria-label')) === 'Метка: Важное и срочное. Изменить');
check('метка сохранена на сервере', (await flagOf(T.id)) === 'urgent');
await open(page, `/task/${T.id}/`);
check('после перезагрузки метка та же', (await page.textContent('.ttl [data-chip-menu="flag"] summary')).trim() === 'Важное и срочное');
await page.locator('.ttl [data-chip-menu="flag"] summary').click();
await page.locator('.ttl [data-set-flag="none"]').click();
await page.waitForTimeout(500);
check('метку можно снять: «Без метки», на сервере «none»', (await page.textContent('.ttl [data-chip-menu="flag"] summary')).trim() === 'Без метки' && (await flagOf(T.id)) === 'none');
await s.api(`/nodes/${T.id}`, { method: 'PATCH', body: { flag: 'urgent' } });
const lumF = (rgb) => { const [r, g, b] = rgb.match(/[\d.]+/g).slice(0, 3).map((v) => { const c = Number(v) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratioF = (a, b) => { const [x, y] = [lumF(a), lumF(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
for (const theme of ['light', 'dark', 'cold']) {
  await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  for (const flag of ['important', 'urgent', 'none']) {
    await s.api(`/nodes/${T.id}`, { method: 'PATCH', body: { flag } });
    await open(page, `/task/${T.id}/`);
    const c = await page.locator('.ttl [data-chip-menu="flag"] summary').evaluate((e) => { const x = getComputedStyle(e); return [x.backgroundColor, x.color, x.height]; });
    check(`${theme}: чип метки «${flag}» читается (≥ 4.5), высота 32 как у статуса`, ratioF(c[0], c[1]) >= 4.5 && c[2] === '32px' && (await page.locator('.ttl [data-chip-menu="status"] summary').evaluate((e) => getComputedStyle(e).height)) === '32px', c);
  }
  await s.api(`/nodes/${T.id}`, { method: 'PATCH', body: { flag: 'urgent' } });
  await open(page, `/task/${T.id}/`);
  await page.locator('.ttl [data-chip-menu="flag"] summary').hover();
  await page.waitForTimeout(350);
  check(`${theme}: при наведении чип метки не двигается`, await page.locator('.ttl [data-chip-menu="flag"] summary').evaluate((e) => getComputedStyle(e).transform) === 'none');
  await page.screenshot({ path: `${SHOTS}/10.1-task-flag-${theme}.png`, clip: { x: 0, y: 0, width: 1440, height: 260 } });
}
await ctx.addCookies([{ name: 'office_theme', value: 'light', url: BASE }]);
await open(page, `/task/${T.id}/`);
await page.locator('.pathbar [data-settings-open]').click();
check('в окне настроек задачи «Клиентам» — переключатель', (await page.locator('#item-settings [data-task-hide]').getAttribute('role')) === 'switch');

console.log('Телефон: меню, плашка, колонка');
await open(mp, `/project/${P.id}/`);
check('на телефоне рельса спрятана за левым краем', (await mp.locator('.rail').boundingBox()).x < -200);
await mp.locator('.mbar [data-rail-open]').click();
await mp.waitForTimeout(400);
check('кнопка меню выдвигает рельсу с подписями', (await mp.locator('.rail').boundingBox()).x === 0 && (await mp.locator('.rail__t').first().evaluate((e) => getComputedStyle(e).opacity)) === '1');
await mp.screenshot({ path: `${SHOTS}/10.1-rail-390.png` });
await mp.locator('.scrim').click({ position: { x: 360, y: 400 } });
await mp.waitForTimeout(400);
check('щелчок по фону закрывает меню', (await mp.locator('.rail').boundingBox()).x < -200);
check('плашки настроек нет, в строке пути кнопка «Настройки», кнопка колонки — в верхней строке', await mp.locator('.setp').count() === 0 && await mp.locator('.pathbar [data-settings-open]').isVisible() && await mp.locator('.pathbar [data-side-toggle]').isHidden());
await mp.locator('.pathbar [data-settings-open]').click();
const sb = await mp.locator('#item-settings').boundingBox();
check('окно настроек на телефоне в ширину экрана, поля в одну колонку', sb.x >= 0 && sb.x + sb.width <= 390 && await mp.evaluate(() => getComputedStyle(document.querySelector('#item-settings .sets')).gridTemplateColumns.split(' ').length === 1));
await mp.screenshot({ path: `${SHOTS}/10.1-settings-390.png` });
await mp.locator('#item-settings [data-settings-close]').click();
check('колонка на телефоне закрыта по умолчанию', await mp.locator('.rcol').isHidden());
await mp.locator('.mbar [data-side-toggle]').click();
const full = await mp.locator('.rcol').boundingBox();
check('кнопка в верхней строке открывает колонку на весь экран', full.width === 390 && full.x === 0);
await mp.screenshot({ path: `${SHOTS}/10.1-rcol-390.png` });
await mp.locator('[data-side-close]').click();
check('крестик закрывает колонку', await mp.locator('.rcol').isHidden());

check('консоль без ошибок', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
summary();
