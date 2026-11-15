// Сценарий живых запросов шага 8.1: строка проекта на главной. Цвет (nodes.color, схема 12) и метка проекта через PATCH /nodes/{id},
// правка не меняет время и активность проекта, ошибки для направления и задачи, клиент не видит цвет и метку и не может их менять,
// разметка главной владелицы и клиента (без статистики и времени, кнопки только у владелицы). Нужен клиент mariadb на порту 3307.
// Запуск: node tools/stand/rest-8.1.mjs (стенд поднят через tools/stand/up.sh)
import { execFileSync } from 'node:child_process';
import { Session, check, summary } from './client.mjs';

const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q], { encoding: 'utf8' }).trim();
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const groups = (await s.api('/groups')).data;
const P = (await s.api('/projects', { method: 'POST', body: { title: `Строка ${uw}`, group_id: groups[0].id } })).data;
const tree = (await s.api(`/projects/${P.id}/tree`)).data;
const dir = tree.directions[0];
const task = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir.id, title: `Задача ${uw}` } })).data;
const mine = async () => (await s.api('/projects')).data.find((p) => p.id === P.id);
const patch = (id, body, who = s) => who.api(`/nodes/${id}`, { method: 'PATCH', body });
const code = (r) => r.data?.code;

console.log('Схема');
check('версия схемы не ниже 12', Number(sql("select option_value from wp_options where option_name = 'office_db_version'")) >= 12);
check('у nodes есть колонка color', sql("show columns from wp_office_nodes like 'color'") !== '');

console.log('\nНачальное состояние проекта (владелица)');
const start = await mine();
check('новый проект: color none, flag none', start.color === 'none' && start.flag === 'none', start);
check('в базе у нового проекта color и flag NULL', sql(`select concat(ifnull(color, 'NULL'), '|', ifnull(flag, 'NULL')) from wp_office_nodes where id = ${P.id}`) === 'NULL|NULL');

console.log('\nЦвет и метка проекта');
await pause(1100);
const before = sql(`select concat(updated_at, '|', activity_at) from wp_office_nodes where id = ${P.id}`);
let r = await patch(P.id, { color: 'in_progress' });
check('цвет «В работе»: 200, в ответе color', r.status === 200 && r.data.color === 'in_progress' && r.data.depth === 0, r);
r = await patch(P.id, { flag: 'urgent' });
check('метка «Важное и срочное»: 200, в ответе flag', r.status === 200 && r.data.flag === 'urgent', r);
r = await patch(P.id, { color: 'paused', flag: 'important' });
check('цвет и метка одним запросом', r.status === 200 && r.data.color === 'paused' && r.data.flag === 'important', r);
const list = await mine();
check('GET /projects: цвет и метка сохранились', list.color === 'paused' && list.flag === 'important', list);
check('в базе color paused, flag important', sql(`select concat(color, '|', flag) from wp_office_nodes where id = ${P.id}`) === 'paused|important');
check('цвет и метка проекта не считаются правкой: updated_at и activity_at прежние', sql(`select concat(updated_at, '|', activity_at) from wp_office_nodes where id = ${P.id}`) === before);
check('порядок в списке не изменился от правки цвета (активность прежняя)', list.activity_at === start.activity_at, [list.activity_at, start.activity_at]);
r = await patch(P.id, { color: 'none', flag: 'none' });
check('сброс: color none и flag none', r.status === 200 && r.data.color === 'none' && r.data.flag === 'none', r);
check('после сброса в базе NULL', sql(`select concat(ifnull(color, 'NULL'), '|', ifnull(flag, 'NULL')) from wp_office_nodes where id = ${P.id}`) === 'NULL|NULL');
r = await patch(P.id, { color: 'done' });
check('цвет «Готово»: 200', r.status === 200 && r.data.color === 'done', r);
r = await patch(P.id, { title: `Строка ${uw} новая` });
check('переименование проекта не трогает цвет', r.status === 200 && r.data.color === 'done', r);
await patch(P.id, { title: `Строка ${uw}` });

console.log('\nОшибки');
r = await patch(P.id, { color: 'red' });
check('цвет не из четырёх: 400', r.status === 400, r);
r = await patch(P.id, { status: 'done' });
check('статус у проекта: 400 office_no_status', r.status === 400 && code(r) === 'office_no_status', r);
r = await patch(dir.id, { color: 'done' });
check('цвет у направления: 400 office_no_color', r.status === 400 && code(r) === 'office_no_color', r);
r = await patch(task.id, { color: 'done' });
check('цвет у задачи: 400 office_no_color', r.status === 400 && code(r) === 'office_no_color', r);
r = await patch(dir.id, { flag: 'urgent' });
check('метка у направления: 400 office_no_status', r.status === 400 && code(r) === 'office_no_status', r);
r = await patch(P.id, { flag: 'blue' });
check('метка не из списка: 400', r.status === 400, r);
check('отказы ничего не записали', (await mine()).color === 'done');

