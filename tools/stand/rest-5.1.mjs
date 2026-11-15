// Сценарий живых запросов шага 5.1: клиентский доступ (режим чтения). Схема 4, признак «виден клиенту», управление клиентами,
// закрытые маршруты, выдача файлов, поиск и экраны клиента.
// Запуск: node tools/stand/rest-5.1.mjs (стенд поднят через tools/stand/up.sh)
import { Session, BASE, check, summary } from './client.mjs';

const s = await new Session().login();
const stamp = String(Date.now());
const word = (alphabet) => [...stamp].map((d) => alphabet[Number(d)]).join('');
const uw = word('бвгджзклмн');
const hid = word('пртфхцчшщс');

const groups = (await s.api('/groups')).data;
const mkProject = async (title) => (await s.api('/projects', { method: 'POST', body: { title, group_id: groups[0].id } })).data;
const mk = async (parent_id, title, extra) => {
  const node = (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
  if (extra) await s.api(`/nodes/${node.id}`, { method: 'PATCH', body: extra });
  return node;
};
const note = async (node_id, title, html, extra = {}) => {
  const n = (await s.api('/notes', { method: 'POST', body: { node_id, title, content_html: html, content_md: html.replace(/<[^>]+>/g, '') } })).data;
  if (extra.client_visible !== undefined) await s.api(`/notes/${n.id}`, { method: 'PATCH', body: { client_visible: extra.client_visible } });
  return n;
};
const upload = async (name, type, bytes, nodeId) => {
  const form = new FormData();
  form.set('node_id', String(nodeId));
  form.set('file', new Blob([bytes], { type }), name);
  return (await s.api('/files', { method: 'POST', form })).data;
};
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const code = (r) => r.data?.code;

console.log('Данные: два проекта, видимые и скрытые заметки, файлы, чек-лист');
const P = await mkProject(`Проект А ${uw}`);
const Q = await mkProject(`Проект Б ${uw}`);
const dirP = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const dirQ = (await s.api(`/projects/${Q.id}/tree`)).data.directions[0];
const task = await mk(dirP.id, `Страницы услуг ${uw}`, { status: 'in_progress', flag: 'urgent' });
const sub = await mk(task.id, `Подзадача ${uw}`);
const taskQ = await mk(dirQ.id, `Чужая задача ${uw}`);
const fShown = await upload('видимая.png', 'image/png', png, task.id);
const fHidden = await upload('скрытая.png', 'image/png', png, task.id);
const fLoose = await upload('в-списке.png', 'image/png', png, task.id);
const nShown = await note(task.id, 'Для клиента', `<p>Открытый текст ${uw}</p><img src="${fShown.url}" alt="x">`);
const nSub = await note(sub.id, 'В подзадаче', `<p>Заметка подзадачи ${uw}</p>`);
const nHidden = await note(task.id, 'Внутреннее', `<p>Секретный текст ${hid}</p><img src="${fHidden.url}" alt="y">`, { client_visible: false });
const nProject = await note(P.id, null, `<p>Заметка проекта ${uw}</p>`, { client_visible: true });
const nProjectHid = await note(P.id, null, `<p>Внутренняя заметка проекта ${hid}</p>`);
const nQ = await note(taskQ.id, 'Чужая', `<p>Чужая видимая ${uw}</p>`);
const wallCard = (await s.api('/notes', { method: 'POST', body: { scope: 'wall', node_id: P.id, title: `Карточка ${uw}`, card_type: 'data', content_html: `<p>${uw}</p>`, content_md: uw } })).data;
const refCard = (await s.api('/notes', { method: 'POST', body: { scope: 'reference', title: `Справочник ${uw}`, card_type: 'data', content_html: `<p>${uw}</p>`, content_md: uw } })).data;
const list = (await s.api('/checklists', { method: 'POST', body: { node_id: task.id, title: 'Этапы' } })).data;
const addItem = async (text, note_id) => (await s.api('/checklist-items', { method: 'POST', body: { checklist_id: list.id, text } })).data;
const itemShown = await addItem('Пункт с открытой заметкой');
const itemHidden = await addItem('Пункт со скрытой заметкой');
await s.api(`/checklist-items/${itemShown.id}`, { method: 'PATCH', body: { note_id: nShown.id } });
await s.api(`/checklist-items/${itemHidden.id}`, { method: 'PATCH', body: { note_id: nHidden.id } });

console.log('\nЗначения по умолчанию (№ 236)');
check('новая заметка задачи и подзадачи видна клиентам', nShown.client_visible === true && nSub.client_visible === true, [nShown.client_visible, nSub.client_visible]);
check('новая заметка проекта скрыта', (await s.api(`/notes/${nProjectHid.id}`)).data.client_visible === false);
check('карточки сводной и справочника скрыты', wallCard.client_visible === false && refCard.client_visible === false);

console.log('\nПризнак «виден клиенту»');
let r = await s.api(`/notes/${nShown.id}`);
check('в ответе заметки есть client_visible', r.data.client_visible === true && (await s.api(`/notes/${nHidden.id}`)).data.client_visible === false);
r = await s.api(`/notes/${wallCard.id}`, { method: 'PATCH', body: { client_visible: true } });
check('у карточки сводной признак ставить нельзя (400)', r.status === 400 && code(r) === 'office_no_client_flag', r.data);
r = await s.api(`/notes/${refCard.id}`, { method: 'PATCH', body: { client_visible: true } });
check('у карточки справочника тоже (400)', r.status === 400, r.data);
const before = (await s.api(`/notes/${nHidden.id}`)).data;
await s.api(`/notes/${nHidden.id}`, { method: 'PATCH', body: { client_visible: true } });
await s.api(`/notes/${nHidden.id}`, { method: 'PATCH', body: { client_visible: false } });
const after = (await s.api(`/notes/${nHidden.id}`)).data;
check('переключение не меняет updated_at и не создаёт версий', before.updated_at === after.updated_at && (await s.api(`/notes/${nHidden.id}/revisions`)).data.length === 0);

console.log('\nУправление клиентами: проверки');
const login = `cl${stamp.slice(-8)}`;
const pass = `Pw-${stamp}-ok`;
const create = (over = {}) => s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент А', password: pass, projects: [P.id], ...over } });
r = await create({ password: 'коротко' });
check('короткий пароль: 400', r.status === 400, r.data);
r = await create({ password: `${login}-длинный-пароль` });
check('пароль с логином: 400', r.status === 400 && code(r) === 'office_bad_password', r.data);
r = await create({ login: 'a b' });
check('логин с пробелом: 400', r.status === 400, r.data);
r = await create({ email: 'не-почта' });
check('неверная почта: 400', r.status === 400 && code(r) === 'office_bad_email', r.data);
r = await create({ projects: [dirP.id] });
check('направление вместо проекта: 400', r.status === 400 && code(r) === 'office_bad_project', r.data);
r = await create({ projects: [99999999] });
check('несуществующий проект: 400', r.status === 400, r.data);
r = await create({ login: 'admin' });
check('логин занят: 409', r.status === 409, r.data);
r = await create();
check('создание: 201, роль только клиент, проекты в ответе', r.status === 201 && r.data.login === login && JSON.stringify(r.data.projects) === JSON.stringify([P.id]) && !('password' in r.data), r.data);
const client = r.data;
r = await create({ login: `${login}x` });
check('почта занята: 409', r.status === 409 && code(r) === 'office_email_taken', r.data);
r = await s.api('/clients');
check('список: клиент есть, администратора нет', r.status === 200 && r.data.some((c) => c.id === client.id) && !r.data.some((c) => c.login === 'admin'), r.data.map((c) => c.login));
r = await s.api('/clients/1', { method: 'DELETE' });
check('удалить администратора через /clients нельзя (404)', r.status === 404, r.data);
r = await s.api('/clients/1', { method: 'PATCH', body: { password: 'Ещё-один-длинный-пароль' } });
check('сменить пароль администратора через /clients нельзя (404)', r.status === 404, r.data);

console.log('\nКлиент: вход и маршруты');
const c = await new Session().login(login, pass);
r = await c.api('/projects');
check('в списке только проект А', r.status === 200 && r.data.some((p) => p.id === P.id) && !r.data.some((p) => p.id === Q.id), r.data.map((p) => p.id));
check('дерево проекта А: 200', (await c.api(`/projects/${P.id}/tree`)).status === 200);
check('дерево проекта Б: 404', (await c.api(`/projects/${Q.id}/tree`)).status === 404);
r = await c.api(`/nodes/${task.id}/notes`);
check('заметки задачи: только отмеченные', r.status === 200 && r.data.length === 1 && r.data[0].id === nShown.id, r.data.map?.((n) => n.id));
check('скрытая заметка: 404', (await c.api(`/notes/${nHidden.id}`)).status === 404);
check('открытая заметка: 200', (await c.api(`/notes/${nShown.id}`)).status === 200);
check('заметка чужого проекта: 404', (await c.api(`/notes/${nQ.id}`)).status === 404);
check('карточка сводной: 404', (await c.api(`/notes/${wallCard.id}`)).status === 404);
check('карточка справочника: 404', (await c.api(`/notes/${refCard.id}`)).status === 404);
check('версии заметки клиенту закрыты (403)', (await c.api(`/notes/${nShown.id}/revisions`)).status === 403);
r = await c.api(`/nodes/${P.id}/notes`);
check('заметки проекта: только отмеченная', r.status === 200 && r.data.length === 1 && r.data[0].id === nProject.id, r.data.map?.((n) => n.id));
r = await c.api(`/nodes/${task.id}/checklists`);
const items = r.data[0]?.items ?? [];
check('чек-лист виден, ссылка на скрытую заметку убрана вместе с её названием', r.status === 200 && items.length === 2
  && items.find((i) => i.id === itemShown.id).note_id === nShown.id
  && items.find((i) => i.id === itemHidden.id).note_id === null && items.find((i) => i.id === itemHidden.id).note_title === null, items);

console.log('\nКлиент: закрытые маршруты и запись');
const closed = [
  ['GET', `/export/${P.id}`], ['GET', `/export/${P.id}?mode=full`], ['GET', `/projects/${P.id}/wall`], ['GET', `/projects/${P.id}/board`],
  ['GET', '/reference'], ['GET', '/groups'], ['GET', '/settings'], ['GET', '/clients'], ['GET', '/checklists/active'],
  ['GET', `/projects/${P.id}/checklists`], ['GET', `/nodes/${task.id}/files`],
  ['POST', '/projects', { title: 'х', group_id: groups[0].id }], ['POST', '/nodes', { parent_id: dirP.id, title: 'х' }],
  ['PATCH', `/nodes/${task.id}`, { title: 'х' }], ['DELETE', `/nodes/${sub.id}`],
  ['POST', '/notes', { node_id: task.id, content_html: '<p>х</p>', content_md: 'х' }],
  ['PATCH', `/notes/${nShown.id}`, { client_visible: false }], ['PATCH', `/notes/${nShown.id}`, { is_pinned: true }],
  ['DELETE', `/notes/${nShown.id}`], ['POST', '/checklists', { node_id: task.id }], ['PATCH', `/checklist-items/${itemShown.id}`, { done: true }],
  ['POST', '/board/move', { id: task.id, status: 'done' }], ['POST', '/import', { destination_id: P.id, content: {} }],
  ['POST', '/clients', { login: 'zzz', email: 'zzz@example.com', password: 'Длинный-пароль-12345' }], ['PATCH', `/clients/${client.id}`, { projects: [Q.id] }],
  ['DELETE', `/clients/${client.id}`], ];
for (const [method, path, body] of closed) {
  const rr = await c.api(path, { method, body });
  check(`${method} ${path.split('?')[0]}: 403`, rr.status === 403, [rr.status, code(rr)]);
}
const wp = (path) => c.raw(`${c.rest.replace(/office\/v1\/?$/, '')}${path}`, { headers: { 'X-WP-Nonce': c.nonce } });
for (const path of ['wp/v2/users/me', 'wp/v2/posts', 'wp/v2/users']) {
  const rr = await wp(path);
  check(`штатный REST WordPress ${path}: 403`, rr.status === 403, rr.status);
}
check('штатный REST у владелицы работает (контроль)', (await s.raw(`${s.rest.replace(/office\/v1\/?$/, '')}wp/v2/users/me`, { headers: { 'X-WP-Nonce': s.nonce } })).status === 200);
r = await s.api(`/projects/${P.id}/tree`);
const treeTask = r.data.directions.flatMap((d) => d.children).find((n) => n.id === task.id);
check('после попыток записи задача не изменилась', treeTask?.title === task.title && treeTask?.status === 'in_progress' && !r.data.directions.flatMap((d) => d.children).some((n) => n.title === 'х'), treeTask);

console.log('\nКлиент: файлы');
const get = (session, url) => session.raw(url);
check('администратор получает файл из скрытой заметки (200)', (await get(s, fHidden.url)).status === 200);
check('клиент: изображение из открытой заметки (200)', (await get(c, fShown.url)).status === 200);
check('клиент: изображение из скрытой заметки (404)', (await get(c, fHidden.url)).status === 404);
check('клиент: файл из списка задачи без заметки (404)', (await get(c, fLoose.url)).status === 404);
await s.api(`/notes/${nShown.id}`, { method: 'PATCH', body: { client_visible: false } });
check('заметку скрыли — файл закрылся (404)', (await get(c, fShown.url)).status === 404);
await s.api(`/notes/${nShown.id}`, { method: 'PATCH', body: { client_visible: true } });
check('показали снова — файл открылся (200)', (await get(c, fShown.url)).status === 200);

console.log('\nКлиент: поиск');
const found = (rr, g) => rr.data[g].items.map((i) => i.id);
r = await c.api(`/search?q=${encodeURIComponent(uw)}`);
check('находит открытую заметку и задачу своего проекта', r.status === 200 && found(r, 'notes').includes(nShown.id) && found(r, 'nodes').includes(task.id), [found(r, 'notes'), found(r, 'nodes')]);
check('не находит чужой проект и его заметку', !found(r, 'nodes').includes(taskQ.id) && !found(r, 'notes').includes(nQ.id));
check('карточки сводной и справочника не отдаются', r.data.cards.items.length === 0);
r = await c.api(`/search?q=${encodeURIComponent(hid)}`);
check('скрытый текст не находится ни в заметках, ни в задачах', r.status === 200 && found(r, 'notes').length === 0 && found(r, 'nodes').length === 0, r.data.notes);
await s.api(`/nodes/${sub.id}/archive`, { method: 'POST' });
r = await c.api(`/search?q=${encodeURIComponent(uw)}&archive=1`);
check('флажок архива клиенту не действует', r.status === 200 && r.data.archive === false && !found(r, 'nodes').includes(sub.id), r.data.archive);
await s.api(`/nodes/${sub.id}/restore`, { method: 'POST' });

console.log('\nКлиент: экраны');
const page = async (session, path) => { const rr = await session.raw(path); return { status: rr.status, html: rr.status === 200 ? await rr.text() : '', location: rr.headers.get('location') }; };
let p = await page(c, '/');
check('главная: 200, проект А, нет «Создать проект»', p.status === 200 && p.html.includes(`Проект А ${uw}`) && !p.html.includes('Создать проект') && !p.html.includes(`Проект Б ${uw}`));
check('в колонке значков нет настроек, архива и справочника', !p.html.includes('/settings/') && !p.html.includes('/archive/') && !p.html.includes('/reference/'));
p = await page(c, `/project/${P.id}/`);
check('проект А: 200, задача и заметка проекта', p.status === 200 && p.html.includes(`Страницы услуг ${uw}`) && p.html.includes(`Заметка проекта ${uw}`));
check('в проекте нет внутренней заметки, элементов правки и метки', !p.html.includes(hid) && !/data-grip|data-add|data-import|data-export|data-status-btn|data-note-edit|flag/.test(p.html.replace(/<symbol[\s\S]*?<\/symbol>/g, '')), p.html.match(/data-grip|data-add|data-import|data-export|data-status-btn|data-note-edit/));
p = await page(c, `/task/${task.id}/`);
check('задача: 200, открытая заметка, чек-лист, подзадача', p.status === 200 && p.html.includes(`Открытый текст ${uw}`) && p.html.includes('Пункт с открытой заметкой') && p.html.includes(`Подзадача ${uw}`));
check('в задаче нет скрытой заметки, её названия и элементов правки', !p.html.includes(hid) && !p.html.includes('Внутреннее') && !p.html.includes('Пункт со скрытой заметкой</span><a') && !/data-note-edit|data-note-new|data-set-status|data-set-flag|data-item-add|data-note-client/.test(p.html));
check('у задачи нет метки «Важное и срочное»', !p.html.includes('Важное и срочное'));
check('чек-лист только для чтения: флажки отключены', /type="checkbox" disabled/.test(p.html) && !/<input class="check" type="checkbox"(?! disabled)/.test(p.html));
for (const [path, want, label] of [[`/project/${Q.id}/`, 404, 'чужой проект'], [`/task/${taskQ.id}/`, 404, 'чужая задача'], [`/project/${P.id}/board/`, 403, 'канбан'],
  [`/project/${P.id}/wall/`, 403, 'сводная'], ['/reference/', 403, 'справочник'], ['/settings/', 403, 'настройки'], ['/archive/', 403, 'архив']]) {
  check(`${label}: ${want}`, (await page(c, path)).status === want, (await page(c, path)).status);
}
p = await page(c, `/search/?q=${encodeURIComponent(uw)}&archive=1`);
check('поиск: 200, нет флажка архива и карточек', p.status === 200 && p.html.includes(`Страницы услуг ${uw}`) && !p.html.includes('data-search-archive') && !p.html.includes('Карточки'));
p = await page(c, '/wp-admin/profile.php');
check('консоль WordPress клиенту закрыта: переход на главную', p.status === 302 && !String(p.location).includes('wp-admin'), p.location);
p = await page(s, '/settings/');
check('настройки у владелицы: блок «Клиенты» и схема 13', p.status === 200 && p.html.includes('data-clients') && p.html.includes(login) && /версия 13/.test(p.html));
check('в форме клиентов у проекта указано число открытых заметок', new RegExp(`name="projects" value="${P.id}" data-notes="3"`).test(p.html), [P.id, Q.id, p.html.match(/name="projects" value="\d+" data-notes="\d+"/g)]);
p = await page(s, `/task/${task.id}/`);
check('у владелицы переключатель виден, у открытой заметки data-client-visible', p.html.includes('data-note-client') && /data-client-visible/.test(p.html));
check('у проекта с клиентом включена метка «Скрыт от клиента»', p.html.includes('data-has-clients') && p.html.includes('Скрыт от клиента'));
p = await page(s, `/task/${taskQ.id}/`);
check('у проекта без клиентов метки нет', !p.html.includes('data-has-clients'));

console.log('\nАрхив и доступ');
await s.api(`/nodes/${dirP.id}/archive`, { method: 'POST' });
check('задача в архивном направлении: 404 клиенту', (await page(c, `/task/${task.id}/`)).status === 404);
r = await c.api(`/nodes/${task.id}/notes`);
check('REST: заметки такой задачи клиенту не отдаются', r.status === 404 || r.data.length === 0, [r.status, r.data]);
check('скрытая в архиве заметка: 404', (await c.api(`/notes/${nShown.id}`)).status === 404);
check('файл заметки архивной задачи: 404', (await get(c, fShown.url)).status === 404);
await s.api(`/nodes/${dirP.id}/restore`, { method: 'POST' });
await s.api(`/nodes/${P.id}/archive`, { method: 'POST' });
check('архивный проект: 404 клиенту', (await page(c, `/project/${P.id}/`)).status === 404);
await s.api(`/nodes/${P.id}/restore`, { method: 'POST' });
r = await s.api(`/clients/${client.id}`, { method: 'PATCH', body: { projects: [Q.id] } });
check('доступ перенесён на проект Б', r.status === 200 && JSON.stringify(r.data.projects) === JSON.stringify([Q.id]), r.data);
check('проект А стал недоступен клиенту (404)', (await c.api(`/projects/${P.id}/tree`)).status === 404 && (await page(c, `/project/${P.id}/`)).status === 404);
check('проект Б открылся', (await c.api(`/projects/${Q.id}/tree`)).status === 200);
r = await s.api(`/clients/${client.id}`, { method: 'PATCH', body: { projects: [] } });
check('без проектов: главная пустая, REST пустой', r.status === 200 && (await c.api('/projects')).data.length === 0 && (await page(c, '/')).html.includes('Пока нет проектов'));
await s.api(`/clients/${client.id}`, { method: 'PATCH', body: { projects: [P.id] } });

console.log('\nПароль и удаление');
const newPass = `Новый-${stamp}-пароль`;
r = await s.api(`/clients/${client.id}`, { method: 'PATCH', body: { password: 'коротко' } });
check('короткий новый пароль: 400', r.status === 400, r.data);
r = await s.api(`/clients/${client.id}`, { method: 'PATCH', body: {} });
check('пустое изменение: 400', r.status === 400, r.data);
r = await s.api(`/clients/${client.id}`, { method: 'PATCH', body: { password: newPass } });
check('пароль сменён', r.status === 200, r.data);
check('старый сеанс закрыт', (await c.api('/projects')).status === 401 || (await c.api('/projects')).status === 403);
let failed = false;
try { await new Session().login(login, pass); } catch { failed = true; }
check('старый пароль не подходит', failed);
const c2 = await new Session().login(login, newPass);
check('новый пароль подходит', (await c2.api('/projects')).status === 200);
r = await s.api(`/clients/${client.id}`, { method: 'DELETE' });
check('удаление: 200', r.status === 200 && r.data.deleted === true, r.data);
check('сеанс удалённого клиента не работает', [401, 403].includes((await c2.api('/projects')).status));
check('клиента нет в списке', !(await s.api('/clients')).data.some((x) => x.id === client.id));
failed = false;
try { await new Session().login(login, newPass); } catch { failed = true; }
check('вход удалённого клиента невозможен', failed);
r = await s.api('/clients', { method: 'POST', body: { login: `${login}b`, email: `${login}b@example.com`, password: pass.replace('Pw', 'Qw'), projects: [] } });
check('клиент без проектов создаётся', r.status === 201 && r.data.projects.length === 0, r.data);
await s.api(`/clients/${r.data.id}`, { method: 'DELETE' });

summary();
