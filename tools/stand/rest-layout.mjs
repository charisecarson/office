// Сценарий REST шага «Мастер, часть 2»: раскладка результата мастера по дням — POST /plan/layout (без записи) и
// POST /plan/layout/apply (блоки одной транзакцией, повтор без дублей, перепроверка входа), права.
// Запуск: STAND_DIR=... node tools/stand/rest-layout.mjs (стенд поднят через tools/stand/up.sh)
import { execFileSync } from 'node:child_process';
import { Session, BASE, check, summary } from './client.mjs';

const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', '--default-character-set=utf8mb4', 'office', '-N', '-e', q], { encoding: 'utf8' }).trim();
const add = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const wd = (date) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const groups = (await s.api('/groups')).data;
const mkProject = async (title) => (await s.api('/projects', { method: 'POST', body: { title, group_id: groups[0].id } })).data;
const mkNode = async (parent_id, title, body = {}) => {
  const n = (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
  if (Object.keys(body).length) await s.api(`/nodes/${n.id}`, { method: 'PATCH', body });
  return n;
};
const layout = (body = {}, who = s) => who.api('/plan/layout', { method: 'POST', body });
const apply = (blocks, who = s) => who.api('/plan/layout/apply', { method: 'POST', body: { blocks } });
const blockCount = () => Number(sql('select count(*) from wp_office_blocks where user_id = 1'));

const oldCal = (await s.api('/settings')).data.calendar;
await s.api('/settings', { method: 'PATCH', body: { calendar: { limits_min: [360, 360, 360, 360, 360, 0, 0], reserve_min: 0 } } });
const today = (await s.api('/plan/sort')).data.today;
// Понедельник примерно через полгода: там нет блоков других сценариев, кроме повторов.
let start = add(today, 180);
while (wd(start) !== 0) start = add(start, 1);

console.log('Данные');
const P = await mkProject(`Раскладка ${uw}`);
const D = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const due = add(start, 1);
const T1 = await mkNode(D.id, 'Первая', { estimate_min: 240 });
const T2 = await mkNode(D.id, 'Вторая', { estimate_min: 240 });
const T3 = await mkNode(D.id, 'Длинная', { estimate_min: 600 });
const T4 = await mkNode(D.id, 'Без оценки');
const T5 = await mkNode(D.id, 'После первой', { estimate_min: 120 });
const T6 = await mkNode(D.id, 'Уже стоит', { estimate_min: 60 });
const T7 = await mkNode(D.id, 'Со сроком', { estimate_min: 300, due_on: due });
const Off = await mkProject(`Скрытый ${uw}`);
const DO = (await s.api(`/projects/${Off.id}/tree`)).data.directions[0];
const TOff = await mkNode(DO.id, 'Скрытая', { estimate_min: 60 });
await s.api(`/nodes/${Off.id}`, { method: 'PATCH', body: { calendar_off: true } });
const TDone = await mkNode(D.id, 'Готовая', { estimate_min: 60 });
await s.api(`/nodes/${TDone.id}`, { method: 'PATCH', body: { status: 'done' } });
const link = await s.api(`/nodes/${T5.id}/links`, { method: 'POST', body: { other_id: T1.id, direction: 'before' } });
check('связь «сначала Первая, потом После первой»', link.status === 200 || link.status === 201, link);
const pre = await s.api('/blocks', { method: 'POST', body: { node_id: T6.id, day: add(start, 3), duration_min: 60 } });
check('у «Уже стоит» будущий блок', pre.status === 201, pre);

const tasks = [T1, T2, T3, T4, T5, T6, T7].map((t) => ({ id: t.id }));
let r = await s.api('/plan/sort', { method: 'POST', body: { rows: [
  { project_id: P.id, sector: 'do', tasks },
  { title: `Дело ${uw}`, sector: 'quick', estimate_min: 30, steps: [] },
  { title: `Отложить ${uw}`, sector: 'drop', estimate_min: 60, steps: [] },
] } });
check('мастер сохранён', r.status === 200, r);
const item = r.data.rows.find((x) => x.kind === 'item' && x.title === `Дело ${uw}`);
const later = r.data.rows.find((x) => x.kind === 'item' && x.title === `Отложить ${uw}`);

console.log('\nРасчёт без записи');
const before = blockCount();
r = await layout({ start });
const L = r.data;
check('POST /plan/layout — 200, ответ: start, end, days, blocks, unfit, placed', r.status === 200 && L.start === start && L.end === add(start, 55) && L.days.length === 56 && Array.isArray(L.blocks) && Array.isArray(L.unfit) && Array.isArray(L.placed), r);
check('расчёт ничего не пишет', blockCount() === before);
const of = (id, kind = 'node') => L.blocks.filter((b) => b.kind === kind && b.id === id);
check('порядок: строка проекта, внутри — срок, затем оценка', L.blocks[0].id === T7.id && L.blocks[0].day === start, L.blocks.slice(0, 3));
check('срок: «Со сроком» не позже срока, без пометки', of(T7.id).length === 1 && of(T7.id)[0].day <= due && !of(T7.id)[0].notes.includes('late'), of(T7.id));
check('многодневная: 10 ч делится 6 ч + 4 ч по рабочим дням', of(T3.id).map((b) => b.duration_min).reduce((a, b) => a + b, 0) === 600 && of(T3.id).length >= 2 && of(T3.id).every((b) => b.duration_min <= 360 && b.parts === of(T3.id).length), of(T3.id));
check('без оценки: блок без длительности с пометкой', of(T4.id).length === 1 && of(T4.id)[0].duration_min === null && of(T4.id)[0].notes.includes('no_estimate'), of(T4.id));
check('связь: зависимая не раньше дня предшественника', of(T5.id)[0]?.day >= of(T1.id)[0]?.day, [of(T1.id), of(T5.id)]);
check('уже стоящая задача — «Уже в календаре», не раскладывается', of(T6.id).length === 0 && L.placed.some((p) => p.id === T6.id && p.reason === 'future' && p.day === add(start, 3)), L.placed);
check('дело разложено', of(item.id, 'item').length === 1 && of(item.id, 'item')[0].duration_min === 30, of(item.id, 'item'));
check('«Можно отложить» предложено неотмеченным', of(later.id, 'item')[0]?.on === false, of(later.id, 'item'));
check('выходные пропущены', L.blocks.every((b) => wd(b.day) < 5), L.blocks.map((b) => b.day));
const dayOf = new Map(L.days.map((d) => [d.date, d]));
const sumOf = (date) => L.blocks.filter((b) => b.day === date && b.duration_min).reduce((a, b) => a + b.duration_min, 0);
check('ни один день не перегружен: уже стоящее (параллельное — один раз) + новое ≤ лимита', [...new Set(L.blocks.map((b) => b.day))].every((d) => dayOf.get(d).load_min + sumOf(d) <= 360), [...new Set(L.blocks.map((b) => b.day))].map((d) => [d, dayOf.get(d).load_min, sumOf(d)]));
check('в загрузке дня — уже стоящий блок', dayOf.get(add(start, 3)).load_min >= 60 && dayOf.get(add(start, 3)).slots.length >= 1, dayOf.get(add(start, 3)));
r = await layout({ start: add(start, 5) });
check('начало в субботу — первый блок в понедельник', r.status === 200 && r.data.blocks[0].day === add(start, 7), r.data.blocks?.[0]);

console.log('\nОшибки расчёта');
for (const [name, body] of [['прошлое', { start: add(today, -1) }], ['дальше года', { start: add(today, 367) }], ['не дата', { start: '2030-02-30' }], ['мусор', { start: '<b>' }]]) {
  r = await layout(body);
  check(`начало «${name}» — 400`, r.status === 400 && r.data.code === 'office_bad_date', r.status);
}
r = await layout({});
check('без начала — с сегодня', r.status === 200 && r.data.start === today, r.data?.start);

console.log('\nСоздание блоков');
const chosen = L.blocks.filter((b) => b.on).map((b) => ({ kind: b.kind, id: b.id, day: b.day, duration_min: b.duration_min }));
r = await apply(chosen);
check('apply — 200, создано столько, сколько прислано', r.status === 200 && r.data.created.length === chosen.length && r.data.skipped.length === 0, r);
check('в базе ровно столько новых блоков', blockCount() === before + chosen.length, [blockCount(), before, chosen.length]);
const t3 = sql(`select group_concat(concat(day, '/', duration_min) order by day) from wp_office_blocks where node_id = ${T3.id}`);
check('части «Длинной» на своих днях', t3 === of(T3.id).map((b) => `${b.day}/${b.duration_min}`).join(','), t3);
check('блок без оценки — без длительности', sql(`select ifnull(duration_min, 'null') from wp_office_blocks where node_id = ${T4.id}`) === 'null');
check('«Можно отложить» не отмечено — не создано', sql(`select count(*) from wp_office_blocks where item_id = ${later.id}`) === '0');
const range = (await s.api(`/calendar?from=${start}&to=${add(start, 6)}`)).data;
const rd = range.days.find((d) => d.date === start);
check('загрузка дня в календаре учитывает новые блоки', rd.load_min >= sumOf(start) && rd.blocks.some((b) => b.node_id === T7.id), rd?.load_min);
const pool = (await s.api('/calendar/pool?status=deadline,in_progress,queued,paused,none')).data;
const pp = pool.projects.find((p) => p.id === P.id);
check('разложенные задачи ушли из «Не распределено»', !pp || ![T1, T2, T3, T4, T7].some((t) => pp.tasks.some((x) => x.id === t.id)), pp?.tasks.map((t) => t.title));
check('неотмеченное дело осталось в «Не распределено»', pool.items.some((i) => i.id === later.id));

console.log('\nПовтор без дублей');
const after = blockCount();
r = await apply(chosen);
check('повторный apply — 200, ничего не создано, всё пропущено', r.status === 200 && r.data.created.length === 0 && r.data.skipped.length === new Set(chosen.map((b) => `${b.kind}${b.id}`)).size, r.data);
check('повторный apply не добавил блоков', blockCount() === after);
r = await layout({ start });
check('повторный расчёт: новых блоков нет, всё «Уже в календаре»', r.status === 200 && r.data.blocks.filter((b) => b.on).length === 0 && r.data.placed.some((p) => p.id === T1.id), r.data.blocks);

console.log('\nПроверка входа apply');
const T8 = await mkNode(D.id, 'Свободная', { estimate_min: 60 });
const ok = { kind: 'node', id: T8.id, day: start, duration_min: 60 };
const bads = [
  ['пустой список', []],
  ['не список', { a: 1 }],
  ['неизвестный вид', [{ ...ok, kind: 'project' }]],
  ['отрицательный id', [{ ...ok, id: -5 }]],
  ['id строкой-мусором', [{ ...ok, id: '1; drop' }]],
  ['день в прошлом', [{ ...ok, day: add(today, -1) }]],
  ['день за горизонтом', [{ ...ok, day: add(today, 366 + 57) }]],
  ['не дата', [{ ...ok, day: 'завтра' }]],
  ['длительность 3', [{ ...ok, duration_min: 3 }]],
  ['длительность 2000', [{ ...ok, duration_min: 2000 }]],
  ['дробная длительность', [{ ...ok, duration_min: 30.5 }]],
  ['лишнее поле', [{ ...ok, start_min: 600 }]],
  ['повтор дня у задачи', [ok, ok]],
  ['больше 200 блоков', Array.from({ length: 201 }, (_, i) => ({ ...ok, day: add(start, i % 50) }))],
];
for (const [name, blocks] of bads) {
  const n = blockCount();
  r = await s.api('/plan/layout/apply', { method: 'POST', body: { blocks } });
  check(`${name} — 400, ничего не создано`, r.status === 400 && blockCount() === n, [r.status, r.data?.code]);
}
for (const [name, id] of [['задача скрытого проекта', TOff.id], ['готовая задача', TDone.id], ['направление', D.id], ['проект', P.id], ['несуществующая', 999999999]]) {
  const n = blockCount();
  r = await apply([ok, { kind: 'node', id, day: start, duration_min: 30 }]);
  check(`${name} — 409, вся раскладка не создана`, r.status === 409 && r.data.code === 'office_stale' && blockCount() === n, [r.status, r.data?.code]);
}
const n0 = blockCount();
r = await apply([ok, { kind: 'item', id: 999999999, day: start, duration_min: 30 }]);
check('чужое или несуществующее дело — 409, ничего не создано', r.status === 409 && blockCount() === n0, r.status);
check('ошибки без внутренностей (нет SQL и путей)', !/wp_office|SELECT|\.php/i.test(JSON.stringify(r.data)), r.data);
const big = await fetch(`${BASE}/wp-json/office/v1/plan/layout/apply`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': s.nonce, Cookie: [...s.cookies].map(([k, v]) => `${k}=${v}`).join('; ') }, body: JSON.stringify({ blocks: [ok], pad: 'x'.repeat(70000) }) });
check('слишком большой запрос — 400', big.status === 400 && blockCount() === n0, big.status);

console.log('\nПрава');
const login = `l${stamp.slice(-8)}`;
await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент', password: `Pw-${stamp}-ok`, projects: [P.id] } });
const c = await new Session().login(login, `Pw-${stamp}-ok`);
check('клиенту POST /plan/layout — 403', (await layout({ start }, c)).status === 403);
const n1 = blockCount();
check('клиенту POST /plan/layout/apply — 403, ничего не создано', (await apply([ok], c)).status === 403 && blockCount() === n1);
const g = await fetch(`${BASE}/wp-json/office/v1/plan/layout`, { method: 'POST' });
check('гостю — 401', g.status === 401, g.status);
const cl = (await s.api('/clients')).data.find((x) => x.login === login);
await s.api(`/clients/${cl.id}`, { method: 'DELETE' });

console.log('\nУборка');
await s.api('/settings', { method: 'PATCH', body: { calendar: { limits_min: oldCal.limits_min, reserve_min: oldCal.reserve_min } } });
await s.api('/plan/sort', { method: 'POST', body: { rows: [{ title: `Уборка ${uw}`, sector: 'drop' }] } });
for (const id of sql(`select id from wp_office_plan_items where user_id = 1 and title like '%${uw}%'`).split('\n').filter(Boolean)) await s.api(`/plan/${id}`, { method: 'DELETE' });
sql(`delete from wp_office_plan_items where node_id in (${P.id}, ${Off.id})`);
for (const p of [P, Off]) {
  await s.api(`/nodes/${p.id}/archive`, { method: 'POST' });
  await s.api(`/nodes/${p.id}`, { method: 'DELETE', body: { confirm: p.title } });
}
check('блоки удалённого проекта убраны', sql(`select count(*) from wp_office_blocks where node_id in (${[T1, T2, T3, T4, T5, T6, T7, T8].map((t) => t.id).join(',')})`) === '0');
summary();
