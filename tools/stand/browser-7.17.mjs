// Сценарий в headless Chrome (шаг 7.17): разделы справочника — окно «Разделы», вкладки-фильтры, счётчики, тип внутри раздела,
// новая карточка в открытом разделе, перенос карточки, удаление раздела, телефон. Запуск: node tools/stand/browser-7.17.mjs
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
for (const old of (await s.api('/reference')).data.cards.filter((x) => /^(Аа|Бб|Вв|Аа2|Новая в разделе|Новая вне) \d+$/.test(x.title))) await s.api(`/notes/${old.id}`, { method: 'DELETE' });
const mk = async (title, type) => (await s.api('/notes', { method: 'POST', body: { scope: 'reference', title: `${title} ${stamp}`, card_type: type, content_html: '<p>x</p>', content_md: 'x' } })).data;
const A = await mk('Аа', 'data');
const B = await mk('Бб', 'link');
const C = await mk('Вв', 'data');

const other = (await s.api('/reference')).data.total - 3;
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const signIn = async (context) => {
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(BASE + '/wp-login.php');
  await page.fill('#user_login', 'admin');
  await page.fill('#user_pass', 'admin-pass-1');
  await Promise.all([page.waitForURL((u) => !u.pathname.includes('wp-login')), page.click('#wp-submit')]);
  await page.waitForLoadState('networkidle');
  return page;
};
const page = await signIn(await browser.newContext({ viewport: { width: 1440, height: 900 } }));
const card = (t) => page.locator(`.wcard:has([data-card-title]:text-is("${t} ${stamp}"))`);
const visible = async () => (await page.locator('.wcard:visible [data-card-title]').allInnerTexts()).filter((t) => t.endsWith(stamp)).map((t) => t.replace(` ${stamp}`, '')).sort().join(',');
const secChip = (v) => page.locator(`[data-section-filter][value="${v}"]`).locator('xpath=..');
const secCount = async (v) => (await page.locator(`[data-section-count="${v}"]`).innerText()).trim();
const typeCount = async (v) => (await page.locator(`[data-type-count="${v}"]`).innerText()).trim();

console.log('Без разделов');
await page.goto(`${BASE}/reference/`);
await page.waitForSelector('[data-wall-grid]', { state: 'attached' });
check('полосы разделов нет, кнопка «Разделы» есть', (await page.locator('[data-section-filter]').count()) === 0 && (await page.locator('[data-sections-manage]').isVisible()));
check('кнопки «Переместить в раздел» у карточек скрыты', (await card('Аа').locator('[data-card-section]').isHidden()));
check('фильтр по типу работает как прежде', (await page.locator('[data-type-filter]').count()) >= 3);

console.log('\nОкно «Разделы»');
await page.click('[data-sections-manage]');
await page.waitForSelector('dialog[open] .sec-list', { state: 'attached' });
check('окно пустое, есть «Добавить раздел» и пояснение про карточки', (await page.locator('dialog[open] .sec-row').count()) === 0 && (await page.locator('dialog[open]').innerText()).includes('останутся в справочнике без раздела'));
await page.click('dialog[open] button:has-text("Добавить раздел")');
await page.fill('dialog[open] .sec-row input', `Работа ${stamp}`);
await page.click('dialog[open] button:has-text("Добавить раздел")');
await page.locator('dialog[open] .sec-row input').nth(1).fill('Личное');
await page.click('dialog[open] button:has-text("Добавить раздел")');
await page.locator('dialog[open] .sec-row input').nth(2).fill('Лишний');
await page.locator('dialog[open] .sec-row').nth(2).locator('button[aria-label="Выше"]').click();
check('кнопка «Выше» меняет порядок строк', (await page.locator('dialog[open] .sec-row input').nth(1).inputValue()) === 'Лишний');
await page.locator('dialog[open] .sec-row').nth(1).locator('button[aria-label="Удалить раздел"]').click();
check('удаление строки убирает её', (await page.locator('dialog[open] .sec-row').count()) === 2);
await page.locator('dialog[open] .sec-row input').nth(1).fill('Работа ' + stamp);
await page.click('dialog[open] button[type=submit]');
await page.waitForTimeout(400);
check('повтор названия: сообщение, окно открыто', (await page.locator('dialog[open]').count()) === 1 && (await page.locator('.toast, [data-toast]').allInnerTexts()).join(' ').includes('уже есть'));
await page.locator('dialog[open] .sec-row input').nth(1).fill('Личное');
await Promise.all([page.waitForEvent('load'), page.click('dialog[open] button[type=submit]')]);
await page.waitForSelector('[data-section-filter]', { state: 'attached' });
check('после сохранения: «Все», два раздела, «Без раздела» с тремя карточками', (await page.locator('[data-section-filter]').count()) === 4 && (await secCount('all')) === String(3 + other) && (await secCount('none')) === String(3 + other));
const secs = (await s.api('/reference')).data.sections;
check('на сервере два раздела в введённом порядке', secs.map((x) => x.name).join('|') === `Работа ${stamp}|Личное`);
const [W, P] = secs;

