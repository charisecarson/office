// Сценарий в headless Chrome: страница задачи — кнопка «Добавить пост» под лентой и навигатор по постам в правой колонке
// (рядом с заметками проекта). Запуск: node tools/stand/browser-post-nav.mjs. Снимки — в SHOTS.
import { Session, BASE, check, summary } from './client.mjs';
import { loadPlaywright } from './pw.mjs';

const { chromium } = loadPlaywright();
const SHOTS = process.env.SHOTS ?? '/tmp/shots';

const s = await new Session().login();
const stamp = Date.now();
const groups = (await s.api('/groups')).data;
const project = (await s.api('/projects', { method: 'POST', body: { title: `Навигатор постов ${stamp}`, group_id: groups[0].id } })).data;
await s.api(`/nodes/${project.id}`, { method: 'PATCH', body: { tabs: { talk: true } } });
const task = (await s.api('/nodes', { method: 'POST', body: { parent_id: project.directions[0].id, title: 'Задача с постами' } })).data;
const empty = (await s.api('/nodes', { method: 'POST', body: { parent_id: project.directions[0].id, title: 'Задача без постов' } })).data;
const filler = '<p>Строка текста для высоты поста.</p>'.repeat(14);
const mk = async (title, extra = {}) => (await s.api('/notes', { method: 'POST', body: { node_id: task.id, title, content_html: title ? filler : `<p>Пост без названия, начало текста.</p>${filler}`, content_md: 'Текст', ...extra } })).data;
const posts = [];
for (const t of ['Первый пост', 'Второй пост', '', 'Четвёртый пост', 'Пятый пост', 'Шестой пост']) posts.push(await mk(t));
for (const t of ['Заметка раз', 'Заметка два']) {
  await s.api('/notes', { method: 'POST', body: { node_id: project.id, title: t, content_html: '<p>Текст заметки.</p>', content_md: 'Текст заметки.' } });
}

const url = (n) => (n.url.startsWith('http') ? n.url : BASE + n.url);
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !/409/.test(m.text())) errors.push(m.text()); });
await page.goto(BASE + '/wp-login.php');
await page.fill('#user_login', 'admin');
await page.fill('#user_pass', 'admin-pass-1');
await page.click('#wp-submit');
await page.waitForLoadState('networkidle');

const open = async (n) => { await page.goto(url(n)); await page.waitForSelector('[data-notes-feed]'); };
const links = () => page.locator('[data-pnp-nav] a[data-pn-go]');
const currentName = async () => (await page.locator('[data-pnp-nav] a[aria-current="location"]').allTextContents()).join('|');

console.log('\nКнопка «Добавить пост»');
await open(task);
const addBtns = page.locator('[data-note-new]');
check('три кнопки: у заголовка, под лентой и плюс в карточке «Посты задачи»', (await addBtns.count()) === 3);
const bottom = page.locator('.tfeed__add [data-note-new]');
check('кнопка под лентой называется «Добавить пост»', (await bottom.textContent()).trim() === 'Добавить пост');
const same = await page.evaluate(() => {
  const a = document.querySelector('.ttl__a [data-note-new]');
  const b = document.querySelector('.tfeed__add [data-note-new]');
  const pick = (el) => { const c = getComputedStyle(el); return [c.height, c.backgroundColor, c.color, c.borderRadius, c.fontSize].join('|'); };
  return pick(a) === pick(b);
});
check('вид тот же, что у кнопки в шапке', same);
const feedBox = await page.locator('[data-notes-feed]').boundingBox();
const btnBox = await bottom.boundingBox();
check('кнопка расположена под лентой постов', btnBox.y >= feedBox.y + feedBox.height - 1);
await bottom.focus();
await page.keyboard.press('Enter');
await page.waitForSelector('.post.is-new .ProseMirror');
check('Enter на кнопке открывает редактор нового поста', true);
await bottom.click();
check('при открытом редакторе повторное нажатие не плодит второй пост', (await page.locator('.post.is-new').count()) === 1);
await page.locator('.post.is-new [data-editor-cancel], .post.is-new button:has-text("Отмена")').first().click().catch(() => {});
await page.waitForTimeout(300);

