// Сценарий в headless Chrome: голосовой ввод в редакторе поста. Запуск: node tools/stand/browser-voice.mjs
// SpeechRecognition подменён макетом (реальный микрофон на стенде недоступен): кнопка, запись, фрагменты в позицию курсора,
// промежуточный текст не в документе, Escape, ошибки с кодом (в том числе microphone=() в заголовке), Permissions-Policy, перезапуск, минимальный редактор без кнопки, без API кнопки нет,
// три темы, ширины 1440, 1920, 390. Снимки — в SHOTS.
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

const { chromium } = loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';

const s = await new Session().login();
const stamp = Date.now();
const groups = (await s.api('/groups')).data;
const project = (await s.api('/projects', { method: 'POST', body: { title: `Голос ${stamp}`, group_id: groups[0].id } })).data;
await s.api(`/nodes/${project.id}`, { method: 'PATCH', body: { tabs: { talk: true } } });
const task = (await s.api('/nodes', { method: 'POST', body: { parent_id: project.directions[0].id, title: 'Пост с голосом' } })).data;
const note = (await s.api('/notes', { method: 'POST', body: { node_id: task.id, title: 'Диктовка', content_html: '<p>Начало.</p><p></p>', content_md: 'Начало.' } })).data;
const taskUrl = task.url.startsWith('http') ? task.url : BASE + task.url;

const MOCK = `(() => {
  window.__recs = [];
  class Rec {
    constructor() { window.__recs.push(this); this.starts = 0; this.aborts = 0; }
    start() { this.starts += 1; if (window.__failStart) throw new Error('busy'); }
    abort() { this.aborts += 1; }
    stop() { this.aborts += 1; }
  }
  window.SpeechRecognition = Rec;
  window.__say = (final, interim, index = 0) => {
    const r = window.__recs.at(-1);
    const mk = (t, f) => Object.assign([{ transcript: t }], { isFinal: f });
    const results = [];
    if (final) results.push(mk(final, true));
    if (interim) results.push(mk(interim, false));
    r.onresult({ resultIndex: 0, results });
  };
})();`;

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const errors = [];
const wire = (p) => {
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('console', (m) => { if (m.type() === 'error' && !/409|Executing inline event handler/.test(m.text())) errors.push(m.text()); });
  p.on('dialog', (d) => { if (d.type() === 'beforeunload') return d.accept(); errors.push(`alert: ${d.message()}`); return d.dismiss(); });
};
const page = await context.newPage();
wire(page);
await page.goto(BASE + '/wp-login.php');
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await page.click('#wp-submit');
await page.waitForLoadState('networkidle');

const cspSeen = [];
page.on('response', (r) => { if (r.url() === taskUrl) cspSeen.push(r.headers()['content-security-policy'] ?? ''); });

const openNote = async (p) => {
  await p.goto(taskUrl);
  await p.waitForSelector('[data-notes-feed]', { state: 'attached' });
  await p.click('[data-v="posts"]');
  await p.waitForSelector('[data-notes-feed]');
  await p.click(`#note-${note.id} [data-note-menu]`);
  await p.locator('.amenu__i', { hasText: 'Править' }).first().click();
  await p.waitForSelector(`#note-${note.id} .ProseMirror`);
};
const ed = `#note-${note.id} .editor`;
const btn = `${ed} .toolbar [data-tool="voice"]`;
const toasts = () => page.locator('[data-toasts] .toast').allInnerTexts();

console.log('\nБез API кнопки нет');
await page.addInitScript('delete window.SpeechRecognition; delete window.webkitSpeechRecognition;');
await openNote(page);
check('без SpeechRecognition кнопки нет', (await page.locator(btn).count()) === 0);

console.log('\nС API');
await page.addInitScript(MOCK);
await openNote(page);
check('кнопка есть, aria-pressed=false, подпись и подсказка', (await page.locator(btn).count()) === 1
  && (await page.getAttribute(btn, 'aria-pressed')) === 'false'
  && (await page.getAttribute(btn, 'aria-label')) === 'Голосовой ввод'
  && /Распознавание выполняет браузер/.test(await page.getAttribute(btn, 'data-tip')));
