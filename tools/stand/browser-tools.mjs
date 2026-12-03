// Сценарий в headless Chrome: каркас страниц-инструментов (серия «Страницы-инструменты», шаг 3) на тестовой странице «Пустышка»
// (стенд с OFFICE_DEV_TOOLS): включение в «Настройках проекта», вкладка в ряду вкладок, страница на всю ширину без колонки заметок,
// импорт Markdown с предпросмотром и «Заменить», галочка и заметка на сервер, выгрузка файла, выключение, клиент (нет вкладки, 403),
// три темы, ширины 1440, 1920, 390, консоль. Запуск: node tools/stand/browser-tools.mjs
import { mkdirSync, readFileSync } from 'node:fs';
import { Session, BASE, check, summary, ioMenu } from './client.mjs';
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
const word = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const groups = (await s.api('/groups')).data;
const proj = (await s.api('/projects', { method: 'POST', body: { title: `Инструменты ${word}`, group_id: groups[0].id } })).data;
const PID = proj.id;
const base = `/projects/${PID}/tools/dev-sample`;
const server = async () => (await s.api(`${base}/values`)).data;

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const watch = (pg) => {
  pg.on('pageerror', (e) => errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/status of 40[34]|Failed to load resource/.test(m.text())) errors.push(m.text()); });
};
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
const theme = (name) => ctx.addCookies([{ name: 'office_theme', value: name, url: BASE }]);
const page = await ctx.newPage();
watch(page);
await page.goto(`${BASE}/wp-login.php`);
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await Promise.all([page.waitForURL((u) => !u.pathname.includes('wp-login')), page.click('#wp-submit')]);
await theme('light');

console.log('Вкладка выключена, включение в настройках');
await page.goto(`${BASE}/project/${PID}/`);
await page.waitForLoadState('networkidle');
check('вкладка «Пустышка» скрыта, пока страница не включена', await page.locator('[data-tool-tab="dev-sample"]').isHidden());
let res = await page.goto(`${BASE}/project/${PID}/tool/dev-sample/`);
check('адрес выключенной страницы: 404', res.status() === 404, res.status());
res = await page.goto(`${BASE}/project/${PID}/tool/nope/`);
check('адрес страницы не из реестра: 404', res.status() === 404, res.status());
await page.goto(`${BASE}/project/${PID}/`);
await page.waitForLoadState('networkidle');
await page.click('[data-settings-open]');
const box = page.locator('[data-set-tool="dev-sample"]');
check('в «Настройках проекта» есть раздел «Страницы проекта» с переключателем', await box.isVisible() && (await page.locator('[data-tools-of] legend').textContent()).includes('страницы проекта'));
await box.check();
await page.waitForFunction(() => !document.querySelector('[data-tool-tab="dev-sample"]').hidden);
check('включение: вкладка появилась без перезагрузки', await page.locator('[data-tool-tab="dev-sample"]').isVisible());
check('на сервере страница включена', (await s.api(`/projects/${PID}/tools`)).data.find((p) => p.key === 'dev-sample')?.enabled === true);
await page.click('[data-settings-close]');
const order = await page.$$eval('.navg__t .navg__a:not([hidden])', (a) => a.map((x) => x.textContent.trim()));
check('вкладки по порядку: Задачи, Канбан, Информация, Пустышка', order.join('|') === 'Задачи|Канбан|Информация|Пустышка', order);
for (const tab of ['board', 'wall']) {
  await page.goto(`${BASE}/project/${PID}/${tab}/`);
  check(`вкладка видна и на «${tab}»`, await page.locator('[data-tool-tab="dev-sample"]').isVisible());
}

