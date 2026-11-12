// Сценарий живых запросов шага 3.3: заметки, очистка HTML, 409, версии, чек-листы, файлы.
// Запуск: node tools/stand/rest-3.3.mjs (стенд поднят через tools/stand/up.sh)
import { readdirSync, existsSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';

const STAND = process.env.STAND_DIR ?? '/home/claude/stand';
const uploads = `${STAND}/wp/wp-content/uploads/office-private`;
const allOnDisk = () => (existsSync(uploads) ? readdirSync(uploads).filter((n) => /^[0-9a-f]{32}$/.test(n)) : []);
const baseline = new Set(allOnDisk());
const onDisk = () => allOnDisk().filter((n) => !baseline.has(n));

const s = await new Session().login();
const stamp = Date.now();

const groups = (await s.api('/groups')).data;
const project = (await s.api('/projects', { method: 'POST', body: { title: `Сценарий 3.3 ${stamp}`, group_id: groups[0].id } })).data;
const dir = project.directions[0].id;
const task = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir, title: 'Задача с заметками' } })).data;
const sub = (await s.api('/nodes', { method: 'POST', body: { parent_id: task.id, title: 'Подзадача' } })).data;

console.log('\nЗаметки: создание и очистка');
const dirty = '<p onclick="x()">Привет <strong>мир</strong><script>alert(1)</script></p><a href="javascript:alert(1)">плохая</a> <a href="https://example.com/a?b=1&c=2">внешняя</a><img src="https://evil.example/x.png" alt="чужая"><img src="/file/1-abc/x.png"><iframe src="//x"></iframe><div data-type="prompt" data-title="Мой промт" class="x" style="color:red"><pre>строка 1\n  строка 2</pre></div><table><thead><tr><th colspan="2">A</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table><details><summary>Заголовок</summary><div data-type="detailsContent"><p>внутри</p></div></details><h1>h1</h1><h3>h3</h3><mark>выд</mark> <s>зачёркнуто</s>';
let r = await s.api('/notes', { method: 'POST', body: { node_id: task.id, title: '  Первая   заметка ', content_html: dirty, content_md: '**md**' } });
check('создание 201', r.status === 201, r);
const n1 = r.data;
check('заголовок нормализован', n1.title === 'Первая заметка', n1.title);
check('script вырезан вместе с содержимым-кодом', !/<script|alert\(1\)<\/script>|onclick/.test(n1.html), n1.html);
check('javascript: убран из ссылки', !/javascript:/i.test(n1.html), n1.html);
check('iframe вырезан', !/iframe/.test(n1.html));
check('чужая картинка и битый адрес файла вырезаны', !/<img/.test(n1.html), n1.html);
check('h1 не пропущен как заголовок', !/<h1/.test(n1.html));
check('h3, mark, s, table, details остались', ['<h3>', '<mark>', '<s>', '<table>', '<details>', '<summary>'].every((t) => n1.html.includes(t)), n1.html);
check('colspan сохранён', n1.html.includes('colspan="2"'));
check('промт: чистые атрибуты и переносы', n1.html.includes('<div data-type="prompt" data-title="Мой промт"><pre>строка 1\n  строка 2</pre></div>'), n1.html);
check('тело details без лишних атрибутов', n1.html.includes('<div data-type="detailsContent">'));
check('показ: внешняя ссылка с rel и target', /<a href="https:\/\/example.com\/a\?b=1&#038;c=2" target="_blank" rel="noopener noreferrer">|<a href="https:\/\/example.com\/a\?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">/.test(n1.view), n1.view);
check('показ: таблица в обёртке', n1.view.includes('<div class="table-wrap"><table>'));
check('показ: у промта шапка с кнопкой копирования', n1.view.includes('class="prompt__copy"') && n1.view.includes('class="prompt__bar"'));
check('показ: тело сворачиваемого блока', n1.view.includes('class="details-body"'));
check('закреп по умолчанию выключен', n1.pinned === false);

r = await s.api('/notes', { method: 'POST', body: { node_id: task.id, content_html: '<p></p>' } });
check('пустая заметка → 400', r.status === 400, r);
r = await s.api('/notes', { method: 'POST', body: { node_id: dir, content_html: '<p>x</p>' } });
check('заметка у направления → 400', r.status === 400, r);
r = await s.api('/notes', { method: 'POST', body: { node_id: 999999, content_html: '<p>x</p>' } });
check('заметка у несуществующего узла → 404', r.status === 404, r);

