// Клиент стенда (tools/stand/client.mjs) и обрыв undici на assert(!this.paused), DECISIONS № 570.
// Сервер отвечает как php -S: Connection: close, без Content-Length, тело до закрытия соединения, кусками разной длины.
// Запросы идут в отдельном процессе: обрыв Node там — провал теста, а не падение всего прогона.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const client = fileURLToPath(new URL('../tools/stand/client.mjs', import.meta.url));

const child = (wrapped) => `
import net from 'node:net';
${wrapped ? `await import(${JSON.stringify(client)});` : ''}
const server = net.createServer((sock) => {
  sock.on('error', () => {});
  sock.once('data', () => {
    let left = 1000 + Math.floor(Math.random() * 300000);
    sock.write('HTTP/1.1 200 OK\\r\\nConnection: close\\r\\nContent-Type: text/html\\r\\n\\r\\n');
    const step = () => {
      const n = Math.min(left, 8192 + Math.floor(Math.random() * 32768));
      left -= n;
      if (left > 0) { sock.write(Buffer.alloc(n, 120)); setImmediate(step); } else sock.end(Buffer.alloc(n, 120));
    };
    step();
  });
});
server.listen(0, '127.0.0.1', async () => {
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  for (let i = 0; i < 600; i += 1) {
    const r = await fetch(url);
    if (r.status !== 200) throw new Error('status ' + r.status);
    if (i % 7 === 0) await new Promise((ok) => setTimeout(ok, 1));
  }
  console.log('done');
  process.exit(0);
});
`;

const run = (wrapped) => spawnSync(process.execPath, ['--input-type=module', '-e', child(wrapped)], { encoding: 'utf8', timeout: 120000 });

test('fetch клиента стенда читает тело сам: 600 ответов до закрытия соединения без обрыва', () => {
  const r = run(true);
  assert.equal(r.status, 0, (r.stderr || r.stdout).slice(0, 600));
  assert.match(r.stdout, /done/);
});
