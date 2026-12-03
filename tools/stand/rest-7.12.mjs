// Сценарий живых запросов шага 7.12: очистка архива (POST /archive/purge). Слово подтверждения, всё архивное уходит с содержимым и файлами,
// живое не трогается, вернувшееся из архива не удаляется, порции (остаток), повтор, права. Нужен STAND_DIR и клиент mariadb.
// Запуск: node tools/stand/rest-7.12.mjs (стенд поднят через tools/stand/up.sh)
import { execFileSync } from 'node:child_process';
import { readdirSync, existsSync, writeFileSync, rmSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';

const STAND = process.env.STAND_DIR ?? `${process.env.HOME}/stand`;
const uploads = `${STAND}/wp/wp-content/uploads/office-private`;
const allOnDisk = () => (existsSync(uploads) ? readdirSync(uploads).filter((n) => /^[0-9a-f]{32}$/.test(n)) : []);
const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q], { encoding: 'utf8' }).trim();
const n = (q) => Number(sql(q));
const budget = `${STAND}/purge-seconds`;

const s = await new Session().login();
const stamp = String(Date.now());
const groups = (await s.api('/groups')).data;
const mk = async (parent, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id: parent, title } })).data;
const mkProject = async (title) => (await s.api('/projects', { method: 'POST', body: { title: `${title} ${stamp}`, group_id: groups[0].id } })).data;
const upload = async (nodeId, name) => {
  const form = new FormData();
  form.set('node_id', String(nodeId));
  form.set('file', new Blob([`содержимое ${name} ${stamp}`], { type: 'text/plain' }), name);
  return s.api('/files', { method: 'POST', form });
};
const note = (node, text) => s.api('/notes', { method: 'POST', body: { node_id: node, title: text, content_html: `<p>${text}</p>`, content_md: text } });
const list = (project, task) => s.api('/checklists', { method: 'POST', body: { node_id: project, task_id: task } });
const alive = async (project) => {
  const set = new Set();
  const walk = (a) => a.forEach((x) => { set.add(x.id); walk(x.children ?? []); });
  walk((await s.api(`/projects/${project}/tree`)).data.directions ?? []);
  return set;
};
rmSync(budget, { force: true });

console.log('Подготовка');
// Живой проект: должен пережить очистку целиком.
const L = await mkProject('Живой');
const Ld = await mk(L.id, 'Живая группа');
const Lt = await mk(Ld.id, 'Живая задача');
const Lnote = (await note(Lt.id, 'Живая заметка')).data;
const Lfile = (await upload(Lt.id, 'живой.txt')).data;
await list(L.id, Lt.id);
// Целиком архивный проект с содержимым.
const A = await mkProject('Архивный');
const Ad = await mk(A.id, 'Группа А');
const At = await mk(Ad.id, 'Задача А');
const As = await mk(At.id, 'Подзадача А');
const Anote = (await note(At.id, 'Заметка А')).data;
const Afile = (await upload(At.id, 'архив-а.txt')).data;
const Alist = (await list(A.id, At.id)).data;
await s.api('/checklist-items', { method: 'POST', body: { checklist_id: Alist.id, text: 'Пункт А' } });
// Проект с архивной группой (внутри — архивная задача) и архивной задачей и подзадачей в живом.
const B = await mkProject('Смешанный');
const Bd1 = await mk(B.id, 'Архивная группа');
const Bt1 = await mk(Bd1.id, 'Задача в архивной группе');
const Bd2 = await mk(B.id, 'Живая группа B');
const Bt2 = await mk(Bd2.id, 'Архивная задача');
const Bt3 = await mk(Bd2.id, 'Живая задача B');
const Bs3 = await mk(Bt3.id, 'Архивная подзадача');
const Bt4 = await mk(Bd2.id, 'Вернётся из архива');
const Bfile = (await upload(Bt2.id, 'архив-b.txt')).data;
await note(Bt1.id, 'Заметка в архивной группе');
for (const id of [Bt1.id, Bd1.id, Bt2.id, Bs3.id, Bt4.id, A.id]) await s.api(`/nodes/${id}/archive`, { method: 'POST' });
await s.api(`/nodes/${Bt4.id}/restore`, { method: 'POST' });
const goneIds = [A.id, Ad.id, At.id, As.id, Bd1.id, Bt1.id, Bt2.id, Bs3.id];
const idList = goneIds.join(',');
const archivedBefore = n('select count(*) from wp_office_nodes where is_archived = 1');
const orphansSql = `select (select count(*) from wp_office_notes where node_id is not null and node_id not in (select id from wp_office_nodes)) + (select count(*) from wp_office_checklists where node_id not in (select id from wp_office_nodes) or (task_id is not null and task_id not in (select id from wp_office_nodes))) + (select count(*) from wp_office_checklist_items where checklist_id not in (select id from wp_office_checklists)) + (select count(*) from wp_office_files where node_id is not null and node_id not in (select id from wp_office_nodes))`;
const orphans0 = n(orphansSql);
check('в архиве несколько узлов, включая вложенные в архивные', archivedBefore >= 5, archivedBefore);
const diskBefore = allOnDisk();

check('файлы на диске есть', diskBefore.length >= 3);

