// Контраст WCAG 2.x по токенам тем (src/css/*.css, без зависимостей и без браузера).
// Запуск: node tools/contrast.mjs [--theme=cold|light|dark|all] [--only-fail] [--with="--ink-3=#536170,--lane-2=#D5DCE3"] [--report]
// Токены берутся из блоков `:root` и `:root[data-theme="…"]` всех файлов src/css (локальные поправки темы тоже); --with подменяет значения
// «что если», не трогая файлы. Код возврата 1, если проваливается хотя бы одна пара (--report — всегда 0).
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'css');
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.length ? v.join('=') : true]; }));
const THEMES = args.theme && args.theme !== 'all' ? [args.theme] : ['light', 'dark', 'cold'];

// ---- токены ----
const blocks = [];
for (const f of readdirSync(CSS).filter((n) => n.endsWith('.css')).sort()) {
  const src = readFileSync(join(CSS, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of src.matchAll(/(^|\n)\s*(:root(?:\[data-theme="(light|dark|cold)"\])?)\s*\{([^{}]*)\}/g)) {
    const decl = {};
    for (const d of m[4].matchAll(/(--[\w-]+)\s*:\s*([^;]+);?/g)) decl[d[1]] = d[2].trim();
    blocks.push({ theme: m[3] ?? 'base', decl, file: f });
  }
}
function tokens(theme) {
  const t = {};
  for (const b of blocks) if (b.theme === 'base') Object.assign(t, b.decl);
  for (const b of blocks) if (b.theme === theme) Object.assign(t, b.decl);
  if (args.with) for (const p of String(args.with).split(',')) { const [k, v] = p.split('='); t[k.trim()] = v.trim(); }
  return t;
}
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
function resolve(t, name, depth = 0) {
  let v = t[name];
  if (v === undefined || depth > 8) return null;
  const ref = v.match(/^var\((--[\w-]+)\)$/);
  return ref ? resolve(t, ref[1], depth + 1) : v;
}
const parse = (v) => {
  if (!v) return null;
  if (HEX.test(v)) { const h = v.slice(1); const f = h.length === 3 ? [...h].map((c) => c + c).join('') : h; return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16)); }
  return null;
};
const lum = (c) => c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const mix = (a, b, pa) => a.map((v, i) => v * pa + b[i] * (1 - pa)); // color-mix(in srgb, a pa%, b)
const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();

// Цвета меток «Стены» (wall-page.css): --c → пилюля color-mix(c 17%, surface) и текст color-mix(c 58%, ink)
const pillColor = (t, c) => {
  const g = (n) => parse(resolve(t, n));
  const m = { 'pj-1': g('--pj-1'), 'pj-2': g('--pj-2'), 'pj-3': g('--pj-3'), 'pj-4': g('--pj-4'), 'pj-5': g('--pj-5'), 'pj-6': g('--pj-6'),
    accent: g('--accent'), amber: g('--amber-fill'), green: g('--green'), red: g('--urgent'), 'ink-3': g('--grey') };
  m.rose = mix(m['pj-1'], m['pj-5'], 0.45); m.sky = mix(m['pj-2'], m['pj-6'], 0.45); m.olive = mix(m['pj-3'], m['pj-4'], 0.45);
  return m[c];
};

