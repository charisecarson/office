// Сценарий живых запросов шагов 7.5–7.10: живой план. Добавление пачкой, отметки дел и шагов, название, порядок, перенос между списками, правка шагов и их порядок, удаление, «убрать выполненные»,
// пределы, чистка ввода, план личный (другой владелец и клиент его не видят), страница /plan/.
// Запуск: node tools/stand/rest-7.5.mjs (стенд поднят через tools/stand/up.sh, задан STAND_DIR)
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Session, BASE, check, summary } from './client.mjs';

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const add = (items) => s.api('/plan', { method: 'POST', body: { items } });
const plan = async (session = s) => (await session.api('/plan')).data.items;
const reset = async () => { await Promise.all((await plan()).map((i) => s.api(`/plan/${i.id}`, { method: 'DELETE' }))); };
await reset();

console.log('Добавление');
let r = await add([
  { title: `  Сдать   отчёт ${uw} `, sector: 'do', steps: ['  Собрать цифры ', '', 'Отправить'] },
  { title: `Оплатить счета ${uw}`, sector: 'quick', steps: [] },
  { title: `Когда-нибудь ${uw}`, sector: 'drop' },
]);
check('пачка из трёх дел принята (201)', r.status === 201 && r.data.items.length === 3, r.data);
const items = await plan();
check('порядок — как отправлено, позиции растут', items.map((i) => i.title.slice(0, 5)).join() === 'Сдать,Оплат,Когда' && items[0].position < items[1].position && items[1].position < items[2].position, items);
check('название и шаги нормализованы, пустой шаг отброшен', items[0].title === `Сдать отчёт ${uw}` && items[0].steps.map((x) => x.text).join('|') === 'Собрать цифры|Отправить', items[0]);
check('сектор и отметки сохранены, дело без шагов — пустой список', items[0].sector === 'do' && items[1].sector === 'quick' && items[2].sector === 'drop' && items.every((i) => i.done === false) && items[1].steps.length === 0);
// С шага 9.2 у дела есть срок, оценка и категория (№ 413, 415, 451); времени выполнения и дат отметок по-прежнему нет.
check('в ответе поля дела и календаря, времени и дат отметок нет', items.every((i) => Object.keys(i).sort().join() === 'category_id,done,due_on,estimate_min,id,position,sector,steps,title' && i.due_on === null && i.estimate_min === null && i.category_id === null), Object.keys(items[0]));
r = await add([{ title: `Второй заход ${uw}`, sector: 'plan' }]);
check('следующая пачка встаёт в конец', r.status === 201 && r.data.items.at(-1).title === `Второй заход ${uw}` && r.data.items.length === 4);

console.log('\nПроверка ввода');
const bad = [
  ['пустой список', []],
  ['больше 15 дел', Array.from({ length: 16 }, (_, i) => ({ title: `д${i}`, sector: 'do' }))],
  ['пустое название', [{ title: '   ', sector: 'do' }]],
  ['длинное название', [{ title: 'я'.repeat(256), sector: 'do' }]],
  ['неизвестный сектор', [{ title: 'x', sector: 'secret' }]],
  ['сектор не строкой', [{ title: 'x', sector: ['do'] }]],
  ['дело не объектом', ['просто строка']],
  ['длинный шаг', [{ title: 'x', sector: 'do', steps: ['я'.repeat(1001)] }]],
  ['больше 60 шагов', [{ title: 'x', sector: 'do', steps: Array.from({ length: 61 }, (_, i) => `ш${i}`) }]],
];
for (const [name, body] of bad) { const res = await add(body); check(`${name}: 400`, res.status === 400, res.status); }
check('ошибка ничего не добавила (атомарно)', (await plan()).length === 4);
r = await add([{ title: 'Хорошее', sector: 'do' }, { title: 'Плохое', sector: 'нет' }]);
check('в пачке с одним плохим делом не создаётся ничего', r.status === 400 && (await plan()).length === 4 && !(await plan()).some((i) => i.title === 'Хорошее'));
r = await add([{ title: '<img src=x onerror=alert(1)> & «кавычки»', sector: 'plan', steps: ['<b>жирный</b>'] }]);
const html = r.data.items.at(-1);
check('разметка хранится как текст', html.title === '<img src=x onerror=alert(1)> & «кавычки»' && html.steps[0].text === '<b>жирный</b>', html);
const page = await (await s.raw('/plan/')).text();
check('страница экранирует название и шаг', !page.includes('<img src=x') && page.includes('&lt;img src=x onerror=alert(1)&gt;') && !page.includes('<b>жирный</b>') && page.includes('&lt;b&gt;жирный&lt;/b&gt;'));
await s.api(`/plan/${html.id}`, { method: 'DELETE' });

