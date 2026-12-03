import './dom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { noteFromMarkdown, disposeConverter } from '../src/js/editor/convert.js';

test.after(() => disposeConverter());

test('абзац, список, таблица, промт и сворачиваемый блок из Markdown в HTML', () => {
  const md = [
    'Абзац с **жирным** и [ссылкой](https://example.com).',
    '',
    '- один',
    '- два',
    '',
    '| Поле | Тип |',
    '| --- | --- |',
    '| Имя | текст |',
    '',
    '```prompt title="Проверка вёрстки"',
    'Проверь разметку.',
    '  Отступ.',
    '```',
    '',
    '<details>',
    '<summary>Заголовок</summary>',
    '',
    'Скрытый текст',
    '',
    '</details>',
  ].join('\n');
  const { html, md: out } = noteFromMarkdown(md);
  assert.match(html, /<strong>жирным<\/strong>/);
  assert.match(html, /<a href="https:\/\/example.com"/);
  assert.match(html, /<ul>/);
  assert.match(html, /<table[ >]/);
  assert.match(html, /<div data-title="Проверка вёрстки" data-type="prompt"><pre>Проверь разметку.\n  Отступ.<\/pre><\/div>/);
  assert.match(html, /<details>/);
  assert.match(html, /<summary>Заголовок<\/summary>/);
  const again = noteFromMarkdown(out);
  assert.equal(again.html, html, 'повторный разбор канонического Markdown даёт тот же HTML');
});

test('заголовки приводятся к h2–h4, в блоке кода не меняются', () => {
  const { html } = noteFromMarkdown('# Один\n\n##### Пять\n\n```\n# не заголовок\n```');
  assert.match(html, /<h2>Один<\/h2>/);
  assert.match(html, /<h4>Пять<\/h4>/);
  assert.match(html, /# не заголовок/);
});

test('экранированный заголовок с ключевым словом остаётся абзацем (экранирует его при экспорте сервер)', () => {
  const { html } = noteFromMarkdown('\\### Задача: не задача');
  assert.match(html, /<p>### Задача: не задача<\/p>/);
});

test('разметка вне белого списка не проходит', () => {
  const { html } = noteFromMarkdown('<script>alert(1)</script>\n\n<iframe src="x"></iframe>\n\nтекст');
  assert.doesNotMatch(html, /script|iframe/);
});

test('список с галочками: Markdown → HTML → Markdown, отметки сохраняются', () => {
  const md = '- [x] Купить домен\n- [ ] Настроить почту\n  - [x] Вложенный пункт';
  const { html, md: out } = noteFromMarkdown(md);
  assert.match(html, /<ul data-type="taskList"><li data-type="taskItem" data-checked="true">/);
  assert.match(html, /<li data-type="taskItem" data-checked="false"><label><input type="checkbox"><span><\/span><\/label><div><p>Настроить почту<\/p><ul data-type="taskList"><li data-type="taskItem" data-checked="true"/);
  assert.equal(out.trim(), md);
  assert.equal(noteFromMarkdown(out).html, html, 'повторный разбор даёт тот же HTML');
});

test('таблица: выравнивание столбца переживает Markdown, объединение не ломает выгрузку', () => {
  const { html, md } = noteFromMarkdown('| a | b |\n| :-: | --: |\n| 1 | 2 |');
  assert.match(html, /<th data-align="center"><p>a<\/p><\/th><th data-align="right"><p>b<\/p><\/th>/);
  assert.match(md, /\| :-+: \| -+: \|/);
  assert.doesNotMatch(html, /style="text-align/, 'выравнивание не пишется в style');
});