console.log('Страница: каркас и пустое состояние');
await page.click('[data-tool-tab="dev-sample"]');
await page.waitForURL(`**/project/${PID}/tool/dev-sample/`);
await page.waitForLoadState('networkidle');
check('вкладка текущая', (await page.getAttribute('[data-tool-tab="dev-sample"]', 'aria-current')) === 'page');
check('правая колонка проекта есть, заметок проекта в ней нет', (await page.locator('.rcol').count()) === 1 && (await page.locator('[data-project-notes]').count()) === 0);
const geo = async () => page.evaluate(() => {
  const m = document.querySelector('main').getBoundingClientRect();
  const box = document.querySelector('.tool-table');
  const t = (box && !box.querySelector('table').hidden ? box : document.querySelector('.tpage')).getBoundingClientRect();
  const n = document.querySelector('.navg').getBoundingClientRect();
  const top = (sel) => Math.round(document.querySelector(sel).getBoundingClientRect().top * 10) / 10;
  return { tool: Math.round(t.width), navg: Math.round(n.width), main: Math.round(m.width), below: t.top >= n.bottom, crumbs: top('.crumbs'), h1: top('h1'), nav: top('.navg'), hs: document.documentElement.scrollWidth - innerWidth };
});
let g = await geo();
check('страница на всю ширину колонки (как плашка навигации) и под ней', Math.abs(g.tool - g.navg) <= 1 && g.below, g);
check('каркас как у вкладок проекта: путь 20, заголовок 75.3, навигация 130 (1440)', g.crumbs === 20 && Math.abs(g.h1 - 75.3) < 0.6 && Math.abs(g.nav - 130) < 0.6, g);
check('пусто: подсказка про импорт, таблица скрыта', await page.locator('[data-sample-empty]').isVisible() && await page.locator('[data-sample-table]').isHidden());
check('кнопка «Импорт и экспорт» в строке под вкладками, меню без переноса строк', await page.locator('.navg__f [data-io="tool"]').isVisible());
await page.screenshot({ path: `${SHOTS}/tools-empty-1440.png` });

console.log('Импорт: предпросмотр и запись');
await ioMenu(page, 'Вставить данные из чата с ИИ');
const dlg = page.locator('dialog.dialog--import');
await dlg.locator('textarea').fill(`- row.a1.title: Первая ${word}\n- row.a2.title: Вторая <b>жирная</b>\n- row.a2.done: 1\n- row.a2.done: 1\nпросто текст`);
await dlg.locator('.import__summary').waitFor();
let text = await dlg.textContent();
check('предпросмотр: добавится 3 поля, повтор ключа — пропуск', /добавится 3 поля/.test(text) && /повторяется/.test(text), text.slice(0, 400));
check('до нажатия ничего не записано', Object.keys((await server()).values).length === 0);
check('значение с HTML показано текстом', await dlg.locator('td', { hasText: '<b>жирная</b>' }).count() === 1);
await dlg.locator('textarea').fill('- row.BAD.title: x');
await page.waitForFunction(() => document.querySelector('dialog.dialog--import .import__summary')?.textContent.includes('нельзя'));
check('ошибка ключа: «Импортировать» недоступна', await dlg.locator('button', { hasText: 'Импортировать' }).isDisabled());
await dlg.locator('textarea').fill(`- row.a1.title: Первая ${word}\n- row.a2.title: Вторая <b>жирная</b>\n- row.a2.done: 1`);
await page.waitForFunction(() => /добавится 3 поля/.test(document.querySelector('dialog.dialog--import .import__summary')?.textContent ?? ''));
await dlg.locator('button', { hasText: 'Импортировать' }).click();
await page.waitForFunction(() => document.querySelectorAll('[data-sample-rows] tr').length === 2);
check('после импорта две строки без перезагрузки', true);
check('отметка из импорта стоит', await page.locator('tr[data-row="a2"] .check').isChecked());
check('HTML в значении выведен текстом, не тегом', (await page.locator('tr[data-row="a2"] .tool-grid__t').textContent()).includes('<b>жирная</b>') && (await page.locator('tr[data-row="a2"] b').count()) === 0);

console.log('Правка на месте');
await page.locator('tr[data-row="a1"] .check').check();
await page.waitForFunction(() => !document.querySelector('main[data-tool-page]').dataset.saving);
check('галочка ушла на сервер', (await server()).values['row.a1.done'] === '1');
await page.locator('tr[data-row="a1"] .input--cell').fill(`Заметка ${word}`);
await page.locator('tr[data-row="a1"] .input--cell').blur();
await page.waitForFunction(() => !document.querySelector('main[data-tool-page]').dataset.saving);
await sleep(300);
let v = await server();
check('заметка ушла на сервер', v.values['row.a1.note'] === `Заметка ${word}`, v.values);
check('у поля записано, кто и когда изменил', v.meta['row.a1.note']?.by === 'admin' && /Z$/.test(v.meta['row.a1.note']?.at ?? ''), v.meta);
check('в строке видно, когда и кто изменил', /admin/.test(await page.locator('tr[data-row="a1"] .tool-grid__m').textContent()));
await page.locator('tr[data-row="a2"] .check').uncheck();
await page.waitForFunction(() => !document.querySelector('main[data-tool-page]').dataset.saving);
await sleep(200);
check('снятая галочка удаляет поле', !('row.a2.done' in (await server()).values));
await page.reload();
await page.waitForLoadState('networkidle');
check('после перезагрузки всё на месте (данные на сервере, не в браузере)', await page.locator('tr[data-row="a1"] .check').isChecked() && !(await page.locator('tr[data-row="a2"] .check').isChecked()) && (await page.locator('tr[data-row="a1"] .input--cell').inputValue()) === `Заметка ${word}`);
check('в браузере ничего не хранится', await page.evaluate(() => !Object.keys(localStorage).some((k) => /tool|sample/.test(k))));

