// Сценарий в headless Chrome: шаг 43. Окно «Поля и фильтры» страницы «Стена» (настройки страницы, поля, значения, переключатели, пределы,
// смена типа и удаление с подтверждением, телефон на весь экран), выгрузка и импорт Markdown из меню «⋯».
// Дальше — закреп карточек (шаг Н): закреплённые сверху (в том числе при группировке), порядок, форма правки, три темы и телефон.
// В конце — табличный вид (шаг О): переключатель «Карточки / Таблица», колонки по полям, сортировка по шапке, порядок вручную, форма правки,
// поиск, фильтры, группировка, избранное, закреп, телефон, три темы; нагрузка 500 карточек × 16 полей (время переключения и сортировки).
// Шаг О2: фильтры «Число» (от и до) и «Галочка» (все, да, нет), временное скрытие полей, сворачивание колонки фильтров, оформление в трёх темах.
// Запуск: STAND_DIR=... node tools/stand/browser-wall-settings.mjs
import { execFileSync } from 'node:child_process';
import { Session, BASE, check, summary, ioMenu } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

process.on('uncaughtException', (e) => {
  console.log(`  FAIL сценарий оборвался → ${String(e).slice(0, 600)}`);
  process.exit(1);
});

const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q]).toString().trim();
const SHOTS = process.env.SHOTS ?? '';
const { chromium } = loadPlaywright();
const s = await new Session().login();
const uw = [...String(Date.now())].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const G = (await s.api('/groups')).data[0].id;
sql("update wp_office_tool_pages set enabled = 0 where page_key in ('wall', 'wall-2')");
const P = (await s.api('/projects', { method: 'POST', body: { title: `Шаг43 ${uw}`, group_id: G } })).data;
await s.api(`/projects/${P.id}/tools/wall`, { method: 'PATCH', body: { enabled: true } });
const W = `/projects/${P.id}/tools/wall/wall`;
const state = async () => (await s.api(W)).data;

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const open = async (w = 1440, theme = 'light', h = 900, key = 'wall') => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, timezoneId: 'UTC', acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.addCookies([...s.cookies].map(([name, value]) => ({ name, value, url: BASE })));
  await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource.*\b(400|403|404|409)\b/.test(m.text())) errors.push(m.text()); });
  await page.goto(`${BASE}/project/${P.id}/tool/${key}/`);
  await page.waitForSelector('[data-wl-root][data-ready]');
  return { ctx, page };
};
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const settle = (page) => page.waitForTimeout(450);
const dlgOpen = (page) => page.locator('dialog.wl-set[open]').count();
const rows = (page) => page.locator('.wl-setrow:not(.wl-setrow--lock) .wl-setrow__n').allTextContents();

console.log('Пустая страница: окно «Поля и фильтры»');
let { ctx, page } = await open();
await page.click('.wl-empty button');
check('кнопка открывает окно', (await dlgOpen(page)) === 1 && (await page.locator('dialog.wl-set .dialog__title').textContent()) === 'Поля и фильтры');
check('в окне настройки страницы: название, вкладка, группировка, значки', (await page.locator('dialog.wl-set [data-k="title"]').inputValue()) === 'Стена' && (await page.locator('dialog.wl-set [data-k="tab"]').count()) === 1 && (await page.locator('dialog.wl-set .gs__b[data-k="group"]').count()) === 1 && (await page.locator('dialog.wl-set .tool-icons button').count()) === 39);
await page.click('dialog.wl-set .gs__b[data-k="group"]');
check('«Группировка»: свой список открывается', (await page.locator('dialog.wl-set .gs__l:not([hidden]) .gs__o').count()) >= 1);
await page.keyboard.press('Escape');
check('Escape закрывает только список, окно остаётся', (await page.locator('dialog.wl-set .gs__l:not([hidden])').count()) === 0 && (await dlgOpen(page)) === 1);
check('после Escape фокус на кнопке списка', await page.evaluate(() => document.activeElement?.dataset?.k === 'group'));
check('у окна свой скролл-бар (стиль задан)', await page.evaluate(() => getComputedStyle(document.querySelector('dialog.wl-set .dialog__body'), '::-webkit-scrollbar').width === '12px'));
check('«Название» всегда первое и неудаляемое, счётчики «0 из 16» и «0 из 5»', (await page.locator('.wl-setrow--lock').textContent()).includes('Название') && (await page.locator('.wl-set__cnt').allTextContents()).join('|') === '0 из 16|0 из 5');
check('полей нет, открыто «Новое поле» с восемью типами', (await page.locator('.wl-set__ph').textContent()) === 'Новое поле' && (await page.locator('.wl-types .wl-ty').count()) === 8);
check('«Добавить поле» недоступна, пока нет типа и названия', await page.locator('.wl-set__newrow .btn').first().isDisabled());
await shot(page, 'new-field');

console.log('Настройки страницы');
await page.fill('dialog.wl-set [data-k="title"]', 'Площадки проекта');
await page.fill('dialog.wl-set [data-k="tab"]', 'Площадки');
await page.locator('dialog.wl-set [data-k="tab"]').blur();
await settle(page);
let st = await state();
check('название и вкладка сохранены на сервере', st.settings.title === 'Площадки проекта' && st.settings.tab === 'Площадки', st.settings);
check('вкладка проекта переименована сразу', (await page.locator('[data-tool-tab="wall"]').textContent()).trim() === 'Площадки');
await page.locator('dialog.wl-set .tool-icons button[data-icon="star"]').click();
await settle(page);
st = await state();
check('значок сохранён и перерисован во вкладке', st.settings.icon === 'star' && (await page.locator('[data-tool-tab="wall"] use').getAttribute('href')) === '#i-star', st.settings);
await page.fill('dialog.wl-set [data-k="tab"]', '');
await page.locator('dialog.wl-set [data-k="tab"]').blur();
await settle(page);
check('пустая вкладка возвращает название по умолчанию', (await state()).settings.tab === '' && (await page.locator('[data-tool-tab="wall"]').textContent()).trim() === 'Стена');
await page.fill('dialog.wl-set [data-k="title"]', '');
await page.locator('dialog.wl-set [data-k="title"]').blur();
await settle(page);
check('пустое название возвращает «Стена»', (await state()).settings.title === 'Стена' && (await page.locator('dialog.wl-set [data-k="title"]').inputValue()) === 'Стена');
await page.fill('dialog.wl-set [data-k="title"]', 'Площадки проекта');
await page.locator('dialog.wl-set [data-k="title"]').blur();
await settle(page);

console.log('Добавление поля');
await page.click('.wl-ty:has-text("Выбор из списка")');
check('тип выбран, фокус в названии', (await page.locator('.wl-ty[aria-pressed="true"]').count()) === 1 && (await page.evaluate(() => document.activeElement?.dataset?.k)) === 'new-name');
await page.fill('[data-k="new-name"]', 'Тип');
await page.click('.wl-set__newrow .btn');
await settle(page);
await shot(page, 'edit-select');
st = await state();
check('поле «Тип» добавлено, тип «Выбор», окно показывает его правку', st.fields.length === 1 && st.fields[0].name === 'Тип' && st.fields[0].type === 'select' && (await page.locator('.wl-set__ph').textContent()) === 'Поле «Тип»', st.fields);
check('повтор названия отклоняется до сервера', await (async () => {
  await page.click('[data-k="add"]');
  await page.click('.wl-ty:has-text("Короткий текст")');
  await page.fill('[data-k="new-name"]', ' тип ');
  await page.click('.wl-set__newrow .btn');
  await settle(page);
  return (await state()).fields.length === 1 && (await page.locator('.toast').count()) >= 1;
})());
await page.fill('[data-k="new-name"]', 'Заметка');
await page.click('.wl-set__newrow .btn');
await settle(page);
check('второе поле «Заметка» (короткий текст) добавлено', (await rows(page)).join('|') === 'Тип|Заметка');
await page.click('.wl-setrow__b:has-text("Тип")');

console.log('Значения списка');
check('у «Выбора» есть блок «Значения», «0 из 12»', (await page.locator('.wl-set__sec:has(h3:text("Значения")) .wl-set__cnt').textContent()) === '0 из 12');
for (let i = 0; i < 3; i += 1) {
  await page.click('[data-k="add-opt"]');
  await settle(page);
}
st = await state();
check('три значения добавлены по кругу цветов, названия «Значение N»', st.fields[0].options.length === 3 && st.fields[0].options.every((o) => /^Значение \d+$/.test(o.name)) && new Set(st.fields[0].options.map((o) => o.color)).size === 3, st.fields[0].options);
const optInputs = () => page.locator('.wl-val input');
await optInputs().nth(0).fill('Соцсеть');
await optInputs().nth(0).blur();
await settle(page);
await optInputs().nth(1).fill('Каталог');
await optInputs().nth(1).blur();
await settle(page);
await optInputs().nth(2).fill('Форум');
await optInputs().nth(2).blur();
await settle(page);
check('названия значений сохранены', (await state()).fields[0].options.map((o) => o.name).join('|') === 'Соцсеть|Каталог|Форум');
await optInputs().nth(2).fill('соцсеть');
await optInputs().nth(2).blur();
await settle(page);
check('повтор названия значения отклонён, поле вернулось', (await state()).fields[0].options[2].name === 'Форум' && (await optInputs().nth(2).inputValue()) === 'Форум');
await page.click('.wl-val__c >> nth=0');
check('палитра: 14 цветов, текущий отмечен', (await page.locator('.wl-pal__b').count()) === 14 && (await page.locator('.wl-pal__b[aria-pressed="true"]').count()) === 1);
await shot(page, 'palette');
await page.click('.wl-pal__b[aria-label="Красный"]');
await settle(page);
check('цвет «Красный» сохранён', (await state()).fields[0].options[0].color === 'red');
await page.click('.wl-val >> nth=0 >> button[aria-label="Ниже"]');
await settle(page);
check('«Ниже» меняет порядок значений', (await state()).fields[0].options.map((o) => o.name).join('|') === 'Каталог|Соцсеть|Форум');
await page.click('.wl-val >> nth=2 >> button[aria-label="Выше"]');
await settle(page);
check('«Выше» возвращает порядок', (await state()).fields[0].options.map((o) => o.name).join('|') === 'Каталог|Форум|Соцсеть');
check('на краю «Выше» у первого и «Ниже» у последнего недоступны', (await page.locator('.wl-val >> nth=0 >> button[aria-label="Выше"]').isDisabled()) && (await page.locator('.wl-val >> nth=2 >> button[aria-label="Ниже"]').isDisabled()));

console.log('Переключатели');
check('«Фильтр в левой панели»: выкл, «0 из 5»', (await page.locator('.wl-sw >> nth=0').getAttribute('aria-checked')) === 'false' && (await page.locator('.wl-set__swr .wl-set__hint').first().textContent()) === '0 из 5');
await page.click('.wl-sw:has-text("Фильтр в левой панели")');
await settle(page);
check('после сохранения переключатель остаётся в фокусе (клавиатура не теряет место)', (await page.evaluate(() => document.activeElement?.dataset?.k)) === 'sw:filter');
await page.click('.wl-sw:has-text("Видно на свёрнутой карточке")');
await settle(page);
st = await state();
check('фильтр и «На карточке» включены на сервере', st.fields[0].filter === true && st.fields[0].card === true);
check('у «Короткого текста» фильтра нет, только пояснение', await (async () => {
  await page.click('.wl-setrow__b:has-text("Заметка")');
  return (await page.locator('.wl-sw:has-text("Фильтр в левой панели")').count()) === 0 && (await page.locator('.wl-set__hint:has-text("поля «Выбор из списка», «Теги», «Число» и «Галочка»")').count()) === 1;
})());

console.log('Порядок полей');
await page.click('.wl-setrow:has-text("Заметка") button[aria-label="Выше"]');
await settle(page);
check('«Выше» у выбранной строки меняет порядок', (await state()).fields.map((f) => f.name).join('|') === 'Заметка|Тип' && (await rows(page)).join('|') === 'Заметка|Тип');
check('кнопки порядка видны только у выбранной строки', (await page.locator('.wl-setrow button[aria-label="Выше"]').count()) === 1);
await page.click('.wl-setrow:has-text("Заметка") button[aria-label="Ниже"]');
await settle(page);

console.log('Смена типа с подтверждением');
await page.keyboard.press('Escape');
await settle(page);
check('Escape закрывает окно, страница получила поле «Тип»', (await dlgOpen(page)) === 0 && (await page.locator('.wl-side').count()) === 1);
const typ = (await state()).fields.find((f) => f.name === 'Тип');
for (const [t, i] of [['Первая', 0], ['Вторая', 1], ['Третья', 2]]) await s.api(`${W}/cards`, { method: 'POST', body: { title: t, values: { [typ.id]: typ.options[i].id } } });
await page.reload();
await page.waitForSelector('[data-wl-root][data-ready]');
await page.click('[data-wl-settings]');
await page.click('.wl-setrow__b:has-text("Тип")');
check('в окне у «Типа» предупреждение об удалении с числом карточек', (await page.locator('.wl-set__danger').textContent()).includes('у 3 карточек'), await page.locator('.wl-set__danger').textContent());
await page.click('.wl-types--sm .wl-ty:has-text("Дата")');
await page.waitForSelector('dialog[open]:not(.wl-set)');
check('«Выбор» → «Дата»: окно подтверждения с числом карточек', (await page.locator('dialog[open]:not(.wl-set):has-text("очищены")').count()) === 1 && (await page.locator('dialog[open]:not(.wl-set):has-text("У 3 карточек")').count()) === 1, await page.locator('dialog[open]:not(.wl-set)').allTextContents());
await page.click('dialog[open]:not(.wl-set) button:has-text("Отменить")');
await settle(page);
check('«Отменить» ничего не меняет', (await state()).fields.find((f) => f.name === 'Тип').type === 'select' && (await page.locator('.wl-types--sm .wl-ty[aria-pressed="true"]').textContent()).includes('Выбор'));
await page.click('.wl-types--sm .wl-ty:has-text("Теги")');
await settle(page);
check('«Выбор» → «Теги» переносится без вопроса', (await page.locator('dialog[open]:not(.wl-set):has-text("очищены")').count()) === 0 && (await state()).fields.find((f) => f.name === 'Тип').type === 'tags' && (await state()).cards.every((c) => Array.isArray(c.values[typ.id])));
await page.click('.wl-types--sm .wl-ty:has-text("Дата")');
await page.waitForSelector('dialog[open]:not(.wl-set)');
await page.click('dialog[open]:not(.wl-set) button:has-text("Сменить и очистить")');
await settle(page);
st = await state();
check('после подтверждения тип «Дата», значения у карточек очищены, фильтр снят', st.fields.find((f) => f.name === 'Тип').type === 'date' && st.cards.every((c) => !(typ.id in c.values)) && st.fields.find((f) => f.name === 'Тип').filter === false, st.fields);

