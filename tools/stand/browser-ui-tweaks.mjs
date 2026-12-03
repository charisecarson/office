// Сценарий в headless Chrome (шаг Р, мелкие правки): окно быстрой навигации в крошках (ширина, свой скролл); кнопка ширины правой колонки в её футере («Развернуть шире» / «Сделать уже») на проекте, канбане, информации
// и задаче; колонка 560 px, выбор помнит браузер, работает при выключенном чек-листе, на телефоне кнопки нет, в шапке чек-листа её нет;
// скругление строк и карточек «Сегодня» 6 px в трёх темах; каркас (top у .crumbs, h1, .navg). Запуск: node tools/stand/browser-ui-tweaks.mjs
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

const { chromium } = loadPlaywright();
const s = await new Session().login();
const uw = [...String(Date.now())].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const G = (await s.api('/groups')).data[0].id;
const P = (await s.api('/projects', { method: 'POST', body: { title: `Ширина ${uw}`, group_id: G } })).data;
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
await s.api(`/projects/${P.id}/tools/dev-sample`, { method: 'PATCH', body: { enabled: true } });
const T = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir.id, title: `Задача ${uw.slice(-4)}` } })).data;

for (let i = 0; i < 30; i += 1) await s.api('/nodes', { method: 'POST', body: { parent_id: dir.id, title: `Длинная задача номер ${i} для проверки прокрутки окна ${uw}` } });
const browser = await chromium.launch({ args: ['--no-sandbox'], ignoreDefaultArgs: ['--hide-scrollbars'] });
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !/status of 50[03]|status of 409|net::ERR_FAILED/.test(m.text())) errors.push(m.text()); });
await page.goto(`${BASE}/wp-login.php`);
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await Promise.all([page.waitForURL((u) => !u.pathname.includes('wp-login')), page.click('#wp-submit')]);
await ctx.addCookies([{ name: 'office_theme', value: 'light', url: BASE }]);
const open = async (path) => { await page.goto(BASE + path); await page.waitForLoadState('networkidle'); };
const width = () => page.evaluate(() => Math.round(document.querySelector('.rcol').getBoundingClientRect().width));
const btn = page.locator('.rcol [data-side-wide]');

console.log('Кнопка ширины в футере колонки');
const screens = [['все проекты', '/projects/'], ['главная', '/'], ['проект', `/project/${P.id}/`], ['канбан', `/project/${P.id}/board/`], ['информация', `/project/${P.id}/wall/`], ['файлы', `/project/${P.id}/files/`], ['страница-инструмент', `/project/${P.id}/tool/dev-sample/`], ['задача', `/task/${T.id}/`]];
for (const [name, path] of screens) {
  await page.evaluate(() => localStorage.removeItem('office-checklist-wide')).catch(() => {});
  await open(path);
  check(`${name}: кнопка в футере «Развернуть шире»`, (await btn.textContent()).trim() === 'Развернуть шире' && await btn.isVisible());
  check(`${name}: в шапке чек-листа кнопки ширины нет`, await page.locator('[data-checklists] .block__head [data-list-wide], .cl-wide').count() === 0);
  check(`${name}: колонка 344 px`, await width() === 344, await width());
  await btn.click();
  check(`${name}: после клика 560 px и «Сделать уже»`, await width() === 560 && (await btn.textContent()).trim() === 'Сделать уже');
  await page.reload();
  await page.waitForLoadState('networkidle');
  check(`${name}: состояние помнится после перезагрузки`, await width() === 560 && (await btn.getAttribute('aria-pressed')) === 'true');
  const foot = await page.evaluate(() => {
    const f = document.querySelector('.rcol__foot').getBoundingClientRect();
    const r = document.querySelector('.rcol').getBoundingClientRect();
    return { gap: Math.round(r.bottom - f.bottom), bg: getComputedStyle(document.querySelector('.rcol__foot')).backgroundColor === getComputedStyle(document.querySelector('.rcol')).backgroundColor };
  });
  check(`${name}: футер прижат к низу колонки, фон как у колонки`, foot.gap === 0 && foot.bg, JSON.stringify(foot));
  await btn.click();
  check(`${name}: «Сделать уже» возвращает 344 px`, await width() === 344);
}

console.log('Окно быстрой навигации в крошках');
await open(`/task/${T.id}/`);
const trigger = page.locator('.crumbs [data-crumb-menu] > summary').last();
await trigger.click();
const list = page.locator('.crumbs [data-crumb-menu][open] .crumbs__list');
await page.waitForTimeout(500);
const box = await list.evaluate((e) => ({ w: Math.round(e.getBoundingClientRect().width), scroll: e.scrollHeight > e.clientHeight, sb: e.offsetWidth - e.clientWidth }));
check('окно открыто, шире прежних 360 px на десктопе', box.w > 360 && box.w <= 520, JSON.stringify(box));
check('список прокручивается, скролл тонкий (12 px)', box.scroll && box.sb === 12, JSON.stringify(box));
await page.screenshot({ path: `${process.env.SHOTS ?? '/tmp/shots'}/crumbs-list.png` });
await page.keyboard.press('Escape');