check('значок микрофона из спрайта', (await page.locator(`${btn} use`).getAttribute('href')) === '#i-mic' && (await page.locator('#i-mic').count()) === 1);

// курсор — в пустой второй абзац
await page.click(`${ed} .ProseMirror p:nth-of-type(2)`);
const rects = () => page.evaluate((q) => [...document.querySelectorAll(`${q} .toolbar .tool, ${q} .toolbar summary`)].map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)].join(','); }).join(';'), ed);
const before = await rects();
check('микрофон — последняя кнопка панели', await page.evaluate((q) => { const all = [...document.querySelectorAll(`${q} .toolbar .tool`)]; return all.at(-1)?.dataset.tool === 'voice'; }, ed));
await page.click(btn);
check('«Говорите…» не сдвигает остальные кнопки', (await rects()) === before);
check('клик: aria-pressed=true, индикатор «Говорите…»', (await page.getAttribute(btn, 'aria-pressed')) === 'true' && (await page.locator(`${ed} .voice-dot`).isVisible()) && /Говорите/.test(await page.locator(`${ed} .voice-dot`).innerText()));
const cfg = await page.evaluate(() => { const r = window.__recs.at(-1); return [r.lang, r.continuous, r.interimResults, r.starts]; });
check('ru-RU, continuous, interimResults, start вызван', JSON.stringify(cfg) === JSON.stringify(['ru-RU', true, true, 1]), cfg);
check('живая область aria-live=polite', (await page.locator(`${ed} [role="status"][aria-live="polite"]`).innerText()).includes('Говорите'));
const fill = await page.evaluate((id) => { const el = document.querySelector(`#note-${id} [data-tool="voice"]`); return getComputedStyle(el).backgroundColor; }, note.id);
check('нажатая кнопка залита (не прозрачная)', !/rgba\(0, 0, 0, 0\)|transparent/.test(fill), fill);
await page.screenshot({ path: `${SHOTS}/voice-recording-1440.png` });

await page.evaluate(() => window.__say('', 'привет мир'));
const paras = () => page.locator(`${ed} .ProseMirror p`).allInnerTexts();
check('промежуточный текст виден у курсора', (await page.locator(`${ed} .voice-interim`).innerText()).includes('привет мир'));
check('виджет помечен aria-hidden и не редактируется', await page.evaluate(() => { const w = document.querySelector('.voice-interim'); return w.getAttribute('aria-hidden') === 'true' && w.contentEditable === 'false'; }));
await page.evaluate(() => window.__say('привет мир', ''));
check('final: вставлен в позицию курсора с заглавной, interim убран', (await paras())[1] === 'Привет мир' && (await page.locator(`${ed} .voice-interim`).count()) === 0, await paras());
await page.evaluate(() => window.__say('как дела', ''));
check('второй фрагмент через пробел', (await paras())[1] === 'Привет мир как дела', await paras());
check('первый абзац не тронут', (await paras())[0] === 'Начало.');

await page.keyboard.press('Escape');
check('Escape останавливает: aria-pressed=false, индикатор скрыт', (await page.getAttribute(btn, 'aria-pressed')) === 'false' && !(await page.locator(`${ed} .voice-dot`).isVisible()));
check('Escape не закрыл редактор', (await page.locator(`${ed} .ProseMirror`).count()) === 1);
check('распознавание прервано (abort)', (await page.evaluate(() => window.__recs.at(-1).aborts)) >= 1);

