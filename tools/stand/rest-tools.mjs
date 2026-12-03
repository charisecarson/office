// Страницы-инструменты (серия «Страницы-инструменты», шаг 3): реестр и включение в проекте, значения (запись, очистка, кто и когда,
// пределы), выгрузка и импорт Markdown (предпросмотр, без затирания, «Заменить», ошибки), архив, удаление проекта, права, схема 27.
// Нужен стенд с OFFICE_DEV_TOOLS (up.sh ставит) и клиент mariadb на порту 3307. Запуск: node tools/stand/rest-tools.mjs
import { execFileSync } from 'node:child_process';
import { Session, BASE, check, summary } from './client.mjs';

const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q]).toString().trim();
const s = await new Session().login();
const stamp = String(Date.now());
const word = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const groups = (await s.api('/groups')).data;
const mk = async (title) => (await s.api('/projects', { method: 'POST', body: { title, group_id: groups[0].id } })).data;
const proj = await mk(`Страницы ${word}`);
const other = await mk(`Другой ${word}`);
const P = `/projects/${proj.id}/tools`;
const D = `${P}/dev-sample`;

console.log('Схема');
check('схема не ниже 27', Number(sql("select option_value from wp_options where option_name = 'office_db_version'")) >= 27);
check('таблицы tool_pages и tool_values есть', sql("show tables like 'wp_office_tool_%'").split('\n').sort().join(',') === 'wp_office_tool_pages,wp_office_tool_values');
check('ключ поля уникален в странице', /UNIQUE KEY `page_field` \(`page_id`,`field_key`\)/.test(sql('show create table wp_office_tool_values')));

console.log('Реестр и включение');
let r = await s.api(P);
check('список страниц: «Пустышка» из реестра разработки, выключена', r.status === 200 && r.data.length >= 1 && r.data.some((p) => p.key === 'dev-sample' && p.enabled === false && p.title === 'Пустышка'), r.data);
r = await s.api(`${D}/values`);
check('выключенная страница: значения 404', r.status === 404, r.data);
r = await s.api(`${P}/nope`, { method: 'PATCH', body: { enabled: true } });
check('страница не из реестра: 404', r.status === 404, r.data);
r = await s.api(`${P}/Bad_Key`, { method: 'PATCH', body: { enabled: true } });
check('ключ не по шаблону: маршрута нет (404)', r.status === 404, r.status);
r = await s.api(D, { method: 'PATCH', body: { enabled: true } });
check('включение: 200, enabled', r.status === 200 && r.data.enabled === true, r.data);
r = await s.api(D, { method: 'PATCH', body: { enabled: true } });
check('повторное включение не дублирует строку', r.status === 200 && sql(`select count(*) from wp_office_tool_pages where project_id = ${proj.id}`) === '1');
r = await s.api(`/projects/${other.id}/tools/dev-sample/values`);
check('в другом проекте страница не включена (привязка к проекту)', r.status === 404, r.data);
r = await s.api(`/projects/999999/tools`);
check('несуществующий проект: 404', r.status === 404, r.data);
const task = (await s.api('/nodes', { method: 'POST', body: { parent_id: (await s.api(`/projects/${proj.id}/tree`)).data[0]?.id ?? proj.id, title: 'Задача' } })).data;
if (task?.id) {
  r = await s.api(`/projects/${task.id}/tools`);
  check('задача вместо проекта: 404', r.status === 404, r.data);
}

