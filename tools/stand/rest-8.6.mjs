// Сценарий живых запросов шага 8.6: один чек-лист проекта при гонке. POST /checklist-items с node_id проекта кладёт пункт
// в первый чек-лист проекта или создаёт «Чек-лист проекта»; одновременные запросы из разных вкладок не создают второй чек-лист.
// Уже существующие чек-листы (несколько у проекта после импорта или меню «Добавить чек-лист») не трогаются.
// Нужен клиент mariadb на порту 3307.
// Запуск: node tools/stand/rest-8.6.mjs (стенд поднят через tools/stand/up.sh)
import { execFileSync } from 'node:child_process';
import { Session, check, summary } from './client.mjs';

const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q], { encoding: 'utf8' }).trim();
const code = (r) => r.data?.code;

const s = await new Session().login();
const s2 = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const groups = (await s.api('/groups')).data;
const mkProject = async (title) => (await s.api('/projects', { method: 'POST', body: { title, group_id: groups[0].id } })).data;
const mkNode = async (parent_id, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
const toProject = (node_id, body, who = s) => who.api('/checklist-items', { method: 'POST', body: { node_id, ...body } });
const toList = (checklist_id, body, who = s) => who.api('/checklist-items', { method: 'POST', body: { checklist_id, ...body } });
const listsOf = async (node_id) => (await s.api(`/nodes/${node_id}/checklists`)).data;
const dbLists = (node_id) => Number(sql(`select count(*) from wp_office_checklists where node_id = ${node_id}`));
const positions = (list_id) => sql(`select group_concat(position order by position) from wp_office_checklist_items where checklist_id = ${list_id}`);
const seq = (n) => Array.from({ length: n }, (_, i) => i + 1).join(',');

console.log('Схема не меняется');
check('версия схемы не ниже 14', Number(sql("select option_value from wp_options where option_name = 'office_db_version'")) >= 14);

console.log('\nПервый пункт создаёт чек-лист проекта');
const P = await mkProject(`Гонка ${uw}`);
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const t1 = await mkNode(dir.id, `Задача один ${uw}`);
const t2 = await mkNode(dir.id, `Задача два ${uw}`);
let r = await toProject(P.id, { text: 'Первый' });
let lists = await listsOf(P.id);
check('201, пункт в новом чек-листе', r.status === 201 && r.data.text === 'Первый' && r.data.checklist > 0, r);
check('чек-лист один, название «Чек-лист проекта», пункт в нём', lists.length === 1 && lists[0].title === 'Чек-лист проекта' && lists[0].id === r.data.checklist && lists[0].items.length === 1, lists);
r = await toProject(P.id, { text: 'Второй' });
lists = await listsOf(P.id);
check('второй пункт идёт в тот же чек-лист, в конец', r.status === 201 && lists.length === 1 && lists[0].items.map((i) => i.text).join('|') === 'Первый|Второй', lists);
r = await toProject(P.id, { task_id: t1.id });
check('пункт-ссылка без текста: текст — название задачи', r.status === 201 && r.data.task_id === t1.id && r.data.text === t1.title, r);

console.log('\nОдновременные запросы из двух вкладок');
let single = 0;
let total = 0;
let allOk = true;
let samePlace = true;
let ordered = true;
const ROUNDS = 5;
const N = 6;
for (let round = 0; round < ROUNDS; round += 1) {
  const R = await mkProject(`Гонка ${round} ${uw}`);
  const rdir = (await s.api(`/projects/${R.id}/tree`)).data.directions[0];
  const task = await mkNode(rdir.id, `Задача гонки ${round} ${uw}`);
  // Половина запросов из одной сессии, половина из другой; среди них пункт-ссылка на задачу.
  const res = await Promise.all(Array.from({ length: N }, (_, i) => (i === N - 1
    ? toProject(R.id, { task_id: task.id }, s2)
    : toProject(R.id, { text: `Пункт ${i}` }, i % 2 ? s2 : s))));
  allOk &&= res.every((x) => x.status === 201);
  samePlace &&= new Set(res.map((x) => x.data.checklist)).size === 1;
  const count = dbLists(R.id);
  if (count === 1) single += 1;
  total += count;
  ordered &&= positions(res[0].data.checklist) === seq(N);
}
check(`${ROUNDS} раундов по ${N} одновременных запросов: все 201`, allOk);
check('в каждом раунде все пункты в одном чек-листе', samePlace);
check('в базе у каждого проекта ровно один чек-лист', single === ROUNDS, { single, total });
check('позиции пунктов без повторов: 1…N', ordered);

console.log('\nЯвное создание чек-листа не изменилось');
const Q = await mkProject(`Несколько ${uw}`);
const qdir = (await s.api(`/projects/${Q.id}/tree`)).data.directions[0];
const qt = await mkNode(qdir.id, `Задача ${uw}`);
const A = (await s.api('/checklists', { method: 'POST', body: { node_id: Q.id, title: 'Запуск' } })).data;
const B = (await s.api('/checklists', { method: 'POST', body: { node_id: Q.id, title: 'После запуска' } })).data;
check('POST /checklists по-прежнему создаёт второй чек-лист проекта (меню «Добавить чек-лист»)', A.id && B.id && A.id !== B.id && dbLists(Q.id) === 2);
await toList(A.id, { text: 'Старый' });
r = await toProject(Q.id, { text: 'Через проект' });
lists = await listsOf(Q.id);
check('у проекта с двумя чек-листами пункт идёт в первый, нового чек-листа нет', r.status === 201 && r.data.checklist === A.id && dbLists(Q.id) === 2 && lists[0].items.map((i) => i.text).join('|') === 'Старый|Через проект' && lists[1].items.length === 0, lists);
await s.api('/checklist-items/reorder', { method: 'POST', body: { checklist_id: A.id, ids: lists[0].items.map((i) => i.id).reverse() } });
check('порядок пунктов первого чек-листа меняется как раньше', (await listsOf(Q.id))[0].items.map((i) => i.text).join('|') === 'Через проект|Старый');
await s.api(`/checklists/${A.id}`, { method: 'DELETE' });
r = await toProject(Q.id, { text: 'После удаления первого' });
check('первый удалён: пункт идёт в оставшийся, нового чек-листа нет', r.status === 201 && r.data.checklist === B.id && dbLists(Q.id) === 1, r);
const res = await Promise.all([toList(B.id, { text: 'x1' }), toList(B.id, { text: 'x2' }, s2), toList(B.id, { text: 'x3' }), toProject(Q.id, { text: 'x4' }, s2)]);
check('одновременные пункты по checklist_id и по проекту: все 201, позиции без повторов', res.every((x) => x.status === 201) && positions(B.id) === seq(5), positions(B.id));
r = await toList(B.id, { text: 'По номеру', task_id: qt.id });
check('старый вызов с checklist_id работает: 201', r.status === 201 && r.data.checklist === B.id && r.data.task_id === qt.id, r);

console.log('\nОтказы');
r = await s.api('/checklist-items', { method: 'POST', body: { text: 'Никуда' } });
check('без checklist_id и node_id: 400 office_bad_target', r.status === 400 && code(r) === 'office_bad_target', r);
r = await s.api('/checklist-items', { method: 'POST', body: { checklist_id: B.id, node_id: Q.id, text: 'Оба' } });
check('checklist_id и node_id вместе: 400 office_bad_target', r.status === 400 && code(r) === 'office_bad_target', r);
r = await toProject(t1.id, { text: 'В задачу' });
check('node_id задачи: 400 office_bad_target, чек-лист задачи не создан', r.status === 400 && code(r) === 'office_bad_target' && dbLists(t1.id) === 0, r);
r = await toProject(dir.id, { text: 'В направление' });
check('node_id направления: 400 office_bad_target', r.status === 400 && code(r) === 'office_bad_target' && dbLists(dir.id) === 0, r);
r = await toProject(987654321, { text: 'Нет такого' });
check('несуществующий узел: 404', r.status === 404, r);
const R2 = await mkProject(`Пустой ${uw}`);
r = await toProject(R2.id, {});
check('без текста и задачи: 400, чек-лист не создан', r.status === 400 && dbLists(R2.id) === 0, r);
r = await toProject(R2.id, { task_id: t2.id });
check('задача чужого проекта: 400 office_bad_task, чек-лист не создан', r.status === 400 && code(r) === 'office_bad_task' && dbLists(R2.id) === 0, r);
r = await toProject(R2.id, { text: 'x'.repeat(1001) });
check('текст длиннее 1000: 400, чек-лист не создан', r.status === 400 && dbLists(R2.id) === 0, r);
r = await toProject(P.id, { text: 'a', node_id: 'x' });
check('node_id не число: 400', r.status === 400, r);
await s.api(`/nodes/${R2.id}/archive`, { method: 'POST' });
r = await toProject(R2.id, { text: 'В архив' });
check('проект в архиве: 409 office_archived, чек-лист не создан', r.status === 409 && code(r) === 'office_archived' && dbLists(R2.id) === 0, r);

console.log('\nКлиент');
const clogin = `cr${stamp.slice(-7)}`;
const cpass = `Pw-${stamp}-ok`;
await s.api('/clients', { method: 'POST', body: { login: clogin, email: `${clogin}@example.com`, name: 'Клиент гонки', password: cpass, projects: [P.id] } });
const c = await new Session().login(clogin, cpass);
const before = (await listsOf(P.id))[0].items.length;
r = await toProject(P.id, { text: 'От клиента' }, c);
check('клиент своего проекта: 403', r.status === 403, r);
r = await toProject(R2.id, { text: 'От клиента' }, c);
check('клиент чужого проекта: 403', r.status === 403, r);
check('у проекта по-прежнему один чек-лист, пункт клиента не добавлен', dbLists(P.id) === 1 && (await listsOf(P.id))[0].items.length === before);

summary();
