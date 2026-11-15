// Сценарий живых запросов шага 8.3: чек-лист проекта (бэкенд). Схема 14 и колонка task_id, чек-лист у проекта (у направления нельзя),
// пункт свободным текстом и пункт-ссылка на задачу или подзадачу того же проекта, порядок, обнуление ссылки при архивации задачи и
// направления, удалении и переносе в другой проект, скрытость от клиента (404, пусто, счётчики), экспорт и импорт Markdown.
// Нужен клиент mariadb на порту 3307.
// Запуск: node tools/stand/rest-8.3.mjs (стенд поднят через tools/stand/up.sh)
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
const list = (node_id, title) => s.api('/checklists', { method: 'POST', body: title === undefined ? { node_id } : { node_id, title } });
const addItem = (checklist_id, body, who = s) => who.api('/checklist-items', { method: 'POST', body: { checklist_id, ...body } });
const patchItem = (id, body) => s.api(`/checklist-items/${id}`, { method: 'PATCH', body });
const itemsOf = async (node_id) => (await s.api(`/nodes/${node_id}/checklists`)).data.flatMap((l) => l.items);
const taskOf = (id) => sql(`select ifnull(task_id, 'NULL') from wp_office_checklist_items where id = ${id}`);

const P = await mkProject(`Чек-лист ${uw}`);
const Q = await mkProject(`Чек-лист другой ${uw}`);
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const dir2 = await mkNode(P.id, `Второе ${uw}`);
const t1 = await mkNode(dir.id, `Задача один ${uw}`);
const t2 = await mkNode(dir.id, `Задача два ${uw}`);
const t3 = await mkNode(dir2.id, `Задача три ${uw}`);
const sub = await mkNode(t1.id, `Подзадача ${uw}`);
const qdir = (await s.api(`/projects/${Q.id}/tree`)).data.directions[0];
const qt = await mkNode(qdir.id, `Чужая задача ${uw}`);

console.log('Схема');
check('версия схемы не ниже 14', Number(sql("select option_value from wp_options where option_name = 'office_db_version'")) >= 14);
check('у checklist_items есть task_id', sql("show columns from wp_office_checklist_items like 'task_id'") !== '');

console.log('\nЦель чек-листа');
let r = await list(P.id);
check('чек-лист проекта: 201, название по умолчанию', r.status === 201 && r.data.title === 'Чек-лист' && r.data.node_id === P.id, r);
const L = r.data;
r = await list(dir.id);
check('у направления: 400 office_bad_target', r.status === 400 && code(r) === 'office_bad_target', r);
r = await list(t1.id);
check('у задачи по-прежнему можно', r.status === 201, r);
const TL = r.data;
r = await s.api(`/checklists/${L.id}`, { method: 'PATCH', body: { title: 'Запуск' } });
check('переименование чек-листа проекта', r.status === 200 && r.data.title === 'Запуск', r);

console.log('\nПункты проекта: текст и задача');
r = await addItem(L.id, { text: 'Купить домен' });
check('пункт свободным текстом: 201, без задачи', r.status === 201 && r.data.task_id === null && r.data.task_url === null && r.data.text === 'Купить домен', r);
const free = r.data;
r = await addItem(L.id, { task_id: t1.id });
check('пункт по задаче без текста: 201, текст — название задачи', r.status === 201 && r.data.text === t1.title && r.data.task_id === t1.id, r);
check('в ответе task_title и task_url', r.data.task_title === t1.title && /\/task\/\d+\/$/.test(r.data.task_url) && r.data.task_url.endsWith(`/task/${t1.id}/`), r.data);
const linked = r.data;
r = await addItem(L.id, { text: 'Свой текст', task_id: t2.id });
check('пункт с текстом и задачей: текст остаётся своим', r.status === 201 && r.data.text === 'Свой текст' && r.data.task_id === t2.id, r);
const own = r.data;
r = await addItem(L.id, { task_id: sub.id });
check('подзадача допустима', r.status === 201 && r.data.task_id === sub.id, r);
const subItem = r.data;
r = await addItem(L.id, { task_id: t3.id });
check('задача другого направления того же проекта допустима', r.status === 201, r);
const third = r.data;
r = await addItem(L.id, {});
check('ни текста, ни задачи: 400', r.status === 400, r);
r = await addItem(L.id, { text: '   ' });
check('пустой текст: 400', r.status === 400, r);
r = await addItem(L.id, { task_id: qt.id });
check('задача другого проекта: 400 office_bad_task', r.status === 400 && code(r) === 'office_bad_task', r);
r = await addItem(L.id, { task_id: dir.id });
check('направление вместо задачи: 400 office_bad_task', r.status === 400 && code(r) === 'office_bad_task', r);
r = await addItem(L.id, { task_id: P.id });
check('проект вместо задачи: 400 office_bad_task', r.status === 400 && code(r) === 'office_bad_task', r);
r = await addItem(L.id, { task_id: 999999999 });
check('несуществующая задача: 400 office_bad_task', r.status === 400 && code(r) === 'office_bad_task', r);
r = await addItem(L.id, { task_id: 0 });
check('task_id 0: 400', r.status === 400, r);
r = await addItem(TL.id, { text: 'В задаче', task_id: t2.id });
check('привязка у чек-листа задачи: 400 office_bad_task', r.status === 400 && code(r) === 'office_bad_task', r);
r = await addItem(TL.id, { text: 'Обычный пункт задачи' });
check('обычный пункт чек-листа задачи по-прежнему 201 и без task_id', r.status === 201 && r.data.task_id === null, r);
const tItem = r.data;
check('в базе ссылка записана', taskOf(linked.id) === String(t1.id) && taskOf(free.id) === 'NULL');

