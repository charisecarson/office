// Чистые SVG-графики и диаграммы для вкладки «Маркетинг» в стиле Office (tokens.css).
import { el } from '../text.js';
import { fmtNum } from './promo-lib.js';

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

// Кольцо прогресса (для дня, целей периода и недельных целей).
export function ringDonut({ actual, goal, size = 76, label = '', warn = false }) {
  const r = 30;
  const C = 2 * Math.PI * r;
  const total = Math.max(1, goal || 0);
  const ratio = Math.min(1, (actual || 0) / total);
  const aria = label || `${actual} из ${goal}`;
  return sv(
    'svg',
    {
      class: `pm-donut${warn ? ' is-warn' : ''}`,
      width: size,
      height: size,
      viewBox: '0 0 80 80',
      role: 'img',
      'aria-label': aria,
    },
    [
      sv('circle', { class: 'pm-donut__bg', cx: 40, cy: 40, r, fill: 'none', 'stroke-width': 7 }),
      ratio > 0
        ? sv('circle', {
            class: 'pm-donut__fg',
            cx: 40,
            cy: 40,
            r,
            fill: 'none',
            'stroke-width': 7,
            'stroke-dasharray': `${(ratio * C).toFixed(1)} ${C.toFixed(1)}`,
            transform: 'rotate(-90 40 40)',
          })
        : null,
      sv('text', { class: 'pm-donut__t', x: 40, y: 40, dy: '.35em' }, [
        sv('tspan', { class: 'pm-donut__big' }, String(actual)),
        sv('tspan', { class: 'pm-donut__sm' }, `/${goal}`),
      ]),
    ]
  );
}

// Тепловая карта / столбцы активности по дням (28 дней).
export function dailyActivityChart(days) {
  const wrap = el('div', 'pm-heat');
  if (!days.length) {
    wrap.append(el('p', 'pm-empty', 'Данных по дням пока нет.'));
    return wrap;
  }
  const maxVal = Math.max(1, ...days.map((d) => d.total));
  const W = 560;
  const H = 128;
  const L = 12;
  const R = 548;
  const T = 16;
  const B = 98;
  const step = (R - L) / days.length;
  const barW = Math.max(6, step - 4);

  const svg = sv('svg', { class: 'pm-svg', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Активность по дням за 4 недели' }, [
    sv('line', { class: 'pm-axis', x1: L, x2: R, y1: B, y2: B }),
    ...days.map((d, i) => {
      const x = L + i * step + (step - barW) / 2;
      const h = d.total > 0 ? Math.max(6, (d.total / maxVal) * (B - T)) : 3;
      const y = B - h;
      const cls = d.total > 0 ? 'pm-bar pm-bar--on' : d.isOff ? 'pm-bar pm-bar--off' : 'pm-bar';
      const title = `${d.label}: действий ${d.total} (посты ${d.posts}, комм. ${d.comments}, письма ${d.emails}, практика ${d.practices})${d.isOff ? ' · выходной' : ''}`;
      return sv('g', {}, [
        sv('title', {}, title),
        sv('rect', { class: cls, x: x.toFixed(1), y: y.toFixed(1), width: barW.toFixed(1), height: h.toFixed(1), rx: 3 }),
        i % 4 === 0 || i === days.length - 1
          ? sv('text', { class: 'pm-lbl', x: (x + barW / 2).toFixed(1), y: H - 8 }, d.label)
          : null,
      ]);
    }),
  ]);
  wrap.append(svg);
  return wrap;
}