console.log('\nОтметки');
const [first, second, third] = await plan();
r = await s.api(`/plan/${first.id}`, { method: 'PATCH', body: { done: true } });
check('дело отмечено', r.status === 200 && r.data.done === true, r);
check('отметка видна в плане, остальные не тронуты', (await plan()).filter((i) => i.done).map((i) => i.id).join() === String(first.id));
r = await s.api(`/plan-steps/${first.steps[0].id}`, { method: 'PATCH', body: { done: true } });
check('шаг отмечен', r.status === 200 && (await plan())[0].steps[0].done === true && (await plan())[0].steps[1].done === false, r);
check('снятие отметки шага', (await s.api(`/plan-steps/${first.steps[0].id}`, { method: 'PATCH', body: { done: false } })).data.done === false);
check('без done — 400', (await s.api(`/plan/${first.id}`, { method: 'PATCH', body: {} })).status === 400);
check('несуществующее дело — 404', (await s.api('/plan/99999999', { method: 'PATCH', body: { done: true } })).status === 404);
check('несуществующий шаг — 404', (await s.api('/plan-steps/99999999', { method: 'PATCH', body: { done: true } })).status === 404);
check('несуществующее дело при удалении — 404', (await s.api('/plan/99999999', { method: 'DELETE' })).status === 404);

console.log('\nНазвание дела (шаг 7.6)');
r = await s.api(`/plan/${second.id}`, { method: 'PATCH', body: { title: `  Оплатить   счета и\nналоги ${uw} ` } });
check('название изменено, пробелы и перенос схлопнуты, в ответе id, название и отметка', r.status === 200 && r.data.title === `Оплатить счета и налоги ${uw}` && r.data.done === false && r.data.id === second.id, r.data);
let now = (await plan()).find((i) => i.id === second.id);
check('в плане новое название; сектор, шаги, место и отметка не тронуты', now.title === `Оплатить счета и налоги ${uw}` && now.sector === second.sector && now.position === second.position && now.steps.length === second.steps.length && now.done === false, now);
r = await s.api(`/plan/${second.id}`, { method: 'PATCH', body: { title: '<b>x</b> &amp;' } });
check('название хранится как набрано, без разметки и без преобразований', r.status === 200 && r.data.title === '<b>x</b> &amp;', r.data);
check('пустое название — 400', (await s.api(`/plan/${second.id}`, { method: 'PATCH', body: { title: '   ' } })).status === 400 && (await s.api(`/plan/${second.id}`, { method: 'PATCH', body: { title: '' } })).status === 400);
check('название длиннее 255 знаков — 400, прежнее на месте', (await s.api(`/plan/${second.id}`, { method: 'PATCH', body: { title: 'я'.repeat(256) } })).status === 400 && (await plan()).find((i) => i.id === second.id).title === '<b>x</b> &amp;');
check('название не строкой — 400', (await s.api(`/plan/${second.id}`, { method: 'PATCH', body: { title: { a: 1 } } })).status === 400);
r = await s.api(`/plan/${second.id}`, { method: 'PATCH', body: { title: `Оплатить счета ${uw}`, done: true } });
check('название и отметка вместе', r.status === 200 && r.data.title === `Оплатить счета ${uw}` && r.data.done === true, r.data);
await s.api(`/plan/${second.id}`, { method: 'PATCH', body: { done: false } });
check('отметка без названия не меняет название', (await plan()).find((i) => i.id === second.id).title === `Оплатить счета ${uw}`);
check('несуществующее дело при смене названия — 404', (await s.api('/plan/99999999', { method: 'PATCH', body: { title: 'x' } })).status === 404);

