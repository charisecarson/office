// Сценарий в headless Chrome: стена карточек шага 4.3 (сводная проекта и справочник). Запуск: node tools/stand/browser-4.3.mjs
// Снимки экранов кладёт в SHOTS (по умолчанию /tmp/shots).
import '../../tests/dom.mjs';
import { mkdirSync } from 'node:fs';
import { Session, BASE, check, summary, ioMenu } from './client.mjs';
import { loadPlaywright } from './pw.mjs';
import { noteFromMarkdown, disposeConverter } from '../../src/js/editor/convert.js';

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
const card = async (scope, project_id, title, card_type, md = '') => {
  const c = md ? noteFromMarkdown(md) : { html: '', md: '' };
  const body = { scope, title, card_type, content_html: c.html, content_md: c.md };
  if (project_id) body.node_id = project_id;
  return (await s.api('/notes', { method: 'POST', body })).data;
};

const project = await mkProject(`Сводная браузер ${stamp}`);
const hosting = await card('wall', project.id, 'Доступы к хостингу', 'data', 'Панель: https://example.com/panel\n\n| Поле | Значение |\n| --- | --- |\n| Логин | admin |\n| Пароль | в менеджере |');
const site = await card('wall', project.id, 'Сайт заказчика', 'link', '[dent.example.com](https://dent.example.com)');
const ivan = await card('wall', project.id, 'Иван, технолог', 'contact', 'Телефон: +7 900 000-00-00');
const prompt = await card('wall', project.id, 'Проверка вёрстки', 'prompt', '```prompt title="Проверка"\nПроверь разметку формы на доступность.\n  Отступ сохраняется.\n```');
const plainPrompt = await card('wall', project.id, 'Короткий промт', 'prompt', 'Объясни код простыми словами.');
const long = await card('wall', project.id, 'Длинная карточка', 'data', Array.from({ length: 30 }, (_, i) => `Строка ${i + 1}`).join('\n\n'));
await s.api('/notes', { method: 'POST', body: { node_id: project.id, title: 'Заметка проекта', content_html: '<p>Видна в колонке</p>', content_md: 'Видна в колонке' } });
const empty = await mkProject(`Пустая стена ${stamp}`);
const gone = await mkProject(`Архивная стена ${stamp}`);
await s.api(`/nodes/${gone.id}/archive`, { method: 'POST' });
const refBefore = (await s.api('/reference')).data.cards.map((c) => c.id);
const ref1 = await card('reference', null, `Справочная ссылка ${stamp}`, 'link', '[Документация WordPress](https://developer.wordpress.org)');
const ref2 = await card('reference', null, `Справочный промт ${stamp}`, 'prompt', '```prompt title="Ревью"\nПроверь код на уязвимости.\n```');

const wall = async () => (await s.api(`/projects/${project.id}/wall`)).data;
const order = async () => (await wall()).cards.map((c) => c.title);
const ref = async () => (await s.api('/reference')).data;

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, permissions: ['clipboard-read', 'clipboard-write'] });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
// 409, 404 и 400 в консоли ждём сами: ответ подменён в проверке ошибки, архивный проект отдаёт 404, пустой заголовок и пустая заметка не проходят.
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource.*\b(409|404|400)\b/.test(m.text())) errors.push(m.text()); });
await context.addInitScript(() => { window.__rejections = []; window.addEventListener('unhandledrejection', (e) => window.__rejections.push(String(e.reason))); });

await page.goto(BASE + '/wp-login.php');
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await page.click('#wp-submit');
await page.waitForLoadState('networkidle');

const url = `${BASE}/project/${project.id}/wall/`;
const menuAct = async (card, name) => {
  await card.hover();
  await card.locator('[data-card-menu]').click();
  await page.locator('.amenu:not([hidden]) .amenu__i', { hasText: name }).click();
};
const cardEl = (title) => page.locator('.wall .wc', { hasText: title }).first();
const titles = () => page.locator('.wall > .wc:not([hidden]) [data-card-title]').allInnerTexts();
const allTitles = () => page.locator('.wall > .wc [data-card-title]').allInnerTexts();
const pill = (type) => page.locator(`[data-type-pill="${type}"]`);
const pillCount = async (type) => Number(await page.locator(`[data-type-count="${type}"]`).innerText());
const toastText = () => page.locator('[data-toasts] .toast').allInnerTexts();

// Перетаскивание мышью за значок: ведём к середине цели; верх или низ задают сторону вставки.
async function drag(source, target, { at = 'top' } = {}) {
  const handle = source.locator('[data-card-grip]');
  await source.hover();
  const a = await handle.boundingBox();
  const b = await target.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 6, a.y + a.height / 2 + 10, { steps: 4 });
  const tx = b.x + b.width / 2;
  const ty = at === 'top' ? b.y + 10 : b.y + b.height - 10;
  await page.mouse.move(tx, ty - 8, { steps: 10 });
  await page.mouse.move(tx, ty, { steps: 6 });
  for (let i = 0; i < 4; i += 1) {
    await page.waitForTimeout(220);
    await page.mouse.move(tx + i, ty);
  }
  await page.mouse.up();
  await page.waitForTimeout(500);
}

async function typeBody(text) {
  await page.click('dialog[open] .ProseMirror');
  await page.keyboard.type(text);
}

