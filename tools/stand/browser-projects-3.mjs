// Сценарий в headless Chrome: шаг «Все проекты, часть 3», вид «Список». Метка у проекта, задачи и подзадачи (направлению метки нет),
// меню метки в порядке «Важное и срочное», «Важное», «Без метки» (сохранение и откат при ошибке), кнопка «Запланировать» у задач и
// подзадач (размеры, видимость при наведении и фокусе, без движения), окно планирования (оформление, поля, остаток оценки,
// несколько дней, повтор, тост, событие календаря, блок на сервере, Esc), клиент, три темы × 1440, 1920, 390.
// Запуск: node tools/stand/browser-projects-3.mjs
import { mkdirSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

process.on('uncaughtException', (e) => {
  console.log(`  FAIL сценарий оборвался → ${String(e).slice(0, 1200)}`);
  process.exit(1);
});

const { chromium } = loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const today = (await s.api('/calendar/today')).data.today;
const add = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const G = (await s.api('/groups')).data[0].id;
const made = [];
const mk = async (title, patch) => {
  const p = (await s.api('/projects', { method: 'POST', body: { title: `${title} ${uw}`, group_id: G } })).data;
  if (patch) await s.api(`/nodes/${p.id}`, { method: 'PATCH', body: patch });
  made.push(p.id);
  return p;
};
const node = async (parent, title, patch) => {
  const n = (await s.api('/nodes', { method: 'POST', body: { parent_id: parent, title } })).data;
  if (patch) await s.api(`/nodes/${n.id}`, { method: 'PATCH', body: patch });
  return n;
};
const MONTHS = ['янв.', 'февр.', 'мар.', 'апр.', 'мая', 'июн.', 'июл.', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.'];
const shortDay = (d) => `${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]}${d.slice(0, 4) === today.slice(0, 4) ? '' : ` ${d.slice(0, 4)}`}`;
const flat = (list) => list.flatMap((n) => [n, ...flat(n.children ?? [])]);
const nodeOf = async (project, id) => flat((await s.api(`/projects/${project}/tree`)).data.directions).find((n) => n.id === id);
const blocksOf = async (id) => (await s.api(`/nodes/${id}/blocks`)).data;

const A = await mk('План А', { color: 'in_progress' });
const dirA = (await s.api(`/projects/${A.id}/tree`)).data.directions[0];
const t1 = await node(dirA.id, `Без метки ${uw}`, { status: 'in_progress' });
const t2 = await node(dirA.id, `С оценкой ${uw}`, { status: 'in_progress', flag: 'important', estimate_min: 120 });
const sub1 = await node(t2.id, `Подзадача ${uw}`, { status: 'in_progress' });
const t3 = await node(dirA.id, `Для повтора ${uw}`, { status: 'none' });
const t4 = await node(dirA.id, `На несколько дней ${uw}`, { status: 'none' });
const t5 = await node(dirA.id, `Отмена ${uw}`, { status: 'none' });
const B = await mk('План Б', { color: 'queued', flag: 'urgent' });
const dirB = (await s.api(`/projects/${B.id}/tree`)).data.directions[0];
await node(dirB.id, `Задача Б ${uw}`, { status: 'none' });
const stat = (await s.api('/projects')).data.find((p) => p.id === B.id);

const clogin = `lt${stamp.slice(-7)}`;
const cpass = `Pw-${stamp}-ok`;
await s.api('/clients', { method: 'POST', body: { login: clogin, email: `${clogin}@example.com`, name: 'Анна Клиент', password: cpass, projects: [A.id] } });

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const watch = (pg) => {
  pg.on('pageerror', (e) => errors.push(String(e)));
  pg.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
};
const login = async (pg, user = 'admin', pass = 'admin-pass-1') => {
  await pg.goto(BASE + '/wp-login.php');
  await pg.fill('#user_login', user);
  await pg.fill('#user_pass', pass);
  await Promise.all([pg.waitForURL((u) => !u.pathname.includes('wp-login')), pg.click('#wp-submit')]);
};
const open = async (pg, path = '/projects/') => {
  await pg.goto(BASE + path);
  await pg.waitForLoadState('networkidle');
  await pg.evaluate(() => document.fonts.ready);
};
const until = async (fn, ms = 4000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
};
const expand = async (pg, id) => {
  if ((await pg.getAttribute(`#pjs .pj[data-id="${id}"] .pj__tg`, 'aria-expanded')) !== 'true') await pg.click(`#pjs .pj[data-id="${id}"] .pj__tg`);
  await pg.waitForSelector(`#pjs .pj[data-id="${id}"] .ptree__row`);
};
const row = (id) => `#pjs .pj[data-id="${id}"]`;
const trow = (pj, id) => `${row(pj)} .ptree__task[data-id="${id}"] > .ptree__row`;
const rect = (pg, sel) => pg.locator(sel).first().evaluate((n) => { const r = n.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right }; });
const css = (pg, sel, prop) => pg.locator(sel).first().evaluate((n, p) => getComputedStyle(n)[p], prop);
// Состояние без перехода: opacity читается после конца перехода (getAnimations).
const settled = async (pg, sel, prop) => {
  await pg.locator(sel).first().evaluate((n) => Promise.all(n.getAnimations().map((a) => a.finished.catch(() => {}))));
  return css(pg, sel, prop);
};
const tokenColor = (pg, v) => pg.evaluate((name) => {
  const p = document.createElement('i');
  p.style.color = `var(${name})`;
  document.querySelector('[data-projects]').append(p);
  const out = getComputedStyle(p).color;
  p.remove();
  return out;
}, v);
const tokenBg = (pg, v) => pg.evaluate((name) => {
  const p = document.createElement('i');
  p.style.backgroundColor = `var(${name})`;
  document.querySelector('[data-projects]').append(p);
  const out = getComputedStyle(p).backgroundColor;
  p.remove();
  return out;
}, v);

const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
await ctx.addInitScript(() => {
  try {
    localStorage.setItem('office-pj-view', 'list');
    localStorage.removeItem('office-pj-fold');
  } catch { /* без хранилища вид остаётся карточками */ }
});
const page = await ctx.newPage();
watch(page);
await login(page);
await open(page);
await expand(page, A.id);
await expand(page, B.id);

console.log('Каркас и состав строк');
const frame = [await rect(page, '.crumbs'), await rect(page, 'h1'), await rect(page, '.navg')].map((r) => Math.round(r.y * 10) / 10);
check('каркас не менялся: top у .crumbs, h1, .navg = 20 / 75.3 / 130', frame.every((v, i) => Math.abs(v - [20, 75.3, 130][i]) < 0.6), frame);
const dirHead = `${row(A.id)} .ptree__dir > .ptree__head`;
check('у направления нет метки и «Запланировать»', (await page.locator(`${dirHead} [data-tree-flag], ${dirHead} [data-tree-plan], ${dirHead} .flag-mark`).count()) === 0);
check('у проекта нет «Запланировать»', (await page.locator(`${row(A.id)} > .pj__r [data-tree-plan]`).count()) === 0);
check('у каждой задачи и подзадачи есть «Запланировать» и метка', (await page.locator(`${row(A.id)} .ptree__task > .ptree__row [data-tree-plan]`).count()) === 6 && (await page.locator(`${row(A.id)} .ptree__task > .ptree__row [data-tree-flag]`).count()) === 6);
const dirApi = flat((await s.api(`/projects/${A.id}/tree`)).data.directions).find((n) => n.id === dirA.id);
check('API: у направления метки нет (null)', dirApi.flag === null, dirApi.flag);
const rej = await s.api(`/nodes/${dirA.id}`, { method: 'PATCH', body: { flag: 'urgent' } });
check('API: поставить метку направлению нельзя (400)', rej.status === 400, rej.status);

console.log('Метка: вид');
const mark = (pj, id) => `${trow(pj, id)} [data-tree-flag] .flag-mark`;
const fl2 = await page.locator(mark(A.id, t2.id)).evaluate((n) => { const cs = getComputedStyle(n); return { t: n.textContent, fs: cs.fontSize, pad: cs.padding, bg: cs.backgroundColor, c: cs.color, rad: cs.borderTopLeftRadius }; });
check('метка «Важное»: пилюля 12,5 px, --accent-bg / --accent', fl2.t === 'Важное' && fl2.fs === '12.5px' && fl2.bg === (await tokenBg(page, '--accent-bg')) && fl2.c === (await tokenColor(page, '--accent')), fl2);
const flB = await page.locator(`${row(B.id)} > .pj__r .flag-mark`).evaluate((n) => ({ t: n.textContent, bg: getComputedStyle(n).backgroundColor, c: getComputedStyle(n).color }));
check('метка проекта «Важное и срочное»: --red-bg / --red', flB.t === 'Важное и срочное' && flB.bg === (await tokenBg(page, '--red-bg')) && flB.c === (await tokenColor(page, '--red')), flB);
await page.mouse.move(5, 5);
check('у задачи без метки место «Метка» не видно без наведения', (await settled(page, mark(A.id, t1.id), 'opacity')) === '0');
await page.hover(trow(A.id, t1.id));
check('при наведении на строку «Метка» появляется (--ink-3)', (await settled(page, mark(A.id, t1.id), 'opacity')) !== '0' && (await page.locator(mark(A.id, t1.id)).textContent()) === 'Метка');
await page.mouse.move(5, 5);
await page.focus(`${trow(A.id, t1.id)} [data-tree-flag]`);
check('и при фокусе кнопки', (await settled(page, mark(A.id, t1.id), 'opacity')) !== '0');
await page.evaluate(() => document.activeElement.blur());

console.log('Метка: меню и сохранение');
const menu = page.locator('[data-status-menu]');
await page.click(`${trow(A.id, t1.id)} [data-tree-flag]`);
check('клик по месту «Метка» открывает меню', await menu.isVisible());
const items = await menu.locator('button:visible').evaluateAll((l) => l.map((n) => ({ t: n.textContent.trim(), ch: n.getAttribute('aria-checked') })));
check('меню: «Важное и срочное», «Важное», «Без метки»; выбрана «Без метки»', items.map((i) => i.t).join('|') === 'Важное и срочное|Важное|Без метки' && items[2].ch === 'true' && items[0].ch === 'false', items);
await menu.locator('button:visible', { hasText: 'Важное и срочное' }).click();
check('выбор: метка на экране', await until(async () => (await page.locator(mark(A.id, t1.id)).textContent()) === 'Важное и срочное'));
check('и на сервере', await until(async () => (await nodeOf(A.id, t1.id)).flag === 'urgent'));
check('цвет «Важное и срочное» — красный токен', (await css(page, mark(A.id, t1.id), 'color')) === (await tokenColor(page, '--red')));
await page.click(`${trow(A.id, t1.id)} [data-tree-flag]`);
const items2 = await menu.locator('button:visible').evaluateAll((l) => l.map((n) => n.getAttribute('aria-checked')));
check('в меню отмечена выбранная метка', items2.join() === 'true,false,false', items2);
await page.keyboard.press('Escape');
check('Escape закрывает меню', !(await menu.isVisible()));
await page.click(`${trow(A.id, t1.id)} [data-tree-flag]`);
await menu.locator('button:visible', { hasText: 'Без метки' }).click();
check('«Без метки» снимает метку на сервере', await until(async () => (await nodeOf(A.id, t1.id)).flag === 'none'));
await page.route('**/nodes/*', (r) => (r.request().method() === 'PATCH' ? r.abort() : r.continue()));
await page.click(`${trow(A.id, t1.id)} [data-tree-flag]`);
await menu.locator('button:visible', { hasText: 'Важное' }).last().click();
check('ошибка сохранения: метка возвращается, сообщение показано', await until(async () => (await page.locator(mark(A.id, t1.id)).textContent()) === 'Метка' && (await page.locator('.toast').count()) > 0));
await page.unroute('**/nodes/*');
await page.click(`${trow(A.id, sub1.id)} [data-tree-flag]`);
await menu.locator('button:visible', { hasText: 'Важное' }).last().click();
check('подзадача: метка сохраняется', await until(async () => (await nodeOf(A.id, sub1.id)).flag === 'important'));
await page.click(`${trow(A.id, sub1.id)} [data-tree-flag]`);
await menu.locator('button:visible', { hasText: 'Без метки' }).click();
await until(async () => (await nodeOf(A.id, sub1.id)).flag === 'none');

console.log('Метка проекта');
const pFlag = `${row(B.id)} > .pj__r .row__flag`;
await page.click(pFlag);
const pItems = await menu.locator('button:visible').evaluateAll((l) => l.map((n) => ({ t: n.textContent.trim(), ch: n.getAttribute('aria-checked') })));
check('меню проекта: «Важное и срочное», «Важное», «Без метки»; отмечена «Важное и срочное»', pItems.map((i) => i.t).join('|') === 'Важное и срочное|Важное|Без метки' && pItems[0].ch === 'true', pItems);
await menu.locator('button:visible', { hasText: 'Важное' }).last().click();
check('проект: «Важное» на экране и на сервере', await until(async () => (await page.locator(`${row(B.id)} > .pj__r .flag-mark`).textContent()) === 'Важное' && (await s.api('/projects')).data.find((p) => p.id === B.id).flag === 'important'));
await page.click(pFlag);
await menu.locator('button:visible', { hasText: 'Без метки' }).click();
check('проект: «Без метки» на сервере', await until(async () => (await s.api('/projects')).data.find((p) => p.id === B.id).flag === 'none'));
await page.click(pFlag);
await menu.locator('button:visible', { hasText: 'Важное и срочное' }).click();
check('проект: «Важное и срочное» на сервере', await until(async () => (await s.api('/projects')).data.find((p) => p.id === B.id).flag === 'urgent'));
check('метка проекта сохранилась после перезагрузки', (await (async () => { await open(page); return page.locator(`${row(B.id)} > .pj__r .flag-mark`).textContent(); })()) === 'Важное и срочное');
await expand(page, A.id);
await expand(page, B.id);

console.log('«Запланировать»: вид');
const plan = (pj, id) => `${trow(pj, id)} [data-tree-plan]`;
await page.mouse.move(5, 5);
check('без наведения кнопка не видна', (await settled(page, plan(A.id, t1.id), 'opacity')) === '0');
const rowBox = await rect(page, trow(A.id, t1.id));
await page.hover(trow(A.id, t1.id));
check('при наведении на строку видна', (await settled(page, plan(A.id, t1.id), 'opacity')) === '1');
const moved = (await rect(page, trow(A.id, t1.id))).y;
check('при наведении строка не двигается', moved === rowBox.y, [moved, rowBox.y]);
const pb = await page.locator(plan(A.id, t1.id)).evaluate((n) => {
  const cs = getComputedStyle(n);
  const ic = n.querySelector('.icon').getBoundingClientRect();
  const label = n.querySelector('.ptree__plan-t');
  return { h: n.getBoundingClientRect().height, pad: cs.padding, rad: cs.borderTopLeftRadius, fs: cs.fontSize, bg: cs.backgroundColor, c: cs.color, ic: [ic.width, ic.height], t: label.textContent, lbl: n.getAttribute('aria-label'), tag: n.tagName };
});
check('пилюля 24 px, отступы 0 11, шрифт 13, иконка 14, текст «Запланировать»', pb.h === 24 && pb.pad === '0px 11px' && pb.fs === '13px' && pb.ic.join() === '14,14' && pb.t === 'Запланировать' && pb.rad !== '0px', pb);
check('фон --lane, текст --ink-2', pb.bg === (await tokenBg(page, '--lane')) && pb.c === (await tokenColor(page, '--ink-2')), pb);
await page.hover(plan(A.id, t1.id));
check('при наведении на кнопку текст --ink', (await settled(page, plan(A.id, t1.id), 'color')) === (await tokenColor(page, '--ink')));
await page.mouse.move(5, 5);
await page.focus(plan(A.id, t2.id));
check('при фокусе кнопка видна', (await settled(page, plan(A.id, t2.id), 'opacity')) === '1');
await page.evaluate(() => document.activeElement.blur());
const order = await page.locator(trow(A.id, t2.id)).evaluate((r) => {
  const left = (sel) => r.querySelector(sel)?.getBoundingClientRect();
  const link = left('.ptree__link');
  const flag = left('[data-tree-flag]');
  const plan = left('[data-tree-plan]');
  return { link: link.right, flag: [flag.left, flag.right], plan: plan.left, gap: plan.left - flag.right };
});
check('порядок: название, метка, затем «Запланировать» (зазор 8 px, как между меткой и сигналами)', order.link <= order.flag[0] + 0.5 && order.flag[1] <= order.plan + 0.5 && Math.abs(order.gap - 8) <= 1, order);
const lateTask = await node(dirA.id, `Просроченная ${uw}`, { status: 'in_progress', due_on: add(today, -2), flag: 'urgent' });
await open(page);
await expand(page, A.id);
const sig = await page.locator(trow(A.id, lateTask.id)).evaluate((r) => {
  const plan = r.querySelector('[data-tree-plan]').getBoundingClientRect();
  const due = r.querySelector('.due').getBoundingClientRect();
  const flag = r.querySelector('[data-tree-flag]').getBoundingClientRect();
  return { flag: flag.right, due: [due.left, due.right], plan: plan.left };
});
check('после метки и сигнала «просрочено»: метка → сигнал → «Запланировать»', sig.flag <= sig.due[0] + 0.5 && sig.due[1] <= sig.plan + 0.5, sig);
await expand(page, B.id);

console.log('Окно планирования');
await page.evaluate(() => {
  window.__marker = 'same-page';
  window.__events = [];
  document.addEventListener('office:blocks', (e) => window.__events.push(e.detail?.source ?? ''));
});
await page.hover(trow(A.id, t2.id));
await page.click(plan(A.id, t2.id));
await page.waitForSelector('dialog.dialog--plan[open]');
const dlg = page.locator('dialog.dialog--plan');
const still = (pg) => pg.evaluate(() => Promise.all(document.querySelector('dialog.dialog--plan').getAnimations().map((a) => a.finished.catch(() => {}))));
await still(page);
const dm = await dlg.evaluate((d) => {
  const cs = getComputedStyle(d);
  const r = d.getBoundingClientRect();
  const fields = [...d.querySelectorAll('.plan__row .field')].filter((f) => f.offsetParent).map((f) => f.querySelector('.field__label').textContent);
  return {
    w: Math.round(r.width), rad: cs.borderTopLeftRadius, bg: cs.backgroundColor, pj: d.querySelector('.plan__pj').textContent, tt: d.querySelector('.plan__tt').textContent,
    ttFs: getComputedStyle(d.querySelector('.plan__tt')).fontSize, ttFw: getComputedStyle(d.querySelector('.plan__tt')).fontWeight, pjFs: getComputedStyle(d.querySelector('.plan__pj')).fontSize,
    sec: d.querySelector('.plan__sec').textContent, secFs: getComputedStyle(d.querySelector('.plan__sec')).fontSize,
    seg: [...d.querySelectorAll('.plan__seg .btn')].map((b) => [b.textContent, b.getAttribute('aria-pressed'), Math.round(b.getBoundingClientRect().height)]),
    fields, inputH: Math.round(d.querySelector('.plan__row .input').getBoundingClientRect().height), inputBg: getComputedStyle(d.querySelector('.plan__row .input')).backgroundColor,
    inputRad: getComputedStyle(d.querySelector('.plan__row .input')).borderTopLeftRadius, inputFs: getComputedStyle(d.querySelector('.plan__row .input')).fontSize,
    foot: [...d.querySelectorAll('.dialog__foot .btn')].map((b) => [b.textContent, Math.round(b.getBoundingClientRect().height)]),
    repeat: [...d.querySelectorAll('.field__label')].some((l) => l.textContent === 'Повтор' && l.offsetParent),
    aria: d.getAttribute('aria-label'),
  };
});
check('окно: 480 px, радиус 20, фон --surface', dm.w === 480 && dm.rad === '20px' && dm.bg === (await tokenBg(page, '--surface')), dm);
check('шапка: проект 13 px, задача 20 px / 500, «Когда» 12 px', dm.pj.startsWith('План А') && dm.pjFs === '13px' && dm.tt.startsWith('С оценкой') && dm.ttFs === '20px' && dm.ttFw === '500' && dm.sec === 'Когда' && dm.secFs === '12px', dm);
check('переключатель «Один день / Несколько дней», кнопки 40 px, выбран «Один день»', dm.seg.map((b) => b[0]).join('|') === 'Один день|Несколько дней' && dm.seg[0][1] === 'true' && dm.seg.every((b) => b[2] === 40), dm.seg);
check('поля в ряд: «День», «Начало», «Длительность»; отдельно «Повтор»', dm.fields.join('|') === 'День|Начало|Длительность' && dm.repeat, dm.fields);
check('поле 46 px, радиус 12, 15 px, фон --lane', dm.inputH === 46 && dm.inputRad === '12px' && dm.inputFs === '15px' && dm.inputBg === (await tokenBg(page, '--lane')), dm);
check('кнопки «Отмена» и «Запланировать» по 40 px', dm.foot.map((f) => f[0]).join('|') === 'Отмена|Запланировать' && dm.foot.every((f) => f[1] === 40), dm.foot);
const dv = await dlg.evaluate((d) => ({ day: d.querySelector('input[name=day]').value, dur: d.querySelector('select[name=duration]').value, start: d.querySelector('input[name=start]').value }));
check('день по умолчанию — сегодня, длительность — остаток оценки (2 ч = 120 мин)', dv.day === today && dv.dur === '120', dv);
const noMove = await page.evaluate(() => getComputedStyle(document.querySelector('dialog.dialog--plan'), '::backdrop').backgroundColor);
check('затемнение страницы полупрозрачное (42 % от --shade)', /\/ 0\.42\)|,\s*0\.42\)/.test(noMove), noMove);
await page.keyboard.press('Escape');
check('Esc закрывает окно, блок не создан', await until(async () => (await dlg.count()) === 0) && (await blocksOf(t2.id)).blocks.length === 0);
await page.click(plan(A.id, t5.id));
await page.waitForSelector('dialog.dialog--plan[open]');
await page.click('dialog.dialog--plan .dialog__foot .btn:has-text("Отмена")');
check('«Отмена» закрывает окно, блок не создан', await until(async () => (await dlg.count()) === 0) && (await blocksOf(t5.id)).blocks.length === 0);