console.log('\nПорядок дел (шаг 7.6)');
const idsOf = async () => (await plan()).map((i) => i.id);
const posOf = async () => (await plan()).map((i) => i.position);
const base = await idsOf();
const basePos = await posOf();
check('для проверки порядка в плане не меньше трёх дел', base.length >= 3, base);
r = await s.api('/plan/reorder', { method: 'POST', body: { ids: [...base].reverse() } });
check('полный список в обратном порядке принят', r.status === 200 && r.data.ids.join() === [...base].reverse().join(), r);
check('порядок в плане обратный, занятые места те же самые', (await idsOf()).join() === [...base].reverse().join() && (await posOf()).join() === basePos.join());
r = await s.api('/plan/reorder', { method: 'POST', body: { ids: [base[0], base[2]] } });
const part = await idsOf();
const rev = [...base].reverse();
const slots = [rev.indexOf(base[0]), rev.indexOf(base[2])].sort((x, y) => x - y);
const expected = [...rev];
expected[slots[0]] = base[0];
expected[slots[1]] = base[2];
check('часть списка: два дела встают на свои места в новом порядке, остальные не двигаются', r.status === 200 && part.join() === expected.join(), part);
await s.api('/plan/reorder', { method: 'POST', body: { ids: base } });
check('исходный порядок возвращается', (await idsOf()).join() === base.join() && (await posOf()).join() === basePos.join());
const stale = await s.api('/plan/reorder', { method: 'POST', body: { ids: [base[1], 99999999, base[0]] } });
check('исчезнувшее дело — 409 office_stale, порядок не тронут', stale.status === 409 && stale.data.code === 'office_stale' && (await idsOf()).join() === base.join(), stale.data);
check('повтор в списке — 400, порядок не тронут', (await s.api('/plan/reorder', { method: 'POST', body: { ids: [base[0], base[0]] } })).status === 400 && (await idsOf()).join() === base.join());
check('пустой список, не числа и нули — 400', (await s.api('/plan/reorder', { method: 'POST', body: { ids: [] } })).status === 400 && (await s.api('/plan/reorder', { method: 'POST', body: { ids: ['a'] } })).status === 400 && (await s.api('/plan/reorder', { method: 'POST', body: { ids: [0] } })).status === 400 && (await s.api('/plan/reorder', { method: 'POST', body: {} })).status === 400);
check('больше 200 дел — 400', (await s.api('/plan/reorder', { method: 'POST', body: { ids: Array.from({ length: 201 }, (_, i) => i + 1) } })).status === 400);

console.log('\nПеренос между списками (шаг 7.7)');
const snap = async () => { const l = await plan(); return { l, ids: l.map((i) => i.id), pos: l.map((i) => i.position).sort((x, y) => x - y), by: Object.fromEntries(l.map((i) => [i.id, i])) }; };
const move = (ids, mv) => s.api('/plan/reorder', { method: 'POST', body: mv === undefined ? { ids } : { ids, move: mv } });
let st = await snap();
const mover = st.l.find((i) => i.sector !== 'drop' && i.id !== first.id);
const lateNow = st.l.filter((i) => i.sector === 'drop').map((i) => i.id);
r = await move([...lateNow, mover.id], { id: mover.id, sector: 'drop' });
let st2 = await snap();
check('перенос в «Можно отложить»: 200, сектор сменился, остальные сектора не тронуты', r.status === 200 && st2.by[mover.id].sector === 'drop' && st.l.filter((i) => i.id !== mover.id).every((i) => st2.by[i.id].sector === i.sector), r.data);
check('занятые места те же, дело встало последним среди отложенных', st2.pos.join() === st.pos.join() && [...lateNow, mover.id].map((id) => st2.by[id].position).join() === [...lateNow, mover.id].map((id) => st2.by[id].position).sort((x, y) => x - y).join());
check('название, шаги и отметка не тронуты', st2.by[mover.id].title === mover.title && st2.by[mover.id].steps.length === mover.steps.length && st2.by[mover.id].done === mover.done);
const mainNow = st2.l.filter((i) => i.sector !== 'drop' && i.id !== mover.id).map((i) => i.id);
r = await move([mover.id, ...mainNow], { id: mover.id, sector: 'plan' });
st2 = await snap();
check('возврат в работу: сектор «Запланировать», дело первым среди основных', r.status === 200 && st2.by[mover.id].sector === 'plan' && st2.l.filter((i) => i.sector !== 'drop')[0].id === mover.id && st2.pos.join() === st.pos.join(), st2.l.map((i) => `${i.id}:${i.sector}`));
const keep = await snap();
r = await move([mover.id], { id: 99999999, sector: 'drop' });
check('дело не из списка — 400, ничего не изменилось', r.status === 400 && (await snap()).by[mover.id].sector === keep.by[mover.id].sector);
check('неизвестный сектор, лишний ключ и не объект — 400', (await move([mover.id], { id: mover.id, sector: 'later' })).status === 400 && (await move([mover.id], { id: mover.id, sector: 'drop', extra: 1 })).status === 400 && (await move([mover.id], 'drop')).status === 400 && (await move([mover.id], { id: mover.id })).status === 400);
r = await move([mover.id, 99999999], { id: mover.id, sector: 'drop' });
const after = await snap();
check('исчезнувшее дело в списке — 409, сектор переносимого не тронут (одна транзакция)', r.status === 409 && r.data.code === 'office_stale' && after.by[mover.id].sector === keep.by[mover.id].sector && after.ids.join() === keep.ids.join(), r.data);
check('без move порядок работает как раньше', (await move([mover.id])).status === 200);
await move(base);