console.log('\nЗадача: прежнее поведение метки');
await pause(1100);
const act0 = sql(`select activity_at from wp_office_nodes where id = ${P.id}`);
r = await patch(task.id, { flag: 'important' });
check('метка задачи: 200, у задачи color в ответе нет', r.status === 200 && r.data.flag === 'important' && !('color' in r.data), r);
check('метка задачи по-прежнему считается правкой: активность проекта выросла', sql(`select activity_at from wp_office_nodes where id = ${P.id}`) > act0);
r = await patch(task.id, { status: 'in_progress' });
check('статус задачи как прежде', r.status === 200 && r.data.status === 'in_progress', r);
const dnode = (await s.api(`/projects/${P.id}/tree`)).data;
check('в дереве проекта цвет и метка не появились у направлений и задач', dnode.directions.every((d) => d.color === undefined) && !('color' in dnode.directions[0].children[0]));

console.log('\nКлиент: цвет и метка скрыты');
const clogin = `kr${stamp.slice(-7)}`;
const cpass = `Pw-${stamp}-ok`;
await s.api('/clients', { method: 'POST', body: { login: clogin, email: `${clogin}@example.com`, name: 'Клиент Строки', password: cpass, projects: [P.id] } });
const c = await new Session().login(clogin, cpass);
const seen = (await c.api('/projects')).data.find((p) => p.id === P.id);
check('GET /projects у клиента: проект есть, color и flag нет', Boolean(seen) && !('color' in seen) && !('flag' in seen), seen);
const ctree = (await c.api(`/projects/${P.id}/tree`)).data;
check('дерево у клиента: у проекта нет color и flag', !('color' in ctree.project) && !('flag' in ctree.project), ctree.project);
r = await patch(P.id, { color: 'done' }, c);
check('PATCH /nodes/{id} с цветом у клиента: 403', r.status === 403, r);
r = await patch(P.id, { flag: 'urgent' }, c);
check('PATCH /nodes/{id} с меткой у клиента: 403', r.status === 403, r);
check('клиент ничего не изменил', (await mine()).color === 'done' && (await mine()).flag === 'none');
const rawClient = await (await c.raw('/')).text();
check('в HTML главной клиента нет ни color, ни flag проекта', !/data-color|data-flag|data-title/.test(rawClient));
check('в HTML главной клиента нет ручки порядка', !/data-project-grip/.test(rawClient));

console.log('\nРазметка главной владелицы');
await patch(P.id, { color: 'in_progress', flag: 'urgent' });
const html = await (await s.raw('/')).text();
const li = html.match(new RegExp(`<li data-id="${P.id}"[^>]*>.*?</li>`, 's'))?.[0] ?? '';
check('строка проекта найдена', li !== '', html.length);
check('в строке цвет и метка в атрибутах', /data-color="in_progress"/.test(li) && /data-flag="urgent"/.test(li), li.slice(0, 200));
check('кнопка цвета и кнопка метки на месте, меню у обеих', /data-color-btn[^>]*aria-haspopup="menu"/.test(li) && /data-flag-btn[^>]*aria-haspopup="menu"/.test(li));
check('название — ссылка на проект', new RegExp(`<a class="row__text" href="[^"]*/project/${P.id}/">Строка ${uw}</a>`).test(li), li.slice(0, 400));
check('строка не обёрнута в ссылку целиком (кнопки не внутри a)', !/<a [^>]*class="row[ "]/.test(li) && !/<a [^>]*>[^<]*<button/.test(li));
check('у кнопок есть подписи с названием проекта', li.includes(`Цвет проекта «Строка ${uw}»: В работе. Изменить`) && li.includes(`Метка проекта «Строка ${uw}»: Важное и срочное. Изменить`), li.slice(0, 600));
check('нет счётчиков статусов и времени изменения', !/class="stats?"|row__time|class="stat[ "]/.test(html));
check('общее меню статуса и метки одно на странице', (html.match(/data-status-menu/g) ?? []).length === 1);

console.log('\nРазметка главной клиента');
const chtml = await (await c.raw('/')).text();
const cli = chtml.match(new RegExp(`<li data-id="${P.id}"><div class="row row--lg row--project">.*?</li>`, 's'))?.[0] ?? '';
check('у клиента строка проекта — стрелка дерева, ссылка и метка, без кнопок цвета, метки и порядка', cli.includes(`/project/${P.id}/`) && (cli.match(/<button/g) ?? []).length === 1 && /data-tree-toggle/.test(cli), cli.slice(0, 300));
check('у клиента нет счётчиков статусов и времени изменения', !/class="stats?"|row__time|class="stat[ "]/.test(chtml));
check('у клиента нет меню статуса и метки', !/data-status-menu/.test(chtml));

summary();