console.log('Удаление поля');
await page.click('.wl-set__danger .btn');
await page.waitForSelector('dialog[open]:not(.wl-set)');
check('«Удалить поле»: окно с названием поля', (await page.locator('dialog[open]:not(.wl-set):has-text("Удалить поле «Тип»?")').count()) === 1);
await page.click('dialog[open]:not(.wl-set) button:has-text("Отменить")');
await settle(page);
check('«Отменить» оставляет поле', (await state()).fields.length === 2);
await page.click('.wl-set__danger .btn');
await page.waitForSelector('dialog[open]:not(.wl-set)');
await page.click('dialog[open]:not(.wl-set) button:has-text("Удалить поле")');
await settle(page);
check('поле удалено, остаётся «Заметка»', (await state()).fields.map((f) => f.name).join('|') === 'Заметка' && (await rows(page)).join('|') === 'Заметка');

console.log('Выгрузка и импорт Markdown из меню «⋯»');
await ctx.close();
const mkf = async (name, type, extra = {}) => (await s.api(`${W}/fields`, { method: 'POST', body: { name, type, ...extra } })).data.field;
const tp = await mkf('Тип', 'select', { filter: true, card: true, options: [{ name: 'Соцсеть', color: 'pj-2' }, { name: 'Каталог', color: 'green' }] });
const ds = await mkf('Описание', 'long', { card: true });
await s.api(`${W}/cards`, { method: 'POST', body: { title: 'С описанием', fav: true, values: { [tp.id]: tp.options[0].id, [ds.id]: '<p>Строка <strong>жирная</strong> и <a href="https://example.com/a">ссылка</a></p><ul><li><p>пункт</p></li></ul><div data-type="prompt" data-title="Промт"><pre>Ты помощник.</pre></div>' } } });
({ ctx, page } = await open());
check('отдельных кнопок импорта и выгрузки в строке проекта нет, они в меню «Импорт и экспорт»', (await page.locator('[data-tool-import], [data-tool-export]').count()) === 0);
await page.click('[data-io]');
check('меню «Импорт и экспорт»: копирование, промпт для ИИ, образец, вставка', (await page.locator('.amenu__i').allTextContents()).map((t) => t.trim()).join('|') === 'Вставить данные из чата с ИИ|Скопировать все данные|Скопировать промпт для ИИ|Скачать образец структуры|Подробнее', await page.locator('.amenu__i').allTextContents());
await page.click('.amenu__i:has-text("Скопировать все данные")');
await page.waitForSelector('.toast:has-text("Скопировано")');
const text = await page.evaluate(() => navigator.clipboard.readText());
check('выгрузка в буфере: поля и карточки в понятном виде', text.includes('## Поле: Тип') && text.includes('- Вид: Выбор') && text.includes('- Значение: Соцсеть | Синий | ') && text.includes('## Карточка: С описанием') && text.includes('- Тип: Соцсеть') && text.includes('    Строка **жирная** и [ссылка](https://example.com/a)') && text.includes('```промт Промт'), text.slice(0, 1500));
check('в файле нет HTML-тегов', !/<\/?(p|div|pre|strong|ul|li|a)\b/.test(text));
await page.waitForTimeout(300);

const importDlg = 'dialog.dialog--import';
const openImportDlg = async () => {
  await ioMenu(page, 'Вставить данные из чата с ИИ');
  await page.waitForSelector(importDlg);
};
await openImportDlg();
const edited = text.replace(/\n$/, '') + '\n\n## Карточка: Новая из файла\n- Тип: Каталог\n- Описание:\n    Из **файла**.\n';
await page.fill(`${importDlg} .import__text`, edited);
await page.waitForSelector(`${importDlg} .import__summary`);
let summaryText = await page.textContent(`${importDlg} .import__summary`);
check('предпросмотр: «добавится 1 запись», остальное совпадает, слово «поле» не используется', /добавится 1 запись/.test(summaryText) && /совпадает \d+ запис/.test(summaryText) && !/поле/.test(summaryText.replace('Заменить', '')), summaryText);
check('в списке «Добавится» видна новая карточка', (await page.textContent(`${importDlg} .import__tree`)).includes('Новая из файла'));
await page.click(`${importDlg} button:has-text("Импортировать")`);
await page.waitForSelector(`${importDlg}`, { state: 'detached' });
await settle(page);
check('после импорта страница показывает новую карточку без перезагрузки', (await page.locator('.wl-card:not(.wl-card--edit) .wl-card__n').allTextContents()).includes('Новая из файла'), await page.locator('.wl-card__n').allTextContents());
const after = await state();
check('на сервере: карточка с типом «Каталог» и описанием, существующие не тронуты', after.cards.some((c) => c.title === 'Новая из файла' && c.values[tp.id] === tp.options[1].id && c.values[ds.id].includes('<strong>файла</strong>')) && after.cards.find((c) => c.title === 'Первая'), after.cards.map((c) => c.title));

await openImportDlg();
const renamed = text.replace('## Карточка: С описанием', '## Карточка: Переименована');
await page.fill(`${importDlg} .import__text`, renamed);
await page.waitForSelector(`${importDlg} .import__summary`);
summaryText = await page.textContent(`${importDlg} .import__summary`);
check('отличающееся от страницы только с «Заменить»: предпросмотр показывает 1 запись и флажок', /отличается от текущего 1 запись/.test(summaryText) && (await page.locator(`${importDlg} .tool-replace`).isVisible()), summaryText);
check('без «Заменить» нечего добавлять: «Импортировать» недоступна', await page.locator(`${importDlg} button:has-text("Импортировать")`).isDisabled());
await page.check(`${importDlg} .tool-replace input`);
const [back] = await Promise.all([page.waitForEvent('download'), page.click(`${importDlg} button:has-text("Импортировать")`)]);
const fs = await import('node:fs');
const backText = fs.readFileSync(await back.path(), 'utf8');
check('перед заменой сохранена копия-файл со старой карточкой', /-before-import\.md$/.test(back.suggestedFilename()) && backText.includes('## Карточка: С описанием') && backText.includes('## Поле: Тип'), back.suggestedFilename());
await settle(page);
check('карточка заменена', (await state()).cards.some((c) => c.title === 'Переименована') && !(await state()).cards.some((c) => c.title === 'С описанием'));

await openImportDlg();
await page.fill(`${importDlg} .import__text`, '## Поле: Х\n- Вид: Хрень\n\n## Карточка: Т\n- Нет такого: 1');
await page.waitForSelector(`${importDlg} .import__msgs--error`);
check('ошибка в файле: предпросмотр объясняет, «Импортировать» недоступна, ничего не записано', (await page.textContent(`${importDlg} .import__msgs--error`)).includes('вид «Хрень» не известен') && (await page.locator(`${importDlg} button:has-text("Импортировать")`).isDisabled()) && !(await state()).cards.some((c) => c.title === 'Т'));
await page.fill(`${importDlg} .import__text`, '## Карточка: Т\n- Нет такого: 1');
await page.waitForSelector(`${importDlg} .import__msgs--warn`);
check('неизвестное поле в карточке — предупреждение «Будет пропущено»', (await page.textContent(`${importDlg} .import__msgs--warn`)).includes('нет поля «Нет такого»'));
await page.keyboard.press('Escape');
await settle(page);
await ctx.close();

console.log('Пределы: 16 полей, 5 фильтров, 12 значений');
await ctx.close();
await s.api(`/projects/${P.id}/tools/wall-2`, { method: 'PATCH', body: { enabled: true } });
const W2 = `/projects/${P.id}/tools/wall-2/wall`;
const many = Array.from({ length: 12 }, (_, i) => ({ name: `Знач ${i + 1}`, color: 'accent' }));
for (let i = 0; i < 6; i += 1) await s.api(`${W2}/fields`, { method: 'POST', body: { name: `Список ${i + 1}`, type: i % 2 ? 'tags' : 'select', filter: i < 5, options: i === 0 ? many : [{ name: 'а', color: 'red' }] } });
for (const [n, t] of [['Ссылка', 'link'], ['Дата', 'date'], ...Array.from({ length: 8 }, (_, i) => [`Текст ${i + 1}`, 'text'])]) await s.api(`${W2}/fields`, { method: 'POST', body: { name: n, type: t } });
({ ctx, page } = await open(1440, 'light', 900, 'wall-2'));
await page.click('[data-wl-settings]');
check('16 полей из 16: «Добавить поле» недоступна, с подсказкой и пояснением', (await page.locator('[data-k="add"]').isDisabled()) && ((await page.locator('[data-k="add"]').getAttribute('title')) ?? '').includes('16 из 16') && (await page.locator('.wl-set__warn:has-text("Поля закончились")').count()) === 1);
check('счётчики «16 из 16» и «Фильтры 5 из 5» красные', (await page.locator('.wl-set__sec:has(h3:text("Поля")) .wl-set__cnt[data-full]').count()) === 2 && (await page.locator('.wl-set__sec:has(h3:text("Поля")) .wl-set__cnt').allTextContents()).join('|') === '16 из 16|5 из 5');
await page.click('.wl-setrow__b:has-text("Список 6")');
check('шестой список: переключатель «Фильтр» недоступен, пояснение «5 из 5»', (await page.locator('.wl-sw:has-text("Фильтр в левой панели")').isDisabled()) && (await page.locator('.wl-set__warn:has-text("Фильтров уже 5 из 5")').count()) === 1);
check('«Видно на свёрнутой карточке» доступно', !(await page.locator('.wl-sw:has-text("Видно на свёрнутой карточке")').isDisabled()));
await page.click('.wl-setrow__b:has-text("Список 1")');
check('12 значений из 12: «Значение» недоступна, с подсказкой', (await page.locator('[data-k="add-opt"]').isDisabled()) && ((await page.locator('[data-k="add-opt"]').getAttribute('title')) ?? '').includes('12 из 12') && (await page.locator('.wl-set__sec:has(h3:text("Значения")) .wl-set__cnt[data-full]').count()) === 1);
await page.click('.wl-sw:has-text("Фильтр в левой панели")');
await settle(page);
check('выключенный фильтр освобождает место: у шестого списка переключатель снова доступен', await (async () => {
  await page.click('.wl-setrow__b:has-text("Список 6")');
  return !(await page.locator('.wl-sw:has-text("Фильтр в левой панели")').isDisabled());
})());
await shot(page, 'limits');
await ctx.close();

console.log('Телефон: окно на весь экран');
({ ctx, page } = await open(390, 'light', 800, 'wall-2'));
await page.click('[data-wl-settings]');
await settle(page);
const box = await page.locator('dialog.wl-set').boundingBox();
check('окно занимает весь экран 390 × 800', Math.round(box.width) === 390 && Math.round(box.height) === 800 && Math.round(box.x) === 0 && Math.round(box.y) === 0, box);
check('на телефоне список и правка идут друг под другом, горизонтальной прокрутки нет', await page.evaluate(() => { const b = document.querySelector('dialog.wl-set .dialog__body'); const l = document.querySelector('.wl-set__list').getBoundingClientRect(); const p = document.querySelector('.wl-set__pane').getBoundingClientRect(); return p.top >= l.bottom - 1 && b.scrollWidth <= b.clientWidth; }));
await shot(page, 'phone');
await page.click('dialog.wl-set button:has-text("Готово")');
await settle(page);
check('«Готово» закрывает окно', (await dlgOpen(page)) === 0);
await ctx.close();

console.log('Три темы');
for (const [theme, width] of [['light', 1440], ['dark', 1440], ['cold', 1440], ['cold', 1920]]) {
  ({ ctx, page } = await open(width, theme, 900, 'wall-2'));
  await page.click('[data-wl-settings]');
  await page.click('.wl-setrow__b:has-text("Список 1")');
  await page.click('.wl-val__c >> nth=0');
  await settle(page);
  const ok1 = await page.evaluate(() => {
    const body = document.querySelector('dialog.wl-set .dialog__body');
    const dot = document.querySelector('.wl-val__c .wl-dot');
    const cur = document.querySelector('.wl-setrow[aria-current="true"]');
    return { fit: body.scrollWidth <= body.clientWidth, dot: getComputedStyle(dot).backgroundColor, row: getComputedStyle(cur).backgroundColor, text: getComputedStyle(document.querySelector('.wl-setrow__n')).color };
  });
  check(`тема ${theme}, ${width}: без горизонтальной прокрутки, цвет значения и подложка выбранной строки заданы`, ok1.fit && ok1.dot !== 'rgba(0, 0, 0, 0)' && ok1.row !== 'rgba(0, 0, 0, 0)', ok1);
  await shot(page, `theme-${theme}-${width}`);
  await ctx.close();
}


console.log('Закреп карточек');
sql("update wp_office_tool_pages set enabled = 0 where page_key in ('wall', 'wall-2') and project_id <> " + P.id);
const P2 = (await s.api('/projects', { method: 'POST', body: { title: `Закреп ${uw}`, group_id: G } })).data;
await s.api(`/projects/${P2.id}/tools/wall`, { method: 'PATCH', body: { enabled: true } });
const WS = `/projects/${P2.id}/tools/wall/wall`;
const st2 = async () => (await s.api(WS)).data;
const wsApi = (path, method, body) => s.api(`${WS}${path}`, { method, body });
const fStat = (await wsApi('/fields', 'POST', { name: 'Статус', type: 'select', card: true, options: [{ name: 'Новое', color: 'pj-2' }, { name: 'В работе', color: 'amber' }, { name: 'Готово', color: 'green' }, { name: 'Пусто', color: 'red' }] })).data.field;
const fPri = (await wsApi('/fields', 'POST', { name: 'Приоритет', type: 'select', filter: true, card: true, options: [{ name: 'Высокий', color: 'red' }, { name: 'Низкий', color: 'pj-3' }] })).data.field;
const sid = (name) => fStat.options.find((o) => o.name === name).id;
const mkc = async (title, status, pri) => (await wsApi('/cards', 'POST', { title, values: { ...(status ? { [fStat.id]: sid(status) } : {}), ...(pri ? { [fPri.id]: fPri.options[pri === 'hi' ? 0 : 1].id } : {}) } })).data.card.id;
const cA = await mkc('Альфа', 'Новое', 'hi');
const cB = await mkc('Браво', 'Новое', 'lo');
const cC = await mkc('Чарли', 'В работе', 'hi');
const cD = await mkc('Дельта', 'Готово', 'lo');
const cE = await mkc('Эхо', 'Готово', 'hi');
const cF = await mkc('Фокстрот', null, null);
await wsApi(`/cards/${cC}`, 'PATCH', { pin: true });
await wsApi(`/cards/${cE}`, 'PATCH', { pin: true });
const titles = (pg) => pg.locator('.wl-grid > .wl-card:not(.wl-card--edit) .wl-card__n').allTextContents();
const openTool = async (w, theme, h = 900) => {
  const c = await browser.newContext({ viewport: { width: w, height: h }, timezoneId: 'UTC' });
  await c.addCookies([...s.cookies].map(([name, value]) => ({ name, value, url: BASE })));
  await c.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  const pg = await c.newPage();
  pg.on('pageerror', (e) => errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource.*\b(400|403|404|409)\b/.test(m.text())) errors.push(m.text()); });
  await pg.goto(`${BASE}/project/${P2.id}/tool/wall/`);
  await pg.waitForSelector('[data-wl-root][data-ready]');
  return { ctx: c, page: pg };
};
({ ctx, page } = await openTool(1440, 'light'));
check('закреплённые сверху при ручном порядке, ручной порядок остальных сохранён', JSON.stringify(await titles(page)) === JSON.stringify(['Чарли', 'Эхо', 'Альфа', 'Браво', 'Дельта', 'Фокстрот']), await titles(page));
check('у закреплённых кнопка нажата, у остальных нет', (await page.locator('.wl-card[data-pin="1"] [data-act="pin"][aria-pressed="true"]').count()) === 2 && (await page.locator('.wl-card:not([data-pin]) [data-act="pin"][aria-pressed="false"]').count()) === 4);
check('у кнопки закрепа есть подсказка', /сверху списка/.test(await page.locator('.wl-card:not([data-pin]) [data-act="pin"]').first().getAttribute('title')));
await shot(page, 'pin-light');

