import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { parseGoogleUrl, googleKindMeta } from '../src/js/google-url.js';

test('parseGoogleUrl: принимает Docs, Sheets (с gid) и Slides, строит preview и edit', () => {
  const doc = parseGoogleUrl('https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit?usp=sharing');
  assert.equal(doc.kind, 'document');
  assert.equal(doc.published, false);
  assert.equal(doc.url, 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit');
  assert.equal(doc.embedPreview, 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/preview');
  assert.equal(doc.embedEdit, 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit?embedded=true');

  const sheet = parseGoogleUrl('https://docs.google.com/spreadsheets/u/0/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit#gid=12345');
  assert.equal(sheet.kind, 'spreadsheets');
  assert.equal(sheet.url, 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit#gid=12345');
  assert.equal(sheet.embedPreview, 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/preview#gid=12345');
  assert.equal(sheet.embedEdit, 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit?rm=minimal#gid=12345');

  const pub = parseGoogleUrl('https://docs.google.com/spreadsheets/d/e/2PACX-1vQhAbCdEfGhIjKlMn/pubhtml?gid=99&single=true');
  assert.equal(pub.kind, 'spreadsheets');
  assert.equal(pub.published, true);
  assert.equal(pub.embedPreview, 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQhAbCdEfGhIjKlMn/pubhtml?widget=true&headers=false#gid=99');
  assert.equal(pub.embedEdit, pub.embedPreview);

  const slides = parseGoogleUrl('https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit');
  assert.equal(slides.kind, 'presentation');
  assert.equal(slides.embedPreview, 'https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/embed?start=false&loop=false');
  assert.equal(googleKindMeta(slides.kind).label, 'Google Презентация');
});

test('parseGoogleUrl: отклоняет чужие домены, http, javascript и инъекции', () => {
  const bad = [
    '',
    'http://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit',
    'https://evil.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit',
    'https://docs.google.com.evil.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit',
    'javascript:alert(1)',
    'https://docs.google.com/forms/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/viewform',
    'https://docs.google.com/document/d/short/edit',
    'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit"><script>alert(1)</script>',
  ];
  for (const url of bad) {
    assert.equal(parseGoogleUrl(url), null, `Ожидали null для ${url}`);
  }
});

test('PHP Sanitizer, Google_Page, Html_Page и Sandbox: валидация, CSP и лимиты (tools/embeds-unit.php)', () => {
  const out = execFileSync('php', ['tools/embeds-unit.php'], { encoding: 'utf8' });
  assert.match(out, /OK/);
});
