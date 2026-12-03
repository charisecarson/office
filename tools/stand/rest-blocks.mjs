// Сценарий REST: блоки правой колонки проекта (схема 22). Поле blocks у проекта (materials, payments, fact, links),
// по умолчанию все выключены; PATCH /nodes/{id} с blocks; отказы; правка не меняет время проекта; клиент поля не видит
// и менять не может; миграция 21 → 22 включает блок у проекта, где в нём уже есть данные, и ничего не удаляет.
// Нужен клиент mariadb на порту 3307. Запуск: STAND_DIR=… node tools/stand/rest-blocks.mjs
import { execFileSync } from 'node:child_process';
import { Session, check, summary } from './client.mjs';

const sql = (q) => execFileSync('mariadb', ['--default-character-set=utf8mb4', '-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q], { encoding: 'utf8' }).trim();
const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const G = (await s.api('/groups')).data[0].id;
const project = async (title) => (await s.api('/projects', { method: 'POST', body: { title: `${title} ${uw}`, group_id: G } })).data;
const task = async (P, title) => {
  const dir = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
  return (await s.api('/nodes', { method: 'POST', body: { parent_id: dir.id, title } })).data;
};
const OFF = { materials: false, payments: false, fact: false, links: false, checklist: true };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const flags = (id) => sql(`select concat_ws(',', show_materials, show_payments, show_fact, show_links, show_checklist) from wp_office_nodes where id = ${id}`);

console.log('Схема');
check('версия схемы 28, пять столбцов у узлов', Number(sql("select option_value from wp_options where option_name = 'office_db_version'")) >= 28
  && sql("select count(*) from information_schema.columns where table_schema = 'office' and table_name = 'wp_office_nodes' and column_name in ('show_materials','show_payments','show_fact','show_links','show_checklist')") === '5');

console.log('Новый проект');
const P = await project('Блоки');
check('у нового проекта четыре блока выключены, чек-лист включён', same(P.blocks, OFF), P.blocks);
let r = await s.api(`/projects/${P.id}/tree`);
check('в дереве проекта то же поле', same(r.data.project?.blocks, OFF), r.data.project);
r = await s.api('/projects');
check('в списке проектов то же поле', same(r.data.find((p) => p.id === P.id)?.blocks, OFF));

console.log('PATCH /nodes/{id}');
const before = sql(`select updated_at from wp_office_nodes where id = ${P.id}`);
r = await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { blocks: { materials: true, links: true } } });
check('включены «Сбор материалов» и «Карта зависимостей», остальные как были', r.status === 200 && same(r.data.blocks, { materials: true, payments: false, fact: false, links: true, checklist: true }) && flags(P.id) === '1,0,0,1,1', r.data);
r = await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { blocks: { links: false, fact: true } } });
check('частичная правка: выключить одно, включить другое', r.status === 200 && same(r.data.blocks, { materials: true, payments: false, fact: true, links: false, checklist: true }));
check('правка блоков не меняет время проекта', sql(`select updated_at from wp_office_nodes where id = ${P.id}`) === before);
r = await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { blocks: { payments: true }, calendar_off: true } });
check('вместе с другим полем проекта', r.status === 200 && r.data.blocks.payments === true && r.data.calendar_off === true);
await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { calendar_off: false } });

await s.api('/checklist-items', { method: 'POST', body: { node_id: P.id, text: 'Пункт до выключения' } });
const items = async () => JSON.stringify((await s.api(`/projects/${P.id}/checklists`)).data).includes('Пункт до выключения');
check('пункт чек-листа создан', await items());
r = await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { blocks: { checklist: false } } });
check('«Чек-лист проекта» выключается, остальные как были', r.status === 200 && same(r.data.blocks, { materials: true, payments: true, fact: true, links: false, checklist: false }) && flags(P.id) === '1,1,1,0,0', flags(P.id));
check('выключение не удаляет пункты', await items());
r = await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { blocks: { checklist: true } } });
check('и включается обратно, пункты на месте', r.status === 200 && r.data.blocks.checklist === true && flags(P.id) === '1,1,1,0,1' && await items(), flags(P.id));

console.log('Отказы');
r = await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { blocks: { other: true } } });
check('неизвестный блок — 400', r.status === 400);
r = await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { blocks: { fact: 'да' } } });
check('не логическое значение — 400', r.status === 400);
r = await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { blocks: 'fact' } });
check('не объект — 400', r.status === 400);
r = await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { blocks: {} } });
check('пустой объект — 400 «Нечего сохранять»', r.status === 400 && r.data.code === 'office_nothing');
const T = await task(P, `Задача ${uw}`);
r = await s.api(`/nodes/${T.id}`, { method: 'PATCH', body: { blocks: { fact: true } } });
check('у задачи блоков нет — 400', r.status === 400 && r.data.code === 'office_no_blocks');
r = await s.api(`/nodes/${T.id}`, { method: 'PATCH', body: { title: T.title } });
check('в узле задачи поля blocks нет', r.status === 200 && !('blocks' in r.data));
check('всё осталось как было', flags(P.id) === '1,1,1,0,1', flags(P.id));

