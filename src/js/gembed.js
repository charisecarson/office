import { parseGoogleUrl, googleKindMeta } from './google-url.js';

const SKIP_SEL = '.ProseMirror, .editor__body, [contenteditable="true"], .wblog-grid';

function mountEmbed(box) {
  if (!box || !box.isConnected || box.closest(SKIP_SEL)) return;
  if (box.dataset.gembedMounted === '1') return;
  const stage = box.querySelector('[data-gembed-stage]');
  if (!stage) return;

  const parsed = parseGoogleUrl(box.dataset.url || '');
  if (!parsed) return;

  const embedSrc = box.dataset.embed || parsed.embedPreview;
  if (!embedSrc.startsWith('https://docs.google.com/')) return;

  const iframe = document.createElement('iframe');
  iframe.className = 'gembed__frame';
  iframe.src = embedSrc;
  iframe.loading = 'lazy';
  iframe.referrerPolicy = 'no-referrer';
  iframe.allowFullscreen = true;
  const meta = googleKindMeta(parsed.kind);
  iframe.title = box.dataset.title ? `${meta.label}: ${box.dataset.title}` : meta.label;

  stage.replaceChildren(iframe);
  box.dataset.gembedMounted = '1';
}

export function syncGoogleEmbeds(root = document) {
  if (!root) return;
  if (root.nodeType === 1 && root.classList?.contains('gembed')) mountEmbed(root);
  if (typeof root.querySelectorAll === 'function') {
    for (const box of root.querySelectorAll('.gembed')) mountEmbed(box);
  }
}

// Загружает живой iframe для .gembed в окне чтения, постах задач и заметках, но оставляет компактную плашку в сетке карточек.
export function initGoogleEmbeds() {
  syncGoogleEmbeds(document);
  if (typeof MutationObserver === 'function' && document.body) {
    const mo = new MutationObserver((records) => {
      for (const rec of records) {
        for (const node of rec.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.classList?.contains('gembed') || node.querySelector?.('.gembed')) {
            syncGoogleEmbeds(node);
          }
        }
      }
    });
    mo.observe(document.body, { childList: true, subtree: true });
  }
}