console.log('\nЭкран и состав');
await page.goto(url);
await page.waitForSelector('.wc');
check('заголовок окна с «Информация»', /^Информация: /.test(await page.title()), await page.title());
check('вкладка «Информация» текущая, три вкладки', (await page.locator('.navg__a[aria-current="page"]').innerText()) === 'Информация' && (await page.locator('.navg__a:not([hidden])').count()) === 3);
check('карточки в порядке стены', (await allTitles()).join('|') === 'Доступы к хостингу|Сайт заказчика|Иван, технолог|Проверка вёрстки|Короткий промт|Длинная карточка', await allTitles());
check('пилюли: Все 6, Данные 2, Ссылки 1, Контакты 1, Промты 2', [await pillCount('all'), await pillCount('data'), await pillCount('link'), await pillCount('contact'), await pillCount('prompt')].join() === '6,2,1,1,2');
check('тип карточки подписан значком и словом', (await cardEl('Доступы к хостингу').locator('[data-card-type]').innerText()).trim() === 'Данные' && (await cardEl('Иван, технолог').locator('[data-card-type]').innerText()).trim() === 'Контакт');
check('таблица в теле карточки показана', (await cardEl('Доступы к хостингу').locator('table').count()) === 1);
check('ссылка в карточке открывается в новой вкладке безопасно', (await cardEl('Сайт заказчика').locator('a').getAttribute('rel')) === 'noopener noreferrer');
check('у блока промта своя кнопка копирования', (await cardEl('Проверка вёрстки').locator('.prompt__copy').count()) === 1);
check('у карточки-промта с блоком кнопки «Копировать» на карточке нет', !(await cardEl('Проверка вёрстки').locator('[data-card-copy]').isVisible()));
check('у карточки-промта без блока кнопка есть', await cardEl('Короткий промт').locator('[data-card-copy]').isVisible());
check('у карточки другого типа кнопки нет', !(await cardEl('Сайт заказчика').locator('[data-card-copy]').isVisible()));
check('правая колонка открыта по умолчанию', await page.evaluate(() => !document.querySelector('.rcol').hidden));
check('карточки в сетке: в строке не меньше трёх на 1920', await page.evaluate(() => new Set([...document.querySelectorAll('.wc')].map((c) => Math.round(c.getBoundingClientRect().top))).size < 4));
await page.screenshot({ path: `${SHOTS}/wall-1920.png` });

console.log('\nДлинная карточка');
const longCard = cardEl('Длинная карточка');
const hOpen = async () => (await longCard.boundingBox()).height;
check('длинная карточка свёрнута, кнопка «Показать целиком»', (await longCard.locator('[data-card-body]').getAttribute('data-collapsed')) !== null && (await longCard.locator('[data-card-more]').innerText()) === 'Показать целиком');
const hShort = await hOpen();
check('короткая карточка без кнопки', !(await cardEl('Сайт заказчика').locator('[data-card-more]').isVisible()));
await longCard.locator('[data-card-more]').click();
check('развернулась: кнопка «Свернуть», aria-expanded', (await longCard.locator('[data-card-body]').getAttribute('data-collapsed')) === null && (await longCard.locator('[data-card-more]').innerText()) === 'Свернуть' && (await longCard.locator('[data-card-more]').getAttribute('aria-expanded')) === 'true');
check('развёрнутая выше свёрнутой', (await hOpen()) > hShort + 200, [hShort, await hOpen()]);
await longCard.locator('[data-card-more]').click();
check('свернулась обратно', (await longCard.locator('[data-card-body]').getAttribute('data-collapsed')) !== null && Math.abs((await hOpen()) - hShort) < 4);

console.log('\nКопирование');
await cardEl('Проверка вёрстки').locator('.prompt__copy').click();
check('копирование блока промта: только текст, отступы сохранены', (await page.evaluate(() => navigator.clipboard.readText())) === 'Проверь разметку формы на доступность.\n  Отступ сохраняется.', await page.evaluate(() => navigator.clipboard.readText()));
await cardEl('Короткий промт').locator('[data-card-copy]').click();
await page.waitForTimeout(200);
check('копирование карточки-промта без блока: текст тела', (await page.evaluate(() => navigator.clipboard.readText())) === 'Объясни код простыми словами.', await page.evaluate(() => navigator.clipboard.readText()));
check('плашка о копировании', (await toastText()).some((t) => /скопирован/.test(t)), await toastText());

console.log('\nФильтр по типу');
await page.locator('.picks label', { hasText: 'Промты' }).click();
check('остались промты', (await titles()).join('|') === 'Проверка вёрстки|Короткий промт', await titles());
await page.locator('.picks label', { hasText: 'Ссылки' }).click();
check('ссылки', (await titles()).join('|') === 'Сайт заказчика');
await page.locator('.picks label', { hasText: 'Все' }).click();
check('«Все» возвращает карточки', (await titles()).length === 6);

console.log('\nПорядок: перетаскивание');
await drag(cardEl('Иван, технолог'), cardEl('Доступы к хостингу'), { at: 'top' });
check('карточка поднялась на первое место', (await allTitles())[0] === 'Иван, технолог', await allTitles());
check('сервер: новый порядок', (await order()).join('|') === (await allTitles()).join('|'), await order());
await drag(cardEl('Иван, технолог'), cardEl('Сайт заказчика'), { at: 'bottom' });
check('и вернулась после «Сайт заказчика»', (await order()).join('|') === 'Доступы к хостингу|Сайт заказчика|Иван, технолог|Проверка вёрстки|Короткий промт|Длинная карточка' && (await allTitles()).join('|') === (await order()).join('|'), [await allTitles(), await order()]);
await page.reload();
await page.waitForSelector('.wc');
check('после перезагрузки порядок тот же', (await allTitles()).join('|') === (await order()).join('|'));
await page.screenshot({ path: `${SHOTS}/wall-drag-1920.png` });

console.log('\nПорядок: клавиатура и фильтр');
await cardEl('Сайт заказчика').locator('[data-card-grip]').focus();
await page.keyboard.press('Alt+ArrowDown');
await page.waitForTimeout(400);
check('Alt + ↓ опустил карточку', (await allTitles()).slice(0, 3).join('|') === 'Доступы к хостингу|Иван, технолог|Сайт заказчика', await allTitles());
check('фокус остался на значке', await page.evaluate(() => document.activeElement?.matches('[data-card-grip]')));
check('сервер знает порядок', (await order()).join('|') === (await allTitles()).join('|'));
await page.keyboard.press('Alt+ArrowUp');
await page.waitForTimeout(400);
check('Alt + ↑ вернул', (await allTitles()).slice(0, 3).join('|') === 'Доступы к хостингу|Сайт заказчика|Иван, технолог' && (await order()).join('|') === (await allTitles()).join('|'));
await page.locator('.picks label', { hasText: 'Промты' }).click();
await cardEl('Короткий промт').locator('[data-card-grip]').focus();
await page.keyboard.press('Alt+ArrowUp');
await page.waitForTimeout(400);
check('при фильтре порядок меняется среди видимых', (await titles()).join('|') === 'Короткий промт|Проверка вёрстки', await titles());
await page.locator('.picks label', { hasText: 'Все' }).click();
check('сервер: порядок всех карточек цел, промты поменялись местами', (await order()).join('|') === 'Доступы к хостингу|Сайт заказчика|Иван, технолог|Короткий промт|Проверка вёрстки|Длинная карточка' && (await allTitles()).join('|') === (await order()).join('|'), [await order(), await allTitles()]);
await cardEl('Короткий промт').locator('[data-card-grip]').focus();
await page.keyboard.press('Alt+ArrowDown');
await page.waitForTimeout(400);

