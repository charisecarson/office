// Сценарий проверки безопасности (шаг 7.1): матрица «по умолчанию закрыто» по всем маршрутам, утечки между клиентами,
// очистка HTML комментариев и заметок, размеры и частота, сброс пароля, перебор входа, заголовки.
// Нужен STAND_DIR (письма — <STAND_DIR>/mail.log). Запуск: STAND_DIR=... node tools/stand/rest-sec.mjs
// В конце снимает блокировки входа и счётчики, которые сам поставил: другие сценарии после него идут как обычно.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';

const STAND = process.env.STAND_DIR;
if (!STAND) throw new Error('Нужен STAND_DIR');
const MAIL = `${STAND}/mail.log`;
const mails = () => (existsSync(MAIL) ? readFileSync(MAIL, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q]).toString().trim();
const unlock = () => sql("delete from wp_options where option_name regexp 'office_(login|reset|cmt_rate|cmt_mail)'");
unlock();

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const code = (r) => r.data?.code;
const form = { 'Content-Type': 'application/x-www-form-urlencoded' };

const groups = (await s.api('/groups')).data;
const mkProject = async (title) => (await s.api('/projects', { method: 'POST', body: { title, group_id: groups[0].id } })).data;
const mk = async (parent_id, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
const P = await mkProject(`Защита А ${uw}`);
await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { tabs: { talk: true } } });
const Q = await mkProject(`Защита Б ${uw}`);
await s.api(`/nodes/${Q.id}`, { method: 'PATCH', body: { tabs: { talk: true } } });
const dirP = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const dirQ = (await s.api(`/projects/${Q.id}/tree`)).data.directions[0];
const tA = await mk(dirP.id, `Задача А ${uw}`);
const tHid = await mk(dirP.id, `Скрытая ${uw}`);
const tArc = await mk(dirP.id, `Архивная ${uw}`);
const tQ = await mk(dirQ.id, `Задача Б ${uw}`);
await s.api(`/nodes/${tHid.id}`, { method: 'PATCH', body: { client_hidden: true } });
const note = async (node_id, html, visible = true) => {
  const n = (await s.api('/notes', { method: 'POST', body: { node_id, title: 'Пост', content_html: html, content_md: 'x' } })).data;
  await s.api(`/notes/${n.id}`, { method: 'PATCH', body: { client_visible: visible } });
  return n;
};
const nA = await note(tA.id, `<p>Видимый ${uw}</p>`);
const nAHid = await note(tA.id, `<p>Скрытый ${uw}</p>`, false);
const nQ = await note(tQ.id, `<p>Чужой ${uw}</p>`);
const cl = (await s.api('/checklists', { method: 'POST', body: { node_id: P.id, task_id: tA.id } })).data;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const upload = async (nodeId) => {
  const f = new FormData();
  f.set('node_id', String(nodeId));
  f.set('file', new Blob([png], { type: 'image/png' }), 'a.png');
  return (await s.api('/files', { method: 'POST', form: f })).data;
};
const fileQ = await upload(tQ.id);

const mkClient = async (tag, projects) => {
  const login = `s${tag}${stamp.slice(-7)}`;
  const pass = `Pw-${stamp}-ok`;
  const r = await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: `Клиент ${tag}`, password: pass, projects } });
  return { ...r.data, login, pass, s: await new Session().login(login, pass) };
};
const cA = await mkClient('a', [P.id]);
const cA2 = await mkClient('c', [P.id]);
const cB = await mkClient('b', [Q.id]);
const post = (session, id, html) => session.api(`/nodes/${id}/comments`, { method: 'POST', body: { content_html: html } });
const own = (await post(s, tA.id, '<p>Ответ владелицы</p>')).data;
const mine = (await post(cA.s, tA.id, '<p>Вопрос клиента А</p>')).data;
await s.api(`/nodes/${tArc.id}`, { method: 'PATCH', body: { status: 'done' } });
await s.api(`/nodes/${tArc.id}/archive`, { method: 'POST' });

