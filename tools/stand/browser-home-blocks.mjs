// Сценарий в headless Chrome: шаг «Главная, часть 2». Блок «На сегодня» (без времени строками, ось времени, параллельные дела
// колонками, полоса плотности, легенда, отметка «Сделано», ссылки) и блок «Проекты» (группы по статусам, свёртка с памятью
// браузера, значки, полоса готовности), раскладка `1.5fr 1fr`, телефон 390, три темы × 1440, 1920, 390, движения при наведении
// нет, консоль. Нужен клиент mariadb на порту 3307. Запуск: node tools/stand/browser-home-blocks.mjs
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

process.on('uncaughtException', (e) => {
  console.log(`  FAIL сценарий оборвался → ${String(e).slice(0, 1200)}`);
  process.exit(1);
});

const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', '--default-character-set=utf8mb4', 'office', '-N', '-e', q], { encoding: 'utf8' }).trim();
const { chromium } = loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const today = (await s.api('/calendar/today')).data.today;
const add = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const clean = () => sql(`delete from wp_office_blocks where is_done = 0 and coalesce(day_end, day) < '${today}'; delete from wp_office_blocks where day = '${today}' or day_end = '${today}'; update wp_office_nodes set due_on = null where due_on <= '${today}'; update wp_office_plan_items set due_on = null where due_on <= '${today}'`);
await s.api('/settings', { method: 'PATCH', body: { calendar: { limits_min: [360, 360, 360, 360, 360, 360, 360], reserve_min: 0 } } });
clean();

const G = (await s.api('/groups')).data[0].id;
const proj = async (title, color) => {
  const p = (await s.api('/projects', { method: 'POST', body: { title: `${title} ${uw}`, group_id: G } })).data;
  if (color) await s.api(`/nodes/${p.id}`, { method: 'PATCH', body: { color } });
  await s.api(`/nodes/${p.id}`, { method: 'PATCH', body: { tabs: { talk: true } } });
  const dir = (await s.api(`/projects/${p.id}/tree`)).data.directions[0];
  return { ...p, dir };
};
const task = async (P, title, patch) => {
  const n = (await s.api('/nodes', { method: 'POST', body: { parent_id: P.dir.id, title } })).data;
  if (patch) await s.api(`/nodes/${n.id}`, { method: 'PATCH', body: patch });
  return n;
};
const blk = async (node, body) => (await s.api('/blocks', { method: 'POST', body: { node_id: node.id, ...body } })).data;

// Проекты: по одному на статус, у «Дедлайн» просрочка и сообщение клиента, плюс «Готово» и архивный.
const D1 = await proj('Дедлайн А', 'deadline');
const D2 = await proj('Дедлайн Б', 'deadline');
const W1 = await proj('Работа А', 'in_progress');
const W2 = await proj('Работа Б с очень длинным названием, которое не помещается в одну строку блока и должно обрезаться многоточием', 'in_progress');
const Q1 = await proj('Очередь А', 'queued');
const Z1 = await proj('Пауза А', 'paused');
const N1 = await proj('Без статуса А', 'none');
const F1 = await proj('Готов А', 'done');
const A1 = await proj('Архивный А', 'in_progress');
await s.api(`/nodes/${A1.id}/archive`, { method: 'POST' });

const tD = await task(D1, `Срок вышел ${uw}`, { due_on: add(today, -3) });
await task(D1, `Вторая ${uw}`, { status: 'done' });
await task(D2, `Задача Б ${uw}`);
const tW = await task(W1, `Работа задача ${uw}`, { status: 'in_progress' });
await task(W1, `Работа готово ${uw}`, { status: 'done' });
await task(W1, `Работа готово 2 ${uw}`, { status: 'done' });
await task(W1, `Работа ещё ${uw}`);
await task(W2, `Длинный ${uw}`);
await task(Q1, `Очередь ${uw}`);
const clogin = `hb${stamp.slice(-7)}`;
const cpass = `Pw-${stamp}-ok`;
await s.api('/clients', { method: 'POST', body: { login: clogin, email: `${clogin}@example.com`, name: 'Клиент', password: cpass, projects: [D1.id, W1.id] } });
const c = await new Session().login(clogin, cpass);
await c.api(`/nodes/${tD.id}/comments`, { method: 'POST', body: { content_html: '<p>Вопрос клиента</p>' } });
await c.api(`/nodes/${tW.id}/comments`, { method: 'POST', body: { content_html: '<p>Ещё вопрос</p>' } });
await c.api(`/nodes/${tW.id}/comments`, { method: 'POST', body: { content_html: '<p>И ещё</p>' } });

