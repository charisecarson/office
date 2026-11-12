// Сценарий в headless Chrome: экран задачи шага 3.3. Запуск: node tools/stand/browser-3.3.mjs
// Снимки экранов кладёт в SHOTS (по умолчанию /tmp/shots).
import { createRequire } from 'node:module';
import { Session, BASE, check, summary } from './client.mjs';

const require = createRequire('/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');
const SHOTS = process.env.SHOTS ?? '/tmp/shots';

const s = await new Session().login();
const stamp = Date.now();
const groups = (await s.api('/groups')).data;
const project = (await s.api('/projects', { method: 'POST', body: { title: `Браузер 3.3 ${stamp}`, group_id: groups[0].id } })).data;
const dir = project.directions[0].id;
const task = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir, title: 'Главная страница' } })).data;
await s.api(`/nodes/${task.id}`, { method: 'PATCH', body: { status: 'in_progress' } });
await s.api('/nodes', { method: 'POST', body: { parent_id: task.id, title: 'Адаптив шапки' } });

const mk = async (body) => (await s.api('/notes', { method: 'POST', body: { node_id: task.id, ...body } })).data;
const n1 = await mk({ title: 'Тестовый стенд', content_html: '<p>Стенд: <a href="https://dent.example.com/stage">dent.example.com/stage</a>. Вход по ссылке из письма.</p>', content_md: 'Стенд' });
await s.api(`/notes/${n1.id}`, { method: 'PATCH', body: { is_pinned: true } });
const n2 = await mk({
  title: 'Поля формы',
  content_html: '<p>Форма записи.</p><table><thead><tr><th>Поле</th><th>Тип</th></tr></thead><tbody><tr><td>Имя</td><td>текст</td></tr></tbody></table><div data-type="prompt" data-title="Проверка секции"><pre>Проверь вёрстку.\n  Ответ списком.</pre></div><details><summary>Письмо</summary><div data-type="detailsContent"><p>Скрытый текст</p></div></details>',
  content_md: 'x',
});
const list = (await s.api('/checklists', { method: 'POST', body: { node_id: task.id, title: 'Блоки главной' } })).data;
for (const t of ['Шапка и меню', 'Форма записи', 'Подвал']) await s.api('/checklist-items', { method: 'POST', body: { checklist_id: list.id, text: t } });
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const form = new FormData();
form.append('node_id', String(task.id));
form.append('file', new Blob([png], { type: 'image/png' }), 'pixel.png');
await s.api('/files', { method: 'POST', form });

const taskUrl = task.url.startsWith('http') ? task.url : BASE + task.url;
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, permissions: ['clipboard-read', 'clipboard-write'] });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !/409/.test(m.text())) errors.push(m.text()); });
await context.addInitScript(() => { window.__rejections = []; window.addEventListener('unhandledrejection', (e) => window.__rejections.push(String(e.reason))); });

await page.goto(BASE + '/wp-login.php');
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await page.click('#wp-submit');
await page.waitForLoadState('networkidle');

const open = async () => { await page.goto(taskUrl); await page.waitForSelector('[data-notes-feed]'); };
await open();

console.log('\nЭкран задачи');
check('две заметки в ленте', (await page.locator('article.note[data-note]').count()) === 2);
check('закреп в шапке', (await page.locator('.pins .pin').count()) === 1);
check('чек-лист: 3 пункта', (await page.locator('[data-checklist] [data-items] > li').count()) === 3);
check('файл в списке', (await page.locator('[data-files-list] > li').count()) === 1);
check('в ленте таблица в обёртке, шапка промта', (await page.locator('.table-wrap table').count()) === 1 && (await page.locator('.prompt__bar').count()) === 1);
await page.screenshot({ path: `${SHOTS}/task-1920.png`, fullPage: false });

console.log('\nКопирование промта');
await page.click('.prompt__copy');
const clip = await page.evaluate(() => navigator.clipboard.readText());
check('копируется текст без заголовка', clip === 'Проверь вёрстку.\n  Ответ списком.', clip);

console.log('\nПравка заметки, черновик');
await page.click(`#note-${n1.id} [data-note-edit]`);
await page.waitForSelector(`#note-${n1.id} .ProseMirror`);
await page.screenshot({ path: `${SHOTS}/task-edit-1920.png` });
await page.click(`#note-${n1.id} .ProseMirror`);
await page.keyboard.press('Control+End');
await page.keyboard.type(' Дописано в браузере.');
await page.waitForTimeout(900);
check('черновик записан в localStorage', await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('office-draft'))));
check('в подвале написано про черновик', /Черновик сохранён/.test(await page.locator('.editor__info').innerText()));
await open();
await page.click(`#note-${n1.id} [data-note-edit]`);
await page.waitForSelector('dialog[open]');
check('предложено восстановить черновик', /Найден черновик/.test(await page.locator('dialog[open]').innerText()));
await page.click('dialog[open] button:has-text("Восстановить черновик")');
await page.waitForSelector(`#note-${n1.id} .ProseMirror`);
check('черновик восстановлен', /Дописано в браузере/.test(await page.locator(`#note-${n1.id} .ProseMirror`).innerText()));

