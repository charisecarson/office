import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMarkdown, buildPayload } from '../src/js/markdown/parse.js';

const EXAMPLE = [
  '<!-- office-export v1 -->',
  '# Проект: Сайт стоматологии',
  '',
  '## Направление: Вёрстка',
  '',
  '### Задача: Главная страница [В работе]',
  '',
  '#### Чек-лист: Блоки',
  '- [x] Шапка',
  '- [ ] Форма записи → заметка «Поля формы»',
  '',
  '#### Задача: Адаптив шапки [Пауза]',
  '',
  '#### Заметка: Поля формы [закреп]',
  'Имя, телефон, удобное время.',
  '',
  '```prompt title="Проверка вёрстки"',
  'Проверь разметку формы на доступность.',
  '```',
  '',
  '### Задача: Страница контактов [В работе] [срочное]',
  '',
  '### Задача: Страница услуг',
  '',
  '## Сводная',
  '',
  '### Карточка: Доступы к хостингу [данные]',
  'Панель: https://example.com/panel',
].join('\n');

const names = (list) => list.map((n) => n.title);

test('пример из ТЗ, 8.3: структура, статусы, метки, ссылка и закреп', () => {
  const { root, errors, warnings, counts } = parseMarkdown(EXAMPLE, { depth: 0 });
  assert.deepEqual(errors, []);
  assert.equal(root.children.length, 1);
  const dir = root.children[0];
  assert.equal(dir.title, 'Вёрстка');
  assert.equal(dir.depth, 1);
  assert.deepEqual(names(dir.children), ['Главная страница', 'Страница контактов', 'Страница услуг']);

  const main = dir.children[0];
  assert.equal(main.status, 'in_progress');
  assert.equal(main.flag, 'none');
  assert.deepEqual(names(main.children), ['Адаптив шапки']);
  assert.equal(main.children[0].status, 'paused');
  assert.equal(main.children[0].depth, 3);

  assert.equal(main.checklists.length, 1);
  assert.equal(main.checklists[0].title, 'Блоки');
  assert.deepEqual(main.checklists[0].items.map((i) => [i.text, i.done, i.noteTitle]), [['Шапка', true, null], ['Форма записи', false, 'Поля формы']]);
  assert.equal(main.checklists[0].items[1].linked, true);

  assert.equal(main.notes.length, 1);
  assert.equal(main.notes[0].title, 'Поля формы');
  assert.equal(main.notes[0].pinned, true);
  assert.equal(main.notes[0].md, 'Имя, телефон, удобное время.\n\n```prompt title="Проверка вёрстки"\nПроверь разметку формы на доступность.\n```');

  const contacts = dir.children[1];
  assert.equal(contacts.status, 'in_progress');
  assert.equal(contacts.flag, 'urgent');
  assert.equal(dir.children[2].status, 'none');

  assert.equal(counts.directions, 1);
  assert.equal(counts.tasks, 4);
  assert.equal(counts.notes, 1);
  assert.equal(counts.items, 2);
  assert.deepEqual(warnings, []);
  assert.equal(counts.cards, 1);
  assert.deepEqual(root.cards.map((c) => [c.title, c.type, c.md]), [['Доступы к хостингу', 'data', 'Панель: https://example.com/panel']]);
});

test('метка идёт и первой, и вторыми скобками; «Без статуса» принимается', () => {
  const { root } = parseMarkdown('## Н\n### Задача: А [важное]\n### Задача: Б [Без статуса] [срочное]\n### Задача: В [срочное] [Готово]', { depth: 0 });
  const [a, b, c] = root.children[0].children;
  assert.deepEqual([a.status, a.flag], ['none', 'important']);
  assert.deepEqual([b.status, b.flag], ['none', 'urgent']);
  assert.deepEqual([c.status, c.flag], ['done', 'urgent']);
});

test('закреплённая задача: слово «закреплено» в скобках в любом месте, в данных для сервера', () => {
  const { root, warnings } = parseMarkdown('## Н\n### Задача: А [закреплено]\n### Задача: Б [В работе] [срочное] [закреплено]\n### Задача: В [закреплено] [Готово]\n### Задача: Г', { depth: 0 });
  const [a, b, c, d] = root.children[0].children;
  assert.deepEqual([a.title, a.pinned, a.status], ['А', true, 'none']);
  assert.deepEqual([b.title, b.pinned, b.status, b.flag], ['Б', true, 'in_progress', 'urgent']);
  assert.deepEqual([c.pinned, c.status], [true, 'done']);
  assert.equal(d.pinned, false);
  assert.deepEqual(warnings, []);
  const { content } = buildPayload(root, { depth: 0 });
  assert.deepEqual(content.children[0].children.map((t) => t.pinned), [true, true, true, false]);
});

