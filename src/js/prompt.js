import { toast } from './toast.js';

export async function copy(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  try {
    if (!document.execCommand('copy')) throw new Error('copy');
  } finally {
    area.remove();
  }
}

const PROMPT_MAX = 200;
const PROMPT_SLOP = 16;
const EDITOR_SEL = '.ProseMirror, .editor__body, [contenteditable="true"]';
const LABEL_EXPAND = 'Развернуть промпт';
const LABEL_COLLAPSE = 'Свернуть промпт';

const observed = new WeakSet();
let ro = null;

function measure(box) {
  if (!box.isConnected || box.closest(EDITOR_SEL)) return;
  const pre = box.querySelector(':scope > pre');
  if (!pre || pre.clientWidth === 0 || pre.scrollHeight === 0) return;

  const tall = pre.scrollHeight > PROMPT_MAX + PROMPT_SLOP;
  const btn = box.querySelector(':scope > .prompt__toggle');

  if (tall) {
    if (!box.hasAttribute('data-collapsible')) box.dataset.collapsible = '';
    if (!btn) {
      const next = document.createElement('button');
      next.type = 'button';
      next.className = 'prompt__toggle';
      const expanded = box.hasAttribute('data-expanded');
      next.setAttribute('aria-expanded', String(expanded));
      next.textContent = expanded ? LABEL_COLLAPSE : LABEL_EXPAND;
      box.append(next);
    }
  } else {
    delete box.dataset.collapsible;
    delete box.dataset.expanded;
    btn?.remove();
  }
}

function track(box) {
  if (!box || box.closest(EDITOR_SEL)) return;
  if (ro && !observed.has(box)) {
    observed.add(box);
    ro.observe(box);
  }
  measure(box);
}

export function syncPrompts(root = document) {
  if (!root) return;
  if (root.nodeType === 1 && root.classList?.contains('prompt')) track(root);
  if (typeof root.querySelectorAll === 'function') {
    for (const box of root.querySelectorAll('.prompt')) track(box);
  }
}

// Копирует только текст промта, без заголовка блока; высокие промты сворачивает с кнопкой «Развернуть промпт».
export function initPromptCopy() {
  document.addEventListener('click', async (e) => {
    const toggle = e.target.closest('.prompt__toggle');
    if (toggle) {
      const box = toggle.closest('.prompt');
      if (!box) return;
      const expanded = box.hasAttribute('data-expanded');
      if (expanded) delete box.dataset.expanded;
      else box.dataset.expanded = '';
      toggle.setAttribute('aria-expanded', String(!expanded));
      toggle.textContent = expanded ? LABEL_EXPAND : LABEL_COLLAPSE;
      return;
    }

    const button = e.target.closest('.prompt__copy');
    if (!button) return;
    const text = button.closest('.prompt')?.querySelector('pre')?.textContent ?? '';
    try {
      await copy(text);
      toast('Промт скопирован.');
    } catch {
      toast('Не удалось скопировать. Выдели текст и скопируй вручную.', 'error');
    }
  });

  if (typeof ResizeObserver === 'function') {
    ro = new ResizeObserver((entries) => {
      for (const entry of entries) measure(entry.target);
    });
  } else {
    window.addEventListener('resize', () => syncPrompts(document));
  }

  if (typeof MutationObserver === 'function' && document.body) {
    const mo = new MutationObserver((records) => {
      for (const rec of records) {
        for (const node of rec.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.classList?.contains('prompt') || node.querySelector?.('.prompt')) {
            syncPrompts(node);
          }
        }
      }
    });
    mo.observe(document.body, { childList: true, subtree: true });
  }

  syncPrompts(document);
  document.fonts?.ready?.then(() => syncPrompts(document));
}
