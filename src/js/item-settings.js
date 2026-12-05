import { api, config } from './api.js';
import { toast, flash } from './toast.js';
import { customDialog, confirmDialog, button } from './dialog.js';
import { el, icon } from './text.js';
import { iconPicker } from './tools/tool-icon.js';

const BLOCK_NAMES = {
  materials: 'Сбор материалов',
  payments: 'Оплаты по этапам',
  fact: 'План и факт',
  links: 'Карта зависимостей',
  checklist: 'Чек-лист проекта',
};

// Окно «Настройки проекта» или «Настройки задачи» вместо верхней плашки (DECISIONS № 578): открывается кнопкой «Настройки»
// в строке пути. Поля сохраняются сразу, как прежде в плашке (их обработчики — в project-head.js, task.js, task-plan.js).
// Флажки блоков правой колонки сохраняются в проекте (№ 579), блок на странице показывается или прячется без перезагрузки.
export function initItemSettings(projectId) {
  const dialog = document.getElementById('item-settings');
  if (!dialog) return;

  document.querySelectorAll('[data-settings-open]').forEach((b) => {
    b.addEventListener('click', () => {
      if (!dialog.open) dialog.showModal();
    });
  });
  dialog.querySelector('[data-settings-close]')?.addEventListener('click', () => dialog.close());

  // Escape при открытом меню внутри окна закрывает только меню (это делает shell.js), окно остаётся.
  let menuOpen = false;
  dialog.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') menuOpen = Boolean(dialog.querySelector('details[open]'));
  }, true);
  dialog.addEventListener('cancel', (e) => {
    if (menuOpen) e.preventDefault();
    menuOpen = false;
  });

  // Перенос, зависимости и архив открывают своё окно или уводят со страницы: окно настроек закрывается.
  dialog.addEventListener('click', (e) => {
    if (e.target.closest('[data-project-archive], [data-task-archive], [data-task-move], [data-task-links]')) dialog.close();
  });

  initTips(dialog);

  dialog.querySelectorAll('[data-set-block]').forEach((box) => {
    box.addEventListener('change', async () => {
      const key = box.dataset.setBlock;
      const wanted = box.checked;
      box.disabled = true;
      try {
        const node = await api(`/nodes/${projectId}`, { method: 'PATCH', body: { blocks: { [key]: wanted } } });
        const on = Boolean(node.blocks?.[key]);
        box.checked = on;
        showBlock(key, on);
        toast(`«${BLOCK_NAMES[key]}» ${on ? 'показывается' : 'скрыт'} в проекте.`);
      } catch (err) {
        box.checked = !wanted;
        toast(err.message, 'error');
      } finally {
        box.disabled = false;
      }
    });
  });

  // Основные вкладки проекта («Задачи», «Канбан», «Информация»): у каждой своя галочка, данные не удаляются. Последнюю оставшуюся вкладку
  // выключить нельзя (ответ сервера), выключили вкладку, на которой стоишь, — уход на первую оставшуюся.
  const mainTabs = [...document.querySelectorAll('[data-main-tab]')];
  dialog.querySelectorAll('[data-set-tab]').forEach((box) => {
    box.addEventListener('change', async () => {
      const wanted = box.checked;
      const key = box.dataset.tabKey;
      box.disabled = true;
      try {
        const res = await api(`/projects/${projectId}/tools/${box.dataset.setTab}`, { method: 'PATCH', body: { enabled: wanted } });
        box.checked = res.enabled;
        const tab = mainTabs.find((a) => a.dataset.mainTab === key);
        if (tab) tab.hidden = !res.enabled;
        toast(`Вкладка «${box.dataset.tabTitle}» ${res.enabled ? 'показывается' : 'скрыта'} в проекте.`);
        if (!res.enabled && tab?.getAttribute('aria-current') === 'page') {
          const next = [...document.querySelectorAll('.navg__t .navg__a')].find((a) => !a.hidden);
          if (next) location.assign(next.href);
        }
      } catch (err) {
        box.checked = !wanted;
        toast(err.message, 'error');
      } finally {
        box.disabled = false;
      }
    });
  });

  // «Обсуждения» (без вкладки в проекте) и «Файлы» (вкладка в конце ряда): по умолчанию выключены, настройка хранится в проекте на сервере,
  // данные не удаляются. Выключили «Файлы» на самой вкладке — уход на «Задачи».
  dialog.querySelectorAll('[data-set-ptab]').forEach((box) => {
    box.addEventListener('change', async () => {
      const key = box.dataset.setPtab;
      const wanted = box.checked;
      box.disabled = true;
      try {
        const node = await api(`/nodes/${projectId}`, { method: 'PATCH', body: { tabs: { [key]: wanted } } });
        const on = Boolean(node.tabs?.[key]);
        box.checked = on;
        if (key === 'files') document.querySelectorAll('[data-main-tab="files"]').forEach((a) => { a.hidden = !on; });
        toast(key === 'files' ? `Вкладка «Файлы» ${on ? 'включена' : 'выключена'} в проекте.` : `«Обсуждения» ${on ? 'включены' : 'выключены'} в проекте.`);
        if (key === 'files' && !on && document.querySelector('main[data-project-files]')) location.assign(`${config.home}project/${projectId}/`);
      } catch (err) {
        box.checked = !wanted;
        toast(err.message, 'error');
      } finally {
        box.disabled = false;
      }
    });
  });

  // Добавление новой вкладки-инструмента («Стена» или «Путь к цели»): кнопка «+» в строке вкладок и кнопка в настройках проекта.
  document.querySelectorAll('[data-add-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (dialog.open) dialog.close();
      openAddTabDialog(projectId);
    });
  });

  // Удаление вкладки-инструмента вместе со всеми её данными из окна настроек проекта.
  dialog.querySelectorAll('[data-delete-tool]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const key = btn.dataset.deleteTool;
      const title = btn.dataset.toolTitle || 'вкладку';
      const ok = await confirmDialog({
        title: `Удалить вкладку «${title}»?`,
        text: 'Вкладка и все её данные будут удалены без возможности вернуть.',
        ok: 'Удалить вкладку',
        danger: true,
      });
      if (!ok) return;
      btn.disabled = true;
      try {
        await api(`/projects/${projectId}/tools/${key}`, { method: 'DELETE' });
        dialog.querySelector(`[data-tool-row="${CSS.escape(key)}"]`)?.remove();
        document.querySelectorAll(`[data-tool-tab="${CSS.escape(key)}"]`).forEach((a) => a.remove());
        const empty = dialog.querySelector('[data-tools-empty]');
        if (empty && !dialog.querySelector('[data-tool-row]')) empty.hidden = false;
        if (document.querySelector(`main[data-tool-page="${CSS.escape(key)}"]`)) {
          flash(`Вкладка «${title}» удалена.`);
          location.assign(`${config.home}project/${projectId}/`);
        } else {
          toast(`Вкладка «${title}» удалена.`);
        }
      } catch (err) {
        btn.disabled = false;
        toast(err.message, 'error');
      }
    });
  });
}