console.log('\nОшибка сервера возвращает карточку');
await page.route('**/notes/reorder**', (route) => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'office_stale', message: 'Состав карточек изменился. Обнови страницу.', data: { status: 409 } }) }));
const beforeOrder = await allTitles();
await drag(cardEl('Иван, технолог'), cardEl('Доступы к хостингу'), { at: 'top' });
await page.waitForTimeout(500);
check('карточка вернулась на прежнее место', (await allTitles()).join('|') === beforeOrder.join('|'), await allTitles());
check('плашка называет причину', (await toastText()).some((t) => /Состав карточек изменился/.test(t)), await toastText());
await page.unroute('**/notes/reorder**');
check('на сервере порядок прежний', (await order()).join('|') === beforeOrder.join('|'));

console.log('\nНовая карточка');
await page.click('[data-card-new]');
await page.waitForSelector('dialog[open] .ProseMirror');
check('окно: выбор типа из четырёх, по умолчанию «Данные», поле заголовка', (await page.locator('dialog[open] .editor__type label').count()) === 4 && (await page.locator('dialog[open] .editor__type input:checked').getAttribute('value')) === 'data' && (await page.locator('dialog[open] .editor__title').getAttribute('placeholder')) === 'Заголовок карточки');
await typeBody('Тело без заголовка');
await page.keyboard.press('Control+Enter');
await page.waitForTimeout(500);
check('без заголовка не сохраняется: плашка, окно открыто, фокус в заголовке', (await toastText()).some((t) => /заголовок/.test(t)) && (await page.locator('dialog[open]').count()) === 1 && (await page.evaluate(() => document.activeElement?.classList.contains('editor__title'))), await toastText());
check('сервер: карточка не создана', (await order()).length === 6);
await page.fill('dialog[open] .editor__title', 'Доступы к почте');
await page.locator('dialog[open] .editor__type label', { hasText: 'Контакт' }).click();
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
check('Escape с правкой спрашивает подтверждение', await page.locator('dialog[open]').count() === 2, await page.locator('dialog[open]').count());
await page.locator('dialog[open]').last().locator('.btn', { hasText: 'Продолжить править' }).click();
await page.waitForTimeout(200);
await page.locator('dialog[open] .editor__title').click();
await page.keyboard.press('Control+Enter');
await page.waitForSelector('dialog[open]', { state: 'detached' });
await page.waitForTimeout(300);
const created = (await wall()).cards.at(-1);
check('карточка создана: заголовок, тип «Контакт», тело', created.title === 'Доступы к почте' && created.card_type === 'contact' && created.md.includes('Тело без заголовка'), created);
check('карточка появилась в конце стены с типом', (await allTitles()).at(-1) === 'Доступы к почте' && (await cardEl('Доступы к почте').getAttribute('data-type')) === 'contact');
check('счётчики: Все 7, Контакты 2', (await pillCount('all')) === 7 && (await pillCount('contact')) === 2);
await page.screenshot({ path: `${SHOTS}/wall-created-1920.png` });

console.log('\nПравка карточки');
await cardEl('Доступы к почте').hover();
await menuAct(cardEl('Доступы к почте'), 'Править');
await page.waitForSelector('dialog[open] .ProseMirror');
check('окно правки: заголовок и тип подставлены', (await page.locator('dialog[open] .editor__title').inputValue()) === 'Доступы к почте' && (await page.locator('dialog[open] .editor__type input:checked').getAttribute('value')) === 'contact');
await page.fill('dialog[open] .editor__title', 'Доступы к почте и DNS');
await page.locator('dialog[open] .editor__type label', { hasText: 'Промт' }).click();
await page.click('dialog[open] .ProseMirror');
await page.keyboard.press('Control+End');
await page.keyboard.type(' Дописано.');
await page.locator('dialog[open] .btn--primary').click();
await page.waitForSelector('dialog[open]', { state: 'detached' });
await page.waitForTimeout(300);
const edited = (await wall()).cards.at(-1);
check('сохранено: заголовок, тип, текст', edited.title === 'Доступы к почте и DNS' && edited.card_type === 'prompt' && edited.md.includes('Дописано.'), edited);
check('на экране карточка перекрашена в «Промт», кнопка «Копировать» появилась', (await cardEl('Доступы к почте и DNS').locator('[data-card-type]').innerText()).trim() === 'Промт' && (await cardEl('Доступы к почте и DNS').locator('[data-card-copy]').isVisible()));
check('счётчики: Контакты 1, Промты 3', (await pillCount('contact')) === 1 && (await pillCount('prompt')) === 3);

console.log('\nЗащита от затирания');
await menuAct(cardEl('Доступы к почте и DNS'), 'Править');
await page.waitForSelector('dialog[open] .ProseMirror');
await page.waitForTimeout(1200);
const fresh = (await wall()).cards.at(-1);
await s.api(`/notes/${fresh.id}`, { method: 'PATCH', body: { updated_at: fresh.updated_at, title: 'Правка с телефона' } });
await page.fill('dialog[open] .editor__title', 'Моя правка');
await page.locator('dialog[open] .btn--primary').click();
await page.waitForSelector('dialog[open] .diff');
check('конфликт: окно с двумя версиями', (await page.locator('dialog[open] .dialog__title').last().innerText()) === 'Карточку уже изменили', await page.locator('dialog[open] .dialog__title').allInnerTexts());
await page.locator('dialog[open] .btn', { hasText: 'Взять с сервера' }).click();
await page.waitForTimeout(300);
check('«Взять с сервера» подставил заголовок с сервера', (await page.locator('dialog[open] .editor__title').inputValue()) === 'Правка с телефона');
await page.locator('dialog[open] .btn--ghost', { hasText: 'Отменить' }).click();
await page.waitForSelector('dialog[open]', { state: 'detached' });
check('карточка на экране не менялась', (await allTitles()).includes('Доступы к почте и DNS'));

