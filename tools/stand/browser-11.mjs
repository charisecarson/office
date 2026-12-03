// Сценарий в headless Chrome (шаг 11): переключатель числа колонок («3», «4», «5») и избранные карточки справочника.
// Запуск: node tools/stand/browser-11.mjs
import '../../tests/dom.mjs';
import { mkdirSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

const { chromium } = loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });

const s = await new Session().login();
const stamp = String(Date.now());
await s.api('/reference/sections', { method: 'PUT', body: { sections: [] } });
for (const old of (await s.api('/reference')).data.cards) await s.api(`/notes/${old.id}`, { method: 'DELETE' });
const mk = async (title, type, extra = {}) => (await s.api('/notes', { method: 'POST', body: { scope: 'reference', title, card_type: type, content_html: '<p>x</p>', content_md: 'x', ...extra } })).data;
const titles = ['Аа', 'Бб', 'Вв', 'Гг', 'Дд', 'Ее', 'Жж', 'Зз', 'Ии', 'Кк'];
const cards = [];
for (const [i, t] of titles.entries()) cards.push(await mk(t, i % 2 ? 'link' : 'data'));
const groups = (await s.api('/groups')).data;
const project = (await s.api('/projects', { method: 'POST', body: { title: `Ф ${stamp}`, group_id: groups[0].id } })).data;
for (const t of ['К1', 'К2', 'К3', 'К4', 'К5', 'К6']) await s.api('/notes', { method: 'POST', body: { scope: 'wall', node_id: project.id, title: t, card_type: 'data', content_html: '<p>x</p>', content_md: 'x' } });

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(BASE + '/wp-login.php');
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await Promise.all([page.waitForURL((u) => !u.pathname.includes('wp-login')), page.click('#wp-submit')]);
await page.waitForLoadState('networkidle');

const cols = () => page.evaluate(() => {
  const g = document.querySelector('[data-wall-grid]');
  const w = [...g.children].filter((c) => !c.hidden && c.offsetParent);
  return new Set(w.map((c) => Math.round(c.getBoundingClientRect().left))).size;
});
const fits = (n) => page.evaluate((k) => Math.min(k, Math.max(1, Math.floor((document.querySelector('[data-wall-grid]').clientWidth + 16) / 336))), n);
const minWidth = () => page.evaluate(() => Math.min(...[...document.querySelectorAll('.wc')].filter((c) => c.offsetParent).map((c) => c.getBoundingClientRect().width)));
const card = (t) => page.locator(`.wc:has([data-card-title]:text-is("${t}"))`);
const menuAct = async (c, name) => {
  await c.hover();
  await c.locator('[data-card-menu]').click();
  await page.locator('.amenu:not([hidden]) .amenu__i', { hasText: name }).click();
};
const menuItems = async (c) => {
  await c.hover();
  await c.locator('[data-card-menu]').click();
  const items = await page.locator('.amenu:not([hidden]) .amenu__i').allInnerTexts();
  await page.keyboard.press('Escape');
  return items.map((x) => x.trim());
};
const pickSection = async (value) => {
  if (await page.locator('[data-section-list]').isHidden()) await page.click('[data-section-btn]');
  await page.locator(`[data-section-filter][value="${value}"]`).locator('xpath=..').click();
};
const chosenCols = () => page.evaluate(() => document.querySelector('[data-wall-grid]').style.getPropertyValue('--wall-cols'));
const visible = async () => (await page.locator('.wc:visible [data-card-title]').allInnerTexts()).sort().join(',');
const open = async (path, width = 1440, theme = 'light') => {
  await page.setViewportSize({ width, height: 900 });
  await context.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  await page.goto(BASE + path);
  await page.waitForSelector('[data-wall-grid]', { state: 'attached' });
  await page.waitForLoadState('networkidle');
};