console.log('\nПеренос карточек');
await card('Аа').hover();
await card('Аа').locator('[data-card-section]').click();
await page.waitForSelector('dialog[open] select');
check('окно переноса: «Без раздела» и два раздела, выбран текущий', (await page.locator('dialog[open] select option').count()) === 3 && (await page.locator('dialog[open] select').inputValue()) === '0');
await page.selectOption('dialog[open] select', String(W.id));
await page.click('dialog[open] button[type=submit]');
await page.waitForSelector('dialog[open]', { state: 'detached' });
check('счётчики пересчитаны: Работа 1, без раздела на две меньше, все прежние', (await secCount(W.id)) === '1' && (await secCount('none')) === String(2 + other) && (await secCount('all')) === String(3 + other));
for (const [t, v] of [['Вв', W.id], ['Бб', P.id]]) {
  await card(t).hover();
  await card(t).locator('[data-card-section]').click();
  await page.waitForSelector('dialog[open] select');
  await page.selectOption('dialog[open] select', String(v));
  await page.click('dialog[open] button[type=submit]');
  await page.waitForSelector('dialog[open]', { state: 'detached' });
}
check('все три карточки по разделам, в «Без раздела» остальные', (await secCount(W.id)) === '2' && (await secCount(P.id)) === '1' && (await secCount('none')) === String(other));
check('сервер: раздел карточки Аа сохранён', (await s.api('/reference')).data.cards.find((c) => c.id === A.id).section_id === W.id);

console.log('\nФильтры');
await secChip(W.id).click();
check('раздел «Работа»: только Аа и Вв', (await visible()) === 'Аа,Вв', await visible());
check('тип внутри раздела: «Все» 2, «Ссылки» скрыты (там только Бб из другого раздела)', (await typeCount('all')) === '2' && (await page.locator('[data-type-pill="link"]').isHidden()) && (await typeCount('data')) === '2');
await secChip(P.id).click();
check('раздел «Личное»: только Бб, пилюля «Ссылки» 1, «Данные» скрыта', (await visible()) === 'Бб' && (await typeCount('link')) === '1' && (await page.locator('[data-type-pill="data"]').isHidden()));
await page.locator('[data-type-filter][value="link"]').locator('xpath=..').click();
await secChip('all').click();
check('«Все» разделов при активном типе «Ссылки»: видна только Бб', (await visible()) === 'Бб', await visible());
await page.locator('[data-type-filter][value="all"]').locator('xpath=..').click();
check('тип «Все» возвращает три карточки', (await visible()) === 'Аа,Бб,Вв');

console.log('\nНовая карточка в открытом разделе');
await secChip(W.id).click();
await page.click('[data-card-new]');
await page.waitForSelector('dialog[open] .ProseMirror');
await page.fill('dialog[open] .editor__title', `Новая в разделе ${stamp}`);
await page.locator('dialog[open] .btn--primary').click();
await page.waitForSelector('dialog[open]', { state: 'detached' });
await page.waitForTimeout(400);
const fresh = (await s.api('/reference')).data.cards.find((c) => c.title === `Новая в разделе ${stamp}`);
check('карточка создана в открытом разделе', fresh?.section_id === W.id, fresh?.section_id);
check('счётчик «Работа» 3, карточка видна', (await secCount(W.id)) === '3' && (await page.locator('.wcard:visible', { hasText: `Новая в разделе ${stamp}` }).count()) === 1);
await secChip('all').click();
await page.click('[data-card-new]');
await page.waitForSelector('dialog[open] .ProseMirror');
await page.fill('dialog[open] .editor__title', `Новая вне ${stamp}`);
await page.locator('dialog[open] .btn--primary').click();
await page.waitForSelector('dialog[open]', { state: 'detached' });
await page.waitForTimeout(400);
check('при «Все» новая карточка без раздела, «Без раздела» появилась', (await s.api('/reference')).data.cards.find((c) => c.title === `Новая вне ${stamp}`)?.section_id === 0 && (await secCount('none')) === String(other + 1));
await page.screenshot({ path: `${SHOTS}/7.17-sections.png` });