console.log('\nПравка пункта проекта');
r = await patchItem(free.id, { task_id: t3.id });
check('PATCH: привязать свободный пункт к задаче', r.status === 200 && r.data.task_id === t3.id && r.data.text === 'Купить домен', r);
r = await patchItem(free.id, { task_id: null });
check('PATCH: task_id null снимает ссылку', r.status === 200 && r.data.task_id === null && r.data.task_url === null, r);
r = await patchItem(free.id, { task_id: qt.id });
check('PATCH: чужая задача 400', r.status === 400 && code(r) === 'office_bad_task', r);
r = await patchItem(tItem.id, { task_id: t1.id });
check('PATCH: ссылка у пункта чек-листа задачи 400', r.status === 400 && code(r) === 'office_bad_task', r);
r = await patchItem(free.id, { done: true, text: 'Купить домен и почту' });
check('PATCH: отметка и текст', r.status === 200 && r.data.done === true && r.data.text === 'Купить домен и почту', r);
const note = (await s.api('/notes', { method: 'POST', body: { node_id: P.id, title: `Пост проекта ${uw}`, content: '<p>т</p>' } }));
r = await patchItem(free.id, { note_id: note.data?.id ?? 1 });
check('PATCH: ссылка на пост у чек-листа проекта 400 office_bad_note', r.status === 400 && code(r) === 'office_bad_note', r);
r = await patchItem(free.id, { note_id: null });
check('PATCH: снятие ссылки на пост не мешает', r.status === 200, r);

console.log('\nПорядок пунктов');
const ids = (await itemsOf(P.id)).map((i) => i.id);
const reversed = [...ids].reverse();
r = await s.api('/checklist-items/reorder', { method: 'POST', body: { checklist_id: L.id, ids: reversed } });
check('reorder чек-листа проекта: 200 и новый порядок', r.status === 200 && JSON.stringify(r.data.items.map((i) => i.id)) === JSON.stringify(reversed), r);
check('GET /nodes/{проект}/checklists: тот же порядок', JSON.stringify((await itemsOf(P.id)).map((i) => i.id)) === JSON.stringify(reversed));
r = await s.api('/checklist-items/reorder', { method: 'POST', body: { checklist_id: L.id, ids: reversed.slice(1) } });
check('неполный список: 409', r.status === 409, r);

console.log('\nСчётчики и выборки владелицы');
const tree = (await s.api(`/projects/${P.id}/tree`)).data;
check('в дереве проекта чек-лист проекта не попал в счётчики узлов', JSON.stringify(tree).includes('"total":0') || !JSON.stringify(tree.directions).includes('Купить домен'));
const tnode = tree.directions.flatMap((d) => d.children).find((n) => n.id === t1.id);
check('счётчик чек-листа задачи — только её пункт', tnode.checklist.total === 1 && tnode.checklist.done === 0, tnode.checklist);
const open = (await s.api(`/projects/${P.id}/checklists`)).data;
check('GET /projects/{id}/checklists (задачи) не содержит пунктов проекта', Array.isArray(open) && !JSON.stringify(open).includes('Купить домен'), open);
const active = (await s.api('/checklists/active')).data;
check('GET /checklists/active не содержит чек-лист проекта', !JSON.stringify(active).includes('Купить домен'));

