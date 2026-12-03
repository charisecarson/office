// Страница «Путь к цели» (шаг 27): реестр и включение (в нескольких проектах со своими данными), ключи и значения (название, формулировка,
// цели, этапы, шаги, записи результата), чужая разметка в значениях, пределы (10 целей, 30 этапов, 400 шагов, 1500 записей на цель), целостность
// (запись без цели, шаг без этапа, удаление цели с записями), транзакция «всё или ничего», выгрузка и обратный импорт в другой проект,
// «Заменить» с отпечатком, права клиента. Нужен стенд (up.sh) и клиент mariadb на порту 3307. Запуск: node tools/stand/rest-goal-path.mjs
import { execFileSync } from 'node:child_process';
import { Session, BASE, check, summary } from './client.mjs';

const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q]).toString().trim();
const s = await new Session().login();
const stamp = String(Date.now());
const word = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const groups = (await s.api('/groups')).data;
const mk = async (title) => (await s.api('/projects', { method: 'POST', body: { title, group_id: groups[0].id } })).data;
const proj = await mk(`Цель ${word}`);
const other = await mk(`Другой ${word}`);
const KEY = process.env.GP_KEY ?? 'goal-path';
const TITLE = KEY === 'goal-path-2' ? 'Путь к цели 2' : 'Путь к цели';
const D = `/projects/${proj.id}/tools/${KEY}`;
const V = `${D}/values`;
const imp = (body, id = proj.id) => s.api(`/projects/${id}/tools/${KEY}/import`, { method: 'POST', body });
const vals = async (id = proj.id) => (await s.api(`/projects/${id}/tools/${KEY}/values`)).data.values;
const put = (values, id = proj.id) => s.api(`/projects/${id}/tools/${KEY}/values`, { method: 'PATCH', body: { values } });
const day = (back = 0) => new Date(Date.now() - back * 86400000).toISOString().slice(0, 10);
const goal = (over = {}) => JSON.stringify({ n: 'Заказы за месяц', t: 10, u: 'заказов', p: 'm', c: 1, o: 1, ...over });
const ids = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}${(100000 + i).toString(36)}`);

console.log('Реестр и включение');
let r = await s.api(`/projects/${proj.id}/tools`);
const entry = r.data.find((p) => p.key === KEY);
check('страница в реестре, выключена, называется «' + TITLE + '»', r.status === 200 && entry?.enabled === false && entry.title === TITLE && entry.note.length > 10, r.data);
r = await s.api(V);
check('выключенная: значения 404', r.status === 404, r.data);
r = await s.api(D, { method: 'PATCH', body: { enabled: true } });
check('включение: 200', r.status === 200 && r.data.enabled === true, r.data);
r = await s.api(`/projects/${other.id}/tools/${KEY}`, { method: 'PATCH', body: { enabled: true } });
check('та же страница включается во втором проекте', r.status === 200 && r.data.enabled === true, r.data);
check('значения пусты, у проектов свои', Object.keys(await vals()).length === 0 && Object.keys(await vals(other.id)).length === 0);

console.log('Ключи');
const g1 = 'goalaaaa';
r = await put({ [`goal.${g1}`]: goal(), 'cfg.title': 'Путь к 10 заказам', 'cfg.goal': 'Первые 10 заказов\nк концу месяца', 'stage.stg00001': '{"t":"Подготовка","o":1}', 'step.stg00001.st000001': '{"t":"Описать услугу","o":1,"d":0}', [`log.${g1}.lg000001`]: `${day()} 3` });
check('запись всех видов: 200, кто и когда', r.status === 200 && r.data.meta[`goal.${g1}`].by === 'admin' && /Z$/.test(r.data.meta[`goal.${g1}`].at), r.data);
const canon = JSON.parse((await vals())[`goal.${g1}`]);
check('цель хранится в каноническом виде', JSON.stringify(canon) === JSON.stringify({ n: 'Заказы за месяц', t: 10, u: 'заказов', p: 'm', s: '', e: '', c: 1, o: 1 }), canon);
for (const key of ['cfg.x', 'goal', 'goal.abc', 'goal.ABCD', `goal.${'a'.repeat(17)}`, 'step.abcd', 'log.abcd', 'goal.ab-cd', 'x.abcd', 'task.1-1', 'n.sent', 'log.abcd.efgh.ijkl']) {
  r = await put({ [key]: '1' });
  check(`ключ ${key} — 400`, r.status === 400 && r.data.code === 'office_tool_key', r.data);
}
for (const key of ['cfg.title', `goal.${g1}`, `log.${g1}.lg000001`]) {
  for (const k of [`${key}\n`, `${key}\r\n`, `\n${key}`]) {
    r = await put({ [k]: '1' });
    check(`ключ ${JSON.stringify(k)} с переводом строки — 400`, r.status === 400 && r.data.code === 'office_tool_key', r.data);
  }
}

console.log('Значения');
const bad = [
  [`goal.${g1}`, goal({ n: '' }), 'цель без названия'],
  [`goal.${g1}`, goal({ n: 'я'.repeat(81) }), 'название 81 знак'],
  [`goal.${g1}`, goal({ u: 'я'.repeat(21) }), 'единица 21 знак'],
  [`goal.${g1}`, goal({ t: 0 }), 'число-цель 0'],
  [`goal.${g1}`, goal({ t: 10000000 }), 'число-цель 10 000 000'],
  [`goal.${g1}`, goal({ t: 2.5 }), 'число-цель дробное'],
  [`goal.${g1}`, goal({ t: -1 }), 'число-цель отрицательное'],
  [`goal.${g1}`, goal({ p: 'y' }), 'период неизвестный'],
  [`goal.${g1}`, goal({ p: 'c' }), 'свой период без дат'],
  [`goal.${g1}`, goal({ p: 'c', s: '2026-12-10', e: '2026-12-01' }), 'начало позже конца'],
  [`goal.${g1}`, goal({ p: 'c', s: '2026-02-30', e: '2026-03-01' }), 'начало — не дата'],
  [`goal.${g1}`, goal({ p: 'c', s: '2026-01-01', e: '2029-02-01' }), 'период длиннее 1100 дней'],
  [`goal.${g1}`, goal({ c: 7 }), 'цвет 7'],
  [`goal.${g1}`, 'не json', 'цель не json'],
  [`goal.${g1}`, '[1,2]', 'цель — список'],
  ['stage.stg00001', '{"t":""}', 'этап без названия'],
  ['stage.stg00001', JSON.stringify({ t: 'я'.repeat(101), o: 1 }), 'этап 101 знак'],
  ['step.stg00001.st000001', '{"t":"а","o":1,"d":2}', 'отметка шага 2'],
  ['step.stg00001.st000001', JSON.stringify({ t: 'я'.repeat(201), o: 1, d: 0 }), 'шаг 201 знак'],
  ['step.stg00001.st000001', JSON.stringify({ t: 'а', o: 1, d: 0, w: 'я'.repeat(1001) }), '«Зачем» 1001 знак'],
  ['step.stg00001.st000001', '{"t":"а","o":1,"d":0,"k":["x"]}', '«Как» не строка'],
  ['step.stg00001.st000001', '{"t":"а","o":1,"d":0,"x":5}', 'описание не строка'],
  ['step.stg00001.st000001', JSON.stringify({ t: 'а', o: 1, d: 0, x: `<p>${'я'.repeat(6600)}</p>` }), 'описание длиннее предела'],
  [`log.${g1}.lg000001`, `${day()} 0`, 'запись 0'],
  [`log.${g1}.lg000001`, `${day()} 10000000`, 'запись 10 000 000'],
  [`log.${g1}.lg000001`, `${day()} 05`, 'запись «05»'],
  [`log.${g1}.lg000001`, `${day()} 1.5`, 'запись 1.5'],
  [`log.${g1}.lg000001`, `${day()} 5 `, 'запись с пробелом в конце'],
  [`log.${g1}.lg000001`, `${day()} 5\n`, 'запись с переводом строки'],
  [`log.${g1}.lg000001`, '2019-12-31 1', 'запись до 2020'],
  [`log.${g1}.lg000001`, '2026-02-30 1', 'запись — не дата'],
  [`log.${g1}.lg000001`, `${day(-5)} 1`, 'запись из будущего'],
  ['cfg.title', 'я'.repeat(121), 'название страницы 121 знак'],
  ['cfg.title', '   ', 'название страницы пробелы'],
  ['cfg.goal', 'я'.repeat(1001), 'формулировка 1001 знак'],
  ['cfg.start', '2026-02-30', 'начало срока — не дата'],
  ['cfg.end', '2019-12-31', 'конец срока до 2020'],
  ['cfg.end', '', 'конец срока пустой'],
];
for (const [key, value, name] of bad) {
  r = await put({ [key]: value });
  check(`${name} — 400`, r.status === 400 && /^office_tool_/.test(r.data.code), r.data);
}
// Шаг 60: описание очищается санитайзером заметок; прежние «Зачем» и «Как» склеиваются в него.
const dirty = await put({ 'stage.stg00009': '{"t":"Э","o":9}', 'step.stg00009.st000009': JSON.stringify({ t: 'Шаг', o: 1, d: 0, x: '<p>Есть <strong>жирное</strong></p><script>alert(1)</script><p onclick="a()">б</p><a href="javascript:alert(1)">ссылка</a>' }), 'step.stg00009.st000010': JSON.stringify({ t: 'Старый', o: 2, d: 0, w: 'Зачем <b>это</b>', k: 'Как' }) });
const dv = await vals();
const d9 = JSON.parse(dv['step.stg00009.st000009'] ?? '{}');
const d10 = JSON.parse(dv['step.stg00009.st000010'] ?? '{}');
check('описание шага сохранено, чужая разметка срезана', dirty.status === 200 && d9.x.includes('<strong>жирное</strong>') && !/script|onclick|javascript:/.test(d9.x), d9);
check('прежние «Зачем» и «Как» склеены в описание и отдельно не хранятся', d10.x === '<p><strong>Зачем:</strong> Зачем &lt;b&gt;это&lt;/b&gt;</p><p><strong>Как:</strong> Как</p>' && !('w' in d10) && !('k' in d10), d10);
await put({ 'step.stg00009.st000009': null, 'step.stg00009.st000010': null, 'stage.stg00009': null });
const before = await vals();
check('ничего из отклонённого не записалось', before[`goal.${g1}`] && JSON.parse(before[`goal.${g1}`]).t === 10 && before[`log.${g1}.lg000001`] === `${day()} 3`);
r = await put({ 'cfg.start': '2026-08-01', 'cfg.end': '2026-11-30' });
check('срок плана: даты записываются', r.status === 200, r.data);
check('срок плана: читаются обратно', (await vals())['cfg.start'] === '2026-08-01' && (await vals())['cfg.end'] === '2026-11-30');
r = await put({ 'cfg.start': null, 'cfg.end': null });
check('срок плана: очистка удаляет обе даты', r.status === 200 && !('cfg.start' in await vals()) && !('cfg.end' in await vals()), r.data);
r = await put({ [`log.${g1}.lg000002`]: `${day()} 4`, [`goal.${g1}`]: goal({ t: 0 }) });
check('«всё или ничего»: один плохой — не записан ни один', r.status === 400 && (await vals())[`log.${g1}.lg000002`] === undefined);
r = await put({ [`goal.${g1}`]: goal({ n: '<img src=x onerror=alert(1)>‮ Имя', p: 'c', s: '2026-12-01', e: '2026-12-31', c: 6 }) });
check('разметка в названии — только текст, период и цвет приняты', r.status === 200 && JSON.parse(r.data.values[`goal.${g1}`]).n === '<img src=x onerror=alert(1)> Имя' && JSON.parse(r.data.values[`goal.${g1}`]).s === '2026-12-01', r.data);
r = await put({ [`goal.${g1}`]: goal({ s: '2026-12-01', e: 'мусор' }) });
check('даты у месяца и недели сбрасываются', r.status === 200 && JSON.parse(r.data.values[`goal.${g1}`]).s === '', r.data);
r = await put({ [`log.${g1}.lg000001`]: `${day(-1)} 7` });
check('запись на завтра (часовой пояс) принимается', r.status === 200, r.data);
r = await put({ [`log.${g1}.lg000001`]: `${day()} 3` });

console.log('Целостность');
r = await put({ 'log.nogoal01.lg000001': `${day()} 1` });
check('запись без цели — 400', r.status === 400 && r.data.code === 'office_tool_orphan', r.data);
r = await put({ 'goal.goalnew1': goal({ n: 'Письма' }), 'log.goalnew1.lg000001': `${day()} 1` });
check('цель и её запись одним пакетом — можно', r.status === 200, r.data);
r = await put({ 'step.nostage1.st000001': '{"t":"а","o":1,"d":0}' });
check('шаг без этапа — 400', r.status === 400 && r.data.code === 'office_tool_orphan', r.data);
r = await put({ 'goal.goalnew1': null });
check('удалить цель, у которой остались записи — 400, цель на месте', r.status === 400 && r.data.code === 'office_tool_orphan' && (await vals())['goal.goalnew1'], r.data);
r = await put({ 'stage.stg00001': null });
check('удалить этап, у которого остались шаги — 400', r.status === 400 && r.data.code === 'office_tool_orphan' && (await vals())['stage.stg00001'], r.data);
r = await put({ 'log.goalnew1.lg000001': null, 'goal.goalnew1': null });
check('цель вместе с записями — удаляется', r.status === 200 && !(await vals())['goal.goalnew1'] && !(await vals())['log.goalnew1.lg000001'], r.data);
r = await put({ 'step.stg00001.st000001': null, 'stage.stg00001': null });
check('этап вместе с шагами — удаляется', r.status === 200 && !(await vals())['stage.stg00001'], r.data);
r = await put({ [`log.${g1}.lg000001`]: null });
check('удаление одной записи', r.status === 200 && !(await vals())[`log.${g1}.lg000001`]);

console.log('Пределы');
const goalsAll = Object.fromEntries(ids('gx', 9).map((id, i) => [`goal.${id}`, goal({ n: `Цель ${i + 2}`, o: i + 2 })]));
r = await put(goalsAll);
check('десять целей всего (1 + 9) — можно', r.status === 200 && Object.keys(await vals()).filter((k) => k.startsWith('goal.')).length === 10, r.data);
r = await put({ 'goal.gxextra1': goal() });
check('одиннадцатая цель — 400 office_tool_full', r.status === 400 && r.data.code === 'office_tool_full', r.data);
r = await put({ [`goal.${g1}`]: goal({ n: 'Правка десятой', t: 12 }) });
check('правка существующей при 10 целях проходит', r.status === 200, r.data);
r = await put(Object.fromEntries(ids('st', 30).map((id, i) => [`stage.${id}`, JSON.stringify({ t: `Этап ${i + 1}`, o: i + 1 })])));
check('30 этапов — можно', r.status === 200, r.data);
r = await put({ 'stage.stextra1': '{"t":"лишний","o":31}' });
check('31-й этап — 400', r.status === 400 && r.data.code === 'office_tool_full', r.data);
const stg = ids('st', 1)[0];
for (let part = 0; part < 4; part += 1) {
  const batch = {};
  ids('p', 100).forEach((id, i) => { batch[`step.${stg}.${part}${id}`.slice(0, 40)] = JSON.stringify({ t: `Шаг ${part * 100 + i}`, o: part * 100 + i + 1, d: 0 }); });
  r = await put(batch);
  check(`шаги: пакет ${part + 1} из 4 (400 шагов) — 200`, r.status === 200, r.data);
}
r = await put({ [`step.${stg}.zzzzzzzz`]: '{"t":"401-й","o":1,"d":0}' });
check('401-й шаг — 400', r.status === 400 && r.data.code === 'office_tool_full', r.data);
// 1500 записей одной цели тремя пакетами по 500
for (let part = 0; part < 3; part += 1) {
  const batch = {};
  ids(`l${part}`, 500).forEach((id, i) => { batch[`log.${g1}.${id}`] = `${day(i % 300)} ${(i % 9) + 1}`; });
  r = await put(batch);
  check(`записи цели: пакет ${part + 1} из 3 (до 1500) — 200`, r.status === 200, r.data);
}
r = await put({ [`log.${g1}.zzzzzzzz`]: `${day()} 1` });
check('1501-я запись — 400', r.status === 400 && r.data.code === 'office_tool_full', r.data);
r = await put({ [`log.${ids('gx', 1)[0]}.zzzzzzzz`]: `${day()} 1` });
check('запись другой цели при 1500 у первой — можно', r.status === 200, r.data);
r = await put({ [`goal.${g1}`]: null });
check('удалить цель с 1500 записями одним запросом — 400', r.status === 400 && r.data.code === 'office_tool_orphan', r.data);
const logKeys = Object.keys(await vals()).filter((k) => k.startsWith(`log.${g1}.`));
for (let i = 0; i < logKeys.length; i += 400) {
  const batch = Object.fromEntries(logKeys.slice(i, i + 400).map((k) => [k, null]));
  if (i + 400 >= logKeys.length) batch[`goal.${g1}`] = null;
  r = await put(batch);
  check(`удаление цели порциями по 400: порция ${i / 400 + 1}, последняя вместе с целью`, r.status === 200, r.data);
}
check('цель и все её записи удалены', !(await vals())[`goal.${g1}`] && !Object.keys(await vals()).some((k) => k.startsWith(`log.${g1}.`)));
check('число полей в базе совпадает с ответом', Number(sql(`select count(*) from wp_office_tool_values where project_id = ${proj.id}`)) === Object.keys(await vals()).length);

const rest = await vals();
r = await put(Object.fromEntries(Object.keys(rest).filter((k) => k.startsWith('step.')).map((k) => [k, null])));
check('шаги удалены пакетом', r.status === 200, r.data);
r = await put(Object.fromEntries(Object.keys(rest).filter((k) => k.startsWith('stage.')).map((k) => [k, null])));
check('этапы удалены пакетом', r.status === 200, r.data);

console.log('Своё хранилище у каждого проекта');
check('во втором проекте пусто', Object.keys(await vals(other.id)).length === 0);
r = await put({ 'goal.othr0001': goal({ n: 'Своя цель' }) }, other.id);
check('запись во втором проекте', r.status === 200);
r = await put({ 'log.othr0001.lg000001': `${day()} 2` });
check('запись цели из другого проекта в этот — 400 (цели тут нет)', r.status === 400 && r.data.code === 'office_tool_orphan', r.data);
await put({ 'goal.othr0001': null }, other.id);

console.log('Выгрузка и импорт Markdown');
r = await put({ 'stage.stg00001': '{"t":"Подготовка","o":1}', 'step.stg00001.st000001': '{"t":"Описать услугу","o":1,"d":1}', [`goal.${g1}`]: goal({ n: 'Заказы за месяц', t: 10 }), [`log.${g1}.lg000001`]: `${day()} 3`, [`log.${g1}.lg000002`]: `${day(1)} 2` });
check('наполнение для выгрузки: 200', r.status === 200, r.data);
r = await s.api(`${D}/export`);
const md = r.data.markdown;
check('выгрузка: заголовок, имя файла, ключи', r.status === 200 && md.startsWith(`# ${TITLE}: Цель ${word}`) && md.includes(`- goal.${g1}: `) && md.includes(`- log.${g1}.lg000001: ${day()} 3`) && new RegExp(`^${KEY}-${proj.id}-\\d{4}-\\d{2}-\\d{2}\\.md$`).test(r.data.filename), r.data.filename);
let p = (await imp({ markdown: md }, other.id)).data;
check('предпросмотр в другой проект: всё новое, ошибок нет', p.errors.length === 0 && p.add === Object.keys(await vals()).length && p.change === 0, p);
r = await imp({ markdown: md, apply: true }, other.id);
check('импорт в другой проект: 200', r.status === 200, r.data);
check('состояние второго проекта совпадает с первым', JSON.stringify(Object.entries(await vals()).sort()) === JSON.stringify(Object.entries(await vals(other.id)).sort()));
r = await imp({ markdown: md }, other.id);
check('повторный импорт: ничего нового и отличающегося', r.data.add === 0 && r.data.change === 0, r.data);
check('описание в предпросмотре — словами', (await imp({ markdown: `- goal.newgoal1: ${goal({ n: 'Звонки', t: 20 })}\n- log.newgoal1.l0000001: ${day()} 4\n- step.stg00001.st000009: {"t":"Новый","o":9,"d":0}` })).data.add_list.map((x) => x.key).join('|').length > 0);
p = (await imp({ markdown: `- log.nogoal99.lg000001: ${day()} 4` })).data;
check('импорт записи без цели: предпросмотр запрещает запись', p.blocked === true || p.errors.length > 0, p);
r = await imp({ markdown: `- log.nogoal99.lg000001: ${day()} 4`, apply: true });
check('импорт записи без цели: запись — 400', r.status === 400, r.data);
r = await imp({ markdown: `- log.${g1}.lg000001: ${day()} 4\n- goal.${g1}: ${goal({ n: 'Заказы за месяц', t: 10 })}` });
check('другое значение записи отличается, цель совпадает', r.status === 200 && r.data.change === 1 && r.data.same === 1, r.data);
check('импорт с мусорным значением: ошибка в предпросмотре', (await imp({ markdown: `- goal.badgoal1: ${goal({ t: 0 })}` })).data.errors.length > 0);