// ---- пары ----
// [группа, подпись, текст/значок (токен или #hex), фон, порог, прозрачность текста]
const T = 4.5; const G = 3;
const BG = ['--canvas', '--surface', '--lane', '--lane-2', '--lane-3', '--rcol-blk', '--accent-bg', '--flag-fill'];
const pairs = [];
// --lane-3 — фон при наведении и выбранных строк; вживую текст на нём не замерялся
for (const fg of ['--ink', '--ink-2', '--ink-3']) for (const bg of BG) pairs.push(['Текст', `${fg} на ${bg}${bg === '--lane-3' ? ' (возможная пара)' : ''}`, fg, bg, T]);
pairs.push(
  ['Текст', '--ink на --field', '--ink', '--field', T],
  ['Текст', 'плейсхолдер --ink-3 на --field', '--ink-3', '--field', T],
  ['Текст', 'плейсхолдер --ink-3 на --lane (поле)', '--ink-3', '--lane', T],
  ['Текст', 'плейсхолдер --ink-3 на --lane-2 (поле)', '--ink-3', '--lane-2', T],
  ['Текст', '--accent на --surface', '--accent', '--surface', T],
  ['Текст', '--accent на --canvas', '--accent', '--canvas', T],
  ['Текст', '--accent на --accent-bg', '--accent', '--accent-bg', T],
  ['Текст', '--on-accent на --accent', '--on-accent', '--accent', T],
  ['Текст', '--on-solid на --solid', '--on-solid', '--solid', T],
  ['Текст', '--on-solid на --solid-h', '--on-solid', '--solid-h', T],
  ['Текст', '--red на --red-bg', '--red', '--red-bg', T],
  ['Текст', '--red на --red-bg-h', '--red', '--red-bg-h', T],
  ['Текст', '--amber на --amber-bg', '--amber', '--amber-bg', T],
  ['Текст', '--over-fg на --over-bg', '--over-fg', '--over-bg', T],
  ['Текст', '--free-fg на --free-bg', '--free-fg', '--free-bg', T],
  ['Текст', '--urgent на --surface', '--urgent', '--surface', T],
  ['Текст', '--task-ink на --task-fill', '--task-ink', '--task-fill', T],
  ['Текст', '--toast-fg на --toast-bg', '--toast-fg', '--toast-bg', T],
  ['Текст', '--toast-btn на --toast-bg', '--toast-btn', '--toast-bg', T],
  ['Текст', '--axis-ink на --surface', '--axis-ink', '--surface', T],
  ['Текст', '--axis-ink на --surface с прозрачностью .5 (подписи оси графика)', '--axis-ink', '--surface', T, 0.5],
  ['Текст', 'белый на --nav-bg (подписи рельсы, в CSS литерал #fff)', '#FFFFFF', '--nav-bg', T],
  ['Текст', 'белый на --nav-tip (выбранный пункт рельсы)', '#FFFFFF', '--nav-tip', T],
  ['Значок и граница', '--accent на --surface (фокус, выбранное)', '--accent', '--surface', G],
  ['Значок и граница', '--accent на --canvas (фокус)', '--accent', '--canvas', G],
  ['Значок и граница', '--accent на --lane-2 (фокус)', '--accent', '--lane-2', G],
  ['Значок и граница', '--accent на --flag-fill (фокус)', '--accent', '--flag-fill', G],
  ['Значок и граница', 'белый на --nav-bg (фокус в рельсе)', '#FFFFFF', '--nav-bg', G],
  ['Значок и граница', '--ink-3 на --surface (кольцо «Без статуса», значки)', '--ink-3', '--surface', G],
  ['Значок и граница', '--grey на --surface', '--grey', '--surface', G],
  ['Значок и граница', '--line-2 на --surface (граница поля, если она есть)', '--line-2', '--surface', G],
  ['Значок и граница', '--line-2 на --lane (граница поля)', '--line-2', '--lane', G],
  ['Значок и граница', '--lane на --surface (поле без рамки: заливка против карточки)', '--lane', '--surface', G],
  ['Значок и граница', '--lane-2 на --canvas (поле без рамки на фоне страницы)', '--lane-2', '--canvas', G],
  ['Значок и граница', '--st-none (точка «Без статуса») на --surface', '--st-none', '--surface', G],
  ['Значок и граница', '--st-progress («В работе») на --surface', '--st-progress', '--surface', G],
  ['Значок и граница', '--st-queue («В очереди») на --surface', '--st-queue', '--surface', G],
  ['Значок и граница', '--st-pause («Пауза») на --surface', '--st-pause', '--surface', G],
  ['Значок и граница', '--st-done («Готово») на --surface', '--st-done', '--surface', G],
  ['Значок и граница', '--st-deadline («Дедлайн») на --surface', '--st-deadline', '--surface', G],
  ['Значок и граница', '--st-queue на --lane-2 (колонка канбана)', '--st-queue', '--lane-2', G],
  ['Значок и граница', '--st-pause на --lane-2', '--st-pause', '--lane-2', G],
  ['Значок и граница', '--st-done на --lane-2', '--st-done', '--lane-2', G],
  ['Значок и граница', '--bar на --surface (столбики, линия графика)', '--bar', '--surface', G],
  ['Значок и граница', '--link на --surface (линии связей, предел)', '--link', '--surface', G],
);
for (let i = 1; i <= 6; i++) pairs.push(['Значок и граница', `--pj-${i} (цвет проекта) на --surface`, `--pj-${i}`, '--surface', G]);