// ---------------------------------------------------------------------------------------------------------------------
console.log('Гость: все маршруты закрыты');
const index = (await s.api('')).data.routes;
const guest = new Session();
guest.rest = s.rest;
const routes = [];
for (const [key, def] of Object.entries(index)) {
  if (key === '/office/v1') continue;
  for (const ep of def.endpoints) for (const m of ep.methods) routes.push({ key, method: m, args: ep.args ?? {} });
}
console.log(`  маршрутов: ${Object.keys(index).length - 1}, пар «метод — маршрут»: ${routes.length}`);
// Ключ страницы-инструмента в пути: любой подходящий под шаблон, маршрут проверяет права раньше, чем страницу.
const toolKey = (key) => key.replace(/\(\?P<key>[^)]*\)/g, 'dev-sample').replace(/\(\?P<(?:fid|cid)>[^)]*\)/g, 'abcd1234');
const pathOf = (key, id) => toolKey(key).replace('/office/v1', '').replace(/\(\?P<(?:id|other_id)>\\d\+\)/g, String(id));
const sample = (a) => {
  const type = Array.isArray(a.type) ? a.type[0] : a.type;
  if (a.enum) return a.enum[0];
  switch (type) {
    case 'integer': return Math.max(1, a.minimum ?? 1);
    case 'boolean': return true;
    case 'array': return Array.from({ length: a.minItems ?? 1 }, () => (a.items?.type === 'integer' ? 1 : 'x'));
    case 'object': return {};
    case 'string': return 'x'.repeat(a.minLength ?? 1);
    default: return 1;
  }
};
const call = (session, route, id) => {
  const inPath = route.key.includes('(?P<id>');
  const args = Object.entries(route.args).filter(([k, a]) => !(inPath && k === 'id') && a.required);
  if (route.method === 'GET') {
    const q = new URLSearchParams(args.map(([k, a]) => [k, String(sample(a))])).toString();
    return session.api(pathOf(route.key, id) + (q ? `?${q}` : ''));
  }
  return session.api(pathOf(route.key, id), { method: route.method, body: Object.fromEntries(args.map(([k, a]) => [k, sample(a)])) });
};
// Настоящий гость: без cookie и без заголовка nonce (пустой nonce WordPress считает неверным и отвечает 403, а не 401).
const callGuest = async (route, id) => {
  const inPath = route.key.includes('(?P<id>');
  const args = Object.entries(route.args).filter(([k, a]) => !(inPath && k === 'id') && a.required);
  const init = { method: route.method, headers: { Accept: 'application/json' } };
  let url = BASE + '/wp-json' + toolKey(route.key).replace(/\(\?P<(?:id|other_id)>\\d\+\)/g, String(id));
  if (route.method === 'GET') {
    const q = new URLSearchParams(args.map(([k, a]) => [k, String(sample(a))])).toString();
    if (q) url += `?${q}`;
  } else {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(Object.fromEntries(args.map(([k, a]) => [k, sample(a)])));
  }
  return { status: (await fetch(url, init)).status };
};
const guestBad = [];
for (const r of routes) {
  const res = await callGuest(r, tA.id);
  if (res.status !== 401) guestBad.push(`${r.method} ${r.key} → ${res.status}`);
}
check('гостю все маршруты отвечают 401', guestBad.length === 0, guestBad);
const gx = await guest.raw('/xmlrpc.php');
check('XML-RPC закрыт (403)', gx.status === 403, gx.status);
check('штатный REST гостю закрыт', (await guest.raw('/wp-json/wp/v2/users')).status === 401 && (await guest.raw('/wp-json/')).status === 401);
check('перечисление авторов уходит на вход', /wp-login\.php/.test((await guest.raw('/?author=1')).headers.get('location') ?? ''));
check('регистрация закрыта', /registration=disabled/.test((await guest.raw('/wp-login.php?action=register')).headers.get('location') ?? ''));
const man = await guest.raw('/manifest.webmanifest');
const manBody = await man.text();
check('манифест открыт гостю и не содержит данных офиса', man.status === 200 && /manifest\+json/.test(man.headers.get('content-type') ?? '') && JSON.parse(manBody).display === 'standalone' && !/nonce|"user"|office\/v1/.test(manBody), man.status);
check('прочие пути с похожим именем гостю закрыты', (await guest.raw('/manifest.webmanifest/x')).status === 302 && (await guest.raw('/manifest.webmanifest2')).status === 302);
const sw = await guest.raw('/sw.js');
const swBody = await sw.text();
check('service worker открыт гостю, это скрипт без кеширования и без данных офиса', sw.status === 200 && /javascript/.test(sw.headers.get('content-type') ?? '') && !/caches|nonce|office\/v1/.test(swBody) && sw.headers.get('service-worker-allowed') === '/', sw.status);

// ---------------------------------------------------------------------------------------------------------------------
console.log('Клиент: по умолчанию закрыто (матрица)');
const ALLOW = new Set([
  'GET /office/v1/projects', 'GET /office/v1/projects/(?P<id>\\d+)/tree', 'GET /office/v1/nodes/(?P<id>\\d+)/notes', 'GET /office/v1/notes/(?P<id>\\d+)',
  'GET /office/v1/search',
  'GET /office/v1/nodes/(?P<id>\\d+)/comments', 'POST /office/v1/nodes/(?P<id>\\d+)/comments', 'POST /office/v1/nodes/(?P<id>\\d+)/comments/read',
  'PATCH /office/v1/comments/(?P<id>\\d+)', 'DELETE /office/v1/comments/(?P<id>\\d+)',
]);
const deny = routes.filter((r) => !ALLOW.has(`${r.method} ${r.key}`));
check('в таблице допустимого клиенту нет лишнего: все её пункты есть среди маршрутов', [...ALLOW].every((a) => routes.some((r) => `${r.method} ${r.key}` === a)), [...ALLOW].filter((a) => !routes.some((r) => `${r.method} ${r.key}` === a)));
const before = JSON.stringify([(await s.api(`/projects/${P.id}/tree`)).data, (await s.api('/clients')).data.length, (await s.api('/groups')).data.length]);
for (const [name, c] of [['клиент А', cA], ['клиент Б', cB]]) {
  const bad = [];
  for (const r of deny) {
    const res = await call(c.s, r, tA.id);
    if (res.status !== 403) bad.push(`${r.method} ${r.key} → ${res.status} ${code(res) ?? ''}`);
  }
  check(`${name}: все прочие ${deny.length} пар «метод — маршрут» дают 403`, bad.length === 0, bad);
}
check('матрица ничего не изменила (дерево, число клиентов и групп)', before === JSON.stringify([(await s.api(`/projects/${P.id}/tree`)).data, (await s.api('/clients')).data.length, (await s.api('/groups')).data.length]));
// Календарь (шаг 9.2) закрыт клиенту целиком: маршруты — в матрице выше, а в открытых ему ответах нет срока, оценки, категории и признака.
await s.api(`/nodes/${tA.id}`, { method: 'PATCH', body: { due_on: '2027-01-15', estimate_min: 90 } });
await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { due_on: '2027-02-01', calendar_off: true } });
const calendarOwner = JSON.stringify((await s.api(`/projects/${P.id}/tree`)).data);
const calendarClient = JSON.stringify([(await cA.s.api(`/projects/${P.id}/tree`)).data, (await cA.s.api('/projects')).data]);
check('владелице срок, оценка, категория и признак календаря в дереве отдаются', ['due_on', 'estimate_min', 'category_id', 'calendar_off'].every((k) => calendarOwner.includes(`"${k}"`)));
check('клиенту в дереве и списке проектов их нет', !/due_on|estimate_min|category_id|calendar_off|2027-01-15|2027-02-01/.test(calendarClient), calendarClient.match(/due_on|estimate_min|category_id|calendar_off/g));
await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { due_on: null, calendar_off: false } });
check('индекс маршрутов клиенту закрыт', (await cA.s.api('')).status === 403);
check('штатный REST клиенту закрыт (403)', (await cA.s.raw('/wp-json/wp/v2/users/me', { headers: { 'X-WP-Nonce': cA.s.nonce } })).status === 403);

