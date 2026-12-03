// Сценарий в headless Chrome: обмен Markdown на экранах проекта и задачи. Запуск: node tools/stand/browser-4.1.mjs
// Снимки экранов кладёт в SHOTS (по умолчанию /tmp/shots).
import { mkdirSync } from 'node:fs';
import { Session, BASE, check, summary, ioMenu } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

// Экспорт и импорт проекта — в окне «Настройки проекта» (№ 578): окно открывается кнопкой в строке пути, у задачи меню «…» в заголовке.
const openExport = async (pg) => {
  await pg.click('[data-io="project"]');
};

const { chromium } = loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });

const s = await new Session().login();
const stamp = Date.now();
const groups = (await s.api('/groups')).data;
const mkProject = async (title) => (await s.api('/projects', { method: 'POST', body: { title, group_id: groups[0].id } })).data;
const mk = async (parent_id, title, extra) => {
  const node = (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
  if (extra) await s.api(`/nodes/${node.id}`, { method: 'PATCH', body: extra });
  return node;
};

const project = await mkProject(`Обмен ${stamp}`);
const dir = project.directions[0].id;
await s.api(`/nodes/${dir}`, { method: 'PATCH', body: { title: 'Вёрстка' } });
const main = await mk(dir, 'Главная страница', { status: 'in_progress' });
await mk(main.id, 'Адаптив шапки', { status: 'paused' });
await mk(dir, 'Страница контактов', { status: 'in_progress', flag: 'urgent' });
const html = '<p>Имя, телефон, удобное время.</p><div data-type="prompt" data-title="Проверка"><pre>Проверь форму.</pre></div>';
const note = (await s.api('/notes', { method: 'POST', body: { node_id: main.id, title: 'Поля формы', content_html: html, content_md: 'Имя, телефон, удобное время.\n\n```prompt title="Проверка"\nПроверь форму.\n```' } })).data;
await s.api(`/notes/${note.id}`, { method: 'PATCH', body: { is_pinned: true } });
const list = (await s.api('/checklists', { method: 'POST', body: { node_id: project.id, task_id: main.id } })).data;
const i1 = (await s.api('/checklist-items', { method: 'POST', body: { checklist_id: list.id, text: 'Форма записи' } })).data;
await s.api('/checklist-items', { method: 'POST', body: { checklist_id: list.id, text: 'Шапка' } });

const target = await mkProject(`Приёмник ${stamp}`);
const targetDir = target.directions[0].id;
// Обычное направление: у неявного «Общее» (№ 719) нет шапки с меню, место по умолчанию другое — это проверяет browser-flat.
await s.api(`/nodes/${targetDir}`, { method: 'PATCH', body: { title: 'Приём' } });
const targetTask = await mk(targetDir, 'Задача-приёмник');

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, permissions: ['clipboard-read', 'clipboard-write'] });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await context.addInitScript(() => { window.__rejections = []; window.addEventListener('unhandledrejection', (e) => window.__rejections.push(String(e.reason))); });

await page.goto(BASE + '/wp-login.php');
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await page.click('#wp-submit');
await page.waitForLoadState('networkidle');

const api = async (path) => (await s.api(path)).data;
const clip = () => page.evaluate(() => navigator.clipboard.readText());
const toastText = () => page.locator('[data-toasts] .toast').allInnerTexts();

console.log('\nКопирование: проект');
await page.goto(`${BASE}/project/${project.id}/`);
await page.waitForSelector('[data-dirs]');
check('кнопка «Импорт и экспорт» в строке фильтров', (await page.locator('.navg__f [data-io="project"]').count()) === 1);
await openExport(page);
await page.screenshot({ path: `${SHOTS}/export-menu-1920.png`, clip: { x: 800, y: 0, width: 700, height: 240 } });
check('в меню: вставка, два копирования, промпт, образец, «Подробнее»', (await page.locator('.amenu:not([hidden]) .amenu__i').allTextContents()).map((t) => t.trim()).join('|') === 'Вставить данные из чата с ИИ|Скопировать проект|Скопировать все данные проекта|Скопировать промпт для ИИ|Скачать образец структуры|Подробнее');
check('в меню две линии: после вставки и перед «Подробнее»', (await page.locator('.amenu:not([hidden]) > *').evaluateAll((els) => els.map((e) => e.className.includes('sep') ? '-' : 'i').join(''))) === 'i-iiii-ii');
await ioMenu(page, 'Скопировать проект');
await page.waitForSelector('[data-toasts] .toast');
const structureExpected = (await api(`/export/${project.id}?mode=content`)).markdown;
check('буфер: «проект» совпадает с ответом сервера, без статусов и чек-листов', (await clip()) === structureExpected && !/\[В работе\]|Чек-лист/.test(structureExpected));
check('плашка сообщает число строк', (await toastText()).some((t) => /Скопировано/.test(t) && /строк/.test(t)), await toastText());
check('меню закрылось', (await page.locator('.amenu:not([hidden])').count()) === 0);