// Столбчато-составной график динамики контента по неделям (публикации + комментарии).
export function weeklyContentChart(weeks) {
  const wrap = el('div', 'pm-wchart');
  if (!weeks.length) {
    wrap.append(el('p', 'pm-empty', 'Данных по неделям пока нет.'));
    return wrap;
  }
  const maxVal = Math.max(1, ...weeks.map((w) => w.total));
  const W = 560;
  const H = 160;
  const L = 24;
  const R = 536;
  const T = 20;
  const B = 126;
  const step = (R - L) / weeks.length;
  const barW = Math.min(34, step * 0.56);

  const svg = sv('svg', { class: 'pm-svg', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Динамика контента по неделям' }, [
    sv('line', { class: 'pm-axis', x1: L, x2: R, y1: B, y2: B }),
    ...weeks.map((w, i) => {
      const cx = L + i * step + step / 2;
      const x = cx - barW / 2;
      const totalH = (w.total / maxVal) * (B - T);
      const postH = w.total > 0 ? (w.posts / w.total) * totalH : 0;
      const cmtH = Math.max(0, totalH - postH);
      const yPost = B - postH;
      const yCmt = yPost - cmtH;
      return sv('g', {}, [
        sv('title', {}, `${w.fullLabel}: публикаций ${w.posts}, комментариев ${w.comments}`),
        w.comments > 0
          ? sv('rect', { class: 'pm-bar pm-bar--cmt', x: x.toFixed(1), y: yCmt.toFixed(1), width: barW.toFixed(1), height: Math.max(2, cmtH).toFixed(1), rx: 3 })
          : null,
        w.posts > 0
          ? sv('rect', { class: 'pm-bar pm-bar--post', x: x.toFixed(1), y: yPost.toFixed(1), width: barW.toFixed(1), height: Math.max(2, postH).toFixed(1), rx: 3 })
          : null,
        w.total > 0
          ? sv('text', { class: 'pm-val', x: cx.toFixed(1), y: Math.max(12, B - totalH - 5).toFixed(1) }, String(w.total))
          : null,
        sv('text', { class: 'pm-lbl', x: cx.toFixed(1), y: H - 10 }, w.label),
      ]);
    }),
  ]);

  const legend = el('div', 'pm-legend');
  legend.append(
    el('span', 'pm-legend__item pm-legend__item--post', 'Публикации'),
    el('span', 'pm-legend__item pm-legend__item--cmt', 'Комментарии')
  );
  wrap.append(svg, legend);
  return wrap;
}

// Горизонтальная воронка лидов.
export function funnelChart(steps) {
  const wrap = el('div', 'pm-funnel');
  const max = Math.max(1, ...steps.map((s) => s.count));
  const base = steps[0]?.count || 0;

  for (let i = 0; i < steps.length; i += 1) {
    const s = steps[i];
    const pct = base > 0 ? Math.round((s.count / base) * 100) : 0;
    const widthPct = s.count > 0 ? Math.max(4, Math.round((s.count / max) * 100)) : 0;
    const row = el('div', 'pm-funnel__row');
    row.append(el('span', 'pm-funnel__lbl', s.label));
    const track = el('div', 'pm-funnel__track');
    const fill = el('div', `pm-funnel__fill pm-funnel__fill--${i}`);
    fill.style.width = `${widthPct}%`;
    track.append(fill);
    row.append(track, el('span', 'pm-funnel__num', `${fmtNum(s.count)} (${pct}%)`));
    wrap.append(row);
  }
  return wrap;
}

// Горизонтальные полосы сравнения (площадки / форматы).
export function horizontalBars(items, { valueKey = 'responses', suffix = '', emptyText = 'Данных пока нет.' } = {}) {
  const wrap = el('div', 'pm-hbars');
  if (!items.length) {
    wrap.append(el('p', 'pm-empty', emptyText));
    return wrap;
  }
  const max = Math.max(1, ...items.map((x) => Number(x[valueKey]) || 0));
  for (const item of items.slice(0, 8)) {
    const val = Number(item[valueKey]) || 0;
    const w = val > 0 ? Math.max(4, Math.round((val / max) * 100)) : 0;
    const row = el('div', 'pm-hbar');
    row.append(el('span', 'pm-hbar__lbl', item.label));
    const track = el('div', 'pm-hbar__track');
    const fill = el('div', 'pm-hbar__fill');
    fill.style.width = `${w}%`;
    track.append(fill);
    const meta = `${fmtNum(val)}${suffix} · постов: ${item.posts}${item.per100 !== null ? ` · ${fmtNum(item.per100, 1)}/100` : ''}`;
    row.append(track, el('span', 'pm-hbar__val', meta));
    wrap.append(row);
  }
  return wrap;
}