// ---------------------------------------------------------------------------------------------------------------------
console.log('Между клиентами: чужое не отличается от несуществующего');
const NOPE = 987654321;
const same = async (name, fn) => {
  const a = await fn(cB.s, 'real');
  const b = await fn(cB.s, 'none');
  check(`${name}: чужое = несуществующее`, a.status === b.status && code(a) === code(b) && a.data?.message === b.data?.message && [404, 403].includes(a.status), [a.status, code(a), a.data?.message, b.status, code(b), b.data?.message]);
};
await same('комментарии задачи', (c, k) => c.api(`/nodes/${k === 'real' ? tA.id : NOPE}/comments`));
await same('новый комментарий', (c, k) => post(c, k === 'real' ? tA.id : NOPE, '<p>x</p>'));
await same('отметка «прочитано»', (c, k) => c.api(`/nodes/${k === 'real' ? tA.id : NOPE}/comments/read`, { method: 'POST', body: { last_id: 1 } }));
await same('правка комментария', (c, k) => c.api(`/comments/${k === 'real' ? mine.id : NOPE}`, { method: 'PATCH', body: { content_html: '<p>x</p>' } }));
await same('удаление комментария', (c, k) => c.api(`/comments/${k === 'real' ? mine.id : NOPE}`, { method: 'DELETE' }));
await same('посты задачи', (c, k) => c.api(`/nodes/${k === 'real' ? tA.id : NOPE}/notes`));
await same('пост', (c, k) => c.api(`/notes/${k === 'real' ? nA.id : NOPE}`));
const refFav = (await s.api('/notes', { method: 'POST', body: { scope: 'reference', title: `Справочник ${uw}`, card_type: 'data', content_html: '<p>x</p>', content_md: 'x' } })).data;
await s.api(`/reference/cards/${refFav.id}/favorite`, { method: 'POST', body: { favorite: true } });
await same('карточка справочника', (c, k) => c.api(`/notes/${k === 'real' ? refFav.id : NOPE}`));
check('клиент не может отметить карточку справочника избранной и не видит отметку (шаг 11)', (await cA.s.api(`/reference/cards/${refFav.id}/favorite`, { method: 'POST', body: { favorite: false } })).status === 403 && (await s.api('/reference')).data.cards.find((c) => c.id === refFav.id).favorite === true && !JSON.stringify((await cA.s.api(`/notes/${refFav.id}`)).data ?? {}).includes('favorite'));
await s.api(`/notes/${refFav.id}`, { method: 'DELETE' });
await same('чек-листы задачи (клиенту закрыты целиком, шаг 9.7)', (c, k) => c.api(`/nodes/${k === 'real' ? tA.id : NOPE}/checklists`));
await same('дерево проекта', (c, k) => c.api(`/projects/${k === 'real' ? P.id : NOPE}/tree`));
check('чужой файл с верной ссылкой и несуществующий файл отвечают одинаково (404)', (await cA.s.raw(fileQ.url)).status === 404 && (await cA.s.raw(`/file/${NOPE}-${'0'.repeat(32)}/a.png`)).status === 404);
const sameA = async (name, fn) => {
  const a = await fn(cA.s, 'real');
  const b = await fn(cA.s, 'none');
  check(`${name}: скрытое/архивное = несуществующее`, a.status === b.status && code(a) === code(b) && a.data?.message === b.data?.message && a.status === 404, [a.status, code(a), a.data?.message, b.status, code(b), b.data?.message]);
};
await sameA('скрытая задача (комментарии)', (c, k) => c.api(`/nodes/${k === 'real' ? tHid.id : NOPE}/comments`));
await sameA('скрытая задача (запись)', (c, k) => post(c, k === 'real' ? tHid.id : NOPE, '<p>x</p>'));
await sameA('архивная задача (комментарии)', (c, k) => c.api(`/nodes/${k === 'real' ? tArc.id : NOPE}/comments`));
await sameA('скрытый пост', (c, k) => c.api(`/notes/${k === 'real' ? nAHid.id : NOPE}`));
const hits = async (c, word) => {
  const d = (await c.api(`/search?q=${encodeURIComponent(word)}`)).data;
  return ['nodes', 'notes', 'cards'].reduce((n2, g) => n2 + (d?.[g]?.items?.length ?? 0), 0);
};
// Отказ этой проверки (№ 562) не воспроизвёлся (№ 570): при повторе видно, какое из трёх условий не выполнено.
const found = { aOwn: await hits(cA.s, `Видимый ${uw}`), bForeign: await hits(cB.s, `Видимый ${uw}`), aForeign: await hits(cA.s, `Чужой ${uw}`) };
check('поиск: клиент А находит своё, клиент Б не находит текст проекта А и наоборот', found.aOwn > 0 && found.bForeign === 0 && found.aForeign === 0, found);
check('поиск клиента А не находит скрытый пост и скрытую задачу, владелица находит', (await hits(cA.s, `Скрытый ${uw}`)) === 0 && (await hits(s, `Скрытый ${uw}`)) > 0);
check('клиент Б не видит проект А в списке', !(await cB.s.api('/projects')).data.some((p) => p.id === P.id));
const own2 = (await cA2.s.api(`/nodes/${tA.id}/comments`)).data;
check('лента общая: второй клиент проекта видит комментарий первого и ответ владелицы', own2.items.some((i) => i.id === mine.id) && own2.items.some((i) => i.id === own.id));
const authorKeys = Object.keys(own2.items[0].author).sort().join();
check('автор в ленте — только id, имя и признак клиента', authorKeys === 'client,id,name', authorKeys);
check('в ленте нет логинов и почты', !JSON.stringify(own2).match(/@example\.com|sa\d{7}|sb\d{7}|sc\d{7}/));
let r = await cA2.s.api(`/comments/${mine.id}`, { method: 'PATCH', body: { content_html: '<p>чужое</p>' } });
check('второй клиент не правит чужой комментарий (403)', r.status === 403, r.status);
r = await cA2.s.api(`/comments/${mine.id}`, { method: 'DELETE' });
check('и не удаляет (403)', r.status === 403, r.status);
r = await cA.s.api(`/comments/${own.id}`, { method: 'PATCH', body: { content_html: '<p>подмена</p>' } });
check('клиент не правит комментарий владелицы (403)', r.status === 403, r.status);
r = await cA.s.api(`/comments/${own.id}`, { method: 'DELETE' });
check('и не удаляет (403)', r.status === 403, r.status);
r = await cA.s.api(`/comments/${mine.id}`, { method: 'PATCH', body: { content_html: '<p>правка</p>', author_id: 1, project_id: Q.id, node_id: tQ.id } });
const after = (await s.api(`/nodes/${tA.id}/comments`)).data.items.find((i) => i.id === mine.id);
check('лишние поля в правке игнорируются (автор, проект и задача не меняются)', r.status === 200 && after?.author.id === cA.id && (await s.api(`/nodes/${tQ.id}/comments`)).data.items.length === 0, [r.status, after?.author]);
r = await cA.s.api(`/nodes/${tA.id}/comments`, { method: 'POST', body: { content_html: '<p>с автором</p>', author_id: 1 } });
check('и при создании: автор — тот, кто вошёл', r.status === 201 && r.data.author.id === cA.id && r.data.mine === true, r.data);

