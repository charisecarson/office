// Сценарий в headless Chrome (шаг 7.12): кнопка «Очистить архив» в разделе «Архив», окно со словом, очистка. Запуск: node tools/stand/browser-7.12.mjs
import '../../tests/dom.mjs';
import { mkdirSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

const { chromium } = loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });

const s = await new Session().login();
const stamp = String(Date.now());
const groups = (await s.api('/groups')).data;
const mk = async (parent, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id: parent, title } })).data;
const prepare = async () => {
  const live = (await s.api('/projects', { method: 'POST', body: { title: `Живой ${stamp}`, group_id: groups[0].id } })).data;
  const liveDir = await mk(live.id, 'Группа');
  const liveTask = await mk(liveDir.id, 'Живая задача');
  const dead = (await s.api('/projects', { method: 'POST', body: { title: `Мёртвый ${stamp}`, group_id: groups[0].id } })).data;
  const deadDir = await mk(dead.id, 'Мёртвая группа');
  const deadTask = await mk(deadDir.id, 'Мёртвая задача');
  await mk(deadTask.id, 'Мёртвая подзадача');
  const loose = await mk(liveDir.id, 'Отдельная архивная задача');
  const subOfLoose = await mk(loose.id, 'Её подзадача');
  for (const id of [dead.id, loose.id]) await s.api(`/nodes/${id}/archive`, { method: 'POST' });
  return { live, liveTask, dead, loose, subOfLoose };
};
const ids = await prepare();

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(BASE + '/wp-login.php');
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await Promise.all([page.waitForURL((u) => !u.pathname.includes('wp-login')), page.click('#wp-submit')]);
await page.waitForLoadState('networkidle');

const open = async () => { await page.goto(`${BASE}/archive/`); await page.waitForLoadState('networkidle'); };
const dialog = page.locator('[data-delete-dialog]');
const purgeBtn = page.locator('[data-purge]');
const purgeReq = () => page.waitForResponse((r) => r.url().endsWith('/archive/purge') && r.request().method() === 'POST');

console.log('Кнопка и окно');
await open();
check('в шапке «Архива» есть кнопка «Очистить архив»', await purgeBtn.isVisible() && (await purgeBtn.innerText()).includes('Очистить архив'));
await page.screenshot({ path: `${SHOTS}/archive-purge-button.png` });
await purgeBtn.click();
check('открылось окно «Очистить архив?» с полем для слова', await dialog.isVisible() && (await dialog.locator('#del-title').innerText()) === 'Очистить архив?' && await dialog.locator('[data-confirm-field]').isVisible());
const text = await dialog.locator('[data-delete-text]').innerText();
check('текст называет, что уйдёт: проект, группу, задачи, и что возврата нет', /проект/.test(text) && /задач/.test(text) && /Вернуть будет нельзя/.test(text), text);
check('в подсказке названо слово «удалить»', (await dialog.locator('[data-confirm-label]').innerText()).includes('удалить'));
check('кнопка в окне называется «Очистить архив»', (await dialog.locator('[type="submit"]').innerText()) === 'Очистить архив');
await page.screenshot({ path: `${SHOTS}/archive-purge-dialog.png` });

console.log('Слово подтверждения');
let sent = 0;
const counter = (r) => { if (r.url().endsWith('/archive/purge')) sent += 1; };
page.on('request', counter);
await dialog.locator('[type="submit"]').click();
check('без слова запрос не уходит, показано сообщение', sent === 0 && await dialog.locator('[data-form-msg]').isVisible());
await dialog.locator('input[name="confirm"]').fill('да');
await dialog.locator('[type="submit"]').click();
await page.waitForTimeout(250);
check('чужое слово: запрос не уходит, окно открыто', sent === 0 && await dialog.isVisible());
await page.keyboard.press('Escape');
await page.waitForTimeout(250);
check('Escape закрывает окно, архив цел', !(await dialog.isVisible()) && (await (await s.raw('/archive/')).text()).includes('Мёртвый'));
await purgeBtn.click();
check('окно открывается заново с пустым полем и без сообщения', (await dialog.locator('input[name="confirm"]').inputValue()) === '' && await dialog.locator('[data-form-msg]').isHidden());
await dialog.locator('[data-dialog-close]').click();
check('«Отменить» закрывает окно', !(await dialog.isVisible()));

