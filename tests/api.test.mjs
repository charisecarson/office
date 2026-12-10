import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

const dispatched = [];
const origDoc = globalThis.document;
const origFetch = globalThis.fetch;
const origCustomEvent = globalThis.CustomEvent;

globalThis.document = {
  getElementById: (id) => (id === 'office-config' ? { textContent: JSON.stringify({ rest: 'https://example.test/wp-json/office/v1', nonce: 'n-123' }) } : null),
  dispatchEvent: (ev) => dispatched.push(ev),
};
if (typeof globalThis.CustomEvent === 'undefined') {
  globalThis.CustomEvent = class CustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  };
}

const { api, ApiError, BLOCKS_EVENT } = await import('../src/js/api.js');

describe('api()', () => {
  beforeEach(() => {
    dispatched.length = 0;
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
  });

  it('отправляет GET с nonce и возвращает JSON', async () => {
    let seenUrl = '';
    let seenInit = null;
    globalThis.fetch = async (url, init) => {
      seenUrl = url;
      seenInit = init;
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    };
    const res = await api('/ping');
    assert.deepEqual(res, { ok: true });
    assert.equal(seenUrl, 'https://example.test/wp-json/office/v1/ping');
    assert.equal(seenInit.headers['X-WP-Nonce'], 'n-123');
    assert.equal(seenInit.credentials, 'same-origin');
  });

  it('бросает ApiError при ошибке сервера и различает просроченный nonce', async () => {
    globalThis.fetch = async () => ({
      ok: false,
      status: 403,
      json: async () => ({ code: 'rest_cookie_invalid_nonce', message: 'Cookie nonce is invalid' }),
    });
    await assert.rejects(
      () => api('/nodes'),
      (err) => err instanceof ApiError && err.status === 403 && err.code === 'rest_cookie_invalid_nonce' && err.message.includes('Сессия устарела')
    );
  });

  it('пробрасывает AbortError без подмены на сетевую ошибку', async () => {
    const ac = new AbortController();
    globalThis.fetch = async (_url, init) => {
      assert.equal(init.signal, ac.signal);
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    };
    await assert.rejects(() => api('/calendar', { signal: ac.signal }), (err) => err.name === 'AbortError');
  });

  it('шлёт BLOCKS_EVENT при смене статуса узла или /board/move', async () => {
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ id: 7 }) });
    await api('/nodes/7', { method: 'PATCH', body: { status: 'done' } });
    assert.equal(dispatched.length, 1);
    assert.equal(dispatched[0].type, BLOCKS_EVENT);
  });
});

// Восстанавливаем глобальный document после регистрации набора.
if (origDoc !== undefined) globalThis.document = origDoc;
if (origCustomEvent !== undefined) globalThis.CustomEvent = origCustomEvent;
