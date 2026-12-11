// Вкладка «Маркетинг»: Сегодня, Контент (площадки, публикации, комментарии, замеры, календарь), Лиды, Практика продаж, Аналитика, Итоги недели и Настройки.
import { api, BLOCKS_EVENT, config } from '../api.js';
import { blockLabel, dateText } from '../calendar-text.js';
import { toast } from '../toast.js';
import { whenDialog } from '../when.js';
import { customDialog, confirmDialog, infoDialog, button } from '../dialog.js';
import { el, icon, count } from '../text.js';
import { linkEl } from '../tool-link.js';
import { enhanceSelect } from '../selectpop.js';
import { renderRich, unescapeRichHtml } from './goal-path-rich.js';
import { iconPicker, paintTabIcon } from './tool-icon.js';
import { renderMarketingGuide } from './promo-guide.js';
import {
  CMT_MAX,
  COLORS,
  LEAD_MAX,
  LEAD_STATUSES,
  LEAD_STATUS_MAP,
  PL_MAX,
  POST_MAX,
  POST_SORTS,
  POST_STATUSES,
  POST_STATUS_MAP,
  PROMO_EXPORT_SECTIONS,
  STARTER_PLATFORMS,
  WEEKDAY_LABELS,
  activityDaysSet,
  addDays,
  analyticsData,
  dayShort,
  dueMeasurements,
  emailDuplicates,
  exportSectionMarkdown,
  fmtMoney,
  fmtNum,
  hasMetricValues,
  isoWeekKey,
  isoWeekday,
  monthGrid,
  monthLabel,
  parseLeadBulk,
  parsePromo,
  platformWeekStats,
  postBestMetrics,
  postMetricsState,
  postRespPer100,
  promoSectionPrompt,
  shiftWeek,
  smartHints,
  sortPosts,
  todayAutoTasks,
  todayIso,
  uid,
  weekBounds,
  weekSummaryData,
  workStreak,
} from './promo-lib.js';
import {
  dailyActivityChart,
  funnelChart,
  horizontalBars,
  ringDonut,
  weeklyContentChart,
} from './promo-charts.js';

const DEFAULT_TAB = 'Маркетинг';
const POST_HTML_MAX = 100000;