console.log('\nЧерновик');
await menuAct(cardEl('Правка с телефона'), 'Править').catch(async () => { await page.reload(); await page.waitForSelector('.wc'); await menuAct(cardEl('Правка с телефона'), 'Править'); });
await page.waitForSelector('dialog[open] .ProseMirror');
await page.fill('dialog[open] .editor__title', 'Черновик названия');
await page.locator('dialog[open] .editor__type label', { hasText: 'Ссылка' }).click();
await page.waitForTimeout(900);
check('черновик пишется (подвал)', /Черновик сохранён/.test(await page.locator('dialog[open] .editor__info').innerText()), await page.locator('dialog[open] .editor__info').innerText());
await page.reload();
await page.waitForSelector('.wc');
await menuAct(cardEl('Правка с телефона'), 'Править');
await page.waitForSelector('dialog[open] .dialog__title');
check('при повторном открытии предлагают восстановить', (await page.locator('dialog[open] .dialog__title').allInnerTexts()).some((t) => /черновик/i.test(t)), await page.locator('dialog[open] .dialog__title').allInnerTexts());
await page.locator('dialog[open] .btn', { hasText: 'Восстановить черновик' }).click();
await page.waitForTimeout(400);
check('черновик вернул заголовок и тип', (await page.locator('dialog[open] .editor__title').inputValue()) === 'Черновик названия' && (await page.locator('dialog[open] .editor__type input:checked').getAttribute('value')) === 'link');
await page.locator('dialog[open] .btn--ghost', { hasText: 'Отменить' }).last().click();
await page.waitForTimeout(300);
await page.locator('dialog[open] .btn', { hasText: 'Отменить правки' }).click();
await page.waitForSelector('dialog[open]', { state: 'detached' });
check('после отмены карточка прежняя', (await cardEl('Правка с телефона').getAttribute('data-type')) === 'prompt');

console.log('\nУдаление');
await cardEl('Правка с телефона').hover();
await menuAct(cardEl('Правка с телефона'), 'Удалить');
await page.waitForSelector('dialog[open]');
check('вопрос называет карточку', /Правка с телефона/.test(await page.locator('dialog[open]').innerText()));
await page.locator('dialog[open] .btn', { hasText: 'Отменить' }).click();
check('отмена оставляет карточку', (await allTitles()).includes('Правка с телефона'));
await menuAct(cardEl('Правка с телефона'), 'Удалить');
await page.locator('dialog[open] .btn--danger').click();
await page.waitForTimeout(500);
check('карточка удалена с экрана и с сервера', !(await allTitles()).includes('Правка с телефона') && (await order()).length === 6, await order());
check('счётчики вернулись: Все 6, Промты 2, Контакты 1', [await pillCount('all'), await pillCount('prompt'), await pillCount('contact')].join() === '6,2,1');
await page.locator('.picks label', { hasText: 'Ссылки' }).click();
await menuAct(cardEl('Сайт заказчика'), 'Удалить');
await page.locator('dialog[open] .btn--danger').click();
await page.waitForTimeout(500);
check('удалена последняя карточка типа: пилюля скрыта, фильтр сброшен на «Все»', await pill('link').isHidden() && (await page.locator('[data-type-filter]:checked').getAttribute('value')) === 'all' && (await titles()).length === 5, await titles());
await s.api('/notes', { method: 'POST', body: { scope: 'wall', node_id: project.id, title: 'Сайт заказчика', card_type: 'link', content_html: '<p><a href="https://dent.example.com">dent.example.com</a></p>', content_md: '[dent.example.com](https://dent.example.com)' } });
await page.reload();
await page.waitForSelector('.wc');

console.log('\nПравая колонка');
check('колонка открылась: «Сегодня» и чек-лист проекта, заметок проекта в ней нет (шаг 3а)', await page.locator('.rcol').isVisible() && (await page.locator('.rcol [data-snotes] .snote, [data-project-notes]').count()) === 0 && !(await page.locator('.rcol').innerText()).includes('Видна в колонке'));
check('карточки сводной в колонке заметок проекта не появились', !(await page.locator('.rcol').innerText()).includes('Доступы к хостингу'));
await page.screenshot({ path: `${SHOTS}/wall-side-1920.png` });
await page.click('.pathbar [data-side-toggle]');
await page.waitForTimeout(500);

