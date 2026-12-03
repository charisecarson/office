// Сценарий в headless Chrome: статусы «В очереди» и «Дедлайн», «Готово» зелёным, подсказка цвета проекта без «Цвет:» (№ 622–630).
// Меню статуса задачи и проекта, подсказки, фильтр и сортировка «Всех проектов», кольцо и легенды, «Проекты в работе»,
// канбан, фильтр «Не распределено», цвета точек в трёх темах (оттенок и контраст), ширины 1440, 1920, 390, консоль.
// Запуск: node tools/stand/browser-statuses.mjs
import { mkdirSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

process.on('uncaughtException', (e) => {
  console.log(`  FAIL сценарий оборвался → ${String(e).slice(0, 1600)}`);
  process.exit(1);
});

const { chromium } = loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const G = (await s.api('/groups')).data[0].id;
const ALL = ['deadline', 'in_progress', 'queued', 'paused', 'none', 'done'];
const LABEL = { none: 'Без статуса', queued: 'В очереди', in_progress: 'В работе', deadline: 'Дедлайн', paused: 'Пауза', done: 'Готово' };

const mkProject = async (title, color) => {
  const p = (await s.api('/projects', { method: 'POST', body: { title, group_id: G } })).data;
  if (color) await s.api(`/nodes/${p.id}`, { method: 'PATCH', body: { color } });
  return p;
};
const P = await mkProject(`Статусы ${uw}`, 'in_progress');
const byColor = {};
for (const st of ALL) byColor[st] = await mkProject(`Цвет ${st} ${uw}`, st);
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const T = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir.id, title: `Задача ${uw}`, } })).data;
const tasks = {};
for (const st of ALL) {
  tasks[st] = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir.id, title: `Т-${st} ${uw}` } })).data;
  if (st !== 'none') await s.api(`/nodes/${tasks[st].id}`, { method: 'PATCH', body: { status: st, estimate_min: 60 } });
}

const pick = (status) => page.evaluate((k) => document.querySelector(`[data-status-menu] [data-set-status="${k}"]`).click(), status);
const statusOf = async (id) => (await s.api(`/projects/${P.id}/tree`)).data.directions.flatMap((d) => d.children).find((t) => t.id === id)?.status;

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const watch = (pg) => {
  pg.on('pageerror', (e) => errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/status of 50[03]|status of 409|net::ERR_FAILED/.test(m.text())) errors.push(m.text()); });
};
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
watch(page);
await page.goto(`${BASE}/wp-login.php`);
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await Promise.all([page.waitForURL((u) => !u.pathname.includes('wp-login')), page.click('#wp-submit')]);
await page.waitForLoadState('networkidle');
const open = async (path) => { await page.goto(BASE + path); await page.waitForLoadState('networkidle'); };
const theme = (name) => ctx.addCookies([{ name: 'office_theme', value: name, url: BASE }]);