test('нераспознанный статус: «Без статуса» и предупреждение', () => {
  const { root, warnings } = parseMarkdown('## Н\n### Задача: Сверстать [Скоро]', { depth: 0 });
  const task = root.children[0].children[0];
  assert.equal(task.title, 'Сверстать');
  assert.equal(task.status, 'none');
  assert.ok(warnings.some((w) => /Скоро/.test(w.text)));
});

test('экранированные скобки остаются в названии', () => {
  const { root, warnings } = parseMarkdown('## Н\n### Задача: Правки \\[v2\\] и \\\\ [Пауза]', { depth: 0 });
  const task = root.children[0].children[0];
  assert.equal(task.title, 'Правки [v2] и \\');
  assert.equal(task.status, 'paused');
  assert.deepEqual(warnings, []);
});

test('заголовок без ключевого слова трактуется по глубине места назначения', () => {
  let r = parseMarkdown('## Этап\n### Шаг\n#### Деталь', { depth: 0 });
  assert.deepEqual(r.errors, []);
  assert.equal(r.root.children[0].depth, 1);
  assert.equal(r.root.children[0].children[0].depth, 2);
  assert.equal(r.root.children[0].children[0].children[0].depth, 3);

  r = parseMarkdown('### Шаг\n#### Деталь', { depth: 1 });
  assert.equal(r.root.children[0].depth, 2);
  assert.equal(r.root.children[0].children[0].depth, 3);

  r = parseMarkdown('### Раз\n### Два', { depth: 2 });
  assert.deepEqual(names(r.root.children), ['Раз', 'Два']);
  assert.equal(r.root.children[0].depth, 3);
});

test('внутри заметки заголовок без ключевого слова — часть текста, с ключевым — конец заметки', () => {
  const { root } = parseMarkdown('### Задача: А\n#### Заметка: Н\nтекст\n#### Подзаголовок\nещё\n#### Задача: Б', { depth: 1 });
  const task = root.children[0];
  assert.equal(task.notes[0].md, 'текст\n#### Подзаголовок\nещё');
  assert.deepEqual(names(task.children), ['Б']);
});

test('экранированный заголовок с ключевым словом остаётся текстом заметки', () => {
  const { root, errors } = parseMarkdown('### Задача: А\n#### Заметка: Н\n\\### Задача: не задача\nконец', { depth: 1 });
  assert.deepEqual(errors, []);
  assert.equal(root.children.length, 1);
  assert.equal(root.children[0].children.length, 0);
  assert.equal(root.children[0].notes[0].md, '\\### Задача: не задача\nконец');
});