console.log('\nНавигатор по постам');
await open(task);
check('навигатор показан, 6 ссылок', (await links().count()) === 6);
check('вторым в колонке идёт навигатор заметок проекта', (await page.locator('[data-pn-nav] a[data-pn-go]').count()) === 2);
check('пост без названия подписан началом текста', (await links().nth(2).textContent()).startsWith('Пост без названия'));
check('пустое состояние скрыто', await page.locator('[data-pnp-empty]').isHidden());
await page.mouse.wheel(0, 1200);
await page.waitForTimeout(400);
const afterScroll = await currentName();
check(`при прокрутке подсвечен пост (${afterScroll})`, afterScroll !== '' && afterScroll !== 'Первый пост');
await links().nth(1).click();
await page.waitForTimeout(700);
const topGap = await page.evaluate((id) => document.getElementById(`note-${id}`).getBoundingClientRect().top, posts[1].id);
check(`пост встаёт у верха окна, не по центру (${Math.round(topGap)} px)`, topGap >= 0 && topGap < 60);
await links().nth(5).click();
await page.waitForTimeout(700);
check('клик по ссылке не меняет фон поста', (await page.locator(`#note-${posts[5].id}.is-hl`).count()) === 0);
await links().nth(3).click();
await page.waitForTimeout(800);
const near = await page.evaluate((id) => {
  const a = document.getElementById(`note-${id}`);
  const prev = a.previousElementSibling;
  const room = document.documentElement.scrollHeight - innerHeight - scrollY;
  return { top: a.getBoundingClientRect().top, prevBottom: prev.getBoundingClientRect().bottom, room };
}, posts[3].id);
check(`над выбранным постом не видно соседнего (низ предыдущего ${Math.round(near.prevBottom)} px, запас прокрутки ${Math.round(near.room)})`, near.prevBottom <= 0 || near.room < 2);
await links().nth(5).click();
await page.waitForTimeout(700);
check('после перехода текущий — «Шестой пост»', (await currentName()) === 'Шестой пост');
check('фокус на посте после перехода', await page.evaluate((id) => document.activeElement?.id === `note-${id}`, posts[5].id));
await page.keyboard.press('Tab');
await page.locator('[data-pnp-nav] a').first().focus();
await page.keyboard.press('Enter');
await page.waitForTimeout(700);
check('переход с клавиатуры (Enter) работает', (await currentName()) === 'Первый пост');

console.log('\nИзменения ленты обновляют навигатор');
await page.click(`#note-${posts[1].id} [data-note-menu]`);
await page.locator('.amenu__i', { hasText: 'Закрепить' }).first().click();
await page.waitForTimeout(500);
check('закреплённый пост стал первым в навигаторе', (await links().first().textContent()) === 'Второй пост');
await page.click(`#note-${posts[4].id} [data-note-menu]`);
await page.locator('.amenu__i', { hasText: 'Удалить пост' }).first().click();
await page.locator('dialog[open] .btn--danger, dialog[open] [data-ok], dialog[open] button:has-text("Удалить")').last().click();
await page.waitForTimeout(600);
check('удалённый пост исчез из навигатора', (await links().count()) === 5);
check('счётчик вкладки совпадает', (await page.locator('[data-tab-count="posts"]').textContent()) === '5');

console.log('\nДругие вкладки и фильтр');
await page.click('[data-task-tabs] [data-v="talk"]');
check('на вкладке «Обсуждение» кнопка и навигатор скрыты', (await page.locator('.tfeed__add').isHidden()) && (await page.locator('[data-pnp-nav]').isHidden()));
await page.click('[data-task-tabs] [data-v="posts"]');

console.log('\nЗаметки проекта не сломаны');
check('навигатор заметок на месте', (await page.locator('[data-pn-nav] a[data-pn-go]').count()) === 2);
await page.locator('[data-pn-nav] a[data-pn-go]').nth(1).click();
await page.waitForTimeout(600);
check('клик по заметке подсвечивает её', await page.locator('.snote.is-hl, .snote:focus').count() >= 1);

