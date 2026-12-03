// Сценарий в headless Chrome: шаг К1. Окно «Настройки проекта»: переключатели «Обсуждения» и «Файлы» (по умолчанию выключены, «Обсуждения»
// перед «Файлами», сохраняются на сервере и переживают перезагрузку); вкладка «Файлы» проекта в конце ряда (появляется и прячется без
// перезагрузки, выключение на самой вкладке уводит на «Задачи»); список файлов (значок и миниатюра, источник со ссылкой, размер и дата,
// пустое состояние, сортировка по дате); страница задачи без вкладки «Обсуждение», пока оно выключено; замеры каркаса (20 / 75.3 / 130 на 1440
// и 1920, на 390 — 72 и 126), три темы, ширины 1440 и 390, правая колонка проекта открывается, загрузка нескольких файлов кнопкой «Выбрать файлы»,
// удаление файла и «Удалить все файлы в проекте» с подтверждением, превью 48 px (и на вкладке «Файлы» задачи), консоль без ошибок.
// Запуск: node tools/stand/browser-project-files.mjs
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
const word = [...String(Date.now())].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const G = (await s.api('/groups')).data[0].id;
const P = (await s.api('/projects', { method: 'POST', body: { title: `Файлы проекта ${word}`, group_id: G } })).data;
const E = (await s.api('/projects', { method: 'POST', body: { title: `Пустой ${word}`, group_id: G } })).data;
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const task = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir.id, title: `Задача с файлами ${word}` } })).data;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const upload = async (nodeId, name, type, bytes) => {
  const form = new FormData();
  form.set('node_id', String(nodeId));
  form.set('file', new Blob([bytes], { type }), name);
  return (await s.api('/files', { method: 'POST', form })).data;
};
await upload(task.id, `снимок ${word}.png`, 'image/png', png);
await upload(task.id, `договор ${word}.pdf`, 'application/pdf', '%PDF-1.4 x');
await upload(P.id, `общий ${word}.txt`, 'text/plain', 'проект');

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const theme = (name) => ctx.addCookies([{ name: 'office_theme', value: name, url: BASE }]);
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !/status of 40[34]|Failed to load resource/.test(m.text())) errors.push(m.text()); });
await page.goto(`${BASE}/wp-login.php`);
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await Promise.all([page.waitForURL((u) => !u.pathname.includes('wp-login')), page.click('#wp-submit')]);
const open = async (path) => { await page.goto(`${BASE}${path}`); await page.waitForLoadState('networkidle'); };
const settings = async () => {
  await page.locator('[data-settings-open], [aria-label="Настройки проекта"]').first().click();
  await page.waitForSelector('#item-settings[open]');
};
const closeSettings = async () => { await page.locator('[data-settings-close]').first().click(); await page.waitForSelector('#item-settings:not([open])', { state: 'attached' }); };
const tabHidden = () => page.locator('[data-main-tab="files"]').evaluate((a) => a.hidden);

console.log('Настройки: по умолчанию выключено');
await open(`/project/${P.id}/`);
check('вкладки «Файлы» в ряду нет (скрыта)', await tabHidden());
await settings();
const boxes = await page.locator('#item-settings [data-set-ptab]').evaluateAll((els) => els.map((e) => ({ key: e.dataset.setPtab, checked: e.checked })));
check('два переключателя: «Обсуждения» перед «Файлами», оба выключены', JSON.stringify(boxes) === JSON.stringify([{ key: 'talk', checked: false }, { key: 'files', checked: false }]), boxes);
const labels = await page.locator('#item-settings .sets__blocks:first-of-type .sets__ck').allInnerTexts();
check('в списке вкладок и страниц они в самом конце', /Обсуждения/.test(labels.at(-2)) && /Файлы/.test(labels.at(-1)), labels);
await page.screenshot({ path: `${SHOTS}/pfiles-settings-off.png` });

