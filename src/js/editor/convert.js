import { Editor } from '@tiptap/core';
import { createExtensions } from './schema.js';
import { normalizeMdTables } from './table-paste.js';

let editor = null;

// В заметке заголовки только трёх уровней: h2–h4 (ТЗ, 7.4). Остальные подтягиваются к ним; блоки кода не трогаем.
function normalize(md) {
  let fence = null;
  return md
    .split('\n')
    .map((raw) => {
      const f = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(raw);
      if (fence) {
        if (f && f[1][0] === fence.ch && f[1].length >= fence.len && !f[2].trim()) fence = null;
        return raw;
      }
      if (f) {
        fence = { ch: f[1][0], len: f[1].length };
        return raw;
      }
      const h = /^(#{1,6})([ \t]+.*)$/.exec(raw);
      if (!h) return raw;
      return `${'#'.repeat(Math.min(4, Math.max(2, h[1].length)))}${h[2]}`;
    })
    .join('\n');
}

/**
 * Markdown заметки → HTML и канонический Markdown (тем же редактором, что при правке).
 */
export function noteFromMarkdown(md) {
  editor ??= new Editor({ element: document.createElement('div'), extensions: createExtensions(), content: '' });
  editor.commands.setContent(normalizeMdTables(normalize(md)), { contentType: 'markdown', emitUpdate: false });
  return { html: editor.getHTML(), md: editor.getMarkdown() };
}

export function disposeConverter() {
  editor?.destroy();
  editor = null;
}
