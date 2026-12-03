// Сценарий в headless Chrome: страница «Путь к цели», вкладка «Заметки» (шаг 28): стартовые теги (один раз), быстрая заметка (название и Enter),
// подробная форма с лёгким редактором (жирный, списки, пункты с галочками, ссылка) и голосовым вводом (SpeechRecognition — макет), срочность,
// теги, избранное, галочки в карточке, правка и отмена, проверки формы, окно «Теги» (создать, переименовать, перекрасить, удалить с заметок),
// сортировка и фильтры с запоминанием в браузере, поиск, удаление, чужая разметка в названии, три темы с контрастом, 1440, 1920, 390,
// наведение без движения, консоль. Запуск: node tools/stand/browser-goal-path-notes.mjs (стенд поднят up.sh)
import { mkdirSync } from 'node:fs';
import { Session, BASE, check, summary, ioMenu } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

process.on('uncaughtException', (e) => {
  console.log(`  FAIL сценарий оборвался → ${String(e).slice(0, 1600)}`);
  process.exit(1);
});

const { chromium } = loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });
const s = await new Session().login();
const stamp = String(Date.now());
const word = [...stamp].map((d) => 'бвгджзклмн'[Number(d)]).join('');
const groups = (await s.api('/groups')).data;
const proj = (await s.api('/projects', { method: 'POST', body: { title: `Заметки ${word}`, group_id: groups[0].id } })).data;
const PID = proj.id;
const KEY = 'goal-path';
await s.api(`/projects/${PID}/tools/${KEY}`, { method: 'PATCH', body: { enabled: true } });
const server = async () => (await s.api(`/projects/${PID}/tools/${KEY}/values`)).data.values;
const put = (values) => s.api(`/projects/${PID}/tools/${KEY}/values`, { method: 'PATCH', body: { values } });
const notesOf = async () => Object.entries(await server()).filter(([k]) => k.startsWith('note.')).map(([k, x]) => ({ id: k.slice(5), ...JSON.parse(x) }));
const tagsOf = async () => Object.entries(await server()).filter(([k]) => k.startsWith('tag.')).map(([k, x]) => ({ id: k.slice(4), ...JSON.parse(x) }));
const saved = async (pg) => { await pg.waitForTimeout(150); await pg.waitForFunction(() => !document.querySelector('main[data-tool-page]').dataset.saving); };
const stampAt = (minutes) => new Date(Date.now() + minutes * 60000).toISOString().slice(0, 19) + 'Z';

const MOCK = `(() => {
  window.__recs = [];
  class Rec { constructor() { window.__recs.push(this); } start() {} abort() {} stop() {} }
  window.SpeechRecognition = Rec;
  window.__say = (final) => { const r = window.__recs.at(-1); r.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: final }], { isFinal: true })] }); };
})();`;

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const errors = [];
const watch = (pg) => {
  pg.on('pageerror', (e) => errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/status of 40[34]|Failed to load resource/.test(m.text())) errors.push(m.text()); });
};
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1, acceptDownloads: true, timezoneId: 'UTC', permissions: ['clipboard-read', 'clipboard-write'] });
await ctx.addInitScript(MOCK);
const theme = (name) => ctx.addCookies([{ name: 'office_theme', value: name, url: BASE }]);
// Правая колонка проекта сужает страницу; сценарий меряет раскладку страницы на полной ширине, поэтому колонка свёрнута (кука office_side=0).
await ctx.addCookies([{ name: 'office_side', value: '0', url: BASE }]);
const page = await ctx.newPage();
watch(page);
await page.goto(`${BASE}/wp-login.php`);
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await Promise.all([page.waitForURL((u) => !u.pathname.includes('wp-login')), page.click('#wp-submit')]);
await theme('light');
const open = async () => {
  await page.goto(`${BASE}/project/${PID}/tool/${KEY}/`);
  await page.waitForSelector('[data-gp-root][data-ready]');
  await page.click('#gp-tab-notes');
  await page.waitForSelector('.gn-quick');
};
const quick = page.locator('.gn-quick input');
const cards = page.locator('.gn-note');
const titles = () => page.$$eval('.gn-note__t', (e) => e.map((x) => x.textContent));
const form = page.locator('form.gn-form');
const tagsDlg = page.locator('dialog[open].dialog--gp');
const confirmOk = async () => { await page.locator('dialog[open].dialog .btn--danger').click(); };
const waitList = (n) => page.waitForFunction((k) => document.querySelectorAll('.gn-note').length === k, n);