console.log('\nКонфликт 409');
const fresh = (await s.api(`/notes/${n1.id}`)).data;
await new Promise((r) => setTimeout(r, 1100));
await s.api(`/notes/${n1.id}`, { method: 'PATCH', body: { updated_at: fresh.updated_at, content_html: '<p>Правка с телефона.</p>', content_md: 'Правка с телефона.' } });
await page.keyboard.press('Control+Enter');
await page.waitForSelector('dialog[open]');
check('показан конфликт с двумя версиями', /Заметку уже изменили/.test(await page.locator('dialog[open]').innerText()) && (await page.locator('dialog[open] .diff__col').count()) === 2);
await page.screenshot({ path: `${SHOTS}/task-conflict-1920.png` });
await page.click('dialog[open] button:has-text("Оставить мою")');
await page.waitForSelector(`#note-${n1.id} .ProseMirror`, { state: 'detached' });
check('после «Оставить мою» заметка сохранена', /Дописано в браузере/.test(await page.locator(`#note-${n1.id} [data-note-body]`).innerText()));
const after = (await s.api(`/notes/${n1.id}`)).data;
check('на сервере моя версия', after.html.includes('Дописано в браузере'));
const revs = (await s.api(`/notes/${n1.id}/revisions`)).data;
check('затёртая версия в «Версиях»', revs.some((v) => v.html.includes('Правка с телефона')));
check('черновик очищен', !(await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('office-draft')))));
check('закреп обновился', /Дописано в браузере/.test(await page.locator('.pins').innerHTML()));

console.log('\nНовая заметка: таблица, сворачиваемый блок, промт');
await page.click('[data-note-new]');
await page.waitForSelector('.note.is-new .ProseMirror');
await page.fill('.note.is-new .editor__title', 'Вопросы к клиенту');
await page.click('.note.is-new .ProseMirror');
await page.keyboard.type('Первый абзац');
await page.click('.note.is-new [data-tool="table"]');
check('появились инструменты таблицы', await page.locator('.note.is-new .table-tools').isVisible());
await page.keyboard.type('Ячейка');
check('в таблице блочные кнопки выключены', await page.locator('.note.is-new [data-tool="prompt"]').isDisabled());
await page.keyboard.press('Control+End');
await page.click('.note.is-new [data-tool="prompt"]');
await page.fill('.note.is-new .prompt__input', 'Письмо клиенту');
await page.click('.note.is-new .prompt pre');
await page.keyboard.type('Текст промта');
await page.screenshot({ path: `${SHOTS}/task-new-1920.png` });
await page.keyboard.press('Control+Enter');
await page.waitForSelector('.note.is-new', { state: 'detached' });
check('заметка добавлена в ленту', (await page.locator('article.note[data-note]').count()) === 3);
const created = (await s.api(`/nodes/${task.id}/notes`)).data.at(-1);
check('на сервере есть таблица и промт', created.html.includes('<table>') && created.html.includes('data-type="prompt"'), created.html);
check('заголовок сохранён', created.title === 'Вопросы к клиенту');
check('название промта сохранено', created.html.includes('data-title="Письмо клиенту"') && created.html.includes('Текст промта'), created.html);

console.log('\nЗакрепы');
await page.click(`#note-${created.id} [data-note-pin]`);
await page.waitForTimeout(400);
check('второй закреп появился', (await page.locator('.pins .pin').count()) === 2);
await page.click(`#note-${created.id} [data-note-pin]`);
await page.waitForTimeout(400);
check('открепление убирает закреп', (await page.locator('.pins .pin').count()) === 1);

console.log('\nЧек-лист');
const first = page.locator('[data-checklist] [data-items] > li').first();
await first.locator('label.row__text').click();
await page.waitForTimeout(300);
check('пункт отмечен, счёт 1 из 3', /1 из 3/.test(await page.locator('[data-list-meta]').first().innerText()));
await page.fill('[data-item-add]', 'Карусель врачей');
await page.press('[data-item-add]', 'Enter');
await page.waitForTimeout(400);
check('пункт добавлен', (await page.locator('[data-checklist] [data-items] > li').count()) === 4);
await first.hover();
await first.locator('[data-item-link]').click();
await page.waitForSelector('dialog[open]');
await page.click(`dialog[open] button:has-text("Поля формы")`);
await page.waitForTimeout(400);
check('пункт связан с заметкой', (await first.locator('[data-item-note]').count()) === 1);
await page.screenshot({ path: `${SHOTS}/task-side-1920.png` });

console.log('\nФайлы');
await page.setInputFiles('[data-file-input]', { name: 'second.png', mimeType: 'image/png', buffer: png });
await page.waitForTimeout(800);
check('второй файл загружен', (await page.locator('[data-files-list] > li').count()) === 2);

