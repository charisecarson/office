// Страница «Путь к цели», вкладка «Заметки» (шаг 28): ключи note.*, tag.*, cfg.seed, значения и пределы (400 заметок, 20 тегов, 5 тегов на заметке),
// очистка описания (чужая разметка, javascript:, события, картинки, iframe), название-разметка хранится текстом и не выходит из #tool-data,
// ссылки заметок на теги (сирота, тег и заметка одним пакетом, снятие тега и удаление одним пакетом), транзакция «всё или ничего»,
// выгрузка и обратный импорт, права клиента, архив. Нужен стенд (up.sh) и клиент mariadb на порту 3307. Запуск: node tools/stand/rest-goal-path-notes.mjs
import { execFileSync } from 'node:child_process';
import { Session, BASE, check, summary } from './client.mjs';

const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q]).toString().trim();
const s = await new Session().login();
const stamp = String(Date.now());
const word = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const groups = (await s.api('/groups')).data;
const mk = async (title) => (await s.api('/projects', { method: 'POST', body: { title, group_id: groups[0].id } })).data;
const proj = await mk(`Заметки ${word}`);
const other = await mk(`Другой ${word}`);
const KEY = process.env.GP_KEY ?? 'goal-path';
const TITLE = KEY === 'goal-path-2' ? 'Путь к цели 2' : 'Путь к цели';
const D = `/projects/${proj.id}/tools/${KEY}`;
const imp = (body, id = proj.id) => s.api(`/projects/${id}/tools/${KEY}/import`, { method: 'POST', body });
const vals = async (id = proj.id) => (await s.api(`/projects/${id}/tools/${KEY}/values`)).data.values;
const put = (values, id = proj.id) => s.api(`/projects/${id}/tools/${KEY}/values`, { method: 'PATCH', body: { values } });
const now = () => new Date().toISOString().slice(0, 19) + 'Z';
const ids = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}${(100000 + i).toString(36)}`);
const tag = (over = {}) => JSON.stringify({ n: 'на потом', c: 2, o: 1, ...over });
const note = (over = {}) => JSON.stringify({ t: 'Идея', h: '<p>Текст</p>', f: 0, u: 0, g: [], c: now(), m: now(), ...over });
const code = (r) => r.data?.code;

for (const id of [proj.id, other.id]) await s.api(`/projects/${id}/tools/${KEY}`, { method: 'PATCH', body: { enabled: true } });

console.log('Ключи');
let r = await put({ 'tag.later': tag(), 'tag.urgent': tag({ n: 'срочно', c: 1, o: 2 }), 'cfg.seed': '1', 'note.n0000001': note({ g: ['later'], u: 1, f: 1 }) });
check('заметка, теги и отметка: 200, кто и когда', r.status === 200 && r.data.meta['note.n0000001'].by === 'admin' && /Z$/.test(r.data.meta['note.n0000001'].at), r.data);
const canon = JSON.parse((await vals())['note.n0000001']);
check('заметка хранится в каноническом виде', Object.keys(canon).join() === 't,h,f,u,g,c,m,o' && canon.o === 0 && canon.u === 1 && canon.f === 1 && canon.g.join() === 'later', canon);
for (const key of ['note', 'note.abc', 'note.ABCD', `note.${'a'.repeat(17)}`, 'tag.ab-cd', 'note.abcd.efgh', 'cfg.other', 'tag']) {
  r = await put({ [key]: '1' });
  check(`ключ ${key} — 400`, r.status === 400 && code(r) === 'office_tool_key', r.data);
}
for (const key of ['note.n0000001', 'tag.later', 'cfg.seed']) {
  for (const k of [`${key}\n`, `${key}\r\n`, `\n${key}`]) {
    r = await put({ [k]: '1' });
    check(`ключ ${JSON.stringify(k)} с переводом строки — 400`, r.status === 400 && code(r) === 'office_tool_key', r.data);
  }
}
r = await put({ 'cfg.seed': '0' });
check('cfg.seed не «1» — 400', r.status === 400 && code(r) === 'office_tool_value', r.data);

console.log('Значения');
const bad = [
  [note({ t: '' }), 'без названия'], [note({ t: 'я'.repeat(121) }), 'название 121 знак'], [note({ h: 5 }), 'описание — число'],
  [note({ f: 2 }), 'избранное 2'], [note({ u: 3 }), 'срочность 3'], [note({ u: -1 }), 'срочность -1'],
  [note({ g: 'later' }), 'теги строкой'], [note({ g: { a: 'later' } }), 'теги объектом'], [note({ g: ['LATER'] }), 'тег с заглавной'], [note({ g: ['abc'] }), 'тег из трёх знаков'],
  [note({ g: [5] }), 'тег числом'], [note({ g: ['later', 'urgent', 'aaaa', 'bbbb', 'cccc', 'dddd'] }), 'шесть тегов'],
  [note({ c: '' }), 'без даты создания'], [note({ c: '2026-11-23' }), 'дата без времени'], [note({ m: 1700000000 }), 'дата числом'], [note({ c: '2026-02-30T10:00:00Z' }), 'не настоящая дата'],
  [note({ c: '2019-12-31T10:00:00Z', m: '2019-12-31T10:00:00Z' }), 'до 2020 года'], [note({ c: '2090-01-01T00:00:00Z', m: '2090-01-01T00:00:00Z' }), 'далёкое будущее'],
  [note({ c: '2026-11-23T10:00:00Z', m: '2026-11-23T09:00:00Z' }), 'изменена раньше создания'], ['просто текст', 'не JSON'], ['["a"]', 'список вместо объекта'],
  [note({ h: `<p>${'я'.repeat(6500)}</p>` }), 'описание больше 6500 знаков'],
];
for (const [value, name] of bad) {
  r = await put({ 'note.n0000002': value });
  check(`заметка: ${name} — 400`, r.status === 400 && code(r) === 'office_tool_value', r.data);
}
for (const [value, name] of [[tag({ n: '' }), 'без названия'], [tag({ n: 'я'.repeat(31) }), 'название 31 знак'], [tag({ c: 0 }), 'цвет 0'], [tag({ c: 7 }), 'цвет 7'], [tag({ o: -1 }), 'порядок -1'], ['не JSON', 'не JSON']]) {
  r = await put({ 'tag.t0000002': value });
  check(`тег: ${name} — 400`, r.status === 400 && code(r) === 'office_tool_value', r.data);
}
r = await put({ 'note.n0000002': note({ u: '2', f: '1' }) });
check('срочность и избранное цифрами в строке — как у других страниц: принимаются числами', r.status === 200 && JSON.parse((await vals())['note.n0000002']).u === 2, r.data);
r = await put({ 'note.n0000001': note({ g: ['later'], u: 1, f: 1, o: -7 }) });
check('порядок «Вручную»: целое число хранится', r.status === 200 && JSON.parse((await vals())['note.n0000001']).o === -7, r.data);
for (const bad of [100000, -100000, 1.5, 'x', [1]]) {
  r = await put({ 'note.n0000001': note({ g: ['later'], o: bad }) });
  check(`порядок ${JSON.stringify(bad)} — 400`, r.status === 400 && code(r) === 'office_tool_value', r.data);
}
await put({ 'note.n0000002': null });
check('после отказов в базе только первые поля', Object.keys(await vals()).sort().join() === 'cfg.seed,note.n0000001,tag.later,tag.urgent');
r = await put({ 'note.n0000002': note({ h: `<p>${'я'.repeat(5990)}</p>` }) });
check('описание около 6000 знаков — можно', r.status === 200, r.data);
r = await put({ 'note.n0000002': null });
check('заметка удаляется', r.status === 200 && !(await vals())['note.n0000002'], r.data);

console.log('Очистка описания и названия');
const dirty = '<p onclick="alert(1)">а <strong style="x:y">б</strong></p><script>alert(1)</script><img src=x onerror=alert(1)><iframe src="//e.example"></iframe><a href="javascript:alert(1)">ссылка</a><a href="https://example.com/p?a=1&b=2">норм</a><a href="data:text/html;base64,AAAA">дата</a><ul data-type="taskList"><li data-type="taskItem" data-checked="true"><label><input type="checkbox" checked><span></span></label><div><p>пункт</p></div></li></ul><table><tr><td>т</td></tr></table><h2>з</h2>';
r = await put({ 'note.n0000003': note({ t: '</script><script>alert(2)</script><img src=x onerror=alert(3)>', h: dirty }) });
check('заметка с чужой разметкой принимается (очищается)', r.status === 200, r.data);
const n3 = JSON.parse((await vals())['note.n0000003']);
check('описание: нет script, onerror, onclick, style, iframe, img, table, javascript:, data:', !/script|onerror|onclick|style|iframe|<img|<table|<td|javascript:|data:/i.test(n3.h), n3.h);
check('описание: остались strong, https-ссылка и пункт с галочкой', n3.h.includes('<strong>б</strong>') && n3.h.includes('href="https://example.com/p?a=1&amp;b=2"') && n3.h.includes('data-type="taskItem" data-checked="true"') && n3.h.includes('пункт'), n3.h);
check('описание: заголовки и таблицы профиля списка не держит', !/<h2|<table/.test(n3.h), n3.h);
check('название-разметка хранится текстом как есть', n3.t === '</script><script>alert(2)</script><img src=x onerror=alert(3)>', n3.t);
const page = await (await s.raw(`/project/${proj.id}/tool/${KEY}/`)).text();
check('страница: разметка из названия не выходит из #tool-data', !page.includes('</script><script>alert(2)') && !page.includes('<img src=x onerror=alert(3)>'));
check('страница: значения лежат в #tool-data', page.includes('id="tool-data"') && page.includes('\\u003C'));
r = await put({ 'note.n0000003': note({ h: '<p>‮скрыто\u0000</p>' }) });
check('невидимые управляющие знаки из описания убираются', r.status === 200 && !/[‮\u0000]/.test((await vals())['note.n0000003']));
r = await put({ 'note.n0000003': note({ h: '<p></p><p><br></p>' }) });
check('пустое описание хранится как пустая строка', r.status === 200 && JSON.parse((await vals())['note.n0000003']).h === '', r.data);

console.log('Ссылки на теги');
r = await put({ 'note.n0000004': note({ g: ['nosuchtg'] }) });
check('заметка с несуществующим тегом — 400 office_tool_orphan', r.status === 400 && code(r) === 'office_tool_orphan', r.data);
r = await put({ 'tag.newtag01': tag({ n: 'новый', c: 3, o: 3 }), 'note.n0000004': note({ g: ['newtag01', 'later'] }) });
check('новый тег и заметка с ним одним пакетом — можно', r.status === 200, r.data);
r = await put({ 'tag.newtag01': null, 'note.n0000004': note({ g: ['newtag01'] }) });
check('удалить тег и оставить ссылку на него в том же пакете — 400', r.status === 400 && code(r) === 'office_tool_orphan', r.data);
r = await put({ 'tag.newtag01': null, 'note.n0000004': note({ g: ['later'] }) });
check('снять тег с заметки и удалить его одним пакетом — можно', r.status === 200 && !(await vals())['tag.newtag01'], r.data);
r = await put({ 'note.n0000005': note({ t: 'Хорошая' }), 'note.n0000006': note({ g: ['nosuchtg'] }) });
check('пакет «хорошая + плохая»: 400 и ничего не записано (транзакция)', r.status === 400 && !(await vals())['note.n0000005'], r.data);
r = await put({ 'note.n0000004': note({ g: ['later', 'urgent', 'later'] }) });
check('повтор тега в списке схлопывается', r.status === 200 && JSON.parse((await vals())['note.n0000004']).g.join() === 'later,urgent', r.data);

console.log('Пределы');
r = await put(Object.fromEntries(ids('tg', 18).map((id, i) => [`tag.${id}`, tag({ n: `Тег ${i}`, c: (i % 6) + 1, o: 10 + i })])));
check('теги: 2 + 18 = 20 — можно', r.status === 200 && Object.keys(await vals()).filter((k) => k.startsWith('tag.')).length === 20, r.data);
r = await put({ 'tag.tgextra1': tag({ n: 'лишний' }) });
check('21-й тег — 400 office_tool_full', r.status === 400 && code(r) === 'office_tool_full', r.data);
r = await put({ 'note.n0000004': note({ g: ['later', 'urgent', ...ids('tg', 3)] }) });
check('пять тегов на заметке — можно', r.status === 200, r.data);
r = await put({ 'note.n0000004': note({ g: ['later', 'urgent', ...ids('tg', 4)] }) });
check('шесть тегов на заметке — 400', r.status === 400 && code(r) === 'office_tool_value', r.data);
const have = Object.keys(await vals()).filter((k) => k.startsWith('note.')).length;
for (let part = 0; part * 100 + have < 400; part += 1) {
  const batch = {};
  ids(`m${part}`, Math.min(100, 400 - have - part * 100)).forEach((id, i) => { batch[`note.${id}`] = note({ t: `Заметка ${part * 100 + i}` }); });
  r = await put(batch);
  check(`заметки: пакет ${part + 1} — 200`, r.status === 200, r.data);
}
check('заметок ровно 400', Object.keys(await vals()).filter((k) => k.startsWith('note.')).length === 400);
r = await put({ 'note.zzzzzzzz': note() });
check('401-я заметка — 400 office_tool_full', r.status === 400 && code(r) === 'office_tool_full', r.data);
r = await put({ 'note.n0000001': note({ t: 'Правка при 400' }) });
check('правка существующей при 400 заметках — можно', r.status === 200, r.data);
const manyKeys = Object.keys(await vals()).filter((k) => k.startsWith('note.m'));
r = await put(Object.fromEntries(manyKeys.slice(0, 400).map((k) => [k, null])));
check('удаление заметок пакетом', r.status === 200 && Object.keys(await vals()).filter((k) => k.startsWith('note.')).length === 3, r.data);

console.log('Снять тег со всех заметок и удалить его одним запросом');
const tagged = { 'note.n0000007': note({ t: 'А', g: ['later'] }), 'note.n0000008': note({ t: 'Б', g: ['later', 'urgent'] }) };
await put(tagged);
r = await put({ 'note.n0000007': note({ t: 'А', g: [] }), 'note.n0000008': note({ t: 'Б', g: ['urgent'] }), 'tag.later': null });
check('сняли тег с двух заметок и удалили его', r.status === 200 && !(await vals())['tag.later'] && JSON.parse((await vals())['note.n0000008']).g.join() === 'urgent', r.data);
r = await put({ 'note.n0000001': note({ g: [] }) });
check('у заметки n0000001 тег «later» снят', r.status === 200);

console.log('Выгрузка и импорт Markdown');
await put({ 'note.n0000009': note({ t: 'С «кавычками» и "двойными"', h: '<p>строка <em>раз</em></p><ul><li>пункт</li></ul>', g: ['urgent'], u: 2, f: 1 }), 'tag.later': tag() });
const exp = await s.api(`${D}/export`);
const md = exp.data.markdown;
check('выгрузка: заголовок, ключи заметок и тегов', exp.status === 200 && md.startsWith(`# ${TITLE}: Заметки ${word}`) && md.includes('- note.n0000009: ') && md.includes('- tag.urgent: ') && md.includes('- cfg.seed: 1'), md.slice(0, 200));
check('выгрузка: каждая заметка — одна строка', md.split('\n').filter((l) => l.startsWith('- note.')).length === Object.keys(await vals()).filter((k) => k.startsWith('note.')).length);
let p = (await imp({ markdown: md }, other.id)).data;
check('предпросмотр в другой проект: всё новое, ошибок нет', p.errors.length === 0 && p.add === Object.keys(await vals()).length && p.change === 0 && p.blocked !== true, p);
check('предпросмотр показывает заметки и теги словами', p.add_list.some((x) => x.key === 'Заметка' && /срочно, избранная/.test(x.value)) && p.add_list.some((x) => x.key === 'Тег заметок'), p.add_list.slice(0, 4));
r = await imp({ markdown: md, apply: true }, other.id);
check('импорт в другой проект: 200', r.status === 200, r.data);
check('состояние второго проекта совпадает с первым', JSON.stringify(Object.entries(await vals()).sort()) === JSON.stringify(Object.entries(await vals(other.id)).sort()));
r = await imp({ markdown: md }, other.id);
check('повторный импорт: ничего нового и отличающегося', r.data.add === 0 && r.data.change === 0, r.data);
const evil = `- note.evil0001: ${note({ t: 'Чужая', h: '<p>а</p><script>alert(1)</script><img src=x onerror=alert(1)>', g: ['urgent'] })}`;
r = await imp({ markdown: evil, apply: true }, other.id);
check('импорт заметки с чужой разметкой: принято, разметка вычищена', r.status === 200 && !/script|onerror|<img/.test((await vals(other.id))['note.evil0001']), r.data);
p = (await imp({ markdown: `- note.noref001: ${note({ g: ['nosuchtg'] })}` })).data;
check('импорт заметки с несуществующим тегом: предпросмотр запрещает запись', p.blocked === true || p.errors.length > 0, p);
r = await imp({ markdown: `- note.noref001: ${note({ g: ['nosuchtg'] })}`, apply: true });
check('импорт заметки с несуществующим тегом: запись — 400', r.status === 400, r.data);
p = (await imp({ markdown: `- note.bad00001: ${note({ t: '' })}\n- tag.bad00001: ${tag({ c: 9 })}` })).data;
check('импорт мусорных значений: ошибки в предпросмотре', p.errors.length >= 2, p);
r = await imp({ markdown: `- note.n0000009: ${note({ t: 'Другое название', g: ['urgent'] })}` });
check('заметка с другим текстом отличается', r.status === 200 && r.data.change === 1 && r.data.add === 0, r.data);
r = await imp({ markdown: `- note.n0000009: ${note({ t: 'Другое название', g: ['urgent'] })}`, apply: true });
check('«Применить» без «Заменить» заметку не меняет', r.status === 200 && JSON.parse((await vals())['note.n0000009']).t.startsWith('С «кавычками»'), r.data);

