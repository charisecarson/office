// Сценарий проверки безопасности (шаг 7.1): матрица «по умолчанию закрыто» по всем маршрутам, утечки между клиентами,
// очистка HTML комментариев и заметок, размеры и частота, сброс пароля, перебор входа, заголовки.
// Нужен STAND_DIR (письма — <STAND_DIR>/mail.log). Запуск: STAND_DIR=... node tools/stand/rest-sec.mjs
// В конце снимает блокировки входа и счётчики, которые сам поставил: другие сценарии после него идут как обычно.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';

// Тела ответов читаем сразу: непрочитанное тело иногда роняет клиент Node при закрытии соединения сервером php -S.
const rawOf = Session.prototype.raw;
Session.prototype.raw = async function raw(...args) {
  const res = await rawOf.apply(this, args);
  const body = await res.arrayBuffer();
  return new Response([204, 205, 304].includes(res.status) || res.status < 200 ? null : body, { status: res.status, headers: res.headers });
};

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
const Q = await mkProject(`Защита Б ${uw}`);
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
const cl = (await s.api('/checklists', { method: 'POST', body: { node_id: tA.id, title: 'Этапы' } })).data;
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
const pathOf = (key, id) => key.replace('/office/v1', '').replace(/\(\?P<id>\\d\+\)/g, String(id));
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
  let url = BASE + '/wp-json' + route.key.replace(/\(\?P<id>\\d\+\)/g, String(id));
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
  'GET /office/v1/nodes/(?P<id>\\d+)/checklists', 'GET /office/v1/search',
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
await same('чек-листы задачи', (c, k) => c.api(`/nodes/${k === 'real' ? tA.id : NOPE}/checklists`));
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
  return ['nodes', 'notes', 'cards', 'prompts'].reduce((n2, g) => n2 + (d?.[g]?.items?.length ?? 0), 0);
};
check('поиск: клиент А находит своё, клиент Б не находит текст проекта А и наоборот', (await hits(cA.s, `Видимый ${uw}`)) > 0 && (await hits(cB.s, `Видимый ${uw}`)) === 0 && (await hits(cA.s, `Чужой ${uw}`)) === 0);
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

// ---------------------------------------------------------------------------------------------------------------------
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
  check(`${name}: Permissions-Policy, nosniff, SAMEORIGIN, same-origin, no-store`, /camera=\(\)/.test(rr.headers.get('permissions-policy') ?? '') && rr.headers.get('x-content-type-options') === 'nosniff' && rr.headers.get('x-frame-options') === 'SAMEORIGIN' && rr.headers.get('referrer-policy') === 'same-origin' && /no-store/.test(rr.headers.get('cache-control') ?? ''));
}
const fileRes = await s.raw(fileQ.url);
check('выдача файла: свои заголовки (картинка в песочнице), не CSP страницы', fileRes.status === 200 && /default-src 'none'/.test(fileRes.headers.get('content-security-policy') ?? '') && fileRes.headers.get('x-content-type-options') === 'nosniff', [fileRes.status, fileRes.headers.get('content-security-policy')]);
const loginRes = await guest.raw('/wp-login.php');
check('страница входа без CSP приложения (у WordPress там свои встроенные скрипты), но не встраивается во фрейм', !/script-src/.test(loginRes.headers.get('content-security-policy') ?? '') && /SAMEORIGIN/.test(loginRes.headers.get('x-frame-options') ?? ''));

unlock();
summary();
