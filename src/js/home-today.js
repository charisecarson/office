import { api, config, BLOCKS_EVENT } from './api.js';
import { toast } from './toast.js';
import { el, icon, flagMark, count, ACTIVE } from './text.js';
import { WEEKDAYS, addDays, dateText, minutesLabel, repeatLabel, weekdayOf } from './calendar-text.js';
import { loadView, timeRange } from './today-state.js';
import { LEVEL_TEXT, columnBox, dayTimeline, isLoose } from './timeline-state.js';

// «Главная» (шаг 10.2): кольцо «Сегодня», «Загрузка дня», таймлайн «На сегодня», карточка и список «Просрочено» по данным
// дня (`#office-today`, GET /calendar/today). Данные приходят из today.js и обновляются вместе с блоком «Сегодня».
const NS = 'http://www.w3.org/2000/svg';
const planUrl = () => `${config.home}calendar/`;
const urlOf = (target) => (target.kind === 'item' ? target.url ?? planUrl() : target.url);

export function donut(segments) {
  const r = 30;
  const c = 2 * Math.PI * r;
  const all = segments.reduce((a, s) => a + s[1], 0);
  let off = 0;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 76 76');
  svg.setAttribute('class', 'donut');
  svg.setAttribute('aria-hidden', 'true');
  const g = document.createElementNS(NS, 'g');
  g.setAttribute('transform', 'rotate(-90 38 38)');
  g.setAttribute('fill', 'none');
  g.setAttribute('stroke-width', '9');
  const ring = (color, len, shift) => {
    const circle = document.createElementNS(NS, 'circle');
    circle.setAttribute('cx', '38');
    circle.setAttribute('cy', '38');
    circle.setAttribute('r', String(r));
    circle.setAttribute('stroke', color);
    if (len !== null) {
      circle.setAttribute('stroke-dasharray', `${len.toFixed(1)} ${c.toFixed(1)}`);
      circle.setAttribute('stroke-dashoffset', (-shift).toFixed(1));
    }
    return circle;
  };
  g.append(ring('var(--lane-2)', null, 0));
  segments.forEach(([color, n]) => {
    if (n <= 0 || all <= 0) return;
    const len = (c * n) / all;
    g.append(ring(color, len, off));
    off += len;
  });
  svg.append(g);
  return svg;
}

const legendItem = (dot, name, n) => {
  const li = el('li');
  li.append(dot, name, el('b', '', String(n)));
  return li;
};
const stDot = (status) => {
  const d = el('span', 'st-dot');
  d.dataset.status = status;
  d.setAttribute('aria-hidden', 'true');
  return d;
};

function lateDot() {
  const d = el('span', 'sdot sdot--late');
  d.setAttribute('aria-hidden', 'true');
  return d;
}

function blockStatus(b) {
  if (b.done) return 'done';
  return b.target.kind === 'item' ? 'none' : b.target.status || 'none';
}

// Кольцо «Сегодня»: 72 px, штрих 12, между сегментами зазор 1,5 px; «осталось» — серый сегмент.
function ring(segments) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const all = segments.reduce((a, seg) => a + seg[1], 0);
  const shown = segments.filter((seg) => seg[1] > 0);
  const gap = shown.length > 1 ? 1.5 : 0;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 84 84');
  svg.setAttribute('class', 'donut');
  svg.setAttribute('aria-hidden', 'true');
  const g = document.createElementNS(NS, 'g');
  g.setAttribute('transform', 'rotate(-90 42 42)');
  g.setAttribute('fill', 'none');
  g.setAttribute('stroke-width', '12');
  const add = (color, len, shift) => {
    const circle = document.createElementNS(NS, 'circle');
    circle.setAttribute('cx', '42');
    circle.setAttribute('cy', '42');
    circle.setAttribute('r', String(r));
    circle.setAttribute('stroke', color);
    if (len !== null) {
      circle.setAttribute('stroke-dasharray', `${Math.max(0, len).toFixed(1)} ${c.toFixed(1)}`);
      circle.setAttribute('stroke-dashoffset', (-shift).toFixed(1));
    }
    g.append(circle);
  };
  if (all <= 0) add('var(--lane-2)', null, 0);
  let off = 0;
  shown.forEach(([color, n]) => {
    const part = (c * n) / all;
    add(color, part - gap, off);
    off += part;
  });
  svg.append(g);
  return svg;
}