console.log('Права клиента');
const login = `gn${stamp.slice(-8)}`;
const pass = `Pw-${stamp}-aA1!`;
await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент заметок', password: pass, projects: [proj.id] } });
const c = await new Session().login(login, pass);
for (const [m, path, body] of [['GET', `/projects/${proj.id}/tools`], ['GET', `${D}/values`], ['PATCH', `${D}/values`, { values: { 'note.hack0001': note({ t: 'взлом' }) } }], ['GET', `${D}/export`], ['POST', `${D}/import`, { markdown: `- note.hack0001: ${note({ t: 'взлом' })}` }]]) {
  r = await c.api(path, { method: m, body });
  check(`клиент своего проекта: ${m} ${path.replace(String(proj.id), '{id}')} — 403`, r.status === 403, r.status);
}
const html = await (await c.raw(`/project/${proj.id}/tool/${KEY}/`)).text();
check('клиент: заметок в ответе нет', !html.includes('С «кавычками»') && !html.includes('Идея'));
check('клиент: заметка не появилась', !(await vals())['note.hack0001']);

console.log('Архив и удаление');
await s.api(`/nodes/${other.id}/archive`, { method: 'POST' });
r = await put({ 'note.arch0001': note() }, other.id);
check('в архивном проекте запись — 409', r.status === 409, r.data);
for (const id of [proj.id, other.id]) {
  await s.api(`/nodes/${id}/archive`, { method: 'POST' });
  await s.api(`/nodes/${id}`, { method: 'DELETE', body: { confirm: id === proj.id ? proj.title : other.title } });
}
check('при удалении проекта значения удалены', sql(`select count(*) from wp_office_tool_values where project_id in (${proj.id}, ${other.id})`) === '0');
console.log(`  (стенд: ${BASE})`);
summary();
