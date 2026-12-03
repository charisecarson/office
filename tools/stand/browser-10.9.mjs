// Сценарий в headless Chrome: шаг 10.9, страница входа. Под логотипом название сайта, сообщение об ошибке с точкой вместо
// режущейся кромки, галочка «Запомнить» одного размера на десктопе и телефоне, глазик пароля по центру поля, видимая галочка чекбокса, три темы, ширина 390 без прокрутки вбок, вход работает.
// Запуск: STAND_DIR=... node tools/stand/browser-10.9.mjs
import { mkdirSync } from 'node:fs';
import { BASE, check, summary, forgetLoginFailures } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

process.on('uncaughtException', (e) => {
  console.log(`  FAIL сценарий оборвался → ${String(e).slice(0, 400)}`);
  process.exit(1);
});

const { chromium } = await loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch();
const errors = [];
const open = async (w, theme = '') => {
  const ctx = await browser.newContext({ viewport: { width: w, height: 800 } });
  if (theme) await ctx.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${BASE}/wp-login.php`);
  await page.waitForSelector('#loginform');
  return { ctx, page };
};

console.log('Заголовок и темы');
const bg = {};
for (const [theme, name] of [['', 'светлая'], ['dark', 'тёмная'], ['cold', 'холодная']]) {
  const { ctx, page } = await open(1440, theme);
  bg[name] = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const title = await page.evaluate(() => { const a = document.querySelector('#login h1 a'); const r = a.getBoundingClientRect(); const st = getComputedStyle(a, '::before'); return { text: a.textContent.trim(), w: Math.round(r.width), mask: st.maskImage !== 'none' || st.webkitMaskImage !== 'none', before: st.width }; });
  check(`${name}: под логотипом название сайта, значок 48 px`, title.text === 'Онлайн-офис' && title.mask && title.before === '48px', title);
  check(`${name}: поле логина и пароля видны, кнопка входа на месте`, (await page.locator('#user_login').isVisible()) && (await page.locator('#user_pass').isVisible()) && (await page.locator('#wp-submit').isVisible()));
  if (name === 'светлая') await page.screenshot({ path: `${SHOTS}/10.9-login.png` });
  await ctx.close();
}
check('три темы дают три разных фона', new Set(Object.values(bg)).size === 3, bg);

console.log('\nОшибка входа');
let { ctx, page } = await open(1440);
await page.fill('#user_login', `никто${Date.now() % 100000}`);
await page.fill('#user_pass', 'неверный-пароль-1');
await page.click('#wp-submit');
await page.waitForSelector('#login_error');
const err = await page.evaluate(() => { const e = document.querySelector('#login_error'); const st = getComputedStyle(e, '::before'); return { shadow: getComputedStyle(e).boxShadow.includes('inset'), dot: st.width, round: st.borderRadius, text: e.textContent.trim() }; });
check('сообщение с точкой слева, без внутренней кромки', err.dot === '8px' && err.round.startsWith('50%') && !err.shadow, err);
check('текст ошибки не раскрывает, что именно неверно', !/существует|не найден|не зарегистрирован/i.test(err.text), err.text);
await page.screenshot({ path: `${SHOTS}/10.9-login-error.png` });
await ctx.close();
forgetLoginFailures();

console.log('\nТелефон и галочка');
const box = {};
for (const w of [1440, 390]) {
  ({ ctx, page } = await open(w));
  box[w] = await page.locator('#rememberme').evaluate((e) => { const r = e.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}`; });
  if (w === 390) {
    check('на 390 страница не шире экрана', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    check('на 390 форма входит в экран с отступами', await page.evaluate(() => { const r = document.querySelector('#loginform').getBoundingClientRect(); return r.left >= 12 && r.right <= innerWidth - 12; }));
    await page.screenshot({ path: `${SHOTS}/10.9-login-phone.png` });
  }
  await ctx.close();
}
check('галочка «Запомнить» одного размера на 1440 и 390', box[1440] === box[390] && box[1440] === '20x20', box);