function toEditorHtml(raw) {
  const s = unescapeRichHtml(raw);
  if (!s) return '';
  if (/<[a-z][\s\S]*>/i.test(s)) return s;
  const esc = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`)
    .join('');
}

const TABS = [
  ['today', 'Сегодня'],
  ['content', 'Контент'],
  ['leads', 'Лиды'],
  ['analytics', 'Аналитика'],
  ['weekly', 'Итоги недели'],
];

const CONTENT_SUBS = [
  ['posts', 'Публикации'],
  ['comments', 'Комментарии'],
  ['calendar', 'Календарь'],
  ['platforms', 'Площадки'],
];

export function init(tool) {
  const root = tool.main.querySelector('[data-pm-root]');
  if (!root) return;

  let st = parsePromo(tool.values);

  const now = new Date();
  const ui = {
    tab: 'today',
    contentSub: 'posts',
    calYear: now.getFullYear(),
    calMonth: now.getMonth(),
    postPl: 'all',
    postStatus: 'all',
    postDue: 'all',
    postSort: 'actual',
    postSearch: '',
    cmtPl: 'all',
    cmtReply: 'all',
    leadStatus: 'all',
    leadAb: 'all',
    leadSrc: 'all',
    leadSearch: '',
    weekKey: isoWeekKey(todayIso()),
  };

  // Автосоздание стартовых примеров площадок (B17 и Pinterest) один раз на новой странице.
  if (!st.seed && st.platforms.length === 0) {
    tool.set('cfg.seed', '1');
    for (const sp of STARTER_PLATFORMS) {
      const payload = { n: sp.n, gp: sp.gp, gc: sp.gc, c: sp.c, o: sp.o };
      if (sp.u) payload.u = sp.u;
      if (sp.r) payload.r = sp.r;
      if (sp.lp !== null) payload.lp = sp.lp;
      if (sp.lc !== null) payload.lc = sp.lc;
      tool.set(`pl.${sp.id}`, JSON.stringify(payload));
    }
    st = parsePromo(tool.values);
  }

  const syncHeader = () => {
    const tabTitle = st.tab || DEFAULT_TAB;
    const tabLink = document.querySelector(`.navg__t [data-tool-tab="${CSS.escape(tool.key)}"] span`);
    if (tabLink) tabLink.textContent = tabTitle;
    paintTabIcon(tool.key, st.icon);
  };

  const saveJson = (key, obj) => {
    tool.set(key, JSON.stringify(obj));
    st = parsePromo(tool.values);
  };

  const removeKey = (key) => {
    tool.set(key, null);
    st = parsePromo(tool.values);
  };

  const settingsBtn = tool.main.querySelector('[data-pm-settings]');
  if (settingsBtn) {
    settingsBtn.addEventListener('click', () => openSettingsDialog());
  }

  let planned = {};
  let serverToday = todayIso();

  const loadPlanned = async () => {
    try {
      const res = await api(`/projects/${tool.projectId}/tools/${tool.key}/planned`);
      planned = res.steps ?? {};
      if (typeof res.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(res.today)) serverToday = res.today;
    } catch {
      planned = {};
    }
  };

  const promoStepRef = (planKey) => {
    const suffix = tool.key.startsWith('promo-') ? `@${tool.key.slice(6)}` : '';
    return `${tool.projectId}.pm:${planKey}${suffix}`;
  };

  const planPromoItem = async (planKey, { title, defaultDate }) => {
    await tool.flush();
    const result = await whenDialog({
      title,
      plan: { project: st.title || DEFAULT_TAB },
      target: { step: promoStepRef(planKey) },
      date: defaultDate || serverToday,
      today: serverToday,
    });
    if (!result?.block) return;
    toast(`Запланировано: ${blockLabel(result.block, serverToday)}.`);
    document.dispatchEvent(new CustomEvent(BLOCKS_EVENT, { detail: { source: 'promo' } }));
    await loadPlanned();
    repaint();
  };

  const makeCalendarBtn = (planKey, { title, defaultDate, disabled = false, disabledTip = '' }) => {
    const p = planned[planKey];
    if (p) {
      const a = el('a', 'pm-ib pm-ib--cal is-planned');
      a.href = `${config.home}calendar/`;
      const when = p.next ? dateText(p.next, serverToday) : '';
      const tip = when ? `В календаре (${when}) — открыть календарь` : 'В календаре — открыть календарь';
      a.title = tip;
      a.setAttribute('aria-label', tip);
      a.append(icon('calendar', 'icon--sm'));
      return a;
    }
    const b = el('button', 'pm-ib pm-ib--cal');
    b.type = 'button';
    b.disabled = Boolean(disabled);
    const tip = disabled && disabledTip ? disabledTip : 'Запланировать в календарь';
    b.title = tip;
    b.setAttribute('aria-label', tip);
    b.append(icon('calendar', 'icon--sm'));
    if (!disabled) {
      b.addEventListener('click', () => planPromoItem(planKey, { title, defaultDate }));
    }
    return b;
  };

  document.addEventListener(BLOCKS_EVENT, (e) => {
    if (e.detail?.source === 'promo') return;
    loadPlanned().then(() => repaint());
  });

  tool.onChange(() => {
    st = parsePromo(tool.values);
    syncHeader();
    loadPlanned().then(() => repaint());
    repaint();
  });

  // --- Общие вспомогательные рендеры ---

  function renderHintsBlock() {
    const hints = smartHints(st);
    if (!hints.length) return null;
    const box = el('section', 'pm-hints');
    for (const h of hints) {
      const item = el('div', 'pm-hint');
      item.append(icon('info', 'icon--sm'));
      const body = el('div', 'pm-hint__b');
      body.append(el('strong', 'pm-hint__t', h.title), el('p', 'pm-hint__p', h.text));
      item.append(body);
      box.append(item);
    }
    return box;
  }

  function makeField(labelText, control, hintText = '') {
    const isSelect = control?.tagName === 'SELECT';
    const isCustom = isSelect || (control?.tagName !== 'INPUT' && control?.tagName !== 'TEXTAREA');
    const wrap = el(isCustom ? 'div' : 'label', 'field');
    if (isSelect) control.setAttribute('aria-label', labelText);
    const bodyEl = isSelect ? enhanceSelect(control) : control;
    wrap.append(el('span', 'field__label', labelText), bodyEl);
    if (hintText) wrap.append(el('span', 'field__hint', hintText));
    return wrap;
  }

  function makeInput(type, value = '', attrs = {}) {
    const inp = el('input', 'input');
    inp.type = type;
    if (value !== null && value !== undefined) inp.value = String(value);
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== null && v !== undefined) inp.setAttribute(k, String(v));
    }
    return inp;
  }

  function makeSelect(options, value = '') {
    const sel = el('select', 'input');
    for (const [val, label] of options) {
      const opt = el('option', '', label);
      opt.value = String(val);
      if (String(val) === String(value)) opt.selected = true;
      sel.append(opt);
    }
    return sel;
  }

  function makeTextarea(value = '', rows = 3, placeholder = '') {
    const ta = el('textarea', 'input');
    ta.rows = rows;
    ta.value = value || '';
    if (placeholder) ta.placeholder = placeholder;
    return ta;
  }

  function platformBadge(plId, withDot = true) {
    const pl = st.platformMap.get(plId);
    const badge = el('span', 'pm-pl-tag');
    if (withDot) {
      const dot = el('span', `pm-dot pm-c${pl ? pl.c : 1}`);
      badge.append(dot);
    }
    badge.append(el('span', '', pl ? pl.n : 'Без площадки'));
    return badge;
  }

  function abLabel(id) {
    if (!id) return '';
    return st.abMap.get(id) || `Вариант ${id}`;
  }

  function abSelectOptions(firstLabel, firstVal = '', currentId = '', { activeOnly = false } = {}) {
    const list = activeOnly ? st.abVariants.filter((v) => !v.arch || v.id === currentId) : st.abVariants;
    const opts = [[firstVal, firstLabel], ...list.map((v) => [v.id, v.arch ? `${v.n} (архив)` : v.n])];
    if (currentId && !st.abMap.has(currentId)) opts.push([currentId, `Вариант ${currentId}`]);
    return opts;
  }

  // --- Вкладка 1: Сегодня ---

  function renderTodayHero(today = todayIso()) {
    const autoTasks = todayAutoTasks(st, today);
    const dayRec = st.days.get(today) || { a: [], t: [] };
    const manualTasks = dayRec.t || [];
    const totalTasks = autoTasks.length + manualTasks.length;
    const doneTasks = autoTasks.filter((t) => t.done).length + manualTasks.filter((t) => t.d).length;
    const streak = workStreak(st, today);

    const hero = el('section', 'pm-hero');
    const ringWrap = el('div', 'pm-hero__ring');
    ringWrap.append(
      ringDonut({
        actual: doneTasks,
        goal: Math.max(1, totalTasks),
        label: `Прогресс дня: выполнено ${doneTasks} из ${totalTasks}`,
      })
    );

    const info = el('div', 'pm-hero__info');
    const head = el('div', 'pm-hero__h');
    head.append(el('h2', 'pm-hero__t', `Сегодня · ${dayShort(today)}`));
    const streakPill = el('span', 'pm-pill pm-pill--ok', `Серия: ${count(streak.streak, 'рабочий день', 'рабочих дня', 'рабочих дней')}`);
    head.append(streakPill);
    if (streak.isOffToday) {
      head.append(el('span', 'pm-pill pm-pill--off', 'Выходной — серия не прервётся'));
    }
    info.append(head);

    // Полоска 7 дней текущей недели.
    const wkStart = weekBounds(isoWeekKey(today)).start;
    const activeSet = activityDaysSet(st);
    const strip = el('div', 'pm-days');
    for (let i = 0; i < 7; i += 1) {
      const d = addDays(wkStart, i);
      const wd = isoWeekday(d);
      const isOff = st.offDays.has(wd);
      const isDone = activeSet.has(d);
      const cell = el('div', `pm-day${isDone ? ' is-done' : ''}${isOff ? ' is-off' : ''}${d === today ? ' is-today' : ''}`);
      cell.append(
        el('span', 'pm-day__w', WEEKDAY_LABELS[wd - 1][1]),
        el('span', 'pm-day__n', String(Number(d.slice(8, 10)))),
        el('span', 'pm-day__dot')
      );
      strip.append(cell);
    }
    info.append(strip);

    const quickActs = el('div', 'pm-hero__acts');
    const addPostBtn = el('button', 'btn btn--primary btn--sm');
    addPostBtn.type = 'button';
    addPostBtn.append(icon('plus', 'icon--sm'), el('span', '', 'Публикация'));
    addPostBtn.addEventListener('click', () => openPostDialog(null, today));
    const addLeadBtn = el('button', 'btn btn--soft btn--sm');
    addLeadBtn.type = 'button';
    addLeadBtn.append(icon('plus', 'icon--sm'), el('span', '', 'Лид'));
    addLeadBtn.addEventListener('click', () => openLeadDialog(null));
    quickActs.append(addPostBtn, addLeadBtn);

    hero.append(ringWrap, info, quickActs);
    return hero;
  }

  function renderToday() {
    const wrap = el('div', 'pm-view');
    const today = todayIso();
    const hints = renderHintsBlock();
    if (hints) wrap.append(hints);

    const autoTasks = todayAutoTasks(st, today);
    const dayRec = st.days.get(today) || { a: [], t: [] };
    const manualTasks = dayRec.t || [];
    const totalTasks = autoTasks.length + manualTasks.length;

    // Сетка из 2 колонок: Задачи дня + Запланированные публикации и Замеры.
    const grid = el('div', 'pm-today-grid');

    // Колонка 1: Задачи дня.
    const tasksCard = el('section', 'pm-card pm-sec');
    tasksCard.append(el('h3', 'pm-sec__t', 'Задачи дня'));

    const serializeTask = (t) => {
      const g = Math.max(1, Math.min(100, Number(t.g) || 1));
      if (g > 1) {
        const c = Math.max(0, Math.min(g, Number(t.c) || 0));
        return { id: t.id, n: t.n, g, c, d: c >= g ? 1 : 0 };
      }
      return { id: t.id, n: t.n, d: t.d ? 1 : 0 };
    };

    const updateDay = (next) => {
      const clean = {};
      if (next.a && next.a.length) clean.a = next.a;
      if (next.t && next.t.length) clean.t = next.t.map(serializeTask);
      if (!clean.a && !clean.t) removeKey(`day.${today}`);
      else saveJson(`day.${today}`, clean);
      repaint();
    };

    const openDayTaskDialog = (task, targetDay = today) => {
      const { dialog, form, body, foot } = customDialog('Редактировать задачу дня');
      const nameInp = makeInput('text', task.n, { required: true, maxlength: 200 });
      const goalInp = makeInput('number', task.g || 1, { min: 1, max: 100 });
      body.append(
        makeField('Текст задачи', nameInp),
        makeField('Количество шагов (1 — обычный чекбокс, например 5 — 5 кликов)', goalInp)
      );
      const cancel = button('Отменить');
      const save = button('Сохранить', 'primary');
      save.type = 'submit';
      foot.append(cancel, save);
      cancel.addEventListener('click', () => dialog.close());
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const text = nameInp.value.trim();
        if (!text) return;
        const g = Math.max(1, Math.min(100, Math.round(Number(goalInp.value) || 1)));
        const cur = st.days.get(targetDay) || { a: [], t: [] };
        const nextT = (cur.t || []).map((t) => {
          if (t.id !== task.id) return t;
          const c = g > 1 ? Math.min(g, Number(t.c) || 0) : t.d ? 1 : 0;
          return { ...t, n: text, g, c, d: g > 1 ? (c >= g ? 1 : 0) : t.d ? 1 : 0 };
        });
        dialog.close();
        if (targetDay === today) {
          updateDay({ a: cur.a || [], t: nextT });
        } else {
          const clean = {};
          if (cur.a && cur.a.length) clean.a = cur.a;
          if (nextT.length) clean.t = nextT.map(serializeTask);
          saveJson(`day.${targetDay}`, clean);
          repaint();
        }
      });
      dialog.showModal();
    };

    const list = el('ul', 'pm-tlist');
    for (const item of autoTasks) {
      const li = el('li', `pm-titem${item.done ? ' is-done' : ''}`);
      const lbl = el('label', 'pm-titem__lbl');
      const cb = el('input', 'check');
      cb.type = 'checkbox';
      cb.checked = item.done;
      cb.addEventListener('change', () => {
        const cur = st.days.get(today) || { a: [], t: [] };
        const set = new Set(cur.a || []);
        if (cb.checked) set.add(item.key);
        else set.delete(item.key);
        updateDay({ a: [...set], t: cur.t || [] });
      });
      lbl.append(cb, el('span', 'pm-titem__txt', item.title));
      li.append(lbl);
      const autoActs = el('div', 'pm-titem__acts');
      if (item.kind === 'measure') {
        const mb = el('button', 'btn btn--soft btn--xs', 'Замер');
        mb.type = 'button';
        mb.addEventListener('click', () => {
          const post = st.posts.find((p) => p.id === item.refId);
          if (post) openMetricsDialog(post);
        });
        autoActs.append(mb);
      } else if (item.kind === 'post') {
        const pb = el('button', 'btn btn--soft btn--xs', 'Открыть');
        pb.type = 'button';
        pb.addEventListener('click', () => {
          const post = st.posts.find((p) => p.id === item.refId);
          if (post) openPostDialog(post);
        });
        autoActs.append(pb);
      }
      const autoYmd = today.replace(/-/g, '');
      if (item.kind === 'post') {
        const linkedPost = st.posts.find((p) => p.id === item.refId);
        const linkedPl = linkedPost ? st.platformMap.get(linkedPost.p) : null;
        autoActs.append(
          makeCalendarBtn(`p:${item.refId}`, {
            title: linkedPost ? (linkedPl ? `${linkedPl.n}: ${linkedPost.t}` : linkedPost.t) : item.title,
            defaultDate: linkedPost?.d || today,
            disabled: item.done,
            disabledTip: 'Публикация уже отмечена как «Опубликовано»',
          })
        );
      } else {
        autoActs.append(
          makeCalendarBtn(`a:${autoYmd}:${item.key}`, {
            title: item.title,
            defaultDate: today,
            disabled: item.done,
            disabledTip: 'Задача уже выполнена',
          })
        );
      }
      li.append(autoActs);
      list.append(li);
    }

    for (const task of manualTasks) {
      const g = task.g || 1;
      const c = g > 1 ? Math.max(0, Math.min(g, Number(task.c) || 0)) : task.d ? 1 : 0;
      const li = el('li', `pm-titem${task.d ? ' is-done' : ''}${g > 1 ? ' pm-titem--multi' : ''}`);

      const setCount = (nextC) => {
        const clamped = Math.max(0, Math.min(g, nextC));
        const cur = st.days.get(today) || { a: [], t: [] };
        const nextT = (cur.t || []).map((t) => (t.id === task.id ? { ...t, g, c: clamped, d: clamped >= g ? 1 : 0 } : t));
        updateDay({ a: cur.a || [], t: nextT });
      };

      if (g <= 1) {
        const lbl = el('label', 'pm-titem__lbl');
        const cb = el('input', 'check');
        cb.type = 'checkbox';
        cb.checked = Boolean(task.d);
        cb.addEventListener('change', () => {
          const cur = st.days.get(today) || { a: [], t: [] };
          const nextT = (cur.t || []).map((t) => (t.id === task.id ? { ...t, d: cb.checked ? 1 : 0 } : t));
          updateDay({ a: cur.a || [], t: nextT });
        });
        lbl.append(cb, el('span', 'pm-titem__txt', task.n));
        li.append(lbl);
      } else {
        const mainWrap = el('div', 'pm-titem__multi');
        const titleRow = el('div', 'pm-titem__mrow');
        titleRow.append(
          el('span', 'pm-titem__txt', task.n),
          el('span', `pm-pill${c >= g ? ' pm-pill--ok' : ''}`, `${c} / ${g}`)
        );
        mainWrap.append(titleRow);

        if (g <= 10) {
          const steps = el('div', 'pm-steps');
          for (let i = 1; i <= g; i += 1) {
            const sb = el('input', 'check pm-step-cb');
            sb.type = 'checkbox';
            sb.checked = i <= c;
            sb.setAttribute('aria-label', `${task.n}: шаг ${i} из ${g}`);
            sb.addEventListener('change', () => {
              setCount(sb.checked ? i : i - 1);
            });
            steps.append(sb);
          }
          mainWrap.append(steps);
        } else {
          const stepper = el('div', 'pm-stepper');
          const minus = el('button', 'btn btn--soft btn--xs', '−');
          minus.type = 'button';
          minus.disabled = c <= 0;
          minus.setAttribute('aria-label', 'Уменьшить счётчик');
          minus.addEventListener('click', () => setCount(c - 1));
          const plus = el('button', 'btn btn--soft btn--xs', '+1');
          plus.type = 'button';
          plus.disabled = c >= g;
          plus.setAttribute('aria-label', 'Прибавить 1');
          plus.addEventListener('click', () => setCount(c + 1));
          stepper.append(minus, plus);
          mainWrap.append(stepper);
        }
        li.append(mainWrap);
      }

      const acts = el('div', 'pm-titem__acts');
      const manYmd = today.replace(/-/g, '');
      const calBtn = makeCalendarBtn(`t:${manYmd}:${task.id}`, {
        title: task.n,
        defaultDate: today,
        disabled: Boolean(task.d),
        disabledTip: 'Задача уже выполнена',
      });
      const ed = el('button', 'pm-ib');
      ed.type = 'button';
      ed.title = 'Изменить';
      ed.setAttribute('aria-label', 'Изменить задачу');
      ed.append(icon('pencil', 'icon--sm'));
      ed.addEventListener('click', () => openDayTaskDialog(task));

      const del = el('button', 'pm-ib pm-ib--d');
      del.type = 'button';
      del.title = 'Удалить';
      del.setAttribute('aria-label', 'Удалить задачу');
      del.append(icon('trash', 'icon--sm'));
      del.addEventListener('click', () => {
        const cur = st.days.get(today) || { a: [], t: [] };
        updateDay({ a: cur.a || [], t: (cur.t || []).filter((t) => t.id !== task.id) });
      });
      acts.append(calBtn, ed, del);
      li.append(acts);
      list.append(li);
    }

    if (!totalTasks) {
      tasksCard.append(el('p', 'pm-empty', 'На сегодня автоматических задач нет — добавь свою задачу ниже.'));
    } else {
      tasksCard.append(list);
    }

    // Форма добавления своей задачи дня (с опциональным числом шагов, например 5 писем).
    const addForm = el('form', 'pm-inline-form');
    const taskInp = makeInput('text', '', { placeholder: 'Добавить свою задачу (например, Отправить 5 писем)…', maxlength: 200 });
    const qtyInp = makeInput('number', '1', { min: 1, max: 100, title: 'Сколько раз выполнить (1 — обычный чекбокс, >1 — шаги)' });
    qtyInp.classList.add('pm-inline-num');
    qtyInp.setAttribute('aria-label', 'Количество шагов');
    const addBtn = el('button', 'btn btn--soft btn--sm', 'Добавить');
    addBtn.type = 'submit';
    addForm.append(taskInp, qtyInp, addBtn);
    addForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = taskInp.value.trim();
      if (!text) return;
      const cur = st.days.get(today) || { a: [], t: [] };
      if ((cur.t || []).length >= 50) {
        toast('Не больше 50 своих задач в день.', 'error');
        return;
      }
      const g = Math.max(1, Math.min(100, Math.round(Number(qtyInp.value) || 1)));
      const rec = g > 1 ? { id: uid('t'), n: text, g, c: 0, d: 0 } : { id: uid('t'), n: text, d: 0 };
      updateDay({ a: cur.a || [], t: [...(cur.t || []), rec] });
    });
    tasksCard.append(addForm);
    grid.append(tasksCard);

    // Колонка 2: Просрочено + Запланированные публикации + Напоминания о замерах.
    const rightCol = el('div', 'pm-today-side');

    const overduePosts = st.posts
      .filter((post) => post.s !== 'pub' && Boolean(post.d) && post.d < today)
      .sort((a, b) => a.d.localeCompare(b.d) || a.id.localeCompare(b.id));
    const overdueTasks = [];
    for (const [dKey, dRec] of [...st.days.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      if (dKey >= today) continue;
      for (const t of dRec.t || []) {
        if (!t.d) overdueTasks.push({ day: dKey, task: t });
      }
    }
    const overdueTotal = overduePosts.length + overdueTasks.length;
    if (overdueTotal > 0) {
      const ovCard = el('section', 'pm-card pm-sec pm-card--overdue');
      const ovHead = el('div', 'pm-sec__head');
      ovHead.append(el('h3', 'pm-sec__t', 'Просрочено'), el('span', 'pm-pill pm-pill--warn', String(overdueTotal)));
      ovCard.append(ovHead);
      const ovUl = el('ul', 'pm-mini-list');

      for (const post of overduePosts) {
        const li = el('li', 'pm-mini-row');
        const mainInfo = el('div', 'pm-mini-row__m');
        mainInfo.append(
          el('span', 'pm-pdate is-overdue', dayShort(post.d)),
          platformBadge(post.p, false),
          el('span', 'pm-mini-row__t', post.t)
        );
        const acts = el('div', 'pm-mini-row__a');
        const pl = st.platformMap.get(post.p);
        acts.append(
          makeCalendarBtn(`p:${post.id}`, {
            title: pl ? `${pl.n}: ${post.t}` : post.t,
            defaultDate: today,
          })
        );
        const openBtn = el('button', 'btn btn--soft btn--xs', 'Открыть');
        openBtn.type = 'button';
        openBtn.addEventListener('click', () => openPostDialog(post));
        const pubBtn = el('button', 'btn btn--primary btn--xs', 'Опубликовано');
        pubBtn.type = 'button';
        pubBtn.addEventListener('click', () => {
          saveJson(`post.${post.id}`, { ...post, s: 'pub' });
          repaint();
        });
        acts.append(openBtn, pubBtn);
        li.append(mainInfo, acts);
        ovUl.append(li);
      }

      for (const { day: dKey, task } of overdueTasks) {
        const li = el('li', 'pm-mini-row');
        const mainInfo = el('div', 'pm-mini-row__m');
        const cb = el('input', 'check');
        cb.type = 'checkbox';
        cb.checked = false;
        cb.setAttribute('aria-label', `Отметить выполненной: ${task.n}`);
        cb.addEventListener('change', () => {
          const cur = st.days.get(dKey) || { a: [], t: [] };
          const nextT = (cur.t || []).map((t) => {
            if (t.id !== task.id) return t;
            const g = t.g || 1;
            return g > 1 ? { ...t, g, c: g, d: 1 } : { ...t, d: 1 };
          });
          const clean = {};
          if (cur.a && cur.a.length) clean.a = cur.a;
          if (nextT.length) clean.t = nextT.map(serializeTask);
          saveJson(`day.${dKey}`, clean);
          repaint();
        });
        mainInfo.append(cb, el('span', 'pm-pdate is-overdue', dayShort(dKey)), el('span', 'pm-mini-row__t', task.n));
        if ((task.g || 1) > 1) {
          mainInfo.append(el('span', 'pm-pill', `${task.c || 0} / ${task.g}`));
        }
        const acts = el('div', 'pm-mini-row__a');
        acts.append(
          makeCalendarBtn(`t:${dKey.replace(/-/g, '')}:${task.id}`, {
            title: task.n,
            defaultDate: today,
          })
        );
        const moveBtn = el('button', 'btn btn--soft btn--xs', 'На сегодня');
        moveBtn.type = 'button';
        moveBtn.title = 'Перенести задачу в список на сегодня';
        moveBtn.addEventListener('click', () => {
          const oldDay = st.days.get(dKey) || { a: [], t: [] };
          const remT = (oldDay.t || []).filter((t) => t.id !== task.id);
          const cleanOld = {};
          if (oldDay.a && oldDay.a.length) cleanOld.a = oldDay.a;
          if (remT.length) cleanOld.t = remT.map(serializeTask);
          if (!cleanOld.a && !cleanOld.t) removeKey(`day.${dKey}`);
          else saveJson(`day.${dKey}`, cleanOld);

          const curToday = st.days.get(today) || { a: [], t: [] };
          const nextTodayT = [...(curToday.t || []), serializeTask({ ...task, id: uid('t') })];
          updateDay({ a: curToday.a || [], t: nextTodayT });
        });
        const edBtn = el('button', 'pm-ib');
        edBtn.type = 'button';
        edBtn.title = 'Изменить задачу';
        edBtn.setAttribute('aria-label', 'Изменить задачу');
        edBtn.append(icon('pencil', 'icon--sm'));
        edBtn.addEventListener('click', () => openDayTaskDialog(task, dKey));

        const delBtn = el('button', 'pm-ib pm-ib--d');
        delBtn.type = 'button';
        delBtn.title = 'Отменить и убрать задачу (не засчитывая в статистику)';
        delBtn.setAttribute('aria-label', 'Отменить и убрать задачу');
        delBtn.append(icon('trash', 'icon--sm'));
        delBtn.addEventListener('click', () => {
          const oldDay = st.days.get(dKey) || { a: [], t: [] };
          const remT = (oldDay.t || []).filter((t) => t.id !== task.id);
          const cleanOld = {};
          if (oldDay.a && oldDay.a.length) cleanOld.a = oldDay.a;
          if (remT.length) cleanOld.t = remT.map(serializeTask);
          if (!cleanOld.a && !cleanOld.t) removeKey(`day.${dKey}`);
          else saveJson(`day.${dKey}`, cleanOld);
          repaint();
        });
        acts.append(moveBtn, edBtn, delBtn);
        li.append(mainInfo, acts);
        ovUl.append(li);
      }

      ovCard.append(ovUl);
      rightCol.append(ovCard);
    }

    const plannedCard = el('section', 'pm-card pm-sec');
    plannedCard.append(el('h3', 'pm-sec__t', 'Публикации на сегодня'));
    const todayPosts = st.posts.filter((p) => p.d === today);
    if (!todayPosts.length) {
      plannedCard.append(el('p', 'pm-empty', 'На сегодня публикаций не запланировано.'));
    } else {
      const ul = el('ul', 'pm-mini-list');
      for (const post of todayPosts) {
        const li = el('li', 'pm-mini-row');
        const mainInfo = el('div', 'pm-mini-row__m');
        mainInfo.append(platformBadge(post.p), el('span', 'pm-mini-row__t', post.t));
        const acts = el('div', 'pm-mini-row__a');
        if (post.s !== 'pub') {
          const pubBtn = el('button', 'btn btn--primary btn--xs', 'Опубликовано');
          pubBtn.type = 'button';
          pubBtn.addEventListener('click', () => {
            saveJson(`post.${post.id}`, { ...post, s: 'pub' });
            repaint();
          });
          acts.append(pubBtn);
        } else {
          acts.append(el('span', 'pm-pill pm-pill--ok', 'Опубликовано'));
        }
        li.append(mainInfo, acts);
        ul.append(li);
      }
      plannedCard.append(ul);
    }
    rightCol.append(plannedCard);

    const dueCard = el('section', 'pm-card pm-sec');
    dueCard.append(el('h3', 'pm-sec__t', 'Напоминания о замерах (D+1 / D+7)'));
    const due = dueMeasurements(st.posts, today);
    if (!due.length) {
      dueCard.append(el('p', 'pm-empty', 'Все актуальные замеры заполнены.'));
    } else {
      const ul = el('ul', 'pm-mini-list');
      for (const item of due.slice(0, 8)) {
        const li = el('li', 'pm-mini-row');
        const mainInfo = el('div', 'pm-mini-row__m');
        mainInfo.append(
          el('span', `pm-pill${item.overdue > 0 ? ' pm-pill--warn' : ''}`, item.label),
          platformBadge(item.post.p),
          el('span', 'pm-mini-row__t', item.post.t)
        );
        const btn = el('button', 'btn btn--soft btn--xs', 'Замер');
        btn.type = 'button';
        btn.addEventListener('click', () => openMetricsDialog(item.post));
        li.append(mainInfo, btn);
        ul.append(li);
      }
      dueCard.append(ul);
    }
    rightCol.append(dueCard);

    // Мини-блок прогресса недельных целей площадок (отдельно от задач дня).
    const wkGoals = platformWeekStats(st, isoWeekKey(today)).filter((s) => s.postsGoal > 0 || s.cmtGoal > 0);
    if (wkGoals.length) {
      const wkCard = el('section', 'pm-card pm-sec');
      wkCard.append(el('h3', 'pm-sec__t', 'Недельные цели площадок'));
      const progList = el('div', 'pm-prog-list');
      for (const s of wkGoals) {
        if (s.postsGoal > 0) {
          const pct = Math.min(100, Math.round((s.pubCount / s.postsGoal) * 100));
          const row = el('div', 'pm-prog-row');
          const rh = el('div', 'pm-prog-row__h');
          rh.append(
            el('span', '', `${s.platform.n} · публикации`),
            el('strong', s.postsOver ? 'pm-warn-txt' : '', `${s.pubCount} / ${s.postsGoal}${s.postsLimit !== null ? ` (лимит ${s.postsLimit})` : ''}`)
          );
          const tr = el('div', 'pm-prog-track');
          const fl = el('div', `pm-prog-fill${s.postsOver ? ' is-warn' : ''}`);
          fl.style.width = `${pct}%`;
          tr.append(fl);
          row.append(rh, tr);
          progList.append(row);
        }
        if (s.cmtGoal > 0) {
          const pct = Math.min(100, Math.round((s.cmtCount / s.cmtGoal) * 100));
          const row = el('div', 'pm-prog-row');
          const rh = el('div', 'pm-prog-row__h');
          rh.append(
            el('span', '', `${s.platform.n} · комментарии`),
            el('strong', s.cmtOver ? 'pm-warn-txt' : '', `${s.cmtCount} / ${s.cmtGoal}${s.cmtLimit !== null ? ` (лимит ${s.cmtLimit})` : ''}`)
          );
          const tr = el('div', 'pm-prog-track');
          const fl = el('div', `pm-prog-fill${s.cmtOver ? ' is-warn' : ''}`);
          fl.style.width = `${pct}%`;
          tr.append(fl);
          row.append(rh, tr);
          progList.append(row);
        }
      }
      wkCard.append(progList);
      rightCol.append(wkCard);
    }

    grid.append(rightCol);
    wrap.append(grid);
    return wrap;
  }

  // --- Вкладка 2: Контент ---

  function renderPostsTableOnly(today = todayIso()) {
    const q = ui.postSearch.trim().toLowerCase();
    const filtered = sortPosts(
      st.posts.filter((p) => {
        if (ui.postPl !== 'all' && p.p !== ui.postPl) return false;
        if (ui.postStatus !== 'all' && p.s !== ui.postStatus) return false;
        if (ui.postDue === 'overdue' && !(p.s !== 'pub' && Boolean(p.d) && p.d < today)) return false;
        if (ui.postDue === 'today' && !(p.s !== 'pub' && p.d === today)) return false;
        if (ui.postDue === 'week' && !(p.s !== 'pub' && Boolean(p.d) && p.d >= today && p.d <= addDays(today, 6))) return false;
        if (ui.postDue === 'nodate' && !(p.s !== 'pub' && !p.d)) return false;
        if (q && !`${p.t} ${p.f} ${p.x}`.toLowerCase().includes(q)) return false;
        return true;
      }),
      ui.postSort,
      st.platformMap,
      today
    );

    const slot = el('div', '');
    slot.dataset.pmPostsSlot = '';
    if (!filtered.length) {
      const card = el('div', 'pm-card');
      card.append(el('p', 'pm-empty', st.posts.length ? 'По фильтру публикаций не найдено.' : 'Публикаций пока нет — добавь первую идею или задачу в работе.'));
      slot.append(card);
      return slot;
    }

    const wrap = el('div', 'pm-card pm-ptable-wrap');
    const table = el('table', 'pm-ptable');
    const thead = el('thead');
    const hrow = el('tr');
    for (const [cls, text] of [
      ['pm-ptable__date', 'Дата'],
      ['pm-ptable__pl', 'Площадка'],
      ['pm-ptable__title', 'Публикация'],
      ['pm-ptable__st', 'Статус'],
      ['pm-ptable__m', 'Замеры'],
      ['pm-ptable__acts', ''],
    ]) {
      hrow.append(el('th', cls, text));
    }
    thead.append(hrow);
    table.append(thead);

    const tbody = el('tbody');
    for (const post of filtered) {
      const isOverdue = post.s !== 'pub' && Boolean(post.d) && post.d < today;
      const isToday = post.s !== 'pub' && post.d === today;
      const tr = el('tr', isOverdue ? 'is-overdue' : isToday ? 'is-today' : '');

      // 1. Дата
      const tdDate = el('td', 'pm-ptable__date');
      if (post.d) {
        const dSpan = el('span', `pm-pdate${isOverdue ? ' is-overdue' : isToday ? ' is-today' : ''}`, isToday ? 'Сегодня' : dayShort(post.d));
        if (isOverdue) dSpan.title = `Просрочено (${dayShort(post.d)})`;
        else if (isToday) dSpan.title = `Сегодня (${dayShort(post.d)})`;
        tdDate.append(dSpan);
      } else {
        tdDate.append(el('span', 'pm-muted', '—'));
      }

      // 2. Площадка (без цветных кружочков)
      const tdPl = el('td', 'pm-ptable__pl');
      tdPl.append(platformBadge(post.p, false));

      // 3. Публикация (тема, формат, ссылка, кнопка текста)
      const tdTitle = el('td', 'pm-ptable__title');
      const titleLine = el('div', 'pm-ptitle__line');
      titleLine.append(el('span', 'pm-ptitle__name', post.t));
      if (post.f) titleLine.append(el('span', 'pm-pill pm-pill--xs', post.f));
      if (post.u) titleLine.append(linkEl('↗', post.u, 'pm-link pm-ptitle__url'));
      if (post.x) {
        const txtBtn = el('button', 'pm-ib pm-ib--txt');
        txtBtn.type = 'button';
        txtBtn.title = 'Открыть текст публикации';
        txtBtn.setAttribute('aria-label', `Открыть текст: ${post.t}`);
        txtBtn.append(icon('file-text', 'icon--sm'));
        txtBtn.addEventListener('click', () => openPostTextDialog(post));
        titleLine.append(txtBtn);
      }
      tdTitle.append(titleLine);

      // 4. Статус (смена прямо в таблице)
      const tdSt = el('td', 'pm-ptable__st');
      const statusSel = makeSelect(POST_STATUSES, post.s);
      statusSel.className = `input pm-st-sel pm-pst--${post.s}`;
      statusSel.setAttribute('aria-label', `Статус публикации ${post.t}`);
      statusSel.addEventListener('change', () => {
        saveJson(`post.${post.id}`, { ...post, s: statusSel.value });
        repaint();
      });
      const statusWrap = enhanceSelect(statusSel);
      statusWrap.classList.add('pm-st-sel', 'pm-pst', `pm-pst--${post.s}`);
      tdSt.append(statusWrap);

      // 5. Замеры (компактно)
      const tdM = el('td', 'pm-ptable__m');
      const best = postBestMetrics(post);
      if (best) {
        const parts = [];
        if (best.v !== undefined) parts.push(`Просмотры: ${fmtNum(best.v)}`);
        if (best.r !== undefined) parts.push(`Реакции: ${fmtNum(best.r)}`);
        if (best.c !== undefined) parts.push(`Комм.: ${fmtNum(best.c)}`);
        if (best.cl !== undefined) parts.push(`Переходы: ${fmtNum(best.cl)}`);
        if (best.l !== undefined) parts.push(`Обращения: ${fmtNum(best.l)}`);
        const per100 = postRespPer100(best);
        if (per100 !== null) parts.push(`Отклик/100: ${fmtNum(per100, 1)}`);
        const tag = hasMetricValues(post.m7) ? 'D+7' : 'D+1';
        const shortVal = best.v !== undefined ? `${tag} · ${fmtNum(best.v)}` : tag;
        const mSpan = el('span', 'pm-pmetrics', shortVal);
        mSpan.title = `${tag} · ${parts.join(' · ')}`;
        tdM.append(mSpan);
      } else {
        tdM.append(el('span', 'pm-muted', '—'));
      }

      // 6. Действия
      const tdActs = el('td', 'pm-ptable__acts');
      const acts = el('div', 'pm-row-acts');
      const mState = postMetricsState(post, today);
      const mCls = mState === 'due' ? 'pm-ib pm-ib--m-due' : mState === 'done' ? 'pm-ib pm-ib--m-done' : 'pm-ib';
      const mLabel = mState === 'due' ? 'Пора сделать замеры (D+1 / D+7)' : mState === 'done' ? 'Замеры заполнены' : 'Замеры';
      const mBtn = el('button', mCls);
      mBtn.type = 'button';
      mBtn.title = mLabel;
      mBtn.setAttribute('aria-label', mLabel);
      mBtn.append(icon('chart', 'icon--sm'));
      mBtn.addEventListener('click', () => openMetricsDialog(post));

      const edBtn = el('button', 'pm-ib');
      edBtn.type = 'button';
      edBtn.title = 'Изменить';
      edBtn.setAttribute('aria-label', 'Изменить публикацию');
      edBtn.append(icon('pencil', 'icon--sm'));
      edBtn.addEventListener('click', () => openPostDialog(post));

      const delBtn = el('button', 'pm-ib pm-ib--d');
      delBtn.type = 'button';
      delBtn.title = 'Удалить';
      delBtn.setAttribute('aria-label', 'Удалить публикацию');
      delBtn.append(icon('trash', 'icon--sm'));
      delBtn.addEventListener('click', () => deletePost(post));
      const postPl = st.platformMap.get(post.p);
      const calPostBtn = makeCalendarBtn(`p:${post.id}`, {
        title: postPl ? `${postPl.n}: ${post.t}` : post.t,
        defaultDate: post.d || serverToday,
        disabled: post.s === 'pub',
        disabledTip: 'Публикация уже отмечена как «Опубликовано»',
      });
      acts.append(calPostBtn, mBtn, edBtn, delBtn);
      tdActs.append(acts);

      tr.append(tdDate, tdPl, tdTitle, tdSt, tdM, tdActs);
      tbody.append(tr);
    }
    table.append(tbody);
    wrap.append(table);
    slot.append(wrap);
    return slot;
  }

  function renderContentPanel() {
    const frag = document.createDocumentFragment();
    const today = todayIso();
    const weekEnd = addDays(today, 6);

    const bar = el('div', 'pm-subbar');
    const subTabs = el('div', 'pm-subtabs--line');
    for (const [id, label] of CONTENT_SUBS) {
      const b = el('button', 'pm-subtab--line', label);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(ui.contentSub === id));
      b.addEventListener('click', () => {
        ui.contentSub = id;
        repaint();
      });
      subTabs.append(b);
    }

    const rightActs = el('div', 'pm-filters-group');
    if (ui.contentSub === 'posts') {
      const qInp = makeInput('search', ui.postSearch, { placeholder: 'Поиск по теме, формату, тексту…' });
      qInp.addEventListener('input', () => {
        ui.postSearch = qInp.value;
        const oldSlot = root.querySelector('[data-pm-posts-slot]');
        if (oldSlot) oldSlot.replaceWith(renderPostsTableOnly(today));
        else repaint();
      });
      rightActs.append(qInp);
    }
    if (ui.contentSub === 'posts' || ui.contentSub === 'calendar') {
      const b = el('button', 'btn btn--primary btn--sm');
      b.type = 'button';
      b.append(icon('plus', 'icon--sm'), el('span', '', 'Публикация'));
      b.addEventListener('click', () => openPostDialog(null));
      rightActs.append(b);
    } else if (ui.contentSub === 'comments') {
      const b = el('button', 'btn btn--primary btn--sm');
      b.type = 'button';
      b.append(icon('plus', 'icon--sm'), el('span', '', 'Комментарий'));
      b.addEventListener('click', () => openCommentDialog(null));
      rightActs.append(b);
    } else if (ui.contentSub === 'platforms') {
      const b = el('button', 'btn btn--primary btn--sm');
      b.type = 'button';
      b.append(icon('plus', 'icon--sm'), el('span', '', 'Площадка'));
      b.addEventListener('click', () => openPlatformDialog(null));
      rightActs.append(b);
    }
    bar.append(subTabs, rightActs);
    frag.append(bar);

    if (ui.contentSub === 'posts') {
      const matchDue = (p, mode) => {
        if (mode === 'overdue') return p.s !== 'pub' && Boolean(p.d) && p.d < today;
        if (mode === 'today') return p.s !== 'pub' && p.d === today;
        if (mode === 'week') return p.s !== 'pub' && Boolean(p.d) && p.d >= today && p.d <= weekEnd;
        if (mode === 'nodate') return p.s !== 'pub' && !p.d;
        return true;
      };
      const byPlatform = ui.postPl === 'all' ? st.posts : st.posts.filter((p) => p.p === ui.postPl);
      const dueChips = [
        ['all', 'Все', byPlatform.length],
        ['overdue', 'Просрочено', byPlatform.filter((p) => matchDue(p, 'overdue')).length],
        ['today', 'Сегодня', byPlatform.filter((p) => matchDue(p, 'today')).length],
        ['week', 'На неделю', byPlatform.filter((p) => matchDue(p, 'week')).length],
        ['nodate', 'Без даты', byPlatform.filter((p) => matchDue(p, 'nodate')).length],
      ];

      const fRow = el('div', 'pm-filters-row');
      const quickRow = el('div', 'pm-quick-chips');
      quickRow.setAttribute('role', 'group');
      quickRow.setAttribute('aria-label', 'Быстрый фильтр по сроку');
      for (const [id, label, n] of dueChips) {
        const chip = el('button', `pm-qchip${id === 'overdue' && n > 0 ? ' pm-qchip--overdue' : ''}`);
        chip.type = 'button';
        chip.setAttribute('aria-pressed', String(ui.postDue === id));
        chip.append(el('span', '', label), el('span', 'pm-qchip__n', String(n)));
        chip.addEventListener('click', () => {
          ui.postDue = id;
          repaint();
        });
        quickRow.append(chip);
      }

      const sels = el('div', 'pm-filters-group');
      const plSel = makeSelect([['all', 'Все площадки'], ...st.platforms.map((p) => [p.id, p.n])], ui.postPl);
      plSel.addEventListener('change', () => {
        ui.postPl = plSel.value;
        repaint();
      });
      const stSel = makeSelect([['all', 'Все статусы'], ...POST_STATUSES], ui.postStatus);
      stSel.addEventListener('change', () => {
        ui.postStatus = stSel.value;
        repaint();
      });
      const sortSel = makeSelect(POST_SORTS, ui.postSort);
      sortSel.addEventListener('change', () => {
        ui.postSort = sortSel.value;
        repaint();
      });
      plSel.setAttribute('aria-label', 'Площадка');
      stSel.setAttribute('aria-label', 'Статус');
      sortSel.setAttribute('aria-label', 'Сортировка');
      sels.append(enhanceSelect(plSel), enhanceSelect(stSel), enhanceSelect(sortSel));

      fRow.append(quickRow, sels);
      frag.append(fRow);
    }

    return frag;
  }

  function renderContent() {
    const wrap = el('div', 'pm-view');

    // Предупреждения о превышении недельных лимитов площадок.
    const wkStats = platformWeekStats(st, isoWeekKey(todayIso()));
    const overList = wkStats.filter((s) => s.postsOver || s.cmtOver);
    if (overList.length) {
      const warn = el('div', 'pm-alert pm-alert--warn');
      warn.append(icon('info', 'icon--sm'));
      const msgs = overList.map((s) => {
        const parts = [];
        if (s.postsOver) parts.push(`публикации ${s.plannedCount} при лимите ${s.postsLimit}`);
        if (s.cmtOver) parts.push(`комментарии ${s.cmtCount} при лимите ${s.cmtLimit}`);
        return `${s.platform.n}: ${parts.join(', ')}`;
      });
      warn.append(el('span', '', `Превышен недельный лимит: ${msgs.join(' · ')}`));
      wrap.append(warn);
    }

    if (ui.contentSub === 'posts') wrap.append(renderPostsSub());
    else if (ui.contentSub === 'comments') wrap.append(renderCommentsSub());
    else if (ui.contentSub === 'calendar') wrap.append(renderCalendarSub());
    else wrap.append(renderPlatformsSub(wkStats));

    return wrap;
  }

  function renderPlatformsSub(wkStats) {
    const sec = el('div', 'pm-pgrid');
    if (!st.platforms.length) {
      const empty = el('div', 'pm-card');
      empty.append(el('p', 'pm-empty', 'Площадок пока нет. Добавь первую площадку (например, B17, Pinterest, Telegram).'));
      sec.append(empty);
      return sec;
    }
    for (const s of wkStats) {
      const pl = s.platform;
      const card = el('article', 'pm-pcard');

      const titleRow = el('h3', 'pm-pcard__t');
      titleRow.append(el('span', `pm-dot pm-c${pl.c}`), el('span', 'pm-pcard__name', pl.n));
      card.append(titleRow);

      if (pl.r) card.append(el('p', 'pm-pcard__r', pl.r));

      const chips = el('div', 'pm-pcard__chips');
      const pChip = el(
        'span',
        `pm-pcard__chip${s.postsOver ? ' is-warn' : ''}`,
        `Публикации: ${s.pubCount} / цель ${s.postsGoal}${s.postsLimit !== null ? ` · лимит ${s.postsLimit}` : ''}`
      );
      const cChip = el(
        'span',
        `pm-pcard__chip${s.cmtOver ? ' is-warn' : ''}`,
        `Комментарии: ${s.cmtCount} / цель ${s.cmtGoal}${s.cmtLimit !== null ? ` · лимит ${s.cmtLimit}` : ''}`
      );
      chips.append(pChip, cChip);
      if (s.postsOver || s.cmtOver) chips.append(el('span', 'pm-pill pm-pill--warn', 'Лимит превышен'));
      card.append(chips);

      const foot = el('div', 'pm-pcard__a');
      if (pl.u) foot.append(linkEl('Открыть ↗', pl.u, 'pm-pcard__link'));
      const spacer = el('span', 'pm-pcard__sp');
      const ed = el('button', 'pm-ib');
      ed.type = 'button';
      ed.title = 'Изменить';
      ed.setAttribute('aria-label', `Изменить площадку ${pl.n}`);
      ed.append(icon('pencil', 'icon--sm'));
      ed.addEventListener('click', () => openPlatformDialog(pl));
      const dl = el('button', 'pm-ib pm-ib--d');
      dl.type = 'button';
      dl.title = 'Удалить';
      dl.setAttribute('aria-label', `Удалить площадку ${pl.n}`);
      dl.append(icon('trash', 'icon--sm'));
      dl.addEventListener('click', () => deletePlatform(pl));
      foot.append(spacer, ed, dl);
      card.append(foot);

      sec.append(card);
    }
    return sec;
  }

  function openPostTextDialog(post) {
    const { dialog, body, foot } = customDialog(post.t, { wide: true });
    const meta = el('div', 'pm-post-modal-meta');
    meta.append(platformBadge(post.p));
    if (post.f) meta.append(el('span', 'pm-pill', post.f));
    if (post.d) meta.append(el('span', 'pm-muted', dayShort(post.d)));
    meta.append(el('span', `pm-st pm-st--${post.s}`, POST_STATUS_MAP[post.s]));
    if (post.u) meta.append(linkEl('Ссылка ↗', post.u, 'pm-link'));
    const textWrap = el('div', 'pm-post-modal-body');
    textWrap.append(renderRich(post.x));
    body.append(meta, textWrap);

    const editBtn = button('Изменить');
    editBtn.addEventListener('click', () => {
      dialog.close();
      openPostDialog(post);
    });
    const closeBtn = button('Закрыть', 'btn--primary');
    closeBtn.addEventListener('click', () => dialog.close());
    foot.append(editBtn, closeBtn);
    dialog.showModal();
  }

  function renderPostsSub() {
    const box = el('div', 'pm-sec');
    box.append(renderPostsTableOnly(todayIso()));
    return box;
  }

  function renderCommentsSub() {
    const box = el('div', 'pm-sec');
    const filters = el('div', 'pm-filters');
    const plSel = makeSelect([['all', 'Все площадки'], ...st.platforms.map((p) => [p.id, p.n])], ui.cmtPl);
    plSel.addEventListener('change', () => {
      ui.cmtPl = plSel.value;
      repaint();
    });
    const rSel = makeSelect([['all', 'Все комментарии'], ['1', 'С откликом'], ['0', 'Без отклика']], ui.cmtReply);
    rSel.addEventListener('change', () => {
      ui.cmtReply = rSel.value;
      repaint();
    });
    plSel.setAttribute('aria-label', 'Площадка');
    rSel.setAttribute('aria-label', 'Отклик');
    filters.append(enhanceSelect(plSel), enhanceSelect(rSel));
    box.append(filters);

    const filtered = st.comments.filter((c) => {
      if (ui.cmtPl !== 'all' && c.p !== ui.cmtPl) return false;
      if (ui.cmtReply !== 'all' && String(c.r) !== ui.cmtReply) return false;
      return true;
    });

    if (!filtered.length) {
      const card = el('div', 'pm-card');
      card.append(el('p', 'pm-empty', 'Комментариев пока нет.'));
      box.append(card);
      return box;
    }

    const list = el('div', 'pm-list');
    for (const cmt of filtered) {
      const card = el('article', 'pm-card pm-item');
      const top = el('div', 'pm-item__top');
      const left = el('div', 'pm-item__l');
      left.append(platformBadge(cmt.p), el('span', 'pm-muted', dayShort(cmt.d)));
      if (cmt.r) left.append(el('span', 'pm-pill pm-pill--ok', 'Был отклик'));
      if (cmt.u) left.append(linkEl('Ссылка ↗', cmt.u, 'pm-link'));

      const acts = el('div', 'pm-row-acts');
      const rBtn = el('button', 'btn btn--soft btn--xs', cmt.r ? 'Убрать отклик' : 'Отметить отклик');
      rBtn.type = 'button';
      rBtn.addEventListener('click', () => {
        saveJson(`cmt.${cmt.id}`, { ...cmt, r: cmt.r ? 0 : 1 });
        repaint();
      });
      const ed = el('button', 'btn btn--soft btn--xs', 'Изменить');
      ed.type = 'button';
      ed.addEventListener('click', () => openCommentDialog(cmt));
      const dl = el('button', 'pm-ib pm-ib--d');
      dl.type = 'button';
      dl.setAttribute('aria-label', 'Удалить комментарий');
      dl.append(icon('trash', 'icon--sm'));
      dl.addEventListener('click', () => {
        removeKey(`cmt.${cmt.id}`);
        repaint();
      });
      acts.append(rBtn, ed, dl);
      top.append(left, acts);
      card.append(top);
      if (cmt.x) card.append(el('p', 'pm-item__note', cmt.x));
      list.append(card);
    }
    box.append(list);
    return box;
  }

  function renderCalendarSub() {
    const card = el('section', 'pm-card pm-cal');
    const nav = el('div', 'pm-cal__nav');
    const prev = el('button', 'btn btn--soft btn--sm', '‹');
    prev.type = 'button';
    prev.setAttribute('aria-label', 'Предыдущий месяц');
    prev.addEventListener('click', () => {
      if (ui.calMonth === 0) {
        ui.calMonth = 11;
        ui.calYear -= 1;
      } else ui.calMonth -= 1;
      repaint();
    });
    const next = el('button', 'btn btn--soft btn--sm', '›');
    next.type = 'button';
    next.setAttribute('aria-label', 'Следующий месяц');
    next.addEventListener('click', () => {
      if (ui.calMonth === 11) {
        ui.calMonth = 0;
        ui.calYear += 1;
      } else ui.calMonth += 1;
      repaint();
    });
    const curBtn = el('button', 'btn btn--soft btn--sm', 'Сегодня');
    curBtn.type = 'button';
    curBtn.addEventListener('click', () => {
      const d = new Date();
      ui.calYear = d.getFullYear();
      ui.calMonth = d.getMonth();
      repaint();
    });
    nav.append(prev, el('strong', 'pm-cal__title', monthLabel(ui.calYear, ui.calMonth)), next, curBtn);
    card.append(nav);

    const headRow = el('div', 'pm-cal__head');
    for (const [, lbl] of WEEKDAY_LABELS) headRow.append(el('div', 'pm-cal__wd', lbl));
    card.append(headRow);

    const postsByDay = new Map();
    for (const p of st.posts) {
      if (!p.d) continue;
      if (!postsByDay.has(p.d)) postsByDay.set(p.d, []);
      postsByDay.get(p.d).push(p);
    }

    const today = todayIso();
    const weeks = monthGrid(ui.calYear, ui.calMonth);
    for (const wk of weeks) {
      const wkStats = platformWeekStats(st, wk.weekKey);
      const overs = wkStats.filter((s) => s.postsOver);
      if (overs.length) {
        const wNote = el('div', 'pm-cal__warn');
        wNote.textContent = `⚠ Неделя ${wk.weekKey}: превышен лимит — ${overs.map((o) => `${o.platform.n} (${o.plannedCount}/${o.postsLimit})`).join(', ')}`;
        card.append(wNote);
      }

      const row = el('div', `pm-cal__row${overs.length ? ' has-warn' : ''}`);
      for (const day of wk.days) {
        const cell = el('div', `pm-cal__cell${day.inMonth ? '' : ' is-out'}${day.iso === today ? ' is-today' : ''}`);
        const cellHead = el('div', 'pm-cal__ch');
        cellHead.append(el('span', 'pm-cal__dn', String(day.dayNum)));
        const addB = el('button', 'pm-cal__add', '+');
        addB.type = 'button';
        addB.setAttribute('aria-label', `Добавить публикацию на ${day.iso}`);
        addB.addEventListener('click', () => openPostDialog(null, day.iso));
        cellHead.append(addB);
        cell.append(cellHead);

        const dayPosts = postsByDay.get(day.iso) || [];
        for (const post of dayPosts) {
          const pl = st.platformMap.get(post.p);
          const chip = el('button', `pm-cal__chip pm-st--${post.s}`);
          chip.type = 'button';
          chip.title = `${pl ? `${pl.n}: ` : ''}${post.t} (${POST_STATUS_MAP[post.s]})`;
          chip.append(el('span', `pm-dot pm-c${pl ? pl.c : 1}`), el('span', 'pm-cal__ct', post.t));
          chip.addEventListener('click', () => openPostDialog(post));
          cell.append(chip);
        }
        row.append(cell);
      }
      card.append(row);
    }

    return card;
  }

  // --- Вкладка 3: Лиды ---

  function renderLeads() {
    const wrap = el('div', 'pm-view');

    const rule = el('div', 'pm-alert');
    rule.append(icon('info', 'icon--sm'), el('span', '', 'Правило «без повторных писем»: система проверяет дубли email при добавлении и импорте и предупреждает при повторной отправке.'));

    // Сводная панель + кнопки.
    const topBar = el('div', 'pm-subbar');
    const sources = [...new Set(st.leads.map((l) => l.src).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'));

    const filters = el('div', 'pm-filters');
    const stSel = makeSelect([['all', 'Все статусы'], ...LEAD_STATUSES], ui.leadStatus);
    stSel.addEventListener('change', () => {
      ui.leadStatus = stSel.value;
      repaint();
    });
    const abSel = makeSelect(abSelectOptions('Вариант письма: все', 'all', ui.leadAb !== 'all' ? ui.leadAb : ''), ui.leadAb);
    abSel.addEventListener('change', () => {
      ui.leadAb = abSel.value;
      repaint();
    });
    const srcSel = makeSelect([['all', 'Все источники'], ...sources.map((s) => [s, s])], ui.leadSrc);
    srcSel.addEventListener('change', () => {
      ui.leadSrc = srcSel.value;
      repaint();
    });
    const qInp = makeInput('search', ui.leadSearch, { placeholder: 'Поиск по имени, email, сайту…' });
    qInp.addEventListener('input', () => {
      ui.leadSearch = qInp.value;
      repaint();
    });
    stSel.setAttribute('aria-label', 'Статус');
    abSel.setAttribute('aria-label', 'Вариант письма');
    srcSel.setAttribute('aria-label', 'Источник');
    filters.append(enhanceSelect(stSel), enhanceSelect(abSel), enhanceSelect(srcSel), qInp);

    const acts = el('div', 'pm-subbar__a');
    const abBtn = el('button', 'btn btn--soft btn--sm', 'Варианты писем');
    abBtn.type = 'button';
    abBtn.addEventListener('click', () => openAbVariantsDialog());
    const bulkBtn = el('button', 'btn btn--soft btn--sm', 'Импорт списка');
    bulkBtn.type = 'button';
    bulkBtn.addEventListener('click', () => openBulkLeadDialog());
    const addBtn = el('button', 'btn btn--primary btn--sm');
    addBtn.type = 'button';
    addBtn.append(icon('plus', 'icon--sm'), el('span', '', 'Лид'));
    addBtn.addEventListener('click', () => openLeadDialog(null));
    acts.append(abBtn, bulkBtn, addBtn);

    topBar.append(filters, acts);
    wrap.append(topBar);

    const q = ui.leadSearch.trim().toLowerCase();
    const filtered = st.leads.filter((l) => {
      if (ui.leadStatus !== 'all' && l.st !== ui.leadStatus) return false;
      if (ui.leadAb !== 'all' && l.ab !== ui.leadAb) return false;
      if (ui.leadSrc !== 'all' && l.src !== ui.leadSrc) return false;
      if (q && !`${l.n} ${l.e} ${l.w} ${l.src} ${l.x}`.toLowerCase().includes(q)) return false;
      return true;
    });

    if (!filtered.length) {
      const card = el('div', 'pm-card');
      card.append(el('p', 'pm-empty', st.leads.length ? 'По фильтру лидов не найдено.' : 'Лидов пока нет — добавь первого вручную или через «Импорт списка».'));
      wrap.append(card, rule);
      return wrap;
    }

    const list = el('div', 'pm-list');
    for (const lead of filtered) {
      const dups = emailDuplicates(st.leads, lead.e, lead.id);
      const card = el('article', `pm-card pm-lead${dups.length ? ' is-dup' : ''}`);
      const head = el('div', 'pm-item__top');
      const left = el('div', 'pm-item__l');
      left.append(el('strong', 'pm-lead__n', lead.n));
      if (lead.ab) left.append(el('span', 'pm-pill', abLabel(lead.ab)));
      if (lead.src) left.append(el('span', 'pm-pill', lead.src));
      if (lead.d) left.append(el('span', 'pm-muted', `Отпр.: ${dayShort(lead.d)}`));
      if (lead.amt !== null) left.append(el('span', 'pm-pill pm-pill--ok', fmtMoney(lead.amt)));
      if (dups.length) left.append(el('span', 'pm-pill pm-pill--warn', 'Дубль email'));

      const right = el('div', 'pm-row-acts');
      const statusSel = makeSelect(LEAD_STATUSES, lead.st);
      statusSel.className = `input pm-st-sel pm-lst--${lead.st}`;
      statusSel.setAttribute('aria-label', `Статус лида ${lead.n}`);
      statusSel.addEventListener('change', () => {
        const nextSt = statusSel.value;
        const next = { ...lead, st: nextSt };
        if (nextSt === 'sent' && !next.d) next.d = todayIso();
        saveJson(`lead.${lead.id}`, next);
        repaint();
      });
      const ed = el('button', 'btn btn--soft btn--xs', 'Изменить');
      ed.type = 'button';
      ed.addEventListener('click', () => openLeadDialog(lead));
      const dl = el('button', 'pm-ib pm-ib--d');
      dl.type = 'button';
      dl.setAttribute('aria-label', `Удалить лида ${lead.n}`);
      dl.append(icon('trash', 'icon--sm'));
      dl.addEventListener('click', () => deleteLead(lead));
      const statusWrap = enhanceSelect(statusSel);
      statusWrap.classList.add('pm-st-sel', `pm-lst--${lead.st}`);
      right.append(statusWrap, ed, dl);

      head.append(left, right);
      card.append(head);

      const meta = el('div', 'pm-lead__meta');
      if (lead.e) meta.append(linkEl(lead.e, `mailto:${lead.e}`, 'pm-link'));
      if (lead.w) meta.append(linkEl('Сайт ↗', lead.w, 'pm-link'));
      if (lead.au) meta.append(linkEl('Аудит ↗', lead.au, 'pm-link'));
      if (lead.sk) meta.append(linkEl('Эскиз ↗', lead.sk, 'pm-link'));
      if (meta.childNodes.length) card.append(meta);

      if (lead.x) card.append(el('p', 'pm-item__note', lead.x));
      list.append(card);
    }
    wrap.append(list, rule);
    return wrap;
  }

  // --- Вкладка 5: Аналитика ---

  function renderAnalytics() {
    const wrap = el('div', 'pm-view');
    const hints = renderHintsBlock();
    if (hints) wrap.append(hints);

    const data = analyticsData(st, todayIso());

    // KPI-строка.
    const kpis = el('section', 'pm-kpis');
    const kpiItems = [
      ['Откликов на 100 просм.', data.overallRespPer100 !== null ? fmtNum(data.overallRespPer100, 1) : '—'],
      ['Обращений с контента', fmtNum(data.totalInquiries)],
      ['Оплат (лиды)', fmtNum(data.paidCount)],
      ['Сумма оплат', fmtMoney(data.totalPaidAmount)],
    ];
    for (const [lbl, val] of kpiItems) {
      const box = el('div', 'pm-card pm-kpi');
      box.append(el('span', 'pm-kpi__l', lbl), el('strong', 'pm-kpi__v', val));
      kpis.append(box);
    }
    wrap.append(kpis);

    // Блок 1: Факт против цели (большие цели периода + недельные цели площадок).
    const goalsGrid = el('div', 'pm-a-grid');

    const periodCard = el('section', 'pm-card pm-sec');
    const pSub = st.period.start || st.period.end ? `${st.period.start || '…'} — ${st.period.end || '…'}` : 'За всё время (задай даты в Настройках)';
    periodCard.append(el('h3', 'pm-sec__t', 'Большие цели периода'), el('p', 'pm-muted', pSub));
    const rings = el('div', 'pm-rings');
    for (const g of data.periodGoals) {
      const item = el('div', 'pm-ring-item');
      item.append(ringDonut({ actual: g.actual, goal: Math.max(1, g.goal), size: 72, label: `${g.label}: ${g.actual} из ${g.goal}` }), el('span', 'pm-ring-item__l', g.label));
      rings.append(item);
    }
    periodCard.append(rings);
    goalsGrid.append(periodCard);

    const wkCard = el('section', 'pm-card pm-sec');
    wkCard.append(el('h3', 'pm-sec__t', 'Недельные цели площадок'));
    if (!data.weekPlatforms.length) {
      wkCard.append(el('p', 'pm-empty', 'Добавь площадки в разделе «Контент».'));
    } else {
      const plist = el('div', 'pm-prog-list');
      for (const s of data.weekPlatforms) {
        const makeBar = (lbl, actual, goal, limit, over) => {
          const row = el('div', 'pm-prog-row');
          const pct = goal > 0 ? Math.min(100, Math.round((actual / goal) * 100)) : actual > 0 ? 100 : 0;
          const head = el('div', 'pm-prog-row__h');
          head.append(
            el('span', '', lbl),
            el('strong', over ? 'pm-warn-txt' : '', `${actual} / ${goal}${limit !== null ? ` (лимит ${limit})` : ''}`)
          );
          const track = el('div', 'pm-prog-track');
          const fill = el('div', `pm-prog-fill${over ? ' is-warn' : ''}`);
          fill.style.width = `${pct}%`;
          track.append(fill);
          row.append(head, track);
          return row;
        };
        if (s.postsGoal > 0 || s.pubCount > 0) {
          plist.append(makeBar(`${s.platform.n} · публикации`, s.pubCount, s.postsGoal, s.postsLimit, s.postsOver));
        }
        if (s.cmtGoal > 0 || s.cmtCount > 0) {
          plist.append(makeBar(`${s.platform.n} · комментарии`, s.cmtCount, s.cmtGoal, s.cmtLimit, s.cmtOver));
        }
      }
      wkCard.append(plist);
    }
    goalsGrid.append(wkCard);
    wrap.append(goalsGrid);

    // Блок 2: Активность по дням + Динамика контента по неделям.
    const chartsGrid = el('div', 'pm-a-grid');
    const actCard = el('section', 'pm-card pm-sec');
    actCard.append(el('h3', 'pm-sec__t', 'Активность по дням (28 дней)'), dailyActivityChart(data.dailyActivity));
    chartsGrid.append(actCard);

    const wDynCard = el('section', 'pm-card pm-sec');
    wDynCard.append(el('h3', 'pm-sec__t', 'Динамика контента по неделям'), weeklyContentChart(data.weeklyContent));
    chartsGrid.append(wDynCard);
    wrap.append(chartsGrid);

    // Блок 3: Сравнение площадок и форматов.
    const cmpGrid = el('div', 'pm-a-grid');
    const plCmp = el('section', 'pm-card pm-sec');
    plCmp.append(el('h3', 'pm-sec__t', 'Сравнение площадок (отклики)'), horizontalBars(data.byPlatform, { valueKey: 'responses', emptyText: 'Опубликованных материалов пока нет.' }));
    cmpGrid.append(plCmp);

    const fmtCmp = el('section', 'pm-card pm-sec');
    fmtCmp.append(el('h3', 'pm-sec__t', 'Сравнение форматов (отклики)'), horizontalBars(data.byFormat, { valueKey: 'responses', emptyText: 'Укажи форматы у публикаций, чтобы сравнить их.' }));
    cmpGrid.append(fmtCmp);
    wrap.append(cmpGrid);

    // Блок 4: Лучшие публикации.
    const topCard = el('section', 'pm-card pm-sec');
    topCard.append(el('h3', 'pm-sec__t', 'Лучшие публикации'));
    if (!data.topPosts.length) {
      topCard.append(el('p', 'pm-empty', 'Опубликуй материалы и внеси замеры D+1 / D+7.'));
    } else {
      const tblWrap = el('div', 'pm-tbl-wrap');
      const tbl = el('table', 'pm-tbl');
      const thead = el('thead');
      const htr = el('tr');
      ['Площадка', 'Тема', 'Формат', 'Просмотры', 'Отклики', 'Откл./100', 'Обращения'].forEach((h) => htr.append(el('th', '', h)));
      thead.append(htr);
      const tbody = el('tbody');
      for (const row of data.topPosts) {
        const tr = el('tr');
        tr.append(
          el('td', '', row.platform),
          el('td', '', row.post.t),
          el('td', '', row.post.f || '—'),
          el('td', 'pm-num', fmtNum(row.views)),
          el('td', 'pm-num', fmtNum(row.responses)),
          el('td', 'pm-num', row.per100 !== null ? fmtNum(row.per100, 1) : '—'),
          el('td', 'pm-num', fmtNum(row.inquiries))
        );
        tbody.append(tr);
      }
      tbl.append(thead, tbody);
      tblWrap.append(tbl);
      topCard.append(tblWrap);
    }
    wrap.append(topCard);

    // Блок 5: Воронка лидов + Сравнение A/B.
    const leadGrid = el('div', 'pm-a-grid');
    const funCard = el('section', 'pm-card pm-sec');
    funCard.append(
      el('h3', 'pm-sec__t', 'Воронка лидов'),
      funnelChart(data.funnel),
      data.declinedCount ? el('p', 'pm-muted', `Отказов: ${data.declinedCount}`) : null
    );
    leadGrid.append(funCard);

    const abCard = el('section', 'pm-card pm-sec');
    abCard.append(el('h3', 'pm-sec__t', 'Сравнение вариантов писем'));
    const abGrid = el('div', 'pm-ab-grid');
    for (const item of data.abCompare) {
      const box = el('div', 'pm-ab-box');
      box.append(
        el('strong', 'pm-ab-box__h', item.label || `Вариант ${item.variant}`),
        el('div', 'pm-ab-box__r', `Отправлено: ${item.sent}`),
        el('div', 'pm-ab-box__r', `Ответили: ${item.replied} (${fmtNum(item.replyRate, 1)}%)`),
        el('div', 'pm-ab-box__r', `Диалоги: ${item.dialog}`),
        el('div', 'pm-ab-box__r', `Оплаты: ${item.paid} · ${fmtMoney(item.amount)}`)
      );
      abGrid.append(box);
    }
    abCard.append(abGrid);
    leadGrid.append(abCard);
    wrap.append(leadGrid);

    return wrap;
  }

  // --- Вкладка 6: Итоги недели ---

  function renderWeekly() {
    const wrap = el('div', 'pm-view');
    const sum = weekSummaryData(st, ui.weekKey);
    const saved = st.weeks.get(ui.weekKey) || { w: '', n: '', c: '' };

    const nav = el('div', 'pm-card pm-wk-nav');
    const prev = el('button', 'btn btn--soft btn--sm', '‹ Предыдущая');
    prev.type = 'button';
    prev.addEventListener('click', () => {
      ui.weekKey = shiftWeek(ui.weekKey, -1);
      repaint();
    });
    const next = el('button', 'btn btn--soft btn--sm', 'Следующая ›');
    next.type = 'button';
    next.addEventListener('click', () => {
      ui.weekKey = shiftWeek(ui.weekKey, 1);
      repaint();
    });
    const cur = el('button', 'btn btn--soft btn--sm', 'Текущая');
    cur.type = 'button';
    cur.addEventListener('click', () => {
      ui.weekKey = isoWeekKey(todayIso());
      repaint();
    });
    const title = el('div', 'pm-wk-nav__t');
    title.append(el('strong', '', `Неделя ${sum.weekKey}`), el('span', 'pm-muted', sum.range));
    nav.append(prev, title, next, cur);
    wrap.append(nav);

    // Автоматическая сводка цифр за неделю.
    const kpis = el('section', 'pm-kpis');
    const metrics = [
      ['Активных дней', `${sum.activeDays} / 7`],
      ['Публикаций', fmtNum(sum.posts)],
      ['Комментариев (с откл.)', `${sum.comments} (${sum.cmtReplies})`],
      ['Отправлено писем (отв.)', `${sum.emails} (${sum.replies})`],
      ['Практика продаж', fmtNum(sum.practices)],
      ['Оплат за неделю', `${sum.paid} · ${fmtMoney(sum.paidAmount)}`],
      ['Просмотры (посты нед.)', fmtNum(sum.views)],
      ['Обращения (посты нед.)', fmtNum(sum.inquiries)],
    ];
    for (const [lbl, val] of metrics) {
      const box = el('div', 'pm-card pm-kpi');
      box.append(el('span', 'pm-kpi__l', lbl), el('strong', 'pm-kpi__v', val));
      kpis.append(box);
    }
    wrap.append(kpis);

    // 3 текстовых поля итогов недели.
    const formCard = el('section', 'pm-card pm-sec');
    formCard.append(el('h3', 'pm-sec__t', 'Рефлексия недели'));
    const fWorked = makeTextarea(saved.w, 4, 'Какие темы, площадки, письма или действия дали отклик?');
    const fFailed = makeTextarea(saved.n, 4, 'Что не принесло результата или отняло лишние силы?');
    const fChange = makeTextarea(saved.c, 4, 'Что конкретно скорректирую на следующей неделе?');

    const saveWk = () => {
      const obj = {};
      if (fWorked.value.trim()) obj.w = fWorked.value.trim();
      if (fFailed.value.trim()) obj.n = fFailed.value.trim();
      if (fChange.value.trim()) obj.c = fChange.value.trim();
      if (!Object.keys(obj).length) removeKey(`wk.${ui.weekKey}`);
      else saveJson(`wk.${ui.weekKey}`, obj);
    };

    fWorked.addEventListener('change', saveWk);
    fFailed.addEventListener('change', saveWk);
    fChange.addEventListener('change', saveWk);

    const saveBtn = el('button', 'btn btn--primary btn--sm', 'Сохранить итоги');
    saveBtn.type = 'button';
    saveBtn.addEventListener('click', () => {
      saveWk();
      toast('Итоги недели сохранены.');
    });

    const formFoot = el('div', 'pm-form-foot');
    formFoot.append(saveBtn);
    formCard.append(
      makeField('Что сработало', fWorked),
      makeField('Что нет', fFailed),
      makeField('Что меняю', fChange),
      formFoot
    );
    wrap.append(formCard);

    return wrap;
  }

  // --- Диалоги создания / редактирования ---

  function openPlatformDialog(existing) {
    if (!existing && st.platforms.length >= PL_MAX) {
      toast(`Площадок не больше ${PL_MAX}.`, 'error');
      return;
    }
    const { dialog, form, body, foot } = customDialog(existing ? 'Изменить площадку' : 'Новая площадка');
    const nameInp = makeInput('text', existing?.n || '', { required: true, maxlength: 80, placeholder: 'Например: B17, Telegram, Pinterest' });
    const urlInp = makeInput('url', existing?.u || '', { placeholder: 'https://…' });
    const rulesInp = makeTextarea(existing?.r || '', 3, 'Правила, частота, ограничения площадки…');
    const gpInp = makeInput('number', existing?.gp ?? 2, { min: 0, max: 100 });
    const lpInp = makeInput('number', existing?.lp ?? '', { min: 0, max: 200, placeholder: 'без лимита' });
    const gcInp = makeInput('number', existing?.gc ?? 0, { min: 0, max: 500 });
    const lcInp = makeInput('number', existing?.lc ?? '', { min: 0, max: 1000, placeholder: 'без лимита' });

    let color = existing?.c || ((st.platforms.length % COLORS) + 1);
    const colorRow = el('div', 'pm-colors');
    for (let c = 1; c <= COLORS; c += 1) {
      const b = el('button', `pm-cbtn pm-c${c}`);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(c === color));
      b.setAttribute('aria-label', `Цвет ${c}`);
      b.addEventListener('click', () => {
        color = c;
        colorRow.querySelectorAll('button').forEach((x, idx) => x.setAttribute('aria-pressed', String(idx + 1 === c)));
      });
      colorRow.append(b);
    }

    const row1 = el('div', 'pm-form-2');
    row1.append(makeField('Цель публикаций / нед.', gpInp), makeField('Макс. лимит публикаций / нед.', lpInp));
    const row2 = el('div', 'pm-form-2');
    row2.append(makeField('Цель комментариев / нед.', gcInp), makeField('Макс. лимит комментариев / нед.', lcInp));

    body.append(
      makeField('Название', nameInp),
      makeField('Ссылка', urlInp),
      row1,
      row2,
      makeField('Цвет метки', colorRow),
      makeField('Правила площадки', rulesInp)
    );

    const cancel = button('Отменить');
    const save = button('Сохранить', 'primary');
    save.type = 'submit';
    foot.append(cancel, save);
    cancel.addEventListener('click', () => dialog.close());

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = nameInp.value.trim();
      if (!name) return;
      const obj = {
        n: name,
        gp: Math.max(0, Number(gpInp.value) || 0),
        gc: Math.max(0, Number(gcInp.value) || 0),
        c: color,
        o: existing ? existing.o : st.platforms.length,
      };
      if (lpInp.value !== '') obj.lp = Math.max(0, Number(lpInp.value) || 0);
      if (lcInp.value !== '') obj.lc = Math.max(0, Number(lcInp.value) || 0);
      if (urlInp.value.trim()) obj.u = urlInp.value.trim();
      if (rulesInp.value.trim()) obj.r = rulesInp.value.trim();

      const id = existing ? existing.id : uid('pl');
      saveJson(`pl.${id}`, obj);
      dialog.close();
      repaint();
    });

    dialog.showModal();
    nameInp.focus();
  }

  async function deletePlatform(pl) {
    const ok = await confirmDialog({
      title: `Удалить площадку «${pl.n}»?`,
      message: 'Сами публикации и комментарии останутся в истории, но без привязки к площадке.',
      okLabel: 'Удалить',
      danger: true,
    });
    if (!ok) return;
    removeKey(`pl.${pl.id}`);
    repaint();
  }

  function makeMetricsGroup(title, m) {
    const fs = el('fieldset', 'pm-mfs');
    fs.append(el('legend', '', title));
    const g = el('div', 'pm-form-3');
    const v = makeInput('number', m?.v ?? '', { min: 0, placeholder: '—' });
    const r = makeInput('number', m?.r ?? '', { min: 0, placeholder: '—' });
    const c = makeInput('number', m?.c ?? '', { min: 0, placeholder: '—' });
    const cl = makeInput('number', m?.cl ?? '', { min: 0, placeholder: '—' });
    const l = makeInput('number', m?.l ?? '', { min: 0, placeholder: '—' });
    const d = makeInput('date', m?.d || '');
    g.append(
      makeField('Просмотры / показы', v),
      makeField('Реакции / лайки', r),
      makeField('Комментарии', c),
      makeField('Переходы на сайт', cl),
      makeField('Обращения / заявки', l),
      makeField('Дата замера', d)
    );
    fs.append(g);
    return {
      fs,
      read() {
        const out = {};
        if (v.value !== '') out.v = Math.max(0, Number(v.value) || 0);
        if (r.value !== '') out.r = Math.max(0, Number(r.value) || 0);
        if (c.value !== '') out.c = Math.max(0, Number(c.value) || 0);
        if (cl.value !== '') out.cl = Math.max(0, Number(cl.value) || 0);
        if (l.value !== '') out.l = Math.max(0, Number(l.value) || 0);
        if (Object.keys(out).length) {
          out.d = d.value || todayIso();
          return out;
        }
        return null;
      },
    };
  }

  function openPostDialog(existing, presetDate = '') {
    if (!existing && st.posts.length >= POST_MAX) {
      toast(`Публикаций не больше ${POST_MAX}.`, 'error');
      return;
    }
    if (!st.platforms.length) {
      toast('Сначала добавь хотя бы одну площадку.', 'error');
      return;
    }
    const { dialog, form, body, foot } = customDialog(existing ? 'Редактировать публикацию' : 'Новая публикация', { wide: true });

    const plSel = makeSelect(st.platforms.map((p) => [p.id, p.n]), existing?.p || st.platforms[0].id);
    const topicInp = makeInput('text', existing?.t || '', { required: true, maxlength: 200, placeholder: 'О чём публикация?' });
    const fmtInp = makeInput('text', existing?.f || '', { maxlength: 60, placeholder: 'Статья, пин, кейс, разбор…' });
    const stSel = makeSelect(POST_STATUSES, existing?.s || (presetDate ? 'draft' : 'idea'));
    const dateInp = makeInput('date', existing?.d || presetDate || todayIso());
    const urlInp = makeInput('url', existing?.u || '', { placeholder: 'https://…' });

    // Встроенный редактор форматированного текста (как в «Заметках»).
    const edWrap = el('div', 'gn-ed pm-ed');
    const edBar = el('div', 'gn-ed__tb');
    const edBody = el('div', 'gn-ed__b', 'Загружаю редактор…');
    edWrap.append(edBar, edBody);
    let ed = null;
    let alive = true;
    const initialHtml = toEditorHtml(existing?.x || '');

    import('../editor/editor.js')
      .then((chunk) => {
        if (!alive) return;
        edBody.replaceChildren();
        edBody.classList.remove('gn-ed__b');
        ed = chunk.mountEditor(edBody, {
          images: false,
          toolbarHost: edBar,
          html: initialHtml,
          label: 'Текст публикации',
        });
        edWrap.classList.add('is-live');
      })
      .catch(() => {
        if (alive) edBody.textContent = 'Редактор не загрузился. Обнови страницу.';
      });

    dialog.addEventListener('close', () => {
      alive = false;
      ed?.destroy();
      ed = null;
    });

    const limitWarn = el('p', 'pm-form-warn');
    limitWarn.hidden = true;

    const checkLimit = () => {
      const pl = st.platformMap.get(plSel.value);
      const d = dateInp.value;
      if (!pl || pl.lp === null || !d || stSel.value === 'idea') {
        limitWarn.hidden = true;
        return;
      }
      const { start, end } = weekBounds(isoWeekKey(d));
      const cnt = st.posts.filter((p) => p.id !== existing?.id && p.p === pl.id && (p.s === 'pub' || p.s === 'draft' || p.s === 'ready') && p.d >= start && p.d <= end).length + 1;
      if (cnt > pl.lp) {
        limitWarn.textContent = `⚠ Превышение лимита площадки «${pl.n}» на этой неделе: станет ${cnt} при максимуме ${pl.lp}.`;
        limitWarn.hidden = false;
      } else {
        limitWarn.hidden = true;
      }
    };
    plSel.addEventListener('change', checkLimit);
    dateInp.addEventListener('change', checkLimit);
    stSel.addEventListener('change', checkLimit);
    checkLimit();

    // Встроенный сворачиваемый блок замеров D+1 / D+7 прямо в окне публикации.
    const metricsDet = el('details', 'pm-post-metrics');
    if (hasMetricValues(existing?.m1) || hasMetricValues(existing?.m7)) metricsDet.open = true;
    metricsDet.append(el('summary', 'pm-post-metrics__sum', 'Статистика и замеры (через 1 и 7 дней)'));
    const g1 = makeMetricsGroup('Через 1 день (D+1)', existing?.m1);
    const g7 = makeMetricsGroup('Через 7 дней (D+7)', existing?.m7);
    const mInner = el('div', 'pm-post-metrics__in');
    mInner.append(g1.fs, g7.fs);
    metricsDet.append(mInner);

    const row1 = el('div', 'pm-form-2');
    row1.append(makeField('Площадка', plSel), makeField('Статус', stSel));
    const row2 = el('div', 'pm-form-2');
    row2.append(makeField('Формат', fmtInp), makeField('Дата', dateInp));

    body.append(
      makeField('Тема', topicInp),
      row1,
      row2,
      limitWarn,
      makeField('Ссылка на публикацию', urlInp),
      makeField('Текст', edWrap),
      metricsDet
    );

    const cancel = button('Отменить');
    const save = button('Сохранить', 'primary');
    save.type = 'submit';
    foot.append(cancel, save);
    cancel.addEventListener('click', () => dialog.close());

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const topic = topicInp.value.trim();
      if (!topic) return;
      const html = ed ? (ed.isEmpty() ? '' : ed.html()) : initialHtml;
      if (html.length > POST_HTML_MAX) {
        toast(`Текст слишком длинный: ${html.length} знаков из ${POST_HTML_MAX} (с разметкой).`, 'error');
        return;
      }
      const obj = {
        p: plSel.value,
        t: topic,
        s: stSel.value,
      };
      if (fmtInp.value.trim()) obj.f = fmtInp.value.trim();
      if (dateInp.value) obj.d = dateInp.value;
      if (urlInp.value.trim()) obj.u = urlInp.value.trim();
      if (html) obj.x = html;
      const m1 = g1.read();
      const m7 = g7.read();
      if (m1) obj.m1 = m1;
      if (m7) obj.m7 = m7;

      const id = existing ? existing.id : uid('ps');
      saveJson(`post.${id}`, obj);
      dialog.close();
      repaint();
    });

    dialog.showModal();
    topicInp.focus();
  }

  async function deletePost(post) {
    const ok = await confirmDialog({
      title: 'Удалить публикацию?',
      message: `«${post.t}» и её замеры будут удалены.`,
      okLabel: 'Удалить',
      danger: true,
    });
    if (!ok) return;
    removeKey(`post.${post.id}`);
    repaint();
  }

  function openMetricsDialog(post) {
    const { dialog, form, body, foot } = customDialog(`Замеры · ${post.t}`, { wide: true });
    const g1 = makeMetricsGroup('Через 1 день (D+1)', post.m1);
    const g7 = makeMetricsGroup('Через 7 дней (D+7)', post.m7);
    body.append(el('p', 'field__hint', 'Любые поля можно оставить пустыми.'), g1.fs, g7.fs);

    const cancel = button('Отменить');
    const save = button('Сохранить', 'primary');
    save.type = 'submit';
    foot.append(cancel, save);
    cancel.addEventListener('click', () => dialog.close());

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const next = { p: post.p, t: post.t, s: post.s };
      if (post.f) next.f = post.f;
      if (post.d) next.d = post.d;
      if (post.u) next.u = post.u;
      if (post.x) next.x = post.x;
      const m1 = g1.read();
      const m7 = g7.read();
      if (m1) next.m1 = m1;
      if (m7) next.m7 = m7;
      saveJson(`post.${post.id}`, next);
      dialog.close();
      repaint();
    });

    dialog.showModal();
  }

  function openCommentDialog(existing) {
    if (!existing && st.comments.length >= CMT_MAX) {
      toast(`Комментариев не больше ${CMT_MAX}.`, 'error');
      return;
    }
    if (!st.platforms.length) {
      toast('Сначала добавь хотя бы одну площадку.', 'error');
      return;
    }
    const { dialog, form, body, foot } = customDialog(existing ? 'Изменить комментарий' : 'Новый комментарий');
    const plSel = makeSelect(st.platforms.map((p) => [p.id, p.n]), existing?.p || st.platforms[0].id);
    const dateInp = makeInput('date', existing?.d || todayIso(), { required: true });
    const urlInp = makeInput('url', existing?.u || '', { placeholder: 'https://…' });
    const replyLbl = el('label', 'check-row');
    const replyCb = el('input', 'check');
    replyCb.type = 'checkbox';
    replyCb.checked = Boolean(existing?.r);
    replyLbl.append(replyCb, el('span', '', 'Был отклик на комментарий'));
    const noteInp = makeInput('text', existing?.x || '', { maxlength: 300, placeholder: 'Краткая заметка (необязательно)' });

    body.append(
      makeField('Площадка', plSel),
      makeField('Дата', dateInp),
      makeField('Ссылка', urlInp),
      replyLbl,
      makeField('Заметка', noteInp)
    );

    const cancel = button('Отменить');
    const save = button('Сохранить', 'primary');
    save.type = 'submit';
    foot.append(cancel, save);
    cancel.addEventListener('click', () => dialog.close());

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const obj = {
        p: plSel.value,
        d: dateInp.value || todayIso(),
        r: replyCb.checked ? 1 : 0,
      };
      if (urlInp.value.trim()) obj.u = urlInp.value.trim();
      if (noteInp.value.trim()) obj.x = noteInp.value.trim();
      const id = existing ? existing.id : uid('cm');
      saveJson(`cmt.${id}`, obj);
      dialog.close();
      repaint();
    });

    dialog.showModal();
  }

  function nextAbCode(baseId = '') {
    const used = new Set(st.abVariants.map((v) => v.id));
    if (baseId) {
      const root = baseId.replace(/\d+$/, '') || baseId;
      for (let i = 2; i <= 99; i += 1) {
        const cand = `${root}${i}`;
        if (!used.has(cand)) return cand;
      }
    }
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    for (const ch of letters) {
      if (!used.has(ch)) return ch;
    }
    return uid('v');
  }

  function nextVersionName(name) {
    const m = /^(.*?)(?:\s+v(\d+))$/i.exec(name.trim());
    if (m) return `${m[1].trim()} v${Number(m[2]) + 1}`.slice(0, 60);
    return `${name.trim()} v2`.slice(0, 60);
  }

  function saveAbVariants(list) {
    const clean = list.map((v) => {
      const row = { id: v.id, n: (v.n || '').trim() || `Вариант ${v.id}` };
      if (v.x && v.x.trim()) row.x = v.x;
      if (v.arch) row.arch = 1;
      if (v.d) row.d = v.d;
      return row;
    });
    tool.set('cfg.ab', JSON.stringify(clean));
    st = parsePromo(tool.values);
  }

  function openAbVariantEditDialog(existing, onSaved) {
    const { dialog, form, body, foot } = customDialog(existing ? `Редактировать вариант (${existing.id})` : 'Новый вариант письма', { wide: true });
    const nameInp = makeInput('text', existing?.n || '', { required: true, maxlength: 60, placeholder: 'Например: Аудит v1' });

    const edWrap = el('div', 'gn-ed pm-ed pm-ab-ed');
    const edBar = el('div', 'gn-ed__tb');
    const edBody = el('div', 'gn-ed__b', 'Загружаю редактор…');
    edWrap.append(edBar, edBody);
    const initialHtml = toEditorHtml(existing?.x || '');
    let ed = null;
    let alive = true;
    import('../editor/editor.js')
      .then((chunk) => {
        if (!alive) return;
        edBody.replaceChildren();
        edBody.classList.remove('gn-ed__b');
        ed = chunk.mountEditor(edBody, {
          images: false,
          toolbarHost: edBar,
          html: initialHtml,
          label: 'Текст письма',
        });
        edWrap.classList.add('is-live');
      })
      .catch(() => {
        if (alive) edBody.textContent = 'Редактор не загрузился. Обнови страницу.';
      });

    dialog.addEventListener('close', () => {
      alive = false;
      ed?.destroy();
      ed = null;
    });

    body.append(makeField('Название варианта', nameInp), makeField('Текст письма', edWrap));

    const getHtml = () => (ed ? (ed.isEmpty() ? '' : ed.html()) : initialHtml);

    const cancel = button('Отменить');
    const save = button('Сохранить', 'primary');
    save.type = 'submit';
    foot.append(cancel);

    if (existing) {
      const verBtn = button('Сохранить как новую версию', 'soft');
      verBtn.addEventListener('click', () => {
        const name = nameInp.value.trim();
        if (!name) return;
        const html = getHtml();
        if (html.length > 50000) {
          toast(`Текст письма слишком длинный: ${html.length} знаков из 50 000.`, 'error');
          return;
        }
        if (st.abVariants.length >= 20) {
          toast('Не больше 20 вариантов писем.', 'error');
          return;
        }
        const newName = name === existing.n ? nextVersionName(name) : name;
        const next = st.abVariants.map((v) => ({ ...v }));
        next.push({ id: nextAbCode(existing.id), n: newName, x: html, arch: false, d: todayIso() });
        saveAbVariants(next);
        dialog.close();
        repaint();
        toast(`Создана новая версия «${newName}».`);
        onSaved?.();
      });
      foot.append(verBtn);
    }

    foot.append(save);
    cancel.addEventListener('click', () => dialog.close());

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = nameInp.value.trim();
      if (!name) return;
      const html = getHtml();
      if (html.length > 50000) {
        toast(`Текст письма слишком длинный: ${html.length} знаков из 50 000.`, 'error');
        return;
      }
      const next = st.abVariants.map((v) => ({ ...v }));
      if (existing) {
        const idx = next.findIndex((v) => v.id === existing.id);
        if (idx >= 0) next[idx] = { ...next[idx], n: name, x: html };
      } else {
        if (next.length >= 20) {
          toast('Не больше 20 вариантов писем.', 'error');
          return;
        }
        next.push({ id: nextAbCode(), n: name, x: html, arch: false, d: todayIso() });
      }
      saveAbVariants(next);
      dialog.close();
      repaint();
      onSaved?.();
    });

    dialog.showModal();
    nameInp.focus();
  }

  function openAbVariantsDialog() {
    const { dialog, body, foot } = customDialog('Варианты писем (A/B-тест и версии)', { wide: true });
    const listWrap = el('div', 'pm-ab-list');

    const renderVariantCard = (item, activeCount) => {
      const card = el('article', `pm-ab-card${item.arch ? ' is-arch' : ''}`);
      const head = el('div', 'pm-ab-card__h');
      const left = el('div', 'pm-item__l');
      left.append(el('span', 'pm-pill pm-ab-code', item.id), el('strong', '', item.n));
      if (item.d) left.append(el('span', 'pm-muted', dayShort(item.d)));
      if (item.arch) left.append(el('span', 'pm-pill', 'Архив'));

      const acts = el('div', 'pm-row-acts');
      if (item.x) {
        const cp = el('button', 'pm-ib');
        cp.type = 'button';
        cp.title = 'Скопировать текст письма';
        cp.setAttribute('aria-label', `Скопировать текст варианта ${item.n}`);
        cp.append(icon('copy', 'icon--sm'));
        cp.addEventListener('click', () => {
          const node = renderRich(item.x);
          const plain = (node.innerText || node.textContent || '').trim();
          copyPlainText(plain, `Текст варианта «${item.n}» скопирован.`);
        });
        acts.append(cp);
      }

      const archBtn = el('button', 'btn btn--soft btn--xs', item.arch ? 'Вернуть' : 'В архив');
      archBtn.type = 'button';
      archBtn.disabled = !item.arch && activeCount <= 1;
      archBtn.addEventListener('click', () => {
        saveAbVariants(st.abVariants.map((v) => (v.id === item.id ? { ...v, arch: !v.arch } : v)));
        repaint();
        paintList();
      });

      const ed = el('button', 'pm-ib');
      ed.type = 'button';
      ed.title = 'Изменить / создать новую версию';
      ed.setAttribute('aria-label', `Изменить вариант ${item.n}`);
      ed.append(icon('pencil', 'icon--sm'));
      ed.addEventListener('click', () => {
        dialog.close();
        openAbVariantEditDialog(item, () => openAbVariantsDialog());
      });

      const dl = el('button', 'pm-ib pm-ib--d');
      dl.type = 'button';
      dl.title = 'Удалить';
      dl.setAttribute('aria-label', `Удалить вариант ${item.n}`);
      dl.disabled = st.abVariants.length <= 1 || (!item.arch && activeCount <= 1);
      dl.append(icon('trash', 'icon--sm'));
      dl.addEventListener('click', async () => {
        if (dl.disabled) return;
        const ok = await confirmDialog({
          title: `Удалить вариант «${item.n}»?`,
          message: 'Лиды с этим вариантом останутся в списке, но сам шаблон будет удалён. Чтобы сохранить историю и статистику, лучше отправить вариант в архив.',
          okLabel: 'Удалить',
          danger: true,
        });
        if (!ok) return;
        saveAbVariants(st.abVariants.filter((v) => v.id !== item.id));
        repaint();
        paintList();
      });

      acts.append(archBtn, ed, dl);
      head.append(left, acts);
      card.append(head);

      if (item.x) {
        const det = el('details', 'pm-post-text');
        det.append(el('summary', 'pm-post-text__sum', 'Текст письма'), renderRich(item.x));
        card.append(det);
      } else {
        card.append(el('p', 'pm-muted', 'Текст письма пока не заполнен — нажми карандаш, чтобы добавить.'));
      }
      return card;
    };

    const paintList = () => {
      listWrap.replaceChildren();
      const active = st.abVariants.filter((v) => !v.arch);
      const archived = st.abVariants.filter((v) => v.arch);
      for (const item of active) listWrap.append(renderVariantCard(item, active.length));
      if (archived.length) {
        const archDet = el('details', 'pm-ab-arch');
        archDet.append(el('summary', 'pm-post-text__sum', `Архив версий (${archived.length})`));
        const archList = el('div', 'pm-ab-list');
        for (const item of archived) archList.append(renderVariantCard(item, active.length));
        archDet.append(archList);
        listWrap.append(archDet);
      }
    };
    paintList();

    body.append(listWrap);

    const addBtn = button('+ Добавить вариант', 'primary');
    addBtn.addEventListener('click', () => {
      if (st.abVariants.length >= 20) {
        toast('Не больше 20 вариантов писем.', 'error');
        return;
      }
      dialog.close();
      openAbVariantEditDialog(null, () => openAbVariantsDialog());
    });
    const closeBtn = button('Закрыть');
    closeBtn.addEventListener('click', () => dialog.close());
    foot.append(closeBtn, addBtn);
    dialog.showModal();
  }

  function openLeadDialog(existing) {
    if (!existing && st.leads.length >= LEAD_MAX) {
      toast(`Лидов не больше ${LEAD_MAX}.`, 'error');
      return;
    }
    const { dialog, form, body, foot } = customDialog(existing ? 'Редактировать лида' : 'Новый лид', { wide: true });

    const nameInp = makeInput('text', existing?.n || '', { required: true, maxlength: 120, placeholder: 'Имя или название проекта' });
    const emailInp = makeInput('email', existing?.e || '', { maxlength: 160, placeholder: 'mail@example.com' });
    const siteInp = makeInput('url', existing?.w || '', { placeholder: 'https://…' });
    const srcInp = makeInput('text', existing?.src || '', { maxlength: 100, placeholder: 'B17, Pinterest, поиск, рекомендация…' });
    const auInp = makeInput('url', existing?.au || '', { placeholder: 'https://…' });
    const skInp = makeInput('url', existing?.sk || '', { placeholder: 'https://…' });
    const abSel = makeSelect(abSelectOptions('Не указан', '', existing?.ab || '', { activeOnly: true }), existing?.ab || '');
    const stSel = makeSelect(LEAD_STATUSES, existing?.st || 'new');
    const dateInp = makeInput('date', existing?.d || '');
    const amtInp = makeInput('number', existing?.amt ?? '', { min: 0, step: 'any', placeholder: '0' });
    const noteInp = makeTextarea(existing?.x || '', 3, 'Детали общения, пожелания…');

    const dupWarn = el('p', 'pm-form-warn');
    dupWarn.hidden = true;
    const checkDup = () => {
      const dups = emailDuplicates(st.leads, emailInp.value, existing?.id || '');
      if (dups.length) {
        dupWarn.textContent = `⚠ Дубль email! Уже есть в списке: ${dups.map((d) => `${d.n} (${LEAD_STATUS_MAP[d.st]})`).join(', ')}. По правилу «без повторных писем» писать повторно не стоит.`;
        dupWarn.hidden = false;
      } else {
        dupWarn.hidden = true;
      }
    };
    emailInp.addEventListener('input', checkDup);
    checkDup();

    const r1 = el('div', 'pm-form-2');
    r1.append(makeField('Имя / контакт', nameInp), makeField('Email', emailInp));
    const r2 = el('div', 'pm-form-2');
    r2.append(makeField('Сайт', siteInp), makeField('Источник', srcInp));
    const r3 = el('div', 'pm-form-2');
    r3.append(makeField('Ссылка на аудит', auInp), makeField('Ссылка на эскиз', skInp));
    const r4 = el('div', 'pm-form-2');
    r4.append(makeField('Статус', stSel), makeField('Вариант письма (A/B)', abSel));
    const r5 = el('div', 'pm-form-2');
    r5.append(makeField('Дата отправки', dateInp), makeField('Сумма (₽)', amtInp));

    body.append(r1, dupWarn, r2, r3, r4, r5, makeField('Заметка', noteInp));

    const cancel = button('Отменить');
    const save = button('Сохранить', 'primary');
    save.type = 'submit';
    foot.append(cancel, save);
    cancel.addEventListener('click', () => dialog.close());

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = nameInp.value.trim();
      if (!name) return;
      const obj = { n: name, st: stSel.value };
      if (siteInp.value.trim()) obj.w = siteInp.value.trim();
      if (emailInp.value.trim()) obj.e = emailInp.value.trim();
      if (srcInp.value.trim()) obj.src = srcInp.value.trim();
      if (auInp.value.trim()) obj.au = auInp.value.trim();
      if (skInp.value.trim()) obj.sk = skInp.value.trim();
      if (abSel.value) obj.ab = abSel.value;
      if (dateInp.value) obj.d = dateInp.value;
      else if (obj.st === 'sent' && !existing?.d) obj.d = todayIso();
      if (amtInp.value !== '') obj.amt = Math.max(0, Number(amtInp.value) || 0);
      if (noteInp.value.trim()) obj.x = noteInp.value.trim();

      const id = existing ? existing.id : uid('ld');
      saveJson(`lead.${id}`, obj);
      dialog.close();
      repaint();
    });

    dialog.showModal();
    nameInp.focus();
  }

  async function deleteLead(lead) {
    const ok = await confirmDialog({
      title: `Удалить лида «${lead.n}»?`,
      message: 'Запись будет удалена без возможности восстановления.',
      okLabel: 'Удалить',
      danger: true,
    });
    if (!ok) return;
    removeKey(`lead.${lead.id}`);
    repaint();
  }

  function openBulkLeadDialog() {
    const { dialog, body, foot } = customDialog('Массовый импорт лидов', { wide: true });
    const area = makeTextarea('', 8, 'Имя, email, сайт, источник, заметка\nАнна, anna@example.com, https://anna.ru, B17, Интерес к сайту');
    const fileInp = el('input', 'sr');
    fileInp.type = 'file';
    fileInp.accept = '.csv,.tsv,.txt,text/csv,text/plain';
    fileInp.id = 'pm-bulk-file';
    const fileBtn = el('label', 'btn btn--soft btn--sm', 'Выбрать CSV / TXT');
    fileBtn.htmlFor = fileInp.id;
    const fileRow = el('div', 'pm-file-row');
    fileRow.append(fileInp, fileBtn, el('span', 'pm-muted', 'Поддерживаются запятая, точка с запятой и табуляция (копирование из Excel/Google Таблиц).'));

    const preview = el('div', 'pm-bulk-preview');
    const cancel = button('Отменить');
    const go = button('Импортировать', 'primary');
    go.disabled = true;
    foot.append(cancel, go);
    cancel.addEventListener('click', () => dialog.close());

    let parsed = { rows: [], duplicates: [], skipped: 0 };

    const updatePreview = () => {
      parsed = parseLeadBulk(area.value, st.leads, st.abVariants);
      preview.replaceChildren();
      if (!area.value.trim()) {
        go.disabled = true;
        return;
      }
      preview.append(
        el(
          'p',
          'pm-bulk-sum',
          `Готово к добавлению: ${parsed.rows.length}. Пропущено дублей email: ${parsed.duplicates.length}.${parsed.skipped ? ` Пустых строк: ${parsed.skipped}.` : ''}`
        )
      );
      if (parsed.duplicates.length) {
        const warn = el('div', 'pm-alert pm-alert--warn');
        warn.textContent = `Дубли email (не будут добавлены): ${parsed.duplicates.slice(0, 10).map((d) => `${d.e} (${d.reason})`).join(', ')}${parsed.duplicates.length > 10 ? ` и ещё ${parsed.duplicates.length - 10}` : ''}`;
        preview.append(warn);
      }
      go.disabled = parsed.rows.length === 0;
      go.textContent = parsed.rows.length ? `Импортировать (${parsed.rows.length})` : 'Импортировать';
    };

    area.addEventListener('input', updatePreview);
    fileInp.addEventListener('change', async () => {
      const f = fileInp.files?.[0];
      if (!f) return;
      area.value = await f.text();
      updatePreview();
    });

    go.addEventListener('click', () => {
      if (!parsed.rows.length) return;
      const room = Math.max(0, LEAD_MAX - st.leads.length);
      const batch = parsed.rows.slice(0, room);
      for (const r of batch) {
        const obj = { n: r.n, st: r.st || 'new' };
        if (r.w) obj.w = r.w;
        if (r.e) obj.e = r.e;
        if (r.src) obj.src = r.src;
        if (r.au) obj.au = r.au;
        if (r.sk) obj.sk = r.sk;
        if (r.ab) obj.ab = r.ab;
        if (r.d) obj.d = r.d;
        if (r.amt !== null) obj.amt = r.amt;
        if (r.x) obj.x = r.x;
        tool.set(`lead.${uid('ld')}`, JSON.stringify(obj));
      }
      st = parsePromo(tool.values);
      dialog.close();
      repaint();
      toast(`Добавлено лидов: ${batch.length}.${parsed.duplicates.length ? ` Дублей пропущено: ${parsed.duplicates.length}.` : ''}`);
    });

    body.append(makeField('Вставь таблицу или список', area), fileRow, preview);
    dialog.showModal();
    area.focus();
  }

  function openSettingsDialog() {
    const { dialog, form, body, foot } = customDialog('Настройки «Маркетинга»', { wide: true });

    const tabInp = makeInput('text', st.tab || DEFAULT_TAB, { maxlength: 30, required: true });
    let chosenIcon = st.icon || 'chart';
    const picker = iconPicker(chosenIcon, (ic) => {
      chosenIcon = ic;
    });

    // Выходные дни.
    const offBox = el('div', 'pm-off-days');
    const offChecks = new Map();
    for (const [wd, lbl] of WEEKDAY_LABELS) {
      const chip = el('label', 'pm-off-chip');
      const cb = el('input', 'check');
      cb.type = 'checkbox';
      cb.checked = st.offDays.has(wd);
      offChecks.set(wd, cb);
      chip.append(cb, el('span', '', lbl));
      offBox.append(chip);
    }

    // Период больших целей.
    const psInp = makeInput('date', st.period.start || '');
    const peInp = makeInput('date', st.period.end || '');
    const gEmails = makeInput('number', st.goals.emails, { min: 0, max: 10000 });
    const gPractice = makeInput('number', st.goals.practice, { min: 0, max: 1000 });
    const gOrders = makeInput('number', st.goals.orders, { min: 0, max: 1000 });

    // Пороги умных подсказок.
    const hPosts = makeInput('number', st.hints.posts, { min: 1, max: 100 });
    const hEmails = makeInput('number', st.hints.emails, { min: 1, max: 1000 });
    const hReplies = makeInput('number', st.hints.replies, { min: 1, max: 1000 });
    const hDialogs = makeInput('number', st.hints.dialogs, { min: 1, max: 100 });

    const rPeriod = el('div', 'pm-form-2');
    rPeriod.append(makeField('Начало периода целей', psInp), makeField('Конец периода целей', peInp));
    const rGoals = el('div', 'pm-form-3');
    rGoals.append(makeField('Цель: письма', gEmails), makeField('Цель: практика продаж', gPractice), makeField('Цель: заказы', gOrders));
    const rHints1 = el('div', 'pm-form-2');
    rHints1.append(makeField('Подсказка: постов без откликов ≥', hPosts), makeField('Подсказка: диалогов без оплат ≥', hDialogs));
    const rHints2 = el('div', 'pm-form-2');
    rHints2.append(makeField('Подсказка: писем отправлено ≥', hEmails), makeField('Подсказка: если ответов <', hReplies));

    // Опасная зона.
    const danger = el('div', 'pm-danger');
    const clearBtn = el('button', 'btn btn--soft btn--sm', 'Очистить все данные');
    clearBtn.type = 'button';
    clearBtn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Очистить все данные вкладки?',
        message: 'Все площадки, публикации, лиды, записи практики и итоги недель будут удалены.',
        okLabel: 'Очистить',
        danger: true,
      });
      if (!ok) return;
      await tool.clear();
      dialog.close();
      toast('Данные вкладки очищены.');
    });
    const delPageBtn = el('button', 'btn btn--danger btn--sm', 'Удалить вкладку');
    delPageBtn.type = 'button';
    delPageBtn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: `Удалить вкладку «${st.tab || DEFAULT_TAB}»?`,
        message: 'Вкладка и все её данные будут удалены из проекта.',
        okLabel: 'Удалить',
        danger: true,
      });
      if (!ok) return;
      await tool.deletePage();
      location.assign(`${config.home}project/${tool.projectId}/`);
    });
    danger.append(clearBtn, delPageBtn);

    body.append(
      makeField('Название вкладки', tabInp),
      makeField('Значок вкладки', picker),
      makeField('Выходные дни недели (не прерывают серию)', offBox),
      rPeriod,
      rGoals,
      rHints1,
      rHints2,
      danger
    );

    const cancel = button('Отменить');
    const save = button('Сохранить', 'primary');
    save.type = 'submit';
    foot.append(cancel, save);
    cancel.addEventListener('click', () => dialog.close());

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const tabVal = tabInp.value.trim();
      if (tabVal) tool.set('cfg.tab', tabVal);
      tool.set('cfg.icon', chosenIcon);
      const offArr = [];
      for (const [wd, cb] of offChecks.entries()) {
        if (cb.checked) offArr.push(wd);
      }
      tool.set('cfg.off', offArr.join(','));
      tool.set('cfg.pstart', psInp.value || null);
      tool.set('cfg.pend', peInp.value || null);
      tool.set('cfg.g_emails', String(Math.max(0, Number(gEmails.value) || 0)));
      tool.set('cfg.g_practice', String(Math.max(0, Number(gPractice.value) || 0)));
      tool.set('cfg.g_orders', String(Math.max(0, Number(gOrders.value) || 0)));
      tool.set('cfg.h_posts', String(Math.max(1, Number(hPosts.value) || 6)));
      tool.set('cfg.h_emails', String(Math.max(1, Number(hEmails.value) || 30)));
      tool.set('cfg.h_replies', String(Math.max(1, Number(hReplies.value) || 3)));
      tool.set('cfg.h_dialogs', String(Math.max(1, Number(hDialogs.value) || 1)));
      st = parsePromo(tool.values);
      syncHeader();
      dialog.close();
      repaint();
      toast('Настройки сохранены.');
    });

    dialog.showModal();
  }

  function currentIoSection() {
    if (ui.tab === 'content') {
      if (ui.contentSub === 'platforms') return 'platforms';
      if (ui.contentSub === 'comments') return 'comments';
      return 'posts';
    }
    if (ui.tab === 'leads') return 'leads';
    if (ui.tab === 'today') return 'days';
    if (ui.tab === 'weekly') return 'weeks';
    return 'all';
  }

  async function copyPlainText(text, successMsg) {
    try {
      await navigator.clipboard.writeText(text);
      toast(successMsg);
    } catch {
      infoDialog({
        title: 'Скопируй текст вручную',
        wide: true,
        build: (body) => {
          body.append(el('p', 'dialog__text', 'Браузер не дал записать в буфер обмена. Текст выделен: нажми Ctrl+C.'));
          const area = el('textarea', 'input import__text');
          area.readOnly = true;
          area.rows = 12;
          area.value = text;
          area.spellcheck = false;
          body.append(area);
          setTimeout(() => {
            area.focus();
            area.select();
          }, 0);
        },
      });
    }
  }

  function openSectionIoDialog(initialSection = currentIoSection()) {
    const { dialog, body, foot } = customDialog('Экспорт и импорт по разделам');

    const secSel = makeSelect(
      PROMO_EXPORT_SECTIONS.map((s) => [s.key, s.label]),
      initialSection
    );
    const incPlWrap = el('label', 'pm-io-check');
    const incPlCb = el('input', 'check');
    incPlCb.type = 'checkbox';
    incPlWrap.append(incPlCb, el('span', '', 'Приложить список площадок (pl.*), чтобы ИИ знал их ID'));

    const statsLine = el('p', 'pm-muted');

    const buildExport = () =>
      exportSectionMarkdown(tool.values, secSel.value, {
        title: st.tab || DEFAULT_TAB,
        includePlatforms: incPlCb.checked && (secSel.value === 'posts' || secSel.value === 'comments'),
      });

    const syncInfo = () => {
      const showPlOpt = secSel.value === 'posts' || secSel.value === 'comments';
      incPlWrap.hidden = !showPlOpt;
      const exp = buildExport();
      statsLine.textContent = exp.count
        ? `В разделе сейчас ${count(exp.count, 'запись', 'записи', 'записей')} (${count(exp.lines, 'строка', 'строки', 'строк')}).`
        : 'В этом разделе пока нет записей.';
    };

    secSel.addEventListener('change', syncInfo);
    incPlCb.addEventListener('change', syncInfo);
    syncInfo();

    const acts = el('div', 'pm-io-acts');

    const impBtn = el('button', 'btn btn--primary btn--sm');
    impBtn.type = 'button';
    impBtn.append(icon('paste', 'icon--sm'), el('span', '', 'Вставить данные из чата с ИИ'));
    impBtn.addEventListener('click', () => {
      dialog.close();
      tool.openImport();
    });

    const copyBtn = el('button', 'btn btn--soft btn--sm');
    copyBtn.type = 'button';
    copyBtn.append(icon('copy', 'icon--sm'), el('span', '', 'Скопировать все данные раздела'));
    copyBtn.addEventListener('click', async () => {
      await tool.flush();
      const exp = buildExport();
      await copyPlainText(exp.markdown, `Скопировано: ${count(exp.count, 'запись', 'записи', 'записей')}.`);
    });

    const dlBtn = el('button', 'btn btn--soft btn--sm');
    dlBtn.type = 'button';
    dlBtn.append(icon('download', 'icon--sm'), el('span', '', 'Скачать файл раздела (.md)'));
    dlBtn.addEventListener('click', async () => {
      await tool.flush();
      const exp = buildExport();
      tool.download(exp.markdown, exp.filename);
      toast(`Файл ${exp.filename} сохранён.`);
    });

    const promptBtn = el('button', 'btn btn--soft btn--sm');
    promptBtn.type = 'button';
    promptBtn.append(icon('prompt', 'icon--sm'), el('span', '', 'Скопировать промпт для ИИ'));
    promptBtn.addEventListener('click', () => {
      copyPlainText(promoSectionPrompt(secSel.value), 'Промпт для выбранного раздела скопирован.');
    });

    acts.append(impBtn, copyBtn, dlBtn, promptBtn);

    const more = el('details', 'pm-io-more');
    more.append(el('summary', 'pm-io-more__sum', 'Подробнее'));
    const moreList = el('ul', 'pm-io-more__list');
    for (const [lbl, desc] of [
      ['Вставить данные из чата с ИИ', 'добавляет записи из чата в офис. Сначала откроется предпросмотр, остальные разделы не затрагиваются.'],
      ['Скопировать все данные раздела', 'копирует в буфер все записи выбранного выше раздела одним текстом (а верхняя кнопка «Импорт и экспорт» копирует всю вкладку целиком).'],
      ['Скачать файл раздела (.md)', 'сохраняет выбранный раздел в Markdown-файл на компьютер (удобно для бэкапа или отправки в чат).'],
      ['Скопировать промпт для ИИ', 'инструкция с форматом выбранного раздела — вставьте её в чат с ИИ и приложите свои материалы.'],
    ]) {
      const li = el('li');
      li.append(el('strong', '', `${lbl} — `), desc);
      moreList.append(li);
    }
    more.append(moreList);

    body.append(makeField('Раздел', secSel), incPlWrap, statsLine, acts, more);

    const closeBtn = button('Закрыть');
    closeBtn.addEventListener('click', () => dialog.close());
    foot.append(closeBtn);
    dialog.showModal();
  }

  // --- Главный рендер ---

  function repaint() {
    root.replaceChildren();

    const hasTopPanel = ui.tab === 'today' || ui.tab === 'content';

    const guideBtn = el('button', 'btn btn--soft btn--sm pm-io-btn');
    guideBtn.type = 'button';
    guideBtn.title = 'Шпаргалка по маркетингу: воронки, A/B-тесты, замеры';
    guideBtn.append(icon('info', 'icon--sm'), el('span', '', 'Шпаргалка'));
    guideBtn.addEventListener('click', () => {
      infoDialog({
        title: 'Шпаргалка по маркетингу',
        wide: true,
        build: (body) => body.append(renderMarketingGuide()),
      });
    });

    const secIoBtn = el('button', 'btn btn--soft btn--sm pm-io-btn');
    secIoBtn.type = 'button';
    secIoBtn.title = 'Экспорт и импорт отдельного раздела';
    secIoBtn.append(icon('copy', 'icon--sm'), el('span', '', 'Раздел: экспорт / импорт'));
    secIoBtn.addEventListener('click', () => openSectionIoDialog());

    if (hasTopPanel) {
      const folder = el('div', 'pm-folder');
      const head = el('div', 'pm-folder__head');
      const tabs = el('div', 'pm-folder__tabs');
      tabs.setAttribute('role', 'tablist');
      for (const [id, label] of TABS) {
        const btn = el('button', 'pm-folder__tab', label);
        btn.type = 'button';
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', String(ui.tab === id));
        btn.addEventListener('click', () => {
          ui.tab = id;
          repaint();
        });
        tabs.append(btn);
      }
      const topActs = el('div', 'pm-folder__acts');
      topActs.append(guideBtn, secIoBtn);
      head.append(tabs, topActs);

      const panel = el('div', 'pm-folder__panel');
      if (ui.tab === 'today') panel.append(renderTodayHero());
      else panel.append(renderContentPanel());

      folder.append(head, panel);
      root.append(folder);
    } else {
      const topbar = el('div', 'pm-topbar');
      const tabs = el('div', 'pm-tabs');
      tabs.setAttribute('role', 'tablist');
      for (const [id, label] of TABS) {
        const btn = el('button', 'pm-tab', label);
        btn.type = 'button';
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', String(ui.tab === id));
        btn.addEventListener('click', () => {
          ui.tab = id;
          repaint();
        });
        tabs.append(btn);
      }
      const topActs = el('div', 'pm-topbar__a');
      topActs.append(guideBtn, secIoBtn);
      topbar.append(tabs, topActs);
      root.append(topbar);
    }

    if (ui.tab === 'today') root.append(renderToday());
    else if (ui.tab === 'content') root.append(renderContent());
    else if (ui.tab === 'leads') root.append(renderLeads());
    else if (ui.tab === 'analytics') root.append(renderAnalytics());
    else root.append(renderWeekly());
  }

  syncHeader();
  repaint();
  loadPlanned().then(() => repaint());
}