function renderRing(root, data) {
  const blocks = data.day.blocks;
  const done = blocks.filter((b) => b.done).length;
  const work = blocks.filter((b) => !b.done && ACTIVE.includes(blockStatus(b))).length;
  const left = blocks.length - done - work;
  const late = data.missed.blocks + data.missed.due;
  const list = el('ul', 'lg');
  list.append(
    legendItem(stDot('done'), 'Сделано', done),
    legendItem(stDot('in_progress'), 'В работе', work),
    legendItem(stDot('none'), 'Осталось', left),
    legendItem(lateDot(), 'Просрочено', late),
  );
  root.replaceChildren(ring([['var(--st-done)', done], ['var(--accent)', work], ['var(--ring-miss)', late], ['var(--lane-2)', left]]), list);
}

// «Загрузка дня»: занято по часам (параллельные дела один раз), шкала «по одному делу» и «параллельно», свободно или сверх нормы.
function renderLoad(root, data) {
  const day = data.day;
  const v = loadView(day);
  const noLen = day.blocks.filter((b) => !b.duration_min && b.span === null).length;
  root.classList.toggle('is-over', v.over);
  root.title = noLen ? `Дел без длительности: ${noLen} из ${day.blocks.length}` : '';

  const value = el('div', 'load__v');
  value.append(el('b', 'pc__big', minutesLabel(v.load) || '0 ч'));
  const note = [];
  if (v.limit) note.push(`из ${minutesLabel(v.limit)}`);
  if (v.planned > v.load) note.push(`дела на ${minutesLabel(v.planned)}`);
  if (note.length) value.append(el('span', '', note.join(' · ')));
  const nodes = [value];

  if (v.limit) {
    const bar = el('span', 'ldb');
    bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', `Занято ${minutesLabel(v.load) || '0 ч'} из ${minutesLabel(v.limit)}, параллельно ${minutesLabel(v.parallel) || '0 мин'}${v.over ? `, сверх нормы ${minutesLabel(v.overBy)}` : ''}`);
    const one = el('i', 'one');
    one.style.width = `${v.one.toFixed(2)}%`;
    const par = el('i', 'par');
    par.style.width = `${v.par.toFixed(2)}%`;
    bar.append(one, par);
    if (v.over) {
      const over = el('i', 'ovr');
      over.style.left = `${v.from.toFixed(2)}%`;
      bar.append(over);
    }
    nodes.push(bar);
  }

  const rows = el('ul', 'load__n');
  const par = el('li', '');
  par.append(el('i', 'sw sw--par'), 'Параллельно ', el('b', '', minutesLabel(v.parallel) || '0 мин'));
  rows.append(par);
  if (v.limit) {
    const free = el('li', v.over ? 'is-over' : '', v.over ? 'Сверх нормы ' : 'Свободно ');
    free.append(el('b', '', minutesLabel(v.over ? v.overBy : v.free) || '0 мин'));
    rows.append(free);
  } else {
    rows.append(el('li', '', 'Лимит дня не задан'));
  }
  nodes.push(rows);
  root.replaceChildren(...nodes);
}

// Кнопка-точка «Сделано»: статус дела, нажатие ставит и снимает отметку (setBlockDone из today.js).
function doneButton(b, status) {
  const btn = el('button', 'hsd');
  btn.type = 'button';
  btn.dataset.blockDone = String(b.id);
  btn.setAttribute('aria-pressed', String(b.done));
  btn.setAttribute('aria-label', `${b.done ? 'Снять отметку' : 'Отметить сделанным'}: ${b.target.title}`);
  btn.title = b.done ? 'Снять отметку «сделано»' : 'Отметить сделанным';
  btn.append(stDot(status));
  return btn;
}

function link(target, cls) {
  const a = el('a', cls, target.title);
  a.href = urlOf(target);
  return a;
}

// Дело с меткой «Важное» или «Важное и срочное»: фон карточки задаёт CSS по data-flag
function markFlag(node, b) {
  const flag = b.target?.flag;
  if (!b.done && (flag === 'important' || flag === 'urgent')) node.dataset.flag = flag;
}