console.log('\nШапка проекта и обмен');
const title = page.locator('[data-edit-title]');
await title.click();
await page.keyboard.press('Control+A');
await page.keyboard.type('Сводная переименована');
await page.keyboard.press('Enter');
await page.waitForTimeout(500);
check('название правится на месте, в заголовке окна остался «Информация: »', /^Информация: Сводная переименована/.test(await page.title()) && (await s.api('/projects')).data.some((p) => p.title === 'Сводная переименована'), await page.title());
await s.api(`/nodes/${project.id}`, { method: 'PATCH', body: { title: `Сводная браузер ${stamp}` } });
await openExport(page);
await ioMenu(page, 'Скопировать все данные проекта');
await page.waitForSelector('[data-toasts] .toast');
const clip = await page.evaluate(() => navigator.clipboard.readText());
check('«Скопировать все данные проекта» содержит сводную с карточками', /\n## Информация\n\n### Карточка: Доступы к хостингу \[данные\]/.test(clip) && clip.includes('### Карточка: Проверка вёрстки [промт]') && clip.includes('```prompt title="Проверка"'), clip.slice(-500));
await openExport(page);
await ioMenu(page, 'Скопировать проект');
await page.waitForTimeout(900);
check('«Скопировать проект» сводную не содержит', !/^## Информация$/m.test(await page.evaluate(() => navigator.clipboard.readText())));

console.log('\nИмпорт карточек из Markdown');
await openExport(page);
await ioMenu(page, 'Вставить данные из чата с ИИ');
await page.waitForSelector('dialog.dialog--import select:not([disabled])');
await page.fill('dialog.dialog--import textarea', '## Сводная\n### Карточка: Из чата [контакт]\nИмя: Пётр\n### Карточка: Ключ [данные]\nАПИ-ключ в менеджере\n### Карточка: Без названия не бывает\n');
await page.waitForTimeout(600);
const preview = await page.locator('dialog.dialog--import .import__preview').innerText();
check('предпросмотр: «Будет создано: 3 карточки», в дереве карточки с типом', /Будет создано: 3 карточки/.test(preview) && /Карточка «Из чата»/.test(preview) && /контакт/.test(preview), preview);
await page.screenshot({ path: `${SHOTS}/wall-import-1920.png` });
await page.locator('dialog.dialog--import .btn--primary').click();
await page.waitForLoadState('networkidle');
await page.waitForSelector('.wc');
await page.waitForTimeout(500);
check('импорт: карточки в конце, страница обновилась, итог плашкой', (await allTitles()).slice(-3).join('|') === 'Из чата|Ключ|Без названия не бывает' && (await toastText()).some((t) => /Создано: 3 карточки/.test(t)), [await allTitles(), await toastText()]);
check('у импортированной тип «Контакт»', (await cardEl('Из чата').getAttribute('data-type')) === 'contact');
for (const t of ['Из чата', 'Ключ', 'Без названия не бывает']) {
  const c = (await wall()).cards.find((x) => x.title === t);
  await s.api(`/notes/${c.id}`, { method: 'DELETE' });
}
await openExport(page);
await ioMenu(page, 'Вставить данные из чата с ИИ');
await page.waitForSelector('dialog.dialog--import select:not([disabled])');
const dirId = (await s.api(`/projects/${project.id}/tree`)).data.directions[0].id;
await page.fill('dialog.dialog--import textarea', '## Сводная\n### Карточка: К\nтекст');
await page.locator('dialog.dialog--import select').selectOption(String(dirId));
await page.waitForTimeout(600);
const preview2 = await page.locator('dialog.dialog--import .import__preview').innerText();
check('при месте назначения «направление» карточки не создаются, предупреждение', /Информация относится к проекту/.test(preview2) && /нет того, что можно создать/.test(preview2) && (await page.locator('dialog.dialog--import .btn--primary').isDisabled()), preview2);
await page.keyboard.press('Escape');

console.log('\nПустая стена, архив, гость');
await page.goto(`${BASE}/project/${empty.id}/wall/`);
await page.waitForSelector('[data-wall-grid]', { state: 'attached' });
check('пустая стена: подсказка, пилюли типов скрыты', (await page.locator('[data-wall-empty]').isVisible()) && (await page.locator('[data-type-pill]:visible').count()) === 0);
await page.click('[data-card-new]');
await page.waitForSelector('dialog[open] .ProseMirror');
await page.fill('dialog[open] .editor__title', 'Первая карточка');
await page.locator('dialog[open] .editor__type label', { hasText: 'Ссылка' }).click();
await page.locator('dialog[open] .btn--primary').click();
await page.waitForSelector('dialog[open]', { state: 'detached' });
await page.waitForTimeout(300);
check('карточка без тела: создана, подсказка скрыта, пилюля «Ссылки» появилась', (await page.locator('.wc').count()) === 1 && (await page.locator('[data-wall-empty]').isHidden()) && (await pill('link').isVisible()) && (await page.locator('.wcard [data-card-body]').isHidden()));
await page.goto(`${BASE}/project/${gone.id}/wall/`);
check('архивный проект: экран «в архиве»', (await page.locator('[data-wall-grid]').count()) === 0 && (await page.content()).includes('архив'));
await page.goto(`${BASE}/project/99999999/wall/`);
check('несуществующий проект: «Страница не найдена»', (await page.locator('[data-wall-grid]').count()) === 0);
const guest = await browser.newContext();
const gp = await guest.newPage();
await gp.goto(url);
check('гость уходит на вход', /wp-login\.php/.test(gp.url()), gp.url());
await guest.close();

console.log('\nСправочник');
await page.goto(`${BASE}/reference/`);
await page.waitForSelector('.wc');
check('заголовок «Справочник», без вкладок проекта и правой колонки', (await page.locator('h1.page-title').innerText()) === 'Справочник' && (await page.locator('.tabs').count()) === 0 && (await page.locator('.rcol').count()) === 0 && /^Справочник/.test(await page.title()));
check('в колонке значков отмечен «Справочник»', (await page.locator('.rail__item[aria-current="page"]').getAttribute('aria-label')) === 'Справочник');
check('карточки справочника на месте, чужих карточек проектов нет', (await allTitles()).includes(`Справочная ссылка ${stamp}`) && !(await allTitles()).includes('Доступы к хостингу'));
check('счётчик «Все» совпадает', (await pillCount('all')) === (await page.locator('.wc').count()));
await page.screenshot({ path: `${SHOTS}/reference-1920.png` });
await page.click('[data-card-new]');
await page.waitForSelector('dialog[open] .ProseMirror');
check('в редакторе справочника нет кнопки «Изображение»', (await page.locator('dialog[open] [data-tool="image"]').count()) === 0 && (await page.locator('dialog[open] [data-tool="bold"]').count()) === 1);
await page.fill('dialog[open] .editor__title', `Новая справочная ${stamp}`);
await page.locator('dialog[open] .editor__type label', { hasText: 'Промт' }).click();
await typeBody('Объясни регулярное выражение.');
await page.keyboard.press('Control+Enter');
await page.waitForSelector('dialog[open]', { state: 'detached' });
await page.waitForTimeout(300);
const created2 = (await ref()).cards.at(-1);
check('карточка справочника создана без проекта', created2.title === `Новая справочная ${stamp}` && created2.card_type === 'prompt' && created2.project_id === null && created2.scope === 'reference', created2);
check('у карточки-промта в справочнике есть «Копировать»', await cardEl(`Новая справочная ${stamp}`).locator('[data-card-copy]').isVisible());
await drag(cardEl(`Новая справочная ${stamp}`), cardEl(`Справочная ссылка ${stamp}`), { at: 'top' });
await page.waitForTimeout(300);
const refOrder = (await ref()).cards.map((c) => c.title);
check('порядок справочника меняется перетаскиванием и сохраняется', refOrder.indexOf(`Новая справочная ${stamp}`) < refOrder.indexOf(`Справочная ссылка ${stamp}`) && refOrder.join('|') === (await allTitles()).join('|'), [refOrder, await allTitles()]);
await cardEl(`Справочный промт ${stamp}`).locator('.prompt__copy').click();
check('копирование промта из справочника', (await page.evaluate(() => navigator.clipboard.readText())) === 'Проверь код на уязвимости.');
await page.evaluate(() => {
  const dt = new DataTransfer();
  dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'x.png', { type: 'image/png' }));
  document.querySelector('.wc [data-card-menu]');
});
await menuAct(cardEl(`Новая справочная ${stamp}`), 'Править');
await page.waitForSelector('dialog[open] .ProseMirror');
await page.evaluate(() => {
  const dt = new DataTransfer();
  dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'x.png', { type: 'image/png' }));
  document.querySelector('dialog[open] .ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
});
await page.waitForTimeout(400);
check('вставка картинки из буфера в справочнике: отказ плашкой, файл не загружен', (await toastText()).some((t) => /нет своих файлов/.test(t)), await toastText());
await page.locator('dialog[open] .btn--ghost', { hasText: 'Отменить' }).last().click();
await page.waitForSelector('dialog[open]', { state: 'detached' });
await menuAct(cardEl(`Новая справочная ${stamp}`), 'Удалить');
await page.locator('dialog[open] .btn--danger').click();
await page.waitForTimeout(400);
check('удаление карточки справочника', !(await allTitles()).includes(`Новая справочная ${stamp}`) && (await ref()).cards.length === refBefore.length + 2);
const guestRef = await browser.newContext();
const gr = await guestRef.newPage();
await gr.goto(`${BASE}/reference/`);
check('справочник гостю не открывается', /wp-login\.php/.test(gr.url()), gr.url());
await guestRef.close();