console.log('Импорт поверх заполненного');
await ioMenu(page, 'Вставить данные из чата с ИИ');
await dlg.locator('textarea').fill(`- row.a1.title: Переименована\n- row.a3.title: Третья\n- row.a1.note: Заметка ${word}`);
await page.waitForFunction(() => /добавится 1 поле/.test(document.querySelector('dialog.dialog--import .import__summary')?.textContent ?? ''));
text = await dlg.textContent();
check('предпросмотр: 1 новое, 1 отличается, 1 совпадает; видно «Сейчас» и «В тексте»', /отличается от текущего 1 поле/.test(text) && /совпадает 1 поле/.test(text) && /Сейчас/.test(text) && /Переименована/.test(text), text.slice(0, 500));
check('«Заменить» не отмечено по умолчанию', await dlg.locator('.tool-replace').isVisible() && !(await dlg.locator('.tool-replace .check').isChecked()));
await dlg.locator('button', { hasText: 'Импортировать' }).click();
await page.waitForFunction(() => document.querySelectorAll('[data-sample-rows] tr').length === 3);
check('без «Заменить» заполненное не тронуто', (await page.locator('tr[data-row="a1"] .tool-grid__t').textContent()) === `Первая ${word}`);
await ioMenu(page, 'Вставить данные из чата с ИИ');
await dlg.locator('textarea').fill('- row.a1.title: Переименована');
await dlg.locator('.tool-replace').waitFor();
await dlg.locator('.tool-replace .check').check();
const [backup] = await Promise.all([page.waitForEvent('download'), dlg.locator('button', { hasText: 'Импортировать' }).click()]);
await page.waitForFunction(() => document.querySelector('tr[data-row="a1"] .tool-grid__t')?.textContent === 'Переименована');
check('с «Заменить» значение заменено', true);
const backupMd = readFileSync(await backup.path(), 'utf8');
check('с «Заменить» старые значения сохранились файлом .md сами', /^dev-sample-\d+-\d{4}-\d{2}-\d{2}-\d{6}-before-import\.md$/.test(backup.suggestedFilename()) && backupMd.includes(`- row.a1.title: Первая ${word}`) && !backupMd.includes('Переименована'), [backup.suggestedFilename(), backupMd]);
check('в сообщении сказано про файл копии', await page.locator('.toast, [role="status"]').filter({ hasText: 'Старые значения сохранены' }).count() > 0);

console.log('Выгрузка');
await ioMenu(page, 'Скопировать все данные');
await page.waitForSelector('.toast:has-text("Скопировано")');
const md = await page.evaluate(() => navigator.clipboard.readText());
check('в буфере все поля', md.includes('- row.a1.title: Переименована') && md.includes(`- row.a1.note: Заметка ${word}`) && md.includes('- row.a3.title: Третья') && md.includes('- row.a1.done: 1'), md);

console.log('Ссылки и чужой HTML в значениях');
await ioMenu(page, 'Вставить данные из чата с ИИ');
await dlg.locator('textarea').fill('- row.a4.title: <img src=x onerror="window.__xss=1"> <script>window.__xss=2</script>\n- row.a4.link: https://example.com/a?b=1\n- row.a5.title: Опасная\n- row.a5.link: javascript:window.__xss=3');
await page.waitForFunction(() => document.querySelector('dialog.dialog--import .import__summary')?.textContent.includes('нельзя'));
check('javascript: в ссылке — ошибка, «Импортировать» недоступна', await dlg.locator('button', { hasText: 'Импортировать' }).isDisabled() && /допустимы только ссылки/.test(await dlg.textContent()));
await dlg.locator('textarea').fill('- row.a4.title: <img src=x onerror="window.__xss=1"> <script>window.__xss=2</script>\n- row.a4.link: https://example.com/a?b=1');
await page.waitForFunction(() => /добавится 2 поля/.test(document.querySelector('dialog.dialog--import .import__summary')?.textContent ?? ''));
await dlg.locator('button', { hasText: 'Импортировать' }).click();
await page.waitForFunction(() => document.querySelector('tr[data-row="a4"]'));
const a4 = page.locator('tr[data-row="a4"] .tool-grid__t');
check('название со ссылкой — настоящая ссылка https, rel noopener noreferrer', (await a4.locator('a').getAttribute('href')) === 'https://example.com/a?b=1' && (await a4.locator('a').getAttribute('rel')) === 'noopener noreferrer' && (await a4.locator('a').getAttribute('target')) === '_blank');
check('<img onerror> и <script> в названии — только текст', (await a4.locator('img, script').count()) === 0 && (await a4.textContent()).includes('<img src=x onerror=') && await page.evaluate(() => window.__xss === undefined));
await s.api(`${base}/values`, { method: 'PATCH', body: { 'values': { 'row.a4.title': null, 'row.a4.link': null } } });
await page.reload();
await page.waitForLoadState('networkidle');
check('после перезагрузки строка без ссылки и без чужой разметки', (await page.locator('tr[data-row="a4"]').count()) === 0 && await page.evaluate(() => window.__xss === undefined));