console.log('Вкладка и стартовые теги');
await page.goto(`${BASE}/project/${PID}/tool/${KEY}/`);
await page.waitForSelector('[data-gp-root][data-ready]');
check('три вкладки: «Путь», «Статистика», «Заметки»', (await page.$$eval('.gz-tab', (t) => t.map((x) => x.textContent))).join('|') === 'Путь|Статистика|Заметки');
check('до открытия вкладки заметки не созданы, теги не заведены', Object.keys(await server()).length === 0);
await page.click('#gp-tab-notes');
await page.waitForSelector('.gn-quick');
await saved(page);
let tg = await tagsOf();
check('стартовые теги «на потом» и «срочно» и отметка созданы', tg.map((t) => t.n).sort().join() === 'на потом,срочно' && (await server())['cfg.seed'] === '1', tg);
check('пустая вкладка: подсказка про быструю заметку, счётчика нет', (await page.locator('.gn .gp-empty').textContent()).includes('Заметок пока нет') && (await page.locator('.gn-count').textContent()) === '');
await page.reload();
await page.waitForSelector('[data-gp-root][data-ready]');
check('после перезагрузки вкладка «Заметки» остаётся открытой, теги не задвоились', (await page.getAttribute('#gp-tab-notes', 'aria-selected')) === 'true' && (await tagsOf()).length === 2);
await page.click('.gn-bar .gz-btn:has-text("Теги")');
check('окно «Теги заметок»: два стартовых тега, «2 из 20»', await tagsDlg.isVisible() && (await tagsDlg.locator('.gn-tagrow').count()) === 2 && (await tagsDlg.textContent()).includes('Теги: 2 из 20'));
await tagsDlg.locator('.gn-tagrow').filter({ has: page.locator('input[aria-label="Название тега «на потом»"]') }).locator('.gp-ib').click();
check('удаление тега, не стоящего ни на одной заметке: текст подтверждения', (await page.locator('dialog[open].dialog >> text=не стоит ни на одной заметке').count()) === 1);
await confirmOk();
await saved(page);
check('тег «на потом» удалён', (await tagsOf()).map((t) => t.n).join() === 'срочно');
await tagsDlg.locator('button:has-text("Закрыть")').click();
await page.reload();
await page.waitForSelector('[data-gp-root][data-ready]');
await page.waitForSelector('.gn-quick');
await page.waitForTimeout(500);
check('после перезагрузки удалённый стартовый тег не вернулся', (await tagsOf()).map((t) => t.n).join() === 'срочно');
await page.click('.gn-bar .gz-btn:has-text("Теги")');
await tagsDlg.locator('.gn-tagadd input').fill('на потом');
await tagsDlg.locator('button:has-text("Добавить тег")').click();
await saved(page);
await tagsDlg.locator('button:has-text("Закрыть")').click();
tg = await tagsOf();
check('«на потом» создан заново вручную', tg.length === 2 && tg.some((t) => t.n === 'на потом'));
const T_LATER = tg.find((t) => t.n === 'на потом').id;
const T_URGENT = tg.find((t) => t.n === 'срочно').id;

console.log('Быстрая заметка');
await quick.press('Enter');
await page.waitForTimeout(300);
check('пустое название и Enter ничего не создают', (await notesOf()).length === 0);
await quick.fill('Купить хлеб');
await quick.press('Enter');
await waitList(1);
await saved(page);
let notes = await notesOf();
check('заметка на сервере: название, пустое описание, не срочная, без тегов, даты', notes.length === 1 && notes[0].t === 'Купить хлеб' && notes[0].h === '' && notes[0].u === 0 && notes[0].f === 0 && notes[0].g.length === 0 && notes[0].c === notes[0].m && /Z$/.test(notes[0].c), notes);
check('поле очищено и в фокусе, счётчик «Показано 1 из 1 заметки»', (await quick.inputValue()) === '' && (await quick.evaluate((e) => e === document.activeElement)) && (await page.locator('.gn-count').textContent()) === 'Показано 1 из 1 заметки');
await quick.fill('<img src=x onerror=window.__xss=1> Позвонить');
await quick.press('Enter');
await waitList(2);
await quick.fill('  Идея   с   пробелами  ');
await quick.press('Enter');
await waitList(3);
await saved(page);
check('чужая разметка в названии выведена текстом, скрипт не выполнился', (await titles()).includes('<img src=x onerror=window.__xss=1> Позвонить') && (await page.evaluate(() => window.__xss)) === undefined && (await page.locator('.gn-note img').count()) === 0);
check('лишние пробелы в названии схлопнуты', (await notesOf()).some((n) => n.t === 'Идея с пробелами'));
check('сумма: три заметки без выбранных фильтров', (await page.locator('.gn-count').textContent()) === 'Показано 3 из 3 заметок');

