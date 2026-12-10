import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  analyticsData,
  dueMeasurements,
  emailDuplicates,
  exportSectionMarkdown,
  isoWeekKey,
  parseLeadBulk,
  parsePromo,
  platformWeekStats,
  postMetricsState,
  promoSectionPrompt,
  smartHints,
  sortPosts,
  weekSummaryData,
  workStreak,
} from '../src/js/tools/promo-lib.js';
import { importGuide } from '../src/js/import-guide.js';

test('страница «Маркетинг»: ключи, очистка, пределы, экспорт/импорт (tools/promo-unit.php)', () => {
  const out = execFileSync('php', ['tools/promo-unit.php'], { encoding: 'utf8' });
  assert.match(out, /OK: promo-unit/);
});

test('серия рабочих дней не прерывается настроенными выходными днями', () => {
  // 2026-03-16 — понедельник, 2026-03-15 — вс (выходной), 2026-03-14 — сб (выходной), 2026-03-13 — пт, 2026-03-12 — чт.
  const st = parsePromo({
    'cfg.off': '6,7',
    'pl.pl01': JSON.stringify({ n: 'B17', gp: 2, gc: 3, c: 2, o: 0 }),
    'post.p001': JSON.stringify({ p: 'pl01', t: 'Чт', s: 'pub', d: '2026-03-12' }),
    'cmt.c001': JSON.stringify({ p: 'pl01', d: '2026-03-13', r: 0 }),
    'pr.pr01': JSON.stringify({ d: '2026-03-16', w: 'Тренировка' }),
  });

  const res = workStreak(st, '2026-03-16');
  assert.equal(res.streak, 3);
  assert.equal(res.activeToday, true);
  assert.equal(res.isOffToday, false);
});

test('напоминания о замерах D+1 и D+7 и лимиты площадок за неделю', () => {
  const today = '2026-03-18';
  const st = parsePromo({
    'pl.pl01': JSON.stringify({ n: 'B17', gp: 2, lp: 2, gc: 3, lc: 1, c: 2, o: 0 }),
    'post.p001': JSON.stringify({ p: 'pl01', t: 'Старый пост', s: 'pub', d: '2026-03-10' }),
    'post.p002': JSON.stringify({ p: 'pl01', t: 'Пост 1', s: 'pub', d: '2026-03-16', m1: { v: 100 } }),
    'post.p003': JSON.stringify({ p: 'pl01', t: 'Пост 2', s: 'draft', d: '2026-03-17' }),
    'post.p004': JSON.stringify({ p: 'pl01', t: 'Пост 3', s: 'draft', d: '2026-03-18' }),
    'cmt.c001': JSON.stringify({ p: 'pl01', d: '2026-03-16', r: 1 }),
    'cmt.c002': JSON.stringify({ p: 'pl01', d: '2026-03-17', r: 0 }),
  });

  const due = dueMeasurements(st.posts, today);
  // p001 (10 марта) должен потребовать и m1, и m7; p002 (16 марта) уже имеет m1 и ещё не дорос до m7.
  assert.equal(due.length, 2);
  assert.deepEqual(due.map((x) => x.kind).sort(), ['m1', 'm7']);

  const wk = platformWeekStats(st, isoWeekKey(today));
  assert.equal(wk[0].plannedCount, 3);
  assert.equal(wk[0].postsOver, true);
  assert.equal(wk[0].cmtCount, 2);
  assert.equal(wk[0].cmtOver, true);
});

test('дубли email и массовый импорт лидов (CSV/TSV) соблюдают правило без повторных писем', () => {
  const existing = [{ id: 'l1', n: 'Анна', e: 'Anna@Example.com', st: 'sent' }];
  assert.equal(emailDuplicates(existing, '  anna@example.com ').length, 1);

  const csv = [
    'Имя;Email;Сайт;Источник;Вариант',
    'Анна Дубль;anna@example.com;anna.ru;B17;A',
    'Ольга;olga@example.com;olga.ru;Pinterest;B',
    'Ольга Повтор;OLGA@example.com;olga.ru;Pinterest;A',
  ].join('\n');

  const res = parseLeadBulk(csv, existing);
  assert.equal(res.rows.length, 1);
  assert.equal(res.rows[0].n, 'Ольга');
  assert.equal(res.rows[0].w, 'https://olga.ru');
  assert.equal(res.rows[0].ab, 'B');
  assert.equal(res.duplicates.length, 2);
});