console.log('Включение «Файлов»');
await page.locator('#item-settings [data-set-ptab="files"]').check();
await page.waitForFunction(() => !document.querySelector('[data-main-tab="files"]').hidden);
check('вкладка «Файлы» появилась без перезагрузки', !(await tabHidden()));
check('и она последняя в ряду', await page.locator('.navg__t .navg__a:not([hidden])').last().getAttribute('data-main-tab') === 'files');
check('настройка записана на сервере', (await s.api(`/projects/${P.id}/tree`)).data.project.tabs.files === true);
await closeSettings();
await open(`/project/${P.id}/`);
check('после перезагрузки вкладка на месте', !(await tabHidden()));
await settings();
check('и переключатель включён', await page.locator('#item-settings [data-set-ptab="files"]').isChecked() && !(await page.locator('#item-settings [data-set-ptab="talk"]').isChecked()));
await closeSettings();

console.log('Вкладка «Файлы»');
await page.locator('[data-main-tab="files"]').click();
await page.waitForURL(`**/project/${P.id}/files/`);
await page.waitForLoadState('networkidle');
check('адрес и заголовок', (await page.locator('h1').innerText()).includes('Файлы проекта') && (await page.title()).startsWith('Файлы:'));
check('вкладка «Файлы» текущая', (await page.locator('[data-main-tab="files"]').getAttribute('aria-current')) === 'page');
const rows = page.locator('[data-pfiles-list] .file');
check('три файла в списке', (await rows.count()) === 3);
check('подпись «Файлов в проекте: 3»', (await page.locator('[data-pfiles-label]').innerText()) === 'Файлов в проекте: 3');
check('у картинки миниатюра, у остальных значок', (await page.locator('[data-pfiles-list] .file__icon img').count()) === 1 && (await page.locator('[data-pfiles-list] .file__icon svg').count()) === 2);
const first = await rows.first().innerText();
check('новые сверху: первым идёт файл проекта', first.includes('общий') && first.includes('Проект'), first);
const src = rows.filter({ hasText: 'договор' }).locator('[data-file-source]');
check('источник — ссылка на задачу', (await src.getAttribute('href')).endsWith(`/task/${task.id}/`) && (await src.innerText()) === `Задача с файлами ${word}`);
check('размер и дата в строке', /\d+ (Б|КБ)/.test(await rows.first().locator('.file__meta').innerText()));
check('имя файла — ссылка на файл в новой вкладке', (await rows.first().locator('.file__name').getAttribute('href')).includes('/file/') && (await rows.first().locator('.file__name').getAttribute('target')) === '_blank');
check('кнопки «Скачать» и «Удалить файл» есть', (await rows.first().locator('a[download]').count()) === 1 && (await rows.first().locator('[data-file-delete]').count()) === 1);
const thumb = await rows.filter({ hasText: 'снимок' }).locator('.file__icon').boundingBox();
check('превью 48 px (в 1,5 раза больше прежних 32)', Math.round(thumb.width) === 48 && Math.round(thumb.height) === 48, thumb);
check('пустого состояния нет', await page.locator('[data-pfiles-empty]').isHidden());
await page.locator('[data-pfiles-sort]').click();
check('сортировка: сначала старые', (await rows.first().innerText()).includes('снимок') && (await page.locator('[data-pfiles-sort-label]').innerText()) === 'Сначала старые');
await page.locator('[data-pfiles-sort]').click();
check('и обратно: сначала новые', (await rows.first().innerText()).includes('общий'));
await Promise.all([page.waitForURL(`**/task/${task.id}/`), src.click()]);
check('клик по источнику открывает задачу', true);
await page.goBack();
await page.waitForLoadState('networkidle');

