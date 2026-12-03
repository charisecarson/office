// Сценарий живых запросов шага 11: отметка «избранное» у карточек справочника (POST /reference/cards/{id}/favorite,
// favorite в карточке и favorites в GET /reference), схема 23, права клиента. Нужен клиент mariadb на порту 3307.
// Запуск: node tools/stand/rest-11.mjs (стенд поднят через tools/stand/up.sh)
import { execFileSync } from 'node:child_process';
import { Session, check, summary } from './client.mjs';

const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q], { encoding: 'utf8' }).trim();
const s = await new Session().login();
const stamp = String(Date.now());
const ref = async () => (await s.api('/reference')).data;
const find = async (id) => (await ref()).cards.find((c) => c.id === id);
const mk = async (title, extra = {}) => (await s.api('/notes', { method: 'POST', body: { scope: 'reference', title: `${title} ${stamp}`, card_type: 'data', content_html: '<p>x</p>', content_md: 'x', ...extra } })).data;
const fav = (id, favorite, who = s) => who.api(`/reference/cards/${id}/favorite`, { method: 'POST', body: { favorite } });

console.log('Схема');
check('версия схемы не ниже 26, у заметок есть is_favorite со значением по умолчанию 0', Number(sql("select option_value from wp_options where option_name = 'office_db_version'")) >= 26 && /is_favorite\s+tinyint.*\s0$/.test(sql("show columns from wp_office_notes like 'is_favorite'").replace(/\t/g, ' ').replace(/\s+/g, ' ')) || sql("select column_default from information_schema.columns where table_name = 'wp_office_notes' and column_name = 'is_favorite'") === '0');

console.log('\nОтметка');
const a = await mk('А');
const b = await mk('Б');
check('новая карточка не избранная', a.favorite === false && (await find(a.id)).favorite === false);
check('в GET /reference есть favorites = 0 (для созданных здесь)', typeof (await ref()).favorites === 'number');
const f0 = (await ref()).favorites;
let r = await fav(a.id, true);
check('включить: 200, favorite = true', r.status === 200 && r.data.favorite === true, r.data);
check('время правки и текст не изменились', r.data.updated_at === a.updated_at && r.data.title === a.title && r.data.html === a.html);
check('favorites вырос на 1', (await ref()).favorites === f0 + 1);
check('повторное включение безвредно', (await fav(a.id, true)).data.favorite === true && (await ref()).favorites === f0 + 1);
check('выключить: favorite = false', (await fav(a.id, false)).data.favorite === false && (await ref()).favorites === f0);
check('без favorite: 400', (await s.api(`/reference/cards/${a.id}/favorite`, { method: 'POST', body: {} })).status === 400);
check('несуществующая карточка: 404', (await fav(99999999, true)).status === 404);

console.log('\nОтметка переживает перенос, правку и порядок');
const sec = (await s.api('/reference/sections', { method: 'PUT', body: { sections: [{ name: `Р ${stamp}` }] } })).data.sections[0];
await fav(b.id, true);
const mv = await s.api(`/reference/cards/${b.id}/section`, { method: 'POST', body: { section_id: sec.id } });
check('перенос в раздел: отметка осталась', mv.status === 200 && mv.data.favorite === true && (await find(b.id)).favorite === true);
const ed = await s.api(`/notes/${b.id}`, { method: 'PATCH', body: { title: `Б2 ${stamp}`, card_type: 'link', updated_at: mv.data.updated_at } });
check('правка: 200, отметка осталась и в ответе, и в списке', ed.status === 200 && ed.data.favorite === true && (await find(b.id)).favorite === true, ed.data);
const ids = (await ref()).cards.map((x) => x.id).reverse();
await s.api('/notes/reorder', { method: 'POST', body: { scope: 'reference', ids } });
check('порядок: отметка осталась', (await find(b.id)).favorite === true);
check('переименование и удаление разделов отметку не трогают', (await s.api('/reference/sections', { method: 'PUT', body: { sections: [] } })).status === 200 && (await find(b.id)).favorite === true);

console.log('\nСводная проекта и посты');
const groups = (await s.api('/groups')).data;
const project = (await s.api('/projects', { method: 'POST', body: { title: `П ${stamp}`, group_id: groups[0].id } })).data;
const w = (await s.api('/notes', { method: 'POST', body: { scope: 'wall', node_id: project.id, title: 'К', card_type: 'data', content_html: '<p>x</p>', content_md: 'x' } })).data;
check('у карточки сводной проекта избранного нет', !('favorite' in w) && (await fav(w.id, true)).status === 404);
const wall = (await s.api(`/projects/${project.id}/wall`)).data;
check('в ответе сводной нет favorites и favorite у карточек', !('favorites' in wall) && wall.cards.every((c) => !('favorite' in c)));

console.log('\nКлиент');
const login = `f${stamp.slice(-8)}`;
await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент', password: `Pw-${stamp}-ok`, projects: [project.id] } });
const cl = await new Session().login(login, `Pw-${stamp}-ok`);
check('отметка клиентом: 403, карточка не изменилась', (await fav(a.id, true, cl)).status === 403 && (await find(a.id)).favorite === false);
check('GET /reference клиенту: 403', (await cl.api('/reference')).status === 403);
const view = await cl.api(`/notes/${a.id}`);
check('карточка справочника клиенту недоступна, поля favorite в ответе нет', [403, 404].includes(view.status) && !JSON.stringify(view.data).includes('favorite'), view.status);
const found = await cl.api(`/search?q=${encodeURIComponent(`А ${stamp}`)}`);
const foundItems = JSON.stringify(["nodes", "notes", "cards"].map((g) => found.data?.[g]?.items ?? []));
check('поиск клиента не находит карточку справочника и не отдаёт favorite', !foundItems.includes(`А ${stamp}`) && !foundItems.includes("favorite"));
const anon = new Session();
check('без входа: 401 или 403', [401, 403].includes((await anon.raw(s.rest + `/reference/cards/${a.id}/favorite`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"favorite":true}' })).status));

console.log('\nМиграция 22 → 23 без потери данных');
sql(`alter table wp_office_notes drop column is_favorite`);
sql("update wp_options set option_value = '22' where option_name = 'office_db_version'");
const rows = sql("select count(*) from wp_office_notes");
const r2 = await s.api('/reference');
check('после отката схемы первый запрос достраивает колонку, версия не ниже 26', r2.status === 200 && Number(sql("select option_value from wp_options where option_name = 'office_db_version'")) >= 26 && sql("show columns from wp_office_notes like 'is_favorite'") !== '');
check('число заметок то же, у всех отметка «нет», карточки на месте', sql('select count(*) from wp_office_notes') === rows && sql('select count(*) from wp_office_notes where is_favorite <> 0') === '0' && r2.data.cards.some((c) => c.id === a.id) && r2.data.favorites === 0);

await s.api(`/notes/${a.id}`, { method: 'DELETE' });
await s.api(`/notes/${b.id}`, { method: 'DELETE' });
summary();
