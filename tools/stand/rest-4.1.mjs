// Сценарий живых запросов шага 4.1: экспорт и импорт Markdown.
// Запуск: node tools/stand/rest-4.1.mjs (стенд поднят через tools/stand/up.sh)
import '../../tests/dom.mjs';
import { Session, BASE, check, summary } from './client.mjs';
import { parseMarkdown, buildPayload } from '../../src/js/markdown/parse.js';
import { noteFromMarkdown, disposeConverter } from '../../src/js/editor/convert.js';

const s = await new Session().login();
const stamp = Date.now();
const groups = (await s.api('/groups')).data;
const title = `Сайт стоматологии ${stamp}`;

const mk = async (parent_id, t, extra) => {
  const node = (await s.api('/nodes', { method: 'POST', body: { parent_id, title: t } })).data;
  if (extra) await s.api(`/nodes/${node.id}`, { method: 'PATCH', body: extra });
  return node;
};
const note = async (node_id, t, md, pinned = false) => {
  const c = noteFromMarkdown(md);
  const r = await s.api('/notes', { method: 'POST', body: { node_id, title: t, content_html: c.html, content_md: c.md } });
  if (pinned) await s.api(`/notes/${r.data.id}`, { method: 'PATCH', body: { is_pinned: true } });
  return r.data;
};
const exportOf = async (id, mode) => (await s.api(`/export/${id}?mode=${mode}`));
const counts = async (id) => {
  const tree = (await s.api(`/projects/${id}/tree`)).data;
  let n = 0;
  const walk = (list) => list.forEach((x) => { n += 1; walk(x.children ?? []); });
  walk(tree.directions ?? tree.children ?? []);
  return n;
};

console.log('\nПодготовка проекта');
const project = (await s.api('/projects', { method: 'POST', body: { title, group_id: groups[0].id } })).data;
const dirOne = project.directions[0].id;
await s.api(`/nodes/${dirOne}`, { method: 'PATCH', body: { title: 'Вёрстка' } });
const main = await mk(dirOne, 'Главная страница', { status: 'in_progress' });
const sub = await mk(main.id, 'Адаптив шапки', { status: 'paused' });
await mk(dirOne, 'Страница контактов [черновик]', { status: 'in_progress', flag: 'urgent' });
await mk(dirOne, 'Страница услуг', { flag: 'important' });
const old = await mk(dirOne, 'Старая страница', { status: 'done' });
await mk(project.id, 'Пустое');
await s.api(`/nodes/${old.id}/archive`, { method: 'POST' });

const fields = await note(main.id, 'Поля формы', 'Имя, телефон, удобное время.\n\n```prompt title="Проверка вёрстки"\nПроверь разметку формы на доступность.\n```', true);
await note(main.id, null, 'Заметка без заголовка.\n\n\\### Задача: не задача\n\n| Поле | Тип |\n| --- | --- |\n| Имя | текст |');
await note(sub.id, 'Для подзадачи [закреп]', 'текст подзадачи');
await note(project.id, 'Доступы', 'Логин и пароль лежат в менеджере паролей.');
const list = (await s.api('/checklists', { method: 'POST', body: { node_id: project.id, task_id: main.id } })).data;
const i1 = (await s.api('/checklist-items', { method: 'POST', body: { checklist_id: list.id, text: 'Шапка' } })).data;
await s.api(`/checklist-items/${i1.id}`, { method: 'PATCH', body: { done: true } });
const i2 = (await s.api('/checklist-items', { method: 'POST', body: { checklist_id: list.id, text: 'Форма записи' } })).data;
await s.api('/checklist-items', { method: 'POST', body: { checklist_id: list.id, text: 'Путь C:\\temp и стрелка → заметка «не ссылка»' } });
const defList = (await s.api('/checklists', { method: 'POST', body: { node_id: project.id, task_id: sub.id } })).data;
await s.api('/checklist-items', { method: 'POST', body: { checklist_id: defList.id, text: 'Пункт без названия списка' } });