console.log('\nПустое состояние');
await open(empty);
check('без постов навигатор скрыт, текст показан', (await page.locator('[data-pnp-nav]').isHidden()) && (await page.locator('[data-pnp-empty]').isVisible()));
check('кнопка «Добавить пост» есть и без постов', (await page.locator('.tfeed__add [data-note-new]').isVisible()));

console.log('\nПосты задачи: название, заголовок в шапке поста, «Развернуть / свернуть посты»');
await open(task);
check('вкладка называется «Посты задачи»', (await page.locator('[data-task-tabs] [data-v="posts"]').textContent()).replace(/\d+$/, '').trim() === 'Посты задачи');
check('заголовок блока в колонке — «Посты задачи»', (await page.locator('#pnp-title').textContent()) === 'Посты задачи');
check('доступное имя блока совпадает с заголовком', (await page.locator('.pn--posts').getAttribute('aria-labelledby')) === 'pnp-title');
check('кнопки «К последнему посту» нет', (await page.locator('[data-notes-last]').count()) === 0 && !(await page.locator('.navg__f[data-pane="posts"]').textContent()).includes('К последнему посту'));
check('имени автора в карточках нет', (await page.locator('.post [data-note-author], .post__a').count()) === 0);
check('заголовок стоит в шапке поста, там, где был автор', (await page.locator(`#note-${posts[0].id} .post__h > .post__t`).textContent()) === 'Первый пост');
const titleTop = await page.evaluate((id) => { const a = document.getElementById(`note-${id}`); return a.querySelector('.post__t').getBoundingClientRect().top - a.querySelector('.post__h').getBoundingClientRect().top; }, posts[0].id);
check(`заголовок в шапке выше её середины (${Math.round(titleTop)} px)`, titleTop < 12);
const fold = page.locator('.pn--posts [data-notes-fold]');
const foldText = async () => (await fold.textContent()).trim();
check('плюс в шапке карточки «Посты задачи» (значок плюса, «Новый пост»)', (await page.locator('.pn--posts .dir__h [data-note-new] use').getAttribute('href')) === '#i-plus' && (await page.locator('.pn--posts .dir__h [data-note-new]').getAttribute('aria-label')) === 'Новый пост');
check('кнопка в карточке «Посты задачи», не в строке фильтров', (await fold.count()) === 1 && (await page.locator('.navg__f [data-notes-fold]').count()) === 0);
check('по умолчанию посты свёрнуты: «Развернуть посты», aria-expanded=false', (await foldText()) === 'Развернуть посты' && (await fold.getAttribute('aria-expanded')) === 'false');
const h = (id) => page.evaluate((i) => document.querySelector(`#note-${i} .post__b`).getBoundingClientRect().height, id);
const more = () => page.locator('.post__more:visible').count();
const collapsedH = await h(posts[0].id);
check(`свёрнутый пост — обычный вид с обрезкой (${Math.round(collapsedH)} px), «Показать целиком» есть`, collapsedH <= 205 && (await more()) > 0);
check('заголовок свёрнутого поста виден', await page.locator(`#note-${posts[0].id} .post__t`).isVisible());
await page.mouse.wheel(0, 1500);
await page.waitForTimeout(400);
check('кнопка остаётся на виду при прокрутке страницы', await fold.isVisible() && (await fold.boundingBox()).y >= 0 && (await fold.boundingBox()).y < 400);
await fold.focus();
await page.keyboard.press('Enter');
check('Enter на кнопке разворачивает: «Свернуть посты», aria-expanded=true', (await foldText()) === 'Свернуть посты' && (await fold.getAttribute('aria-expanded')) === 'true');
check('посты развёрнуты целиком', (await h(posts[0].id)) > 300);
await fold.click();
check('второй клик сворачивает', (await foldText()) === 'Развернуть посты' && (await h(posts[0].id)) <= 205);
await fold.click();
await page.reload();
await page.waitForSelector('[data-notes-feed]');
check('выбор не запоминается: после перезагрузки посты свёрнуты', (await foldText()) === 'Развернуть посты' && (await h(posts[0].id)) <= 205);
await page.locator('.tfeed__add [data-note-new]').click();
await page.waitForSelector('.post.is-new .ProseMirror');
await page.locator('.post.is-new .ProseMirror').click();
await page.keyboard.type('Свежий пост при свёрнутой ленте');
await page.locator('.post.is-new button:has-text("Добавить")').first().click();
await page.waitForTimeout(900);
const fresh = page.locator('.tfeed .post:not(.is-new)').last();
check('новый пост остаётся раскрытым, остальные свёрнуты', (await fresh.getAttribute('data-expanded')) !== null && (await h(posts[0].id)) <= 205);
await page.locator('[data-post-filter="me"]').click();
check('фильтр без постов: кнопка скрыта', await fold.isHidden());
await page.locator('[data-post-filter="all"]').click();
await open(empty);
check('без постов кнопка скрыта', await page.locator('.pn--posts [data-notes-fold]:visible').count() === 0);

