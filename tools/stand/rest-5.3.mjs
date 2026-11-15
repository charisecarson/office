// Сценарий живых запросов шага 5.3: доска промтов. Признак has_board, пункты (вид, текст, отметки с датами, ссылка, заметка),
// проверки ввода, права клиента, импорт и выгрузка Markdown, удаление задачи вместе с доской.
// Запуск: node tools/stand/rest-5.3.mjs (стенд поднят через tools/stand/up.sh)
import { Session, check, summary } from './client.mjs';

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const groups = (await s.api('/groups')).data;
const P = (await s.api('/projects', { method: 'POST', body: { title: `Доска ${uw}`, group_id: groups[0].id } })).data;
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const mk = async (parent_id, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
const task = await mk(dir.id, `Лендинги ${uw}`);
const add = (body) => s.api('/prompts', { method: 'POST', body: { node_id: task.id, ...body } });
// Название, текст и заметка правятся только с версией (№ 280): сценарий шлёт текущее время.
const patch = (id, body) => s.api(`/prompts/${id}`, { method: 'PATCH', body: ['title', 'text', 'note'].some((k) => k in body) ? { updated_at: new Date().toISOString(), ...body } : body });
const list = async () => (await s.api(`/nodes/${task.id}/prompts`)).data;

console.log('Признак доски');
check('у новой задачи доски нет', task.has_board === false, task);
check('у проекта доску включить нельзя', (await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { has_board: true } })).status === 400);
check('у направления доску включить нельзя', (await s.api(`/nodes/${dir.id}`, { method: 'PATCH', body: { has_board: true } })).status === 400);
let r = await s.api(`/nodes/${task.id}`, { method: 'PATCH', body: { has_board: true } });
check('доска включена пунктом меню', r.status === 200 && r.data.has_board === true, r);
check('пустая доска отдаётся', (await list()).items.length === 0);
check('экран доски открывается', (await s.raw(`/task/${task.id}/prompts/`)).status === 200);
check('на экране задачи есть вкладка', (await (await s.raw(`/task/${task.id}/`)).text()).includes('Доска промтов</a>'));

console.log('\nПункты');
const text = 'Сделай лендинг.\r\n\r\n<section class="hero">\n  # не заголовок\n</section>   \n';
const base = await add({ kind: 'common', title: `  Базовый   ${uw} `, text });
check('общий промт создан', base.status === 201 && base.data.kind === 'common' && base.data.title === `Базовый ${uw}`, base);
check('текст хранится как набран: теги на месте, переводы строк \\n, хвост обрезан', base.data.text === 'Сделай лендинг.\n\n<section class="hero">\n  # не заголовок\n</section>', base.data.text);
const a = (await add({ title: 'КПТ, тревога', text: 'Женщина, 33–36 лет.' })).data;
const b = (await add({ kind: 'private', title: 'Мужчина для мужчин' })).data;
const extra = (await add({ kind: 'extra', title: 'На улучшение', text: 'Доведи до уровня студии.' })).data;
check('вид по умолчанию — частный, отметок нет', a.kind === 'private' && a.used === false && a.improved === false && a.used_at === null, a);
check('порядок — по добавлению', (await list()).items.map((i) => i.id).join() === [base.data.id, a.id, b.id, extra.id].join());
check('пустое название отклонено', (await add({ title: '   ' })).status === 400);
check('неизвестный вид отклонён', (await add({ kind: 'secret', title: 'x' })).status === 400);
check('слишком длинный текст отклонён', (await add({ title: 'x', text: 'я'.repeat(100001) })).status === 400);

console.log('\nОтметки');
r = await patch(a.id, { used: true });
check('«запущен» ставит дату', r.data.used === true && /^\d{4}-\d\d-\d\dT/.test(r.data.used_at) && r.data.improved === false, r.data);
const usedAt = r.data.used_at;
r = await patch(a.id, { improved: true });
check('«улучшен» ставит свою дату, дата запуска прежняя', r.data.improved === true && !!r.data.improved_at && r.data.used_at === usedAt, r.data);
r = await patch(b.id, { improved: true });
check('«улучшен» без «запущен» ставит обе отметки', r.data.used === true && r.data.improved === true && !!r.data.used_at, r.data);
r = await patch(b.id, { used: false });
check('снятие «запущен» снимает «улучшен» и даты', r.data.used === false && r.data.improved === false && r.data.used_at === null && r.data.improved_at === null, r.data);
r = await patch(a.id, { improved: false });
check('снятие «улучшен» оставляет «запущен»', r.data.used === true && r.data.improved === false && r.data.improved_at === null, r.data);

