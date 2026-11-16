// Сценарий в headless Chrome: правки дизайна. Вкладки, карточка направления, часы, меню «Новая задача», счётчик постов,
// посты (автор, обрезка длинного, «Новый пост»), правая колонка, меню проектов, теги в настройках, спойлер и таблица,
// канбан и «Информация» с открытой колонкой, клиентские экраны. Запуск: node tools/stand/browser-fixes.mjs
import '../../tests/dom.mjs';
import { mkdirSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';
import { noteFromMarkdown } from '../../src/js/editor/convert.js';

const { chromium } = loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const groups = (await s.api('/groups')).data;
const mk = async (parent_id, title, extra) => {
  const node = (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
  if (extra) await s.api(`/nodes/${node.id}`, { method: 'PATCH', body: extra });
  return node;
};
const note = async (node_id, title, md, visible) => {
  const c = noteFromMarkdown(md);
  const n = (await s.api('/notes', { method: 'POST', body: { node_id, title, content_html: c.html, content_md: c.md } })).data;
  if (visible !== undefined) await s.api(`/notes/${n.id}`, { method: 'PATCH', body: { client_visible: visible } });
  return n;
};

const P = (await s.api('/projects', { method: 'POST', body: { title: `Правки ${uw}`, group_id: groups[0].id } })).data;
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const t1 = await mk(dir.id, `Главная ${uw}`, { status: 'in_progress', flag: 'important' });
await mk(t1.id, `Подзадача ${uw}`, { status: 'paused' });
const t2 = await mk(dir.id, `Контакты ${uw}`);
await note(t1.id, `Короткий ${uw}`, 'Один абзац.\n\nВторой абзац.', true);
await note(t1.id, `Длинный ${uw}`, Array.from({ length: 40 }, (_, i) => `Абзац ${i + 1}, достаточно слов, чтобы пост получился высоким и обрезался.`).join('\n\n'), true);
const hidden = await note(t1.id, `Скрытый ${uw}`, 'Не для клиента.', false);
const pin = await note(t1.id, `Закреп ${uw}`, `https://example.com/${'очень-длинный-путь/'.repeat(12)}конец`, true);
await s.api(`/notes/${pin.id}`, { method: 'PATCH', body: { is_pinned: true } });
const cl = (await s.api('/checklists', { method: 'POST', body: { node_id: t1.id, title: 'Чек-лист' } })).data;
await s.api('/checklist-items', { method: 'POST', body: { checklist_id: cl.id, text: 'Пункт один' } });
void hidden;

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const login = async (pg, user, pass) => {
  await pg.goto(BASE + '/wp-login.php');
  await pg.fill('#user_login', user);
  await pg.fill('#user_pass', pass);
  await Promise.all([pg.waitForURL((u) => !u.pathname.includes('wp-login')), pg.click('#wp-submit')]);
  await pg.waitForLoadState('networkidle');
};
await login(page, 'admin', 'admin-pass-1');
const css = (sel, prop) => page.locator(sel).first().evaluate((el, p) => getComputedStyle(el)[p], prop);

console.log('Проект: задачи');
await page.goto(`${BASE}/project/${P.id}/`);
await page.waitForLoadState('networkidle');
check('значок во вкладке: SVG из темы', (await page.locator('link[rel="icon"]').getAttribute('href')).endsWith('/assets/favicon.svg'));
check('вкладки на чёрном фоне', (await css('.tabs', 'backgroundColor')) === 'rgb(30, 27, 22)');
check('вкладка «Информация» вместо «Сводная»', (await page.locator('.tabs__item').allInnerTexts()).join('|') === 'Задачи|Канбан|Информация');
check('строки «N задач в N направлениях» нет', (await page.locator('.page-head__meta').count()) === 0);
await page.click('.page-head .when summary');
check('часы: подсказка с датами создания и изменения', /Создан[\s\S]*Изменён/.test(await page.locator('.page-head .when__pop').innerText()));
await page.keyboard.press('Escape');
await page.mouse.click(1200, 900);
check('у заголовка направления нет счётчика', (await page.locator('[data-dir] .dcard__head .count').count()) === 0);
check('направление — карточка на светлой подложке с чертой под шапкой', (await css('.dcard', 'backgroundColor')) === 'rgb(253, 251, 247)' && (await css('.dcard__head', 'borderBottomWidth')) === '1px');
check('строка «Новая задача» спрятана, пока не нужна', await page.locator('[data-dir] form[data-add]').first().isHidden());
await page.click('[data-dir] .dcard__head summary');
check('«Новая задача» первая в меню направления', (await page.locator('[data-dir] .dcard__head .menu__item').first().innerText()).trim() === 'Новая задача');
await page.click('[data-task-new]');
check('по клику строка ввода показана и в фокусе', await page.evaluate(() => document.activeElement?.closest('form[data-add]') !== null));
await page.keyboard.type(`Добавленная ${uw}`);
await page.keyboard.press('Enter');
await page.waitForTimeout(500);
check('задача добавлена, строка ввода осталась для следующей', (await page.locator('.tree > li', { hasText: `Добавленная ${uw}` }).count()) === 1 && (await page.locator('[data-dir] form[data-add]').first().isVisible()));
const row = page.locator('.tree > li', { hasText: `Главная ${uw}` }).first().locator('.row').first();
check('название задачи: вес 500', (await row.locator('.row__text').evaluate((el) => getComputedStyle(el).fontWeight)) === '500');
check('сортировка видна без наведения', Number(await row.locator('.grip').evaluate((el) => getComputedStyle(el).opacity)) === 1);
await row.hover();
check('при наведении фон строки не меняется', (await row.evaluate((el) => getComputedStyle(el).backgroundColor)) === 'rgba(0, 0, 0, 0)');
await row.locator('.row__text').hover();
check('и название не подчёркивается', (await row.locator('.row__text').evaluate((el) => getComputedStyle(el).textDecorationLine)) === 'none');
check('значок раскрытия подзадач стоит правее названия', await row.evaluate((el) => el.querySelector('.twist').getBoundingClientRect().left > el.querySelector('.row__text').getBoundingClientRect().left));
check('счётчика подзадач в строке нет, счётчик постов есть', (await row.locator('.row__sub--tree').count()) === 0 && (await row.locator('.row__sub--notes').innerText()).trim() === '4');
check('у вложенной задачи нет левого отступа списка', (await css('.tnode > ul', 'marginLeft')) === '0px');
await page.screenshot({ path: `${SHOTS}/fixes-project.png` });

const dirTitle = page.locator(`[data-dir="${dir.id}"] [data-dir-title]`);
await page.locator(`[data-dir="${dir.id}"] summary[title="Действия с группой"]`).click();
await page.locator(`[data-dir="${dir.id}"] [data-dir-rename]`).click();
check('«Переименовать» открывает название группы для правки', (await dirTitle.getAttribute('contenteditable')) !== null && await dirTitle.evaluate((el) => document.activeElement === el));
await page.keyboard.type(`Вёрстка ${uw}`);
await Promise.all([page.waitForResponse((r) => r.url().includes(`/nodes/${dir.id}`) && r.request().method() === 'PATCH'), page.keyboard.press('Enter')]);
check('группа переименована на экране и на сервере', (await dirTitle.textContent()) === `Вёрстка ${uw}` && (await s.api(`/projects/${P.id}/tree`)).data.directions[0].title === `Вёрстка ${uw}`);
await s.api(`/nodes/${dir.id}`, { method: 'PATCH', body: { title: dir.title } });

console.log('\nПравая колонка проекта');
check('заголовки «Чек-лист проекта», «Заметки» и «Чек-листы» без счётчиков', (await page.locator('.side .section-title').allInnerTexts()).map((t) => t.trim()).join('|') === 'Чек-лист проекта|Заметки|Чек-листы');
const sx = await page.evaluate(() => {
  const left = (sel) => Math.round(document.querySelector(sel).getBoundingClientRect().left);
  return [left('#pn-title'), left('.side [data-column-checklists] .st-dot')];
});
check('заголовок и строка чек-листа на одной вертикали (±1 px)', Math.max(...sx) - Math.min(...sx) <= 1, sx);
const summaryRow = page.locator('.side [data-column-checklists] summary').first();
await summaryRow.hover();
check('в чек-листах задач фон при наведении не меняется', (await summaryRow.evaluate((el) => getComputedStyle(el).backgroundColor)) === 'rgba(0, 0, 0, 0)');
await summaryRow.click();
await page.reload();
await page.waitForLoadState('networkidle');
check('раскрытый чек-лист запомнился после перезагрузки', await page.locator('.side [data-column-checklists] details').first().evaluate((d) => d.open));
await page.locator('.side [data-column-checklists] summary').first().click();
await page.reload();
await page.waitForLoadState('networkidle');
check('свёрнутый тоже', !(await page.locator('.side [data-column-checklists] details').first().evaluate((d) => d.open)));

console.log('\nМеню проектов');
await page.click('.rail__item--projects');
const g = page.locator('.nav-panel [data-nav-group]').first();
check('категории с кнопкой-заголовком, раскрыты', (await g.locator('[data-nav-group-toggle]').getAttribute('aria-expanded')) === 'true' && (await g.locator('.nav-link').first().isVisible()));
await g.locator('[data-nav-group-toggle]').click();
check('категория сворачивается', !(await g.locator('.nav-link').first().isVisible()) && (await g.locator('[data-nav-group-toggle]').getAttribute('aria-expanded')) === 'false');
await page.goto(`${BASE}/settings/`);
await page.click('.rail__item--projects');
check('состояние запомнилось на другой странице', !(await page.locator('.nav-panel [data-nav-group]').first().locator('.nav-link').first().isVisible()));
await page.locator('.nav-panel [data-nav-group-toggle]').first().click();

console.log('\nЗадача: посты');
await page.goto(`${BASE}/task/${t1.id}/`);
await page.waitForLoadState('networkidle');
await page.waitForTimeout(400);
check('в заголовке ленты «Посты» без счётчика', (await page.locator('#feed-title').innerText()).trim() === 'Посты');
// С шага 8.7 пилюли и часы стоят отдельной строкой под заголовком (№ 407).
check('строки «Создана/изменена» нет, часы в ряду пилюль', (await page.locator('.page-head__meta').count()) === 0 && (await page.locator('.page-head__pills .when').count()) === 1);
check('в строке поста слева автор', (await page.locator('.note__bar .note__author').first().innerText()).trim() === 'admin');
check('автор в строке действий выше заголовка и текста', await page.locator('article.note').first().evaluate((a) => a.querySelector('.note__author').getBoundingClientRect().bottom <= a.querySelector('.note__title').getBoundingClientRect().top + 1));
check('у листа поста нет тени', (await css('.note__sheet', 'boxShadow')) === 'none');
check('закреп: длинная ссылка не выходит за плашку', await page.evaluate(() => { const pin = document.querySelector('.pin'); pin.open = true; const body = pin.querySelector('.pin__body'); return body.scrollWidth <= body.clientWidth + 1; }));
check('иконка закрепа повёрнута на 45°', (await page.locator('.pin-mark').first().evaluate((el) => getComputedStyle(el).transform)) !== 'none');
const long = page.locator('article.note', { hasText: `Длинный ${uw}` });
check('длинный пост обрезан до 600 px, есть «Показать полностью»', (await long.locator('.note__body').evaluate((el) => el.getBoundingClientRect().height)) <= 601 && (await long.locator('[data-note-more]').isVisible()));
await long.locator('[data-note-more]').click();
check('по клику показан целиком, кнопка «Свернуть»', (await long.locator('.note__body').evaluate((el) => el.getBoundingClientRect().height)) > 700 && (await long.locator('[data-note-more]').innerText()) === 'Свернуть');
check('у короткого поста кнопки нет', await page.locator('article.note', { hasText: `Короткий ${uw}` }).locator('[data-note-more]').isHidden());
await page.screenshot({ path: `${SHOTS}/fixes-task.png` });
await page.click('[data-note-new-top]');
await page.waitForSelector('.editor');
await page.waitForTimeout(500);
const ed = await page.evaluate(() => { const r = document.querySelector('.editor').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: innerHeight, active: document.activeElement?.className ?? '' }; });
check('«Новый пост» сверху открыл редактор внизу ленты', ed.top < ed.h && ed.bottom > 0, ed);
check('курсор в редакторе нового поста', await page.evaluate(() => document.activeElement?.closest('.editor') !== null), ed);

console.log('\nРедактор: спойлер и таблица');
await page.click('[data-tool="details"]');
await page.keyboard.type('Заголовок спойлера');
await page.keyboard.press('Enter');
await page.keyboard.type('Скрытый текст');
check('в редакторе виден и заголовок, и текст под спойлером', (await page.locator('.editor__body [data-type="details"] summary').isVisible()) && (await page.locator('.editor__body [data-type="detailsContent"]').isVisible()));
check('шапка спойлера не меньше 44 px', (await page.locator('.editor__body [data-type="details"] summary').evaluate((el) => el.getBoundingClientRect().height)) >= 44);
await page.click('[data-tool="table"]');
// Ширина меняется, только если редактор успел заметить мышь у границы ячейки: при неудаче перетаскивание повторяется.
for (let attempt = 0; attempt < 5 && (await page.locator('.editor__body th[colwidth]').count()) === 0; attempt += 1) {
  const box = await page.locator('.editor__body table th').first().boundingBox();
  await page.mouse.move(box.x + box.width - 14, box.y + 8);
  await page.mouse.move(box.x + box.width - 2, box.y + 8, { steps: 4 });
  await page.waitForTimeout(150);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 90, box.y + 8, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(150);
}
await page.fill('.editor__title', `Таблица ${uw}`);
await page.click('.editor__foot .btn--primary');
await page.waitForTimeout(800);
const saved = page.locator('article.note', { hasText: `Таблица ${uw}` });
check('сохранённый пост: спойлер свёрнут, строка не уже 44 px', (await saved.locator('details > summary').evaluate((el) => el.getBoundingClientRect().height)) >= 44);
const tinfo = await saved.evaluate((a) => ({ n: a.querySelectorAll('table').length, border: getComputedStyle(a.querySelector('.table-wrap')).borderTopWidth, cw: a.querySelectorAll('th[colwidth]').length, html: a.querySelector('[data-note-body]').innerHTML.slice(0, 300) }));
check('таблица с тонкой рамкой и сохранённой шириной колонки', tinfo.border === '1px' && tinfo.cw > 0, tinfo);
await page.reload();
await page.waitForLoadState('networkidle');
await page.locator('article.note', { hasText: `Таблица ${uw}` }).locator('details > summary').click();
check('после перезагрузки ширина колонки сохранилась', (await page.locator('article.note', { hasText: `Таблица ${uw}` }).locator('th').first().evaluate((el) => el.getBoundingClientRect().width)) > 150);

console.log('\nКанбан и «Информация»');
for (const [path, name] of [[`/project/${P.id}/board/`, 'канбан'], [`/project/${P.id}/wall/`, '«Информация»']]) {
  await page.goto(BASE + path);
  await page.waitForLoadState('networkidle');
  check(`${name}: правая колонка видна по умолчанию`, await page.locator('.side').isVisible());
  const bg = await css('[data-side-toggle]', 'backgroundColor');
  check(`${name}: кнопка «Посты и чек-листы» не меняет фон`, (await css('[data-side-toggle]', 'backgroundColor')) !== 'rgb(30, 27, 22)');
  await page.click('[data-side-toggle]');
  await page.waitForTimeout(450);
  check(`${name}: по клику колонка закрылась, фон кнопки тот же`, !(await page.locator('.side').isVisible()) && (await css('[data-side-toggle]', 'backgroundColor')) === bg);
}

console.log('\nНастройки: теги');
await page.goto(`${BASE}/settings/`);
await page.waitForLoadState('networkidle');
check('в списке четыре встроенных тега', (await page.locator('[data-tags] .tagrow').count()) === 4);
await page.fill('.tagadd input', `Ключи ${uw}`);
await page.click('.tagadd button[type="submit"]');
await page.waitForTimeout(600);
check('свой тег добавлен и виден в списке', (await page.locator('[data-tags] .tagrow').count()) === 5);
const mine = page.locator('[data-tags] .tagrow').last();
await mine.locator('input').fill(`Секреты ${uw}`);
await mine.locator('input').press('Enter');
await page.waitForTimeout(600);
check('тег переименован', ((await s.api('/card-tags')).data.at(-1).label) === `Секреты ${uw}`);
const first = page.locator('[data-tags] .tagrow').first();
await first.locator('input').fill(`Сведения ${uw}`);
await first.locator('input').press('Enter');
await page.waitForTimeout(600);
check('встроенный тег тоже переименовывается, код сохранён', ((await s.api('/card-tags')).data[0].slug) === 'data' && ((await s.api('/card-tags')).data[0].label) === `Сведения ${uw}`);
check('у встроенного нет кнопки удаления, у своего есть', (await page.locator('[data-tags] .tagrow').first().locator('[aria-label^="Удалить"]').count()) === 0 && (await page.locator('[data-tags] .tagrow').last().locator('[aria-label^="Удалить"]').count()) === 1);
await page.goto(`${BASE}/project/${P.id}/wall/`);
await page.click('[data-card-new]');
await page.waitForSelector('dialog[open]');
check('в окне карточки есть новые теги', (await page.locator('dialog[open]').innerText()).includes(`Секреты ${uw}`));
await page.screenshot({ path: `${SHOTS}/fixes-card-dialog.png` });
const dlg = await page.locator('dialog[open]').evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth, width: el.getBoundingClientRect().width }));
check('окно карточки без горизонтальной прокрутки', dlg.scroll <= dlg.client, dlg);
await page.keyboard.press('Escape');
await page.goto(`${BASE}/settings/`);
await page.locator('[data-tags] .tagrow').last().locator('[aria-label^="Удалить"]').click();
await page.waitForSelector('dialog[open]');
await page.locator('dialog[open] .btn--danger, dialog[open] button:has-text("Удалить")').last().click();
await page.waitForTimeout(600);
const tagsNow = (await s.api('/card-tags')).data;
check('своего тега больше нет', tagsNow.length === 4);
await s.api('/card-tags', { method: 'PUT', body: { tags: tagsNow.map((t) => (t.slug === 'data' ? { slug: 'data', label: 'Данные', icon: 'database' } : { slug: t.slug, label: t.label, icon: t.icon })) } });