console.log('Доступ снимается сразу');
await s.api(`/clients/${cA2.id}`, { method: 'PATCH', body: { projects: [] } });
check('клиент, у которого забрали проект: комментарии, дерево и пост — 404', (await cA2.s.api(`/nodes/${tA.id}/comments`)).status === 404 && (await cA2.s.api(`/projects/${P.id}/tree`)).status === 404 && (await cA2.s.api(`/notes/${nA.id}`)).status === 404);
check('и писать нельзя', (await post(cA2.s, tA.id, '<p>x</p>')).status === 404);
await s.api(`/clients/${cA2.id}`, { method: 'DELETE' });
check('удалённого клиента cookie больше не пускает', [401, 403].includes((await cA2.s.api('/projects')).status));

// ---------------------------------------------------------------------------------------------------------------------
console.log('Очистка HTML комментария');
const probe = async (html) => {
  const res = await post(cA.s, tA.id, html);
  return res.status === 201 ? res.data : { html: `[${res.status} ${code(res)}]`, view: `[${res.status}]` };
};
const bad = /<(script|iframe|object|embed|style|svg|math|form|input|img|div|table|details|hr|mark|link|meta|base)\b|\son\w+\s*=|javascript:|href\s*=\s*"?data:|\bstyle\s*=|position\s*:|url\s*\(/i;
const corpus = {
  script: '<script>alert(1)</script><p>a</p>',
  img: '<img src=x onerror=alert(1)>текст',
  fileimg: '<img src="/file/1-0123456789abcdef0123456789abcdef/a.png" alt="x"><p>y</p>',
  js: '<a href="javascript:alert(1)">x</a>',
  jsEntity: '<a href="java&#x0A;script:alert(1)">x</a>',
  data: '<a href="data:text/html,<script>alert(1)</script>">x</a>',
  onclick: '<a href="https://ok.example/" onclick="alert(1)" target="_self" rel="opener" style="position:fixed">x</a>',
  table: '<table style="position:fixed;top:0;left:0;width:100%;height:100vh;background:url(https://evil.example/t.gif)"><tr><td colspan="99999" onclick="a()">x</td></tr></table>',
  prompt: '<div data-type="prompt" data-title="&quot; onmouseover=&quot;alert(1)"><pre>x</pre></div>',
  svg: '<svg onload=alert(1)><circle/></svg><p>t</p>',
  form: '<form action="https://evil.example"><input name=a><button>go</button></form>',
  details: '<details open ontoggle=alert(1)><summary>s</summary>x</details>',
  classes: '<p class="cmt is-new" id="talk-title" data-cmt-delete="1" data-comment="1">x</p>',
  comment: '<p>a</p><!-- <script>alert(1)</script> --><p>b</p>',
  nested: '<scr<script>ipt>alert(1)</scr</script>ipt>',
  noscript: '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>',
};
for (const [name, html] of Object.entries(corpus)) {
  const res = await probe(html);
  check(`«${name}»: в хранимом и показываемом нет опасного`, !bad.test(res.html) && !bad.test(res.view), [res.html, res.view]);
}
let res = await probe('<p><a href="//evil.example/x">a</a> <a href="/wp-admin/">b</a> <a href="https://ok.example/?q=1&amp;z=2">c</a> <a href="mailto:a@b.c">d</a> <a href="tel:+7123">e</a></p>');
check('ссылки: «//узел» и относительные теряют адрес, http(s), mailto, tel остаются', !/href="(\/\/|\/wp-admin)/.test(res.html) && /href="https:\/\/ok\.example\/\?q=1&amp;z=2"/.test(res.html) && /href="mailto:a@b\.c"/.test(res.html) && /href="tel:\+7123"/.test(res.html), res.html);
check('внешняя ссылка показывается с noopener noreferrer', /<a href="https:\/\/ok\.example\/[^"]*" target="_blank" rel="noopener noreferrer">c<\/a>/.test(res.view), res.view);
res = await probe('<p>a‮b⁦c⁩d</p>');
check('символы смены направления текста убраны', !/[‪-‮⁦-⁩]/.test(res.html), res.html);
res = await probe('<p><strong>жирный</strong> <em>курсив</em> <s>зачёркнутый</s> <code>код</code> <a href="https://ok.example/">ссылка</a></p><h3>Заголовок</h3><ul><li><p>раз</p></li></ul><ol><li><p>два</p></li></ol><blockquote><p>цитата</p></blockquote><pre><code>блок</code></pre>');
check('обычное оформление комментария сохраняется', ['<strong>жирный</strong>', '<em>курсив</em>', '<s>зачёркнутый</s>', '<code>код</code>', '<h3>Заголовок</h3>', '<ul><li>', '<ol><li>', '<blockquote>', '<pre><code>блок</code></pre>'].every((t) => res.html.includes(t)), res.html);
res = await probe('<table><tr><td>ячейка</td></tr></table><hr><p>после</p>');
check('таблица и линия в комментарии убираются, текст остаётся', !/<(table|hr|td)/.test(res.html) && res.html.includes('ячейка') && res.html.includes('после'), res.html);

console.log('Очистка HTML заметок (владелица): таблицы и ссылки');
let n = (await s.api('/notes', { method: 'POST', body: { node_id: tA.id, title: 'Таблица', content_html: '<table style="min-width: 75px"><colgroup><col style="width: 25px"><col style="min-width:25px"></colgroup><tbody><tr><th colspan="2" colwidth="25,50"><p>a</p></th></tr><tr><td rowspan="2"><p>b</p></td><td><p>c</p></td></tr></tbody></table>', content_md: 'x' } })).data;
check('таблица редактора сохраняет ширины и объединение ячеек', /<table style="min-width:75px">/.test(n.html) && /<col style="width:25px">/.test(n.html) && /<th colspan="2" colwidth="25,50">/.test(n.html) && /<td rowspan="2">/.test(n.html), n.html);
n = (await s.api('/notes', { method: 'POST', body: { node_id: tA.id, title: 'Опасная таблица', content_html: '<table style="position:fixed;top:0;height:100vh;background-image:url(https://evil.example/t.gif);width:50%"><tbody><tr><td rowspan="65534" colspan="1000" colwidth="x"><p>a</p></td></tr></tbody></table>', content_md: 'x' } })).data;
check('в заметке вырезаются position, фон-адрес, огромные rowspan и colspan; ширина остаётся', !/position|url\(|65534|1000|colwidth/.test(n.html) && /<table style="width:50%">/.test(n.html), n.html);

console.log('Очистка HTML заметок: свойства ячеек и галочки (правки сайта, шаг 4)');
const saveNote = async (html) => (await s.api('/notes', { method: 'POST', body: { node_id: tA.id, title: 'Очистка', content_html: html, content_md: 'x' } })).data;
const evil = /\son\w+\s*=|javascript:|url\s*\(|position|<input|<label|<span|\bstyle\s*=\s*"[^"]*(?:background|color|position)|bgcolor|class="(?!table-wrap")|expression/i;
n = await saveNote('<table><tbody><tr><td data-bg="green" data-align="center"><p>a</p></td><th data-bg="yellow" data-align="right"><p>b</p></th></tr></tbody></table>');
check('фон и выравнивание из набора сохраняются', /<td data-align="center" data-bg="green">/.test(n.html) && /<th data-align="right" data-bg="yellow">/.test(n.html), n.html);
const cellAttacks = {
  url: '<td data-bg="url(https://evil.example/t.gif)" data-align="left;position:fixed"><p>a</p></td>',
  quote: '<td data-bg="red&quot; onmouseover=&quot;alert(1)" data-align="center&quot; style=&quot;position:fixed"><p>a</p></td>',
  style: '<td style="background:url(https://evil.example/x);position:fixed" bgcolor="red" class="x" data-bg="RED" data-align=" right"><p>a</p></td>',
  span: '<td colspan="100" rowspan="0" data-bg="red"><p>a</p></td>',
  expr: '<td data-bg="expression(alert(1))" data-align="javascript:alert(1)"><p>a</p></td>',
};
for (const [name, cell] of Object.entries(cellAttacks)) {
  n = await saveNote(`<table><tbody><tr>${cell}</tr></tbody></table>`);
  check(`ячейка «${name}»: остаются только значения из набора`, !evil.test(n.html) && !evil.test(n.view) && !/colspan="100"|rowspan="0"|data-bg="(?!red")|data-align="(?!(left|center|right)")/.test(n.html), [n.html, n.view]);
}
n = await saveNote('<p data-bg="red" data-align="center">p</p><table data-bg="red"><tbody><tr data-bg="red"><td><p>a</p></td></tr></tbody></table>');
check('data-bg и data-align вне ячейки вырезаются', !/data-(bg|align)/.test(n.html), n.html);
n = await saveNote('<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><label><input type="checkbox" checked="checked" onclick="alert(1)" autofocus onfocus="alert(2)"><span></span></label><div><p>сделано</p></div></li><li data-type="taskItem" data-checked="false"><label><input type="checkbox"><span></span></label><div><p>не сделано</p></div></li></ul>');
check('галочки: data-checked сохраняется, флажка и обработчиков в хранимом нет', n.html === '<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><div><p>сделано</p></div></li><li data-type="taskItem" data-checked="false"><div><p>не сделано</p></div></li></ul>', n.html);
check('галочки: в показе тоже нет флажка и обработчиков', !evil.test(n.view) && /data-checked="true"/.test(n.view), n.view);
n = await saveNote('<ul data-type="taskList&quot; onclick=&quot;a()" style="position:fixed"><li data-type="taskItem" data-checked="javascript:alert(1)" data-x="1" onclick="a()"><div><p>a</p></div></li><li data-type="script" data-checked="true"><p>b</p></li></ul><ol data-type="taskList"><li>c</li></ol><input type="checkbox" checked><label onclick="a()">d</label>');
check('галочки: чужие значения data-type и data-checked, лишние атрибуты и одиночный флажок вырезаются', !evil.test(n.html) && /<ul><li data-type="taskItem" data-checked="false"><div><p>a<\/p><\/div><\/li><li><p>b<\/p><\/li><\/ul><ol><li>c<\/li><\/ol>/.test(n.html) && !/data-x|<input/.test(n.html), n.html);
res = await probe('<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><label><input type="checkbox" checked></label><div><p>пункт</p></div></li></ul><table><tbody><tr><td data-bg="red"><p>я</p></td></tr></tbody></table>');
check('комментарий клиента: галочки становятся обычным списком, ячеек нет, текст остаётся', !/data-(type|checked|bg)|<input|<table|<td/.test(res.html) && res.html.includes('пункт') && res.html.includes('я'), res.html);