console.log('\nСсылка, заметка, вид');
r = await patch(a.id, { chat_url: 'https://claude.ai/chat/abc-123?x=1' });
check('ссылка на чат сохранена', r.status === 200 && r.data.chat_url === 'https://claude.ai/chat/abc-123?x=1', r.data);
check('javascript: отклонён', (await patch(a.id, { chat_url: 'javascript:alert(1)' })).status === 400);
check('адрес без схемы отклонён', (await patch(a.id, { chat_url: 'claude.ai/chat/1' })).status === 400);
check('data: отклонён', (await patch(a.id, { chat_url: 'data:text/html,<script>1</script>' })).status === 400);
r = await patch(a.id, { chat_url: '' });
check('ссылка очищается пустой строкой', r.status === 200 && r.data.chat_url === '', r.data);
r = await patch(a.id, { note: 'Fraunces + Inter,\nвинный и песочный <b>' });
check('заметка сохраняется как текст', r.data.note === 'Fraunces + Inter,\nвинный и песочный <b>', r.data);
check('слишком длинная заметка отклонена', (await patch(a.id, { note: 'я'.repeat(2001) })).status === 400);
r = await patch(extra.id, { kind: 'common', title: 'Улучшение' });
check('вид и название меняются', r.data.kind === 'common' && r.data.title === 'Улучшение', r.data);
check('пустая правка отклонена', (await patch(a.id, {})).status === 400);
check('несуществующий промт — 404', (await patch(99999999, { used: true })).status === 404);

console.log('\nЭкран: разметка в тексте не исполняется');
await patch(b.id, { title: '<img src=x onerror=alert(1)>', text: '</textarea><script>alert(1)</script>' });
const page = await (await s.raw(`/task/${task.id}/prompts/`)).text();
check('название и текст экранированы', page.includes('&lt;img src=x onerror=alert(1)&gt;') && page.includes('&lt;/textarea&gt;&lt;script&gt;alert(1)&lt;/script&gt;') && !page.includes('<script>alert(1)</script>'));
await patch(b.id, { title: 'Мужчина для мужчин', text: '' });

console.log('\nВыгрузка и импорт');
await patch(a.id, { text: 'Женщина, 33–36 лет.\n\n### Задача: не задача\n```\nкод' });
let exp = (await s.api(`/export/${task.id}?mode=full`)).data;
check('выгрузка «Полностью» содержит промты с видом и отметкой', exp.markdown.includes(`#### Промт: Базовый ${uw} [общий]\nСделай лендинг.`) && exp.markdown.includes('#### Промт: КПТ, тревога [частный] [запущен]') && exp.counts.prompts === 4, exp.markdown);
check('заголовок с ключевым словом в тексте экранирован, блок кода закрыт', exp.markdown.includes('\n\\### Задача: не задача\n```\nкод\n```'), exp.markdown);
check('ссылка на чат и заметка в выгрузку не попадают', !exp.markdown.includes('Fraunces'));
check('выгрузка «Структура» промтов не содержит', !(await s.api(`/export/${task.id}?mode=structure`)).data.markdown.includes('Промт:'));

