import { el, icon } from '../text.js';
import { parseNumber } from './wall-lib.js';

// Правка и создание карточки на месте: карточка раскрывается на всю ширину ряда, рамка акцентом. Значения уходят на сервер как есть
// (длинный текст — HTML редактора, сервер очищает его сам); подписи, названия значений и текст вводятся только через textContent и value.

const dot = (color) => {
  const d = el('span', 'wl-dot');
  d.dataset.c = color;
  return d;
};

function pills(field, selected, multi) {
  const box = el('div', 'wl-opts');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', field.name);
  const picked = new Set(selected);
  const buttons = field.options.map((o) => {
    const b = el('button', 'ps-segb wl-opt');
    b.type = 'button';
    if (field.type === 'select') b.append(dot(o.color));
    b.append(document.createTextNode(o.name));
    b.setAttribute('aria-pressed', String(picked.has(o.id)));
    b.addEventListener('click', () => {
      if (picked.has(o.id)) picked.delete(o.id);
      else {
        if (!multi) picked.clear();
        picked.add(o.id);
      }
      buttons.forEach((x, i) => x.setAttribute('aria-pressed', String(picked.has(field.options[i].id))));
    });
    return b;
  });
  box.append(...buttons);
  if (!field.options.length) box.append(el('span', 'gz-m', 'В списке поля пока нет значений.'));
  return { node: box, get: () => (multi ? ([...picked].length ? field.options.map((o) => o.id).filter((id) => picked.has(id)) : null) : ([...picked][0] ?? null)) };
}

function control(field, card, limits, form, editors) {
  const v = card?.values?.[field.id];
  const input = (value, max, attrs = {}) => {
    const i = el('input', 'input');
    i.type = 'text';
    i.autocomplete = 'off';
    i.maxLength = max;
    i.value = value ?? '';
    Object.assign(i, attrs);
    return i;
  };
  switch (field.type) {
    case 'text': {
      const i = input(v, limits.text);
      return { node: i, get: () => i.value.trim() || null };
    }
    case 'link': {
      const i = input(v, 500, { placeholder: 'https://' });
      i.inputMode = 'url';
      return { node: i, get: () => i.value.trim() || null };
    }
    case 'date': {
      const i = input(v, 10);
      i.type = 'date';
      i.min = '1900-01-01';
      i.max = '2100-12-31';
      return { node: i, get: () => i.value || null };
    }
    case 'number': {
      const i = input(v === undefined ? '' : String(v).replace('.', ','), 18);
      i.inputMode = 'decimal';
      return {
        node: i,
        get: () => {
          const t = i.value.trim();
          if (!t) return null;
          const n = parseNumber(t);
          if (n === null) throw new Error(`Поле «${field.name}»: число — до 12 знаков целой части и до 4 после запятой.`);
          return n;
        },
      };
    }
    case 'check': {
      let on = v === true;
      const b = el('button', 'wl-sw');
      b.type = 'button';
      b.setAttribute('role', 'switch');
      const paint = () => {
        b.setAttribute('aria-checked', String(on));
        b.replaceChildren(el('i'), document.createTextNode(on ? 'Да' : 'Нет'));
      };
      b.addEventListener('click', () => {
        on = !on;
        paint();
      });
      paint();
      return { node: b, get: () => on };
    }
    case 'select': return pills(field, typeof v === 'string' ? [v] : [], false);
    case 'tags': return pills(field, Array.isArray(v) ? v : [], true);
    case 'prompt': {
      const a = el('textarea', 'input wl-prompt-in');
      a.rows = 6;
      a.maxLength = limits.prompt ?? 20000;
      a.placeholder = 'Текст промта';
      a.value = typeof v === 'string' ? v : '';
      return {
        node: a,
        get: () => {
          const t = a.value.replace(/\r\n?/g, '\n');
          return t.trim() ? t : null;
        },
      };
    }
    default: {
      const wrap = el('div', 'gn-ed wl-ed');
      const bar = el('div', 'gn-ed__tb wl-ed__bar');
      bar.setAttribute('role', 'toolbar');
      bar.setAttribute('aria-label', `Форматирование: ${field.name}`);
      const body = el('div', 'gn-ed__b wl-ed__body', 'Загружаю редактор…');
      wrap.append(bar, body);
      const slot = { ed: null, failed: false };
      editors.push(slot);
      import('../editor/editor.js')
        .then((m) => {
          if (!wrap.isConnected && !form.isConnected) return;
          body.replaceChildren();
          body.classList.remove('gn-ed__b');
          slot.ed = m.mountEditor(body, { light: true, prompt: true, toolbarHost: bar, html: v ?? '', label: field.name, onSubmit: () => form.requestSubmit() });
          wrap.classList.add('is-live');
        })
        .catch(() => {
          slot.failed = true;
          body.replaceChildren(el('p', 'form-msg', 'Редактор не загрузился. Обнови страницу.'));
        });
      return {
        node: wrap,
        get: () => {
          if (slot.failed) throw new Error('Редактор не загрузился: сохранить нельзя. Обнови страницу.');
          if (!slot.ed) return v ?? null;
          return slot.ed.isEmpty() ? null : slot.ed.html();
        },
      };
    }
  }
}