console.log('Колонки: справочник');
await open('/reference/');
check('переключатель «5 / 4 / 3 / 2» есть, по умолчанию выбрано 5', (await page.locator('[data-wall-cols]').count()) === 4 && (await chosenCols()) === '5');
check('1440: «5» недоступна с подсказкой, отмечена «4»', (await page.locator('[data-wall-cols][value="5"]').isDisabled()) && (await page.locator('[data-wall-cols][value="5"]').locator('xpath=..').getAttribute('title')) !== null && (await page.locator('[data-wall-cols]:checked').getAttribute('value')) === '4');
check('1440: колонок не больше 5', (await cols()) <= 5 && (await cols()) >= 3, await cols());
for (const n of [2, 3, 4]) {
  await page.locator(`[data-wall-cols][value="${n}"]`).locator('xpath=..').click();
  check(`выбрано ${n}: колонок min(${n}, сколько влезает по 320 px), карточка не уже 320`, (await cols()) === (await fits(n)) && (await minWidth()) >= 319.5, [await cols(), await minWidth()]);
}
await page.locator('[data-wall-cols][value="3"]').locator('xpath=..').click();
await page.reload();
await page.waitForSelector('[data-wall-grid]', { state: 'attached' });
check('после обновления страницы выбор «3» помнится', (await page.locator('[data-wall-cols]:checked').getAttribute('value')) === '3' && (await cols()) === 3);
await page.setViewportSize({ width: 1920, height: 900 });
check('1920 при «3»: три колонки', (await cols()) === 3, await cols());
await page.locator('[data-wall-cols][value="5"]').locator('xpath=..').click();
check('1920 при «5»: пять колонок', (await cols()) === 5, await cols());
await page.locator('[data-wall-cols][value="4"]').locator('xpath=..').click();
await page.setViewportSize({ width: 900, height: 900 });
await page.waitForTimeout(400);
check('900 при «4»: колонок меньше четырёх, карточка не уже 320', (await cols()) < 4 && (await minWidth()) >= 319.5, [await cols(), await minWidth()]);
await page.evaluate(() => localStorage.setItem('office-wall-cols-reference', 'мусор'));
await open('/reference/');
check('мусор в памяти браузера: остаётся 5', (await chosenCols()) === '5');
await page.locator('[data-wall-cols][value="3"]').locator('xpath=..').click();

console.log('\nКолонки: информация проекта, своя память');
await open(`/project/${project.id}/wall/`);
check('на информации проекта переключатель есть, по умолчанию 5 (память справочника не влияет)', (await page.locator('[data-wall-cols]').count()) === 3 && (await page.locator('[data-wall-cols]:checked').getAttribute('value')) === '5');
await page.locator('[data-wall-cols][value="4"]').locator('xpath=..').click();
check('«4» на информации: min(4, сколько влезает)', (await cols()) === (await fits(4)), [await cols(), await fits(4)]);
await open('/reference/');
check('справочник остался на «3»', (await page.locator('[data-wall-cols]:checked').getAttribute('value')) === '3');
check('на информации проекта нет фильтра «Только избранные» и пункта «В избранное»', await (async () => {
  await open(`/project/${project.id}/wall/`);
  return (await page.locator('[data-fav-filter]').count()) === 0 && !(await menuItems(card('К1'))).some((x) => /избранн/i.test(x)) && (await page.locator('[data-card-fav]:visible').count()) === 0;
})());

console.log('\nИзбранное');
await open('/reference/');
check('в меню карточки есть «В избранное»', (await menuItems(card('Аа'))).includes('В избранное'));
await menuAct(card('Аа'), 'В избранное');
await page.waitForSelector('.wc[data-fav]');
await menuAct(card('Вв'), 'В избранное');
await menuAct(card('Ии'), 'В избранное');
await page.waitForFunction(() => document.querySelectorAll('.wc[data-fav]').length === 3);
check('отмеченные карточки показывают значок, прочие нет', (await page.locator('.wc[data-fav] [data-card-fav]:visible').count()) === 3 && (await page.locator('.wc:not([data-fav]) [data-card-fav]:visible').count()) === 0);
check('в меню отмеченной карточки «Убрать из избранного»', (await menuItems(card('Аа'))).includes('Убрать из избранного'));
check('счётчик фильтра = 3', (await page.locator('[data-fav-count]').innerText()).trim() === '3');
check('сервер хранит отметки', (await s.api('/reference')).data.cards.filter((c) => c.favorite).map((c) => c.title).sort().join() === 'Аа,Вв,Ии');
await page.locator('[data-fav-filter]').locator('xpath=..').click();
check('фильтр: только три избранные', (await visible()) === 'Аа,Вв,Ии', await visible());
await page.locator('[data-type-filter][value="link"]').locator('xpath=..').click().catch(() => {});
await page.locator('[data-type-filter][value="all"]').locator('xpath=..').click();
await page.reload();
await page.waitForSelector('[data-wall-grid]', { state: 'attached' });
check('после обновления отметки на месте (с сервера)', (await page.locator('.wc[data-fav]').count()) === 3 && (await page.locator('[data-fav-filter]').isChecked()) === false);
await page.locator('[data-fav-filter]').locator('xpath=..').click();
await menuAct(card('Вв'), 'Убрать из избранного');
await page.waitForFunction(() => document.querySelectorAll('.wc[data-fav]').length === 2);
check('снял отметку при включённом фильтре: карточка ушла из показа, счётчик 2', (await visible()) === 'Аа,Ии' && (await page.locator('[data-fav-count]').innerText()).trim() === '2');