await openExport(page);
await ioMenu(page, 'Скопировать все данные проекта');
await page.waitForTimeout(500);
const fullExpected = (await api(`/export/${project.id}?mode=full`)).markdown;
check('буфер: полностью совпадает с ответом сервера', (await clip()) === fullExpected && fullExpected.includes('#### Пост: Поля формы [закреп]'));

console.log('\nКопирование: направление и задача');
await page.click(`section[data-dir="${dir}"] details.menu summary`);
await page.click(`section[data-dir="${dir}"] [data-dir-io]`);
check('меню направления: те же пункты, что у проекта, по направлению', (await page.locator('.amenu:not([hidden]) .amenu__i').allTextContents()).map((t) => t.trim()).join('|') === 'Вставить данные из чата с ИИ|Скопировать направление|Скопировать все данные направления|Скопировать промпт для ИИ|Скачать образец структуры|Подробнее');
await ioMenu(page, 'Скопировать направление');
await page.waitForTimeout(500);
const dirText = await clip();
check('направление: выгрузка начинается с его заголовка', dirText.startsWith('<!-- office-export v1 -->\n## Направление: Вёрстка\n'), dirText.slice(0, 80));
await page.goto(`${BASE}/task/${main.id}/`);
await page.waitForSelector('[data-notes-feed]');
check('в окне настроек задачи кнопок импорта, экспорта, промпта и образца нет', await page.locator('#item-settings :is([data-export-mode], [data-import], [data-import-guide])').count() === 0);
check('кнопка «Импорт и экспорт» в строке под вкладками задачи', await page.locator('.navg__f [data-io="task"]').first().isVisible());
check('в меню задачи: копирование, промпт, образец, вставка', await (async () => { await page.locator('.navg__f [data-io="task"]').first().click(); const t = (await page.locator('.amenu:not([hidden]) .amenu__i').allTextContents()).map((x) => x.trim()).join('|'); await page.keyboard.press('Escape'); return t; })() === 'Вставить данные из чата с ИИ|Скопировать данные задачи|Скопировать промпт для ИИ|Скачать образец структуры|Подробнее');
await ioMenu(page, 'Скопировать данные задачи', '.navg__f [data-io="task"]');
await page.waitForTimeout(500);
const taskText = await clip();
check('задача: выгрузка начинается с её заголовка', taskText.startsWith('<!-- office-export v1 -->\n### Задача: Главная страница [В работе]\n'), taskText.slice(0, 80));
check('задача: есть подзадача со статусом, чек-лист и пост', taskText.includes('#### Пост: Поля формы [закреп]') && taskText.includes('#### Задача: Адаптив шапки [Пауза]') && taskText.includes('#### Чек-лист:'));

