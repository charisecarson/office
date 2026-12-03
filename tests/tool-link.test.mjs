import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import './dom.mjs';
import { safeUrl, linkEl } from '../src/js/tool-link.js';

test('разрешены только https, http и mailto', () => {
  assert.equal(safeUrl('https://example.com/a?b=1#c'), 'https://example.com/a?b=1#c');
  assert.equal(safeUrl('http://example.com'), 'http://example.com/');
  assert.equal(safeUrl('HTTPS://t.me/name'), 'https://t.me/name');
  assert.equal(safeUrl('mailto:a@example.com'), 'mailto:a@example.com');
});

test('опасные и чужие схемы отбрасываются', () => {
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'java\tscript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,<script>x</script>', 'vbscript:x', 'tg://resolve?domain=x', 'file:///etc/passwd', '//example.com', '/relative', 'example.com', 'https:///x', 'https://user:pw@example.com', 'https://a@evil.com', 'https://example.com/ x', 'https://example.com/"onmouseover="x', 'https://example.com/<b>', '', null, undefined, 5]) {
    assert.equal(safeUrl(bad), null, String(bad));
  }
  assert.equal(safeUrl(`https://example.com/${'a'.repeat(2000)}`), null);
});

test('в значениях <img onerror> и javascript: ссылка не создаётся и разметка не появляется', () => {
  const evil = '<img src=x onerror="window.__xss=1">';
  const span = linkEl(evil, 'javascript:window.__xss=1');
  assert.equal(span.tagName, 'SPAN');
  assert.equal(span.textContent, evil);
  assert.equal(span.querySelector('img'), null);
  assert.equal(span.querySelector('a'), null);
  const a = linkEl(evil, 'https://example.com/x');
  assert.equal(a.tagName, 'A');
  assert.equal(a.getAttribute('href'), 'https://example.com/x');
  assert.equal(a.rel, 'noopener noreferrer');
  assert.equal(a.target, '_blank');
  assert.equal(a.textContent, evil);
  assert.equal(a.querySelector('img'), null);
  assert.equal(globalThis.window.__xss, undefined);
});

test('mailto без target, адрес берётся из разобранного URL', () => {
  const a = linkEl('Почта', 'mailto:a@example.com');
  assert.equal(a.getAttribute('href'), 'mailto:a@example.com');
  assert.equal(a.hasAttribute('target'), false);
  assert.equal(linkEl('x', 'HTTP://EXAMPLE.com').getAttribute('href'), 'http://example.com/');
});

const php = spawnSync('php', ['-v']);

test('сервер: ключ с переводом строки отклоняется, ссылки только https, http, mailto, строгий OFFICE_DEV_TOOLS', { skip: php.error ? 'php не установлен' : false }, () => {
  const r = spawnSync('php', ['tools/tool-unit.php'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