// «На сегодня»: пример из макета — без времени три дела, пять дел по времени: три пересекаются (10:00–11:30, 10:30–12:30, 11:00–12:00), два в 14:00–16:00 и 15:00–16:00.
const tl = {
  loose1: await task(D2, `Без времени важное ${uw}`, { flag: 'urgent' }),
  loose2: await task(W1, `Без времени сделано ${uw}`),
  loose3: await task(W1, `Без времени повтор ${uw}`),
  a: await task(D1, `Страница контактов ${uw}`),
  b: await task(W1, `Согласование макетов с клиентом ${uw}`),
  c: await task(W1, `Статья про сетки ${uw}`),
  d: await task(W1, `Презентация для клиента ${uw}`),
  e: await task(D2, `Созвон с бухгалтером ${uw}`),
};
const bl = {
  loose1: await blk(tl.loose1, { day: today }),
  loose2: await blk(tl.loose2, { day: today }),
  loose3: await blk(tl.loose3, { day: today, repeat_kind: 'daily' }),
  a: await blk(tl.a, { day: today, start_min: 600, duration_min: 90 }),
  b: await blk(tl.b, { day: today, start_min: 630, duration_min: 120 }),
  c: await blk(tl.c, { day: today, start_min: 660, duration_min: 60 }),
  d: await blk(tl.d, { day: today, start_min: 840, duration_min: 120 }),
  e: await blk(tl.e, { day: today, start_min: 900, duration_min: 60 }),
};
await s.api(`/blocks/${bl.loose2.id}/done`, { method: 'POST', body: { done: true, finish: false } });
await s.api(`/blocks/${bl.a.id}/done`, { method: 'POST', body: { done: true, finish: false } });

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !/status of 409|net::ERR_FAILED/.test(m.text())) errors.push(m.text()); });
await page.goto(`${BASE}/wp-login.php`);
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await Promise.all([page.waitForURL((u) => !u.pathname.includes('wp-login')), page.click('#wp-submit')]);
await page.waitForLoadState('networkidle');
const theme = (name) => ctx.addCookies([{ name: 'office_theme', value: name, url: BASE }]);
const open = async () => { await page.goto(`${BASE}/`); await page.waitForLoadState('networkidle'); await page.waitForSelector('[data-home-td-list] .htl__ax'); await page.waitForTimeout(300); };
const tokenOf = (prop) => (name) => page.evaluate(([n, p]) => { const e = document.createElement('i'); e.style[p] = `var(${n})`; document.body.append(e); const c = getComputedStyle(e)[p]; e.remove(); return c; }, [name, prop]);
const token = tokenOf('color');
const tokenBg = tokenOf('backgroundColor');
const near = (a, b, d = 1.5) => Math.abs(a - b) <= d;
const text = (sel) => page.$eval(sel, (e) => e.innerText.replace(/\s+/g, ' ').trim());
const evOf = (b) => page.locator(`.hev[data-home-block="${b.id}"]`);
const evBox = (b) => page.$eval(`.hev[data-home-block="${b.id}"]`, (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });

console.log('«На сегодня», 1440, светлая');
await theme('light');
await open();
const head = await page.evaluate(() => {
  const card = document.querySelector('.hcard--td');
  const h2 = card.querySelector('h2');
  const btn = card.querySelector('.hcard__cal');
  const cs = (e) => getComputedStyle(e);
  return {
    title: h2.textContent, fs: cs(h2).fontSize, fw: cs(h2).fontWeight, counter: card.querySelector('[data-home-td-n]').textContent, counterC: cs(card.querySelector('[data-home-td-n]')).color,
    btn: btn.textContent.trim(), href: btn.getAttribute('href'), h: btn.getBoundingClientRect().height, bfs: cs(btn).fontSize, bbg: cs(btn).backgroundColor, bc: cs(btn).color, bi: btn.querySelector('svg').getBoundingClientRect().width,
    pad: cs(card).padding, radius: cs(card).borderRadius, shadow: cs(card).boxShadow !== 'none', gap: cs(card).rowGap,
  };
});
check('шапка: «На сегодня» 19 px / 600, «2 из 8 сделано», кнопка «Открыть календарь» ведёт в /calendar/', head.title === 'На сегодня' && head.fs === '19px' && head.fw === '600' && head.counter === '2 из 8 сделано' && head.btn === 'Открыть календарь' && head.href.endsWith('/calendar/'), head);
check('кнопка-таблетка 34 px, 14,5 px, иконка 18 px, фон --accent-bg, текст --accent', head.h === 34 && head.bfs === '14.5px' && head.bi === 18 && head.bbg === (await tokenBg('--accent-bg')) && head.bc === (await token('--accent')), head);
check('карточка: padding 10 12 12, радиус 20, тень, зазор 8', head.pad === '10px 12px 12px' && head.radius === '20px' && head.shadow && head.gap === '8px', head);

const loose = await page.evaluate(() => [...document.querySelectorAll('.hnt')].map((r) => ({ t: r.querySelector('.hnt__t').textContent, right: r.querySelector('.hnt__r').textContent.trim(), done: r.classList.contains('hnt--done'), h: r.getBoundingClientRect().height, bg: getComputedStyle(r).backgroundColor, fs: getComputedStyle(r).fontSize, strike: getComputedStyle(r.querySelector('.hnt__t')).textDecorationLine, color: getComputedStyle(r.querySelector('.hnt__t')).color, href: r.querySelector('.hnt__t').getAttribute('href'), dot: r.querySelector('.st-dot').dataset.status, btn: !!r.querySelector('button[data-block-done]') })));
const hdr = await page.$eval('.htl__nt h3', (e) => e.textContent);
check('«Без времени»: подзаголовок и три строки (сделанная, повтор, с меткой)', hdr === 'Без времени' && loose.length === 3, loose.map((r) => [r.t, r.right]));
const lf = loose.find((r) => r.t.startsWith('Без времени важное'));
const ld = loose.find((r) => r.t.startsWith('Без времени сделано'));
const lr = loose.find((r) => r.t.startsWith('Без времени повтор'));
check('строка 30 px, 14,5 px; фон --lane, а у дела с меткой «Важное и срочное» --flag-fill (№ 874); справа метка или повтор «каждый день»', loose.every((r) => r.h === 30 && r.fs === '14.5px') && lf.bg === (await tokenBg('--flag-fill')) && ld.bg === (await tokenBg('--lane')) && lr.bg === ld.bg && /Важное и срочное/.test(lf.right) && /каждый день/.test(lr.right), loose);
check('выполненная строка: серый цвет --ink-3, зачёркнута, точка «сделано»; остальные не зачёркнуты', ld.done && ld.strike === 'line-through' && ld.color === (await token('--ink-3')) && ld.dot === 'done' && !lf.done && lf.strike === 'none', ld);
check('название — ссылка на задачу, точка — кнопка «Сделано»', loose.every((r) => /\/(project|task)|\?/.test(r.href) && r.btn), loose.map((r) => r.href));

