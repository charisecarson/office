// Сценарий живых запросов шага 8.2: ручной порядок проектов на главной и дерево проекта для раскрытия.
// Схема 13 и начальные позиции по активности, POST /projects/reorder (порядок, ошибки, не-правка), новый проект, перенос в другую
// группу и возврат из архива — первыми в группе, клиент (403 на порядок, тот же порядок у себя, дерево без скрытого и архивного),
// порядок в разметке главной и панели «Проекты». Нужен клиент mariadb на порту 3307.
// Запуск: node tools/stand/rest-8.2.mjs (стенд поднят через tools/stand/up.sh)
import { execFileSync } from 'node:child_process';
import { Session, check, summary } from './client.mjs';

const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q], { encoding: 'utf8' }).trim();
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const code = (r) => r.data?.code;

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const groups = (await s.api('/groups')).data;
const [GA, GB] = groups;
const groupIds = async (gid, who = s) => (await who.api(`/projects?group=${gid}`)).data.map((p) => p.id);
const reorder = (group_id, ids, who = s) => who.api('/projects/reorder', { method: 'POST', body: { group_id, ids } });
const create = async (title, gid = GA.id) => (await s.api('/projects', { method: 'POST', body: { title, group_id: gid } })).data;

console.log('Схема 13 и начальные позиции');
check('версия схемы не ниже 13', Number(sql("select option_value from wp_options where option_name = 'office_db_version'")) >= 13);
// Откат версии и позиций, как было до шага: следующий запрос догоняет схему и раскладывает проекты по активности.
sql("update wp_office_nodes set position = 1 where depth = 0; update wp_options set option_value = '12' where option_name = 'office_db_version'");
await s.raw('/');
check('схема догнана сама (не ниже 13)', Number(sql("select option_value from wp_options where option_name = 'office_db_version'")) >= 13);
const expected = sql('select group_concat(id order by activity_at desc, id desc) from wp_office_nodes where depth = 0 group by group_id order by group_id').split('\n');
const actual = sql('select group_concat(id order by position, id desc) from wp_office_nodes where depth = 0 group by group_id order by group_id').split('\n');
check('внутри группы позиции идут по прежней активности', JSON.stringify(expected) === JSON.stringify(actual), { expected, actual });
check('позиции в группе 1..N без повторов', sql('select count(*) from (select group_id, count(*) n, count(distinct position) d, min(position) lo, max(position) hi from wp_office_nodes where depth = 0 group by group_id having n <> d or lo <> 1 or hi <> n) x') === '0');
const listA = (await s.api('/projects')).data.filter((p) => p.group_id === GA.id).map((p) => p.id);
const activeA = sql(`select group_concat(id order by position, id desc) from wp_office_nodes where depth = 0 and is_archived = 0 and group_id = ${GA.id}`).split(',').map(Number);
check('GET /projects отдаёт этот порядок', JSON.stringify(listA) === JSON.stringify(activeA), { listA, activeA });

console.log('\nНовый проект первым в группе');
const P1 = await create(`Порядок ${uw} 1`);
const P2 = await create(`Порядок ${uw} 2`);
const P3 = await create(`Порядок ${uw} 3`);
let ids = await groupIds(GA.id);
check('последний созданный первым, перед ним никого', ids[0] === P3.id && ids[1] === P2.id && ids[2] === P1.id, ids.slice(0, 4));

console.log('\nРучной порядок');
await pause(1100);
const stampBefore = sql(`select group_concat(concat(updated_at, '/', activity_at) order by id) from wp_office_nodes where id in (${P1.id}, ${P2.id}, ${P3.id})`);
const wanted = [P1.id, ...ids.filter((id) => id !== P1.id && id !== P3.id), P3.id];
let r = await reorder(GA.id, wanted);
check('POST /projects/reorder: 200, ответ в новом порядке', r.status === 200 && JSON.stringify(r.data.map((p) => p.id)) === JSON.stringify(wanted), r.status);
check('GET /projects?group: тот же порядок', JSON.stringify(await groupIds(GA.id)) === JSON.stringify(wanted));
check('в базе позиции 1..N по списку', sql(`select group_concat(id order by position) from wp_office_nodes where depth = 0 and is_archived = 0 and group_id = ${GA.id}`) === wanted.join(','));
check('порядок не считается правкой: updated_at и activity_at прежние', sql(`select group_concat(concat(updated_at, '/', activity_at) order by id) from wp_office_nodes where id in (${P1.id}, ${P2.id}, ${P3.id})`) === stampBefore);
const dir3 = (await s.api(`/projects/${P3.id}/tree`)).data.directions[0];
const t3 = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir3.id, title: `Задача ${uw}` } })).data;
await s.api(`/nodes/${t3.id}`, { method: 'PATCH', body: { status: 'in_progress' } });
ids = await groupIds(GA.id);
check('правка внутри проекта его не поднимает: порядок только ручной', ids.at(-1) === P3.id && ids[0] === P1.id, ids);
check('порядок групп не изменился', JSON.stringify((await s.api('/groups')).data.map((g) => g.id)) === JSON.stringify(groups.map((g) => g.id)));