console.log('Очистка HTML заметок: структура таблиц (правки сайта, шаг 7)');
n = await saveNote('<table><thead><tr><th colspan="3"><p>Шапка</p></th></tr></thead><tbody><tr><td><p>1</p></td><td><p>а</p><p>б</p><ul><li><p>в</p></li></ul><p>г<br />д <strong>ж</strong> <em>к</em></p></td><td rowspan="2"><p>3</p></td></tr><tr><td><p>4</p></td><td><p>5</p></td></tr></tbody></table>');
check('таблица образца: объединения, несколько абзацев, список и разрывы в ячейке сохраняются', /<th colspan="3"><p>Шапка<\/p><\/th>/.test(n.html) && /<td><p>а<\/p><p>б<\/p><ul><li><p>в<\/p><\/li><\/ul><p>г<br \/>д <strong>ж<\/strong> <em>к<\/em><\/p><\/td>/.test(n.html) && /<td rowspan="2"><p>3<\/p><\/td>/.test(n.html), n.html);
n = await saveNote('<table><tbody><tr><td><p>внешняя</p><table><tbody><tr><td><p>внутри</p></td><td><p>два</p></td></tr></tbody></table></td><td><p>x</p></td></tr></tbody></table>');
check('вложенная таблица раскрыта: одна таблица, текст остаётся', (n.html.match(/<table/g) || []).length === 1 && (n.html.match(/<\/table>/g) || []).length === 1 && n.html.includes('внутри') && n.html.includes('два') && n.html.includes('внешняя'), n.html);
n = await saveNote('<p>до</p><td><p>сирота</p></td><tr><td>ещё</td></tr><th>заг</th><p>после</p>');
check('ячейки и строки вне таблицы убираются, текст остаётся', !/<(td|th|tr)\b/.test(n.html) && n.html.includes('сирота') && n.html.includes('после'), n.html);
n = await saveNote('<table><tbody><tr><td><h2>з</h2><blockquote><p>ц</p></blockquote><div data-type="prompt"><pre>к</pre></div><hr><img src="/x.png"><details><summary>с</summary><p>т</p></details></td></tr></tbody></table>');
check('в ячейке заголовки и код становятся абзацами, цитаты, блоки, линии и картинки убираются', !/<(h2|blockquote|div|hr|img|details|summary|pre)\b/.test(n.html) && /<td><p>з<\/p>/.test(n.html), n.html);
n = await saveNote('<table><tbody><tr><td colspan="99999" rowspan="99999" onclick="a()" style="position:fixed;background:url(https://evil.example/x)"><script>alert(1)</script><p onmouseover="a()">я</p></td><td colspan="99" rowspan="99"><p>ok</p></td></tr></tbody></table>');
check('rowspan и colspan больше 99, on*, style, script убираются; 99 остаётся', !evil.test(n.html) && !/99999|<script/.test(n.html) && /<td colspan="99" rowspan="99">/.test(n.html) && n.html.includes('я'), n.html);
const rowsHtml = (rows, per) => `<table><tbody>${`<tr>${'<td><p>x</p></td>'.repeat(per)}</tr>`.repeat(rows)}</tbody></table>`;
n = await saveNote(rowsHtml(100, 30));
check('таблица больше 2500 ячеек: лишние строки отброшены, таблица закрыта', (n.html.match(/<td/g) || []).length === 2490 && /<\/tbody><\/table>$/.test(n.html) && (n.html.match(/<tr>/g) || []).length === 83, [(n.html.match(/<td/g) || []).length, n.html.slice(-40)]);
n = await saveNote(rowsHtml(50, 50));
check('таблица ровно 2500 ячеек сохраняется целиком', (n.html.match(/<td/g) || []).length === 2500, (n.html.match(/<td/g) || []).length);
n = await saveNote('<table><tbody><tr><td><p>a</p></td></tr></tbody><tr><td>');
check('незакрытая таблица не ломает сохранение и не вешает очистку', typeof n.html === 'string' && n.html.includes('a'), n.html);