console.log('\nЗащита от затирания (409) и версии');
const v0 = n1.updated_at;
await new Promise((res) => setTimeout(res, 1100));
r = await s.api(`/notes/${n1.id}`, { method: 'PATCH', body: { updated_at: v0, content_html: '<p>Правка с телефона</p>', content_md: 'Правка с телефона' } });
check('правка с актуальной версией', r.status === 200 && r.data.html === '<p>Правка с телефона</p>', r);
const v1 = r.data.updated_at;
check('updated_at сдвинулся', v1 > v0, [v0, v1]);
r = await s.api(`/notes/${n1.id}`, { method: 'PATCH', body: { updated_at: v0, content_html: '<p>Правка с компьютера</p>' } });
check('устаревшая версия → 409', r.status === 409 && r.data.code === 'office_conflict', r);
check('в 409 приходит текущая версия', r.data?.data?.current?.html === '<p>Правка с телефона</p>' && r.data.data.current.updated_at === v1, r.data);
r = await s.api(`/notes/${n1.id}`, { method: 'PATCH', body: { content_html: '<p>без версии</p>' } });
check('правка без updated_at → 400', r.status === 400, r);
await new Promise((res) => setTimeout(res, 1100));
r = await s.api(`/notes/${n1.id}`, { method: 'PATCH', body: { updated_at: v1, content_html: '<p>Моя версия поверх</p>', content_md: 'Моя версия поверх' } });
check('после выбора «оставить мою» (версия с сервера) сохраняется', r.status === 200, r);
let revs = (await s.api(`/notes/${n1.id}/revisions`)).data;
check('версии сохранены: 2 (оригинал и телефон)', revs.length === 2 && revs[0].html === '<p>Правка с телефона</p>', revs.map((x) => x.excerpt));

r = await s.api(`/notes/${n1.id}`, { method: 'PATCH', body: { is_pinned: true } });
check('закрепление без версии', r.status === 200 && r.data.pinned === true, r);
check('закреп не меняет updated_at', r.data.updated_at > v1 && r.data.updated_at === (await s.api(`/notes/${n1.id}`)).data.updated_at);
const afterEdit = (await s.api(`/notes/${n1.id}`)).data.updated_at;
r = await s.api(`/notes/${n1.id}`, { method: 'PATCH', body: { is_pinned: false } });
check('открепление не трогает updated_at', r.data.updated_at === afterEdit, [r.data.updated_at, afterEdit]);

for (let i = 0; i < 12; i += 1) {
  const cur = (await s.api(`/notes/${n1.id}`)).data;
  await new Promise((res) => setTimeout(res, 20));
  r = await s.api(`/notes/${n1.id}`, { method: 'PATCH', body: { updated_at: cur.updated_at, content_html: `<p>версия ${i}</p>` } });
}
revs = (await s.api(`/notes/${n1.id}/revisions`)).data;
check('хранится не больше 10 версий', revs.length === 10, revs.length);

console.log('\nЗаметки проекта и закреп');
r = await s.api('/notes', { method: 'POST', body: { node_id: project.id, content_html: '<p>Заметка проекта</p>', content_md: 'Заметка проекта' } });
check('заметка проекта создаётся', r.status === 201 && r.data.title === null, r);
const pn = r.data;
r = await s.api(`/notes/${pn.id}`, { method: 'PATCH', body: { is_pinned: true } });
check('заметку проекта закрепить нельзя → 400', r.status === 400, r);
r = await s.api(`/nodes/${project.id}/notes`);
check('GET заметок проекта', r.status === 200 && r.data.length === 1, r);
r = await s.api('/notes', { method: 'POST', body: { node_id: sub.id, title: 'Для подзадачи', content_html: '<p>x</p>' } });
check('заметка у подзадачи', r.status === 201, r);
const nSub = r.data;

