// «Заметки» (прежний «Общий список»): хранение, очистка, защита от затирания, название и «свёрнуто», права, схема 26 и 32, не в экспорте и поиске.
// Нужен STAND_DIR не требуется; нужен клиент mariadb на порту 3307. Запуск: node tools/stand/rest-general-list.mjs
import { execFileSync } from 'node:child_process';
import { Session, BASE, check, summary } from './client.mjs';

const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q]).toString().trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const s = await new Session().login();
const stamp = String(Date.now());
const word = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
sql('delete from wp_office_general_list');

console.log('Пустой список');
let r = await s.api('/general-list');
check('GET: пустой список, версии нет', r.status === 200 && r.data.html === '' && r.data.updated_at === null, r.data);

console.log('Сохранение и очистка');
const dirty = `<h2>Заголовок</h2><script>alert(1)</script><ul data-type="taskList"><li data-type="taskItem" data-checked="true"><label><input type="checkbox" checked><span></span></label><div><p>Сделано ${word}</p></div></li><li data-type="taskItem" data-checked="false" onclick="x()"><div><p>Не сделано <a href="javascript:alert(1)">ссылка</a> <a href="https://example.com/a">ok</a> <mark>выд</mark></p></div></li></ul><p>Заметка <img src="/file/1-aaa/x.png" onerror="x()"><table><tr><td>ячейка</td></tr></table></p><blockquote>цитата</blockquote><pre>код</pre><div data-type="prompt">п</div>`;
r = await s.api('/general-list', { method: 'PATCH', body: { content_html: dirty, content_md: `- [x] Сделано ${word}`, updated_at: null } });
const html = r.data.html ?? '';
check('PATCH без версии при пустом списке: 200', r.status === 200, r.data);
check('версия выдана', typeof r.data.updated_at === 'string' && r.data.updated_at.endsWith('Z'), r.data);
check('скрипт, обработчики, картинка, таблица, цитата, код, div убраны', !/<script|onclick|onerror|<img|<table|<td|<blockquote|<pre|<div|<label|<input/i.test(html), html);
check('заголовок не остаётся тегом, текст сохранён', !/<h2/.test(html) && html.includes('Заголовок'), html);
check('javascript: в ссылке убран, https оставлен', !/javascript:/i.test(html) && html.includes('href="https://example.com/a"'), html);
check('галочки сохранены: список и пункты с отметкой', html.includes('<ul data-type="taskList">') && html.includes('data-type="taskItem" data-checked="true"') && html.includes('data-checked="false"'), html);
check('выделение и текст сохранены', html.includes('<mark>выд</mark>') && html.includes(`Сделано ${word}`), html);
check('рядом лежит текст', r.data.text.includes(`Сделано ${word}`) && !/</.test(r.data.text), r.data.text);
const v1 = r.data.updated_at;
r = await s.api('/general-list');
check('GET отдаёт то же', r.status === 200 && r.data.updated_at === v1 && r.data.html === html, r.data);

console.log('Защита от затирания');
await sleep(1100);
r = await s.api('/general-list', { method: 'PATCH', body: { content_html: `<p>Вторая версия ${word}</p>`, content_md: 'Вторая', updated_at: v1 } });
const v2 = r.data.updated_at;
check('сохранение с текущей версией: 200, версия новее', r.status === 200 && v2 > v1, r.data);
r = await s.api('/general-list', { method: 'PATCH', body: { content_html: '<p>Чужая правка</p>', content_md: 'Чужая', updated_at: v1 } });
check('устаревшая версия: 409 с текущим списком', r.status === 409 && r.data.code === 'office_conflict' && r.data.data?.current?.html === `<p>Вторая версия ${word}</p>` && r.data.data.current.updated_at === v2, r.data);
r = await s.api('/general-list');
check('после отказа сервер хранит прежнее', r.data.html === `<p>Вторая версия ${word}</p>`, r.data);
r = await s.api('/general-list', { method: 'PATCH', body: { content_html: '<p>Без версии</p>', content_md: '' } });
check('без версии при непустом списке: 409', r.status === 409, r.data);
r = await s.api('/general-list', { method: 'PATCH', body: { content_html: `<p>Вторая версия ${word}</p>`, content_md: 'Вторая', updated_at: v2 } });
check('тот же текст: 200 и версия не меняется', r.status === 200 && r.data.updated_at === v2, r.data);
r = await s.api('/general-list', { method: 'PATCH', body: { content_html: '<p>x</p>', updated_at: 'не дата' } });
check('версия не датой: отказ', r.status === 400, r.data);
r = await s.api('/general-list', { method: 'PATCH', body: { updated_at: v2 } });
check('без текста: отказ', r.status === 400, r.data);