function looseRow(b, today) {
  const status = blockStatus(b);
  const li = el('li', `hnt${b.done ? ' hnt--done' : ''}`);
  li.dataset.s = status;
  li.dataset.homeBlock = String(b.id);
  markFlag(li, b);
  const right = el('span', 'hnt__r');
  if (b.target.flag && b.target.flag !== 'none') right.append(flagMark(b.target.flag));
  if (b.repeat_kind) {
    const rep = el('span', 'hnt__rep');
    rep.append(icon('repeat', 'icon--sm'), ` ${repeatLabel(b, today)}`);
    right.append(rep);
  } else if (b.span) {
    right.append(el('span', 'hnt__rep', `день ${b.span.n} из ${b.span.of}`));
  }
  li.append(doneButton(b, status), link(b.target, 'hnt__t'), right);
  return li;
}

function dueRow(target) {
  const status = target.kind === 'item' ? 'none' : target.status || 'none';
  const li = el('li', 'hnt');
  li.dataset.s = status;
  const mark = el('span', 'hsd hsd--static');
  mark.title = 'Срок сегодня';
  mark.append(stDot(status));
  li.append(mark, link(target, 'hnt__t'), el('span', 'hnt__r', 'срок'));
  return li;
}

function eventEl(item) {
  const b = item.block;
  const status = blockStatus(b);
  const project = b.target.project?.title;
  const cls = ['hev'];
  if (b.done) cls.push('hev--done');
  if (item.minutes <= 60) cls.push('hev--1h');
  if (item.minutes <= 30) cls.push('hev--xs');
  const ev = el('div', cls.join(' '));
  ev.dataset.s = status;
  ev.dataset.homeBlock = String(b.id);
  markFlag(ev, b);
  ev.dataset.col = `${item.column + 1}/${item.columns}`;
  ev.title = [b.target.title, project, timeRange(b)].filter(Boolean).join(' · ');
  ev.style.top = `${item.top}px`;
  ev.style.height = `${item.height}px`;
  const box = columnBox(item.column, item.columns);
  ev.style.left = box.left;
  ev.style.width = box.width;
  const meta = el('span', 'hev__m');
  meta.append(doneButton(b, status), [timeRange(b), project].filter(Boolean).join(' · '));
  const title = el('span', 'hev__t');
  title.append(link(b.target, 'hev__a'));
  ev.append(meta, title);
  return ev;
}

function axisEl(line) {
  const box = el('div', 'htl__ax');
  box.style.height = `${line.height}px`;
  line.hours.forEach((h) => {
    const rule = el('div', 'htl__hr');
    rule.style.top = `${h.top}px`;
    const label = el('span', 'htl__hl', `${String(h.hour % 24).padStart(2, '0')}:00`);
    label.style.top = `${h.top}px`;
    box.append(rule, label);
  });
  const ribbon = el('div', 'htl__ev');
  ribbon.append(...line.items.map(eventEl));
  const strip = el('div', 'htl__dn');
  strip.setAttribute('aria-hidden', 'true');
  line.density.forEach((d) => {
    const seg = el('i', `d${d.level}`);
    seg.style.top = `${d.top}px`;
    seg.style.height = `${d.height}px`;
    seg.title = `Одновременно дел: ${d.n}`;
    strip.append(seg);
  });
  box.append(ribbon, strip);
  return box;
}

function legendEl(levels) {
  const box = el('div', 'htl__lg');
  box.setAttribute('aria-hidden', 'true');
  levels.forEach((n) => {
    const item = el('span');
    item.append(el('i', `d${n}`), LEVEL_TEXT[n]);
    box.append(item);
  });
  return box;
}

// «На сегодня»: «Без времени» строками, ниже ось времени с делами, поставленными по времени и длительности. Параллельные дела
// стоят колонками внутри ленты, справа полоса плотности и легенда под лентой.
function renderTimeline(root, counter, data) {
  const day = data.day;
  const done = day.blocks.filter((b) => b.done).length;
  counter.textContent = day.blocks.length ? `${done} из ${day.blocks.length} сделано` : '';
  if (!day.blocks.length && !day.due.length) {
    root.replaceChildren(el('p', 'hcard__e', 'На сегодня ничего не запланировано.'));
    return;
  }
  const parts = [];
  const loose = [...day.due.map(dueRow), ...day.blocks.filter(isLoose).map((b) => looseRow(b, data.today))];
  if (loose.length) {
    const box = el('div', 'htl__nt');
    const list = el('ul', 'htl__l');
    list.setAttribute('aria-label', 'Без времени');
    list.append(...loose);
    box.append(el('h3', '', 'Без времени'), list);
    parts.push(box);
  }
  const line = dayTimeline(day.blocks);
  if (line) parts.push(axisEl(line), legendEl(line.levels));
  root.replaceChildren(...parts);
}

