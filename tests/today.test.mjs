import test from 'node:test';
import assert from 'node:assert/strict';
import { dueReminders, loadInfo, loadView, missedText, nowAndNext, parseSeen, plannedMinutes, remindKey, timeRange } from '../src/js/today-state.js';

const block = (id, start, duration = null, extra = {}) => ({ id, date: '2026-11-17', start_min: start, duration_min: duration, done: false, ...extra });

test('«Сейчас» и «Далее»: идущий блок и ближайший следующий', () => {
  const list = [block(1, 540, 60), block(2, 600, 30), block(3, 900), block(4, null), block(5, 570, 60, { done: true })];
  assert.deepEqual(nowAndNext(list, 545), { now: list[0], next: list[1] });
  // 10:00 — конец первого блока и начало второго
  assert.equal(nowAndNext(list, 600).now.id, 2);
  assert.equal(nowAndNext(list, 600).next.id, 3);
  // блок без длительности идёт 30 минут
  assert.equal(nowAndNext(list, 929).now.id, 3);
  assert.equal(nowAndNext(list, 930).now, null);
  assert.equal(nowAndNext(list, 930).next, null);
  // сделанный и блок без времени не участвуют
  assert.deepEqual(nowAndNext([list[3], list[4]], 580), { now: null, next: null });
});

test('напоминание: в течение 10 минут после начала, один раз, не о сделанном', () => {
  const list = [block(1, 600), block(2, 600, 30, { done: true }), block(3, null)];
  assert.deepEqual(dueReminders(list, 599, []), []);
  assert.deepEqual(dueReminders(list, 600, []).map((b) => b.id), [1]);
  assert.deepEqual(dueReminders(list, 609, []).map((b) => b.id), [1]);
  assert.deepEqual(dueReminders(list, 610, []), []);
  assert.deepEqual(dueReminders(list, 600, [remindKey(list[0])]), []);
});

test('память о напоминаниях: только сегодняшние ключи, мусор отбрасывается', () => {
  assert.deepEqual(parseSeen('["5:2026-11-17","6:2026-11-16",7,"x:2026-11-17","<b>"]', '2026-11-17'), ['5:2026-11-17']);
  assert.deepEqual(parseSeen('{"a":1}', '2026-11-17'), []);
  assert.deepEqual(parseSeen('не json', '2026-11-17'), []);
  assert.deepEqual(parseSeen(null, '2026-11-17'), []);
});

test('подписи: время блока, загрузка дня, «Не сделано»', () => {
  assert.equal(timeRange(block(1, 600, 90)), '10:00–11:30');
  assert.equal(timeRange(block(1, 600)), '10:00');
  assert.equal(timeRange(block(1, null)), '');
  assert.deepEqual(loadInfo({ load_min: 120, limit_min: 360, reserve_min: 60 }), { text: '2 ч из 6 ч', over: false });
  assert.deepEqual(loadInfo({ load_min: 330, limit_min: 360, reserve_min: 60 }), { text: '5 ч 30 мин из 6 ч', over: true });
  assert.deepEqual(loadInfo({ load_min: 0, limit_min: 360, reserve_min: 0 }), { text: '0 ч из 6 ч', over: false });
  assert.deepEqual(loadInfo({ load_min: 0, limit_min: 0, reserve_min: 0 }), { text: '', over: false });
  assert.deepEqual(loadInfo({ load_min: 60, limit_min: 0, reserve_min: 0 }), { text: '1 ч', over: false });
  assert.equal(missedText({ blocks: 2, due: 1 }), 'Не сделано: 2 блока, сроков прошло: 1');
  assert.equal(missedText({ blocks: 0, due: 3 }), 'Сроков прошло: 3');
  assert.equal(missedText({ blocks: 0, due: 0 }), '');
});

test('дела на N минут: без объединения, многодневные без времени и дела без длительности не входят', () => {
  assert.equal(plannedMinutes([]), 0);
  assert.equal(plannedMinutes([block(1, 600, 90), block(2, 630, 120), block(3, 660, 60), block(4, 840, 120)]), 390);
  assert.equal(plannedMinutes([block(1, null, 30), block(2, 600), block(3, null, 60, { span: { n: 1, of: 2 } })]), 30);
  assert.equal(plannedMinutes([block(3, 600, 60, { span: { n: 1, of: 2 } })]), 60);
  assert.equal(plannedMinutes([block(1, 1380, 240)]), 60);
});

test('загрузка дня: один раз и параллельно, свободно, перегруз', () => {
  const day = (extra) => ({ load_min: 270, limit_min: 360, reserve_min: 0, parallel_min: 150, blocks: [], ...extra });
  const ok = loadView(day());
  assert.deepEqual([ok.single, ok.parallel, ok.free, ok.over], [120, 150, 90, false]);
  assert.equal(Math.round(ok.one * 10) / 10, 33.3);
  assert.equal(Math.round(ok.par * 10) / 10, 41.7);
  // резерв уменьшает «свободно» и норму
  const reserve = loadView(day({ reserve_min: 30 }));
  assert.deepEqual([reserve.free, reserve.over], [60, false]);
  // больше нормы, но меньше лимита: красная часть от нормы до конца занятого
  const soft = loadView(day({ load_min: 340, reserve_min: 30, parallel_min: 0 }));
  assert.deepEqual([soft.over, soft.overBy, soft.free], [true, 10, 0]);
  assert.equal(Math.round(soft.from * 10) / 10, 91.7);
  // больше лимита: шкала равна занятому, сегменты ужимаются, красная часть до края
  const over = loadView(day({ load_min: 450, parallel_min: 90 }));
  assert.deepEqual([over.over, over.overBy], [true, 90]);
  assert.equal(Math.round((over.one + over.par) * 10) / 10, 100);
  assert.equal(Math.round(over.from * 10) / 10, 80);
  // параллельного не больше занятого, лимита нет — шкалы нет
  assert.equal(loadView(day({ parallel_min: 999 })).parallel, 270);
  const free = loadView(day({ limit_min: 0 }));
  assert.deepEqual([free.over, free.one, free.par, free.single], [false, 0, 0, 120]);
});
