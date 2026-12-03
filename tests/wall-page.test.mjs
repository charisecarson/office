import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const php = spawnSync('php', ['-v']);

test('страница «Стена»: ключи, очистка полей и карточек, роды значений, пределы (tools/wall-page-unit.php)', { skip: php.error ? 'php не установлен' : false }, () => {
  const r = spawnSync('php', ['tools/wall-page-unit.php'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