test('заголовки внутри ограждённых блоков не структурны', () => {
  const { root } = parseMarkdown('### Задача: А\n#### Заметка: Н\n```\n### Задача: внутри блока\n```\nпосле', { depth: 1 });
  assert.equal(root.children.length, 1);
  assert.equal(root.children[0].children.length, 0);
  assert.match(root.children[0].notes[0].md, /### Задача: внутри блока/);
});

test('свободный текст под задачей — заметка без заголовка, пункты без заголовка — чек-лист по умолчанию', () => {
  const { root } = parseMarkdown('### Задача: А\nОписание в одну строку.\n- [ ] первое\n- [x] второе\n\nещё текст', { depth: 1 });
  const task = root.children[0];
  assert.equal(task.notes.length, 1);
  assert.equal(task.notes[0].title, null);
  assert.equal(task.notes[0].md, 'Описание в одну строку.\n\nещё текст');
  assert.equal(task.checklists[0].title, 'Чек-лист');
  assert.deepEqual(task.checklists[0].items.map((i) => [i.text, i.done]), [['первое', false], ['второе', true]]);
});

test('пункты и текст прямо в месте назначения-задаче', () => {
  const { root, warnings } = parseMarkdown('Вот список:\n\n- [ ] один\n- [ ] два', { depth: 2 });
  assert.equal(root.checklists.length, 1);
  assert.equal(root.checklists[0].items.length, 2);
  assert.equal(root.notes.length, 1, 'вступление чата тоже становится заметкой задачи');
  assert.equal(warnings.length, 0);
});

test('текст вне заголовков в проекте пропускается с предупреждением', () => {
  const { root, warnings } = parseMarkdown('Конечно! Вот план.\n\n## Направление: А', { depth: 0 });
  assert.equal(root.notes.length, 0);
  assert.ok(warnings.some((w) => /пропущен/.test(w.text)));
});

test('заметки проекта: «## Заметка» под заголовком проекта; закреп у них отбрасывается', () => {
  const { root, warnings } = parseMarkdown('# Проект: П\n\n## Заметка: Доступы [закреп]\nлогин\n\n## Направление: Общее', { depth: 0 });
  assert.equal(root.notes.length, 1);
  assert.equal(root.notes[0].pinned, false);
  assert.equal(root.children.length, 1);
  assert.ok(warnings.some((w) => /не закрепляются/.test(w.text)));
});

test('проверка места назначения: задача прямо в проекте, направление в задаче, проект не вставляется', () => {
  let r = parseMarkdown('### Задача: А', { depth: 0 });
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0].text, /направление/i);

  r = parseMarkdown('## Направление: Н', { depth: 2 });
  assert.equal(r.errors.length, 1);

  r = parseMarkdown('# Проект: П\n## Направление: Н', { depth: 1 });
  assert.ok(r.errors.some((e) => /Проект вставить нельзя/.test(e.text)));

  r = parseMarkdown('#### Чек-лист: Х\n- [ ] а', { depth: 1 });
  assert.equal(r.errors.length, 1);

  r = parseMarkdown('## Заметка: Х\nтекст', { depth: 1 });
  assert.equal(r.errors.length, 1);
});

test('заголовок направления в направлении — обёртка: задачи уходят в место назначения', () => {
  const { root, errors } = parseMarkdown('## Направление: Вёрстка\n### Задача: А\n### Задача: Б', { depth: 1 });
  assert.deepEqual(errors, []);
  assert.deepEqual(names(root.children), ['А', 'Б']);
  assert.equal(root.children[0].depth, 2);
});

test('задача из экспорта задачи вставляется подзадачей', () => {
  const { root } = parseMarkdown('### Задача: Вложенная [В работе]\n#### Чек-лист: Х\n- [ ] а', { depth: 2 });
  assert.equal(root.children[0].depth, 3);
  assert.equal(root.children[0].status, 'in_progress');
  assert.equal(root.children[0].checklists[0].items.length, 1);
});

test('у направления нет статуса, заметок и текста', () => {
  const { root, warnings } = parseMarkdown('## Направление: Н [В работе]\nтекст', { depth: 0 });
  assert.equal(root.children[0].title, 'Н');
  assert.ok(warnings.length >= 2);
});

test('ссылка пункта на заметку не найдена: остаётся текстом', () => {
  const { root, warnings } = parseMarkdown('### Задача: А\n#### Чек-лист: Х\n- [ ] Форма → заметка «Нет такой»', { depth: 1 });
  const item = root.children[0].checklists[0].items[0];
  assert.equal(item.noteTitle, null);
  assert.equal(item.text, 'Форма → заметка «Нет такой»');
  assert.ok(warnings.some((w) => /не найдена/.test(w.text)));
});

test('ссылка на уже существующую заметку места назначения', () => {
  const { root, warnings } = parseMarkdown('#### Чек-лист: Х\n- [ ] Форма → заметка «Поля»', { depth: 2, existingNotes: ['Поля'] });
  assert.equal(root.checklists[0].items[0].noteTitle, 'Поля');
  assert.deepEqual(warnings, []);
});

test('обёртка из блока кода снимается, вступление не нужно', () => {
  const wrapped = '```markdown\n<!-- office-export v1 -->\n## Направление: Н\n### Задача: А\n```';
  const { root, warnings, errors } = parseMarkdown(wrapped, { depth: 0 });
  assert.deepEqual(errors, []);
  assert.equal(root.children[0].children[0].title, 'А');
  assert.ok(warnings.some((w) => /обёртка/i.test(w.text)));
});

test('другая версия формата — предупреждение', () => {
  const { warnings } = parseMarkdown('<!-- office-export v2 -->\n## Н', { depth: 0 });
  assert.ok(warnings.some((w) => /v2/.test(w.text)));
});

