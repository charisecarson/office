import './dom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Editor } from '@tiptap/core';
import { createExtensions } from '../src/js/editor/schema.js';
import { cleanHtml, prettyHtml, htmlText } from '../src/js/editor/clean.js';

test('очистка комментариев HTML молчит: это не текст поста', () => {
  assert.deepEqual(cleanHtml('<p>a</p><!-- x -->').removed, []);
});

const BAD_TAG = /<(script|iframe|object|embed|style|svg|math|form|input|label|span|button|textarea|link|meta|base|template|noscript|font)\b/i;

// Проверка по разобранному результату: строка с экранированными кавычками внутри data-title опасной не считается.
function unsafe(html) {
  const doc = new DOMParser().parseFromString(`<body>${html}`, 'text/html');
  const found = [];
  if (BAD_TAG.test(html)) found.push('тег');
  doc.body.querySelectorAll('*').forEach((node) => {
    [...node.attributes].forEach(({ name, value }) => {
      if (/^on/.test(name) || ['class', 'id', 'bgcolor', 'for', 'open', 'autofocus', 'checked', 'type'].includes(name)) found.push(`${node.localName}[${name}]`);
      if (name === 'style' && !/^((min-)?width:\d+(\.\d+)?(px|%);?)+$/.test(value)) found.push(`style=${value}`);
      if (name === 'href' && !/^(https?:\/\/|mailto:|tel:)/i.test(value)) found.push(`href=${value}`);
      if (name === 'src' && !/^\/file\/\d+-[0-9a-f]{32}\//.test(value)) found.push(`src=${value}`);
      if (name === 'data-bg' && !['grey', 'yellow', 'sand', 'red', 'green', 'teal', 'blue', 'violet'].includes(value)) found.push(`data-bg=${value}`);
      if (name === 'data-align' && !['left', 'center', 'right'].includes(value)) found.push(`data-align=${value}`);
      if (name === 'data-checked' && !['true', 'false'].includes(value)) found.push(`data-checked=${value}`);
      if (name === 'data-type' && !['taskList', 'taskItem', 'prompt', 'detailsContent'].includes(value)) found.push(`data-type=${value}`);
      if ((name === 'colspan' || name === 'rowspan') && !/^[1-9]\d?$/.test(value)) found.push(`${name}=${value}`);
      if (name === 'colwidth' && !/^\d{1,4}(,\d{1,4})*$/.test(value)) found.push(`colwidth=${value}`);
    });
  });
  return found;
}

test('свой HTML редактора очистка не трогает и ни о чём не сообщает', () => {
  const ed = new Editor({ element: document.createElement('div'), extensions: createExtensions(), content: '' });
  ed.commands.setContent([
    '## Заголовок', '', 'Текст **жирный** *курсив* ~~зачёркнутый~~ ==выделение== `код` [ссылка](https://example.com)', '',
    '- [ ] один', '- [x] два', '  - [ ] вложенный', '', '1. раз', '2. два', '', '> цитата', '', '---', '',
    '| a | b |', '| :-: | --: |', '| 1 | 2 |', '', '```prompt title="Промт"', 'текст', '```', '',
    '<details>', '<summary>Спойлер</summary>', '', 'тело', '', '</details>', '', '![картинка](/file/7-0123456789abcdef0123456789abcdef/a.png)',
  ].join('\n'), { contentType: 'markdown' });
  ed.chain().focus('start').run();
  const html = ed.getHTML();
  const { html: out, removed } = cleanHtml(html);
  assert.deepEqual(removed, [], 'ничего не убрано');
  assert.doesNotMatch(out, /<input|<label|<span/, 'служебный флажок галочки снят молча');
  assert.match(out, /<li data-type="taskItem" data-checked="true"><div><p>два<\/p>/);
  assert.match(out, /<img src="\/file\/7-0123456789abcdef0123456789abcdef\/a.png" alt="картинка">/);
  assert.equal(htmlText(out), htmlText(html), 'текст тот же');
  ed.destroy();
});

const ATTACKS = {
  script: '<script>alert(1)</script><p>a</p>',
  img: '<img src=x onerror=alert(1)>текст',
  extImg: '<img src="https://evil.example/p.gif" alt="x"><p>y</p>',
  js: '<a href="javascript:alert(1)">x</a>',
  jsTab: '<a href="java\tscript:alert(1)">x</a>',
  jsEntity: '<a href="java&#x0A;script:alert(1)">x</a>',
  data: '<a href="data:text/html,<script>alert(1)</script>">x</a>',
  onclick: '<p onclick="alert(1)" class="x" style="position:fixed">x</p>',
  table: '<table style="position:fixed;width:100%;background:url(https://evil.example/t.gif)"><tbody><tr><td colspan="99999" rowspan="0" colwidth="x" onclick="a()" style="background:red" bgcolor="red">x</td></tr></tbody></table>',
  cellBg: '<table><tbody><tr><td data-bg="url(https://evil.example/x)" data-align="left;position:fixed"><p>a</p></td><td data-bg="expression(alert(1))" data-align="javascript:alert(1)"><p>b</p></td></tr></tbody></table>',
  cellQuote: '<table><tbody><tr><td data-bg="red&quot; onmouseover=&quot;alert(1)"><p>a</p></td></tr></tbody></table>',
  task: '<ul data-type="taskList&quot; onclick=&quot;a()"><li data-type="taskItem" data-checked="javascript:x" onclick="a()"><label><input type="checkbox" autofocus onfocus="alert(1)"></label><div><p>a</p></div></li></ul>',
  loneInput: '<input type="checkbox" checked onfocus="alert(1)" autofocus><label for="x">ярлык</label>',
  prompt: '<div data-type="prompt" data-title="&quot; onmouseover=&quot;alert(1)"><pre>x</pre></div>',
  divType: '<div data-type="evil" data-title="x" style="position:fixed">d</div>',
  svg: '<svg onload=alert(1)><circle/></svg><p>t</p>',
  math: '<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>',
  form: '<form action="https://evil.example"><input name=a><button>go</button></form>',
  iframe: '<iframe src="https://evil.example"></iframe><p>после</p>',
  details: '<details open ontoggle=alert(1)><summary onclick="x()">s</summary>x</details>',
  comment: '<p>a</p><!-- <script>alert(1)</script> --><p>b</p>',
  nested: '<scr<script>ipt>alert(1)</scr</script>ipt>',
  noscript: '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>',
  template: '<template><img src=x onerror=alert(1)></template><p>t</p>',
  styleTag: '<style>body{display:none}</style><p>t</p>',
  bidi: '<p>a‮b⁦c⁩d\u0007</p>',
};

for (const [name, html] of Object.entries(ATTACKS)) {
  test(`атака «${name}»: в результате нет опасного, об убранном сказано`, () => {
    const { html: out, removed } = cleanHtml(html);
    assert.deepEqual(unsafe(out), [], out);
    assert.doesNotMatch(out, /[\u202A-\u202E\u2066-\u2069\u0000-\u0008]/);
    // Комментарий HTML и кавычки в названии промта — не опасность: о них не сообщаем.
    if (!['comment', 'prompt'].includes(name)) assert.ok(removed.length > 0, 'есть что сообщить');
  });
}

test('убранное перечислено словами: тег, обработчик, атрибут, стиль', () => {
  const { removed } = cleanHtml('<p onclick="a()">x <span>y</span></p><table style="width:50%;position:fixed"><tbody><tr><td data-bg="pink"><p>z</p></td></tr></tbody></table><script>1</script>');
  assert.ok(removed.includes('обработчик onclick'));
  assert.ok(removed.includes('тег <span>'));
  assert.ok(removed.includes('тег <script> вместе с содержимым'));
  assert.ok(removed.some((r) => /атрибут data-bg со значением «pink» у <td>/.test(r)));
  assert.ok(removed.some((r) => /часть стиля у <table>/.test(r)));
});

test('текст при очистке сохраняется, ширина таблицы остаётся', () => {
  const { html } = cleanHtml('<p>Без <span style="color:red">лишнего</span> <font>тега</font>.</p><table style="width:50%;position:fixed"><tbody><tr><td><p>я</p></td></tr></tbody></table>');
  assert.equal(html, '<p>Без лишнего тега.</p><table style="width:50%"><tbody><tr><td><p>я</p></td></tr></tbody></table>');
});

test('вид кода: блоки с новой строки, внутри pre ничего не добавляется', () => {
  const out = prettyHtml('<p>a</p><ul><li><p>b</p></li></ul><pre><code>x</p>\n</code></pre><p>c</p>');
  assert.equal(out, '<p>a</p>\n<ul><li><p>b</p>\n</li>\n</ul>\n<pre><code>x</p>\n</code></pre>\n<p>c</p>');
});