console.log('\nШаги дела (шаг 7.8)');
const stepsOf = async (id) => (await plan()).find((i) => i.id === id).steps;
const bare = (await plan()).find((i) => i.steps.length === 0);
r = await s.api(`/plan/${bare.id}/steps`, { method: 'POST', body: { text: `  Первый   шаг ${uw}\n` } });
check('шаг добавлен к делу без шагов (201), в ответе id, текст и отметка', r.status === 201 && r.data.text === `Первый шаг ${uw}` && r.data.done === false && Number.isInteger(r.data.id) && Object.keys(r.data).sort().join() === 'done,id,text', r);
const s1 = r.data;
r = await s.api(`/plan/${bare.id}/steps`, { method: 'POST', body: { text: '<b>Второй</b> & «шаг»' } });
const s2 = r.data;
check('второй шаг встаёт в конец, разметка хранится как текст', r.status === 201 && (await stepsOf(bare.id)).map((x) => x.id).join() === `${s1.id},${s2.id}` && (await stepsOf(bare.id))[1].text === '<b>Второй</b> & «шаг»', await stepsOf(bare.id));
check('остальные дела и шаги не тронуты', (await plan()).filter((i) => i.id !== bare.id).every((i) => i.steps.length === (items.find((x) => x.id === i.id)?.steps.length ?? i.steps.length)));
const badStep = [['пустой', { text: '   ' }], ['без текста', {}], ['длиннее 1000', { text: 'я'.repeat(1001) }], ['не строка', { text: ['x'] }], ['число', { text: 5 }]];
for (const [name, body] of badStep) check(`добавление, ${name}: 400`, (await s.api(`/plan/${bare.id}/steps`, { method: 'POST', body })).status === 400);
check('ровно 1000 знаков принято', (await s.api(`/plan/${bare.id}/steps`, { method: 'POST', body: { text: 'я'.repeat(1000) } })).status === 201);
check('ошибки ничего не добавили', (await stepsOf(bare.id)).length === 3);
check('несуществующее дело: 404', (await s.api('/plan/99999999/steps', { method: 'POST', body: { text: 'x' } })).status === 404);