console.log('Пустой и большой список');
r = await s.api('/general-list', { method: 'PATCH', body: { content_html: '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p></p></li></ul><p></p>', content_md: '-', updated_at: v2 } });
check('пустые абзацы и пункты хранятся как пустой список', r.status === 200 && r.data.html === '' && r.data.md === '', r.data);
let v3 = r.data.updated_at;
r = await s.api('/general-list', { method: 'PATCH', body: { content_html: `<p>${'а'.repeat(100001)}</p>`, content_md: '', updated_at: v3 } });
check('очищенный HTML длиннее 100 000 знаков: 400', r.status === 400 && r.data.code === 'office_list_too_long', r.data);
r = await s.api('/general-list', { method: 'PATCH', body: { content_html: 'ж'.repeat(300001), content_md: '', updated_at: v3 } });
check('запрос слишком длинный: 400', r.status === 400, r.status);
r = await s.api('/general-list', { method: 'PATCH', body: { content_html: `<p>${'а'.repeat(99990)}</p>`, content_md: 'м'.repeat(100500), updated_at: v3 } });
check('в пределе: 200, Markdown обрезан до предела', r.status === 200 && r.data.md.length === 100000, r.status);
v3 = r.data.updated_at;
r = await s.api('/general-list', { method: 'PATCH', body: { content_html: `<p>Для проверок ${word}</p><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>пункт</p></li></ul>`, content_md: 'Для проверок', updated_at: v3 } });
check('снова обычный размер', r.status === 200, r.data);