console.log('Значения');
r = await s.api(`${D}/values`);
check('пусто', r.status === 200 && Object.keys(r.data.values).length === 0, r.data);
r = await s.api(`${D}/values`, { method: 'PATCH', body: { values: { 'row.a.title': `  Строка\tА ${word}  `, 'row.a.done': '1', 'row.a.note': `Перенос\r\nстроки ‮и\u0007 <script>x</script> ${word}` } } });
check('запись: 200, в ответе значения и кто/когда', r.status === 200 && r.data.values['row.a.done'] === '1' && r.data.meta['row.a.done'].by === 'admin' && /Z$/.test(r.data.meta['row.a.done'].at), r.data);
check('название: одной строкой, пробелы схлопнуты', r.data.values['row.a.title'] === `Строка А ${word}`, r.data.values);
check('заметка: управляющие и невидимые убраны, перенос строки остался, HTML хранится как текст', r.data.values['row.a.note'] === `Перенос\nстроки и <script>x</script> ${word}`, r.data.values['row.a.note']);
const row = sql(`select project_id, updated_by, updated_at is not null from wp_office_tool_values where field_key = 'row.a.done' and page_id = (select id from wp_office_tool_pages where project_id = ${proj.id})`);
check('в таблице: проект, кто изменил, когда', row.split('\t')[0] === String(proj.id) && Number(row.split('\t')[1]) > 0 && row.split('\t')[2] === '1', row);
const at1 = r.data.meta['row.a.done'].at;
await new Promise((res) => setTimeout(res, 1100));
r = await s.api(`${D}/values`, { method: 'PATCH', body: { values: { 'row.a.done': '1' } } });
check('то же значение: не пишется, время не меняется', r.status === 200 && Object.keys(r.data.values).length === 0 && (await s.api(`${D}/values`)).data.meta['row.a.done'].at === at1, r.data);
r = await s.api(`${D}/values`, { method: 'PATCH', body: { values: { 'row.a.done': null } } });
check('null удаляет поле', r.status === 200 && r.data.values['row.a.done'] === null && !('row.a.done' in (await s.api(`${D}/values`)).data.values), r.data);
r = await s.api(`${D}/values`, { method: 'PATCH', body: { values: { 'row.a.done': 'yes' } } });
check('проверка страницы: отметка только «1» — 400', r.status === 400 && r.data.code === 'office_tool_value', r.data);
r = await s.api(`${D}/values`, { method: 'PATCH', body: { values: { 'row.a.title': '' } } });
check('проверка страницы: пустое название — 400', r.status === 400, r.data);
r = await s.api(`${D}/values`, { method: 'PATCH', body: { values: { 'other.key': 'x' } } });
check('ключ не этой страницы — 400', r.status === 400 && r.data.code === 'office_tool_key', r.data);
r = await s.api(`${D}/values`, { method: 'PATCH', body: { values: { 'row.A.title': 'x' } } });
check('ключ с заглавной — 400', r.status === 400 && r.data.code === 'office_tool_key', r.data);
for (const key of ['row.a.done\n', 'row.a.title\n', 'row.a.note\n', 'row.a.link\n', 'row.a.done\r\n', '\nrow.a.done']) {
  r = await s.api(`${D}/values`, { method: 'PATCH', body: { values: { [key]: '1' } } });
  check(`ключ ${JSON.stringify(key)} с переводом строки — 400`, r.status === 400 && r.data.code === 'office_tool_key', r.data);
}
r = await s.api(`${D}/values`, { method: 'PATCH', body: { values: { 'row.a.done\n': 'любой текст на сто знаков', 'row.zz.note': 'должно не записаться' } } });
check('ключ с переводом строки в пачке: отклонена вся пачка', r.status === 400 && !('row.zz.note' in (await s.api(`${D}/values`)).data.values), r.data);
check('в таблице нет ключей с переводом строки', sql("select count(*) from wp_office_tool_values where field_key like '%\\n%'") === '0');
r = await s.api(`${D}/import`, { method: 'POST', body: { markdown: '- row.q.done\n: 1\n- row.q.title : x' } });
check('импорт: ключ с переводом строки не создаёт полей', r.status === 200 && r.data.add === 0, r.data);

