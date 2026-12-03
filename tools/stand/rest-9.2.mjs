// Сценарий живых запросов шага 9.2: схема 15, категории, срок и оценка, «не показывать в календаре», блоки календаря
// (повторы, многодневные, отметки, «Готово», переносы, порядок), календарь за диапазон, «Не сделано», «Не распределено»,
// лимиты и резерв в настройках, каскады и права.
// Нужны STAND_DIR и клиент mariadb на порту 3307.
// Запуск: STAND_DIR=... node tools/stand/rest-9.2.mjs (стенд поднят через tools/stand/up.sh)
import { execFileSync } from 'node:child_process';
import { Session, check, summary } from './client.mjs';

const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q], { encoding: 'utf8' }).trim();
const code = (r) => r.data?.code;

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const groups = (await s.api('/groups')).data;
const mkProject = async (title) => (await s.api('/projects', { method: 'POST', body: { title, group_id: groups[0].id } })).data;
const mkNode = async (parent_id, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
const patch = (id, body) => s.api(`/nodes/${id}`, { method: 'PATCH', body });
const block = (body) => s.api('/blocks', { method: 'POST', body });
const edit = (id, body) => s.api(`/blocks/${id}`, { method: 'PATCH', body });
const drop = (id, body) => s.api(`/blocks/${id}`, { method: 'DELETE', body });
const done = (id, body = {}) => s.api(`/blocks/${id}/done`, { method: 'POST', body });
const cal = async (from, to) => (await s.api(`/calendar?from=${from}&to=${to}`)).data;
const dayOf = (c, date) => c.days.find((d) => d.date === date);
const add = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const weekday = (date) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
const dbBlocks = (where) => Number(sql(`select count(*) from wp_office_blocks where ${where}`));
const dbMarks = (id) => sql(`select group_concat(concat(day, ':', state) order by day) from wp_office_block_marks where block_id = ${id}`);

console.log('Схема 15');
check('версия схемы 22', Number(sql("select option_value from wp_options where option_name = 'office_db_version'")) >= 22);
check('новые таблицы есть', ['categories', 'blocks', 'block_marks'].every((t) => sql(`show tables like 'wp_office_${t}'`) !== ''));
check('новые столбцы узлов и дел', sql("select count(*) from information_schema.columns where table_schema = 'office' and table_name = 'wp_office_nodes' and column_name in ('due_on','estimate_min','calendar_off','category_id')") === '4'
  && sql("select count(*) from information_schema.columns where table_schema = 'office' and table_name = 'wp_office_plan_items' and column_name in ('due_on','estimate_min','category_id')") === '3');

console.log('\nКатегории');
let r = await s.api('/categories');
const cats0 = r.data;
check('список категорий: массив с id, name, position, projects, items', r.status === 200 && Array.isArray(cats0) && cats0.length >= 1 && ['id', 'name', 'position', 'projects', 'items'].every((k) => k in cats0[0]), cats0);
check('группы проектов не затронуты: категории — отдельный список', JSON.stringify((await s.api('/groups')).data) === JSON.stringify(groups));
r = await s.api('/categories', { method: 'POST', body: { name: `Категория ${uw}` } });
const cat = r.data;
check('новая категория встаёт в конец', r.status === 201 && cat.name === `Категория ${uw}` && cat.projects === 0 && cat.items === 0 && cat.position > cats0.at(-1).position, r);
r = await s.api('/categories', { method: 'POST', body: { name: `категория ${uw}` } });
check('такое же название — 409', r.status === 409 && code(r) === 'office_category_exists', r);
r = await s.api(`/categories/${cat.id}`, { method: 'PATCH', body: { name: `Переименована ${uw}` } });
check('переименование', r.status === 200 && r.data.name === `Переименована ${uw}`, r);
r = await s.api('/categories/987654321', { method: 'PATCH', body: { name: 'x' } });
check('несуществующая категория — 404', r.status === 404, r);
const order = [cat.id, ...cats0.map((c) => c.id)];
r = await s.api('/categories/reorder', { method: 'POST', body: { ids: order } });
check('порядок: новая категория стала первой', r.status === 200 && r.data[0].id === cat.id, r);
r = await s.api('/categories/reorder', { method: 'POST', body: { ids: order.slice(1) } });
check('неполный список порядка — 409', r.status === 409 && code(r) === 'office_reorder_mismatch', r);
await s.api('/categories/reorder', { method: 'POST', body: { ids: [...cats0.map((c) => c.id), cat.id] } });

console.log('\nПроект: категория, срок, «не показывать в календаре»');
const first = (await s.api('/categories')).data[0];
const P = await mkProject(`Календарь ${uw}`);
check('новый проект получает первую категорию списка', P.category_id === first.id && P.calendar_off === false && P.due_on === null, P);
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const T = await mkNode(dir.id, `Задача ${uw}`);
const Sub = await mkNode(T.id, `Подзадача ${uw}`);
check('новая задача: срока и оценки нет', T.due_on === null && T.estimate_min === null, T);
const stampOf = async (id) => sql(`select concat(n.updated_at, '|', p.activity_at) from wp_office_nodes n join wp_office_nodes p on p.id = n.project_id where n.id = ${id}`);
sql(`update wp_office_nodes set updated_at = '2020-01-01 00:00:00', activity_at = '2020-01-01 00:00:00' where project_id = ${P.id}`);
const quiet = await stampOf(T.id);
r = await patch(P.id, { category_id: cat.id });
check('категория проекта меняется', r.status === 200 && r.data.category_id === cat.id, r);
r = await patch(P.id, { category_id: 987654321 });
check('несуществующая категория — 400', r.status === 400 && code(r) === 'office_bad_category', r);
r = await patch(T.id, { category_id: cat.id });
check('у задачи своей категории нет — 400', r.status === 400 && code(r) === 'office_no_category', r);
r = await patch(P.id, { due_on: '2027-03-01', calendar_off: true });
check('срок проекта и «не показывать в календаре»', r.status === 200 && r.data.due_on === '2027-03-01' && r.data.calendar_off === true, r);
r = await patch(P.id, { estimate_min: 60 });
check('оценки у проекта нет — 400', r.status === 400 && code(r) === 'office_no_estimate', r);
r = await patch(dir.id, { due_on: '2027-03-01' });
check('срока у направления нет — 400', r.status === 400 && code(r) === 'office_no_due', r);
r = await patch(T.id, { calendar_off: true });
check('«не показывать в календаре» у задачи нет — 400', r.status === 400 && code(r) === 'office_no_calendar_flag', r);

console.log('\nЗадача: срок и оценка');
r = await patch(T.id, { due_on: '2027-02-10', estimate_min: 300 });
check('срок и оценка сохраняются', r.status === 200 && r.data.due_on === '2027-02-10' && r.data.estimate_min === 300, r);
for (const bad of ['10.02.2027', '2027-02-30', '1999-01-01', 'x']) {
  r = await patch(T.id, { due_on: bad });
  check(`срок «${bad}» — 400`, r.status === 400 && code(r) === 'office_bad_date', r);
}
for (const bad of [4, 60001, 0]) {
  r = await patch(T.id, { estimate_min: bad });
  check(`оценка ${bad} — 400`, r.status === 400 && code(r) === 'office_bad_estimate', r);
}
check('срок, оценка, категория и признак правкой не считаются: время узла и активность проекта прежние', (await stampOf(T.id)) === quiet && (await stampOf(P.id)) === quiet, [quiet, await stampOf(T.id)]);
let tree = (await s.api(`/projects/${P.id}/tree`)).data;
const inTree = tree.directions[0].children.find((n) => n.id === T.id);
check('в дереве у задачи срок и оценка, у проекта срок, категория и признак', inTree.due_on === '2027-02-10' && inTree.estimate_min === 300 && tree.project.due_on === '2027-03-01' && tree.project.category_id === cat.id && tree.project.calendar_off === true, [inTree, tree.project]);
const listed = (await s.api('/projects')).data.find((p) => p.id === P.id);
check('в списке проектов срок, категория и признак', listed.due_on === '2027-03-01' && listed.category_id === cat.id && listed.calendar_off === true, listed);
r = await patch(T.id, { due_on: null, estimate_min: null });
check('null убирает срок и оценку', r.status === 200 && r.data.due_on === null && r.data.estimate_min === null, r);
await patch(P.id, { calendar_off: false, due_on: null });

console.log('\nБлок: создание и проверки');
const today = (await cal('2027-01-01', '2027-01-01')).today;
check('«сегодня» приходит датой', /^\d{4}-\d{2}-\d{2}$/.test(today), today);
r = await block({ node_id: T.id, day: add(today, 1) });
const b1 = r.data;
check('блок только с датой: 201, без времени и длительности', r.status === 201 && b1.node_id === T.id && b1.item_id === null && b1.day === add(today, 1) && b1.start_min === null && b1.duration_min === null && b1.repeat_kind === null && b1.done === false && b1.moved === 0, r);
r = await block({ node_id: T.id, day: add(today, 1), start_min: 600, duration_min: 90 });
const b2 = r.data;
check('блок со временем и длительностью', r.status === 201 && b2.start_min === 600 && b2.duration_min === 90, r);
check('без задачи и дела — 400', code(await block({ day: today })) === 'office_bad_block');
check('задача и дело сразу — 400', code(await block({ node_id: T.id, item_id: 1, day: today })) === 'office_bad_block');
check('блок на проект — 400', code(await block({ node_id: P.id, day: today })) === 'office_bad_block');
check('блок на направление — 400', code(await block({ node_id: dir.id, day: today })) === 'office_bad_block');
check('несуществующая задача — 404', (await block({ node_id: 987654321, day: today })).status === 404);
check('чужое или несуществующее дело — 404', (await block({ item_id: 987654321, day: today })).status === 404);
for (const [name, body] of [
  ['дата не датой', { day: 'завтра' }], ['время 1440', { day: today, start_min: 1440 }], ['длительность 4', { day: today, duration_min: 4 }],
  ['длительность 1441', { day: today, duration_min: 1441 }], ['«по какой день» раньше дня', { day: today, day_end: add(today, -1) }],
  ['«по какой день» тот же день', { day: today, day_end: today }], ['многодневный с длительностью', { day: today, day_end: add(today, 2), duration_min: 60 }],
  ['многодневный с повтором', { day: today, day_end: add(today, 2), repeat_kind: 'daily' }], ['неизвестный повтор', { day: today, repeat_kind: 'hourly' }],
  ['дни недели без дней', { day: today, repeat_kind: 'weekdays' }], ['интервал 0', { day: today, repeat_kind: 'days', repeat_n: 0 }],
  ['интервал 366', { day: today, repeat_kind: 'weeks', repeat_n: 366 }], ['«повторять до» раньше дня', { day: today, repeat_kind: 'daily', repeat_until: add(today, -1) }],
]) {
  r = await block({ node_id: T.id, ...body });
  check(`отказ: ${name}`, r.status === 400 && code(r) === 'office_bad_block', r);
}
check('после отказов блоков у задачи два', dbBlocks(`node_id = ${T.id}`) === 2);

console.log('\nДень календаря: порядок, загрузка, лимит');
await s.api('/settings', { method: 'PATCH', body: { calendar: { limits_min: [360, 360, 360, 360, 360, 0, 0], reserve_min: 0 } } });
let c = await cal(today, add(today, 6));
let d1 = dayOf(c, add(today, 1));
const mine = (day) => day.blocks.filter((b) => b.target.id === T.id || b.target.id === Sub.id);
check('семь дней, у каждого лимит, резерв, загрузка, блоки и сроки', c.days.length === 7 && c.days.every((d) => ['date', 'weekday', 'limit_min', 'reserve_min', 'load_min', 'blocks', 'due'].every((k) => k in d)), c.days[0]);
check('день недели и лимит по нему', c.days.every((d) => d.weekday === weekday(d.date) && d.limit_min === (d.weekday < 5 ? 360 : 0)));
check('сначала блок со временем, затем без времени', mine(d1).map((b) => b.id).join() === `${b2.id},${b1.id}`, mine(d1).map((b) => b.id));
check('у блока задача, проект и категория проекта', mine(d1)[0].target.kind === 'task' && mine(d1)[0].target.title === T.title && mine(d1)[0].target.project.id === P.id && mine(d1)[0].target.category_id === cat.id && mine(d1)[0].target.status === 'none', mine(d1)[0].target);
const load0 = d1.load_min;
check('в загрузку входит длительность, блок без длительности — нет', load0 >= 90 && mine(d1).reduce((n, b) => n + (b.duration_min ?? 0), 0) === 90, load0);
r = await s.api('/calendar?from=2027-01-01&to=2027-03-03');
check('62 дня — можно', r.status === 200 && r.data.days.length === 62, r.status);
r = await s.api('/calendar?from=2027-01-01&to=2027-03-04');
check('63 дня — 400', r.status === 400 && code(r) === 'office_bad_range', r.status);
check('конец раньше начала — 400', code(await s.api('/calendar?from=2027-01-02&to=2027-01-01')) === 'office_bad_range');
check('не даты — 400', code(await s.api('/calendar?from=x&to=y')) === 'office_bad_range');

console.log('\nПорядок блоков без времени');
const b3 = (await block({ node_id: Sub.id, day: add(today, 1) })).data;
r = await s.api('/blocks/reorder', { method: 'POST', body: { day: add(today, 1), ids: [b3.id, b1.id] } });
check('порядок сохранён', r.status === 200 && r.data.ids.join() === `${b3.id},${b1.id}`, r);
d1 = dayOf(await cal(today, add(today, 6)), add(today, 1));
check('в дне: со временем, затем в ручном порядке', mine(d1).map((b) => b.id).join() === `${b2.id},${b3.id},${b1.id}`, mine(d1).map((b) => b.id));
r = await s.api('/blocks/reorder', { method: 'POST', body: { day: add(today, 1), ids: [b3.id, b2.id] } });
check('блок со временем в порядок не входит — 409', r.status === 409 && code(r) === 'office_stale', r);
r = await s.api('/blocks/reorder', { method: 'POST', body: { day: add(today, 2), ids: [b3.id, b1.id] } });
check('блоки другого дня — 409', r.status === 409, r);

console.log('\nПереносы');
r = await edit(b1.id, { day: add(today, 3) });
check('перенос на более позднюю дату: счётчик 1', r.status === 200 && r.data.day === add(today, 3) && r.data.moved === 1, r);
r = await edit(b1.id, { day: add(today, 2) });
check('перенос на более раннюю дату счётчик не меняет', r.data.day === add(today, 2) && r.data.moved === 1, r);
r = await edit(b1.id, { start_min: 540, duration_min: 30 });
check('правка времени и длительности переносом не считается', r.data.start_min === 540 && r.data.duration_min === 30 && r.data.moved === 1, r);
r = await edit(b1.id, { start_min: null });
check('null убирает время, длительность остаётся', r.data.start_min === null && r.data.duration_min === 30, r);
check('пустая правка — 400', code(await edit(b1.id, {})) === 'office_nothing');
check('несуществующий блок — 404', (await edit(987654321, { day: today })).status === 404);

console.log('\nМногодневный блок');
r = await block({ node_id: Sub.id, day: add(today, 2), day_end: add(today, 4) });
const multi = r.data;
check('многодневный создан', r.status === 201 && multi.day_end === add(today, 4) && multi.duration_min === null, r);
c = await cal(today, add(today, 6));
const spans = [2, 3, 4].map((n) => dayOf(c, add(today, n)).blocks.find((b) => b.id === multi.id)?.span);
check('стоит в каждом своём дне с «День N из M»', JSON.stringify(spans) === JSON.stringify([{ n: 1, of: 3 }, { n: 2, of: 3 }, { n: 3, of: 3 }]), spans);
check('в соседних днях его нет', !dayOf(c, add(today, 1)).blocks.some((b) => b.id === multi.id) && !dayOf(c, add(today, 5)).blocks.some((b) => b.id === multi.id));
r = await edit(multi.id, { duration_min: 60 });
check('длительность многодневному не ставится — 400', r.status === 400 && code(r) === 'office_bad_block', r);
r = await edit(multi.id, { day_end: null, duration_min: 60 });
check('без «по какой день» он обычный блок с длительностью', r.status === 200 && r.data.day_end === null && r.data.duration_min === 60, r);
await drop(multi.id);

// Многодневный с общим временем и со своим временем по дням
r = await block({ node_id: Sub.id, day: today, day_end: add(today, 2), start_min: 600, duration_min: 90 });
const mSame = r.data;
check('многодневный с общим временем создан', r.status === 201 && mSame.start_min === 600 && mSame.duration_min === 90 && mSame.day_times === null, r);
c = await cal(today, add(today, 2));
const sameSlots = [0, 1, 2].map((n) => {
  const b = dayOf(c, add(today, n)).blocks.find((x) => x.id === mSame.id);
  return b ? [b.start_min, b.duration_min] : null;
});
check('общее время разложено на каждый день диапазона', JSON.stringify(sameSlots) === JSON.stringify([[600, 90], [600, 90], [600, 90]]), sameSlots);
await drop(mSame.id);

const dtMap = {
  [today]: { start_min: 540, duration_min: 60 },
  [add(today, 1)]: { start_min: 840, duration_min: 120 },
};
r = await block({ node_id: Sub.id, day: today, day_end: add(today, 2), day_times: dtMap });
const mPer = r.data;
check('многодневный со своим временем по дням создан', r.status === 201 && mPer.start_min === null && mPer.duration_min === null && mPer.day_times?.[today]?.start_min === 540, r);
c = await cal(today, add(today, 2));
const perSlots = [0, 1, 2].map((n) => {
  const b = dayOf(c, add(today, n)).blocks.find((x) => x.id === mPer.id);
  return b ? [b.start_min, b.duration_min] : null;
});
check('каждый день получил своё время (третий день — без времени)', JSON.stringify(perSlots) === JSON.stringify([[540, 60], [840, 120], [null, null]]), perSlots);
const td = (await s.api('/calendar/today')).data;
const tdMulti = td.day.blocks.find((x) => x.id === mPer.id);
check('«Сегодня» отдаёт время сегодняшнего дня для многодневного блока', tdMulti?.start_min === 540 && tdMulti?.duration_min === 60, tdMulti);
// Валидация day_times
r = await block({ node_id: Sub.id, day: today, day_times: { [today]: { start_min: 600, duration_min: 60 } } });
check('day_times на однодневном блоке — 400', r.status === 400 && code(r) === 'office_bad_block', r);
r = await block({ node_id: Sub.id, day: today, day_end: add(today, 1), day_times: { [add(today, 5)]: { start_min: 600, duration_min: 60 } } });
check('day_times с датой вне диапазона — 400', r.status === 400 && code(r) === 'office_bad_block', r);
r = await block({ node_id: Sub.id, day: today, day_end: add(today, 1), day_times: { [today]: { start_min: 1400, duration_min: 60 } } });
check('day_times с выходом за 24:00 — 400', r.status === 400 && code(r) === 'office_bad_block', r);
r = await edit(mPer.id, { day_end: null });
check('перевод обратно в один день очищает day_times', r.status === 200 && r.data.day_end === null && r.data.day_times === null, r);
await drop(mPer.id);

console.log('\nПовторы: правила');
const R = await mkNode(dir.id, `Повторы ${uw}`);
const occ = async (rule, from, to) => {
  const made = (await block({ node_id: R.id, ...rule })).data;
  const view = await cal(from, to);
  const days = view.days.filter((d) => d.blocks.some((b) => b.id === made.id)).map((d) => d.date);
  await drop(made.id, { scope: 'series' });
  return days;
};
let got = await occ({ day: '2027-01-04', repeat_kind: 'daily', repeat_until: '2027-01-07' }, '2027-01-01', '2027-01-10');
check('каждый день до даты окончания включительно', got.join() === '2027-01-04,2027-01-05,2027-01-06,2027-01-07', got);
got = await occ({ day: '2027-01-04', repeat_kind: 'weekdays', repeat_days: 0b0010101 }, '2027-01-01', '2027-01-17');
check('по дням недели: пн, ср, пт', got.join() === '2027-01-04,2027-01-06,2027-01-08,2027-01-11,2027-01-13,2027-01-15', got);
got = await occ({ day: '2027-01-05', repeat_kind: 'weekdays', repeat_days: 0b0000001 }, '2027-01-01', '2027-01-17');
check('по дням недели: день начала не в маске — первый повтор в ближайший выбранный день', got.join() === '2027-01-11', got);
got = await occ({ day: '2027-01-04', repeat_kind: 'days', repeat_n: 3 }, '2027-01-05', '2027-01-14');
check('раз в 3 дня, диапазон начинается между повторами', got.join() === '2027-01-07,2027-01-10,2027-01-13', got);
got = await occ({ day: '2027-01-04', repeat_kind: 'weeks', repeat_n: 2 }, '2027-01-01', '2027-02-10');
check('раз в 2 недели', got.join() === '2027-01-04,2027-01-18,2027-02-01', got);
got = (await occ({ day: '2027-01-31', repeat_kind: 'monthly' }, '2027-01-01', '2027-03-03')).concat(await occ({ day: '2027-01-31', repeat_kind: 'monthly' }, '2027-03-04', '2027-05-04'));
check('каждый месяц 31-го: в коротком месяце последний день', got.join() === '2027-01-31,2027-02-28,2027-03-31,2027-04-30', got);
got = (await occ({ day: '2028-02-29', repeat_kind: 'yearly' }, '2028-02-01', '2028-03-10')).concat(await occ({ day: '2028-02-29', repeat_kind: 'yearly' }, '2029-02-01', '2029-03-10'), await occ({ day: '2028-02-29', repeat_kind: 'yearly' }, '2032-02-01', '2032-03-10'));
check('каждый год 29 февраля: в невисокосный год 28-е', got.join() === '2028-02-29,2029-02-28,2032-02-29', got);
got = await occ({ day: '2027-01-04', repeat_kind: 'monthly' }, '2026-12-01', '2027-01-03');
check('до дня начала повторов нет', got.length === 0, got);
check('повторы в базе не размножаются: после проверок у задачи блоков нет', dbBlocks(`node_id = ${R.id}`) === 0);

console.log('\nПовтор: отметка, пропуск, «только этот день», «вся серия»');
r = await block({ node_id: R.id, day: today, repeat_kind: 'daily', start_min: 480, duration_min: 30 });
const ser = r.data;
check('серия создана одной строкой', r.status === 201 && ser.repeat_kind === 'daily' && dbBlocks(`node_id = ${R.id}`) === 1, r);
check('отметка без даты повтора — 400', code(await done(ser.id)) === 'office_bad_date');
check('отметка дня не из серии — 400', code(await done(ser.id, { date: add(today, -1) })) === 'office_bad_date');
r = await done(ser.id, { date: today });
check('«Сделано сегодня»: отмечен один день, задача не «Готово»', r.status === 200 && r.data.done === true && r.data.finished === false && r.data.date === today, r);
c = await cal(today, add(today, 3));
const serIn = (view, n) => dayOf(view, add(today, n)).blocks.find((b) => b.id === ser.id);
check('в календаре сегодня отмечено, завтра нет', serIn(c, 0).done === true && serIn(c, 1).done === false && serIn(c, 0).date === today, [serIn(c, 0), serIn(c, 1)]);
check('статус задачи не изменился', (await s.api(`/projects/${P.id}/tree`)).data.directions[0].children.find((n) => n.id === R.id).status === 'none');
r = await done(ser.id, { date: today, done: false });
check('отметку можно снять', r.status === 200 && serIn(await cal(today, today), 0).done === false, r);
check('правка серии без scope — 400', code(await edit(ser.id, { start_min: 500 })) === 'office_need_scope');
check('удаление серии без scope — 400', code(await drop(ser.id)) === 'office_need_scope');
const loadBefore = dayOf(await cal(today, add(today, 3)), add(today, 1)).load_min;
r = await drop(ser.id, { scope: 'one', date: add(today, 1) });
check('«Убрать» у повтора пропускает один день', r.status === 200 && r.data.deleted === false && r.data.skipped === add(today, 1), r);
c = await cal(today, add(today, 3));
check('пропущенного дня в календаре нет, соседние на месте', !serIn(c, 1) && !!serIn(c, 0) && !!serIn(c, 2));
check('пропущенный повтор в загрузку не входит: день легче на его 30 минут', dayOf(c, add(today, 1)).load_min === loadBefore - 30, [loadBefore, dayOf(c, add(today, 1)).load_min]);
r = await edit(ser.id, { scope: 'one', date: add(today, 2), day: add(today, 5), start_min: 600 });
const single = r.data;
check('«Только этот день»: отдельный блок на новой дате, время новое, длительность серии, счётчик 1', r.status === 200 && single.id !== ser.id && single.day === add(today, 5) && single.repeat_kind === null && single.start_min === 600 && single.duration_min === 30 && single.moved === 1, r);
c = await cal(today, add(today, 6));
check('день серии пропущен, отдельный блок и повтор серии стоят на новой дате', !serIn(c, 2) && dayOf(c, add(today, 5)).blocks.some((b) => b.id === single.id) && !!serIn(c, 5));
check('отметки серии: два пропуска', dbMarks(ser.id) === `${add(today, 1)}:skipped,${add(today, 2)}:skipped`, dbMarks(ser.id));
check('«только этот день» с датой не из серии — 400', code(await edit(ser.id, { scope: 'one', date: add(today, -3), day: today })) === 'office_bad_date');
check('один день серии повтором не становится — 400', code(await edit(ser.id, { scope: 'one', date: add(today, 3), repeat_kind: 'daily' })) === 'office_bad_block');
await done(ser.id, { date: today });
r = await edit(ser.id, { scope: 'series', repeat_kind: 'days', repeat_n: 2, start_min: 510 });
check('«Вся серия»: правило меняется, счётчик переносов прежний', r.status === 200 && r.data.repeat_kind === 'days' && r.data.repeat_n === 2 && r.data.start_min === 510 && r.data.moved === 0, r);
check('прошлые отметки сохранены', dbMarks(ser.id).startsWith(`${today}:done`), dbMarks(ser.id));
c = await cal(today, add(today, 6));
check('повторы идут через день, пропуск остался пропуском', !!serIn(c, 0) && !serIn(c, 1) && !serIn(c, 2) && !serIn(c, 3) && !!serIn(c, 4) && !!serIn(c, 6), [0, 1, 2, 3, 4, 5, 6].map((n) => !!serIn(c, n)));
await drop(single.id);

console.log('\n«Задача готова» у повтора и «Готово» в любом месте');
const future = (await block({ node_id: R.id, day: add(today, 10), duration_min: 60 })).data;
const past = sql(`insert into wp_office_blocks (user_id, node_id, day, position, created_at, updated_at) select user_id, node_id, '${add(today, -2)}', 1, now(), now() from wp_office_blocks where id = ${ser.id}; select last_insert_id()`);
await done(ser.id, { date: today, done: false });
r = await done(ser.id, { date: today, finish: true });
check('«Задача готова»: отметка дня и статус «Готово»', r.status === 200 && r.data.finished === true, r);
tree = (await s.api(`/projects/${P.id}/tree`)).data;
check('задача стала «Готово»', tree.directions[0].children.find((n) => n.id === R.id).status === 'done');
check('серия закончена сегодняшним днём', sql(`select repeat_until from wp_office_blocks where id = ${ser.id}`) === today);
check('будущий блок убран', dbBlocks(`id = ${future.id}`) === 0);
check('прошедший несделанный блок отмечен', sql(`select is_done from wp_office_blocks where id = ${past}`) === '1');
c = await cal(today, add(today, 6));
check('после сегодняшнего дня повторов нет', [1, 2, 3, 4, 5, 6].every((n) => !serIn(c, n)) && serIn(c, 0).done === true);
await patch(R.id, { status: 'in_progress' });
check('возврат из «Готово» блоки не восстанавливает', dbBlocks(`id = ${future.id}`) === 0 && sql(`select repeat_until from wp_office_blocks where id = ${ser.id}`) === today);

const K = await mkNode(dir.id, `Канбан ${uw}`);
const kPast = (await block({ node_id: K.id, day: today })).data;
const kFuture = (await block({ node_id: K.id, day: add(today, 4) })).data;
const kSeries = (await block({ node_id: K.id, day: add(today, 2), repeat_kind: 'daily' })).data;
r = await s.api('/board/move', { method: 'POST', body: { id: K.id, status: 'done' } });
check('перенос карточки в «Готово» на канбане', r.status === 200, r);
check('сегодняшний блок отмечен, будущий и будущая серия убраны', sql(`select is_done from wp_office_blocks where id = ${kPast.id}`) === '1' && dbBlocks(`id in (${kFuture.id}, ${kSeries.id})`) === 0, sql(`select id, is_done from wp_office_blocks where node_id = ${K.id}`));

console.log('\nГалочка у блока без повтора');
const G = await mkNode(dir.id, `Галочка ${uw}`);
const g1 = (await block({ node_id: G.id, day: today, duration_min: 60 })).data;
const g2 = (await block({ node_id: G.id, day: add(today, 1), duration_min: 60 })).data;
r = await done(g1.id);
check('несделанных блоков два: отмечен только блок, задача не «Готово»', r.status === 200 && r.data.block.done === true && r.data.finished === false, r);
r = await done(g1.id, { done: false });
check('отметка снята', r.data.block.done === false && r.data.finished === false, r);
await done(g1.id);
r = await done(g2.id, { finish: false });
check('«Сделано сегодня» у последнего блока: задача не «Готово»', r.data.block.done === true && r.data.finished === false, r);
await done(g2.id, { done: false });
r = await done(g2.id);
check('единственный несделанный блок без повтора: галочка закрывает задачу', r.data.block.done === true && r.data.finished === true, r);
check('статус «Готово»', (await s.api(`/projects/${P.id}/tree`)).data.directions[0].children.find((n) => n.id === G.id).status === 'done');

console.log('\nЭкран задачи: блоки и «распределено»');
await patch(T.id, { estimate_min: 300, due_on: add(today, 7) });
r = await s.api(`/nodes/${T.id}/blocks`);
check('блоки задачи: оценка, распределено, срок, сегодня', r.status === 200 && r.data.estimate_min === 300 && r.data.planned_min === 120 && r.data.due_on === add(today, 7) && r.data.today === today && r.data.blocks.length === 2, r.data);
check('блоки по дням, у каждого «open»', r.data.blocks.map((b) => b.id).join() === `${b2.id},${b1.id}` && r.data.blocks.every((b) => b.open === true), r.data.blocks);
// Шаг 9.2.1: «next» у серии — ближайший повтор без отметки: с ним экран задачи открывает окно «Когда».
const nx = (await block({ node_id: T.id, day: add(today, -1), repeat_kind: 'daily' })).data;
const nextOf = async () => (await s.api(`/nodes/${T.id}/blocks`)).data.blocks.find((b) => b.id === nx.id).next;
check('«next» серии — сегодня', (await nextOf()) === today, await nextOf());
await s.api(`/blocks/${nx.id}`, { method: 'DELETE', body: { scope: 'one', date: today } });
check('убранный повтор в «next» не попадает — завтра', (await nextOf()) === add(today, 1), await nextOf());
await s.api(`/blocks/${nx.id}/done`, { method: 'POST', body: { date: add(today, 1) } });
check('сделанный повтор тоже — послезавтра', (await nextOf()) === add(today, 2), await nextOf());
await s.api(`/blocks/${nx.id}`, { method: 'PATCH', body: { scope: 'series', repeat_until: add(today, 1) } });
r = (await s.api(`/nodes/${T.id}/blocks`)).data.blocks.find((b) => b.id === nx.id);
check('свободных повторов не осталось — «next» пуст', r.next === null, r);
await s.api(`/blocks/${nx.id}`, { method: 'DELETE', body: { scope: 'series' } });
check('блоки проекта не отдаются — 400', (await s.api(`/nodes/${P.id}/blocks`)).status === 400);
check('несуществующая задача — 404', (await s.api('/nodes/987654321/blocks')).status === 404);

console.log('\nСроки в днях');
c = await cal(today, add(today, 7));
check('срок задачи стоит в своём дне', dayOf(c, add(today, 7)).due.some((t) => t.kind === 'task' && t.id === T.id && t.due_on === add(today, 7)), dayOf(c, add(today, 7)).due);
await patch(P.id, { due_on: add(today, 6) });
c = await cal(today, add(today, 7));
check('срок проекта стоит в своём дне', dayOf(c, add(today, 6)).due.some((t) => t.kind === 'project' && t.id === P.id), dayOf(c, add(today, 6)).due);

console.log('\n«Не сделано»');
const M = await mkNode(dir.id, `Просрочка ${uw}`);
const userId = sql(`select user_id from wp_office_blocks where id = ${b1.id}`);
const raw = (cols, vals) => sql(`insert into wp_office_blocks (user_id, node_id, ${cols}, position, created_at, updated_at) values (${userId}, ${M.id}, ${vals}, 1, now(), now()); select last_insert_id()`);
const mPast = Number(raw('day', `'${add(today, -3)}'`));
const mDone = Number(raw('day, is_done', `'${add(today, -3)}', 1`));
const mMulti = Number(raw('day, day_end', `'${add(today, -5)}', '${add(today, -1)}'`));
const mMultiOn = Number(raw('day, day_end', `'${add(today, -5)}', '${today}'`));
const mSeries = Number(raw('day, repeat_kind', `'${add(today, -6)}', 'daily'`));
const mSeriesOk = Number(raw('day, repeat_kind', `'${add(today, -6)}', 'daily'`));
sql(`insert into wp_office_block_marks (block_id, day, state) values (${mSeriesOk}, '${add(today, -1)}', 'done')`);
await patch(M.id, { due_on: add(today, -1) });
const missed = (view) => view.missed.filter((m) => (m.block?.target ?? m.target).id === M.id);
c = await cal(today, today);
let mm = missed(c);
const ids = mm.filter((m) => m.type === 'block').map((m) => m.block.id);
check('прошедший блок без отметки попал в список', ids.includes(mPast));
check('сделанный блок не попал', !ids.includes(mDone));
check('многодневный, последний день которого прошёл, попал; идущий сегодня — нет', ids.includes(mMulti) && !ids.includes(mMultiOn), ids);
const sm = mm.find((m) => m.type === 'block' && m.block.id === mSeries);
check('у серии — только последний прошедший повтор', ids.filter((i) => i === mSeries).length === 1 && sm.date === add(today, -1) && sm.block.date === add(today, -1), sm);
check('серия с отметкой на последнем прошедшем повторе не попала', !ids.includes(mSeriesOk));
check('задача с прошедшим сроком попала строкой срока', mm.some((m) => m.type === 'due' && m.target.kind === 'task' && m.date === add(today, -1)), mm.filter((m) => m.type === 'due'));
check('список по дате, сначала давнее', c.missed.map((m) => m.date).join() === [...c.missed.map((m) => m.date)].sort().join());
r = await edit(mPast, { day: today });
check('«На сегодня»: дата сегодняшняя, счётчик переносов 1', r.data.day === today && r.data.moved === 1, r);
r = await drop(mSeries, { scope: 'one', date: add(today, -1) });
check('«Убрать» у серии пропускает этот повтор', r.data.skipped === add(today, -1), r);
mm = missed(await cal(today, today));
check('после действий блока и серии в списке нет', !mm.some((m) => m.type === 'block' && [mPast, mSeries].includes(m.block.id)), mm);
await patch(M.id, { status: 'done' });
mm = missed(await cal(today, today));
check('задача «Готово»: срок из списка ушёл, её прошедшие блоки отмечены', mm.length === 0, mm);
await patch(P.id, { due_on: add(today, -2) });
c = await cal(today, today);
check('просроченный срок проекта — строкой', c.missed.some((m) => m.type === 'due' && m.target.kind === 'project' && m.target.id === P.id));
await patch(P.id, { due_on: null });

console.log('\nДело: срок, оценка, категория, блоки');
r = await s.api('/plan', { method: 'POST', body: { items: [{ title: `Дело ${uw}`, sector: 'do', steps: [] }, { title: `Дело два ${uw}`, sector: 'plan', steps: [] }] } });
const item = r.data.items.find((i) => i.title === `Дело ${uw}`);
const item2 = r.data.items.find((i) => i.title === `Дело два ${uw}`);
check('у нового дела срока, оценки и категории нет', item.due_on === null && item.estimate_min === null && item.category_id === null, item);
r = await s.api(`/plan/${item.id}`, { method: 'PATCH', body: { due_on: add(today, 2), estimate_min: 45, category_id: cat.id } });
check('срок, оценка и категория дела', r.status === 200 && r.data.due_on === add(today, 2) && r.data.estimate_min === 45 && r.data.category_id === cat.id && r.data.title === item.title, r);
check('плохой срок дела — 400', code(await s.api(`/plan/${item.id}`, { method: 'PATCH', body: { due_on: 'x' } })) === 'office_bad_date');
check('несуществующая категория дела — 400', code(await s.api(`/plan/${item.id}`, { method: 'PATCH', body: { category_id: 987654321 } })) === 'office_bad_category');
const planned = (await s.api('/plan')).data.items.find((i) => i.id === item.id);
check('GET /plan отдаёт поля календаря', planned.due_on === add(today, 2) && planned.estimate_min === 45 && planned.category_id === cat.id, planned);
check('у нового дела метки нет', item.flag === 'none' && planned.flag === 'none', planned);
r = await s.api(`/plan/${item.id}`, { method: 'PATCH', body: { flag: 'important' } });
check('метка дела «важное»: ответ и GET /plan', r.status === 200 && r.data.flag === 'important' && (await s.api('/plan')).data.items.find((i) => i.id === item.id).flag === 'important', r);
check('метка дела в базе', sql(`select flag from wp_office_plan_items where id = ${item.id}`) === 'important');
check('другие поля дела метка не тронула', r.data.due_on === add(today, 2) && r.data.estimate_min === 45 && r.data.category_id === cat.id && r.data.title === item.title, r);
check('неизвестная метка — 400', (await s.api(`/plan/${item.id}`, { method: 'PATCH', body: { flag: 'big' } })).status === 400);
r = await s.api(`/plan/${item.id}`, { method: 'PATCH', body: { flag: 'urgent' } });
check('метка дела «важное и срочное»', r.status === 200 && r.data.flag === 'urgent');
r = await s.api('/plan', { method: 'POST', body: { items: [{ title: `С меткой ${uw}`, flag: 'important' }, { title: `Без метки ${uw}`, flag: 'none' }] } });
check('дело создаётся сразу с меткой; «none» — без метки', r.status === 201 && r.data.items.find((i) => i.title === `С меткой ${uw}`).flag === 'important' && r.data.items.find((i) => i.title === `Без метки ${uw}`).flag === 'none', r);
check('«Не распределено» отдаёт метку дела', (await s.api('/calendar/pool')).data.items.find((i) => i.title === `С меткой ${uw}`)?.flag === 'important');
check('создание с неизвестной меткой — 400', (await s.api('/plan', { method: 'POST', body: { items: [{ title: `Плохая ${uw}`, flag: 'big' }] } })).status === 400 && sql(`select count(*) from wp_office_plan_items where title = 'Плохая ${uw}'`) === '0');
r = await block({ item_id: item.id, day: add(today, 1), start_min: 900, duration_min: 45 });
const ib = r.data;
check('блок на дело', r.status === 201 && ib.item_id === item.id && ib.node_id === null, r);
c = await cal(today, add(today, 3));
const ibIn = dayOf(c, add(today, 1)).blocks.find((b) => b.id === ib.id);
check('в дне: дело со своей категорией и меткой', ibIn.target.kind === 'item' && ibIn.target.title === item.title && ibIn.target.category_id === cat.id && ibIn.target.flag === 'urgent', ibIn);
r = await s.api(`/plan/${item.id}`, { method: 'PATCH', body: { flag: 'none' } });
c = await cal(today, add(today, 3));
check('метку можно снять: в базе пусто, в дне «none»', r.data.flag === 'none' && sql(`select ifnull(flag, 'NULL') from wp_office_plan_items where id = ${item.id}`) === 'NULL' && dayOf(c, add(today, 1)).blocks.find((b) => b.id === ib.id).target.flag === 'none');
check('срок дела стоит в своём дне', dayOf(c, add(today, 2)).due.some((t) => t.kind === 'item' && t.id === item.id));
const ib2 = (await block({ item_id: item2.id, day: add(today, 3) })).data;
r = await done(ib2.id);
check('единственный блок дела: галочка закрывает дело', r.data.finished === true && (await s.api('/plan')).data.items.find((i) => i.id === item2.id).done === true, r);

console.log('\n«Не распределено»');
const N1 = await mkNode(dir.id, `Свободная ${uw}`);
const N2 = await mkNode(dir.id, `Частично ${uw}`);
const N3 = await mkNode(dir.id, `Пауза ${uw}`);
await patch(N2.id, { estimate_min: 180 });
await block({ node_id: N2.id, day: add(today, 1), duration_min: 60 });
await patch(N3.id, { status: 'paused' });
const pool = async (q = '') => (await s.api(`/calendar/pool${q}`)).data;
let pl = await pool();
const pp = pl.projects.find((p) => p.id === P.id);
const names = (list) => list.map((t) => t.id);
check('задача без блоков — в списке', names(pp.tasks).includes(N1.id));
check('задача с будущим блоком и без остатка — не в списке', !names(pp.tasks).includes(T.id) || pp.tasks.find((t) => t.id === T.id).left_min > 0, pp.tasks.find((t) => t.id === T.id));
const part = pp.tasks.find((t) => t.id === N2.id);
check('оценка больше суммы блоков: «осталось N из M»', part && part.left_min === 120 && part.estimate_min === 180 && part.planned_min === 60, part);
check('по умолчанию статусы «В работе» и «Без статуса»: «Пауза» и «Готово» не входят', !names(pp.tasks).includes(N3.id) && !names(pp.tasks).includes(G.id) && !names(pp.tasks).includes(M.id));
pl = await pool('?status=paused');
check('фильтр статуса: только «Пауза»', names(pl.projects.find((p) => p.id === P.id).tasks).join() === String(N3.id), pl.projects.find((p) => p.id === P.id));
pl = await pool(`?project=${P.id}`);
check('фильтр проекта: один проект и без дел', pl.projects.length === 1 && pl.projects[0].id === P.id && pl.items.length === 0, [pl.projects.length, pl.items.length]);
pl = await pool('?project=items');
check('«только дела»: проектов нет, дело с будущим блоком и закрытое дело не входят', pl.projects.length === 0 && !pl.items.some((i) => [item.id, item2.id].includes(i.id)), pl.items.map((i) => i.id));
await drop(ib.id);
pl = await pool('?project=items');
check('дело без будущего блока — в списке', pl.items.some((i) => i.id === item.id && i.category_id === cat.id), pl.items);
check('плохой фильтр — 400', code(await s.api('/calendar/pool?project=abc')) === 'office_bad_filter');
await patch(P.id, { calendar_off: true });
pl = await pool();
check('проект с «не показывать в календаре» не предлагается', !pl.projects.some((p) => p.id === P.id));
c = await cal(today, add(today, 7));
check('уже поставленные блоки и сроки его задач остаются', mine(dayOf(c, add(today, 1))).length > 0 && dayOf(c, add(today, 7)).due.some((t) => t.id === T.id));
await patch(P.id, { calendar_off: false });

console.log('\nНастройки: лимиты и резерв');
const set = (calendar) => s.api('/settings', { method: 'PATCH', body: { calendar } });
r = await set({ limits_min: [480, 480, 480, 480, 300, 120, 0], reserve_min: 60 });
check('лимиты и резерв сохранены', r.status === 200 && r.data.calendar.limits_min.join() === '480,480,480,480,300,120,0' && r.data.calendar.reserve_min === 60, r);
check('GET /settings отдаёт календарь', (await s.api('/settings')).data.calendar.reserve_min === 60);
c = await cal(today, add(today, 6));
check('лимит дня — по дню недели, резерв только в дни с лимитом', c.days.every((d) => d.limit_min === [480, 480, 480, 480, 300, 120, 0][d.weekday] && d.reserve_min === (d.limit_min > 0 ? 60 : 0)), c.days.map((d) => [d.weekday, d.limit_min, d.reserve_min]));
r = await set({ reserve_min: 121 });
check('резерв больше лимита рабочего дня — 400', r.status === 400 && code(r) === 'office_bad_calendar', r);
r = await set({ limits_min: [480, 480, 480, 480, 300, 30, 0] });
check('лимит меньше резерва — 400', r.status === 400 && code(r) === 'office_bad_calendar', r);
for (const bad of [{ limits_min: [1, 2, 3] }, { limits_min: [0, 0, 0, 0, 0, 0, 1441] }, { limits_min: 'x' }, { reserve_min: -1 }, { reserve_min: 'x' }]) {
  r = await set(bad);
  check(`отказ: ${JSON.stringify(bad)}`, r.status === 400 && code(r) === 'office_bad_calendar', r);
}
check('после отказов настройки прежние', (await s.api('/settings')).data.calendar.limits_min.join() === '480,480,480,480,300,120,0');
r = await set({ limits_min: [0, 0, 0, 0, 0, 0, 0] });
check('все дни выходные: резерв остаётся числом, в днях он 0', r.status === 200 && (await cal(today, today)).days[0].reserve_min === 0, r);
await set({ limits_min: [360, 360, 360, 360, 360, 0, 0], reserve_min: 0 });
r = await s.api('/settings', { method: 'PATCH', body: { comment_mail: (await s.api('/settings')).data.comment_mail } });
check('прежние настройки сохраняются как раньше', r.status === 200 && r.data.max_file_mb > 0, r);

console.log('\nАрхив и каскады');
const A = await mkNode(dir.id, `Архивная ${uw}`);
const ASub = await mkNode(A.id, `Вложенная ${uw}`);
const ab = (await block({ node_id: ASub.id, day: add(today, 2), repeat_kind: 'daily' })).data;
await done(ab.id, { date: add(today, 2) });
await patch(ASub.id, { due_on: add(today, 2) });
const seen = async () => dayOf(await cal(today, add(today, 3)), add(today, 2));
check('до архива блок и срок видны', (await seen()).blocks.some((b) => b.id === ab.id) && (await seen()).due.some((t) => t.id === ASub.id));
await s.api(`/nodes/${A.id}/archive`, { method: 'POST' });
check('блоки и сроки внутри архивной задачи скрыты', !(await seen()).blocks.some((b) => b.id === ab.id) && !(await seen()).due.some((t) => t.id === ASub.id));
check('блок в архив — 409', code(await block({ node_id: ASub.id, day: today })) === 'office_archived');
check('в базе блок остался', dbBlocks(`id = ${ab.id}`) === 1);
await s.api(`/nodes/${A.id}/restore`, { method: 'POST' });
check('возврат из архива возвращает блок', (await seen()).blocks.some((b) => b.id === ab.id));
await s.api(`/nodes/${A.id}/archive`, { method: 'POST' });
r = await s.api(`/nodes/${A.id}`, { method: 'DELETE' });
check('удаление задачи удаляет блоки и отметки поддерева', r.status === 200 && dbBlocks(`id = ${ab.id}`) === 0 && sql(`select count(*) from wp_office_block_marks where block_id = ${ab.id}`) === '0', r);

const Q = await mkProject(`Другой ${uw}`);
const dirQ = (await s.api(`/projects/${Q.id}/tree`)).data.directions[0];
r = await s.api(`/nodes/${T.id}/move`, { method: 'POST', body: { parent_id: dirQ.id } });
check('перенос задачи в другой проект блоки не трогает', r.status === 200 && dbBlocks(`node_id = ${T.id}`) === 2 && dbBlocks(`node_id = ${Sub.id}`) === 1, [dbBlocks(`node_id = ${T.id}`), dbBlocks(`node_id = ${Sub.id}`)]);
c = await cal(today, add(today, 3));
check('у блока теперь новый проект и его категория', mine(dayOf(c, add(today, 1)))[0].target.project.id === Q.id && mine(dayOf(c, add(today, 1)))[0].target.category_id === Q.category_id);

const ib3 = (await block({ item_id: item.id, day: add(today, 1), repeat_kind: 'daily' })).data;
await done(ib3.id, { date: add(today, 1) });
r = await s.api(`/plan/${item.id}`, { method: 'DELETE' });
check('удаление дела удаляет его блоки и отметки', r.status === 200 && dbBlocks(`item_id = ${item.id}`) === 0 && sql(`select count(*) from wp_office_block_marks where block_id = ${ib3.id}`) === '0', r);
r = await s.api('/plan/clear-done', { method: 'POST' });
check('«Убрать выполненные» удаляет и блоки закрытых дел', r.status === 200 && dbBlocks(`item_id = ${item2.id}`) === 0, r);

r = await s.api(`/categories/${cat.id}`, { method: 'DELETE' });
check('категория удаляется, даже если занята', r.status === 200 && r.data.deleted === true, r);
check('проект остался без категории', (await s.api(`/projects/${P.id}/tree`)).data.project.category_id === null);
check('удалённая категория — 404', (await s.api(`/categories/${cat.id}`, { method: 'DELETE' })).status === 404);

console.log('\nКакие задачи в календаре (GET /calendar/planned, № 880)');
const pdir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const pOne = await mkNode(pdir.id, `Планируется ${uw}`);
const pDone = await mkNode(pdir.id, `Сделано ${uw}`);
const pRep = await mkNode(pdir.id, `Повтор ${uw}`);
const pNone = await mkNode(pdir.id, `Без блоков ${uw}`);
const pPast = await mkNode(pdir.id, `Прошлый блок ${uw}`);
const bOne1 = (await block({ node_id: pOne.id, day: add(today, 5), start_min: 600, duration_min: 30 })).data;
await block({ node_id: pOne.id, day: add(today, 2) });
const bDone = (await block({ node_id: pDone.id, day: today })).data;
await done(bDone.id, { finish: false });
await block({ node_id: pRep.id, day: today, repeat_kind: 'daily' });
await block({ node_id: pPast.id, day: add(today, -2) });
r = await s.api('/calendar/planned');
const pln = r.data.nodes ?? {};
check('ответ: сегодня и словарь задач', r.status === 200 && r.data.today === today && typeof pln === 'object', r.data);
check('задача с двумя блоками: число блоков и ближайший день', pln[pOne.id]?.blocks === 2 && pln[pOne.id]?.next === add(today, 2), pln[pOne.id]);
check('отмеченный блок не держит задачу в календаре', !(pDone.id in pln), pln[pDone.id]);
check('серия повтора: в календаре, ближайший день не раньше сегодня', pln[pRep.id]?.blocks === 1 && pln[pRep.id]?.next >= today, pln[pRep.id]);
check('прошлый блок без отметки: в календаре (как «не сделано» на экране задачи), дня впереди нет', pln[pPast.id]?.blocks === 1 && pln[pPast.id]?.next === null, pln[pPast.id]);
check('задачи без блоков нет в ответе', !(pNone.id in pln));
const forNode = (await s.api(`/nodes/${pOne.id}/blocks`)).data;
check('то же число блоков, что в «В календаре» экрана задачи', forNode.blocks.filter((b) => (b.repeat_kind ? b.open : !b.done)).length === pln[pOne.id].blocks);
await drop(bOne1.id);
check('убрали блок — число блоков уменьшилось', (await s.api('/calendar/planned')).data.nodes[pOne.id]?.blocks === 1);

console.log('\nПрава: клиенту календарь закрыт');
const login = `k${stamp.slice(-8)}`;
const pass = `Pw-${stamp}-ok`;
await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент календаря', password: pass, projects: [P.id, Q.id] } });
const cl = await new Session().login(login, pass);
await patch(N1.id, { due_on: add(today, 3), estimate_min: 60 });
const routes = [
  ['GET', `/calendar?from=${today}&to=${today}`], ['GET', '/calendar/pool'], ['GET', '/calendar/planned'], ['GET', '/categories'], ['GET', `/nodes/${N1.id}/blocks`], ['GET', '/settings'],
  ['POST', '/blocks', { node_id: N1.id, day: today }], ['PATCH', `/blocks/${b1.id}`, { day: today }], ['DELETE', `/blocks/${b1.id}`], ['POST', `/blocks/${b1.id}/done`, {}],
  ['POST', '/blocks/reorder', { day: today, ids: [b1.id] }], ['POST', '/categories', { name: 'x' }], ['PATCH', `/categories/${first.id}`, { name: 'x' }],
  ['DELETE', `/categories/${first.id}`], ['POST', '/categories/reorder', { ids: [first.id] }], ['PATCH', `/nodes/${N1.id}`, { due_on: today }], ['PATCH', '/settings', { calendar: { reserve_min: 0 } }],
];
const open = [];
for (const [method, path, body] of routes) {
  r = await cl.api(path, { method, body });
  if (r.status !== 403) open.push(`${method} ${path} → ${r.status}`);
}
check(`клиенту все ${routes.length} маршрутов календаря отвечают 403`, open.length === 0, open);
const ct = (await cl.api(`/projects/${P.id}/tree`)).data;
const flat = JSON.stringify([ct, (await cl.api('/projects')).data]);
check('клиент видит проект и задачу', ct.directions[0].children.some((n) => n.id === N1.id));
check('в ответах клиенту нет срока, оценки, категории и признака календаря', !/due_on|estimate_min|category_id|calendar_off/.test(flat), flat.match(/due_on|estimate_min|category_id|calendar_off/g));
check('блок клиента не изменился', dbBlocks(`id = ${b1.id}`) === 1 && sql(`select day from wp_office_blocks where id = ${b1.id}`) === add(today, 2));

summary();
