import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const php = spawnSync('php', ['-v']);

test('Calendar::load_minutes: пересечения, вложенность, касание, блоки без времени', { skip: php.error ? 'php не установлен' : false }, () => {
  const r = spawnSync('php', ['tools/load-unit.php'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('Plan_Layout::compute: переполнение, выходные, срок, связи, параллельность, без оценки, деление, повтор, горизонт', { skip: php.error ? 'php не установлен' : false }, () => {
  const r = spawnSync('php', ['tools/layout-unit.php'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