console.log('\nГлазик пароля и галочка «Запомнить»: три темы, 1440 и 390');
const lum = (c) => { const v = c.match(/\d+/g).slice(0, 3).map((x) => { const n = x / 255; return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
for (const w of [1440, 390]) {
  for (const [theme, name] of [['', 'светлая'], ['dark', 'тёмная'], ['cold', 'холодная']]) {
    ({ ctx, page } = await open(w, theme));
    const tag = `${name}, ${w}`;
    const g = await page.evaluate(() => {
      const i = document.querySelector('#user_pass').getBoundingClientRect(); const b = document.querySelector('.wp-hide-pw').getBoundingClientRect();
      const ic = document.querySelector('.wp-hide-pw .dashicons').getBoundingClientRect();
      return { dy: (b.top + b.height / 2) - (i.top + i.height / 2), icy: (ic.top + ic.height / 2) - (i.top + i.height / 2), right: i.right - b.right, icRight: i.right - ic.right, bw: b.width, bh: b.height };
    });
    check(`${tag}: глазик по центру поля (допуск 1 px), кнопка не меньше 38×38, отступ справа 10`, Math.abs(g.dy) <= 1 && Math.abs(g.icy) <= 1 && g.bw >= 38 && g.bh >= 38 && Math.abs(g.right) <= 1 && Math.abs(g.icRight - 10) <= 1, g);
    const btn = page.locator('.wp-hide-pw');
    check(`${tag}: у кнопки есть подпись и aria-pressed=false`, (await btn.getAttribute('aria-label')) && (await btn.getAttribute('aria-pressed')) === 'false');
    await btn.click();
    check(`${tag}: после нажатия пароль виден, aria-pressed=true`, (await page.locator('#user_pass').getAttribute('type')) === 'text' && (await btn.getAttribute('aria-pressed')) === 'true');
    const g2 = await page.evaluate(() => { const i = document.querySelector('#user_pass').getBoundingClientRect(); const b = document.querySelector('.wp-hide-pw').getBoundingClientRect(); return (b.top + b.height / 2) - (i.top + i.height / 2); });
    check(`${tag}: при показанном пароле глазик по центру`, Math.abs(g2) <= 1, g2);
    await btn.click();
    check(`${tag}: повторное нажатие прячет пароль`, (await page.locator('#user_pass').getAttribute('type')) === 'password' && (await btn.getAttribute('aria-pressed')) === 'false');
    const cb = page.locator('#rememberme');
    const mark = () => cb.evaluate((e) => { const s = getComputedStyle(e, '::before'); const c = getComputedStyle(e); return { content: s.content, w: s.width, h: s.height, mark: s.borderBottomColor, bg: c.backgroundColor, checked: e.checked }; });
    const off = await mark();
    check(`${tag}: в неотмеченном чекбоксе галочки нет`, !off.checked && off.content === 'none');
    await page.locator('.forgetmenot label').click();
    const on = await mark();
    check(`${tag}: щелчок по подписи отмечает, галочка видна, контраст к фону не ниже 3:1`, on.checked && on.content === '""' && on.w === '10px' && ratio(on.mark, on.bg) >= 3, { on, ratio: ratio(on.mark, on.bg) });
    await page.locator('.forgetmenot label').click();
    check(`${tag}: повторный щелчок по подписи снимает галочку`, !(await cb.isChecked()));
    await page.fill('#user_login', 'admin'); await page.fill('#user_pass', 'admin-pass-1');
    await page.locator('.forgetmenot label').click();
    await btn.click();
    await cb.focus(); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
    const ring = await cb.evaluate((e) => { const c = getComputedStyle(e); return { w: c.outlineWidth, st: c.outlineStyle, col: c.outlineColor, bg: c.backgroundColor }; });
    check(`${tag}: видимый фокус чекбокса с клавиатуры (контур не меньше 2 px, контраст к фону ≥ 3:1)`, ring.st === 'solid' && parseFloat(ring.w) >= 2 && ratio(ring.col, await page.evaluate(() => getComputedStyle(document.querySelector('#loginform')).backgroundColor)) >= 3, ring);
    if (theme === '' || theme === 'cold') await page.screenshot({ path: `${SHOTS}/login-${theme || 'light'}-${w}.png` });
    const sent = await page.evaluate(() => new FormData(document.querySelector('#loginform')).get('rememberme'));
    check(`${tag}: при отправке уходит rememberme=forever`, sent === 'forever', sent);
    await ctx.close();
  }
}

console.log('\nВход работает');
({ ctx, page } = await open(1440));
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await Promise.all([page.waitForURL((u) => !u.pathname.includes('wp-login')), page.click('#wp-submit')]);
check('после входа открывается главная приложения', new URL(page.url()).pathname === '/' && (await page.locator('#main').count()) === 1, page.url());
await ctx.close();

check('ошибок страницы и консоли нет (кроме ожидаемой 403/401 при неверном пароле)', errors.filter((e) => !/status of 40[13]/.test(e)).length === 0, errors.slice(0, 3));
await browser.close();
summary();