console.log('Чек-лист выключен в настройках проекта');
await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { blocks: { checklist: false } } });
await page.evaluate(() => localStorage.setItem('office-checklist-wide', '1'));
await open(`/project/${P.id}/`);
check('чек-лист скрыт, колонка 560 px по сохранённому выбору', await page.locator('[data-checklists]').isHidden() && await width() === 560);
await btn.click();
check('кнопка работает и без чек-листа', await width() === 344);
await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { blocks: { checklist: true } } });

console.log('Телефон 390');
await page.setViewportSize({ width: 390, height: 900 });
await open(`/project/${P.id}/`);
check('на телефоне кнопки ширины не видно', await btn.isHidden());
await page.setViewportSize({ width: 1440, height: 1000 });

console.log('«Сегодня»: скругление 6 px, каркас');
const probe = (sel) => page.evaluate((q) => { const e = document.querySelector(q); return e ? getComputedStyle(e).borderTopLeftRadius : null; }, sel);
const FRAME = ['.crumbs', 'h1', '.navg'];
const tops = () => page.evaluate((sel) => sel.map((q) => Math.round(document.querySelector(`main ${q}`).getBoundingClientRect().top * 10) / 10), FRAME);
for (const w of [1440, 1920, 390]) {
  await page.setViewportSize({ width: w, height: 1000 });
  for (const theme of ['light', 'dark', 'cold']) {
    await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
    await open(`/project/${P.id}/`);
    const t = await tops();
    const exp = w === 390 ? [72, 126] : [20, 75.3, 130];
    const ok = w === 390 ? Math.abs(t[0] - 72) <= 0.15 && Math.abs(t[1] - 126) <= 0.15 : t.every((v, i) => Math.abs(v - exp[i]) <= 0.15);
    check(`каркас ${w} ${theme}: ${t.join(' / ')}`, ok);
    if (w !== 390) {
      const r = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--r-today').trim());
      const rl = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--r-l').trim());
      check(`${w} ${theme}: --r-today 6px, --r-l ${rl} не тронут`, r === '6px' && rl === (theme === 'cold' ? '6px' : '20px'), `${r} ${rl}`);
      const radii = await page.evaluate(() => {
        const host = document.querySelector('.today') ?? document.body;
        const make = (cls, extra = '') => { const e = document.createElement('div'); e.className = cls; if (extra) e.setAttribute(extra, ''); host.append(e); const v = getComputedStyle(e).borderTopLeftRadius; e.remove(); return v; };
        return [make('today__row'), make('today__now'), make('today__now', 'data-flag'), make('today__row', 'data-flag'), make('today__next', 'data-flag')];
      });
      check(`${w} ${theme}: строка плана, «Сейчас», метки — 6px`, radii.every((v) => v === '6px'), radii.join(' '));
    }
  }
}
console.log('Р2: главная и «Все проекты» при колонке 560 px, «Сегодня» на всех экранах команды');
for (const w of [1920, 1440, 1024]) {
  await page.setViewportSize({ width: w, height: 1000 });
  for (const path of ['/', '/projects/']) {
    await page.evaluate(() => localStorage.setItem('office-checklist-wide', '1'));
    await open(path);
    const m = await page.evaluate(() => ({ rcol: Math.round(document.querySelector('.rcol').getBoundingClientRect().width), main: Math.round(document.querySelector('main').getBoundingClientRect().width), over: document.documentElement.scrollWidth > innerWidth + 1, inner: [...document.querySelectorAll('main *')].some((e) => e.getBoundingClientRect().right > document.querySelector('.rcol').getBoundingClientRect().left + 1 && getComputedStyle(e).position !== 'fixed' && e.getBoundingClientRect().width > 0 && document.querySelector('.rcol').getBoundingClientRect().left > 0 && !e.closest('.rcol') && e.getBoundingClientRect().right > innerWidth) }));
    check(`${path} ${w}: колонка 560, экран не вылез по ширине`, m.rcol === 560 && !m.over, JSON.stringify(m));
    await page.screenshot({ path: `${process.env.SHOTS ?? '/tmp/shots'}/r2-wide-${path === '/' ? 'home' : 'projects'}-${w}.png` });
    await page.evaluate(() => localStorage.removeItem('office-checklist-wide'));
  }
}
await page.setViewportSize({ width: 1440, height: 1000 });
await s.api('/settings', { method: 'PATCH', body: { calendar: { today_screens: { project: true, task: true, board: true } } } });
for (const [name, path] of [['проект', `/project/${P.id}/`], ['канбан', `/project/${P.id}/board/`], ['информация', `/project/${P.id}/wall/`], ['файлы', `/project/${P.id}/files/`], ['страница-инструмент', `/project/${P.id}/tool/dev-sample/`], ['задача', `/task/${T.id}/`]]) {
  await open(path);
  check(`«Сегодня» в колонке: ${name}`, await page.locator('.rcol [data-today-block]').count() === 1);
}