console.log('Один день');
await page.hover(trow(A.id, t2.id));
await page.click(plan(A.id, t2.id));
await page.waitForSelector('dialog.dialog--plan[open]');
await dlg.locator('input[name=day]').fill(add(today, 1));
await dlg.locator('input[name=start]').fill('10:30');
await dlg.locator('button:has-text("Запланировать")').last().click();
check('окно закрылось', await until(async () => (await dlg.count()) === 0));
const toastText = await page.locator('.toast').first().textContent();
check('тост «Запланировано: …»', /^Запланировано: /.test(toastText ?? ''), toastText);
const b2 = (await blocksOf(t2.id)).blocks;
check('на сервере блок: задача, день, 10:30, 2 ч', b2.length === 1 && b2[0].day === add(today, 1) && b2[0].start_min === 630 && b2[0].duration_min === 120, b2);
const cal = (await s.api(`/calendar?from=${add(today, 1)}&to=${add(today, 1)}`)).data;
check('блок виден в календаре на этот день', JSON.stringify(cal).includes(`"node_id":${t2.id}`) || JSON.stringify(cal).includes(`\\"id\\":${t2.id}`) || JSON.stringify(cal).includes(`Подзадача`) || JSON.stringify(cal).includes(`С оценкой`), Object.keys(cal));
check('событие обновления календаря отправлено, страница не перезагружалась', await page.evaluate(() => window.__marker === 'same-page' && window.__events.includes('projects')), await page.evaluate(() => window.__events));
const bt2 = await blocksOf(t2.id);
check('остаток оценки ушёл в блок: на сервере распределено 2 ч из 2 ч', bt2.estimate_min - bt2.planned_min <= 0, [bt2.estimate_min, bt2.planned_min]);

