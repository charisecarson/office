// Сценарий живых запросов шага 7.17: разделы справочника (PUT /reference/sections, POST /reference/cards/{id}/section,
// section_id при создании карточки, sections и unsectioned в GET /reference), права клиента. Нужен клиент mariadb на порту 3307.
// Запуск: node tools/stand/rest-7.17.mjs (стенд поднят через tools/stand/up.sh)
import { execFileSync } from 'node:child_process';
import { Session, check, summary } from './client.mjs';

const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q], { encoding: 'utf8' }).trim();

const s = await new Session().login();
const stamp = String(Date.now());
const put = (sections, who = s) => who.api('/reference/sections', { method: 'PUT', body: { sections } });
const ref = async () => (await s.api('/reference')).data;
const card = async (title, extra = {}) => (await s.api('/notes', { method: 'POST', body: { scope: 'reference', title, card_type: 'data', content_html: '<p>x</p>', content_md: 'x', ...extra } }));
const find = async (id) => (await ref()).cards.find((c) => c.id === id);

console.log('Схема и пустое состояние');
await put([]);
check('версия схемы не ниже 11, у заметок есть section_id', sql("select option_value from wp_options where option_name = 'office_db_version'") >= 11 && sql("show columns from wp_office_notes like 'section_id'") !== '');
const r0 = await ref();
check('справочник без разделов: sections пуст, unsectioned равен числу карточек', Array.isArray(r0.sections) && r0.sections.length === 0 && r0.unsectioned === r0.total, r0.unsectioned);

console.log('\nСоздание и проверка названий');
const bad = [
  ['пустое название', [{ name: '   ' }]],
  ['название длиннее 40 знаков', [{ name: 'я'.repeat(41) }]],
  ['повтор без учёта регистра и «ё»', [{ name: 'Ёлка' }, { name: 'елка' }]],
  ['больше 30 разделов', Array.from({ length: 31 }, (_, i) => ({ name: `Р${i}` }))],
  ['не список', 'abc'],
  ['элемент не объект', ['x']],
];
for (const [name, body] of bad) {
  const r = await put(body);
  check(`${name}: 400`, r.status === 400, r.status);
}
check('после отказов разделов по-прежнему нет', (await ref()).sections.length === 0);
const made = await put([{ name: `Работа ${stamp}` }, { name: 'Личное' }, { name: '<b>Сайты</b> & ссылки' }]);
check('три раздела созданы по порядку, номера разные', made.status === 200 && made.data.sections.map((x) => x.name).join('|') === `Работа ${stamp}|Личное|<b>Сайты</b> & ссылки` && new Set(made.data.sections.map((x) => x.id)).size === 3, made.data);
const [W, P, L] = made.data.sections;
check('в ответе у каждого раздела count 0', made.data.sections.every((x) => x.count === 0));
check('название хранится как набрано (экранируется при выводе)', (await ref()).sections[2].name === '<b>Сайты</b> & ссылки');

console.log('\nКарточки в разделах');
const a = (await card(`А ${stamp}`, { section_id: W.id })).data;
const b = (await card(`Б ${stamp}`, { section_id: W.id })).data;
const c = (await card(`В ${stamp}`, { section_id: P.id })).data;
const d = (await card(`Г ${stamp}`)).data;
check('карточка с разделом отдаёт section_id, без раздела 0', a.section_id === W.id && c.section_id === P.id && d.section_id === 0, [a.section_id, d.section_id]);
const r1 = await ref();
check('счётчики: Работа 2, Личное 1, Сайты 0', r1.sections.find((x) => x.id === W.id).count === 2 && r1.sections.find((x) => x.id === P.id).count === 1 && r1.sections.find((x) => x.id === L.id).count === 0);
check('unsectioned = число карточек без раздела', r1.unsectioned === r1.cards.filter((x) => x.section_id === 0).length && r1.unsectioned >= 1);
const missing = await card(`Д ${stamp}`, { section_id: 999999 });
check('несуществующий раздел при создании: 409, карточка не создана', missing.status === 409 && !(await ref()).cards.some((x) => x.title === `Д ${stamp}`), missing.status);
const groups = (await s.api('/groups')).data;
const project = (await s.api('/projects', { method: 'POST', body: { title: `Разделы ${stamp}`, group_id: groups[0].id } })).data;
const wallTry = await s.api('/notes', { method: 'POST', body: { scope: 'wall', node_id: project.id, title: 'К', card_type: 'data', content_html: '', content_md: '', section_id: W.id } });
check('раздел справочника нельзя подставить в карточку проекта: 409', wallTry.status === 409, wallTry.status);
const wallOk = await s.api('/notes', { method: 'POST', body: { scope: 'wall', node_id: project.id, title: 'К', card_type: 'data', content_html: '', content_md: '' } });
check('карточка сводной без раздела создаётся, section_id равен 0', wallOk.status === 201 && wallOk.data.section_id === 0, wallOk.data);
const wallGet = (await s.api(`/projects/${project.id}/wall`)).data;
check('сводная проекта отдаёт свои пустые разделы и unsectioned', Array.isArray(wallGet.sections) && wallGet.sections.length === 0 && wallGet.unsectioned === 1, wallGet);