console.log('\nОшибки');
r = await reorder(GA.id, wanted.slice(1));
check('не хватает проекта: 409 office_reorder_mismatch', r.status === 409 && code(r) === 'office_reorder_mismatch', r);
r = await reorder(GA.id, [...wanted, wanted[0]]);
check('повтор: 409', r.status === 409 && code(r) === 'office_reorder_mismatch', r);
const PB = await create(`Порядок ${uw} Б`, GB.id);
r = await reorder(GA.id, [...wanted, PB.id]);
check('проект из другой группы: 409', r.status === 409 && code(r) === 'office_reorder_mismatch', r);
r = await reorder(GA.id, [...wanted.slice(1), PB.id]);
check('подмена проекта проектом другой группы: 409', r.status === 409, r);
r = await reorder(999999, [P1.id]);
check('нет такой группы: 400 office_bad_group', r.status === 400 && code(r) === 'office_bad_group', r);
r = await reorder(GA.id, []);
check('пустой список: 400', r.status === 400, r);
r = await reorder(GA.id, ['x']);
check('не число: 400', r.status === 400, r);
r = await s.api('/projects/reorder', { method: 'POST', body: { ids: wanted } });
check('без группы: 400', r.status === 400, r);
check('отказы порядок не тронули', JSON.stringify(await groupIds(GA.id)) === JSON.stringify(wanted));

console.log('\nДругая группа и архив');
r = await s.api(`/nodes/${P2.id}`, { method: 'PATCH', body: { group_id: GB.id } });
let idsB = await groupIds(GB.id);
check('перенос в другую группу: проект первым в ней', r.status === 200 && idsB[0] === P2.id, idsB.slice(0, 3));
check('в прежней группе его нет, остальные на местах', JSON.stringify(await groupIds(GA.id)) === JSON.stringify(wanted.filter((id) => id !== P2.id)));
r = await s.api(`/nodes/${P2.id}`, { method: 'PATCH', body: { group_id: GB.id } });
check('та же группа повторно: место не меняется', r.status === 200 && (await groupIds(GB.id))[0] === P2.id);
await s.api(`/nodes/${P1.id}/archive`, { method: 'POST' });
const afterArchive = await groupIds(GA.id);
check('архивный проект пропал из списка', !afterArchive.includes(P1.id));
r = await reorder(GA.id, [...afterArchive, P1.id]);
check('архивный в списке порядка: 409', r.status === 409, r);
r = await reorder(GA.id, [...afterArchive].reverse());
check('порядок без архивного: 200', r.status === 200, r);
await s.api(`/nodes/${P1.id}/restore`, { method: 'POST' });
ids = await groupIds(GA.id);
check('возврат из архива: проект первым в группе', ids[0] === P1.id && JSON.stringify(ids.slice(1)) === JSON.stringify([...afterArchive].reverse()), ids.slice(0, 4));

