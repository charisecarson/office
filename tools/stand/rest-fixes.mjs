// Сценарий живых запросов шага «правки дизайна»: теги карточек (встроенные и свои), счётчик постов в дереве
// (у клиента только открытые), слова «Пост» и «Информация» в выгрузке и в импорте.
// Запуск: node tools/stand/rest-fixes.mjs (стенд поднят через tools/stand/up.sh)
import { Session, BASE, check, summary } from './client.mjs';

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const groups = (await s.api('/groups')).data;
const mkProject = async (title) => (await s.api('/projects', { method: 'POST', body: { title, group_id: groups[0].id } })).data;
const mk = async (parent_id, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
const card = (project, title, type) => s.api('/notes', { method: 'POST', body: { scope: 'wall', node_id: project, title, card_type: type, content_html: '<p>текст</p>', content_md: 'текст' } });
const tagsPut = (tags) => s.api('/card-tags', { method: 'PUT', body: { tags } });
const builtin = (list) => list.filter((t) => t.builtin).map(({ slug, label, icon }) => ({ slug, label, icon }));

console.log('Теги карточек');
let list = (await s.api('/card-tags')).data;
check('четыре встроенных, без своих', list.filter((t) => t.builtin).map((t) => t.slug).join() === 'data,link,contact,prompt');
const base = builtin(list);
const customLabel = `Доступы ${uw}`;
let put = await tagsPut([...base, { slug: '', label: customLabel, icon: 'tag' }]);
const mine = put.data.find((t) => t.label === customLabel);
check('свой тег создан, код t + число', put.status === 200 && /^t\d+$/.test(mine?.slug), put);
check('пустое название отклонено', (await tagsPut([...base, { label: ' ', icon: 'tag' }])).status === 400);
check('квадратные скобки в названии отклонены', (await tagsPut([...base, { label: 'a[b]', icon: 'tag' }])).status === 400);
check('неизвестный значок отклонён', (await tagsPut([...base, { slug: mine.slug, label: customLabel, icon: 'nope' }])).status === 400);
check('повтор названия (без учёта регистра) отклонён', (await tagsPut([...base, { slug: mine.slug, label: customLabel, icon: 'tag' }, { label: customLabel.toUpperCase(), icon: 'tag' }])).status === 400);
check('повтор названия встроенного отклонён', (await tagsPut([...base, { slug: mine.slug, label: customLabel, icon: 'tag' }, { label: 'ссылка', icon: 'tag' }])).status === 400);

const P = await mkProject(`Теги ${uw}`);
const c1 = await card(P.id, `Своя карточка ${uw}`, mine.slug);
check('карточка со своим тегом создана', c1.status === 201 || c1.status === 200, c1);
check('карточка с неизвестным тегом отклонена', (await card(P.id, 'x', 't99999')).status === 400);
const wall = (await s.api(`/projects/${P.id}/wall`)).data;
check('счётчик типов содержит свой тег', wall.types[mine.slug] === 1 && Object.keys(wall.types).length === 5, wall.types);

console.log('\nПереименование встроенного и значок');
put = await tagsPut(base.map((t) => (t.slug === 'data' ? { ...t, label: 'Сведения', icon: 'file' } : t)).concat([{ slug: mine.slug, label: customLabel, icon: 'tag' }]));
const data = put.data.find((t) => t.slug === 'data');
check('встроенный переименован, код тот же', data.label === 'Сведения' && data.icon === 'file' && data.builtin === true, data);
const exp = (await s.api(`/export/${P.id}?mode=full`)).data.markdown;
check('в выгрузке слово тега — подпись строчными', exp.includes(`### Карточка: Своя карточка ${uw} [${customLabel.toLowerCase()}]`), exp);
check('в выгрузке раздел «Информация», не «Сводная»', exp.includes('\n## Информация\n') && !exp.includes('## Сводная'), exp);

console.log('\nУдаление своего тега');
put = await tagsPut(base.map((t) => (t.slug === 'data' ? { ...t, label: 'Данные', icon: 'database' } : t)));
check('тег удалён, встроенные вернулись', put.status === 200 && put.data.length === 4 && put.data.find((t) => t.slug === 'data').label === 'Данные', put.data);
const after = (await s.api(`/projects/${P.id}/wall`)).data;
check('карточка удалённого тега стала «данные»', after.cards.find((x) => x.id === c1.data.id)?.card_type === 'data', after.cards.map((x) => x.card_type));

console.log('\nСчётчик постов в дереве');
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0] ?? (await mk(P.id, 'Общее'));
const dirNode = (await s.api(`/projects/${P.id}/tree`)).data.directions[0] ?? dir;
const task = await mk(dirNode.id, `Задача ${uw}`);
const post = async (visible) => {
  const n = (await s.api('/notes', { method: 'POST', body: { node_id: task.id, title: 'п', content_html: '<p>п</p>', content_md: 'п' } })).data;
  await s.api(`/notes/${n.id}`, { method: 'PATCH', body: { client_visible: visible } });
  return n;
};
await post(true);
await post(true);
await post(false);
const treeOwner = (await s.api(`/projects/${P.id}/tree`)).data.directions[0].children.find((t) => t.id === task.id);
check('у владелицы в строке задачи три поста', treeOwner.notes === 3, treeOwner);

const login = `cl${stamp.slice(-8)}`;
const created = await s.api('/clients', { method: 'POST', body: { login, name: 'Клиент', email: `${login}@example.com`, password: `Pw-${stamp}-ok`, projects: [P.id] } });
const c = await new Session().login(login, `Pw-${stamp}-ok`);
const treeClient = (await c.api(`/projects/${P.id}/tree`)).data.directions[0].children.find((t) => t.id === task.id);
check('у клиента считаются только открытые: два из трёх', created.status < 300 && treeClient.notes === 2, treeClient);
const screen = await (await c.raw(`/project/${P.id}/`)).text();
check('экран клиента: счётчик постов 2, названия «Посты»', /row__sub--notes[^>]*>[^<]*<svg[^>]*>.*?<\/svg>2</s.test(screen) && !/Заметк/.test(screen.replace(/<script[\s\S]*?<\/script>/g, '')), '');
await s.api(`/clients/${created.data?.id}`, { method: 'DELETE' });

summary();