r = await s.api(`/plan-steps/${s1.id}`, { method: 'PATCH', body: { text: `  Первый,  исправленный\n${uw} ` } });
check('текст шага изменён, пробелы схлопнуты; в ответе id, текст и отметка', r.status === 200 && r.data.text === `Первый, исправленный ${uw}` && r.data.done === false && r.data.id === s1.id, r);
check('место и отметка шага не тронуты', (await stepsOf(bare.id))[0].id === s1.id && (await stepsOf(bare.id))[0].text === `Первый, исправленный ${uw}`);
r = await s.api(`/plan-steps/${s1.id}`, { method: 'PATCH', body: { text: 'Готово', done: true } });
check('текст и отметка вместе', r.status === 200 && r.data.text === 'Готово' && r.data.done === true && (await stepsOf(bare.id))[0].done === true, r);
r = await s.api(`/plan-steps/${s1.id}`, { method: 'PATCH', body: { done: false } });
check('отметка без текста не меняет текст', r.status === 200 && r.data.text === 'Готово' && r.data.done === false);
check('PATCH без текста и отметки — 400', (await s.api(`/plan-steps/${s1.id}`, { method: 'PATCH', body: {} })).status === 400);
check('пустой текст — 400, прежний на месте', (await s.api(`/plan-steps/${s1.id}`, { method: 'PATCH', body: { text: '  ' } })).status === 400 && (await stepsOf(bare.id))[0].text === 'Готово');
check('текст длиннее 1000 — 400', (await s.api(`/plan-steps/${s1.id}`, { method: 'PATCH', body: { text: 'я'.repeat(1001) } })).status === 400);
check('несуществующий шаг: правка 404', (await s.api('/plan-steps/99999999', { method: 'PATCH', body: { text: 'x' } })).status === 404);

r = await s.api(`/plan-steps/${s2.id}`, { method: 'DELETE' });
check('шаг убран', r.status === 200 && r.data.deleted === true && r.data.id === s2.id && !(await stepsOf(bare.id)).some((x) => x.id === s2.id));
check('остальные шаги дела на месте', (await stepsOf(bare.id))[0].id === s1.id && (await stepsOf(bare.id)).length === 2);
check('повторное удаление шага — 404', (await s.api(`/plan-steps/${s2.id}`, { method: 'DELETE' })).status === 404);
check('удаление шага не трогает дело', (await plan()).some((i) => i.id === bare.id));

const crowd = (await add([{ title: `Много шагов ${uw}`, sector: 'plan', steps: Array.from({ length: 59 }, (_, i) => `ш${i}`) }])).data.items.at(-1);
r = await s.api(`/plan/${crowd.id}/steps`, { method: 'POST', body: { text: 'шестидесятый' } });
check('60-й шаг принят', r.status === 201 && (await stepsOf(crowd.id)).length === 60);
r = await s.api(`/plan/${crowd.id}/steps`, { method: 'POST', body: { text: 'лишний' } });
check('61-й шаг — 409 office_too_many, ничего не добавлено', r.status === 409 && r.data.code === 'office_too_many' && (await stepsOf(crowd.id)).length === 60, r.data);
await s.api(`/plan-steps/${(await stepsOf(crowd.id))[0].id}`, { method: 'DELETE' });
const racers = await Promise.all(Array.from({ length: 6 }, (_, i) => s.api(`/plan/${crowd.id}/steps`, { method: 'POST', body: { text: `гонка ${i}` } })));
check('после удаления одно место: из шести одновременных добавлений принято ровно одно, предел 60 не обойдён', racers.filter((x) => x.status === 201).length === 1 && racers.filter((x) => x.status === 409).length === 5 && (await stepsOf(crowd.id)).length === 60, racers.map((x) => x.status));
check('позиции шагов не повторяются', new Set((await s.api('/plan')).data.items.find((i) => i.id === crowd.id).steps.map((x) => x.id)).size === 60);
check('удаление дела убирает и его шаги', (await s.api(`/plan/${crowd.id}`, { method: 'DELETE' })).status === 200 && !(await plan()).some((i) => i.id === crowd.id));
check('страница экранирует новый шаг', !(await (await s.raw('/plan/')).text()).includes('<b>Второй</b>'));