console.log('\nЭкспорт');
let r = await exportOf(project.id, 'content');
check('«Проект»: 200', r.status === 200, r);
const content = r.data.markdown;
check('«Проект»: направления, задачи и подзадачи без статусов и меток', ['## Направление: Вёрстка', '### Задача: Страница контактов \\[черновик\\]\n', '### Задача: Главная страница\n', '#### Задача: Адаптив шапки\n', '### Задача: Страница услуг\n', '## Направление: Пустое'].every((t) => content.includes(t)) && !/\[(В работе|Пауза|срочное|важное)\]/.test(content), content);
check('«Проект»: чек-листов нет', !content.includes('Чек-лист') && r.data.counts.checklists === 0 && r.data.counts.items === 0, r.data.counts);
check('«Проект»: посты и заметки на месте', content.includes('## Пост: Доступы') && content.includes('#### Пост: Поля формы [закреп]') && r.data.counts.notes === 4, r.data.counts);
check('архивная задача не выгружена', !content.includes('Старая страница'));

r = await exportOf(project.id, 'full');
check('все данные: статусы, метки и чек-листы', r.status === 200 && ['### Задача: Страница контактов \\[черновик\\] [В работе] [срочное]', '### Задача: Главная страница [В работе]', '#### Задача: Адаптив шапки [Пауза]', '### Задача: Страница услуг [важное]', '#### Чек-лист:\n- [x] Шапка\n- [ ] Форма записи', '##### Чек-лист:\n- [ ] Пункт без названия списка'].every((t) => r.data.markdown.includes(t)), r.data.markdown);
check('все данные: счётчики', r.data.counts.nodes === 7 && r.data.counts.notes === 4 && r.data.counts.checklists === 2 && r.data.counts.items === 4, r.data.counts);
check('все данные: архивная задача не выгружена', !r.data.markdown.includes('Старая страница'));

r = await exportOf(project.id, 'full');
const full = r.data.markdown;
check('полностью: 200', r.status === 200, r);
check('полностью: заметка проекта сразу под заголовком проекта', full.includes(`# Проект: ${title}\n\n## Пост: Доступы\nЛогин и пароль лежат в менеджере паролей.\n\n## Направление: Вёрстка`), full);
check('полностью: пункт без ссылки на заметку (шаг 9.7)', full.includes('- [ ] Форма записи\n') && !full.includes('→ пост'), full);
check('полностью: закреп и промт', full.includes('#### Пост: Поля формы [закреп]\nИмя, телефон, удобное время.\n\n```prompt title="Проверка вёрстки"\nПроверь разметку формы на доступность.\n```'), full);
check('полностью: заметка без заголовка и экранирование заголовка с ключевым словом', full.includes('#### Пост:\nЗаметка без заголовка.\n\n\\### Задача: не задача'), full);
check('полностью: скобки в заголовке заметки экранированы', full.includes('##### Пост: Для подзадачи \\[закреп\\] [закреп]') || full.includes('##### Пост: Для подзадачи \\[закреп\\]'), full);
check('полностью: заметки и чек-листы идут перед подзадачами', full.indexOf('#### Пост: Поля формы') < full.indexOf('#### Задача: Адаптив шапки'));

