// Клиент стенда: вход в WordPress по cookie и вызовы REST office/v1.
export const BASE = process.env.STAND_URL ?? 'http://127.0.0.1:8080';

export class Session {
  cookies = new Map();
  nonce = '';
  rest = '';

  absorb(res) {
    for (const line of res.headers.getSetCookie?.() ?? []) {
      const [pair] = line.split(';');
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (/^deleted$/i.test(value) || /expires=Thu, 01 Jan 1970/i.test(line)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  header() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  async raw(path, init = {}) {
    const res = await fetch(path.startsWith('http') ? path : BASE + path, {
      redirect: 'manual',
      ...init,
      headers: { ...(init.headers ?? {}), Cookie: this.header() },
    });
    this.absorb(res);
    return res;
  }

  async login(user = 'admin', pass = 'admin-pass-1') {
    this.cookies.set('wordpress_test_cookie', 'WP%20Cookie%20check');
    const res = await this.raw('/wp-login.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ log: user, pwd: pass, 'wp-submit': 'Log In', redirect_to: BASE + '/', testcookie: '1' }),
    });
    if (res.status !== 302) throw new Error(`Вход не удался: ${res.status}`);
    const page = await (await this.raw('/')).text();
    const cfg = page.match(/id="office-config">([^<]+)</);
    if (!cfg) throw new Error('На главной нет office-config: вход не сработал или тема не активна');
    const config = JSON.parse(cfg[1]);
    this.nonce = config.nonce;
    this.rest = config.rest;
    return this;
  }

  // Ответ REST: { status, data, headers }
  async api(path, { method = 'GET', body, form } = {}) {
    const headers = { 'X-WP-Nonce': this.nonce, Accept: 'application/json' };
    const init = { method, headers };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    if (form) init.body = form;
    const res = await this.raw(this.rest + path, init);
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  }
}

let passed = 0;
let failed = 0;
export function check(name, ok, extra) {
  if (ok) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    failed += 1;
    console.log(`  FAIL ${name}${extra === undefined ? '' : ' → ' + JSON.stringify(extra).slice(0, 400)}`);
  }
}
export function summary() {
  console.log(`\nПройдено: ${passed}, провалено: ${failed}`);
  process.exitCode = failed ? 1 : 0;
}
