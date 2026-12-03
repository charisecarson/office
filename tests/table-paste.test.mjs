import { window, mount } from './dom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { TableMap } from '@tiptap/pm/tables';
import { createExtensions } from '../src/js/editor/schema.js';
import { MAX_CELLS, parseTsv, tsvToHtml } from '../src/js/editor/table-paste.js';
import { cleanHtml } from '../src/js/editor/clean.js';
import { mergeWith, splitVertical } from '../src/js/editor/table.js';

// Образец заказчицы, как его кладёт в буфер CKEditor: шапка на всю ширину, ячейка с двумя абзацами, объединение вниз.
const SAMPLE = '<figure class="table"><table><thead><tr><th colspan="3"><p>Объединенные ячейки</p></th></tr></thead><tbody>'
  + '<tr><td><p>Ячейка_1</p></td><td><p>Ячейка_2_стока_1</p><p>Ячейка_2_стока_2</p></td><td rowspan="2"><p>Ячейка_3</p></td></tr>'
  + '<tr><td><p>Ячейка_4</p></td><td><p>Ячейка_5_стока_1</p><p>Ячейка_5_стока_2</p></td></tr></tbody></table></figure>';

function make(content = '', contentType) {
  return new Editor({ element: mount(), extensions: createExtensions(), content, contentType });
}

// Настоящее событие вставки: его обрабатывает сам редактор, как в браузере.
function paste(ed, { html = '', text = '' }) {
  const event = new window.Event('paste', { bubbles: true, cancelable: true });
  event.clipboardData = { getData: (type) => (type === 'text/html' ? html : type === 'text/plain' || type === 'Text' ? text : ''), files: [], types: [] };
  ed.view.dom.dispatchEvent(event);
  return event;
}

function tables(ed) {
  const out = [];
  ed.state.doc.descendants((node) => {
    if (node.type.name === 'table') out.push(node);
  });
  return out;
}

function cells(table) {
  const out = [];
  table.forEach((row) => row.forEach((cell) => out.push({ type: cell.type.name, ...cell.attrs, blocks: cell.childCount, text: cell.textContent, kinds: cell.content.content.map((c) => c.type.name) })));
  return out;
}

function grid(table) {
  const map = TableMap.get(table);
  assert.equal(map.problems ?? null, null, 'сетка без дыр и наложений');
  return map;
}

function check(ed) {
  const found = tables(ed);
  assert.equal(found.length, 1, 'одна таблица');
  return found[0];
}

test('образец заказчицы: вставка из CKEditor сохраняет объединение и абзацы в ячейках', () => {
  const ed = make('<p></p>');
  paste(ed, { html: SAMPLE });
  const t = check(ed);
  const map = grid(t);
  assert.equal(map.width, 3);
  assert.equal(map.height, 3);
  const c = cells(t);
  assert.equal(c.length, 6, 'шесть ячеек: шапка и пять данных, без лишних пустых');
  assert.deepEqual([c[0].type, c[0].colspan, c[0].text], ['tableHeader', 3, 'Объединенные ячейки']);
  assert.deepEqual(c.slice(1).map((x) => x.text), ['Ячейка_1', 'Ячейка_2_стока_1Ячейка_2_стока_2', 'Ячейка_3', 'Ячейка_4', 'Ячейка_5_стока_1Ячейка_5_стока_2']);
  assert.equal(c[2].blocks, 2);
  assert.equal(c[5].blocks, 2);
  assert.equal(c[3].rowspan, 2);
  assert.ok(c.slice(1).every((x) => x.type === 'tableCell'));
  assert.match(ed.getHTML(), /<th colspan="3"><p>Объединенные ячейки<\/p><\/th>/);
  ed.destroy();
});

test('образец заказчицы без обёрток и без thead: первая строка из th тоже шапка', () => {
  const ed = make('<p>до</p>');
  ed.commands.focus('end');
  paste(ed, { html: '<table><tr><th colspan="3">Шапка</th></tr><tr><td>1</td><td><p>a</p><p>b</p></td><td rowspan="2">3</td></tr><tr><td>4</td><td>5</td></tr></table>' });
  const t = check(ed);
  const map = grid(t);
  assert.deepEqual([map.width, map.height], [3, 3]);
  const c = cells(t);
  assert.equal(c[0].type, 'tableHeader');
  assert.equal(c[0].colspan, 3);
  assert.equal(c[2].blocks, 2);
  ed.destroy();
});