console.log('\nПовторный клик, перезапуск, ошибки');
await page.click(btn);
await page.click(btn);
check('повторный клик выключает', (await page.getAttribute(btn, 'aria-pressed')) === 'false');
await page.click(btn);
await page.evaluate(() => { const r = window.__recs.at(-1); r.onend(); });
check('onend во время записи: перезапуск, запись идёт', (await page.evaluate(() => window.__recs.at(-1).starts)) === 2 && (await page.getAttribute(btn, 'aria-pressed')) === 'true');
await page.evaluate(() => window.__say('', 'хвост'));
await page.evaluate(() => document.querySelector('.ProseMirror').blur());
await page.evaluate(() => window.__say('после потери фокуса', ''));
check('потеря фокуса не останавливает запись, текст вставлен', (await page.getAttribute(btn, 'aria-pressed')) === 'true' && (await paras())[1].includes('после потери фокуса'), await paras());
const fail = async (code, text) => {
  await page.evaluate((c) => window.__recs.at(-1).onerror({ error: c }), code);
  await page.waitForTimeout(150);
  const t = await toasts();
  check(`ошибка ${code}: тост «${text}», запись остановлена`, t.some((x) => x.includes(text)) && (await page.getAttribute(btn, 'aria-pressed')) === 'false', t);
  await page.evaluate(() => document.querySelectorAll('[data-toasts] .toast').forEach((e) => e.remove()));
};
await fail('not-allowed', 'Нет доступа к микрофону. Нажми значок слева от адреса сайта');
await page.click(btn);
await fail('no-speech', 'Речь не распознана: микрофон ничего не услышал');
await page.click(btn);
await fail('network', 'Нет связи со службой распознавания речи');
await page.click(btn);
await fail('audio-capture', 'Микрофон не найден или занят другой программой');
await page.click(btn);
await fail('service-not-allowed', 'Браузер не разрешил службу распознавания речи');
await page.click(btn);
await fail('bad-grammar', 'Голосовой ввод остановился');
await page.click(btn);
await page.evaluate(() => window.__recs.at(-1).onerror({ error: 'network' }));
await page.waitForTimeout(150);
const code = await page.evaluate(() => {
  const t = document.querySelector('[data-toasts] .toast');
  const c = t?.querySelector('.toast__code');
  if (!c) return null;
  const px = (el) => parseFloat(getComputedStyle(el).fontSize);
  return { text: c.textContent, smaller: px(c) < px(t), sticky: t.classList.contains('toast--sticky'), close: !!t.querySelector('.toast__close') };
});
check('тост ошибки: код мелко под текстом, не исчезает сам, есть крестик', code?.text === 'Код: network' && code.smaller && code.sticky && code.close, code);
await page.click('[data-toasts] .toast__close');
await page.waitForTimeout(700);
check('крестик закрывает тост', (await toasts()).length === 0, await toasts());
await page.click(btn);
for (let i = 0; i < 5; i += 1) await page.evaluate(() => window.__recs.at(-1).onend?.());
check('перезапуски не бесконечны: после пустых onend запись остановлена', (await page.getAttribute(btn, 'aria-pressed')) === 'false');
await page.evaluate(() => document.querySelectorAll('[data-toasts] .toast').forEach((e) => e.remove()));

console.log('\nМикрофон и Permissions-Policy');
const pol = await page.evaluate(() => ({ mic: document.featurePolicy?.allowsFeature('microphone'), camera: document.featurePolicy?.allowsFeature('camera') }));
check('страница задачи пускает микрофон (Permissions-Policy microphone=(self)), камера закрыта', pol.mic === true && pol.camera === false, pol);
const notAllowed = async (p, sel) => {
  await p.click(sel);
  await p.evaluate(() => window.__recs.at(-1).onerror({ error: 'not-allowed' }));
  await p.waitForSelector('[data-toasts] .toast');
  const t = await p.locator('[data-toasts] .toast').allInnerTexts();
  await p.evaluate(() => document.querySelectorAll('[data-toasts] .toast').forEach((e) => e.remove()));
  return t.join(' | ');
};
// Сайт, где сервер (или хостинг) закрыл микрофон заголовком: сообщение называет заголовок, а не настройки браузера.
const closeMic = async (route) => {
  const res = await route.fetch();
  await route.fulfill({ response: res, headers: { ...res.headers(), 'permissions-policy': 'camera=(), microphone=()' } });
};
// Несохранённая диктовка из блоков выше вернётся черновиком: восстанавливаем, её сохранение проверяется ниже.
const reopen = async () => {
  await openNote(page);
  const restore = page.getByRole('button', { name: 'Восстановить черновик' });
  await restore.waitFor({ timeout: 2000 }).then(() => restore.click(), () => {});
};
await page.route(taskUrl, closeMic);
await reopen();
const viaPolicy = await notAllowed(page, btn);
check('not-allowed при microphone=(): «настройкой сервера», код not-allowed/policy', /Permissions-Policy/.test(viaPolicy) && /Код: not-allowed\/policy/.test(viaPolicy), viaPolicy);
await page.unroute(taskUrl, closeMic);
await reopen();
await context.grantPermissions(['microphone'], { origin: BASE });
const viaGranted = await notAllowed(page, btn);
check('not-allowed при разрешённом микрофоне: про настройки системы, код not-allowed/granted', /настройках системы/.test(viaGranted) && /Код: not-allowed\/granted/.test(viaGranted), viaGranted);
await context.clearPermissions();

