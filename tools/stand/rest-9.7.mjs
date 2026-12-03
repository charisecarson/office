// Сценарий живых запросов шага 9.7: единый чек-лист проекта (ТЗ, 11.6). Схема 19 и переход со схемы 18 (чек-лист задачи становится
// разделом, привязанным к задаче; пункты, отметки, порядок сохраняются, ссылки на посты обнуляются; повтор ничего не меняет), разделы
// (свободный и привязанный, один раздел на задачу, привязка и отвязка, название привязанного — название задачи), порядок разделов у
// задачи, архив (раздел скрыт и возвращается), счётчики, удаление, перенос в другой проект, «В работе» на главной, экспорт, клиент.
// Нужен клиент mariadb на порту 3307.
// Запуск: node tools/stand/rest-9.7.mjs (стенд поднят через tools/stand/up.sh)
import { execFileSync } from 'node:child_process';
import { Session, check, summary } from './client.mjs';

const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', '--default-character-set=utf8mb4', 'office', '-N', '-e', q], { encoding: 'utf8' }).trim();
const code = (r) => r.data?.code;

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const groups = (await s.api('/groups')).data;
const mkProject = async (title) => (await s.api('/projects', { method: 'POST', body: { title, group_id: groups[0].id } })).data;
const mkNode = async (parent_id, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
const section = (node_id, body = {}) => s.api('/checklists', { method: 'POST', body: { node_id, ...body } });
const addItem = (checklist_id, body) => s.api('/checklist-items', { method: 'POST', body: { checklist_id, ...body } });
const sections = async (id) => (await s.api(`/nodes/${id}/checklists`)).data;
const row = (id) => sql(`select concat_ws('|', node_id, ifnull(task_id, 'NULL'), position) from wp_office_checklists where id = ${id}`);

const P = await mkProject(`Единый ${uw}`);
const Q = await mkProject(`Другой ${uw}`);
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const t1 = await mkNode(dir.id, `Первая ${uw}`);
const t2 = await mkNode(dir.id, `Вторая ${uw}`);
const t3 = await mkNode(dir.id, `Третья ${uw}`);
const sub = await mkNode(t1.id, `Подзадача ${uw}`);
const qdir = (await s.api(`/projects/${Q.id}/tree`)).data.directions[0];
const qt = await mkNode(qdir.id, `Чужая ${uw}`);

console.log('Схема');
check('версия схемы не ниже 19', Number(sql("select option_value from wp_options where option_name = 'office_db_version'")) >= 19);
check('у checklists есть task_id', sql("show columns from wp_office_checklists like 'task_id'") !== '');

console.log('\nПереход со схемы 18');
const now = "'2026-11-10 10:00:00'";
const insList = (node, title, pos) => {
  sql(`insert into wp_office_checklists (node_id, title, position, created_at, updated_at) values (${node}, '${title}', ${pos}, ${now}, ${now})`);
  return Number(sql('select max(id) from wp_office_checklists'));
};
const insItem = (list, text, done, pos, note = 'NULL') => {
  sql(`insert into wp_office_checklist_items (checklist_id, text, is_done, done_at, note_id, position, created_at, updated_at) values (${list}, '${text}', ${done}, ${done ? now : 'NULL'}, ${note}, ${pos}, ${now}, ${now})`);
  return Number(sql('select max(id) from wp_office_checklist_items'));
};
const M = await mkProject(`Переход ${uw}`);
const mdir = (await s.api(`/projects/${M.id}/tree`)).data.directions[0];
const m1 = await mkNode(mdir.id, `Первая задача ${uw}`);
const m2 = await mkNode(mdir.id, `Вторая задача ${uw}`);
const msub = await mkNode(m1.id, `Подзадача ${uw}`);
const projList = insList(M.id, 'Запуск', 1);
const projItem = insItem(projList, 'Свой пункт', 0, 1);
const l2 = insList(m2.id, 'Список второй', 1);
const l2a = insItem(l2, 'Второй А', 1, 1);
const l2b = insItem(l2, 'Второй Б', 0, 2);
const l1 = insList(m1.id, 'Чек-лист', 3);
const l1a = insItem(l1, 'Первый А', 0, 2, '1');
const l1b = insItem(l1, 'Первый Б', 1, 1);
const ls = insList(msub.id, 'Чек-лист', 1);
const lsa = insItem(ls, 'Подзадачи А', 0, 1);
sql("update wp_options set option_value = '18' where option_name = 'office_db_version'");
await s.api('/groups');
check('версия схемы поднята до 22 (через 19)', Number(sql("select option_value from wp_options where option_name = 'office_db_version'")) >= 22);
check('чек-лист проекта остался свободным разделом', row(projList) === `${M.id}|NULL|1`, row(projList));
check('чек-лист задачи стал разделом проекта с task_id', row(l2).startsWith(`${M.id}|${m2.id}|`) && row(l1).startsWith(`${M.id}|${m1.id}|`) && row(ls).startsWith(`${M.id}|${msub.id}|`), [row(l2), row(l1), row(ls)]);
const poss = [l2, l1, ls].map((id) => Number(row(id).split('|')[2]));
check('новые разделы после прежнего, в порядке дерева (первая, подзадача, вторая) без повторов', poss.every((p) => p > 1) && new Set(poss).size === 3 && poss[1] < poss[2] && poss[2] < poss[0], poss);
let got = await sections(M.id);
check('GET: четыре раздела, свободный первым', got.length === 4 && got[0].id === projList && got[0].task_id === null, got.map((g) => g.title));
const g1 = got.find((g) => g.id === l1);
check('пункты сохранили порядок и отметки', JSON.stringify(g1.items.map((i) => [i.text, i.done])) === JSON.stringify([['Первый Б', true], ['Первый А', false]]), g1.items);
check('done_at сохранён', g1.items[0].done_at !== null);
check('ссылка на пост обнулена', sql(`select count(*) from wp_office_checklist_items where id = ${l1a} and note_id is not null`) === '0');
check('название привязанного раздела — название задачи', g1.title === m1.title && g1.task.id === m1.id && g1.task.url.endsWith(`/task/${m1.id}/`), g1);
const before = JSON.stringify(sql('select id, node_id, task_id, position from wp_office_checklists order by id'));
sql("update wp_options set option_value = '18' where option_name = 'office_db_version'");
await s.api('/groups');
check('повторный переход ничего не меняет', JSON.stringify(sql('select id, node_id, task_id, position from wp_office_checklists order by id')) === before);

console.log('\nРазделы: создание');
let r = await section(P.id, { title: 'Запуск' });
check('свободный раздел: 201, node_id — проект, без задачи', r.status === 201 && r.data.node_id === P.id && r.data.task_id === null && r.data.title === 'Запуск' && r.data.task === null, r);
const free = r.data;
r = await section(P.id);
check('без названия — «Чек-лист»', r.status === 201 && r.data.title === 'Чек-лист', r);
const free2 = r.data;
r = await section(dir.id, { title: 'Х' });
check('у направления: 400', r.status === 400 && code(r) === 'office_bad_target', r);
r = await section(t1.id, { title: 'Х' });
check('у задачи как узла: 400, раздел создаётся в проекте', r.status === 400 && code(r) === 'office_bad_target', r);
r = await section(P.id, { task_id: t1.id });
check('раздел задачи: 201, название — название задачи', r.status === 201 && r.data.task_id === t1.id && r.data.title === t1.title && r.data.task.status === 'none' && r.data.task.kind === 'task', r);
const S1 = r.data;
r = await section(P.id, { task_id: t1.id });
check('второй раздел той же задачи: 409 office_section_exists', r.status === 409 && code(r) === 'office_section_exists', r);
r = await section(P.id, { task_id: sub.id });
check('раздел подзадачи: 201, kind subtask', r.status === 201 && r.data.task.kind === 'subtask', r);
const SS = r.data;
r = await section(P.id, { task_id: qt.id });
check('задача другого проекта: 400 office_bad_task', r.status === 400 && code(r) === 'office_bad_task', r);
r = await section(P.id, { task_id: dir.id });
check('направление вместо задачи: 400', r.status === 400 && code(r) === 'office_bad_task', r);
r = await section(P.id, { task_id: P.id });
check('проект вместо задачи: 400', r.status === 400 && code(r) === 'office_bad_task', r);
r = await section(P.id, { task_id: 999999999 });
check('несуществующая задача: 400', r.status === 400 && code(r) === 'office_bad_task', r);

console.log('\nРазделы: правка');
r = await s.api(`/checklists/${free.id}`, { method: 'PATCH', body: { title: 'Запуск сайта' } });
check('переименование свободного: 200', r.status === 200 && r.data.title === 'Запуск сайта', r);
r = await s.api(`/checklists/${S1.id}`, { method: 'PATCH', body: { title: 'Моё' } });
check('переименование привязанного: 400 office_attached_title', r.status === 400 && code(r) === 'office_attached_title', r);
r = await s.api(`/checklists/${free.id}`, { method: 'PATCH', body: {} });
check('пустая правка: 400', r.status === 400, r);
r = await s.api(`/checklists/${free.id}`, { method: 'PATCH', body: { task_id: t2.id } });
check('привязка свободного к задаче: 200, название — название задачи', r.status === 200 && r.data.task_id === t2.id && r.data.title === t2.title, r);
r = await s.api(`/checklists/${free2.id}`, { method: 'PATCH', body: { task_id: t2.id } });
check('привязка второго раздела к той же задаче: 409', r.status === 409 && code(r) === 'office_section_exists', r);
r = await s.api(`/checklists/${free.id}`, { method: 'PATCH', body: { task_id: t2.id } });
check('повторная привязка к той же задаче того же раздела: 200', r.status === 200, r);
r = await s.api(`/checklists/${free.id}`, { method: 'PATCH', body: { task_id: null } });
check('отвязка: раздел свободен, название осталось названием задачи', r.status === 200 && r.data.task_id === null && r.data.title === t2.title && r.data.task === null, r);
r = await s.api(`/checklists/${free.id}`, { method: 'PATCH', body: { title: 'Запуск сайта', task_id: null } });
check('название и отвязка вместе: 200', r.status === 200 && r.data.title === 'Запуск сайта', r);
r = await s.api(`/checklists/${free.id}`, { method: 'PATCH', body: { task_id: qt.id } });
check('привязка к чужой задаче: 400', r.status === 400 && code(r) === 'office_bad_task', r);
const renamed = (await s.api(`/nodes/${t1.id}`, { method: 'PATCH', body: { title: `Первая новая ${uw}` } })).data;
check('переименование задачи меняет название раздела', (await sections(P.id)).find((g) => g.id === S1.id)?.title === renamed.title);

console.log('\nПункты');
r = await addItem(S1.id, { text: 'Пункт первой' });
check('пункт в раздел задачи: 201', r.status === 201 && r.data.checklist === S1.id && !('note_id' in r.data), r);
const i1 = r.data;
r = await addItem(S1.id, { text: 'Готовый пункт' });
const i2 = r.data;
await s.api(`/checklist-items/${i2.id}`, { method: 'PATCH', body: { done: true } });
r = await addItem(free.id, { task_id: t3.id });
check('пункт-ссылка на задачу в свободный раздел: 201, текст — название задачи', r.status === 201 && r.data.task_id === t3.id && r.data.text === t3.title, r);
const linked = r.data;
r = await addItem(S1.id, { task_id: t3.id, text: 'Со ссылкой' });
check('пункт-ссылка в разделе задачи: 201', r.status === 201 && r.data.task_id === t3.id, r);
r = await addItem(S1.id, { task_id: qt.id });
check('ссылка на чужую задачу: 400', r.status === 400 && code(r) === 'office_bad_task', r);
r = await s.api(`/checklist-items/${i1.id}`, { method: 'PATCH', body: { note_id: 1 } });
check('ссылок на посты больше нет: 400 office_nothing', r.status === 400 && code(r) === 'office_nothing', r);
r = await s.api('/checklist-items', { method: 'POST', body: { node_id: P.id, text: 'Без номера раздела' } });
check('пункт в проект без номера: идёт в первый свободный раздел', r.status === 201 && r.data.checklist === free2.id || r.data.checklist === free.id, r);
const firstFree = (await sections(P.id)).filter((g) => g.task_id === null)[0];
check('первый свободный раздел — по порядку', r.data.checklist === firstFree.id, [r.data.checklist, firstFree.id]);
const onlyAttached = await mkProject(`Только задачи ${uw}`);
const odir = (await s.api(`/projects/${onlyAttached.id}/tree`)).data.directions[0];
const ot = await mkNode(odir.id, `Одна ${uw}`);
await section(onlyAttached.id, { task_id: ot.id });
r = await s.api('/checklist-items', { method: 'POST', body: { node_id: onlyAttached.id, text: 'Первый свободный' } });
const og = await sections(onlyAttached.id);
check('в проекте только с разделами задач пункт создаёт свободный «Чек-лист проекта»', r.status === 201 && og.length === 2 && og.some((g) => g.task_id === null && g.title === 'Чек-лист проекта' && g.items.length === 1), og);

const race = await mkProject(`Гонка ${uw}`);
const raced = await Promise.all([1, 2, 3].map((n) => s.api('/checklist-items', { method: 'POST', body: { node_id: race.id, text: `Одновременно ${n}` } })));
const rg = await sections(race.id);
check('три одновременных первых пункта: 201 у всех, один раздел «Чек-лист проекта» с тремя пунктами', raced.every((x) => x.status === 201) && rg.length === 1 && rg[0].title === 'Чек-лист проекта' && rg[0].items.length === 3, rg);

console.log('\nПорядок разделов на экране задачи');
const forTask = await sections(t1.id);
check('GET /nodes/{задача}/checklists: раздел задачи первым, остальные следом', forTask[0].id === S1.id && forTask.length === (await sections(P.id)).length, forTask.map((g) => g.title));
const forSub = await sections(sub.id);
check('у подзадачи первым её раздел', forSub[0].id === SS.id, forSub.map((g) => g.title));
const forDir = await s.api(`/nodes/${dir.id}/checklists`);
check('у направления пусто', forDir.status === 200 && forDir.data.length === 0, forDir);
const viaProject = (await s.api(`/projects/${P.id}/checklists`)).data;
check('GET /projects/{id}/checklists: все разделы проекта', viaProject.length === (await sections(P.id)).length);

console.log('\nСчётчики');
let tree = (await s.api(`/projects/${P.id}/tree`)).data;
const find = (id) => tree.directions.flatMap((d) => d.children.flatMap((n) => [n, ...n.children])).find((n) => n.id === id);
check('счётчик задачи — её раздел: 1 из 3', find(t1.id).checklist.done === 1 && find(t1.id).checklist.total === 3, find(t1.id).checklist);
check('у задачи без раздела счётчик пуст', find(t3.id).checklist.total === 0);
check('пункты свободных разделов в счётчики задач не входят', find(t3.id).checklist.total === 0 && find(t2.id).checklist.total === 0);

console.log('\nГлавная: разделы задач «В работе»');
let active = (await s.api('/checklists/active')).data;
check('задача без статуса «В работе» не показана', !JSON.stringify(active).includes(renamed.title));
await s.api(`/nodes/${t1.id}`, { method: 'PATCH', body: { status: 'in_progress' } });
active = (await s.api('/checklists/active')).data;
const ap = active.find((a) => a.project.id === P.id);
check('в работе: проект, задача и её раздел с пунктами', ap && ap.tasks.length === 1 && ap.tasks[0].id === t1.id && ap.tasks[0].total === 3 && ap.tasks[0].done === 1 && ap.tasks[0].lists[0].id === S1.id, ap);
check('свободные разделы на главную не попадают', !JSON.stringify(active).includes('Первый свободный'));

console.log('\nАрхив');
r = await s.api(`/nodes/${t1.id}/archive`, { method: 'POST' });
check('задача в архиве: 200', r.status === 200, r);
check('раздел задачи и раздел подзадачи скрыты', !(await sections(P.id)).some((g) => g.id === S1.id || g.id === SS.id));
r = await addItem(S1.id, { text: 'В архивный' });
check('пункт в раздел архивной задачи: 409', r.status === 409 && code(r) === 'office_archived', r);
r = await s.api(`/checklists/${S1.id}`, { method: 'DELETE' });
check('удаление раздела архивной задачи: 409', r.status === 409, r);
check('на главной раздела архивной задачи нет', !JSON.stringify((await s.api('/checklists/active')).data).includes('Пункт первой'));
r = await s.api(`/nodes/${t1.id}/restore`, { method: 'POST' });
check('возврат: 200', r.status === 200, r);
const back = (await sections(P.id)).find((g) => g.id === S1.id);
check('раздел вернулся со всеми пунктами', back && back.items.length === 3, back);
r = await s.api(`/nodes/${dir.id}/archive`, { method: 'POST' });
check('направление в архиве: разделы его задач скрыты', r.status === 200 && !(await sections(P.id)).some((g) => g.id === S1.id));
await s.api(`/nodes/${dir.id}/restore`, { method: 'POST' });
check('после возврата направления разделы на месте', (await sections(P.id)).some((g) => g.id === S1.id));

console.log('\nПеренос задачи в другой проект');
const T = await mkNode(dir.id, `Переезжающая ${uw}`);
const TSub = await mkNode(T.id, `Её подзадача ${uw}`);
const stay = await mkNode(dir.id, `Остаётся ${uw}`);
const ST = (await section(P.id, { task_id: T.id })).data;
const STS = (await section(P.id, { task_id: TSub.id })).data;
const ta = (await addItem(ST.id, { text: 'А' })).data;
const tb = (await addItem(ST.id, { text: 'Б', task_id: TSub.id })).data;
const tc = (await addItem(ST.id, { text: 'В', task_id: stay.id })).data;
await s.api(`/checklist-items/${ta.id}`, { method: 'PATCH', body: { done: true } });
const outside = (await addItem(free.id, { task_id: T.id })).data;
const qBefore = (await sections(Q.id)).length;
r = await s.api(`/nodes/${T.id}/move`, { method: 'POST', body: { parent_id: qdir.id } });
check('перенос: 200', r.status === 200, r);
const qs = await sections(Q.id);
const mt = qs.find((g) => g.id === ST.id);
const mts = qs.find((g) => g.id === STS.id);
check('разделы задачи и подзадачи переехали в чек-лист нового проекта', mt && mts && qs.length === qBefore + 2 && mt.node_id === Q.id && mt.task_id === T.id, qs.map((g) => g.title));
check('в старом проекте разделов нет', !(await sections(P.id)).some((g) => g.id === ST.id || g.id === STS.id));
check('пункты, отметки и порядок сохранились', JSON.stringify(mt.items.map((i) => [i.text, i.done])) === JSON.stringify([['А', true], ['Б', false], ['В', false]]), mt.items);
check('ссылка на переехавшую подзадачу осталась', mt.items[1].task_id === TSub.id);
check('ссылка на задачу, оставшуюся в старом проекте, обнулена', mt.items[2].task_id === null && mt.items[2].text === 'В');
check('ссылка из старого проекта на переехавшую задачу обнулена', (await sections(P.id)).flatMap((g) => g.items).find((i) => i.id === outside.id)?.task_id === null);
const posQ = qs.map((g) => g.position);
check('позиции в новом проекте не повторяются', new Set(posQ).size === posQ.length, posQ);
tree = (await s.api(`/projects/${Q.id}/tree`)).data;
const moved = tree.directions.flatMap((d) => d.children).find((n) => n.id === T.id);
check('счётчик «сделано / всего» переехал вместе с задачей: 1 из 3', moved.checklist.done === 1 && moved.checklist.total === 3, moved.checklist);

console.log('\nУдаление задачи');
const D = await mkNode(dir.id, `Удаляемая ${uw}`);
const SD = (await section(P.id, { task_id: D.id })).data;
await addItem(SD.id, { text: 'Уйдёт' });
await s.api(`/nodes/${D.id}/archive`, { method: 'POST' });
r = await s.api(`/nodes/${D.id}`, { method: 'DELETE' });
check('удаление задачи из архива: 200', r.status === 200, r);
check('раздел и его пункты удалены', sql(`select count(*) from wp_office_checklists where id = ${SD.id}`) === '0' && sql(`select count(*) from wp_office_checklist_items where checklist_id = ${SD.id}`) === '0');
check('нет разделов с задачей, которой не существует', sql('select count(*) from wp_office_checklists c left join wp_office_nodes n on n.id = c.task_id where c.task_id is not null and n.id is null') === '0');
r = await s.api(`/checklists/${free2.id}`, { method: 'DELETE' });
check('удаление свободного раздела: 200', r.status === 200 && r.data.deleted === true, r);
r = await s.api(`/checklists/${S1.id}`, { method: 'DELETE' });
check('удаление раздела задачи: 200, задача на месте', r.status === 200 && (await (await s.raw(`/task/${t1.id}/`)).text()).includes('data-edit-title'), r);
r = await section(P.id, { task_id: t1.id });
check('после удаления раздел задачи создаётся снова', r.status === 201, r);

console.log('\nМаркдаун-обмен');
const e = (await s.api(`/export/${P.id}?mode=full`)).data;
check('свободный раздел — под проектом', /## Чек-лист: Запуск сайта\n/.test(e.markdown), e.markdown);
const mexp = (await s.api(`/export/${M.id}?mode=full`)).data;
check('раздел задачи — под задачей, без названия', new RegExp(`### Задача: ${m2.title}[^\\n]*\\n\\n#### Чек-лист:\\n- \\[x\\] Второй А\\n- \\[ \\] Второй Б`).test(mexp.markdown), mexp.markdown);
check('в выгрузке нет служебных task_id', !/task_id|task_url/.test(mexp.markdown));
const imp = await s.api('/import', { method: 'POST', body: { destination_id: P.id, content: { checklists: [{ title: 'Лишний', items: [{ text: 'х', done: false }] }] } } });
check('импорт чек-листов пропускает их', imp.status === 201 && imp.data.created.checklists === 0 && !(await sections(P.id)).some((g) => g.title === 'Лишний'), imp);

console.log('\nКлиент: чек-листов нет');
const clogin = `cu${stamp.slice(-7)}`;
const cpass = `Pw-${stamp}-ok`;
await s.api('/clients', { method: 'POST', body: { login: clogin, email: `${clogin}@example.com`, name: 'Клиент разделов', password: cpass, projects: [P.id] } });
const c = await new Session().login(clogin, cpass);
for (const [name, res] of [
  ['GET /nodes/{проект}/checklists', await c.api(`/nodes/${P.id}/checklists`)],
  ['GET /nodes/{задача}/checklists', await c.api(`/nodes/${t2.id}/checklists`)],
  ['GET /projects/{id}/checklists', await c.api(`/projects/${P.id}/checklists`)],
  ['GET /checklists/active', await c.api('/checklists/active')],
  ['POST /checklists', await c.api('/checklists', { method: 'POST', body: { node_id: P.id, task_id: t2.id } })],
  ['PATCH /checklists/{id}', await c.api(`/checklists/${free.id}`, { method: 'PATCH', body: { title: 'Хак' } })],
  ['DELETE /checklists/{id}', await c.api(`/checklists/${free.id}`, { method: 'DELETE' })],
  ['POST /checklist-items', await c.api('/checklist-items', { method: 'POST', body: { checklist_id: free.id, text: 'Хак' } })],
]) check(`${name} у клиента: 403`, res.status === 403, res.status);
const ctree = JSON.stringify((await c.api(`/projects/${P.id}/tree`)).data);
check('в дереве клиента счётчики чек-листов нулевые', !/"checklist":\{"done":[1-9]/.test(ctree) && !/"checklist":\{"done":0,"total":[1-9]/.test(ctree), ctree.slice(0, 400));
const page = await (await c.raw(`/task/${t2.id}/`)).text();
check('в HTML задачи у клиента нет чек-листа', !/data-checklist|Чек-лист проекта|Пункт первой/.test(page));
const projPage = await (await c.raw(`/project/${P.id}/`)).text();
check('в HTML проекта у клиента нет чек-листа', !/data-checklist|Чек-лист проекта|Запуск сайта/.test(projPage));

console.log('\nСтраницы владелицы');
const ptask = await (await s.raw(`/task/${t1.id}/`)).text();
check('экран задачи: блок «Чек-лист проекта» и раздел задачи раскрыт первым', /data-focus-task="\d+"/.test(ptask) && /<details class="tnode sect" data-checklist="\d+" data-task="\d+" open>/.test(ptask));
check('файлов задачи на экране задачи нет: ни вкладки, ни блока (шаг К2, № 887)', !/id="files"/.test(ptask) && !/data-tab-count="files"/.test(ptask) && !/data-files-list/.test(ptask));
const pproj = await (await s.raw(`/project/${P.id}/`)).text();
check('экран проекта: единый блок, отдельного блока чек-листов задач нет', pproj.includes('data-project-checklist') && !pproj.includes('data-column-checklists'));

summary();