console.log('«В календаре» вместо «Запланировать» (№ 880)');
const link = (pj, id) => `${trow(pj, id)} > [data-plan-link]`;
await page.mouse.move(5, 5);
await until(async () => (await page.locator(link(A.id, t2.id)).isVisible()));
const lk = await page.locator(link(A.id, t2.id)).evaluate((n) => {
  const cs = getComputedStyle(n);
  const btn = n.parentElement.querySelector('[data-tree-plan]');
  return { tag: n.tagName, href: n.getAttribute('href'), h: n.getBoundingClientRect().height, pad: cs.padding, op: cs.opacity, bg: cs.backgroundColor, c: cs.color, t: n.querySelector('.ptree__plan-t').textContent, d: n.querySelector('.ptree__plan-d').textContent, aria: n.getAttribute('aria-label'), title: n.title, btnHidden: btn.hidden, btnShown: btn.offsetParent !== null, x: n.getBoundingClientRect().left };
});
check('задача в календаре: ссылка на календарь, кнопки нет', lk.tag === 'A' && lk.href.endsWith('/calendar/') && lk.btnHidden && !lk.btnShown, lk);
check('ссылка видна без наведения, 24 px, отступы 0 11, фон --flag-fill, текст --ink', lk.op === '1' && lk.h === 24 && lk.pad === '0px 11px' && lk.bg === (await tokenBg(page, '--flag-fill')) && lk.c === (await tokenColor(page, '--ink')), lk);
check('текст «В календаре» и ближайший день', lk.t === 'В календаре' && lk.d === `· ${shortDay(add(today, 1))}`, [lk.t, lk.d]);
check('aria-label и title отражают состояние', lk.aria === `В календаре: «С оценкой ${uw}», ${shortDay(add(today, 1))}. Открыть календарь` && lk.title === `В календаре · ${shortDay(add(today, 1))}`, [lk.aria, lk.title]);
const place = await page.evaluate(([a, id]) => {
  const r = document.querySelector(`#pjs .pj[data-id="${a}"] .ptree__task[data-id="${id}"] > .ptree__row`);
  return { last: r.lastElementChild?.matches('[data-plan-link]') ?? false };
}, [A.id, t2.id]);
check('ссылка стоит в конце строки на месте кнопки', place.last, place);
await page.hover(link(A.id, t2.id));
check('при наведении на ссылку меняются фон и цвет, без сдвига', (await settled(page, link(A.id, t2.id), 'background-color')) === (await tokenBg(page, '--flag-fill-h')));
await page.mouse.move(5, 5);
check('у задачи не в календаре остаётся кнопка «Запланировать» по наведению', (await settled(page, plan(A.id, t1.id), 'opacity')) === '0' && (await page.locator(link(A.id, t1.id)).isHidden()));
// Блок убран в календаре (другая вкладка): после события страница снова показывает «Запланировать».
const calBlocks = (await blocksOf(t2.id)).blocks;
await s.api(`/blocks/${calBlocks[0].id}`, { method: 'DELETE' });
await page.evaluate(() => document.dispatchEvent(new CustomEvent('office:blocks', { detail: { source: 'calendar' } })));
check('блок убран — ссылка исчезла, кнопка вернулась', await until(async () => (await page.locator(link(A.id, t2.id)).isHidden()) && (await page.locator(plan(A.id, t2.id)).count()) === 1 && await page.locator(plan(A.id, t2.id)).evaluate((n) => !n.hidden)));