console.log('\nПравка карточки не сбрасывает раздел');
await card('Аа').hover();
await card('Аа').locator('[data-card-edit]').click();
await page.waitForSelector('dialog[open] .ProseMirror');
await page.fill('dialog[open] .editor__title', `Аа2 ${stamp}`);
await page.locator('dialog[open] .btn--primary').click();
await page.waitForSelector('dialog[open]', { state: 'detached' });
await page.waitForTimeout(300);
check('после правки карточка осталась в разделе «Работа»', (await s.api('/reference')).data.cards.find((c) => c.id === A.id).section_id === W.id && (await page.locator(`.wcard[data-card="${A.id}"]`).getAttribute('data-section')) === String(W.id));

console.log('\nПереименование и удаление раздела');
await page.click('[data-sections-manage]');
await page.waitForSelector('dialog[open] .sec-row');
check('в окне два раздела с текущими названиями', (await page.locator('dialog[open] .sec-row input').evaluateAll((e) => e.map((i) => i.value).join('|'))) === `Работа ${stamp}|Личное`);
await page.locator('dialog[open] .sec-row input').nth(1).fill('Личное и семья');
await page.locator('dialog[open] .sec-row').nth(0).locator('button[aria-label="Удалить раздел"]').click();
await Promise.all([page.waitForEvent('load'), page.click('dialog[open] button[type=submit]')]);
await page.waitForSelector('[data-section-filter]', { state: 'attached' });
check('остался раздел «Личное и семья» с Бб, «Без раздела» собрал остальное', (await page.locator('[data-section-filter]').count()) === 3 && (await secCount(P.id)) === '1' && (await secCount('none')) === String((await s.api('/reference')).data.unsectioned) && (await secChip(P.id).innerText()).includes('Личное и семья'));
check('карточки удалённого раздела целы', (await visible()).includes('Вв') && (await s.api('/reference')).data.cards.find((c) => c.id === C.id).section_id === 0);
await secChip('none').click();
check('«Без раздела» показывает карточки удалённого раздела', (await visible()).includes('Вв') && !(await visible()).includes('Бб'));

console.log('\nУдаление последнего раздела');
await page.click('[data-sections-manage]');
await page.waitForSelector('dialog[open] .sec-row');
await page.locator('dialog[open] .sec-row').nth(0).locator('button[aria-label="Удалить раздел"]').click();
await Promise.all([page.waitForEvent('load'), page.click('dialog[open] button[type=submit]')]);
await page.waitForSelector('[data-wall-grid]', { state: 'attached' });
check('разделов нет: полоса исчезла, все карточки видны, кнопка переноса скрыта', (await page.locator('[data-section-filter]').count()) === 0 && (await page.locator('.wcard:visible').count()) >= 3 && (await card('Бб').locator('[data-card-section]').isHidden()));

console.log('\nТелефон');
await s.api('/reference/sections', { method: 'PUT', body: { sections: [{ name: 'Работа' }, { name: 'Длинное название раздела для проверки' }] } });
const phone = await browser.newContext({ viewport: { width: 375, height: 800 }, hasTouch: true, isMobile: true });
const pp = await signIn(phone);
await pp.goto(`${BASE}/reference/`);
await pp.waitForSelector('[data-section-filter]', { state: 'attached' });
check('на телефоне полоса разделов и кнопка «Разделы» есть, страница не уезжает вбок', (await pp.locator('[data-sections-manage]').isVisible()) && (await pp.evaluate(() => document.documentElement.scrollWidth <= innerWidth)));
await pp.tap('[data-sections-manage]');
await pp.waitForSelector('dialog[open] .sec-row');
const db = await pp.locator('dialog[open]').boundingBox();
check('окно «Разделы» на телефоне в пределах экрана', db.x >= 0 && db.x + db.width <= 375);
await pp.screenshot({ path: `${SHOTS}/7.17-phone.png` });

console.log('\nУборка');
await s.api('/reference/sections', { method: 'PUT', body: { sections: [] } });
for (const c of (await s.api('/reference')).data.cards.filter((x) => x.title.includes(stamp))) await s.api(`/notes/${c.id}`, { method: 'DELETE' });
// Один 400 ждём: сервер отвечает так на повтор названия раздела, браузер пишет его в консоль.
const real = errors.filter((e) => !/status of 400/.test(e));
check('ошибок в консоли нет (кроме ожидаемого 400 на повтор названия)', real.length === 0 && errors.length <= 1);
if (real.length) console.log(real);
await browser.close();
summary();