test('пустая заметка и строки вне формата в чек-листе пропускаются с предупреждением', () => {
  const { root, warnings } = parseMarkdown('### Задача: А\n#### Заметка: Пустая\n\n#### Чек-лист: Х\n- [ ] ок\nпросто строка\n- обычный пункт', { depth: 1 });
  assert.equal(root.children[0].notes.length, 0);
  assert.equal(root.children[0].checklists[0].items.length, 1);
  assert.equal(warnings.filter((w) => /строка пропущена/.test(w.text)).length, 2);
  assert.ok(warnings.some((w) => /пустая/.test(w.text)));
});

test('изображения не из файлов приложения — предупреждение', () => {
  const { warnings } = parseMarkdown('### Задача: А\n#### Заметка: Н\n![](https://evil.example/x.png)\n![](/file/1-0123456789abcdef0123456789abcdef/a.png)', { depth: 1 });
  assert.equal(warnings.filter((w) => /не из файлов/.test(w.text)).length, 1);
});

test('пустое название и слишком большой разбор дают ошибки', () => {
  const { errors } = parseMarkdown('## Направление: ', { depth: 0 });
  assert.equal(errors.length, 1);
});

test('глубокая вложенность: узлы ниже шестого уровня не теряют родителя', () => {
  const lines = ['## Н', '### Задача: 1', '#### Задача: 2', '##### Задача: 3', '###### Задача: 4', '###### Заметка: у четвёртой', 'текст'];
  const { root, errors } = parseMarkdown(lines.join('\n'), { depth: 0 });
  assert.deepEqual(errors, []);
  const four = root.children[0].children[0].children[0].children[0].children[0];
  assert.equal(four.title, '4');
  assert.equal(four.notes.length, 1);
});

const WALL = [
  '# Проект: П',
  '',
  '## Сводная',
  '',
  '### Карточка: Доступы [данные]',
  'Панель: https://example.com/panel',
  '',
  '#### Подзаголовок внутри карточки',
  'текст',
  '',
  '### Карточка: Сайт заказчика [ссылка]',
  '',
  '### Карточка: Иван, технолог [контакт]',
  'Телефон: +7 900 000-00-00',
  '',
  '### Карточка: Проверка вёрстки [промт]',
  '```prompt title="Проверка"',
  'Проверь разметку.',
  '```',
  '',
  '### Карточка: Без типа',
  'просто текст',
  '',
  '### Карточка: Страница [черновик]',
  'скобки остаются в названии',
].join('\n');

test('сводная: карточки с типами, тело, пустое тело, подзаголовок внутри — часть текста', () => {
  const { root, errors, warnings, counts } = parseMarkdown(WALL, { depth: 0 });
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
  assert.deepEqual(root.cards.map((c) => [c.title, c.type]), [
    ['Доступы', 'data'],
    ['Сайт заказчика', 'link'],
    ['Иван, технолог', 'contact'],
    ['Проверка вёрстки', 'prompt'],
    ['Без типа', 'data'],
    ['Страница [черновик]', 'data'],
  ]);
  assert.equal(root.cards[0].md, 'Панель: https://example.com/panel\n\n#### Подзаголовок внутри карточки\nтекст');
  assert.equal(root.cards[1].md, '');
  assert.match(root.cards[3].md, /^```prompt title="Проверка"\nПроверь разметку\.\n```$/);
  assert.equal(counts.cards, 6);
  assert.equal(root.children.length, 0);
});

test('сводная: тип в скобках без учёта регистра, «промпт» читается как промт', () => {
  const { root } = parseMarkdown('## Сводная\n### Карточка: А [Промпт]\nтекст\n### Карточка: Б [КОНТАКТ]', { depth: 0 });
  assert.deepEqual(root.cards.map((c) => c.type), ['prompt', 'contact']);
});

test('сводная вне проекта пропускается с одним предупреждением', () => {
  for (const depth of [1, 2]) {
    const { root, warnings, errors, counts } = parseMarkdown('### Задача: А\n## Сводная\n### Карточка: К\nтекст\n### Карточка: К2', { depth });
    assert.deepEqual(errors, []);
    assert.equal(root.cards.length, 0);
    assert.equal(counts.cards, 0);
    assert.equal(warnings.filter((w) => /Информация относится к проекту/.test(w.text)).length, 1);
  }
});

test('карточка вне раздела «Сводная» создаётся с предупреждением; без названия — ошибка', () => {
  let r = parseMarkdown('### Карточка: Одна\nтекст', { depth: 0 });
  assert.deepEqual(r.errors, []);
  assert.equal(r.root.cards.length, 1);
  assert.ok(r.warnings.some((w) => /вне раздела/.test(w.text)));
  r = parseMarkdown('## Сводная\n### Карточка:\nтекст\n### Карточка: [данные]', { depth: 0 });
  assert.equal(r.errors.length, 2);
  assert.ok(r.errors.every((e) => /нет названия/.test(e.text)));
});