console.log('Замеры и темы');
for (const name of ['light', 'dark', 'cool']) {
  await theme(name);
  for (const w of [1440, 1920, 390]) {
    await page.setViewportSize({ width: w, height: 900 });
    await open(`/project/${P.id}/files/`);
    const top = await page.evaluate(() => ['.crumbs', 'h1', '.navg'].map((q) => Math.round(document.querySelector(q).getBoundingClientRect().top * 10) / 10));
    check(`${name} ${w}: каркас как у других вкладок`, w === 390 ? top[0] === 72 && top[1] === 126 : top[0] === 20 && top[1] === 75.3 && top[2] === 130, JSON.stringify(top));
    check(`${name} ${w}: горизонтальной прокрутки нет`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    const box = await page.locator('[data-pfiles-list] .file').first().boundingBox();
    check(`${name} ${w}: строка файла в окне`, box && box.x >= 0 && box.x + box.width <= w + 1, JSON.stringify(box));
    if (w !== 1920) await page.screenshot({ path: `${SHOTS}/pfiles-${name}-${w}.png` });
  }
}
await theme('light');
await page.setViewportSize({ width: 1440, height: 1000 });

console.log('Пустой проект');
await s.api(`/nodes/${E.id}`, { method: 'PATCH', body: { tabs: { files: true } } });
await open(`/project/${E.id}/files/`);
check('пустое состояние с подсказкой', (await page.locator('[data-pfiles-empty]').isVisible()) && (await page.locator('[data-pfiles-label]').innerText()) === 'Файлов пока нет' && (await page.locator('[data-pfiles-sort]').isHidden()));
await page.screenshot({ path: `${SHOTS}/pfiles-empty.png` });

console.log('Выключение на самой вкладке');
await open(`/project/${P.id}/files/`);
await settings();
await page.locator('#item-settings [data-set-ptab="files"]').uncheck();
await page.waitForURL(`**/project/${P.id}/`);
check('выключили «Файлы» на вкладке — уход на «Задачи»', true);
check('вкладки в ряду нет', await tabHidden());
const direct = await page.goto(`${BASE}/project/${P.id}/files/`);
check('прямой адрес при выключенной настройке ведёт на «Задачи»', page.url().endsWith(`/project/${P.id}/`) && direct.status() === 200, page.url());

console.log('«Обсуждения»');
await open(`/task/${task.id}/`);
check('по умолчанию на странице задачи нет вкладки «Обсуждение» (выключено в проекте), «Файлов» задачи нет вовсе', (await page.locator('[data-task-tabs] [data-v="talk"]').count()) === 0 && (await page.locator('[data-task-tabs] [data-v="files"]').count()) === 0 && (await page.locator('#files').count()) === 0 && (await page.locator('#talk').count()) === 0);
await page.evaluate(() => sessionStorage.setItem('office-task-view', 'talk'));
await open(`/task/${task.id}/`);
check('запомненная вкладка «talk» открывает посты, а не пустоту', (await page.locator('.shell').getAttribute('data-view')) === 'posts' && (await page.locator('[data-task-tabs] [data-v="posts"]').getAttribute('aria-current')) === 'true');
await page.screenshot({ path: `${SHOTS}/pfiles-task-off.png` });
await open(`/project/${P.id}/`);
await settings();
await page.locator('#item-settings [data-set-ptab="talk"]').check();
await page.waitForFunction(() => true);
await page.waitForTimeout(400);
check('переключатель записан на сервере', (await s.api(`/projects/${P.id}/tree`)).data.project.tabs.talk === true);
await closeSettings();
await open(`/task/${task.id}/`);
check('включили «Обсуждения» — на странице задачи вкладка «Обсуждение» после «Постов», «Файлов» по-прежнему нет', JSON.stringify(await page.locator('[data-task-tabs] [data-v]').evaluateAll((els) => els.map((e) => e.dataset.v))) === JSON.stringify(['posts', 'talk', 'cal', 'check', 'subs']));
await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { tabs: { files: true } } });
await open(`/task/${task.id}/`);
check('включили «Файлы» проекта — на странице задачи вкладок «Файлы» задачи нет, «Файлы» проекта — ссылка в плашке, блока файлов нет', JSON.stringify(await page.locator('[data-task-tabs] [data-v]').evaluateAll((els) => els.map((e) => e.dataset.v))) === JSON.stringify(['posts', 'talk', 'cal', 'check', 'subs']) && (await page.locator('[data-task-tabs] > a[data-main-tab="files"]').count()) === 1 && (await page.locator('#files, [data-files]').count()) === 0);
await page.locator('[data-task-tabs] [data-v="talk"]').click();
check('вкладка открывается, форма комментария на месте', (await page.locator('#talk').isVisible()) && (await page.locator('[data-talk-compose]').count()) === 1);
await page.screenshot({ path: `${SHOTS}/pfiles-task-on.png` });

