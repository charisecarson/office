import { mount } from './dom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Editor } from '@tiptap/core';
import { createExtensions } from '../src/js/editor/schema.js';

const make = (content = '') => new Editor({ element: mount(), extensions: createExtensions({ light: true }), content });
const names = (ed) => Object.keys(ed.schema.nodes);

test('облегчённый набор: нет таблиц, картинок, промтов, блоков, заголовков, цитат, кода и линии', () => {
  const have = names(make());
  for (const gone of ['table', 'image', 'prompt', 'details', 'heading', 'blockquote', 'codeBlock', 'horizontalRule']) assert.ok(!have.includes(gone), gone);
  for (const kept of ['paragraph', 'bulletList', 'orderedList', 'listItem', 'taskList', 'taskItem']) assert.ok(have.includes(kept), kept);
  assert.ok('highlight' in make().schema.marks && 'link' in make().schema.marks && 'bold' in make().schema.marks);
});

test('чужая разметка сводится к абзацам: заголовок, таблица и картинка не сохраняются как есть', () => {
  const ed = make('<h2>Заголовок</h2><table><tr><td>ячейка</td></tr></table><p>Текст <img src="/file/1-a/x.png"></p>');
  const html = ed.getHTML();
  assert.doesNotMatch(html, /<h2|<table|<img/);
  assert.match(html, /Заголовок/);
});

test('пункты с галочками читаются из сохранённого HTML и пишутся обратно', () => {
  const ed = make('<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>Сделано</p></li><li data-type="taskItem" data-checked="false"><p>Нет</p></li></ul>');
  const items = [];
  ed.state.doc.descendants((n) => { if (n.type.name === 'taskItem') items.push(n.attrs.checked); });
  assert.deepEqual(items, [true, false]);
  assert.match(ed.getHTML(), /data-checked="true"/);
  assert.match(ed.getMarkdown(), /- \[x\] Сделано/);
});

test('пустой редактор: пустой документ, без завершающего абзаца после списка', () => {
  const ed = make('<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Один</p></li></ul>');
  assert.equal(ed.state.doc.lastChild.type.name, 'taskList');
  assert.ok(make('').isEmpty);
});