console.log('\nКартинка в карточке сводной');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const form = new FormData();
form.append('node_id', String(project.id));
form.append('file', new Blob([png], { type: 'image/png' }), 'pixel.png');
const up = await s.api('/files', { method: 'POST', form });
check('файл загружен к корню проекта', up.status === 201 && up.data.is_image, up);
const withImg = await card('wall', project.id, 'С картинкой', 'data', `Пиксель: ![pixel](${up.data.url})`);
check('картинка в карточке привязана к ней', (await s.api(`/notes/${withImg.id}`)).data.html.includes(up.data.url));
const fileUrl = `${BASE}${up.data.url}`;
const fileBefore = await s.raw(up.data.url);
check('файл отдаётся вошедшему', fileBefore.status === 200, fileBefore.status);
await s.api(`/notes/${withImg.id}`, { method: 'DELETE' });
const fileAfter = await s.raw(up.data.url);
check('после удаления карточки файл удалён вместе с ней', fileAfter.status === 404, fileAfter.status);
void fileUrl;

console.log('\nДерево проекта: откат переноса при ошибке сервера (4.3.1)');
const tp = await mkProject(`Откат дерева ${stamp}`);
const mkNode = async (parent_id, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
const dirA = (await s.api(`/projects/${tp.id}/tree`)).data.directions[0];
const dirB = await mkNode(tp.id, 'Вторая');
const dirC = await mkNode(tp.id, 'Третья');
for (const t of ['Т1', 'Т2', 'Т3']) await mkNode(dirA.id, t);
for (const t of ['Б1', 'Б2']) await mkNode(dirB.id, t);
const treeUrl = `${BASE}/project/${tp.id}/`;
const rowTitles = (dir) => page.evaluate((d) => [...document.querySelector(`[data-dir="${d}"] [data-list]`).children].map((li) => li.querySelector('[data-title]').textContent).join('|'), dir);
const dirTitles = () => page.evaluate(() => [...document.querySelectorAll('[data-dirs] .dcol > .dir')].map((sec) => sec.querySelector('[data-dir-title]').textContent).join('|'));
const serverTree = async () => {
  const dirs = (await s.api(`/projects/${tp.id}/tree`)).data.directions;
  return { dirs: dirs.map((d) => d.title).join('|'), tasks: Object.fromEntries(dirs.map((d) => [d.title, d.children.map((c) => c.title).join('|')])) };
};
const rowOf = (title) => page.locator('.tree > li', { hasText: title }).first();

// Перетаскивание за ручку: верх или низ цели задают сторону вставки.
async function dragBy(handle, target, { at = 'top' } = {}) {
  await handle.scrollIntoViewIfNeeded();
  const a = await handle.boundingBox();
  const b = await target.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 6, a.y + a.height / 2 + 10, { steps: 4 });
  const tx = b.x + b.width / 2;
  const ty = at === 'top' ? b.y + 8 : at === 'center' ? b.y + b.height / 2 : b.y + b.height - 8;
  await page.mouse.move(tx, ty - 8, { steps: 10 });
  await page.mouse.move(tx, ty, { steps: 6 });
  for (let i = 0; i < 4; i += 1) {
    await page.waitForTimeout(220);
    await page.mouse.move(tx + i, ty);
  }
  await page.mouse.up();
  await page.waitForTimeout(500);
}

await page.goto(treeUrl);
await page.waitForSelector('.tree > li');
const before = { a: await rowTitles(dirA.id), b: await rowTitles(dirB.id), dirs: await dirTitles() };
check('исходный порядок: Т1|Т2|Т3, Б1|Б2, три направления', before.a === 'Т1|Т2|Т3' && before.b === 'Б1|Б2' && before.dirs === `${dirA.title}|Вторая|Третья`, before);
const reloadTree = async () => {
  await page.goto(treeUrl);
  await page.waitForSelector('.tree > li');
};
const stable = async (name) => {
  const now = { a: await rowTitles(dirA.id), b: await rowTitles(dirB.id), dirs: await dirTitles() };
  const srv = await serverTree();
  return check(name, now.a === before.a && now.b === before.b && now.dirs === before.dirs && srv.tasks[dirA.title] === 'Т1|Т2|Т3' && srv.tasks['Вторая'] === 'Б1|Б2' && srv.dirs === before.dirs, { now, srv });
};

await page.route('**/nodes/*/move**', (route) => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'office_stale', message: 'Порядок устарел. Обнови страницу.', data: { status: 409 } }) }));
await page.route('**/directions/layout**', (route) => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'office_stale', message: 'Порядок устарел. Обнови страницу.', data: { status: 409 } }) }));

await reloadTree();
await dragBy(rowOf('Т3').locator('[data-grip]'), rowOf('Т1'), { at: 'top' });
await stable('Т3 вверх через две строки: при ошибке встала на прежнее место (Т1|Т2|Т3)');
check('плашка называет причину', (await toastText()).some((t) => /Порядок устарел/.test(t)), await toastText());

