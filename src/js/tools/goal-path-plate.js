import { el, icon } from '../text.js';
import { GOALS_MAX, addDays, fmt, isDay } from './goal-path-lib.js';
import { DAYS_SHOWN, STATE_TEXT, dayEntries, dayShort, dayStrip, daysText, goalStats, needText, pathStats, planState, planTerm, pointsText, unitOf } from './goal-path-stats.js';

// Верхняя плашка «Пути к цели» (утверждённый макет, решение № 841): шапка из одной строки и три вкладки внутри — «Цели», «Дни», «Срок».
// Текст выводится через textContent. Состояние показа (ui) хранит страница; изменив его, плашка перерисовывается целиком (renderPlate).
const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const NS = 'http://www.w3.org/2000/svg';
const INNER = [['goals', 'Цели'], ['days', 'Дни'], ['term', 'Срок']];
const wd = (iso) => WD[new Date(`${iso}T00:00:00Z`).getUTCDay()];

const btn = (label, cls, onClick, extra = {}) => {
  const b = el('button', cls, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  for (const [k, v] of Object.entries(extra)) b.setAttribute(k, String(v));
  return b;
};
const iconBtn = (name, label, onClick, cls = 'gst-ib') => {
  const b = el('button', cls);
  b.type = 'button';
  b.append(icon(name));
  b.setAttribute('aria-label', label);
  b.title = label;
  b.addEventListener('click', onClick);
  return b;
};
const note = (text, cls = '') => el('p', `gst-note ${cls}`.trim(), text);
const message = (text) => {
  const p = el('p', 'gst-msg', text);
  p.setAttribute('role', 'alert');
  return p;
};
const stateEl = (key) => el('span', `gst-st is-${key}`, STATE_TEXT[key]);

function seg(items, current, onPick, label, cls = '') {
  const box = el('div', `gst-seg ${cls}`.trim());
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', label);
  for (const [id, text, ico] of items) {
    const b = el('button', '');
    b.type = 'button';
    if (ico) b.append(icon(ico, 'icon--sm'));
    b.append(document.createTextNode(text));
    b.setAttribute('aria-pressed', String(id === current));
    b.addEventListener('click', () => onPick(id));
    box.append(b);
  }
  return box;
}

function ring(pct) {
  const r = 40;
  const c = 2 * Math.PI * r;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('class', 'gst-ring');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Путь пройден на ${pct}%`);
  const mk = (tag, attrs, text = '') => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    if (text) n.textContent = text;
    svg.append(n);
  };
  mk('circle', { cx: 50, cy: 50, r, class: 'gst-ring__bg' });
  if (pct > 0) mk('circle', { cx: 50, cy: 50, r, class: 'gst-ring__fg', 'stroke-dasharray': `${((c * Math.min(pct, 100)) / 100).toFixed(1)} ${c.toFixed(1)}`, transform: 'rotate(-90 50 50)' });
  mk('text', { x: 50, y: 57, 'text-anchor': 'middle', class: 'gst-ring__t' }, `${pct}%`);
  return svg;
}

function bar(pct, term, colorCls) {
  const b = el('span', `gst-bar ${colorCls}`.trim());
  b.setAttribute('role', 'img');
  b.setAttribute('aria-label', term ? `Выполнено ${pct}%, по сроку должно быть ${term.timePct}%` : `Выполнено ${pct}%`);
  const fill = el('i');
  fill.style.width = `${Math.max(0, Math.min(pct, 100))}%`;
  b.append(fill);
  if (term) {
    const tick = el('u');
    tick.style.left = `${Math.min(term.timePct, 100)}%`;
    tick.title = `Срок ${term.timePct}%`;
    b.append(tick);
  }
  return b;
}

export function renderPlate(box, st, today, ui, h) {
  const path = pathStats(st.stages);
  const term = planTerm(st.start, st.end, today);
  const goals = st.goals.map((g) => ({ g, s: goalStats(g, st.logs.get(g.id) ?? [], term) }));
  box.replaceChildren();
  if (!path.steps && !goals.length && !term) {
    const empty = el('div', 'gst-empty');
    empty.append(el('b', '', 'Пока нечего считать'), el('p', '', 'Задай срок всего плана и добавь цели, этапы и шаги в настройках страницы. Здесь появится сводка: выполнено, срок и цели.'), btn('Открыть настройки', 'gst-btn gst-btn--ink', h.settings));
    box.append(empty);
    return;
  }

  const hl = el('div', 'gst-hl');
  if (path.steps) {
    const p = el('span', 'gst-hl__p');
    p.append(el('b', '', `${path.pct}%`), document.createTextNode(' пути'));
    hl.append(p);
    const stage = el('span', 'gst-hl__i');
    if (path.allDone) stage.append(document.createTextNode('Все этапы пройдены'));
    else stage.append(document.createTextNode('Этап '), el('b', '', `${path.stageNo} / ${path.stages} «${path.stageTitle}»`));
    const step = el('span', 'gst-hl__i');
    if (path.allDone) step.append(document.createTextNode('Все шаги выполнены'));
    else step.append(document.createTextNode('Шаг '), el('b', '', `${path.stepNo} / ${path.steps}`));
    hl.append(stage, step);
  }
  if (term) {
    const left = el('span', `gst-hl__i${term.expired ? ' is-missed' : ''}`);
    if (term.expired) left.append(el('b', '', `Срок истёк ${daysText(term.late)} назад`));
    else if (term.left === 0) left.append(el('b', '', 'Сегодня последний день'));
    else left.append(document.createTextNode('Осталось '), el('b', '', daysText(term.left)));
    hl.append(left);
  }
  [...hl.children].forEach((c, i) => {
    if (i) c.before(document.createTextNode(' '));
  });
  const bar0 = el('div', 'gst-bar0');
  bar0.append(hl);
  if (!ui.fixed) {
    const tg = btn(ui.open ? 'Свернуть' : 'Развернуть', 'gst-tg', h.toggle, { 'aria-expanded': ui.open });
    tg.append(icon(ui.open ? 'chev-up' : 'chev-down', 'icon--sm'));
    bar0.append(tg);
  }
  const root = el('div', 'gst-plate');
  root.append(bar0);
  box.append(root);
  if (!ui.open) return;

  const body = el('div', 'gst-body');
  const row = el('div', 'gst-row');
  const tabs = el('div', 'gst-seg gst-seg--t');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Разделы плашки');
  for (const [id, text] of INNER) {
    const b = el('button', '', text);
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(ui.inner === id));
    b.tabIndex = ui.inner === id ? 0 : -1;
    b.dataset.gs = `tab-${id}`;
    b.addEventListener('click', () => h.pick({ inner: id }));
    tabs.append(b);
  }
  tabs.addEventListener('keydown', (e) => {
    const i = INNER.findIndex((t) => t[0] === ui.inner);
    const to = { ArrowRight: (i + 1) % INNER.length, ArrowLeft: (i + INNER.length - 1) % INNER.length }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    h.pick({ inner: INNER[to][0], focus: `tab-${INNER[to][0]}` });
  });
  row.append(tabs);
  if (ui.inner === 'goals') {
    row.append(el('span', 'gst-note gst-count', `Целей: ${goals.length} из ${GOALS_MAX}`));
    if (goals.length > 1) row.append(seg([['rows', 'Строки', 'list'], ['cards', 'Карточки', 'grid']], ui.view, (view) => h.pick({ view }), 'Вид целей', 'gst-seg--v'));
  }
  body.append(row);
  body.append(ui.inner === 'goals' ? goalsPanel(goals, term, today, ui, h) : ui.inner === 'days' ? daysPanel(st, today, ui, h) : termPanel(path, term, ui, h));
  root.append(body);
}

// ——— «Цели» ———
function addForm(g, today, ui, h) {
  const f = el('form', 'gst-add');
  f.noValidate = true;
  const when = el('div', 'gst-add__d');
  when.append(el('span', 'gst-lbl', 'Дата'), seg([['today', 'Сегодня'], ['yest', 'Вчера'], ['other', 'Другая…']], ui.addDay, (addDay) => h.pick({ addDay, focus: addDay === 'other' ? 'add-date' : 'add-n' }), 'Дата записи', 'gst-seg--s'));
  f.append(when);
  let hint = null;
  const day = () => (ui.addDay === 'yest' ? addDays(today, -1) : ui.addDay === 'other' ? ui.addOther : today);
  const hintText = () => (ui.addDay === 'other' ? (isDay(ui.addOther) ? `Запись будет за ${dayShort(ui.addOther)}.` : 'Выбери дату записи.') : `Запись будет за ${ui.addDay === 'yest' ? 'вчера' : 'сегодня'}, ${dayShort(day())}. Исправить или удалить её можно на вкладке «Дни».`);
  if (ui.addDay === 'other') {
    const d = el('input', 'gst-in');
    d.type = 'date';
    d.min = '2020-01-01';
    d.max = today;
    d.value = ui.addOther;
    d.dataset.gs = 'add-date';
    d.setAttribute('aria-label', 'Дата записи');
    const sync = () => {
      ui.addOther = d.value;
      if (hint) hint.textContent = hintText();
    };
    d.addEventListener('input', sync);
    d.addEventListener('change', sync);
    f.append(d);
  }
  const lbl = el('label', 'gst-lbl');
  lbl.append(document.createTextNode(`Результат${g.u ? `, ${g.u}` : ''}`));
  const n = el('input', 'gst-in gst-in--n');
  n.type = 'text';
  n.inputMode = 'numeric';
  n.maxLength = 7;
  n.autocomplete = 'off';
  n.placeholder = '0';
  n.value = ui.addValue;
  n.dataset.gs = 'add-n';
  n.addEventListener('input', () => { ui.addValue = n.value; });
  lbl.append(n);
  f.append(lbl);
  const ok = el('button', 'gst-btn gst-btn--ink', 'Добавить');
  ok.type = 'submit';
  f.append(ok, btn('Отмена', 'gst-btn', () => h.pick({ addFor: '' })));
  hint = el('p', 'gst-note gst-add__n', hintText());
  const out = el('div', 'gst-add__m');
  f.append(hint, out);
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const bad = h.add(g, day(), ui.addValue);
    if (bad) {
      out.replaceChildren(message(bad));
      (bad.startsWith('Укажи') || bad.startsWith('Дата') ? f.querySelector('[data-gs="add-date"]') : n)?.focus();
    }
  });
  f.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      h.pick({ addFor: '', focus: `plus-${g.id}` });
    }
  });
  return f;
}

function plusBtn(g, ui, h) {
  const open = ui.addFor === g.id;
  const b = btn('', 'gst-plus', () => h.pick(open ? { addFor: '' } : { addFor: g.id, addDay: 'today', addValue: '', addOther: '', focus: 'add-n' }), { 'aria-expanded': open, 'aria-label': `Добавить результат: ${g.n}` });
  b.dataset.gs = `plus-${g.id}`;
  b.append(icon('plus', 'icon--sm'), document.createTextNode(' результат'));
  return b;
}

function goalsPanel(goals, term, today, ui, h) {
  if (!goals.length) {
    const box = el('div', 'gst-box');
    box.append(note('Целей нет: добавь их в настройках страницы.'), btn('Открыть настройки', 'gst-btn', h.settings));
    return box;
  }
  return ui.view === 'cards' && goals.length > 1 ? cards(goals, term, today, ui, h) : rows(goals, term, today, ui, h);
}

function rows(goals, term, today, ui, h) {
  const wrap = el('div', 'gst-tw');
  const t = el('table', 'gst-t');
  const head = el('tr');
  for (const [text, cls] of [['Цель', ''], ['Факт / план', 'is-num'], ['%', 'is-num'], [term ? `Срок ${term.timePct}%` : 'Выполнение', ''], ['Состояние', ''], ['', '']]) head.append(el('th', cls, text));
  const thead = el('thead');
  thead.append(head);
  const tbody = el('tbody');
  for (const { g, s } of goals) {
    const tr = el('tr', `gst-c${g.c}`);
    const name = el('td', 'gst-t__n');
    name.append(el('i', 'gst-sw'), el('span', '', g.n));
    const fact = el('td', 'is-num');
    fact.append(document.createTextNode(`${fmt(s.fact)} / ${fmt(g.t)}`), el('small', '', unitOf(g)));
    const pct = el('td', 'is-num');
    pct.append(el('b', '', `${s.pct}%`));
    const b = el('td', 'gst-t__b');
    b.append(bar(s.pct, term, `gst-c${g.c}`));
    const state = el('td', 'gst-t__s');
    if (s.state) state.append(stateEl(s.state));
    const act = el('td', 'gst-t__a');
    act.append(plusBtn(g, ui, h));
    tr.append(name, fact, pct, b, state, act);
    tbody.append(tr);
    if (ui.addFor === g.id) {
      const ar = el('tr', 'gst-t__f');
      const td = el('td');
      td.colSpan = 6;
      td.append(addForm(g, today, ui, h));
      ar.append(td);
      tbody.append(ar);
    }
  }
  t.append(thead, tbody);
  wrap.append(t);
  return wrap;
}

function cards(goals, term, today, ui, h) {
  const grid = el('div', `gst-cards${goals.length > 6 ? ' is-dense' : ''}`);
  for (const { g, s } of goals) {
    const c = el('article', `gst-card gst-c${g.c}`);
    const top = el('div', 'gst-card__h');
    top.append(el('i', 'gst-sw'), el('b', '', g.n));
    if (s.state) top.append(stateEl(s.state));
    const val = el('div', 'gst-card__v');
    val.append(el('b', '', fmt(s.fact)), el('span', '', ` из ${fmt(g.t)}${unitOf(g)} · ${s.pct}%`));
    c.append(top, val, bar(s.pct, term, `gst-c${g.c}`), note(needText(g, s, term), 'gst-card__n'), note(s.last ? `Последняя запись ${dayShort(s.last.day)}: ${fmt(s.last.n)}${unitOf(g)}` : 'Записей пока нет'));
    c.append(ui.addFor === g.id ? addForm(g, today, ui, h) : plusBtn(g, ui, h));
    grid.append(c);
  }
  return grid;
}

// ——— «Дни» ———
function entryRow(item, ui, h) {
  const { g, e } = item;
  const id = `${g.id}.${e.id}`;
  const li = el('li', `gst-ent gst-c${g.c}`);
  li.append(el('i', 'gst-sw'), el('b', 'gst-ent__n', g.n));
  if (ui.edit === id) {
    const f = el('form', 'gst-ent__f');
    f.noValidate = true;
    const lbl = el('label', 'gst-lbl');
    lbl.append(document.createTextNode(`Результат${g.u ? `, ${g.u}` : ''}`));
    const n = el('input', 'gst-in gst-in--n');
    n.type = 'text';
    n.inputMode = 'numeric';
    n.maxLength = 7;
    n.autocomplete = 'off';
    n.value = ui.editValue;
    n.dataset.gs = 'edit-n';
    n.addEventListener('input', () => { ui.editValue = n.value; });
    lbl.append(n);
    const ok = el('button', 'gst-btn gst-btn--ink', 'Сохранить');
    ok.type = 'submit';
    const out = el('div', 'gst-add__m');
    f.append(lbl, ok, btn('Отмена', 'gst-btn', () => h.pick({ edit: '', focus: `pen-${id}` })), out);
    f.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const bad = h.save(g, e, ui.editValue);
      if (bad) {
        out.replaceChildren(message(bad));
        n.focus();
      }
    });
    f.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        h.pick({ edit: '', focus: `pen-${id}` });
      }
    });
    li.classList.add('is-edit');
    li.append(f);
    return li;
  }
  const v = el('span', 'gst-ent__v');
  v.append(document.createTextNode(fmt(e.n)), el('small', '', unitOf(g)));
  const acts = el('span', 'gst-ent__a');
  const pen = iconBtn('pencil', `Изменить результат: ${g.n}, ${fmt(e.n)}`, () => h.pick({ edit: id, editValue: String(e.n), focus: 'edit-n' }));
  pen.dataset.gs = `pen-${id}`;
  acts.append(pen, iconBtn('trash', `Удалить результат: ${g.n}, ${fmt(e.n)}`, () => h.drop(g, e), 'gst-ib gst-ib--d'));
  li.append(v, acts);
  return li;
}

function dayAddForm(st, day, ui, h) {
  const f = el('form', 'gst-add gst-add--day');
  f.noValidate = true;
  const sel = ui.dayGoal && st.goals.some((g) => g.id === ui.dayGoal) ? ui.dayGoal : st.goals[0].id;
  let pick = null;
  if (st.goals.length > 1) {
    pick = el('select', 'gst-in');
    pick.dataset.gs = 'day-goal';
    pick.setAttribute('aria-label', 'Цель');
    for (const g of st.goals) {
      const o = el('option', '', g.n);
      o.value = g.id;
      pick.append(o);
    }
    pick.value = sel;
    pick.addEventListener('change', () => { ui.dayGoal = pick.value; h.pick({ dayGoal: pick.value, focus: 'day-n' }); });
    f.append(pick);
  }
  const g = st.goals.find((x) => x.id === sel);
  const lbl = el('label', 'gst-lbl');
  lbl.append(document.createTextNode(`Результат${g.u ? `, ${g.u}` : ''}`));
  const n = el('input', 'gst-in gst-in--n');
  n.type = 'text';
  n.inputMode = 'numeric';
  n.maxLength = 7;
  n.autocomplete = 'off';
  n.placeholder = '0';
  n.value = ui.addValue;
  n.dataset.gs = 'day-n';
  n.addEventListener('input', () => { ui.addValue = n.value; });
  lbl.append(n);
  const ok = el('button', 'gst-btn gst-btn--ink', 'Добавить');
  ok.type = 'submit';
  const out = el('div', 'gst-add__m');
  f.append(lbl, ok, btn('Отмена', 'gst-btn', () => h.pick({ dayAdd: false })), out);
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const bad = h.add(g, day, ui.addValue, true);
    if (bad) {
      out.replaceChildren(message(bad));
      n.focus();
    }
  });
  f.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      h.pick({ dayAdd: false });
    }
  });
  return f;
}

function daysPanel(st, today, ui, h) {
  if (!st.goals.length) {
    const box = el('div', 'gst-box');
    box.append(note('Записей нет: сначала добавь цели в настройках страницы.'), btn('Открыть настройки', 'gst-btn', h.settings));
    return box;
  }
  const wrap = el('div', 'gst-days');
  wrap.append(note(`Последние ${DAYS_SHOWN} дней. Число под датой — сколько записей за день; пустой день можно заполнить задним числом. Более ранний день — «Другая дата…».`));
  const strip = el('div', 'gst-strip');
  for (const { day, n } of dayStrip(today, st.goals, st.logs)) {
    const b = el('button', `gst-chip${n ? ' has' : ''}${day === ui.day ? ' is-sel' : ''}${day === today ? ' is-today' : ''}`);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(day === ui.day));
    b.setAttribute('aria-label', `${dayShort(day)}, ${wd(day)}: записей ${n}`);
    b.append(el('span', '', wd(day)), el('b', '', String(Number(day.slice(8)))), el('small', '', n ? String(n) : '—'));
    b.addEventListener('click', () => h.pick({ day, dayAdd: false, edit: '' }));
    strip.append(b);
  }
  wrap.append(strip);
  const other = el('label', 'gst-other');
  other.append(document.createTextNode('Другая дата… '));
  const d = el('input', 'gst-in');
  d.type = 'date';
  d.min = '2020-01-01';
  d.max = today;
  d.value = ui.day && ui.day < addDays(today, -(DAYS_SHOWN - 1)) ? ui.day : '';
  d.dataset.gs = 'day-other';
  d.setAttribute('aria-label', 'Другая дата');
  d.addEventListener('change', () => {
    if (d.value && d.value <= today && d.value >= '2020-01-01') h.pick({ day: d.value, dayAdd: false, edit: '' });
  });
  other.append(d);
  wrap.append(other);
  if (!ui.day) {
    wrap.append(note('Выбери день в ленте: покажу записи или предложу добавить.'));
    return wrap;
  }
  const list = dayEntries(ui.day, st.goals, st.logs);
  const box = el('div', 'gst-dsel');
  const top = el('div', 'gst-dsel__h');
  top.append(el('h3', '', `${dayShort(ui.day)}, ${wd(ui.day)}${ui.day === today ? ' — сегодня' : ''}`));
  const add = btn('', 'gst-btn', () => h.pick(ui.dayAdd ? { dayAdd: false } : { dayAdd: true, addValue: '', focus: 'day-n' }), { 'aria-expanded': ui.dayAdd });
  add.append(icon('plus', 'icon--sm'), document.createTextNode(' Добавить за этот день'));
  top.append(add);
  box.append(top);
  if (ui.dayAdd) box.append(dayAddForm(st, ui.day, ui, h));
  if (list.length) {
    const ul = el('ul', 'gst-ents');
    list.forEach((item) => ul.append(entryRow(item, ui, h)));
    box.append(ul);
  } else {
    box.append(note('В этот день записей нет. Можно добавить: нажми «Добавить за этот день».'));
  }
  wrap.append(box);
  return wrap;
}

// ——— «Срок» ———
function termPanel(path, term, ui, h) {
  const box = el('div', 'gst-term');
  box.append(ring(path.pct));
  const cnt = el('div', 'gst-cnt');
  for (const [done, all, label] of [[path.stagesDone, path.stages, 'этапов'], [path.stepsDone, path.steps, 'шагов']]) {
    const i = el('div', 'gst-cnt__i');
    const b = el('b', '', String(done));
    b.append(el('small', '', ` / ${all}`));
    i.append(b, el('span', '', label));
    cnt.append(i);
  }
  box.append(cnt);
  if (!term) {
    const none = el('div', 'gst-box');
    none.append(note('Срок плана не задан: добавь даты начала и конца в настройках, и здесь появятся «Срок», «Выполнено» и вывод, идёт ли план по графику.'), btn('Открыть настройки', 'gst-btn', h.settings));
    box.append(none);
    return box;
  }
  const pace = el('div', 'gst-pace');
  for (const [label, pct, cls] of [['Срок', term.timePct, 'is-time'], ['Выполнено', path.pct, 'is-done']]) {
    const r = el('div', 'gst-pace__r');
    const b = bar(pct, null, cls);
    b.setAttribute('aria-label', `${label} ${pct}%`);
    r.append(el('span', '', label), b, el('b', '', `${pct}%`));
    pace.append(r);
  }
  const state = planState(path, term);
  const diff = Math.abs(path.pct - term.timePct);
  const text = term.expired ? (state === 'reached' ? 'Выполнено в срок' : `Срок истёк ${daysText(term.late)} назад`) : state === 'behind' ? `Отстаёт от срока на ${pointsText(diff)}` : state === 'ahead' ? `Опережает срок на ${pointsText(diff)}` : state === 'reached' ? 'Всё выполнено' : 'Идёт по графику';
  pace.append(el('p', `gst-pace__s is-${state}`, text));
  if (!term.expired) pace.append(el('p', 'gst-pace__d', `Прошло ${daysText(term.passed)} из ${term.total}, осталось ${daysText(term.left)}`));
  box.append(pace);
  return box;
}