console.log('Права клиента');
const login = `gp${stamp.slice(-8)}`;
const pass = `Pw-${stamp}-aA1!`;
await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент цели', password: pass, projects: [proj.id] } });
const c = await new Session().login(login, pass);
for (const [m, path, body] of [['GET', `/projects/${proj.id}/tools`], ['PATCH', D, { enabled: false }], ['GET', V], ['PATCH', V, { values: { 'cfg.title': 'взлом' } }], ['GET', `${D}/export`], ['POST', `${D}/import`, { markdown: '- cfg.title: взлом' }]]) {
  r = await c.api(path, { method: m, body });
  check(`клиент своего проекта: ${m} ${path.replace(String(proj.id), '{id}')} — 403`, r.status === 403, r.status);
}
const html = await (await c.raw(`/project/${proj.id}/tool/${KEY}/`)).text();
check('клиент: страница недоступна, данных в ответе нет', !html.includes('Подготовка') && !html.includes('Заказы за месяц'));
check('клиент: данные не изменились', (await vals())['cfg.title'] === 'Путь к 10 заказам');

console.log('Архив и удаление');
await s.api(`/nodes/${other.id}/archive`, { method: 'POST' });
r = await put({ 'cfg.title': 'в архив' }, other.id);
check('в архивном проекте запись — 409', r.status === 409, r.data);
for (const id of [proj.id, other.id]) {
  await s.api(`/nodes/${id}/archive`, { method: 'POST' });
  await s.api(`/nodes/${id}`, { method: 'DELETE', body: { confirm: id === proj.id ? proj.title : other.title } });
}
check('при удалении проекта значения удалены', sql(`select count(*) from wp_office_tool_values where project_id in (${proj.id}, ${other.id})`) === '0');
console.log(`  (стенд: ${BASE})`);
summary();
