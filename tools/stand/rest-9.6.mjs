// Сценарий REST: шаг 9.6. Зависимости задач: GET/POST /nodes/{id}/links, DELETE /nodes/{id}/links/{other_id}.
// Циклы, разные проекты, архив, перенос, лимит, каскад при удалении, клиент.
// Нужен клиент mariadb на порту 3307. Запуск: node tools/stand/rest-9.6.mjs
import { execFileSync } from 'node:child_process';
import { Session, check, summary } from './client.mjs';

const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q], { encoding: 'utf8' }).trim();
const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const G = (await s.api('/groups')).data[0].id;
const proj = async (title) => (await s.api('/projects', { method: 'POST', body: { title: `${title} ${uw}`, group_id: G } })).data;
const P = await proj('Связи');
const Q = await proj('Другой');
const dirOf = async (p) => (await s.api(`/projects/${p.id}/tree`)).data.directions[0];
const dir = await dirOf(P);
const dirQ = await dirOf(Q);
const mk = async (parent_id, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id, title: `${title} ${uw}` } })).data;
const A = await mk(dir.id, 'Альфа');
const B = await mk(dir.id, 'Бета');
const C = await mk(dir.id, 'Гамма');
const D = await mk(dirQ.id, 'Дельта');
const SubA = await mk(A.id, 'Подзадача');
const links = async (id) => (await s.api(`/nodes/${id}/links`)).data;
const add = (id, other_id, direction, session = s) => session.api(`/nodes/${id}/links`, { method: 'POST', body: { other_id, direction } });
const own = () => sql(`select count(*) from wp_office_links where before_id in (${A.id}, ${B.id}, ${C.id}) or after_id in (${A.id}, ${B.id}, ${C.id})`);
const ids = (list) => list.map((x) => x.id);

console.log('Схема');
check('таблица links есть, схема 22', sql("select count(*) from information_schema.tables where table_schema = 'office' and table_name = 'wp_office_links'") === '1' && Number(sql("select option_value from wp_options where option_name = 'office_db_version'")) >= 22);
check('пара (до, после) уникальна', sql("select count(*) from information_schema.statistics where table_schema = 'office' and table_name = 'wp_office_links' and index_name = 'pair' and non_unique = 0") === '2');

console.log('Пустая задача');
let r = await s.api(`/nodes/${A.id}/links`);
check('связей нет, ждать нечего', r.status === 200 && r.data.node_id === A.id && r.data.before.length === 0 && r.data.after.length === 0 && r.data.waiting === 0, r.data);

console.log('Добавление');
const before = sql(`select updated_at, ifnull(activity_at, '') from wp_office_nodes where id = ${A.id}`);
r = await add(B.id, A.id, 'before');
check('«A до B»: 201, у B слева A', r.status === 201 && r.data.created === true && ids(r.data.before).join() === String(A.id) && r.data.after.length === 0, r.data);
const it = r.data.before[0];
check('в карточке: название, статус, вид, адрес, проект', it.title === `Альфа ${uw}` && it.status === 'none' && it.kind === 'task' && it.url.endsWith(`/task/${A.id}/`) && it.project_id === P.id && it.project_title === `Связи ${uw}`, it);
check('до задачи A не выполнено: B ждёт одну', r.data.waiting === 1);
r = await links(A.id);
check('у A справа B, ждать A нечего', ids(r.after).join() === String(B.id) && r.before.length === 0 && r.waiting === 0, r);
r = await add(B.id, A.id, 'before');
check('повтор той же связи: 200, дубля нет', r.status === 200 && r.data.created === false && r.data.before.length === 1 && sql(`select count(*) from wp_office_links where before_id = ${A.id} and after_id = ${B.id}`) === '1', r.data);
r = await add(A.id, B.id, 'after');
check('та же связь с другой стороны: 200, дубля нет', r.status === 200 && r.data.created === false && own() === '1', r.data);
r = await add(B.id, C.id, 'after');
check('«B до C»: 201', r.status === 201 && ids(r.data.after).join() === String(C.id) && ids(r.data.before).join() === String(A.id), r.data);
check('связи правкой задачи не считаются: время изменения и активность прежние', sql(`select updated_at, ifnull(activity_at, '') from wp_office_nodes where id = ${A.id}`) === before);

console.log('Статусы и ожидание');
await s.api(`/nodes/${A.id}`, { method: 'PATCH', body: { status: 'done' } });
r = await links(B.id);
check('A готова: B больше не ждёт, статус A виден', r.waiting === 0 && r.before[0].status === 'done', r);
await s.api(`/nodes/${A.id}`, { method: 'PATCH', body: { status: 'in_progress' } });
check('A снова в работе: B ждёт', (await links(B.id)).waiting === 1);

