import { window, mount } from './dom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const res = (text, isFinal) => Object.assign([{ transcript: text }], { isFinal });

class Mock {
  static last = null;
  constructor() { Mock.last = this; }
  start() {}
  abort() {}
}

const { mountEditor } = await import('../src/js/editor/editor.js');

function make(opts = {}, api = true) {
  if (api) window.webkitSpeechRecognition = Mock;
  else delete window.webkitSpeechRecognition;
  globalThis.webkitSpeechRecognition = window.webkitSpeechRecognition;
  const host = mount();
  return { host, ed: mountEditor(host, { html: '<p></p>', ...opts }) };
}

test('кнопка есть в полном редакторе при наличии API', () => {
  const { host } = make();
  const b = host.querySelector('[data-tool="voice"]');
  assert.ok(b);
  assert.equal(b.getAttribute('aria-pressed'), 'false');
  assert.equal(b.getAttribute('aria-label'), 'Голосовой ввод');
  assert.equal(b.querySelector('use').getAttribute('href'), '#i-mic');
});

test('кнопки нет без API, в минимальном и в лёгком редакторе', () => {
  assert.equal(make({}, false).host.querySelector('[data-tool="voice"]'), null);
  assert.equal(make({ minimal: true }).host.querySelector('[data-tool="voice"]'), null);
  assert.equal(make({ light: true }).host.querySelector('[data-tool="voice"]'), null);
});

test('клик включает запись, фрагменты встают в документ, повторный клик выключает', () => {
  const { host, ed } = make();
  const b = host.querySelector('[data-tool="voice"]');
  b.click();
  assert.equal(b.getAttribute('aria-pressed'), 'true');
  const r = Mock.last;
  r.onresult({ resultIndex: 0, results: [res('привет мир', true)] });
  r.onresult({ resultIndex: 1, results: [res('привет мир', true), res('как дела', true)] });
  assert.equal(ed.html(), '<p>Привет мир как дела</p>');
  host.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(b.getAttribute('aria-pressed'), 'false');
  ed.destroy();
});

test('режим HTML: кнопка отключена, запись останавливается', () => {
  const { host, ed } = make();
  const b = host.querySelector('[data-tool="voice"]');
  b.click();
  host.querySelector('[data-tool="source"]').click();
  assert.equal(b.disabled, true);
  assert.equal(b.getAttribute('aria-pressed'), 'false');
  ed.destroy();
});

test('лёгкий редактор получает кнопку голоса только с voice: true; общий список без неё', () => {
  assert.equal(make({ light: true }).host.querySelector('[data-tool="voice"]'), null);
  assert.equal(make({ light: true, voice: true }, false).host.querySelector('[data-tool="voice"]'), null);
  const { host, ed } = make({ light: true, voice: true });
  const b = host.querySelector('.toolbar [data-tool="voice"]');
  assert.ok(b);
  assert.equal(b.getAttribute('aria-pressed'), 'false');
  b.click();
  assert.equal(b.getAttribute('aria-pressed'), 'true');
  ed.destroy();
});
