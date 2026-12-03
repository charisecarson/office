import './dom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Editor } from '@tiptap/core';
import { createExtensions } from '../src/js/editor/schema.js';
import { mount } from './dom.mjs';

function make(content, contentType) {
  return new Editor({
    element: mount(),
    extensions: createExtensions(),
    content,
    contentType,
  });
}

function html(editor) {
  return editor.getHTML();
}

function roundtrip(sourceHtml) {
  const a = make(sourceHtml);
  const md = a.getMarkdown();
  const b = make(md, 'markdown');
  const result = { md, first: html(a), second: html(b) };
  a.destroy();
  b.destroy();
  return result;
}

function same(sourceHtml, expectMd) {
  const r = roundtrip(sourceHtml);
  if (expectMd !== undefined) assert.equal(r.md, expectMd);
  assert.equal(r.second, r.first, `HTML после обратного разбора отличается.\nMD:\n${r.md}`);
  return r;
}

test('заголовки, абзацы, строчное форматирование', () => {
  same('<h2>Один</h2><h3>Два</h3><h4>Три</h4><p>Текст <strong>жирный</strong> <em>курсив</em> <s>зачёркнутый</s> <mark>выделенный</mark> <code>код</code></p>');
});

test('списки, цитата, линия', () => {
  same('<ul><li><p>а</p></li><li><p>б</p></li></ul><ol><li><p>раз</p></li><li><p>два</p></li></ol><blockquote><p>цитата</p></blockquote><hr><p>после</p>');
});

test('вложенный список', () => {
  same('<ul><li><p>а</p><ul><li><p>вложенный</p></li></ul></li><li><p>б</p></li></ul>');
});

test('ссылка и изображение', () => {
  same('<p><a href="https://example.com/x?a=1">ссылка</a></p><img src="/file/12-0123456789abcdef0123456789abcdef/a.png" alt="Схема">');
});

test('блок кода', () => {
  same('<pre><code>строка 1\n  строка 2</code></pre>');
});

test('таблица', () => {
  const r = same('<table><tbody><tr><th><p>Поле</p></th><th><p>Тип</p></th></tr><tr><td><p>Имя</p></td><td><p>текст</p></td></tr></tbody></table>');
  assert.match(r.md, /\| Поле \| Тип\s+\|/);
});

test('таблица со строчным форматированием в ячейке', () => {
  same('<table><tbody><tr><th><p>A</p></th><th><p>B</p></th></tr><tr><td><p><strong>x</strong></p></td><td><p><a href="https://e.com">y</a></p></td></tr></tbody></table>');
});

test('сворачиваемый блок', () => {
  const r = same('<details><summary>Заголовок</summary><div data-type="detailsContent"><p>Скрытый текст</p><ul><li><p>пункт</p></li></ul></div></details>');
  assert.match(r.md, /^<details>\n<summary>Заголовок<\/summary>/);
});

test('сворачиваемый блок во вложении', () => {
  same('<details><summary>Внешний</summary><div data-type="detailsContent"><details><summary>Внутренний</summary><div data-type="detailsContent"><p>текст</p></div></details></div></details>');
});

test('блок промта с заголовком', () => {
  const r = same('<div data-type="prompt" data-title="Проверка вёрстки"><pre>Проверь разметку.\n  Отступ сохраняется.\n\nПустая строка выше.</pre></div>');
  assert.equal(r.md, '```prompt title="Проверка вёрстки"\nПроверь разметку.\n  Отступ сохраняется.\n\nПустая строка выше.\n```');
});

test('блок промта без заголовка и с кавычками в заголовке', () => {
  same('<div data-type="prompt"><pre>просто текст</pre></div>');
  same('<div data-type="prompt" data-title="Он сказал &quot;да&quot;"><pre>x</pre></div>');
});

test('промт внутри сворачиваемого блока и рядом с абзацами', () => {
  same('<p>до</p><details><summary>S</summary><div data-type="detailsContent"><div data-type="prompt" data-title="P"><pre>a\nb</pre></div></div></details><p>после</p>');
});

test('промт не превращается в блок кода и обратно', () => {
  const a = make('```js\nconst a = 1;\n```\n\n```prompt title="T"\nтекст\n```', 'markdown');
  const out = html(a);
  a.destroy();
  assert.match(out, /<pre><code class="language-js">/);
  assert.match(out, /<div data-title="T" data-type="prompt"><pre>/);
});

test('документ из ТЗ, раздел 8.3', () => {
  const md = 'Имя, телефон, удобное время.\n\n```prompt title="Проверка вёрстки"\nПроверь разметку формы на доступность.\n```';
  const a = make(md, 'markdown');
  assert.equal(a.getMarkdown(), md);
  a.destroy();
});

test('разметка, которой нет в белом списке, не появляется', () => {
  const a = make('<p>a</p><script>alert(1)</script><iframe src="x"></iframe><p style="color:red">b</p>');
  const out = html(a);
  a.destroy();
  assert.doesNotMatch(out, /script|iframe|style=/);
});

test('ячейка таблицы держит несколько абзацев и списки (шаг 7), но не заголовки и не вложенные таблицы', () => {
  const a = make('<table><tbody><tr><th><p>A</p><p>второй</p></th><td><ul><li><p>x</p></li></ul></td></tr></tbody></table>');
  const out = html(a);
  a.destroy();
  assert.match(out, /<th><p>A<\/p><p>второй<\/p><\/th><td><ul><li><p>x<\/p><\/li><\/ul><\/td>/);
});

test('узел промта с интерфейсом правки даёт ту же разметку и Markdown', () => {
  const source = '<div data-type="prompt" data-title="Проверка"><pre>Строка 1\n  Строка 2</pre></div>';
  const a = new Editor({ element: mount(), extensions: createExtensions({ nodeViews: true }), content: source });
  const b = make(source);
  assert.equal(a.getHTML(), b.getHTML());
  assert.equal(a.getMarkdown(), b.getMarkdown());
  assert.ok(a.options.element.querySelector('.prompt__input'));
  a.destroy();
  b.destroy();
});
