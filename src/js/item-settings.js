import { api, config } from './api.js';
import { toast, flash } from './toast.js';
import { customDialog, confirmDialog, inputDialog, button } from './dialog.js';
import { el, icon } from './text.js';
import { iconPicker } from './tools/tool-icon.js';
import { parseGoogleUrl, googleKindMeta } from './google-url.js';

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
        const orow = dialog.querySelector(`[data-order-row="${CSS.escape(key)}"]`);
        if (orow) {
          if (res.enabled) orow.removeAttribute('data-order-hidden');
          else orow.setAttribute('data-order-hidden', '1');
        }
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
        if (key === 'files') {
          document.querySelectorAll('[data-main-tab="files"]').forEach((a) => { a.hidden = !on; });
          const orow = dialog.querySelector('[data-order-row="files"]');
          if (orow) {
            if (on) orow.removeAttribute('data-order-hidden');
            else orow.setAttribute('data-order-hidden', '1');
          }
        }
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
        dialog.querySelector(`[data-order-row="${CSS.escape('tool:' + key)}"]`)?.remove();
        syncOrderButtons();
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

  // Переименование основных вкладок проекта («Задачи», «Канбан», «Информация», «Файлы»).
  dialog.querySelectorAll('[data-rename-tab]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const key = btn.dataset.renameTab;
      const def = btn.dataset.tabDefault || '';
      const current = btn.dataset.tabCurrent || def;
      const next = await inputDialog({
        title: 'Переименовать вкладку',
        label: `Название (пустое вернёт «${def}»)`,
        value: current,
        ok: 'Сохранить',
        placeholder: def,
        maxLength: 30,
      });
      if (next === null) return;
      const trimmed = next.trim();
      btn.disabled = true;
      try {
        const res = await api(`/projects/${projectId}/tabs-prefs`, {
          method: 'PATCH',
          body: { names: { [key]: trimmed } },
        });
        const title = res.names?.[key] || def;
        btn.dataset.tabCurrent = title;
        btn.setAttribute('aria-label', `Переименовать вкладку «${title}»`);
        const lbl = dialog.querySelector(`[data-tab-label="${CSS.escape(key)}"]`);
        if (lbl) lbl.textContent = title;
        const ck = dialog.querySelector(`[data-tab-key="${CSS.escape(key)}"]`);
        if (ck) ck.dataset.tabTitle = title;
        const olbl = dialog.querySelector(`[data-order-label="${CSS.escape(key)}"]`);
        if (olbl) olbl.textContent = title;
        document.querySelectorAll(`[data-main-tab="${CSS.escape(key)}"] > span`).forEach((sp) => {
          sp.textContent = title;
        });
        toast(trimmed ? `Вкладка переименована в «${title}».` : `Возвращено название «${title}».`);
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });
  });

  // Порядок вкладок проекта: перестановка стрелками с мгновенным сохранением и обновлением шапки.
  const orderList = dialog.querySelector('[data-tab-order-list]');
  function syncOrderButtons() {
    if (!orderList) return;
    const rows = [...orderList.querySelectorAll('[data-order-row]')];
    rows.forEach((row, idx) => {
      const up = row.querySelector('[data-tab-move="-1"]');
      const down = row.querySelector('[data-tab-move="1"]');
      if (up) up.disabled = idx === 0;
      if (down) down.disabled = idx === rows.length - 1;
    });
  }
  function applyTabOrderDom(order) {
    const nav = document.querySelector('.navg__t');
    if (!nav) return;
    const addBtn = nav.querySelector('.navg__add');
    const byKey = new Map();
    nav.querySelectorAll('[data-tab-order-key]').forEach((a) => {
      byKey.set(a.dataset.tabOrderKey, a);
    });
    order.forEach((k) => {
      const a = byKey.get(k);
      if (!a) return;
      if (addBtn) nav.insertBefore(a, addBtn);
      else nav.append(a);
    });
  }
  syncOrderButtons();
  let orderBusy = false;
  orderList?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-tab-move]');
    if (!btn || btn.disabled || orderBusy) return;
    const row = btn.closest('[data-order-row]');
    if (!row) return;
    const dir = Number(btn.dataset.tabMove);
    const sibling = dir < 0 ? row.previousElementSibling : row.nextElementSibling;
    if (!sibling) return;
    if (dir < 0) orderList.insertBefore(row, sibling);
    else orderList.insertBefore(sibling, row);
    syncOrderButtons();
    const order = [...orderList.querySelectorAll('[data-order-row]')].map((r) => r.dataset.orderRow);
    applyTabOrderDom(order);
    orderBusy = true;
    try {
      await api(`/projects/${projectId}/tabs-prefs`, {
        method: 'PATCH',
        body: { order },
      });
    } catch (err) {
      // Откатываем DOM при ошибке.
      if (dir < 0) orderList.insertBefore(sibling, row);
      else orderList.insertBefore(row, sibling);
      syncOrderButtons();
      applyTabOrderDom([...orderList.querySelectorAll('[data-order-row]')].map((r) => r.dataset.orderRow));
      toast(err.message, 'error');
    } finally {
      orderBusy = false;
    }
  });
}