console.log('Очистка HTML заметок: правки по независимому ревью (подробно — rest-review.mjs)');
n = await saveNote('<TABLE><TR><TD>x</TD></TR></TABLE><p>a</p></table><p>b</p>');
check('таблица в верхнем регистре и одинокий </table>: обёртка показа сбалансирована', (n.view.match(/<div class="table-wrap">/g) || []).length === 1 && (n.view.match(/<\/div>/g) || []).length === 1 && /<table><tr><td>x<\/td><\/tr><\/table>/.test(n.html), [n.html, n.view]);
n = await saveNote('<p>a</p><style>b{}</style><script>alert(1)</script><p>c\u200E\u202E\u0085\uFEFFd</p>');
check('текст внутри style и script убирается, невидимые символы вырезаются', n.html === '<p>a</p><p>cd</p>', n.html);
n = await saveNote('<table><tbody><tr><td colspan="5\n"><p>a</p></td></tr></tbody></table>');
check('число с переводом строки в конце не проходит проверку атрибута', !/colspan/.test(n.html), n.html);
check('клиент не получает Markdown поста (ни одиночным запросом, ни списком)', !('md' in (await cA.s.api(`/notes/${nA.id}`)).data) && (await cA.s.api(`/nodes/${tA.id}/notes`)).data.every((x) => !('md' in x)));
check('владелица получает Markdown поста', typeof (await s.api(`/notes/${nA.id}`)).data.md === 'string');

