// Снимок разметки страницы плана и итога мастера со стенда в макеты docs/design/plan.html и plan-wizard.html (DECISIONS № 314, 325).
// Скрипты убираются, ссылки ведут на макеты. Запуск: STAND_DIR=... node tools/stand/snapshot-plan.mjs (стенд поднят)
import '../../tests/dom.mjs';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Session, BASE } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

const s = await new Session().login();
await Promise.all((await s.api('/plan')).data.items.map((i) => s.api(`/plan/${i.id}`, { method: 'DELETE' })));
await s.api('/plan', {
  method: 'POST',
  body: {
    items: [
      { title: 'Сдать отчёт за квартал', sector: 'do', steps: ['Собрать цифры по проектам', 'Свериться с клиентом', 'Отправить'] },
      { title: 'Позвонить в банк по счёту', sector: 'do', steps: [] },
      { title: 'Оплатить хостинг', sector: 'quick', steps: [] },
      { title: 'Записаться к врачу', sector: 'plan', steps: ['Выбрать клинику', 'Выбрать время'] },
      { title: 'Разобрать старые папки', sector: 'drop', steps: [] },
    ],
  },
});
const first = (await s.api('/plan')).data.items[1];
await s.api(`/plan/${first.id}`, { method: 'PATCH', body: { done: true } });

const { chromium } = loadPlaywright();
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
await page.goto(BASE + '/wp-login.php');
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await Promise.all([page.waitForURL((u) => !u.pathname.includes('wp-login')), page.click('#wp-submit')]);

const wrap = (name, body, bodyClass) => `<!DOCTYPE html>
<html lang="ru"><head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${name} · макет · Онлайн-офис</title>
<meta name="robots" content="noindex, nofollow">
<link rel="stylesheet" href="css/fonts.css">
<link rel="stylesheet" href="../../src/css/tokens.css">
<link rel="stylesheet" href="../../src/css/app.css">
<link rel="stylesheet" href="../../src/css/phone.css" media="(max-width: 720px)">
</head>
<body class="${bodyClass}">
${body}
</body></html>
`;

const mock = (html) => {
  let body = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>'));
  const bodyClass = /<body class="([^"]*)"/.exec(body)?.[1] ?? '';
  body = body.replace(/^<body[^>]*>/, '');
  body = body.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<dialog[\s\S]*?<\/dialog>/g, '');
  const origin = BASE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  body = body.replace(new RegExp(`href="${origin}/"`, 'g'), 'href="home.html"')
    .replace(new RegExp(`href="${origin}/plan/"`, 'g'), 'href="plan.html"')
    .replace(new RegExp(`href="${origin}/project/\\d+/"`, 'g'), 'href="project.html"')
    .replace(new RegExp(`href="${origin}/[^"]*"`, 'g'), 'href="#"')
    .replace(/<a ([^>]*)href="\/[^"]*"/g, '<a $1href="#"')
    .replace(/<div class="toasts"[\s\S]*?<\/div>/, '');
  return { body: body.trim(), bodyClass };
};

await page.goto(`${BASE}/plan/`);
await page.waitForLoadState('networkidle');
let m = mock(await page.content());
writeFileSync(fileURLToPath(new URL('../../docs/design/plan.html', import.meta.url)), wrap('plan', m.body, m.bodyClass));

await page.click('[data-plan-start]');
await page.fill('.wiz__area', 'сдать отчёт\nоплатить хостинг\nзаписаться к врачу\nразобрать старые папки');
await page.getByRole('button', { name: 'Разобрать', exact: true }).click();
const answers = [['Сегодня', 'Критично', '120', 'недели'], ['1–2 дня', 'Буду нервничать', '30'], ['2 недели', 'Потеря времени/денег', '240'], ['Без срока', 'Ничего не случится', '60']];
for (const [due, impact, from] of answers) {
  await page.getByText(due, { exact: true }).click();
  await page.getByText(impact, { exact: true }).click();
  await page.selectOption('.wiz__time select >> nth=0', from);
  if (due === 'Сегодня') await page.fill('.wiz__area', '- собрать цифры\n- отправить');
  await page.locator('.wiz__actions .btn--primary').click();
}
await page.getByRole('button', { name: 'К итогу' }).click();
await page.waitForTimeout(700);
m = mock(await page.content());
writeFileSync(fileURLToPath(new URL('../../docs/design/plan-wizard.html', import.meta.url)), wrap('plan-wizard', m.body, m.bodyClass));

await browser.close();
await Promise.all((await s.api('/plan')).data.items.map((i) => s.api(`/plan/${i.id}`, { method: 'DELETE' })));
console.log('plan.html и plan-wizard.html записаны');