const ax = await page.evaluate(() => {
  const q = (s) => document.querySelector(s);
  const hl = [...document.querySelectorAll('.htl__hl')].map((e) => ({ t: e.textContent, top: parseFloat(e.style.top), fs: getComputedStyle(e).fontSize, w: e.getBoundingClientRect().width }));
  const ev = q('.htl__ev').getBoundingClientRect();
  const ax = q('.htl__ax').getBoundingClientRect();
  const hr = q('.htl__hr');
  return { hl, h: ax.height, evLeft: ev.left - ax.left, evRight: ax.right - ev.right, evW: ev.width, hrLeft: hr.getBoundingClientRect().left - ax.left, hrBorder: getComputedStyle(hr).borderTopColor, labelC: getComputedStyle(q('.htl__hl')).color, dnW: q('.htl__dn').getBoundingClientRect().width };
});
check('ось 10:00–17:00, 50 px на час (высота 350), подписи 12,5 px', ax.hl.map((x) => x.t).join(' ') === '10:00 11:00 12:00 13:00 14:00 15:00 16:00 17:00' && ax.hl.every((x, i) => x.top === i * 50 && x.fs === '12.5px') && near(ax.h, 350, 0.5), ax);
check('лента: слева 54 px, справа 18 px, полоса плотности 8 px; линии --grid, подписи --ink-3', ax.evLeft === 54 && ax.evRight === 18 && ax.dnW === 8 && ax.hrLeft === 54 && ax.hrBorder === (await token('--grid')) && ax.labelC === (await token('--ink-3')), ax);

const bx = Object.fromEntries(await Promise.all(Object.entries(bl).filter(([k]) => ['a', 'b', 'c', 'd', 'e'].includes(k)).map(async ([k, b]) => [k, await evBox(b)])));
const axTop = await page.$eval('.htl__ax', (e) => e.getBoundingClientRect().top);
check('дела по времени и длительности: верх и высота (10:00–11:30 → 1 / 73 px; 10:30–12:30 → 26 / 98; 11:00–12:00 → 51 / 48)', near(bx.a.y - axTop, 1, 0.6) && near(bx.a.h, 73, 0.6) && near(bx.b.y - axTop, 26, 0.6) && near(bx.b.h, 98, 0.6) && near(bx.c.y - axTop, 51, 0.6) && near(bx.c.h, 48, 0.6), bx);
check('14:00–16:00 → 201 / 98, 15:00–16:00 → 251 / 48', near(bx.d.y - axTop, 201, 0.6) && near(bx.d.h, 98, 0.6) && near(bx.e.y - axTop, 251, 0.6) && near(bx.e.h, 48, 0.6), bx);
const W = ax.evW;
check('параллельные: три дела стоят колонками и делят ширину ленты поровну (W/3 − 3 px)', near(bx.a.w, W / 3 - 3) && near(bx.b.w, W / 3 - 3) && near(bx.c.w, W / 3 - 3) && bx.a.x < bx.b.x && bx.b.x < bx.c.x && near(bx.b.x - bx.a.x, W / 3 + 2, 2.5), { W, bx });
check('два параллельных: по половине (W/2 − 3 px), дела внутри одной группы не налезают друг на друга', near(bx.d.w, W / 2 - 3) && near(bx.e.w, W / 2 - 3) && bx.e.x >= bx.d.x + bx.d.w, { W, bx });
check('дело без пересечений занимало бы всю ширину: дела разных групп не делят колонки (первая группа 3, вторая 2)', (await evOf(bl.a).getAttribute('data-col')) === '1/3' && (await evOf(bl.d).getAttribute('data-col')) === '1/2' && (await evOf(bl.e).getAttribute('data-col')) === '2/2');