console.log('Клиент');
const login = `blk${stamp}`;
const pass = `Pass-${stamp}-x`;
await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: 'Клиент блоков', password: pass, projects: [P.id] } });
const cl = await new Session().login(login, pass);
r = await cl.api(`/nodes/${P.id}`, { method: 'PATCH', body: { blocks: { links: true } } });
check('клиенту правка блоков — 403', r.status === 403 && flags(P.id) === '1,1,1,0,1');
r = await cl.api(`/projects/${P.id}/tree`);
check('в дереве клиента поля blocks нет', r.status === 200 && !/"blocks"|show_/.test(JSON.stringify(r.data)));
r = await cl.api('/projects');
check('в списке проектов клиента поля blocks нет', r.status === 200 && !/"blocks"|show_/.test(JSON.stringify(r.data)));
const page = await (await cl.raw(`/project/${P.id}/`)).text();
check('на странице клиента нет настроек проекта и блоков', !/data-psettings|data-set-block|data-project-checklist|data-materials|data-payments|Сбор материалов|Оплаты по этапам/.test(page));
const tpage = await (await cl.raw(`/task/${T.id}/`)).text();
check('на задаче у клиента нет настроек, «Плана и факта» и «Карты зависимостей»', !/data-tsettings|data-set-block|data-fact|data-links|План и факт|Карта зависимостей/.test(tpage));

console.log('Миграция 21 → 22');
const empty = await project('Пустой');
const withMat = await project('Материалы');
const withPay = await project('Оплаты');
const withFact = await project('Фокус');
const withLink = await project('Связи');
const other = await project('Сосед');
await s.api(`/projects/${withMat.id}/materials`, { method: 'POST', body: { title: 'Логотип' } });
await s.api(`/projects/${withPay.id}/payments`, { method: 'POST', body: { title: 'Предоплата', amount: 1000 } });
const ft = await task(withFact, 'С фокусом');
const sub = (await s.api('/nodes', { method: 'POST', body: { parent_id: ft.id, title: 'Подзадача с фокусом' } })).data;
r = await s.api('/focus-sessions', { method: 'POST', body: { node_id: sub.id, minutes: 25, started: Math.floor(Date.now() / 1000) - 1500 } });
check('фокус-сессия над подзадачей записана', r.status === 201, r.data);
const la = await task(withLink, 'До');
const lb = await task(other, 'После, в соседнем проекте');
r = await s.api(`/nodes/${lb.id}/links`, { method: 'POST', body: { other_id: la.id, direction: 'before' } });
check('связь между проектами записана', r.status === 200 || r.status === 201, r.data);
const ids = [empty, withMat, withPay, withFact, withLink, other].map((p) => p.id);
sql(`update wp_office_nodes set show_materials = 0, show_payments = 0, show_fact = 0, show_links = 0 where id in (${ids.join(',')})`);
const counts = () => sql(`select concat_ws(',', (select count(*) from wp_office_materials), (select count(*) from wp_office_payments), (select count(*) from wp_office_focus_sessions), (select count(*) from wp_office_links))`);
const was = counts();
sql("update wp_options set option_value = '21' where option_name = 'office_db_version'");
r = await s.api('/projects');
check('после запроса схема снова 22', Number(sql("select option_value from wp_options where option_name = 'office_db_version'")) >= 22);
check('проект без данных: всё выключено', flags(empty.id) === '0,0,0,0,1', flags(empty.id));
check('с пунктом сбора материалов: включён «Сбор материалов»', flags(withMat.id) === '1,0,0,0,1', flags(withMat.id));
check('с этапом оплаты: включены «Оплаты по этапам»', flags(withPay.id) === '0,1,0,0,1', flags(withPay.id));
check('с фокус-сессией над подзадачей: включён «План и факт»', flags(withFact.id) === '0,0,1,0,1', flags(withFact.id));
check('связь включает «Карту зависимостей» у обоих проектов', flags(withLink.id) === '0,0,0,1,1' && flags(other.id) === '0,0,0,1,1', `${flags(withLink.id)} ${flags(other.id)}`);
check('данные блоков не тронуты', counts() === was, `${was} → ${counts()}`);
r = await s.api(`/projects/${withMat.id}/materials`);
check('пункт сбора материалов на месте', r.status === 200 && r.data.items.length === 1);

console.log('Миграция 27 → 28');
const keep = await project('Чек-лист миграция');
sql("alter table wp_office_nodes drop column show_checklist");
sql("update wp_options set option_value = '27' where option_name = 'office_db_version'");
r = await s.api('/projects');
check('после запроса схема 28, столбец вернулся', Number(sql("select option_value from wp_options where option_name = 'office_db_version'")) >= 28 && sql("select count(*) from information_schema.columns where table_schema = 'office' and table_name = 'wp_office_nodes' and column_name = 'show_checklist'") === '1');
check('чек-лист включён у всех существующих проектов', sql("select count(*) from wp_office_nodes where depth = 0 and show_checklist = 0") === '0' && flags(keep.id).endsWith(',1'), flags(keep.id));

summary();