console.log('\nУдаление заметки');
await page.click(`#note-${created.id} [data-note-delete]`);
await page.click('dialog[open] button:has-text("Удалить")');
await page.waitForTimeout(500);
check('заметка удалена', (await page.locator('article.note[data-note]').count()) === 2);

console.log('\nКомпьютер 1366 и телефон 390');
await page.setViewportSize({ width: 1366, height: 768 });
await open();
await page.screenshot({ path: `${SHOTS}/task-1366.png` });
await page.setViewportSize({ width: 390, height: 844 });
await open();
await page.screenshot({ path: `${SHOTS}/task-390-notes.png` });
check('телефон: виден переключатель блоков', await page.locator('[data-view-switch]').isVisible());
await page.click('[data-view-switch] label:has-text("Чек-лист")');
await page.waitForTimeout(300);
check('телефон: чек-лист показан, заметки скрыты', (await page.locator('[data-block="checklist"]').first().isVisible()) && !(await page.locator('[data-notes-feed]').isVisible()));
await page.screenshot({ path: `${SHOTS}/task-390-checklist.png` });
await page.click('[data-view-switch] label:has-text("Файлы")');
await page.screenshot({ path: `${SHOTS}/task-390-files.png` });
await page.click('[data-view-switch] label:has-text("Заметки")');
await page.click(`#note-${n2.id} [data-note-edit]`).catch(() => {});
await page.waitForSelector('.ProseMirror', { timeout: 8000 }).catch(() => {});
await page.screenshot({ path: `${SHOTS}/task-390-edit.png` });
check('телефон: нет горизонтальной прокрутки', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));

console.log('\nПроект: заметки проекта и чек-листы в правой колонке');
await s.api('/notes', { method: 'POST', body: { node_id: project.id, title: 'Перед запуском', content_html: '<p>Форму проверяет клиент.</p>', content_md: 'x' } });
await page.setViewportSize({ width: 1920, height: 1080 });
await page.goto(project.url);
await page.waitForSelector('[data-project-notes]');
check('заметка проекта в колонке', (await page.locator('[data-snotes] .snote').count()) === 1);
check('чек-лист задачи в колонке', (await page.locator('[data-column-checklists] li[data-task]').count()) === 1);
await page.fill('[data-snote-add] input', 'Клиент отвечает по вторникам');
await page.press('[data-snote-add] input', 'Enter');
await page.waitForTimeout(500);
check('быстрая заметка добавлена', (await page.locator('[data-snotes] .snote').count()) === 2);
await page.locator('[data-snotes] .snote').first().hover();
await page.locator('[data-snotes] .snote').first().locator('[data-note-edit]').click();
await page.waitForSelector('dialog[open] .ProseMirror');
await page.screenshot({ path: `${SHOTS}/project-note-dialog.png` });
await page.click('dialog[open] .ProseMirror');
await page.keyboard.press('Control+End');
await page.keyboard.type(' Дописано.');
await page.keyboard.press('Control+Enter');
await page.waitForSelector('dialog[open]', { state: 'detached' });
check('правка в окне сохранена', /Дописано/.test(await page.locator('[data-snotes] .snote').first().innerText()));
await page.locator('[data-column-checklists] summary').first().click();
await page.locator('[data-column-checklists] li[data-item] label').nth(2).click();
await page.waitForTimeout(400);
check('отметка в колонке обновляет счёт', /2\/4/.test(await page.locator('[data-task-sub-text]').first().innerText()) && /2 из 4/.test(await page.locator('[data-cl-meta]').innerText()));
await page.screenshot({ path: `${SHOTS}/project-1920.png` });
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(project.url);
await page.screenshot({ path: `${SHOTS}/project-390.png`, fullPage: true });
check('проект на телефоне без горизонтальной прокрутки', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));

console.log('\nГлавная: чек-листы задач в работе');
await page.setViewportSize({ width: 1920, height: 1080 });
await page.goto(BASE + '/');
await page.waitForSelector('[data-column-checklists]');
check('на главной есть задача «В работе»', (await page.locator('[data-column-checklists] li[data-task]').count()) >= 1);
await page.locator('[data-column-checklists] summary').first().click();
await page.screenshot({ path: `${SHOTS}/home-1920.png` });

console.log('\nНастройки: проверка каталога файлов');
await page.goto(BASE + '/settings/');
await page.click('[data-files-check-run]');
await page.waitForSelector('[data-files-check-msg]:not([hidden])');
const verdict = await page.locator('[data-files-check-msg]').innerText();
check('кнопка показывает итог проверки (на встроенном сервере PHP каталог «открыт»)', /Каталог (закрыт|открыт)|Проверить не удалось/.test(verdict), verdict);
await page.screenshot({ path: `${SHOTS}/settings-1920.png` });
errors.push(...(await page.evaluate(() => window.__rejections)));
check('в консоли и промисах нет ошибок', errors.length === 0, errors);
await browser.close();
summary();