console.log('Подзадача');
await page.hover(trow(A.id, sub1.id));
await page.click(plan(A.id, sub1.id));
await page.waitForSelector('dialog.dialog--plan[open]');
const subTitle = await dlg.locator('.plan__tt').textContent();
check('окно подзадачи: её название в шапке', subTitle.startsWith('Подзадача'), subTitle);
await dlg.locator('input[name=start]').fill('12:00');
await dlg.locator('select[name=duration]').selectOption('60');
await dlg.locator('button:has-text("Запланировать")').last().click();
check('блок подзадачи создан на сервере', await until(async () => (await blocksOf(sub1.id)).blocks.some((b) => b.day === today && b.start_min === 720 && b.duration_min === 60)));

console.log('Несколько дней и повтор');
await page.hover(trow(A.id, t4.id));
await page.click(plan(A.id, t4.id));
await page.waitForSelector('dialog.dialog--plan[open]');
await dlg.locator('.plan__seg .btn:has-text("Несколько дней")').click();
const many = await dlg.evaluate((d) => ({
  vis: [...d.querySelectorAll('.plan__row .field')].filter((f) => f.offsetParent).map((f) => f.querySelector('.field__label').textContent),
  pressed: [...d.querySelectorAll('.plan__seg .btn')].map((b) => b.getAttribute('aria-pressed')).join(),
  repeat: [...d.querySelectorAll('.field__label')].some((l) => l.textContent === 'Повтор' && l.offsetParent),
}));
check('«Несколько дней»: поля «День» и «По какой день», без времени и повтора', many.vis.join('|') === 'День|По какой день' && many.pressed === 'false,true' && !many.repeat, many);
await dlg.locator('button:has-text("Запланировать")').last().click();
check('без «По какой день» окно не закрывается и подсказывает', (await dlg.count()) === 1 && /По какой день/.test(await dlg.locator('.form-msg').textContent()));
await dlg.locator('input[name=day]').fill(add(today, 3));
await dlg.locator('input[name=day_end]').fill(add(today, 5));
await dlg.locator('button:has-text("Запланировать")').last().click();
check('блок на несколько дней создан', await until(async () => (await blocksOf(t4.id)).blocks.some((b) => b.day === add(today, 3) && b.day_end === add(today, 5))));
await page.hover(trow(A.id, t3.id));
await page.click(plan(A.id, t3.id));
await page.waitForSelector('dialog.dialog--plan[open]');
await dlg.locator('select[name=repeat_kind]').selectOption('daily');
check('повтор «Каждый день»: поле «Повторять до» показано', await dlg.locator('input[name=repeat_until]').isVisible());
await dlg.locator('input[name=repeat_until]').fill(add(today, 6));
await dlg.locator('input[name=start]').fill('09:00');
await dlg.locator('button:has-text("Запланировать")').last().click();
check('серия повтора создана по существующим правилам', await until(async () => (await blocksOf(t3.id)).blocks.some((b) => b.repeat_kind === 'daily' && b.repeat_until === add(today, 6) && b.start_min === 540)));
const evtCount = () => page.evaluate(() => window.__events.filter((e) => e === 'projects').length);
check('на каждое планирование — событие обновления календаря', await until(async () => (await evtCount()) >= 4), await evtCount());

