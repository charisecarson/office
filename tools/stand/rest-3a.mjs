// Сценарий живых запросов шага 3а плана правок: порядок заметок проекта (POST /projects/{id}/notes/reorder, поле position),
// старые заметки без порядка идут по дате создания, новая встаёт в конец, экспорт Markdown не меняется, права клиента.
// Нужен клиент mariadb на порту 3307. Запуск: node tools/stand/rest-3a.mjs (стенд поднят через tools/stand/up.sh)
import { execFileSync } from 'node:child_process';
import { Session, BASE, check, summary } from './client.mjs';

const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q], { encoding: 'utf8' }).trim();
const s = await new Session().login();
const stamp = String(Date.now());
const groups = (await s.api('/groups')).data;
const project = (await s.api('/projects', { method: 'POST', body: { title: `Заметки ${stamp}`, group_id: groups[0].id } })).data;
const dir = project.directions[0].id;
const task = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir, title: 'Задача' } })).data;
const note = async (node_id, t, extra = {}) => (await s.api('/notes', { method: 'POST', body: { node_id, title: t, content_html: `<p>${t}</p>`, content_md: t, ...extra } })).data;
const order = async (id = project.id) => (await s.api(`/nodes/${id}/notes`)).data.map((n) => n.title);
const reorder = (ids, who = s, id = project.id) => who.api(`/projects/${id}/notes/reorder`, { method: 'POST', body: { ids } });
const pos = () => sql(`select group_concat(position order by id) from wp_office_notes where node_id = ${project.id}`);

console.log('Порядок по умолчанию');
const a = await note(project.id, 'А');
const b = await note(project.id, 'Б');
const c = await note(project.id, 'В');
check('три заметки идут в порядке создания, у них position 1, 2, 3', (await order()).join() === 'А,Б,В' && pos() === '1,2,3', [await order(), pos()]);
check('position есть в ответе', (await s.api(`/notes/${a.id}`)).data.position === 1);

console.log('\nПеретаскивание и стрелки (маршрут порядка)');
let r = await reorder([c.id, a.id, b.id]);
check('новый порядок: 200 и список id', r.status === 200 && r.data.ids.join() === [c.id, a.id, b.id].join(), r);
check('чтение отдаёт новый порядок, position 1..3', (await order()).join() === 'В,А,Б' && sql(`select group_concat(position order by position) from wp_office_notes where node_id = ${project.id}`) === '1,2,3');
const d = await note(project.id, 'Г');
check('новая заметка встаёт в конец', (await order()).join() === 'В,А,Б,Г' && d.position === 4, [await order(), d.position]);
const [x, y, z, w] = [c.id, a.id, b.id, d.id];
r = await reorder([w, z, y, x]);
check('полный разворот', r.status === 200 && (await order()).join() === 'Г,Б,А,В');
r = await reorder([w, z, y, x]);
check('тот же порядок ещё раз безвреден', r.status === 200 && (await order()).join() === 'Г,Б,А,В');

console.log('\nОшибки списка');
r = await reorder([w, z, y]);
check('не все заметки: 409', r.status === 409 && r.data.code === 'office_stale', r);
r = await reorder([w, z, y, x, 99999999]);
check('лишний номер: 409', r.status === 409, r.status);
r = await reorder([w, w, z, y]);
check('повтор номера: 409', r.status === 409, r.status);
const other = (await s.api('/projects', { method: 'POST', body: { title: `Чужой ${stamp}`, group_id: groups[0].id } })).data;
const foreign = await note(other.id, 'Чужая');
r = await reorder([w, z, y, foreign.id]);
check('заметка чужого проекта вместо своей: 409', r.status === 409, r.status);
check('после ошибок порядок прежний', (await order()).join() === 'Г,Б,А,В' && (await order(other.id)).join() === 'Чужая');
r = await reorder([]);
check('пустой список у проекта с заметками: 409', r.status === 409, r.status);
r = await s.api(`/projects/${project.id}/notes/reorder`, { method: 'POST', body: {} });
check('без ids: 400', r.status === 400, r.status);
r = await s.api(`/projects/${project.id}/notes/reorder`, { method: 'POST', body: { ids: ['a'] } });
check('не числа: 400', r.status === 400, r.status);
r = await s.api(`/projects/${project.id}/notes/reorder`, { method: 'POST', body: { ids: [0] } });
check('нулевой номер: 400', r.status === 400, r.status);
check('несуществующий проект: 404', (await reorder([1], s, 99999999)).status === 404);
const tn = await note(task.id, 'Заметка задачи');
check('у задачи порядка нет: 400', (await reorder([tn.id], s, task.id)).status === 400);
check('у направления порядка нет: 400', (await reorder([], s, dir)).status === 400);
const empty = (await s.api('/projects', { method: 'POST', body: { title: `Пустой ${stamp}`, group_id: groups[0].id } })).data;
check('у проекта без заметок пустой список принимается', (await reorder([], s, empty.id)).status === 200);

