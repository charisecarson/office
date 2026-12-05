// Графики в стиле Календаря Office (.donut и .lchart) и опциональный блок замеров тела.
import { el, icon } from '../text.js';
import { bodyWeightSeries, dayShort, fmtNum } from './workouts-lib.js';

const NS = 'http://www.w3.org/2000/svg';

function sv(tag, attrs = {}, children = []) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== null && v !== undefined) n.setAttribute(k, String(v));
  }
  const list = Array.isArray(children) ? children : [children];
  for (const ch of list) {
    if (ch === null || ch === undefined) continue;
    n.append(typeof ch === 'string' ? document.createTextNode(ch) : ch);
  }
  return n;
}

// Кольцо выполнения недельной цели в стиле .donut Календаря.
export function weekDonut({ doneCount, goal, frozen }) {
  const r = 30;
  const C = 2 * Math.PI * r;
  const total = Math.max(1, goal);
  const ratio = Math.min(1, doneCount / total);
  const label = frozen
    ? `Неделя заморожена: выполнено ${doneCount} из ${goal}`
    : `Цель недели: выполнено ${doneCount} из ${goal}`;
  return sv(
    'svg',
    { class: `wk-donut${frozen ? ' is-frozen' : ''}`, viewBox: '0 0 80 80', role: 'img', 'aria-label': label },
    [
      sv('circle', { class: 'wk-donut__bg', cx: 40, cy: 40, r, fill: 'none', 'stroke-width': 7 }),
      ratio > 0
        ? sv('circle', {
            class: 'wk-donut__fg',
            cx: 40,
            cy: 40,
            r,
            fill: 'none',
            'stroke-width': 7,
            'stroke-dasharray': `${(ratio * C).toFixed(1)} ${C.toFixed(1)}`,
            transform: 'rotate(-90 40 40)',
          })
        : null,
      sv('text', { class: 'wk-donut__t', x: 40, y: 40, dy: '.35em' }, [
        sv('tspan', { class: 'wk-donut__big' }, String(doneCount)),
        sv('tspan', { class: 'wk-donut__sm' }, `/${goal}`),
      ]),
    ]
  );
}

// Линейный график в стиле .lchart Календаря: плавная кривая, заливка, пунктирная линия цели/рекорда, кликабельные точки.
export function progressChart(series, { selectedIdx = -1, onSelect, ariaLabel = 'График прогресса' } = {}) {
  const wrap = el('div', 'wk-chart');
  const pts = series.points || [];
  if (!pts.length) {
    wrap.append(el('p', 'wk-empty-note', 'За выбранный период данных пока нет.'));
    return wrap;
  }

  const W = 560;
  const H = 160;
  const L = 26;
  const R = 534;
  const T = 22;
  const B = 128;

  const vals = pts.map((p) => p.value);
  const rawMin = Math.min(...vals, ...(series.targetLine !== null ? [series.targetLine] : []));
  const rawMax = Math.max(...vals, ...(series.targetLine !== null ? [series.targetLine] : []));
  const pad = Math.max((rawMax - rawMin) * 0.16, rawMax === 0 ? 1 : rawMax * 0.12);
  const ymin = Math.max(0, rawMin - pad);
  const ymax = rawMax + pad;
  const span = Math.max(0.001, ymax - ymin);

  const X = (i) => (pts.length === 1 ? (L + R) / 2 : L + (i * (R - L)) / (pts.length - 1));
  const Y = (v) => {
    const norm = (v - ymin) / span;
    return series.isLowerBetter ? T + norm * (B - T) : B - norm * (B - T);
  };
  const f = (n) => n.toFixed(1);

  let line = `M${f(X(0))} ${f(Y(pts[0].value))}`;
  for (let i = 1; i < pts.length; i += 1) {
    const xm = (X(i - 1) + X(i)) / 2;
    line += ` C${f(xm)} ${f(Y(pts[i - 1].value))} ${f(xm)} ${f(Y(pts[i].value))} ${f(X(i))} ${f(Y(pts[i].value))}`;
  }
  const area = pts.length > 1 ? `${line} L${f(X(pts.length - 1))} ${B} L${f(X(0))} ${B} Z` : '';

  const showEvery = Math.max(1, Math.ceil(pts.length / 7));
  const activeIdx = selectedIdx >= 0 && selectedIdx < pts.length ? selectedIdx : pts.length - 1;
  const active = pts[activeIdx];

  const badge = el('div', 'wk-chart__tip');
  badge.append(el('span', 'wk-chart__tip-d', active.fullLabel), el('b', 'wk-chart__tip-v', active.display));

  const targetY = series.targetLine !== null ? Y(series.targetLine) : null;
  const svg = sv('svg', { class: 'wk-lchart', viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': ariaLabel }, [
    area ? sv('path', { class: 'wk-lc__area', d: area }) : null,
    targetY !== null
      ? [
          sv('line', { class: 'wk-lc__lim', x1: 12, x2: W - 12, y1: f(targetY), y2: f(targetY) }),
          series.targetLabel
            ? sv('text', { class: 'wk-lc__lt', x: 14, y: f(Math.max(12, targetY - 6)) }, series.targetLabel)
            : null,
        ]
      : null,
    pts.length > 1 ? sv('path', { class: 'wk-lc__line', d: line }) : null,
    ...pts.map((p, i) => {
      const isSel = i === activeIdx;
      const g = sv(
        'g',
        {
          class: `wk-lc__g${isSel ? ' is-sel' : ''}`,
          tabindex: '0',
          role: 'button',
          'aria-label': `${p.fullLabel}: ${p.display}`,
        },
        [
          sv('title', {}, `${p.fullLabel} · ${p.display}`),
          sv('circle', { class: 'wk-lc__hit', cx: f(X(i)), cy: f(Y(p.value)), r: 15 }),
          sv('circle', { class: `wk-lc__pt${isSel ? ' is-sel' : ''}`, cx: f(X(i)), cy: f(Y(p.value)), r: isSel ? 5.5 : 4 }),
          i % showEvery === 0 || i === pts.length - 1
            ? sv('text', { class: `wk-lc__d${isSel ? ' is-sel' : ''}`, x: f(X(i)), y: H - 8 }, p.label)
            : null,
        ]
      );
      const pick = () => onSelect?.(i);
      g.addEventListener('click', pick);
      g.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          pick();
        }
      });
      return g;
    }),
  ]);

  wrap.append(badge, svg);
  return wrap;
}