const content = { children: [{ title: `Копия ${uw}`, status: 'none', flag: 'none', prompts: [
  { title: 'Базовый', kind: 'common', text: 'Общий текст' },
  { title: 'Первый', kind: 'private', text: 'Бриф 1', used: true },
  { title: 'Второй', text: 'Бриф 2', improved: true },
  { title: 'Пустой', kind: 'extra', text: '' },
] }] };
r = await s.api('/import', { method: 'POST', body: { destination_id: dir.id, content } });
check('импорт создал задачу и четыре промта', r.status === 201 && r.data.created.tasks === 1 && r.data.created.prompts === 4, r.data);
const tree = (await s.api(`/projects/${P.id}/tree`)).data.directions[0].children;
const copy = tree.find((t) => t.title === `Копия ${uw}`);
check('у созданной задачи появился признак доски', copy?.has_board === true, copy);
const imported = (await s.api(`/nodes/${copy.id}/prompts`)).data.items;
check('виды, отметки и даты импорта', imported.map((i) => `${i.kind}:${+i.used}${+i.improved}`).join() === 'common:00,private:10,private:11,extra:00' && !!imported[2].used_at && !!imported[2].improved_at, imported);
check('импорт промтов в направление отклонён', (await s.api('/import', { method: 'POST', body: { destination_id: dir.id, content: { prompts: [{ title: 'x', text: 'y' }] } } })).status === 400);
check('импорт с неизвестным видом отклонён', (await s.api('/import', { method: 'POST', body: { destination_id: task.id, content: { prompts: [{ title: 'x', kind: 'zz' }] } } })).status === 400);
r = await s.api('/import', { method: 'POST', body: { destination_id: task.id, content: { prompts: [{ title: 'Добавка', text: 'В конец' }] } } });
check('импорт в задачу добавляет промт в конец её доски', r.status === 201 && (await list()).items.at(-1).title === 'Добавка', r.data);

console.log('\nСнятие признака');
await s.api(`/nodes/${task.id}`, { method: 'PATCH', body: { has_board: false } });
check('без признака экран доски уводит на задачу', (await s.raw(`/task/${task.id}/prompts/`)).status === 302);
check('без признака промты в выгрузку не идут', !(await s.api(`/export/${task.id}?mode=full`)).data.markdown.includes('Промт:'));
check('промты остались в базе', (await list()).items.length === 5);
r = await add({ title: 'Ещё один' });
check('новый промт возвращает доску', r.status === 201 && (await s.api(`/projects/${P.id}/tree`)).data.directions[0].children.find((t) => t.id === task.id).has_board === true);

console.log('\nКлиент');
const login = `pb${stamp.slice(-8)}`;
const created = await s.api('/clients', { method: 'POST', body: { login, name: 'Клиент', email: `${login}@example.com`, password: `Pw-${stamp}-ok`, projects: [P.id] } });
const c = await new Session().login(login, `Pw-${stamp}-ok`);
check('клиент не читает доску по REST', [401, 403].includes((await c.api(`/nodes/${task.id}/prompts`)).status));
check('клиент не правит промт', [401, 403].includes((await c.api(`/prompts/${a.id}`, { method: 'PATCH', body: { used: false } })).status));
check('клиент не создаёт промт', [401, 403].includes((await c.api('/prompts', { method: 'POST', body: { node_id: task.id, title: 'x' } })).status));
check('клиент не включает доску', [401, 403].includes((await c.api(`/nodes/${task.id}`, { method: 'PATCH', body: { has_board: true } })).status));
check('экран доски клиенту закрыт', (await c.raw(`/task/${task.id}/prompts/`)).status === 403);
const clientTask = await (await c.raw(`/task/${task.id}/`)).text();
check('на экране задачи клиента вкладки и промтов нет', !clientTask.includes('Доска промтов') && !clientTask.includes('prompts/'));
const clientTree = (await c.api(`/projects/${P.id}/tree`)).data.directions[0].children.find((t) => t.id === task.id);
check('в дереве клиента признака доски нет', clientTree && !('has_board' in clientTree), clientTree);
await s.api(`/clients/${created.data?.id}`, { method: 'DELETE' });

console.log('\nАрхив и удаление');
await s.api(`/nodes/${task.id}/archive`, { method: 'POST' });
check('в архиве промт не правится', (await patch(a.id, { used: false })).status === 409);
check('в архиве промт не создаётся', (await add({ title: 'x' })).status === 409);
r = await s.api(`/nodes/${task.id}`, { method: 'DELETE' });
check('задача удалена из архива', r.status === 200 && r.data.deleted === true, r);
check('промты удалены вместе с задачей', (await patch(a.id, { used: true })).status === 404);
r = await s.api(`/prompts/${imported[0].id}`, { method: 'DELETE' });
check('промт удаляется', r.status === 200 && r.data.deleted === true && (await s.api(`/nodes/${copy.id}/prompts`)).data.items.length === 3, r);

summary();