const TOOL_TYPES = [
  { id: 'wall', label: 'Стена', icon: 'reference', placeholder: 'Например: Идеи', desc: 'Карточки со своими полями, фильтрами, группировкой и таблицей.' },
  { id: 'goal-path', label: 'Путь к цели', icon: 'checks', placeholder: 'Например: Запуск', desc: 'Цели, этапы, шаги с календарём, статистика и заметки.' },
  { id: 'workouts', label: 'Трекер тренировок', icon: 'timer', placeholder: 'Например: Тренировки', desc: 'Шаблоны и смешанные тренировки, запись с телефона, графики прогресса и замеры тела.' },
];

function openAddTabDialog(projectId) {
  const { dialog, form, body, foot } = customDialog('Новая вкладка');
  dialog.classList.add('add-tab');

  let type = TOOL_TYPES[0];
  let chosenIcon = type.icon;
  let iconTouched = false;

  const typeWrap = el('div', 'add-tab__field');
  typeWrap.append(el('span', 'field__label', 'Тип вкладки'));
  const typeBtns = el('div', 'add-tab__types');
  typeBtns.setAttribute('role', 'radiogroup');
  typeBtns.setAttribute('aria-label', 'Тип вкладки');
  const desc = el('p', 'field__hint add-tab__desc', type.desc);

  const titleWrap = el('label', 'field');
  titleWrap.append(el('span', 'field__label', 'Название вкладки'));
  const titleInput = el('input', 'input');
  titleInput.type = 'text';
  titleInput.maxLength = 30;
  titleInput.autocomplete = 'off';
  titleInput.placeholder = type.placeholder;
  titleWrap.append(titleInput);

  const iconWrap = el('div', 'add-tab__field');
  iconWrap.append(el('span', 'field__label', 'Значок'));
  let picker = iconPicker(chosenIcon, (name) => {
    chosenIcon = name;
    iconTouched = true;
  }, 'Значок вкладки');
  iconWrap.append(picker);

  const syncIcon = () => {
    const next = iconPicker(chosenIcon, (name) => {
      chosenIcon = name;
      iconTouched = true;
    }, 'Значок вкладки');
    picker.replaceWith(next);
    picker = next;
  };

  const buttons = TOOL_TYPES.map((t) => {
    const b = el('button', 'add-tab__type');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(t.id === type.id));
    b.append(icon(t.icon, 'icon--sm'), el('span', '', t.label));
    b.addEventListener('click', () => {
      type = t;
      buttons.forEach((x, idx) => x.setAttribute('aria-checked', String(TOOL_TYPES[idx].id === t.id)));
      desc.textContent = t.desc;
      titleInput.placeholder = t.placeholder;
      if (!iconTouched) {
        chosenIcon = t.icon;
        syncIcon();
      }
    });
    typeBtns.append(b);
    return b;
  });
  typeWrap.append(typeBtns, desc);

  body.append(typeWrap, titleWrap, iconWrap);

  const cancel = button('Отменить');
  const submit = button('Добавить', 'primary', 'submit');
  cancel.addEventListener('click', () => dialog.close());
  foot.append(cancel, submit);

  let busy = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    submit.disabled = true;
    try {
      const res = await api(`/projects/${projectId}/tools`, {
        method: 'POST',
        body: { type: type.id, title: titleInput.value.trim(), icon: chosenIcon },
      });
      dialog.close();
      flash(`Вкладка «${res.title}» добавлена.`);
      location.assign(res.url);
    } catch (err) {
      busy = false;
      submit.disabled = false;
      toast(err.message, 'error');
    }
  });

  dialog.showModal();
  titleInput.focus();
}