console.log('Клиент');
const cctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const cp = await cctx.newPage();
watch(cp);
await login(cp, clogin, cpass);
await open(cp, '/');
await cp.click(`.pj[data-id="${A.id}"] [data-tree-toggle]`).catch(() => {});
await cp.waitForTimeout(800);
const clientHtml = await cp.content();
check('клиент: «Запланировать», кнопок метки и метки проекта нет', !/data-tree-plan|data-tree-flag|data-flag-btn|Запланировать/.test(clientHtml));
const cr = await new Session().login(clogin, cpass);
const cres = await cr.api(`/nodes/${t1.id}`, { method: 'PATCH', body: { flag: 'urgent' } });
check('клиенту поставить метку нельзя (403)', cres.status === 403, cres.status);
const cres2 = await cr.api('/blocks', { method: 'POST', body: { node_id: t1.id, day: today } });
check('клиенту создать блок нельзя (403)', cres2.status === 403, cres2.status);
const cproj = await cr.api(`/projects/${A.id}/tree`);
check('клиенту метка проекта не приходит', !cproj.data?.project || cproj.data.project.flag === null || cproj.data.project.flag === undefined, cproj.data?.project?.flag);
await cctx.close();

console.log('Темы и ширины');
const names = { light: 'светлая', dark: 'тёмная', cold: 'холодная' };
for (const theme of ['light', 'dark', 'cold']) {
  await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  for (const w of [1440, 1920]) {
    await page.setViewportSize({ width: w, height: 1000 });
    await open(page);
    await expand(page, A.id);
    await page.hover(trow(A.id, t1.id));
    const m = await page.evaluate(async ([a, tk]) => {
      const rowEl = document.querySelector(`#pjs .pj[data-id="${a}"] .ptree__task[data-id="${tk}"] > .ptree__row`);
      const btn = rowEl.querySelector('[data-tree-plan]');
      await Promise.all(btn.getAnimations().map((x) => x.finished.catch(() => {})));
      const probe = document.querySelector('[data-projects]');
      const col = (prop, v) => { const p = document.createElement('i'); p.style[prop] = `var(${v})`; probe.append(p); const out = getComputedStyle(p)[prop]; p.remove(); return out; };
      const cs = getComputedStyle(btn);
      const frame = ['.crumbs', 'h1', '.navg'].map((q) => Math.round(document.querySelector(q).getBoundingClientRect().top * 10) / 10);
      return { op: cs.opacity, bg: cs.backgroundColor === col('backgroundColor', '--lane'), c: cs.color === col('color', '--ink-2'), h: rowEl.getBoundingClientRect().height, frame, sx: document.documentElement.scrollWidth <= innerWidth };
    }, [A.id, t1.id]);
    check(`${names[theme]} ${w}: «Запланировать» видна при наведении, фон --lane, строка 32, каркас 20/75.3/130, без прокрутки вбок`, m.op === '1' && m.bg && m.c && m.h === 32 && m.sx && m.frame.every((v, i) => Math.abs(v - [20, 75.3, 130][i]) < 0.6), m);
    await page.screenshot({ path: `${SHOTS}/projects3-${theme}-${w}.png`, clip: { x: 0, y: 0, width: w, height: 800 } });
    await page.mouse.move(5, 5);
    const lm = await page.locator(link(A.id, t4.id)).evaluate((n) => ({ op: getComputedStyle(n).opacity, bg: getComputedStyle(n).backgroundColor, h: n.getBoundingClientRect().height, tx: n.getBoundingClientRect().right <= innerWidth }));
    check(`${names[theme]} ${w}: «В календаре» видна без наведения, фон --flag-fill, 24 px`, lm.op === '1' && lm.bg === (await tokenBg(page, '--flag-fill')) && lm.h === 24 && lm.tx, lm);
    if (w === 1440) {
      await page.click(plan(A.id, t1.id));
      await page.waitForSelector('dialog.dialog--plan[open]');
      await still(page);
      const dd = await page.evaluate(() => {
        const d = document.querySelector('dialog.dialog--plan');
        const probe = document.querySelector('[data-projects]');
        const col = (prop, v) => { const p = document.createElement('i'); p.style[prop] = `var(${v})`; probe.append(p); const out = getComputedStyle(p)[prop]; p.remove(); return out; };
        const cs = getComputedStyle(d);
        const prim = getComputedStyle(d.querySelector('.dialog__foot .btn--primary'));
        const seg = getComputedStyle(d.querySelector('.plan__seg'));
        const act = getComputedStyle(d.querySelector('.plan__seg .btn[aria-pressed="true"]'));
        return {
          bg: cs.backgroundColor === col('backgroundColor', '--surface'), prim: prim.backgroundColor === col('backgroundColor', '--solid') && prim.color === col('color', '--on-solid'),
          seg: seg.backgroundColor === col('backgroundColor', '--lane'), act: act.backgroundColor === col('backgroundColor', '--surface'),
          fit: d.getBoundingClientRect().right <= innerWidth && d.scrollWidth <= d.clientWidth + 1,
        };
      });
      check(`${names[theme]} 1440: окно планирования на токенах (фон, переключатель, кнопка), в экране`, dd.bg && dd.prim && dd.seg && dd.act && dd.fit, dd);
      await page.screenshot({ path: `${SHOTS}/projects3-${theme}-dialog.png` });
      await page.keyboard.press('Escape');
    }
  }
}