console.log('\nИзбранное и разделы / правка');
await s.api('/reference/sections', { method: 'PUT', body: { sections: [{ name: 'Первый' }, { name: 'Второй' }] } });
const secs = (await s.api('/reference')).data.sections;
await open('/reference/');
await card('Аа').scrollIntoViewIfNeeded();
await menuAct(card('Аа'), 'Переместить в раздел');
await page.locator('dialog[open] select').selectOption(String(secs[0].id));
await page.locator('dialog[open] button[type="submit"]').click();
await page.waitForFunction((t) => !document.querySelector('dialog[open]'), 0);
check('после переноса в раздел отметка осталась (значок, меню, сервер)', (await card('Аа').getAttribute('data-fav')) !== null && (await menuItems(card('Аа'))).includes('Убрать из избранного') && (await s.api('/reference')).data.cards.find((c) => c.title === 'Аа').favorite === true);
await pickSection('all');
check('в разделе «Все» счётчик «избранные» = 2', (await page.locator('[data-fav-count]').innerText()).trim() === '2');
await pickSection(secs[0].id);
check('в разделе «Первый» счётчик «избранные» = 1', (await page.locator('[data-fav-count]').innerText()).trim() === '1');
await pickSection(secs[1].id);
check('в пустом по избранному разделе фильтр сбрасывается сам и не прячет всё', (await page.locator('[data-fav-filter]').isChecked()) === false);
await pickSection('all');
await menuAct(card('Ии'), 'Править');
const dlg = page.locator('dialog[open]');
await dlg.waitFor();
await dlg.locator('input[type="text"], input:not([type])').first().fill('Ии правка');
await dlg.locator('button', { hasText: /Сохранить/ }).first().click();
await page.waitForFunction(() => !document.querySelector('dialog[open]'));
check('после правки карточки отметка осталась', (await card('Ии правка').getAttribute('data-fav')) !== null && (await page.locator('.wc[data-fav]').count()) === 2);

console.log('\nШаг 39: плашка, высота, «Свернуть»');
const longCard = (await s.api('/notes', { method: 'POST', body: { scope: 'reference', title: 'Длинная', card_type: 'data', content_html: '<p>Строка</p>'.repeat(60) } })).data;
const longCard2 = (await s.api('/notes', { method: 'POST', body: { scope: 'reference', title: 'Длинная два', card_type: 'link', content_html: '<p>Строка</p>'.repeat(60) } })).data;
await open('/reference/');
const bodyH = () => card('Длинная').locator('[data-card-body]').evaluate((e) => Math.round(e.getBoundingClientRect().height));
const colsPick = (n) => page.locator(`[data-wall-cols][value="${n}"]`).locator('xpath=..').click();
await colsPick(4);
check('плашка в одну строку: высота не больше 60 px', (await page.locator('.navg').evaluate((e) => e.getBoundingClientRect().height)) <= 60);
check('«Разделы» и «Новая карточка» в строке заголовка', (await page.locator('.ttl [data-sections-manage]').count()) === 1 && (await page.locator('.ttl [data-card-new]').count()) === 1 && (await page.locator('.navg [data-card-new]').count()) === 0);
check('4 колонки: потолок текста 200 px', (await bodyH()) === 200, await bodyH());
await colsPick(3);
check('3 колонки: потолок текста 366 px', (await bodyH()) === 366, await bodyH());
const h3 = await card('Длинная').evaluate((e) => Math.round(e.getBoundingClientRect().height));
check('3 колонки: карточка около 494 px', Math.abs(h3 - 494) <= 6, h3);
await colsPick(2);
check('2 колонки: две колонки и потолок 366 px', (await cols()) === 2 && (await bodyH()) === 366, [await cols(), await bodyH()]);
check('2 колонки: выбор помнится', await page.evaluate(() => localStorage.getItem('office-wall-cols-reference')) === '2');
await colsPick(3);
const short = card('Бб');
check('короткая карточка не растягивается выше длинной в другом ряду', (await short.evaluate((e) => e.getBoundingClientRect().height)) <= h3);
await card('Длинная').locator('[data-card-more]').click();
check('развёрнутая: в шапке есть «Свернуть», внизу «Свернуть» тоже', (await card('Длинная').locator('[data-card-fold]').isVisible()) && (await card('Длинная').locator('[data-card-more]').innerText()).trim() === 'Свернуть');
await card('Длинная').scrollIntoViewIfNeeded();
await page.evaluate(() => { const c = document.querySelector('.wc[data-expanded]'); window.scrollTo(0, c.getBoundingClientRect().top + scrollY + 400); });
await page.waitForTimeout(300);
const stuck = await card('Длинная').locator('.wc__h').evaluate((e) => Math.round(e.getBoundingClientRect().top));
check('шапка развёрнутой карточки прилипает к верху окна', stuck === 0, stuck);
await card('Длинная').locator('[data-card-fold]').focus();
check('кнопка «Свернуть» берёт фокус', await page.evaluate(() => document.activeElement?.matches('[data-card-fold]')));
await page.keyboard.press('Enter');
check('«Свернуть» с клавиатуры: карточка свёрнута, кнопка скрыта', (await card('Длинная').getAttribute('data-expanded')) === null && !(await card('Длинная').locator('[data-card-fold]').isVisible()));
await card('Длинная').locator('[data-card-more]').click();
await card('Длинная два').locator('[data-card-more]').click();
check('развёрнуты две карточки', (await page.locator('.wc[data-expanded]').count()) === 2);
await page.locator('[data-fold-all]').click();
check('«Свернуть все» сворачивает все', (await page.locator('.wc[data-expanded]').count()) === 0);

