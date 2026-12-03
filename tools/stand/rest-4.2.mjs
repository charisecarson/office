// Сценарий живых запросов шага 4.2: канбан (GET /projects/{id}/board, POST /board/move).
// Запуск: node tools/stand/rest-4.2.mjs (стенд поднят через tools/stand/up.sh)
import { Session, check, summary } from './client.mjs';

const s = await new Session().login();
const stamp = Date.now();
const groups = (await s.api('/groups')).data;
const STATUSES = ['deadline', 'in_progress', 'queued', 'paused', 'none', 'done'];

const mkProject = async (title) => (await s.api('/projects', { method: 'POST', body: { title, group_id: groups[0].id } })).data;
const mk = async (parent_id, title, extra) => {
  const node = (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
  if (extra) await s.api(`/nodes/${node.id}`, { method: 'PATCH', body: extra });
  return node;
};
const board = async (id) => (await s.api(`/projects/${id}/board`)).data;
const column = (b, status) => b.columns.find((c) => c.status === status).cards;
const titles = (b, status) => column(b, status).map((c) => c.title).join('|');
const move = (id, status, before_id = null) => s.api('/board/move', { method: 'POST', body: { id, status, before_id } });
const treeTasks = async (id) => (await s.api(`/projects/${id}/tree`)).data.directions.flatMap((d) => d.children);

console.log('\nПодготовка проекта');
const project = await mkProject(`Канбан ${stamp}`);
const dirOne = project.directions[0].id;
await s.api(`/nodes/${dirOne}`, { method: 'PATCH', body: { title: 'Вёрстка' } });
const dirTwo = (await mk(project.id, 'Контент')).id;
const A = await mk(dirOne, 'А');
const B = await mk(dirOne, 'Б');
const C = await mk(dirOne, 'В');
const D = await mk(dirTwo, 'Г');
const E = await mk(dirOne, 'Д', { status: 'in_progress', flag: 'urgent' });
const F = await mk(dirTwo, 'Е', { status: 'done' });
const subA1 = await mk(A.id, 'А-1');
await mk(A.id, 'А-2', { status: 'done' });
await mk(subA1.id, 'А-1-1');
const list = (await s.api('/checklists', { method: 'POST', body: { node_id: project.id, task_id: A.id } })).data;
const i1 = (await s.api('/checklist-items', { method: 'POST', body: { checklist_id: list.id, text: 'Раз' } })).data;
await s.api('/checklist-items', { method: 'POST', body: { checklist_id: list.id, text: 'Два' } });
await s.api('/checklist-items', { method: 'POST', body: { checklist_id: list.id, text: 'Три' } });
await s.api(`/checklist-items/${i1.id}`, { method: 'PATCH', body: { done: true } });
const G = await mk(dirOne, 'Архивная задача');
await s.api(`/nodes/${G.id}/archive`, { method: 'POST' });
const dirOld = await mk(project.id, 'Старое направление');
const I = await mk(dirOld.id, 'Задача в архивном направлении');
await s.api(`/nodes/${dirOld.id}/archive`, { method: 'POST' });

console.log('\nДоска');
let r = await s.api(`/projects/${project.id}/board`);
check('GET board: 200', r.status === 200, r);
let b = r.data;
check('шесть колонок в порядке статусов', b.columns.map((c) => c.status).join() === STATUSES.join(), b.columns.map((c) => c.status));
check('«Без статуса» первая: А, Б, В, Г в порядке создания', titles(b, 'none') === 'А|Б|В|Г', titles(b, 'none'));
check('«В работе»: Д', titles(b, 'in_progress') === 'Д');
check('«Готово»: Е', titles(b, 'done') === 'Е');
check('«Пауза» пуста', column(b, 'paused').length === 0);
check('подзадачи карточками не выводятся', !JSON.stringify(b).includes('А-1'));
check('архивная задача и задача архивного направления не выводятся', !JSON.stringify(b).includes('Архивная') && !JSON.stringify(b).includes(`"id":${I.id},`));
check('направления для фильтра: без архивного, с числом задач', b.directions.length === 2 && b.directions[0].title === 'Вёрстка' && b.directions[0].tasks === 4 && b.directions[1].tasks === 2, b.directions);
check('всего карточек 6', b.total === 6, b.total);
const cardA = column(b, 'none')[0];
check('карточка: направление, метка, статус, адрес', cardA.direction.title === 'Вёрстка' && cardA.flag === 'none' && cardA.status === 'none' && cardA.url.endsWith(`/task/${A.id}/`), cardA);
check('метка «срочное» у Д', column(b, 'in_progress')[0].flag === 'urgent');
check('прогресс чек-листа 1 из 3, подзадачи 1 из 2', cardA.checklist.done === 1 && cardA.checklist.total === 3 && cardA.subtasks.done === 1 && cardA.subtasks.total === 2, cardA);
const tree = await treeTasks(project.id);
const sameCounts = b.columns.flatMap((c) => c.cards).every((card) => {
  const t = tree.find((x) => x.id === card.id);
  return t && t.status === card.status && t.flag === card.flag && JSON.stringify(t.checklist) === JSON.stringify(card.checklist) && JSON.stringify(t.subtasks) === JSON.stringify(card.subtasks);
});
check('счётчики и статусы карточек совпадают с деревом', sameCounts);
check('позиции новых задач — подряд с единицы', column(b, 'none').map((c) => c.board_position).join() === '1,2,3,4', column(b, 'none').map((c) => c.board_position));

console.log('\nПорядок внутри колонки');
r = await move(D.id, 'none', A.id);
check('Г перед А: 200, узел и порядок колонки', r.status === 200 && r.data.node.id === D.id && r.data.column.join() === [D.id, A.id, B.id, C.id].join(), r);
b = await board(project.id);
check('доска: Г|А|Б|В', titles(b, 'none') === 'Г|А|Б|В', titles(b, 'none'));
check('позиции перенумерованы подряд', column(b, 'none').map((c) => c.board_position).join() === '1,2,3,4');
r = await move(A.id, 'none', null);
b = await board(project.id);
check('А в конец: Г|Б|В|А', r.status === 200 && titles(b, 'none') === 'Г|Б|В|А', titles(b, 'none'));
check('статус не менялся', column(b, 'none').every((c) => c.status === 'none'));

console.log('\nМежду колонками');
r = await move(B.id, 'in_progress', E.id);
b = await board(project.id);
check('Б в «В работе» перед Д', r.status === 200 && r.data.node.status === 'in_progress' && titles(b, 'in_progress') === 'Б|Д', titles(b, 'in_progress'));
check('в исходной колонке Б нет', titles(b, 'none') === 'Г|В|А', titles(b, 'none'));
let t = (await s.api(`/projects/${project.id}/tree`)).data;
check('дерево видит новый статус (согласованность)', t.directions.flatMap((d) => d.children).find((x) => x.id === B.id).status === 'in_progress');
const activity = (await s.api('/projects')).data.find((p) => p.id === project.id).activity_at;
check('время изменения проекта обновилось', Boolean(activity) && Date.now() - Date.parse(activity) < 120000, activity);
r = await move(C.id, 'done', null);
b = await board(project.id);
check('В в «Готово» в конец: Е|В', titles(b, 'done') === 'Е|В', titles(b, 'done'));
r = await move(C.id, 'paused', null);
b = await board(project.id);
check('В в «Пауза» (пустую колонку)', titles(b, 'paused') === 'В' && titles(b, 'done') === 'Е', [titles(b, 'paused'), titles(b, 'done')]);

console.log('\nСтатус из задачи и новая задача — в конец колонки');
r = await s.api(`/nodes/${A.id}`, { method: 'PATCH', body: { status: 'in_progress' } });
b = await board(project.id);
check('PATCH статуса: А встала в конец «В работе»', r.status === 200 && titles(b, 'in_progress') === 'Б|Д|А', titles(b, 'in_progress'));
r = await s.api(`/nodes/${A.id}`, { method: 'PATCH', body: { flag: 'important' } });
b = await board(project.id);
check('PATCH метки порядок не трогает', titles(b, 'in_progress') === 'Б|Д|А' && column(b, 'in_progress')[2].flag === 'important');
const N1 = await mk(dirTwo, 'Новая 1');
const N2 = await mk(dirOne, 'Новая 2');
b = await board(project.id);
check('новые задачи в конец «Без статуса» в порядке создания, а не дерева', titles(b, 'none') === 'Г|Новая 1|Новая 2', titles(b, 'none'));

console.log('\nОшибки');
r = await move(B.id, 'none', A.id);
check('перед карточкой из другой колонки → 409', r.status === 409 && r.data.code === 'office_stale', r);
r = await move(B.id, 'in_progress', B.id);
check('перед самой собой → 409', r.status === 409, r);
r = await move(subA1.id, 'done');
check('подзадача → 400', r.status === 400 && r.data.code === 'office_not_card', r);
r = await move(dirOne, 'done');
check('направление → 400', r.status === 400 && r.data.code === 'office_not_card', r);
r = await move(project.id, 'done');
check('проект → 400', r.status === 400, r);
r = await move(99999999, 'done');
check('несуществующая → 404', r.status === 404, r);
r = await move(B.id, 'готово');
check('неверный статус → 400', r.status === 400, r);
r = await s.api('/board/move', { method: 'POST', body: { id: B.id, status: 'done', before_id: 0 } });
check('before_id = 0 → 400', r.status === 400, r);
r = await s.api('/board/move', { method: 'POST', body: { id: B.id } });
check('без статуса → 400', r.status === 400, r);
r = await move(G.id, 'done');
check('архивная задача → 409', r.status === 409, r);
r = await move(I.id, 'done');
check('задача архивного направления → 409', r.status === 409, r);
r = await s.api('/projects/99999999/board');
check('доска несуществующего проекта → 404', r.status === 404, r);
const guestGet = await fetch(`${s.rest}/projects/${project.id}/board`);
const guestMove = await fetch(`${s.rest}/board/move`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: B.id, status: 'done' }) });
check('гость не читает и не двигает', [401, 403].includes(guestGet.status) && [401, 403].includes(guestMove.status), [guestGet.status, guestMove.status]);
b = await board(project.id);
check('после ошибок доска не изменилась', titles(b, 'in_progress') === 'Б|Д|А' && titles(b, 'none') === 'Г|Новая 1|Новая 2');