// Опциональный блок «Замеры тела» на вкладке Прогресс.
export function renderBodySection(bodyList, { open, period, selectedIdx, onToggle, onAdd, onDelete, onSelectPoint }) {
  const sec = el('section', 'wk-card wk-body');
  const head = el('div', 'wk-body__h');
  const toggleBtn = el('button', 'wk-body__tg');
  toggleBtn.type = 'button';
  toggleBtn.setAttribute('aria-expanded', String(open));
  const latest = bodyList[0];
  const summary = latest
    ? `${latest.w ? `${fmtNum(latest.w, 1)} кг` : ''}${latest.w && latest.wa ? ' · ' : ''}${latest.wa ? `талия ${fmtNum(latest.wa, 1)} см` : ''} (${dayShort(latest.d)})`
    : 'необязательно';
  toggleBtn.append(
    el('span', 'wk-body__title', 'Замеры тела'),
    el('span', 'wk-body__sub', summary),
    icon(open ? 'chev-up' : 'chev-down', 'icon--sm')
  );
  toggleBtn.addEventListener('click', onToggle);

  const addBtn = el('button', 'btn btn--soft btn--sm');
  addBtn.type = 'button';
  addBtn.append(icon('plus', 'icon--sm'), el('span', '', 'Замер'));
  addBtn.addEventListener('click', onAdd);

  head.append(toggleBtn, addBtn);
  sec.append(head);

  if (!open) return sec;

  const inner = el('div', 'wk-body__in');
  const series = bodyWeightSeries(bodyList, period);
  if (series.points.length >= 2) {
    inner.append(progressChart(series, { selectedIdx, onSelect: onSelectPoint, ariaLabel: 'Динамика веса тела' }));
  }

  if (!bodyList.length) {
    inner.append(el('p', 'wk-empty-note', 'Замеров пока нет. Добавь вес или обхваты, чтобы видеть динамику.'));
  } else {
    const list = el('ul', 'wk-blist');
    const labels = [
      ['w', 'Вес', 'кг'],
      ['wa', 'Талия', 'см'],
      ['ch', 'Грудь', 'см'],
      ['hi', 'Бёдра', 'см'],
      ['ar', 'Рука', 'см'],
      ['th', 'Бедро', 'см'],
    ];
    for (const item of bodyList.slice(0, 15)) {
      const li = el('li', 'wk-blist__row');
      const left = el('div', 'wk-blist__l');
      left.append(el('b', 'wk-blist__d', dayShort(item.d)));
      const vals = el('span', 'wk-blist__v');
      const parts = labels
        .filter(([k]) => item[k] !== undefined && item[k] !== null)
        .map(([k, lbl, u]) => `${lbl}: ${fmtNum(item[k], 1)} ${u}`);
      vals.textContent = parts.join(' · ');
      left.append(vals);
      if (item.x) left.append(el('span', 'wk-blist__x', item.x));

      const del = el('button', 'wk-ib wk-ib--d');
      del.type = 'button';
      del.setAttribute('aria-label', `Удалить замер за ${dayShort(item.d)}`);
      del.append(icon('trash', 'icon--sm'));
      del.addEventListener('click', () => onDelete(item));

      li.append(left, del);
      list.append(li);
    }
    inner.append(list);
  }
  sec.append(inner);
  return sec;
}
