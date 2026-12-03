// Сценарий схем 33, 34 и 35 (схема 35: value в tool_values — mediumtext; DECISIONS № 897, № 907; схема 34 убирает значения и строки удалённой страницы «Сайты психологов»): остатки «Доски промтов» и колонка nodes.has_board убираются при обновлении.
// Чистая схема без них, откат на 32 с пустой таблицей (убирается), с непустой (остаётся, колонка всё равно убирается), повторный запуск.
// Нужен клиент mariadb на порту 3307. Запуск: node tools/stand/rest-schema.mjs (стенд поднят через tools/stand/up.sh)
import { execFileSync } from 'node:child_process';
import { Session, check, summary } from './client.mjs';

const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q], { encoding: 'utf8' }).trim();
const version = () => Number(sql("select option_value from wp_options where option_name = 'office_db_version'"));
const hasTable = () => sql("select count(*) from information_schema.tables where table_schema = 'office' and table_name = 'wp_office_prompt_items'") === '1';
const hasColumn = () => sql("select count(*) from information_schema.columns where table_schema = 'office' and table_name = 'wp_office_nodes' and column_name = 'has_board'") === '1';
const rollback = async (to = 32) => {
  sql(`update wp_options set option_value = '${to}' where option_name = 'office_db_version'`);
  return (await s.raw('/')).status;
};

const s = await new Session().login();

console.log('Чистая схема');
check('версия схемы не ниже 33', version() >= 33, version());
check('таблицы prompt_items и колонки has_board нет', !hasTable() && !hasColumn());
check('индексы поиска ft_text и ft_title на месте', sql("select count(distinct index_name) from information_schema.statistics where table_schema = 'office' and index_name in ('ft_text', 'ft_title') and index_type = 'FULLTEXT'") === '2');

console.log('Откат на 32: пустая таблица и колонка');
sql('create table wp_office_prompt_items (id bigint unsigned not null auto_increment primary key, title varchar(255) not null default "", text longtext, fulltext key ft_prompt (title)) engine=InnoDB');
sql('alter table wp_office_nodes add column has_board tinyint(1) not null default 0');
check('остатки на месте', hasTable() && hasColumn());
check('страница открылась', (await rollback()) === 200);
check('версия снова 33', version() >= 33, version());
check('пустая таблица убрана, колонка убрана', !hasTable() && !hasColumn());

console.log('Откат на 32: таблица с данными');
sql('create table wp_office_prompt_items (id bigint unsigned not null auto_increment primary key, title varchar(255) not null default "", text longtext, fulltext key ft_prompt (title)) engine=InnoDB');
sql("insert into wp_office_prompt_items (title, text) values ('старый промт', 'текст')");
sql('alter table wp_office_nodes add column has_board tinyint(1) not null default 0');
check('страница открылась', (await rollback()) === 200);
check('версия 33', version() >= 33, version());
check('таблица с данными осталась, строка цела', hasTable() && sql('select count(*) from wp_office_prompt_items') === '1');
check('колонка всё равно убрана', !hasColumn());
check('индекс ft_prompt остался вместе с таблицей', sql("select count(*) from information_schema.statistics where table_schema = 'office' and table_name = 'wp_office_prompt_items' and index_name = 'ft_prompt'") === '1');
check('экран настроек не жалуется на недостающие индексы', !/ft_prompt/.test(await (await s.raw('/settings/')).text()));
sql('drop table wp_office_prompt_items');

console.log('Повторный запуск без остатков');
check('страница открылась', (await rollback()) === 200);
check('версия 33, остатков нет', version() >= 33 && !hasTable() && !hasColumn());

console.log('Схема 34: удалённая страница «Сайты психологов»');
check('версия схемы не ниже 34', version() >= 34, version());
const groups = (await s.api('/groups')).data;
const proj = (await s.api('/projects', { method: 'POST', body: { title: `Схема ${Date.now()}`, group_id: groups[0].id } })).data;
const now = '2026-11-30 12:00:00';
sql(`insert into wp_office_tool_pages (project_id, page_key, enabled, created_at, updated_at) values (${proj.id}, 'psychologists', 1, '${now}', '${now}'), (${proj.id}, 'wall', 1, '${now}', '${now}')`);
const pageId = (key) => sql(`select id from wp_office_tool_pages where project_id = ${proj.id} and page_key = '${key}'`);
sql(`insert into wp_office_tool_values (page_id, project_id, field_key, value, updated_by, updated_at) values (${pageId('psychologists')}, ${proj.id}, 'site.todan.pro.notes', 'заметка', 1, '${now}'), (${pageId('psychologists')}, ${proj.id}, 'site.todan.pro.fav', '1', 1, '${now}'), (${pageId('wall')}, ${proj.id}, 'cfg.title', 'Моя стена', 1, '${now}')`);
check('до отката: у проекта 2 страницы и 3 значения', sql(`select count(*) from wp_office_tool_pages where project_id = ${proj.id}`) === '2' && sql(`select count(*) from wp_office_tool_values where project_id = ${proj.id}`) === '3');
check('страница открылась', (await rollback(33)) === 200);
check('версия 34', version() >= 34, version());
check('страница и значения психологов убраны', sql("select count(*) from wp_office_tool_pages where page_key = 'psychologists'") === '0' && sql("select count(*) from wp_office_tool_values where field_key like 'site.%'") === '0');
check('«Стена» проекта и её значение на месте', sql(`select count(*) from wp_office_tool_pages where project_id = ${proj.id} and page_key = 'wall'`) === '1' && sql(`select value from wp_office_tool_values where project_id = ${proj.id}`) === 'Моя стена');
const list = (await s.api(`/projects/${proj.id}/tools`)).data;
check('в реестре «Сайтов психологов» нет, «Стена» включена', !list.some((p) => p.key === 'psychologists') && list.find((p) => p.key === 'wall')?.enabled === true, list.map((p) => p.key));
check('адрес страницы психологов — 404', (await s.raw(`/project/${proj.id}/tool/psychologists/`)).status === 404);
check('повторный запуск: страница открылась, версия 34', (await rollback(33)) === 200 && version() >= 34);

console.log('Схема 35: столбец значений страниц-инструментов вмещает длинный текст «Стены»');
const colType = () => sql("select column_type from information_schema.columns where table_schema = 'office' and table_name = 'wp_office_tool_values' and column_name = 'value'");
check('столбец value — mediumtext', colType() === 'mediumtext', colType());
sql('alter table wp_office_tool_values modify value text not null');
check('откат столбца до text', colType() === 'text', colType());
check('страница открылась', (await rollback(34)) === 200);
check('версия 35, столбец снова mediumtext, значения целы', version() >= 35 && colType() === 'mediumtext' && Number(sql('select count(*) from wp_office_tool_values')) > 0, colType());
await s.api(`/nodes/${proj.id}/archive`, { method: 'POST' });
await s.api(`/nodes/${proj.id}`, { method: 'DELETE', body: { confirm: proj.title } });

console.log('Схема 36: столбец day_times в таблице блоков для времени по дням многодневного дела');
const dtCol = () => sql("select column_type from information_schema.columns where table_schema = 'office' and table_name = 'wp_office_blocks' and column_name = 'day_times'");
check('столбец day_times есть (text)', dtCol() === 'text', dtCol());
sql('alter table wp_office_blocks drop column day_times');
check('откат: столбец day_times убран', dtCol() === '', dtCol());
check('страница открылась', (await rollback(35)) === 200);
check('версия 36, столбец day_times восстановлен', version() >= 36 && dtCol() === 'text', { v: version(), col: dtCol() });

summary();