await reloadTree();
await dragBy(rowOf('Т2').locator('[data-grip]'), rowOf('Т1'), { at: 'top' });
await stable('Т2 вверх на одну строку: при ошибке на прежнем месте');

await reloadTree();
await dragBy(rowOf('Т1').locator('[data-grip]'), rowOf('Т3'), { at: 'bottom' });
await stable('Т1 вниз в конец: при ошибке на прежнем месте');

await reloadTree();
await dragBy(rowOf('Т3').locator('[data-grip]'), rowOf('Б1'), { at: 'top' });
await stable('Т3 в другое направление, над Б1: при ошибке вернулась в «Общее» на прежнее место');

await reloadTree();
await dragBy(rowOf('Т2').locator('[data-grip]'), rowOf('Б2'), { at: 'bottom' });
await stable('Т2 из середины в конец другого направления: при ошибке вернулась между Т1 и Т3');

await reloadTree();
await dragBy(page.locator(`[data-dir="${dirC.id}"] [data-dir-grip]`), page.locator(`[data-dir="${dirA.id}"] [data-dir-title]`), { at: 'top' });
await stable('направление «Третья» вверх на первое место: при ошибке на третьем месте');

await reloadTree();
await dragBy(page.locator(`[data-dir="${dirB.id}"] [data-dir-grip]`), page.locator(`[data-dir="${dirA.id}"] [data-dir-title]`), { at: 'top' });
await stable('направление «Вторая» вверх на одну позицию: при ошибке на прежнем месте');

await reloadTree();
await rowOf('Т3').locator('[data-title]').focus();
await page.keyboard.press('Alt+ArrowUp');
await page.waitForTimeout(400);
await stable('Alt + ↑ на Т3 при ошибке: на прежнем месте');

await reloadTree();
await page.locator(`[data-dir="${dirC.id}"] [data-dir-grip]`).focus();
await page.keyboard.press('Alt+ArrowUp');
await page.waitForTimeout(400);
await stable('Alt + ↑ на направлении «Третья» при ошибке: на прежнем месте');

await page.unroute('**/nodes/*/move**');
await page.unroute('**/directions/layout**');
await reloadTree();
await dragBy(rowOf('Т3').locator('[data-grip]'), rowOf('Т1'), { at: 'top' });
check('без ошибки перенос вверх работает и сервер согласен: Т3|Т1|Т2', (await rowTitles(dirA.id)) === 'Т3|Т1|Т2' && (await serverTree()).tasks[dirA.title] === 'Т3|Т1|Т2', [await rowTitles(dirA.id), await serverTree()]);
await dragBy(page.locator(`[data-dir="${dirC.id}"] [data-dir-grip]`), page.locator(`[data-dir="${dirA.id}"]`), { at: 'center' });
check('направление вверх без ошибки: Третья|…|Вторая, сервер согласен', (await dirTitles()).startsWith('Третья|') && (await serverTree()).dirs === (await dirTitles()), [await dirTitles(), await serverTree()]);

console.log('\nШирина экрана');
const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const columnsOf = () => page.evaluate(() => new Set([...document.querySelectorAll('.wc')].map((c) => Math.round(c.getBoundingClientRect().left))).size);
for (const w of [1366, 1100, 800]) {
  await page.setViewportSize({ width: w, height: 900 });
  await page.goto(url);
  await page.waitForSelector('.wc');
  check(`${w} px: страница не шире экрана, колонок карточек: ${await columnsOf()}`, await noOverflow());
  await page.screenshot({ path: `${SHOTS}/wall-${w}.png` });
  await page.click('.pathbar [data-side-toggle]');
  await page.waitForTimeout(500);
  check(`${w} px, колонка открыта: страница не шире экрана`, await noOverflow());
}
await page.setViewportSize({ width: 1920, height: 1080 });