const linkId = (await s.api(`${D}/values`)).data.values['row.a.title'] ? 'a' : 'a';
for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'data:text/html,x', 'vbscript:x', 'tg://resolve?domain=x', '//example.com', 'example.com', 'https://user:pw@example.com', 'https://example.com/"onmouseover="x', 'https://example.com/<b>']) {
  r = await s.api(`${D}/values`, { method: 'PATCH', body: { values: { [`row.${linkId}.link`]: bad } } });
  check(`ссылка ${JSON.stringify(bad)} — 400`, r.status === 400 && r.data.code === 'office_tool_url', r.data);
}
r = await s.api(`${D}/import`, { method: 'POST', body: { markdown: `- row.${linkId}.link: javascript:alert(1)\n- row.k.title: К` } });
check('импорт: javascript: в ссылке — ошибка, запись запрещена', r.status === 200 && r.data.blocked && r.data.errors.length === 1, r.data);
for (const good of ['https://example.com/a?b=1', 'http://example.com', 'https://t.me/name', 'mailto:a@example.com']) {
  r = await s.api(`${D}/values`, { method: 'PATCH', body: { values: { [`row.${linkId}.link`]: good } } });
  check(`ссылка ${good} — 200`, r.status === 200 && r.data.values[`row.${linkId}.link`] === good, r.data);
}
await s.api(`${D}/values`, { method: 'PATCH', body: { values: { [`row.${linkId}.link`]: null } } });
const evil = '<img src=x onerror="window.__xss=1"> <script>alert(1)</script>';
r = await s.api(`${D}/values`, { method: 'PATCH', body: { values: { 'row.x1.title': evil, 'row.x1.note': evil } } });
check('<img onerror> и <script> в тексте хранятся как текст', r.status === 200 && r.data.values['row.x1.title'] === evil && r.data.values['row.x1.note'] === evil, r.data);
await s.api(`${D}/values`, { method: 'PATCH', body: { values: { 'row.x1.title': null, 'row.x1.note': null } } });

const activity = () => sql(`select activity_at from wp_office_nodes where id = ${proj.id}`);
const act0 = activity();
await new Promise((res) => setTimeout(res, 1200));
await s.api(`${D}/values`, { method: 'PATCH', body: { values: { 'row.act.title': 'Активность', 'row.act.done': '1' } } });
await s.api(`${D}/import`, { method: 'POST', body: { markdown: '- row.act2.title: Из импорта', apply: true } });
await s.api(`${D}/values`, { method: 'PATCH', body: { values: { 'row.act.title': null, 'row.act.done': null, 'row.act2.title': null } } });
check('запись, импорт и удаление не двигают активность проекта (клиент не видит «Изменено» по скрытой странице)', activity() === act0, [act0, activity()]);

r = await s.api(`${D}/values`, { method: 'PATCH', body: { values: { 'row.b.title': 'Б', 'row.b.note': 'н'.repeat(2001) } } });
check('слишком длинное значение — 400, и ничего из пачки не записано', r.status === 400 && !('row.b.title' in (await s.api(`${D}/values`)).data.values), r.data);
r = await s.api(`${D}/values`, { method: 'PATCH', body: { values: { 'row.b.title': 5 } } });
check('значение не строкой — 400', r.status === 400, r.data);
r = await s.api(`${D}/values`, { method: 'PATCH', body: { values: Object.fromEntries(Array.from({ length: 501 }, (_, i) => [`row.n${i}.done`, '1'])) } });
check('больше 500 полей за раз — 400', r.status === 400, r.status);
r = await s.api(`${D}/values`, { method: 'PATCH', body: { values: Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`row.n${i}.done`, '1'])) } });
check('500 полей за раз — 200', r.status === 200 && Object.keys(r.data.values).length === 500, r.status);
r = await s.api(`${D}/values`, { method: 'PATCH', body: { values: Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`row.n${i}.done`, null])) } });
check('и удалить их пачкой — 200', r.status === 200 && Object.keys((await s.api(`${D}/values`)).data.values).length === 2, r.status);
r = await s.api(`${D}/values`, { method: 'PATCH', body: {} });
check('без values — 400', r.status === 400, r.status);