console.log('Правая колонка, загрузка и удаление');
await page.setViewportSize({ width: 1440, height: 1000 });
await open(`/project/${E.id}/files/`);
const rcol = page.locator('#rcol');
const wasOpen = await rcol.isVisible();
await page.locator('[data-side-toggle]:visible').first().click();
await page.waitForTimeout(300);
check('кнопка колонки её переключает', (await rcol.isVisible()) !== wasOpen);
if (!(await rcol.isVisible())) await page.locator('[data-side-toggle]:visible').first().click();
await page.waitForTimeout(300);
check('колонка открыта: «Сегодня» или чек-лист проекта на месте', (await rcol.isVisible()) && (await rcol.locator('.block').count()) > 0, await rcol.locator('.block').count());
await page.screenshot({ path: `${SHOTS}/pfiles-side.png` });
await page.locator('[data-side-toggle]:visible').first().click();
await page.waitForTimeout(300);
check('и закрывается обратно', !(await rcol.isVisible()));
await page.locator('[data-side-toggle]:visible').first().click();
await page.waitForTimeout(300);
check('кнопка «Выбрать файлы» с плюсом в плашке', (await page.locator('.navg__f [data-file-pick] svg').count()) === 1 && (await page.locator('.navg__f [data-file-pick]').innerText()).includes('Выбрать файлы'));
check('зона «Перетащи файлы сюда» на месте', (await page.locator('[data-drop]').isVisible()));
const mk = (name, type, body) => ({ name, mimeType: type, buffer: Buffer.isBuffer(body) ? body : Buffer.from(body) });
await page.setInputFiles('[data-file-input]', [mk('первый.txt', 'text/plain', 'один'), mk('второй.pdf', 'application/pdf', '%PDF-1.4 x'), mk('третий.png', 'image/png', png)]);
await page.waitForFunction(() => document.querySelectorAll('[data-pfiles-list] .file').length === 3);
check('загружено три файла за раз', (await page.locator('[data-pfiles-list] .file').count()) === 3 && (await page.locator('[data-pfiles-label]').innerText()) === 'Файлов в проекте: 3');
check('у загруженных источник «Проект», пустого состояния нет', (await page.locator('[data-pfiles-list] [data-file-source]').count()) === 3 && (await page.locator('[data-pfiles-empty]').isHidden()));
check('кнопки сортировки и «Удалить все файлы в проекте» появились', (await page.locator('[data-pfiles-sort]').isVisible()) && (await page.locator('[data-pfiles-clear]').isVisible()));
check('на сервере три файла проекта', (await s.api(`/projects/${E.id}/files`)).data.length === 3);
await page.screenshot({ path: `${SHOTS}/pfiles-uploaded.png` });
const one = page.locator('[data-pfiles-list] .file', { hasText: 'второй.pdf' });
await one.locator('[data-file-delete]').click();
check('удаление файла спрашивает подтверждение с названием', (await page.locator('.dialog').last().innerText()).includes('второй.pdf'));
await page.locator('.dialog button', { hasText: 'Отменить' }).last().click();
check('«Отменить» — файл на месте', (await page.locator('[data-pfiles-list] .file').count()) === 3);
await one.locator('[data-file-delete]').click();
await page.locator('.dialog button.btn--danger', { hasText: 'Удалить' }).last().click();
await page.waitForFunction(() => document.querySelectorAll('[data-pfiles-list] .file').length === 2);
check('файл удалён: два в списке и на сервере, подпись обновилась', (await s.api(`/projects/${E.id}/files`)).data.length === 2 && (await page.locator('[data-pfiles-label]').innerText()) === 'Файлов в проекте: 2');
await page.locator('[data-pfiles-clear]').click();
const dlg = await page.locator('.dialog').last().innerText();
check('«Удалить все» спрашивает подтверждение с числом файлов', dlg.includes('Удалить все файлы в проекте?') && dlg.includes('(2)'), dlg);
await page.locator('.dialog button', { hasText: 'Отменить' }).last().click();
check('«Отменить» — два файла на месте', (await page.locator('[data-pfiles-list] .file').count()) === 2);
await page.locator('[data-pfiles-clear]').click();
await page.locator('.dialog button.btn--danger', { hasText: 'Удалить все файлы' }).last().click();
await page.waitForFunction(() => document.querySelectorAll('[data-pfiles-list] .file').length === 0);
check('всё удалено: список пуст, подсказка видна, кнопки спрятаны', (await s.api(`/projects/${E.id}/files`)).data.length === 0 && (await page.locator('[data-pfiles-empty]').isVisible()) && (await page.locator('[data-pfiles-clear]').isHidden()) && (await page.locator('[data-pfiles-label]').innerText()) === 'Файлов пока нет');
await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { tabs: { files: true } } });
await page.setViewportSize({ width: 390, height: 900 });
await open(`/project/${P.id}/files/`);
check('390: плашка с кнопками и список в окне, без горизонтальной прокрутки', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
await page.screenshot({ path: `${SHOTS}/pfiles-390-actions.png` });
await page.setViewportSize({ width: 1440, height: 1000 });

// ---- шаг К1в: одинаковые вкладки «Файлы» задачи и проекта, выбор файлов, массовое удаление ----
console.log('Выбор файлов и массовое удаление (проект и задача)');
const S = (await s.api('/projects', { method: 'POST', body: { title: `Выбор файлов ${word}`, group_id: G } })).data;
await s.api(`/nodes/${S.id}`, { method: 'PATCH', body: { tabs: { files: true } } });
const sdir = (await s.api(`/projects/${S.id}/tree`)).data.directions[0];
const stask = (await s.api('/nodes', { method: 'POST', body: { parent_id: sdir.id, title: `Задача выбора ${word}` } })).data;
const seed = async () => {
  await upload(stask.id, `альфа ${word}.png`, 'image/png', png);
  await upload(stask.id, `бета ${word}.pdf`, 'application/pdf', '%PDF-1.4 x');
  await upload(S.id, `гамма ${word}.txt`, 'text/plain', 'проект');
};
await seed();
const selected = (list) => page.locator(`${list} [data-file-select]:checked`).count();
const geom = async (rowSel, boxSel) => page.evaluate(([a, b]) => {
  const f = document.querySelector(a).getBoundingClientRect();
  const c = document.querySelector(b).getBoundingClientRect();
  return { fileW: Math.round(f.width), boxW: Math.round(c.width), fileL: Math.round(f.left), boxL: Math.round(c.left) };
}, [rowSel, boxSel]);

for (const kind of ['project']) {
  const T = kind === 'project'
    ? { list: '[data-pfiles-list]', url: `/project/${S.id}/files/`, clear: '[data-pfiles-clear]', clearText: 'Удалить все файлы в проекте', label: '[data-pfiles-label]', labelText: (n) => `Файлов в проекте: ${n}` }
    : { list: '[data-files-list]', url: `/task/${stask.id}/#files`, clear: '[data-files-clear]', clearText: 'Удалить все файлы в задаче', label: '[data-files-label]', labelText: (n) => `Все файлы задачи: ${n}` };
  console.log(kind === 'project' ? 'Проект' : 'Задача');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open(T.url);
  const rows = page.locator(`${T.list} .file`);
  const n0 = await rows.count();
  check('у каждой карточки чекбокс с меткой «Выбрать файл «название»»', n0 === (kind === 'project' ? 3 : 2) && (await page.locator(`${T.list} [data-file-select]`).evaluateAll((els) => els.every((e) => /^Выбрать файл «.+»$/.test(e.getAttribute('aria-label'))))), n0);
  const g = await geom(`${T.list} .file`, kind === 'project' ? '.pfiles' : '.tbody');
  check('карточка на всю ширину контентной колонки', Math.abs(g.fileW - g.boxW) <= 1 && g.fileL === g.boxL, g);
  check('кнопки «Удалить файлы» нет, пока ничего не отмечено', await page.locator('[data-files-delete-selected]:visible').count() === 0);
  check(`кнопка «${T.clearText}» видна`, (await page.locator(`${T.clear}:visible`).innerText()).trim() === T.clearText);
  const first = page.locator(`${T.list} .file`).first().locator('[data-file-select]');
  await first.focus();
  await page.keyboard.press('Space');
  check('Space по чекбоксу отмечает файл, карточка выделена', (await selected(T.list)) === 1 && (await page.locator(`${T.list} .file.is-selected`).count()) === 1);
  const delSel = page.locator('[data-files-delete-selected]:visible');
  check('появилась «Удалить файлы (1)» рядом с остальными кнопками', (await delSel.innerText()).trim() === 'Удалить файлы (1)' && (await page.locator(`.navg__f [data-files-delete-selected]`).count()) === 1);
  const settled = async (loc) => loc.evaluate(async (e) => { await Promise.all(e.getAnimations().map((a) => a.finished.catch(() => {}))); return getComputedStyle(e).backgroundColor; });
  const bgOn = await settled(page.locator(`${T.list} .file.is-selected`).first());
  const bgOff = await settled(page.locator(`${T.list} .file:not(.is-selected)`).first());
  check('выделение заметно: фон отмеченной карточки другой', bgOn !== bgOff, [bgOn, bgOff]);
  const all = page.locator('[data-files-all]');
  check('«Выбрать все» в промежуточном состоянии', await all.evaluate((e) => e.indeterminate));
  await all.check();
  check('«Выбрать все» отмечает все', (await selected(T.list)) === n0 && (await delSel.innerText()).trim() === `Удалить файлы (${n0})`);
  await all.uncheck();
  check('снятие «Выбрать все» убирает выбор и прячет кнопку', (await selected(T.list)) === 0 && (await page.locator('[data-files-delete-selected]:visible').count()) === 0);
  await page.locator(`${T.list} .file`).first().locator('[data-file-select]').check();
  check('чекбокс не трогает «Скачать» и ссылку на файл', (await page.locator(`${T.list} .file`).first().locator('a[download]').getAttribute('href')).includes('/file/'));
  await page.screenshot({ path: `${SHOTS}/files-select-${kind}.png` });
  // Подтверждение, отмена, удаление.
  await delSel.focus();
  await page.keyboard.press('Enter');
  const dtext = await page.locator('.dialog').last().innerText();
  check('подтверждение: действие и число файлов', dtext.includes('Удалить выбранные файлы (1)?') && dtext.includes(kind === 'project' ? 'из проекта' : 'из задачи'), dtext);
  await page.locator('.dialog button', { hasText: 'Отменить' }).last().click();
  check('«Отменить»: файлы и выбор на месте', (await rows.count()) === n0 && (await selected(T.list)) === 1);
  const k = n0 - 1;
  for (let i = 1; i < k; i += 1) await page.locator(`${T.list} .file`).nth(i).locator('[data-file-select]').check();
  let calls = 0;
  page.on('request', (rq) => { if (/bulk-delete|\/files\/\d+$/.test(rq.url()) && rq.method() !== 'GET') calls += 1; });
  await delSel.click();
  await page.locator('.dialog button.btn--danger', { hasText: `Удалить файлы (${k})` }).last().click();
  await page.waitForFunction(([sel, want]) => document.querySelectorAll(`${sel} .file`).length === want, [T.list, n0 - k]);
  await page.waitForTimeout(200);
  const left = n0 - k;
  check('удалено выбранными за один запрос', calls === 1, calls);
  check('список, счётчик «Файлов: N» обновились, выбор сброшен, кнопка спрятана', (await rows.count()) === left && (await page.locator(T.label).innerText()) === T.labelText(left) && (await selected(T.list)) === 0 && (await page.locator('[data-files-delete-selected]:visible').count()) === 0);
  check('фокус вернулся на разумный элемент (чекбокс оставшегося файла)', await page.evaluate(() => document.activeElement?.matches('[data-file-select]')), await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80)));
  if (kind === 'task') check('счётчик на вкладке «Файлы» обновился', (await page.locator('[data-tab-count="files"]').innerText()) === String(left));
  check('«Выбрать все» спрятано, когда файл один', await page.locator('[data-files-all-row]:visible').count() === 0);
  // Удалить все.
  await page.locator(T.clear).click();
  const ctext = await page.locator('.dialog').last().innerText();
  check('«Удалить все»: подтверждение с числом файлов', ctext.includes(`(${left})`) && (kind === 'task' ? ctext.includes(`Задача выбора ${word}`) : ctext.includes('Удалить все файлы в проекте?')), ctext);
  await page.locator('.dialog button', { hasText: 'Отменить' }).last().click();
  check('«Отменить»: файл на месте', (await rows.count()) === left);
  await page.locator(T.clear).click();
  await page.locator('.dialog button.btn--danger', { hasText: 'Удалить все файлы' }).last().click();
  await page.waitForFunction((sel) => document.querySelectorAll(`${sel} .file`).length === 0, T.list);
  check('пусто: надпись «Файлов пока нет», кнопка «Удалить все» спрятана', (await page.locator(T.label).innerText()) === 'Файлов пока нет' && (await page.locator(`${T.clear}:visible`).count()) === 0);
  if (kind === 'task') check('в задаче на сервере файлов нет', (await s.api(`/nodes/${stask.id}/files`)).data.length === 0);
  if (kind === 'project') check('в проекте на сервере остался ноль показанных файлов', (await s.api(`/projects/${S.id}/files`)).data.length === 0);
  await seed();
}