console.log('\nКлиент: чек-лист проекта не существует');
const clogin = `cl${stamp.slice(-7)}`;
const cpass = `Pw-${stamp}-ok`;
await s.api('/clients', { method: 'POST', body: { login: clogin, email: `${clogin}@example.com`, name: 'Клиент чек-листа', password: cpass, projects: [P.id] } });
const c = await new Session().login(clogin, cpass);
r = await c.api(`/nodes/${P.id}/checklists`);
check('GET /nodes/{проект}/checklists у клиента: 404', r.status === 404, r);
r = await c.api(`/nodes/${t1.id}/checklists`);
check('чек-лист задачи у клиента по-прежнему виден', r.status === 200 && r.data.length === 1, r);
check('в нём нет ссылок и пунктов проекта', !JSON.stringify(r.data).includes('Купить домен'));
const ctree = (await c.api(`/projects/${P.id}/tree`)).data;
check('дерево клиента без пунктов проекта', !JSON.stringify(ctree).includes('Купить домен'));
for (const [name, res] of [
  ['POST /checklists проекта', await c.api('/checklists', { method: 'POST', body: { node_id: P.id } })],
  ['POST /checklist-items', await addItem(L.id, { text: 'Хак' }, c)],
  ['PATCH пункта', await c.api(`/checklist-items/${free.id}`, { method: 'PATCH', body: { done: false } })],
  ['DELETE пункта', await c.api(`/checklist-items/${free.id}`, { method: 'DELETE' })],
  ['reorder', await c.api('/checklist-items/reorder', { method: 'POST', body: { checklist_id: L.id, ids: reversed } })],
  ['GET /projects/{id}/checklists', await c.api(`/projects/${P.id}/checklists`)],
]) check(`${name} у клиента: 403`, res.status === 403, res.status);
check('клиент ничего не изменил', (await itemsOf(P.id)).length === ids.length);
const rawClientProject = await (await c.raw(new URL(P.url ?? `/project/${P.id}/`, "http://127.0.0.1:8080").pathname)).text();
check('в HTML проекта у клиента нет пунктов чек-листа проекта', !rawClientProject.includes('Купить домен'));

console.log('\nОбнуление ссылки');
r = await s.api(`/nodes/${t2.id}/archive`, { method: 'POST' });
check('архивация задачи: 200', r.status === 200, r);
check('ссылка на архивную задачу обнулена, пункт и текст на месте', taskOf(own.id) === 'NULL' && (await itemsOf(P.id)).some((i) => i.id === own.id && i.text === 'Свой текст'));
check('остальные ссылки не тронуты', taskOf(linked.id) === String(t1.id) && taskOf(third.id) === String(t3.id));
r = await s.api(`/nodes/${t2.id}/restore`, { method: 'POST' });
check('возврат из архива: 200, ссылка не восстанавливается', r.status === 200 && taskOf(own.id) === 'NULL', r);
r = await addItem(L.id, { task_id: t2.id });
check('вернувшуюся задачу снова можно привязать', r.status === 201, r);
r = await s.api(`/nodes/${dir2.id}/archive`, { method: 'POST' });
check('архивация направления: 200', r.status === 200, r);
check('ссылка на задачу из архивного направления обнулена', taskOf(third.id) === 'NULL');
r = await addItem(L.id, { task_id: t3.id });
check('задача под архивным направлением не привязывается: 400', r.status === 400 && code(r) === 'office_bad_task', r);
await s.api(`/nodes/${dir2.id}/restore`, { method: 'POST' });
r = await s.api(`/nodes/${t1.id}/archive`, { method: 'POST' });
check('архивация задачи с подзадачей: 200', r.status === 200, r);
check('ссылки на задачу и на её подзадачу обнулены', taskOf(linked.id) === 'NULL' && taskOf(subItem.id) === 'NULL');
await s.api(`/nodes/${t1.id}/restore`, { method: 'POST' });

console.log('\nПеренос в другой проект');
r = await addItem(L.id, { task_id: t1.id });
const moved = r.data;
r = await s.api(`/nodes/${t1.id}/move`, { method: 'POST', body: { parent_id: qdir.id } });
check('перенос задачи в другой проект: 200', r.status === 200, r);
check('ссылка на ушедшую задачу обнулена', taskOf(moved.id) === 'NULL');
r = await s.api(`/nodes/${t1.id}/move`, { method: 'POST', body: { parent_id: dir.id } });
r = await addItem(L.id, { task_id: t1.id });
const back = r.data;
r = await s.api(`/nodes/${t1.id}/move`, { method: 'POST', body: { parent_id: dir2.id } });
check('перенос внутри проекта: 200', r.status === 200, r);
check('перенос внутри проекта ссылку не трогает', taskOf(back.id) === String(t1.id));