const TOOL_TYPES = [
  { id: 'wall', label: 'Стена', icon: 'reference', placeholder: 'Например: Идеи', desc: 'Карточки со своими полями, фильтрами, группировкой и таблицей.' },
  { id: 'goal-path', label: 'Путь к цели', icon: 'checks', placeholder: 'Например: Запуск', desc: 'Цели, этапы, шаги с календарём, статистика и заметки.' },
  { id: 'workouts', label: 'Трекер тренировок', icon: 'timer', placeholder: 'Например: Тренировки', desc: 'Шаблоны и смешанные тренировки, запись с телефона, графики прогресса и замеры тела.' },
  { id: 'promo', label: 'Маркетинг', icon: 'chart', placeholder: 'Например: Маркетинг', desc: 'Задачи дня, площадки и календарь контента, лиды, практика продаж, аналитика и итоги недели.' },
  { id: 'concepts', label: 'Промты и концепты', icon: 'prompt', placeholder: 'Например: Промты и концепты', desc: 'Общие промпты, каталог типажей с брифами и референсами, вложенные концепты со статусами и статистикой.' },
  { id: 'google', label: 'Из Google', icon: 'doc', placeholder: 'Например: Медиаплан', desc: 'Google Документ, Таблица или Презентация во всю рабочую область вкладки.' },
  { id: 'html', label: 'Из кода страницы', icon: 'code', placeholder: 'Например: Дашборд', desc: 'Полный HTML + CSS + JS или .html-файл до 3 МБ в изолированной песочнице с опциональным сохранением состояния.' },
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

  // Дополнительные поля для «Из Google» и «Из кода страницы»
  const googleWrap = el('label', 'field');
  googleWrap.hidden = true;
  googleWrap.append(el('span', 'field__label', 'Ссылка Google (docs.google.com)'));
  const googleInput = el('input', 'input');
  googleInput.type = 'url';
  googleInput.maxLength = 2000;
  googleInput.placeholder = 'https://docs.google.com/spreadsheets/d/...';
  const googleHint = el('p', 'field__hint', 'Можно вставить сейчас или позже на самой вкладке.');
  googleInput.addEventListener('input', () => {
    const val = googleInput.value.trim();
    if (!val) {
      googleHint.textContent = 'Можно вставить сейчас или позже на самой вкладке.';
      return;
    }
    const p = parseGoogleUrl(val);
    googleHint.textContent = p
      ? `Распознано: ${googleKindMeta(p.kind).label}.`
      : 'Нужна ссылка вида https://docs.google.com/document/d/… или /spreadsheets/d/…';
  });
  googleWrap.append(googleInput, googleHint);

  const htmlWrap = el('div', 'add-tab__html');
  htmlWrap.hidden = true;
  const htmlFileRow = el('div', 'hpage-dlg__file');
  const htmlUploadBtn = button('Загрузить .html файл', 'raised');
  const htmlFileInput = el('input');
  htmlFileInput.type = 'file';
  htmlFileInput.accept = '.html,.htm,text/html';
  htmlFileInput.hidden = true;
  const htmlFileMeta = el('span', 'field__hint', 'Или вставь код ниже (до 3 МБ)');
  htmlFileRow.append(htmlUploadBtn, htmlFileInput, htmlFileMeta);

  const htmlField = el('label', 'field');
  htmlField.append(el('span', 'field__label', 'Код страницы (HTML + CSS + JS)'));
  const htmlArea = el('textarea', 'input hpage-dlg__code');
  htmlArea.rows = 6;
  htmlArea.spellcheck = false;
  htmlArea.placeholder = '<!doctype html>… (можно оставить пустым и добавить позже)';
  htmlField.append(htmlArea);

  let htmlFilename = '';
  htmlUploadBtn.addEventListener('click', () => htmlFileInput.click());
  htmlFileInput.addEventListener('change', async () => {
    const [file] = htmlFileInput.files;
    if (!file) return;
    if (file.size > 3145728) {
      toast('Файл больше 3 МБ.', 'error');
      htmlFileInput.value = '';
      return;
    }
    try {
      htmlArea.value = await file.text();
      htmlFilename = file.name;
      htmlFileMeta.textContent = `Файл: ${file.name}`;
      if (!titleInput.value.trim()) {
        titleInput.value = file.name.replace(/\.html?$/i, '').slice(0, 30);
      }
    } catch {
      toast('Не удалось прочитать файл.', 'error');
    }
  });

  const persistRow = el('label', 'check-row');
  const persistBox = el('input');
  persistBox.type = 'checkbox';
  persistRow.append(persistBox, el('span', '', 'Сохранять состояние страницы в БД проекта (window.officeState)'));
  htmlWrap.append(htmlFileRow, htmlField, persistRow);

  const syncSourceFields = () => {
    googleWrap.hidden = type.id !== 'google';
    htmlWrap.hidden = type.id !== 'html';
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
      syncSourceFields();
    });
    typeBtns.append(b);
    return b;
  });
  typeWrap.append(typeBtns, desc);

  body.append(typeWrap, titleWrap, googleWrap, htmlWrap, iconWrap);

  const cancel = button('Отменить');
  const submit = button('Добавить', 'primary', 'submit');
  cancel.addEventListener('click', () => dialog.close());
  foot.append(cancel, submit);

  let busy = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const payload = { type: type.id, title: titleInput.value.trim(), icon: chosenIcon };
    if (type.id === 'google') {
      const rawUrl = googleInput.value.trim();
      if (rawUrl && !parseGoogleUrl(rawUrl)) {
        toast('Вставь корректную ссылку docs.google.com.', 'error');
        googleInput.focus();
        return;
      }
      if (rawUrl) payload.url = rawUrl;
    } else if (type.id === 'html') {
      if (htmlArea.value.length > 3145728) {
        toast('Код страницы больше 3 МБ.', 'error');
        return;
      }
      if (htmlArea.value) payload.html = htmlArea.value;
      if (htmlFilename) payload.filename = htmlFilename;
      payload.persist = persistBox.checked;
    }
    busy = true;
    submit.disabled = true;
    try {
      const res = await api(`/projects/${projectId}/tools`, {
        method: 'POST',
        body: payload,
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
