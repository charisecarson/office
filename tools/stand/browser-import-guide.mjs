// Сценарий в headless Chrome: шаги 59 и 61. «Скопировать промпт для ИИ» и «Скачать образец» — пункты меню рядом с импортом и выгрузкой («Путь к цели», «Стена», задачи проекта), в окне импорта их нет:
// промпт в буфере, файл .md, образец проходит собственный предпросмотр без ошибок, на других страницах кнопок нет, три темы, 1440, 1920, 390.
// Запуск: STAND_DIR=... node tools/stand/browser-import-guide.mjs
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { Session, BASE, check, summary, ioMenu } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

process.on('uncaughtException', (e) => {
  console.log(`  FAIL сценарий оборвался → ${String(e).slice(0, 800)}`);
  process.exit(1);
});

const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q]).toString().trim();
const SHOTS = process.env.SHOTS ?? '';
const { chromium } = loadPlaywright();
const s = await new Session().login();
const uw = [...String(Date.now())].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const G = (await s.api('/groups')).data[0].id;
sql("update wp_office_tool_pages set enabled = 0 where page_key in ('wall', 'wall-2', 'goal-path', 'goal-path-2')");
const P = (await s.api('/projects', { method: 'POST', body: { title: `Шаг59 ${uw}`, group_id: G } })).data;
for (const key of ['wall', 'goal-path', 'goal-path-2']) await s.api(`/projects/${P.id}/tools/${key}`, { method: 'PATCH', body: { enabled: true } });
const fieldsMd = `# Стена: Шаг59

- Формат: Стена 1

## Поле: Тип
- Номер: ftype01
- Порядок: 0
- Вид: Выбор
- Фильтр слева: да
- Значение: Сайт | Синий | vsite01
- Значение: Блог, статьи | Голубой | vblog01

## Поле: Темы
- Номер: ftema01
- Порядок: 1
- Вид: Теги
- Значение: А, Б | Красный | vab0001
- Значение: В | Серый | vv00001

## Поле: Описание
- Номер: fdesc01
- Порядок: 2
- Вид: Длинный текст
`;
await s.api(`/projects/${P.id}/tools/wall/import`, { method: 'POST', body: { markdown: fieldsMd, apply: true, overwrite: false } });

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const open = async (url, w = 1440, theme = 'light', h = 900) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, timezoneId: 'UTC', acceptDownloads: true });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  await ctx.addCookies([...s.cookies].map(([name, value]) => ({ name, value, url: BASE })));
  await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource.*\b(400|403|404|409)\b/.test(m.text())) errors.push(m.text()); });
  await page.goto(`${BASE}${url}`);
  return { ctx, page };
};
const dlg = 'dialog.dialog--import';
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

const COPY = 'Скопировать промпт для ИИ';
const SAMPLE = 'Скачать образец структуры';
const item = (page, text) => page.locator('.amenu__i, .menu__item').filter({ hasText: text }).locator('visible=true').first();

// openMenu открывает меню с пунктами; openImport открывает окно импорта (после действий меню).
async function guide(label, page, openMenu, openImport, { expectIn, expectPrompt }) {
  console.log(label);
  await openMenu();
  check(`${label}: в меню оба пункта`, await item(page, COPY).count() === 1 && await item(page, SAMPLE).count() === 1);
  await item(page, COPY).click();
  await page.waitForSelector('.toast:has-text("Промпт скопирован")');
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  check(`${label}: промпт в буфере: согласованная вводная и образец`, clip.startsWith('Подготовь файл для импорта в мой онлайн-офис. В файле: ') && /Порядок работы:\n1\. Используй только мои материалы/.test(clip) && /не больше пяти за раз/.test(clip) && /только файл/.test(clip) && !/на странице|Ты помогаешь/.test(clip.split('Формат файла:')[0]) && expectPrompt.every((t) => clip.includes(t)), clip.slice(0, 200));
  await openMenu();
  const [download] = await Promise.all([page.waitForEvent('download'), item(page, SAMPLE).click()]);
  check(`${label}: файл .md с именем страницы`, /^obrazec-[a-z0-9-]+\.md$/.test(download.suggestedFilename()), download.suggestedFilename());
  const text = readFileSync(await download.path(), 'utf8');
  check(`${label}: образец входит в промпт`, clip.includes(text.trimEnd()));
  await openImport();
  await page.waitForSelector(dlg);
  check(`${label}: в окне импорта кнопок промпта и образца нет`, await page.locator(`${dlg} .import__guide`).count() === 0 && (await page.locator(`${dlg} button`).allTextContents()).every((t) => !t.includes('промпт') && !t.includes('образец')));
  await page.fill(`${dlg} .import__text`, text);
  await page.waitForSelector(`${dlg} .import__summary`);
  const sum = await page.textContent(`${dlg} .import__summary`);
  check(`${label}: образец проходит предпросмотр без ошибок`, !/нельзя/.test(sum) && (await page.locator(`${dlg} .import__msgs--error`).count()) === 0 && expectIn.test(sum), sum);
  check(`${label}: без предупреждений`, (await page.locator(`${dlg} .import__msgs--warn`).count()) === 0, await page.locator(`${dlg} .import__msgs`).allTextContents());
  return text;
}
const closeDlg = (page) => page.locator(`${dlg} button`, { hasText: 'Отменить' }).click();
const toolMenu = (page) => () => page.click('[data-io]');
const taskMenu = (page) => () => page.click('[data-io="project"]');

