import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true });
const { window } = dom;
export { window };

const names = ['window', 'document', 'navigator', 'Node', 'Element', 'HTMLElement', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'Range', 'Selection', 'Text', 'DocumentFragment', 'Event', 'CustomEvent', 'KeyboardEvent', 'MouseEvent', 'XMLSerializer', 'requestAnimationFrame', 'cancelAnimationFrame'];
for (const name of names) {
  if (name in window) {
    Object.defineProperty(globalThis, name, { value: window[name], configurable: true, writable: true });
  }
}

window.ClipboardEvent ??= class ClipboardEvent extends window.Event {};
globalThis.ClipboardEvent = window.ClipboardEvent;

const noRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} });
const rect = () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 });
window.Range.prototype.getClientRects = noRects;
window.Range.prototype.getBoundingClientRect = rect;
window.Element.prototype.getClientRects = noRects;
window.document.elementFromPoint = () => null;

export function mount() {
  const el = window.document.createElement('div');
  window.document.body.appendChild(el);
  return el;
}