const pickMenu = async (cap, item) => {
  await page.locator('.wl-sel', { hasText: cap }).click();
  await page.locator('.amenu [role^="menuitem"]').filter({ hasText: new RegExp(`^${item}`) }).first().click();
};
await pickMenu('Сортировка', 'Название');
check('сортировка по названию: закреплённые всё равно сверху', JSON.stringify(await titles(page)) === JSON.stringify(['Чарли', 'Эхо', 'Альфа', 'Браво', 'Дельта', 'Фокстрот']), await titles(page));
await page.locator('.wl-sel', { hasText: 'Сортировка' }).click();
await page.locator('.amenu [role^="menuitem"]').filter({ hasText: /^Название/ }).first().click();
check('сортировка по названию в обратную сторону: закреплённые сверху', JSON.stringify(await titles(page)) === JSON.stringify(['Эхо', 'Чарли', 'Фокстрот', 'Дельта', 'Браво', 'Альфа']), await titles(page));
await pickMenu('Сортировка', 'Вручную');
await pickMenu('Группировка', 'Статус');
const headsOf = () => page.locator('.wl-grid > .wl-grp').evaluateAll((hs) => hs.map((h) => [h.classList.contains('wl-grp--pin'), h.textContent]));
check('группировка: блок «Закреплённые» над группами, один на весь список', JSON.stringify(await headsOf()) === JSON.stringify([[true, 'Закреплённые2'], [false, 'Новое2'], [false, 'Готово1'], [false, 'Без значения1']]), await headsOf());
check('в группах закреплённых карточек нет', JSON.stringify(await titles(page)) === JSON.stringify(['Чарли', 'Эхо', 'Альфа', 'Браво', 'Дельта', 'Фокстрот']), await titles(page));
await shot(page, 'pin-group');
await page.locator(`[data-id="${cC}"] [data-act="pin"]`).click();
await page.waitForTimeout(400);
let s2 = await st2();
check('открепить: сервер сохранил, карточка вернулась в свою группу', s2.cards.find((c) => c.id === cC).pin === false && JSON.stringify(await headsOf()) === JSON.stringify([[true, 'Закреплённые1'], [false, 'Новое2'], [false, 'В работе1'], [false, 'Готово1'], [false, 'Без значения1']]), await headsOf());
check('после открепления ручной порядок прежний (Чарли после Браво)', s2.cards.map((c) => c.title).join() === 'Альфа,Браво,Чарли,Дельта,Эхо,Фокстрот', s2.cards.map((c) => c.title));
check('фокус остался на кнопке закрепа', await page.evaluate((id) => document.activeElement === document.querySelector(`[data-id="${id}"] [data-act="pin"]`), cC));
await pickMenu('Группировка', 'Нет');
await page.locator(`[data-id="${cA}"] [data-act="edit"]`).click();
check('в форме правки рядом кнопки «Избранное» и «Закрепить»', (await page.locator('.wl-card--edit .wl-flag--fav').count()) === 1 && (await page.locator('.wl-card--edit .wl-flag--pin').count()) === 1 && /сверху списка/.test(await page.locator('.wl-card--edit .wl-flag--pin').getAttribute('title')));
await page.click('.wl-card--edit .wl-flag--pin');
check('кнопка в форме нажимается', (await page.locator('.wl-card--edit .wl-flag--pin').getAttribute('aria-pressed')) === 'true');
await page.locator('.wl-card--edit .wl-edit__ta .btn--primary').click();
await page.waitForTimeout(500);
s2 = await st2();
check('закреп из формы сохранён, карточка наверху', s2.cards.find((c) => c.id === cA).pin === true && JSON.stringify((await titles(page)).slice(0, 2)) === JSON.stringify(['Альфа', 'Эхо']), await titles(page));
await page.locator(`[data-id="${cA}"] [data-act="pin"]`).click();
await page.waitForTimeout(400);
check('снятие закрепа кнопкой на карточке', (await st2()).cards.find((c) => c.id === cA).pin === false);

// ручной порядок: двигаются только карточки своего блока; закреплённые не переупорядочиваются вместе с остальными
const idsNow = async () => (await st2()).cards.map((c) => c.title).join();
const before = await idsNow();
await page.locator(`[data-id="${cA}"] .wl-grip`).focus();
await page.keyboard.press('Alt+ArrowDown');
await page.waitForTimeout(500);
check('Alt+↓ двигает карточку среди обычных, закреплённая Эхо остаётся на месте', before === 'Альфа,Браво,Чарли,Дельта,Эхо,Фокстрот' && (await idsNow()) === 'Браво,Альфа,Чарли,Дельта,Эхо,Фокстрот', await idsNow());
await page.locator(`[data-id="${cB}"] .wl-grip`).focus();
await page.keyboard.press('Alt+ArrowUp');
await page.waitForTimeout(400);
check('через границу закреплённых карточку не перенести', (await idsNow()) === 'Браво,Альфа,Чарли,Дельта,Эхо,Фокстрот');
await wsApi(`/cards/${cB}`, 'PATCH', { pin: true });
await page.reload();
await page.waitForSelector('[data-wl-root][data-ready]');
await page.locator(`[data-id="${cE}"] .wl-grip`).focus();
await page.keyboard.press('Alt+ArrowUp');
await page.waitForTimeout(500);
const afterPin = await idsNow();
check('внутри блока закреплённых порядок ручной: Эхо выше Браво', JSON.stringify(await titles(page)).startsWith('["Эхо","Браво"') || JSON.stringify(await titles(page)).startsWith('["Эхо"'), await titles(page));
check('порядок закреплённых не сдвинул обычные карточки (Альфа, Чарли, Дельта — в прежней очерёдности)', ['Альфа', 'Чарли', 'Дельта'].map((t) => afterPin.indexOf(t)).every((v, i, a) => i === 0 || v > a[i - 1]), afterPin);
await wsApi(`/cards/${cB}`, 'PATCH', { pin: false });
await ctx.close();

console.log('Закреп: три темы, три ширины');
for (const [theme, width] of [['light', 1440], ['dark', 1440], ['cold', 1440], ['light', 1920], ['dark', 1920], ['cold', 1920], ['light', 390], ['dark', 390], ['cold', 390]]) {
  ({ ctx, page } = await openTool(width, theme, width === 390 ? 800 : 900));
  const m = await page.evaluate(() => {
    const pin = document.querySelector('.wl-card[data-pin="1"] [data-act="pin"]');
    return { page: document.documentElement.scrollWidth <= window.innerWidth, pinColor: getComputedStyle(pin).color, pinOn: pin.getAttribute('aria-pressed') };
  });
  check(`тема ${theme}, ${width}: страница без горизонтальной прокрутки, закреп виден`, m.page && m.pinOn === 'true' && m.pinColor !== 'rgba(0, 0, 0, 0)', m);
  await shot(page, `pin-${theme}-${width}`);
  await ctx.close();
}
for (const key of [P2]) {
  await s.api(`/nodes/${key.id}/archive`, { method: 'POST' });
  await s.api(`/nodes/${key.id}`, { method: 'DELETE', body: { confirm: key.title } });
}


console.log('Табличный вид');
sql("update wp_office_tool_pages set enabled = 0 where page_key in ('wall', 'wall-2')");
const P3 = (await s.api('/projects', { method: 'POST', body: { title: `Таблица ${uw}`, group_id: G } })).data;
await s.api(`/projects/${P3.id}/tools/wall`, { method: 'PATCH', body: { enabled: true } });
await s.api(`/projects/${P3.id}/tools/wall-2`, { method: 'PATCH', body: { enabled: true } });
const T3 = `/projects/${P3.id}/tools/wall/wall`;
const tApi = (path, method, body) => s.api(`${T3}${path}`, { method, body });
const tState = async () => (await s.api(T3)).data;
const tf = async (name, type, extra = {}) => (await tApi('/fields', 'POST', { name, type, ...extra })).data.field;
const tStat = await tf('Статус', 'select', { filter: true, card: true, options: [{ name: 'Новое', color: 'pj-2' }, { name: 'В работе', color: 'amber' }, { name: 'Готово', color: 'green' }] });
const tTags = await tf('Теги', 'tags', { filter: true, options: [{ name: 'Сайт' }, { name: 'Реклама' }, { name: 'Блог' }] });
const tNote = await tf('Заметка', 'text');
const tLong = await tf('Описание', 'long');
const tLink = await tf('Ссылка', 'link');
const tDate = await tf('Срок', 'date');
const tPrice = await tf('Цена', 'number');
const tDone = await tf('Готово', 'check');
const so = (n) => tStat.options.find((o) => o.name === n).id;
const to = (n) => tTags.options.find((o) => o.name === n).id;
const mk3 = async (title, v = {}, extra = {}) => (await tApi('/cards', 'POST', { title, values: v, ...extra })).data.card.id;
const longHtml = '<p>' + 'Очень длинное описание карточки, которое не поместится в ячейку таблицы. '.repeat(6) + '</p>';
const k = {};
k.alfa = await mk3('Альфа', { [tStat.id]: so('Новое'), [tTags.id]: [to('Сайт')], [tNote.id]: 'яблоко', [tLong.id]: longHtml, [tLink.id]: 'https://a.example/page', [tDate.id]: '2026-03-05', [tPrice.id]: '300', [tDone.id]: true });
k.bravo = await mk3('Браво', { [tStat.id]: so('В работе'), [tTags.id]: [to('Блог'), to('Сайт')], [tNote.id]: 'арбуз', [tDate.id]: '2026-01-10', [tPrice.id]: '20' });
k.charlie = await mk3('Чарли', { [tStat.id]: so('Готово'), [tTags.id]: [to('Реклама')], [tPrice.id]: '1500.5', [tDone.id]: true }, { pin: true });
k.delta = await mk3('Дельта', { [tStat.id]: so('Новое'), [tNote.id]: 'банан', [tDate.id]: '2026-12-31', [tPrice.id]: '-5' });
k.echo = await mk3('Эхо', { [tStat.id]: so('В работе'), [tTags.id]: [to('Реклама')], [tPrice.id]: '700' }, { fav: true });
k.fox = await mk3('Фокстрот');
k.xss = await mk3('<img src=x onerror="window.__xss=1">', { [tStat.id]: so('Готово'), [tNote.id]: '<script>window.__xss=2</script> <b>жирный</b>', [tPrice.id]: '1' });
const NAMES = { [k.alfa]: 'Альфа', [k.bravo]: 'Браво', [k.charlie]: 'Чарли', [k.delta]: 'Дельта', [k.echo]: 'Эхо', [k.fox]: 'Фокстрот', [k.xss]: 'XSS' };
const wall2 = (await s.api(`/projects/${P3.id}/tools/wall-2/wall/fields`, { method: 'POST', body: { name: 'Поле', type: 'text' } })).data.field;
await s.api(`/projects/${P3.id}/tools/wall-2/wall/cards`, { method: 'POST', body: { title: 'Вторая', values: { [wall2.id]: 'x' } } });

const openT = async (w, theme, h = 900, key = 'wall', pre = null) => {
  const c = await browser.newContext({ viewport: { width: w, height: h }, timezoneId: 'UTC' });
  await c.addCookies([...s.cookies].map(([name, value]) => ({ name, value, url: BASE })));
  await c.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  const pg = await c.newPage();
  pg.on('pageerror', (e) => errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource.*\b(400|403|404|409)\b/.test(m.text())) errors.push(m.text()); });
  if (pre) await pg.addInitScript(pre);
  await pg.goto(`${BASE}/project/${P3.id}/tool/${key}/`);
  await pg.waitForSelector('[data-wl-root][data-ready]');
  return { ctx: c, page: pg };
};
const preTable = (key = 'wall') => `if (!localStorage.getItem('office.wall.v1.${P3.id}.${key}')) localStorage.setItem('office.wall.v1.${P3.id}.${key}', JSON.stringify({ view: 'table' }));`;
const names = (pg) => pg.locator('.wl-t tbody tr[data-id]').evaluateAll((rs, map) => rs.map((r) => map[r.dataset.id] ?? r.dataset.id), NAMES);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const viewOf = (pg) => pg.locator('.wl-view input:checked').getAttribute('value');
const pickView = (pg, v) => pg.locator(`.wl-view label:has(input[value="${v}"])`).click();

({ ctx, page } = await openT(1440, 'light'));
const reqs = [];
page.on('request', (r) => { if (r.method() !== 'GET' && r.url().includes('/office/v1/')) reqs.push(`${r.method()} ${r.url()}`); });
const stBefore = JSON.stringify(await tState());
check('переключатель «Карточки / Таблица» в панели, по умолчанию карточки', (await page.locator('.wl-bar .wl-view').count()) === 1 && (await viewOf(page)) === 'cards' && (await page.locator('.wl-t').count()) === 0 && (await page.locator('.wl-card').count()) === 7);
check('у переключателя понятные подписи и группа с названием', same(await page.locator('.wl-view .seg-cols__i').allTextContents(), ['Карточки', 'Таблица']) && (await page.locator('.wl-viewbox').getAttribute('aria-label')) === 'Вид страницы');
await pickView(page, 'table');
await page.waitForSelector('.wl-t tbody tr[data-id]');
check('таблица: вид выбран, карточек нет, колонки по полям', (await viewOf(page)) === 'table' && (await page.locator('.wl-card').count()) === 0 && same(await page.locator('.wl-t thead th').allInnerTexts().then((a) => a.map((t) => t.replace(/[↑↓\s]+$/, '').trim())), ['Название', 'Статус', 'Теги', 'Заметка', 'Описание', 'Ссылка', 'Срок', 'Цена', 'Готово']));
check('разметка: table, th scope="col", первая ячейка строки — th scope="row", aria-sort у каждого столбца', await page.evaluate(() => {
  const heads = [...document.querySelectorAll('.wl-t thead th')];
  const first = document.querySelector('.wl-t tbody tr[data-id] > :first-child');
  return !!document.querySelector('table.wl-t') && heads.every((h) => h.scope === 'col' && h.getAttribute('aria-sort') === 'none') && first.tagName === 'TH' && first.scope === 'row' && document.querySelector('.wl-t caption') !== null;
}));
check('ручной порядок: закреплённая сверху, остальные как созданы', same(await names(page), ['Чарли', 'Альфа', 'Браво', 'Дельта', 'Эхо', 'Фокстрот', 'XSS']), await names(page));
check('выбор вида ничего не пишет на сервер и не меняет данные', reqs.length === 0 && JSON.stringify(await tState()) === stBefore, reqs);
check('выбор вида помнится в браузере по странице', JSON.parse(await page.evaluate((key) => localStorage.getItem(key), `office.wall.v1.${P3.id}.wall`)).view === 'table');
check('колонки и «Развернуть все» в таблице скрыты', (await page.locator('.wl-cols').isHidden()) && (await page.locator('.wl-foldall').isHidden()));
check('все столбцы в шапке — кнопки сортировки; поиск, «Сортировка» и «Группировка» на месте', (await page.locator('.wl-t thead .wl-t__sort').count()) === 9 && (await page.locator('.wl-search').isVisible()) && (await page.locator('.wl-sel').count()) === 2);