console.log('Выгрузка');
r = await s.api(`${D}/export`);
check('Markdown: заголовок и поля, имя файла', r.status === 200 && r.data.markdown.startsWith(`# Пустышка: Страницы ${word}`) && r.data.markdown.includes(`- row.a.title: Строка А ${word}`) && r.data.markdown.includes('- row.a.note: Перенос\\nстроки') && /^dev-sample-\d+-\d{4}-\d{2}-\d{2}\.md$/.test(r.data.filename), r.data);
const exported = r.data.markdown;

console.log('Импорт');
r = await s.api(`${D}/import`, { method: 'POST', body: { markdown: exported } });
check('своя выгрузка обратно: всё совпадает, ничего нового', r.status === 200 && r.data.add === 0 && r.data.change === 0 && r.data.same === 2 && !r.data.blocked, r.data);
const md = `# Заголовок\n\nПросто текст\n- row.a.title: Новое название\n- row.c.title: Строка В\n- row.c.done: 1\n- row.c.done: 1\n- row.a.note: Перенос\\nстроки и <script>x</script> ${word}`;
r = await s.api(`${D}/import`, { method: 'POST', body: { markdown: md } });
check('предпросмотр: 2 новых, 1 отличается, 1 совпадает, повтор — предупреждение', r.status === 200 && r.data.add === 2 && r.data.change === 1 && r.data.same === 1 && r.data.warnings.length === 1 && !r.data.blocked, r.data);
check('предпросмотр показывает старое и новое', r.data.chg_list[0]?.key === 'row.a.title' && r.data.chg_list[0].old === `Строка А ${word}` && r.data.chg_list[0].value === 'Новое название', r.data.chg_list);
check('предпросмотр ничего не пишет', !('row.c.title' in (await s.api(`${D}/values`)).data.values));
r = await s.api(`${D}/import`, { method: 'POST', body: { markdown: md, apply: true } });
check('запись без «Заменить»: добавлено 2, не тронуто 1', r.status === 200 && r.data.added === 2 && r.data.skipped === 1 && r.data.changed === 0, r.data);
let v = (await s.api(`${D}/values`)).data.values;
check('заполненное не затёрто, новое добавлено', v['row.a.title'] === `Строка А ${word}` && v['row.c.title'] === 'Строка В' && v['row.c.done'] === '1', v);
const prev = (await s.api(`${D}/import`, { method: 'POST', body: { markdown: md } })).data;
check('предпросмотр отдаёт отпечаток плана (token) и предел текста', /^[0-9a-f]{64}$/.test(prev.token) && prev.limit === 1000000, prev);
r = await s.api(`${D}/import`, { method: 'POST', body: { markdown: md, apply: true, overwrite: true } });
check('«Заменить» без отпечатка из предпросмотра — 400, значение не тронуто', r.status === 400 && r.data.code === 'office_tool_import_token' && (await s.api(`${D}/values`)).data.values['row.a.title'] === `Строка А ${word}`, r.data);
r = await s.api(`${D}/import`, { method: 'POST', body: { markdown: md, apply: true, overwrite: true, token: 'a'.repeat(64) } });
check('«Заменить» с чужим отпечатком — 409, значение не тронуто', r.status === 409 && r.data.code === 'office_tool_import_stale' && (await s.api(`${D}/values`)).data.values['row.a.title'] === `Строка А ${word}`, r.data);
const md2 = `${md}\n- row.nt.title: Новая строка`;
const prevS = (await s.api(`${D}/import`, { method: 'POST', body: { markdown: md2 } })).data;
await s.api(`${D}/values`, { method: 'PATCH', body: { values: { 'row.a.title': `Правка после предпросмотра ${word}` } } });
r = await s.api(`${D}/import`, { method: 'POST', body: { markdown: md2, apply: true, overwrite: true, token: prevS.token } });
check('данные изменились после предпросмотра — 409, правка владелицы не затёрта', r.status === 409 && r.data.code === 'office_tool_import_stale' && (await s.api(`${D}/values`)).data.values['row.a.title'] === `Правка после предпросмотра ${word}`, r.data);
check('после отказа новые ключи тоже не записаны (всё или ничего)', !('row.nt.title' in (await s.api(`${D}/values`)).data.values));
const prev2 = (await s.api(`${D}/import`, { method: 'POST', body: { markdown: md } })).data;
check('новый предпросмотр видит правку: отпечаток другой', prev2.token !== prev.token && prev2.chg_list[0].old === `Правка после предпросмотра ${word}`, prev2.chg_list);
r = await s.api(`${D}/import`, { method: 'POST', body: { markdown: md, apply: true, overwrite: true, token: prev2.token } });
check('запись с «Заменить» и верным отпечатком: заменено 1', r.status === 200 && r.data.changed === 1 && r.data.added === 0, r.data);
check('в ответе копия старых значений (.md) с именем файла', r.data.backup?.markdown.includes(`- row.a.title: Правка после предпросмотра ${word}`) && !r.data.backup.markdown.includes('row.c.title') && /^dev-sample-\d+-\d{4}-\d{2}-\d{2}-\d{6}-before-import\.md$/.test(r.data.backup.filename), r.data.backup);
check('значение заменено', (await s.api(`${D}/values`)).data.values['row.a.title'] === 'Новое название');
const backupMd = r.data.backup.markdown;
const restore = (await s.api(`${D}/import`, { method: 'POST', body: { markdown: backupMd } })).data;
r = await s.api(`${D}/import`, { method: 'POST', body: { markdown: backupMd, apply: true, overwrite: true, token: restore.token } });
check('копию можно вернуть импортом с «Заменить»', r.status === 200 && r.data.changed === 1 && (await s.api(`${D}/values`)).data.values['row.a.title'] === `Правка после предпросмотра ${word}`, r.data);
r = await s.api(`${D}/import`, { method: 'POST', body: { markdown: md, apply: true } });
check('запись без «Заменить» копии не делает', r.status === 200 && r.data.backup === null && r.data.skipped === 1, r.data);
r = await s.api(`${D}/import`, { method: 'POST', body: { markdown: '- row.d.title: Д\n- row.D.title: x\n- row.e.done: да' } });
check('ошибки ключа и значения: предпросмотр с blocked', r.status === 200 && r.data.blocked && r.data.errors.length === 2, r.data);
r = await s.api(`${D}/import`, { method: 'POST', body: { markdown: '- row.d.title: Д\n- row.D.title: x', apply: true } });
check('с ошибками запись отклонена, ничего не записано', r.status === 400 && r.data.code === 'office_tool_import_errors' && !('row.d.title' in (await s.api(`${D}/values`)).data.values), r.data);
r = await s.api(`${D}/import`, { method: 'POST', body: { markdown: 'ж'.repeat(1000001) } });
check('текст длиннее 1 000 000 знаков — 400', r.status === 400, r.status);