console.log('Подробная заметка: редактор, голос, срочность, теги, избранное');
await page.click('.gn-quick .gz-btn:has-text("Подробная заметка")');
await form.waitFor();
await page.waitForSelector('.gn-form .ProseMirror');
const tools = await page.$$eval('.gn-ed__tb [data-tool]', (b) => b.map((x) => x.dataset.tool));
check('лёгкая панель: жирный, курсив, выделение, ссылка, галочки, маркеры, номера и голос', ['bold', 'italic', 'mark', 'link', 'checks', 'list', 'list-ol', 'voice'].every((t) => tools.includes(t)) && !tools.includes('table') && !tools.includes('image') && !tools.includes('source'), tools);
check('панель редактора над полем, а не внизу: в форме', await form.locator('.gn-ed__tb').isVisible());
await form.locator('input[aria-label="Название заметки"]').fill('Подготовить подарок');
await form.locator('.ProseMirror').click();
await page.keyboard.press('Control+b');
await page.keyboard.type('Важно');
await page.keyboard.press('Control+b');
await page.keyboard.type(' до пятницы');
await page.keyboard.press('Enter');
await form.locator('[data-tool="checks"]').click();
await page.keyboard.type('молоко');
await page.keyboard.press('Enter');
await page.keyboard.type('хлеб');
await page.keyboard.press('Enter');
await page.keyboard.press('Enter');
await form.locator('[data-tool="list"]').click();
await page.keyboard.type('пункт маркера');
const mic = form.locator('[data-tool="voice"]');
check('микрофон в лёгком виде есть и выключен', await mic.isVisible() && (await mic.getAttribute('aria-pressed')) === 'false' && (await mic.getAttribute('aria-label')) === 'Голосовой ввод');
await page.keyboard.press('Enter');
await page.keyboard.press('Enter');
await mic.click();
check('нажатие включает запись: «Говорите…»', (await mic.getAttribute('aria-pressed')) === 'true' && await form.locator('.voice-dot').isVisible() && (await page.evaluate(() => window.__recs.length)) === 1);
await page.evaluate(() => window.__say('позвонить маме'));
await page.waitForFunction(() => document.querySelector('.gn-form .ProseMirror').textContent.includes('Позвонить маме'));
check('распознанный фрагмент встал в описание с заглавной', (await form.locator('.ProseMirror').textContent()).includes('Позвонить маме'));
await mic.click();
check('повторное нажатие выключает запись', (await mic.getAttribute('aria-pressed')) === 'false');
await form.locator('.gn-seg--2').click();
check('срочность выбрана: «Срочно» отмечена, «Не срочно» нет', (await form.locator('.gn-seg--2').getAttribute('aria-checked')) === 'true');
await form.locator('.gn-chip--pick:has-text("срочно")').click();
await form.locator('.gn-chip--pick:has-text("на потом")').click();
check('теги отмечены кнопками с текстом (aria-pressed)', (await form.locator('.gn-chip--pick[aria-pressed="true"]').count()) === 2);
await form.locator('.check-row input').check();
await form.locator('button[type="submit"]').click();
await form.waitFor({ state: 'detached' });
await saved(page);
notes = await notesOf();
const full = notes.find((n) => n.t === 'Подготовить подарок');
check('на сервере: срочность 2, избранное, два тега, описание со списком с галочками и жирным', full && full.u === 2 && full.f === 1 && full.g.length === 2 && full.h.includes('<strong>Важно</strong>') && full.h.includes('data-type="taskList"') && full.h.includes('молоко') && full.h.includes('<ul>') && full.h.includes('Позвонить маме'), full);
check('в описании нет обёрток редактора (label, input, div)', full && !/<label|<input|<div/.test(full.h), full?.h);
check('срочная заметка встала первой, хотя создана последней', (await titles())[0] === 'Подготовить подарок');
const first = cards.first();
check('срочная: подпись «Срочно» со значком, избранное нажато, два тега, без дат', (await first.locator('.gn-urg--2').textContent()).includes('Срочно') && (await first.locator('.gn-urg--2 svg').count()) === 1 && (await first.locator('.gn-star').getAttribute('aria-pressed')) === 'true' && (await first.locator('.gn-chip').count()) === 2 && (await first.locator('.gn-dates').count()) === 0 && !(await first.textContent()).includes('Создана'));
check('описание в карточке: жирный, два пункта с галочками, маркер', (await first.locator('.gn-rich strong').textContent()) === 'Важно' && (await first.locator('.gn-task').count()) === 2 && (await first.locator('.gn-rich ul:not(.gn-tasks) li').count()) === 1);
await first.locator('.gn-task__box').first().check();
await saved(page);
const ticked = (await notesOf()).find((n) => n.t === 'Подготовить подарок');
check('галочка в карточке сохраняется: первый пункт отмечен, второй нет, изменена позже создания или равна', /data-checked="true"[^>]*>.*?молоко/.test(ticked.h) && /data-checked="false"[^>]*>.*?хлеб/.test(ticked.h) && ticked.m >= ticked.c, ticked.h);
check('пункт с галочкой зачёркнут', (await first.locator('.gn-task[data-checked="true"] .gn-task__t').evaluate((e) => getComputedStyle(e).textDecorationLine)) === 'line-through');

console.log('Правка, отмена, проверки формы');
await first.locator('.gp-ib[aria-label^="Изменить"]').click();
await form.waitFor();
await page.waitForSelector('.gn-form .ProseMirror');
check('форма правки заполнена: название, срочность, теги, избранное, описание', (await form.locator('input[aria-label="Название заметки"]').inputValue()) === 'Подготовить подарок' && (await form.locator('.gn-seg__b[aria-checked="true"]').textContent()) === 'Срочно' && (await form.locator('.gn-chip--pick[aria-pressed="true"]').count()) === 2 && await form.locator('.check-row input').isChecked() && (await form.locator('.ProseMirror').textContent()).includes('молоко'));
check('редактируемая заметка из списка убрана (одна копия на экране)', (await titles()).includes('Подготовить подарок') === false);
await page.keyboard.press('Escape');
await form.waitFor({ state: 'detached' });
check('Escape закрывает форму без записи', (await titles()).includes('Подготовить подарок') && JSON.stringify((await notesOf()).find((n) => n.id === full.id)) === JSON.stringify(ticked));
await cards.first().locator('.gp-ib[aria-label^="Изменить"]').click();
await form.waitFor();
await form.locator('input[aria-label="Название заметки"]').fill('');
await form.locator('button[type="submit"]').click();
check('пустое название: сообщение, форма открыта, ничего не записано', (await form.locator('.gp-msg').textContent()).includes('Введи название') && await form.isVisible());
await form.locator('input[aria-label="Название заметки"]').fill('Подготовить подарок маме');
await form.locator('.ProseMirror').click();
await page.keyboard.press('Control+End');
await page.keyboard.insertText('я'.repeat(6100));
await form.locator('button[type="submit"]').click();
check('описание длиннее предела: сообщение со счётом знаков', (await form.locator('.gp-msg').textContent()).includes('слишком длинное') && (await notesOf()).find((n) => n.id === full.id).t === 'Подготовить подарок');
await form.locator('.ProseMirror').click();
await page.keyboard.press('Control+a');
await page.keyboard.press('Backspace');
await page.keyboard.type('Новый текст');
await form.locator('.gn-seg--1').click();
await form.locator('.gn-chip--pick:has-text("на потом")').click();
await form.locator('button[type="submit"]').click();
await form.waitFor({ state: 'detached' });
await saved(page);
const edited = (await notesOf()).find((n) => n.id === full.id);
check('правка записана: название, срочность 1, один тег; дата создания та же, изменения не раньше', edited.t === 'Подготовить подарок маме' && edited.h.includes('Новый текст') && !edited.h.includes('молоко') && edited.u === 1 && edited.g.join() === T_URGENT && edited.c === full.c && edited.m >= ticked.m, edited);
check('«Важно» — подпись со значком, карточка без красного фона', (await cards.filter({ hasText: 'Подготовить подарок маме' }).locator('.gn-urg--1').textContent()).includes('Важно'));
await cards.filter({ hasText: 'Подготовить подарок маме' }).locator('.gp-ib[aria-label^="Изменить"]').click();
await form.waitFor();
await form.locator('input[aria-label="Название заметки"]').fill('Что-то другое');
await page.click('.gn-quick .gz-btn:has-text("Подробная заметка")');
check('открыть вторую форму при несохранённой правке: вопрос', (await page.locator('dialog[open].dialog >> text=несохранённые изменения').count()) === 1);
await page.locator('dialog[open].dialog button:has-text("Отменить")').click();
check('«Отменить» оставляет форму с набранным', (await form.locator('input[aria-label="Название заметки"]').inputValue()) === 'Что-то другое');
await form.locator('button:has-text("Отменить")').click();
await form.waitFor({ state: 'detached' });