console.log('\nПеренос карточки');
const before = (await find(d.id)).updated_at;
const mv = await s.api(`/reference/cards/${d.id}/section`, { method: 'POST', body: { section_id: L.id } });
check('перенос: 200, раздел сменился', mv.status === 200 && mv.data.section_id === L.id, mv.data);
check('время правки карточки не изменилось, версий не прибавилось', (await find(d.id)).updated_at === before && mv.data.updated_at === before);
check('обратно «без раздела» (0)', (await s.api(`/reference/cards/${d.id}/section`, { method: 'POST', body: { section_id: 0 } })).data.section_id === 0);
check('несуществующий раздел при переносе: 409', (await s.api(`/reference/cards/${d.id}/section`, { method: 'POST', body: { section_id: 999999 } })).status === 409);
check('отрицательный номер: 400', (await s.api(`/reference/cards/${d.id}/section`, { method: 'POST', body: { section_id: -1 } })).status === 400);
check('без section_id: 400', (await s.api(`/reference/cards/${d.id}/section`, { method: 'POST', body: {} })).status === 400);
check('карточки сводной через этот маршрут нет: 404', (await s.api(`/reference/cards/${wallOk.data.id}/section`, { method: 'POST', body: { section_id: 0 } })).status === 404);
const task = (await s.api('/nodes', { method: 'POST', body: { parent_id: project.directions[0].id, title: 'Задача' } })).data;
const post = (await s.api('/notes', { method: 'POST', body: { node_id: task.id, title: 'Пост', content_html: '<p>x</p>', content_md: 'x' } })).data;
check('пост задачи через этот маршрут: 404, у поста section_id в ответе нет', (await s.api(`/reference/cards/${post.id}/section`, { method: 'POST', body: { section_id: 0 } })).status === 404 && !('section_id' in post));
check('несуществующая карточка: 404', (await s.api('/reference/cards/99999999/section', { method: 'POST', body: { section_id: 0 } })).status === 404);

console.log('\nПравка и порядок не трогают раздел');
const edit = await s.api(`/notes/${a.id}`, { method: 'PATCH', body: { title: `А2 ${stamp}`, card_type: 'link', updated_at: a.updated_at } });
check('правка текста и типа оставляет раздел', edit.status === 200 && edit.data.section_id === W.id && edit.data.card_type === 'link', edit.data);
const ids = (await ref()).cards.map((x) => x.id).reverse();
const ro = await s.api('/notes/reorder', { method: 'POST', body: { scope: 'reference', ids } });
check('порядок карточек справочника работает, раздел сохранён', ro.status === 200 && (await find(a.id)).section_id === W.id && (await ref()).cards[0].id === ids[0]);

console.log('\nПереименование, порядок, удаление');
const ren = await put([{ id: P.id, name: 'Личное и семья' }, { id: W.id, name: `Работа ${stamp}` }, { id: L.id, name: 'Сайты' }]);
check('порядок сменился, номера прежние, названия обновились', ren.status === 200 && ren.data.sections.map((x) => x.id).join() === [P.id, W.id, L.id].join() && ren.data.sections[0].name === 'Личное и семья', ren.data);
check('после переименования карточки на месте', (await find(a.id)).section_id === W.id && (await find(c.id)).section_id === P.id);
check('чужой номер: 409, список не изменился', (await put([{ id: 999999, name: 'Левый' }])).status === 409 && (await ref()).sections.length === 3);
check('один номер дважды: 409', (await put([{ id: W.id, name: 'Один' }, { id: W.id, name: 'Два' }])).status === 409);
const del = await put([{ id: W.id, name: `Работа ${stamp}` }, { id: L.id, name: 'Сайты' }]);
check('удаление «Личное и семья»: осталось два раздела', del.status === 200 && del.data.sections.length === 2);
check('карточка удалённого раздела осталась и стала «без раздела»', (await find(c.id))?.section_id === 0 && (await find(c.id)).title === `В ${stamp}`);
check('карточки оставшегося раздела не тронуты', (await find(a.id)).section_id === W.id && (await find(b.id)).section_id === W.id);
check('число карточек без раздела выросло на удалённую', (await ref()).unsectioned === (await ref()).cards.filter((x) => x.section_id === 0).length);
const again = await put([{ name: 'Личное и семья' }]);
check('новый раздел с прежним названием получает новый номер, старые карточки в него не возвращаются', again.data.sections[0].id !== P.id && again.data.sections[0].count === 0 && (await find(c.id)).section_id === 0);
check('номера не переиспользуются: все прежние номера меньше нового', again.data.sections[0].id > Math.max(W.id, P.id, L.id));
check('карточки удалённых разделов (А, Б) ушли в «без раздела»', (await find(a.id)).section_id === 0 && (await find(b.id)).section_id === 0);

console.log('\nКлиент');
const login = `c${stamp.slice(-8)}`;
await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент', password: `Pw-${stamp}-ok`, projects: [project.id] } });
const cl = await new Session().login(login, `Pw-${stamp}-ok`);
check('PUT /reference/sections клиенту: 403', (await put([{ name: 'Хак' }], cl)).status === 403);
check('перенос карточки клиенту: 403', (await cl.api(`/reference/cards/${c.id}/section`, { method: 'POST', body: { section_id: 0 } })).status === 403);
check('GET /reference клиенту: 403', (await cl.api('/reference')).status === 403);
check('создание карточки справочника клиентом: 403', (await cl.api('/notes', { method: 'POST', body: { scope: 'reference', title: 'х', card_type: 'data', content_html: '', content_md: '', section_id: 1 } })).status === 403);
check('после попыток клиента список разделов прежний', (await ref()).sections.length === 1);
const anon = new Session();
check('без входа: 401 или 403', [401, 403].includes((await anon.raw(s.rest + '/reference/sections', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{"sections":[]}' })).status));

console.log('\nУборка');
for (const id of [a.id, b.id, c.id, d.id]) await s.api(`/notes/${id}`, { method: 'DELETE' });
await put([]);
check('разделов нет, тестовые карточки удалены', (await ref()).sections.length === 0 && !(await ref()).cards.some((x) => x.title.includes(stamp)));
summary();