console.log('\nСтарые заметки без порядка (миграция)');
const old = (await s.api('/projects', { method: 'POST', body: { title: `Старый ${stamp}`, group_id: groups[0].id } })).data;
const o1 = await note(old.id, 'Первая');
const o2 = await note(old.id, 'Вторая');
const o3 = await note(old.id, 'Третья');
sql(`update wp_office_notes set position = 0, created_at = '2026-01-01 10:00:00' where id = ${o1.id}`);
sql(`update wp_office_notes set position = 0, created_at = '2026-01-02 10:00:00' where id = ${o2.id}`);
sql(`update wp_office_notes set position = 0, created_at = '2026-01-03 10:00:00' where id = ${o3.id}`);
check('position 0 у всех: порядок по дате создания', (await order(old.id)).join() === 'Первая,Вторая,Третья');
const o4 = await note(old.id, 'Четвёртая');
check('новая заметка после старых без порядка — в конец', (await order(old.id)).join() === 'Первая,Вторая,Третья,Четвёртая' && o4.position === 1, [await order(old.id), o4.position]);
r = await reorder([o4.id, o3.id, o2.id, o1.id], s, old.id);
check('порядок старого проекта меняется', r.status === 200 && (await order(old.id)).join() === 'Четвёртая,Третья,Вторая,Первая');

const imp = await s.api('/import', { method: 'POST', body: { destination_id: old.id, content: { notes: [{ title: 'Из Markdown', html: '<p>импорт</p>', md: 'импорт', pinned: false }], checklists: [], cards: [], children: [] } } });
check('импорт заметки в проект: 201 и заметка в конце списка', imp.status === 201 && (await order(old.id)).at(-1) === 'Из Markdown', [imp.status, await order(old.id)]);

console.log('\nЗаметки задач, экспорт, импорт');
const t2 = await note(task.id, 'Вторая в задаче');
check('у заметок задачи порядок по созданию, position 1, 2 (шаг 3в)', (await order(task.id)).join() === 'Заметка задачи,Вторая в задаче' && tn.position === 1 && t2.position === 2);
const md = (await s.api(`/export/${project.id}?mode=full`)).data;
const text = typeof md === 'string' ? md : md.markdown ?? md.text ?? JSON.stringify(md);
const at = (t) => text.indexOf(`: ${t}`);
check('Markdown выгружает заметки проекта в порядке position, как на экране (шаг 3в)', at('Г') > 0 && at('Г') < at('Б') && at('Б') < at('А') && at('А') < at('В'), text.slice(0, 400));
console.log('\nРоль клиента');
const login = `n${stamp.slice(-8)}`;
await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент', password: `Pw-${stamp}-ok`, projects: [project.id] } });
const cl = await new Session().login(login, `Pw-${stamp}-ok`);
await s.api(`/notes/${y}`, { method: 'PATCH', body: { client_visible: true } });
await s.api(`/notes/${x}`, { method: 'PATCH', body: { client_visible: true } });
check('клиент видит только видимые заметки в порядке владелицы', (await cl.api(`/nodes/${project.id}/notes`)).data.map((n) => n.title).join() === 'А,В', (await cl.api(`/nodes/${project.id}/notes`)).data.map((n) => n.title));
const before = await order();
r = await reorder([x, y, z, w], cl);
check('порядок клиентом: 403', r.status === 403, r.status);
check('порядок не изменился', (await order()).join() === before.join());
check('гость: 401', (await fetch(`${BASE}/wp-json/office/v1/projects/${project.id}/notes/reorder`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [x] }) })).status === 401);
check('метка «виден клиенту» после перестановки на месте', (await s.api(`/notes/${y}`)).data.client_visible === true && (await s.api(`/notes/${z}`)).data.client_visible === false);

console.log('\nАрхив и удаление');
await s.api(`/notes/${w}`, { method: 'DELETE' });
check('после удаления заметки старый список — 409, новый — 200', (await reorder([w, z, y, x])).status === 409 && (await reorder([z, y, x])).status === 200);
check('порядок после удаления', (await order()).join() === 'Б,А,В');
await s.api(`/nodes/${project.id}/archive`, { method: 'POST' });
check('архивный проект: 409', (await reorder([z, y, x])).status === 409);

summary();