console.log('Архив и удаление проекта');
await s.api(`/nodes/${proj.id}/archive`, { method: 'POST' });
const archived = (await s.api(`/projects`)).data.every((p) => p.id !== proj.id);
r = await s.api(`${D}/values`);
check('архивный проект: чтение работает', archived && r.status === 200, r.status);
r = await s.api(`${D}/values`, { method: 'PATCH', body: { values: { 'row.a.done': '1' } } });
check('архивный проект: запись — 409', r.status === 409, r.data);
r = await s.api(`${D}/import`, { method: 'POST', body: { markdown: '- row.z.title: z', apply: true } });
check('архивный проект: импорт — 409', r.status === 409, r.data);
r = await s.api(D, { method: 'PATCH', body: { enabled: false } });
check('архивный проект: включение — 409', r.status === 409, r.data);
await s.api(`/nodes/${proj.id}/restore`, { method: 'POST' });
r = await s.api(D, { method: 'PATCH', body: { enabled: false } });
check('выключение: 200, данные остаются в базе', r.status === 200 && r.data.enabled === false && Number(sql(`select count(*) from wp_office_tool_values where project_id = ${proj.id}`)) > 0, r.data);
await s.api(D, { method: 'PATCH', body: { enabled: true } });

console.log('Права');
const g = await fetch(`${BASE}/wp-json/office/v1${P}`, { headers: { Accept: 'application/json' } });
check('гость: 401', g.status === 401, g.status);
await g.text();
const login = `tt${stamp.slice(-8)}`;
const pass = `Pw-${stamp}-ok`;
await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент страниц', password: pass, projects: [proj.id] } });
const c = await new Session().login(login, pass);
for (const [m, path, body] of [['GET', P], ['PATCH', D, { enabled: false }], ['GET', `${D}/values`], ['PATCH', `${D}/values`, { values: { 'row.a.done': '1' } }], ['GET', `${D}/export`], ['POST', `${D}/import`, { markdown: '- row.q.title: q' }]]) {
  r = await c.api(path, { method: m, body });
  check(`клиент своего проекта: ${m} ${path.replace(String(proj.id), '{id}')} — 403`, r.status === 403, r.status);
}
const page = await c.raw(`/project/${proj.id}/tool/dev-sample/`);
check('клиент: страница — 403', page.status === 403, page.status);
const projPage = await (await c.raw(`/project/${proj.id}/`)).text();
check('клиент: в разметке проекта нет вкладки и названия страницы', !projPage.includes('data-tool-tab') && !projPage.includes('Пустышка'));
const own = await (await s.raw(`/project/${proj.id}/tool/dev-sample/`)).text();
check('владелица: страница 200, значения в JSON без исполняемого кода', own.includes('id="tool-data"') && !/<script>x<\/script>/.test(own) && own.includes('\\u003Cscript\\u003Ex'), own.match(/id="tool-data">[^<]{0,200}/)?.[0]);