// opts: card (null — новая), fields, limits, save({ title, values, fav, pin }) → Promise (бросает ошибку с message), cancel(), remove() → Promise (только у существующей).
export function editForm({ card, fields, limits, save, cancel, remove }) {
  const art = el('article', 'wl-card wl-card--edit');
  if (card) art.dataset.id = card.id;
  const form = el('form', 'wl-edit');
  form.noValidate = true;
  form.setAttribute('aria-label', card ? `Правка карточки «${card.title}»` : 'Новая карточка');
  art.append(form);
  const head = el('div', 'wl-edit__top');
  head.append(el('h3', 'wl-edit__h', card ? 'Правка карточки' : 'Новая карточка'));
  form.append(head);
  const editors = [];
  // Избранное и закреп: те же признаки, что на карточке; уходят на сервер вместе с остальным при «Сохранить».
  const flags = { fav: Boolean(card?.fav), pin: Boolean(card?.pin) };
  const flagBtn = (key, name, label, hint) => {
    const b = el('button', `wl-ib wl-flag wl-flag--${key}`);
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.title = hint;
    b.append(icon(name, 'icon--sm'));
    const paint = () => b.setAttribute('aria-pressed', String(flags[key]));
    b.addEventListener('click', () => {
      flags[key] = !flags[key];
      paint();
    });
    paint();
    return b;
  };
  const lead = el('div', 'wl-edit__lead');
  lead.append(head.firstChild, flagBtn('fav', 'star', 'Избранное', 'Избранное: карточка выделяется и попадает в фильтр «Избранные»'), flagBtn('pin', 'pin', 'Закрепить наверху списка', 'Закрепить: карточка всегда будет сверху списка'));
  head.prepend(lead);

  const labelled = (text, node, group = false) => {
    const f = el(group ? 'div' : 'label', 'field');
    if (group) {
      f.setAttribute('role', 'group');
      f.setAttribute('aria-label', text);
      f.append(el('span', 'field__label', text), node);
    } else {
      f.append(el('span', 'field__label', text), node);
    }
    return f;
  };

  const title = el('input', 'input');
  title.type = 'text';
  title.autocomplete = 'off';
  title.maxLength = limits.title;
  title.value = card?.title ?? '';
  title.required = true;
  form.append(labelled('Название', title));

  const getters = [];
  for (const f of fields) {
    const c = control(f, card, limits, form, editors);
    getters.push([f, c.get]);
    form.append(labelled(f.name, c.node, ['select', 'tags', 'check', 'long'].includes(f.type)));
  }

  const msg = el('p', 'form-msg');
  msg.setAttribute('role', 'alert');
  msg.hidden = true;
  const say = (text) => {
    msg.textContent = text;
    msg.hidden = text === '';
  };
  const mkSave = () => {
    const b = el('button', 'btn btn--primary wl-edit__btn', 'Сохранить');
    b.type = 'submit';
    return b;
  };
  const mkAbort = () => {
    const b = el('button', 'btn btn--soft wl-edit__btn', 'Отмена');
    b.type = 'button';
    b.addEventListener('click', cancel);
    return b;
  };
  const topActs = el('div', 'wl-edit__ta');
  topActs.append(mkSave(), mkAbort());
  head.append(topActs);
  const acts = el('div', 'wl-edit__a');
  acts.append(mkSave(), mkAbort());
  let del = null;
  if (remove) {
    del = el('button', 'btn btn--ghost wl-edit__del', 'Удалить');
    del.type = 'button';
    del.prepend(icon('trash', 'icon--sm'));
    acts.append(del);
  }
  form.append(msg, acts);

  const busy = (on) => form.querySelectorAll('button').forEach((b) => { b.disabled = on; });
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented) {
      e.stopPropagation();
      cancel();
    }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    say('');
    const name = title.value.replace(/\s+/g, ' ').trim();
    if (!name) {
      say('Напиши название карточки.');
      title.focus();
      return;
    }
    const values = {};
    try {
      for (const [f, get] of getters) values[f.id] = get();
    } catch (err) {
      say(err.message);
      return;
    }
    busy(true);
    try {
      await save({ title: name, values, fav: flags.fav, pin: flags.pin });
    } catch (err) {
      busy(false);
      say(err.message || 'Не удалось сохранить. Попробуй ещё раз.');
    }
  });

  if (del) {
    del.addEventListener('click', () => {
      const ask = el('div', 'wl-confirm');
      ask.setAttribute('role', 'alert');
      ask.append(el('span', '', `Удалить карточку «${card.title}»? Вернуть нельзя.`));
      const yes = el('button', 'btn btn--danger btn--sm', 'Удалить');
      yes.type = 'button';
      const no = el('button', 'btn btn--soft btn--sm', 'Отмена');
      no.type = 'button';
      ask.append(yes, no);
      acts.hidden = true;
      topActs.hidden = true;
      form.append(ask);
      yes.focus();
      no.addEventListener('click', () => {
        ask.remove();
        acts.hidden = false;
        topActs.hidden = false;
        del.focus();
      });
      yes.addEventListener('click', async () => {
        busy(true);
        try {
          await remove();
        } catch (err) {
          busy(false);
          ask.remove();
          acts.hidden = false;
          say(err.message || 'Не удалось удалить. Попробуй ещё раз.');
        }
      });
    });
  }

  return {
    root: art,
    focus: () => title.focus(),
    destroy: () => editors.forEach((s) => s.ed?.destroy()),
  };
}