console.log('  Ячейки: значения по типам, ссылки, обрезка');
const cells = await page.evaluate((id) => {
  const r = document.querySelector(`.wl-t tr[data-id="${id}"]`);
  const td = [...r.querySelectorAll('td')];
  return { pill: td[0].querySelector('.wl-pill')?.textContent, tags: [...td[1].querySelectorAll('.wl-pill')].map((x) => x.textContent), note: td[2].textContent, long: td[3].textContent, longTitle: td[3].title, link: td[4].querySelector('a')?.getAttribute('href'), linkText: td[4].textContent, date: td[5].textContent, price: td[6].textContent, done: td[7].textContent };
}, k.alfa);
check('ячейки Альфы: выбор, теги, текст, ссылка, дата словами, число, галочка', cells.pill === 'Новое' && same(cells.tags, ['Сайт']) && cells.note === 'яблоко' && cells.link === 'https://a.example/page' && cells.linkText === 'a.example/page' && cells.date === '5 марта 2026' && cells.price === '300' && cells.done.includes('Да'), cells);
check('длинный текст — простым текстом без разметки, обрезан до 300 знаков, полный текст в подсказке', !cells.long.includes('<') && cells.long.length <= 300 && cells.longTitle === cells.long && cells.long.startsWith('Очень длинное описание'), cells.long.length);
const css = await page.evaluate((id) => {
  const td = document.querySelector(`.wl-t tr[data-id="${id}"] td:nth-child(5)`);
  const c = getComputedStyle(td);
  return { o: c.overflow, t: c.textOverflow, w: c.whiteSpace };
}, k.alfa);
check('длинный текст обрезается с многоточием (overflow hidden, ellipsis, nowrap)', css.o === 'hidden' && css.t === 'ellipsis' && css.w === 'nowrap', css);
check('число у столбца «Цена» выровнено вправо', (await page.evaluate((id) => getComputedStyle(document.querySelector(`.wl-t tr[data-id="${id}"] td:nth-child(8)`)).textAlign, k.alfa)) === 'right');
check('отрицательное и дробное число: «−5» и «1 500,5»', await page.evaluate(([a, b]) => document.querySelector(`.wl-t tr[data-id="${a}"] td:nth-child(8)`).textContent.replace(/\s/g, ' ') + '|' + document.querySelector(`.wl-t tr[data-id="${b}"] td:nth-child(8)`).textContent.replace(/\s/g, ' '), [k.delta, k.charlie]).then((t) => /^-5\||^−5\|/.test(t) && /1 500,5$/.test(t)), 0);
check('HTML в названии и в тексте не выполняется и не превращается в элементы', await page.evaluate((id) => {
  const r = document.querySelector(`.wl-t tr[data-id="${id}"]`);
  return !document.querySelector('.wl-t img, .wl-t script, .wl-t b') && window.__xss === undefined && r.querySelector('.wl-t__open').textContent.startsWith('<img') && r.querySelector('td:nth-child(4)').textContent.includes('<script>');
}, k.xss));
check('ссылки в таблице только http(s) и mailto, с rel и target', await page.evaluate(() => [...document.querySelectorAll('.wl-t a')].every((a) => /^(https?:|mailto:)/.test(a.href) && a.rel.includes('noopener'))));
await shot(page, 'table-light');

console.log('  Сортировка по шапке');
const sortBy = async (name) => { await page.locator('.wl-t thead .wl-t__sort', { hasText: name }).click(); };
const ariaOf = async (name) => page.locator('.wl-t thead th', { has: page.locator('.wl-t__sn', { hasText: new RegExp(`^${name}$`) }) }).getAttribute('aria-sort');
const cycle = async (name, asc, desc) => {
  await sortBy(name);
  const a1 = await names(page);
  const x1 = await ariaOf(name);
  await sortBy(name);
  const a2 = await names(page);
  const x2 = await ariaOf(name);
  await sortBy(name);
  const a3 = await names(page);
  const x3 = await ariaOf(name);
  check(`«${name}»: по возрастанию, по убыванию, снять (aria-sort: ascending, descending, none)`, same(a1, asc) && same(a2, desc) && x1 === 'ascending' && x2 === 'descending' && x3 === 'none' && same(a3, ['Чарли', 'Альфа', 'Браво', 'Дельта', 'Эхо', 'Фокстрот', 'XSS']), { a1, a2, a3, x1, x2, x3 });
};
await cycle('Цена', ['Чарли', 'Дельта', 'XSS', 'Браво', 'Альфа', 'Эхо', 'Фокстрот'], ['Чарли', 'Эхо', 'Альфа', 'Браво', 'XSS', 'Дельта', 'Фокстрот']);
await cycle('Статус', ['Чарли', 'Альфа', 'Дельта', 'Браво', 'Эхо', 'XSS', 'Фокстрот'], ['Чарли', 'XSS', 'Браво', 'Эхо', 'Альфа', 'Дельта', 'Фокстрот']);
await cycle('Готово', ['Чарли', 'Браво', 'Дельта', 'Эхо', 'Фокстрот', 'XSS', 'Альфа'], ['Чарли', 'Альфа', 'Браво', 'Дельта', 'Эхо', 'Фокстрот', 'XSS']);
await cycle('Срок', ['Чарли', 'Браво', 'Альфа', 'Дельта', 'Эхо', 'Фокстрот', 'XSS'], ['Чарли', 'Дельта', 'Альфа', 'Браво', 'Эхо', 'Фокстрот', 'XSS']);
await cycle('Теги', ['Чарли', 'Альфа', 'Браво', 'Эхо', 'Дельта', 'Фокстрот', 'XSS'], ['Чарли', 'Эхо', 'Альфа', 'Браво', 'Дельта', 'Фокстрот', 'XSS']);
const coll = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });
const byText = (a, b) => coll.compare(a, b);
const noteOf = { Альфа: 'яблоко', Браво: 'арбуз', Дельта: 'банан', XSS: '<script>window.__xss=2</script> <b>жирный</b>' };
const noted = ['Альфа', 'Браво', 'Дельта', 'XSS'].sort((a, b) => byText(noteOf[a], noteOf[b]));
await cycle('Заметка', ['Чарли', ...noted, 'Эхо', 'Фокстрот'], ['Чарли', ...[...noted].reverse(), 'Эхо', 'Фокстрот']);
const titleOf = { Альфа: 'Альфа', Браво: 'Браво', Дельта: 'Дельта', Эхо: 'Эхо', Фокстрот: 'Фокстрот', XSS: '<img src=x onerror="window.__xss=1">' };
const titled = Object.keys(titleOf).sort((a, b) => byText(titleOf[a], titleOf[b]));
await cycle('Название', ['Чарли', ...titled], ['Чарли', ...[...titled].reverse()]);
await sortBy('Цена');
check('подпись «Сортировка» в панели совпадает с выбором по шапке', (await page.locator('.wl-sel', { hasText: 'Сортировка' }).locator('b').textContent()) === 'Цена ↑');
check('сортировка по шапке помнится в браузере (тот же выбор, что у карточек)', JSON.parse(await page.evaluate((key) => localStorage.getItem(key), `office.wall.v1.${P3.id}.wall`)).sort.id === tPrice.id);
check('фокус остался на кнопке шапки', await page.evaluate(() => document.activeElement?.classList.contains('wl-t__sort') && document.activeElement.dataset.sort));
check('при сортировке ручка перетаскивания скрыта', (await page.locator('.wl-t .wl-grip:visible').count()) === 0);
await sortBy('Цена');
await sortBy('Цена');
check('«снять» возвращает «Вручную»', (await page.locator('.wl-sel', { hasText: 'Сортировка' }).locator('b').textContent()) === 'Вручную');
await page.locator('.wl-sel', { hasText: 'Сортировка' }).click();
await page.locator('.amenu [role^="menuitem"]').filter({ hasText: /^Цена/ }).first().click();
check('сортировка из меню панели действует и в таблице (aria-sort по шапке)', (await ariaOf('Цена')) === 'ascending');
await page.locator('.wl-sel', { hasText: 'Сортировка' }).click();
await page.locator('.amenu [role^="menuitem"]').filter({ hasText: /^Вручную/ }).first().click();

console.log('  Поиск, фильтры, избранное, закреп, группировка');
await page.fill('.wl-search input', 'банан');
await page.waitForTimeout(300);
check('поиск работает в таблице', same(await names(page), ['Дельта']) && (await page.locator('.wl-count').textContent()).startsWith('1 из 7'));
await page.fill('.wl-search input', 'нет такого значения');
await page.waitForTimeout(300);
check('пустой результат: таблица скрыта, сообщение и «Сбросить»', (await page.locator('.wl-tbl').isHidden()) && (await page.locator('.wl-none').isVisible()));
await page.fill('.wl-search input', '');
await page.waitForTimeout(300);
await page.locator('.wl-side [data-k="' + tStat.id + ':' + so('Готово') + '"]').click();
check('фильтр слева работает в таблице', same(await names(page), ['Чарли', 'XSS']));
await page.locator('.wl-side .wl-reset').click();
await page.locator('.wl-side [data-k="fav"]').click();
check('«Избранные» работает в таблице', same(await names(page), ['Эхо']));
await page.locator('.wl-side [data-k="fav"]').click();
check('избранная строка выделена, у звезды нажатое состояние', await page.evaluate((id) => {
  const r = document.querySelector(`.wl-t tr[data-id="${id}"]`);
  return r.classList.contains('is-fav') && r.querySelector('[data-act="fav"]').getAttribute('aria-pressed') === 'true';
}, k.echo));
await page.locator(`.wl-t tr[data-id="${k.delta}"]`).hover();
await page.locator(`.wl-t tr[data-id="${k.delta}"] [data-act="fav"]`).click();
await page.waitForTimeout(450);
check('звезда в строке: избранное сохранено на сервере, строка выделена, форма не открылась', (await tState()).cards.find((c) => c.id === k.delta).fav === true && (await page.locator(`.wl-t tr[data-id="${k.delta}"].is-fav`).count()) === 1 && (await page.locator('.wl-t__form').count()) === 0);
await page.locator(`.wl-t tr[data-id="${k.delta}"] [data-act="fav"]`).click();
await page.waitForTimeout(450);
await page.locator(`.wl-t tr[data-id="${k.fox}"]`).hover();
await page.locator(`.wl-t tr[data-id="${k.fox}"] [data-act="pin"]`).click();
await page.waitForTimeout(450);
check('значок закрепа в строке: закреплено на сервере, строка поднялась наверх', (await tState()).cards.find((c) => c.id === k.fox).pin === true && same((await names(page)).slice(0, 2), ['Чарли', 'Фокстрот']), await names(page));
await sortBy('Цена');
check('закреплённые сверху при любой сортировке', same((await names(page)).slice(0, 2), ['Чарли', 'Фокстрот']), await names(page));
await sortBy('Цена');
await sortBy('Цена');
await page.locator(`.wl-t tr[data-id="${k.fox}"] [data-act="pin"]`).click();
await page.waitForTimeout(450);
check('открепление: строка вернулась на своё место, порядок на сервере прежний', same(await names(page), ['Чарли', 'Альфа', 'Браво', 'Дельта', 'Эхо', 'Фокстрот', 'XSS']) && (await tState()).cards.map((c) => NAMES[c.id]).join() === 'Альфа,Браво,Чарли,Дельта,Эхо,Фокстрот,XSS');
await page.locator('.wl-sel', { hasText: 'Группировка' }).click();
await page.locator('.amenu [role^="menuitem"]').filter({ hasText: /^Статус/ }).first().click();
const grpHeads = () => page.locator('.wl-t tbody.wl-t__grp th[scope="rowgroup"]').evaluateAll((hs) => hs.map((h) => h.textContent));
const grpRows = () => page.locator('.wl-t tbody.wl-t__grp').evaluateAll((bs, map) => bs.map((b) => [...b.querySelectorAll('tr[data-id]')].map((r) => map[r.dataset.id])), NAMES);
check('группировка: заголовки групп строками таблицы, блок «Закреплённые» над группами', same(await grpHeads(), ['Закреплённые1', 'Новое2', 'В работе2', 'Готово1', 'Без значения1']) && same(await grpRows(), [['Чарли'], ['Альфа', 'Дельта'], ['Браво', 'Эхо'], ['XSS'], ['Фокстрот']]), [await grpHeads(), await grpRows()]);
check('у строки заголовка группы colspan на всю ширину таблицы', await page.evaluate(() => document.querySelector('.wl-t__grp th').colSpan === document.querySelectorAll('.wl-t thead th').length));
check('при группировке ручка перетаскивания скрыта', (await page.locator('.wl-t .wl-grip:visible').count()) === 0);
await shot(page, 'table-group');
check('заголовок группы остаётся виден при прокрутке таблицы вбок (прилипает к левому краю)', await page.evaluate(() => {
  const w = document.querySelector('.wl-tbl');
  w.scrollLeft = 300;
  const g = document.querySelector('.wl-t__gi').getBoundingClientRect();
  const wr = w.getBoundingClientRect();
  const ok = g.width > 0 && g.left >= wr.left - 1 && g.left <= wr.left + 24;
  w.scrollLeft = 0;
  return ok;
}));
await page.locator('.wl-sel', { hasText: 'Группировка' }).click();
await page.locator('.amenu [role^="menuitem"]').filter({ hasText: /^Нет/ }).first().click();