// Соседние поверхности: порог не WCAG, а справочный (разница < 1.1 — слои сливаются без рамки или тени)
const layers = [['--canvas', '--surface'], ['--canvas', '--lane'], ['--surface', '--lane'], ['--lane', '--lane-2'], ['--lane-2', '--lane-3'], ['--surface', '--lane-2'],
  ['--surface', '--rcol-blk'], ['--rcol-bg', '--rcol-blk'], ['--canvas', '--lane-2'], ['--surface', '--accent-bg'], ['--lane-2', '--surface'], ['--nav-bg', '--nav-tip']];

function run(theme) {
  const t = tokens(theme);
  const get = (n) => (n.startsWith('#') ? parse(n) : parse(resolve(t, n)));
  const rows = [];
  for (const [grp, label, fgN, bgN, lim, alpha] of pairs) {
    const fg = get(fgN); const bg = get(bgN);
    if (!fg || !bg) { rows.push({ grp, label, fg: '—', bg: '—', r: null, lim, ok: true, skip: true }); continue; }
    const eff = alpha ? mix(fg, bg, alpha) : fg;
    const r = ratio(eff, bg);
    rows.push({ grp, label, fg: hex(eff), bg: hex(bg), r, lim, ok: r >= lim });
  }
  for (const c of ['pj-1', 'pj-2', 'pj-3', 'pj-4', 'pj-5', 'pj-6', 'accent', 'amber', 'green', 'red', 'ink-3', 'rose', 'sky', 'olive']) {
    const col = pillColor(t, c); const surf = get('--surface'); const ink = get('--ink');
    if (!col || !surf || !ink) continue;
    const bg = mix(col, surf, 0.17); const fg = mix(col, ink, 0.58); const r = ratio(fg, bg);
    rows.push({ grp: 'Метки «Стены»', label: `пилюля «${c}»`, fg: hex(fg), bg: hex(bg), r, lim: T, ok: r >= T });
  }
  return { rows, layers: layers.map(([a, b]) => { const x = get(a); const y = get(b); return x && y ? { a, b, r: ratio(x, y) } : null; }).filter(Boolean) };
}

let failed = 0;
for (const theme of THEMES) {
  const { rows, layers: ly } = run(theme);
  const bad = rows.filter((r) => !r.ok);
  failed += bad.length;
  console.log(`\n=== Тема: ${theme}. Пар: ${rows.filter((r) => !r.skip).length}, не проходит: ${bad.length} ===`);
  const list = (args['only-fail'] ? bad : rows).slice().sort((a, b) => Number(a.ok) - Number(b.ok) || (a.r ?? 99) - (b.r ?? 99));
  for (const r of list) console.log(`${r.skip ? ' — ' : r.ok ? ' ✓ ' : ' ✗ '} ${r.r === null ? '  — ' : r.r.toFixed(2).padStart(5)} / ${r.lim}  ${r.fg} на ${r.bg}  [${r.grp}] ${r.label}`);
  if (!args['only-fail']) {
    console.log('— соседние поверхности (справка; < 1.10 — слои почти сливаются):');
    for (const l of ly) console.log(`    ${l.r.toFixed(2).padStart(5)}  ${l.a} / ${l.b}${l.r < 1.1 ? '  ← сливаются' : ''}`);
  }
}
process.exit(failed && !args.report ? 1 : 0);
