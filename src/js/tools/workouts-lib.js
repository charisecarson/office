// Чистая логика «Трекера тренировок»: разбор значений страницы, расчёт темпа, тоннажа, PR,
// подсказок прошлой тренировки, недельной серии с учётом заморозок и серий для графиков.

export const TPL_MAX = 50;
export const WKT_MAX = 2000;
export const BODY_MAX = 500;
export const FRZ_MAX = 200;
export const BLOCKS_MAX = 40;
export const SETS_MAX = 30;
export const TAGS_MAX = 8;
export const COLORS = 6;

export const STEPS = ['0.5', '1', '2.5', '5'];
export const DEFAULT_GOAL = 3;
export const DEFAULT_STEP = '2.5';
export const DEFAULT_REST = 90;

export const KIND_INFO = {
  wr: { label: 'Вес × повторения', short: 'Вес × повт.' },
  rp: { label: 'Только повторения', short: 'Повторения' },
  tm: { label: 'Время', short: 'Время' },
  dt: { label: 'Дистанция + время', short: 'Дистанция' },
};
export const KIND_ORDER = ['wr', 'rp', 'tm', 'dt'];

export const FEEL_INFO = {
  easy: { label: 'Легко', cls: 'is-easy' },
  norm: { label: 'Норм', cls: 'is-norm' },
  hard: { label: 'Тяжело', cls: 'is-hard' },
};
export const FEEL_ORDER = ['easy', 'norm', 'hard'];

export const PRESET_TAGS = ['мало сна', 'дискомфорт', 'натощак', 'энергия', 'восстановление'];

export const STARTER_TEMPLATES = [
  {
    n: 'Зал · Верх',
    c: 2,
    b: [
      { n: 'Жим гантелей лёжа', k: 'wr', sets: 3, w: 12, p: 10, s: '2.5' },
      { n: 'Тяга верхнего блока', k: 'wr', sets: 3, w: 30, p: 12, s: '2.5' },
      { n: 'Отжимания', k: 'rp', sets: 3, p: 12 },
      { n: 'Планка', k: 'tm', sets: 2, t: 60 },
    ],
  },
  {
    n: 'Пробежка',
    c: 3,
    b: [
      { n: 'Бег', k: 'dt', sets: 1, d: 5, t: 1800 },
      { n: 'Заминка и растяжка', k: 'tm', sets: 1, t: 600 },
    ],
  },
  {
    n: 'Йога',
    c: 5,
    b: [
      { n: 'Основная практика', k: 'tm', sets: 1, t: 1800 },
      { n: 'Дыхание и шавасана', k: 'tm', sets: 1, t: 600 },
    ],
  },
];

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const WD = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];

export function uid() {
  const bytes = new Uint8Array(5);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else bytes.forEach((_, i) => { bytes[i] = Math.floor(Math.random() * 256); });
  return [...bytes].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 8);
}

