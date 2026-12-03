// Сценарий живых запросов: статусы «В очереди» (queued) и «Дедлайн» (deadline), № 622–630.
// Допустимые значения, цвет проекта, канбан (шесть колонок), порядок при смене статуса, «Не распределено»,
// «Чек-листы в работе», выгрузка и импорт, поиск, клиент. Запуск: node tools/stand/rest-statuses.mjs
import { Session, check, summary } from './client.mjs';

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const G = (await s.api('/groups')).data[0].id;
const ALL = ['deadline', 'in_progress', 'queued', 'paused', 'none', 'done'];

const mk = async (parent_id, title, extra) => {
  const node = (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
  if (extra) await s.api(`/nodes/${node.id}`, { method: 'PATCH', body: extra });
  return node;
};
const patch = (id, body) => s.api(`/nodes/${id}`, { method: 'PATCH', body });
const board = async (id) => (await s.api(`/projects/${id}/board`)).data;
const col = (b, status) => b.columns.find((c) => c.status === status).cards;
const titles = (b, status) => col(b, status).map((c) => c.title).join('|');
const tree = async (id) => (await s.api(`/projects/${id}/tree`)).data;
const code = (r) => r.data?.code;

console.log('Подготовка');
const P = (await s.api('/projects', { method: 'POST', body: { title: `Статусы ${uw}`, group_id: G } })).data;
const dir = (await tree(P.id)).directions[0];
const A = await mk(dir.id, 'А');
const B = await mk(dir.id, 'Б');
const C = await mk(dir.id, 'В');

console.log('\nСтатус задачи');
let r = await patch(A.id, { status: 'deadline' });
check('«Дедлайн»: 200, в ответе status', r.status === 200 && r.data.status === 'deadline', r);
r = await patch(B.id, { status: 'queued' });
check('«В очереди»: 200, в ответе status', r.status === 200 && r.data.status === 'queued', r);
const tasks = (await tree(P.id)).directions.flatMap((d) => d.children);
check('дерево отдаёт новые статусы', tasks.find((t) => t.id === A.id).status === 'deadline' && tasks.find((t) => t.id === B.id).status === 'queued');
for (const bad of ['deadline ', 'Дедлайн', 'queue', 'urgent', 'in-queue', '']) {
  r = await patch(C.id, { status: bad });
  check(`недопустимое «${bad}»: 400`, r.status === 400, r.status);
}
check('после отказов статус не изменился', (await tree(P.id)).directions[0].children.find((t) => t.id === C.id).status === 'none');

console.log('\nПорядок при смене статуса (№ 359 не затронут)');
const order = async () => (await tree(P.id)).directions[0].children.map((t) => t.title).join('|');
const before = await order();
await patch(C.id, { status: 'deadline' });
check('«Дедлайн» порядок не меняет', (await order()) === before, [before, await order()]);
await patch(C.id, { status: 'queued' });
check('«В очереди» порядок не меняет', (await order()) === before, await order());
await patch(C.id, { status: 'in_progress' });
check('«В работе» по-прежнему в начало', (await order()) === `В|${before.replace('|В', '')}`, await order());
await patch(C.id, { status: 'none' });

console.log('\nЦвет проекта');
r = await patch(P.id, { color: 'deadline' });
check('цвет «Дедлайн»: 200', r.status === 200 && r.data.color === 'deadline', r);
r = await patch(P.id, { color: 'queued' });
check('цвет «В очереди»: 200', r.status === 200 && r.data.color === 'queued', r);
r = await patch(P.id, { color: 'bad' });
check('цвет «bad»: 400', r.status === 400, r.status);
r = await patch(A.id, { color: 'deadline' });
check('у задачи цвета нет: 400', r.status === 400 && code(r) === 'office_no_color', r.data);
r = await patch(P.id, { status: 'deadline' });
check('у проекта статуса нет: 400', r.status === 400 && code(r) === 'office_no_status', r.data);
const list = (await s.api('/projects')).data;
const item = (Array.isArray(list) ? list : list.projects ?? []).find((p) => p.id === P.id);
check('список проектов: color и счётчики по шести статусам', item?.color === 'queued' && ALL.every((k) => k in item.counts) && item.counts.deadline === 1 && item.counts.queued === 1, item);

console.log('\nКанбан');
let b = await board(P.id);
check('шесть колонок по порядку статусов', b.columns.map((c) => c.status).join() === ALL.join(), b.columns.map((c) => c.status));
check('«Дедлайн»: А, «В очереди»: Б', titles(b, 'deadline') === 'А' && titles(b, 'queued') === 'Б', [titles(b, 'deadline'), titles(b, 'queued')]);
r = await s.api('/board/move', { method: 'POST', body: { id: C.id, status: 'deadline', before_id: A.id } });
b = await board(P.id);
check('перенос на «Дедлайн» перед А', r.status === 200 && r.data.node.status === 'deadline' && titles(b, 'deadline') === 'В|А', [r.status, titles(b, 'deadline')]);
r = await s.api('/board/move', { method: 'POST', body: { id: C.id, status: 'queued', before_id: null } });
b = await board(P.id);
check('перенос в конец «В очереди»', r.status === 200 && titles(b, 'queued') === 'Б|В', titles(b, 'queued'));
r = await s.api('/board/move', { method: 'POST', body: { id: C.id, status: 'queue', before_id: null } });
check('колонки «queue» нет: 400', r.status === 400, r.status);

console.log('\n«Не распределено»');
const pool = async (q = '') => (await s.api(`/calendar/pool${q}`)).data;
const ids = (pl) => (pl.projects.find((p) => p.id === P.id)?.tasks ?? []).map((t) => t.id);
await patch(C.id, { status: 'none' });
let pl = await pool();
check('по умолчанию «Без статуса» есть, «Дедлайн» и «В очереди» нет', ids(pl).includes(C.id) && !ids(pl).includes(A.id) && !ids(pl).includes(B.id), ids(pl));
pl = await pool('?status=deadline');
check('фильтр «Дедлайн»: только А', ids(pl).join() === String(A.id), ids(pl));
pl = await pool('?status=queued,deadline');
check('фильтр «В очереди» и «Дедлайн»: А и Б', ids(pl).sort().join() === [A.id, B.id].sort().join(), ids(pl));
check('в карточке задачи status', pl.projects.find((p) => p.id === P.id).tasks.every((t) => ['queued', 'deadline'].includes(t.status)));
pl = await pool('?status=nope');
check('неизвестный статус отбрасывается, остаётся умолчание', ids(pl).includes(C.id) && !ids(pl).includes(A.id), ids(pl));

console.log('\n«Чек-листы в работе»');
const lst = async (task_id, text) => {
  const l = (await s.api('/checklists', { method: 'POST', body: { node_id: P.id, task_id } })).data;
  await s.api('/checklist-items', { method: 'POST', body: { checklist_id: l.id, text } });
};
await lst(A.id, 'пункт дедлайна');
await lst(B.id, 'пункт очереди');
await patch(C.id, { status: 'in_progress' });
await lst(C.id, 'пункт работы');
const actTasks = (await s.api('/checklists/active')).data.find((g) => g.project.id === P.id)?.tasks.map((t) => t.id) ?? [];
check('активные задачи: А (дедлайн) и В (в работе), без Б (в очереди)', actTasks.includes(A.id) && actTasks.includes(C.id) && !actTasks.includes(B.id), actTasks);
await patch(A.id, { status: 'queued' });
const actAfter = (await s.api('/checklists/active')).data.find((g) => g.project.id === P.id)?.tasks.map((t) => t.id) ?? [];
check('«Дедлайн» → «В очереди»: из активных ушла', !actAfter.includes(A.id) && actAfter.includes(C.id), actAfter);
await patch(A.id, { status: 'deadline' });
await patch(C.id, { status: 'none' });

console.log('\nВыгрузка и импорт');
const exp = (await s.api(`/export/${P.id}?mode=full`)).data;
check('в Markdown «[Дедлайн]» и «[В очереди]»', /Задача: А \[Дедлайн\]/.test(exp.markdown) && /Задача: Б \[В очереди\]/.test(exp.markdown), exp.markdown);
const D2 = (await s.api('/projects', { method: 'POST', body: { title: `Приём ${uw}`, group_id: G } })).data;
const dirD = (await tree(D2.id)).directions[0];
const task = (title, status) => ({ title, status, flag: 'none', notes: [], checklists: [], children: [] });
r = await s.api('/import', { method: 'POST', body: { destination_id: dirD.id, content: { children: [task('И1', 'deadline'), task('И2', 'queued'), task('И3', 'none')] } } });
check('импорт новых статусов: 201', r.status === 201 && r.data.created.tasks === 3, r);
const got = (await tree(D2.id)).directions[0].children;
check('импортированные: статусы сохранены', got.find((t) => t.title === 'И1').status === 'deadline' && got.find((t) => t.title === 'И2').status === 'queued', got.map((t) => t.status));
r = await s.api('/import', { method: 'POST', body: { destination_id: dirD.id, content: { children: [task('Плохая', 'dedline')] } } });
check('импорт с неизвестным статусом: 400', r.status === 400, r);

console.log('\nКопирование и перенос');
r = await s.api(`/export/${A.id}?mode=full`);
check('выгрузка задачи со статусом «Дедлайн»', r.status === 200 && /\[Дедлайн\]/.test(r.data.markdown), r.data);

console.log('\nПоиск');
const found = await mk(dir.id, `Поисковая ${uw}`, { status: 'deadline' });
r = await s.api(`/search?q=${uw}&limit=50`);
const hits = JSON.stringify(r.data);
check('поиск отдаёт статус задачи', r.status === 200 && hits.includes(`"id":${found.id}`) && /"status":"deadline"/.test(hits), hits.slice(0, 300));

console.log('\nКлиент видит те же статусы');
const login = `st${stamp.slice(-8)}`;
const pass = `Pass-${stamp}-x`;
await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент статусов', password: pass, projects: [P.id] } });
const cl = await new Session().login(login, pass);
const ct = await cl.api(`/projects/${P.id}/tree`);
const cTasks = (ct.data.directions ?? []).flatMap((d) => d.children);
check('клиент: статусы задач те же', cTasks.find((t) => t.id === A.id)?.status === 'deadline' && cTasks.find((t) => t.id === B.id)?.status === 'queued', cTasks.map((t) => t.status));
const cb = await cl.api(`/projects/${P.id}/board`);
check('клиенту доска по-прежнему закрыта (403)', cb.status === 403, cb.status);
r = await cl.api(`/nodes/${A.id}`, { method: 'PATCH', body: { status: 'queued' } });
check('клиент статус менять не может', r.status === 403, r.status);
const html = await (await cl.raw(`/project/${P.id}/`)).text();
check('экран клиента: подписи «Дедлайн» и «В очереди»', html.includes('title="Дедлайн"') && html.includes('title="В очереди"') && !html.includes('Цвет:'), html.slice(0, 200));

summary();