console.log('Телефон 390');
const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await mctx.addInitScript(() => localStorage.setItem('office-pj-view', 'list'));
const mp = await mctx.newPage();
watch(mp);
await login(mp);
for (const theme of ['light', 'dark', 'cold']) {
  await mctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  await open(mp);
  await expand(mp, A.id);
  const m = await mp.evaluate(([a, tk]) => {
    const r = document.querySelector(`#pjs .pj[data-id="${a}"] .ptree__task[data-id="${tk}"] > .ptree__row`);
    const plan = r.querySelector('[data-tree-plan]');
    const pr = plan.getBoundingClientRect();
    const cs = getComputedStyle(plan);
    const fl = r.querySelector('[data-tree-flag]').getBoundingClientRect();
    return { h: r.getBoundingClientRect().height, op: cs.opacity, w: pr.width, ph: pr.height, inside: pr.right <= innerWidth + 0.5 && pr.left >= 0, text: getComputedStyle(plan.querySelector('.ptree__plan-t')).display, flagW: fl.width, sx: document.documentElement.scrollWidth <= innerWidth };
  }, [A.id, t1.id]);
  check(`${names[theme]} 390: строка 42, «Запланировать» всегда видна иконкой 32 × 32 у правого края, метка — «+», без прокрутки вбок`, m.h === 42 && m.op === '1' && m.w === 32 && m.ph === 32 && m.inside && m.text === 'none' && m.flagW >= 22 && m.sx, m);
  const mlk = await mp.locator(link(A.id, t4.id)).evaluate((n) => { const r = n.getBoundingClientRect(); return { op: getComputedStyle(n).opacity, bg: getComputedStyle(n).backgroundColor, w: r.width, h: r.height, inside: r.right <= innerWidth + 0.5, t: getComputedStyle(n.querySelector('.ptree__plan-t')).display, d: getComputedStyle(n.querySelector('.ptree__plan-d')).display }; });
  check(`${names[theme]} 390: «В календаре» — иконка 32 × 32 на --flag-fill, всегда видна, текста нет`, mlk.op === '1' && mlk.bg === (await tokenBg(mp, '--flag-fill')) && mlk.w === 32 && mlk.h === 32 && mlk.inside && mlk.t === 'none' && mlk.d === 'none', mlk);
  await mp.click(plan(A.id, t1.id));
  await mp.waitForSelector('dialog.dialog--plan[open]');
  await still(mp);
  const dm2 = await mp.evaluate(() => {
    const d = document.querySelector('dialog.dialog--plan');
    const r = d.getBoundingClientRect();
    return { l: r.left, r: r.right, fit: d.scrollWidth <= d.clientWidth + 1, vis: [...d.querySelectorAll('.plan__row .field')].filter((f) => f.offsetParent).length, sx: document.documentElement.scrollWidth <= innerWidth };
  });
  check(`${names[theme]} 390: окно планирования в экране без горизонтальной прокрутки`, dm2.l >= 0 && dm2.r <= 390 && dm2.fit && dm2.vis === 3 && dm2.sx, dm2);
  await mp.screenshot({ path: `${SHOTS}/projects3-${theme}-390-dialog.png` });
  await mp.keyboard.press('Escape');
  await mp.screenshot({ path: `${SHOTS}/projects3-${theme}-390.png`, fullPage: true });
}
await mctx.close();

check('ошибок в консоли и на страницах нет', errors.length === 0, errors.slice(0, 3));
await browser.close();
for (const id of made) await s.api(`/nodes/${id}/archive`, { method: 'POST' });
void stat;
summary();