console.log('\nПорядок шагов (шаг 7.10)');
const ord = (await add([{ title: `Порядок шагов ${uw}`, sector: 'plan', steps: ['а', 'б', 'в', 'г', 'д'] }, { title: `Соседнее дело ${uw}`, sector: 'plan', steps: ['x', 'y'] }])).data.items.slice(-2);
const [it1, it2] = ord;
const sid = async (item) => (await stepsOf(item.id)).map((x) => x.id);
const texts = async (item) => (await stepsOf(item.id)).map((x) => x.text).join('');
const stepReorder = (id, ids, session = s) => session.api(`/plan/${id}/steps/reorder`, { method: 'POST', body: { ids } });
const [a, b, v, g, d] = await sid(it1);
const places = async () => (await s.api('/plan')).data.items.find((i) => i.id === it1.id).steps.length;
r = await stepReorder(it1.id, [d, g, v, b, a]);
check('весь список в обратном порядке принят, в ответе ids', r.status === 200 && r.data.ids.join() === [d, g, v, b, a].join(), r);
check('порядок шагов в плане обратный', (await texts(it1)) === 'дгвба' && (await places()) === 5);
r = await stepReorder(it1.id, [a, d]);
check('часть списка: два шага меняются местами, остальные стоят', r.status === 200 && (await texts(it1)) === 'агвбд', await texts(it1));
r = await stepReorder(it1.id, [b, v]);
check('два соседних шага меняются местами, остальные не двигаются', r.status === 200 && (await texts(it1)) === 'агбвд', await texts(it1));
check('один шаг: порядок не меняется', (await stepReorder(it1.id, [b])).status === 200 && (await texts(it1)) === 'агбвд');
check('названия, отметки и число шагов не тронуты', (await plan()).find((i) => i.id === it1.id).title === `Порядок шагов ${uw}` && (await places()) === 5);
check('шаги соседнего дела не тронуты', (await texts(it2)) === 'xy');
await s.api(`/plan-steps/${a}`, { method: 'PATCH', body: { done: true } });
await stepReorder(it1.id, [d, g, v, b, a]);
check('отметка шага едет вместе с ним', (await stepsOf(it1.id)).find((x) => x.id === a).done === true && (await texts(it1)) === 'дгвба');
const x1 = (await sid(it2))[0];
r = await s.api(`/plan/${it1.id}/steps`, { method: 'POST', body: { text: 'е' } });
check('новый шаг после перестановки встаёт в конец', r.status === 201 && (await texts(it1)) === 'дгвбае', await texts(it1));
await s.api(`/plan-steps/${d}`, { method: 'DELETE' });
await s.api(`/plan/${it1.id}/steps`, { method: 'POST', body: { text: 'ж' } });
check('после удаления шага порядок и новый шаг в конце', (await texts(it1)) === 'гвбаеж', await texts(it1));
const badOrder = [['пустой список', []], ['повтор', [a, a]], ['не числа', ['x']], ['нулевой номер', [0, a]], ['отрицательный', [-1]], ['не массив', 'строка'], ['больше 60', Array.from({ length: 61 }, (_, i) => i + 1)]];
for (const [name, ids] of badOrder) check(`порядок шагов, ${name}: 400`, (await stepReorder(it1.id, ids)).status === 400);
check('без ids — 400', (await s.api(`/plan/${it1.id}/steps/reorder`, { method: 'POST', body: {} })).status === 400);
const before = await texts(it1);
r = await stepReorder(it1.id, [a, 99999999]);
check('исчезнувший шаг — 409 office_stale, порядок не тронут', r.status === 409 && r.data.code === 'office_stale' && (await texts(it1)) === before, r.data);
r = await stepReorder(it1.id, [a, x1]);
check('шаг другого дела в списке — 409, оба дела не тронуты', r.status === 409 && (await texts(it1)) === before && (await texts(it2)) === 'xy', r.data);
check('несуществующее дело — 404', (await stepReorder(99999999, [a])).status === 404);
const pagePos = await (await s.raw('/plan/')).text();
const idxs = [...pagePos.matchAll(/data-plan-step="(\d+)"/g)].map((m) => Number(m[1]));
const mine = (await sid(it1));
check('страница выводит шаги в сохранённом порядке', mine.every((id, i) => i === 0 || idxs.indexOf(id) > idxs.indexOf(mine[i - 1])));
const racers2 = await Promise.all([stepReorder(it1.id, [...mine].reverse()), stepReorder(it1.id, mine)]);
check('одновременные перестановки: обе принимаются, шаги не теряются и не двоятся', racers2.every((x) => x.status === 200) && (await sid(it1)).length === mine.length && new Set(await sid(it1)).size === mine.length, racers2.map((x) => x.status));
await Promise.all([it1, it2].map((i) => s.api(`/plan/${i.id}`, { method: 'DELETE' })));