console.log('Окно «Теги»: создать, переименовать, перекрасить, удалить');
await page.click('.gn-bar .gz-btn:has-text("Теги")');
await tagsDlg.locator('.gn-tagadd input').fill('клиенты');
await tagsDlg.locator('.gn-tagadd .gp-color[aria-label="Цвет 4"]').click();
await tagsDlg.locator('button:has-text("Добавить тег")').click();
await saved(page);
let clients = (await tagsOf()).find((t) => t.n === 'клиенты');
check('новый тег «клиенты» цвета 4 на сервере', clients && clients.c === 4 && clients.o > 2, clients);
await tagsDlg.locator('.gn-tagadd input').fill('Клиенты');
await tagsDlg.locator('button:has-text("Добавить тег")').click();
check('такое же название (другой регистр): сообщение, тег не создан', (await tagsDlg.locator('.gp-msg').textContent()).includes('уже есть') && (await tagsOf()).length === 3);
await tagsDlg.locator('.gn-tagadd input').fill('');
const row = tagsDlg.locator('.gn-tagrow').filter({ has: page.locator('input[aria-label="Название тега «клиенты»"]') });
await row.locator('.gn-tagname').fill('клиенты и заказы');
await row.locator('.gn-tagname').press('Enter');
await saved(page);
check('переименование Enter: на сервере новое название, окно не закрылось', (await tagsOf()).some((t) => t.id === clients.id && t.n === 'клиенты и заказы') && await tagsDlg.isVisible());
await tagsDlg.locator('.gn-tagrow').filter({ has: page.locator('input[aria-label="Название тега «клиенты и заказы»"]') }).locator('.gp-color[aria-label^="Цвет 6"]').click();
await saved(page);
check('перекраска: цвет 6', (await tagsOf()).find((t) => t.id === clients.id).c === 6);
await tagsDlg.locator('.gn-tagrow').filter({ has: page.locator('input[aria-label="Название тега «клиенты и заказы»"]') }).locator('.gn-tagname').fill('срочно');
await tagsDlg.locator('.gn-tagrow').filter({ has: page.locator('input[aria-label="Название тега «клиенты и заказы»"]') }).locator('.gn-tagname').press('Enter');
check('переименование в уже занятое название: отказ, прежнее на месте', (await tagsDlg.locator('.gp-msg').textContent()).includes('уже есть') && (await tagsOf()).find((t) => t.id === clients.id).n === 'клиенты и заказы');
await tagsDlg.locator('button:has-text("Закрыть")').click();
// тег на двух заметках, потом удаление
await put({ [`note.n0000001`]: JSON.stringify({ t: 'С тегом А', h: '', f: 0, u: 0, g: [clients.id, T_URGENT], c: stampAt(-300), m: stampAt(-300) }), [`note.n0000002`]: JSON.stringify({ t: 'С тегом Б', h: '', f: 0, u: 0, g: [clients.id], c: stampAt(-290), m: stampAt(-290) }) });
await page.reload();
await page.waitForSelector('[data-gp-root][data-ready]');
await page.waitForSelector('.gn-quick');
check('теги в карточках: цветной маркер и название текстом', (await cards.filter({ hasText: 'С тегом А' }).locator('.gn-chip').allTextContents()).join() === 'клиенты и заказы,срочно');
await page.click('.gn-bar .gz-btn:has-text("Теги")');
await tagsDlg.locator('.gn-tagrow').filter({ has: page.locator('input[aria-label="Название тега «клиенты и заказы»"]') }).locator('.gp-ib[aria-label^="Удалить"]').click();
check('удаление тега на двух заметках: подтверждение называет число заметок', (await page.locator('dialog[open].dialog >> text=снят с 2 заметок').count()) === 1);
await confirmOk();
await saved(page);
const after = await notesOf();
check('тег удалён, с заметок снят одной записью, «срочно» остался', !(await tagsOf()).some((t) => t.id === clients.id) && after.find((n) => n.id === 'n0000001').g.join() === T_URGENT && after.find((n) => n.id === 'n0000002').g.length === 0, after.filter((n) => ['n0000001', 'n0000002'].includes(n.id)));
check('даты изменения у заметок при снятии тега не сдвинулись', after.find((n) => n.id === 'n0000002').m === after.find((n) => n.id === 'n0000002').c);
await tagsDlg.locator('button:has-text("Закрыть")').click();