// ---------------------------------------------------------------------------------------------------------------------
console.log('Общий список: права и очистка (шаг «Общий список»)');
{
  const gl = (await s.api('/general-list')).data;
  const evil = '<p onclick="x()">а<script>alert(1)</script><a href="javascript:alert(1)">б</a></p><table><tr><td>в</td></tr></table><img src="/file/1-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/x.png"><iframe src="x"></iframe><ul data-type="taskList"><li data-type="taskItem" data-checked="true" style="x:y" onclick="x()"><p>г</p></li></ul>';
  const saved = await s.api('/general-list', { method: 'PATCH', body: { content_html: evil, content_md: '', updated_at: gl.updated_at } });
  check('общий список: опасная разметка, таблица и картинка вырезаны, галочка остаётся', saved.status === 200 && !/script|onclick|javascript|<table|<img|iframe|style=/i.test(saved.data.html) && saved.data.html.includes('data-type="taskItem" data-checked="true"'), saved.data);
  check('клиент: GET общего списка 403', (await cA.s.api('/general-list')).status === 403);
  check('клиент: PATCH общего списка 403', (await cA.s.api('/general-list', { method: 'PATCH', body: { content_html: '<p>x</p>', updated_at: null } })).status === 403);
  check('гость: GET и PATCH общего списка закрыты', [(await guest.api('/general-list')).status, (await guest.api('/general-list', { method: 'PATCH', body: { content_html: '<p>x</p>' } })).status].every((c) => c === 401 || c === 403));
  await s.api('/general-list', { method: 'PATCH', body: { content_html: gl.html, content_md: gl.md, updated_at: saved.data.updated_at } });
}

console.log('Размеры и время');
const timed = async (html) => {
  const t0 = Date.now();
  const res2 = await post(cA.s, tA.id, html);
  return { status: res2.status, code: code(res2), ms: Date.now() - t0 };
};
let t = await timed(`<a ${'x="1" '.repeat(160000)}>y</a>`);
check('960 тысяч знаков «тяжёлого» HTML отклоняются быстро (400, до очистки)', t.status === 400 && t.ms < 1500, t);
t = await timed('<'.repeat(399999));
check('400 тысяч «<» отклоняются быстро', t.status === 400 && t.ms < 1500, t);
t = await timed(`<p>${'я'.repeat(99000)}</p>`);
check('обычный большой комментарий (99 тысяч знаков) проходит', t.status === 201, t);
t = await timed(`<p>${'я'.repeat(101000)}</p>`);
check('больше 100 тысяч знаков хранимого — 400 office_too_long', t.status === 400 && t.code === 'office_too_long', t);
t = await timed(`<p>${'я'.repeat(250000)}</p>`);
check('больше 200 тысяч знаков на входе — 400 до разбора', t.status === 400 && t.ms < 1500, t);

console.log('Частота комментариев');
const cR = await mkClient('r', [P.id]);
let ok = 0;
let last = null;
for (let i = 0; i < 62; i += 1) {
  last = await post(cR.s, tA.id, `<p>${i}</p>`);
  if (last.status === 201) ok += 1;
}
check('за окно проходит 60 комментариев, дальше 429 office_rate', ok === 60 && last.status === 429 && code(last) === 'office_rate', [ok, last.status, code(last)]);
check('владелица предохранителем не затронута', (await post(s, tA.id, '<p>ответ</p>')).status === 201);
check('чужой счётчик не тронут: другой клиент пишет', (await post(cB.s, tQ.id, '<p>свой проект</p>')).status === 201);
unlock();

console.log('Письма: потолок за час');
const cM = await mkClient('m', [P.id]);
const mailsBefore = mails().length;
const many = [];
for (let i = 0; i < 24; i += 1) many.push(await mk(dirP.id, `Письмо ${i} ${uw}`));
for (const task of many) await post(cM.s, task.id, '<p>вопрос</p>');
const toOwner = mails().slice(mailsBefore).filter((m) => m.to === 'admin@example.com' && m.subject.includes(uw));
check('владелице за час уходит не больше 20 писем о комментариях', toOwner.length === 20, toOwner.length);
const ageMailCounter = (seconds) => {
  const row = sql("select option_name, option_value from wp_options where option_name regexp '^_transient_office_cmt_mail_[0-9]+$' and option_value like '%since%' limit 1");
  if (!row) return false;
  const [name, value] = row.split('\t');
  const since = Number(/s:5:"since";i:(\d+);/.exec(value)[1]) - seconds;
  sql(`update wp_options set option_value = '${value.replace(/(s:5:"since";i:)\d+;/, `$1${since};`)}' where option_name = '${name}'`);
  return true;
};
const aged = ageMailCounter(3601);
const mailsAged = mails().length;
const late = await mk(dirP.id, `Письмо позже ${uw}`);
await post(cM.s, late.id, '<p>вопрос</p>');
check('через час после первого письма окно сбрасывается и письмо уходит', aged && mails().slice(mailsAged).some((m) => m.to === 'admin@example.com' && m.subject.includes(uw)));
unlock();

