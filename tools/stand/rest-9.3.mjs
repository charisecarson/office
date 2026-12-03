// Сценарий REST: шаг 9.3. Данные дня для блока «Сегодня» и напоминаний (GET /calendar/today), признак выбора у галочки,
// настройки показа и выключатель напоминаний в PATCH /settings; клиенту маршрут закрыт.
// Запуск: node tools/stand/rest-9.3.mjs
import { Session, check, summary } from './client.mjs';

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const add = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const G = (await s.api('/groups')).data[0].id;
const P = (await s.api('/projects', { method: 'POST', body: { title: `День ${uw}`, group_id: G } })).data;
const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const node = async (title, fields = null) => {
  const n = (await s.api('/nodes', { method: 'POST', body: { parent_id: dir.id, title } })).data;
  if (fields) await s.api(`/nodes/${n.id}`, { method: 'PATCH', body: fields });
  return n;
};
const block = async (body) => (await s.api('/blocks', { method: 'POST', body })).data;
const before = (await s.api('/settings')).data.calendar;

console.log('GET /calendar/today');
let r = await s.api('/calendar/today');
const today = r.data.today;
check('ответ: сегодня, секунды от полуночи, день, «Не сделано», настройки показа', r.status === 200 && /^\d{4}-\d{2}-\d{2}$/.test(today) && Number.isInteger(r.data.now_sec) && r.data.now_sec >= 0 && r.data.now_sec < 86400 && r.data.day.date === today && Array.isArray(r.data.day.blocks) && Array.isArray(r.data.missed.list) && typeof r.data.reminders === 'boolean' && ['now', 'plan', 'missed'].every((k) => typeof r.data.parts[k] === 'boolean'), r.data);
const base = r.data.missed;

const one = await node(`Один ${uw}`);
const two = await node(`Два ${uw}`);
const rep = await node(`Повтор ${uw}`);
const old = await node(`Вчера ${uw}`);
const late = await node(`Срок ${uw}`, { due_on: add(today, -2) });
const bOne = await block({ node_id: one.id, day: today, start_min: 600, duration_min: 60 });
const bTwo = await block({ node_id: two.id, day: today });
await block({ node_id: two.id, day: add(today, 3) });
const bRep = await block({ node_id: rep.id, day: add(today, -1), repeat_kind: 'daily' });
await block({ node_id: old.id, day: add(today, -1) });
const items = (await s.api('/plan', { method: 'POST', body: { items: [{ title: `Дело ${uw}`, sector: 'do', steps: [] }] } })).data.items;
const item = items.find((i) => i.title === `Дело ${uw}`);
const bItem = await block({ item_id: item.id, day: today });

r = await s.api('/calendar/today');
const mine = (b) => r.data.day.blocks.find((x) => x.id === b.id);
check('в дне стоят блоки задач и дела с тем, к чему привязаны', [bOne, bTwo, bRep, bItem].every((b) => mine(b)?.target?.title) && mine(bItem).target.kind === 'item', r.data.day.blocks);
check('единственный блок задачи и дела: галочке выбор не нужен', mine(bOne).ask === false && mine(bItem).ask === false);
check('задача с двумя несделанными блоками и повтор: выбор нужен', mine(bTwo).ask === true && mine(bRep).ask === true);
check('загрузка дня считает длительности', r.data.day.load_min >= 60);
check('«Не сделано»: прибавились вчерашний блок, вчерашний повтор серии и прошедший срок', r.data.missed.blocks === base.blocks + 2 && r.data.missed.due === base.due + 1, [base.blocks, base.due, r.data.missed.blocks, r.data.missed.due]);
const rows = r.data.missed.list;
check('в списке — вид, дата, название и адрес; не больше 20 строк', rows.length <= 20 && rows.every((x) => ['block', 'due'].includes(x.type) && x.date < today && typeof x.title === 'string' && 'url' in x), rows.slice(0, 3));
check('сегодняшний повтор серии стоит в дне один раз', r.data.day.blocks.filter((x) => x.id === bRep.id).length === 1);

r = await s.api(`/blocks/${bTwo.id}/done`, { method: 'POST', body: { done: true, finish: false } });
r = await s.api('/calendar/today');
check('после «Сделано сегодня» у оставшегося блока задачи выбора нет', mine(bTwo).done === true && mine(bTwo).ask === false, mine(bTwo));

console.log('PATCH /settings: показ «Сегодня» и напоминания');
r = await s.api('/settings');
check('по умолчанию или как сохранено: три части, четыре экрана, напоминания', ['now', 'plan', 'missed'].every((k) => typeof r.data.calendar.today_parts[k] === 'boolean') && ['projects', 'project', 'task', 'board'].every((k) => typeof r.data.calendar.today_screens[k] === 'boolean') && typeof r.data.calendar.reminders === 'boolean', r.data.calendar);
r = await s.api('/settings', { method: 'PATCH', body: { calendar: { today_parts: { now: false }, today_screens: { board: true }, reminders: false } } });
check('можно прислать часть флажков: остальные не меняются', r.status === 200 && r.data.calendar.today_parts.now === false && r.data.calendar.today_parts.plan === before.today_parts.plan && r.data.calendar.today_screens.board === true && r.data.calendar.today_screens.projects === before.today_screens.projects && r.data.calendar.reminders === false, r.data.calendar);
check('лимиты и резерв при этом не тронуты', JSON.stringify(r.data.calendar.limits_min) === JSON.stringify(before.limits_min) && r.data.calendar.reserve_min === before.reserve_min);
r = await s.api('/calendar/today');
check('данные дня отдают новые настройки', r.data.parts.now === false && r.data.reminders === false);
for (const [name, calendar] of [
  ['чужой ключ части', { today_parts: { week: true } }],
  ['не булево значение', { today_parts: { now: 1 } }],
  ['строка вместо флажков', { today_screens: 'projects' }],
  ['снятый ключ «home»', { today_screens: { home: true } }],
  ['пустой набор', { today_screens: {} }],
  ['чужой экран', { today_screens: { plan: true } }],
  ['напоминания строкой', { reminders: 'yes' }],
]) {
  r = await s.api('/settings', { method: 'PATCH', body: { calendar } });
  check(`отказ 400: ${name}`, r.status === 400 && r.data.code === 'office_bad_calendar', r);
}
r = await s.api('/settings');
check('отказы ничего не сохранили', r.data.calendar.today_parts.now === false && r.data.calendar.today_screens.board === true && r.data.calendar.reminders === false);
r = await s.api('/settings', { method: 'PATCH', body: { calendar: before } });
check('прежние настройки возвращены целиком', r.status === 200 && JSON.stringify(r.data.calendar) === JSON.stringify(before), r.data.calendar);

console.log('Клиент');
const login = `day${stamp}`;
const pass = `Pass-${stamp}-x`;
await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент дня', password: pass, projects: [P.id] } });
const cl = await new Session().login(login, pass);
r = await cl.api('/calendar/today');
check('клиенту GET /calendar/today — 403', r.status === 403, r);
r = await cl.api('/settings', { method: 'PATCH', body: { calendar: { reminders: false } } });
check('клиенту PATCH /settings — 403', r.status === 403);
const html = await (await cl.raw(`/project/${P.id}/`)).text();
check('в странице клиента нет ни блока, ни данных дня', html.includes(`День ${uw}`) && !/office-today|data-today-block/.test(html));
void late;
summary();