console.log('\nКлиент');
const clogin = `kp${stamp.slice(-7)}`;
const cpass = `Pw-${stamp}-ok`;
await s.api('/clients', { method: 'POST', body: { login: clogin, email: `${clogin}@example.com`, name: 'Клиент Порядка', password: cpass, projects: [P1.id, P3.id, PB.id] } });
const c = await new Session().login(clogin, cpass);
r = await reorder(GA.id, ids, c);
check('POST /projects/reorder у клиента: 403', r.status === 403, r);
check('клиент порядок не изменил', JSON.stringify(await groupIds(GA.id)) === JSON.stringify(ids));
const cseen = (await c.api('/projects')).data.map((p) => p.id);
const ownerOrder = (await s.api('/projects')).data.map((p) => p.id).filter((id) => cseen.includes(id));
check('у клиента порядок тот же, что у владелицы', cseen.length === 3 && JSON.stringify(cseen) === JSON.stringify(ownerOrder), { cseen, ownerOrder });
const chome = await (await c.raw('/')).text();
const chomeIds = [...chome.matchAll(/<li data-id="(\d+)"><div class="row row--lg row--project">/g)].map((m) => Number(m[1]));
check('главная клиента: строки в том же порядке', JSON.stringify(chomeIds) === JSON.stringify(cseen), chomeIds);
check('у клиента у строки стрелка дерева и место под дерево, ручки нет', chome.includes(`aria-controls="ptree-${P1.id}"`) && chome.includes(`id="ptree-${P1.id}"`) && !chome.includes('data-project-grip'));

console.log('\nДерево для раскрытия');
const dir1 = (await s.api(`/projects/${P1.id}/tree`)).data.directions[0];
const open = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir1.id, title: `Видна ${uw}` } })).data;
const sub = (await s.api('/nodes', { method: 'POST', body: { parent_id: open.id, title: `Подзадача ${uw}` } })).data;
const hidden = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir1.id, title: `Скрыта ${uw}` } })).data;
const gone = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir1.id, title: `В архиве ${uw}` } })).data;
await s.api(`/nodes/${hidden.id}`, { method: 'PATCH', body: { client_hidden: true } });
await s.api(`/nodes/${gone.id}/archive`, { method: 'POST' });
const otree = (await s.api(`/projects/${P1.id}/tree`)).data.directions[0].children;
check('владелица: видна задача, подзадача внутри, скрытая с client_hidden, архивной нет', otree.some((t) => t.id === open.id && t.children[0]?.id === sub.id) && otree.some((t) => t.id === hidden.id && t.client_hidden === true) && !otree.some((t) => t.id === gone.id));
check('у задачи в дереве адрес экрана задачи', otree.find((t) => t.id === open.id).url.endsWith(`/task/${open.id}/`));
const ctree = (await c.api(`/projects/${P1.id}/tree`)).data.directions[0].children;
check('клиент: видна задача и подзадача, скрытой и архивной нет', ctree.some((t) => t.id === open.id && t.children[0]?.id === sub.id) && !ctree.some((t) => t.id === hidden.id || t.id === gone.id), ctree.map((t) => t.title));
check('клиент: в дереве нет client_hidden и preview', ctree.every((t) => !('client_hidden' in t) && !('preview' in t)));
r = await c.api(`/projects/${P2.id}/tree`);
check('клиент: дерево чужого проекта — 404', r.status === 404, r.status);

console.log('\nРазметка «Всех проектов» (/projects/) и панели владелицы');
const html = await (await s.raw('/projects/')).text();
const sectionA = html.match(new RegExp(`<section class="pjg" data-group="${GA.id}".*?</section>`, 's'))?.[0] ?? '';
const homeA = [...sectionA.matchAll(/<li class="pj" data-id="(\d+)" data-color/g)].map((m) => Number(m[1]));
check('главная: строки группы в ручном порядке', JSON.stringify(homeA) === JSON.stringify(ids), homeA.slice(0, 5));
const panelA = html.match(new RegExp(`data-nav-group="${GA.id}".*?</div>`, 's'))?.[0] ?? '';
const navA = [...panelA.matchAll(/data-nav-project="(\d+)"/g)].map((m) => Number(m[1]));
check('панель «Проекты»: тот же порядок', JSON.stringify(navA) === JSON.stringify(ids), navA.slice(0, 5));
const row = html.match(new RegExp(`<li class="pj" data-id="${P1.id}".*?</li>`, 's'))?.[0] ?? '';
check('в строке стрелка дерева (свёрнута), ручка порядка с подписью и пустое дерево', /data-tree-toggle aria-expanded="false" aria-controls="ptree-\d+"/.test(row) && row.includes(`Порядок проекта «Порядок ${uw} 1»: Alt + ↑ / ↓`) && /<div class="ptree" id="ptree-\d+" data-ptree hidden><\/div>/.test(row), row.slice(0, 300));

summary();
