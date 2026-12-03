// Страницы-инструменты без флага разработки (шаг 7 «исправления по ревью»; с шага 4 в реестре релиза настоящие страницы «psychologists», «greendiz-path» и (с шага 20) «platforms-summary», (с шага 27) «goal-path»): «Пустышки» в реестре нет,
// её маршруты и экран дают 404, вкладки и переключателя в настройках нет, даже если в базе страница включена и в ней есть значения. Флаг OFFICE_DEV_TOOLS включает «Пустышку» только строгим true: строка 'false', 1, 'true', false и отсутствие
// константы не включают. Сценарий сам переписывает define в <STAND_DIR>/wp/wp-config.php (php -S читает файл на каждом запросе) и возвращает его в конце.
// Нужен STAND_DIR и стенд с флагом (up.sh ставит). Запуск: STAND_DIR=... node tools/stand/rest-tools-noflag.mjs
import { readFileSync, writeFileSync, utimesSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { Session, BASE, check, summary } from './client.mjs';

const dir = process.env.STAND_DIR;
if (!dir) throw new Error('Нужен STAND_DIR');
const cfgPath = `${dir}/wp/wp-config.php`;
const original = readFileSync(cfgPath, 'utf8');
const DEFINE = "define( 'OFFICE_DEV_TOOLS', true );";
if (!original.includes(DEFINE)) throw new Error('В wp-config.php стенда нет define( \'OFFICE_DEV_TOOLS\', true );');
const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q]).toString().trim();
// Сервер стенда держит opcache с проверкой файлов раз в 2 секунды по времени изменения: каждая запись получает новое время и ждёт.
let tick = 0;
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
const writeConfig = async (text) => {
  writeFileSync(cfgPath, text);
  const t = Date.now() / 1000 + 10 * ++tick;
  utimesSync(cfgPath, t, t);
  await sleep(2600);
};
const setFlag = (line) => writeConfig(original.replace(DEFINE, line));

const s = await new Session().login();
const stamp = String(Date.now());
const word = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const groups = (await s.api('/groups')).data;
const proj = (await s.api('/projects', { method: 'POST', body: { title: `Без флага ${word}`, group_id: groups[0].id } })).data;
const P = `/projects/${proj.id}/tools`;
const D = `${P}/dev-sample`;

try {
  console.log('С флагом (контроль)');
  let r = await s.api(D, { method: 'PATCH', body: { enabled: true } });
  check('страница включается', r.status === 200 && r.data.enabled === true, r.data);
  r = await s.api(`${D}/values`, { method: 'PATCH', body: { values: { 'row.a.title': 'Строка', 'row.a.done': '1' } } });
  check('значения пишутся', r.status === 200, r.data);
  check('экран страницы открывается', (await s.raw(`/project/${proj.id}/tool/dev-sample/`)).status === 200);

  const variants = [
    ['константы нет', ''],
    ["'false' (строка)", "define( 'OFFICE_DEV_TOOLS', 'false' );"],
    ["'true' (строка)", "define( 'OFFICE_DEV_TOOLS', 'true' );"],
    ['1', "define( 'OFFICE_DEV_TOOLS', 1 );"],
    ['false', "define( 'OFFICE_DEV_TOOLS', false );"],
  ];
  for (const [name, line] of variants) {
    console.log(`Без флага: ${name}`);
    await setFlag(line);
    check('в базе страница включена и значения есть (проверка идёт при данных)', sql(`select count(*) from wp_office_tool_pages where project_id = ${proj.id} and enabled = 1`) === '1' && sql(`select count(*) from wp_office_tool_values where project_id = ${proj.id}`) === '2');
    r = await s.api(P);
    check('в списке только страницы релиза, «Пустышки» нет', r.status === 200 && Array.isArray(r.data) && r.data.map((p) => p.key).join() === 'goal-path,goal-path-2,wall,wall-2', r.data);
    for (const [m, path, body] of [['PATCH', D, { enabled: true }], ['GET', `${D}/values`], ['PATCH', `${D}/values`, { values: { 'row.a.done': '' } }], ['GET', `${D}/export`], ['POST', `${D}/import`, { markdown: '- row.q.title: q' }], ['POST', `${D}/import`, { markdown: '- row.q.title: q', apply: true }]]) {
      r = await s.api(path, { method: m, body });
      check(`${m} ${path.replace(String(proj.id), '{id}')}${body?.apply ? ' (apply)' : ''} — 404`, r.status === 404, r.status);
    }
    const page = await s.raw(`/project/${proj.id}/tool/dev-sample/`);
    const html = await page.text();
    check('экран страницы — 404, значений в ответе нет', page.status === 404 && !html.includes('tool-data') && !html.includes('Строка'), page.status);
    const projHtml = await (await s.raw(`/project/${proj.id}/`)).text();
    check('в проекте нет вкладки и переключателя «Пустышки»', !projHtml.includes('data-tool-tab="dev-sample"') && !projHtml.includes('data-set-tool="dev-sample"') && !projHtml.includes('Пустышка'));
    check('страница релиза на месте: переключатель есть, вкладка скрыта (не включена)', projHtml.includes('data-set-tool="goal-path"') && /data-tool-tab="goal-path"[^>]* hidden/.test(projHtml));
    check('значения не тронуты', sql(`select count(*) from wp_office_tool_values where project_id = ${proj.id}`) === '2');
  }
} finally {
  await writeConfig(original);
}

console.log('Флаг возвращён');
const back = await s.api(`${D}/values`);
check('с флагом страница снова работает, данные на месте', back.status === 200 && back.data.values['row.a.title'] === 'Строка', back.data);
await s.api(`/nodes/${proj.id}/archive`, { method: 'POST' });
await s.api(`/nodes/${proj.id}`, { method: 'DELETE', body: { confirm: proj.title } });
console.log(`  (стенд: ${BASE})`);
summary();