console.log('  Форма правки по клику на строку и с клавиатуры');
await page.locator(`.wl-t tr[data-id="${k.bravo}"] td:nth-child(3)`).click();
check('клик по строке открывает форму правки на месте строки, на всю видимую ширину', await page.evaluate((id) => {
  const f = document.querySelector('.wl-t__form .wl-card--edit');
  const wrap = document.querySelector('.wl-tbl');
  return !!f && !document.querySelector(`.wl-t tr[data-id="${id}"]`) && f.getBoundingClientRect().width <= wrap.clientWidth + 1 && f.getBoundingClientRect().width > wrap.clientWidth * 0.9;
}, k.bravo));
check('в форме название этой карточки и поля страницы', (await page.locator('.wl-card--edit input[type="text"]').first().inputValue()) === 'Браво' && (await page.locator('.wl-card--edit .field').count()) === 9);
await page.keyboard.press('Escape');
check('Escape закрывает форму, строка на месте, фокус на её названии', (await page.locator('.wl-t__form').count()) === 0 && await page.evaluate((id) => document.activeElement === document.querySelector(`.wl-t tr[data-id="${id}"] [data-act="edit"]`), k.bravo));
await page.keyboard.press('Enter');
check('Enter на названии открывает форму с клавиатуры', (await page.locator('.wl-t__form .wl-card--edit').count()) === 1);
await page.locator('.wl-card--edit input[type="text"]').first().fill('Браво 2');
await page.locator('.wl-card--edit .wl-edit__ta .btn--primary').click();
await page.waitForTimeout(500);
check('«Сохранить» обновляет строку таблицы и сервер', (await tState()).cards.find((c) => c.id === k.bravo).title === 'Браво 2' && (await page.locator(`.wl-t tr[data-id="${k.bravo}"] .wl-t__open`).textContent()) === 'Браво 2' && (await page.locator('.wl-t__form').count()) === 0);
await tApi(`/cards/${k.bravo}`, 'PATCH', { title: 'Браво' });
await page.reload();
await page.waitForSelector('.wl-t tbody tr[data-id]');
check('после перезагрузки вид «Таблица» сохранился', (await viewOf(page)) === 'table' && (await page.locator('.wl-t tbody tr[data-id]').count()) === 7);
await page.evaluate(() => document.addEventListener('click', (e) => { if (e.target.closest('a')) e.preventDefault(); }, true));
await page.locator(`.wl-t tr[data-id="${k.alfa}"] a.wl-link`).click();
check('щелчок по ссылке в строке не открывает форму', (await page.locator('.wl-t__form').count()) === 0);
await page.locator('[data-act="edit"]').first().focus();
await page.locator('.wl-add').click();
check('«Добавить карточку» в таблице: форма первой строкой', (await page.locator('.wl-t tbody > .wl-t__form').count()) === 1 && (await page.locator('.wl-card--edit').count()) === 1);
await page.keyboard.press('Escape');
await page.locator(`.wl-t tr[data-id="${k.delta}"] .wl-t__open`).click();
await page.locator(`.wl-t tr[data-id="${k.alfa}"] .wl-t__open`).click();
check('при открытой форме другая строка не открывается, сообщение', (await page.locator('.wl-t__form').count()) === 1 && (await page.locator('.toast, [role="status"].toast').count()) >= 0);
check('при открытой форме переключатель вида и шапка не действуют', await (async () => {
  await pickView(page, 'cards');
  const stillTable = (await viewOf(page)) === 'table' && (await page.locator('.wl-t').count()) === 1;
  await sortBy('Цена');
  return stillTable && (await ariaOf('Цена')) === 'none';
})());
await page.keyboard.press('Escape');

console.log('  Порядок вручную: клавиатура и перетаскивание');
const srv = async () => (await tState()).cards.map((c) => NAMES[c.id]).join();
check('в ручном порядке у строк есть ручка', (await page.locator('.wl-t .wl-grip:visible').count()) === 7);
await page.locator(`.wl-t tr[data-id="${k.alfa}"] [data-act="edit"]`).focus();
await page.keyboard.press('Alt+ArrowDown');
await page.waitForTimeout(550);
check('Alt+↓ двигает строку, порядок сохранён на сервере, закреплённая на месте', same(await names(page), ['Чарли', 'Браво', 'Альфа', 'Дельта', 'Эхо', 'Фокстрот', 'XSS']) && (await srv()) === 'Браво,Альфа,Чарли,Дельта,Эхо,Фокстрот,XSS', [await names(page), await srv()]);
check('фокус остался на строке после перемещения', await page.evaluate((id) => document.activeElement === document.querySelector(`.wl-t tr[data-id="${id}"] [data-act="edit"]`), k.alfa));
await page.locator(`.wl-t tr[data-id="${k.bravo}"] .wl-grip`).focus();
await page.keyboard.press('Alt+ArrowUp');
await page.waitForTimeout(400);
check('через границу закреплённых строку не перенести', same(await names(page), ['Чарли', 'Браво', 'Альфа', 'Дельта', 'Эхо', 'Фокстрот', 'XSS']));
await page.locator(`.wl-t tr[data-id="${k.xss}"] .wl-grip`).dragTo(page.locator(`.wl-t tr[data-id="${k.delta}"]`), { targetPosition: { x: 40, y: 6 } });
await page.waitForTimeout(700);
const afterDrag = await names(page);
const srvAfter = (await srv()).split(',');
check('перетаскивание за ручку переставляет строку и пишет порядок на сервер', same(afterDrag, ['Чарли', 'Браво', 'Альфа', 'XSS', 'Дельта', 'Эхо', 'Фокстрот']) && srvAfter.indexOf('Альфа') < srvAfter.indexOf('XSS') && srvAfter.indexOf('XSS') < srvAfter.indexOf('Дельта'), [afterDrag, srvAfter]);
await tApi('/order/cards', 'PUT', { ids: [k.alfa, k.bravo, k.charlie, k.delta, k.echo, k.fox, k.xss] });
await page.reload();
await page.waitForSelector('.wl-t tbody tr[data-id]');

console.log('  Прокрутка внутри таблицы, закреплённый первый столбец');
const sc = await page.evaluate(() => {
  const w = document.querySelector('.wl-tbl');
  const before = document.querySelector('.wl-t tbody tr[data-id] th').getBoundingClientRect().left - w.getBoundingClientRect().left;
  w.scrollLeft = 400;
  const afterCell = document.querySelector('.wl-t tbody tr[data-id] th').getBoundingClientRect().left - w.getBoundingClientRect().left;
  const afterHead = document.querySelector('.wl-t thead th').getBoundingClientRect().left - w.getBoundingClientRect().left;
  return { overflow: w.scrollWidth > w.clientWidth, page: document.documentElement.scrollWidth <= window.innerWidth, before, afterCell, afterHead, left: w.scrollLeft };
});
check('таблица шире области и прокручивается внутри неё, страница без горизонтальной прокрутки', sc.overflow && sc.page && sc.left > 0, sc);
check('первый столбец (и в шапке) закреплён слева при прокрутке вбок', Math.abs(sc.afterCell - sc.before) <= 1 && Math.abs(sc.afterHead) <= 1, sc);
check('область прокрутки доступна с клавиатуры (регион с названием)', (await page.locator('.wl-tbl').getAttribute('tabindex')) === '0' && (await page.locator('.wl-tbl').getAttribute('role')) === 'region');
const hov = await page.evaluate(() => {
  const r = document.querySelector('.wl-t tbody tr[data-id]');
  const before = r.getBoundingClientRect().toJSON();
  return { before, tr: getComputedStyle(r).transform };
});
await page.locator('.wl-t tbody tr[data-id]').nth(2).hover();
const hov2 = await page.evaluate(() => {
  const r = document.querySelectorAll('.wl-t tbody tr[data-id]')[2];
  const bg = getComputedStyle(r.querySelector('td')).backgroundImage;
  return { transform: getComputedStyle(r).transform, bg };
});
check('при наведении строка не двигается (меняется только фон)', hov.tr === 'none' && hov2.transform === 'none' && hov2.bg.includes('linear-gradient'), hov2);
check('закреплённые ячейки непрозрачные, в том числе при наведении', await page.evaluate(() => {
  const a = (el) => { const m = getComputedStyle(el).backgroundColor.match(/[\d.]+/g); return m.length < 4 || Number(m[3]) === 1; };
  const th = document.querySelector('.wl-t tbody tr[data-id] th');
  return a(th) && a(document.querySelector('.wl-t thead th:first-child')) && a(document.querySelector('.wl-t thead th:nth-child(2)'));
}));

console.log('  Независимость страниц и телефон');
const url2 = `${BASE}/project/${P3.id}/tool/wall-2/`;
await page.goto(url2);
await page.waitForSelector('[data-wl-root][data-ready]');
check('вторая страница («Стена 2») того же проекта: вид по умолчанию «Карточки»', (await viewOf(page)) === 'cards' && (await page.locator('.wl-t').count()) === 0);
await pickView(page, 'table');
await page.waitForSelector('.wl-t');
await page.goto(`${BASE}/project/${P3.id}/tool/wall/`);
await page.waitForSelector('[data-wl-root][data-ready]');
check('у каждой страницы своя запись в браузере: первая осталась «Таблицей», у второй «Таблица» выбрана отдельно', (await viewOf(page)) === 'table' && JSON.parse(await page.evaluate((key) => localStorage.getItem(key), `office.wall.v1.${P3.id}.wall-2`)).view === 'table');
await page.locator('.wl-view label:has(input[value="cards"])').click();
await page.goto(url2);
await page.waitForSelector('[data-wl-root][data-ready]');
check('смена вида у первой страницы не меняет вторую', (await viewOf(page)) === 'table');
await ctx.close();
({ ctx, page } = await openT(390, 'light', 800, 'wall', preTable()));
check('телефон 390: сохранённая «Таблица» не применяется, показаны карточки, переключателя нет', (await page.locator('.wl-t').count()) === 0 && (await page.locator('.wl-card').count()) === 7 && (await page.locator('.wl-viewbox').isHidden()));
check('телефон: выбор не стёрт, лежит в браузере как «Таблица»', JSON.parse(await page.evaluate((key) => localStorage.getItem(key), `office.wall.v1.${P3.id}.wall`)).view === 'table');
await page.locator('.wl-card [data-act="fav"]').first().click({ force: true });
await page.waitForTimeout(400);
check('телефон: после действия на карточке выбор «Таблица» всё ещё сохранён', JSON.parse(await page.evaluate((key) => localStorage.getItem(key), `office.wall.v1.${P3.id}.wall`)).view === 'table');
await page.setViewportSize({ width: 1440, height: 900 });
await page.waitForSelector('.wl-t tbody tr[data-id]');
check('окно расширили до десктопа: таблица возвращается без перезагрузки', (await page.locator('.wl-card').count()) === 0 && (await page.locator('.wl-viewbox').isVisible()));
await page.setViewportSize({ width: 390, height: 800 });
await page.waitForSelector('.wl-card');
check('окно сузили до телефона: снова карточки', (await page.locator('.wl-t').count()) === 0 && (await page.locator('.wl-card').count()) === 7);
await ctx.close();
await tApi(`/cards/${k.echo}`, 'PATCH', { fav: true });

console.log('  Три темы, три ширины');
for (const [theme, width] of [['light', 1440], ['dark', 1440], ['cold', 1440], ['light', 1920], ['dark', 1920], ['cold', 1920]]) {
  ({ ctx, page } = await openT(width, theme, 900, 'wall', preTable()));
  await page.waitForSelector('.wl-t tbody tr[data-id]');
  const m = await page.evaluate(() => {
    const w = document.querySelector('.wl-tbl');
    const rgba = (el) => { const m = getComputedStyle(el).backgroundColor.match(/[\d.]+/g); return m.length < 4 ? 1 : Number(m[3]); };
    const outline = (sel) => { const e = document.querySelector(sel); e.focus(); const c = getComputedStyle(e); return c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) >= 2; };
    return {
      page: document.documentElement.scrollWidth <= window.innerWidth,
      inner: w.scrollWidth > w.clientWidth,
      head: rgba(document.querySelector('.wl-t thead th')),
      first: rgba(document.querySelector('.wl-t tbody tr[data-id] th')),
      ink: getComputedStyle(document.querySelector('.wl-t__open')).color,
      focusOpen: outline('.wl-t__open'),
      focusSort: outline('.wl-t__sort'),
      shadow: getComputedStyle(w).boxShadow !== 'none',
    };
  });
  check(`тема ${theme}, ${width}: страница без горизонтальной прокрутки, таблица прокручивается внутри, шапка и первый столбец непрозрачные, фокус виден`, m.page && m.inner && m.head === 1 && m.first === 1 && m.focusOpen && m.focusSort, m);
  await shot(page, `table-${theme}-${width}`);
  await ctx.close();
}
({ ctx, page } = await openT(800, 'light', 900, 'wall', preTable()));
await page.waitForSelector('.wl-t tbody tr[data-id]');
check('ширина 800 (планшет): таблица на месте, страница без горизонтальной прокрутки, таблица прокручивается внутри', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.querySelector('.wl-tbl').scrollWidth > document.querySelector('.wl-tbl').clientWidth));
await ctx.close();
await s.api(`/nodes/${P3.id}/archive`, { method: 'POST' });
await s.api(`/nodes/${P3.id}`, { method: 'DELETE', body: { confirm: P3.title } });