export function isDay(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

export function todayIso(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(iso, delta) {
  const dt = new Date(`${iso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

export function mondayOf(iso) {
  const dt = new Date(`${iso}T00:00:00Z`);
  const dow = (dt.getUTCDay() + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - dow);
  return dt.toISOString().slice(0, 10);
}

export function isoWeekKey(iso) {
  const dt = new Date(`${iso}T00:00:00Z`);
  const dow = (dt.getUTCDay() + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - dow + 3);
  const year = dt.getUTCFullYear();
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const week = 1 + Math.round(((dt - jan4) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

export function dayShort(iso) {
  if (!isDay(iso)) return '';
  const m = Number(iso.slice(5, 7)) - 1;
  const d = Number(iso.slice(8, 10));
  return `${d} ${MONTHS[m] ?? ''}`;
}

export function fmtNum(n, maxFrac = 2) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '0';
  const rounded = Math.round(Number(n) * 10 ** maxFrac) / 10 ** maxFrac;
  return String(rounded).replace('.', ',');
}

export function fmtDuration(min) {
  const m = Math.max(0, Math.round(Number(min) || 0));
  if (!m) return '0 мин';
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r} мин`;
  if (!r) return `${h} ч`;
  return `${h} ч ${r} мин`;
}

export function fmtSec(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export function calcPaceSec(km, sec) {
  const dist = Number(km) || 0;
  const time = Number(sec) || 0;
  if (dist <= 0 || time <= 0) return null;
  return Math.round(time / dist);
}

export function fmtPace(km, sec) {
  const pace = calcPaceSec(km, sec);
  if (pace === null) return '';
  return `${fmtSec(pace)} /км`;
}

export function normName(name) {
  return String(name ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function parseJson(raw) {
  if (typeof raw !== 'string') return null;
  try {
    const obj = JSON.parse(raw);
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : null;
  } catch {
    return null;
  }
}

export function parseWorkouts(values = {}) {
  const goalNum = Number(values['cfg.goal']);
  const restNum = Number(values['cfg.rest']);
  const st = {
    title: typeof values['cfg.title'] === 'string' && values['cfg.title'].trim() ? values['cfg.title'].trim() : '',
    tab: typeof values['cfg.tab'] === 'string' && values['cfg.tab'].trim() ? values['cfg.tab'].trim() : '',
    icon: typeof values['cfg.icon'] === 'string' && values['cfg.icon'].trim() ? values['cfg.icon'].trim() : 'timer',
    goal: Number.isInteger(goalNum) && goalNum >= 1 && goalNum <= 14 ? goalNum : DEFAULT_GOAL,
    step: STEPS.includes(values['cfg.step']) ? values['cfg.step'] : DEFAULT_STEP,
    rest: Number.isInteger(restNum) && restNum >= 15 && restNum <= 600 ? restNum : DEFAULT_REST,
    templates: [],
    workouts: [],
    freezes: new Map(),
    body: [],
  };

  for (const [k, v] of Object.entries(values)) {
    if (k.startsWith('tpl.')) {
      const id = k.slice(4);
      const obj = parseJson(v);
      if (id && obj && typeof obj.n === 'string' && Array.isArray(obj.b)) {
        st.templates.push({
          id,
          n: obj.n,
          c: Number(obj.c) >= 1 && Number(obj.c) <= COLORS ? Number(obj.c) : 1,
          o: Number.isFinite(Number(obj.o)) ? Number(obj.o) : 0,
          b: obj.b.filter((x) => x && typeof x.n === 'string' && KIND_INFO[x.k]),
        });
      }
    } else if (k.startsWith('wkt.')) {
      const id = k.slice(4);
      const obj = parseJson(v);
      if (id && obj && isDay(obj.d) && typeof obj.n === 'string' && Array.isArray(obj.b)) {
        st.workouts.push({
          id,
          d: obj.d,
          n: obj.n,
          m: Math.max(0, Number(obj.m) || 0),
          tpl: typeof obj.tpl === 'string' ? obj.tpl : '',
          f: FEEL_INFO[obj.f] ? obj.f : '',
          g: Array.isArray(obj.g) ? obj.g.filter((t) => typeof t === 'string' && t.trim()) : [],
          x: typeof obj.x === 'string' ? obj.x : '',
          b: obj.b
            .filter((x) => x && typeof x.n === 'string' && KIND_INFO[x.k])
            .map((x) => ({
              n: x.n,
              k: x.k,
              ...(x.s ? { s: String(x.s) } : {}),
              sets: Array.isArray(x.sets) ? x.sets : [],
            })),
        });
      }
    } else if (k.startsWith('frz.')) {
      const wk = k.slice(4);
      if (/^\d{4}-W\d{2}$/.test(wk)) st.freezes.set(wk, String(v || '1'));
    } else if (k.startsWith('body.')) {
      const id = k.slice(5);
      const obj = parseJson(v);
      if (id && obj && isDay(obj.d)) {
        st.body.push({ id, ...obj });
      }
    }
  }

  st.templates.sort((a, b) => a.o - b.o || a.n.localeCompare(b.n, 'ru'));
  st.workouts.sort((a, b) => (b.d > a.d ? 1 : b.d < a.d ? -1 : b.id.localeCompare(a.id)));
  st.body.sort((a, b) => (b.d > a.d ? 1 : b.d < a.d ? -1 : b.id.localeCompare(a.id)));
  return st;
}

export function blockTonnage(block) {
  if (!block || block.k !== 'wr') return 0;
  return (block.sets || []).reduce((sum, s) => {
    if (s.ok === 0) return sum;
    return sum + (Number(s.w) || 0) * (Number(s.r) || 0);
  }, 0);
}

export function workoutTonnage(workout) {
  return (workout?.b || []).reduce((sum, b) => sum + blockTonnage(b), 0);
}

export function workoutDistance(workout) {
  return (workout?.b || []).reduce((sum, b) => {
    if (b.k !== 'dt') return sum;
    return sum + (b.sets || []).reduce((acc, s) => (s.ok === 0 ? acc : acc + (Number(s.d) || 0)), 0);
  }, 0);
}

export function workoutKinds(workout) {
  const set = new Set();
  for (const b of workout?.b || []) {
    if (KIND_INFO[b.k]) set.add(b.k);
  }
  return [...set];
}

// Сводка текущей недели + серия недель с учётом заморозок (замороженная неделя не прерывает серию).
export function weekSummary(workouts, freezes, goal, today = todayIso()) {
  const mon = mondayOf(today);
  const wk = isoWeekKey(mon);
  const byDay = new Map();
  const byWeek = new Map();
  let totalMin = 0;

  for (const w of workouts) {
    byDay.set(w.d, (byDay.get(w.d) || 0) + 1);
    const wKey = isoWeekKey(w.d);
    byWeek.set(wKey, (byWeek.get(wKey) || 0) + 1);
    if (w.d >= mon && w.d <= addDays(mon, 6)) totalMin += w.m || 0;
  }

  const days = [];
  let doneCount = 0;
  for (let i = 0; i < 7; i += 1) {
    const iso = addDays(mon, i);
    const count = byDay.get(iso) || 0;
    doneCount += count;
    days.push({
      iso,
      wd: WD[i],
      num: Number(iso.slice(8, 10)),
      count,
      isToday: iso === today,
      isFuture: iso > today,
    });
  }

  // Серия недель: если текущая неделя уже выполнила цель — считаем её; если нет (ещё идёт) или заморожена —
  // начинаем проверку с прошлой недели. Замороженные недели пропускаем, не обрывая серию.
  let streak = 0;
  const curFrozen = freezes.has(wk);
  const curHit = doneCount >= goal;
  if (curHit) streak += 1;

  let cursor = addDays(mon, -7);
  for (let i = 0; i < 104; i += 1) {
    const key = isoWeekKey(cursor);
    if (freezes.has(key)) {
      cursor = addDays(cursor, -7);
      continue;
    }
    if ((byWeek.get(key) || 0) >= goal) {
      streak += 1;
      cursor = addDays(cursor, -7);
    } else {
      break;
    }
  }

  return {
    monday: mon,
    weekKey: wk,
    frozen: curFrozen,
    freezeReason: curFrozen ? freezes.get(wk) : '',
    doneCount,
    goal,
    totalMin,
    days,
    streak,
  };
}

// Исторический рекорд по упражнению и формату (по всем прошлым тренировкам).
export function exerciseBest(workouts, name, kind, excludeId = '') {
  const target = normName(name);
  if (!target) return null;
  let maxWeight = 0;
  let maxVolume = 0;
  let maxReps = 0;
  let maxTime = 0;
  let maxDist = 0;
  let bestPace = null;
  let found = false;

  for (const w of workouts) {
    if (excludeId && w.id === excludeId) continue;
    for (const b of w.b || []) {
      if (b.k !== kind || normName(b.n) !== target) continue;
      for (const s of b.sets || []) {
        if (s.ok === 0) continue;
        found = true;
        if (kind === 'wr') {
          const wt = Number(s.w) || 0;
          const rp = Number(s.r) || 0;
          if (wt > maxWeight) maxWeight = wt;
          if (wt * rp > maxVolume) maxVolume = wt * rp;
        } else if (kind === 'rp') {
          const rp = Number(s.r) || 0;
          if (rp > maxReps) maxReps = rp;
        } else if (kind === 'tm') {
          const t = Number(s.t) || 0;
          if (t > maxTime) maxTime = t;
        } else if (kind === 'dt') {
          const d = Number(s.d) || 0;
          const t = Number(s.t) || 0;
          if (d > maxDist) maxDist = d;
          if (d >= 1 && t > 0) {
            const pace = calcPaceSec(d, t);
            if (pace !== null && (bestPace === null || pace < bestPace)) bestPace = pace;
          }
        }
      }
    }
  }
  if (!found) return null;
  return { maxWeight, maxVolume, maxReps, maxTime, maxDist, bestPace };
}

export function isSetPr(kind, set, prevBest) {
  if (!prevBest || !set || set.ok === 0) return false;
  if (kind === 'wr') {
    const w = Number(set.w) || 0;
    const r = Number(set.r) || 0;
    return (w > 0 && r > 0) && (w > prevBest.maxWeight || (w * r > prevBest.maxVolume && prevBest.maxVolume > 0));
  }
  if (kind === 'rp') {
    const r = Number(set.r) || 0;
    return r > prevBest.maxReps && prevBest.maxReps > 0;
  }
  if (kind === 'tm') {
    const t = Number(set.t) || 0;
    return t > prevBest.maxTime && prevBest.maxTime > 0;
  }
  if (kind === 'dt') {
    const d = Number(set.d) || 0;
    const t = Number(set.t) || 0;
    if (d > prevBest.maxDist && prevBest.maxDist > 0) return true;
    if (d >= 1 && t > 0 && prevBest.bestPace !== null) {
      const pace = calcPaceSec(d, t);
      return pace !== null && pace < prevBest.bestPace;
    }
  }
  return false;
}

// Подсказка результата последней тренировки по конкретному упражнению.
export function lastExerciseHint(workouts, name, kind, excludeId = '') {
  const target = normName(name);
  if (!target) return '';
  for (const w of workouts) {
    if (excludeId && w.id === excludeId) continue;
    const blk = (w.b || []).find((b) => b.k === kind && normName(b.n) === target && (b.sets || []).some((s) => s.ok !== 0));
    if (!blk) continue;
    const okSets = blk.sets.filter((s) => s.ok !== 0);
    if (!okSets.length) continue;
    if (kind === 'wr') {
      const sameWeight = okSets.every((s) => Number(s.w) === Number(okSets[0].w));
      if (sameWeight) {
        return `Прошлая (${dayShort(w.d)}): ${fmtNum(okSets[0].w)} кг × ${okSets.map((s) => s.r).join(', ')}`;
      }
      return `Прошлая (${dayShort(w.d)}): ${okSets.slice(0, 4).map((s) => `${fmtNum(s.w)}×${s.r}`).join(' · ')}`;
    }
    if (kind === 'rp') {
      return `Прошлая (${dayShort(w.d)}): ${okSets.map((s) => s.r).join(', ')} повт.`;
    }
    if (kind === 'tm') {
      return `Прошлая (${dayShort(w.d)}): ${okSets.map((s) => fmtSec(s.t)).join(', ')}`;
    }
    const first = okSets[0];
    const pace = fmtPace(first.d, first.t);
    return `Прошлая (${dayShort(w.d)}): ${fmtNum(first.d)} км · ${fmtSec(first.t)}${pace ? ` (${pace})` : ''}`;
  }
  return '';
}

export function exerciseCatalog(workouts, templates = []) {
  const map = new Map();
  for (const w of workouts) {
    for (const b of w.b || []) {
      const key = `${b.k}:${normName(b.n)}`;
      if (!map.has(key)) map.set(key, { name: b.n, kind: b.k, count: 0 });
      map.get(key).count += 1;
    }
  }
  for (const t of templates) {
    for (const b of t.b || []) {
      const key = `${b.k}:${normName(b.n)}`;
      if (!map.has(key)) map.set(key, { name: b.n, kind: b.k, count: 0 });
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ru'));
}

// Серии для графиков прогресса в стиле .lchart Календаря.
export function progressSeries(workouts, { period = '3m', metric = 'maxWeight', exercise = '', today = todayIso() } = {}) {
  const spanDays = period === '4w' ? 28 : period === '1y' ? 365 : 90;
  const from = addDays(today, -(spanDays - 1));
  const inRange = workouts.filter((w) => w.d >= from && w.d <= today).slice().reverse();

  if (metric === 'hours') {
    const weeks = period === '4w' ? 4 : period === '1y' ? 12 : 12;
    const mon = mondayOf(today);
    const stepWeeks = period === '1y' ? 4 : 1;
    const pts = [];
    for (let i = weeks - 1; i >= 0; i -= 1) {
      const start = addDays(mon, -i * stepWeeks * 7);
      const end = addDays(start, stepWeeks * 7 - 1);
      const mins = workouts
        .filter((w) => w.d >= start && w.d <= end)
        .reduce((sum, w) => sum + (w.m || 0), 0);
      const hrs = Math.round((mins / 60) * 10) / 10;
      pts.push({
        label: dayShort(start),
        fullLabel: stepWeeks > 1 ? `${dayShort(start)} – ${dayShort(end)}` : `Неделя ${dayShort(start)}`,
        date: start,
        value: hrs,
        display: fmtDuration(mins),
      });
    }
    const maxVal = Math.max(0, ...pts.map((p) => p.value));
    return {
      points: pts,
      unit: 'ч',
      targetLine: maxVal > 0 ? maxVal : null,
      targetLabel: maxVal > 0 ? `макс ${fmtNum(maxVal, 1)} ч` : '',
      isLowerBetter: false,
    };
  }

  if (metric === 'distance' || metric === 'pace') {
    const pts = [];
    for (const w of inRange) {
      let dist = 0;
      let sec = 0;
      for (const b of w.b || []) {
        if (b.k !== 'dt') continue;
        for (const s of b.sets || []) {
          if (s.ok === 0) continue;
          dist += Number(s.d) || 0;
          sec += Number(s.t) || 0;
        }
      }
      if (dist <= 0) continue;
      if (metric === 'distance') {
        const val = Math.round(dist * 100) / 100;
        pts.push({
          label: dayShort(w.d),
          fullLabel: `${dayShort(w.d)} · ${w.n}`,
          date: w.d,
          value: val,
          display: `${fmtNum(val)} км`,
        });
      } else if (sec > 0) {
        const paceMin = Math.round((sec / dist / 60) * 100) / 100;
        pts.push({
          label: dayShort(w.d),
          fullLabel: `${dayShort(w.d)} · ${w.n}`,
          date: w.d,
          value: paceMin,
          display: fmtPace(dist, sec),
        });
      }
    }
    const vals = pts.map((p) => p.value);
    const rec = vals.length ? (metric === 'pace' ? Math.min(...vals) : Math.max(...vals)) : null;
    return {
      points: pts,
      unit: metric === 'pace' ? 'мин/км' : 'км',
      targetLine: rec,
      targetLabel: rec !== null ? (metric === 'pace' ? `рекорд ${fmtSec(Math.round(rec * 60))}` : `рекорд ${fmtNum(rec)} км`) : '',
      isLowerBetter: metric === 'pace',
    };
  }

  // maxWeight или tonnage по выбранному упражнению (формат wr).
  const target = normName(exercise);
  const pts = [];
  for (const w of inRange) {
    let bestW = 0;
    let ton = 0;
    let hit = false;
    for (const b of w.b || []) {
      if (b.k !== 'wr') continue;
      if (target && normName(b.n) !== target) continue;
      for (const s of b.sets || []) {
        if (s.ok === 0) continue;
        hit = true;
        const wt = Number(s.w) || 0;
        const rp = Number(s.r) || 0;
        if (wt > bestW) bestW = wt;
        ton += wt * rp;
      }
    }
    if (!hit) continue;
    const val = metric === 'maxWeight' ? Math.round(bestW * 10) / 10 : Math.round(ton);
    pts.push({
      label: dayShort(w.d),
      fullLabel: `${dayShort(w.d)} · ${w.n}`,
      date: w.d,
      value: val,
      display: metric === 'maxWeight' ? `${fmtNum(val)} кг` : `${fmtNum(val, 0)} кг`,
    });
  }
  const vals = pts.map((p) => p.value);
  const rec = vals.length ? Math.max(...vals) : null;
  return {
    points: pts,
    unit: 'кг',
    targetLine: rec,
    targetLabel: rec !== null ? `рекорд ${fmtNum(rec)} кг` : '',
    isLowerBetter: false,
  };
}

export function bodyWeightSeries(bodyList, period = '3m', today = todayIso()) {
  const spanDays = period === '4w' ? 28 : period === '1y' ? 365 : 90;
  const from = addDays(today, -(spanDays - 1));
  const pts = bodyList
    .filter((b) => b.d >= from && b.d <= today && Number(b.w) > 0)
    .slice()
    .reverse()
    .map((b) => ({
      label: dayShort(b.d),
      fullLabel: dayShort(b.d),
      date: b.d,
      value: Number(b.w),
      display: `${fmtNum(b.w, 1)} кг`,
    }));
  return {
    points: pts,
    unit: 'кг',
    targetLine: null,
    targetLabel: '',
    isLowerBetter: false,
  };
}