console.log('Название и «свёрнуто» (схема 32)');
r = await s.api('/general-list');
const vText = r.data.updated_at;
check('по умолчанию: название «Заметки», развёрнуто', r.data.title === 'Заметки' && r.data.collapsed === false, r.data);
r = await s.api('/general-list', { method: 'PATCH', body: { title: '  Мои   заметки <b>x</b> ' } });
check('название: теги и лишние пробелы убраны', r.status === 200 && r.data.title === 'Мои заметки x', r.data);
check('название не трогает версию текста и сам текст', r.data.updated_at === vText && r.data.html.includes(`Для проверок ${word}`), r.data);
r = await s.api('/general-list', { method: 'PATCH', body: { collapsed: true } });
check('свёрнуто хранится на сервере', r.status === 200 && r.data.collapsed === true && r.data.title === 'Мои заметки x' && r.data.updated_at === vText, r.data);
r = await s.api('/general-list');
check('GET отдаёт название и состояние', r.data.title === 'Мои заметки x' && r.data.collapsed === true, r.data);
const home = await (await s.raw('/')).text();
check('главная рисует название и свёрнутое состояние', home.includes('value="Мои заметки x"') && /gl__m"[^>]*data-gl-main hidden/.test(home) && home.includes('aria-expanded="false"'), home.slice(0, 200));
r = await s.api('/general-list', { method: 'PATCH', body: { title: 'я'.repeat(100) } });
check('название обрезается до 60 знаков', r.status === 200 && [...r.data.title].length === 60, r.data.title);
r = await s.api('/general-list', { method: 'PATCH', body: { title: '   ', collapsed: false } });
check('пустое название возвращает «Заметки»; разворачивается', r.data.title === 'Заметки' && r.data.collapsed === false && sql('select title from wp_office_general_list') === '', r.data);
await sleep(1100);
r = await s.api('/general-list', { method: 'PATCH', body: { content_html: `<p>Для проверок ${word}</p><p>с названием</p>`, content_md: 'x', updated_at: vText, title: 'Вместе' } });
check('текст и название одним запросом', r.status === 200 && r.data.title === 'Вместе' && r.data.html.includes('с названием'), r.data);
r = await s.api('/general-list', { method: 'PATCH', body: { content_html: '<p>чужое</p>', content_md: '', updated_at: vText, title: 'Не должно' } });
check('при конфликте версии название не меняется', r.status === 409 && (await s.api('/general-list')).data.title === 'Вместе', r.status);
r = await s.api('/general-list', { method: 'PATCH', body: { collapsed: 'да' } });
check('collapsed не булев: 400', r.status === 400, r.data);
r = await s.api('/general-list', { method: 'PATCH', body: { updated_at: vText } });
check('пустой запрос: 400 office_bad_request', r.status === 400 && r.data.code === 'office_bad_request', r.data);
r = await s.api('/general-list', { method: 'PATCH', body: { title: 'Заметки' } });

console.log('Перенос данных при подъёме схемы 31 → 32');
const before = sql('select content_html, content_md, content_text, updated_at from wp_office_general_list');
sql('alter table wp_office_general_list drop column title, drop column collapsed');
sql("update wp_options set option_value='31' where option_name='office_db_version'");
check('главная открывается после подъёма схемы', (await (await s.raw('/')).text()).includes('office-config'));
check('схема 32, колонки возвращены', Number(sql("select option_value from wp_options where option_name='office_db_version'")) >= 32 && sql("select count(*) from information_schema.columns where table_schema='office' and table_name='wp_office_general_list' and column_name in ('title','collapsed')") === '2');
check('текст, Markdown и версия не изменились', sql('select content_html, content_md, content_text, updated_at from wp_office_general_list') === before);
r = await s.api('/general-list');
check('старые данные отдаются с названием «Заметки»', r.data.title === 'Заметки' && r.data.collapsed === false && r.data.html.includes(`Для проверок ${word}`), r.data);

console.log('Права');
const guest = new Session();
guest.rest = s.rest;
r = await guest.api('/general-list');
check('гость: GET отказ', r.status === 401 || r.status === 403, r.status);
r = await guest.api('/general-list', { method: 'PATCH', body: { content_html: '<p>x</p>', updated_at: null } });
check('гость: PATCH отказ', r.status === 401 || r.status === 403, r.status);
const groups = (await s.api('/groups')).data;
const proj = (await s.api('/projects', { method: 'POST', body: { title: `Список ${word}`, group_id: groups[0].id } })).data;
const login = `gl${stamp.slice(-8)}`;
const pass = `Pw-${stamp}-ok`;
const cl = (await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент списка', password: pass, projects: [proj.id] } })).data;
const c = await new Session().login(login, pass);
r = await c.api('/general-list');
check('клиент: GET 403', r.status === 403, r.data);
r = await c.api('/general-list', { method: 'PATCH', body: { content_html: '<p>x</p>', updated_at: null } });
check('клиент: PATCH 403', r.status === 403, r.data);
for (const [what, c2] of [['название', { title: 'x' }], ['collapsed', { collapsed: true }]]) {
  check(`клиент: PATCH (${what}) 403`, (await c.api('/general-list', { method: 'PATCH', body: c2 })).status === 403);
  check(`гость: PATCH (${what}) отказ`, [401, 403].includes((await guest.api('/general-list', { method: 'PATCH', body: c2 })).status));
}
r = await s.api('/general-list');
check('после попыток клиента список не изменился', r.data.html.includes(`Для проверок ${word}`), r.data.html);

console.log('Не в экспорте, импорте и поиске');
const found = (await s.api(`/search?q=${encodeURIComponent(`проверок ${word}`)}`)).data;
check('поиск не находит текст списка', ['nodes', 'notes', 'cards'].every((k) => found[k].items.length === 0), found);
const exp = await s.api(`/export/${proj.id}?mode=full`);
check('выгрузка проекта не содержит список', exp.status === 200 && !JSON.stringify(exp.data).includes('Для проверок'), exp.status);
check('текст списка нигде, кроме своей таблицы', sql(`select (select count(*) from wp_office_notes where content_html like '%${word}%') + (select count(*) from wp_office_comments where content_html like '%${word}%') + (select count(*) from wp_office_nodes where title like '%${word}%')`) === '0');

console.log('Схема 26');
check('версия схемы не ниже 26', Number(sql("select option_value from wp_options where option_name='office_db_version'")) >= 26);
check('в таблице одна строка на пользователя', sql('select count(*) from wp_office_general_list') === '1');
const saved = sql('select content_html from wp_office_general_list');
sql("update wp_options set option_value='25' where option_name='office_db_version'");
sql('drop table wp_office_general_list');
const body = await (await s.raw('/')).text();
check('после подъёма схемы с 25 главная открывается', body.includes('office-config'));
check('таблица создана, версия не ниже 26', Number(sql("select option_value from wp_options where option_name='office_db_version'")) >= 26 && sql('select count(*) from wp_office_general_list') === '0');
check('данные остальных таблиц целы', Number(sql('select count(*) from wp_office_nodes')) > 0);
r = await s.api('/general-list');
check('новая таблица: пустой список', r.status === 200 && r.data.html === '', r.data);
r = await s.api('/general-list', { method: 'PATCH', body: { content_html: saved, content_md: 'x', updated_at: null } });
check('и в неё можно писать', r.status === 200 && r.data.html === saved, r.data);

await s.api(`/projects/${proj.id}`, { method: 'DELETE' }).catch(() => {});
console.log(`(${BASE})`);
summary();