console.log('\nЧек-листы');
r = await s.api('/checklists', { method: 'POST', body: { node_id: task.id } });
check('чек-лист создаётся с названием по умолчанию', r.status === 201 && r.data.title === 'Чек-лист' && r.data.items.length === 0, r);
const cl = r.data;
r = await s.api('/checklists', { method: 'POST', body: { node_id: dir } });
check('чек-лист у направления → 400', r.status === 400, r);
const items = [];
for (const text of ['Первый', 'Второй', 'Третий']) {
  r = await s.api('/checklist-items', { method: 'POST', body: { checklist_id: cl.id, text } });
  items.push(r.data);
}
check('три пункта', items.every((i) => i?.id) && items[2].position === 3, items);
r = await s.api(`/checklist-items/${items[0].id}`, { method: 'PATCH', body: { done: true } });
check('отметка пункта, done_at проставлен', r.status === 200 && r.data.done === true && r.data.done_at, r);
r = await s.api(`/checklist-items/${items[1].id}`, { method: 'PATCH', body: { note_id: n1.id } });
check('ссылка на заметку этой же задачи', r.status === 200 && r.data.note_id === n1.id, r);
check('в пункте есть название заметки', r.data.note_title === 'Первая заметка', r.data);
r = await s.api(`/checklist-items/${items[2].id}`, { method: 'PATCH', body: { note_id: nSub.id } });
check('ссылка на чужую заметку → 400', r.status === 400, r);
r = await s.api('/checklist-items/reorder', { method: 'POST', body: { checklist_id: cl.id, ids: [items[2].id, items[0].id, items[1].id] } });
check('порядок пунктов', r.status === 200 && r.data.items.map((i) => i.id).join() === [items[2].id, items[0].id, items[1].id].join(), r.data);
r = await s.api('/checklist-items/reorder', { method: 'POST', body: { checklist_id: cl.id, ids: [items[2].id] } });
check('неполный список порядка → 409', r.status === 409, r);

r = await s.api(`/nodes/${task.id}`, { method: 'PATCH', body: { status: 'in_progress' } });
r = await s.api(`/projects/${project.id}/checklists`);
check('колонка проекта: задача с незавершёнными пунктами', r.status === 200 && r.data.length === 1 && r.data[0].done === 1 && r.data[0].total === 3, r.data);
check('в колонке путь «направление»', r.data[0].path.join('/') === project.directions[0].title, r.data[0].path);
r = await s.api('/checklists/active');
check('главная: задача «В работе» в своём проекте', r.status === 200 && r.data.some((g) => g.project.id === project.id && g.tasks[0].id === task.id), r.data);
r = await s.api(`/nodes/${task.id}`, { method: 'PATCH', body: { status: 'paused' } });
r = await s.api('/checklists/active');
check('на паузе в «Главной» не показывается', !r.data.some((g) => g.project.id === project.id), r.data);
r = await s.api(`/projects/${project.id}/tree`);
const treeTask = r.data.directions[0].children.find((t) => t.id === task.id);
check('дерево: прогресс чек-листа 1/3', treeTask.checklist.done === 1 && treeTask.checklist.total === 3, treeTask.checklist);

r = await s.api('/checklists', { method: 'POST', body: { node_id: task.id, title: 'Второй список' } });
check('второй чек-лист', r.status === 201);
const cl2 = r.data;
r = await s.api(`/checklists/${cl2.id}`, { method: 'PATCH', body: { title: 'Переименован' } });
check('переименование чек-листа', r.status === 200 && r.data.title === 'Переименован', r);
r = await s.api(`/checklists/${cl2.id}`, { method: 'DELETE' });
check('удаление чек-листа', r.status === 200 && r.data.deleted === true, r);