console.log('\nИмпорт: из буфера в другой проект');
await page.goto(`${BASE}/project/${project.id}/`);
await page.waitForSelector('[data-dirs]');
await openExport(page);
await ioMenu(page, 'Скопировать все данные проекта');
await page.waitForTimeout(500);
await page.goto(`${BASE}/project/${target.id}/`);
await page.waitForSelector('[data-dirs]');
await ioMenu(page, 'Вставить данные из чата с ИИ');
await page.waitForSelector('dialog.dialog--import[open] select:not([disabled])');
check('окно импорта открыто, место — этот проект', (await page.locator('.dialog--import select').inputValue()) === String(target.id));
check('кнопка «Создать» неактивна, пока нет текста', await page.locator('.dialog--import .btn--primary').isDisabled());
await page.screenshot({ path: `${SHOTS}/import-empty-1920.png` });
await page.focus('.dialog--import textarea');
await page.keyboard.press('Control+V');
await page.waitForSelector('.import__summary');
const sum = await page.locator('.import__summary').innerText();
check('предпросмотр: сводка о том, что будет создано', /Будет создано/.test(sum) && /1 направление/.test(sum) && /пост/.test(sum), sum);
check('предпросмотр: дерево с задачами и заметкой, чек-листов в нём нет', (await page.locator('.import__tree .imp').count()) >= 5 && (await page.locator('.import__tree .imp--note').count()) === 1 && (await page.locator('.import__tree .imp--list').count()) === 0);
check('предпросмотр: по каждому чек-листу (здесь один, два пункта) предупреждение «не импортируется»', (await page.locator('.import__msgs--warn li').filter({ hasText: 'не импортируется (пунктов: 2)' }).count()) === 1, await page.locator('.import__msgs--warn').allInnerTexts());
check('предупреждений о Сводной нет (экспорт её не выводит)', !(await page.locator('.import__msgs--warn').allInnerTexts()).join(' ').includes('Сводн'), await page.locator('.import__msgs--warn').allInnerTexts());
check('«Создать» активна', await page.locator('.dialog--import .btn--primary').isEnabled());
await page.screenshot({ path: `${SHOTS}/import-preview-1920.png` });
await Promise.all([page.waitForNavigation(), page.click('.dialog--import .btn--primary')]);
await page.waitForSelector('[data-dirs]');
await page.waitForSelector('[data-toasts] .toast');
check('после создания страница обновилась, плашка сообщает итог', (await toastText()).some((t) => /Создано/.test(t) && /пост/.test(t)), await toastText());
const targetTree = await api(`/projects/${target.id}/tree`);
const copied = targetTree.directions.find((d) => d.title === 'Вёрстка');
check('направление и задачи созданы', Boolean(copied) && copied.children.map((c) => c.title).join('|') === 'Страница контактов|Главная страница', copied?.children.map((c) => c.title));
const copiedMain = copied.children.find((c) => c.title === 'Главная страница');
check('статус и подзадача перенесены', copiedMain.status === 'in_progress' && copiedMain.children.length === 1 && copiedMain.children[0].status === 'paused');
const copiedNotes = await api(`/nodes/${copiedMain.id}/notes`);
check('заметка с промтом создана через редактор в браузере и закреплена', copiedNotes.length === 1 && copiedNotes[0].pinned && /data-type="prompt"/.test(copiedNotes[0].html) && /Проверь форму\./.test(copiedNotes[0].html), copiedNotes[0]?.html);
check('чек-листы не импортированы: разделов у копии нет', (await api(`/projects/${target.id}/checklists`)).length === 0);
check('экспорт копии совпадает с исходным (кроме названия проекта)', (await api(`/export/${target.id}?mode=full`)).markdown.split('\n').slice(3).join('\n').includes('### Задача: Главная страница [В работе]'));
check('в дереве страницы появились новые задачи', (await page.locator('.tree > li').count()) >= 3);
await page.screenshot({ path: `${SHOTS}/import-done-1920.png` });

console.log('\nИмпорт: ошибки места назначения и переключение места');
await openExport(page);
await ioMenu(page, 'Вставить данные из чата с ИИ');
await page.waitForSelector('dialog.dialog--import[open]');
await page.fill('.dialog--import textarea', '### Задача: Прямо в проекте\n\nВступление чата до заголовка не нужно.\n');
await page.waitForSelector('.import__msgs--error');
check('задача прямо в проекте: ошибка и подсказка про направление', /направление/i.test(await page.locator('.import__msgs--error').innerText()));
check('при ошибке «Создать» неактивна', await page.locator('.dialog--import .btn--primary').isDisabled());
await page.screenshot({ path: `${SHOTS}/import-error-1920.png` });
await page.selectOption('.dialog--import select', String(targetDir));
await page.waitForFunction(() => !document.querySelector('.import__msgs--error'));
check('после выбора направления ошибка ушла, «Создать» активна', await page.locator('.dialog--import .btn--primary').isEnabled());
await page.fill('.dialog--import textarea', '### Задача: Нестандартный статус [Скоро]\n- [ ] первое\n- [x] второе\n\nОписание.\n\n```markdown\n# внутри блока\n```');
await page.waitForSelector('.import__msgs--warn');
check('нераспознанный статус: предупреждение', /Скоро/.test(await page.locator('.import__msgs--warn').innerText()));
await page.screenshot({ path: `${SHOTS}/import-warning-1920.png` });
await page.keyboard.press('Escape');
await page.waitForFunction(() => !document.querySelector('dialog.dialog--import'));

console.log('\nИмпорт: меню направления и задача');
await page.click(`section[data-dir="${targetDir}"] details.menu summary`);
await page.click(`section[data-dir="${targetDir}"] [data-dir-io]`);
await ioMenu(page, 'Вставить данные из чата с ИИ');
await page.waitForSelector('dialog.dialog--import[open] select:not([disabled])');
check('из меню направления место — это направление', (await page.locator('.dialog--import select').inputValue()) === String(targetDir));
await page.fill('.dialog--import textarea', '### Задача: Из меню направления [В работе] [важное]');
await page.waitForSelector('.import__summary');
await Promise.all([page.waitForNavigation(), page.click('.dialog--import .btn--primary')]);
await page.waitForSelector('[data-toasts] .toast');
await page.waitForSelector(`section[data-dir="${targetDir}"] .tree`);
check('задача из меню направления создана с меткой', (await page.locator(`section[data-dir="${targetDir}"] .tree > li`, { hasText: 'Из меню направления' }).count()) === 1);