test('в разделе «Сводная» только карточки; следующий раздел закрывает сводную', () => {
  let r = parseMarkdown('## Сводная\n### Заметка: Н\nтекст\n### Задача: З', { depth: 0 });
  assert.equal(r.errors.filter((e) => /только карточки/.test(e.text)).length, 2);

  r = parseMarkdown('## Сводная\n### Карточка: К\nтекст\n## Заметка: Заметка проекта\nтело\n## Направление: Н', { depth: 0 });
  assert.deepEqual(r.errors, []);
  assert.equal(r.root.cards.length, 1);
  assert.equal(r.root.cards[0].md, 'текст');
  assert.deepEqual(r.root.notes.map((n) => n.title), ['Заметка проекта']);
  assert.deepEqual(names(r.root.children), ['Н']);
});

test('экранированная строка с ключевым словом остаётся текстом карточки; текст под «Сводная» пропускается', () => {
  const r = parseMarkdown('## Сводная\nВведение чата\n### Карточка: К\n\\### Задача: не задача\nконец', { depth: 0 });
  assert.deepEqual(r.errors, []);
  assert.equal(r.root.cards[0].md, '\\### Задача: не задача\nконец');
  assert.ok(r.warnings.some((w) => /Текст под заголовком «Информация»/.test(w.text)));
});

test('лимит карточек за один импорт', () => {
  const text = Array.from({ length: 201 }, (_, i) => `### Карточка: К${i}`).join('\n');
  const { errors } = parseMarkdown(`## Сводная\n${text}`, { depth: 0 });
  assert.ok(errors.some((e) => /не больше 200 карточек/.test(e.text)));
});

test('buildPayload: карточки сводной с типом; пустое тело не переводится', () => {
  const { root } = parseMarkdown(WALL, { depth: 0 });
  const calls = [];
  const payload = buildPayload(root, 7, (md) => {
    calls.push(md);
    return { html: `<p>${md}</p>`, md };
  });
  assert.equal(payload.content.cards.length, 6);
  assert.deepEqual(payload.content.cards[1], { title: 'Сайт заказчика', type: 'link', html: '', md: '' });
  assert.equal(payload.content.cards[0].type, 'data');
  assert.equal(calls.length, 5);
  const none = buildPayload(parseMarkdown('## Направление: Н', { depth: 0 }).root, 7, () => ({ html: '', md: '' }));
  assert.equal('cards' in none.content, false);
});

test('buildPayload: заметки через переданный перевод в HTML, статус только у задач', () => {
  const { root } = parseMarkdown('## Н\n### Задача: А [Готово]\n#### Заметка: Н1 [закреп]\nтекст\n#### Чек-лист: Л\n- [x] п', { depth: 0 });
  const payload = buildPayload(root, 7, (md) => ({ html: `<p>${md}</p>`, md }));
  assert.equal(payload.destination_id, 7);
  const dir = payload.content.children[0];
  assert.equal('status' in dir, false);
  const task = dir.children[0];
  assert.equal(task.status, 'done');
  assert.deepEqual(task.notes, [{ title: 'Н1', pinned: true, html: '<p>текст</p>', md: 'текст' }]);
  assert.deepEqual(task.checklists, [{ title: 'Л', items: [{ text: 'п', done: true, note_title: null }] }]);
});

test('слова «Пост», «Информация» и «→ пост» понимаются наравне со старыми', () => {
  const md = '# Проект: П\n\n## Информация\n### Карточка: К [данные]\nтекст\n\n## Направление: Н\n### Задача: З\n#### Пост: Поля формы [закреп]\nтекст\n#### Чек-лист: Х\n- [ ] Форма → пост «Поля формы»';
  const { root, errors } = parseMarkdown(md);
  assert.equal(errors.length, 0);
  assert.equal(root.cards.length, 1);
  const task = root.children[0].children[0];
  assert.equal(task.notes[0].title, 'Поля формы');
  assert.equal(task.notes[0].pinned, true);
  assert.equal(task.checklists[0].items[0].linked, true);
});