console.log('Сортировка, фильтры, поиск, запоминание');
await put({
  'note.s0000001': JSON.stringify({ t: 'Яблоки', h: '<p>купить на рынке</p>', f: 1, u: 0, g: [T_LATER], c: stampAt(-100), m: stampAt(-10) }),
  'note.s0000002': JSON.stringify({ t: 'Арбуз', h: '<p>до конца лета</p>', f: 0, u: 2, g: [T_URGENT], c: stampAt(-90), m: stampAt(-80) }),
  'note.s0000003': JSON.stringify({ t: 'Банан', h: '<ul><li>зелёные</li></ul><p>про Хлеб</p>', f: 1, u: 1, g: [T_URGENT, T_LATER], c: stampAt(-80), m: stampAt(-5) }),
  'note.s0000004': JSON.stringify({ t: 'Вишня', h: '', f: 0, u: 2, g: [], c: stampAt(-70), m: stampAt(-70) }),
});
await page.reload();
await page.waitForSelector('[data-gp-root][data-ready]');
await page.waitForSelector('.gn-quick');
const sel = (label) => {
  const n = page.locator(`select[aria-label="${label}"]`);
  n.selectOption = async (v) => {
    const i = await n.evaluate((e, x) => [...e.options].findIndex((o) => o.value === String(x)), v);
    await page.locator(`.gs:has(select[aria-label="${label}"]) .gs__b`).click();
    await page.locator(`.gs:has(select[aria-label="${label}"]) .gs__o`).nth(i).click();
  };
  return n;
};
const order = async () => (await titles()).filter((t) => ['Яблоки', 'Арбуз', 'Банан', 'Вишня'].includes(t));
check('по умолчанию «Вручную», срочные сверху: Вишня и Арбуз (новее изменена — выше)', (await order()).join() === 'Вишня,Арбуз,Банан,Яблоки', await order());
const allTitles = await titles();
check('срочные закреплены над остальными в общем списке', ['Вишня', 'Арбуз'].every((t) => allTitles.indexOf(t) < allTitles.indexOf('Банан')) && allTitles.slice(0, 2).sort().join() === 'Арбуз,Вишня', allTitles);
await sel('Сортировка').selectOption('title');
check('по названию при закреплении: срочные Арбуз, Вишня, затем А–Я', (await order()).join() === 'Арбуз,Вишня,Банан,Яблоки', await order());
await page.locator('.gn-pin input').uncheck();
check('без закрепления — чистый порядок по названию', (await order()).join() === 'Арбуз,Банан,Вишня,Яблоки', await order());
await sel('Сортировка').selectOption('created');
check('по дате создания: новее выше', (await order()).join() === 'Вишня,Банан,Арбуз,Яблоки', await order());
await sel('Сортировка').selectOption('changed');
check('по дате изменения: новее выше', (await order()).join() === 'Банан,Яблоки,Вишня,Арбуз', await order());
await page.reload();
await page.waitForSelector('[data-gp-root][data-ready]');
await page.waitForSelector('.gn-quick');
check('выбор сортировки и закрепления запомнен в браузере', (await sel('Сортировка').inputValue()) === 'changed' && !(await page.locator('.gn-pin input').isChecked()));
await sel('Фильтр по тегу').selectOption(T_URGENT);
check('фильтр по тегу «срочно»: Арбуз, Банан и «С тегом А»', (await order()).join() === 'Банан,Арбуз' && (await titles()).includes('С тегом А'), await titles());
check('счётчик показывает отобранное из всех', /^Показано \d+ из \d+ заметок$/.test(await page.locator('.gn-count').textContent()));
await page.locator('.gn-bar .gn-fav').click();
check('плюс «Избранное»: только Банан', (await order()).join() === 'Банан' && (await page.locator('.gn-fav').getAttribute('aria-pressed')) === 'true');
await sel('Фильтр по срочности').selectOption('2');
check('плюс срочность «Срочно»: ничего, сообщение и «Сбросить»', (await cards.count()) === 0 && (await page.locator('.gn .gp-empty').textContent()).includes('ничего нет') && await page.locator('.gn-bar >> text=Сбросить').isVisible());
await page.reload();
await page.waitForSelector('[data-gp-root][data-ready]');
await page.waitForSelector('.gn-quick');
check('фильтры (тег, избранное, срочность) запомнены после перезагрузки', (await sel('Фильтр по тегу').inputValue()) === T_URGENT && (await sel('Фильтр по срочности').inputValue()) === '2' && (await page.locator('.gn-fav').getAttribute('aria-pressed')) === 'true' && (await cards.count()) === 0);
await page.click('.gn-bar >> text=Сбросить');
check('«Сбросить» снимает фильтры и поиск, сортировка остаётся', (await sel('Фильтр по тегу').inputValue()) === '' && (await sel('Фильтр по срочности').inputValue()) === '' && (await sel('Сортировка').inputValue()) === 'changed' && (await cards.count()) >= 8);
await page.fill('.gn-search', 'хлеб');
check('поиск по названию и тексту описания без учёта регистра: «Купить хлеб» и «Банан» (в описании «Хлеб»)', (await titles()).sort().join() === 'Банан,Купить хлеб', await titles());
await page.fill('.gn-search', 'зелёные');
check('поиск находит текст внутри списка описания', (await titles()).join() === 'Банан');
await page.fill('.gn-search', 'такого нет нигде');
check('поиск без совпадений: сообщение', (await page.locator('.gn .gp-empty').textContent()).includes('ничего нет'));
await page.fill('.gn-search', '');
await page.reload();
await page.waitForSelector('[data-gp-root][data-ready]');
await page.waitForSelector('.gn-quick');
check('текст поиска после перезагрузки не хранится', (await page.inputValue('.gn-search')) === '');
await sel('Сортировка').selectOption('urgency');
await page.locator('.gn-pin input').check();

