// Страница «Стена» (шаг 41): реестр и включение (две страницы в проекте, предел 10 на сайт), настройки, поля (типы, пределы 16/5/12,
// цвета из белого списка), карточки (значения по типам, очистка HTML, ссылки только http/https, до 500), порядок, смена типа и удаление
// поля с подтверждением, целостность при записи через общий маршрут значений, выгрузка, права клиента, архив, удаление проекта.
// Нужен стенд (up.sh) и клиент mariadb на порту 3307. Запуск: node tools/stand/rest-wall-page.mjs
import { execFileSync } from 'node:child_process';
import { Session, BASE, check, summary } from './client.mjs';

const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q]).toString().trim();
const s = await new Session().login();
const stamp = String(Date.now());
const word = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const groups = (await s.api('/groups')).data;
const mk = async (title) => (await s.api('/projects', { method: 'POST', body: { title, group_id: groups[0].id } })).data;
// Предел 10 страниц на сайт общий для всех проектов: прежние прогоны не должны мешать.
sql("update wp_office_tool_pages set enabled = 0 where page_key in ('wall', 'wall-2')");
const proj = await mk(`Стена ${word}`);
const KEY = 'wall';
const D = `/projects/${proj.id}/tools/${KEY}`;
const W = `${D}/wall`;
const state = async (id = proj.id, key = KEY) => (await s.api(`/projects/${id}/tools/${key}/wall`)).data;
const call = (path, method, body, id = proj.id, key = KEY) => s.api(`/projects/${id}/tools/${key}/wall${path}`, { method, body });
const put = (values, id = proj.id) => s.api(`/projects/${id}/tools/${KEY}/values`, { method: 'PATCH', body: { values } });
const raw = async (id = proj.id) => (await s.api(`/projects/${id}/tools/${KEY}/values`)).data.values;
const fld = async (name, type, extra = {}) => {
  const r = await call('/fields', 'POST', { name, type, ...extra });
  return { r, id: r.data?.field?.id };
};
const opts = (...names) => names.map((name, i) => ({ name, color: ['red', 'accent', 'green', 'amber'][i % 4] }));

const nowIso0 = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const extra = [];

console.log('Реестр и включение');
let r = await s.api(`/projects/${proj.id}/tools`);
const entry = r.data.find((p) => p.key === KEY);
const entry2 = r.data.find((p) => p.key === 'wall-2');
check('обе страницы в реестре, выключены', r.status === 200 && entry?.enabled === false && entry2?.enabled === false && entry.title === 'Стена' && entry2.title === 'Стена 2', r.data);
check('прежние страницы на месте', ['goal-path'].every((k) => r.data.some((p) => p.key === k)));
r = await call('', 'GET');
check('выключенная: состояние 404', r.status === 404, r.data);
r = await call('/cards', 'POST', { title: 'x' });
check('выключенная: карточка 404', r.status === 404, r.data);
r = await s.api(D, { method: 'PATCH', body: { enabled: true } });
check('включение: 200', r.status === 200 && r.data.enabled === true, r.data);
r = await s.api(`/projects/${proj.id}/tools/wall-2`, { method: 'PATCH', body: { enabled: true } });
check('вторая страница в том же проекте включается', r.status === 200 && r.data.enabled === true, r.data);

await s.api(`/projects/${proj.id}/tools/goal-path`, { method: 'PATCH', body: { enabled: true } });
for (const [m, path, body] of [['GET', ''], ['POST', '/cards', { title: 'x' }], ['POST', '/fields', { name: 'x', type: 'text' }], ['PATCH', '/settings', { title: 'x' }]]) {
  r = await call(path, m, body, proj.id, 'goal-path');
  check(`маршрут «Стены» на чужой странице (goal-path): ${m} …/wall${path} — 404`, r.status === 404, r.data);
}
check('чужая страница от этого не изменилась', Object.keys((await s.api(`/projects/${proj.id}/tools/goal-path/values`)).data.values).length === 0);

console.log('Состояние пустой страницы');
let st = await state();
check('настройки по умолчанию, полей и карточек нет', st.settings.title === 'Стена' && st.settings.tab === '' && st.settings.icon === 'reference' && st.settings.group === null && st.fields.length === 0 && st.cards.length === 0, st.settings);
check('пределы и справочники приходят', st.limits.fields === 16 && st.limits.filters === 5 && st.limits.options === 12 && st.limits.cards === 500 && st.types.length === 8 && st.colors.includes('pj-1') && st.colors.length === 14 && st.colors.includes('rose') && st.colors.includes('sky') && st.colors.includes('olive'), st.limits);
check('у второй страницы свои данные и название', (await state(proj.id, 'wall-2')).settings.title === 'Стена 2');

console.log('Настройки');
r = await call('/settings', 'PATCH', { title: 'Идеи', tab: 'Идеи проекта', icon: 'star' });
check('название, вкладка, значок: 200', r.status === 200 && r.data.title === 'Идеи' && r.data.tab === 'Идеи проекта' && r.data.icon === 'star', r.data);
check('вкладка проекта называется по настройке, значок свой', JSON.stringify(await s.api(`/projects/${proj.id}/tools`).then((x) => x.data.filter((p) => p.key === KEY).map((p) => p.icon))) === '["star"]');
for (const [name, body] of [['значок не из списка', { icon: 'evil' }], ['пустая вкладка из пробелов не ломает, но длинная — 400', { tab: 'я'.repeat(31) }], ['название длиннее 120', { title: 'я'.repeat(121) }], ['группировка: несуществующее поле', { group: 'nofield99' }], ['группировка: кривой id', { group: 'A B' }], ['значение не строка', { title: 5 }]]) {
  r = await call('/settings', 'PATCH', body);
  check(`настройки: ${name} — 400`, r.status === 400, r.data);
}
check('отказы ничего не изменили', (await state()).settings.title === 'Идеи' && (await state()).settings.tab === 'Идеи проекта');
r = await call('/settings', 'PATCH', { tab: null, icon: '' });
check('null и пустая строка возвращают умолчание', r.status === 200 && r.data.tab === '' && r.data.icon === 'reference', r.data);