console.log('\nФайлы');
const upload = async (name, type, bytes, nodeId = task.id) => {
  const form = new FormData();
  form.set('node_id', String(nodeId));
  form.set('file', new Blob([bytes], { type }), name);
  return s.api('/files', { method: 'POST', form });
};
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
r = await upload('картинка.png', 'image/png', png);
check('загрузка PNG', r.status === 201 && r.data.is_image === true && r.data.mime === 'image/png', r);
const fImg = r.data;
check('адрес /file/{id}-{токен}/имя', /^\/file\/\d+-[0-9a-f]{32}\/%D0%BA/.test(fImg.url), fImg.url);
r = await upload('docs.html', 'text/html', '<script>alert(1)</script>');
check('html загружается как обычный файл', r.status === 201 && r.data.is_image === false, r);
const fHtml = r.data;
r = await upload('logo.svg', 'image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
check('svg не считается картинкой', r.status === 201 && r.data.is_image === false, r);
const fSvg = r.data;
r = await upload('fake.png', 'image/png', 'это не картинка');
check('текст под видом png — не картинка', r.status === 201 && r.data.is_image === false, r);
const fFake = r.data;
r = await upload('пустой.txt', 'text/plain', '');
check('пустой файл → 400', r.status === 400, r);
r = await upload('x.txt', 'text/plain', 'x', dir);
check('файл у направления → 400', r.status === 400, r);
check('файлы на диске под токенами без расширений', onDisk().length === 4, onDisk());

const got = async (f, init) => s.raw(f.url, init);
let g = await got(fImg);
check('картинка отдаётся inline', g.status === 200 && /^inline/.test(g.headers.get('content-disposition')) && g.headers.get('content-type') === 'image/png', [g.status, g.headers.get('content-disposition')]);
check('nosniff и CSP на картинке', g.headers.get('x-content-type-options') === 'nosniff' && /sandbox/.test(g.headers.get('content-security-policy') ?? ''));
g = await got(fHtml);
check('html отдаётся вложением как octet-stream', /^attachment/.test(g.headers.get('content-disposition')) && g.headers.get('content-type') === 'application/octet-stream', [g.headers.get('content-disposition'), g.headers.get('content-type')]);
g = await got(fSvg);
check('svg только вложением', /^attachment/.test(g.headers.get('content-disposition')) && g.headers.get('content-type') === 'application/octet-stream');
g = await got(fFake);
check('поддельный png только вложением', /^attachment/.test(g.headers.get('content-disposition')));
g = await s.raw(fImg.url.replace(/-[0-9a-f]{32}/, '-' + '0'.repeat(32)));
check('неверный токен → 404', g.status === 404, g.status);
g = await fetch(BASE + fImg.url, { redirect: 'manual' });
check('гость уходит на вход', g.status === 302 && /wp-login/.test(g.headers.get('location') ?? ''), [g.status, g.headers.get('location')]);
g = await s.raw(fImg.url, { headers: { 'If-None-Match': `"${fImg.id}-${fImg.url.split('/')[2].split('-')[1]}"` } });
check('условный запрос → 304', g.status === 304, g.status);
g = await fetch(`${BASE}/wp-content/uploads/office-private/${onDisk()[0]}`);
console.log(`  info прямой адрес файла на встроенном PHP-сервере: ${g.status} (закрытость проверяется на Apache, см. check-apache)`);

console.log('\nКартинка в заметке и привязка файла');
const imgTag = `<img src="${fImg.url}" alt="Первый экран">`;
r = await s.api('/notes', { method: 'POST', body: { node_id: task.id, title: 'С картинкой', content_html: `<p>Смотри</p>${imgTag}` } });
check('картинка с адресом файла проходит очистку', r.status === 201 && r.data.html.includes(`src="${fImg.url}"`) && r.data.view.includes('loading="lazy"'), r.data);
const nImg = r.data;
let list = (await s.api(`/nodes/${task.id}/files`)).data;
check('у файла выставлен note_id и название заметки', list.find((f) => f.id === fImg.id)?.note_id === nImg.id && list.find((f) => f.id === fImg.id)?.note_title === 'С картинкой', list);
await new Promise((res) => setTimeout(res, 1100));
r = await s.api(`/notes/${nImg.id}`, { method: 'PATCH', body: { updated_at: nImg.updated_at, content_html: '<p>Без картинки</p>' } });
list = (await s.api(`/nodes/${task.id}/files`)).data;
check('картинку убрали из текста — пометка «в заметке» снята', list.find((f) => f.id === fImg.id)?.note_id === null, list);

console.log('\nУдаление');
r = await s.api(`/notes/${nImg.id}`, { method: 'DELETE' });
check('удаление заметки', r.status === 200, r);
r = await s.api(`/notes/${n1.id}`, { method: 'DELETE' });
const left = (await s.api(`/checklist-items/${items[1].id}`, { method: 'PATCH', body: { text: 'Второй' } })).data;
check('после удаления заметки ссылка пункта обнулена', left.note_id === null, left);
r = await s.api(`/notes/${n1.id}/revisions`);
check('версии удалённой заметки недоступны', r.status === 404, r.status);
r = await s.api(`/files/${fHtml.id}`, { method: 'DELETE' });
check('удаление файла', r.status === 200, r);
check('файл удалён с диска', onDisk().length === 3, onDisk());

r = await s.api(`/nodes/${project.id}/archive`, { method: 'POST' });
r = await s.api(`/notes`, { method: 'POST', body: { node_id: task.id, content_html: '<p>x</p>' } });
check('в архивный проект заметку не добавить → 409', r.status === 409, r);
r = await s.api(`/nodes/${project.id}`, { method: 'DELETE', body: { confirm: project.title } });
check('удаление проекта', r.status === 200, r);
check('каскад убрал файлы с диска', onDisk().length === 0, onDisk());
const tables = ['notes', 'note_revisions', 'checklists', 'checklist_items', 'files'];
console.log(`  info таблицы после каскада проверяются по базе: ${tables.join(', ')}`);

console.log('\nНастройки: проверка каталога файлов');
r = await s.api('/settings/files-check', { method: 'POST' });
check('проверка каталога отвечает', r.status === 200 && ['open', 'closed', 'unknown'].includes(r.data.state), r);
console.log(`  info состояние на стенде: ${r.data?.state} (${r.data?.status})`);

summary();