console.log('Размеры');
const big = await mk(`Большая ${word}`);
const BD = `/projects/${big.id}/tools/dev-sample`;
await s.api(BD, { method: 'PATCH', body: { enabled: true } });
const t0 = Date.now();
const lines = Array.from({ length: 5000 }, (_, i) => `- row.m${i}.title: Строка ${i}`).join('\n');
r = await s.api(`${BD}/import`, { method: 'POST', body: { markdown: lines } });
check('предпросмотр 5000 строк', r.status === 200 && r.data.add === 5000 && /^[0-9a-f]{64}$/.test(r.data.token), r.status);
r = await s.api(`${BD}/import`, { method: 'POST', body: { markdown: lines, apply: true } });
check('импорт 5000 полей пачками: добавлено 5000', r.status === 200 && r.data.added === 5000, r.data);
check('в таблице 5000 строк', sql(`select count(*) from wp_office_tool_values where project_id = ${big.id}`) === '5000');
const lines2 = Array.from({ length: 5000 }, (_, i) => `- row.m${i}.title: Новая ${i}`).join('\n');
const pv = (await s.api(`${BD}/import`, { method: 'POST', body: { markdown: lines2 } })).data;
r = await s.api(`${BD}/import`, { method: 'POST', body: { markdown: lines2, apply: true, overwrite: true, token: pv.token } });
check('«Заменить» 5000 полей пачками: заменено 5000, копия старых значений', r.status === 200 && r.data.changed === 5000 && r.data.backup.markdown.includes('- row.m4999.title: Строка 4999'), r.status);
check('значения заменены', (await s.api(`${BD}/values`)).data.values['row.m4999.title'] === 'Новая 4999');
check('импорт и замена 5000 полей уложились в 20 секунд (не 10 000 одиночных запросов)', Date.now() - t0 < 20000, Date.now() - t0);
await s.api(`${BD}/values`, { method: 'PATCH', body: { values: Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`row.m${i}.title`, null])) } });
check('удаление пачкой IN: 500 полей', sql(`select count(*) from wp_office_tool_values where project_id = ${big.id}`) === '4500');
r = await s.api(`${BD}/import`, { method: 'POST', body: { markdown: 'ж'.repeat(1000001) } });
check('длинный текст: понятное сообщение с пределом', r.status === 400 && r.data.code === 'office_tool_import_long' && r.data.message.includes('1 000 000'), r.data);
r = await s.api(`${BD}/import`, { method: 'POST', body: { markdown: `- row.z.title: ${'ж'.repeat(990000)}` } });
check('текст чуть короче предела разбирается, длинное название — ошибка проверки страницы, а не размера', r.status === 200 && r.data.blocked, r.data.errors);
sql(`delete from wp_office_tool_values where project_id = ${big.id}`);
const noteOf = (i) => [`row.c${i}.note`, 'н'.repeat(2000)];
for (let b = 0; b < 3; b++) {
  r = await s.api(`${BD}/values`, { method: 'PATCH', body: { values: Object.fromEntries(Array.from({ length: 500 }, (_, i) => noteOf(b * 500 + i))) } });
  check(`общий объём: пачка ${b + 1} из 3 по 1 000 000 знаков записана`, r.status === 200, r.data);
}
check('объём страницы ровно 3 000 000 знаков', sql(`select sum(char_length(value)) from wp_office_tool_values where project_id = ${big.id}`) === '3000000');
r = await s.api(`${BD}/values`, { method: 'PATCH', body: { values: { 'row.over.note': 'н' } } });
check('сверх общего предела объёма — 400 с понятным сообщением, ничего не записано', r.status === 400 && r.data.code === 'office_tool_full' && r.data.message.includes('3 000 000') && !('row.over.note' in (await s.api(`${BD}/values`)).data.values), r.data);
r = await s.api(`${BD}/values`, { method: 'PATCH', body: { 'values': { 'row.c0.note': 'короче' } } });
check('сокращение значения при полной странице разрешено', r.status === 200, r.data);
r = await s.api(`${BD}/import`, { method: 'POST', body: { markdown: `- row.over2.note: ${'н'.repeat(2000)}` } });
check('предпросмотр импорта сверх общего предела объёма — ошибка', r.status === 200 && r.data.blocked && r.data.errors.some((e) => e.includes('3 000 000')), r.data);

console.log('Удаление проекта');
await s.api(`/projects/${other.id}/tools/dev-sample`, { method: 'PATCH', body: { enabled: true } });
await s.api(`/nodes/${other.id}/archive`, { method: 'POST' });
sql(`insert into wp_office_tool_pages (project_id, page_key, enabled, created_at, updated_at) values (${other.id}, 'dev-sample', 1, now(), now()) on duplicate key update enabled = 1`);
sql(`insert into wp_office_tool_values (page_id, project_id, field_key, value, updated_by, updated_at) select id, project_id, 'row.x.title', 'x', 1, now() from wp_office_tool_pages where project_id = ${other.id}`);
r = await s.api(`/nodes/${other.id}`, { method: 'DELETE', body: { confirm: other.title } });
check('архивный проект удалён навсегда', r.status === 200, r.data);
check('вместе с ним — его страницы и значения', sql(`select count(*) from wp_office_tool_pages where project_id = ${other.id}`) === '0' && sql(`select count(*) from wp_office_tool_values where project_id = ${other.id}`) === '0');
check('чужие данные не тронуты', Number(sql(`select count(*) from wp_office_tool_values where project_id = ${proj.id}`)) > 0);
console.log(`  (стенд: ${BASE})`);
summary();
