import { window, mount } from './dom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Editor } from '@tiptap/core';
import { TableMap } from '@tiptap/pm/tables';
import { createExtensions } from '../src/js/editor/schema.js';
import { noteFromMarkdown, disposeConverter } from '../src/js/editor/convert.js';
import { cleanHtml, MAX_SPAN } from '../src/js/editor/clean.js';
import { parseMarkdown, LIMITS } from '../src/js/markdown/parse.js';

test.after(() => disposeConverter());

// Независимая проверка безопасности и устойчивости редактора и разбора Markdown (ревью шагов «Редактор» и «Таблицы»).

function make(content = '', options = {}) {
  return new Editor({ element: mount(), extensions: createExtensions(options), content });
}

function paste(ed, html, text = '') {
  const event = new window.Event('paste', { bubbles: true, cancelable: true });
  event.clipboardData = { getData: (type) => (type === 'text/html' ? html : type === 'text/plain' || type === 'Text' ? text : ''), files: [], types: [] };
  ed.view.dom.dispatchEvent(event);
}

function widths(ed) {
  const out = [];
  ed.state.doc.descendants((node) => {
    if (node.type.name === 'table') out.push(TableMap.get(node).width);
  });
  return out;
}

const timed = (fn) => {
  const t = Date.now();
  const value = fn();
  return { value, ms: Date.now() - t };
};

test('схема: colspan и rowspan не больше 99, лишнее срезается при разборе HTML', () => {
  const ed = make('<table><tbody><tr><td colspan="400000" rowspan="400000"><p>x</p></td></tr></tbody></table>');
  const html = ed.getHTML();
  assert.match(html, /colspan="99"/);
  assert.match(html, /rowspan="99"/);
  assert.equal(widths(ed)[0], MAX_SPAN);
  const bad = make('<table><tbody><tr><td colspan="-5" rowspan="abc"><p>x</p></td></tr></tbody></table>');
  assert.doesNotMatch(bad.getHTML(), /colspan|rowspan/);
  ed.destroy();
  bad.destroy();
});

test('вставка ячейки без таблицы с огромным colspan: быстро и в пределах колонок', () => {
  const ed = make();
  const { ms } = timed(() => paste(ed, '<td colspan="400000">x</td>'));
  assert.ok(ms < 1500, `вставка заняла ${ms} мс`);
  assert.deepEqual(widths(ed).map((w) => w <= 50), [true]);
  assert.match(ed.getText(), /x/);
  ed.destroy();
});

test('вставка строк и секций без таблицы: оборачиваются в таблицу, текст не теряется', () => {
  for (const orphan of ['<tr><td>a</td><td>b</td></tr>', '<tbody><tr><td>a</td><td>b</td></tr></tbody>', '<td>a</td><td>b</td>']) {
    const ed = make();
    const { ms } = timed(() => paste(ed, orphan));
    assert.ok(ms < 1500, `${orphan}: ${ms} мс`);
    assert.equal(widths(ed).length, 1, orphan);
    assert.match(ed.getText(), /a/);
    assert.match(ed.getText(), /b/);
    ed.destroy();
  }
});

test('вставка заголовочной ячейки без таблицы с огромным colspan: в пределах колонок', () => {
  const ed = make();
  const { ms } = timed(() => paste(ed, '<th colspan="900000">a</th>'));
  assert.ok(ms < 1500, `${ms} мс`);
  assert.ok(widths(ed)[0] <= 50);
  ed.destroy();
});

test('импорт Markdown: HTML-таблица с огромным colspan и rowspan режется (до 50 колонок, как при вставке) и не вешает вкладку', () => {
  const { value, ms } = timed(() => noteFromMarkdown('<table><tr><td colspan="9999999" rowspan="9999999">x</td></tr></table>'));
  assert.ok(ms < 2000, `импорт занял ${ms} мс`);
  assert.match(value.html, /colspan="50"/);
  assert.doesNotMatch(value.html, /colspan="\d{3,}"|rowspan="\d{2,}"/);
});

test('импорт Markdown: таблица из ячеек с colspan 99 и rowspan 99 приводится к пределам вставки, а не съедает память', () => {
  const wide = timed(() => noteFromMarkdown(`<table><tr>${'<td colspan="99">x</td>'.repeat(2500)}</tr></table>`));
  assert.ok(wide.ms < 3000, `${wide.ms} мс`);
  assert.ok(wide.value.html.length < 100000);
  const rows = `<tr>${'<td colspan="99" rowspan="99">x</td>'.repeat(50)}</tr>`;
  const grid = timed(() => noteFromMarkdown(`<table>${rows.repeat(50)}</table>`));
  assert.ok(grid.ms < 3000, `${grid.ms} мс`);
  const open = timed(() => noteFromMarkdown('<table '.repeat(60000)));
  assert.ok(open.ms < 3000, `${open.ms} мс`);
});