console.log('\nШаг 39: раздел списком, пустой результат');
await open('/reference/');
await page.click('[data-section-btn]');
check('список разделов открылся: все разделы с числами и «Управлять разделами»', (await page.locator('[data-section-list] [data-section-count]').count()) >= 3 && (await page.locator('[data-sections-menu]').isVisible()));
await page.keyboard.press('Escape');
check('Escape закрывает список и возвращает фокус на кнопку', (await page.locator('[data-section-list]').isHidden()) && (await page.evaluate(() => document.activeElement?.matches('[data-section-btn]'))));
await pickSection(secs[1].id);
check('подпись кнопки — выбранный раздел', (await page.locator('[data-section-cur]').innerText()).trim() === 'Второй');
await page.locator('[data-type-filter][value="link"]').locator('xpath=..').click().catch(() => {});
if (await page.locator('[data-wall-nomatch]').isHidden()) await page.locator('[data-fav-filter]').locator('xpath=..').click().catch(() => {});
check('пустой результат: сообщение и «Сбросить фильтры»', (await page.locator('[data-wall-nomatch]').isVisible()) && (await page.locator('[data-wall-reset]').isVisible()));
await page.locator('[data-wall-reset]').click();
check('«Сбросить фильтры»: всё показано, сообщения нет, раздел «Все»', (await page.locator('[data-wall-nomatch]').isHidden()) && (await page.locator('[data-section-cur]').innerText()).trim() === 'Все' && (await page.locator('.wc:visible').count()) === (await page.locator('.wc').count()));
await page.click('[data-section-btn]');
await page.click('[data-sections-menu]');
check('«Управлять разделами» открывает окно разделов', await page.locator('dialog[open]').isVisible());
await page.keyboard.press('Escape');
await s.api(`/notes/${longCard.id}`, { method: 'DELETE' });
await s.api(`/notes/${longCard2.id}`, { method: 'DELETE' });

console.log('\nТемы и ширины');
for (const width of [1440, 1920, 390]) {
  for (const theme of ['light', 'dark', 'cold']) {
    await open('/reference/', width, theme);
    const star = page.locator('.wc[data-fav] [data-card-fav]:visible').first();
    const info = await star.evaluate((e) => {
      const svg = e.querySelector('svg');
      const cs = getComputedStyle(svg);
      const bg = getComputedStyle(e.closest('.wc')).backgroundColor;
      return { fill: cs.fill, stroke: cs.stroke, bg, w: svg.getBoundingClientRect().width };
    });
    check(`${width}, ${theme}: значок виден, цвет заметно отличается от фона карточки`, info.w > 10 && info.fill !== info.bg && info.fill !== 'none', info);
    const sw = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    check(`${width}, ${theme}: нет горизонтальной прокрутки`, sw);
    const sw2 = await page.locator('.picks.wall-cols').isVisible();
    check(`${width}, ${theme}: переключатель ${width === 390 ? 'скрыт на телефоне' : 'виден'}`, width === 390 ? !sw2 : sw2);
    if (width === 390) check('390: одна колонка', (await cols()) === 1, await cols());
    await page.screenshot({ path: `${SHOTS}/fav-${width}-${theme}.png` });
    await page.locator('[data-fav-filter]').locator('xpath=..').click();
    await page.screenshot({ path: `${SHOTS}/fav-filter-${width}-${theme}.png` });
  }
}

console.log('\nДвижения при наведении нет');
await open('/reference/');
const b0 = await card('Аа').boundingBox();
await card('Аа').hover();
await card('Аа').locator('.wc__fav').hover();
await page.locator('[data-fav-filter]').locator('xpath=..').hover();
const b1 = await card('Аа').boundingBox();
check('карточка при наведении не сдвигается', b0.x === b1.x && b0.y === b1.y && b0.width === b1.width);

check('ошибок в консоли нет', errors.length === 0, errors);
await browser.close();
for (const c of await (await s.api('/reference')).data.cards) await s.api(`/notes/${c.id}`, { method: 'DELETE' });
await s.api('/reference/sections', { method: 'PUT', body: { sections: [] } });
summary();