test('умные подсказки срабатывают по всем 3 правилам с настраиваемыми порогами', () => {
  const values = {
    'cfg.h_posts': '2',
    'cfg.h_emails': '3',
    'cfg.h_replies': '2',
    'cfg.h_dialogs': '1',
    'pl.pl01': JSON.stringify({ n: 'B17', gp: 2, gc: 0, c: 2, o: 0 }),
    'post.p001': JSON.stringify({ p: 'pl01', t: 'Пост 1', s: 'pub', d: '2026-03-01', m7: { v: 100, r: 0, c: 0 } }),
    'post.p002': JSON.stringify({ p: 'pl01', t: 'Пост 2', s: 'pub', d: '2026-03-02', m7: { v: 150, r: 0, c: 0 } }),
    'lead.l001': JSON.stringify({ n: 'Л1', d: '2026-03-01', st: 'sent' }),
    'lead.l002': JSON.stringify({ n: 'Л2', d: '2026-03-02', st: 'sent' }),
    'lead.l003': JSON.stringify({ n: 'Л3', d: '2026-03-03', st: 'dialog' }),
  };
  const st = parsePromo(values);
  const hints = smartHints(st);
  assert.equal(hints.length, 3);
});

test('аналитика и итоги недели считают воронку, A/B, отклики на 100 просмотров и сумму оплат', () => {
  const st = parsePromo({
    'pl.pl01': JSON.stringify({ n: 'B17', gp: 2, gc: 2, c: 2, o: 0 }),
    'post.p001': JSON.stringify({ p: 'pl01', t: 'Кейс', f: 'Статья', s: 'pub', d: '2026-03-16', m7: { v: 200, r: 8, c: 2, l: 2 } }),
    'cmt.c001': JSON.stringify({ p: 'pl01', d: '2026-03-16', r: 1 }),
    'lead.l001': JSON.stringify({ n: 'Клиент 1', ab: 'A', d: '2026-03-16', amt: 45000, st: 'paid' }),
    'lead.l002': JSON.stringify({ n: 'Клиент 2', ab: 'B', d: '2026-03-17', st: 'sent' }),
    'pr.pr01': JSON.stringify({ d: '2026-03-17', w: 'Звонок' }),
  });

  const an = analyticsData(st, '2026-03-18');
  assert.equal(an.overallRespPer100, 6); // (8+2+2)/200 * 100 = 6
  assert.equal(an.totalInquiries, 2);
  assert.equal(an.totalPaidAmount, 45000);
  assert.equal(an.abCompare[0].variant, 'A');
  assert.equal(an.abCompare[0].replyRate, 100);
  assert.equal(an.abCompare[1].variant, 'B');
  assert.equal(an.abCompare[1].replyRate, 0);

  const wk = weekSummaryData(st, isoWeekKey('2026-03-18'));
  assert.equal(wk.posts, 1);
  assert.equal(wk.comments, 1);
  assert.equal(wk.cmtReplies, 1);
  assert.equal(wk.emails, 2);
  assert.equal(wk.paid, 1);
  assert.equal(wk.paidAmount, 45000);
  assert.equal(wk.practices, 1);
});

test('справка импорта Markdown генерирует образец и промпт для promo и promo-<id>', () => {
  const g1 = importGuide('promo');
  const g2 = importGuide('promo-ab12cd');
  assert.ok(g1 && g1.sample.includes('- pl.plb170:'));
  assert.ok(g2 && g2.filename === 'obrazec-promo-ab12cd.md');
});

test('сортировка публикаций: по умолчанию по дате (новые сверху), а также по просмотрам и статусу', () => {
  const posts = [
    { id: 'p1', p: 'pl1', t: 'Старый', s: 'pub', d: '2026-03-01', m7: { v: 500, r: 10 } },
    { id: 'p2', p: 'pl1', t: 'Новый', s: 'idea', d: '2026-03-15' },
    { id: 'p3', p: 'pl1', t: 'Без даты', s: 'draft', d: '' },
  ];
  assert.deepEqual(sortPosts(posts, 'date-desc').map((p) => p.id), ['p2', 'p1', 'p3']);
  assert.deepEqual(sortPosts(posts, 'date-asc').map((p) => p.id), ['p1', 'p2', 'p3']);
  assert.deepEqual(sortPosts(posts, 'views').map((p) => p.id), ['p1', 'p2', 'p3']);
  assert.deepEqual(sortPosts(posts, 'status').map((p) => p.id), ['p2', 'p3', 'p1']);
  const actualPosts = [
    { id: 'pub1', p: 'pl1', t: 'Опубликовано', s: 'pub', d: '2026-03-16' },
    { id: 'fut1', p: 'pl1', t: 'Будущее', s: 'ready', d: '2026-03-20' },
    { id: 'tod1', p: 'pl1', t: 'Сегодня', s: 'ready', d: '2026-03-16' },
    { id: 'ov1', p: 'pl1', t: 'Просрочено', s: 'draft', d: '2026-03-10' },
    { id: 'nd1', p: 'pl1', t: 'Без даты', s: 'idea', d: '' },
  ];
  assert.deepEqual(sortPosts(actualPosts, 'actual', new Map(), '2026-03-16').map((p) => p.id), ['ov1', 'tod1', 'fut1', 'nd1', 'pub1']);
});