console.log('\nРежим HTML');
await page.click(btn);
await page.click(`${ed} [data-tool="source"]`);
check('режим HTML: запись остановлена, кнопка отключена', (await page.locator(btn).isDisabled()) && (await page.getAttribute(btn, 'aria-pressed')) === 'false');
await page.click(`${ed} [data-tool="source"]`);
check('после возврата кнопка снова доступна', !(await page.locator(btn).isDisabled()));

console.log('\nКлавиатура');
await page.focus(btn);
await page.keyboard.press('Enter');
check('Enter на кнопке включает запись', (await page.getAttribute(btn, 'aria-pressed')) === 'true');
await page.keyboard.press('Space');
check('Space выключает', (await page.getAttribute(btn, 'aria-pressed')) === 'false');

console.log('\nОтправка и закрытие останавливают запись');
await page.click(`${ed} .ProseMirror p:nth-of-type(2)`);
await page.click(btn);
await page.evaluate(() => window.__say('', 'недосказанное'));
const rec = await page.evaluate(() => window.__recs.length);
await page.keyboard.press('Control+Enter');
await page.waitForFunction(() => document.querySelectorAll('.ProseMirror').length === 0 || !document.querySelector('[data-tool="voice"]'), null, { timeout: 8000 }).catch(() => {});
const saved = (await s.api(`/notes/${note.id}`)).data;
check('сохранено без interim', saved.html.includes('Привет мир') && !saved.html.includes('недосказанное'), saved.html);
check('после отправки запись остановлена (abort)', (await page.evaluate((n) => window.__recs.slice(n - 1).every((r) => r.aborts >= 1), rec)));

console.log('\nМинимальный редактор и общий список');
await page.goto(taskUrl);
await page.click('[data-v="talk"]');
await page.waitForSelector('.compose .ProseMirror');
check('в комментарии кнопки нет (но панель есть)', (await page.locator('.compose .toolbar').count()) === 1 && (await page.locator('.compose [data-tool="voice"]').count()) === 0);