test('импорт Markdown: обычная HTML-таблица и таблица в блоке кода остаются как были', () => {
  const md = 'до\n\n```\n<table><tr><td colspan="9">код</td></tr></table>\n```\n\n<table><tr><th>a</th><th colspan="1">b</th></tr><tr><td>1</td><td>2</td></tr></table>\n\nпосле';
  const { html } = noteFromMarkdown(md);
  assert.match(html, /<pre><code>&lt;table&gt;&lt;tr&gt;&lt;td colspan="9"&gt;код/);
  assert.match(html, /<th><p>a<\/p><\/th><th><p>b<\/p><\/th>/);
  assert.match(html, /<td><p>1<\/p><\/td><td><p>2<\/p><\/td>/);
  assert.match(html, /<p>после<\/p>/);
  const merged = noteFromMarkdown('<table><tr><td colspan="2">x</td></tr><tr><td>1</td><td>2</td></tr></table>').html;
  assert.match(merged, /<td colspan="2"><p>x<\/p><\/td>/);
});

test('режим кода: colspan больше 99 убирается очисткой, как на сервере', () => {
  const { html } = cleanHtml('<table><tbody><tr><td colspan="100"><p>x</p></td><td colspan="99"><p>y</p></td></tr></tbody></table>');
  assert.doesNotMatch(html, /colspan="100"/);
  assert.match(html, /colspan="99"/);
});

test('разбор Markdown: заголовок с длинным хвостом пробелов не вешает предпросмотр', () => {
  const spaces = ' '.repeat(80000);
  for (const source of [`# a${spaces}b`, `### Пост: a${spaces}[`, `## Задача: a${spaces}[x`, `# a${'\t'.repeat(80000)}b`, '## Задача: t\n### Пост: p\n' + '!['.repeat(40000)]) {
    const { value, ms } = timed(() => parseMarkdown(source, { depth: 0 }));
    assert.ok(ms < 500, `${source.slice(0, 20)}…: ${ms} мс`);
    assert.ok(value);
  }
});

test('разбор Markdown: строка заголовка длиннее предела отклоняется с понятной ошибкой', () => {
  const title = 'я'.repeat(LIMITS.line + 1);
  const result = parseMarkdown(`## Задача: ${title}\nтекст`, { depth: 2 });
  assert.ok(result.errors.some((e) => /длиннее 10000 знаков/.test(e.text)));
  const ok = parseMarkdown('## Задача: Обычная [в работе]\n### Пост: Заметка [закреп]\nтекст', { depth: 2 });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.root.children[0].status, 'in_progress');
  assert.equal(ok.root.children[0].notes[0].pinned, true);
});

test('разбор Markdown: длинная строка текста внутри поста не считается заголовком и остаётся телом', () => {
  const body = `# ${'слово '.repeat(5000)}`;
  const result = parseMarkdown(`### Пост: P\n${body}`, { depth: 2 });
  assert.deepEqual(result.errors, []);
  assert.ok(result.root.notes[0].md.length > LIMITS.line);
});

test('разбор Markdown: HTML-таблица с объединением даёт предупреждение, простая таблица нет', () => {
  const merged = '### Пост: P\n<table><tr><td colspan="2">x</td></tr></table>';
  const warn = parseMarkdown(merged, { depth: 2 }).warnings;
  assert.ok(warn.some((w) => /Таблицы с объединением и цветом в Markdown упрощаются/.test(w.text)));
  const rowspan = parseMarkdown('### Пост: P\n<table><tr><td rowspan="2">x</td></tr></table>', { depth: 2 }).warnings;
  assert.equal(rowspan.length, 1);
  const plain = parseMarkdown('### Пост: P\n| a | b |\n| --- | --- |\n| 1 | 2 |', { depth: 2 }).warnings;
  assert.deepEqual(plain, []);
  const card = parseMarkdown('# Проект: X\n## Информация\n### Карточка: K [данные]\n<table><tr><th colspan="2">h</th></tr></table>', { depth: 0 }).warnings;
  assert.ok(card.some((w) => /карточке/.test(w.text) && /Таблицы с объединением и цветом в Markdown упрощаются/.test(w.text)));
});