console.log('Порядок «Вручную»: кнопки, перетаскивание, оформление карточек');
await sel('Сортировка').selectOption('manual');
await page.locator('.gn-pin input').check();
const manualOrder = async () => (await order()).join();
check('сортировка «Вручную» есть в списке и выбрана', (await sel('Сортировка').inputValue()) === 'manual' && (await sel('Сортировка').locator('option').first().textContent()) === 'Вручную');
check('в «Вручную» у карточки ручка и кнопки «выше/ниже», подсказки про другую сортировку нет', (await cards.first().locator('.gn-grip').count()) === 1 && (await cards.first().locator('[aria-label*="выше"]').count()) === 1 && (await page.locator('.gn-hint').textContent()) === '');
const edge = (t) => page.evaluate((title) => {
  const li = [...document.querySelectorAll('.gn-note')].find((n) => n.querySelector('.gn-note__t').textContent === title);
  return { up: li.querySelector('[aria-label*="выше"]').disabled, down: li.querySelector('[aria-label*="ниже"]').disabled };
}, t);
check('крайние в группе срочных: у первой «выше» выключена, у последней «ниже»', (await edge('Вишня')).up === true && (await edge('Арбуз')).down === true && (await edge('Яблоки')).up === false);
await cards.filter({ hasText: 'Яблоки' }).locator('[aria-label*="выше"]').click();
await saved(page);
check('«выше» меняет порядок: Яблоки перед Бананом, срочные по-прежнему сверху', (await manualOrder()) === 'Вишня,Арбуз,Яблоки,Банан', await manualOrder());
const o1 = (await notesOf()).filter((n) => ['Яблоки', 'Банан'].includes(n.t)).map((n) => `${n.t}:${n.o}`).sort().join();
check('порядок записан на сервере целыми числами', /Банан:\d+/.test(o1) && /Яблоки:\d+/.test(o1) && o1.split(',').every((x) => Number.isInteger(Number(x.split(':')[1]))), o1);
await page.reload();
await page.waitForSelector('.gn-quick');
check('после перезагрузки порядок тот же', (await manualOrder()) === 'Вишня,Арбуз,Яблоки,Банан', await manualOrder());
await cards.filter({ hasText: 'Вишня' }).locator('[aria-label*="ниже"]').click();
await saved(page);
check('«ниже» внутри срочных: Арбуз и Вишня меняются, остальные на месте', (await manualOrder()) === 'Арбуз,Вишня,Яблоки,Банан', await manualOrder());
check('после кнопки фокус остался на карточке', await page.evaluate(() => document.activeElement?.closest('.gn-note')?.querySelector('.gn-note__t')?.textContent === 'Вишня'));
const dragTo = async (from, to, after) => {
  const a = await cards.filter({ hasText: from }).locator('.gn-grip').boundingBox();
  const b = await cards.filter({ hasText: to }).boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + (after ? b.width - 6 : 6), b.y + (after ? b.height - 6 : 6), { steps: 8 });
  await page.mouse.up();
  await saved(page);
};
await dragTo('Банан', 'Яблоки', false);
check('перетаскивание за ручку: Банан встал перед Яблоками', (await manualOrder()) === 'Арбуз,Вишня,Банан,Яблоки', await manualOrder());
await dragTo('Вишня', 'Банан', true).catch(() => {});
check('перетащить срочную в несрочные нельзя: порядок прежний', (await manualOrder()) === 'Арбуз,Вишня,Банан,Яблоки', await manualOrder());
await page.locator('.gn-pin input').uncheck();
await dragTo('Вишня', 'Яблоки', true);
{ const o = (await manualOrder()).split(','); check('при выключенном закреплении срочную можно поставить среди несрочных', o.indexOf('Вишня') === o.indexOf('Яблоки') + 1, o); }
await page.locator('.gn-pin input').check();
await sel('Сортировка').selectOption('title');
check('в другой сортировке ручек и «выше/ниже» нет, есть подсказка', (await page.locator('.gn-grip').count()) === 0 && (await page.locator('.gn-hint').textContent()).includes('«Вручную»'));
await sel('Сортировка').selectOption('manual');
await cards.first().scrollIntoViewIfNeeded();
await quick.fill('Груша');
await quick.press('Enter');
await saved(page);
check('новая заметка в «Вручную» встаёт первой среди несрочных', (await titles()).filter((t) => ['Груша', 'Банан', 'Яблоки'].includes(t))[0] === 'Груша', await titles());
const css = await page.evaluate(() => {
  const note = (t) => [...document.querySelectorAll('.gn-note')].find((n) => n.querySelector('.gn-note__t').textContent === t);
  const urg = note('Арбуз');
  const star = (n) => getComputedStyle(n).backgroundColor;
  return {
    urgShadow: getComputedStyle(urg).boxShadow, urgBg: star(urg), plain: star(note('Груша')), fav: star(note('Яблоки')), border: getComputedStyle(urg).borderLeftWidth,
    badge: getComputedStyle(urg.querySelector('.gn-urg')).boxShadow, badgeBg: getComputedStyle(urg.querySelector('.gn-urg')).backgroundColor,
    addBtn: getComputedStyle(document.querySelector('.gn-quick .gz-btn')).backgroundColor,
    tagsBtn: getComputedStyle([...document.querySelectorAll('.gn-bar .gz-btn')].find((b) => b.textContent.includes('Теги'))).backgroundColor,
    tabs: getComputedStyle(document.querySelector('.gp-head .gz-tabs')).backgroundColor, lane2: getComputedStyle(document.documentElement).getPropertyValue('--lane-2'),
  };
});
check('срочная карточка без цветной черты слева и без контура, фон как у остальных', !/inset 4px/.test(css.urgShadow) && css.border === '0px' && css.urgBg === css.plain, css);
check('«Избранное»: у избранной карточки свой фон (чисто белый в светлой теме)', css.fav === 'rgb(255, 255, 255)', css.fav);
check('бейдж срочности без контура, с подписью и значком', !/inset 0px 0px 0px 1.5px/.test(css.badge) && css.badgeBg !== 'rgba(0, 0, 0, 0)');
await put({ 'note.ck000001': JSON.stringify({ t: 'Список дел', h: '<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>готово</p></li><li data-type="taskItem" data-checked="false"><p>ещё нет</p></li></ul>', f: 0, u: 0, g: [], c: stampAt(-5), m: stampAt(-5), o: 0 }) });
await page.reload();
await page.waitForSelector('.gn-note');
const box = await page.evaluate(() => {
  const b = document.querySelector('.gn-task__box:checked');
  if (!b) return null;
  const root = getComputedStyle(document.documentElement);
  return { bg: getComputedStyle(b).backgroundColor, appearance: getComputedStyle(b).appearance, text: getComputedStyle(b.closest('.gn-task').querySelector('.gn-task__t')).color, deco: getComputedStyle(b.closest('.gn-task').querySelector('.gn-task__t')).textDecorationLine, tick: getComputedStyle(b, '::after').borderBottomColor, lane: getComputedStyle(document.documentElement).getPropertyValue('--lane-2').trim() };
});
const lum = (c) => c.match(/\d+/g).slice(0, 3).map(Number).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
check('выполненная галочка на светлой подложке, значок не ниже 3:1, не синяя; текст зачёркнут и приглушён', box !== null && box.appearance === 'none' && box.deco === 'line-through' && ratio(box.tick, box.bg) >= 3 && ratio(box.bg, 'rgb(253, 251, 247)') < 1.5, box);
check('кнопки-пилюли: «Добавить» и «Теги» одного цвета', css.addBtn === css.tagsBtn, css);
check('переключатель вкладок темнее фона карточек', css.tabs !== 'rgba(0, 0, 0, 0)');

