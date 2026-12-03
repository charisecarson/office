// Клиент стенда: вход в WordPress по cookie и вызовы REST office/v1.
import { execFileSync } from 'node:child_process';

export const BASE = process.env.STAND_URL ?? 'http://127.0.0.1:8080';

// Тело любого ответа читается сразу (DECISIONS № 570). php -S отвечает с Connection: close и без Content-Length: тело идёт
// до закрытия соединения. Если тело никто не читает, undici (fetch в Node) приостанавливает разбор; когда приостановка
// приходится на последний кусок, закрытие соединения вызывает finish() на приостановленном разборе и Node падает на
// assert(!this.paused) — ошибка undici 6.29.1 (Node 22) и 7.30.2. Поэтому и fetch() в самих сценариях идёт через settle.
const NO_BODY = new Set([101, 204, 205, 304]);
export async function settle(res) {
  const buf = NO_BODY.has(res.status) ? null : await res.arrayBuffer();
  const copy = new Response(buf, { status: res.status, statusText: res.statusText, headers: res.headers });
  Object.defineProperty(copy, 'url', { value: res.url });
  return copy;
}
const nativeFetch = globalThis.fetch;
globalThis.fetch = async (...args) => settle(await nativeFetch(...args));

// Неудачные входы считаются по IP (Login_Limiter: 5 попыток — пауза 15 минут), а у всех сценариев стенда IP один, 127.0.0.1.
// Сценарий, который нарочно входит с неверным паролем, после этого убирает счётчик: иначе ошибки копятся между сценариями
// и пятая закрывает вход всем следующим на 15 минут (DECISIONS № 570). Нужен клиент mariadb на порту 3307.
export function forgetLoginFailures() {
  execFileSync('mariadb', ['-h127.0.0.1', '-P3307', '-uroot', 'office', '-e', "delete from wp_options where option_name regexp '^_transient_(timeout_)?office_login_'"]);
}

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

// Меню «Импорт и экспорт» в строке фильтров страницы проекта: открывает меню (если оно ещё закрыто) и нажимает пункт по подписи.
export async function ioMenu(page, label, scope = '[data-io]') {
  if (!await page.locator('.amenu:not([hidden])').count()) await page.locator(scope).first().click();
  await page.locator('.amenu:not([hidden]) .amenu__i', { hasText: label }).first().click();
}