test('состояние кнопки замеров публикации: due (пора), done (есть), none (нет)', () => {
  const today = '2026-03-18';
  // Опубликована 2 дня назад без замеров -> пора делать замер (красный)
  assert.equal(postMetricsState({ s: 'pub', d: '2026-03-16' }, today), 'due');
  // Опубликована 2 дня назад, D+1 заполнен -> есть замеры (зелёный)
  assert.equal(postMetricsState({ s: 'pub', d: '2026-03-16', m1: { v: 120 } }, today), 'done');
  // Опубликована 8 дней назад, D+1 заполнен, но D+7 пуст -> снова пора (красный)
  assert.equal(postMetricsState({ s: 'pub', d: '2026-03-10', m1: { v: 120 } }, today), 'due');
  // Опубликована 8 дней назад, D+7 заполнен -> есть замеры (зелёный)
  assert.equal(postMetricsState({ s: 'pub', d: '2026-03-10', m1: { v: 120 }, m7: { v: 450 } }, today), 'done');
  // Черновик без замеров -> без фона
  assert.equal(postMetricsState({ s: 'draft', d: '2026-03-10' }, today), 'none');
  // Опубликована сегодня без замеров -> без фона
  assert.equal(postMetricsState({ s: 'pub', d: '2026-03-18' }, today), 'none');
});

test('экспорт по отдельным разделам выгружает только нужные ключи и поддерживает опцию площадок', () => {
  const values = {
    'pl.pl01': JSON.stringify({ n: 'B17', gp: 2, gc: 3, c: 2, o: 0 }),
    'post.p001': JSON.stringify({ p: 'pl01', t: 'Статья', s: 'pub', d: '2026-03-16' }),
    'lead.l001': JSON.stringify({ n: 'Анна', st: 'new' }),
  };

  const onlyPosts = exportSectionMarkdown(values, 'posts', { title: 'Маркетинг' });
  assert.equal(onlyPosts.count, 1);
  assert.match(onlyPosts.markdown, /- post\.p001:/);
  assert.doesNotMatch(onlyPosts.markdown, /- pl\.pl01:/);
  assert.doesNotMatch(onlyPosts.markdown, /- lead\.l001:/);

  const postsWithPl = exportSectionMarkdown(values, 'posts', { title: 'Маркетинг', includePlatforms: true });
  assert.equal(postsWithPl.count, 2);
  assert.match(postsWithPl.markdown, /- pl\.pl01:/);
  assert.match(postsWithPl.markdown, /- post\.p001:/);

  const onlyPl = exportSectionMarkdown(values, 'platforms');
  assert.equal(onlyPl.count, 1);
  assert.equal(onlyPl.filename, 'promo-platforms.md');
  assert.ok(promoSectionPrompt('posts').includes('post.<id>'));
});

test('пошаговые задачи дня (g > 1, c) разбираются и засчитываются в активность дня', () => {
  const st = parsePromo({
    'day.2026-03-18': JSON.stringify({
      t: [{ id: 't1', n: 'Отправить 5 писем', g: 5, c: 2, d: 0 }],
    }),
  });
  const rec = st.days.get('2026-03-18');
  assert.equal(rec.t[0].g, 5);
  assert.equal(rec.t[0].c, 2);
  assert.equal(rec.t[0].d, 0);
  const streak = workStreak(st, '2026-03-18');
  assert.equal(streak.activeToday, true);
  assert.equal(streak.streak, 1);
});

test('настраиваемые варианты писем (больше двух и с понятными названиями) работают в аналитике и импорте', () => {
  const customAb = [
    { id: 'A', n: 'Короткое с аудитом', x: '<p>Здравствуйте! Посмотрела ваш сайт.</p>' },
    { id: 'B', n: 'С эскизом' },
    { id: 'C', n: 'После комментария на B17' },
  ];
  const st = parsePromo({
    'cfg.ab': JSON.stringify(customAb),
    'lead.l1': JSON.stringify({ n: 'Л1', ab: 'A', d: '2026-03-16', st: 'replied' }),
    'lead.l2': JSON.stringify({ n: 'Л2', ab: 'C', d: '2026-03-17', amt: 30000, st: 'paid' }),
  });

  assert.equal(st.abVariants.length, 3);
  assert.equal(st.abMap.get('C'), 'После комментария на B17');
  assert.equal(st.abVariants[0].x, '<p>Здравствуйте! Посмотрела ваш сайт.</p>');

  const an = analyticsData(st, '2026-03-18');
  assert.equal(an.abCompare.length, 3);
  assert.equal(an.abCompare[2].label, 'После комментария на B17');
  assert.equal(an.abCompare[2].paid, 1);
  assert.equal(an.abCompare[2].amount, 30000);

  const bulk = parseLeadBulk('Имя;Email;Вариант\nИван;ivan@test.ru;С эскизом', [], st.abVariants);
  assert.equal(bulk.rows[0].ab, 'B');
});