console.log('Меню статуса задачи на экране проекта');
await open(`/project/${P.id}/`);
const row = (id) => page.locator(`li[data-id="${id}"]`).first();
await row(tasks.none.id).locator('[data-status-btn]').first().click();
const menuItems = await page.locator('[data-status-menu] [data-set-status]:visible').evaluateAll((b) => b.map((x) => [x.dataset.setStatus, x.textContent.trim()]));
check('в меню шесть статусов по порядку, подписи верные', JSON.stringify(menuItems) === JSON.stringify(ALL.map((k) => [k, LABEL[k]])), menuItems);
await pick('deadline');
await page.waitForTimeout(500);
check('«Дедлайн»: кружок и подсказка', (await row(tasks.none.id).locator('.st-dot').first().getAttribute('data-status')) === 'deadline' && (await row(tasks.none.id).locator('[data-status-btn]').first().getAttribute('title')) === 'Дедлайн');
check('«Дедлайн» записан на сервере', (await statusOf(tasks.none.id)) === 'deadline');
await row(tasks.none.id).locator('[data-status-btn]').first().click();
await pick('queued');
await page.waitForTimeout(500);
check('«В очереди» записан и показан', (await statusOf(tasks.none.id)) === 'queued' && (await row(tasks.none.id).locator('.st-dot').first().getAttribute('data-status')) === 'queued');
const legend = await page.locator('.stats .lg li').evaluateAll((li) => li.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
check('легенда статистики проекта: шесть строк', legend.length === 6 && legend.some((t) => t.startsWith('Дедлайн')) && legend.some((t) => t.startsWith('В очереди')), legend);
check('фильтр по статусу: шесть статусов и «Все»', (await page.locator('[name="status-filter"]').count()) === 7);
await page.locator('[name="status-filter"][value="deadline"]').locator('xpath=..').click();
await page.waitForTimeout(300);
const vis = await page.locator('.dir__l > li:visible').evaluateAll((li) => li.map((x) => x.dataset.status));
check('фильтр «Дедлайн»: видны только такие задачи', vis.length >= 1 && vis.every((x) => x === 'deadline'), vis);
await page.locator('[name="status-filter"][value="all"]').locator('xpath=..').click();
await s.api(`/nodes/${tasks.none.id}`, { method: 'PATCH', body: { status: 'none' } });

console.log('\nМеню статуса на экране задачи');
await open(`/task/${T.id}/`);
await page.locator('[data-chip-menu="status"] summary').click();
const tm = await page.locator('[data-chip-menu="status"] [data-set-status]').evaluateAll((b) => b.map((x) => x.dataset.setStatus));
check('в меню задачи шесть статусов по порядку', tm.join() === ALL.join(), tm);
await page.locator('[data-chip-menu="status"] [data-set-status="deadline"]').click();
await page.waitForTimeout(500);
check('«Дедлайн»: подпись в плашке и сервер', (await page.locator('[data-chip-label]').first().innerText()).trim() === 'Дедлайн' && (await statusOf(T.id)) === 'deadline');

console.log('\nКанбан');
await open(`/project/${P.id}/board/`);
const names = (await page.locator('.bcol .bcol__n').allInnerTexts()).map((t) => t.trim());
check('шесть колонок', names.join('|') === ALL.map((k) => LABEL[k]).join('|'), names);
const cnt = async (k) => page.locator(`[data-column="${k}"] > .bc`).count();
check('карточки по колонкам', (await cnt('deadline')) === 2 && (await cnt('queued')) === 1 && (await cnt('in_progress')) === 1, [await cnt('deadline'), await cnt('queued'), await cnt('in_progress')]);
check('точки заголовков колонок: статус задан', (await page.locator('.bcol__h .st-dot').evaluateAll((d) => d.map((x) => x.dataset.status))).join() === ALL.join());

console.log('\n«Все проекты»: подсказки, фильтр, сортировка, кольцо');
await open('/projects/');
const tips = await page.locator('.pj[data-id] [data-color-btn]').evaluateAll((b) => b.map((x) => x.title));
check('подсказка цвета проекта — только название статуса, без «Цвет:»', tips.length > 0 && tips.every((t) => Object.values(LABEL).includes(t)), tips.slice(0, 8));
const btn = page.locator(`.pj[data-id="${byColor.deadline.id}"] [data-color-btn]`);
check('у проекта в «Дедлайне» подсказка «Дедлайн»', (await btn.getAttribute('title')) === 'Дедлайн');
check('читалка: название кнопки по-прежнему целое предложение', (await btn.getAttribute('aria-label')).includes('Дедлайн') && (await btn.getAttribute('aria-label')).endsWith('Изменить'));
await btn.click();
const pm = await page.locator('[data-status-menu] [data-set-status]:visible').evaluateAll((b) => b.map((x) => x.dataset.setStatus));
check('меню цвета проекта: шесть статусов', pm.join() === ALL.join(), pm);
await pick('queued');
await page.waitForTimeout(500);
check('подсказка обновилась без «Цвет:»', (await btn.getAttribute('title')) === 'В очереди' && (await s.api('/projects')).data.find((x) => x.id === byColor.deadline.id).color === 'queued');
await btn.scrollIntoViewIfNeeded();
await page.waitForTimeout(800);
await btn.click();
await page.waitForTimeout(800);
await pick('deadline');
await page.waitForTimeout(500);
const chips = await page.locator('[data-pj-status] [data-s]').evaluateAll((c) => c.map((x) => x.dataset.s));
check('фильтр по статусу: «Все» и шесть статусов', chips.join() === ['all', ...ALL].join(), chips);
await page.click('[data-pj-status] [data-s="deadline"]');
const shown = await page.locator('.pj[data-id]:not([hidden])').evaluateAll((c) => c.map((x) => x.dataset.color));
check('фильтр «Дедлайн»: только проекты в дедлайне', shown.length >= 1 && shown.every((c) => c === 'deadline'), shown);
await page.click('[data-pj-status] [data-s="queued"]');
const shownQ = await page.locator('.pj[data-id]:not([hidden])').evaluateAll((c) => c.map((x) => x.dataset.color));
check('фильтр «В очереди»', shownQ.length >= 1 && shownQ.every((c) => c === 'queued'), shownQ);
await page.click('[data-pj-status] [data-s="all"]');
await page.locator('[data-sort-menu] summary').click();
await page.click('[data-sort="status"]');
const groups = await page.locator('.pjg:visible').evaluateAll((g) => g.map((x) => [...x.querySelectorAll('.pj[data-id]:not([hidden])')].map((li) => li.dataset.color)));
const rank = { deadline: 0, in_progress: 1, queued: 2, paused: 3, none: 4, done: 5 };
check('сортировка «По статусу» в каждой группе: дедлайн, в работе, в очереди, пауза, без статуса, готово', groups.every((c) => c.every((k, i) => i === 0 || rank[c[i - 1]] <= rank[k])) && new Set(groups.flat()).size >= 5, groups.map((c) => [...new Set(c)].join('>')));
await page.locator('[data-sort-menu] summary').click();
await page.click('[data-sort="manual"]');
const lg = await page.locator('.stats--pj .lg li').evaluateAll((li) => li.map((x) => [x.querySelector('.st-dot').dataset.status, Number(x.querySelector('b').textContent)]));
check('легенда проектов: шесть статусов, у «Дедлайна» и «В очереди» счётчики', lg.map((x) => x[0]).join() === ['deadline', 'in_progress', 'queued', 'paused', 'none', 'done'].join() && lg.find((x) => x[0] === 'deadline')[1] >= 1 && lg.find((x) => x[0] === 'queued')[1] >= 1, lg);
check('кольцо: сегменты для «Дедлайна» и «В очереди»', (await page.locator('.stats--pj .donut circle[stroke="var(--st-deadline)"]').count()) === 1 && (await page.locator('.stats--pj .donut circle[stroke="var(--st-queue)"]').count()) === 1);
const total = lg.reduce((a, x) => a + x[1], 0);
await page.locator(`.pj[data-id="${byColor.none.id}"] [data-color-btn]`).click();
await pick('deadline');
await page.waitForTimeout(500);
const lg2 = await page.locator('.stats--pj .lg li').evaluateAll((li) => li.map((x) => [x.querySelector('.st-dot').dataset.status, Number(x.querySelector('b').textContent)]));
check('смена цвета пересчитывает легенду', lg2.find((x) => x[0] === 'deadline')[1] === lg.find((x) => x[0] === 'deadline')[1] + 1 && lg2.find((x) => x[0] === 'none')[1] === lg.find((x) => x[0] === 'none')[1] - 1 && lg2.reduce((a, x) => a + x[1], 0) === total, lg2);
await s.api(`/nodes/${byColor.none.id}`, { method: 'PATCH', body: { color: 'none' } });

console.log('\nГлавная: «Проекты»');
await open('/');
const groupsHome = await page.$$eval('.hgrp', (g) => g.map((x) => x.dataset.status));
check('на главной группы по порядку статусов, «Готово» нет', groupsHome.join() === ['deadline', 'in_progress', 'queued', 'paused', 'none'].filter((x) => groupsHome.includes(x)).join() && !groupsHome.includes('done') && groupsHome.includes('deadline') && groupsHome.includes('in_progress'), groupsHome);
const dotsHome = await page.$$eval('.hp', (r) => r.map((x) => [x.closest('.hgrp').dataset.status, x.querySelector('.st-dot').dataset.status]));
check('точка проекта совпадает с группой', dotsHome.length > 0 && dotsHome.every(([g, d]) => g === d), dotsHome);
check('на главной нет кнопок цвета (статус меняется на «Всех проектах»)', (await page.locator('.hp [data-color-btn]').count()) === 0);
await s.api(`/nodes/${byColor.deadline.id}`, { method: 'PATCH', body: { color: 'queued' } });
await open('/');
check('«Дедлайн» → «В очереди»: проект перешёл в группу «В очереди»', (await page.$eval(`.hp[data-id="${byColor.deadline.id}"]`, (e) => e.closest('.hgrp').dataset.status)) === 'queued');
await s.api(`/nodes/${byColor.deadline.id}`, { method: 'PATCH', body: { color: 'deadline' } });

console.log('\nПанель «Проекты» в рельсе');
for (const name of ['light', 'dark', 'cold']) {
  await theme(name);
  await open(`/project/${P.id}/`);
  await page.locator('[data-nav-toggle]').hover();
  await page.waitForTimeout(500);
  const dots = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.nav-panel .st-dot')].map((d) => [d.dataset.status, getComputedStyle(d).backgroundColor])));
  check(`${name}: в панели есть точки «В очереди», «Дедлайн», «Готово»`, ['queued', 'deadline', 'done'].every((k) => dots[k]), dots);
  await page.screenshot({ path: `${SHOTS}/statuses-navpanel-${name}.png` });
  await page.keyboard.press('Escape');
}
await theme('light');

console.log('\nКалендарь: «Все проекты» (часть 3: фильтр по статусу проекта, задачи всех статусов)');
await open('/calendar/');
await page.click('[data-cal-side-toggle]');
await page.waitForSelector('#cal-side[data-open]');
await page.locator('[data-flt-btn]').click();
const fl = await page.locator('.fltp [data-fst]').evaluateAll((c) => c.map((x) => [x.dataset.fst, x.getAttribute('aria-pressed')]));
check('фильтр: шесть статусов проекта в порядке меню, по умолчанию все включены', JSON.stringify(fl) === JSON.stringify([['deadline', 'true'], ['in_progress', 'true'], ['queued', 'true'], ['paused', 'true'], ['none', 'true'], ['done', 'true']]), fl);
await page.keyboard.press('Escape');
const poolRow = (k) => page.locator(`.cside .pr[data-kind="node"][data-pid="${tasks[k].id}"]`);
await page.locator(`.cside [data-tg="p${P.id}"]`).click();
for (let i = 0; i < 6; i += 1) {
  const closed = page.locator(`.cside [data-cpj="${P.id}"] .dr__h[aria-expanded="false"]`);
  if (!(await closed.count())) break;
  await closed.first().click();
}
check('в проекте видны задачи всех статусов, кроме «Готово»: «Дедлайн», «В очереди», «В работе»', (await poolRow('deadline').count()) === 1 && (await poolRow('queued').count()) === 1 && (await poolRow('in_progress').count()) === 1);

console.log('\nЦвета точек в трёх темах');
// Цвета статусов — только готовые токены схемы (новых оттенков нет): «Готово» --green, «Дедлайн» --ring-miss,
// «В очереди» голубой --accent-soft (в тёмной --pj-2), «В работе» --accent.
const tokenRgb = (names) => page.evaluate((list) => Object.fromEntries(list.map((n) => {
  const probe = document.createElement('i');
  probe.style.color = `var(${n})`;
  document.body.append(probe);
  const c = getComputedStyle(probe).color;
  probe.remove();
  return [n, c];
})), names);
const EXPECT = { light: '--accent-soft', dark: '--pj-2', cold: '--accent-soft' };
for (const name of ['light', 'dark', 'cold']) {
  await theme(name);
  await open(`/project/${P.id}/board/`);
  const info = await page.evaluate(() => {
    const out = {};
    document.querySelectorAll('.bcol__h .st-dot').forEach((d) => { out[d.dataset.status] = getComputedStyle(d).backgroundColor; });
    return out;
  });
  const tok = await tokenRgb(['--green', '--ring-miss', '--accent-soft', '--pj-2', '--accent']);
  check(`${name}: «Готово» — готовый зелёный --green`, info.done === tok['--green'], [info.done, tok['--green']]);
  check(`${name}: «Дедлайн» — готовый красный --ring-miss`, info.deadline === tok['--ring-miss'], [info.deadline, tok['--ring-miss']]);
  check(`${name}: «В очереди» — готовый голубой ${EXPECT[name]}`, info.queued === tok[EXPECT[name]], [info.queued, tok[EXPECT[name]]]);
  check(`${name}: «В работе» — акцент схемы --accent`, info.in_progress === tok['--accent'], [info.in_progress, tok['--accent']]);
  const colors = [info.deadline, info.in_progress, info.queued, info.paused, info.done];
  check(`${name}: пять цветных статусов различимы`, new Set(colors).size === 5, colors);
  await page.screenshot({ path: `${SHOTS}/statuses-board-${name}-1440.png` });
}
await theme('light');

console.log('\nБез движения при наведении');
await open('/projects/');
const hovered = await page.evaluate(() => {
  const el = document.querySelector('.pj [data-color-btn]');
  return getComputedStyle(el).transform;
});
await page.locator('.pj [data-color-btn]').first().hover();
const after = await page.locator('.pj [data-color-btn]').first().evaluate((el) => getComputedStyle(el).transform);
check('кнопка цвета при наведении не двигается', hovered === after, [hovered, after]);

console.log('\nШирины экрана');
for (const w of [1440, 1920, 390]) {
  for (const name of ['light', 'dark', 'cold']) {
    await theme(name);
    await page.setViewportSize({ width: w, height: 900 });
    for (const [label, path] of [['«Все проекты»', '/projects/'], ['проект', `/project/${P.id}/`], ['канбан', `/project/${P.id}/board/`], ['главная', '/'], ['задача', `/task/${T.id}/`]]) {
      await open(path);
      const wide = await page.evaluate(() => {
        const board = document.querySelector('.board');
        const sw = document.documentElement.scrollWidth;
        return { page: sw <= window.innerWidth, board: board ? board.scrollWidth > board.clientWidth : false, vw: window.innerWidth };
      });
      check(`${w} px, ${name}, ${label}: страница не шире экрана`, wide.page, wide);
      if (name === 'light' || w === 1440) await page.screenshot({ path: `${SHOTS}/statuses-${label === 'канбан' ? 'board' : label === 'проект' ? 'project' : label === 'главная' ? 'home' : label === 'задача' ? 'task' : 'projects'}-${name}-${w}.png` });
    }
  }
}
await theme('light');
await page.setViewportSize({ width: 1440, height: 900 });

console.log('\nКонсоль');
check('ошибок в консоли нет', errors.length === 0, errors.slice(0, 5));

await browser.close();
summary();
