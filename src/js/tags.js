import { api, config } from './api.js';
import { toast } from './toast.js';
import { icon } from './text.js';
import { confirmDialog } from './dialog.js';
import { applyTags } from './cards.js';

const ICONS = ['database', 'link', 'user', 'prompt', 'tag', 'file', 'file-text', 'image', 'note', 'pin', 'flag', 'home', 'projects', 'reference', 'settings'];
const NAMES = {
  database: 'База', link: 'Ссылка', user: 'Человек', prompt: 'Промт', tag: 'Тег', file: 'Файл', 'file-text': 'Документ', image: 'Картинка',
  note: 'Пост', pin: 'Булавка', flag: 'Флажок', home: 'Дом', projects: 'Проекты', reference: 'Книга', settings: 'Шестерёнка',
};

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function picker(current, onPick) {
  const box = el('div', 'icons-pick');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Значок тега');
  ICONS.forEach((name) => {
    const b = el('button', 'icon-btn icon-btn--sm');
    b.type = 'button';
    b.setAttribute('aria-pressed', String(name === current));
    b.setAttribute('aria-label', NAMES[name]);
    b.title = NAMES[name];
    b.append(icon(name, 'icon--sm'));
    b.addEventListener('click', () => {
      box.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      onPick(name);
    });
    box.append(b);
  });
  return box;
}

// Настройки: теги карточек. Встроенные переименовываются и меняют значок, свои ещё и удаляются.
export function initTags() {
  const host = document.querySelector('[data-tags]');
  if (!host) return;
  let tags = (config.tags ?? []).map((t) => ({ ...t }));
  const rows = el('div', 'tagset');
  const add = el('form', 'tagadd');
  host.append(rows, add);

  const save = async (next, message) => {
    try {
      tags = await api('/card-tags', { method: 'PUT', body: { tags: next.map(({ slug, label, icon: i }) => ({ slug, label, icon: i })) } });
      applyTags(tags);
      if (message) toast(message);
    } catch (err) {
      toast(err.message, 'error');
    }
    render();
  };

  function render() {
    rows.replaceChildren();
    tags.forEach((tag) => {
      const row = el('div', 'tagrow');
      const mark = el('button', 'icon-btn icon-btn--sm');
      mark.type = 'button';
      mark.setAttribute('aria-label', `Сменить значок тега «${tag.label}»`);
      mark.append(icon(tag.icon));
      const input = el('input', 'row__input');
      input.type = 'text';
      input.value = tag.label;
      input.maxLength = 30;
      input.setAttribute('aria-label', 'Название тега');
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') input.blur();
        if (e.key === 'Escape') { input.value = tag.label; input.blur(); }
      });
      input.addEventListener('change', () => {
        const label = input.value.trim();
        if (!label || label === tag.label) { input.value = tag.label; return; }
        save(tags.map((t) => (t === tag ? { ...t, label } : t)), 'Тег переименован');
      });
      const note = el('span', 'row__meta', tag.builtin ? 'встроенный' : '');
      row.append(mark, input, note);
      if (!tag.builtin) {
        const del = el('button', 'icon-btn icon-btn--sm');
        del.type = 'button';
        del.setAttribute('aria-label', `Удалить тег «${tag.label}»`);
        del.title = 'Удалить тег';
        del.append(icon('trash', 'icon--sm'));
        del.addEventListener('click', async () => {
          const ok = await confirmDialog({ title: `Удалить тег «${tag.label}»?`, text: 'Карточки с этим тегом станут «Данными».', ok: 'Удалить', danger: true });
          if (ok) save(tags.filter((t) => t !== tag), 'Тег удалён');
        });
        row.append(del);
      }
      const choose = picker(tag.icon, (name) => {
        save(tags.map((t) => (t === tag ? { ...t, icon: name } : t)));
      });
      choose.hidden = true;
      mark.addEventListener('click', () => { choose.hidden = !choose.hidden; });
      const wrap = el('div', 'tagrow-wrap');
      wrap.append(row, choose);
      rows.append(wrap);
    });
  }

  let newIcon = 'tag';
  const name = el('input', 'input');
  name.type = 'text';
  name.maxLength = 30;
  name.placeholder = 'Новый тег';
  name.setAttribute('aria-label', 'Название нового тега');
  const submit = el('button', 'btn btn--soft', 'Добавить');
  submit.type = 'submit';
  const line = el('div', 'tagadd__line');
  line.append(name, submit);
  add.append(line, picker(newIcon, (n) => { newIcon = n; }));
  add.addEventListener('submit', async (e) => {
    e.preventDefault();
    const label = name.value.trim();
    if (!label) return;
    await save([...tags, { slug: '', label, icon: newIcon }], 'Тег добавлен');
    name.value = '';
  });

  render();
}