const evStyle = await page.evaluate(() => [...document.querySelectorAll('.hev')].map((e) => { const cs = getComputedStyle(e); return { done: e.classList.contains('hev--done'), bg: cs.backgroundColor, bd: cs.borderTopColor, c: cs.color, r: cs.borderRadius, pad: cs.padding, fs: cs.fontSize, m: e.querySelector('.hev__m').textContent.trim(), mfs: getComputedStyle(e.querySelector('.hev__m')).fontSize, t: e.querySelector('.hev__t').textContent, tfs: getComputedStyle(e.querySelector('.hev__t')).fontSize, tfw: getComputedStyle(e.querySelector('.hev__t')).fontWeight, tc: getComputedStyle(e.querySelector('.hev__t')).color, strike: getComputedStyle(e.querySelector('.hev__t')).textDecorationLine, clamp: getComputedStyle(e.querySelector('.hev__t')).webkitLineClamp, dot: e.querySelector('.st-dot').dataset.status, dotw: e.querySelector('.st-dot').getBoundingClientRect().width, href: e.querySelector('a').getAttribute('href'), title: e.title }; }));
const evA = evStyle.find((x) => x.t.startsWith('Страница контактов'));
const evB = evStyle.find((x) => x.t.startsWith('Согласование'));
const evC = evStyle.find((x) => x.t.startsWith('Статья'));
check('дело: фон --task-fill, рамка --task-line, текст --task-ink, радиус 10, padding 4 9, 14,5 px', evB.bg === (await tokenBg('--task-fill')) && evB.bd === (await token('--task-line')) && evB.c === (await token('--task-ink')) && evB.r === '10px' && evB.pad === '4px 9px' && evB.fs === '14.5px', evB);
check('первая строка 12,5 px «10:30–12:30 · проект», вторая 14,5 px / 500, до 2 строк (до одной у часового)', evB.m.startsWith('10:30–12:30 · Работа А') && evB.mfs === '12.5px' && evB.tfs === '14.5px' && evB.tfw === '500' && evB.clamp === '2' && evC.clamp === '1', { evB, evC });
check('выполненное дело приглушено: фон --done-bg, название --ink-3 и зачёркнуто, точка «сделано» 8 px', evA.done && evA.bg === (await tokenBg('--done-bg')) && evA.tc === (await token('--ink-3')) && evA.strike === 'line-through' && evA.dot === 'done' && evA.dotw === 8 && !evB.done && evB.strike === 'none', evA);
check('точки статусов дел: «в работе» и «без статуса» из статуса задачи; подсказка и ссылка на задачу', evStyle.every((x) => /\/(project|task)|\?/.test(x.href) && x.title.includes(x.t)) && evStyle.some((x) => x.dot === 'none') && evStyle.some((x) => x.dot === 'done'), evStyle.map((x) => x.dot));

const dn = await page.evaluate(() => [...document.querySelectorAll('.htl__dn i')].map((i) => ({ cls: i.className, top: parseFloat(i.style.top), h: parseFloat(i.style.height), bg: getComputedStyle(i).backgroundColor })));
check('полоса плотности: сегменты по 30 минут (25 px), цвет по числу одновременных (1: --lane-3, 2: --bar-2, 3: --bar)', dn.length >= 9 && dn.slice(0, 5).map((d) => d.cls).join(',') === 'd1,d2,d3,d2,d1' && dn[0].top === 1 && dn[1].top === 26 && dn.every((d) => d.h === 23) && dn[0].bg === (await tokenBg('--lane-3')) && dn[1].bg === (await tokenBg('--bar-2')) && dn[2].bg === (await tokenBg('--bar')), dn);
const lg = await page.evaluate(() => [...document.querySelectorAll('.htl__lg span')].map((e) => e.textContent.trim()));
check('легенда под лентой: «одно дело», «два одновременно», «три и больше»', lg.join('|') === 'одно дело|два одновременно|три и больше', lg);
await page.screenshot({ path: `${SHOTS}/home-td-light-1440.png` });

console.log('Отметка «Сделано» и ссылки');
const cnt0 = await text('[data-home-td-n]');
await evOf(bl.b).locator('button[data-block-done]').click();
await page.waitForFunction((id) => document.querySelector(`.hev[data-home-block="${id}"] button`)?.getAttribute('aria-pressed') === 'true', bl.b.id, { timeout: 8000 });
const afterDone = await page.evaluate((id) => { const e = document.querySelector(`.hev[data-home-block="${id}"]`); return { cls: e.className, st: getComputedStyle(e.querySelector('.hev__t')).textDecorationLine, n: document.querySelector('[data-home-td-n]').textContent }; }, bl.b.id);
check('нажатие на точку: дело отмечено, зачёркнуто, счётчик вырос (2 → 3 из 8)', cnt0 === '2 из 8 сделано' && /hev--done/.test(afterDone.cls) && afterDone.st === 'line-through' && afterDone.n === '3 из 8 сделано', { cnt0, afterDone });
await evOf(bl.b).locator('button[data-block-done]').click();
await page.waitForFunction((id) => document.querySelector(`.hev[data-home-block="${id}"] button`)?.getAttribute('aria-pressed') === 'false', bl.b.id, { timeout: 8000 });
check('повторное нажатие снимает отметку', (await text('[data-home-td-n]')) === '2 из 8 сделано');
const clickTarget = await evOf(bl.c).locator('a').getAttribute('href');
await Promise.all([page.waitForURL((u) => u.href.startsWith(clickTarget.split('#')[0])), page.mouse.click(...(await (async () => { const b = await evBox(bl.c); return [b.x + b.w - 12, b.y + b.h - 8]; })()))]);
check('клик по пустому месту дела (не по названию) открывает задачу: растянутая ссылка', page.url().startsWith(clickTarget.split('#')[0]), page.url());
await open();