function showBlock(key, on) {
  document.querySelectorAll(`[data-side-block="${key}"]`).forEach((b) => { b.hidden = !on; });
  document.dispatchEvent(new CustomEvent('office:side-blocks', { detail: { key, on } }));
}

// Значок «i»: пояснение по наведению, фокусу и нажатию (на телефоне — нажатие). Esc сначала прячет пояснение, окно остаётся.
function initTips(root) {
  const tips = [...root.querySelectorAll('.itip')];
  const hide = (tip) => {
    delete tip.dataset.open;
    tip.querySelector('.itip__b').setAttribute('aria-expanded', 'false');
  };
  const show = (tip) => {
    tips.forEach((t) => { if (t !== tip) hide(t); });
    const body = tip.querySelector('.itip__t');
    tip.dataset.open = '';
    tip.querySelector('.itip__b').setAttribute('aria-expanded', 'true');
    const r = tip.getBoundingClientRect();
    const w = body.offsetWidth;
    body.style.left = `${Math.max(12, Math.min(r.left, window.innerWidth - w - 12))}px`;
    body.style.top = `${r.bottom + 6}px`;
  };
  tips.forEach((tip) => {
    const btn = tip.querySelector('.itip__b');
    btn.addEventListener('mouseenter', () => show(tip));
    btn.addEventListener('mouseleave', () => { if (document.activeElement !== btn) hide(tip); });
    btn.addEventListener('focus', () => show(tip));
    btn.addEventListener('blur', () => hide(tip));
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      if (tip.hasAttribute('data-open') && document.activeElement !== btn) hide(tip); else show(tip);
    });
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && tip.hasAttribute('data-open')) { e.preventDefault(); e.stopPropagation(); hide(tip); }
    });
  });
  root.addEventListener('click', (e) => { if (!e.target.closest('.itip')) tips.forEach(hide); });
  root.addEventListener('scroll', () => tips.forEach(hide), true);
}