console.log('Циклы');
for (const [name, id, other, dirn] of [
  ['B до A (обратная связь)', B.id, A.id, 'after'],
  ['A после B, поставленная с другой стороны', A.id, B.id, 'before'],
  ['C до A через B (A→B→C, C→A)', C.id, A.id, 'after'],
  ['A после C', A.id, C.id, 'before'],
]) {
  r = await add(id, other, dirn);
  check(`круг запрещён: ${name}`, r.status === 409 && r.data.code === 'office_link_cycle' && /круг/.test(r.data.message), r);
}
check('отказы ничего не записали', own() === '2');
r = await add(A.id, A.id, 'after');
check('задачу с самой собой связать нельзя: 400', r.status === 400 && r.data.code === 'office_bad_link', r);

console.log('Другой проект и подзадача');
r = await add(B.id, D.id, 'after');
check('связь с задачей другого проекта: в карточке проект Дельты', r.status === 201 && r.data.after.some((x) => x.id === D.id && x.project_id === Q.id && x.project_title === `Другой ${uw}`), r.data);
r = await links(D.id);
check('у Дельты слева Бета из первого проекта', r.before.length === 1 && r.before[0].id === B.id && r.before[0].project_id === P.id, r);
r = await add(D.id, SubA.id, 'after');
check('подзадача: вид «subtask», связь ставится', r.status === 201 && r.data.after[0].kind === 'subtask', r.data);
r = await add(SubA.id, A.id, 'after');
check('круг через цепочку A→B→D→SubA: A после SubA запрещён', r.status === 409 && r.data.code === 'office_link_cycle', r);
const H = await mk(dir.id, 'Предок');
const SubH = await mk(H.id, 'Потомок');
r = await add(H.id, SubH.id, 'after');
check('задача и её подзадача связываются, если круга нет', r.status === 201, r);
check('круг через цепочку из разных проектов: A→B→D→SubA, SubA→B запрещён', (await add(SubA.id, B.id, 'after')).status === 409);
await s.api(`/nodes/${D.id}/move`, { method: 'POST', body: { parent_id: dir.id } });
r = await links(D.id);
check('перенос Дельты в другой проект связей не трогает', r.before.length === 1 && r.after.length >= 1 && r.before[0].project_id === P.id, r);

console.log('Отказы');
for (const [name, id, body, status] of [
  ['проект', P.id, { other_id: A.id, direction: 'after' }, 400],
  ['направление', dir.id, { other_id: A.id, direction: 'after' }, 400],
  ['несуществующая задача', 99999999, { other_id: A.id, direction: 'after' }, 404],
  ['другая — несуществующая', B.id, { other_id: 99999999, direction: 'after' }, 404],
  ['другая — проект', B.id, { other_id: Q.id, direction: 'after' }, 400],
  ['другая — направление', B.id, { other_id: dirQ.id, direction: 'after' }, 400],
  ['нет направления', B.id, { other_id: C.id }, 400],
  ['направление не из списка', B.id, { other_id: C.id, direction: 'left' }, 400],
  ['нет другой задачи', B.id, { direction: 'after' }, 400],
]) {
  r = await s.api(`/nodes/${id}/links`, { method: 'POST', body });
  check(`отказ ${status}: ${name}`, r.status === status, r);
}
r = await s.api(`/nodes/${P.id}/links`);
check('GET у проекта — 400', r.status === 400 && r.data.code === 'office_bad_link', r);
check('GET у несуществующей задачи — 404', (await s.api('/nodes/99999999/links')).status === 404);

console.log('Архив');
const E = await mk(dir.id, 'Эпсилон');
await add(E.id, C.id, 'after');
check('Эпсилон слева у Гаммы', ids((await links(C.id)).before).includes(E.id));
await s.api(`/nodes/${E.id}/archive`, { method: 'POST' });
r = await links(C.id);
check('задача в архиве в блоке не показывается и ждать не заставляет', !ids(r.before).includes(E.id) && r.waiting === 1, r);
r = await add(C.id, E.id, 'before');
check('связь с архивной задачей — 409', r.status === 409 && r.data.code === 'office_archived', r);
r = await add(E.id, B.id, 'after');
check('связь у архивной задачи — 409', r.status === 409 && r.data.code === 'office_archived', r);
r = await s.api(`/nodes/${E.id}/links/${C.id}`, { method: 'DELETE' });
check('снять связь у архивной задачи — 409', r.status === 409, r);
check('связь в базе сохранилась', sql(`select count(*) from wp_office_links where before_id = ${E.id}`) === '1');
const M1 = await mk(dir.id, 'М1');
const M2 = await mk(dir.id, 'М2');
const M3 = await mk(dir.id, 'М3');
await add(M2.id, M1.id, 'before');
await add(M2.id, M3.id, 'after');
await s.api(`/nodes/${M2.id}/archive`, { method: 'POST' });
r = await add(M3.id, M1.id, 'after');
check('круг через архивную задачу считается: M1→M2→M3 при архивной M2, M3 до M1 — 409', r.status === 409 && r.data.code === 'office_link_cycle', r);
await s.api(`/nodes/${M2.id}/restore`, { method: 'POST' });
await s.api(`/nodes/${E.id}/restore`, { method: 'POST' });
check('после возврата связь снова видна', ids((await links(C.id)).before).includes(E.id));
const F = await mk(E.id, 'Подзадача Эпсилон');
await add(F.id, C.id, 'after');
await s.api(`/nodes/${E.id}/archive`, { method: 'POST' });
check('подзадача архивной задачи тоже скрыта', !ids((await links(C.id)).before).includes(F.id));
await s.api(`/nodes/${E.id}/restore`, { method: 'POST' });