console.log('Наведение: меняется только фон');
const before = await evBox(bl.c);
await page.hover(`.hev[data-home-block="${bl.c.id}"] .hev__t`);
await page.waitForTimeout(400);
const hv = await page.evaluate((id) => { const e = document.querySelector(`.hev[data-home-block="${id}"]`); const r = e.getBoundingClientRect(); return { bg: getComputedStyle(e).backgroundColor, tr: getComputedStyle(e).transform, x: r.x, y: r.y, w: r.width, h: r.height }; }, bl.c.id);
check('дело при наведении: фон --lane-2, без сдвига и масштаба', hv.bg === (await tokenBg('--lane-2')) && hv.tr === 'none' && hv.x === before.x && hv.y === before.y && hv.w === before.w && hv.h === before.h, { hv, before });
await page.mouse.move(5, 5);

console.log('Блок «Проекты», 1440, светлая');
await page.evaluate(() => { try { localStorage.removeItem('office-home-pgroups'); } catch { /* память недоступна */ } });
await open();
const pj = await page.evaluate(() => {
  const card = document.querySelector('.hcard--pj');
  const cs = (e) => getComputedStyle(e);
  const groups = [...card.querySelectorAll('.hgrp')].map((g) => ({ status: g.dataset.status, name: g.querySelector('.hgrp__h').textContent.trim(), open: g.querySelector('.hgrp__h').getAttribute('aria-expanded'), hidden: g.querySelector('ul').hidden, vis: g.querySelector('ul').getBoundingClientRect().height > 0, names: [...g.querySelectorAll('.hp__n')].map((a) => a.textContent), color: cs(g.querySelector('.hgrp__h')).color, fs: cs(g.querySelector('.hgrp__h')).fontSize, fw: cs(g.querySelector('.hgrp__h')).fontWeight, rad: cs(g.querySelector('.hgrp__h')).borderRadius, pad: cs(g.querySelector('.hgrp__h')).padding, chev: g.querySelector('.hgrp__h svg').getBoundingClientRect().width }));
  return { title: card.querySelector('h2').textContent, headText: card.querySelector('.hcard__h').innerText.replace(/\s+/g, ' ').trim(), btn: card.querySelector('.hcard__btn').textContent.trim(), href: card.querySelector('.hcard__btn').getAttribute('href'), groups, all: card.innerText };
});
check('шапка «Проекты» без счётчика, кнопка «Все проекты» ведёт на /projects/', pj.title === 'Проекты' && pj.headText === 'Проекты Все проекты' && pj.btn === 'Все проекты' && pj.href.endsWith('/projects/'), pj.headText);
check('группы по порядку: Дедлайн, В работе, В очереди, Пауза, Без статуса; «Готово» и архива нет', pj.groups.map((g) => g.name).join('|') === 'Дедлайн|В работе|В очереди|Пауза|Без статуса' && !pj.all.includes(`Готов А ${uw}`) && !pj.all.includes(`Архивный А ${uw}`) && !/Готово/.test(pj.groups.map((g) => g.name).join()), pj.groups.map((g) => g.name));
const mine = (g) => g.names.filter((n) => n.includes(uw));
check('в группах свои проекты', mine(pj.groups[0]).length === 2 && mine(pj.groups[1]).length === 2 && mine(pj.groups[2]).length === 1 && mine(pj.groups[3]).length === 1 && mine(pj.groups[4]).length === 1, pj.groups.map(mine));
check('раскрыты только «Дедлайн» и «В работе», остальные свёрнуты', pj.groups.map((g) => g.open).join() === 'true,true,false,false,false' && pj.groups.map((g) => g.vis).join() === 'true,true,false,false,false', pj.groups.map((g) => [g.open, g.vis]));
check('заголовок группы: 14 px / 500, padding 6 4, радиус 10, шеврон 14 px; «Дедлайн» красный (--red), остальные --ink-2', pj.groups.every((g) => g.fs === '14px' && g.fw === '500' && g.pad === '6px 4px' && g.rad === '10px' && g.chev === 14) && pj.groups[0].color === (await token('--red')), pj.groups);
check('цвет заголовков «В работе» и остальных --ink-2', pj.groups.slice(1).every((g) => g.color === pj.groups[1].color) && pj.groups[1].color === (await token('--ink-2')));
check('счётчиков проектов и дат в блоке нет (ни «/», ни «2 проекта», ни дат)', !/\d+\s*\/\s*\d+|проект[аов]?\b.*\d|янв|февр|мар\.|апр|мая|июн|июл|авг|сент|окт|нояб|дек/.test(pj.all.replace(/Просрочено|Новых/g, '')), pj.all.slice(0, 300));