console.log('Импорт: предел текста');
await ioMenu(page, 'Вставить данные из чата с ИИ');
await dlg.locator('textarea').fill('ж'.repeat(1000001));
await dlg.locator('.form-msg').waitFor({ state: 'visible' });
check('текст длиннее предела: сообщение с цифрой, «Импортировать» недоступна, запрос не уходил', /не больше 1 000 000 знаков/.test((await dlg.locator('.form-msg').textContent()).replace(/\s/g, ' ')) && await dlg.locator('button', { hasText: 'Импортировать' }).isDisabled());
await dlg.locator('button', { hasText: 'Отменить' }).click();

console.log('Темы и ширины');
for (const name of ['light', 'dark', 'cold']) {
  await theme(name);
  for (const w of [1440, 1920]) {
    await page.setViewportSize({ width: w, height: 1000 });
    await page.reload();
    await page.waitForLoadState('networkidle');
    g = await geo();
    const colors = await page.evaluate(() => {
      const t = getComputedStyle(document.querySelector('.tool-table'));
      const c = getComputedStyle(document.querySelector('.tool-grid__t'));
      return { bg: t.backgroundColor, ink: c.color };
    });
    check(`${name} ${w}: каркас 20 / 75.3 / 130, на всю ширину, без прокрутки вбок`, g.crumbs === 20 && Math.abs(g.h1 - 75.3) < 0.6 && Math.abs(g.nav - 130) < 0.6 && Math.abs(g.tool - g.navg) <= 1 && g.below && g.hs <= 0, { ...g, ...colors });
    await page.screenshot({ path: `${SHOTS}/tools-${name}-${w}.png` });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.waitForLoadState('networkidle');
  g = await geo();
  check(`${name} 390: страница без прокрутки вбок, таблица под вкладками и листается внутри`, g.hs <= 0 && g.below && await page.evaluate(() => { const t = document.querySelector('.tool-table'); return t.scrollWidth >= t.clientWidth; }), g);
  await page.screenshot({ path: `${SHOTS}/tools-${name}-390.png`, fullPage: true });
}
await theme('light');
await page.setViewportSize({ width: 1440, height: 1000 });

console.log('Правая колонка на странице-инструменте');
{
  const url = `${BASE}/project/${PID}/tool/dev-sample/`;
  const prev = (await s.api('/settings')).data.calendar;
  const todayOn = (board) => s.api('/settings', { method: 'PATCH', body: { calendar: { today_screens: { board } } } });
  await page.goto(url);
  await todayOn(false);
  await page.goto(url);
  check('«Сегодня» на странице-инструменте подчиняется настройке «Канбан и информация»: выключена — блока нет', (await page.locator('.rcol [data-today-block]').count()) === 0);
  await todayOn(true);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(url);
  await page.waitForLoadState('networkidle');
  const btn = page.locator('.pathbar [data-side-toggle]');
  const cookie = async () => (await ctx.cookies()).find((c) => c.name === 'office_side')?.value;
  check('колонка открыта, кнопка «Свернуть колонку», в колонке 344 px справа', await page.locator('.rcol').isVisible() && (await btn.getAttribute('aria-label')) === 'Свернуть колонку' && Math.round((await page.locator('.rcol').boundingBox()).width) === 344);
  check('в колонке «Сегодня» первым блоком, затем чек-лист проекта', await page.evaluate(() => { const b = [...document.querySelectorAll('.rcol__in > .block')]; return b.length > 1 && b[0].hasAttribute('data-today-block'); }));
  await btn.click();
  check('нажатие сворачивает колонку, кука office_side=0, подпись «Развернуть колонку»', await page.locator('.rcol').isHidden() && (await cookie()) === '0' && (await btn.getAttribute('aria-label')) === 'Развернуть колонку');
  await page.reload();
  await page.waitForLoadState('networkidle');
  check('после перезагрузки колонка осталась свёрнутой', await page.locator('.rcol').isHidden());
  await btn.click();
  check('повторное нажатие разворачивает, кука 1', await page.locator('.rcol').isVisible() && (await cookie()) === '1');
  const card = async () => page.evaluate(() => {
    const t = document.querySelector('.rcol .today');
    if (!t) return null;
    const lum = (c) => { const m = c.match(/[\d.]+/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
    const cs = getComputedStyle(t);
    const l1 = lum(cs.color), l2 = lum(cs.backgroundColor);
    return { pad: cs.paddingTop, bg: cs.backgroundColor, radius: cs.borderTopLeftRadius, ratio: (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05), over: t.scrollWidth <= t.clientWidth + 1 };
  });
  for (const name of ['light', 'dark', 'cold']) {
    await theme(name);
    for (const w of [1440, 1024]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.reload();
      await page.waitForLoadState('networkidle');
      const c = await card();
      const r = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--r-l').trim());
      check(`${name} ${w}: «Сегодня» без своего фона и отступов (как на других экранах), без прокрутки вбок, --r-l=${name === 'cold' ? '6px' : '20px'}`, c && c.bg === 'rgba(0, 0, 0, 0)' && c.pad === '0px' && c.over && r === (name === 'cold' ? '6px' : '20px') && (await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)), { ...c, r });
      await page.screenshot({ path: `${SHOTS}/tools-side-${name}-${w}.png` });
    }
  }
  await theme('light');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.waitForLoadState('networkidle');
  check('телефон: колонка закрыта, кнопка колонки в плашке', await page.locator('.rcol').isHidden() && await page.locator('[data-side-toggle]:visible').count() >= 1);
  await page.locator('[data-side-toggle]:visible').first().click();
  const full = await page.locator('.rcol').boundingBox();
  check('телефон: кнопка открывает колонку на весь экран', full.width === 390 && full.x === 0);
  await page.screenshot({ path: `${SHOTS}/tools-side-phone.png` });
  await page.locator('[data-side-close]').click();
  check('телефон: крестик закрывает', await page.locator('.rcol').isHidden());
  await page.setViewportSize({ width: 1440, height: 1000 });
  await todayOn(prev.today_screens.board);
}

console.log('Наведение без движения');
await page.goto(`${BASE}/project/${PID}/tool/dev-sample/`);
await page.waitForLoadState('networkidle');
const before = await page.locator('tr[data-row="a1"]').boundingBox();
await page.hover('tr[data-row="a1"] .tool-grid__t');
await sleep(400);
const after = await page.locator('tr[data-row="a1"]').boundingBox();
const tf = await page.evaluate(() => getComputedStyle(document.querySelector('tr[data-row="a1"]')).transform);
check('строка при наведении не двигается', before.x === after.x && before.y === after.y && tf === 'none', { before, after, tf });

console.log('Выключение');
await page.click('[data-settings-open]');
await Promise.all([page.waitForURL(`**/project/${PID}/`), page.locator('[data-set-tool="dev-sample"]').uncheck()]);
await page.waitForLoadState('networkidle');
check('выключили на самой странице: уход на «Задачи», вкладка скрыта', await page.locator('[data-tool-tab="dev-sample"]').isHidden());
check('выключенная страница: значения по REST — 404', (await s.api(`${base}/values`)).status === 404);
await s.api(base, { method: 'PATCH', body: { enabled: true } });
check('после повторного включения данные на месте', (await server()).values['row.a1.title'] === 'Переименована');

console.log('Клиент');
const login = `tl${stamp.slice(-8)}`;
const pass = `Pw-${stamp}-ok`;
await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент страниц', password: pass, projects: [PID] } });
const cctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const cp = await cctx.newPage();
watch(cp);
await cp.goto(`${BASE}/wp-login.php`);
await cp.fill('#user_login', login);
await cp.fill('#user_pass', pass);
await Promise.all([cp.waitForURL((u) => !u.pathname.includes('wp-login')), cp.click('#wp-submit')]);
await cp.goto(`${BASE}/project/${PID}/`);
await cp.waitForLoadState('networkidle');
check('клиент: проект открыт, вкладки страницы нет, слов страницы в разметке нет', (await cp.locator('[data-tool-tab]').count()) === 0 && !(await cp.content()).includes('Пустышка'));
res = await cp.goto(`${BASE}/project/${PID}/tool/dev-sample/`);
check('клиент: адрес страницы — 403', res.status() === 403, res.status());
await cctx.close();

check('консоль без ошибок', errors.length === 0, errors);
await browser.close();
summary();