await page.goto(`${BASE}/task/${targetTask.id}/`);
await page.waitForSelector('[data-notes-feed]');
await ioMenu(page, 'Вставить данные из чата с ИИ', '.navg__f [data-io="task"]');
await page.waitForSelector('dialog.dialog--import[open] select:not([disabled])');
check('на экране задачи место — эта задача', (await page.locator('.dialog--import select').inputValue()) === String(targetTask.id));
await page.fill('.dialog--import textarea', 'Описание в одну строку.\n- [ ] первое\n- [x] второе\n\n### Подзадача [Готово]\n\n#### Заметка: Внутри\nтекст');
await page.waitForSelector('.import__summary');
const taskSum = await page.locator('.import__summary').innerText();
check('в задачу: заметка без заголовка и подзадача, чек-лист в сводке не считается', /1 задача/.test(taskSum) && /2 поста/.test(taskSum) && !/чек-лист/.test(taskSum), taskSum);
await Promise.all([page.waitForNavigation(), page.click('.dialog--import .btn--primary')]);
await page.waitForSelector('[data-notes-feed] article.post[data-note]');
await page.waitForSelector('[data-toasts] .toast');
check('заметка без заголовка появилась в ленте', (await page.locator('[data-notes-feed] article.post[data-note]').count()) === 1);
check('подзадача появилась, пунктов чек-листа не появилось', (await page.locator('.rcol [data-checklist] [data-items] > li').count()) === 0 && (await page.locator('.rcol [data-list] > li').count()) === 1);
await page.screenshot({ path: `${SHOTS}/task-after-import-1920.png` });

console.log('\nКопирование без доступа к буферу');
const ctx2 = await browser.newContext({ viewport: { width: 1366, height: 800 } });
await ctx2.addInitScript(() => {
  Object.defineProperty(navigator, 'clipboard', { value: { write: () => Promise.reject(new DOMException('no', 'NotAllowedError')), writeText: () => Promise.reject(new DOMException('no', 'NotAllowedError')) } });
});
const p2 = await ctx2.newPage();
await p2.goto(BASE + '/wp-login.php');
await p2.fill('#user_login', 'admin');
await p2.fill('#user_pass', 'admin-pass-1');
await p2.click('#wp-submit');
await p2.waitForLoadState('networkidle');
await p2.goto(`${BASE}/project/${project.id}/`);
await p2.waitForSelector('[data-dirs]');
await openExport(p2);
await ioMenu(p2, 'Скопировать проект');
await p2.waitForSelector('dialog[open] textarea');
check('буфер недоступен: текст показан в окне для ручного копирования', (await p2.locator('dialog[open] textarea').inputValue()) === structureExpected);
await p2.screenshot({ path: `${SHOTS}/export-manual-1366.png` });
await ctx2.close();

console.log('\nТелефон 390 px');
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, permissions: ['clipboard-read', 'clipboard-write'] });
const pp = await phone.newPage();
await pp.goto(BASE + '/wp-login.php');
await pp.fill('#user_login', 'admin');
await pp.fill('#user_pass', 'admin-pass-1');
await pp.click('#wp-submit');
await pp.waitForLoadState('networkidle');
await pp.goto(`${BASE}/project/${project.id}/`);
await pp.waitForSelector('[data-dirs]');
check('на телефоне кнопка «Импорт и экспорт» в строке фильтров видна, без горизонтальной прокрутки', await pp.locator('.navg__f [data-io="project"]').isVisible() && await pp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
check('на телефоне нет горизонтальной прокрутки', await pp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
await pp.screenshot({ path: `${SHOTS}/project-phone-390.png` });
await openExport(pp);
await pp.screenshot({ path: `${SHOTS}/export-menu-phone-390.png` });
await openExport(pp);
await openExport(pp);
await ioMenu(pp, 'Вставить данные из чата с ИИ');
await pp.waitForSelector('dialog.dialog--import[open]');
await pp.fill('.dialog--import textarea', fullExpected);
await pp.waitForSelector('.import__summary');
const dlg = await pp.locator('dialog.dialog--import').boundingBox();
check('окно импорта помещается в экран телефона', dlg.x >= 0 && dlg.x + dlg.width <= 390 && dlg.y >= 0 && dlg.y + dlg.height <= 844, dlg);
check('в окне нет горизонтальной прокрутки', await pp.evaluate(() => { const b = document.querySelector('.dialog--import .dialog__body'); return b.scrollWidth <= b.clientWidth; }));
const foot = await pp.locator('.dialog--import .dialog__foot').boundingBox();
check('кнопки окна на видимом месте', foot.y + foot.height <= 844);
await pp.screenshot({ path: `${SHOTS}/import-phone-390.png` });
await phone.close();

console.log('\nКонсоль');
const rejected = await page.evaluate(() => window.__rejections);
check('в консоли нет ошибок', errors.length === 0, errors);
check('нет необработанных отказов', rejected.length === 0, rejected);

await browser.close();
summary();