console.log('Поля');
const fPrio = await fld('Приоритет', 'select', { filter: true, card: true, options: opts('Высокий', 'Средний', 'Низкий') });
check('поле «Выбор»: 200, id от сервера, значения с id и цветом', fPrio.r.status === 200 && /^[a-z0-9]{10}$/.test(fPrio.id) && fPrio.r.data.field.options.length === 3 && fPrio.r.data.field.options.every((o) => /^[a-z0-9]{10}$/.test(o.id)) && fPrio.r.data.field.filter && fPrio.r.data.field.card, fPrio.r.data);
const fTags = await fld('Направления', 'tags', { filter: true, options: opts('Контент', 'Сайт', 'Реклама') });
check('теги: цвета нет, у «Выбора» цвет сохраняется', fTags.r.data.field.options.every((o) => o.color === 'ink-3'));
r = await call(`/fields/${fTags.id}`, 'PATCH', { options: fTags.r.data.field.options.map((o) => ({ id: o.id, name: o.name, color: 'red' })) });
check('теги: присланный цвет игнорируется (серый)', r.status === 200 && r.data.field.options.every((o) => o.color === 'ink-3'), r.data);
r = await call(`/fields/${fPrio.id}`, 'PATCH', { options: [{ id: fPrio.r.data.field.options[0].id, name: 'Высокий', color: 'olive' }, ...fPrio.r.data.field.options.slice(1).map((o) => ({ id: o.id, name: o.name, color: o.color }))] });
check('«Выбор»: новый оттенок olive принимается', r.status === 200 && r.data.field.options[0].color === 'olive', r.data);
const fText = await fld('Источник', 'text');
const fLong = await fld('Описание', 'long');
const fLink = await fld('Ссылка', 'link', { card: true });
const fDate = await fld('Срок', 'date');
const fNum = await fld('Цена', 'number');
const fCheck = await fld('Готово', 'check');
check('восемь полей всех типов созданы', [fTags, fText, fLong, fLink, fDate, fNum, fCheck].every((f) => f.r.status === 200), [fTags, fText, fLong, fLink, fDate, fNum, fCheck].map((f) => f.r.data));
const filler = [];
for (let i = 9; i <= 16; i += 1) filler.push(await fld(`Запас ${i}`, 'text'));
check('до 16 полей создаются', filler.every((f) => f.r.status === 200), filler.map((f) => f.r.data));
r = await fld('Семнадцатое', 'text');
check('семнадцатое поле — 400', r.r.status === 400 && r.r.data.code === 'office_tool_full', r.r.data);
r = await put({ 'field.zzzzzzzz1': JSON.stringify({ n: 'Лишнее', y: 'text', o: 99, f: 0, k: 0 }) });
check('семнадцатое поле через общий маршрут — 400', r.status === 400 && r.data.code === 'office_tool_full', r.data);
for (const f of filler) await call(`/fields/${f.id}`, 'DELETE');
check('запасные поля убраны, осталось восемь', (await state()).fields.length === 8);
st = await state();
check('порядок полей по созданию', st.fields.map((f) => f.name).join() === 'Приоритет,Направления,Источник,Описание,Ссылка,Срок,Цена,Готово', st.fields.map((f) => f.name));
const P = fPrio.id;
const T = fTags.id;
const X = fText.id;
const L = fLong.id;
const U = fLink.id;
const DT = fDate.id;
const N = fNum.id;
const C = fCheck.id;
const optId = (field, name) => st.fields.find((f) => f.id === field).options.find((o) => o.name === name).id;
const hi = optId(P, 'Высокий');
const mid = optId(P, 'Средний');
const t1 = optId(T, 'Контент');
const t2 = optId(T, 'Сайт');