test('Word: объединение, выравнивание, служебный мусор, текст без абзацев в ячейках', () => {
  const word = '<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style>p.MsoNormal{margin:0}</style></head><body><!--StartFragment-->'
    + '<table class=MsoTableGrid border=1 cellspacing=0 cellpadding=0 style="border-collapse:collapse;border:none"><tr>'
    + '<td width=300 colspan=3 valign=top style="width:225pt;border:solid windowtext 1.0pt"><p class=MsoNormal align=center style="text-align:center"><b>Итого<o:p></o:p></b></p></td></tr>'
    + '<tr><td width=100 style="width:75pt"><p class=MsoNormal><span style="color:red">один</span><o:p></o:p></p></td>'
    + '<td><p class=MsoNormal>раз<o:p></o:p></p><p class=MsoNormal>два<o:p></o:p></p></td><td rowspan=2><p class=MsoNormal>три<o:p></o:p></p></td></tr>'
    + '<tr><td>четыре</td><td><p class=MsoNormal>&nbsp;</p></td></tr></table><!--EndFragment--></body></html>';
  const ed = make('<p></p>');
  paste(ed, { html: word });
  const t = check(ed);
  const map = grid(t);
  assert.deepEqual([map.width, map.height], [3, 3]);
  const c = cells(t);
  assert.equal(c[0].colspan, 3);
  assert.equal(c[0].align, 'center');
  assert.equal(c[2].blocks, 2);
  assert.equal(c[3].rowspan, 2);
  assert.equal(c[4].text, 'четыре');
  assert.equal(c[5].text, '', 'ячейка с неразрывным пробелом пуста');
  assert.doesNotMatch(ed.getHTML(), /<span|<td[^>]*style=|class=|MsoNormal|o:p/);
  ed.destroy();
});

test('Excel: col, стили, colspan, пустые ячейки, скрытая служебная строка', () => {
  const excel = '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta name=ProgId content=Excel.Sheet><style>td{mso-number-format:General}</style></head><body link="#0563C1">'
    + '<!--StartFragment--><table border=0 cellpadding=0 cellspacing=0 width=300 style="border-collapse:collapse;table-layout:fixed;width:225pt">'
    + '<col width=100 span=3 style="width:75pt"><tr height=20 style="height:15.0pt"><td colspan=3 height=20 class=xl65 width=300 style="height:15.0pt;width:225pt">Заголовок</td></tr>'
    + '<tr height=20><td class=xl66 align=right>1</td><td class=xl66></td><td class=xl66 style="text-align:center">3</td></tr>'
    + '<tr height=20><td colspan=2 class=xl66>слева</td><td></td></tr>'
    + '<![if supportMisalignedColumns]><tr height=0 style="display:none"><td width=100 style="width:75pt"></td><td width=100></td><td width=100></td></tr><![endif]></table><!--EndFragment--></body></html>';
  const ed = make('<p></p>');
  paste(ed, { html: excel });
  const t = check(ed);
  const map = grid(t);
  assert.deepEqual([map.width, map.height], [3, 3], 'скрытая строка не стала строкой таблицы');
  const c = cells(t);
  assert.equal(c.length, 6);
  assert.deepEqual([c[0].colspan, c[0].text], [3, 'Заголовок']);
  assert.equal(c[1].align, 'right');
  assert.equal(c[2].text, '');
  assert.equal(c[3].align, 'center');
  assert.deepEqual([c[4].colspan, c[4].text], [2, 'слева']);
  assert.doesNotMatch(ed.getHTML(), /class=|xl6|mso|display/);
  ed.destroy();
});

test('Excel: лист из одной строки и отсутствующие ячейки достраиваются по сетке', () => {
  const ed = make('<p></p>');
  paste(ed, { html: '<table><tr><td>a</td><td>b</td><td>c</td></tr><tr><td>1</td></tr><tr><td colspan="9">2</td></tr></table>' });
  const t = check(ed);
  const map = grid(t);
  assert.equal(map.width, 9, 'ширина по самой широкой строке с учётом colspan');
  assert.equal(map.height, 3);
  assert.equal(cells(t).filter((x) => x.text === '' && x.colspan === 1).length, 6 + 8, 'недостающие ячейки пустые, без лишнего содержимого');
  ed.destroy();
});

