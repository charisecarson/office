import { el, icon } from '../text.js';
import { linkEl } from '../tool-link.js';

export const parseDoc = (html) => new DOMParser().parseFromString(`<!doctype html><body>${html}`, 'text/html');
const sp = (t) => document.createTextNode(t);

// Блок промта: заголовок, кнопка «Копировать» внутри блока (копирует общий обработчик initPromptCopy) и текст. Разметка и стили те же, что у постов.
export function promptEl(title, text) {
  const box = el('div', 'prompt');
  box.dataset.type = 'prompt';
  const bar = el('div', 'prompt__bar');
  const name = el('span', 'prompt__title');
  name.append(document.createTextNode(title ? `${title} ` : ''), el('span', 'prompt__kind', 'промт'));
  const copy = el('button', 'prompt__copy');
  copy.type = 'button';
  copy.append(icon('copy', 'icon--sm'), document.createTextNode('Копировать'));
  bar.append(icon('prompt', 'icon--sm'), name, copy);
  const pre = el('pre');
  pre.textContent = text;
  box.append(bar, pre);
  return box;
}

// Описание: абзацы, списки (в том числе с галочками), выделение, код, ссылки, блок промта. Остальное разворачивается в содержимое.
// Без onTick галочки только показываются (отметить их нельзя).
export function renderRich(html, onTick) {
  const root = el('div', 'gn-rich');
  let task = 0;
  const walk = (node, into, depth) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) {
        into.append(sp(n.nodeValue));
        continue;
      }
      if (n.nodeType !== 1 || depth > 8) continue;
      const tag = n.tagName;
      if (tag === 'BR') {
        into.append(el('br'));
      } else if (tag === 'DIV' && n.getAttribute('data-type') === 'prompt') {
        into.append(promptEl(n.getAttribute('data-title') ?? '', n.querySelector('pre')?.textContent ?? n.textContent));
      } else if (tag === 'A') {
        into.append(linkEl(n.textContent, n.getAttribute('href') ?? ''));
      } else if (tag === 'LI' && n.getAttribute('data-type') === 'taskItem') {
        const li = el('li', 'gn-task');
        const index = task;
        task += 1;
        const box = el('input', 'gn-task__box');
        box.type = 'checkbox';
        box.checked = n.getAttribute('data-checked') === 'true';
        box.setAttribute('aria-label', `Пункт: ${n.textContent.replace(/\s+/g, ' ').trim().slice(0, 60) || 'без текста'}`);
        if (onTick) box.addEventListener('change', () => onTick(index, box.checked));
        else box.disabled = true;
        const text = el('div', 'gn-task__t');
        walk(n, text, depth + 1);
        li.dataset.checked = String(box.checked);
        li.append(box, text);
        into.append(li);
      } else if (['P', 'LI', 'STRONG', 'EM', 'S', 'MARK', 'CODE'].includes(tag)) {
        const out = el(tag.toLowerCase());
        walk(n, out, depth + 1);
        into.append(out);
      } else if (tag === 'UL' || tag === 'OL') {
        const out = el(tag.toLowerCase(), n.getAttribute('data-type') === 'taskList' ? 'gn-tasks' : '');
        walk(n, out, depth + 1);
        into.append(out);
      } else {
        walk(n, into, depth + 1);
      }
    }
  };
  walk(parseDoc(html).body, root, 0);
  return root;
}