console.log('\nТемы и ширины');
for (const theme of ['light', 'dark', 'cold']) {
  await context.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  await openNote(page);
  await page.click(`${ed} .ProseMirror p:nth-of-type(1)`);
  await page.click(btn);
  const look = await page.evaluate((id) => {
    const q = (sel) => document.querySelector(`#note-${id} ${sel}`);
    const b = q('[data-tool="voice"]');
    const cs = getComputedStyle(b);
    const dot = getComputedStyle(q('.voice-dot__pulse'));
    return { bg: cs.backgroundColor, fg: cs.color, dot: dot.backgroundColor, ink: getComputedStyle(document.body).getPropertyValue('--ink').trim() };
  }, note.id);
  check(`${theme}: кнопка залита, цвет читается`, look.bg !== look.fg && !/rgba\(0, 0, 0, 0\)/.test(look.bg) && !/rgba\(0, 0, 0, 0\)/.test(look.dot), look);
  await page.evaluate(() => window.__say('', 'промежуточный'));
  const interim = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('.voice-interim')).color; const p = getComputedStyle(document.querySelector('.ProseMirror')).color; return [c, p]; });
  check(`${theme}: interim приглушён относительно текста`, interim[0] !== interim[1], interim);
  await page.hover(btn);
  const tr = await page.evaluate((id) => getComputedStyle(document.querySelector(`#note-${id} [data-tool="voice"]`)).transform, note.id);
  check(`${theme}: при наведении без движения`, tr === 'none', tr);
  await page.screenshot({ path: `${SHOTS}/voice-${theme}-1440.png` });
  await page.click(btn);
  await page.click(btn);
  await page.evaluate(() => window.__recs.at(-1).onerror({ error: 'audio-capture' }));
  await page.waitForSelector('[data-toasts] .toast__code');
  await page.waitForTimeout(400);
  const ratio = await page.evaluate(() => {
    const rgb = (c) => c.match(/[\d.]+/g).map(Number);
    const lum = ([r, g, b]) => [r, g, b].map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
    const t = document.querySelector('[data-toasts] .toast');
    const c = document.querySelector('[data-toasts] .toast__code');
    const bg = rgb(getComputedStyle(t).backgroundColor);
    const fg = rgb(getComputedStyle(c).color);
    const a = parseFloat(getComputedStyle(c).opacity);
    const mixed = fg.slice(0, 3).map((v, i) => v * a + bg[i] * (1 - a));
    const [l1, l2] = [lum(mixed), lum(bg)].sort((x, y) => y - x);
    return Math.round(((l1 + 0.05) / (l2 + 0.05)) * 100) / 100;
  });
  check(`${theme}: код в тосте ошибки читается (контраст ≥ 4.5)`, ratio >= 4.5, ratio);
  await page.screenshot({ path: `${SHOTS}/voice-error-${theme}-1440.png` });
  await page.evaluate(() => document.querySelectorAll('[data-toasts] .toast').forEach((e) => e.remove()));
}
await page.setViewportSize({ width: 1920, height: 1000 });
await openNote(page);
await page.click(btn);
check('1920: кнопка и индикатор видны, страница не шире окна', (await page.locator(`${ed} .voice-dot`).isVisible()) && (await page.evaluate(() => document.documentElement.scrollWidth)) <= 1920);
await page.screenshot({ path: `${SHOTS}/voice-recording-1920.png` });
await page.click(btn);

console.log('\nТелефон 390');
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await phone.addCookies((await context.cookies()).filter((c) => c.name !== 'office_theme'));
await phone.addInitScript(MOCK);
const pp = await phone.newPage();
wire(pp);
await openNote(pp);
const box = await pp.locator(btn).boundingBox();
check('390: кнопка ≥ 40 px', box && box.width >= 40 && box.height >= 40, box);
await pp.locator(btn).scrollIntoViewIfNeeded();
await pp.tap(btn);
check('390: нажатие включает запись', (await pp.getAttribute(btn, 'aria-pressed')) === 'true');
check('390: страница не прокручивается вбок', (await pp.evaluate(() => document.documentElement.scrollWidth)) <= 390);
const bar = await pp.evaluate((id) => { const t = document.querySelector(`#note-${id} .toolbar`); return [t.scrollWidth > t.clientWidth, getComputedStyle(t).overflowX]; }, note.id);
check('390: панель прокручивается по горизонтали', bar[0] && bar[1] === 'auto', bar);
await pp.screenshot({ path: `${SHOTS}/voice-recording-390.png` });
await phone.close();

console.log('\nЗаголовки');
check('CSP страницы задачи отдана и не содержит media/microphone-разрешений для нашего кода (сверяет browser-sec)', cspSeen.length > 0 && cspSeen.every((c) => c !== ''), cspSeen);
check('в консоли и промисах нет ошибок', errors.length === 0, errors);
await browser.close();
summary();