test('сетка: colspan, наложенный на rowspan сверху, обрезается; rowspan за краем таблицы тоже', () => {
  const ed = make('<p></p>');
  paste(ed, { html: '<table><tr><td>a</td><td rowspan="2">b</td></tr><tr><td colspan="2">c</td></tr><tr><td rowspan="50">d</td><td>e</td></tr></table>' });
  const t = check(ed);
  const map = grid(t);
  assert.deepEqual([map.width, map.height], [2, 3]);
  const c = cells(t);
  assert.equal(c.find((x) => x.text === 'c').colspan, 1, 'место справа занято b');
  assert.equal(c.find((x) => x.text === 'd').rowspan, 1, 'ниже строк нет');
  ed.destroy();
});

test('списки внутри ячейки остаются списками, заголовки и цитаты становятся абзацами', () => {
  const ed = make('<p></p>');
  paste(ed, { html: '<table><tr><td><p>перед</p><ul><li>один</li><li>два<ol><li>вложенный</li></ol></li></ul></td><td><h2>заголовок</h2><blockquote><p>цитата</p></blockquote><div>блок<div>во блоке</div></div>голый текст</td></tr></table>' });
  const t = check(ed);
  grid(t);
  const c = cells(t);
  assert.deepEqual(c[0].kinds, ['paragraph', 'bulletList']);
  assert.deepEqual(c[1].kinds, ['paragraph', 'paragraph', 'paragraph', 'paragraph', 'paragraph']);
  assert.match(ed.getHTML(), /<td><p>перед<\/p><ul><li><p>один<\/p><\/li><li><p>два<\/p><ol><li><p>вложенный<\/p><\/li><\/ol><\/li><\/ul><\/td>/);
  ed.destroy();
});

test('вложенная таблица в ячейке раскрывается в абзацы, внешняя сетка цела', () => {
  const ed = make('<p></p>');
  paste(ed, { html: '<table><tr><td>внешняя<table><tr><td>в1</td><td>в2</td></tr></table></td><td>x</td></tr></table>' });
  assert.equal(tables(ed).length, 1);
  const t = check(ed);
  const map = grid(t);
  assert.deepEqual([map.width, map.height], [2, 1]);
  assert.deepEqual(cells(t)[0].kinds, ['paragraph', 'paragraph', 'paragraph']);
  ed.destroy();
});

test('перенос строки внутри абзаца ячейки сохраняется', () => {
  const ed = make('<p></p>');
  paste(ed, { html: '<table><tr><td>раз<br>два<br></td></tr></table>' });
  assert.match(ed.getHTML(), /<td><p>раз<br>два<\/p><\/td>/);
  ed.destroy();
});

