// Сценарий живых запросов шага «Задача без направления» (DECISIONS № 719): неявное «Общее» в дереве, канбане, поиске,
// календаре, чек-листах в работе, у клиента; второе направление, переименование и архив возвращают обычный вид.
// Запуск: node tools/stand/rest-flat.mjs (стенд поднят через tools/stand/up.sh)
import { Session, check, summary } from './client.mjs';

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const G = (await s.api('/groups')).data[0].id;
const mkProject = async (title) => (await s.api('/projects', { method: 'POST', body: { title, group_id: G } })).data;
const mk = async (parent_id, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
const tree = async (id, ses = s) => (await ses.api(`/projects/${id}/tree`)).data;
const patch = (id, body) => s.api(`/nodes/${id}`, { method: 'PATCH', body });

console.log('Новый проект: «Общее» неявное');
const P = await mkProject(`Плоский ${uw}`);
let t = await tree(P.id);
const gen = t.directions[0];
check('одно направление «Общее» с пометкой implicit', t.directions.length === 1 && gen.title === 'Общее' && gen.implicit === true, t.directions);
check('новое «Общее» лежит в левой колонке (dir_col 0)', gen.dir_col === 0, gen);
const t1 = await mk(gen.id, `Задача один ${uw}`);
const sub = await mk(t1.id, `Подзадача ${uw}`);
await patch(t1.id, { status: 'in_progress' });

const board = (await s.api(`/projects/${P.id}/board`)).data;
check('канбан: направление помечено implicit', board.directions.length === 1 && board.directions[0].implicit === true, board.directions);

const found = (q) => s.api(`/search?q=${encodeURIComponent(q)}`).then((r) => r.data);
let res = await found(`Задача один ${uw}`);
let hit = res.nodes.items.find((n) => n.id === t1.id);
check('поиск: путь задачи — только проект', hit && hit.path.map((c) => c.title).join(' / ') === `Плоский ${uw}`, hit?.path);
res = await found(`Подзадача ${uw}`);
hit = res.nodes.items.find((n) => n.id === sub.id);
check('поиск: путь подзадачи — проект и задача', hit && hit.path.map((c) => c.title).join(' / ') === `Плоский ${uw} / Задача один ${uw}`, hit?.path);
res = await found('Общее');
check('поиск: неявное «Общее» не находится', !res.nodes.items.some((n) => n.id === gen.id), res.nodes.items.map((n) => n.id));

const pool = (await s.api('/calendar/pool')).data;
const pp = pool.projects.find((p) => p.id === P.id);
check('календарь, «Все проекты»: у плоского проекта нет групп направлений, задачи прямо в проекте', pp && pp.dirs.length === 0 && pp.tasks.some((x) => x.id === t1.id), pp);

const list = (await s.api('/checklists', { method: 'POST', body: { node_id: P.id, task_id: t1.id } })).data;
await s.api('/checklist-items', { method: 'POST', body: { checklist_id: list.id, text: 'пункт' } });
const act = (await s.api('/checklists/active')).data.find((g) => g.project.id === P.id);
const actTask = act?.tasks.find((x) => x.id === t1.id);
check('чек-листы в работе: путь задачи без «Общее»', actTask && actTask.path.length === 0, act);

const exp = (await s.api(`/export/${P.id}?mode=full`)).data.markdown;
check('выгрузка: формат прежний, «Общее» строкой направления', exp.includes('## Направление: Общее') && exp.includes(`### Задача: Задача один ${uw}`), exp);

console.log('\nКлиент');
const clogin = `fl${stamp.slice(-7)}`;
const cpass = `Pw-${stamp}-ok`;
await s.api('/clients', { method: 'POST', body: { login: clogin, email: `${clogin}@example.com`, name: 'Клиент плоского', password: cpass, projects: [P.id] } });
const c = await new Session().login(clogin, cpass);
const ct = await tree(P.id, c);
check('клиент: «Общее» неявное', ct.directions.length === 1 && ct.directions[0].implicit === true, ct.directions);
const csearch = (await c.api(`/search?q=${encodeURIComponent(`Задача один ${uw}`)}`)).data;
const chit = csearch.nodes.items.find((n) => n.id === t1.id);
check('клиент: путь задачи в поиске — только проект', chit && chit.path.length === 1, chit?.path);

console.log('\nВторое направление');
const d2 = await mk(P.id, `Дизайн ${uw}`);
t = await tree(P.id);
check('два направления: пометки нет ни у одного', t.directions.length === 2 && t.directions.every((d) => !d.implicit), t.directions);
res = await found(`Задача один ${uw}`);
hit = res.nodes.items.find((n) => n.id === t1.id);
check('поиск: путь снова с «Общее»', hit && hit.path.map((c2) => c2.title).join(' / ') === `Плоский ${uw} / Общее`, hit?.path);
const pool2 = (await s.api('/calendar/pool')).data.projects.find((p) => p.id === P.id);
check('календарь: группы направлений вернулись', pool2.dirs.length === 2, pool2.dirs);

await patch(d2.id, { client_hidden: true });
const ct2 = await tree(P.id, c);
check('клиент: второе скрыто от него — для него «Общее» снова неявное', ct2.directions.length === 1 && ct2.directions[0].implicit === true, ct2.directions);
check('владелица: при этом пометки нет', (await tree(P.id)).directions.every((d) => !d.implicit));

await s.api(`/nodes/${d2.id}/archive`, { method: 'POST' });
t = await tree(P.id);
check('второе в архиве: «Общее» снова неявное', t.directions.length === 1 && t.directions[0].implicit === true, t.directions);

console.log('\nПереименование');
await patch(gen.id, { title: `Сайт ${uw}` });
t = await tree(P.id);
check('«Общее» переименовано: направление обычное', t.directions.length === 1 && !t.directions[0].implicit, t.directions);
await patch(gen.id, { title: 'Общее' });
check('название вернули: снова неявное', (await tree(P.id)).directions[0].implicit === true);

console.log('\nПроект с одним обычным направлением');
const Q = await mkProject(`Обычный ${uw}`);
const qd = (await tree(Q.id)).directions[0];
await s.api(`/nodes/${qd.id}/archive`, { method: 'POST' });
await mk(Q.id, `Разработка ${uw}`);
const qt = await tree(Q.id);
check('единственное направление не «Общее» — пометки нет', qt.directions.length === 1 && !qt.directions[0].implicit, qt.directions);

console.log('\nПеренос задачи в плоский проект');
const qtask = await mk(qt.directions[0].id, `Переезжает ${uw}`);
const mv = await s.api(`/nodes/${qtask.id}/move`, { method: 'POST', body: { parent_id: gen.id } });
check('перенос в «Общее» плоского проекта', mv.status === 200, mv);
res = await found(`Переезжает ${uw}`);
hit = res.nodes.items.find((n) => n.id === qtask.id);
check('после переноса путь — только проект', hit && hit.path.length === 1 && hit.path[0].title === `Плоский ${uw}`, hit?.path);

summary();
