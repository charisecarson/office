// Сценарий REST: шаг 9.4. Фокус-сессии на сервере: запись (POST /focus-sessions), «План и факт» задачи
// (GET /nodes/{id}/focus-sessions), удаление записи, повторная отправка, отказы, удаление вместе с задачей, клиент.
// Нужен клиент mariadb на порту 3307. Запуск: node tools/stand/rest-9.4.mjs
import { execFileSync } from 'node:child_process';
import { Session, check, summary } from './client.mjs';

const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q], { encoding: 'utf8' }).trim();
const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const G = (await s.api('/groups')).data[0].id;
const P = (await s.api('/projects', { method: 'POST', body: { title: `Факт ${uw}`, group_id: G } })).data;
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const mk = async (parent_id, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
const T = await mk(dir.id, `Задача ${uw}`);
const Sub = await mk(T.id, `Подзадача ${uw}`);
const Other = await mk(dir.id, `Другая ${uw}`);
// Записи «сегодня» ставятся в прошлое; у полуночи сайта их сдвиг сжимается, чтобы день записи не стал вчерашним.
let sod = Math.floor((await s.api('/calendar/today')).data.now_sec);
if (sod < 150) {
  await new Promise((resolve) => setTimeout(resolve, (150 - sod) * 1000));
  sod = Math.floor((await s.api('/calendar/today')).data.now_sec);
}
const now = Math.floor(Date.now() / 1000);
const ago = (sec) => now - Math.floor(sec * Math.min(1, (sod - 120) / 1500));
const post = (body, session = s) => session.api('/focus-sessions', { method: 'POST', body });
const fact = async (id) => (await s.api(`/nodes/${id}/focus-sessions`)).data;

console.log('Схема');
check('таблица focus_sessions есть, схема 22', sql("select count(*) from information_schema.tables where table_schema = 'office' and table_name = 'wp_office_focus_sessions'") === '1' && Number(sql("select option_value from wp_options where option_name = 'office_db_version'")) >= 22);

console.log('GET /nodes/{id}/focus-sessions: пустая задача');
let r = await s.api(`/nodes/${T.id}/focus-sessions`);
const today = r.data.today;
check('оценки нет, сумма 0, сессий нет', r.status === 200 && r.data.node_id === T.id && /^\d{4}-\d{2}-\d{2}$/.test(today) && r.data.estimate_min === null && r.data.total_min === 0 && r.data.count === 0 && Array.isArray(r.data.sessions) && r.data.sessions.length === 0, r.data);
await s.api(`/nodes/${T.id}`, { method: 'PATCH', body: { estimate_min: 120 } });
check('оценка задачи видна в «Плане и факте»', (await fact(T.id)).estimate_min === 120);

console.log('POST /focus-sessions');
r = await post({ node_id: T.id, minutes: 25, started: ago(1500) });
const first = r.data.session;
check('новая запись: 201, день по часовому поясу сайта, минуты, сводка', r.status === 201 && r.data.created === true && first.id > 0 && first.day === today && first.minutes === 25 && r.data.total_min === 25 && r.data.count === 1 && r.data.sessions[0].id === first.id, r.data);
check('в записи только id, день и минуты', JSON.stringify(Object.keys(first).sort()) === JSON.stringify(['day', 'id', 'minutes']));
r = await post({ node_id: T.id, minutes: 25, started: ago(1500) });
check('та же сессия второй раз: 200, второй записи нет', r.status === 200 && r.data.created === false && r.data.session.id === first.id && r.data.count === 1 && r.data.total_min === 25, r.data);
r = await post({ node_id: T.id, minutes: 7, started: ago(1500) });
check('то же начало с другими минутами первую запись не переписывает', r.status === 200 && r.data.session.minutes === 25 && r.data.total_min === 25);
r = await post({ node_id: T.id, minutes: 12, started: ago(600) });
const second = r.data.session;
check('вторая сессия: сумма и число растут, новая стоит первой', r.status === 201 && r.data.total_min === 37 && r.data.count === 2 && r.data.sessions[0].id === second.id && r.data.sessions[1].id === first.id, r.data);
r = await post({ node_id: T.id, minutes: 45, started: now - 3 * 86400 });
const old = r.data.session;
check('сессия трёхдневной давности: день раньше сегодняшнего, в списке последняя', r.status === 201 && old.day < today && r.data.sessions.at(-1).id === old.id && r.data.total_min === 82, r.data);
r = await post({ node_id: T.id, minutes: 5, started: now + 3600 });
const ahead = r.data.session;
check('часы устройства спешат на час: запись принята, день не позже сегодняшнего', r.status === 201 && ahead.day === today, r.data);
r = await post({ node_id: Sub.id, minutes: 5, started: ago(1500) });
check('подзадача: своя запись, то же начало у другой задачи не мешает', r.status === 201 && r.data.node_id === Sub.id && r.data.total_min === 5 && r.data.count === 1, r.data);
check('сессии подзадачи в сумму задачи не входят', (await fact(T.id)).total_min === 87);
check('у другой задачи пусто', (await fact(Other.id)).count === 0);
check('запись сессии правкой задачи не считается: время изменения прежнее', sql(`select updated_at = created_at from wp_office_nodes where id = ${T.id}`) === '1');

console.log('Отказы');
for (const [name, body, status] of [
  ['нет задачи', { minutes: 5, started: now }, 400],
  ['нет минут', { node_id: T.id, started: now }, 400],
  ['нет начала', { node_id: T.id, minutes: 5 }, 400],
  ['0 минут', { node_id: T.id, minutes: 0, started: now }, 400],
  ['46 минут', { node_id: T.id, minutes: 46, started: now }, 400],
  ['минуты дробью', { node_id: T.id, minutes: 5.5, started: now }, 400],
  ['минуты текстом', { node_id: T.id, minutes: 'много', started: now }, 400],
  ['начало больше месяца назад', { node_id: T.id, minutes: 5, started: now - 40 * 86400 }, 400],
  ['начало через два дня', { node_id: T.id, minutes: 5, started: now + 2 * 86400 }, 400],
  ['начало текстом', { node_id: T.id, minutes: 5, started: 'вчера' }, 400],
  ['проект вместо задачи', { node_id: P.id, minutes: 5, started: now - 100 }, 400],
  ['направление вместо задачи', { node_id: dir.id, minutes: 5, started: now - 100 }, 400],
  ['несуществующая задача', { node_id: 99999999, minutes: 5, started: now - 100 }, 404],
]) {
  r = await post(body);
  check(`отказ ${status}: ${name}`, r.status === status, r);
}
check('отказы ничего не записали', (await fact(T.id)).count === 4);
r = await s.api(`/nodes/${P.id}/focus-sessions`);
check('GET у проекта — 400', r.status === 400 && r.data.code === 'office_bad_focus', r);
r = await s.api('/nodes/99999999/focus-sessions');
check('GET у несуществующей задачи — 404', r.status === 404);

console.log('DELETE /focus-sessions/{id}');
r = await s.api(`/focus-sessions/${second.id}`, { method: 'DELETE' });
check('запись удалена: сводка без неё', r.status === 200 && r.data.deleted === true && r.data.count === 3 && r.data.total_min === 75 && !r.data.sessions.some((x) => x.id === second.id), r.data);
r = await s.api(`/focus-sessions/${second.id}`, { method: 'DELETE' });
check('повторное удаление — 404', r.status === 404);
r = await post({ node_id: T.id, minutes: 12, started: ago(600) });
check('удалённую сессию можно записать снова', r.status === 201 && r.data.count === 4);

console.log('Записи личные');
const U = sql("select ID from wp_users where user_login = 'admin'");
sql(`insert into wp_office_focus_sessions (user_id, node_id, day, minutes, started_at, created_at) values (${Number(U) + 9000}, ${T.id}, '${today}', 30, utc_timestamp(), utc_timestamp())`);
const foreign = sql(`select id from wp_office_focus_sessions where user_id = ${Number(U) + 9000} and node_id = ${T.id}`);
check('чужая запись в сумму и список не входит', (await fact(T.id)).total_min === 87 && !(await fact(T.id)).sessions.some((x) => String(x.id) === foreign));
r = await s.api(`/focus-sessions/${foreign}`, { method: 'DELETE' });
check('чужую запись удалить нельзя: 404, запись на месте', r.status === 404 && sql(`select count(*) from wp_office_focus_sessions where id = ${foreign}`) === '1');

console.log('Больше 100 записей');
const rows = Array.from({ length: 105 }, (_, i) => `(${U}, ${Other.id}, '${today}', 5, from_unixtime(${now - 100000 - i * 60}), utc_timestamp())`).join(',');
sql(`insert into wp_office_focus_sessions (user_id, node_id, day, minutes, started_at, created_at) values ${rows}`);
r = await s.api(`/nodes/${Other.id}/focus-sessions`);
check('в списке последние 100, сумма и число — по всем', r.data.sessions.length === 100 && r.data.count === 105 && r.data.total_min === 525, [r.data.sessions.length, r.data.count, r.data.total_min]);

console.log('Другие ответы и обмен');
r = await s.api(`/projects/${P.id}/tree`);
check('в дереве проекта о сессиях ничего нет', !/focus|total_min/.test(JSON.stringify(r.data)));
r = await s.api(`/export/${T.id}`);
check('в данных экспорта задачи сессий нет', r.status === 200 && !/focus_sessions|total_min/.test(JSON.stringify(r.data)), r.status);

console.log('Клиент');
const login = `fact${stamp}`;
const pass = `Pass-${stamp}-x`;
await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент факта', password: pass, projects: [P.id] } });
const cl = await new Session().login(login, pass);
r = await post({ node_id: T.id, minutes: 5, started: now - 50 }, cl);
check('клиенту POST /focus-sessions — 403', r.status === 403, r);
r = await cl.api(`/nodes/${T.id}/focus-sessions`);
check('клиенту GET /nodes/{id}/focus-sessions — 403', r.status === 403);
r = await cl.api(`/focus-sessions/${first.id}`, { method: 'DELETE' });
check('клиенту DELETE /focus-sessions/{id} — 403, запись на месте', r.status === 403 && sql(`select count(*) from wp_office_focus_sessions where id = ${first.id}`) === '1');
const html = await (await cl.raw(`/task/${T.id}/`)).text();
check('в странице задачи у клиента нет ни блока, ни данных', html.includes(`Задача ${uw}`) && !/data-fact|План и факт|total_min/.test(html));
r = await cl.api(`/projects/${P.id}/tree`);
check('в дереве клиента о сессиях ничего нет', r.status === 200 && !/focus|total_min/.test(JSON.stringify(r.data)));

console.log('Архив и удаление задачи');
await s.api(`/nodes/${T.id}/archive`, { method: 'POST' });
r = await post({ node_id: T.id, minutes: 5, started: now - 30 });
check('сессия над задачей, ушедшей в архив во время таймера, записывается', r.status === 201, r);
check('записи задачи и подзадачи в архиве на месте', sql(`select count(*) from wp_office_focus_sessions where node_id in (${T.id}, ${Sub.id})`) === '7');
r = await s.api(`/nodes/${T.id}`, { method: 'DELETE' });
check('задача удалена из архива', r.status === 200 && r.data.deleted === true, r);
check('вместе с задачей удалены её записи, записи подзадачи и чужая', sql(`select count(*) from wp_office_focus_sessions where node_id in (${T.id}, ${Sub.id})`) === '0');
check('записи другой задачи не тронуты', sql(`select count(*) from wp_office_focus_sessions where node_id = ${Other.id}`) === '105');
r = await post({ node_id: T.id, minutes: 5, started: now - 20 });
check('сессия над удалённой задачей — 404', r.status === 404);
summary();