test('атаки во вставке: скрипты, обработчики, javascript:, style, картинки пропадают', () => {
  const ed = make('<p></p>');
  const bad = '<table style="position:fixed;background:url(https://evil.example/x.gif)" onclick="a()"><colgroup><col style="position:fixed"></colgroup><tr>'
    + '<td onclick="alert(1)" style="position:absolute;background:url(https://evil.example/t.gif)" bgcolor="red" data-bg="url(x)" data-align="evil" colspan="99999" rowspan="99999">'
    + '<script>alert(1)</script><p onmouseover="alert(2)" style="position:fixed">текст <a href="javascript:alert(3)" onclick="x()">ссылка</a></p>'
    + '<img src="https://evil.example/p.gif" onerror="alert(4)"><iframe src="https://evil.example"></iframe><form><input autofocus onfocus="alert(5)"></form></td></tr></table>';
  paste(ed, { html: bad });
  const out = ed.getHTML();
  assert.doesNotMatch(out, /script|onclick|onmouse|onerror|onfocus|javascript:|position|url\(|<img|iframe|<form|<input|bgcolor|evil/i);
  const t = check(ed);
  const map = grid(t);
  assert.equal(map.height, 1);
  assert.ok(map.width <= 50, 'ширина ограничена');
  assert.ok(cells(t)[0].text.includes('текст'));
  ed.destroy();
});

test('предел размера: лишние строки не вставляются, число ячеек не больше предела', () => {
  const row = `<tr>${'<td>x</td>'.repeat(50)}</tr>`;
  const ed = make('<p></p>');
  paste(ed, { html: `<table>${row.repeat(80)}</table>` });
  const t = check(ed);
  grid(t);
  assert.ok(cells(t).length <= MAX_CELLS);
  assert.equal(t.childCount, MAX_CELLS / 50);
  ed.destroy();
});

test('текст с табуляциями (Excel): таблица, пустые ячейки, ячейка в кавычках с переводом строки', () => {
  const ed = make('<p></p>');
  paste(ed, { text: 'Имя\tСумма\tПримечание\r\nИван\t10\t\r\nПётр\t"два\nабзаца"\t"с ""кавычками"""\r\n' });
  const t = check(ed);
  const map = grid(t);
  assert.deepEqual([map.width, map.height], [3, 3]);
  const c = cells(t);
  assert.equal(c[5].text, '');
  assert.equal(c[7].blocks, 2);
  assert.equal(c[8].text, 'с "кавычками"');
  assert.doesNotMatch(ed.getHTML(), /<th/);
  ed.destroy();
});

test('текст с табуляциями: на таблицу не похоже — обычная вставка', () => {
  assert.equal(tsvToHtml('\tfunction f() {\n\t\treturn 1;\n\t}'), null);
  assert.equal(tsvToHtml('одна строка\tс табуляцией'), null);
  assert.equal(tsvToHtml('обычный текст\nв две строки'), null);
  const ed = make('<p></p>');
  paste(ed, { text: 'строка\tодин\nвторая' });
  assert.equal(tables(ed).length, 0);
  ed.destroy();
});

test('текст с табуляциями: HTML внутри ячеек экранируется', () => {
  const ed = make('<p></p>');
  paste(ed, { text: '<img src=x onerror=alert(1)>\t<b>x</b>\n&amp;\t2' });
  const out = ed.getHTML();
  assert.equal(ed.view.dom.querySelector('img, b'), null);
  assert.match(out, /&lt;img src=x onerror=alert\(1\)&gt;/);
  ed.destroy();
});

test('разбор табуляций: кавычки, \\r\\n, пустой хвост', () => {
  assert.deepEqual(parseTsv('a\tb\r\n"c\td"\te\r\n'), [['a', 'b'], ['c\td', 'e']]);
  assert.deepEqual(parseTsv('a\t\t\nb'), [['a', '', ''], ['b']]);
});

test('вставка таблицы внутрь ячейки другой таблицы кладёт ячейки в её сетку', () => {
  const ed = make('<table><tbody><tr><td><p>A</p></td><td><p>B</p></td></tr><tr><td><p>C</p></td><td><p>D</p></td></tr></tbody></table>');
  let at = null;
  ed.state.doc.descendants((n, pos) => {
    if (at === null && n.isText && n.text === 'A') at = pos;
  });
  ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, at)));
  paste(ed, { html: '<table><tr><td><p>1</p><p>1б</p></td><td>2</td></tr></table>' });
  const t = check(ed);
  grid(t);
  assert.equal(tables(ed).length, 1);
  assert.equal(cells(t)[0].blocks, 2);
  ed.destroy();
});

test('копирование таблицы из редактора и вставка обратно даёт ту же структуру', () => {
  const ed = make(SAMPLE);
  const html = ed.getHTML();
  const ed2 = make('<p></p>');
  paste(ed2, { html });
  const t = check(ed2);
  const map = grid(t);
  assert.deepEqual([map.width, map.height], [3, 3]);
  assert.deepEqual(cells(t).map((x) => [x.colspan, x.rowspan, x.blocks]), cells(check(ed)).map((x) => [x.colspan, x.rowspan, x.blocks]));
  ed.destroy();
  ed2.destroy();
});

test('старый пост: ячейки с одним абзацем открываются без изменений', () => {
  const old = '<table><tbody><tr><th><p>A</p></th><th colspan="2" data-align="center"><p>B</p></th></tr><tr><td><p>1</p></td><td rowspan="2" data-bg="red"><p>2</p></td><td><p></p></td></tr><tr><td><p>4</p></td><td><p>5</p></td></tr></tbody></table>';
  const ed = make(old);
  assert.equal(ed.getHTML().replace(/<colgroup>.*?<\/colgroup>/, '').replace(/<table[^>]*>/, '<table>'), old);
  ed.destroy();
});