const rows = await page.evaluate((uwx) => [...document.querySelectorAll('.hp')].filter((r) => r.textContent.includes(uwx) && r.getBoundingClientRect().height > 0).map((r) => {
  const cs = (e) => getComputedStyle(e);
  const bar = r.querySelector('.bar');
  return { name: r.querySelector('.hp__n').textContent.slice(0, 20), pad: cs(r).padding, rad: cs(r).borderRadius, gap: cs(r).rowGap, fs: cs(r.querySelector('.hp__n')).fontSize, fw: cs(r.querySelector('.hp__n')).fontWeight, ov: cs(r.querySelector('.hp__n')).textOverflow, ws: cs(r.querySelector('.hp__n')).whiteSpace, dot: r.querySelector('.st-dot').dataset.status, dotw: r.querySelector('.st-dot').getBoundingClientRect().width, barH: bar.getBoundingClientRect().height, barR: cs(bar).borderRadius, barTrack: cs(bar).backgroundColor, fill: cs(bar.querySelector('i')).backgroundColor, w: bar.querySelector('i').style.width, late: r.querySelector('.hbadge--late')?.textContent.trim() ?? null, lateBg: r.querySelector('.hbadge--late') ? cs(r.querySelector('.hbadge--late')).backgroundColor : null, lateC: r.querySelector('.hbadge--late') ? cs(r.querySelector('.hbadge--late')).color : null, nw: r.querySelector('.hbadge--new')?.textContent.trim() ?? null, nwBg: r.querySelector('.hbadge--new') ? cs(r.querySelector('.hbadge--new')).backgroundColor : null, nwIc: r.querySelector('.hbadge--new') ? cs(r.querySelector('.hbadge--new svg')).color : null, bh: r.querySelector('.hbadge') ? r.querySelector('.hbadge').getBoundingClientRect().height : null, href: r.querySelector('.hp__n').getAttribute('href'), clientW: r.querySelector('.hp__n').clientWidth, scrollW: r.querySelector('.hp__n').scrollWidth, rowH: r.getBoundingClientRect().height, link: getComputedStyle(r.querySelector('.hp__n'), '::after').position };
}), uw);
const rD1 = rows.find((r) => r.name.startsWith('Дедлайн А'));
const rD2 = rows.find((r) => r.name.startsWith('Дедлайн Б'));
const rW1 = rows.find((r) => r.name.startsWith('Работа А'));
const rW2 = rows.find((r) => r.name.startsWith('Работа Б'));
check('строка проекта: padding 8 10 9, радиус 10, зазор 6, название 15,5 px / 500 в одну строку с многоточием', rD1.pad === '8px 10px 9px' && rD1.rad === '10px' && rD1.gap === '6px' && rD1.fs === '15.5px' && rD1.fw === '500' && rD1.ov === 'ellipsis' && rD1.ws === 'nowrap', rD1);
check('длинное название обрезано многоточием, строка не выросла', rW2.scrollW > rW2.clientW && near(rW2.rowH, rW1.rowH, 0.5), { sw: rW2.scrollW, cw: rW2.clientW, h2: rW2.rowH, h1: rW1.rowH });
check('точка статуса 10 px: «Дедлайн» — deadline, «В работе» — in_progress', rD1.dot === 'deadline' && rW1.dot === 'in_progress' && rD1.dotw === 10);
check('значки: «просрочено» (часы + 1), красный фон --red-bg и текст --red; «новые» (облачко + число), фон --lane, иконка --accent; высота 22', rD1.late === '1' && rD1.lateBg === (await tokenBg('--red-bg')) && rD1.lateC === (await token('--red')) && rD1.nw === '1' && rD1.nwBg === (await tokenBg('--lane')) && rD1.nwIc === (await token('--accent')) && rD1.bh === 22, rD1);
check('значок «новые» с числом 2 и без «просрочено» у «Работа А»; у проекта без всего значков нет', rW1.nw === '2' && rW1.late === null && rD2.late === null && rD2.nw === null, { rW1, rD2 });
check('полоса прогресса 5 px, радиус 5, дорожка --lane-2; ', rD1.barH === 5 && rD1.barR === '5px' && rD1.barTrack === (await tokenBg('--lane-2')) && true, rD1);
const pctOf = async (P) => { const p = (await s.api('/projects')).data.find((x) => x.id === P.id); return `${Math.round((100 * (p.counts?.done ?? 0)) / p.tasks)}%`; };
check('ширина полосы = готовность проекта (сделано / всего задач)', rW1.w === (await pctOf(W1)) && rD1.w === (await pctOf(D1)) && rW1.w !== '0%', { rW1: rW1.w, rD1: rD1.w, w1: await pctOf(W1), d1: await pctOf(D1) });
check('красная полоса у «Дедлайн» (--ring-miss), у остальных бежевая --bar-2', rD1.fill === (await tokenBg('--ring-miss')) && rD2.fill === rD1.fill && rW1.fill === (await tokenBg('--bar-2')), { d: rD1.fill, w: rW1.fill });
check('вся строка — ссылка на проект (растянутая ссылка)', rD1.link === 'absolute' && /project|\?p=|\/p\//.test(rD1.href), rD1);

const apiRows = (await s.api('/projects')).data.filter((p) => p.title.endsWith(uw));
const orderOk = pj.groups.every((g) => {
  const want = apiRows.filter((p) => p.color === g.status).map((p) => p.title);
  return mine(g).join('|') === want.join('|');
});
check('порядок внутри группы, как на «Всех проектах» (группы проектов, внутри ручной порядок)', orderOk, { shown: pj.groups.map(mine), api: apiRows.map((p) => [p.color, p.title]) });

console.log('Свёртка групп и память браузера');
const hRow = await page.evaluate(() => { const r = document.querySelector('.hp'); const b = r.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width }; });
await page.hover('.hp .hp__n');
await page.waitForTimeout(300);
const hovRow = await page.evaluate(() => { const r = document.querySelector('.hp'); const b = r.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, bg: getComputedStyle(r).backgroundColor, tr: getComputedStyle(r).transform }; });
check('строка проекта при наведении: фон --hover, без сдвига', hovRow.bg === (await tokenBg('--hover')) && hovRow.tr === 'none' && hovRow.x === hRow.x && hovRow.y === hRow.y && hovRow.w === hRow.w, { hovRow, hRow });
await page.mouse.move(5, 5);
const toggle = (status) => page.locator(`.hgrp[data-status="${status}"] [data-group-toggle]`);
const isOpen = (status) => page.$eval(`.hgrp[data-status="${status}"] [data-group-toggle]`, (b) => b.getAttribute('aria-expanded') === 'true' && !b.nextElementSibling.hidden);
await toggle('queued').click();
await toggle('in_progress').click();
check('«В очереди» раскрыта, «В работе» свёрнута', (await isOpen('queued')) && !(await isOpen('in_progress')) && (await isOpen('deadline')) && !(await isOpen('paused')));
const rot = await page.$eval('.hgrp[data-status="in_progress"] .hgrp__h svg', (e) => getComputedStyle(e).transform);
check('у свёрнутой группы шеврон повёрнут на −90°', rot === 'matrix(0, -1, 1, 0, 0, 0)', rot);
await page.reload();
await page.waitForLoadState('networkidle');
await page.waitForSelector('.hgrp');
check('после обновления страницы выбор помнится', (await isOpen('queued')) && !(await isOpen('in_progress')) && (await isOpen('deadline')) && !(await isOpen('none')));
const mem = await page.evaluate(() => localStorage.getItem('office-home-pgroups'));
check('в памяти браузера только то, что переключено', JSON.parse(mem).queued === true && JSON.parse(mem).in_progress === false && !('deadline' in JSON.parse(mem)), mem);
await page.evaluate(() => localStorage.setItem('office-home-pgroups', '{"paused":"да","none":true,"x":1}'));
await page.reload();
await page.waitForLoadState('networkidle');
check('мусор в памяти браузера отбрасывается: «Без статуса» раскрыта, «Пауза» по умолчанию свёрнута', (await isOpen('none')) && !(await isOpen('paused')) && (await isOpen('in_progress')));
await page.evaluate(() => localStorage.removeItem('office-home-pgroups'));
await page.reload();
await page.waitForLoadState('networkidle');
check('без записи — по умолчанию', (await isOpen('deadline')) && (await isOpen('in_progress')) && !(await isOpen('queued')));
await page.focus('.hgrp[data-status="queued"] [data-group-toggle]');
await page.keyboard.press('Enter');
check('с клавиатуры: Enter раскрывает группу', await isOpen('queued'));
await page.evaluate(() => localStorage.removeItem('office-home-pgroups'));