console.log('\nДерево и доска');
r = await s.api(`/nodes/${D.id}/move`, { method: 'POST', body: { parent_id: dirOne, before_id: null } });
b = await board(project.id);
check('перенос в другое направление: колонка и место те же', r.status === 200 && titles(b, 'none') === 'Г|Новая 1|Новая 2' && column(b, 'none')[0].direction.title === 'Вёрстка', titles(b, 'none'));
r = await s.api(`/nodes/${subA1.id}/move`, { method: 'POST', body: { parent_id: dirTwo, before_id: null } });
b = await board(project.id);
check('подзадача, ставшая задачей, на доске в конце колонки', r.status === 200 && titles(b, 'none') === 'Г|Новая 1|Новая 2|А-1', titles(b, 'none'));
check('у неё направление и счётчик подзадач из дерева', column(b, 'none')[3].direction.title === 'Контент' && column(b, 'none')[3].subtasks.total === 1, column(b, 'none')[3]);
r = await s.api(`/nodes/${N1.id}/move`, { method: 'POST', body: { parent_id: A.id, before_id: null } });
b = await board(project.id);
check('задача, ставшая подзадачей, с доски ушла', r.status === 200 && !titles(b, 'none').includes('Новая 1'), titles(b, 'none'));
check('у А подзадачи пересчитаны: А-1 ушла, Новая 1 пришла', JSON.stringify(column(b, 'in_progress').find((c) => c.title === 'А').subtasks) === '{"done":1,"total":2}', column(b, 'in_progress'));