// ---------------------------------------------------------------------------------------------------------------------
console.log('Сброс пароля');
const loginPage = await (await guest.raw('/wp-login.php')).text();
check('на странице входа нет ссылки «Забыли пароль?»', !/action=lostpassword/.test(loginPage));
const reset = (userLogin) => guest.raw('/wp-login.php?action=lostpassword', { method: 'POST', headers: form, body: new URLSearchParams({ user_login: userLogin, 'wp-submit': 'Get New Password' }) });
const m0 = mails().length;
const rc = await reset(cA.login);
const rn = await reset(`net${stamp}`);
const rcText = await rc.text();
const rnText = await rn.text();
check('клиент и несуществующий логин получают один и тот же ответ', rc.status === rn.status && rc.headers.get('location') === rn.headers.get('location') && rcText === rnText && /checkemail=confirm/.test(rc.headers.get('location') ?? ''), [rc.status, rc.headers.get('location'), rn.status, rn.headers.get('location')]);
check('и по почте так же', (await reset(cA.email)).headers.get('location') === rn.headers.get('location'));
check('письма клиенту со ссылкой сброса нет', !mails().slice(m0).some((m) => m.to === cA.email));
const m1 = mails().length;
const ro = await reset('admin');
check('владелица сбрасывает пароль штатно: ответ тот же, письмо ушло', /checkemail=confirm/.test(ro.headers.get('location') ?? '') && mails().slice(m1).some((m) => m.to === 'admin@example.com' && /Password Reset/i.test(m.subject)), mails().slice(m1).map((m) => m.subject));
await reset('admin');
await reset('admin');
const m2 = mails().length;
const r4 = await reset('admin');
check('сверх трёх запросов в час письма нет, ответ прежний', /checkemail=confirm/.test(r4.headers.get('location') ?? '') && mails().length === m2, [r4.headers.get('location'), mails().length - m2]);
unlock();

// ---------------------------------------------------------------------------------------------------------------------
console.log('Перебор входа');
const tryLogin = async (user, pass) => {
  const g2 = new Session();
  g2.cookies.set('wordpress_test_cookie', 'WP%20Cookie%20check');
  const rr = await g2.raw('/wp-login.php', { method: 'POST', headers: form, body: new URLSearchParams({ log: user, pwd: pass, 'wp-submit': 'Log In', redirect_to: BASE + '/', testcookie: '1' }) });
  const text = rr.status === 200 ? await rr.text() : '';
  return { ok: rr.status === 302, locked: /Слишком много неудачных попыток/.test(text), generic: /Неверное имя пользователя или пароль/.test(text) };
};
unlock();
const w1 = await tryLogin(cA.login, 'wrong-password-1');
const w2 = await tryLogin(`net${stamp}`, 'wrong-password-1');
check('неверный пароль и неверное имя отвечают одинаково', w1.generic && w2.generic, [w1, w2]);
unlock();
for (let i = 0; i < 4; i += 1) await tryLogin('admin', `wrong-${i}`);
check('четыре ошибки: вход клиента ещё открыт', (await tryLogin(cA.login, cA.pass)).ok);
const fifth = await tryLogin('admin', 'wrong-5');
check('успешный вход счётчик не сбросил: пятая ошибка закрывает вход', fifth.generic === true);
const locked = await tryLogin(cA.login, cA.pass);
check('после пяти ошибок верный пароль тоже отклонён (пауза)', locked.locked && !locked.ok, locked);
check('владелица в паузе тоже не входит с этого адреса', (await tryLogin('admin', 'admin-pass-1')).locked);
unlock();
check('после снятия паузы вход открыт', (await tryLogin('admin', 'admin-pass-1')).ok);

// ---------------------------------------------------------------------------------------------------------------------
console.log('Сеанс и защита от подделки запроса');
const noNonce = await cA.s.raw(`${cA.s.rest}/nodes/${tA.id}/comments`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content_html: '<p>csrf</p>' }) });
check('запись без nonce не проходит (401)', noNonce.status === 401, noNonce.status);
const wrongNonce = await cA.s.raw(`${cA.s.rest}/nodes/${tA.id}/comments`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': s.nonce }, body: JSON.stringify({ content_html: '<p>csrf</p>' }) });
check('nonce другого пользователя не подходит (403)', wrongNonce.status === 403, wrongNonce.status);
const viaGet = await cA.s.raw(`${cA.s.rest}/nodes/${tA.id}/comments/read?_method=POST&last_id=1&_wpnonce=${cA.s.nonce}`, { headers: { 'X-WP-Nonce': cA.s.nonce } });
check('запись через GET и _method не проходит', viaGet.status !== 200, viaGet.status);
await s.api(`/clients/${cA.id}`, { method: 'PATCH', body: { password: `Новый-${stamp}-pw` } });
check('смена пароля закрывает сеансы клиента', [401, 403].includes((await cA.s.api('/projects')).status));

console.log('Заголовки');
const owner = await s.raw('/');
const cliHome = await cB.s.raw('/');
for (const [name, rr] of [['владелица', owner], ['клиент', cliHome]]) {
  const csp = rr.headers.get('content-security-policy') ?? '';
  check(`${name}: страница приложения с CSP без unsafe-inline в скриптах`, /script-src 'self'(;|$)/.test(csp) && !/script-src[^;]*unsafe/.test(csp) && /object-src 'none'/.test(csp) && /frame-ancestors 'self'/.test(csp) && /base-uri 'self'/.test(csp), csp);
  check(`${name}: Permissions-Policy (камера закрыта, микрофон только свой), nosniff, SAMEORIGIN, same-origin, no-store`, /camera=\(\)/.test(rr.headers.get('permissions-policy') ?? '') && /microphone=\(self\)/.test(rr.headers.get('permissions-policy') ?? '') && rr.headers.get('x-content-type-options') === 'nosniff' && rr.headers.get('x-frame-options') === 'SAMEORIGIN' && rr.headers.get('referrer-policy') === 'same-origin' && /no-store/.test(rr.headers.get('cache-control') ?? ''));
}
const fileRes = await s.raw(fileQ.url);
check('выдача файла: свои заголовки (картинка в песочнице), не CSP страницы', fileRes.status === 200 && /default-src 'none'/.test(fileRes.headers.get('content-security-policy') ?? '') && fileRes.headers.get('x-content-type-options') === 'nosniff', [fileRes.status, fileRes.headers.get('content-security-policy')]);
const loginRes = await guest.raw('/wp-login.php');
check('страница входа без CSP приложения (у WordPress там свои встроенные скрипты), но не встраивается во фрейм', !/script-src/.test(loginRes.headers.get('content-security-policy') ?? '') && /SAMEORIGIN/.test(loginRes.headers.get('x-frame-options') ?? ''));

unlock();
summary();
