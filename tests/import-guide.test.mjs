import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { importGuide, WALL_COLORS, WALL_LIMITS, GP_LIMITS } from '../src/js/import-guide.js';
import { parseMarkdown } from '../src/js/markdown/parse.js';

const FIELDS = [
  { id: 'fkind1', name: 'Тип', type: 'select', filter: true, card: true, options: [{ id: 'va001', name: 'Сайт', color: 'pj-1' }, { id: 'vb002', name: 'Блог, статьи', color: 'sky' }] },
  { id: 'ftags1', name: 'Темы', type: 'tags', filter: true, card: false, options: [{ id: 'vc003', name: 'А, Б', color: 'red' }, { id: 'vd004', name: 'В', color: 'ink-3' }] },
  { id: 'ftext1', name: 'Кратко', type: 'text', filter: false, card: true, options: [] },
  { id: 'flong1', name: 'Текст', type: 'long', filter: false, card: false, options: [] },
  { id: 'flink1', name: 'Ссылка', type: 'link', filter: false, card: false, options: [] },
  { id: 'fdate1', name: 'Дата', type: 'date', filter: false, card: false, options: [] },
  { id: 'fnum01', name: 'Число', type: 'number', filter: false, card: false, options: [] },
  { id: 'fchk01', name: 'Готово', type: 'check', filter: false, card: false, options: [] },
];

test('образец задач разбирается без ошибок и предупреждений', () => {
  const g = importGuide('tasks');
  const r = parseMarkdown(g.sample, { depth: 0 });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
  assert.ok(r.counts.tasks >= 3 && r.counts.notes >= 1 && r.counts.cards === 1, JSON.stringify(r.counts));
});

const INTRO = [
  'Подготовь файл для импорта в мой онлайн-офис.',
  'Порядок работы:',
  '1. Используй только мои материалы и ответы в этом чате, ничего не выдумывай.',
  '2. Если данных не хватает, сначала задай уточняющие вопросы (не больше пяти за раз) и дождись ответов.',
  '3. Когда данных достаточно, выдай только файл: один блок кода Markdown, без пояснений до и после него.',
  '4. Если я попрошу исправить, выдай файл целиком заново.',
  '5. Содержимое пиши на языке моих материалов, ключи и формат соблюдай строго как ниже.',
];
const ABOUT = {
  'goal-path': 'В файле: цели с записями результата, общий путь из этапов и шагов, заметки и теги. Разложи мои материалы по этой структуре.',
  wall: 'В файле: карточки с полями',
  tasks: 'В файле: направления с задачами и подзадачами',
  task: 'В файле: одна задача с подзадачами (со статусами и метками) и постами. Она добавится внутрь выбранной мной задачи. Разложи мои материалы по этой структуре.',
};

test('промпт входит с образцом, начинается согласованной вводной и не называет страницу', () => {
  for (const kind of ['goal-path', 'wall', 'tasks', 'task']) {
    const g = importGuide(kind, { fields: kind === 'wall' ? FIELDS : undefined });
    assert.ok(g.prompt.includes(g.sample.trimEnd()), kind);
    const [head, ...rest] = g.prompt.split('\n');
    assert.ok(head.startsWith(`${INTRO[0]} ${ABOUT[kind]}`), `${kind}: ${head}`);
    assert.equal(rest[1], INTRO[1]);
    INTRO.slice(2).forEach((l, i) => assert.equal(rest[2 + i], l, kind));
    assert.ok(g.prompt.includes('Формат файла:') && g.prompt.includes('Правила:') && g.prompt.includes('Пределы:'));
    assert.doesNotMatch(g.prompt, /для импорта на странице|Ты помогаешь/);
    assert.match(g.filename, /^obrazec-.*\.md$/);
  }
  assert.ok(importGuide('wall', { fields: FIELDS }).prompt.includes('Заполни карточки по моим материалам.'));
  assert.equal(importGuide('dev-sample'), null);
});

test('образец задачи разбирается внутри задачи без ошибок и предупреждений', () => {
  const g = importGuide('task');
  const r = parseMarkdown(g.sample, { depth: 2 });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
  assert.ok(r.counts.tasks === 3 && r.counts.notes >= 1 && r.counts.cards === 0 && r.counts.directions === 0, JSON.stringify(r.counts));
  assert.equal(parseMarkdown(g.sample, { depth: 3 }).errors.length, 0);
});

test('промпт «Пути к цели» называет пределы из констант', () => {
  const p = importGuide('goal-path').prompt;
  for (const n of ['10', '30', '400', '1500']) assert.ok(p.includes(n), n);
});

test('второй «Путь к цели»: тот же формат, образец назван по своей странице', () => {
  const one = importGuide('goal-path');
  const two = importGuide('goal-path-2');
  assert.ok(!one.prompt.includes('Путь к цели 2') && two.prompt.includes('- cfg.tab: Путь к цели 2'));
  assert.ok(two.sample.startsWith('# Путь к цели 2:') && two.sample.includes('- cfg.tab: Путь к цели 2'));
  assert.equal(two.filename, 'obrazec-goal-path-2.md');
  assert.equal(two.sample.replaceAll('Путь к цели 2', 'Путь к цели'), one.sample);
  assert.ok(two.prompt.includes(two.sample.trimEnd()));
});

test('«Стена»: образец и промпт строятся по текущим полям, две карточки', () => {
  const g = importGuide('wall', { fields: FIELDS });
  assert.equal((g.sample.match(/^## Карточка:/gm) ?? []).length, 2);
  assert.equal((g.sample.match(/^## Поле:/gm) ?? []).length, FIELDS.length);
  assert.ok(g.sample.includes('- Тип: Сайт') && g.sample.includes('- Темы: А\\, Б, В'));
  for (const o of FIELDS.flatMap((f) => f.options)) assert.ok(g.prompt.includes(`«${o.name}»`), o.name);
  assert.ok(g.prompt.includes('фильтром слева') && g.prompt.includes('Длинный текст'));
  assert.ok(importGuide('wall', { fields: [] }).sample.includes('## Поле: Статус'));
  assert.equal(importGuide('wall-2', { fields: FIELDS }).sample, g.sample);
  assert.ok(WALL_COLORS.length === 14);
});

const php = spawnSync('php', ['-v']);

test('образцы «Пути к цели» и «Стены» проходят разбор и очистку на сервере (tools/import-guide-unit.php)', { skip: php.error ? 'php не установлен' : false }, () => {
  const wallSample = importGuide('wall', { fields: FIELDS }).sample;
  const demoSample = importGuide('wall', { fields: [] }).sample;
  const r = spawnSync('php', ['tools/import-guide-unit.php'], {
    encoding: 'utf8',
    env: { ...process.env, GUIDE_GOAL: importGuide('goal-path').sample, GUIDE_WALL: wallSample, GUIDE_WALL_DEMO: demoSample, GUIDE_LIMITS: JSON.stringify({ wall: WALL_LIMITS, gp: GP_LIMITS }) },
  });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