console.log('Снятие');
r = await s.api(`/nodes/${C.id}/links/${B.id}`, { method: 'DELETE' });
check('снять связь со стороны «после»: B→C ушла', r.status === 200 && !ids(r.data.before).includes(B.id), r);
r = await s.api(`/nodes/${B.id}/links/${A.id}`, { method: 'DELETE' });
check('снять связь со стороны «до»: A→B ушла', r.status === 200 && !ids(r.data.before).includes(A.id), r);
r = await s.api(`/nodes/${B.id}/links/${A.id}`, { method: 'DELETE' });
check('повторное снятие — 404', r.status === 404, r);
r = await add(A.id, C.id, 'before');
check('после снятия круг исчез: C→A ставится', r.status === 201, r);

console.log('Лимит');
const L = await mk(dir.id, 'Лимит');
const many = [];
for (let i = 0; i < 50; i++) many.push(await mk(dir.id, `Л${i}`));
const values = many.map((m) => `(${m.id}, ${L.id}, utc_timestamp())`).join(',');
sql(`insert into wp_office_links (before_id, after_id, created_at) values ${values}`);
r = await add(L.id, A.id, 'before');
check('51-я связь в одну сторону — 409', r.status === 409 && r.data.code === 'office_too_many', r);
r = await add(L.id, A.id, 'after');
check('в другую сторону у той же задачи — можно', r.status === 201, r);

console.log('Каскад');
const X = await mk(dir.id, 'Икс');
const Y = await mk(dirQ.id, 'Игрек');
await add(X.id, Y.id, 'after');
await add(X.id, B.id, 'before');
await s.api(`/nodes/${X.id}/archive`, { method: 'POST' });
r = await s.api(`/nodes/${X.id}`, { method: 'DELETE' });
check('задача удалена из архива', r.status === 200 && r.data.deleted === true, r);
check('её связи удалены с обеих сторон', sql(`select count(*) from wp_office_links where before_id = ${X.id} or after_id = ${X.id}`) === '0');
check('у соседей блок без неё', !ids((await links(Y.id)).before).includes(X.id) && !ids((await links(B.id)).after).includes(X.id));
const Z = await mk(dirQ.id, 'Зет');
await add(Z.id, A.id, 'after');
await s.api(`/nodes/${Q.id}/archive`, { method: 'POST' });
r = await s.api(`/nodes/${Q.id}`, { method: 'DELETE', body: { confirm: Q.title } });
check('проект удалён из архива', r.status === 200 && r.data.deleted === true, r);
check('связи его задач удалены, связи чужих проектов целы', sql(`select count(*) from wp_office_links where before_id = ${Z.id} or after_id = ${Z.id}`) === '0' && sql(`select count(*) from wp_office_links where before_id = ${A.id} or after_id = ${A.id}`) !== '0');

console.log('Обмен и другие ответы');
r = await s.api(`/projects/${P.id}/tree`);
// Признаки показа блоков проекта (`blocks`, № 579) — не данные связей, в проверке не учитываются.
check('в дереве проекта связей нет', !/before_id|after_id|"links"/.test(JSON.stringify(r.data, (k, v) => (k === 'blocks' ? undefined : v))));
r = await s.api(`/export/${A.id}`);
check('в данных экспорта связей нет', r.status === 200 && !/before_id|after_id|"links"/.test(JSON.stringify(r.data)), r.status);

console.log('Клиент');
const login = `links${stamp}`;
const pass = `Pass-${stamp}-x`;
await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент связей', password: pass, projects: [P.id] } });
const cl = await new Session().login(login, pass);
r = await add(B.id, C.id, 'after', cl);
check('клиенту POST — 403', r.status === 403, r);
check('клиенту GET — 403', (await cl.api(`/nodes/${B.id}/links`)).status === 403);
r = await cl.api(`/nodes/${C.id}/links/${A.id}`, { method: 'DELETE' });
check('клиенту DELETE — 403, связь на месте', r.status === 403 && sql(`select count(*) from wp_office_links where before_id = ${C.id} and after_id = ${A.id}`) === '1');
const html = await (await cl.raw(`/task/${B.id}/`)).text();
check('в странице задачи у клиента нет ни блока, ни меню, ни данных', html.includes(`Бета ${uw}`) && !/data-links|Карта зависимостей|Зависимости/.test(html));
summary();