console.log('\nКлиентские экраны (screen-client-*)');
const login2 = `fx${stamp.slice(-8)}`;
const pass2 = `Pw-${stamp}-fx`;
const created = await s.api('/clients', { method: 'POST', body: { login: login2, email: `${login2}@example.com`, name: 'Клиент', password: pass2, projects: [P.id] } });
const cctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const cp = await cctx.newPage();
cp.on('pageerror', (e) => errors.push('client: ' + String(e)));
await login(cp, login2, pass2);
await cp.goto(`${BASE}/project/${P.id}/`);
await cp.waitForLoadState('networkidle');
const ctext = await cp.locator('body').innerText();
check('клиент: карточка направления, без счётчика и без строки про изменение', (await cp.locator('.dcard .dcard__head').count()) === 1 && (await cp.locator('.dcard__head .count').count()) === 0 && (await cp.locator('.page-head__meta').count()) === 0);
check('клиент: часы с датами', (await cp.locator('.page-head .when').count()) === 1);
check('клиент: счётчик постов считает только открытые (4, а не 5)', (await cp.locator('.tree > li', { hasText: `Главная ${uw}` }).locator('.row__sub--notes').first().innerText()).trim() === '4');
check('клиент: слова «заметка» нет нигде', !/заметк/i.test(ctext), ctext.match(/.{0,20}заметк.{0,20}/i)?.[0]);
check('клиент: без элементов правки', (await cp.locator('[data-note-edit], [data-add], .grip, [data-status-btn]').count()) === 0);
await cp.screenshot({ path: `${SHOTS}/fixes-client-project.png` });
await cp.goto(`${BASE}/task/${t1.id}/`);
await cp.waitForLoadState('networkidle');
check('клиент, задача: «Посты» без счётчика, часы вместо строки, скрытого поста нет', (await cp.locator('#feed-title').innerText()).trim() === 'Посты' && (await cp.locator('.page-head .when').count()) === 1 && (await cp.locator('.page-head__meta').count()) === 0 && !(await cp.locator('body').innerText()).includes(`Скрытый ${uw}`));
check('клиент, задача: нет горизонтальной прокрутки', await cp.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
await cp.screenshot({ path: `${SHOTS}/fixes-client-task.png` });
await s.api(`/clients/${created.data.id}`, { method: 'DELETE' });

console.log('\nТелефон');
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const pp = await phone.newPage();
await login(pp, 'admin', 'admin-pass-1');
for (const path of [`/project/${P.id}/`, `/task/${t1.id}/`, `/project/${P.id}/board/`]) {
  await pp.goto(BASE + path);
  await pp.waitForLoadState('networkidle');
  check(`телефон ${path}: без горизонтальной прокрутки`, await pp.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}
check('телефон, канбан: колонка по умолчанию свёрнута', !(await pp.locator('.side').isVisible()));
await pp.goto(`${BASE}/project/${P.id}/`);
await pp.screenshot({ path: `${SHOTS}/fixes-project-390.png` });

check('ошибок в консоли и в скриптах нет', errors.length === 0, errors.slice(0, 3));
await browser.close();
summary();