test('несвязанная ссылка остаётся текстом с тем словом, которое написали', () => {
  const { root, warnings } = parseMarkdown('### Задача: А\n#### Чек-лист: Х\n- [ ] Форма → пост «Нет такого»');
  assert.equal(root.children[0].checklists[0].items[0].text, 'Форма → пост «Нет такого»');
  assert.ok(warnings.some((w) => /пост «Нет такого» в этой задаче не найден,/.test(w.text)));
});

test('доска промтов: вид, отметки, текст с заголовками и кодом', () => {
  const md = [
    '### Задача: Лендинги',
    '',
    '#### Промт: Базовый [общий]',
    'Сделай лендинг.',
    '',
    '# Роль',
    '```html',
    '#### Пост: не заголовок',
    '```',
    '\\#### Пост: экранированный заголовок',
    '',
    '#### Промт: КПТ, тревога [запущен]',
    'Женщина, 33–36 лет.',
    '',
    '#### Промпт: Гламур [частный] [улучшен]',
    '',
    '#### Промт: На улучшение [дополнительный]',
    'Доведи до уровня студии.',
    '',
    '#### Пост: Итог',
    'Текст поста.',
  ].join('\n');
  const { root, errors, warnings, counts } = parseMarkdown(md, { depth: 1 });
  assert.deepEqual(errors, []);
  const task = root.children[0];
  assert.equal(counts.prompts, 4);
  assert.deepEqual(task.prompts.map((p) => [p.title, p.kind, p.used, p.improved]), [
    ['Базовый', 'common', false, false],
    ['КПТ, тревога', 'private', true, false],
    ['Гламур', 'private', true, true],
    ['На улучшение', 'extra', false, false],
  ]);
  assert.equal(task.prompts[0].text, 'Сделай лендинг.\n\n# Роль\n```html\n#### Пост: не заголовок\n```\n#### Пост: экранированный заголовок');
  assert.equal(task.notes.length, 1);
  assert.ok(warnings.some((w) => w.text.includes('«Гламур» нет текста')));

  const payload = buildPayload(root, 5, (text) => ({ html: `<p>${text}</p>`, md: text }));
  assert.deepEqual(payload.content.children[0].prompts[1], { title: 'КПТ, тревога', kind: 'private', text: 'Женщина, 33–36 лет.', used: true, improved: false });
  assert.equal('prompts' in payload.content, false);
});

test('доска промтов: только у задачи, название обязательно', () => {
  const inProject = parseMarkdown('## Направление: А\n\n### Промт: Мимо\nтекст', { depth: 0 });
  assert.ok(inProject.errors.some((e) => e.text.includes('Доска промтов есть только у задач')));
  const noTitle = parseMarkdown('#### Промт: [общий]\nтекст', { depth: 2 });
  assert.ok(noTitle.errors.some((e) => e.text.includes('нет названия')));
  const direct = parseMarkdown('#### Промт: Прямо в задачу\nтекст', { depth: 2 });
  assert.deepEqual(direct.errors, []);
  assert.equal(direct.root.prompts[0].kind, 'private');
});

test('чек-лист проекта: место назначения — проект, у направления нельзя', () => {
  let r = parseMarkdown('## Чек-лист: Запуск\n- [x] Домен\n- [ ] Метрика', { depth: 0 });
  assert.equal(r.errors.length, 0);
  assert.equal(r.root.checklists.length, 1);
  assert.equal(r.root.checklists[0].title, 'Запуск');
  assert.deepEqual(r.root.checklists[0].items.map((i) => [i.text, i.done]), [['Домен', true], ['Метрика', false]]);
  assert.equal(r.counts.checklists, 1);
  assert.equal(r.counts.items, 2);

  r = parseMarkdown('# Проект: П\n\n## Чек-лист: Запуск\n- [ ] Домен', { depth: 0 });
  assert.equal(r.errors.length, 0);
  assert.equal(r.root.checklists.length, 1);

  r = parseMarkdown('### Чек-лист: Х\n- [ ] а', { depth: 1 });
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0].text, /направления чек-листов нет/);
});

test('чек-лист проекта: ссылка на пост остаётся текстом, даже если пост того же проекта есть', () => {
  const { root, warnings } = parseMarkdown('## Пост: Поля\nтекст\n\n## Чек-лист: Х\n- [ ] Форма → пост «Поля»', { depth: 0 });
  const item = root.checklists[0].items[0];
  assert.equal(item.noteTitle, null);
  assert.equal(item.text, 'Форма → пост «Поля»');
  assert.equal(warnings.length, 1);
});