console.log('Темы и телефон');
for (const name of ['light', 'dark', 'cold']) {
  await theme(name);
  for (const url of [`/project/${S.id}/files/`]) {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await open(url);
    await page.locator('.file [data-file-select]').first().check();
    await page.waitForTimeout(400);
    const probe = await page.evaluate(() => {
      const on = document.querySelector('.file.is-selected');
      const off = document.querySelector('.file:not(.is-selected)');
      return { on: getComputedStyle(on).backgroundColor, off: getComputedStyle(off).backgroundColor, hasTransform: getComputedStyle(on).transform };
    });
    check(`${name}: выделение отличается от обычной карточки, без смещения`, probe.on !== probe.off && probe.hasTransform === 'none', probe);
    await page.screenshot({ path: `${SHOTS}/files-${name}-${url.includes('project') ? 'project' : 'task'}.png` });
  }
}
await theme('light');
await page.setViewportSize({ width: 390, height: 900 });
for (const url of [`/project/${S.id}/files/`]) {
  await open(url);
  await page.locator('.file [data-file-select]').first().check();
  await page.locator('.file [data-file-select]').nth(1).check();
  await page.waitForTimeout(400);
  const m = await page.evaluate(() => {
    const f = document.querySelector('.file').getBoundingClientRect();
    const btn = document.querySelector('[data-files-delete-selected]').getBoundingClientRect();
    return { scroll: document.documentElement.scrollWidth <= window.innerWidth + 1, fits: f.right <= window.innerWidth && f.left >= 0, btn: btn.width > 0 && btn.right <= window.innerWidth };
  });
  check(`390 ${url.includes('project') ? 'проект' : 'задача'}: без горизонтальной прокрутки, карточка и кнопка «Удалить файлы» в окне`, m.scroll && m.fits && m.btn, m);
  await page.screenshot({ path: `${SHOTS}/files-390-${url.includes('project') ? 'project' : 'task'}.png` });
}
await page.setViewportSize({ width: 1440, height: 1000 });

check('консоль без ошибок', errors.length === 0, errors.slice(0, 3));
await browser.close();
summary();
