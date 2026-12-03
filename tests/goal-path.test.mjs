import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  addDays, diffDays, goalJson, isDay, localDay, moveOrder, parseGoal, parseLog, perDay, readState,
} from '../src/js/tools/goal-path-lib.js';
import { dayEntries, dayStrip, goalStats, needText, parseResult, pathStats, planState, planTerm, pointsText, verdict } from '../src/js/tools/goal-path-stats.js';

const php = spawnSync('php', ['-v']);

test('страница «Путь к цели»: ключи, очистка, пределы, целостность (tools/goal-path-unit.php)', { skip: php.error ? 'php не установлен' : false }, () => {
  const r = spawnSync('php', ['tools/goal-path-unit.php'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('даты: сложение, разница через границу месяца и летнее время, проверка дня', () => {
  assert.equal(addDays('2026-11-30', 1), '2026-12-01');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(diffDays('2026-03-28', '2026-03-30'), 2);
  assert.equal(diffDays('2026-10-24', '2026-10-26'), 2);
  assert.equal(localDay(new Date(2026, 10, 3, 23, 59)), '2026-11-03');
  assert.ok(isDay('2026-02-28'));
  assert.ok(!isDay('2026-02-30'));
  assert.ok(!isDay('2019-12-31'));
  assert.ok(!isDay('2026-2-3'));
});

const goal = { n: 'Заказы', t: 30, u: 'заказов', p: 'm', s: '', e: '', c: 1, o: 1 };
const log = (day, n) => ({ id: day + n, day, n });

test('срок плана: дни включительно, сегодня считается пройденным, до начала и после конца', () => {
  const t = planTerm('2026-08-01', '2026-11-30', '2026-11-24');
  assert.deepEqual([t.total, t.passed, t.left, t.timePct, t.expired], [122, 116, 6, 95, false]);
  const mid = planTerm('2026-08-01', '2026-11-30', '2026-10-31');
  assert.deepEqual([mid.passed, mid.left, mid.timePct], [92, 30, 75]);
  const before = planTerm('2026-12-01', '2026-12-10', '2026-11-24');
  assert.deepEqual([before.passed, before.left, before.timePct, before.expired], [0, 10, 0, false]);
  const first = planTerm('2026-12-01', '2026-12-10', '2026-12-01');
  assert.deepEqual([first.passed, first.left], [1, 9]);
  const after = planTerm('2026-08-01', '2026-11-30', '2026-12-05');
  assert.deepEqual([after.expired, after.late, after.passed, after.left, after.timePct], [true, 5, 122, 0, 100]);
  assert.equal(planTerm('2026-12-10', '2026-12-01', '2026-12-05'), null);
  assert.equal(planTerm('', '2026-12-01', '2026-12-05'), null);
  assert.equal(planTerm('2026-02-30', '2026-12-01', '2026-12-05'), null);
});

test('порог «по графику» ±5 процентных пунктов: границы включены в «по графику» только внутри', () => {
  assert.equal(verdict(5), 'ahead');
  assert.equal(verdict(4), 'on');
  assert.equal(verdict(0), 'on');
  assert.equal(verdict(-4), 'on');
  assert.equal(verdict(-5), 'behind');
  assert.equal(verdict(-30), 'behind');
});

test('цель: факт — сумма всех записей, состояние словами относительно срока плана, без срока состояния нет', () => {
  const term = planTerm('2026-11-01', '2026-11-30', '2026-11-10');
  assert.equal(term.timePct, 33);
  const ahead = goalStats(goal, [log('2026-11-05', 14)], term);
  assert.deepEqual([ahead.fact, ahead.pct, ahead.state], [14, 46, 'ahead']);
  assert.equal(goalStats(goal, [log('2026-11-05', 10)], term).state, 'on');
  const behind = goalStats(goal, [log('2026-11-05', 4)], term);
  assert.deepEqual([behind.pct, behind.rest, behind.state], [13, 26, 'behind']);
  assert.equal(behind.perDay, '1,3');
  assert.equal(needText(goal, behind, term), 'Осталось 26 заказов · 1,3 в день');
  assert.equal(goalStats(goal, [log('2026-10-01', 4), log('2026-12-01', 4)], term).fact, 8);
  assert.equal(goalStats(goal, [log('2026-11-05', 4)], null).state, null);
  assert.equal(goalStats(goal, [log('2026-11-05', 4)], null).perDay, '');
  assert.equal(goalStats(goal, [log('2026-11-02', 30)], term).state, 'reached');
  assert.equal(needText(goal, goalStats(goal, [log('2026-11-02', 31)], term), term), 'План выполнен');
  const over = planTerm('2026-11-01', '2026-11-30', '2026-12-03');
  assert.equal(goalStats(goal, [log('2026-11-05', 4)], over).state, 'missed');
  assert.equal(needText(goal, goalStats(goal, [log('2026-11-05', 4)], over), over), 'Не хватило 26 заказов');
  assert.equal(goalStats(goal, [log('2026-11-05', 30)], over).state, 'reached');
  assert.equal(goalStats(goal, [], planTerm('2026-12-01', '2026-12-10', '2026-11-24')).perDay, '3');
  assert.equal(perDay(2), '2');
  assert.equal(perDay(0.31), '0,4');
  const last = goalStats(goal, [log('2026-11-09', 1), log('2026-11-05', 2)], term);
  assert.equal(last.last.day, '2026-11-09');
});

test('шаги и этапы: текущий этап и шаг, этап без шагов не считается, всё выполнено', () => {
  const st = readState({
    'stage.s001': '{"t":"Первый","o":1}', 'stage.s002': '{"t":"Второй","o":2}', 'stage.s003': '{"t":"Пустой","o":3}', 'stage.s004': '{"t":"Третий","o":4}',
    'step.s001.a001': '{"t":"а","o":1,"d":1}', 'step.s001.a002': '{"t":"б","o":2,"d":1}',
    'step.s002.b001': '{"t":"в","o":1,"d":1}', 'step.s002.b002': '{"t":"г","o":2,"d":0}',
    'step.s004.d001': '{"t":"д","o":1,"d":0}',
  });
  const p = pathStats(st.stages);
  assert.deepEqual([p.steps, p.stepsDone, p.stages, p.stagesDone, p.stageNo, p.stageTitle, p.stepNo, p.pct, p.allDone], [5, 3, 3, 1, 2, 'Второй', 4, 60, false]);
  const all = pathStats(readState({ 'stage.s001': '{"t":"Первый","o":1}', 'step.s001.a001': '{"t":"а","o":1,"d":1}' }).stages);
  assert.deepEqual([all.pct, all.allDone, all.stageNo, all.stepNo], [100, true, 1, 1]);
  const none = pathStats([]);
  assert.deepEqual([none.steps, none.pct, none.allDone], [0, 0, false]);
});

test('состояние всего плана по шагам: впереди, по графику, отстаёт, срок истёк', () => {
  const term = planTerm('2026-08-01', '2026-11-30', '2026-10-31');
  assert.equal(planState({ pct: 60 }, term), 'behind');
  assert.equal(planState({ pct: 78 }, term), 'on');
  assert.equal(planState({ pct: 90 }, term), 'ahead');
  assert.equal(planState({ pct: 60 }, planTerm('2026-08-01', '2026-09-30', '2026-10-31')), 'missed');
  assert.equal(planState({ pct: 100 }, planTerm('2026-08-01', '2026-09-30', '2026-10-31')), 'reached');
  assert.equal(planState({ pct: 60 }, null), null);
  assert.equal(pointsText(1), '1 процентный пункт');
  assert.equal(pointsText(10), '10 процентных пунктов');
  assert.equal(pointsText(22), '22 процентных пункта');
});

test('лента дней: 14 дней, старый слева, число записей по всем целям; записи дня по порядку целей, у цели новые сверху', () => {
  const st = readState({
    'goal.g001': goalJson({ ...goal, o: 1 }), 'goal.g002': goalJson({ ...goal, n: 'Звонки', o: 2 }),
    'log.g001.l001': '2026-11-24 3', 'log.g001.l002': '2026-11-24 2', 'log.g002.l003': '2026-11-24 5', 'log.g002.l004': '2026-11-11 1', 'log.g002.l005': '2026-11-10 1',
  });
  const strip = dayStrip('2026-11-24', st.goals, st.logs);
  assert.equal(strip.length, 14);
  assert.deepEqual([strip[0].day, strip[13].day, strip[0].n, strip[13].n, strip[12].n], ['2026-11-11', '2026-11-24', 1, 3, 0]);
  const list = dayEntries('2026-11-24', st.goals, st.logs);
  assert.deepEqual(list.map((x) => [x.g.n, x.e.n]), [['Заказы', 2], ['Заказы', 3], ['Звонки', 5]]);
});

test('ввод результата: целое от 1, дата настоящая и не позже сегодня; запись за любой прошлый день', () => {
  assert.deepEqual(parseResult(' 12 ', '2026-11-24', '2026-11-24'), { day: '2026-11-24', n: 12 });
  assert.deepEqual(parseResult('5', '2026-01-10', '2026-11-24'), { day: '2026-01-10', n: 5 });
  for (const bad of ['0', '', '1,5', '-3', 'abc', '10000000', '1e3']) assert.equal(typeof parseResult(bad, '2026-11-24', '2026-11-24'), 'string', bad);
  assert.equal(parseResult('3', '2026-11-25', '2026-11-24'), 'Дата не позже сегодняшней.');
  assert.equal(parseResult('3', '', '2026-11-24'), 'Укажи дату.');
  assert.equal(parseResult('3', '2019-12-31', '2026-11-24'), 'Укажи дату.');
});

test('разбор срока плана: даты cfg.start и cfg.end читаются, неверные пропускаются', () => {
  assert.deepEqual([readState({ 'cfg.start': '2026-08-01', 'cfg.end': '2026-11-30' }).start, readState({ 'cfg.start': '2026-08-01', 'cfg.end': '2026-11-30' }).end], ['2026-08-01', '2026-11-30']);
  assert.deepEqual([readState({ 'cfg.start': '2026-02-30', 'cfg.end': 'завтра' }).start, readState({ 'cfg.end': 'завтра' }).end], ['', '']);
  assert.deepEqual([readState({}).start, readState({}).end], ['', '']);
});

test('порядок: сдвиг на соседа даёт номера только изменившимся; края не двигаются', () => {
  const items = [{ id: 'a', o: 1 }, { id: 'b', o: 2 }, { id: 'c', o: 3 }];
  assert.deepEqual(moveOrder(items, 1, -1), [['b', 1], ['a', 2]]);
  assert.deepEqual(moveOrder(items, 0, -1), []);
  assert.deepEqual(moveOrder(items, 2, 1), []);
  assert.deepEqual(moveOrder([{ id: 'a', o: 5 }, { id: 'b', o: 5 }], 0, 1), [['b', 1], ['a', 2]]);
});

test('разбор значений: цели, этапы с шагами, записи; мусор и сироты пропускаются; чужая разметка остаётся текстом', () => {
  const values = {
    'cfg.title': 'Путь',
    'goal.aaaa': goalJson({ ...goal, n: '<img src=x onerror=alert(1)>' }),
    'goal.bbbb': goalJson({ ...goal, n: 'Вторая', o: 0 }),
    'goal.cccc': '{"n":"без числа","p":"m"}',
    'goal.dddd': 'мусор',
    'stage.s001': '{"t":"Второй","o":2}',
    'stage.s002': '{"t":"Первый","o":1}',
    'step.s001.t001': '{"t":"шаг б","o":2,"d":1}',
    'step.s001.t002': '{"t":"шаг а","o":1,"d":0}',
    'step.s999.t003': '{"t":"сирота","o":1,"d":0}',
    'step.s002.t004': '{"t":"с описанием","o":1,"d":0,"w":" зачем <b>","k":"как"}',
    'step.s002.t005': '{"t":"с х","o":2,"d":0,"x":"<p>текст</p>"}',
    'log.aaaa.l001': '2026-11-02 3',
    'log.aaaa.l002': '2026-11-03 4',
    'log.aaaa.l003': '2026-11-03 4 ',
  };
  const s = readState(values);
  assert.equal(s.title, 'Путь');
  assert.deepEqual(s.goals.map((g) => g.id), ['bbbb', 'aaaa']);
  assert.equal(s.goals[1].n, '<img src=x onerror=alert(1)>');
  assert.deepEqual(s.stages.map((x) => x.id), ['s002', 's001']);
  assert.deepEqual(s.stages[1].steps.map((x) => x.t), ['шаг а', 'шаг б']);
  assert.equal(s.stages[1].steps[1].d, true);
  assert.equal(s.stages[1].steps[1].x, '');
  assert.equal(s.stages[0].steps[0].x, '<p><strong>Зачем:</strong> зачем &lt;b&gt;</p><p><strong>Как:</strong> как</p>');
  assert.equal(s.stages[0].steps[1].x, '<p>текст</p>');
  assert.equal(s.stages.flatMap((x) => x.steps).some((x) => x.t === 'сирота'), false);
  assert.deepEqual(s.logs.get('aaaa').map((e) => e.id), ['l002', 'l001']);
  assert.equal(parseLog('2026-11-02 0'), null);
  assert.equal(parseGoal('{"n":"а","t":0,"p":"m"}'), null);
  assert.equal(parseGoal('{"n":"а","t":5,"p":"c","s":"2026-12-05","e":"2026-12-01"}'), null);
});

