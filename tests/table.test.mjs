import './dom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { TableMap } from '@tiptap/pm/tables';
import { createExtensions } from '../src/js/editor/schema.js';
import { mergeWith, splitVertical, splitHorizontal, inHeaderRow } from '../src/js/editor/table.js';

const GRID = '<table><tbody><tr><th><p>A</p></th><th><p>B</p></th><th><p>C</p></th></tr>'
  + '<tr><td><p>1</p></td><td><p>2</p></td><td><p>3</p></td></tr>'
  + '<tr><td><p>4</p></td><td><p>5</p></td><td><p>6</p></td></tr></tbody></table>';

function make(html = GRID) {
  return new Editor({ element: document.createElement('div'), extensions: createExtensions(), content: html });
}

// Курсор в ячейку с текстом text.
function into(ed, text) {
  let at = null;
  ed.state.doc.descendants((node, pos) => {
    if (at === null && node.isText && node.text === text) at = pos;
  });
  assert.notEqual(at, null, `нет ячейки «${text}»`);
  ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, at)));
}

function run(ed, command) {
  return command(ed.state, ed.view.dispatch);
}

function table(ed) {
  let found = null;
  ed.state.doc.descendants((node) => {
    if (!found && node.type.name === 'table') found = node;
  });
  return found;
}

function grid(ed) {
  const t = table(ed);
  const map = TableMap.get(t);
  assert.equal(map.problems ?? null, null, 'таблица без дыр и наложений');
  return t;
}

test('объединить с правой: содержимое абзацами, colspan 2', () => {
  const ed = make();
  into(ed, '1');
  assert.ok(run(ed, mergeWith('right')));
  assert.match(ed.getHTML(), /<td colspan="2"><p>1<\/p><p>2<\/p><\/td><td><p>3<\/p><\/td>/);
  grid(ed);
  into(ed, '3');
  assert.equal(run(ed, mergeWith('right')), false, 'у крайней правой соседа нет');
  ed.destroy();
});

test('объединить с нижней: rowspan 2, пустая ячейка текст не добавляет', () => {
  const ed = make(GRID.replace('<p>5</p>', '<p></p>'));
  into(ed, '2');
  assert.ok(run(ed, mergeWith('down')));
  assert.match(ed.getHTML(), /<td rowspan="2"><p>2<\/p><\/td>/);
  grid(ed);
  into(ed, '1');
  assert.equal(run(ed, mergeWith('right')), false, 'соседняя справа выше: нельзя');
  ed.destroy();
});

test('разделить по вертикали: новый столбец, соседи по столбцу растягиваются', () => {
  const ed = make();
  into(ed, '2');
  assert.ok(run(ed, splitVertical()));
  const html = ed.getHTML();
  assert.match(html, /<th colspan="2"><p>B<\/p><\/th>/);
  assert.match(html, /<td><p>2<\/p><\/td><td><p><\/p><\/td><td><p>3<\/p><\/td>/);
  assert.match(html, /<td colspan="2"><p>5<\/p><\/td>/);
  assert.equal(TableMap.get(grid(ed)).width, 4);
  ed.destroy();
});

test('разделить по горизонтали: новая строка, соседи по строке растягиваются', () => {
  const ed = make();
  into(ed, '2');
  assert.ok(run(ed, splitHorizontal()));
  const html = ed.getHTML();
  assert.match(html, /<td rowspan="2"><p>1<\/p><\/td><td><p>2<\/p><\/td><td rowspan="2"><p>3<\/p><\/td><\/tr><tr><td><p><\/p><\/td><\/tr>/);
  assert.equal(TableMap.get(grid(ed)).height, 4);
  ed.destroy();
});

test('объединённую ячейку разделение делит обратно', () => {
  const ed = make();
  into(ed, '1');
  run(ed, mergeWith('right'));
  run(ed, splitVertical());
  grid(ed);
  assert.match(ed.getHTML(), /<td><p>1<\/p><p>2<\/p><\/td><td><p><\/p><\/td><td><p>3<\/p><\/td>/);
  into(ed, '4');
  run(ed, mergeWith('down'));
  assert.doesNotMatch(ed.getHTML(), /<p>4<\/p><p>/, 'в объединении по столбцу с «1, 2» нет соседа той же ширины, кроме ячейки ниже');
  ed.destroy();
});

test('объединение вниз и разделение по горизонтали в середине столбца', () => {
  const ed = make();
  into(ed, '3');
  run(ed, mergeWith('down'));
  assert.match(ed.getHTML(), /<td rowspan="2"><p>3<\/p><p>6<\/p><\/td>/);
  run(ed, splitHorizontal());
  const t = grid(ed);
  assert.equal(TableMap.get(t).height, 3);
  assert.match(ed.getHTML(), /<td><p>4<\/p><\/td><td><p>5<\/p><\/td><td><p><\/p><\/td>/);
  ed.destroy();
});

test('строка заголовков, свойства ячейки в data-атрибутах', () => {
  const ed = make();
  into(ed, '1');
  assert.equal(inHeaderRow(ed.state), true);
  ed.chain().toggleHeaderRow().run();
  assert.equal(inHeaderRow(ed.state), false);
  assert.doesNotMatch(ed.getHTML(), /<th/);
  into(ed, '1');
  ed.chain().setCellAttribute('align', 'center').setCellAttribute('background', 'green').run();
  assert.match(ed.getHTML(), /<td data-align="center" data-bg="green"><p>1<\/p><\/td>/);
  ed.chain().setCellAttribute('background', 'url(x)').run();
  assert.match(ed.getHTML(), /<td data-align="center"><p>1<\/p><\/td>/, 'значение не из набора не выводится');
  ed.destroy();
});

test('выравнивание и фон: чужие значения при разборе отбрасываются, text-align из Word читается', () => {
  const ed = make('<table><tbody><tr><td data-bg="javascript:x" data-align="justify" style="background:url(//e.x)"><p>a</p></td><td style="text-align: right"><p>b</p></td></tr></tbody></table>');
  const html = ed.getHTML();
  assert.match(html, /<td><p>a<\/p><\/td><td data-align="right"><p>b<\/p><\/td>/);
  assert.doesNotMatch(html, /url|javascript|justify|background/);
  ed.destroy();
});

test('список в ячейке: включается внутри ячейки, переживает сохранение и загрузку', () => {
  const ed = make();
  into(ed, '5');
  assert.ok(ed.chain().toggleBulletList().run());
  assert.equal(ed.isActive('table'), true);
  assert.equal(ed.isActive('bulletList'), true);
  const saved = ed.getHTML();
  assert.match(saved, /<td><ul><li><p>5<\/p><\/li><\/ul><\/td>/);
  const md = ed.getMarkdown();
  const again = make(saved);
  assert.equal(again.getHTML(), saved);
  into(again, '5');
  assert.equal(again.isActive('bulletList'), true);
  assert.ok(again.chain().toggleOrderedList().run());
  assert.match(again.getHTML(), /<td><ol><li><p>5<\/p><\/li><\/ol><\/td>/);
  assert.ok(again.chain().toggleOrderedList().run());
  assert.match(again.getHTML(), /<td><p>5<\/p><\/td>/);
  assert.equal(typeof md, 'string');
  assert.equal((saved.match(/<table/g) || []).length, 1);
  ed.destroy();
  again.destroy();
});