test('облегчённый набор комментария: ни таблиц, ни картинок, ни промтов, ни блоков, ни галочек', () => {
  const ed = make('', { minimal: true });
  const names = Object.keys(ed.schema.nodes);
  for (const gone of ['table', 'tableRow', 'tableCell', 'tableHeader', 'image', 'prompt', 'details', 'taskList', 'taskItem', 'horizontalRule']) {
    assert.ok(!names.includes(gone), `в схеме комментария есть ${gone}`);
  }
  assert.ok(!Object.keys(ed.schema.marks).includes('highlight'));
  for (const kept of ['paragraph', 'heading', 'bulletList', 'orderedList', 'blockquote', 'codeBlock']) assert.ok(names.includes(kept), kept);
  ed.destroy();
});

test('комментарий клиента: вставленная таблица становится абзацами с текстом ячеек, картинка пропадает', () => {
  const ed = make('', { minimal: true });
  paste(ed, '<table><tbody><tr><th>Имя</th><th>Тип</th></tr><tr><td colspan="2" data-bg="red"><p>один</p><p>два</p></td></tr></tbody></table><p><img src="https://example.com/a.png"></p>');
  const html = ed.getHTML();
  assert.doesNotMatch(html, /<(table|td|th|tr|img)\b/);
  assert.deepEqual([...html.matchAll(/<p>([^<]*)<\/p>/g)].map((m) => m[1]).filter(Boolean), ['Имя', 'Тип', 'один два']);
  ed.destroy();
});

test('комментарий клиента: ячейка без таблицы и ячейки с огромным объединением тоже без таблиц', () => {
  const ed = make('', { minimal: true });
  paste(ed, '<td colspan="400000">x</td>');
  assert.doesNotMatch(ed.getHTML(), /<(table|td)\b/);
  assert.match(ed.getText(), /x/);
  ed.destroy();
});

test('комментарий: текст с табуляциями вставляется текстом, а не таблицей', () => {
  const ed = make('', { minimal: true });
  paste(ed, '', 'a\tb\nc\td');
  assert.doesNotMatch(ed.getHTML(), /<table/);
  ed.destroy();
});

test('пост: таблица, картинка из файлов, галочки, промт и сворачиваемый блок открываются как раньше', () => {
  const source = '<table><tbody><tr><th colspan="2"><p>Шапка</p></th></tr><tr><td><p>a</p></td><td rowspan="1"><p>b</p></td></tr></tbody></table>'
    + '<img src="/file/1-0123456789abcdef0123456789abcdef/a.png" alt="a"><ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>готово</p></li></ul>'
    + '<div data-type="prompt" data-title="П"><pre>текст</pre></div><details><summary>S</summary><div data-type="detailsContent"><p>T</p></div></details>';
  const ed = make(source);
  const out = ed.getHTML();
  assert.match(out, /<th colspan="2">/);
  assert.match(out, /<img src="\/file\/1-0123456789abcdef0123456789abcdef\/a.png"/);
  assert.match(out, /data-type="taskItem"[^>]*data-checked="true"/);
  assert.match(out, /data-type="prompt"/);
  assert.match(out, /<details>/);
  ed.destroy();
});

test('ссылка tel: сохраняется редактором (сервер её разрешает, ТЗ 7.4)', () => {
  const ed = make('<p><a href="tel:+79991234567">звонок</a> <a href="mailto:a@b.ru">почта</a></p>');
  assert.match(ed.getHTML(), /<a href="tel:\+79991234567">звонок<\/a>/);
  assert.match(ed.getHTML(), /mailto:a@b\.ru/);
  const c = make('<p><a href="tel:+79991234567">звонок</a></p>', { minimal: true });
  assert.match(c.getHTML(), /tel:/);
  ed.destroy();
  c.destroy();
});

test('режим кода: невидимые управляющие символы убираются (U+200D и U+200C остаются), числовые записи тоже', () => {
  const { html, removed } = cleanHtml('<p>a‎b‏c؜d\u0085e\u007Ff﻿g‍h‌i&#x202E;j&#8238;k</p>');
  assert.equal(html, '<p>abcdefg‍h‌ijk</p>');
  assert.ok(removed.includes('служебные символы'));
});

test('режим кода: содержимое style и script убирается целиком', () => {
  const { html } = cleanHtml('<p>a</p><style>body{color:red}</style><script>alert(1)</script><p>b</p>');
  assert.equal(html, '<p>a</p><p>b</p>');
});