const other = await mkProject(`Другой ${stamp}`);
const otherDir = other.directions[0].id;
await mk(otherDir, 'Чужая 1', { status: 'in_progress' });
r = await s.api(`/nodes/${B.id}/move`, { method: 'POST', body: { parent_id: otherDir, before_id: null } });
const ob = await board(other.id);
check('перенос в другой проект: в конец той же колонки', r.status === 200 && titles(ob, 'in_progress') === 'Чужая 1|Б', titles(ob, 'in_progress'));
b = await board(project.id);
check('из прежнего проекта карточка ушла', !titles(b, 'in_progress').includes('Б'), titles(b, 'in_progress'));

console.log('\nАрхив');
await s.api(`/nodes/${E.id}/archive`, { method: 'POST' });
b = await board(project.id);
check('архивная задача с доски ушла', titles(b, 'in_progress') === 'А', titles(b, 'in_progress'));
await s.api(`/nodes/${E.id}/restore`, { method: 'POST' });
b = await board(project.id);
check('после возврата стоит на своём месте (перед А)', titles(b, 'in_progress') === 'Д|А', titles(b, 'in_progress'));
await s.api(`/nodes/${dirTwo}/archive`, { method: 'POST' });
b = await board(project.id);
check('направление в архиве: его задачи с доски ушли, фильтр без него', !JSON.stringify(b.columns).includes('А-1') && b.directions.length === 1, b.directions);
await s.api(`/nodes/${dirTwo}/restore`, { method: 'POST' });

console.log('\nИмпорт кладёт задачи в конец колонок');
const task = (title, extra = {}) => ({ title, status: 'none', flag: 'none', notes: [], checklists: [], children: [], ...extra });
const before = titles(await board(other.id), 'in_progress');
r = await s.api('/import', {
  method: 'POST',
  body: { destination_id: otherDir, content: { children: [task('Имп 1', { status: 'in_progress' }), task('Имп 2'), task('Имп 3', { status: 'in_progress' })] } },
});
const ib = await board(other.id);
check('импорт: 201', r.status === 201 && r.data.created.tasks === 3, r);
check('импортированные в конце своих колонок по порядку', titles(ib, 'in_progress') === `${before}|Имп 1|Имп 3` && titles(ib, 'none') === 'Имп 2', [titles(ib, 'in_progress'), titles(ib, 'none')]);

console.log('\nУдаление');
await s.api(`/nodes/${G.id}/restore`, { method: 'POST' });
b = await board(project.id);
check('возвращённая из архива задача появилась на доске', titles(b, 'none').includes('Архивная задача'), titles(b, 'none'));
await s.api(`/nodes/${G.id}/archive`, { method: 'POST' });
r = await s.api(`/nodes/${G.id}`, { method: 'DELETE' });
check('удаление из архива работает', r.status === 200, r);

summary();