await page.locator('.pn--posts .dir__h [data-note-new]').click();
await page.waitForSelector('.post.is-new .ProseMirror');
check('плюс в карточке открывает редактор нового поста', true);
await page.locator('.post.is-new button:has-text("Отмена")').first().click().catch(() => {});
await page.waitForTimeout(300);
const hb = await page.evaluate(() => ['.pn--posts', '.pn--side'].map((q) => { const h = document.querySelector(`${q} .dir__h`); const b = h.querySelector('.icon-btn'); return [Math.round(h.getBoundingClientRect().height), Math.round(b.getBoundingClientRect().width), Math.round(b.getBoundingClientRect().right - h.getBoundingClientRect().right)].join('/'); }));
check(`шапки двух карточек одинаковы: высота / ширина кнопки / отступ справа (${hb.join(' и ')})`, hb[0] === hb[1]);

console.log('\nЗаметки проекта: «Свернуть / развернуть заметки», плюс вместо карандаша');
await open(task);
const nfold = page.locator('[data-project-notes] [data-notes-fold]');
const ntext = async () => (await nfold.textContent()).trim();
check('кнопка в шапке карточки «Заметки проекта»', (await nfold.count()) === 1 && (await nfold.isVisible()));
check('у «Новая заметка» в шапке значок плюса', (await page.locator('.pn--side .dir__h [data-snote-full] use').getAttribute('href')) === '#i-plus');
check('«Править» у заметки остался карандашом', (await page.locator('.snote [data-note-edit] use').first().getAttribute('href')) === '#i-pencil');
const collapsedN = () => page.locator('.snote[data-collapsed]').count();
const startText = await ntext();
await nfold.click();
const afterOne = await ntext();
check('нажатие меняет все заметки и подпись', startText !== afterOne && ((await collapsedN()) === 0 || (await collapsedN()) === 2));
await nfold.click();
check('второе нажатие возвращает', (await ntext()) === startText);
await nfold.focus();
await page.keyboard.press('Space');
check('с клавиатуры работает', (await ntext()) !== startText);
await page.locator('.snote [data-snote-toggle]').first().click();
check('подпись зависит от состояния заметок (одна свёрнута вручную — «Свернуть заметки»)', ['Свернуть заметки', 'Развернуть заметки'].includes(await ntext()));
await nfold.click();
const wasAll = await ntext();
await page.reload();
await page.waitForSelector('[data-project-notes]');
check('свёрнутость заметок помнится: после перезагрузки всё как было', (await ntext()) === wasAll);
if ((await page.locator('.snote[data-collapsed]').count()) > 0) await nfold.click();
await page.reload();
await page.waitForSelector('[data-project-notes]');
check('развёрнутое состояние тоже помнится', (await page.locator('.snote[data-collapsed]').count()) === 0 && (await ntext()) === 'Свернуть заметки');
const nbox = await page.locator('.pn--side .dir__h').boundingBox();
const nb = await nfold.boundingBox();
check('кнопка помещается в шапку карточки', nb.x >= nbox.x && nb.x + nb.width <= nbox.x + nbox.width + 1);

