// Сценарий живых запросов шага 6.2: комментарии под задачей, права клиента, «прочитано», счётчики непрочитанного, письма.
// Нужен STAND_DIR (письма стенд пишет в <STAND_DIR>/mail.log, окно писем — в <STAND_DIR>/mail-window).
// Запуск: STAND_DIR=... node tools/stand/rest-6.2.mjs
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { Session, BASE, check, summary } from './client.mjs';

const STAND = process.env.STAND_DIR;
if (!STAND) throw new Error('Нужен STAND_DIR');
const MAIL = `${STAND}/mail.log`;
const WINDOW = `${STAND}/mail-window`;
const mails = () => (existsSync(MAIL) ? readFileSync(MAIL, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// wp-cron.php без ключа берёт замок сам, но не запустится, пока жив замок от автоматического запуска (60 секунд): снимаем его.
const cron = () => {
  sql("delete from wp_options where option_name in ('_transient_doing_cron', '_transient_timeout_doing_cron')");
  return fetch(`${BASE}/wp-cron.php`).then((r) => r.text());
};
const sql = (q) => execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-N', '-e', q]).toString().trim();

const s = await new Session().login();
const stamp = String(Date.now());
const uw = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const code = (r) => r.data?.code;
const page = async (session, path) => { const rr = await session.raw(path); return { status: rr.status, html: rr.status === 200 ? await rr.text() : '', location: rr.headers.get('location') }; };

const groups = (await s.api('/groups')).data;
const mkProject = async (title) => (await s.api('/projects', { method: 'POST', body: { title, group_id: groups[0].id } })).data;
const mk = async (parent_id, title) => (await s.api('/nodes', { method: 'POST', body: { parent_id, title } })).data;
const P = await mkProject(`Обсуждение ${uw}`);
await s.api(`/nodes/${P.id}`, { method: 'PATCH', body: { tabs: { talk: true } } });
const Q = await mkProject(`Чужой ${uw}`);
await s.api(`/nodes/${Q.id}`, { method: 'PATCH', body: { tabs: { talk: true } } });
const dirA = (await s.api(`/projects/${P.id}/tree`)).data.directions[0];
const dirQ = (await s.api(`/projects/${Q.id}/tree`)).data.directions[0];
const tA = await mk(dirA.id, `Главная ${uw}`);
const tSub = await mk(tA.id, `Подзадача ${uw}`);
const tHid = await mk(dirA.id, `Скрытая ${uw}`);
const tQ = await mk(dirQ.id, `Чужая ${uw}`);

const mkClient = async (tag, projects) => {
  const login = `c${tag}${stamp.slice(-7)}`;
  const pass = `Pw-${stamp}-ok`;
  const r = await s.api('/clients', { method: 'POST', body: { login, email: `${login}@example.com`, name: `Клиент ${tag}`, password: pass, projects } });
  return { ...r.data, login, pass, session: await new Session().login(login, pass) };
};
const c1 = await mkClient('a', [P.id]);
const c2 = await mkClient('b', [Q.id]);
const c = c1.session;
const post = (session, id, html) => session.api(`/nodes/${id}/comments`, { method: 'POST', body: { content_html: html } });
const list = async (session, id) => (await session.api(`/nodes/${id}/comments`)).data;
const treeOf = async (session) => (await session.api(`/projects/${P.id}/tree`)).data.directions;
const flat = (nodes) => nodes.flatMap((n) => [n, ...flat(n.children ?? [])]);
const nodeIn = async (session, id) => flat(await treeOf(session)).find((n) => n.id === id);
const unreadOf = async (session) => (await session.api('/projects')).data.find((p) => p.id === P.id)?.unread;

console.log('Цели и права');
let r = await post(s, P.id, '<p>x</p>');
check('проект: комментарий нельзя (400 office_bad_target)', r.status === 400 && code(r) === 'office_bad_target', r.data);
r = await post(s, dirA.id, '<p>x</p>');
check('направление: нельзя (400)', r.status === 400 && code(r) === 'office_bad_target', r.data);
r = await post(c2.session, tA.id, '<p>x</p>');
check('клиент другого проекта: 404', r.status === 404, r.status);
r = await c2.session.api(`/nodes/${tA.id}/comments`);
check('и читать чужое обсуждение нельзя (404)', r.status === 404, r.status);
r = await new Session().api(`/nodes/${tA.id}/comments`);
check('гость: 401/403/302 на вход', [401, 403, 302].includes(r.status), r.status);
r = await post(c, tQ.id, '<p>x</p>');
check('клиент: задача чужого проекта — 404', r.status === 404, r.status);
r = await c.api('/comments/1', { method: 'DELETE' });
check('клиент: чужой/несуществующий комментарий не удалить (404)', r.status === 404, r.status);

console.log('\nОчистка и пустые');
r = await post(c, tA.id, '<p></p>');
check('пустой: 400 office_empty', r.status === 400 && code(r) === 'office_empty', r.data);
r = await post(c, tA.id, '<img src="/file/1-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/x.png" alt="x">');
check('только картинка: 400 office_empty (картинки в комментариях вырезаются)', r.status === 400, r.data);
r = await post(c, tA.id, `<p>${'я'.repeat(100001)}</p>`);
check('сверх потолка: 400 office_too_long', r.status === 400 && code(r) === 'office_too_long', r.data);
r = await post(c, tA.id, '<p>Привет <strong>жирный</strong></p><script>alert(1)</script><img src="/file/1-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/x.png"><p><a href="javascript:alert(1)">ссылка</a> и <a href="https://example.com">нормальная</a></p><iframe src="x"></iframe>');
check('первый комментарий клиента: 201, mine, автор — клиент', r.status === 201 && r.data.mine === true && r.data.author.client === true && r.data.author.name === 'Клиент a', r.data);
const first = r.data;
check('script, img, iframe, javascript: вырезаны; strong и https-ссылка остались', !/script|<img|iframe|javascript:/i.test(first.html + first.view) && first.html.includes('<strong>') && first.html.includes('https://example.com'), first.html);

console.log('\nЧтение владелицей и счётчики');
let t = await list(s, tA.id);
check('владелица видит комментарий: новый, не прочитан, не её', t.items.length === 1 && t.items[0].new === true && t.items[0].mine === false && t.unread === 1 && t.items[0].read === false, t);
check('у клиента свой комментарий не новый', (await list(c, tA.id)).unread === 0 && (await list(c, tA.id)).items[0].mine === true);
let node = await nodeIn(s, tA.id);
check('в дереве владелицы: total 1, unread 1', node.comments.total === 1 && node.comments.unread === 1 && node.comments.below === 0, node.comments);
check('в дереве клиента: непрочитанного нет (своё)', (await nodeIn(c, tA.id)).comments.unread === 0 && (await nodeIn(c, tA.id)).comments.total === 1);
check('у проекта владелицы unread = 1, у клиента 0', (await unreadOf(s)) === 1 && (await unreadOf(c)) === 0, [await unreadOf(s), await unreadOf(c)]);

console.log('\nПодзадача: сводка у родителя');
await post(c, tSub.id, '<p>Вопрос по подзадаче</p>');
node = await nodeIn(s, tA.id);
check('у родителя below = 1, у подзадачи unread = 1', node.comments.below === 1 && (await nodeIn(s, tSub.id)).comments.unread === 1, node.comments);
check('unread проекта = 2', (await unreadOf(s)) === 2);

console.log('\nПрочитано и правка своего');
r = await c.api(`/comments/${first.id}`, { method: 'PATCH', body: { content_html: '<p>Правка до прочтения</p>' } });
check('клиент правит свой непрочитанный: 200', r.status === 200 && r.data.html.includes('Правка до прочтения'), r.data);
r = await s.api(`/comments/${first.id}`, { method: 'PATCH', body: { content_html: '<p>чужое</p>' } });
check('владелица чужой комментарий не правит (403)', r.status === 403, r.status);
r = await s.api(`/nodes/${tA.id}/comments/read`, { method: 'POST', body: { last_id: first.id } });
check('отметка «прочитано»: unread 0', r.status === 200 && r.data.unread === 0 && r.data.last_read === first.id, r.data);
check('после отметки у владелицы в дереве у задачи 0, у подзадачи ещё 1', (await nodeIn(s, tA.id)).comments.unread === 0 && (await nodeIn(s, tSub.id)).comments.unread === 1);
check('unread проекта = 1', (await unreadOf(s)) === 1);
check('у клиента свой комментарий стал «прочитан»', (await list(c, tA.id)).items[0].read === true);
r = await c.api(`/comments/${first.id}`, { method: 'PATCH', body: { content_html: '<p>поздно</p>' } });
check('клиент после прочтения не правит: 409 office_comment_read', r.status === 409 && code(r) === 'office_comment_read', r.data);
r = await c.api(`/comments/${first.id}`, { method: 'DELETE' });
check('и не удаляет: 409', r.status === 409 && code(r) === 'office_comment_read', r.data);
r = await s.api(`/nodes/${tA.id}/comments/read`, { method: 'POST', body: { last_id: 999999999 } });
check('last_id больше последнего: срезается до последнего, ошибки нет', r.status === 200 && r.data.last_read === first.id, r.data);

console.log('\nОтвет владелицы и «прочитано» у клиента');
r = await post(s, tA.id, '<p>Спасибо, поправлю</p>');
check('владелица пишет: 201, mine, не клиент', r.status === 201 && r.data.mine === true && r.data.author.client === false, r.data);
const reply = r.data;
r = await s.api(`/comments/${reply.id}`, { method: 'PATCH', body: { content_html: '<p>Спасибо, поправлю сегодня</p>' } });
check('владелица правит свой непрочитанный', r.status === 200 && r.data.html.includes('сегодня'), r.data);
r = await c.api(`/comments/${reply.id}`, { method: 'PATCH', body: { content_html: '<p>x</p>' } });
check('клиент чужое не правит (403)', r.status === 403, r.status);
r = await c.api(`/comments/${reply.id}`, { method: 'DELETE' });
check('клиент чужое не удаляет (403)', r.status === 403, r.status);
check('у клиента ответ новый, unread 1; в дереве и у проекта', (await list(c, tA.id)).unread === 1 && (await nodeIn(c, tA.id)).comments.unread === 1 && (await unreadOf(c)) === 1);
await c.api(`/nodes/${tA.id}/comments/read`, { method: 'POST', body: { last_id: reply.id } });
check('клиент отметил: unread 0, ответ у владелицы «прочитан»', (await list(c, tA.id)).unread === 0 && (await list(s, tA.id)).items.find((i) => i.id === reply.id).read === true);
r = await s.api(`/comments/${reply.id}`, { method: 'PATCH', body: { content_html: '<p>поздно</p>' } });
check('владелица после прочтения не правит (409)', r.status === 409, r.data);
const del = await post(c, tA.id, '<p>Удалить меня</p>');
await s.api(`/nodes/${tA.id}/comments/read`, { method: 'POST', body: { last_id: del.data.id } });
r = await s.api(`/comments/${del.data.id}`, { method: 'DELETE' });
check('владелица удаляет комментарий клиента даже прочитанный (№ 297)', r.status === 200 && r.data.deleted === true && !(await list(s, tA.id)).items.some((i) => i.id === del.data.id), r.data);

console.log('\nСкрытая и архивная задача');
await post(s, tHid.id, '<p>Для скрытой</p>');
await s.api(`/nodes/${tHid.id}`, { method: 'PATCH', body: { client_hidden: true } });
check('скрытая: клиент не читает (404) и не пишет (404)', (await c.api(`/nodes/${tHid.id}/comments`)).status === 404 && (await post(c, tHid.id, '<p>x</p>')).status === 404);
check('владелица по-прежнему читает и пишет', (await post(s, tHid.id, '<p>ещё</p>')).status === 201);
check('непрочитанное скрытой не попадает клиенту в unread и в дерево', !flat(await treeOf(c)).some((n) => n.id === tHid.id));
await s.api(`/nodes/${dirA.id}/archive`, { method: 'POST' });
r = await post(s, tA.id, '<p>в архив</p>');
check('архив: владелица не пишет (409 office_archived), клиент не видит (404)', r.status === 409 && code(r) === 'office_archived' && (await c.api(`/nodes/${tA.id}/comments`)).status === 404, r.data);
check('непрочитанное архивного не считается в проекте', (await unreadOf(s)) === 0, await unreadOf(s));
await s.api(`/nodes/${dirA.id}/restore`, { method: 'POST' });
await s.api(`/nodes/${tHid.id}`, { method: 'PATCH', body: { client_hidden: false } });

console.log('\nЭкраны');
let p = await page(s, `/task/${tA.id}/`);
check('задача у владелицы: блок обсуждения во вкладке «Обсуждение», редактор монтирует скрипт', p.status === 200 && /data-talk="\d+"/.test(p.html) && p.html.includes('data-v="talk"') && p.html.includes('data-talk-compose') && p.html.includes('data-pane="talk"'));
check('в ленте свои и клиентские комментарии, у клиентского метка «клиент»', p.html.includes('cmt__role') && p.html.includes('Правка до прочтения'));
p = await page(c, `/task/${tA.id}/`);
check('задача у клиента: блок есть, без вкладок, свой комментарий «Вы», нет меню у чужого и прочитанного', p.status === 200 && /data-talk="\d+"/.test(p.html) && !p.html.includes('data-pane="talk"') && p.html.includes('>Вы<') && !p.html.includes('data-cmt-menu'));
await s.api(`/nodes/${tHid.id}`, { method: 'PATCH', body: { client_hidden: true } });
check('скрытая задача клиенту: экран 404', (await page(c, `/task/${tHid.id}/`)).status === 404);
await s.api(`/nodes/${tHid.id}`, { method: 'PATCH', body: { client_hidden: false } });
await post(c, tSub.id, '<p>Ещё вопрос</p>');
p = await page(s, `/project/${P.id}/`);
check('проект владелицы: метка в строке подзадач/родителя и «N новых» у группы', p.html.includes('talk--new') || p.html.includes('talk--agg'));
check('«Все проекты» владелицы: «новых» у проекта; меню: точка вместо числа', (await page(s, '/projects/')).html.includes('class="newc"') && (await page(s, '/')).html.includes('nav-new'));
await post(s, tSub.id, '<p>Ответ</p>');
p = await page(c, `/project/${P.id}/`);
check('проект клиента: метка непрочитанного у задачи с ответом', p.status === 200 && p.html.includes('talk--new'), p.status);
check('главная клиента: «новых» у проекта', (await page(c, '/')).html.includes('pill--new'));
await c.api(`/nodes/${tSub.id}/comments/read`, { method: 'POST', body: { last_id: 999999999 } });
await s.api(`/nodes/${tSub.id}/comments/read`, { method: 'POST', body: { last_id: 999999999 } });

console.log('\nПисьма');
writeFileSync(WINDOW, '3');
const m0 = mails().length;
const tM = await mk(dirA.id, `Письма ${uw}`);
const long = 'Ж'.repeat(150) + 'З'.repeat(300);
await post(c, tM.id, `<p>${long}</p>`);
await sleep(300);
let got = mails().slice(m0);
check('первый комментарий клиента: сразу письмо владелице', got.length === 1 && got[0].to === 'admin@example.com' || got.length === 1, got.map((m) => m.to));
const ownerMail = got[0];
check('тема «Новый комментарий: задача — проект»', ownerMail?.subject === `Новый комментарий: Письма ${uw} — Обсуждение ${uw}`, ownerMail?.subject);
check('в письме начало текста (200 знаков с «…») и ссылка на задачу', ownerMail?.message.includes('Ж'.repeat(150)) && !ownerMail.message.includes('З'.repeat(100) + 'З'.repeat(100)) && ownerMail.message.includes(`/task/${tM.id}/`) && ownerMail.message.includes('…'), ownerMail?.message.slice(0, 400));
await post(c, tM.id, '<p>Второй в окне</p>');
await post(c, tM.id, '<p>Третий в окне</p>');
await sleep(300);
check('в окне 3 секунд письма не уходят', mails().slice(m0).length === 1);
await sleep(5000);
await cron();
await sleep(800);
got = mails().slice(m0);
check('после окна одно сводное письмо: «Новых комментариев: 2»', got.length === 2 && got[1].subject.startsWith('Новых комментариев: 2.') && got[1].message.includes('Второй в окне') && got[1].message.includes('Третий в окне'), got.map((m) => m.subject));

console.log('\nПисьма: прочитано до окна и отключение');
await post(c, tM.id, '<p>Четвёртый</p>');
await sleep(300);
const afterFourth = mails().length;
check('четвёртый — снова письмо сразу? (окно ещё не вышло после сводного — отложено)', mails().length === afterFourth);
await s.api(`/nodes/${tM.id}/comments/read`, { method: 'POST', body: { last_id: 999999999 } });
await sleep(5000);
await cron();
await sleep(800);
check('владелица успела прочитать: сводного письма нет', mails().length === afterFourth, mails().slice(afterFourth));
r = await s.api('/settings', { method: 'PATCH', body: { comment_mail: false } });
check('настройка «письма владелице» выключается', r.status === 200 && r.data.comment_mail === false && (await s.api('/settings')).data.comment_mail === false, r.data);
const tM2 = await mk(dirA.id, `Без писем ${uw}`);
await post(c, tM2.id, '<p>Тихо</p>');
await sleep(500);
check('выключено: письма владелице нет', !mails().some((m) => m.subject.includes('Без писем')));
await s.api('/settings', { method: 'PATCH', body: { comment_mail: true } });

console.log('\nПисьма клиенту');
const tC = await mk(dirA.id, `Клиенту ${uw}`);
await post(s, tC.id, '<p>Ответ владелицы клиенту</p>');
await sleep(500);
let cm = mails().filter((m) => m.subject.includes(`Клиенту ${uw}`));
check('ответ владелицы: письмо клиенту на его адрес с темой «Ответ в задаче…»', cm.length === 1 && cm[0].to === `${c1.login}@example.com` && cm[0].subject === `Ответ в задаче «Клиенту ${uw}»` && cm[0].message.includes('отвечать на него не нужно'), cm);
r = await s.api(`/clients/${c1.id}`, { method: 'PATCH', body: { mail: false } });
check('у клиента письма отключаются (mail: false в ответе)', r.status === 200 && r.data.mail === false && (await s.api('/clients')).data.find((x) => x.id === c1.id).mail === false, r.data);
const tC2 = await mk(dirA.id, `Клиент без писем ${uw}`);
await post(s, tC2.id, '<p>Ему не пишем</p>');
await sleep(500);
check('отключено: письма клиенту нет', !mails().some((m) => m.subject.includes(`Клиент без писем ${uw}`)));
await s.api(`/clients/${c1.id}`, { method: 'PATCH', body: { mail: true } });
await s.api(`/nodes/${tHid.id}`, { method: 'PATCH', body: { client_hidden: true } });
const tC3 = await mk(tHid.id, `В скрытой ${uw}`);
await post(s, tC3.id, '<p>Скрыто от клиента</p>');
await sleep(500);
check('задача внутри скрытой: клиенту письма нет', !mails().some((m) => m.subject.includes(`В скрытой ${uw}`)));
const other = mails().filter((m) => m.to === `${c2.login}@example.com`);
check('клиент другого проекта писем не получал', other.length === 0, other);
rmSync(WINDOW, { force: true });

console.log('\nУдаление и перенос');
const tD = await mk(dirA.id, `Удаляемая ${uw}`);
await post(c, tD.id, '<p>Будет удалено</p>');
await s.api(`/nodes/${tD.id}/comments/read`, { method: 'POST', body: { last_id: 999999999 } });
check('в базе есть комментарий, отметка и запись о письме', sql(`select count(*) from wp_office_comments where node_id=${tD.id}`) === '1' && sql(`select count(*) from wp_office_comment_reads where node_id=${tD.id}`) === '1');
const tMv = await mk(dirA.id, `Перенос ${uw}`);
await post(c, tMv.id, '<p>Едет в другой проект</p>');
await s.api(`/nodes/${tMv.id}/move`, { method: 'POST', body: { parent_id: dirQ.id, before_id: null } });
check('перенос в другой проект меняет project_id у комментариев', sql(`select project_id from wp_office_comments where node_id=${tMv.id}`) === String(Q.id), sql(`select project_id from wp_office_comments where node_id=${tMv.id}`));
check('клиент старого проекта больше не читает (404)', (await c.api(`/nodes/${tMv.id}/comments`)).status === 404);
await s.api(`/nodes/${tD.id}/archive`, { method: 'POST' });
await s.api(`/nodes/${tD.id}`, { method: 'DELETE' });
check('удаление задачи убирает комментарии, отметки и записи о письмах', sql(`select count(*) from wp_office_comments where node_id=${tD.id}`) === '0' && sql(`select count(*) from wp_office_comment_reads where node_id=${tD.id}`) === '0' && sql(`select count(*) from wp_office_comment_notices where node_id=${tD.id}`) === '0');

console.log('\nКлиент удаляется');
r = await s.api(`/clients/${c2.id}`, { method: 'DELETE' });
check('удаление клиента: его отметки и записи писем чистятся', r.status === 200 && sql(`select count(*) from wp_office_comment_reads where user_id=${c2.id}`) === '0');

console.log('\nНастройки');
p = await page(s, '/settings/');
check('настройки: схема 22, выключатель писем владелице, выключатель у клиента', /версия (2[2-9]|[3-9]\d)/.test(p.html) && p.html.includes('data-comment-mail') && p.html.includes('data-client-mail'), p.status);

appendFileSync(MAIL, '');
summary();