let { page } = await open(`/project/${P.id}/tool/goal-path/`);
await page.waitForSelector('[data-gp-root]');
await guide('Путь к цели', page, toolMenu(page), () => ioMenu(page, 'Вставить данные из чата с ИИ'), { expectIn: /добавится/, expectPrompt: ['10', '30', '400', '1500'] });
await shot(page, 'gp-light-1440');
check('импорт образца доступен кнопкой', await page.locator(`${dlg} .btn--primary:not([disabled])`, { hasText: 'Импортировать' }).count() === 1);
await closeDlg(page);

({ page } = await open(`/project/${P.id}/tool/goal-path-2/`));
await page.waitForSelector('[data-gp-root]');
const text2 = await guide('Путь к цели 2', page, toolMenu(page), () => ioMenu(page, 'Вставить данные из чата с ИИ'), { expectIn: /добавится/, expectPrompt: ['- cfg.tab: Путь к цели 2', '10', '30', '400', '1500'] });
check('образец второго пути назван по странице и отдельный файл', text2.startsWith('# Путь к цели 2:') && (await page.locator(`${dlg}`).count()) === 1);
await closeDlg(page);

({ page } = await open(`/project/${P.id}/tool/wall/`));
await page.waitForSelector('[data-wl-root][data-ready]');
const wallMenu = () => page.click('[data-io]');
const wallText = await guide('Стена', page, wallMenu, async () => { await wallMenu(); await page.click('.amenu__i:has-text("Вставить данные из чата с ИИ")'); }, { expectIn: /добавится/, expectPrompt: ['Блог, статьи', 'Длинный текст', 'vsite01'] });
check('образец «Стены» по текущим полям: 3 поля и 2 карточки', (wallText.match(/^## Поле:/gm) ?? []).length === 3 && (wallText.match(/^## Карточка:/gm) ?? []).length === 2 && wallText.includes('- Темы: А\\, Б, В'), wallText);
await shot(page, 'wall-light-1440');
await closeDlg(page);

({ page } = await open(`/project/${P.id}/`));
await guide('Задачи проекта', page, taskMenu(page), async () => { await taskMenu(page)(); await page.locator('.amenu:not([hidden]) .amenu__i', { hasText: 'Вставить данные из чата с ИИ' }).click(); }, { expectIn: /Будет создано/, expectPrompt: ['## Направление:', '[в работе]'] });
await shot(page, 'tasks-light-1440');
await closeDlg(page);

const T = (await s.api('/nodes', { method: 'POST', body: { parent_id: (await s.api(`/projects/${P.id}/tree`)).data.directions[0].id, title: `Задача шага ${uw}` } })).data;
({ page } = await open(`/task/${T.id}/`));
await page.waitForSelector('[data-notes-feed]');
const taskText = await guide('Задача', page, () => page.locator('[data-io="task"]').first().click(), async () => { await page.locator('[data-io="task"]').first().click(); await page.locator('.amenu:not([hidden]) .amenu__i', { hasText: 'Вставить данные из чата с ИИ' }).click(); }, { expectIn: /Будет создано/, expectPrompt: ['### Задача:', 'внутрь выбранной мной задачи'] });
check('образец задачи: подзадачи и пост созданы внутри этой задачи', /3 задачи/.test(await page.textContent(`${dlg} .import__summary`)) && /пост/.test(await page.textContent(`${dlg} .import__summary`)));
await closeDlg(page);

console.log('Темы и ширины');
for (const theme of ['light', 'dark', 'cold']) {
  for (const w of [1440, 1920, 390]) {
    ({ page } = await open(`/project/${P.id}/tool/goal-path/`, w, theme));
    await page.waitForSelector('[data-gp-root]');
    await page.click('[data-io]');
    const geo = await page.evaluate(() => {
      const m = document.querySelector('.amenu');
      const r = m.getBoundingClientRect();
      const it = m.querySelector('.amenu__i');
      return { inside: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, items: m.querySelectorAll('.amenu__i').length, h: Math.round(it.getBoundingClientRect().height), noScroll: document.documentElement.scrollWidth <= window.innerWidth };
    });
    check(`${theme} ${w}: меню целиком в окне, пять пунктов, без горизонтальной прокрутки`, geo.inside && geo.items === 5 && geo.noScroll, geo);
    await shot(page, `gp-${theme}-${w}`);
    const first = page.locator('.amenu__i').first();
    await page.waitForTimeout(600);
    const before = await first.boundingBox();
    await first.hover();
    const after = await first.boundingBox();
    check(`${theme} ${w}: при наведении пункт не двигается`, before.x === after.x && before.y === after.y && before.width === after.width);
    await page.keyboard.press('Escape');
    check(`${theme} ${w}: Esc закрывает меню, фокус на кнопке`, await page.locator('.amenu').isHidden() && await page.evaluate(() => document.activeElement?.hasAttribute('data-io')));
    await page.focus('[data-io]');
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowDown');
    check(`${theme} ${w}: меню открывается с клавиатуры, стрелки двигают фокус`, await page.evaluate(() => document.activeElement?.classList.contains('amenu__i')));
  }
}
check('ошибок в консоли нет', errors.length === 0, errors.slice(0, 3));
await browser.close();
summary();
