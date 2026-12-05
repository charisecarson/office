import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  bodyWeightSeries,
  calcPaceSec,
  exerciseBest,
  fmtDuration,
  fmtPace,
  fmtSec,
  isSetPr,
  isoWeekKey,
  lastExerciseHint,
  parseWorkouts,
  progressSeries,
  weekSummary,
  workoutDistance,
  workoutTonnage,
} from '../src/js/tools/workouts-lib.js';
import { importGuide } from '../src/js/import-guide.js';

test('страница «Трекер тренировок»: ключи, очистка, пределы, экспорт/импорт (tools/workouts-unit.php)', () => {
  const out = execFileSync('php', ['tools/workouts-unit.php'], { encoding: 'utf8' });
  assert.match(out, /OK: workouts-unit/);
});

test('темп и форматирование времени: авторасчёт мин/км и длительность', () => {
  assert.equal(calcPaceSec(5, 1500), 300);
  assert.equal(fmtPace(5, 1500), '5:00 /км');
  assert.equal(fmtPace(0, 1500), '');
  assert.equal(fmtSec(75), '1:15');
  assert.equal(fmtSec(3665), '1:01:05');
  assert.equal(fmtDuration(95), '1 ч 35 мин');
  assert.equal(fmtDuration(45), '45 мин');
});

test('разбор значений страницы: настройки, шаблоны, тренировки, заморозки и замеры', () => {
  const st = parseWorkouts({
    'cfg.goal': '4',
    'cfg.step': '1',
    'cfg.rest': '60',
    'tpl.t001': JSON.stringify({ n: 'Верх', c: 2, o: 0, b: [{ n: 'Жим', k: 'wr', sets: 3 }] }),
    'wkt.w001': JSON.stringify({
      d: '2026-03-10',
      n: 'Верх',
      m: 50,
      f: 'norm',
      b: [
        { n: 'Жим', k: 'wr', sets: [{ w: 50, r: 10, ok: 1 }, { w: 50, r: 8, ok: 1 }] },
        { n: 'Бег', k: 'dt', sets: [{ d: 3.5, t: 1200, ok: 1 }] },
      ],
    }),
    'frz.2026-W10': 'Отпуск',
    'body.b001': JSON.stringify({ d: '2026-03-09', w: 65.2, wa: 71 }),
  });

  assert.equal(st.goal, 4);
  assert.equal(st.step, '1');
  assert.equal(st.rest, 60);
  assert.equal(st.templates.length, 1);
  assert.equal(st.workouts.length, 1);
  assert.equal(st.freezes.get('2026-W10'), 'Отпуск');
  assert.equal(st.body.length, 1);
  assert.equal(workoutTonnage(st.workouts[0]), 900);
  assert.equal(workoutDistance(st.workouts[0]), 3.5);
});

test('недельная сводка и серия: замороженная неделя не обрывает серию', () => {
  const today = '2026-03-18'; // среда W12
  const workouts = [
    // W12 (текущая): 2 из 2
    { id: 'w1', d: '2026-03-16', n: 'А', m: 45, b: [] },
    { id: 'w2', d: '2026-03-18', n: 'Б', m: 30, b: [] },
    // W11 заморожена (0 тренировок)
    // W10: 2 из 2
    { id: 'w3', d: '2026-03-02', n: 'А', m: 40, b: [] },
    { id: 'w4', d: '2026-03-05', n: 'Б', m: 50, b: [] },
  ];
  const freezes = new Map([[isoWeekKey('2026-03-11'), 'Болезнь']]);
  const sum = weekSummary(workouts, freezes, 2, today);

  assert.equal(sum.doneCount, 2);
  assert.equal(sum.totalMin, 75);
  assert.equal(sum.days.length, 7);
  assert.equal(sum.frozen, false);
  assert.equal(sum.streak, 2);
});

test('PR и подсказка прошлой тренировки работают по всем форматам блоков', () => {
  const history = [
    {
      id: 'w1',
      d: '2026-03-10',
      n: 'Зал',
      m: 50,
      b: [
        { n: 'Жим лёжа', k: 'wr', sets: [{ w: 60, r: 10, ok: 1 }, { w: 60, r: 8, ok: 1 }] },
        { n: 'Подтягивания', k: 'rp', sets: [{ r: 10, ok: 1 }] },
        { n: 'Планка', k: 'tm', sets: [{ t: 90, ok: 1 }] },
        { n: 'Бег', k: 'dt', sets: [{ d: 5, t: 1650, ok: 1 }] },
      ],
    },
  ];

  const hint = lastExerciseHint(history, 'жим лёжа', 'wr');
  assert.match(hint, /60 кг × 10, 8/);

  const bestWr = exerciseBest(history, 'Жим лёжа', 'wr');
  assert.equal(isSetPr('wr', { w: 62.5, r: 8, ok: 1 }, bestWr), true);
  assert.equal(isSetPr('wr', { w: 60, r: 8, ok: 1 }, bestWr), false);

  const bestRp = exerciseBest(history, 'Подтягивания', 'rp');
  assert.equal(isSetPr('rp', { r: 11, ok: 1 }, bestRp), true);

  const bestTm = exerciseBest(history, 'Планка', 'tm');
  assert.equal(isSetPr('tm', { t: 95, ok: 1 }, bestTm), true);

  const bestDt = exerciseBest(history, 'Бег', 'dt');
  assert.equal(isSetPr('dt', { d: 5, t: 1550, ok: 1 }, bestDt), true);
});

test('графики прогресса и динамика веса тела строят серии корректно', () => {
  const workouts = [
    { id: 'w2', d: '2026-03-15', n: 'Зал', m: 60, b: [{ n: 'Жим', k: 'wr', sets: [{ w: 65, r: 8, ok: 1 }] }] },
    { id: 'w1', d: '2026-03-08', n: 'Зал', m: 45, b: [{ n: 'Жим', k: 'wr', sets: [{ w: 60, r: 10, ok: 1 }] }] },
  ];
  const sMax = progressSeries(workouts, { period: '4w', metric: 'maxWeight', exercise: 'Жим', today: '2026-03-18' });
  assert.equal(sMax.points.length, 2);
  assert.equal(sMax.points[0].value, 60);
  assert.equal(sMax.points[1].value, 65);
  assert.equal(sMax.targetLine, 65);

  const sHours = progressSeries(workouts, { period: '4w', metric: 'hours', today: '2026-03-18' });
  assert.equal(sHours.points.length, 4);

  const bSeries = bodyWeightSeries([
    { id: 'b2', d: '2026-03-15', w: 64.2 },
    { id: 'b1', d: '2026-03-01', w: 65.0 },
  ], '4w', '2026-03-18');
  assert.equal(bSeries.points.length, 2);
  assert.equal(bSeries.points[0].value, 65);
  assert.equal(bSeries.points[1].value, 64.2);
});

test('справка импорта Markdown генерирует образец и промпт для workouts и workouts-<id>', () => {
  const g1 = importGuide('workouts');
  const g2 = importGuide('workouts-ab12cd');
  assert.ok(g1 && g2);
  assert.match(g1.sample, /- cfg\.goal: 3/);
  assert.match(g1.sample, /- tpl\./);
  assert.match(g1.sample, /- wkt\./);
  assert.match(g1.sample, /- frz\./);
  assert.match(g1.sample, /- body\./);
});