console.log('Удаление и выгрузка');
await cards.filter({ hasText: 'Вишня' }).locator('.gp-ib[aria-label^="Удалить"]').click();
check('удаление заметки: вопрос с названием', (await page.locator('dialog[open].dialog >> text=«Вишня» будет удалена').count()) === 1);
await page.locator('dialog[open].dialog button:has-text("Отменить")').click();
check('«Отменить» заметку оставляет', (await notesOf()).some((n) => n.t === 'Вишня'));
await cards.filter({ hasText: 'Вишня' }).locator('.gp-ib[aria-label^="Удалить"]').click();
await confirmOk();
await saved(page);
check('удаление подтверждено: заметки нет на сервере и в списке', !(await notesOf()).some((n) => n.t === 'Вишня') && !(await titles()).includes('Вишня'));
await ioMenu(page, 'Скопировать все данные');
await page.waitForSelector('.toast:has-text("Скопировано")');
const text = await page.evaluate(() => navigator.clipboard.readText());
check('выгрузка Markdown содержит заметки и теги', text.includes('- note.s0000003: ') && text.includes(`- tag.${T_URGENT}: `), text.slice(0, 200));

console.log('Темы, ширины и контраст');
const geo = () => page.evaluate(() => {
  const top = (sel) => Math.round(document.querySelector(sel).getBoundingClientRect().top * 10) / 10;
  return { crumbs: top('.crumbs'), h1: top('h1'), nav: top('.navg'), hs: document.documentElement.scrollWidth - innerWidth };
});
const settle = () => page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
const contrast = async () => { await settle(); return contrastNow(); };
const contrastForm = async () => { await settle(); return contrastFormNow(); };
const contrastNow = () => page.evaluate(() => {
  const parse = (c) => { const k = c.match(/^color\(srgb ([^)]+)\)/); if (k) { const p = k[1].split(/[ /]+/).map(Number); return { r: p[0] * 255, g: p[1] * 255, b: p[2] * 255, a: p[3] ?? 1 }; } const m = c.match(/rgba?\(([^)]+)\)/); const p = m[1].split(/[ ,/]+/).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 }; };
  const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
  const lum = (c) => { const f = [c.r, c.g, c.b].map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const bgOf = (e) => { const chain = []; for (let n = e; n; n = n.parentElement) chain.push(n); let bg = { r: 255, g: 255, b: 255, a: 1 }; for (const n of chain.reverse()) bg = over(parse(getComputedStyle(n).backgroundColor), bg); return bg; };
  const of = (e, prop = 'color') => ratio(over(parse(getComputedStyle(e)[prop]), bgOf(e)), bgOf(e));
  const out = {};
  const pick = (name, sel, nth = 0, prop) => { const e = document.querySelectorAll(sel)[nth]; if (e) out[name] = of(e, prop); };
  pick('title', '.gn-note__t'); pick('titleUrgent', '.gn-u2 .gn-note__t'); pick('badge2', '.gn-urg--2'); pick('badge1', '.gn-urg--1');
  pick('desc', '.gn-rich'); pick('descUrgent', '.gn-u2 .gn-rich'); pick('chip', '.gn-chip');
  pick('count', '.gn-count'); pick('tabOn', '.gz-tab[aria-selected="true"]'); pick('tabOff', '.gz-tab[aria-selected="false"]'); pick('btn', '.gn-bar .gz-btn'); pick('pin', '.gn-pin');
  pick('placeholder', '.gn-search'); pick('select', '.gn-sel'); pick('starOn', '.gn-star[aria-pressed="true"]');
  return out;
});
const contrastFormNow = () => page.evaluate(() => {
  const parse = (c) => { const k = c.match(/^color\(srgb ([^)]+)\)/); if (k) { const p = k[1].split(/[ /]+/).map(Number); return { r: p[0] * 255, g: p[1] * 255, b: p[2] * 255, a: p[3] ?? 1 }; } const m = c.match(/rgba?\(([^)]+)\)/); const p = m[1].split(/[ ,/]+/).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 }; };
  const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
  const lum = (c) => { const f = [c.r, c.g, c.b].map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const bgOf = (e) => { const chain = []; for (let n = e; n; n = n.parentElement) chain.push(n); let bg = { r: 255, g: 255, b: 255, a: 1 }; for (const n of chain.reverse()) bg = over(parse(getComputedStyle(n).backgroundColor), bg); return bg; };
  const of = (e) => ratio(over(parse(getComputedStyle(e).color), bgOf(e)), bgOf(e));
  const out = {};
  const pick = (name, sel, nth = 0) => { const e = document.querySelectorAll(sel)[nth]; if (e) out[name] = of(e); };
  pick('label', '.gn-form .field__label'); pick('input', '.gn-form input[type="text"]'); pick('editor', '.gn-form .ProseMirror'); pick('seg', '.gn-seg__b[aria-checked="false"]'); pick('segOn', '.gn-seg__b[aria-checked="true"]');
  pick('chipPick', '.gn-chip--pick[aria-pressed="false"]'); pick('chipOn', '.gn-chip--pick[aria-pressed="true"]'); pick('tool', '.gn-ed__tb .tool'); pick('cancel', '.gn-form .btn--ghost'); pick('save', '.gn-form .btn--primary');
  return out;
});
// Открытая форма для замеров форм.
const openForm = async () => {
  await page.click('.gn-quick .gz-btn:has-text("Подробная заметка")');
  await form.waitFor();
  await page.waitForSelector('.gn-form .ProseMirror');
  await form.locator('.gn-seg--1').click();
  await form.locator('.gn-chip--pick').first().click();
};
const closeForm = async () => { await form.locator('button:has-text("Отменить")').click(); await form.waitFor({ state: 'detached' }); };
for (const name of ['light', 'dark', 'cold']) {
  await theme(name);
  for (const w of [1440, 1920]) {
    await page.setViewportSize({ width: w, height: 1000 });
    await open();
    const g = await geo();
    check(`${name} ${w}: каркас 20 / 75.3 / 130, без прокрутки вбок`, g.crumbs === 20 && Math.abs(g.h1 - 75.3) < 0.6 && Math.abs(g.nav - 130) < 0.6 && g.hs <= 0, g);
    const c = await contrast();
    const low = Object.entries(c).filter(([, r]) => r < 4.5);
    check(`${name} ${w}: контраст текста карточек, подписей срочности, тегов, кнопок не ниже 4.5`, low.length === 0 && Object.keys(c).length >= 14, low.length ? low : Object.keys(c));
    await page.screenshot({ path: `${SHOTS}/gn-list-${name}-${w}.png`, fullPage: true });
    await openForm();
    const cf = await contrastForm();
    const lowF = Object.entries(cf).filter(([, r]) => r < 4.5);
    check(`${name} ${w}: контраст полей формы, срочности, тегов, кнопок не ниже 4.5`, lowF.length === 0 && Object.keys(cf).length >= 9, lowF.length ? lowF : Object.keys(cf));
    await page.screenshot({ path: `${SHOTS}/gn-form-${name}-${w}.png` });
    await closeForm();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await open();
  const g = await geo();
  check(`${name} 390: каркас путь 72, заголовок 126; страница не уезжает вбок`, g.crumbs === 72 && Math.abs(g.h1 - 126) < 1 && g.hs <= 0, g);
  const inside = await page.evaluate(() => [...document.querySelectorAll('.gn-quick, .gn-bar, .gn-note, .gn-chips, .gn-urg, .gn-sel, .gn-search')].filter((e) => e.getClientRects().length).every((e) => { const r = e.getBoundingClientRect(); return r.left >= -0.5 && r.right <= innerWidth + 0.5; }));
  check(`${name} 390: быстрый ввод, панель фильтров и карточки не выходят за экран`, inside);
  await page.screenshot({ path: `${SHOTS}/gn-list-${name}-390.png`, fullPage: true });
  await openForm();
  const insideF = await page.evaluate(() => [...document.querySelectorAll('.gn-form, .gn-ed, .gn-ed__tb, .gn-seg, .gn-chips, .gn-form input')].filter((e) => e.getClientRects().length).every((e) => { const r = e.getBoundingClientRect(); return r.left >= -0.5 && r.right <= innerWidth + 0.5; }));
  check(`${name} 390: форма с редактором и панелью помещается`, insideF && (await geo()).hs <= 0);
  const tb = await page.$$eval('.gn-ed__tb .tool', (b) => b.map((x) => { const r = x.getBoundingClientRect(); return Math.min(r.width, r.height); }));
  check(`${name} 390: кнопки панели не меньше 30 px`, tb.length >= 8 && tb.every((v) => v >= 29.5), tb);
  await page.screenshot({ path: `${SHOTS}/gn-form-${name}-390.png`, fullPage: true });
  await closeForm();
  await page.click('.gn-bar .gz-btn:has-text("Теги")');
  check(`${name} 390: окно «Теги» помещается`, await tagsDlg.evaluate((d) => { const r = d.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 0.5; }));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/gn-tags-${name}-390.png` });
  await tagsDlg.locator('button:has-text("Закрыть")').click();
}
await theme('light');
await page.setViewportSize({ width: 1440, height: 1000 });
await open();
const still = (sel) => page.evaluate((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.x + scrollX, r.y + scrollY, r.width, r.height].map(Math.round).join(); }, sel);
const hovers = [];
for (const sel of ['.gn-note', '.gn-note .gp-ib', '.gn-bar .gz-btn', '.gn-quick .gz-btn']) {
  const before = await still(sel);
  await page.hover(sel);
  await page.waitForTimeout(450);
  hovers.push([sel, before === (await still(sel))]);
}
await openForm();
for (const sel of ['.gn-seg__b[aria-checked="false"]', '.gn-chip--pick', '.gn-ed__tb .tool']) {
  const before = await still(sel);
  await page.hover(sel);
  await page.waitForTimeout(450);
  hovers.push([sel, before === (await still(sel))]);
}
await closeForm();
check('наведение не двигает карточки, кнопки, сегменты, теги и панель редактора', hovers.every(([, ok]) => ok), hovers);
check('в консоли нет ошибок', errors.length === 0, errors);

await s.api(`/nodes/${PID}/archive`, { method: 'POST' });
await s.api(`/nodes/${PID}`, { method: 'DELETE', body: { confirm: proj.title } });
console.log(`  (снимки: ${SHOTS})`);
await browser.close();
summary();