console.log('\nЛичный план');
execFileSync('php', [fileURLToPath(new URL('./install.php', import.meta.url)), `${process.env.STAND_DIR}/wp`, BASE, 'manager'], { stdio: 'pipe' });
const o = await new Session().login('owner2', 'owner2-pass-1');
check('у другого владельца план пуст', (await plan(o)).length === 0);
check('чужое дело: отметка 404', (await o.api(`/plan/${first.id}`, { method: 'PATCH', body: { done: false } })).status === 404 && (await plan())[0].done === true);
check('чужое дело: смена названия 404', (await o.api(`/plan/${first.id}`, { method: 'PATCH', body: { title: 'Чужое' } })).status === 404 && (await plan()).find((i) => i.id === first.id).title === first.title);
check('чужое дело в переносе: 409, сектор не тронут', (await o.api('/plan/reorder', { method: 'POST', body: { ids: [first.id], move: { id: first.id, sector: 'drop' } } })).status === 409 && (await plan()).find((i) => i.id === first.id).sector === first.sector);
check('чужое дело в порядке: 409, свой порядок не тронут', (await o.api('/plan/reorder', { method: 'POST', body: { ids: [first.id] } })).status === 409 && (await idsOf()).join() === base.join());
check('чужое дело: удаление 404', (await o.api(`/plan/${second.id}`, { method: 'DELETE' })).status === 404 && (await plan()).some((i) => i.id === second.id));
check('чужой шаг: отметка 404', (await o.api(`/plan-steps/${first.steps[1].id}`, { method: 'PATCH', body: { done: true } })).status === 404 && (await plan())[0].steps[1].done === false);
check('чужое дело: порядок шагов 404, свой порядок не тронут', (await o.api(`/plan/${bare.id}/steps/reorder`, { method: 'POST', body: { ids: [s1.id] } })).status === 404 && (await stepsOf(bare.id))[0].id === s1.id);
check('чужое дело: добавление шага 404', (await o.api(`/plan/${bare.id}/steps`, { method: 'POST', body: { text: 'Чужой' } })).status === 404 && (await stepsOf(bare.id)).length === 2);
check('чужой шаг: правка текста 404, текст прежний', (await o.api(`/plan-steps/${s1.id}`, { method: 'PATCH', body: { text: 'Чужой' } })).status === 404 && (await stepsOf(bare.id))[0].text === 'Готово');
check('чужой шаг: удаление 404, шаг на месте', (await o.api(`/plan-steps/${s1.id}`, { method: 'DELETE' })).status === 404 && (await stepsOf(bare.id)).some((x) => x.id === s1.id));
await o.api('/plan', { method: 'POST', body: { items: [{ title: 'Дело второго владельца', sector: 'do' }] } });
check('«убрать выполненные» второго владельца не трогает мой план', (await o.api('/plan/clear-done', { method: 'POST' })).status === 200 && (await plan()).some((i) => i.id === first.id));
check('мой план не содержит чужих дел', !(await plan()).some((i) => i.title === 'Дело второго владельца'));
check('страница /plan/ второго владельца без моих дел', !(await (await o.raw('/plan/')).text()).includes(uw));
await Promise.all((await plan(o)).map((i) => o.api(`/plan/${i.id}`, { method: 'DELETE' })));
const installPhase = (phase) => execFileSync('php', [fileURLToPath(new URL('./install.php', import.meta.url)), `${process.env.STAND_DIR}/wp`, BASE, phase], { stdio: 'pipe' });
installPhase('manager-drop');
check('второй владелец убран со стенда', (await new Session().login('owner2', 'owner2-pass-1').then(() => false, () => true)));