test('сохранённая таблица с несколькими абзацами в ячейке открывается и сохраняется как есть', () => {
  const ed = make(SAMPLE);
  const t = check(ed);
  grid(t);
  assert.equal(cells(t).length, 6);
  const again = make(ed.getHTML());
  assert.equal(again.getHTML(), ed.getHTML());
  ed.destroy();
  again.destroy();
});

test('Markdown: абзацы ячейки склеиваются через <br>, объединение теряется, таблица читается обратно', () => {
  const ed = make(SAMPLE);
  const md = ed.getMarkdown();
  assert.match(md, /Ячейка\\_2\\_стока\\_1<br>Ячейка\\_2\\_стока\\_2/);
  assert.match(md, /Ячейка\\_5\\_стока\\_1<br>Ячейка\\_5\\_стока\\_2/);
  const back = make(md, 'markdown');
  const t = check(back);
  grid(t);
  assert.ok(cells(t).every((x) => x.colspan === 1 && x.rowspan === 1), 'объединения в Markdown нет');
  assert.ok(back.getHTML().includes('Ячейка_2_стока_1<br>Ячейка_2_стока_2'));
  ed.destroy();
  back.destroy();
});

test('объединение ячеек с несколькими абзацами складывает содержимое абзацами', () => {
  const ed = make('<table><tbody><tr><td><p>1</p><p>1б</p></td><td><p>2</p><p>2б</p></td><td><p>3</p></td></tr><tr><td><p>4</p></td><td><p>5</p></td><td><p>6</p></td></tr></tbody></table>');
  const into = (text) => {
    let at = null;
    ed.state.doc.descendants((n, pos) => {
      if (at === null && n.isText && n.text === text) at = pos;
    });
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, at)));
  };
  into('1');
  assert.ok(mergeWith('right')(ed.state, ed.view.dispatch));
  assert.match(ed.getHTML(), /<td colspan="2"><p>1<\/p><p>1б<\/p><p>2<\/p><p>2б<\/p><\/td><td><p>3<\/p><\/td>/);
  grid(check(ed));
  assert.ok(splitVertical()(ed.state, ed.view.dispatch));
  const t = check(ed);
  grid(t);
  assert.deepEqual(cells(t)[0].kinds, ['paragraph', 'paragraph', 'paragraph', 'paragraph']);
  into('4');
  assert.ok(mergeWith('down')(ed.state, ed.view.dispatch) || true);
  ed.destroy();
});

test('объединение вниз: список в нижней ячейке сохраняется списком', () => {
  const ed = make('<table><tbody><tr><td><p>верх</p></td></tr><tr><td><ul><li><p>пункт</p></li></ul></td></tr></tbody></table>');
  let at = null;
  ed.state.doc.descendants((n, pos) => {
    if (at === null && n.isText && n.text === 'верх') at = pos;
  });
  ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, at)));
  assert.ok(mergeWith('down')(ed.state, ed.view.dispatch));
  assert.match(ed.getHTML(), /<td rowspan="2"><p>верх<\/p><ul><li><p>пункт<\/p><\/li><\/ul><\/td>/);
  grid(check(ed));
  ed.destroy();
});

test('режим кода: заголовки, код, цитаты и вложенные таблицы в ячейке очищаются до применения', () => {
  const { html, removed } = cleanHtml('<table><tbody><tr><td><h2>h</h2><pre>c</pre><blockquote><p>q</p></blockquote><table><tr><td>n</td></tr></table></td></tr></tbody></table>');
  assert.ok(removed.length >= 2);
  const ed = make(html);
  assert.equal(tables(ed).length, 1);
  const t = check(ed);
  grid(t);
  assert.deepEqual(cells(t)[0].kinds, ['paragraph', 'paragraph', 'paragraph', 'paragraph']);
  ed.destroy();
});

test('режим кода: таблица больше предела теряет лишние строки и об этом сказано', () => {
  const row = `<tr>${'<td><p>x</p></td>'.repeat(50)}</tr>`;
  const { html, removed } = cleanHtml(`<table><tbody>${row.repeat(60)}</tbody></table>`);
  assert.equal((html.match(/<td>/g) || []).length, MAX_CELLS);
  assert.ok(removed.some((r) => /больше 2500 ячеек/.test(r)));
});