function missMeta(row, today) {
  const date = `${WEEKDAYS[weekdayOf(row.date)]}, ${dateText(row.date, today)}`;
  const parts = [];
  if (row.project) parts.push(row.project);
  if (row.type === 'due') {
    parts.push(row.date === addDays(today, -1) ? 'срок вчера' : `срок ${dateText(row.date, today)}`);
  } else {
    parts.push(date);
    if (row.duration_min) parts.push(minutesLabel(row.duration_min));
  }
  return parts.join(' · ');
}

async function move(row, to, ctx, data) {
  const day = to === 'today' ? data.today : addDays(data.today, 1);
  try {
    await api(`/blocks/${row.block_id}`, { method: 'PATCH', body: { day } });
    toast(to === 'today' ? 'Перенесено на сегодня' : 'Перенесено на завтра');
    await ctx.refresh();
    document.dispatchEvent(new CustomEvent(BLOCKS_EVENT, { detail: { source: 'today' } }));
  } catch (err) {
    toast(err.message, 'error');
  }
}

function renderMissed(root, countEl, data, ctx) {
  const total = data.missed.blocks + data.missed.due;
  countEl.textContent = total ? String(total) : '';
  const rows = data.missed.list.map((row) => {
    const box = el('div', 'mi');
    const title = el('div', 'mi__t');
    const a = el('a', '', row.title);
    a.href = row.kind === 'item' ? planUrl() : row.url;
    title.append(a);
    const meta = el('div', `mi__m${row.type === 'due' ? ' is-red' : ''}`, missMeta(row, data.today));
    box.append(title, meta);
    if (row.type === 'block' && row.movable && row.block_id) {
      const acts = el('div', 'mi__a');
      acts.append(el('span', 'mi__l', 'Перенести:'));
      [['today', 'Сегодня'], ['tomorrow', 'Завтра']].forEach(([to, label]) => {
        const b = el('button', 'sbtn', label);
        b.type = 'button';
        b.setAttribute('aria-label', `Перенести на ${to === 'today' ? 'сегодня' : 'завтра'}: ${row.title}`);
        b.addEventListener('click', () => {
          b.disabled = true;
          move(row, to, ctx, data).finally(() => { b.disabled = false; });
        });
        acts.append(b);
      });
      box.append(acts);
    }
    return box;
  });
  if (total > data.missed.list.length) rows.push(el('p', 'rb__e', `и ещё ${total - data.missed.list.length}`));
  root.replaceChildren(...rows);
}

let bound = false;

// ctx: setBlockDone и refresh из today.js. Вызывается при каждой перерисовке данных дня.
export function renderHomeToday(data, ctx) {
  const home = document.querySelector('[data-home]');
  if (!home) return;
  const q = (sel) => document.querySelector(sel);
  renderRing(q('[data-home-ring]'), data);
  renderLoad(q('[data-home-load]'), data);
  renderTimeline(q('[data-home-td-list]'), q('[data-home-td-n]'), data);
  renderMissed(q('[data-home-miss-list]'), q('[data-home-miss-count]'), data, ctx);

  // Просрочено: красная карточка и блок в правой колонке — только при просрочке; без неё карточка «Всё по плану».
  const total = data.missed.blocks + data.missed.due;
  q('[data-home-miss-card]').hidden = !total;
  q('[data-home-ok-card]').hidden = total > 0;
  q('[data-home-miss-block]').hidden = !total;
  q('[data-home-miss-s]').textContent = count(total, 'задача', 'задачи', 'задач');
  q('[data-home-miss-card]').setAttribute('aria-label', `Просрочено: ${count(total, 'задача', 'задачи', 'задач')}. Показать список`);

  if (bound) return;
  bound = true;
  q('[data-home-td-list]').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-block-done]');
    if (!btn || btn.disabled) return;
    btn.disabled = true;
    const id = Number(btn.dataset.blockDone);
    const done = btn.getAttribute('aria-pressed') !== 'true';
    try {
      await ctx.setBlockDone(id, done);
    } finally {
      btn.disabled = false;
    }
  });
}