r = await exportOf(main.id, 'full');
check('экспорт задачи начинается с её заголовка на своём уровне', r.data.markdown.startsWith('<!-- office-export v1 -->\n### Задача: Главная страница [В работе]\n'), r.data.markdown.slice(0, 120));
const taskText = r.data.markdown;
check('«Данные задачи»: подзадача со статусом, чек-лист, посты', ['#### Задача: Адаптив шапки [Пауза]', '#### Чек-лист:\n- [x] Шапка', '#### Пост: Поля формы [закреп]'].every((t) => taskText.includes(t)), taskText);
const intoTask = parseMarkdown(taskText, { depth: 2 });
check('«Данные задачи» вставляются внутрь другой задачи без ошибок', intoTask.errors.length === 0 && intoTask.counts.tasks === 2 && intoTask.counts.notes >= 3, [intoTask.errors, intoTask.counts]);
r = await exportOf(dirOne, 'content');
check('экспорт направления', r.data.markdown.startsWith('<!-- office-export v1 -->\n## Направление: Вёрстка\n') && !r.data.markdown.includes('Проект:'), r.data.markdown.slice(0, 100));
r = await exportOf(sub.id, 'full');
check('экспорт подзадачи на уровне 4', r.data.markdown.startsWith('<!-- office-export v1 -->\n#### Задача: Адаптив шапки [Пауза]\n'), r.data.markdown.slice(0, 100));
r = await exportOf(project.id, 'bogus');
check('неизвестный режим → 400', r.status === 400, r);
r = await exportOf(old.id, 'full');
check('экспорт архивной задачи → 409', r.status === 409, r);
r = await exportOf(99999999, 'full');
check('экспорт несуществующего → 404', r.status === 404, r);
const guest = await fetch(`${s.rest}/export/${project.id}`);
check('гость не получает экспорт', guest.status === 401 || guest.status === 403, guest.status);
const guestImport = await fetch(`${s.rest}/import`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
check('гость не импортирует', guestImport.status === 401 || guestImport.status === 403, guestImport.status);

console.log('\nКруг: экспорт → разбор в браузерном модуле → импорт → экспорт');
const roundtrip = async (mode) => {
  const orig = (await exportOf(project.id, mode)).data.markdown;
  const copy = (await s.api('/projects', { method: 'POST', body: { title, group_id: groups[0].id } })).data;
  const before = await counts(copy.id);
  const parsed = parseMarkdown(orig, { depth: 0 });
  check(`${mode}: разбор без ошибок`, parsed.errors.length === 0, parsed.errors);
  // «Общее», созданное вместе с проектом, мешает сравнению: проект-копия получает направления из текста
  await s.api(`/nodes/${copy.directions[0].id}/archive`, { method: 'POST' });
  const payload = buildPayload(parsed.root, copy.id, noteFromMarkdown);
  const res = await s.api('/import', { method: 'POST', body: payload });
  check(`${mode}: импорт 201`, res.status === 201, res);
  const again = (await exportOf(copy.id, mode)).data.markdown;
  // Чек-листы в импорт не входят (шаг 9.7): в копии их нет.
  const expected = orig.replace(/^#{2,6} Чек-лист:[^\n]*\n(?:- \[.\] [^\n]*\n)*\n/gm, '');
  check(`${mode}: чек-листы ${mode === 'full' ? 'пропущены с предупреждением' : 'в файле не выгружались'}`, parsed.warnings.filter((w) => /не импортируется/.test(w.text)).length === (mode === 'full' ? 2 : 0), parsed.warnings);
  check(`${mode}: повторный экспорт совпадает с исходным без чек-листов`, again === expected, again === expected ? '' : { expected, again });
  check(`${mode}: до импорта в копии было ${before} узла`, before === 1);
  return { copy, res };
};
const rtContent = await roundtrip('content');
check('«Проект»: создано 2 направления, 4 задачи (с подзадачей) и 4 поста', rtContent.res.data.created.directions === 2 && rtContent.res.data.created.tasks === 4 && rtContent.res.data.created.notes === 4, rtContent.res.data);
const rtFull = await roundtrip('full');
check('все данные: создано 4 поста', rtFull.res.data.created.notes === 4, rtFull.res.data);
const copyTree = (await s.api(`/projects/${rtFull.copy.id}/tree`)).data;
const copyMain = copyTree.directions.flatMap((d) => d.children).find((t) => t.title === 'Главная страница');
const copyNotes = (await s.api(`/nodes/${copyMain.id}/notes`)).data;
check('заметка закреплена после импорта', copyNotes.some((n) => n.title === 'Поля формы' && n.pinned));
check('импортированные заметки скрыты от клиентов (№ 236)', copyNotes.length > 0 && copyNotes.every((n) => n.client_visible === false), copyNotes.map((n) => n.client_visible));
check('разделов чек-листа в копии нет', (await s.api(`/projects/${rtFull.copy.id}/checklists`)).data.length === 0);
check('статус и метка перенесены', copyMain.status === 'in_progress' && copyTree.directions.flatMap((d) => d.children).find((t) => t.title === 'Страница контактов [черновик]')?.flag === 'urgent');

console.log('\nИмпорт: места назначения и проверки');
const impDir = (await mk(project.id, 'Куда импортируем')).id;
const taskDest = await mk(impDir, 'Задача-приёмник');
const existing = await note(taskDest.id, 'Старая заметка', 'уже была');
const pay = (content, id) => ({ destination_id: id, content });
const task = (t, extra = {}) => ({ title: t, status: 'none', flag: 'none', notes: [], checklists: [], children: [], ...extra });

let before = await counts(project.id);
r = await s.api('/import', { method: 'POST', body: pay({ children: [task('Новая задача', { status: 'done', flag: 'important' }), task('Вторая')] }, impDir) });
check('задачи в направление: 201', r.status === 201 && r.data.created.tasks === 2, r);
check('счётчик узлов вырос на 2', (await counts(project.id)) === before + 2);
const posList = (await s.api(`/projects/${project.id}/tree`)).data.directions.find((d) => d.id === impDir).children.map((c) => c.title);
check('новые задачи в конце после существующих', posList.join('|') === 'Задача-приёмник|Новая задача|Вторая', posList);

r = await s.api('/import', { method: 'POST', body: pay({
  notes: [{ title: 'Новая', pinned: true, html: '<p>текст</p><script>alert(1)</script><img src="https://evil.example/x.png">', md: 'текст' }, { title: null, html: '<p> </p><script></script>', md: '' }],
  checklists: [{ title: 'Л', items: [
    { text: 'на старую', done: false, note_title: 'Старая заметка' },
    { text: 'на новую', done: true, note_title: 'Новая' },
    { text: 'без заметки', done: false, note_title: 'Нет такой' },
  ] }],
  children: [task('Подзадача', { notes: [{ title: 'Внутри', html: '<p>x</p>', md: 'x' }] })],
}, taskDest.id) });
check('в задачу: заметки и подзадача, чек-лист пропущен', r.status === 201 && r.data.created.notes === 2 && r.data.created.tasks === 1 && r.data.created.checklists === 0 && r.data.created.items === 0, r);
check('пустая после очистки заметка пропущена и посчитана', r.data.skipped === 1, r.data);
const dn = (await s.api(`/nodes/${taskDest.id}/notes`)).data;
const fresh = dn.find((n) => n.title === 'Новая');
check('HTML очищен на сервере', fresh && !/script|evil|<img/.test(fresh.html) && fresh.pinned === true, fresh);
check('разделов у проекта после импорта в задачу не прибавилось', (await s.api(`/projects/${project.id}/checklists`)).data.length === 2);

before = await counts(project.id);
const bad = async (name, body, code = 400) => {
  const res = await s.api('/import', { method: 'POST', body });
  check(`${name} → ${code}`, res.status === code, res);
  check(`${name}: ничего не создано`, (await counts(project.id)) === before);
};
await bad('заметка у направления', pay({ notes: [{ title: 'X', html: '<p>x</p>' }] }, impDir));
await bad('неверный статус', pay({ children: [task('A'), task('Б', { status: 'бред' })] }, impDir));
await bad('пустое название', pay({ children: [task('A'), task('   ')] }, impDir));
await bad('слишком длинное название', pay({ children: [task('x'.repeat(300))] }, impDir));
await bad('неверная структура', pay({ children: 'нет' }, impDir));
await bad('вторая заметка слишком большая откатывает первую', pay({ children: [task('Первая', { notes: [{ title: 'ok', html: '<p>ok</p>' }] }), task('Вторая', { notes: [{ title: 'big', html: '<p>' + 'x'.repeat(1000001) + '</p>' }] })] }, impDir));
await bad('архивированное место', pay({ children: [task('A')] }, old.id), 409);
await bad('несуществующее место', pay({ children: [task('A')] }, 99999999), 404);
const many = Array.from({ length: 1001 }, (_, i) => task(`t${i}`));
await bad('больше 1000 узлов', pay({ children: many }, impDir));
let deep = task('глубина');
for (let i = 0; i < 40; i += 1) deep = task(`г${i}`, { children: [deep] });
await bad('глубина больше 32', pay({ children: [deep] }, impDir));
await bad('нет content', { destination_id: impDir }, 400);

console.log('\nГлубокое дерево: уровни глубже шестого');
const chain = [];
let parent = (await mk(project.id, 'Глубина')).id;
for (let d = 2; d <= 8; d += 1) {
  const n = await mk(parent, `Уровень ${d}`);
  chain.push(n);
  parent = n.id;
}
await s.api('/notes', { method: 'POST', body: { node_id: chain[2].id, title: 'Не теряется', content_html: '<p>x</p>', content_md: 'x' } });
r = await exportOf(chain[0].id, 'full');
check('узлы глубже шестого выводятся на шестом уровне с путём', r.data.markdown.includes('###### Задача: Уровень 5 / Уровень 6') && r.data.markdown.includes('###### Задача: Уровень 5 / Уровень 6 / Уровень 7'), r.data.markdown);
check('заголовков глубже шестого нет', !/^#{7,}/m.test(r.data.markdown));
const deepParsed = parseMarkdown(r.data.markdown, { depth: 1 });
check('глубокая выгрузка разбирается без ошибок', deepParsed.errors.length === 0, deepParsed.errors);

disposeConverter();
summary();
