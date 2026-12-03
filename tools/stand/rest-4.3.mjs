// Сценарий живых запросов шага 4.3: стена карточек (сводная проекта, справочник), обмен Markdown.
// Запуск: node tools/stand/rest-4.3.mjs (стенд поднят через tools/stand/up.sh; STAND_DIR нужен для проверки клиентского доступа)
import '../../tests/dom.mjs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Session, BASE, check, summary } from './client.mjs';
import { parseMarkdown, buildPayload } from '../../src/js/markdown/parse.js';
import { noteFromMarkdown, disposeConverter } from '../../src/js/editor/convert.js';

const s = await new Session().login();
const stamp = Date.now();
const groups = (await s.api('/groups')).data;

const mkProject = async (title) => (await s.api('/projects', { method: 'POST', body: { title, group_id: groups[0].id } })).data;
const mk = async (parent_id, title, extra) => {
  const node = (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
  if (extra) await s.api(`/nodes/${node.id}`, { method: 'PATCH', body: extra });
  return node;
};
const card = (scope, node_id, title, card_type, md = '') => {
  const c = md ? noteFromMarkdown(md) : { html: '', md: '' };
  const body = { scope, title, card_type, content_html: c.html, content_md: c.md };
  if (node_id) body.node_id = node_id;
  return s.api('/notes', { method: 'POST', body });
};
const wall = async (id) => (await s.api(`/projects/${id}/wall`)).data;
const reference = async () => (await s.api('/reference')).data;
const names = (w) => w.cards.map((c) => c.title).join('|');
const reorder = (scope, ids, project_id) => s.api('/notes/reorder', { method: 'POST', body: { scope, ids, ...(project_id ? { project_id } : {}) } });
const exportOf = (id, mode) => s.api(`/export/${id}?mode=${mode}`);

console.log('\nПодготовка проекта');
const project = await mkProject(`Стена ${stamp}`);
const dir = project.directions[0].id;
const task = await mk(dir, 'Главная', { status: 'in_progress' });
await s.api('/notes', { method: 'POST', body: { node_id: project.id, title: 'Заметка проекта', content_html: '<p>Заметка</p>', content_md: 'Заметка' } });
await s.api('/notes', { method: 'POST', body: { node_id: task.id, content_html: '<p>Заметка задачи</p>', content_md: 'Заметка задачи' } });

console.log('\nСоздание карточек');
let r = await s.api(`/projects/${project.id}/wall`);
check('пустая стена: 200, карточек нет, четыре типа с нулями', r.status === 200 && r.data.total === 0 && Object.keys(r.data.types).join() === 'data,link,contact,prompt' && Object.values(r.data.types).every((n) => n === 0), r);

r = await card('wall', project.id, 'Доступы к хостингу', 'data', 'Панель: https://example.com/panel\n\n| Поле | Значение |\n| --- | --- |\n| Логин | admin |');
const c1 = r.data;
check('карточка данных: 201', r.status === 201 && c1.scope === 'wall' && c1.card_type === 'data', r);
check('у карточки заголовок, Markdown, project_id и node_id — корень проекта', c1.title === 'Доступы к хостингу' && c1.project_id === project.id && c1.node_id === project.id && c1.md.includes('Панель'), c1);
check('таблица и ссылка попали в HTML показа', c1.view.includes('table-wrap') && c1.view.includes('target="_blank"'), c1.view);
check('закреп у карточки выключен', c1.pinned === false);

const c2 = (await card('wall', project.id, 'Сайт заказчика', 'link')).data;
check('карточка с пустым телом допустима (заголовок есть)', c2 && c2.title === 'Сайт заказчика' && c2.html === '' && c2.card_type === 'link', c2);
const c3 = (await card('wall', project.id, 'Иван, технолог', 'contact', 'Телефон: +7 900 000-00-00')).data;
const c4 = (await card('wall', project.id, 'Проверка вёрстки', 'prompt', '```prompt title="Проверка"\nПроверь разметку формы.\n```')).data;
check('блок промта в карточке сохранён и показан с кнопкой копирования', c4.view.includes('class="prompt"') && c4.view.includes('prompt__copy'), c4.view);
const c5 = (await card('wall', project.id, 'Без типа', undefined, 'текст')).data;
check('тип по умолчанию — данные', c5.card_type === 'data', c5);

let w = await wall(project.id);
check('порядок — по созданию', names(w) === 'Доступы к хостингу|Сайт заказчика|Иван, технолог|Проверка вёрстки|Без типа', names(w));
check('позиции подряд с единицы', w.cards.map((c) => c.position).join() === '1,2,3,4,5', w.cards.map((c) => c.position));
check('счётчики по типам', w.total === 5 && w.types.data === 2 && w.types.link === 1 && w.types.contact === 1 && w.types.prompt === 1, w.types);

console.log('\nКарточки не смешиваются с заметками задач');
r = await s.api(`/nodes/${project.id}/notes`);
check('заметки проекта без карточек', r.data.length === 1 && r.data[0].title === 'Заметка проекта', r.data.map((n) => n.title));
r = await s.api(`/nodes/${task.id}/notes`);
check('заметки задачи без карточек', r.data.length === 1);
check('у заметки задачи scope task и нет типа', (await s.api(`/nodes/${project.id}/notes`)).data[0].scope === 'task' && (await s.api(`/nodes/${project.id}/notes`)).data[0].card_type === null);
r = await s.api(`/projects/${project.id}/tree`);
check('дерево проекта карточек не знает', !JSON.stringify(r.data).includes('Доступы к хостингу'));

console.log('\nПроверки при создании');
r = await card('wall', project.id, '', 'data', 'текст');
check('без заголовка → 400 office_title_required', r.status === 400 && r.data.code === 'office_title_required', r);
r = await card('wall', project.id, '   \n  ', 'data');
check('заголовок из пробелов → 400', r.status === 400, r);
r = await s.api('/notes', { method: 'POST', body: { scope: 'wall', node_id: project.id, content_html: '<p>x</p>' } });
check('заголовок не передан → 400', r.status === 400 && r.data.code === 'office_title_required', r);
r = await card('wall', project.id, 'Т', 'secret');
check('неизвестный тип → 400', r.status === 400, r);
r = await card('wall', project.id, 'Т'.repeat(300), 'data');
check('слишком длинный заголовок → 400', r.status === 400, r);
r = await card('wall', task.id, 'Т', 'data');
check('сводная у задачи → 400 office_bad_target', r.status === 400 && r.data.code === 'office_bad_target', r);
r = await card('wall', dir, 'Т', 'data');
check('сводная у направления → 400', r.status === 400, r);
r = await card('wall', 99999999, 'Т', 'data');
check('сводная несуществующего проекта → 404', r.status === 404, r);
r = await s.api('/notes', { method: 'POST', body: { scope: 'wall', title: 'Т', content_html: '' } });
check('сводная без проекта → 400', r.status === 400, r);
r = await s.api('/notes', { method: 'POST', body: { node_id: project.id, card_type: 'data', content_html: '<p>x</p>' } });
check('тип у обычной заметки → 400 office_not_card', r.status === 400 && r.data.code === 'office_not_card', r);
r = await s.api('/notes', { method: 'POST', body: { scope: 'bogus', title: 'Т', content_html: '' } });
check('неизвестный scope → 400', r.status === 400, r);
r = await s.api('/notes', { method: 'POST', body: { node_id: project.id, content_html: '' } });
check('пустая заметка задачи по-прежнему → 400 office_empty', r.status === 400 && r.data.code === 'office_empty', r);
r = await s.api('/notes', { method: 'POST', body: { node_id: project.id, title: 'Без тела', content_html: '<p></p>' } });
check('пустая заметка с заголовком по-прежнему → 400', r.status === 400, r);
const evil = await card('wall', project.id, 'Очистка', 'data');
await s.api(`/notes/${evil.data.id}`, { method: 'PATCH', body: { updated_at: evil.data.updated_at, content_html: '<p>ок</p><script>alert(1)</script><img src="http://evil/x.png"><a href="javascript:alert(1)">х</a>' } });
const evilNow = (await s.api(`/notes/${evil.data.id}`)).data;
check('HTML карточки очищается на сервере', !/script|evil|javascript/.test(evilNow.html), evilNow.html);
await s.api(`/notes/${evil.data.id}`, { method: 'DELETE' });

console.log('\nПравка карточки');
r = await s.api(`/notes/${c1.id}`, { method: 'PATCH', body: { title: 'Новое имя' } });
check('заголовок без версии → 400', r.status === 400 && r.data.code === 'office_need_version', r);
r = await s.api(`/notes/${c1.id}`, { method: 'PATCH', body: { updated_at: c1.updated_at, card_type: 'contact' } });
check('смена только типа: 200, тип новый, текст прежний', r.status === 200 && r.data.card_type === 'contact' && r.data.md === c1.md, r);
let revisions = (await s.api(`/notes/${c1.id}/revisions`)).data;
check('смена типа версию не создаёт', revisions.length === 0, revisions);
const afterType = r.data;
r = await s.api(`/notes/${c1.id}`, { method: 'PATCH', body: { updated_at: afterType.updated_at, title: 'Доступы', content_html: '<p>Обновлено</p>', content_md: 'Обновлено', card_type: 'data' } });
check('правка заголовка, текста и типа: 200', r.status === 200 && r.data.title === 'Доступы' && r.data.card_type === 'data' && r.data.md === 'Обновлено', r);
revisions = (await s.api(`/notes/${c1.id}/revisions`)).data;
check('текст попал в версии', revisions.length === 1 && revisions[0].excerpt.includes('Панель'), revisions);
let c1now = r.data;
await new Promise((done) => setTimeout(done, 1100));
await s.api(`/notes/${c1.id}`, { method: 'PATCH', body: { updated_at: c1now.updated_at, content_html: '<p>Обновлено ещё раз</p>', content_md: 'Обновлено ещё раз' } });
r = await s.api(`/notes/${c1.id}`, { method: 'PATCH', body: { updated_at: afterType.updated_at, title: 'Моя версия' } });
check('защита от затирания: старая версия → 409 с текущей карточкой', r.status === 409 && r.data.data?.current?.title === 'Доступы', r);
c1now = r.data.data.current;
r = await s.api(`/notes/${c1.id}`, { method: 'PATCH', body: { updated_at: c1now.updated_at, title: '' } });
check('очистка заголовка → 400', r.status === 400 && r.data.code === 'office_title_required', r);
r = await s.api(`/notes/${c1.id}`, { method: 'PATCH', body: { updated_at: c1now.updated_at, content_html: '', content_md: '' } });
check('очистка тела карточки допустима', r.status === 200 && r.data.html === '', r);
r = await s.api(`/notes/${c1.id}`, { method: 'PATCH', body: { is_pinned: true } });
check('закрепить карточку нельзя → 400 office_no_pin', r.status === 400 && r.data.code === 'office_no_pin', r);
r = await s.api(`/notes/${c1.id}`, { method: 'PATCH', body: { updated_at: r.data?.updated_at ?? c1now.updated_at, card_type: 'nope' } });
check('неизвестный тип при правке → 400', r.status === 400, r);
const plain = (await s.api(`/nodes/${project.id}/notes`)).data[0];
r = await s.api(`/notes/${plain.id}`, { method: 'PATCH', body: { updated_at: plain.updated_at, card_type: 'data' } });
check('тип у заметки задачи → 400 office_not_card', r.status === 400 && r.data.code === 'office_not_card', r);
r = await s.api(`/notes/${plain.id}`, { method: 'PATCH', body: { updated_at: plain.updated_at, title: '' } });
check('заметке проекта заголовок по-прежнему необязателен', r.status === 200 && r.data.title === null, r);

console.log('\nПорядок');
w = await wall(project.id);
const ids = w.cards.map((c) => c.id);
const rotated = [ids[4], ids[0], ids[1], ids[2], ids[3]];
r = await reorder('wall', rotated, project.id);
check('reorder: 200, порядок возвращён', r.status === 200 && r.data.ids.join() === rotated.join(), r);
w = await wall(project.id);
check('порядок сохранился', w.cards.map((c) => c.id).join() === rotated.join(), w.cards.map((c) => c.id));
check('позиции перенумерованы подряд', w.cards.map((c) => c.position).join() === '1,2,3,4,5', w.cards.map((c) => c.position));
r = await reorder('wall', ids.slice(1), project.id);
check('неполный список → 409 office_stale', r.status === 409 && r.data.code === 'office_stale', r);
r = await reorder('wall', [...ids, 99999999], project.id);
check('лишний id → 409', r.status === 409, r);
r = await reorder('wall', [ids[0], ids[0], ids[1], ids[2], ids[3]], project.id);
check('повтор id → 409', r.status === 409, r);
w = await wall(project.id);
check('после отказов порядок прежний', w.cards.map((c) => c.id).join() === rotated.join());
const plainIds = (await s.api(`/nodes/${project.id}/notes`)).data.map((n) => n.id);
r = await reorder('wall', [...rotated, ...plainIds], project.id);
check('заметки проекта в порядок стены не входят → 409', r.status === 409, r);
r = await reorder('wall', rotated);
check('без project_id → 400', r.status === 400, r);
r = await reorder('reference', rotated);
check('чужие карточки в справочник → 409', r.status === 409, r);
r = await reorder('bogus', rotated);
check('неизвестная стена → 400', r.status === 400, r);
r = await reorder('wall', rotated, task.id);
check('порядок у задачи → 400', r.status === 400, r);
r = await reorder('wall', [], project.id);
check('пустой список при непустой стене → 409', r.status === 409, r);
const newcomer = (await card('wall', project.id, 'Новенькая', 'data', 'х')).data;
w = await wall(project.id);
check('новая карточка встаёт в конец', w.cards.at(-1).id === newcomer.id && w.cards.at(-1).position === 6, w.cards.map((c) => c.position));
await s.api(`/notes/${newcomer.id}`, { method: 'DELETE' });

console.log('\nСправочник');
r = await reference();
const refBefore = r.total;
const refA = (await card('reference', null, `Справочная ${stamp}`, 'prompt', '```prompt title="Рецензия"\nПроверь код.\n```')).data;
check('карточка справочника: 201, без проекта и узла', refA && refA.scope === 'reference' && refA.project_id === null && refA.node_id === null && refA.card_type === 'prompt', refA);
const refB = (await card('reference', null, `Ссылка ${stamp}`, 'link', '[Документация](https://example.com/docs)')).data;
r = await reference();
check('в справочнике две новые карточки в конце по порядку', r.total === refBefore + 2 && r.cards.at(-2).id === refA.id && r.cards.at(-1).id === refB.id, r.cards.map((c) => c.title));
check('в справочнике project_id пуст', r.project_id === null);
const refOrder = r.cards.map((c) => c.id);
const swapped = [...refOrder.slice(0, -2), refB.id, refA.id];
r = await reorder('reference', swapped);
check('порядок справочника меняется', r.status === 200, r);
check('и сохраняется', (await reference()).cards.map((c) => c.id).join() === swapped.join());
r = await s.api(`/notes/${refA.id}`, { method: 'PATCH', body: { updated_at: refA.updated_at, title: 'Справочная правка', card_type: 'data' } });
check('правка карточки справочника', r.status === 200 && r.data.title === 'Справочная правка' && r.data.card_type === 'data', r);
r = await s.api(`/notes/${refA.id}`);
check('GET карточки справочника', r.status === 200 && r.data.scope === 'reference', r);
r = await s.api(`/notes/${refA.id}/revisions`);
check('версии карточки справочника', r.status === 200 && r.data.length === 1, r);
r = await s.api(`/notes/${refA.id}`, { method: 'PATCH', body: { is_pinned: true } });
check('закреп у карточки справочника → 400', r.status === 400, r);
r = await s.api(`/notes/${refB.id}`, { method: 'DELETE' });
check('удаление карточки справочника', r.status === 200, r);
r = await s.api(`/notes/${refB.id}`);
check('удалённая карточка → 404', r.status === 404, r);
r = await card('reference', null, '', 'data');
check('справочник: заголовок обязателен', r.status === 400, r);
r = await s.api('/notes', { method: 'POST', body: { scope: 'reference', title: 'С узлом', node_id: project.id, content_html: '' } });
check('node_id у справочника игнорируется: карточка без проекта', r.status === 201 && r.data.project_id === null && r.data.node_id === null, r);
await s.api(`/notes/${r.data.id}`, { method: 'DELETE' });

console.log('\nГость и клиент');
const guest = async (path, init = {}) => (await fetch(s.rest + path, { headers: { 'Content-Type': 'application/json' }, ...init })).status;
check('гость не читает сводную', [401, 403].includes(await guest(`/projects/${project.id}/wall`)));
check('гость не читает справочник', [401, 403].includes(await guest('/reference')));
check('гость не меняет порядок', [401, 403].includes(await guest('/notes/reorder', { method: 'POST', body: '{"scope":"reference","ids":[]}' })));
check('гость не создаёт карточку', [401, 403].includes(await guest('/notes', { method: 'POST', body: '{"scope":"reference","title":"x"}' })));
check('гость не читает карточку', [401, 403].includes(await guest(`/notes/${c1.id}`)));
r = await fetch(`${BASE}/project/${project.id}/wall/`, { redirect: 'manual' });
check('страница сводной гостю не открывается', r.status === 302 && /wp-login/.test(r.headers.get('location') ?? ''), r.status);
r = await fetch(`${BASE}/reference/`, { redirect: 'manual' });
check('страница справочника гостю не открывается', r.status === 302 && /wp-login/.test(r.headers.get('location') ?? ''), r.status);

if (process.env.STAND_DIR) {
  execFileSync('php', [fileURLToPath(new URL('./install.php', import.meta.url)), `${process.env.STAND_DIR}/wp`, BASE, 'member', String(project.id)], { stdio: 'pipe' });
  const client = await new Session().login('client', 'client-pass-1');
  r = await client.api(`/projects/${project.id}/wall`);
  check('клиент-участник сводную проекта не читает (шаг 5.1: стена клиенту закрыта)', r.status === 403, r);
  r = await client.api('/reference');
  check('клиент справочник не читает', r.status === 403, r);
  r = await client.api(`/notes/${refA.id}`);
  check('клиент не читает карточку справочника', r.status === 404, r);
  r = await client.api(`/notes/${c1.id}`);
  check('клиент не читает карточку сводной своего проекта (404)', r.status === 404, r);
  const stranger = await mkProject(`Чужой ${stamp}`);
  await card('wall', stranger.id, 'Секрет', 'data', 'пароль');
  r = await client.api(`/projects/${stranger.id}/wall`);
  check('клиент не читает сводную чужого проекта', r.status === 403, r);
  r = await client.api('/notes', { method: 'POST', body: { scope: 'wall', node_id: project.id, title: 'Т', content_html: '' } });
  check('клиент не создаёт карточки', r.status === 403, r);
  r = await client.api(`/notes/${c1.id}`, { method: 'PATCH', body: { updated_at: c1now.updated_at, title: 'Взлом' } });
  check('клиент не правит карточки', r.status === 403, r);
  r = await client.api('/notes/reorder', { method: 'POST', body: { scope: 'wall', project_id: project.id, ids: rotated } });
  check('клиент не меняет порядок', r.status === 403, r);
} else {
  console.log('  (STAND_DIR не задан: проверка клиентского доступа пропущена)');
}

console.log('\nЭкспорт');
const hostBefore = (await exportOf(project.id, 'full')).data;
check('экспорт «Полностью»: сводная в конце проекта', /\n## Информация\n\n### Карточка: /.test(hostBefore.markdown) && hostBefore.markdown.indexOf('## Информация') > hostBefore.markdown.indexOf('## Пост:'), hostBefore.markdown);
check('счётчик карточек в ответе', hostBefore.counts.cards === 5, hostBefore.counts);
check('карточки в порядке стены', [...hostBefore.markdown.matchAll(/^### Карточка: (.*?) \[/gm)].map((m) => m[1]).join('|') === (await wall(project.id)).cards.map((c) => c.title).join('|'), hostBefore.markdown);
check('тип записан словом: данные, ссылка, контакт, промт', ['[ссылка]', '[контакт]', '[промт]', '[данные]'].every((t) => hostBefore.markdown.includes(t)), hostBefore.markdown);
check('блок промта выгружен ограждённым блоком', hostBefore.markdown.includes('```prompt title="Проверка"\nПроверь разметку формы.\n```'));
const brief = (await exportOf(project.id, 'content')).data;
check('«Скопировать проект» сводную не выгружает', !brief.markdown.includes('Информация') && brief.counts.cards === 0, brief);
const taskExport = (await exportOf(task.id, 'full')).data;
check('экспорт задачи без сводной', !taskExport.markdown.includes('Информация') && taskExport.counts.cards === 0);
const dirExport = (await exportOf(dir, 'full')).data;
check('экспорт направления без сводной', !dirExport.markdown.includes('Информация'));
const emptyProject = await mkProject(`Пустая стена ${stamp}`);
check('нет карточек — нет и раздела «Информация»', !(await exportOf(emptyProject.id, 'full')).data.markdown.includes('Информация'));
const tricky = await mkProject(`Хитрая ${stamp}`);
const t1 = (await card('wall', tricky.id, 'Скобки [ссылка] и \\ слэш', 'contact', '### Задача: не задача\n\n## Сводная\n\n```\nнезакрытый блок')).data;
const trickyExport = (await exportOf(tricky.id, 'full')).data;
check('название и тело карточки экранируются, незакрытый блок закрывается', trickyExport.markdown.includes('### Карточка: Скобки \\[ссылка\\] и \\\\ слэш [контакт]') && trickyExport.markdown.includes('\\### Задача: не задача') && trickyExport.markdown.includes('\\## Сводная') && /```\nнезакрытый блок\n```\n$/.test(trickyExport.markdown), trickyExport.markdown);
const noMd = await mkProject(`Без markdown ${stamp}`);
await s.api('/notes', { method: 'POST', body: { scope: 'wall', node_id: noMd.id, title: 'Старая', card_type: 'data', content_html: '<p>Текст без md</p>' } });
const noMdExport = (await exportOf(noMd.id, 'full')).data;
check('нет Markdown у карточки: выгружен текст и есть предупреждение', noMdExport.markdown.includes('### Карточка: Старая [данные]\nТекст без md') && noMdExport.warnings.length === 1, noMdExport);

console.log('\nКруг: экспорт → разбор → импорт → экспорт');
const importInto = async (id, text, depth = 0) => {
  const parsed = parseMarkdown(text, { depth });
  const res = await s.api('/import', { method: 'POST', body: buildPayload(parsed.root, id, noteFromMarkdown) });
  return { parsed, res };
};
let copyOfMain = null;
for (const [label, source] of [['обычный проект', project], ['экранирование', tricky]]) {
  const orig = (await exportOf(source.id, 'full')).data.markdown;
  const copy = await mkProject(source.title);
  await s.api(`/nodes/${copy.directions[0].id}/archive`, { method: 'POST' });
  const { parsed, res } = await importInto(copy.id, orig);
  check(`${label}: разбор без ошибок`, parsed.errors.length === 0, parsed.errors);
  check(`${label}: импорт 201, карточек создано ${parsed.root.cards.length}`, res.status === 201 && res.data.created.cards === parsed.root.cards.length, res);
  if (source === project) copyOfMain = copy;
  const again = (await exportOf(copy.id, 'full')).data.markdown;
  check(`${label}: повторный экспорт совпадает с исходным`, again === orig, again === orig ? '' : { orig, again });
}
const copyWall = await wall(copyOfMain.id);
check('в копии типы и порядок сохранились', copyWall.cards.map((c) => c.card_type).join() === (await wall(project.id)).cards.map((c) => c.card_type).join(), copyWall.cards.map((c) => c.card_type));
check('в копии позиции подряд с единицы', copyWall.cards.map((c) => c.position).join() === '1,2,3,4,5', copyWall.cards.map((c) => c.position));

console.log('\nИмпорт');
let { parsed, res } = await importInto(project.id, '## Сводная\n### Карточка: Из чата [контакт]\nИмя: Пётр\n### Карточка: Пустая [данные]');
check('импорт карточек в существующую сводную: 201, создано 2', res.status === 201 && res.data.created.cards === 2, res);
w = await wall(project.id);
check('новые карточки встали в конец, прежние на месте', w.total === 7 && w.cards.slice(0, 5).map((c) => c.id).join() === rotated.join() && w.cards.at(-2).title === 'Из чата' && w.cards.at(-1).title === 'Пустая' && w.cards.at(-1).html === '', w.cards.map((c) => c.title));
check('у импортированной карточки тип и Markdown', w.cards.at(-2).card_type === 'contact' && w.cards.at(-2).md === 'Имя: Пётр', w.cards.at(-2));
check('ответ импорта содержит url проекта', typeof res.data.url === 'string' && res.data.url.includes(`/project/${project.id}`), res.data);

// Сводная внутри задачи и направления сервером не принимается: клиент такого не шлёт, но проверка нужна
const cardPart = { title: 'Х', type: 'data', html: '', md: '' };
r = await s.api('/import', { method: 'POST', body: { destination_id: task.id, content: { cards: [cardPart] } } });
check('карточки в задачу → 400', r.status === 400, r);
r = await s.api('/import', { method: 'POST', body: { destination_id: dir, content: { cards: [cardPart] } } });
check('карточки в направление → 400', r.status === 400, r);
r = await s.api('/import', { method: 'POST', body: { destination_id: project.id, content: { children: [{ title: 'Н', notes: [], checklists: [], children: [], cards: [cardPart] }] } } });
check('карточки внутри вложенного узла → 400', r.status === 400, r);
r = await s.api('/import', { method: 'POST', body: { destination_id: project.id, content: { cards: [{ ...cardPart, title: '' }] } } });
check('карточка без названия → 400', r.status === 400, r);
r = await s.api('/import', { method: 'POST', body: { destination_id: project.id, content: { cards: [{ ...cardPart, type: 'zzz' }] } } });
check('карточка с неизвестным типом → 400', r.status === 400, r);
r = await s.api('/import', { method: 'POST', body: { destination_id: project.id, content: { cards: 'нет' } } });
check('cards не список → 400', r.status === 400, r);
r = await s.api('/import', { method: 'POST', body: { destination_id: project.id, content: { cards: [cardPart], children: [{ title: '', notes: [], checklists: [], children: [] }] } } });
check('ошибка во вложенном: карточки не созданы (всё одной транзакцией)', r.status === 400 && (await wall(project.id)).total === 7, r);
r = await s.api('/import', { method: 'POST', body: { destination_id: project.id, content: { cards: [{ ...cardPart, html: '<p>ок</p><script>alert(1)</script>' }] } } });
check('HTML импортированной карточки очищается', r.status === 201 && !(await wall(project.id)).cards.at(-1).html.includes('script'), r);
const many = Array.from({ length: 201 }, (_, i) => ({ ...cardPart, title: `К${i}` }));
r = await s.api('/import', { method: 'POST', body: { destination_id: project.id, content: { cards: many } } });
check('больше 200 карточек за раз → 400', r.status === 400, r);
const bulk = await mkProject(`Много ${stamp}`);
for (let i = 0; i < 3; i += 1) {
  r = await s.api('/import', { method: 'POST', body: { destination_id: bulk.id, content: { cards: Array.from({ length: 170 }, (_, j) => ({ ...cardPart, title: `К${i}-${j}` })) } } });
  if (i < 2) check(`пакет ${i + 1} из 170 карточек принят`, r.status === 201, r.status);
  else check('предел 500 карточек на стену → 409', r.status === 409 && (await wall(bulk.id)).total === 340, [r.status, r.data]);
}
r = await card('wall', bulk.id, 'Лишняя', 'data');
check('создание в пределах 500 работает', r.status === 201, r);

console.log('\nАрхив и удаление');
await s.api(`/nodes/${project.id}/archive`, { method: 'POST' });
r = await s.api(`/projects/${project.id}/wall`);
check('архивный проект: сводная → 404', r.status === 404, r);
r = await card('wall', project.id, 'В архив', 'data');
check('карточку в архивный проект не добавить → 409', r.status === 409, r);
r = await s.api(`/notes/${c2.id}`, { method: 'PATCH', body: { updated_at: c2.updated_at, title: 'Правка в архиве' } });
check('карточку архивного проекта не править → 409', r.status === 409, r);
r = await s.api(`/notes/${c2.id}`, { method: 'DELETE' });
check('и не удалить → 409', r.status === 409, r);
r = await reorder('wall', rotated, project.id);
check('порядок в архивном проекте → 409', r.status === 409, r);
r = await exportOf(project.id, 'full');
check('экспорт архивного проекта → 409', r.status === 409, r);
await s.api(`/nodes/${project.id}/restore`, { method: 'POST' });
w = await wall(project.id);
check('после возврата сводная на месте', w.total === 8, w.total);

const survivor = (await card('wall', tricky.id, 'Остаётся', 'data')).data;
r = await s.api(`/nodes/${project.id}/archive`, { method: 'POST' });
r = await s.api(`/nodes/${project.id}`, { method: 'DELETE', body: { confirm: 'неверно' } });
check('удаление проекта без названия → 400', r.status === 400, r);
r = await s.api(`/nodes/${project.id}`, { method: 'DELETE', body: { confirm: project.title } });
check('удаление проекта: 200', r.status === 200, r);
r = await s.api(`/notes/${c2.id}`);
check('карточки удалённого проекта удалены вместе с ним', r.status === 404, r);
r = await s.api(`/notes/${c1.id}/revisions`);
check('и их версии недоступны', r.status === 404, r);
r = await s.api(`/notes/${survivor.id}`);
check('карточки других проектов на месте', r.status === 200, r);
r = await s.api(`/notes/${refA.id}`);
check('справочник удалением проекта не затронут', r.status === 200, r);

console.log('\nРазделы информации проекта и изоляция');
const secProjA = await mkProject(`Разделы А ${stamp}`);
const secProjB = await mkProject(`Разделы Б ${stamp}`);
const putSec = (pid, sections) => s.api(`/projects/${pid}/wall/sections`, { method: 'PUT', body: { sections } });
let rSec = await putSec(secProjA.id, [{ name: 'Тарифы' }, { name: 'Контакты' }]);
check('разделы проекта А созданы: 200, два раздела', rSec.status === 200 && rSec.data.sections.length === 2, rSec);
const [secA1, secA2] = rSec.data.sections;
const rSecB = await putSec(secProjB.id, [{ name: 'Бриф' }]);
check('разделы проекта Б созданы независимо: 200', rSecB.status === 200 && rSecB.data.sections.length === 1, rSecB);
const [secB1] = rSecB.data.sections;
check('разделы проектов изолированы', (await wall(secProjA.id)).sections.map((x) => x.name).join() === 'Тарифы,Контакты' && (await wall(secProjB.id)).sections.map((x) => x.name).join() === 'Бриф');
check('справочник не получил разделов проекта', !(await reference()).sections.some((x) => x.name === 'Тарифы'));

// Создание карточки с разделом своего проекта и защита от чужого section_id
const rCardA = await s.api('/notes', { method: 'POST', body: { scope: 'wall', node_id: secProjA.id, title: 'Прайс', card_type: 'data', section_id: secA1.id, content_html: '<p>100</p>', content_md: '100' } });
check('карточка проекта А в разделе «Тарифы»: 201', rCardA.status === 201 && rCardA.data.section_id === secA1.id, rCardA);
const cardA = rCardA.data;
// Подстановка чужого section_id (создадим 2-й раздел в Б, чтобы его id=2 или создадим 3-й id=3 которого нет в А)
const rSecB2 = await putSec(secProjB.id, [{ id: secB1.id, name: 'Бриф' }, { name: 'Сметы' }, { name: 'Договоры' }]);
const secBOnlyId = rSecB2.data.sections[2].id;
const rCrossCreate = await s.api('/notes', { method: 'POST', body: { scope: 'wall', node_id: secProjA.id, title: 'Чужой раздел', card_type: 'data', section_id: secBOnlyId, content_html: '', content_md: '' } });
check('нельзя создать карточку с section_id другого проекта → 409', rCrossCreate.status === 409, rCrossCreate);
const rCrossPatch = await s.api(`/notes/${cardA.id}`, { method: 'PATCH', body: { updated_at: cardA.updated_at, section_id: secBOnlyId } });
check('нельзя подставить чужой section_id в PATCH /notes/{id} → 409', rCrossPatch.status === 409, rCrossPatch);
const rCrossMove = await s.api(`/projects/${secProjA.id}/wall/cards/${cardA.id}/section`, { method: 'POST', body: { section_id: secBOnlyId } });
check('нельзя перенести карточку в чужой раздел → 409', rCrossMove.status === 409, rCrossMove);
const rWrongProjMove = await s.api(`/projects/${secProjB.id}/wall/cards/${cardA.id}/section`, { method: 'POST', body: { section_id: secB1.id } });
check('нельзя перенести карточку проекта А через маршрут проекта Б → 404', rWrongProjMove.status === 404, rWrongProjMove);

// Смена раздела через PATCH и через move
const rPatchSec = await s.api(`/notes/${cardA.id}`, { method: 'PATCH', body: { updated_at: cardA.updated_at, section_id: secA2.id } });
check('PATCH /notes/{id} меняет section_id на раздел того же проекта: 200', rPatchSec.status === 200 && rPatchSec.data.section_id === secA2.id, rPatchSec);
const rMoveSec = await s.api(`/projects/${secProjA.id}/wall/cards/${cardA.id}/section`, { method: 'POST', body: { section_id: secA1.id } });
check('POST /projects/{id}/wall/cards/{cid}/section переносит карточку: 200', rMoveSec.status === 200 && rMoveSec.data.section_id === secA1.id, rMoveSec);

// Экспорт и импорт проекта с разделами карточек
const expSec = await exportOf(secProjA.id, 'full');
check('экспорт проекта содержит [раздел: Тарифы] у карточки', expSec.status === 200 && expSec.data.markdown.includes('### Карточка: Прайс [данные] [раздел: Тарифы]'), expSec.data.markdown);
const parsedSec = parseMarkdown(expSec.data.markdown, { depth: 0 });
check('парсер разбирает раздел карточки без ошибок', parsedSec.errors.length === 0 && parsedSec.root.cards[0]?.section === 'Тарифы', parsedSec);
const secImportDest = await mkProject(`Импорт разделов ${stamp}`);
const impPayload = buildPayload(parsedSec.root, secImportDest.id, noteFromMarkdown);
const rImpSec = await s.api('/import', { method: 'POST', body: impPayload });
check('импорт карточек с разделами: 201', rImpSec.status === 201, rImpSec);
const wImp = await wall(secImportDest.id);
check('после импорта создан раздел «Тарифы» и карточка привязана к нему', wImp.sections.length === 1 && wImp.sections[0].name === 'Тарифы' && wImp.cards[0]?.section_id === wImp.sections[0].id, wImp);

// Удаление раздела сбрасывает section_id карточек в 0, карточки не удаляются
const rDelSec = await putSec(secProjA.id, [{ id: secA2.id, name: 'Контакты' }]);
check('удаление раздела «Тарифы»: остался 1 раздел, карточка ушла в «Без раздела»', rDelSec.status === 200 && rDelSec.data.sections.length === 1 && rDelSec.data.unsectioned === 1 && (await s.api(`/notes/${cardA.id}`)).data.section_id === 0, rDelSec);

// Удаление проектов тестовых
for (const pid of [secProjA.id, secProjB.id, secImportDest.id]) {
  const title = (await s.api(`/nodes/${pid}`)).data.title;
  await s.api(`/nodes/${pid}/archive`, { method: 'POST' });
  await s.api(`/nodes/${pid}`, { method: 'DELETE', body: { confirm: title } });
}

console.log('\nОчистка');
await s.api(`/notes/${refA.id}`, { method: 'DELETE' });
check('справочник возвращён к исходному числу карточек', (await reference()).total === refBefore);

disposeConverter();
summary();