console.log('\nТелефон 390 px');
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const pp = await phone.newPage();
const phoneErrors = [];
pp.on('pageerror', (e) => phoneErrors.push(String(e)));
await pp.goto(BASE + '/wp-login.php');
await pp.fill('#user_login', 'admin');
await pp.fill('#user_pass', 'admin-pass-1');
await pp.click('#wp-submit');
await pp.waitForLoadState('networkidle');
await pp.goto(url);
await pp.waitForSelector('.wc');
check('телефон: страница не шире экрана, одна колонка карточек', await pp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && new Set([...document.querySelectorAll('.wc')].map((c) => Math.round(c.getBoundingClientRect().left))).size === 1));
check('телефон: действия карточки видны без наведения', await pp.evaluate(() => [...document.querySelectorAll('.wc__more')].every((b) => getComputedStyle(b).opacity === '1')));
const grip = await pp.locator('[data-card-grip]').first().boundingBox();
check('телефон: значок перетаскивания не меньше 26 px', grip.width >= 26 && grip.height >= 26, grip);
await pp.screenshot({ path: `${SHOTS}/wall-phone-390.png` });
await pp.locator('.wc', { hasText: 'Длинная карточка' }).locator('[data-card-more]').tap();
check('телефон: длинная карточка раскрывается касанием', (await pp.locator('.wc', { hasText: 'Длинная карточка' }).locator('[data-card-body]').getAttribute('data-collapsed')) === null);
await pp.locator('.wc', { hasText: 'Доступы к хостингу' }).locator('[data-card-menu]').tap();
await pp.locator('.amenu:not([hidden]) .amenu__i', { hasText: 'Править' }).tap();
await pp.waitForSelector('dialog[open] .ProseMirror');
check('телефон: редактор карточки помещается в экран', await pp.evaluate(() => { const d = document.querySelector('dialog[open]').getBoundingClientRect(); return d.width <= window.innerWidth && d.left >= 0 && document.documentElement.scrollWidth <= window.innerWidth; }));
await pp.screenshot({ path: `${SHOTS}/wall-phone-editor-390.png` });
await pp.locator('dialog[open] .btn--ghost', { hasText: 'Отменить' }).last().tap();
await pp.goto(`${BASE}/reference/`);
await pp.waitForSelector('.wc');
check('телефон: справочник не шире экрана', await pp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
await pp.screenshot({ path: `${SHOTS}/reference-phone-390.png` });
check('телефон: ошибок скриптов нет', phoneErrors.length === 0, phoneErrors);
await phone.close();

console.log('\nРазделы информации проекта (браузер)');
await page.setViewportSize({ width: 1440, height: 900 });
await page.goto(url);
await page.waitForSelector('.wc');
check('пока разделов нет: кнопка «Разделы» есть, выпадающего списка разделов нет', (await page.locator('[data-sections-manage]').isVisible()) && (await page.locator('[data-section-menu]').count()) === 0);

// Создаём разделы «Тарифы» и «Контакты»
await page.click('[data-sections-manage]');
await page.locator('dialog[open] button', { hasText: 'Добавить раздел' }).waitFor({ state: 'visible' });
await page.locator('dialog[open] button', { hasText: 'Добавить раздел' }).click();
await page.locator('dialog[open] .sec-row input').nth(0).fill('Тарифы');
await page.locator('dialog[open] button', { hasText: 'Добавить раздел' }).click();
await page.locator('dialog[open] .sec-row input').nth(1).fill('Контакты');
await Promise.all([
  page.waitForNavigation({ waitUntil: 'networkidle' }),
  page.locator('dialog[open] button[type="submit"]').click(),
]);
await page.waitForSelector('[data-section-menu]');
check('после создания разделов появился выпадающий список «Раздел: Все»', await page.locator('[data-section-btn]').isVisible());

// Создаём карточку в разделе «Тарифы»
await page.click('[data-card-new]');
await page.waitForSelector('dialog[open] .ProseMirror');
await page.locator('dialog[open] [aria-label="Раздел проекта"] label', { hasText: 'Тарифы' }).click();
await page.locator('dialog[open] .editor__title').fill('Прайс-лист');
await typeBody('Базовый тариф');
await page.locator('dialog[open] .btn--primary').click();
await page.waitForSelector('.wc', { state: 'visible' });
await page.waitForTimeout(300);
check('новая карточка привязана к разделу «Тарифы»', (await cardEl('Прайс-лист').getAttribute('data-section')) !== '0');

// Редактируем карточку и меняем раздел на «Контакты»
await menuAct(cardEl('Прайс-лист'), 'Править');
await page.waitForSelector('dialog[open] .ProseMirror');
await page.locator('dialog[open] [aria-label="Раздел проекта"] label', { hasText: 'Контакты' }).click();
await page.locator('dialog[open] .btn--primary').click();
await page.waitForTimeout(300);
const contactsSecId = await page.locator('[data-section-list] label', { hasText: 'Контакты' }).locator('input').getAttribute('value');
check('редактирование карточки сменило раздел на «Контакты»', (await cardEl('Прайс-лист').getAttribute('data-section')) === contactsSecId);

// Фильтруем по разделу «Контакты»
await page.click('[data-section-btn]');
await page.locator('[data-section-list] label', { hasText: 'Контакты' }).click();
check('фильтр по разделу «Контакты» оставил только «Прайс-лист»', (await titles()).join('|') === 'Прайс-лист', await titles());

// Фильтруем по пустому разделу «Тарифы» → «Нет подходящих карточек» и кнопка «Сбросить фильтры»
await page.click('[data-section-btn]');
await page.locator('[data-section-list] label', { hasText: 'Тарифы' }).click();
check('пустой раздел показывает «Нет подходящих карточек»', await page.locator('[data-wall-nomatch]').isVisible());
await page.click('[data-wall-reset]');
check('«Сбросить фильтры» возвращает все карточки', (await titles()).length >= 7);

// Изоляция: в другом проекте (empty) разделов первого проекта нет
await page.goto(`${BASE}/project/${empty.id}/wall/`);
await page.waitForSelector('[data-wall="wall"]');
check('изоляция: в другом проекте выпадающего списка разделов нет', (await page.locator('[data-section-menu]').count()) === 0);

// 3 темы и 390 px на проекте с разделами
await page.goto(url);
await page.waitForSelector('[data-section-menu]');
for (const theme of ['light', 'dark', 'cold']) {
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
  await page.waitForTimeout(100);
  check(`тема ${theme}: нет горизонтальной прокрутки`, await noOverflow());
}
await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(200);
check('390 px с разделами: нет горизонтальной прокрутки', await noOverflow());
await page.setViewportSize({ width: 1440, height: 900 });

// Переименовываем «Контакты» → «Связь» и удаляем «Тарифы»
await page.click('[data-sections-manage]');
await page.waitForSelector('dialog[open] .sec-list');
await page.locator('dialog[open] .sec-row').nth(0).locator('[aria-label="Удалить раздел"]').click();
await page.locator('dialog[open] .sec-row').nth(0).locator('input').fill('Связь');
await Promise.all([
  page.waitForNavigation({ waitUntil: 'networkidle' }),
  page.locator('dialog[open] button[type="submit"]').click(),
]);
await page.waitForSelector('[data-section-menu]');
check('раздел переименован в «Связь», «Тарифы» удалён', (await page.locator('[data-section-list] label', { hasText: 'Связь' }).count()) === 1 && (await page.locator('[data-section-list] label', { hasText: 'Тарифы' }).count()) === 0);

// Удаляем последний раздел → карточка остаётся, меню разделов скрывается
await page.click('[data-sections-manage]');
await page.waitForSelector('dialog[open] .sec-list');
await page.locator('dialog[open] .sec-row').nth(0).locator('[aria-label="Удалить раздел"]').click();
await Promise.all([
  page.waitForNavigation({ waitUntil: 'networkidle' }),
  page.locator('dialog[open] button[type="submit"]').click(),
]);
await page.waitForSelector('.wc');
check('после удаления всех разделов карточка «Прайс-лист» осталась, меню разделов скрыто', (await cardEl('Прайс-лист').count()) === 1 && (await page.locator('[data-section-menu]').count()) === 0);

console.log('\nКонсоль');
const rejected = await page.evaluate(() => window.__rejections);
check('в консоли нет ошибок', errors.length === 0, errors);
check('нет необработанных отказов', rejected.length === 0, rejected);

// Справочник возвращается к исходному состоянию
for (const c of (await ref()).cards) if (!refBefore.includes(c.id)) await s.api(`/notes/${c.id}`, { method: 'DELETE' });
void ref1; void ref2; void hosting; void site; void ivan; void prompt; void plainPrompt; void long;

disposeConverter();
await browser.close();
summary();