console.log('\nУдаление');
await s.api(`/nodes/${t3.id}/archive`, { method: 'POST' });
r = await addItem(L.id, { task_id: t1.id });
const todel = r.data;
await s.api(`/nodes/${t1.id}/archive`, { method: 'POST' });
check('в архиве ссылка нулевая', taskOf(todel.id) === 'NULL');
r = await s.api(`/nodes/${t1.id}`, { method: 'DELETE' });
check('удаление задачи из архива: 200', r.status === 200, r);
check('пункт остался, task_id пуст', taskOf(todel.id) === 'NULL');
check('ни одна ссылка не указывает на отсутствующий узел', sql('select count(*) from wp_office_checklist_items i left join wp_office_nodes n on n.id = i.task_id where i.task_id is not null and n.id is null') === '0');

console.log('\nАрхив проекта сохраняет ссылки');
const R = await mkProject(`Архив ${uw}`);
const rdir = (await s.api(`/projects/${R.id}/tree`)).data.directions[0];
const rt = await mkNode(rdir.id, `Внутри ${uw}`);
const RL = (await list(R.id)).data;
const rItem = (await addItem(RL.id, { task_id: rt.id })).data;
r = await s.api(`/nodes/${R.id}/archive`, { method: 'POST' });
check('проект в архиве: 200', r.status === 200, r);
check('ссылка проекта не обнулена', taskOf(rItem.id) === String(rt.id));
r = await addItem(RL.id, { text: 'В архивный проект' });
check('в архивный проект пункт не добавить: 409', r.status === 409, r);
await s.api(`/nodes/${R.id}/restore`, { method: 'POST' });
check('после возврата ссылка на месте', (await itemsOf(R.id)).some((i) => i.id === rItem.id && i.task_id === rt.id));

console.log('\nЭкспорт Markdown');
const exp = async (id, mode) => (await s.api(`/export/${id}?mode=${mode}`)).data;
let e = await exp(P.id, 'structure');
check('структура проекта: чек-лист проекта выгружен', /## Чек-лист: Запуск\n(- \[.\] .*\n)*- \[x\] Купить домен и почту/.test(e.markdown), e.markdown);
check('привязанные пункты выгружены текстом, без ссылок', e.markdown.includes(`- [ ] ${t2.title}`) || e.markdown.includes('- [ ] Свой текст'), e.markdown);
check('в выгрузке нет служебных task_id', !/task_id|task_url/.test(e.markdown));
check('счётчики: чек-лист проекта и его пункты учтены', e.counts.checklists >= 1 && e.counts.items >= 3, e.counts);
e = await exp(P.id, 'full');
check('полная выгрузка: чек-лист проекта тоже', /## Чек-лист: Запуск/.test(e.markdown));
e = await exp(dir.id, 'structure');
check('выгрузка направления не содержит чек-лист проекта', !e.markdown.includes('Купить домен'));

console.log('\nИмпорт Markdown');
const target = await mkProject(`Импорт ${uw}`);
const content = {
  checklists: [
    { title: 'Запуск сайта', items: [{ text: 'Домен', done: true }, { text: 'Метрика', done: false }, { text: 'Форма → пост «Нет»', done: false, note_title: 'Нет' }] },
    { items: [{ text: 'Без названия', done: false }] },
  ],
};
r = await s.api('/import', { method: 'POST', body: { destination_id: target.id, content } });
check('импорт чек-листов в проект: 201 и счётчики', r.status === 201 && r.data.created.checklists === 2 && r.data.created.items === 4, r);
const got = (await s.api(`/nodes/${target.id}/checklists`)).data;
check('созданы два чек-листа проекта с пунктами и отметкой', got.length === 2 && got[0].title === 'Запуск сайта' && got[1].title === 'Чек-лист' && got[0].items[0].done === true, got);
check('ссылка на пост у проекта не создаётся, остаётся текстом', got[0].items[2].note_id === null && got[0].items[2].task_id === null && got[0].items[2].text.includes('→ пост'), got[0].items[2]);
r = await s.api('/import', { method: 'POST', body: { destination_id: (await s.api(`/projects/${target.id}/tree`)).data.directions[0].id, content } });
check('импорт чек-листа в направление: 400', r.status === 400, r);
const cimp = await c.api('/import', { method: 'POST', body: { destination_id: P.id, content } });
check('импорт у клиента: 403', cimp.status === 403, cimp.status);
const round = (await exp(target.id, 'structure')).markdown;
check('выгрузка импортированного проекта снова содержит чек-листы', round.includes('## Чек-лист: Запуск сайта') && round.includes('## Чек-лист:\n- [ ] Без названия'), round);

summary();
