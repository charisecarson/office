import { api, config } from './api.js';
import { initColumnChecklists } from './column.js';
import { toast } from './toast.js';
import { clockMinutes, addDays } from './calendar-text.js';
import { GROUPS_KEY, groupOpen, parseGroups } from './home-state.js';

const STATS_KEY = 'office-home-stats';

// «Главная»: статистика (кольца, загрузка, «Просрочено» и таймлайн рисует today.js), «Скрыть статистику», окно «Добавить задачу»,
// группы блока «Проекты», чек-листы в правой колонке.
export function initHome() {
  const column = document.querySelector('[data-column-checklists]');
  if (column) initColumnChecklists(column);
  initStatsToggle();
  initMissCard();
  initProjectGroups();
  initQuick();
}

// Группы блока «Проекты»: раскрыты «Дедлайн» и «В работе», остальные свёрнуты; что владелица переключила, помнит браузер.
function initProjectGroups() {
  const groups = [...document.querySelectorAll('[data-home-projects] [data-group]')];
  if (!groups.length) return;
  let saved = {};
  try {
    saved = parseGroups(localStorage.getItem(GROUPS_KEY));
  } catch {
    saved = {};
  }
  const set = (group, open) => {
    group.querySelector('[data-group-toggle]').setAttribute('aria-expanded', String(open));
    group.querySelector('ul').hidden = !open;
  };
  groups.forEach((group) => set(group, groupOpen(saved, group.dataset.status)));
  groups.forEach((group) => {
    group.querySelector('[data-group-toggle]').addEventListener('click', (e) => {
      const open = e.currentTarget.getAttribute('aria-expanded') !== 'true';
      set(group, open);
      saved[group.dataset.status] = open;
      try {
        localStorage.setItem(GROUPS_KEY, JSON.stringify(saved));
      } catch {
        // Хранилище недоступно: выбор живёт до закрытия страницы.
      }
    });
  });
}

function initStatsToggle() {
  const btn = document.querySelector('[data-stats-toggle]');
  const stats = document.getElementById('stats');
  if (!btn || !stats) return;
  const set = (on) => {
    stats.hidden = !on;
    btn.setAttribute('aria-expanded', String(on));
    btn.querySelector('span').textContent = on ? 'Скрыть статистику' : 'Показать статистику';
    btn.querySelector('use').setAttribute('href', on ? '#i-chart' : '#i-chart-off');
  };
  let saved = null;
  try {
    saved = localStorage.getItem(STATS_KEY);
  } catch {
    saved = null;
  }
  set(saved !== '0');
  btn.addEventListener('click', () => {
    const on = stats.hidden;
    set(on);
    try {
      localStorage.setItem(STATS_KEY, on ? '1' : '0');
    } catch {
      // Хранилище недоступно: выбор живёт до закрытия страницы.
    }
  });
}

// Красная карточка «Просрочено»: открывает правую колонку, если она свёрнута, и прокручивает к списку.
function initMissCard() {
  const card = document.querySelector('[data-home-miss-card]');
  if (!card) return;
  card.addEventListener('click', (e) => {
    e.preventDefault();
    const rcol = document.getElementById('rcol');
    const phone = matchMedia('(max-width: 760px)').matches;
    const closed = phone ? !rcol.hasAttribute('data-phone-open') : rcol.hidden;
    if (closed) document.querySelector('[data-side-toggle]')?.click();
    document.getElementById('miss')?.scrollIntoView({ block: 'start' });
  });
}

