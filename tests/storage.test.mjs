import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readStore, writeStore, removeStore } from '../src/js/lib/storage.js';
import { debounce } from '../src/js/lib/debounce.js';

const origStorage = globalThis.localStorage;

describe('lib/storage & lib/debounce', () => {
  afterEach(() => {
    if (origStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = origStorage;
  });

  it('безопасно читает, пишет и удаляет значения в localStorage', () => {
    const map = new Map();
    globalThis.localStorage = {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, v),
      removeItem: (k) => map.delete(k),
    };
    assert.equal(readStore('missing', 'def'), 'def');
    assert.equal(writeStore('k', 42), true);
    assert.equal(readStore('k'), '42');
    assert.equal(removeStore('k'), true);
    assert.equal(readStore('k'), null);
  });

  it('не падает при недоступном localStorage', () => {
    globalThis.localStorage = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
      removeItem: () => { throw new Error('blocked'); },
    };
    assert.equal(readStore('k', 'fb'), 'fb');
    assert.equal(writeStore('k', '1'), false);
    assert.equal(removeStore('k'), false);
  });

  it('debounce откладывает вызов и поддерживает cancel()', async () => {
    let calls = 0;
    const fn = debounce(() => { calls += 1; }, 20);
    fn();
    fn();
    fn.cancel();
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(calls, 0);
    fn();
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(calls, 1);
  });
});