console.log('\nТемы и телефон');
for (const theme of ['light', 'dark', 'cold']) {
  await context.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  await open(task);
  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/post-nav-${theme}.png` });
  const cur = await page.evaluate(() => {
    const a = document.querySelector('[data-pnp-nav] a[aria-current="location"]');
    return a ? getComputedStyle(a).backgroundColor : '';
  });
  check(`тема ${theme}: текущий пост выделен фоном`, cur !== '' && cur !== 'rgba(0, 0, 0, 0)');
  const hover = await page.evaluate(() => {
    const a = document.querySelector('[data-pnp-nav] a:not([aria-current])');
    const before = a.getBoundingClientRect().toJSON();
    return before;
  });
  await links().nth(0).hover();
  const moved = await page.evaluate((h) => {
    const a = document.querySelector('[data-pnp-nav] a:not([aria-current])');
    const now = a.getBoundingClientRect();
    return now.x !== h.x || now.y !== h.y || now.width !== h.width;
  }, hover);
  check(`тема ${theme}: при наведении ссылка не двигается`, !moved);
}
await context.addCookies([{ name: 'office_theme', value: 'light', url: BASE }]);
await page.setViewportSize({ width: 390, height: 844 });
await open(task);
const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
check('390: нет горизонтальной прокрутки', !overflow);
const mob = await page.evaluate(() => {
  const nav = document.querySelector('[data-pnp-nav]').getBoundingClientRect();
  const feed = document.querySelector('[data-notes-feed]').getBoundingClientRect();
  const btn = document.querySelector('.tfeed__add [data-note-new]').getBoundingClientRect();
  return { navBelow: nav.top > feed.bottom, btnH: btn.height, btnBelow: btn.top >= feed.bottom - 1 };
});
check('390: навигатор ниже ленты, кнопка под лентой', mob.navBelow && mob.btnBelow);
check(`390: кнопка не ниже 36 px (${mob.btnH})`, mob.btnH >= 36);
await page.locator('[data-pnp-nav] a').nth(3).scrollIntoViewIfNeeded();
await page.locator('[data-pnp-nav] a').nth(3).click();
await page.waitForTimeout(700);
check('390: переход по ссылке показывает пост', await page.evaluate((id) => {
  const r = document.getElementById(`note-${id}`).getBoundingClientRect();
  return r.top < window.innerHeight && r.bottom > 0;
}, posts[3].id));
await page.screenshot({ path: `${SHOTS}/post-nav-390.png` });

await open(task);
await page.locator('.pn--posts [data-notes-fold]').click();
check('390: развёрнутая лента без горизонтальной прокрутки', !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
const fb = await page.locator('.pn--posts [data-notes-fold]').boundingBox();
check(`390: кнопка в пределах окна и не ниже 30 px (${Math.round(fb.height)})`, fb.x >= 0 && fb.x + fb.width <= 390 && fb.height >= 30);
await page.screenshot({ path: `${SHOTS}/post-fold-390.png` });

console.log('\nАвтосворачивание промптов в постах');
const ptask = (await s.api('/nodes', { method: 'POST', body: { parent_id: project.directions[0].id, title: 'Задача с промптами' } })).data;
const shortText = 'Строка 1\nСтрока 2\nСтрока 3';
const tallLines = Array.from({ length: 22 }, (_, i) => `Строка промпта ${i + 1}: проверка сворачивания длинного блока.`);
const tallText = tallLines.join('\n');
const promptHtml = `<div class="prompt" data-type="prompt" data-title="Короткий"><pre>${shortText}</pre></div>`
  + `<div class="prompt" data-type="prompt" data-title="Длинный"><pre>${tallText}</pre></div>`;
await s.api('/notes', { method: 'POST', body: { node_id: ptask.id, title: 'Пост с промптами', content_html: promptHtml, content_md: 'Промпты' } });

await page.setViewportSize({ width: 1440, height: 900 });
await context.addCookies([{ name: 'office_theme', value: 'light', url: BASE }]);
const openPromptTask = async () => {
  await open(ptask);
  const more = page.locator('.post [data-note-more]').first();
  if (await more.isVisible()) await more.click();
  await page.waitForSelector('.prompt[data-collapsible] > .prompt__toggle');
};
await openPromptTask();

const pState = await page.evaluate(() => {
  const list = [...document.querySelectorAll('.prose .prompt')];
  return list.map((el) => {
    const pre = el.querySelector(':scope > pre');
    const btn = el.querySelector(':scope > .prompt__toggle');
    const fade = getComputedStyle(pre, '::after').backgroundImage;
    return {
      title: el.dataset.title,
      collapsible: el.hasAttribute('data-collapsible'),
      expanded: el.hasAttribute('data-expanded'),
      btnText: btn ? btn.textContent.trim() : null,
      ariaExpanded: btn ? btn.getAttribute('aria-expanded') : null,
      clientH: Math.round(pre.getBoundingClientRect().height),
      scrollH: pre.scrollHeight,
      hasFade: /linear-gradient/.test(fade),
    };
  });
});
check('короткий промпт не сворачивается и без кнопки', pState[0] && !pState[0].collapsible && pState[0].btnText === null);
check(`высокий промпт свёрнут по умолчанию (${pState[1]?.clientH} / ${pState[1]?.scrollH} px)`, pState[1] && pState[1].collapsible && !pState[1].expanded && pState[1].clientH <= 201 && pState[1].scrollH > 220);
check('кнопка «Развернуть промпт» и градиент снизу', pState[1]?.btnText === 'Развернуть промпт' && pState[1]?.ariaExpanded === 'false' && pState[1]?.hasFade);

// Копирование в свёрнутом состоянии должно копировать полный текст
await page.evaluate(() => {
  window.__copied = '';
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (t) => { window.__copied = t; } },
  });
});
await page.locator('.prose .prompt').nth(1).locator('.prompt__copy').click();
await page.waitForTimeout(100);
check('копирование свёрнутого промпта копирует полный текст', (await page.evaluate(() => window.__copied)) === tallText);

// Наведение на кнопку не двигает её
const pToggle = page.locator('.prose .prompt').nth(1).locator('.prompt__toggle');
await pToggle.scrollIntoViewIfNeeded();
const ptBefore = await pToggle.boundingBox();
await pToggle.hover();
const ptAfter = await pToggle.boundingBox();
check('кнопка «Развернуть промпт» не двигается при наведении', ptBefore.x === ptAfter.x && ptBefore.y === ptAfter.y && ptBefore.width === ptAfter.width && ptBefore.height === ptAfter.height);

// Раскрытие и повторное сворачивание
await pToggle.click();
const expandedState = await page.evaluate(() => {
  const el = document.querySelectorAll('.prose .prompt')[1];
  const pre = el.querySelector(':scope > pre');
  const btn = el.querySelector(':scope > .prompt__toggle');
  return { expanded: el.hasAttribute('data-expanded'), btnText: btn.textContent.trim(), aria: btn.getAttribute('aria-expanded'), h: Math.round(pre.getBoundingClientRect().height) };
});
check(`по клику промпт раскрывается (${expandedState.h} px) и кнопка — «Свернуть промпт»`, expandedState.expanded && expandedState.btnText === 'Свернуть промпт' && expandedState.aria === 'true' && expandedState.h > 250);

await page.evaluate(() => { window.__copied = ''; });
await page.locator('.prose .prompt').nth(1).locator('.prompt__copy').click();
await page.waitForTimeout(100);
check('копирование развёрнутого промпта копирует полный текст', (await page.evaluate(() => window.__copied)) === tallText);

await pToggle.click();
const recollapsed = await page.evaluate(() => {
  const el = document.querySelectorAll('.prose .prompt')[1];
  const pre = el.querySelector(':scope > pre');
  const btn = el.querySelector(':scope > .prompt__toggle');
  return { expanded: el.hasAttribute('data-expanded'), btnText: btn.textContent.trim(), aria: btn.getAttribute('aria-expanded'), h: Math.round(pre.getBoundingClientRect().height) };
});
check('по повторному клику промпт снова сворачивается', !recollapsed.expanded && recollapsed.btnText === 'Развернуть промпт' && recollapsed.aria === 'false' && recollapsed.h <= 201);

// В редакторе промпт не сворачивается
await page.locator('.post [data-note-menu]').first().click();
await page.locator('.amenu__i', { hasText: 'Править' }).first().click();
await page.waitForSelector('.post .ProseMirror .prompt');
await page.waitForTimeout(150);
const inEditor = await page.evaluate(() => {
  const list = [...document.querySelectorAll('.ProseMirror .prompt')];
  return { count: list.length, collapsed: list.filter((e) => e.hasAttribute('data-collapsible') || e.querySelector('.prompt__toggle')).length };
});
check('в редакторе промпты не сворачиваются', inEditor.count === 2 && inEditor.collapsed === 0);
await page.locator('.post [data-editor-cancel], .post button:has-text("Отмена")').first().click().catch(() => {});
await page.waitForTimeout(200);

// Динамически добавленный пост с высоким промптом сразу сворачивается
await page.evaluate((text) => {
  const feed = document.querySelector('[data-notes-feed]');
  const div = document.createElement('div');
  div.className = 'prose';
  div.dataset.dynPromptTest = '1';
  const box = document.createElement('div');
  box.className = 'prompt';
  const pre = document.createElement('pre');
  pre.textContent = text;
  box.append(pre);
  div.append(box);
  feed.append(div);
}, tallText);
await page.waitForSelector('[data-dyn-prompt-test] .prompt[data-collapsible] > .prompt__toggle');
check('динамически добавленный высокий промпт сразу сворачивается', true);
await page.evaluate(() => document.querySelector('[data-dyn-prompt-test]')?.remove());

// Три темы и мобильная ширина 390 px
for (const theme of ['light', 'dark', 'cold']) {
  await context.addCookies([{ name: 'office_theme', value: theme, url: BASE }]);
  await openPromptTask();
  await page.screenshot({ path: `${SHOTS}/prompt-collapse-${theme}.png` });
  const okTheme = await page.evaluate(() => {
    const el = document.querySelectorAll('.prose .prompt')[1];
    const pre = el.querySelector(':scope > pre');
    return el.hasAttribute('data-collapsible') && pre.getBoundingClientRect().height <= 201 && /linear-gradient/.test(getComputedStyle(pre, '::after').backgroundImage);
  });
  check(`тема ${theme}: промпт свёрнут с градиентом`, okTheme);
}
await context.addCookies([{ name: 'office_theme', value: 'light', url: BASE }]);
await page.setViewportSize({ width: 390, height: 844 });
await openPromptTask();
const mobPrompt = await page.evaluate(() => {
  const list = [...document.querySelectorAll('.prose .prompt')];
  const btn = list[1].querySelector(':scope > .prompt__toggle')?.getBoundingClientRect();
  return {
    overflow: document.documentElement.scrollWidth > window.innerWidth,
    shortCollapsed: list[0].hasAttribute('data-collapsible'),
    tallCollapsed: list[1].hasAttribute('data-collapsible') && list[1].querySelector(':scope > pre').getBoundingClientRect().height <= 201,
    btnFits: btn && btn.left >= 0 && btn.right <= 390 && btn.height >= 30,
  };
});
check('390: промпты без горизонтальной прокрутки, длинный свёрнут, кнопка в пределах экрана', !mobPrompt.overflow && !mobPrompt.shortCollapsed && mobPrompt.tallCollapsed && mobPrompt.btnFits);
await page.screenshot({ path: `${SHOTS}/prompt-collapse-390.png` });

check('ошибок в консоли нет', errors.length === 0);
if (errors.length) console.log(errors.join('\n'));
await browser.close();
summary();