// «Добавить задачу»: проект и направление, название, «когда» (блок календаря на день), метка. Без проекта — дело, как в «Плане».
function initQuick() {
  const dialog = document.getElementById('quick-dialog');
  const form = dialog?.querySelector('[data-quick-form]');
  if (!dialog || !form) return;
  const projectSel = form.elements.project;
  const dirSel = form.elements.direction;
  const dirBox = form.querySelector('[data-quick-dir-box]');
  const dt = form.querySelector('#quick-dt');
  const msg = form.querySelector('[data-form-msg]');
  const submit = form.querySelector('[type="submit"]');
  const whenChips = [...form.querySelectorAll('[data-quick-when] .chip')];
  const flagChips = [...form.querySelectorAll('[data-quick-flag] .chip')];
  let when = 'today';
  let flag = null;
  let dirsFor = null;

  const show = (text) => {
    msg.textContent = text;
    msg.hidden = !text;
  };
  const setWhen = (v) => {
    when = v;
    whenChips.forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.when === v)));
    dt.hidden = v !== 'date';
    if (v === 'date') form.elements.day.focus();
  };
  const setFlag = (v) => {
    flag = v;
    flagChips.forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.flag === v)));
  };

  const reset = () => {
    form.reset();
    show('');
    setWhen('today');
    setFlag(null);
    dirBox.hidden = true;
    dirSel.replaceChildren();
    dirsFor = null;
    submit.disabled = false;
  };

  document.querySelector('[data-quick-open]').addEventListener('click', () => {
    reset();
    dialog.showModal();
    form.elements.title.focus();
  });
  dialog.querySelector('[data-quick-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', reset);
  form.querySelector('[data-quick-when]').addEventListener('click', (e) => {
    const c = e.target.closest('.chip');
    if (c) setWhen(c.dataset.when);
  });
  form.querySelector('[data-quick-flag]').addEventListener('click', (e) => {
    const c = e.target.closest('.chip');
    if (c) setFlag(flag === c.dataset.flag ? null : c.dataset.flag);
  });

  // Направления выбранного проекта: задача ставится только в направление (ТЗ, 3.1); первое выбрано заранее.
  // Неявное «Общее» (№ 719) выбрано молча: списка направлений нет, задача ложится прямо в проект.
  projectSel.addEventListener('change', async () => {
    const id = projectSel.value;
    show('');
    dirSel.replaceChildren();
    dirBox.hidden = true;
    if (!id) return;
    dirsFor = id;
    try {
      const data = await api(`/projects/${id}/tree`);
      if (dirsFor !== id) return;
      const dirs = data.directions ?? [];
      dirs.forEach((d) => dirSel.append(new Option(d.title, String(d.id))));
      dirBox.hidden = Boolean(dirs[0]?.implicit);
      if (!dirs.length) {
        dirSel.append(new Option('Нет направлений', ''));
        show('В проекте нет направлений. Добавь направление на странице проекта.');
      }
    } catch (err) {
      show(err.message);
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = form.elements.title.value.trim();
    if (!title) {
      show('Введи, что нужно сделать.');
      form.elements.title.focus();
      return;
    }
    const project = projectSel.value;
    if (project && !dirSel.value) {
      show('Выбери направление проекта.');
      return;
    }
    let day = null;
    if (when === 'today') day = config.today;
    else if (when === 'tomorrow') day = addDays(config.today, 1);
    else if (when === 'date') {
      day = form.elements.day.value;
      if (!day) {
        show('Выбери дату.');
        return;
      }
    }
    const start = when === 'date' && form.elements.time.value ? clockMinutes(form.elements.time.value) : null;
    if (flag && !project) {
      show('Метка есть у задач проекта. Выбери проект или сними метку.');
      return;
    }

    submit.disabled = true;
    show('');
    try {
      let target;
      if (project) {
        const node = await api('/nodes', { method: 'POST', body: { parent_id: Number(dirSel.value), title } });
        target = { node_id: node.id };
        if (flag) await api(`/nodes/${node.id}`, { method: 'PATCH', body: { flag } });
      } else {
        const plan = await api('/plan', { method: 'POST', body: { items: [{ title }] } });
        target = { item_id: Math.max(...plan.items.map((i) => i.id)) };
      }
      if (day) await api('/blocks', { method: 'POST', body: { ...target, day, ...(start !== null ? { start_min: start } : {}) } });
      dialog.close();
      toast(`Добавлено: ${title}`, 'info', { label: 'Обновить', run: () => location.reload() });
    } catch (err) {
      show(err.message);
      submit.disabled = false;
    }
  });
}