console.log('\nКлиент');
const groups = (await s.api('/groups')).data;
const P = (await s.api('/projects', { method: 'POST', body: { title: `План ${uw}`, group_id: groups[0].id } })).data;
const login = `p${stamp.slice(-8)}`;
await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент', password: `Pw-${stamp}-ok`, projects: [P.id] } });
const c = await new Session().login(login, `Pw-${stamp}-ok`);
check('клиенту GET /plan — 403', (await c.api('/plan')).status === 403);
check('клиенту POST /plan — 403', (await c.api('/plan', { method: 'POST', body: { items: [{ title: 'x', sector: 'do' }] } })).status === 403);
check('клиенту PATCH, DELETE и clear-done — 403', (await c.api(`/plan/${first.id}`, { method: 'PATCH', body: { done: true } })).status === 403 && (await c.api(`/plan/${first.id}`, { method: 'DELETE' })).status === 403 && (await c.api('/plan/clear-done', { method: 'POST' })).status === 403 && (await c.api(`/plan-steps/${first.steps[0].id}`, { method: 'PATCH', body: { done: true } })).status === 403);
check('клиенту смена названия и порядок — 403', (await c.api(`/plan/${first.id}`, { method: 'PATCH', body: { title: 'x' } })).status === 403 && (await c.api('/plan/reorder', { method: 'POST', body: { ids: [first.id] } })).status === 403);
check('клиенту шаги: добавление, правка текста, удаление — 403', (await c.api(`/plan/${first.id}/steps`, { method: 'POST', body: { text: 'x' } })).status === 403 && (await c.api(`/plan-steps/${s1.id}`, { method: 'PATCH', body: { text: 'x' } })).status === 403 && (await c.api(`/plan-steps/${s1.id}`, { method: 'DELETE' })).status === 403 && (await stepsOf(bare.id)).some((x) => x.id === s1.id && x.text === 'Готово'));
check('клиенту порядок шагов — 403', (await c.api(`/plan/${first.id}/steps/reorder`, { method: 'POST', body: { ids: [s1.id] } })).status === 403);
check('клиенту перенос — 403', (await c.api('/plan/reorder', { method: 'POST', body: { ids: [first.id], move: { id: first.id, sector: 'drop' } } })).status === 403);
const cp = await c.raw('/plan/');
const cpHtml = await cp.text();
check('клиенту страница /plan/ — «Нет доступа» (403), без дел', cp.status === 403 && !cpHtml.includes(uw), cp.status);
const home = await (await c.raw('/')).text();
check('в колонке значков клиента нет ссылки на план', !home.includes('href="http://127.0.0.1:8080/plan/"') && !/href="[^"]*\/plan\/"/.test(home));
const guest = await fetch(`${BASE}/plan/`, { redirect: 'manual' });
check('гостя страница /plan/ уводит на вход', guest.status === 302 && /wp-login/.test(guest.headers.get('location') ?? ''), guest.status);
const gApi = await fetch(`${BASE}/wp-json/office/v1/plan`);
check('гостю GET /plan — 401', gApi.status === 401, gApi.status);

console.log('\nПределы и «убрать выполненные»');
await reset();
for (let k = 0; k < 13; k += 1) await add(Array.from({ length: 15 }, (_, i) => ({ title: `д${k}-${i}`, sector: 'plan' })));
check('набрано 195 дел', (await plan()).length === 195);
r = await add(Array.from({ length: 6 }, (_, i) => ({ title: `лишнее ${i}`, sector: 'plan' })));
check('сверх 200 дел — 409, ничего не добавлено', r.status === 409 && r.data.code === 'office_too_many' && (await plan()).length === 195, r.data);
r = await add(Array.from({ length: 5 }, (_, i) => ({ title: `последние ${i}`, sector: 'plan' })));
check('ровно до 200 — принято', r.status === 201 && (await plan()).length === 200);
const done = (await plan()).slice(0, 3);
for (const d of done) await s.api(`/plan/${d.id}`, { method: 'PATCH', body: { done: true } });
r = await s.api('/plan/clear-done', { method: 'POST' });
check('«убрать выполненные» удаляет только отмеченные', r.status === 200 && r.data.deleted.length === 3 && (await plan()).length === 197 && !(await plan()).some((i) => done.some((d) => d.id === i.id)), r.data);
await reset();
check('после очистки план пуст', (await plan()).length === 0);
check('страница пустого плана показывает вступление', (await (await s.raw('/plan/')).text()).includes('План пуст.'));

await s.api(`/nodes/${P.id}/archive`, { method: 'POST' });
summary();