console.log('Р4: «Сегодня» на «Всех проектах»');
await open('/projects/');
check('«Все проекты»: «Сегодня» первым блоком колонки', await page.evaluate(() => document.querySelector('.rcol__in > .block')?.hasAttribute('data-today-block')) && (await page.locator('.rcol [data-today-block] [data-today-date]').innerText()).length > 3);
await s.api('/settings', { method: 'PATCH', body: { calendar: { today_screens: { projects: false } } } });
await open('/projects/');
check('«Все проекты»: флажок выключен — блока нет', await page.locator('.rcol [data-today-block]').count() === 0);
await s.api('/settings', { method: 'PATCH', body: { calendar: { today_screens: { projects: true } } } });

console.log('Р2: окно «Настройки проекта»');
await open(`/project/${P.id}/`);
await page.locator('[data-settings-open]:visible').first().click();
const dlg = page.locator('#item-settings');
await dlg.waitFor();
const probeSet = () => page.evaluate(() => {
  const d = document.getElementById('item-settings');
  const rows = [...d.querySelectorAll('[data-tabs-of] .sets__ck, [data-blocks-of] .sets__ck')];
  const tr = getComputedStyle(d, '::-webkit-scrollbar-track');
  return { rows: rows.length, h: Math.max(...rows.map((r) => Math.round(r.getBoundingClientRect().height))), trackMargin: tr.marginTop, scrolls: d.scrollHeight > d.clientHeight, sb: d.offsetWidth - d.clientWidth, over: d.scrollWidth > d.clientWidth + 1 };
});
for (const w of [1440, 1920, 390]) {
  await page.setViewportSize({ width: w, height: 700 });
  for (const theme of ['light', 'dark', 'cold']) {
    await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
    await open(`/project/${P.id}/`);
    await page.locator('[data-settings-open]:visible').first().click();
    await dlg.waitFor();
    const m = await probeSet();
    const maxH = w === 390 ? 36 : 32;
    check(`настройки ${w} ${theme}: пункты списка не выше ${maxH} px, дорожка отступает 14 px`, m.rows >= 9 && m.h <= maxH && m.trackMargin === '14px' && !m.over, JSON.stringify(m));
    if (theme === 'light') await page.screenshot({ path: `${process.env.SHOTS ?? '/tmp/shots'}/r2-settings-${w}.png` });
    if (w === 1440 && theme === 'light') {
      const first = dlg.locator('[data-tabs-of] .sets__ck input').first();
      const before = await first.isChecked();
      await dlg.locator('[data-tabs-of] .sets__ck').first().click();
      await page.waitForTimeout(500);
      const after = await first.isChecked();
      check('клик по пункту списка переключает флажок (сохраняется)', before !== after || (await first.isDisabled()), `${before} → ${after}`);
      await open(`/project/${P.id}/`);
      await page.locator('[data-settings-open]:visible').first().click();
      await dlg.waitFor();
    }
    await page.keyboard.press('Escape');
  }
}
await ctx.addCookies([{ name: 'office_theme', value: 'light', url: BASE }]);
await page.setViewportSize({ width: 1440, height: 1000 });

console.log('Р2: подсказка кнопки голосового ввода не режется');
{
  const task = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir.id, title: `Голос ${uw.slice(-4)}` } })).data;
  const note = (await s.api('/notes', { method: 'POST', body: { node_id: task.id, title: 'Подсказка', content_html: '<p>x</p>', content_md: 'x' } })).data;
  await page.addInitScript('window.SpeechRecognition = class { start() {} stop() {} abort() {} };');
  for (const w of [1440, 820, 780]) {
    await page.setViewportSize({ width: w, height: 900 });
    await open(`/task/${task.id}/`);
    await page.click('[data-v="posts"]');
    await page.waitForSelector('[data-notes-feed]');
    await page.click(`#note-${note.id} [data-note-menu]`);
    await page.locator('.amenu__i', { hasText: 'Править' }).first().click();
    const mic = page.locator(`#note-${note.id} .toolbar [data-tool="voice"]`);
    await mic.waitFor();
    for (const stick of [false, true]) {
      if (stick) await page.evaluate(() => window.scrollBy(0, document.querySelector('.toolbar').getBoundingClientRect().top - 2));
      await page.waitForTimeout(400);
      await mic.hover();
      await page.locator('.tbtip:popover-open').waitFor({ timeout: 3000 });
      const t = await page.evaluate(() => { const e = document.querySelector('.tbtip'); const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: innerWidth, h: innerHeight, text: e.textContent, sw: e.scrollWidth, cw: e.clientWidth }; });
      check(`подсказка ${w}${stick ? ' у верхнего края' : ''}: целиком в окне, текст полный`, t.l >= 0 && t.r <= t.w && t.t >= 0 && t.b <= t.h && t.text === 'Голосовой ввод. Распознавание выполняет браузер' && t.sw <= t.cw + 1, JSON.stringify(t));
      await page.mouse.move(5, 5);
    }
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
}
check('консоль без ошибок', errors.length === 0, errors.join('; ').slice(0, 300));
await browser.close();
summary();