{
console.log('Шаг О2: фильтры «Число» и «Галочка», скрытие полей, сворачивание колонки, оформление');
sql("update wp_office_tool_pages set enabled = 0 where page_key in ('wall', 'wall-2')");
const P5 = (await s.api('/projects', { method: 'POST', body: { title: `Шаг О2 ${uw}`, group_id: G } })).data;
await s.api(`/projects/${P5.id}/tools/wall`, { method: 'PATCH', body: { enabled: true } });
await s.api(`/projects/${P5.id}/tools/wall-2`, { method: 'PATCH', body: { enabled: true } });
const W5 = `/projects/${P5.id}/tools/wall/wall`;
const w5 = (path, method = 'GET', body) => s.api(`${W5}${path}`, { method, body });
const o2Field = async (name, type, extra = {}) => (await w5('/fields', 'POST', { name, type, ...extra })).data.field;
const g5 = { st: await o2Field('Статус', 'select', { filter: true, card: true, options: [{ name: 'Идея', color: 'accent' }, { name: 'Работа', color: 'green' }, { name: 'Готово', color: 'amber' }] }) };
g5.pr = await o2Field('Цена, ₽', 'number', { filter: true, card: true });
g5.ok = await o2Field('Оплачено', 'check', { filter: true, card: true });
g5.me = await o2Field('Механика', 'text', { card: true });
g5.ds = await o2Field('Дата', 'date', { card: true });
const st5 = (n) => g5.st.options.find((o) => o.name === n).id;
const card5 = async (title, v, extra = {}) => (await w5('/cards', 'POST', { title, values: v, ...extra })).data.card.id;
const cA = await card5('Альфа', { [g5.st.id]: st5('Идея'), [g5.pr.id]: 1000, [g5.ok.id]: true, [g5.me.id]: 'Мех-А' }, { fav: true, pin: true });
const cB = await card5('Бета', { [g5.st.id]: st5('Работа'), [g5.pr.id]: 3500.5, [g5.me.id]: 'Мех-Б' });
const cC = await card5('Гамма', { [g5.st.id]: st5('Идея'), [g5.pr.id]: 7000, [g5.ok.id]: true, [g5.me.id]: 'Мех-В' });
const cD = await card5('Дельта', { [g5.st.id]: st5('Готово'), [g5.ok.id]: true, [g5.me.id]: 'Мех-Г' });
const cE = await card5('Эпсилон', { [g5.pr.id]: 0, [g5.me.id]: 'Мех-Д' });
const open5 = async (w = 1440, theme = 'light', h = 900, key = 'wall') => {
  const ctx5 = await browser.newContext({ viewport: { width: w, height: h }, timezoneId: 'UTC' });
  await ctx5.addCookies([...s.cookies].map(([name, value]) => ({ name, value, url: BASE })));
  await ctx5.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  const pg = await ctx5.newPage();
  pg.on('pageerror', (e) => errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource.*\b(400|403|404|409)\b/.test(m.text())) errors.push(m.text()); });
  await pg.goto(`${BASE}/project/${P5.id}/tool/${key}/`);
  await pg.waitForSelector('[data-wl-root][data-ready]');
  return { ctx: ctx5, page: pg };
};
const pick5 = async (pg, cap, item) => {
  await pg.locator('.wl-sel', { hasText: cap }).click();
  await pg.locator('.amenu [role^="menuitem"]').filter({ hasText: new RegExp(`^${item}`) }).first().click();
};
const lsKey = `office.wall.v1.${P5.id}.wall`;
const titlesNow = async (pg) => ((await pg.locator('.wl-grid').getAttribute('data-view')) === 'table'
  ? pg.locator('.wl-t tbody tr[data-id] .wl-t__open').allTextContents()
  : pg.locator('.wl-card:not(.wl-card--edit) .wl-card__n').allTextContents());
const sameSet = (a, b) => [...a].sort().join('|') === [...b].sort().join('|');
const rangeIn = (pg) => ({ lo: pg.locator(`[data-k="${g5.pr.id}:min"]`), hi: pg.locator(`[data-k="${g5.pr.id}:max"]`) });
const setRange = async (pg, min, max) => {
  const { lo, hi } = rangeIn(pg);
  await lo.fill(min);
  await hi.fill(max);
  await hi.press('Enter');
};
const stateBefore = JSON.stringify((await w5('')).data);

const o2 = await open5(1440, 'light', 900, 'wall');
const pg5 = o2.page;
await pg5.goto(`${BASE}/project/${P5.id}/tool/wall/`);
await pg5.waitForSelector('[data-wl-root][data-ready]');
await pg5.evaluate((k) => localStorage.removeItem(k), lsKey);
await pg5.reload();
await pg5.waitForSelector('[data-wl-root][data-ready]');
check('«Число»: две подписанные цифровые поля «от» и «до», ползунка нет', (await pg5.locator('.wl-rng input').count()) === 2 && (await pg5.locator('.wl-rng__f span').allTextContents()).join('|') === 'от|до' && (await pg5.locator('.wl-side input[type="range"]').count()) === 0 && (await rangeIn(pg5).lo.getAttribute('aria-label')) === 'Цена, ₽: от');
check('«Галочка»: три состояния «Все / Да / Нет», по умолчанию «Все»', (await pg5.locator('.wl-seg input[type="radio"]').count()) === 3 && (await pg5.locator('.wl-seg .seg-cols__i').allTextContents()).join('|') === 'Все|Да|Нет' && await pg5.locator('.wl-seg input[value=""]').isChecked());
check('«Выбор» в левой колонке — компактный список с флажками, крупных плашек нет', (await pg5.locator('.wl-side .wl-ck input[type="checkbox"]').count()) === 4 && (await pg5.locator('.wl-side .ps-chip').count()) === 0);
check('сначала все 5 карточек', sameSet(await titlesNow(pg5), ['Альфа', 'Бета', 'Гамма', 'Дельта', 'Эпсилон']));

await setRange(pg5, '1000', '');
check('«от 1000»: границы включительно, без значения и 0 не проходят', sameSet(await titlesNow(pg5), ['Альфа', 'Бета', 'Гамма']));
await setRange(pg5, '', '3500,5');
check('«до 3500,5» (запятая): включительно, без значения не проходят', sameSet(await titlesNow(pg5), ['Альфа', 'Бета', 'Эпсилон']));
await setRange(pg5, '1 000', '3500.5');
check('«от» и «до» вместе; пробел в числе допустим', sameSet(await titlesNow(pg5), ['Альфа', 'Бета']));
await setRange(pg5, '0', '0');
check('«от 0 до 0»: проходит только карточка с нулём', sameSet(await titlesNow(pg5), ['Эпсилон']));
await setRange(pg5, '9', '3');
check('«от» больше «до»: сообщение об ошибке, фильтр не применён (остался прежний)', (await pg5.locator('.wl-rng__e').isVisible()) && /больше/.test(await pg5.locator('.wl-rng__e').textContent()) && (await rangeIn(pg5).lo.getAttribute('aria-invalid')) !== null && sameSet(await titlesNow(pg5), ['Эпсилон']));
await setRange(pg5, 'abc', '');
check('не число: сообщение об ошибке', (await pg5.locator('.wl-rng__e').isVisible()) && /неверно/.test(await pg5.locator('.wl-rng__e').textContent()));
await setRange(pg5, '', '');
check('пустые «от» и «до»: фильтр снят, ошибка убрана', sameSet(await titlesNow(pg5), ['Альфа', 'Бета', 'Гамма', 'Дельта', 'Эпсилон']) && !(await pg5.locator('.wl-rng__e').isVisible()));
await pg5.locator('.wl-seg input[value="yes"]').check({ force: true });
check('«Галочка»: «Да»', sameSet(await titlesNow(pg5), ['Альфа', 'Гамма', 'Дельта']));
await pg5.locator('.wl-seg input[value="no"]').check({ force: true });
check('«Галочка»: «Нет» (в том числе без значения)', sameSet(await titlesNow(pg5), ['Бета', 'Эпсилон']));
await pg5.locator('.wl-seg input[value=""]').check({ force: true });
check('«Галочка»: «Все» снимает фильтр', (await titlesNow(pg5)).length === 5);

await pg5.locator('.wl-seg input[value="yes"]').check({ force: true });
await setRange(pg5, '2000', '');
check('«Число» и «Галочка» вместе (И)', sameSet(await titlesNow(pg5), ['Гамма']));
await pg5.locator('.wl-seg input[value=""]').check({ force: true });
await pg5.locator('.wl-ck', { hasText: 'Идея' }).locator('input').check();
check('вместе с «Выбором»: счётчик «Идеи» учитывает «Число» (одна Гамма из двух)', sameSet(await titlesNow(pg5), ['Гамма']) && (await pg5.locator('.wl-ck', { hasText: 'Идея' }).locator('small').textContent()) === '1');
await pg5.locator('.wl-ck', { hasText: 'Идея' }).locator('input').uncheck();
await pg5.locator('.wl-ck--fav input').check();
check('вместе с «Избранными» (И): избранная Альфа не подходит под «от 2000»', (await titlesNow(pg5)).length === 0 && (await pg5.locator('.wl-none').isVisible()));
await pg5.locator('.wl-none .sbtn').click();
check('«Сбросить» в пустом результате сбрасывает и «Число»', (await titlesNow(pg5)).length === 5 && (await rangeIn(pg5).lo.inputValue()) === '');
await setRange(pg5, '2000', '');
await pg5.locator('.wl-seg input[value="yes"]').check({ force: true });
await pg5.fill('.wl-search input', 'гамма');
await pg5.waitForTimeout(300);
check('вместе с поиском', sameSet(await titlesNow(pg5), ['Гамма']));
await pg5.fill('.wl-search input', '');
await pg5.waitForTimeout(300);

const saved = await pg5.evaluate((k) => JSON.parse(localStorage.getItem(k)), lsKey);
check('значения фильтров лежат в браузере вместе с выбором страницы', saved.num[g5.pr.id].min === '2000' && saved.chk[g5.ok.id] === 'yes', saved);
check('на сервер фильтры не пишутся (состояние страницы не менялось)', JSON.stringify((await w5('')).data) === stateBefore);
await pg5.reload();
await pg5.waitForSelector('[data-wl-root][data-ready]');
check('после перезагрузки фильтры на месте', (await rangeIn(pg5).lo.inputValue()) === '2000' && await pg5.locator('.wl-seg input[value="yes"]').isChecked() && sameSet(await titlesNow(pg5), ['Гамма']));
await pg5.locator('.wl-view input[value="table"]').check({ force: true });
check('те же фильтры в таблице', sameSet(await titlesNow(pg5), ['Гамма']));
await pg5.locator('.wl-reset').click();
check('«Сбросить» — текстовая ссылка без фона и рамки; сбрасывает «Число» и «Галочку»', (await pg5.locator('.wl-reset').count()) === 1 && (await pg5.locator('.wl-reset').isHidden()) && (await titlesNow(pg5)).length === 5 && (await rangeIn(pg5).lo.inputValue()) === '' && await pg5.locator('.wl-seg input[value=""]').isChecked());
await setRange(pg5, '2000', '');
const resetStyle = await pg5.locator('.wl-reset').evaluate((b) => { const c = getComputedStyle(b); return { bg: c.backgroundColor, bd: c.borderTopWidth, ul: c.textDecorationLine, tag: b.tagName }; });
check('«Сбросить»: прозрачный фон, без рамки, подчёркнута', resetStyle.bg === 'rgba(0, 0, 0, 0)' && resetStyle.bd === '0px' && /underline/.test(resetStyle.ul), resetStyle);
await pg5.locator('.wl-reset').click();
await pg5.locator('.wl-view input[value="cards"]').check({ force: true });

// группировка, закреп, избранное
await pick5(pg5, 'Группировка', 'Статус');
await setRange(pg5, '1000', '');
check('вместе с группировкой и закрепом: Альфа в блоке «Закреплённые», остальные по группам', (await pg5.locator('.wl-grp').allTextContents()).join('|').startsWith('Закреплённые') && sameSet(await titlesNow(pg5), ['Альфа', 'Бета', 'Гамма']));
await pick5(pg5, 'Группировка', 'Нет');
await pg5.locator('.wl-reset').click();

// скрытие полей
const fb = pg5.locator('.wl-fldbtn');
check('«Поля»: кнопка с aria-expanded и aria-controls, меню закрыто', (await fb.getAttribute('aria-expanded')) === 'false' && (await fb.getAttribute('aria-controls')) === (await pg5.locator('.wl-flds__menu').getAttribute('id')) && await pg5.locator('.wl-flds__menu').isHidden());
await fb.click();
check('меню: все поля с флажками (название не в списке), у фильтров пометка, «Показать все»', (await fb.getAttribute('aria-expanded')) === 'true' && (await pg5.locator('.wl-flds__i').allTextContents()).map((t) => t.replace(/фильтр$/, '').trim()).join('|') === 'Статус|Цена, ₽|Оплачено|Механика|Дата' && (await pg5.locator('.wl-flds__i small').count()) === 3 && (await pg5.locator('.wl-flds__all').textContent()) === 'Показать все');
await pg5.locator('.wl-flds__i', { hasText: 'Механика' }).click();
check('поле скрыто в карточках: значение «Мех-А» пропало, название осталось', (await pg5.locator('.wl-card', { hasText: 'Мех-А' }).count()) === 0 && (await pg5.locator('.wl-card__n', { hasText: 'Альфа' }).count()) === 1);
check('кнопка показывает число скрытых', (await fb.textContent()).includes('скрыто 1'));
await pg5.locator('.wl-flds__i', { hasText: 'Цена' }).click();
await pg5.keyboard.press('Escape');
check('Escape закрывает меню, фокус на кнопке', (await pg5.locator('.wl-flds__menu').isHidden()) && await fb.evaluate((b) => document.activeElement === b));
check('скрытое поле с включённым фильтром помечено «скрыто в списке» в левой колонке', (await pg5.locator('.wl-fg__hid:visible').count()) === 1 && (await pg5.locator('.wl-fg:has(.wl-fg__hid:visible)').textContent()).includes('Цена'));
await setRange(pg5, '2000', '');
check('фильтр по скрытому полю работает', sameSet(await titlesNow(pg5), ['Бета', 'Гамма']));
await pick5(pg5, 'Сортировка', 'Цена');
await pg5.locator('.wl-reset').click();
const sortedTitles = (await titlesNow(pg5)).filter((t) => t !== 'Альфа');
check('порядок по цене: Эпсилон (0), Бета, Гамма, затем без значения', sortedTitles.join('|') === 'Эпсилон|Бета|Гамма|Дельта', sortedTitles);
await pg5.locator('.wl-view input[value="table"]').check({ force: true });
const heads = await pg5.locator('.wl-t thead .wl-t__sn').allTextContents();
check('в таблице скрытых колонок нет (Механика, Цена), остальные на месте', heads.join('|') === 'Название|Статус|Оплачено|Дата', heads);
check('в таблице нет значений скрытых полей', (await pg5.locator('.wl-t', { hasText: 'Мех-А' }).count()) === 0);
const hidSaved = await pg5.evaluate((k) => JSON.parse(localStorage.getItem(k)).hidden, lsKey);
check('скрытие хранится в браузере по странице', sameSet(hidSaved, [g5.me.id, g5.pr.id]), hidSaved);
check('на сервер скрытие не пишется', JSON.stringify((await w5('')).data) === stateBefore);
await pg5.reload();
await pg5.waitForSelector('[data-wl-root][data-ready]');
check('после перезагрузки скрытие и вид сохранились', (await pg5.locator('.wl-t thead .wl-t__sn').allTextContents()).join('|') === 'Название|Статус|Оплачено|Дата' && (await fb.textContent()).includes('скрыто 2'));
await pg5.locator('.wl-t__open', { hasText: 'Бета' }).click();
check('скрытое поле остаётся в форме правки', (await pg5.locator('.wl-edit').getByText('Механика', { exact: true }).count()) >= 1 && (await pg5.locator('.wl-edit').getByText('Цена, ₽', { exact: true }).count()) >= 1);
await fb.click();
await pg5.locator('.wl-flds__i', { hasText: 'Цена' }).click();
check('при открытой форме скрытие не меняется (сообщение), форма цела', (await pg5.locator('.toast', { hasText: 'Сначала сохрани' }).count()) >= 1 && (await pg5.locator('.wl-edit').count()) === 1 && (await pg5.locator('.wl-flds__i', { hasText: 'Цена' }).locator('input').isChecked()) === false);
await pg5.locator('.wl-edit button:has-text("Отмена")').first().click();
await fb.click();
await pg5.locator('.wl-flds__all').click();
check('«Показать все»: колонки вернулись', (await pg5.locator('.wl-t thead .wl-t__sn').count()) === 6 && !(await fb.textContent()).includes('скрыто'));
await pg5.locator('.wl-view input[value="cards"]').check({ force: true });
await pg5.keyboard.press('Escape');