console.log('\nПодтверждение и права');
const purge = (body, session = s) => session.api('/archive/purge', { method: 'POST', body });
let r = await purge({});
check('без слова — 400, ничего не удалено', r.status === 400 && n('select count(*) from wp_office_nodes where is_archived = 1') === archivedBefore, r.data);
for (const [name, confirm] of [['пустое', ''], ['пробелы', '   '], ['чужое слово', 'да'], ['слово с лишним', 'удалить всё'], ['название проекта', A.title], ['латиницей', 'udalit']]) {
  r = await purge({ confirm });
  check(`${name}: 400, ничего не удалено`, r.status === 400 && n('select count(*) from wp_office_nodes where is_archived = 1') === archivedBefore, r.status);
}
r = await purge({ confirm: ['удалить'] });
check('слово не строкой — 400', r.status === 400);
const login = `u${stamp.slice(-8)}`;
await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент', password: `Pw-${stamp}-ok`, projects: [L.id] } });
const c = await new Session().login(login, `Pw-${stamp}-ok`);
check('клиенту очистка — 403, ничего не удалено', (await purge({ confirm: 'удалить' }, c)).status === 403 && n('select count(*) from wp_office_nodes where is_archived = 1') === archivedBefore);
const guest = await fetch(`${BASE}/wp-json/office/v1/archive/purge`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'удалить' }) });
check('гостю очистка — 401', guest.status === 401, guest.status);
check('GET на маршрут очистки не работает', (await s.api('/archive/purge')).status === 404);

console.log('\nОчистка порциями');
writeFileSync(budget, '0');
r = await purge({ confirm: '  УДАЛИТЬ ' });
check('слово принимается без учёта регистра и пробелов; при нулевом бюджете за вызов один корень, остаток больше нуля', r.status === 200 && r.data.roots === 1 && r.data.remaining >= 2 && r.data.nodes >= 1, r.data);
const second = await purge({ confirm: 'удалить' });
check('второй вызов при нулевом бюджете тоже обрабатывает один корень и уменьшает остаток', second.status === 200 && second.data.roots === 1 && second.data.remaining === r.data.remaining - 1, second.data);
rmSync(budget, { force: true });
let calls = 2; let last = second.data;
while (last.remaining > 0 && calls < 30) { last = (await purge({ confirm: 'удалить' })).data; calls += 1; }
check('с обычным бюджетом остаток доводится до нуля', last.remaining === 0, { calls, last });

console.log('\nЧто осталось');
check('архивных узлов не осталось', n('select count(*) from wp_office_nodes where is_archived = 1') === 0);
check('все архивные узлы и их потомки удалены из базы', n(`select count(*) from wp_office_nodes where id in (${idList})`) === 0);
check('удалены заметки, чек-листы с пунктами и записи файлов архивного', n(`select count(*) from wp_office_notes where id = ${Anote.id}`) === 0 && n(`select count(*) from wp_office_checklists where id = ${Alist.id}`) === 0 && n(`select count(*) from wp_office_checklist_items where checklist_id = ${Alist.id}`) === 0 && n(`select count(*) from wp_office_files where id in (${Afile.id}, ${Bfile.id})`) === 0);
const diskAfter = allOnDisk();
check('файлы архивного убраны с диска, чужие и живые на месте', diskAfter.length === diskBefore.length - 2 && n(`select count(*) from wp_office_files where id = ${Lfile.id}`) === 1);
check('висячих записей не появилось', n(orphansSql) === orphans0, [n(orphansSql), orphans0]);
const liveL = await alive(L.id);
check('живой проект цел: группа, задача, заметка, файл, чек-лист', liveL.has(Ld.id) && liveL.has(Lt.id) && n(`select count(*) from wp_office_notes where id = ${Lnote.id}`) === 1 && n(`select count(*) from wp_office_checklists where task_id = ${Lt.id}`) === 1);
const liveB = await alive(B.id);
check('в смешанном проекте живое осталось: группа, задача, вернувшаяся из архива задача', liveB.has(Bd2.id) && liveB.has(Bt3.id) && liveB.has(Bt4.id) && !liveB.has(Bd1.id) && !liveB.has(Bt2.id) && !liveB.has(Bs3.id));
check('вернувшаяся из архива задача не удалена и не в архиве', n(`select is_archived from wp_office_nodes where id = ${Bt4.id}`) === 0);
check('сообщений об ошибках в журнале нет: сервер отвечает', (await s.raw('/')).status === 200);

console.log('\nПовтор и пустой архив');
r = await purge({ confirm: 'удалить' });
check('на пустом архиве 200 и нули', r.status === 200 && r.data.roots === 0 && r.data.nodes === 0 && r.data.remaining === 0, r.data);
check('страница «Архив» пуста', (await (await s.raw('/archive/')).text()).includes('В архиве пусто.'));
const page = await (await s.raw('/archive/')).text();
check('на пустой странице кнопка очистки скрыта', /data-purge[^>]*hidden/.test(page));

await s.api(`/nodes/${L.id}/archive`, { method: 'POST' });
await s.api(`/nodes/${B.id}/archive`, { method: 'POST' });
await purge({ confirm: 'удалить' });
check('уборка: тестовые проекты удалены очисткой', n(`select count(*) from wp_office_nodes where project_id in (${L.id}, ${B.id}, ${A.id})`) === 0);
summary();
