// Сценарий живых запросов шага 4.4: поиск (GET /search), схема 3, права, архив, поиск без индекса.
// Запуск: node tools/stand/rest-4.4.mjs (стенд поднят через tools/stand/up.sh; STAND_DIR нужен для клиентской роли и проверки без индекса)
import '../../tests/dom.mjs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Session, BASE, check, summary } from './client.mjs';
import { noteFromMarkdown, disposeConverter } from '../../src/js/editor/convert.js';

const s = await new Session().login();
const stamp = String(Date.now());
const groups = (await s.api('/groups')).data;

// Уникальные «слова» из согласных: окончаний нет, поэтому основа равна слову, а чужих данных они не находят.
const word = (alphabet) => [...stamp].map((d) => alphabet[Number(d)]).join('');
const uw = word('бвгджзклмн');
const uq = word('пртфхцчшщс');

const mkProject = async (title) => (await s.api('/projects', { method: 'POST', body: { title, group_id: groups[0].id } })).data;
const mk = async (parent_id, title, extra) => {
  const node = (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
  if (extra) await s.api(`/nodes/${node.id}`, { method: 'PATCH', body: extra });
  return node;
};
const note = async (node_id, title, md) => {
  const c = noteFromMarkdown(md);
  return (await s.api('/notes', { method: 'POST', body: { node_id, title, content_html: c.html, content_md: c.md } })).data;
};
const card = async (scope, node_id, title, card_type, md) => {
  const c = md ? noteFromMarkdown(md) : { html: '', md: '' };
  const body = { scope, title, card_type, content_html: c.html, content_md: c.md };
  if (node_id) body.node_id = node_id;
  return (await s.api('/notes', { method: 'POST', body })).data;
};
const find = async (q, { archive = false, limit, session = s } = {}) => {
  const qs = new URLSearchParams({ q });
  if (archive) qs.set('archive', '1');
  if (limit) qs.set('limit', String(limit));
  return session.api(`/search?${qs}`);
};
const group = (r, g) => r.data[g].items;
const names = (r, g) => group(r, g).map((i) => i.title ?? '').sort().join('|');
const allIds = (rr) => ['nodes', 'notes', 'cards'].flatMap((g) => group(rr, g).map((i) => i.id));
const has = (r, g, id) => group(r, g).some((i) => i.id === id);

// ---------- Данные ----------
const P = await mkProject(`Проект ${uw}`);
const d1 = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const d2 = await mk(P.id, 'Вёрстка');
const t1 = await mk(d1.id, `Главная страница ${uw}`);
const t2 = await mk(d1.id, `Страницы услуг ${uw}`);
const t3 = await mk(d2.id, `Форма записи ${uw}`, { status: 'in_progress' });
const sub = await mk(t3.id, `Валидация формы ${uw}`);
const n1 = await note(t1.id, 'Поля формы', `Имя, телефон. Обсудить ТЗ с заказчиком. ${uw}`);
const n2 = await note(t1.id, null, `Отзывы пациентов собрать ${uw}`);
const n3 = await note(t2.id, `${uw} в названии`, 'Короткий текст');
const n4 = await note(t2.id, null, `Короткий текст, а ${uw} только в тексте`);
const n5 = await note(t3.id, 'Сайт', `Страница: www.example.com ${uw}`);
const n6 = await note(sub.id, null, `Ёлка на главной ${uw}`);
const n7 = await note(sub.id, null, `елка внизу ${uw}`);
const n8 = await note(t3.id, 'Длинная', `Начало текста. ${'вода '.repeat(80)} иголка ${uw}`);
const pn = await note(P.id, 'Заметка проекта', `Общее по проекту ${uw}`);
const w1 = await card('wall', P.id, 'Доступы к хостингу', 'data', `Панель хостинга ${uw}`);
const w2 = await card('wall', P.id, 'Ссылка на макет', 'link', `[Фигма](https://figma.example.com) ${uw}`);
const r1 = await card('reference', null, `Справочный промт ${uw}`, 'prompt', `Проверь код ${uw}`);

console.log('\nСхема 3 и индекс');
const settings = (await s.raw('/settings/')).status === 200 ? await (await s.raw('/settings/')).text() : '';
check('в настройках сказано, что индекс создан', /полнотекстовый индекс создан/.test(settings));

console.log('\nОшибки запроса');
let r = await find('');
check('пустой запрос — 400 office_short_query', r.status === 400 && r.data.code === 'office_short_query', r.data);
r = await find('x');
check('одна буква — 400', r.status === 400 && r.data.code === 'office_short_query', r.data);
r = await find('!!! ??? %%%');
check('одна пунктуация — 400', r.status === 400, r.data);
r = await find('а'.repeat(201));
check('запрос длиннее 200 знаков — 400 office_too_long', r.status === 400 && r.data.code === 'office_too_long', r.data);
r = await find('а'.repeat(900));
check('запрос длиннее 800 знаков отклоняет схема — 400', r.status === 400, r.data);
r = await s.api(`/search?q=${uw}&limit=0`);
check('limit 0 — 400', r.status === 400);
r = await s.api(`/search?q=${uw}&limit=101`);
check('limit 101 — 400', r.status === 400);
r = await s.api('/search');
check('без q — 400', r.status === 400);
const guest = await fetch(`${s.rest}/search?q=${uw}`);
check('гостю поиск закрыт (401 или 403)', guest.status === 401 || guest.status === 403, guest.status);

console.log('\nЧто находится');
r = await find(uw);
check('по уникальному слову: 5 узлов, 9 заметок, 3 карточки', group(r, 'nodes').length === 5 && group(r, 'notes').length === 9 && group(r, 'cards').length === 3, [group(r, 'nodes').length, group(r, 'notes').length, group(r, 'cards').length]);
check('с индексом поиск идёт через FULLTEXT, а не запасным путём', r.data.engine === 'fulltext', r.data.engine);
check('ответ: q, terms, archive, limit, три группы с items и more', r.data.q === uw && r.data.terms.join() === uw && r.data.archive === false && r.data.limit === 50 && ['nodes', 'notes', 'cards'].every((g) => Array.isArray(r.data[g].items) && r.data[g].more === false), r.data);
check('узлы: проект, задачи и подзадача с видом и статусом', names(r, 'nodes') === [`Валидация формы ${uw}`, `Главная страница ${uw}`, `Проект ${uw}`, `Страницы услуг ${uw}`, `Форма записи ${uw}`].sort().join('|')
  && group(r, 'nodes').find((i) => i.id === P.id).kind === 'project' && group(r, 'nodes').find((i) => i.id === P.id).status === null
  && group(r, 'nodes').find((i) => i.id === t3.id).kind === 'task' && group(r, 'nodes').find((i) => i.id === t3.id).status === 'in_progress'
  && group(r, 'nodes').find((i) => i.id === sub.id).kind === 'subtask', group(r, 'nodes'));
check('заметка с названием выше заметки, где слово только в тексте', group(r, 'notes').findIndex((i) => i.id === n3.id) < group(r, 'notes').findIndex((i) => i.id === n4.id));
check('карточки сводной и справочника с типом и источником', group(r, 'cards').find((i) => i.id === w2.id).card_type === 'link' && group(r, 'cards').find((i) => i.id === w2.id).source === 'wall' && group(r, 'cards').find((i) => i.id === r1.id).source === 'reference');

console.log('\nРусский язык: основы, регистр, ё');
r = await find(`страницу ${uw}`);
check('«страницу» находит «страница» и «Страницы»', has(r, 'nodes', t1.id) && has(r, 'nodes', t2.id), group(r, 'nodes').map((i) => i.title));
check('основа слова вернулась в terms', r.data.terms.join() === `страниц,${uw}`, r.data.terms);
r = await find(`страницы услуг ${uw}`);
check('несколько слов — «и»: остаётся одна задача', group(r, 'nodes').length === 1 && has(r, 'nodes', t2.id), group(r, 'nodes').map((i) => i.title));
r = await find(`услуге ${uw}`);
check('другое окончание того же слова', has(r, 'nodes', t2.id));
r = await find(`ГЛАВНАЯ ${uw}`);
const lower = await find(`главная ${uw}`);
check('регистр запроса не важен: те же результаты, что у строчных', has(r, 'nodes', t1.id) && JSON.stringify(allIds(r)) === JSON.stringify(allIds(lower)), [allIds(r), allIds(lower)]);
r = await find(`главной ${uw}`);
check('«главной» находит и «Главная страница», и текст заметки «на главной»', has(r, 'nodes', t1.id) && has(r, 'notes', n6.id) && has(r, 'notes', n7.id) === false, [group(r, 'nodes').map((i) => i.id), group(r, 'notes').map((i) => i.id)]);
r = await find(`${uw.slice(0, 12)}`);
check('начало слова находит слово целиком', group(r, 'nodes').length === 5, group(r, 'nodes').length);
r = await find(`ёлка ${uw}`);
check('«ёлка» находит и «Ёлка», и «елка»', has(r, 'notes', n6.id) && has(r, 'notes', n7.id), group(r, 'notes').map((i) => i.id));
r = await find(`елка ${uw}`);
check('«елка» находит и «Ёлка», и «елка»', has(r, 'notes', n6.id) && has(r, 'notes', n7.id));
r = await find(`${uw} к`);
check('однобуквенный предлог не ищется и не мешает', r.data.terms.join() === uw && group(r, 'nodes').length === 5, r.data.terms);

console.log('\nСлова, которых нет в индексе: короткие и стоп-слова');
r = await find(`тз ${uw}`);
check('«тз» находит заметку с «ТЗ»', has(r, 'notes', n1.id), group(r, 'notes').map((i) => i.id));
check('«тз» не находит «Отзывы»: поиск по началу слова', !has(r, 'notes', n2.id) && group(r, 'notes').length === 1, group(r, 'notes').map((i) => i.id));
r = await find(`www ${uw}`);
check('стоп-слово «www» находится через LIKE', has(r, 'notes', n5.id) && group(r, 'notes').length === 1, group(r, 'notes').map((i) => i.id));
r = await find(`com ${uw}`);
check('стоп-слово «com» после точки находится', has(r, 'notes', n5.id) && group(r, 'notes').length === 1, group(r, 'notes').map((i) => i.id));
r = await find(`пациентов отз ${uw}`);
check('короткое и обычное слово вместе: «пациентов» + «отз»', has(r, 'notes', n2.id) && group(r, 'notes').length === 1, group(r, 'notes').map((i) => i.id));

console.log('\nОператоры и символы не ломают запрос');
for (const q of [`+${uw}`, `-${uw}`, `"${uw}"`, `(${uw})`, `${uw}*`, `<${uw}>`, `~${uw} @`, `${uw}_x`, `' OR 1=1 -- ${uw}`, `${uw}; DROP TABLE x`, `\\${uw}`, `%${uw}%`]) {
  r = await find(q);
  check(`«${q.replace(uw, 'слово')}»: ответ 200`, r.status === 200 || (r.status === 400 && /office_short_query/.test(r.data.code)), [r.status, r.data.code]);
}
r = await find(`-${uw}`);
check('минус перед словом не исключает его', has(r, 'nodes', P.id));
r = await find(`' OR 1=1 -- ${uw}`);
check('SQL-подобный запрос — просто слова, ничего лишнего не находит', group(r, 'nodes').length === 0 && group(r, 'notes').length === 0, r.data.terms);

console.log('\nФрагмент и путь');
r = await find(`иголк ${uw}`);
const long = group(r, 'notes').find((i) => i.id === n8.id);
check('длинная заметка: фрагмент с найденным словом, начало и конец обрезаны', long && /иголка/.test(long.snippet) && long.snippet.startsWith('…') && long.snippet.length <= 250 && !/\n/.test(long.snippet), long?.snippet);
r = await find(uw);
const byId = (g, id) => group(r, g).find((i) => i.id === id);
const pathOf = (g, id) => byId(g, id).path.map((p) => p.title).join(' / ');
check('путь задачи: проект / направление', pathOf('nodes', t1.id) === `Проект ${uw} / Общее`, pathOf('nodes', t1.id));
check('путь подзадачи: проект / направление / задача', pathOf('nodes', sub.id) === `Проект ${uw} / Вёрстка / Форма записи ${uw}`, pathOf('nodes', sub.id));
check('у проекта пути нет', byId('nodes', P.id).path.length === 0);
check('путь заметки задачи заканчивается задачей, ссылка с якорем заметки', pathOf('notes', n1.id) === `Проект ${uw} / Общее / Главная страница ${uw}` && byId('notes', n1.id).url === `${BASE}/task/${t1.id}/#note-${n1.id}`, byId('notes', n1.id));
check('путь заметки подзадачи: до подзадачи', pathOf('notes', n6.id) === `Проект ${uw} / Вёрстка / Форма записи ${uw} / Валидация формы ${uw}`);
check('заметка проекта: путь — проект, ссылка на проект', pathOf('notes', pn.id) === `Проект ${uw}` && byId('notes', pn.id).url === `${BASE}/project/${P.id}/`, byId('notes', pn.id));
check('карточка сводной: путь проект / Информация, ссылка с якорем карточки', pathOf('cards', w1.id) === `Проект ${uw} / Информация` && byId('cards', w1.id).url === `${BASE}/project/${P.id}/wall/#card-${w1.id}`, byId('cards', w1.id));
check('карточка справочника: путь «Справочник», ссылка с якорем', pathOf('cards', r1.id) === 'Справочник' && byId('cards', r1.id).url === `${BASE}/reference/#card-${r1.id}` && byId('cards', r1.id).project_id === null);
check('ссылка задачи ведёт на экран задачи, проекта — на проект', byId('nodes', t1.id).url === `${BASE}/task/${t1.id}/` && byId('nodes', P.id).url === `${BASE}/project/${P.id}/`);
check('у заметки без названия title = null, фрагмент есть', byId('notes', n2.id).title === null && /Отзывы/.test(byId('notes', n2.id).snippet));
check('у узла фрагмента нет', byId('nodes', t1.id).snippet === '');
check('ничего не архивное', ['nodes', 'notes', 'cards'].every((g) => group(r, g).every((i) => i.archived === false)));

console.log('\nЛимит');
r = await find(uw, { limit: 2 });
check('limit 2: по две записи в группе и more', group(r, 'nodes').length === 2 && group(r, 'notes').length === 2 && group(r, 'cards').length === 2 && r.data.nodes.more && r.data.notes.more && r.data.cards.more && r.data.limit === 2, [r.data.nodes.more, r.data.notes.more, r.data.cards.more]);
r = await find(uw, { limit: 3 });
check('limit 3: карточек ровно три, more ложно', group(r, 'cards').length === 3 && r.data.cards.more === false);

console.log('\nАрхив');
const Q = await mkProject(`Архив ${uq}`);
const q1 = (await s.api(`/projects/${Q.id}/tree`)).data.directions[0];
const q2 = await mk(Q.id, 'Старое');
const a1 = await mk(q1.id, `Живая задача ${uq}`);
const a2 = await mk(q1.id, `Задача для архива ${uq}`);
const a3 = await mk(q2.id, `Старая задача ${uq}`);
const an2 = await note(a2.id, 'Заметка архивной задачи', `Текст ${uq}`);
const an3 = await note(a3.id, 'Заметка старой задачи', `Текст ${uq}`);
const aw = await card('wall', Q.id, `Карточка проекта ${uq}`, 'data', `Данные ${uq}`);
r = await find(uq);
check('до архива находится всё: проект, 3 задачи, 2 заметки, карточка', group(r, 'nodes').length === 4 && group(r, 'notes').length === 2 && group(r, 'cards').length === 1, [group(r, 'nodes').length, group(r, 'notes').length, group(r, 'cards').length]);

await s.api(`/nodes/${a2.id}/archive`, { method: 'POST' });
r = await find(uq);
check('архивная задача и её заметка скрыты', !has(r, 'nodes', a2.id) && !has(r, 'notes', an2.id) && has(r, 'nodes', a1.id) && has(r, 'notes', an3.id));
r = await find(uq, { archive: true });
check('с флажком архива они видны и помечены, остальное не помечено', has(r, 'nodes', a2.id) && has(r, 'notes', an2.id) && byIdOf(r, 'nodes', a2.id).archived === true && byIdOf(r, 'notes', an2.id).archived === true && byIdOf(r, 'nodes', a1.id).archived === false);
function byIdOf(rr, g, id) { return group(rr, g).find((i) => i.id === id); }

await s.api(`/nodes/${q2.id}/archive`, { method: 'POST' });
r = await find(uq);
check('архивное направление скрывает задачу и заметку внутри, хотя у них своего флага нет', !has(r, 'nodes', a3.id) && !has(r, 'notes', an3.id));
r = await find(uq, { archive: true });
check('с флажком они видны и помечены «в архиве» через предка', byIdOf(r, 'nodes', a3.id)?.archived === true && byIdOf(r, 'notes', an3.id)?.archived === true);
r = await find('старое', { archive: true });
check('направление ищется как узел (вид direction) и помечено', group(r, 'nodes').some((i) => i.id === q2.id && i.kind === 'direction' && i.archived === true), group(r, 'nodes').map((i) => [i.kind, i.title]));

await s.api(`/nodes/${Q.id}/archive`, { method: 'POST' });
r = await find(uq);
check('архивный проект скрывает всё: узлы, заметки, карточку сводной', allIds(r).length === 0, allIds(r));
r = await find(uq, { archive: true });
check('с флажком видно всё, в том числе карточку сводной, всё помечено', group(r, 'nodes').length === 4 && group(r, 'notes').length === 2 && group(r, 'cards').length === 1 && ['nodes', 'notes', 'cards'].every((g) => group(r, g).every((i) => i.archived === true)), [group(r, 'nodes').length, group(r, 'notes').length, group(r, 'cards').length]);
check('флажок archive=true в ответе', r.data.archive === true);
r = await s.api(`/search?q=${uq}&archive=true`);
check('archive=true как слово тоже работает', r.status === 200 && r.data.archive === true && group(r, 'nodes').length === 4);
await s.api(`/nodes/${Q.id}/restore`, { method: 'POST' });
r = await find(uq);
check('проект вернулся: направление и задача в нём всё ещё в архиве, остальное видно', has(r, 'nodes', a1.id) && has(r, 'cards', aw.id) && !has(r, 'nodes', a3.id) && !has(r, 'nodes', a2.id));
await s.api(`/nodes/${q2.id}/restore`, { method: 'POST' });
await s.api(`/nodes/${a2.id}/restore`, { method: 'POST' });
r = await find(uq);
check('после возврата всего — снова всё (4, 2, 1)', group(r, 'nodes').length === 4 && group(r, 'notes').length === 2 && group(r, 'cards').length === 1);

console.log('\nИзменения сразу видны в поиске');
const fresh = await note(t1.id, null, `Свежая запись про ${uw} и квазар`);
r = await find(`квазар ${uw}`);
check('новая заметка находится сразу', has(r, 'notes', fresh.id));
const cur = (await s.api(`/notes/${fresh.id}`)).data;
const c2 = noteFromMarkdown(`Теперь про ${uw} и пульсар`);
await s.api(`/notes/${fresh.id}`, { method: 'PATCH', body: { updated_at: cur.updated_at, content_html: c2.html, content_md: c2.md } });
r = await find(`квазар ${uw}`);
check('после правки старый текст не находится', !has(r, 'notes', fresh.id));
r = await find(`пульсар ${uw}`);
check('новый текст находится', has(r, 'notes', fresh.id));
await s.api(`/notes/${fresh.id}`, { method: 'DELETE' });
r = await find(`пульсар ${uw}`);
check('после удаления не находится', !has(r, 'notes', fresh.id));
await s.api(`/nodes/${t2.id}`, { method: 'PATCH', body: { title: `Прайс-лист ${uw}` } });
r = await find(`страницы услуг ${uw}`);
check('переименованная задача: по старому названию не находится', !has(r, 'nodes', t2.id));
r = await find(`прайс ${uw}`);
check('по новому находится', has(r, 'nodes', t2.id));
await s.api(`/nodes/${t2.id}`, { method: 'PATCH', body: { title: `Страницы услуг ${uw}` } });

console.log('\nПрава: клиент-участник');
if (process.env.STAND_DIR) {
  execFileSync('php', [fileURLToPath(new URL('./install.php', import.meta.url)), `${process.env.STAND_DIR}/wp`, BASE, 'member', String(P.id)], { stdio: 'pipe' });
  const client = await new Session().login('client', 'client-pass-1');
  r = await find(uw, { session: client });
  check('клиент находит узлы своего проекта (5) и открытые заметки (новые видны по умолчанию, № 236); карточки не отдаются', r.status === 200 && group(r, 'nodes').length === 5 && group(r, 'notes').length > 0 && has(r, 'notes', n5.id) && group(r, 'cards').length === 0, [r.status, group(r, 'nodes').length, group(r, 'notes').length, group(r, 'cards').length]);
  await s.api(`/notes/${n5.id}`, { method: 'PATCH', body: { client_visible: false } });
  r = await find(uw, { session: client });
  check('скрытая от клиента заметка не находится', !has(r, 'notes', n5.id));
  await s.api(`/notes/${n5.id}`, { method: 'PATCH', body: { client_visible: true } });
  check('справочник клиенту не показывается', !has(r, 'cards', r1.id));
  r = await find(uq, { session: client, archive: true });
  check('чужой проект (даже архивный флажком) клиенту не виден', r.status === 200 && allIds(r).length === 0, allIds(r));
  r = await find('справочный промт', { session: client });
  check('справочник по названию клиенту не виден', allIds(r).length === 0 || !has(r, 'cards', r1.id));
  await s.api(`/nodes/${t3.id}/archive`, { method: 'POST' });
  r = await find(uw, { session: client });
  check('архив у клиента работает так же: архивная задача и её заметки скрыты', !has(r, 'nodes', t3.id) && !has(r, 'notes', n5.id) && !has(r, 'nodes', sub.id));
  await s.api(`/nodes/${t3.id}/restore`, { method: 'POST' });
} else {
  console.log('  (STAND_DIR не задан: проверка клиентской роли пропущена)');
}

console.log('\nПоиск без полнотекстового индекса');
if (process.env.STAND_DIR) {
  const install = (phase) => JSON.parse(execFileSync('php', [fileURLToPath(new URL('./install.php', import.meta.url)), `${process.env.STAND_DIR}/wp`, BASE, phase], { stdio: 'pipe' }).toString().trim().split('\n').pop());
  const queries = [uw, `страницу ${uw}`, `тз ${uw}`, `www ${uw}`, `елка ${uw}`, `иголк ${uw}`, `пациентов отз ${uw}`];
  const snapshot = async () => Promise.all(queries.map(async (q) => { const rr = await find(q); return `${rr.status}:${allIds(rr).sort((a, b) => a - b).join(',')}`; }));
  const withIndex = await snapshot();
  const dropped = install('fulltext-drop');
  check('индексы убраны, статус в настройках: нет индекса', dropped.ready === false && dropped.missing.length === 2, dropped);
  r = await find(`страницу ${uw}`);
  check('без индекса ответ сообщает engine = like', r.status === 200 && r.data.engine === 'like', r.data.engine);
  const without = await snapshot();
  check('без индекса те же результаты на семи запросах (через LIKE)', JSON.stringify(withIndex) === JSON.stringify(without), [withIndex, without]);
  const settingsNo = await (await s.raw('/settings/')).text();
  check('в настройках предупреждение «индекса нет»', /индекса нет/.test(settingsNo));
  const restored = install('fulltext');
  check('индексы созданы заново, статус: готово', restored.ready === true && restored.missing.length === 0, restored);
  r = await find(`страницу ${uw}`);
  check('после восстановления снова engine = fulltext', r.data.engine === 'fulltext', r.data.engine);
  const again = await snapshot();
  check('с индексом результаты те же', JSON.stringify(withIndex) === JSON.stringify(again), [withIndex, again]);
  const twice = install('fulltext');
  check('повторное создание безопасно', twice.ready === true);
} else {
  console.log('  (STAND_DIR не задан: проверка без индекса пропущена)');
}

// Очистка: справочник возвращается к исходному состоянию
await s.api(`/notes/${r1.id}`, { method: 'DELETE' });
void n4; void n7; void w1;

disposeConverter();
summary();