console.log('Единичное удаление не сломано');
await page.locator('[data-delete]').first().click();
check('окно удаления одного узла вернуло своё название и кнопку', (await dialog.locator('#del-title').innerText()) === 'Удалить навсегда?' && (await dialog.locator('[type="submit"]').innerText()) === 'Удалить навсегда');
await dialog.locator('[data-dialog-close]').click();

console.log('Очистка');
await purgeBtn.click();
await dialog.locator('input[name="confirm"]').fill('  Удалить ');
const [resp] = await Promise.all([purgeReq(), page.waitForNavigation({ waitUntil: 'load' }).catch(() => null), dialog.locator('[type="submit"]').click()]);
await page.waitForLoadState('networkidle');
check('слово принято (регистр и пробелы не важны), сервер ответил 200', resp.status() === 200);
await page.waitForFunction(() => document.querySelector('[data-archive-meta]')?.textContent.includes('В архиве пусто.'), null, { timeout: 8000 }).catch(() => null);
check('после очистки страница показывает «В архиве пусто.» и кнопка скрыта', (await page.locator('[data-archive-meta]').innerText()).includes('В архиве пусто.') && await purgeBtn.isHidden(), await page.locator('[data-archive-meta]').innerText());
check('показано сообщение «Архив очищен»', (await page.locator('[data-toasts] .toast').allInnerTexts()).some((t) => t.includes('Архив очищен')));
check('архивное удалено в базе, живое цело', !(await (await s.raw('/archive/')).text()).includes('Мёртвый') && (await (await s.raw(`/project/${ids.live.id}/`)).text()).includes('Живая задача'));
check('архивная задача с подзадачей удалена: страница задачи не найдена', (await s.raw(`/task/${ids.loose.id}/`)).status === 404);

console.log('Телефон');
const ids2 = await prepare();
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const p2 = await phone.newPage();
p2.on('pageerror', (e) => errors.push(String(e)));
await p2.goto(BASE + '/wp-login.php');
await p2.fill('#user_login', 'admin');
await p2.fill('#user_pass', 'admin-pass-1');
await Promise.all([p2.waitForURL((u) => !u.pathname.includes('wp-login')), p2.click('#wp-submit')]);
await p2.goto(`${BASE}/archive/`);
await p2.waitForLoadState('networkidle');
check('телефон: кнопка «Очистить архив» видна, страница без горизонтальной прокрутки', await p2.locator('[data-purge]').isVisible() && await p2.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
await p2.screenshot({ path: `${SHOTS}/archive-purge-phone.png` });
await p2.locator('[data-purge]').tap();
check('телефон: окно помещается на экране', await p2.locator('[data-delete-dialog]').isVisible() && await p2.evaluate(() => { const r = document.querySelector('[data-delete-dialog]').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }));
await p2.screenshot({ path: `${SHOTS}/archive-purge-phone-dialog.png` });
await p2.locator('[data-dialog-close]').tap();

console.log('Клиент');
const login = `p${stamp.slice(-8)}`;
await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент', password: `Pw-${stamp}-ok`, projects: [ids2.live.id] } });
const c = await new Session().login(login, `Pw-${stamp}-ok`);
const cArchive = await c.raw('/archive/');
check('клиенту раздел «Архив» закрыт и кнопки очистки там нет', cArchive.status === 403 && !(await cArchive.text()).includes('data-purge'));

await s.api(`/nodes/${ids2.live.id}/archive`, { method: 'POST' });
await s.api('/archive/purge', { method: 'POST', body: { confirm: 'удалить' } });
const real = errors.filter((e) => !/status of 40[34]/.test(e));
check('в консоли и на страницах нет ошибок', real.length === 0, real);
await browser.close();
summary();