console.log('Поля: проверки');
r = await call(`/fields/${C}`, 'DELETE');
check('удаление поля без значений — без подтверждения', r.status === 200 && r.data.deleted === true && r.data.affected === 0, r.data);
for (const [name, body] of [
  ['тип не из списка', { name: 'Х', type: 'html' }],
  ['пустое название', { name: '   ', type: 'text' }],
  ['название 41 знак', { name: 'я'.repeat(41), type: 'text' }],
  ['фильтр у текста', { name: 'Х', type: 'text', filter: true }],
  ['значения списка у текста', { name: 'Х', type: 'text', options: opts('А') }],
  ['цвет не из палитры', { name: 'Х', type: 'select', options: [{ name: 'А', color: '#ff0000' }] }],
  ['цвет javascript:', { name: 'Х', type: 'select', options: [{ name: 'А', color: 'javascript:alert(1)' }] }],
  ['13 значений', { name: 'Х', type: 'select', options: opts(...Array.from({ length: 13 }, (_, i) => `З${i}`)) }],
  ['повтор названия значения', { name: 'Х', type: 'select', options: opts('Да', 'да') }],
  ['пустое значение списка', { name: 'Х', type: 'select', options: [{ name: ' ', color: 'red' }] }],
]) {
  r = await call('/fields', 'POST', body);
  check(`поле: ${name} — 400`, r.status === 400 && r.data.code !== 'office_tool_full', r.data);
}
check('отказы не создали полей (было 7)', (await state()).fields.length === 7);
r = await call(`/fields/${X}`, 'PATCH', { filter: true });
check('сделать фильтром текстовое поле — 400', r.status === 400, r.data);
const fN = await call('/fields', 'POST', { name: 'Число-фильтр', type: 'number', filter: true });
check('фильтр у поля «Число»: 200 и включён', fN.status === 200 && fN.data.field.filter === true, fN.data);
const fK = await call('/fields', 'POST', { name: 'Галочка-фильтр', type: 'check', filter: true });
check('фильтр у поля «Галочка»: 200 и включён', fK.status === 200 && fK.data.field.filter === true, fK.data);
check('в состоянии у числа и галочки filter: true', (await state()).fields.filter((f) => f.filter && (f.type === 'number' || f.type === 'check')).length === 2);
r = await call(`/fields/${fN.data.field.id}`, 'PATCH', { type: 'check' });
check('число → галочка: фильтр остаётся', r.status === 200 && r.data.field.filter === true, r.data);
r = await call(`/fields/${fN.data.field.id}`, 'PATCH', { type: 'date' });
check('галочка → дата: фильтр снят', r.status === 200 && r.data.field.filter === false, r.data);
r = await call(`/fields/${fN.data.field.id}`, 'PATCH', { filter: true });
check('дата с фильтром — 400', r.status === 400, r.data);
r = await call(`/fields/${fK.data.field.id}`, 'PATCH', { filter: false });
check('фильтр у галочки снимается', r.status === 200 && r.data.field.filter === false, r.data);
r = await call(`/fields/${fK.data.field.id}`, 'PATCH', { filter: true });
check('и включается снова', r.status === 200 && r.data.field.filter === true, r.data);
const mdFilters = (await s.api(`/projects/${proj.id}/tools/${KEY}/export`)).data.markdown;
check('выгрузка Markdown: у галочки «Фильтр слева: да»', /## Поле: Галочка-фильтр[\s\S]*?- Фильтр слева: да/.test(mdFilters));
await call(`/fields/${fN.data.field.id}`, 'DELETE');
await call(`/fields/${fK.data.field.id}`, 'DELETE');
check('проверочные поля убраны', (await state()).fields.length === 7);
r = await call(`/fields/${X}`, 'PATCH', { type: 'nope' });
check('сменить тип на неизвестный — 400', r.status === 400, r.data);
r = await call(`/fields/${P}`, 'PATCH', { name: 'Приоритет задачи', card: false, options: [...st.fields.find((f) => f.id === P).options, { name: 'Срочно', color: 'pj-3' }] });
check('правка: название, признак, значения (id прежних сохранены, новое получает id)', r.status === 200 && r.data.field.name === 'Приоритет задачи' && r.data.field.card === false && r.data.field.options.length === 4 && r.data.field.options[0].id === hi && /^[a-z0-9]{10}$/.test(r.data.field.options[3].id), r.data);
r = await call('/fields/nofield99', 'PATCH', { name: 'x' });
check('правка несуществующего поля — 404', r.status === 404, r.data);
r = await call('/fields/nofield99', 'DELETE');
check('удаление несуществующего поля — 404', r.status === 404, r.data);
r = await call('/fields/AB', 'PATCH', { name: 'x' });
check('кривой id поля — 404 (маршрута нет)', r.status === 404, r.data);

console.log('Предел фильтров на второй странице');
const W2 = 'wall-2';
const filterIds = [];
for (let i = 0; i < 5; i += 1) {
  r = await s.api(`/projects/${proj.id}/tools/${W2}/wall/fields`, { method: 'POST', body: { name: `Вид ${i + 1}`, type: i % 2 ? 'tags' : 'select', filter: true, options: opts('А', 'Б') } });
  filterIds.push(r.data?.field?.id);
  check(`фильтр ${i + 1} из 5: 200`, r.status === 200 && r.data.field.filter === true, r.data);
}
r = await s.api(`/projects/${proj.id}/tools/${W2}/wall/fields`, { method: 'POST', body: { name: 'Шестой', type: 'select', filter: true, options: opts('А') } });
check('шестой фильтр — 400', r.status === 400 && r.data.code === 'office_tool_full' && /Фильтров не больше 5/.test(r.data.message), r.data);
r = await s.api(`/projects/${proj.id}/tools/${W2}/wall/fields`, { method: 'POST', body: { name: 'Шестой', type: 'select', options: opts('А') } });
const sixth = r.data?.field?.id;
check('шестое поле без фильтра — 200', r.status === 200 && r.data.field.filter === false, r.data);
r = await s.api(`/projects/${proj.id}/tools/${W2}/wall/fields/${sixth}`, { method: 'PATCH', body: { filter: true } });
check('включить шестой фильтр правкой — 400', r.status === 400, r.data);
r = await s.api(`/projects/${proj.id}/tools/${W2}/wall/fields/${filterIds[0]}`, { method: 'PATCH', body: { filter: false } });
r = await s.api(`/projects/${proj.id}/tools/${W2}/wall/fields/${sixth}`, { method: 'PATCH', body: { filter: true } });
check('снять один фильтр — шестой включается', r.status === 200 && r.data.field.filter === true, r.data);
check('у первой страницы данные свои (7 полей)', (await state()).fields.length === 7 && (await state(proj.id, W2)).fields.length === 6);

console.log('Порядок полей');
st = await state();
const ids = st.fields.map((f) => f.id);
r = await call('/order/fields', 'PUT', { ids: [...ids].reverse() });
check('новый порядок: 200, поля в обратном порядке', r.status === 200 && r.data.fields.map((f) => f.id).join() === [...ids].reverse().join(), r.data);
for (const [name, list] of [['не все поля', ids.slice(1)], ['повтор', [ids[0], ids[0], ...ids.slice(2)]], ['чужое поле', [...ids.slice(1), 'nofield99']]]) {
  r = await call('/order/fields', 'PUT', { ids: list });
  check(`порядок: ${name} — 400`, r.status === 400, r.data);
}
await call('/order/fields', 'PUT', { ids });

console.log('Карточки');
const html = '<p>Текст <b>жирный</b> <a href="https://example.com/a">ссылка</a></p><script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">злая</a>';
r = await call('/cards', 'POST', { title: '  Первая   идея ', fav: true, values: { [P]: hi, [T]: [t1, t2, t1], [X]: 'Книга', [L]: html, [U]: 'https://example.com/x?y=1', [DT]: '2026-12-31', [N]: '12,50' } });
check('карточка: 200', r.status === 200 && r.data.card.title === 'Первая идея' && r.data.card.fav === true, r.data);
const c1 = r.data.card?.id;
const v1 = r.data.card?.values ?? {};
const created1 = r.data.card?.created;
const order1 = r.data.card?.order;
check('значения: выбор, теги без повторов, текст, ссылка, дата', v1[P] === hi && JSON.stringify(v1[T]) === JSON.stringify([t1, t2]) && v1[X] === 'Книга' && v1[U] === 'https://example.com/x?y=1' && v1[DT] === '2026-12-31', v1);
check('число хранится каноническим', v1[N] === 12.5, v1[N]);
check('длинный текст очищен: без script, onerror, javascript:', typeof v1[L] === 'string' && !/script|onerror|javascript:/i.test(v1[L]) && v1[L].includes('жирный') && v1[L].includes('https://example.com/a'), v1[L]);
r = await call(`/cards/${c1}`, 'PATCH', { values: { [L]: '<p>До</p><div data-type="prompt" data-title="Шаблон" onclick="x()"><pre>Текст <b>промта</b></pre></div><iframe src="x"></iframe>' } });
check('длинный текст хранит блок промта, без событий и iframe', r.status === 200 && r.data.card.values[L].includes('<div data-type="prompt" data-title="Шаблон"><pre>Текст') && !/onclick|iframe|<b>/i.test(r.data.card.values[L]), r.data);
r = await call(`/cards/${c1}`, 'PATCH', { values: { [L]: `<h2 onclick="x()">Раздел</h2><h3>Подраздел</h3><h4>Ещё</h4><h1>Не пройдёт</h1><table style="width:1px" onclick="x()"><thead><tr><th data-align="center" onclick="x()">Колонка</th></tr></thead><tbody><tr><td data-bg="yellow" colspan="1"><p>Ячейка</p></td></tr></tbody></table>` } });
check('длинный текст хранит h2–h4 и таблицу, без событий и h1', r.status === 200 && /<h2>Раздел<\/h2>/.test(r.data.card.values[L]) && /<h3>/.test(r.data.card.values[L]) && /<h4>/.test(r.data.card.values[L]) && /<table/.test(r.data.card.values[L]) && /<th data-align="center">/.test(r.data.card.values[L]) && !/onclick|<h1/i.test(r.data.card.values[L]), r.data);
r = await call(`/cards/${c1}`, 'PATCH', { values: { [L]: `<p>${'я'.repeat(60000)}</p>` } });
check('длинный текст на 60 000 знаков (больше старых 5000, больше столбца text) сохраняется целиком', r.status === 200 && r.data.card.values[L].length === 60007, r.data.card?.values?.[L]?.length ?? r.data);
r = await call(`/cards/${c1}`, 'PATCH', { values: { [L]: html } });
const stored = JSON.parse((await raw())[`card.${c1}`]);
check('в базе HTML только в роде h, остальное строки', !/<|>/.test(JSON.stringify({ x: stored.x, n: stored.n, g: stored.g, b: stored.b })) && /^20\d\d-/.test(stored.c), stored);
for (const [name, values] of [
  ['поля нет', { nofield99: 'x' }],
  ['выбор: значения нет в списке', { [P]: 'nope000000' }],
  ['выбор: число вместо id', { [P]: 5 }],
  ['теги: чужое значение', { [T]: ['nope000000'] }],
  ['теги: не список', { [T]: 'x' }],
  ['ссылка javascript:', { [U]: 'javascript:alert(1)' }],
  ['ссылка data:', { [U]: 'data:text/html,<script>alert(1)</script>' }],
  ['ссылка mailto:', { [U]: 'mailto:a@b.c' }],
  ['ссылка без схемы', { [U]: 'example.com' }],
  ['ссылка с кавычкой', { [U]: 'https://a.b/"onmouseover=alert(1)' }],
  ['дата 30 февраля', { [DT]: '2026-02-30' }],
  ['дата строкой', { [DT]: 'вчера' }],
  ['число буквами', { [N]: 'много' }],
  ['число 1e5', { [N]: '1e5' }],
  ['число больше 12 знаков', { [N]: '1000000000000' }],
  ['текст длиннее 300', { [X]: 'я'.repeat(301) }],
  ['длинный текст больше технического потолка (200 000) после очистки', { [L]: `<p>${'я'.repeat(200001)}</p>` }],
  ['текст массивом', { [X]: ['a'] }],
]) {
  r = await call('/cards', 'POST', { title: 'Плохая', values });
  check(`карточка: ${name} — 400`, r.status === 400, r.data);
}
for (const [name, body] of [['без названия', { values: {} }], ['пустое название', { title: '  ' }], ['название 121', { title: 'я'.repeat(121) }]]) {
  r = await call('/cards', 'POST', body);
  check(`карточка: ${name} — 400`, r.status === 400, r.data);
}
check('отказы не создали карточек', (await state()).cards.length === 1);
r = await call('/cards', 'POST', { title: 'Вторая', values: { [P]: mid, [C]: true } });
check('значение удалённого поля («Готово») — 400', r.status === 400, r.data);
r = await call('/cards', 'POST', { title: 'Вторая', values: { [P]: mid } });
const c2 = r.data.card?.id;
check('вторая карточка: порядок после первой', r.status === 200 && r.data.card.order > order1 && (await state()).cards.map((c) => c.id).join() === `${c1},${c2}`, r.data);
r = await call('/cards', 'POST', { title: 'Без полей' });
const c3 = r.data.card?.id;
check('карточка только с названием: значения пусты', r.status === 200 && Object.keys(r.data.card.values).length === 0, r.data);

console.log('Правка карточки');
r = await call(`/cards/${c1}`, 'PATCH', { title: 'Первая (правка)', values: { [X]: 'Фильм', [P]: null, [N]: '' } });
check('правка: название, значение заменено, null и пусто снимают', r.status === 200 && r.data.card.title === 'Первая (правка)' && r.data.card.values[X] === 'Фильм' && !(P in r.data.card.values) && !(N in r.data.card.values) && JSON.stringify(r.data.card.values[T]) === JSON.stringify([t1, t2]), r.data);
check('изменена не раньше создания, дата создания прежняя', r.data.card.modified >= r.data.card.created && r.data.card.created === created1, r.data.card);
r = await call(`/cards/${c1}`, 'PATCH', { fav: false });
check('избранное снято', r.status === 200 && r.data.card.fav === false && r.data.card.values[X] === 'Фильм', r.data);
r = await call(`/cards/${c1}`, 'PATCH', { values: { [U]: 'javascript:alert(1)' } });
check('правка: javascript: — 400, прежнее значение цело', r.status === 400 && (await state()).cards.find((c) => c.id === c1).values[U] === 'https://example.com/x?y=1', r.data);
r = await call('/cards/nocard9999', 'PATCH', { title: 'x' });
check('правка несуществующей — 404', r.status === 404, r.data);
r = await call(`/cards/${c3}`, 'DELETE');
check('удаление карточки: 200', r.status === 200 && r.data.deleted === true && (await state()).cards.length === 2, r.data);
r = await call(`/cards/${c3}`, 'DELETE');
check('повторное удаление — 404', r.status === 404, r.data);

console.log('Порядок карточек');
r = await call('/order/cards', 'PUT', { ids: [c2, c1] });
check('порядок: 200, вторая первой', r.status === 200 && r.data.cards.map((c) => c.id).join() === `${c2},${c1}`, r.data);
r = await call('/cards', 'POST', { title: 'Третья' });
const c4 = r.data.card.id;
r = await call('/order/cards', 'PUT', { ids: [c4, c2] });
check('часть списка: перечисленные меняются местами, остальные на местах', r.status === 200 && r.data.cards.map((c) => c.id).join() === `${c4},${c1},${c2}`, r.data.cards?.map((c) => c.id));
for (const [name, list] of [['чужая карточка', [c1, 'nocard9999']], ['повтор', [c1, c1]]]) {
  r = await call('/order/cards', 'PUT', { ids: list });
  check(`порядок карточек: ${name} — 400`, r.status === 400, r.data);
}

console.log('Группировка по умолчанию');
r = await call('/settings', 'PATCH', { group: P });
check('группировка по полю «Выбор»', r.status === 200 && r.data.group === P, r.data);
r = await call('/settings', 'PATCH', { group: X });
check('группировка по тексту — 400', r.status === 400, r.data);

console.log('Закреп');
st = await state();
check('по умолчанию у карточек pin=false', st.cards.length >= 3 && st.cards.every((cd) => cd.pin === false), st.cards);
const orderBefore = (await state()).cards.map((cd) => `${cd.id}:${cd.order}`).join();
r = await call(`/cards/${c1}`, 'PATCH', { pin: true });
check('закрепить: 200, pin=true, остальное на месте', r.status === 200 && r.data.card.pin === true && r.data.card.title === 'Первая (правка)' && r.data.card.fav === false, r.data);
check('закреп не меняет ручной порядок и значения', (await state()).cards.map((cd) => `${cd.id}:${cd.order}`).join() === orderBefore);
check('в базе у закреплённой p=1, у остальных ключа нет', JSON.parse((await raw())[`card.${c1}`]).p === 1 && !('p' in JSON.parse((await raw())[`card.${c2}`])));
r = await call(`/cards/${c1}`, 'PATCH', { title: 'Первая (правка)' });
check('правка без поля pin закреп не снимает', r.status === 200 && r.data.card.pin === true, r.data);
r = await call(`/cards/${c1}`, 'PATCH', { fav: true });
check('избранное и закреп независимы', r.status === 200 && r.data.card.pin === true && r.data.card.fav === true, r.data);
await call(`/cards/${c1}`, 'PATCH', { fav: false });
r = await call('/order/cards', 'PUT', { ids: [c2, c4] });
check('порядок только части карточек не сдвигает закреплённую (она остаётся на своём месте)', r.status === 200 && r.data.cards.map((cd) => cd.id).join() === `${c2},${c1},${c4}`, r.data.cards?.map((cd) => cd.id));
await call('/order/cards', 'PUT', { ids: [c4, c2] });
r = await call(`/cards/${c1}`, 'PATCH', { pin: false });
check('открепить: pin=false, ключ p из карточки убран, место прежнее', r.status === 200 && r.data.card.pin === false && !('p' in JSON.parse((await raw())[`card.${c1}`])), r.data);
check('после открепления порядок тот же, что был до закрепа', (await state()).cards.map((cd) => cd.id).join() === `${c4},${c1},${c2}`, (await state()).cards.map((cd) => cd.id));
r = await call('/cards', 'POST', { title: 'Сразу закреплённая', pin: true });
check('новая карточка сразу закреплена', r.status === 200 && r.data.card.pin === true, r.data);
const cPin = r.data.card.id;
await call(`/cards/${cPin}`, 'DELETE');
for (const bad of ['да', 2, null, [1]]) {
  r = await call(`/cards/${c1}`, 'PATCH', { pin: bad });
  check(`pin=${JSON.stringify(bad)} — 400`, r.status === 400, r.data);
}
r = await put({ [`card.${c4}`]: JSON.stringify({ t: 'Подмена', f: 0, p: 2, o: 0, c: '2026-11-24T10:00:00Z', m: '2026-11-24T10:00:00Z' }) });
check('p=2 через общий маршрут — 400', r.status === 400, r.data);
r = await put({ [`card.${c4}`]: JSON.stringify({ t: 'Третья', f: 0, p: 1, o: 0, c: '2026-11-24T10:00:00Z', m: '2026-11-24T10:00:00Z' }) });
check('p=1 через общий маршрут — принимается', r.status === 200 && (await state()).cards.find((cd) => cd.id === c4).pin === true, r.data);
await call(`/cards/${c4}`, 'PATCH', { pin: false });

console.log('Смена типа поля');
r = await call(`/fields/${X}`, 'PATCH', { type: 'long' });
check('текст → длинный текст: без подтверждения, значение перенесено', r.status === 200 && r.data.affected === 0 && r.data.field.type === 'long' && (await state()).cards.find((c) => c.id === c1).values[X] === '<p>Фильм</p>', r.data);
r = await call(`/fields/${X}`, 'PATCH', { type: 'text' });
check('длинный (один абзац) → текст: без подтверждения', r.status === 200 && r.data.affected === 0 && (await state()).cards.find((c) => c.id === c1).values[X] === 'Фильм', r.data);
r = await call(`/fields/${X}`, 'PATCH', { type: 'number' });
check('текст → число с нечисловым значением: 409 и число затронутых', r.status === 409 && r.data.code === 'office_wall_confirm' && r.data.data.affected === 1, r.data);
check('при отказе всё осталось', (await state()).fields.find((f) => f.id === X).type === 'text' && (await state()).cards.find((c) => c.id === c1).values[X] === 'Фильм');
r = await s.api(`${W}/fields/${X}`, { method: 'PATCH', body: { type: 'number', confirm: true } });
check('с confirm: тип сменён, значение очищено, affected 1', r.status === 200 && r.data.affected === 1 && r.data.field.type === 'number' && !(X in (await state()).cards.find((c) => c.id === c1).values), r.data);
r = await call(`/fields/${T}`, 'PATCH', { type: 'select' });
check('теги → выбор, где у карточки два тега: 409', r.status === 409 && r.data.data.affected === 1, r.data);
r = await call(`/fields/${P}`, 'PATCH', { type: 'tags' });
check('выбор → теги без потерь', r.status === 200 && r.data.affected === 0 && r.data.field.type === 'tags' && JSON.stringify((await state()).cards.find((c) => c.id === c2).values[P]) === JSON.stringify([mid]), r.data);
check('группировка осталась (теги подходят)', (await state()).settings.group === P);
r = await call(`/fields/${P}`, 'PATCH', { type: 'select' });
check('теги → выбор с одним тегом: без потерь', r.status === 200 && r.data.affected === 0 && (await state()).cards.find((c) => c.id === c2).values[P] === mid, r.data);
r = await call(`/fields/${P}`, 'PATCH', { options: opts('Высокий', 'Низкий').map((o, i) => (i === 0 ? { ...o, id: hi } : o)) });
check('убрать значение «Средний», которое выбрано у карточки: 409', r.status === 409 && r.data.data.affected === 1, r.data);
r = await s.api(`${W}/fields/${P}`, { method: 'PATCH', body: { options: opts('Высокий', 'Низкий').map((o, i) => (i === 0 ? { ...o, id: hi } : o)), confirm: true } });
check('с confirm: значение убрано у карточки', r.status === 200 && r.data.affected === 1 && !(P in (await state()).cards.find((c) => c.id === c2).values), r.data);
r = await call(`/fields/${P}`, 'PATCH', { type: 'text' });
check('выбор → текст: без подтверждения, если у карточек пусто', r.status === 200, r.data);
check('поле-фильтр стало текстом: фильтр снят, группировка очищена', (await state()).fields.find((f) => f.id === P).filter === false && (await state()).settings.group === null);
r = await call(`/fields/${T}`, 'DELETE');
check('удаление поля со значениями: 409 с числом карточек', r.status === 409 && r.data.data.affected === 1 && r.data.code === 'office_wall_confirm', r.data);
check('карточка при отказе цела', (await state()).cards.find((c) => c.id === c1).values[T].length === 2);
r = await s.api(`${W}/fields/${T}?confirm=1`, { method: 'DELETE' });
check('с confirm: удалено, affected 1, значений нет', r.status === 200 && r.data.deleted === true && r.data.affected === 1 && !(T in (await state()).cards.find((c) => c.id === c1).values) && !(await state()).fields.some((f) => f.id === T), r.data);
check('в базе нет ключа поля и «сирот» в карточках', !(`field.${T}` in (await raw())) && !Object.values(await raw()).some((v) => v.includes(T)));

console.log('Общий маршрут значений: целостность');
r = await call(`/cards/${c2}`, 'PATCH', { values: { [U]: 'https://example.com/two', [N]: 5 } });
check('подготовка: у второй карточки ссылка и число', r.status === 200 && r.data.card.values[N] === 5, r.data);
const bare = (extra) => JSON.stringify({ t: 'Подмена', f: 0, o: 0, c: '2026-11-24T10:00:00Z', m: '2026-11-24T10:00:00Z', ...extra });
r = await put({ [`card.${c4}`]: bare({ x: { nofield99: 'a' } }) });
check('карточка со значением несуществующего поля — 400', r.status === 400 && r.data.code === 'office_wall_orphan', r.data);
r = await put({ [`card.${c4}`]: bare({ x: { [U]: 'javascript:alert(1)' } }) });
check('карточка со ссылкой javascript: — 400', r.status === 400 && r.data.code === 'office_wall_value', r.data);
r = await put({ [`card.${c4}`]: bare({ h: { [X]: '<p>x</p>' } }) });
check('HTML под не-длинным полем (чужой род) — 400', r.status === 400 && r.data.code === 'office_wall_type', r.data);
r = await put({ [`card.${c4}`]: bare({ h: { [L]: '<p onclick="alert(1)">Привет</p><script>alert(2)</script>' } }) });
check('длинный текст через общий маршрут очищается', r.status === 200 && !/onclick|script/.test(JSON.parse((await raw())[`card.${c4}`]).h[L]) && JSON.parse((await raw())[`card.${c4}`]).h[L].includes('Привет'), r.data);
r = await put({ [`field.${U}`]: JSON.stringify({ n: 'Ссылка', y: 'date', o: 4, f: 0, k: 0 }), 'cfg.title': 'Откат' });
check('ссылка → дата при карточке со ссылкой, в обход маршрута: 400 и пакет откатился', r.status === 400 && (await state()).settings.title !== 'Откат' && (await state()).fields.find((f) => f.id === U).type === 'link', r.data);
r = await put({ [`field.${N}`]: JSON.stringify({ n: 'Цена', y: 'check', o: 6, f: 0, k: 0 }) });
check('число → галочка при карточке с числом, в обход маршрута: 400', r.status === 400, r.data);
r = await put({ [`field.${N}`]: null });
check('удалить поле с данными в обход маршрута: 400', r.status === 400, r.data);
r = await put({ [`field.${X}`]: JSON.stringify({ n: 'Источник', y: 'check', o: 2, f: 0, k: 0 }) });
check('поле без данных можно сменить и общим маршрутом (проверка идёт по итогу)', r.status === 200 && (await state()).fields.find((f) => f.id === X).type === 'check', r.data);
r = await put({ 'cfg.group': 'nofield99' });
check('группировка на несуществующее поле через общий маршрут — 400', r.status === 400, r.data);
r = await put({ [`field.${U}`]: JSON.stringify({ n: 'Ссылка', y: 'link', o: 4, f: 1, k: 0 }) });
check('фильтр на ссылке через общий маршрут — 400', r.status === 400, r.data);
for (const key of ['cfg.x', 'field', 'card.AB', 'field.abcd\n', 'note.abcd1234']) {
  r = await put({ [key]: '1' });
  check(`ключ ${JSON.stringify(key)} — 400`, r.status === 400 && r.data.code === 'office_tool_key', r.data);
}
r = await s.api(`${D}/export`);
check('выгрузка: Markdown «Стена 1» с полями и карточками, имя wall-…', r.status === 200 && r.data.markdown.includes('- Формат: Стена 1') && r.data.markdown.includes('## Поле: ') && r.data.markdown.includes('## Карточка: ') && !r.data.markdown.includes('field.') && r.data.filename.startsWith('wall-'), r.data);

console.log('Названия полей не повторяются');
const nm = (await state()).fields[0].name;
r = await call('/fields', 'POST', { name: ` ${nm.toUpperCase()} `, type: 'text' });
check('поле с уже занятым названием (без учёта регистра) — 400', r.status === 400 && r.data.code === 'office_wall_dupe', r.data);
const second = (await state()).fields[1];
r = await call(`/fields/${second.id}`, 'PATCH', { name: nm });
check('переименование в занятое название — 400, имя не изменилось', r.status === 400 && (await state()).fields[1].name === second.name, r.data);

console.log('Выгрузка и импорт в другой проект');
const dest = await mk(`Импорт ${word}`);
await s.api(`/projects/${dest.id}/tools/${KEY}`, { method: 'PATCH', body: { enabled: true } });
const md = (await s.api(`${D}/export`)).data.markdown;
r = await s.api(`/projects/${dest.id}/tools/${KEY}/import`, { method: 'POST', body: { markdown: md } });
check('предпросмотр импорта: ошибок нет, поля и карточки добавятся', r.status === 200 && r.data.blocked === false && r.data.add >= 5, r.data);
r = await s.api(`/projects/${dest.id}/tools/${KEY}/import`, { method: 'POST', body: { markdown: md, apply: true } });
check('импорт записан', r.status === 200 && r.data.added >= 5, r.data);
const imported = await state(dest.id);
check('в другом проекте те же поля и карточки', imported.fields.length === (await state()).fields.length && imported.cards.length === (await state()).cards.length && imported.cards.some((cd) => cd.title === 'Первая (правка)'), imported.cards.length);
const mark = (await s.api(`/projects/${dest.id}/tools/${KEY}/wall/fields`, { method: 'POST', body: { name: 'Метка', type: 'select', options: [{ name: 'А', color: 'red' }] } })).data.field;
await s.api(`/projects/${dest.id}/tools/${KEY}/wall/cards`, { method: 'POST', body: { title: 'С меткой', values: { [mark.id]: mark.options[0].id } } });
const markCard = (await state(dest.id)).cards.find((cd) => cd.title === 'С меткой');
await s.api(`/projects/${dest.id}/tools/${KEY}/wall/cards/${markCard.id}`, { method: 'PATCH', body: { pin: true } });
const mdDest = (await s.api(`/projects/${dest.id}/tools/${KEY}/export`)).data.markdown;
check('выгрузка: признак «закреплена»', / · закреплена · /.test(mdDest), mdDest.slice(0, 400));
const third = await mk(`Перенос ${word}`);
extra.push(third);
await s.api(`/projects/${third.id}/tools/${KEY}`, { method: 'PATCH', body: { enabled: true } });
r = await s.api(`/projects/${third.id}/tools/${KEY}/import`, { method: 'POST', body: { markdown: mdDest, apply: true } });
const moved = await state(third.id);
check('импорт переносит закреп', r.status === 200 && moved.cards.find((cd) => cd.title === 'С меткой')?.pin === true && moved.cards.filter((cd) => cd.pin).length === 1);
const old = mdDest.replace(/ · закреплена · /g, ' · ');
const fourth = await mk(`Старый файл ${word}`);
extra.push(fourth);
await s.api(`/projects/${fourth.id}/tools/${KEY}`, { method: 'PATCH', body: { enabled: true } });
r = await s.api(`/projects/${fourth.id}/tools/${KEY}/import`, { method: 'POST', body: { markdown: old, apply: true } });
const oldSt = await state(fourth.id);
check('старый файл без закрепа импортируется как раньше', r.status === 200 && oldSt.cards.every((cd) => cd.pin === false) && oldSt.cards.length === moved.cards.length);
await s.api(`/projects/${third.id}/tools/${KEY}`, { method: 'PATCH', body: { enabled: false } });
await s.api(`/projects/${fourth.id}/tools/${KEY}`, { method: 'PATCH', body: { enabled: false } });
const noOptions = mdDest.split('\n').filter((l) => !l.startsWith('- Значение:')).join('\n');
r = await s.api(`/projects/${dest.id}/tools/${KEY}/import`, { method: 'POST', body: { markdown: noOptions } });
check('из файла убрали значения списка: значение у карточки не принимается (предупреждение), сирот не бывает', r.status === 200 && r.data.blocked === false && r.data.warnings.some((w) => w.includes('нет в списке поля')) && r.data.change === 2, r.data);
check('предпросмотр ничего не записал: список и значение карточки на месте', (await state(dest.id)).fields.find((f) => f.name === 'Метка').options.length === 1 && (await state(dest.id)).cards.find((cd) => cd.title === 'С меткой').values[mark.id] === mark.options[0].id);
r = await s.api(`/projects/${dest.id}/tools/${KEY}/import`, { method: 'POST', body: { markdown: mdDest } });
check('повторный предпросмотр той же выгрузки: всё совпадает, добавлять нечего', r.status === 200 && r.data.add === 0 && r.data.change === 0 && r.data.same >= 5 && !r.data.errors.length && !r.data.warnings.length, r.data);
r = await s.api(`/projects/${dest.id}/tools/${KEY}/import`, { method: 'POST', body: { markdown: `${mdDest}\n## Карточка: Из файла\n- Нет такого поля: 1\n` } });
check('карточка без номера и неизвестное поле: добавится 1 запись, строка пропущена с предупреждением', r.status === 200 && r.data.add === 1 && r.data.warnings.length === 1 && r.data.warnings[0].includes('нет поля'), r.data);
for (const [name, text] of [['вид поля не из списка', '## Поле: А\n- Вид: Хрень'], ['повтор названия поля', '## Поле: А\n## Поле: а'], ['слишком длинная строка', 'я'.repeat(40001)], ['карточка без названия', '## Карточка: \n- x: 1']]) {
  r = await s.api(`/projects/${dest.id}/tools/${KEY}/import`, { method: 'POST', body: { markdown: text } });
  check(`разбор: ${name} — ошибка в предпросмотре`, r.status === 200 && r.data.blocked === true && r.data.errors.length > 0, r.data);
}
r = await s.api(`/projects/${dest.id}/tools/${KEY}/import`, { method: 'POST', body: { markdown: '\n'.repeat(70001) } });
check('больше 70 000 строк — ошибка без разбора', r.status === 200 && r.data.blocked === true, r.data);
const t0 = Date.now();
r = await s.api(`/projects/${dest.id}/tools/${KEY}/import`, { method: 'POST', body: { markdown: `## Карточка: Тяжёлая\n- Описание:\n${('    ' + '[a](b '.repeat(700) + '\n').repeat(4)}` } });
check('тяжёлая строка (скобки, звёздочки) разбирается быстро и не ломает сервер', r.status === 200 && r.data.errors.length === 0 && Date.now() - t0 < 5000, Date.now() - t0);
const foreign = await mk(`Чужой ${word}`);
await s.api(`/projects/${foreign.id}/tools/${KEY}`, { method: 'PATCH', body: { enabled: true } });
extra.push(foreign);
for (const [name, id, key] of [['другая страница того же проекта (wall-2)', proj.id, 'wall-2'], ['страница с тем же ключом в другом проекте', foreign.id, KEY]]) {
  for (const [m, path, body] of [['PATCH', `/cards/${c1}`, { title: 'x' }], ['DELETE', `/cards/${c1}`], ['PATCH', `/fields/${X}`, { name: 'Чужое' }], ['DELETE', `/fields/${X}?confirm=1`]]) {
    r = await call(path, m, body, id, key);
    check(`id со страницы A на странице B (${name}): ${m} …${path.split('?')[0]} — 404`, r.status === 404, r.data);
  }
}
check('после чужих id карточка и поле на своей странице целы', (await state()).cards.some((c) => c.id === c1) && (await state()).fields.some((f) => f.id === X));
await s.api(`/projects/${foreign.id}/tools/${KEY}`, { method: 'PATCH', body: { enabled: false } });
r = await s.api(`/projects/${dest.id}/tools/${KEY}/import`, { method: 'POST', body: { markdown: '## Карточка: Опасная\n- Описание:\n    <script>window.__x=1</script> [x](javascript:alert(1)) <img src=x onerror=alert(1)>', apply: false } });
check('разметка в тексте — предпросмотр без ошибок', r.status === 200 && r.data.blocked === false, r.data);
r = await s.api(`/projects/${dest.id}/tools/${KEY}/import`, { method: 'POST', body: { markdown: '## Карточка: Опасная\n- Описание:\n    <script>window.__x=1</script> [x](javascript:alert(1)) <img src=x onerror=alert(1)>', apply: true } });
const danger = (await state(dest.id)).cards.find((cd) => cd.title === 'Опасная');
const dHtml = Object.values(danger?.values ?? {}).join('');
check('после записи HTML очищен: ни script, ни javascript:, ни onerror', r.status === 200 && danger && !/<script|javascript:|onerror|<img/i.test(dHtml), dHtml);
await s.api(`/projects/${dest.id}/tools/${KEY}`, { method: 'PATCH', body: { enabled: false } });
extra.push(dest);

console.log('Предел 500 карточек');
const batch = {};
const nowIso = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
for (let i = 0; i < 500; i += 1) batch[`card.m${String(i).padStart(5, '0')}x`] = JSON.stringify({ t: `К${i}`, f: 0, o: i + 100, c: nowIso, m: nowIso });
const total = Object.keys(await raw()).filter((k) => k.startsWith('card.')).length;
const room = 500 - total;
const part = Object.fromEntries(Object.entries(batch).slice(0, room));
r = await put(part);
check(`добить до 500 карточек одним пакетом: 200 (было ${total}, добавлено ${room})`, r.status === 200, r.data);
r = await call('/cards', 'POST', { title: '501-я' });
check('501-я карточка — 400', r.status === 400 && r.data.code === 'office_tool_full', r.data);
r = await put({ 'card.zzzzzzzz1': JSON.stringify({ t: '501', f: 0, o: 0, c: nowIso, m: nowIso }) });
check('501-я через общий маршрут — 400', r.status === 400 && r.data.code === 'office_tool_full', r.data);
r = await call('/order/cards', 'PUT', { ids: (await state()).cards.map((c) => c.id) });
check('порядок 500 карточек: 200', r.status === 200 && r.data.cards.length === 500, r.status);
r = await put(Object.fromEntries(Object.keys(part).map((k) => [k, null])));
check('пакетное удаление массовых карточек', r.status === 200 && (await state()).cards.length === total, r.data);
check('в базе число значений страницы совпадает с ответом', Number(sql(`select count(*) from wp_office_tool_values v join wp_office_tool_pages p on p.id = v.page_id where p.project_id = ${proj.id} and p.page_key = 'wall'`)) === Object.keys(await raw()).length);

console.log('Нагрузка: 500 карточек × 16 полей, размер ответа, выгрузка и импорт одним файлом');
const heavy = await mk(`Нагрузка ${word}`);
extra.push(heavy);
await s.api(`/projects/${heavy.id}/tools/${KEY}`, { method: 'PATCH', body: { enabled: true } });
const hc = (path, method, body) => call(path, method, body, heavy.id);
const types16 = ['select', 'select', 'select', 'tags', 'tags', 'long', 'long', 'text', 'text', 'text', 'text', 'link', 'link', 'date', 'date', 'number'];
const hf = [];
for (const [i, type] of types16.entries()) {
  const list = type === 'select' || type === 'tags' ? { options: opts('Один', 'Два', 'Три', 'Четыре'), filter: i < 2 } : {};
  const f = await hc('/fields', 'POST', { name: `Поле ${i + 1}`, type, ...list });
  hf.push(f.data.field);
}
check('шестнадцать полей разных типов созданы', hf.length === 16 && hf.every((f) => f?.id), hf.map((f) => f?.id));
const hv = (i) => {
  const val = {};
  const kinds = { x: {}, h: {}, n: {}, g: {} };
  hf.forEach((f, j) => {
    if (f.type === 'select') kinds.x[f.id] = f.options[(i + j) % 4].id;
    else if (f.type === 'tags') kinds.g[f.id] = [f.options[(i + j) % 4].id, f.options[(i + j + 1) % 4].id];
    else if (f.type === 'long') kinds.h[f.id] = '<p>' + 'Описание концепта, которое занимает несколько строк на карточке и в выгрузке. '.repeat(3) + '</p>';
    else if (f.type === 'text') kinds.x[f.id] = `Значение ${i}-${j}: текст про концепт`;
    else if (f.type === 'link') kinds.x[f.id] = `https://example-${i}.ru/${j}`;
    else if (f.type === 'date') kinds.x[f.id] = `2026-0${1 + (i % 9)}-1${j % 9}`;
    else kinds.n[f.id] = String(10000 + i * 50);
  });
  return { t: `Концепт ${i}: сайт психолога`, f: i % 17 === 0 ? 1 : 0, o: i, c: nowIso, m: nowIso, ...Object.fromEntries(Object.entries(kinds).filter(([, v]) => Object.keys(v).length)), ...val };
};
const bulkHeavy = {};
for (let i = 0; i < 500; i += 1) bulkHeavy[`card.m${String(i).padStart(5, '0')}x`] = JSON.stringify(hv(i));
const tPut = Date.now();
r = await s.api(`/projects/${heavy.id}/tools/${KEY}/values`, { method: 'PATCH', body: { values: bulkHeavy } });
check(`500 карточек, в каждой все 16 полей, записаны одним пакетом (${Date.now() - tPut} мс)`, r.status === 200, r.data);
const hpath = `/projects/${heavy.id}/tools/${KEY}/wall`;
const tGet = Date.now();
const wire = await s.raw(s.rest + hpath, { headers: { 'X-WP-Nonce': s.nonce, Accept: 'application/json', 'Accept-Encoding': 'identity' } });
const wireText = await wire.text();
const getMs = Date.now() - tGet;
const hState = JSON.parse(wireText);
console.log(`  GET …/wall: ${Buffer.byteLength(wireText)} байт, ${getMs} мс`);
check('GET …/wall: 500 карточек, 16 полей', hState.cards.length === 500 && hState.fields.length === 16 && hState.limits.fields === 16 && hState.limits.cards === 500, hState.limits);
check('ответ «Стены» без \\uXXXX-экранирования кириллицы и не больше 1,6 МБ', !/\\u04[0-9a-f]{2}/.test(wireText) && Buffer.byteLength(wireText) < 1600000, Buffer.byteLength(wireText));
check('ответ «Стены» читается как обычный JSON, кириллица и разметка целы', hState.cards[7].title === 'Концепт 7: сайт психолога' && Object.values(hState.cards[7].values).some((v) => typeof v === 'string' && v.startsWith('<p>Описание концепта')));
check('GET …/wall на 500 карточках быстрее 3 с', getMs < 3000, getMs);
const otherRoute = await s.raw(s.rest + `/projects/${heavy.id}/tools`, { headers: { 'X-WP-Nonce': s.nonce, Accept: 'application/json' } });
check('экранирование выключено только у маршрутов «Стены»: остальные ответы как прежде', /\\u04[0-9a-f]{2}/.test(await otherRoute.text()));
r = await hc('/cards', 'POST', { title: 'Лишняя' });
check('501-я карточка на загруженной странице — 400', r.status === 400 && r.data.code === 'office_tool_full', r.data);
const tExp = Date.now();
const exp = (await s.api(`/projects/${heavy.id}/tools/${KEY}/export`)).data.markdown;
console.log(`  выгрузка Markdown: ${exp.length} знаков, ${exp.split('\n').length} строк, ${Date.now() - tExp} мс`);
check('выгрузка 500 карточек укладывается в 70 000 строк и в предел файла', exp.split('\n').length < 70000 && exp.length < 3000000);
const heavy2 = await mk(`Нагрузка импорт ${word}`);
extra.push(heavy2);
await s.api(`/projects/${heavy2.id}/tools/${KEY}`, { method: 'PATCH', body: { enabled: true } });
const tPrev = Date.now();
r = await s.api(`/projects/${heavy2.id}/tools/${KEY}/import`, { method: 'POST', body: { markdown: exp } });
console.log(`  импорт: предпросмотр ${Date.now() - tPrev} мс`);
check('предпросмотр импорта: 500 карточек и 16 полей без ошибок, предел файла — как у значений страницы (3 000 000 знаков)', r.status === 200 && r.data.add === 516 && r.data.blocked === false && r.data.errors.length === 0 && r.data.limit === 3000000, r.data);
const tApply = Date.now();
r = await s.api(`/projects/${heavy2.id}/tools/${KEY}/import`, { method: 'POST', body: { markdown: exp, apply: true } });
console.log(`  импорт: запись ${Date.now() - tApply} мс`);
const back = await state(heavy2.id);
check('импорт записал 500 карточек и 16 полей, значения совпали с исходными', r.status === 200 && r.data.added === 516 && back.cards.length === 500 && back.fields.length === 16 && back.cards.every((cd, i) => cd.title === hState.cards[i].title && Object.keys(cd.values).length === Object.keys(hState.cards[i].values).length), r.data);
r = await s.api(`/projects/${heavy2.id}/tools/${KEY}/import`, { method: 'POST', body: { markdown: exp + '\n'.repeat(3000000 - exp.length + 1) } });
check('файл длиннее 3 000 000 знаков отклоняется с понятным сообщением', r.status === 400 && r.data.code === 'office_tool_import_long' && r.data.message.includes('3 000 000'), r.data);
const wide2 = await s.api(`/projects/${proj.id}/tools/wall-2/import`, { method: 'POST', body: { markdown: '\n'.repeat(1000001) } });
check('у «Стены 2» тот же предел файла, что у «Стены»', wide2.status === 200 && wide2.data.limit === 3000000);
r = await s.api(`/projects/${proj.id}/tools/goal-path/import`, { method: 'POST', body: { markdown: '\n'.repeat(1000001) } });
check('у «Пути к цели» предел файла прежний: 1 000 000 знаков', r.status === 400 && r.data.code === 'office_tool_import_long' && r.data.message.includes('1 000 000'), r.data);
await s.api(`/projects/${heavy.id}/tools/${KEY}`, { method: 'PATCH', body: { enabled: false } });
await s.api(`/projects/${heavy2.id}/tools/${KEY}`, { method: 'PATCH', body: { enabled: false } });

console.log('Предел 10 страниц на сайт');
const spare = [];
for (let i = 0; i < 5; i += 1) spare.push(await mk(`Ещё ${word} ${i}`));
extra.push(...spare);
const enabledNow = Number(sql("select count(*) from wp_office_tool_pages where enabled = 1 and page_key in ('wall', 'wall-2')"));
check('сейчас включено 2 страницы', enabledNow === 2, enabledNow);
let n = enabledNow;
let lastErr = null;
for (const p of spare) {
  for (const key of ['wall', 'wall-2']) {
    r = await s.api(`/projects/${p.id}/tools/${key}`, { method: 'PATCH', body: { enabled: true } });
    if (r.status === 200) n += 1;
    else lastErr = r;
  }
}
check('включено ровно 10, остальные отклонены с понятным сообщением', n === 10 && lastErr?.status === 400 && lastErr.data.code === 'office_wall_site_limit' && /не больше 10/.test(lastErr.data.message), { n, lastErr: lastErr?.data });
r = await s.api(D, { method: 'PATCH', body: { enabled: true } });
check('повторное включение уже включённой страницы не считается лишней', r.status === 200, r.data);
r = await s.api(D, { method: 'PATCH', body: { enabled: false } });
check('выключение освобождает место', r.status === 200);
r = await s.api(`/projects/${spare[4].id}/tools/wall-2`, { method: 'PATCH', body: { enabled: true } });
check('после выключения другая включается', r.status === 200, r.data);
r = await s.api(D, { method: 'PATCH', body: { enabled: true } });
check('а эта теперь не помещается (снова 10)', r.status === 400 && r.data.code === 'office_wall_site_limit', r.data);
sql("update wp_office_tool_pages set enabled = 0 where page_key in ('wall', 'wall-2') and project_id <> " + proj.id);
r = await s.api(D, { method: 'PATCH', body: { enabled: true } });
check('после очистки включается снова, данные на месте', r.status === 200 && (await state()).cards.length === total, r.data);

console.log('Права клиента');
const login = `wl${stamp.slice(-8)}`;
const pass = `Pw-${stamp}-aA1!`;
await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент стены', password: pass, projects: [proj.id] } });
const c = await new Session().login(login, pass);
const routes = [
  ['GET', ''],
  ['PATCH', '/settings', { title: 'взлом' }],
  ['POST', '/fields', { name: 'Х', type: 'text' }],
  ['PATCH', `/fields/${X}`, { name: 'взлом' }],
  ['DELETE', `/fields/${X}?confirm=1`],
  ['PUT', '/order/fields', { ids: [] }],
  ['POST', '/cards', { title: 'взлом' }],
  ['PATCH', `/cards/${c1}`, { title: 'взлом' }],
  ['PATCH', `/cards/${c1}`, { pin: true }],
  ['DELETE', `/cards/${c1}`],
  ['PUT', '/order/cards', { ids: [c1] }],
];
for (const [m, path, body] of routes) {
  r = await c.api(`${W}${path}`, { method: m, body });
  check(`клиент своего проекта: ${m} …/wall${path.replace(/[a-z0-9]{10}/g, '{id}')}${body && 'pin' in body ? ' (закреп)' : ''} — 403`, r.status === 403, r.status);
}
for (const key of ['wall', 'wall-2']) {
  const page = await (await c.raw(`/project/${proj.id}/tool/${key}/`)).text();
  check(`клиент: страница ${key} недоступна, данных в ответе нет`, !page.includes('Первая') && !page.includes('Идеи'));
}
check('клиент: данные не изменились', (await state()).cards.some((cd) => cd.id === c1 && cd.title === 'Первая (правка)') && (await state()).settings.title === 'Идеи');

console.log('Экран');
const page = await (await s.raw(`/project/${proj.id}/tool/${KEY}/`)).text();
check('экран страницы открывается, корень каркаса на месте', page.includes('data-wl-root') && page.includes('data-tool-page="wall"'));
const page2 = await (await s.raw(`/project/${proj.id}/tool/wall-2/`)).text();
check('вторая страница открывается тем же шаблоном', page2.includes('data-wl-root') && page2.includes('data-tool-page="wall-2"'));

console.log('Архив и удаление');
const other = await mk(`Архив ${word}`);
await s.api(`/projects/${other.id}/tools/wall`, { method: 'PATCH', body: { enabled: true } }).catch(() => null);
sql("update wp_office_tool_pages set enabled = 0 where page_key in ('wall', 'wall-2') and project_id not in (" + proj.id + ')');
r = await s.api(`/projects/${other.id}/tools/wall`, { method: 'PATCH', body: { enabled: true } });
await s.api(`/nodes/${other.id}/archive`, { method: 'POST' });
r = await call('/cards', 'POST', { title: 'в архив' }, other.id);
check('в архивном проекте запись — 409', r.status === 409, r.data);
r = await call('', 'GET', undefined, other.id);
check('в архивном проекте чтение — 200', r.status === 200, r.status);
for (const p of [proj, other, ...extra]) {
  await s.api(`/nodes/${p.id}/archive`, { method: 'POST' });
  await s.api(`/nodes/${p.id}`, { method: 'DELETE', body: { confirm: p.title } });
}
check('при удалении проекта значения удалены', sql(`select count(*) from wp_office_tool_values where project_id in (${[proj, other, ...extra].map((p) => p.id).join(',')})`) === '0');
console.log(`  (стенд: ${BASE})`);
summary();