console.log('Раскладка');
await page.reload();
await page.waitForLoadState('networkidle');
await page.waitForSelector('.htl__ax');
const lay = await page.evaluate(() => {
  const r = (s) => document.querySelector(s).getBoundingClientRect();
  const duo = document.querySelector('.duo');
  return { td: r('.hcard--td'), pj: r('.hcard--pj'), duo: r('.duo'), cols: getComputedStyle(duo).gridTemplateColumns, gap: getComputedStyle(duo).columnGap, align: getComputedStyle(duo).alignItems, sizes: [document.querySelector('.hcard--td').getBoundingClientRect().height, document.querySelector('.hcard--pj').getBoundingClientRect().height] };
});
check('два блока в ряд 1,5 : 1 с зазором 16 (на 984 px: 580,8 и 387,2), align-items: start', near(lay.td.width, 580.8, 2) && near(lay.pj.width, 387.2, 2) && near(lay.td.top, lay.pj.top, 0.5) && lay.gap === '16px' && lay.align === 'start' && lay.td.height !== lay.pj.height, lay);
check('«Проекты» не растягивается по высоте «На сегодня»', Math.abs(lay.sizes[0] - lay.sizes[1]) > 5, lay.sizes);

console.log('Три темы × 1440, 1920, 390');
const sizes = [[1440, 1000], [1920, 1100], [390, 900]];
for (const name of ['light', 'dark', 'cold']) {
  await theme(name);
  for (const [w, h] of sizes) {
    await page.setViewportSize({ width: w, height: h });
    await open();
    const m = await page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      const q = (s) => document.querySelector(s);
      const cs = (e) => getComputedStyle(e);
      const hexed = [...document.querySelectorAll('.duo *')].some((e) => /#/.test(cs(e).color + cs(e).backgroundColor));
      return {
        scroll: document.documentElement.scrollWidth <= innerWidth, td: r('.hcard--td').toJSON(), pj: r('.hcard--pj').toJSON(), ring: r('[data-home-ring]').top,
        glTop: r('.gl-slot--phone').top, tdW: r('.htl__ev').width, ev: [...document.querySelectorAll('.hev')].map((e) => { const b = e.getBoundingClientRect(); return { w: b.width, h: b.height, r: b.right }; }), ribbonRight: r('.htl__ev').right, rowsRight: [...document.querySelectorAll('.hnt')].map((e) => [e.getBoundingClientRect().right, e.querySelector('.hnt__r').getBoundingClientRect().right]), cardRight: r('.hcard--td').right,
        hl: cs(q('.htl__hl')).width, hlFs: cs(q('.htl__hl')).fontSize, evLeft: r('.htl__ev').left - r('.htl__ax').left, evRightGap: r('.htl__ax').right - r('.htl__ev').right, evFs: cs(q('.hev')).fontSize, evM: cs(q('.hev__m')).fontSize, evPad: cs(q('.hev')).padding,
        rep: [...document.querySelectorAll('.hnt__rep')].map((e) => cs(e).display), flag: !!q('.hnt .flag-mark') && cs(q('.hnt .flag-mark')).display !== 'none',
        evBg: cs(q('.hev:not(.hev--done)')).backgroundColor, doneBg: cs(q('.hev--done')).backgroundColor, bar: cs(q('.hgrp[data-status="in_progress"] .bar i')).backgroundColor, deadBar: cs(q('.hgrp[data-status="deadline"] .bar i')).backgroundColor,
        btnBg: cs(q('.hcard__btn')).backgroundColor, btnC: cs(q('.hcard__btn')).color, hexed, hgs: [...document.querySelectorAll('.hgrp__h')].map((g) => cs(g).color),
        late: cs(q('.hbadge--late')).backgroundColor, lateC: cs(q('.hbadge--late')).color, dots: [...document.querySelectorAll('.hp .st-dot')].map((d) => cs(d).backgroundColor + '|' + cs(d).boxShadow),
      };
    });
    const tag = `${name}/${w}`;
    check(`${tag}: нет горизонтальной прокрутки`, m.scroll, m);
    if (w === 390) {
      check(`${tag}: один столбец — «На сегодня», затем «Проекты», затем «Общий список»; блоки на всю ширину`, m.td.bottom <= m.pj.top + 1 && m.pj.bottom <= m.glTop + 1 && near(m.td.width, 362, 3) && near(m.pj.width, 362, 3), { td: m.td, pj: m.pj, gl: m.glTop });
      check(`${tag}: подписи часов 38 px (11,5 px), лента слева 42 и справа 14, дело 13 px (время 11 px), padding 3 6; подписи повторов скрыты`, m.hl === '38px' && m.hlFs === '11.5px' && m.evLeft === 42 && m.evRightGap === 14 && m.evFs === '13px' && m.evM === '11px' && m.evPad === '3px 6px' && m.rep.every((d) => d === 'none'), m);
      check(`${tag}: метка «Важное и срочное» у дела без времени остаётся`, m.flag);
      check(`${tag}: строки «Без времени» и их метки не выходят за карточку`, m.rowsRight.every(([a, b]) => a <= m.cardRight && b <= a + 0.5), { r: m.rowsRight, c: m.cardRight });
      check(`${tag}: дела не вылезают за ленту`, m.ev.every((e) => e.r <= m.ribbonRight + 0.5 && e.w > 40), m.ev);
    } else {
      check(`${tag}: «На сегодня» слева, «Проекты» справа, одной высоты верха`, m.td.right < m.pj.left + 1 && near(m.td.top, m.pj.top, 0.5) && near(m.td.width / m.pj.width, 1.5, 0.05), { td: m.td, pj: m.pj });
      check(`${tag}: подписи часов 46 px, лента слева 54 и справа 18, дело 14,5 px, padding 4 9`, m.hl === '46px' && m.hlFs === '12.5px' && m.evLeft === 54 && m.evRightGap === 18 && m.evFs === '14.5px' && m.evPad === '4px 9px', m);
    }
    check(`${tag}: цвета дел и полос из токенов темы, без hex`, m.evBg === (await tokenBg('--task-fill')) && m.doneBg === (await tokenBg('--done-bg')) && m.bar === (await tokenBg('--bar-2')) && m.deadBar === (await tokenBg('--ring-miss')) && !m.hexed, m);
    check(`${tag}: кнопки-таблетки --accent-bg / --accent, «Дедлайн» красный, значок «просрочено» --red-bg / --red`, m.btnBg === (await tokenBg('--accent-bg')) && m.btnC === (await token('--accent')) && m.hgs[0] === (await token('--red')) && m.hgs[1] === (await token('--ink-2')) && m.late === (await tokenBg('--red-bg')) && m.lateC === (await token('--red')), m);
    const [cDead, cProg] = [await tokenBg('--st-deadline'), await tokenBg('--st-progress')];
    check(`${tag}: точки статусов проектов на токенах (дедлайн --st-deadline, в работе --st-progress)`, m.dots[0].startsWith(cDead) && m.dots.some((d) => d.startsWith(cProg)), m.dots.slice(0, 4));
    await page.screenshot({ path: `${SHOTS}/home-blocks-${name}-${w}.png`, fullPage: w === 390 });
  }
}

console.log('Пустой день');
await theme('light');
await page.setViewportSize({ width: 1440, height: 1000 });
sql(`update wp_office_blocks set day = '${add(today, -1)}', is_done = 1 where day = '${today}' and repeat_kind is null`);
sql(`update wp_office_blocks set day = '${add(today, 50)}' where repeat_kind is not null and id = ${bl.loose3.id}`);
await page.goto(`${BASE}/`);
await page.waitForLoadState('networkidle');
await page.waitForTimeout(500);
const emptyDay = await page.evaluate(() => ({ text: document.querySelector('.hcard--td').innerText.replace(/\s+/g, ' ').trim(), n: document.querySelector('[data-home-td-n]').textContent, ax: !!document.querySelector('.htl__ax') }));
check('без дел: «На сегодня ничего не запланировано», счётчика и оси нет', /На сегодня ничего не запланировано/.test(emptyDay.text) && emptyDay.n === '' && !emptyDay.ax, emptyDay);
await page.screenshot({ path: `${SHOTS}/home-blocks-empty-light-1440.png` });

check('в консоли ошибок нет', errors.length === 0, errors);
sql(`delete from wp_office_blocks where id in (${Object.values(bl).map((b) => b.id).join(',')})`);
clean();
await browser.close();
summary();