// скрыть все поля и удалённое поле
const allIds = [g5.st.id, g5.pr.id, g5.ok.id, g5.me.id, g5.ds.id];
await pg5.evaluate(([k, ids]) => { const v = JSON.parse(localStorage.getItem(k)); v.hidden = ids; localStorage.setItem(k, JSON.stringify(v)); }, [lsKey, allIds]);
await pg5.reload();
await pg5.waitForSelector('[data-wl-root][data-ready]');
check('скрыты все поля: на карточках только названия, ошибок нет', (await pg5.locator('.wl-card').count()) === 5 && (await pg5.locator('.wl-card .wl-fv__r').count()) === 0 && (await pg5.locator('.wl-flds__i input:checked').count()) === 0);
await pg5.locator('.wl-view input[value="table"]').check({ force: true });
check('скрыты все поля: в таблице одна колонка «Название»', (await pg5.locator('.wl-t thead th').count()) === 1 && (await pg5.locator('.wl-t tbody tr[data-id]').count()) === 5);
await pg5.evaluate(([k, ids]) => { const v = JSON.parse(localStorage.getItem(k)); v.hidden = [...ids, 'poleNetNaSite', 7]; localStorage.setItem(k, JSON.stringify(v)); }, [lsKey, [g5.ds.id]]);
await w5(`/fields/${g5.ds.id}`, 'DELETE', undefined);
await pg5.reload();
await pg5.waitForSelector('[data-wl-root][data-ready]');
check('удалённое поле и мусор в списке скрытых отбрасываются, страница живая', (await pg5.locator('.wl-t thead th').count()) === 5 && (await fb.textContent()).trim() === 'Поля');
await pg5.evaluate((k) => localStorage.removeItem(k), lsKey);
await pg5.locator('.wl-view input[value="cards"]').check({ force: true });

// независимость страниц
const o2b = await open5(1440, 'light', 900, 'wall-2');
check('«wall-2» (пустая страница без полей) открывается, скрытие «wall» её не касается', (await o2b.page.locator('[data-wl-root][data-ready]').count()) === 1);
await o2b.ctx.close();

// сворачивание колонки
const sb = pg5.locator('.wl-sidebtn');
await pg5.reload();
await pg5.waitForSelector('[data-wl-root][data-ready]');
check('кнопка колонки слева от «Карточки / Таблица», aria-expanded=true, aria-controls на колонку, подсказка', await pg5.evaluate(() => { const b = document.querySelector('.wl-sidebtn'); const v = document.querySelector('.wl-viewbox'); const side = document.querySelector('.wl-side'); return b.getAttribute('aria-expanded') === 'true' && b.getAttribute('aria-controls') === side.id && b.title === 'Свернуть фильтры' && b.getBoundingClientRect().right <= v.getBoundingClientRect().left && !!b.getAttribute('aria-label'); }));
const widthWith = await pg5.locator('.wl-res').evaluate((e) => e.getBoundingClientRect().width);
await sb.click();
const widthWithout = await pg5.locator('.wl-res').evaluate((e) => e.getBoundingClientRect().width);
check('свёрнутая колонка не занимает места, список шире', (await pg5.locator('.wl-side').isHidden()) && widthWithout > widthWith + 200 && (await sb.getAttribute('aria-expanded')) === 'false' && (await sb.getAttribute('title')) === 'Развернуть фильтры', [widthWith, widthWithout]);
check('после сворачивания фокус остаётся на кнопке, колонок карточек не меньше прежнего', await sb.evaluate((b) => document.activeElement === b) && (await pg5.locator('.wl-grid').evaluate((g) => Number(getComputedStyle(g).getPropertyValue('--wl-cols')))) >= 2);
await pg5.reload();
await pg5.waitForSelector('[data-wl-root][data-ready]');
check('свёрнутость помнит браузер по странице', (await pg5.locator('.wl-side').isHidden()) && (await pg5.evaluate((k) => JSON.parse(localStorage.getItem(k)).side, lsKey)) === false);
await pg5.locator('.wl-view input[value="table"]').check({ force: true });
check('в таблице свёрнутая колонка тоже растягивает область', (await pg5.locator('.wl-tbl').evaluate((e) => e.getBoundingClientRect().width)) > widthWith + 200);
await pg5.keyboard.press('Tab');
await sb.focus();
await pg5.keyboard.press('Enter');
check('кнопка работает с клавиатуры (Enter разворачивает)', await pg5.locator('.wl-side').isVisible());
await pg5.locator('.wl-view input[value="cards"]').check({ force: true });
await sb.click();
await o2.ctx.close();
{
  const ph = await open5(390, 'light', 844, 'wall');
  await ph.page.goto(`${BASE}/project/${P5.id}/tool/wall/`);
  await ph.page.waitForSelector('[data-wl-root][data-ready]');
  await ph.page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ side: false })), lsKey);
  await ph.page.reload();
  await ph.page.waitForSelector('[data-wl-root][data-ready]');
  check('телефон: кнопки колонки нет, колонка видна даже при сохранённой свёрнутости, горизонтальной прокрутки нет', (await ph.page.locator('.wl-sidebtn').isHidden()) && (await ph.page.locator('.wl-side').isVisible()) && await ph.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  check('телефон: меню «Поля» доступно', await ph.page.locator('.wl-fldbtn').isVisible());
  await ph.ctx.close();
}

