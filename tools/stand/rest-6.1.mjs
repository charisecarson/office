// Сценарий живых запросов шага 6.1: скрытие групп, задач и подзадач от клиентов (схема 7) и журнал входов клиента.
// Запуск: node tools/stand/rest-6.1.mjs (стенд поднят через tools/stand/up.sh)
import { Session, check, summary } from './client.mjs';

const s = await new Session().login();
const stamp = String(Date.now());
const word = (alphabet) => [...stamp].map((d) => alphabet[Number(d)]).join('');
const uw = word('бвгджзклмн');
const hid = word('пртфхцчшщс');
const code = (r) => r.data?.code;
const page = async (session, path) => { const rr = await session.raw(path); return { status: rr.status, html: rr.status === 200 ? await rr.text() : '', location: rr.headers.get('location') }; };

const groups = (await s.api('/groups')).data;
const mkProject = async (title) => (await s.api('/projects', { method: 'POST', body: { title, group_id: groups[0].id } })).data;
const mk = async (parent_id, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
const hide = (id, on = true) => s.api(`/nodes/${id}`, { method: 'PATCH', body: { client_hidden: on } });
const note = async (node_id, title, text) => (await s.api('/notes', { method: 'POST', body: { node_id, title, content_html: `<p>${text}</p>`, content_md: text } })).data;
const upload = async (name, bytes, nodeId, noteId) => {
  const form = new FormData();
  form.set('node_id', String(nodeId));
  form.set('file', new Blob([bytes], { type: 'image/png' }), name);
  return (await s.api('/files', { method: 'POST', form })).data;
};
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const flat = (nodes) => nodes.flatMap((n) => [n, ...flat(n.children ?? [])]);

console.log('Данные: проект с двумя группами, задачами, подзадачей, постами и файлом');
const P = await mkProject(`Проект ${uw}`);
const Q = await mkProject(`Чужой ${uw}`);
const dirA = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const dirB = await mk(P.id, `Скрытая группа ${hid}`);
const tOpen = await mk(dirA.id, `Открытая задача ${uw}`);
const tHide = await mk(dirA.id, `Скрытая задача ${hid}`);
const tHideSub = await mk(tHide.id, `Подзадача скрытой ${hid}`);
const tInB = await mk(dirB.id, `Задача в скрытой группе ${hid}`);
const tSub = await mk(tOpen.id, `Подзадача открытой ${uw}`);
const tQ = await mk((await s.api(`/projects/${Q.id}/tree`)).data.directions[0].id, `Чужая задача ${uw}`);
const nOpen = await note(tOpen.id, 'Открытый пост', `Открытый текст ${uw}`);
const nHide = await note(tHide.id, 'Пост скрытой', `Текст скрытой задачи ${hid}`);
const nHideSub = await note(tHideSub.id, 'Пост подзадачи скрытой', `Текст подзадачи скрытой ${hid}`);
const nInB = await note(tInB.id, 'Пост в скрытой группе', `Текст в скрытой группе ${hid}`);
const fHide = await upload('скрытый.png', png, tHide.id);
await s.api(`/notes/${nHide.id}`, { method: 'PATCH', body: { content_html: `<p>Текст скрытой задачи ${hid}</p><img src="${fHide.url}" alt="x">`, content_md: `Текст скрытой задачи ${hid}`, updated_at: nHide.updated_at } });
const list = (await s.api('/checklists', { method: 'POST', body: { node_id: P.id, task_id: tHide.id } })).data;
await s.api('/checklist-items', { method: 'POST', body: { checklist_id: list.id, text: `Пункт скрытой ${hid}` } });

console.log('\nПо умолчанию всё видно (№ 284)');
let tree = (await s.api(`/projects/${P.id}/tree`)).data;
check('у направлений и задач есть client_hidden = false', flat(tree.directions).every((n) => n.client_hidden === false), flat(tree.directions).map((n) => [n.id, n.client_hidden]));
check('у проекта признака нет', (await s.api(`/projects`)).data.every((p) => !('client_hidden' in p)));

console.log('\nКлиент и доступ');
const login = `cl${stamp.slice(-8)}`;
const pass = `Pw-${stamp}-ok`;
let r = await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент', password: pass, projects: [P.id] } });
check('клиент создан, входов ещё нет', r.status === 201 && r.data.last_login === null && r.data.logins === 0, r.data);
const client = r.data;
const c = await new Session().login(login, pass);
r = (await s.api('/clients')).data.find((x) => x.id === client.id);
check('после входа: last_login — время, logins = 1', Boolean(r.last_login) && /^\d{4}-\d\d-\d\dT[\d:]+Z$/.test(r.last_login) && r.logins === 1, r);
await new Session().login(login, pass);
check('второй вход: logins = 2', (await s.api('/clients')).data.find((x) => x.id === client.id).logins === 2);
check('вход администратора клиентской записи не создаёт', !('last_login' in ((await s.api(`/clients`)).data.find((x) => x.login === 'admin') ?? {})));

const clientTree = async () => (await c.api(`/projects/${P.id}/tree`)).data;
let ct = await clientTree();
check('пока ничего не скрыто: клиент видит обе группы и все задачи', ct.directions.length === 2 && flat(ct.directions).length === 2 + 5, flat(ct.directions).map((n) => n.title));
check('в ответе клиенту нет client_hidden', flat(ct.directions).every((n) => !('client_hidden' in n) && !('client_closed' in n)));
const countsOf = async (session) => (await session.api('/projects')).data.find((p) => p.id === P.id);
const before = await countsOf(c);
check('счётчик задач у клиента: 3 задачи (глубина 2)', before.tasks === 3, before);

console.log('\nСкрытие: правила API');
r = await hide(P.id);
check('проект скрыть нельзя (400)', r.status === 400 && code(r) === 'office_no_client_flag', r.data);
r = await c.api(`/nodes/${tHide.id}`, { method: 'PATCH', body: { client_hidden: true } });
check('клиент скрывать не может (403)', r.status === 403, r.status);
const activity = (await countsOf(s)).activity_at;
const tBefore = (await s.api(`/projects/${P.id}/tree`)).data.directions[0].children.find((n) => n.id === tHide.id);
await new Promise((res) => setTimeout(res, 1100));
r = await hide(tHide.id);
check('скрытие задачи: client_hidden и client_closed', r.status === 200 && r.data.client_hidden === true && r.data.client_closed === true, r.data);
check('скрытие не меняет updated_at узла и активность проекта', r.data.updated_at === tBefore.updated_at && (await countsOf(s)).activity_at === activity, [r.data.updated_at, tBefore.updated_at]);
r = await s.api(`/nodes/${tHide.id}`, { method: 'PATCH', body: { client_hidden: true, title: `Скрытая задача ${hid} (правка)` } });
check('скрытие вместе с названием считается правкой (updated_at меняется)', r.status === 200 && r.data.updated_at !== tBefore.updated_at, r.data);
await hide(dirB.id);
tree = (await s.api(`/projects/${P.id}/tree`)).data;
const byId = Object.fromEntries(flat(tree.directions).map((n) => [n.id, n]));
check('у владелицы: скрытая задача — client_hidden', byId[tHide.id].client_hidden === true && byId[tHide.id].client_closed === true);
check('у владелицы: подзадача скрытой — только client_closed', byId[tHideSub.id].client_hidden === false && byId[tHideSub.id].client_closed === true, byId[tHideSub.id]);
check('у владелицы: задача в скрытой группе — только client_closed', byId[tInB.id].client_hidden === false && byId[tInB.id].client_closed === true && byId[dirB.id].client_hidden === true);
check('у владелицы: открытая задача и её подзадача не закрыты', byId[tOpen.id].client_closed === false && byId[tSub.id].client_closed === false);
check('владелица по-прежнему видит всё дерево', flat(tree.directions).length === 7, flat(tree.directions).length);

console.log('\nКлиент: дерево, счётчики, узлы');
ct = await clientTree();
const titles = flat(ct.directions).map((n) => n.title);
check('в дереве клиента остались только открытая группа, задача и подзадача', titles.length === 3 && titles.includes(`Открытая задача ${uw}`) && titles.includes(`Подзадача открытой ${uw}`), titles);
check('в дереве клиента нет скрытого и вложенного в него', !JSON.stringify(ct).includes(hid), titles);
const after = await countsOf(c);
check('счётчик задач проекта у клиента без скрытых', after.tasks === 1, after);
check('у владелицы счётчик прежний', (await countsOf(s)).tasks === 3, await countsOf(s));
check('счётчик подзадач у открытой задачи верный', flat(ct.directions).find((n) => n.id === tOpen.id).subtasks.total === 1);
check('счётчик задач в открытой группе: 2 дочерних → осталась одна', ct.directions[0].children.length === 1, ct.directions[0].children.length);
for (const [label, id] of [['скрытая задача', tHide.id], ['подзадача скрытой', tHideSub.id], ['задача в скрытой группе', tInB.id], ['скрытая группа', dirB.id]]) {
  check(`${label}: заметки 404`, (await c.api(`/nodes/${id}/notes`)).status === 404);
  check(`${label}: чек-листы закрыты (403, шаг 9.7)`, (await c.api(`/nodes/${id}/checklists`)).status === 403);
}
check('пост скрытой задачи: 404', (await c.api(`/notes/${nHide.id}`)).status === 404);
check('пост подзадачи скрытой: 404', (await c.api(`/notes/${nHideSub.id}`)).status === 404);
check('пост в скрытой группе: 404', (await c.api(`/notes/${nInB.id}`)).status === 404);
check('пост открытой задачи: 200', (await c.api(`/notes/${nOpen.id}`)).status === 200);
check('владелица читает посты скрытых', (await s.api(`/notes/${nHide.id}`)).status === 200 && (await s.api(`/nodes/${tInB.id}/notes`)).status === 200);
r = await c.raw(fHide.url);
check('файл поста скрытой задачи клиенту: 404', r.status === 404, r.status);
r = await s.raw(fHide.url);
check('тот же файл владелице: 200', r.status === 200, r.status);

console.log('\nКлиент: поиск');
let q = async (session, word) => (await session.api(`/search?q=${encodeURIComponent(word)}`)).data;
let found = await q(c, hid);
check('по слову из скрытого (название и текст) клиент ничего не находит', ['nodes', 'notes', 'cards'].every((g) => found[g].items.length === 0), found.nodes.items.map((i) => i.title));
found = await q(s, hid);
check('владелица находит скрытые задачи и посты', found.nodes.items.length >= 3 && found.notes.items.length >= 3, [found.nodes.items.length, found.notes.items.length]);
found = await q(c, uw);
check('открытое клиент находит', found.nodes.items.some((i) => i.id === tOpen.id) && found.notes.items.some((i) => i.id === nOpen.id));

console.log('\nКлиент: экраны');
let p = await page(c, `/project/${P.id}/`);
check('проект: открытое есть, скрытого нет', p.status === 200 && p.html.includes(`Открытая задача ${uw}`) && !p.html.includes(hid), p.status);
p = await page(c, `/task/${tOpen.id}/`);
check('открытая задача: 200', p.status === 200 && p.html.includes(`Открытый текст ${uw}`));
for (const [label, id] of [['скрытая задача', tHide.id], ['подзадача скрытой', tHideSub.id], ['задача в скрытой группе', tInB.id], ['скрытая группа', dirB.id]]) {
  p = await page(c, `/task/${id}/`);
  check(`${label}: экран 404 без перенаправления`, p.status === 404 && !p.location, [p.status, p.location]);
}
p = await page(c, `/search/?q=${encodeURIComponent(hid)}`);
check('страница поиска клиента: скрытых задач и постов нет', p.status === 200 && !p.html.includes(`Скрытая задача ${hid}`) && !p.html.includes('Пост скрытой') && !p.html.includes(`Текст скрытой задачи ${hid}`));
p = await page(c, '/');
check('главная клиента: счётчики по открытому', p.status === 200 && p.html.includes(`Проект ${uw}`));

console.log('\nНовое под скрытым и перенос (№ 287–288)');
const tNew = await mk(dirB.id, `Новая в скрытой ${hid}`);
check('задача, созданная в скрытой группе, клиенту не видна', (await c.api(`/nodes/${tNew.id}/notes`)).status === 404 && !JSON.stringify(await clientTree()).includes(`Новая в скрытой`));
r = await s.api(`/nodes/${tInB.id}/move`, { method: 'POST', body: { parent_id: dirA.id, before_id: null } });
check('перенос из скрытой группы в открытую не открывает задачу: она остаётся скрытой', r.status === 200 && r.data.client_hidden === true && r.data.client_closed === true, r.data);
check('и клиент её по-прежнему не видит', (await c.api(`/nodes/${tInB.id}/notes`)).status === 404 && !JSON.stringify(await clientTree()).includes('Задача в скрытой группе'));
r = await s.api(`/nodes/${tHideSub.id}/move`, { method: 'POST', body: { parent_id: tOpen.id, before_id: null } });
check('подзадача скрытой задачи при переносе под открытую остаётся скрытой', r.status === 200 && r.data.client_hidden === true && r.data.client_closed === true, r.data);
r = await s.api(`/nodes/${tSub.id}/move`, { method: 'POST', body: { parent_id: dirB.id, before_id: null } });
check('открытая задача в скрытую группу: закрывается без своего флага', r.status === 200 && r.data.client_hidden === false && r.data.client_closed === true, r.data);
check('и клиент её больше не видит', (await c.api(`/nodes/${tSub.id}/notes`)).status === 404);
r = await s.api(`/nodes/${tSub.id}/move`, { method: 'POST', body: { parent_id: tOpen.id, before_id: null } });
check('вернули под открытую: перенос не открывает, задача получила свой флаг', r.status === 200 && r.data.client_hidden === true && (await c.api(`/nodes/${tSub.id}/notes`)).status === 404, r.data);
await hide(tSub.id, false);
check('владелица сняла скрытие: задача снова видна клиенту', (await c.api(`/nodes/${tSub.id}/notes`)).status === 200);

console.log('\nСнять скрытие');
await hide(dirB.id, false);
check('группа снова видна: задача в ней без своего флага открыта клиенту', (await c.api(`/nodes/${tNew.id}/notes`)).status === 200);
await hide(tHide.id, false);
check('задача снова видна клиенту: посты и файл', (await c.api(`/notes/${nHide.id}`)).status === 200 && (await c.raw(fHide.url)).status === 200);
check('подзадача, перенесённая под открытую задачу, осталась скрытой своим флагом', (await c.api(`/nodes/${tHideSub.id}/notes`)).status === 404 && (await s.api(`/nodes/${tHideSub.id}/notes`)).status === 200);
check('перенесённая из скрытой группы задача тоже', (await c.api(`/nodes/${tInB.id}/notes`)).status === 404);

console.log('\nЭкраны владелицы');
await hide(tHide.id);
await hide(dirB.id);
p = await page(s, `/task/${tHide.id}/`);
check('задача: подпись «Скрыта от клиентов», main с data-client-closed, пункт меню «Показать клиентам»', p.status === 200 && p.html.includes('data-hide-note') && /<main[^>]*data-client-closed/.test(p.html) && /data-task-hide="0"/.test(p.html), p.status);
p = await page(s, `/task/${tNew.id}/`);
check('задача в скрытой группе: подпись «вместе с», пункт меню «Скрыть от клиентов»', p.status === 200 && p.html.includes('вместе с «') && /data-task-hide="1"/.test(p.html));
p = await page(s, `/task/${tHideSub.id}/`);
check('подзадача с собственным флагом под открытой: подпись без «вместе с», пункт «Показать клиентам»', p.status === 200 && p.html.includes('data-hide-note') && !p.html.includes('вместе с «') && /data-task-hide="0"/.test(p.html));
p = await page(s, `/task/${tOpen.id}/`);
check('открытая задача: подписи нет', p.status === 200 && !p.html.includes('data-hide-note') && !/<main[^>]*data-client-closed/.test(p.html));
p = await page(s, `/project/${P.id}/`);
check('проект: у скрытой группы data-client-hidden и пункты меню, у открытой нет', /<section[^>]*data-dir="\d+"[^>]*data-client-hidden/.test(p.html) && p.html.includes('data-dir-hide') && p.html.includes('data-dir-show') && p.html.includes('data-hide-mark'));
check('проект: у скрытой задачи li с data-client-hidden', new RegExp(`<li data-id="${tHide.id}"[^>]*data-client-hidden`).test(p.html));
p = await page(s, '/settings/');
check('настройки: схема 22 и число скрытых у проекта', /версия (2[2-9]|[3-9]\d)/.test(p.html) && new RegExp(`name="projects" value="${P.id}" data-notes="\\d+" data-hidden="[1-9]`).test(p.html), p.html.match(/name="projects" value="\d+" data-notes="\d+" data-hidden="\d+"/g));
check('настройки: у клиента показан последний вход', p.html.includes('Последний вход:') && p.html.includes('Входов по логину и паролю: 2'));
r = (await s.api('/projects')).data.find((x) => x.id === P.id);
check('у владелицы счётчик задач проекта полный: 4', r.tasks === 4, r.tasks);

console.log('\nКлиент с доступом к другому проекту и архив');
check('чужой проект клиент по-прежнему не видит', (await c.api(`/nodes/${tQ.id}/notes`)).status === 404);
await s.api(`/nodes/${tHide.id}/archive`, { method: 'POST' });
r = await hide(tHide.id, false);
check('скрытие архивной задачи: 409, сначала вернуть', r.status === 409 && code(r) === 'office_archived', r.data);
await s.api(`/nodes/${tHide.id}/restore`, { method: 'POST' });

summary();