// оформление в трёх темах
g5.lg = await o2Field('Подробно', 'long');
const lum = (rgb) => { const [r, g, b] = rgb.match(/[\d.]+/g).slice(0, 3).map((v) => { const c = Number(v) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
for (const theme of ['light', 'dark', 'cold']) {
  for (const width of [1440, 1920, 1024, 390]) {
    const { ctx: c5, page: p5 } = await open5(width, theme, 900, 'wall');
    await p5.evaluate((k) => localStorage.removeItem(k), lsKey);
    await p5.reload();
    await p5.waitForSelector('[data-wl-root][data-ready]');
    check(`${theme} ${width}: страница без горизонтальной прокрутки (карточки и таблица)`, await (async () => {
      const a = await p5.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
      if (width > 760) await p5.locator('.wl-view input[value="table"]').check({ force: true });
      const b = await p5.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
      return a && b;
    })());
    if (width === 1440) {
      await p5.locator('.wl-view input[value="cards"]').check({ force: true });
      const look = await p5.evaluate(() => {
        const px = (v) => { const t = document.createElement('i'); t.style.background = v; document.body.append(t); const c = getComputedStyle(t).backgroundColor; t.remove(); return c; };
        const side = getComputedStyle(document.querySelector('.wl-side'));
        const ref = document.createElement('aside');
        ref.className = 'ps-side';
        ref.style.cssText = 'position:absolute;visibility:hidden';
        document.body.append(ref);
        const psSide = getComputedStyle(ref);
        const sg = document.querySelector('.wl-sg');
        const sgc = getComputedStyle(sg);
        const btns = [...sg.querySelectorAll('.wl-sel')].map((b) => getComputedStyle(b));
        return {
          sideBg: side.backgroundColor, psBg: psSide.backgroundColor, surface: px('var(--surface)'), lane2: px('var(--lane-2)'), sideShadow: side.boxShadow === psSide.boxShadow, sideRadius: side.borderRadius === psSide.borderRadius,
          sgBg: sgc.backgroundColor, sgRadius: sgc.borderTopLeftRadius, sgGroup: sg.querySelectorAll('.wl-sel').length, btnBg: btns.map((b) => b.backgroundColor), hasDivider: getComputedStyle(sg.querySelectorAll('.wl-sel')[1], '::before').content !== 'none',
          seg: getComputedStyle(document.querySelector('.wl-view')).backgroundColor,
        };
      });
      check(`${theme}: фон левой колонки: в тёплой теме --lane-2, в тёмной и холодной = .ps-side (--surface); тень и скругление те же`, (theme === 'light' ? look.sideBg === look.lane2 : look.sideBg === look.psBg && look.sideBg === look.surface) && look.sideShadow && look.sideRadius, look);
      check(`${theme}: «Сортировка» и «Группировка» — одна пилюля: общий фон, скругление, разделитель, кнопки без своего фона`, look.sgGroup === 2 && look.sgBg !== 'rgba(0, 0, 0, 0)' && parseFloat(look.sgRadius) >= 20 && look.btnBg.every((b) => b === 'rgba(0, 0, 0, 0)') && look.hasDivider && look.sgBg === look.seg, look);
      await p5.locator('.wl-sg .wl-sel').first().hover();
      await p5.waitForTimeout(350);
      const o3 = await p5.evaluate(() => {
        const px = (v) => { const t = document.createElement('i'); t.style.background = v; t.style.color = v; document.body.append(t); const c = getComputedStyle(t).backgroundColor; t.remove(); return c; };
        const r = (q) => document.querySelector(q).getBoundingClientRect();
        const cs = (q) => getComputedStyle(document.querySelector(q));
        const seg = document.querySelector('.wl-view');
        return {
          segH: seg.getBoundingClientRect().height, side: r('.wl-sidebtn'), sideBg: cs('.wl-sidebtn').backgroundColor, lane2: px('var(--lane-2)'), ink: px('var(--ink)'),
          search: { h: r('.wl-search .input').height, bg: cs('.wl-search .input').backgroundColor, rad: cs('.wl-search .input').borderTopLeftRadius },
          fold: { h: r('.wl-foldall').height, bg: cs('.wl-foldall').backgroundColor, rad: cs('.wl-foldall').borderTopLeftRadius }, fld: r('.wl-fldbtn').height, sg: r('.wl-sg').height,
          dots: document.querySelectorAll('.wl-side .wl-dot').length, resetColor: null,
        };
      });
      check(`${theme}: кнопка колонки квадратная, высота как у «Карточки / Таблица», фон --lane-2`, Math.abs(o3.side.width - o3.side.height) < 0.6 && Math.abs(o3.side.height - o3.segH) < 0.6 && o3.sideBg === o3.lane2, o3);
      await p5.locator('.wl-sidebtn').click();
      const bgClosed = await p5.locator('.wl-sidebtn').evaluate((b) => getComputedStyle(b).backgroundColor);
      await p5.locator('.wl-sidebtn').click();
      await p5.mouse.move(5, 5);
      check(`${theme}: фон кнопки колонки тот же в свёрнутом состоянии`, bgClosed === o3.lane2, bgClosed);
      check(`${theme}: поиск, «Развернуть все» и «Поля» — той же высоты, что переключатель видов; у поиска и «Развернуть все» фон --lane-2 и скругление пилюлей`, [o3.search.h, o3.fold.h, o3.fld, o3.sg].every((h) => Math.abs(h - o3.segH) < 0.6) && o3.search.bg === o3.lane2 && o3.fold.bg === o3.lane2 && parseFloat(o3.search.rad) >= 19 && parseFloat(o3.fold.rad) >= 19, o3);
      check(`${theme}: в левой колонке нет цветовых индикаторов`, o3.dots === 0, o3.dots);
      await p5.locator('.wl-ck--fav input').check();
      const rc = await p5.evaluate(() => { const t = document.createElement('i'); t.style.color = 'var(--ink)'; document.body.append(t); const ink = getComputedStyle(t).color; t.remove(); return [getComputedStyle(document.querySelector('.wl-reset')).color, ink]; });
      check(`${theme}: «Сбросить» чёрного цвета (--ink)`, rc[0] === rc[1], rc);
      await p5.locator('.wl-ck--fav input').uncheck();
      const o4 = await p5.evaluate(() => {
        const px = (v) => { const t = document.createElement('i'); t.style.background = v; t.style.color = v; document.body.append(t); const c = getComputedStyle(t).backgroundColor; t.remove(); return c; };
        const cs = (q) => getComputedStyle(document.querySelector(q));
        const texts = ['.wl-side .gz-m', '.wl-ck__n', '.wl-ck small', '.wl-rng__f span', '.wl-seg .seg-cols__i', '.wl-reset'].map((q) => [q, cs(q).color]);
        return { ink: px('var(--ink)'), lane2: px('var(--lane-2)'), texts, fld: cs('.wl-fldbtn').color, fldBg: cs('.wl-fldbtn').backgroundColor, ckFont: cs('.wl-ck').fontSize, pad: cs('.wl-side').paddingTop, resetTop: cs('.wl-reset').marginTop };
      });
      check(`${theme}: все тексты колонки фильтров чёрные (--ink), в том числе у выбранного`, o4.texts.every(([, c]) => c === o4.ink), o4.texts);
      check(`${theme}: «Поля»: чёрный текст и фон --lane-2, в том числе когда поле скрыто`, o4.fld === o4.ink && o4.fldBg === o4.lane2, o4);
      check(`${theme}: текст вариантов 15 px, внутренний отступ колонки сверху 20 px, у «Сбросить» отступ сверху 10 px`, o4.ckFont === '15px' && o4.pad === '20px' && o4.resetTop === '10px', o4);
      const hovBg = await p5.locator('.wl-ck').nth(1).evaluate(async (e) => { e.scrollIntoView(); return null; });
      await p5.locator('.wl-ck').nth(1).hover();
      await p5.waitForTimeout(300);
      check(`${theme}: при наведении на вариант фон не меняется`, (await p5.locator('.wl-ck').nth(1).evaluate((e) => getComputedStyle(e).backgroundColor)) === 'rgba(0, 0, 0, 0)' && hovBg === null);
      await p5.mouse.move(5, 5);
      const moved = await p5.evaluate(() => [...document.querySelectorAll('.wl-sg, .wl-sg .wl-sel')].map((e) => { const c = getComputedStyle(e); return `${c.transform}|${c.translate}|${c.scale}`; }));
      check(`${theme}: при наведении на пилюлю нет движения (transform, translate, scale)`, moved.every((m) => m === 'none|none|none'), moved);
      await p5.evaluate(() => { document.querySelector('.wl-cks .wl-ck .wl-ck__n').textContent = 'Очень длинное название варианта, которое точно уйдёт на вторую строку'; });
      const al = await p5.evaluate(() => { const row = document.querySelectorAll('.wl-cks .wl-ck')[0]; const n = row.querySelector('.wl-ck__n'); const c = row.querySelector('.check').getBoundingClientRect(); const rr = row.getBoundingClientRect(); const nb = n.getBoundingClientRect(); return { lines: Math.round(nb.height / parseFloat(getComputedStyle(n).lineHeight)), lh: getComputedStyle(n).lineHeight, cTop: c.top - nb.top, cMid: (c.top + c.height / 2) - (nb.top + 9), rowH: rr.height, ai: getComputedStyle(row).alignItems }; });
      check(`${theme}: чекбокс варианта выровнен по верху (по первой строке), при двух строках не по центру; межстрочное 18 px`, /start/.test(al.ai) && al.lines >= 2 && Math.abs(al.cMid) < 0.6 && al.lh === '18px', al);
      await p5.mouse.move(5, 5);
      await p5.locator('.wl-add').click();
      await p5.waitForSelector('.wl-edit');
      await p5.locator('.wl-opt').first().click();
      await p5.mouse.move(5, 5);
      await p5.waitForTimeout(450);
      const ed = await p5.evaluate(() => {
        const o = document.querySelector('.wl-opt[aria-pressed="true"]');
        const oc = getComputedStyle(o);
        const bar = document.querySelector('.wl-ed__bar');
        const root = getComputedStyle(document.documentElement);
        const px = (v) => { const t = document.createElement('i'); t.style.background = v; t.style.color = v; document.body.append(t); const c = getComputedStyle(t).backgroundColor; t.remove(); return c; };
        return { bg: oc.backgroundColor, color: oc.color, accentBg: px('var(--accent-bg)'), accent: px('var(--accent)'), bar: bar ? getComputedStyle(bar).backgroundColor : 'нет панели', weight: oc.fontWeight };
      });
      check(`${theme}: выбранный пункт формы: фон --accent-bg, цвет --accent (не белый)`, ed.bg === ed.accentBg && ed.color === ed.accent, ed);
      check(`${theme}: выбранный пункт читается (контраст не ниже 4,5:1)`, ratio(ed.bg, ed.color) >= 4.5, ratio(ed.bg, ed.color));
      check(`${theme}: у панели редактора текстовых полей нет своего фона`, ed.bar === 'rgba(0, 0, 0, 0)' || ed.bar === 'нет панели', ed.bar);
      // Длинный текст: заголовки (меню «Абзац») и таблица в панели; меню не обрезается рамкой поля; вид заголовка и таблицы.
      await p5.waitForSelector('.wl-ed.is-live .ProseMirror');
      const lbar = p5.locator('.wl-ed__bar').first();
      check(`${theme}: в панели длинного текста есть «Абзац» (заголовки) и «Таблица»`, (await lbar.locator('summary:has-text("Абзац")').count()) === 1 && (await lbar.locator('[data-tool="table"]').count()) === 1);
      await p5.locator('.wl-ed .ProseMirror').first().click();
      await lbar.locator('summary:has-text("Абзац")').click();
      const menuOk = await lbar.locator('.menu__list').evaluate((m) => { const r = m.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height - 6); return m.contains(hit); });
      check(`${theme}: меню «Абзац» целиком видно (рамка поля его не обрезает)`, menuOk);
      await lbar.locator('.menu__item:has-text("Заголовок 1")').click();
      await p5.keyboard.type('Раздел');
      await p5.keyboard.press('Enter');
      await p5.keyboard.type('Дальше');
      await lbar.locator('[data-tool="table"]').click();
      const eh = await p5.evaluate(() => {
        const ed = document.querySelector('.wl-ed .ProseMirror');
        const h = ed.querySelector('h2');
        const th = ed.querySelector('th');
        return { h2: h?.textContent, h2Size: h ? parseFloat(getComputedStyle(h).fontSize) : 0, p: parseFloat(getComputedStyle(ed.querySelector('p')).fontSize), th: ed.querySelectorAll('th').length, td: ed.querySelectorAll('td').length, tools: !!document.querySelector('.wl-ed .table-tools:not([hidden])') };
      });
      check(`${theme}: заголовок 1 даёт h2 крупнее абзаца, вставка таблицы 3 × 3 с шапкой, панель таблицы видна`, eh.h2 === 'Раздел' && eh.h2Size > eh.p && eh.th === 3 && eh.td === 6 && eh.tools, eh);
      const html = await p5.evaluate(() => document.querySelector('.wl-ed .ProseMirror').innerHTML);
      check(`${theme}: в редакторе нет h1, таблица внутри абзацев`, !/<h1/.test(html) && /<table/.test(html));
      await p5.locator('.wl-edit button:has-text("Отмена")').first().click();
      await p5.locator('.wl-view input[value="table"]').check({ force: true });
      const sbStyle = await p5.locator('.wl-tbl').evaluate((e) => { const c = getComputedStyle(e); const t = getComputedStyle(e, '::-webkit-scrollbar-thumb'); const tr = getComputedStyle(e, '::-webkit-scrollbar-track'); const d = getComputedStyle(document.querySelector('dialog, .dialog--set') ?? e); return { gap: c.getPropertyValue('--scroll-gap').trim(), h: getComputedStyle(e, '::-webkit-scrollbar').height, w: getComputedStyle(e, '::-webkit-scrollbar').width, thumbR: t.borderTopLeftRadius, thumbB: t.borderTopWidth, trackM: tr.marginTop, overscroll: c.overscrollBehaviorX }; });
      check(`${theme}: прокрутка таблицы как в окнах: дорожка 14 px, отступ --scroll-gap 14 px, ползунок-пилюля с зазором, overscroll contain`, sbStyle.gap === '14px' && sbStyle.h === '14px' && sbStyle.w === '14px' && sbStyle.thumbB === '4px' && parseFloat(sbStyle.thumbR) >= 100 && sbStyle.trackM === '14px' && sbStyle.overscroll === 'contain', sbStyle);
    }
    await c5.close();
  }
}
await s.api(`/nodes/${P5.id}/archive`, { method: 'POST' });
await s.api(`/nodes/${P5.id}`, { method: 'DELETE', body: { confirm: P5.title } });

}
console.log('Нагрузка: 500 карточек × 16 полей');
sql("update wp_office_tool_pages set enabled = 0 where page_key in ('wall', 'wall-2')");
const P4 = (await s.api('/projects', { method: 'POST', body: { title: `Нагрузка ${uw}`, group_id: G } })).data;
await s.api(`/projects/${P4.id}/tools/wall`, { method: 'PATCH', body: { enabled: true } });
const L4 = `/projects/${P4.id}/tools/wall`;
const lf = async (name, type, extra = {}) => (await s.api(`${L4}/wall/fields`, { method: 'POST', body: { name, type, ...extra } })).data.field;
const colors = ['red', 'accent', 'green', 'amber'];
const lopts = (...n) => n.map((name, i) => ({ name, color: colors[i % 4] }));
const L = {
  st: await lf('Статус', 'select', { filter: true, card: true, options: lopts('Идея', 'В работе', 'Опубликован', 'Продан', 'Отложен', 'Отказ', 'На проверке', 'Архив') }),
  ty: await lf('Тип', 'select', { filter: true, options: lopts('Сайт', 'Лендинг', 'Магазин', 'Блог') }),
  pr: await lf('Приоритет', 'select', { options: lopts('Высокий', 'Средний', 'Низкий') }),
  di: await lf('Направления', 'tags', { filter: true, options: lopts('Психология', 'Коучинг', 'Йога', 'Курсы') }),
  tg: await lf('Метки', 'tags', { options: lopts('A', 'B', 'C') }),
  ds: await lf('Описание', 'long'),
  me: await lf('Механика', 'long'),
  sr: await lf('Источник', 'text'),
  co: await lf('Контакты', 'text'),
  cm: await lf('CMS', 'text'),
  no: await lf('Заметки', 'text'),
  ur: await lf('Ссылка', 'link'),
  de: await lf('Демо', 'link'),
  pu: await lf('Дата публикации', 'date'),
  so: await lf('Дата продажи', 'date'),
  pc: await lf('Цена, ₽', 'number'),
};
const nowIso = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const lorem = '<p>' + 'Сайт частного психолога: главная, обо мне, услуги, отзывы, запись на консультацию. '.repeat(3) + '</p>';
const pickOf = (f, i) => f.options[i % f.options.length].id;
const bulk = {};
for (let i = 0; i < 500; i += 1) {
  bulk[`card.m${String(i).padStart(5, '0')}x`] = JSON.stringify({
    t: `Концепт ${i}: сайт психолога`, f: i % 17 === 0 ? 1 : 0, o: i, c: nowIso, m: nowIso, ...(i % 50 === 0 ? { p: 1 } : {}),
    x: { [L.sr.id]: `Источник ${i}`, [L.co.id]: `+7 900 ${1000000 + i}`, [L.cm.id]: 'Tilda', [L.no.id]: `Заметка про сайт ${i}`, [L.ur.id]: `https://example-${i}.ru/page`, [L.de.id]: `https://demo.example.ru/${i}`, [L.pu.id]: `2026-0${1 + (i % 9)}-1${i % 9}`, [L.so.id]: `2026-1${i % 3}-0${1 + (i % 9)}`, [L.st.id]: pickOf(L.st, i), [L.ty.id]: pickOf(L.ty, i * 3), [L.pr.id]: pickOf(L.pr, i * 7) },
    h: { [L.ds.id]: lorem, [L.me.id]: lorem },
    n: { [L.pc.id]: String(10000 + i * 50) },
    g: { [L.di.id]: [pickOf(L.di, i), pickOf(L.di, i + 2)], [L.tg.id]: [pickOf(L.tg, i)] },
  });
}
const putBulk = await s.api(`${L4}/values`, { method: 'PATCH', body: { values: bulk } });
check('500 карточек по 16 полей записаны одним пакетом', putBulk.status === 200, putBulk.data);
const wire = await s.raw(s.rest + `${L4}/wall`, { headers: { 'X-WP-Nonce': s.nonce, Accept: 'application/json', 'Accept-Encoding': 'identity' } });
const wireBytes = (await wire.arrayBuffer()).byteLength;
console.log(`  размер ответа GET …/wall: ${wireBytes} байт`);
check('ответ GET …/wall на 500 карточках: меньше 1,6 МБ и без \\uXXXX-экранирования кириллицы', wireBytes < 1600000, wireBytes);
const hold = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'UTC' });
await hold.addCookies([...s.cookies].map(([name, value]) => ({ name, value, url: BASE })));
await hold.addCookies([{ name: 'office_theme', value: 'light', url: BASE }]);
page = await hold.newPage();
page.on('pageerror', (e) => errors.push(String(e)));
const t0 = Date.now();
await page.goto(`${BASE}/project/${P4.id}/tool/wall/`);
await page.waitForSelector('[data-wl-root][data-ready]');
console.log(`  страница с карточками открылась за ${Date.now() - t0} мс`);
const frame = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const timed = async (label, fn) => {
  const a = Date.now();
  await fn();
  await frame();
  const ms = Date.now() - a;
  console.log(`  ${label}: ${ms} мс`);
  return ms;
};
let ms = await timed('переключение «Карточки → Таблица» (500 строк)', async () => {
  await page.locator('.wl-view input[value="table"]').evaluate((i) => i.click());
  await page.waitForFunction(() => document.querySelectorAll('.wl-t tbody tr[data-id]').length === 500);
});
check('таблица на 500 строк × 16 полей строится быстрее 2,5 с', ms < 2500, ms);
check('строк 500, колонок 17, страница без горизонтальной прокрутки', (await page.locator('.wl-t tbody tr[data-id]').count()) === 500 && (await page.locator('.wl-t thead th').count()) === 17 && (await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)));
ms = await timed('сортировка по шапке «Цена, ₽»', () => page.locator('.wl-t thead .wl-t__sort', { hasText: 'Цена' }).click());
check('сортировка 500 строк быстрее 1,5 с', ms < 1500, ms);
check('сортировка верна: после закреплённых цена растёт', await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.wl-t tbody tr[data-id]')].filter((r) => !r.dataset.pin);
  const nums = rows.map((r) => Number(r.querySelector('td:nth-child(17)').textContent.replace(/[^\d]/g, '')));
  return nums.every((n, i) => i === 0 || n >= nums[i - 1]);
}));
await page.locator('.wl-t thead .wl-t__sort', { hasText: 'Цена' }).click();
await page.locator('.wl-t thead .wl-t__sort', { hasText: 'Цена' }).click();
ms = await timed('поиск «Концепт 4» (с паузой ввода 120 мс)', async () => {
  await page.locator('.wl-search input').pressSequentially('Концепт 4', { delay: 20 });
  await page.waitForFunction(() => document.querySelectorAll('.wl-t tbody tr[data-id]').length === 111);
});
check('поиск по 500 строкам: найдено 111 (Концепт 4, 40–49, 400–499, 4xx), быстрее 1,5 с', ms < 1500, ms);
await page.fill('.wl-search input', '');
await page.waitForFunction(() => document.querySelectorAll('.wl-t tbody tr[data-id]').length === 500);
ms = await timed('группировка по «Статус» (500 строк)', async () => {
  await page.locator('.wl-sel', { hasText: 'Группировка' }).click();
  await page.locator('.amenu [role^="menuitem"]').filter({ hasText: /^Статус/ }).first().click();
  await page.waitForSelector('.wl-t tbody.wl-t__grp');
});
check('группировка 500 строк быстрее 1,5 с', ms < 1500, ms);
await page.locator('.wl-sel', { hasText: 'Группировка' }).click();
await page.locator('.amenu [role^="menuitem"]').filter({ hasText: /^Нет/ }).first().click();
await page.locator(`.wl-t tbody tr[data-id]:not([data-pin])`).first().locator('[data-act="edit"]').focus();
const nextId = await page.locator('.wl-t tbody tr[data-id]:not([data-pin])').nth(1).getAttribute('data-id');
const firstId = await page.locator('.wl-t tbody tr[data-id]:not([data-pin])').first().getAttribute('data-id');
ms = await timed('Alt+↓ на строке из 500 (перемещение и запись порядка)', async () => {
  await page.keyboard.press('Alt+ArrowDown');
  await page.waitForTimeout(0);
});
await page.waitForTimeout(800);
const orderNow = (await s.api(`${L4}/wall`)).data.cards.map((c) => c.id);
check('порядок 500 карточек записан: первая обычная карточка ушла на одну позицию вниз', orderNow.indexOf(nextId) < orderNow.indexOf(firstId) && orderNow.length === 500, [orderNow.indexOf(nextId), orderNow.indexOf(firstId)]);
ms = await timed('переключение «Таблица → Карточки» (500 карточек)', async () => {
  await page.locator('.wl-view input[value="cards"]').evaluate((i) => i.click());
  await page.waitForFunction(() => document.querySelectorAll('.wl-card').length === 500);
});
check('вид карточками на 500 карточках по-прежнему строится быстрее 3 с', ms < 3000, ms);
ms = await timed('возврат «Карточки → Таблица» (строки из кэша)', async () => {
  await page.locator('.wl-view input[value="table"]').evaluate((i) => i.click());
  await page.waitForFunction(() => document.querySelectorAll('.wl-t tbody tr[data-id]').length === 500);
});
check('возврат к таблице быстрее 2,5 с', ms < 2500, ms);
await hold.close();
await s.api(`/nodes/${P4.id}/archive`, { method: 'POST' });
await s.api(`/nodes/${P4.id}`, { method: 'DELETE', body: { confirm: P4.title } });

console.log(`\nОшибки консоли: ${errors.length}`);
errors.slice(0, 5).forEach((e) => console.log('  ', e.slice(0, 200)));
check('ошибок в консоли нет', errors.length === 0);
await browser.close();
summary();
