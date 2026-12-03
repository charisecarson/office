import { el, when } from '../text.js';
import { linkEl } from '../tool-link.js';

// Тестовая страница-пустышка (только при OFFICE_DEV_TOOLS): образец скрипта страницы-инструмента.
// Строки — из значений row.<id>.title (приходят импортом); отметка row.<id>.done ('1' или нет поля), заметка row.<id>.note и
// необязательная ссылка row.<id>.link (название становится ссылкой через помощник tool-link.js).
const ROW = /^row\.([a-z0-9-]{1,40})\.title$/;

export function init(tool) {
  const tbody = tool.main.querySelector('[data-sample-rows]');
  const empty = tool.main.querySelector('[data-sample-empty]');
  if (!tbody) return;

  const changed = (id) => {
    const metas = ['title', 'done', 'note'].map((f) => tool.meta[`row.${id}.${f}`]).filter((m) => m?.at);
    metas.sort((a, b) => (a.at < b.at ? 1 : -1));
    return metas[0] ? `${when(metas[0].at)}${metas[0].by ? ` · ${metas[0].by}` : ''}` : '';
  };

  const row = (id) => {
    const tr = el('tr');
    tr.dataset.row = id;
    const ckCell = el('td', 'tool-grid__ck');
    const box = el('input', 'check');
    box.type = 'checkbox';
    box.checked = tool.get(`row.${id}.done`) === '1';
    box.setAttribute('aria-label', `Готово: ${tool.get(`row.${id}.title`)}`);
    box.addEventListener('change', () => tool.set(`row.${id}.done`, box.checked ? '1' : null, { now: true }));
    ckCell.append(box);

    const title = el('td', 'tool-grid__t');
    title.append(linkEl(tool.get(`row.${id}.title`), tool.get(`row.${id}.link`)));

    const noteCell = el('td');
    const note = el('input', 'input input--cell');
    note.type = 'text';
    note.maxLength = 2000;
    note.value = tool.get(`row.${id}.note`) ?? '';
    note.setAttribute('aria-label', `Заметка: ${tool.get(`row.${id}.title`)}`);
    note.addEventListener('input', () => tool.set(`row.${id}.note`, note.value === '' ? null : note.value));
    note.addEventListener('blur', () => tool.flush());
    noteCell.append(note);

    tr.append(ckCell, title, noteCell, el('td', 'tool-grid__m', changed(id)));
    return tr;
  };

  const ids = () => Object.keys(tool.values).map((k) => ROW.exec(k)?.[1]).filter(Boolean);

  const render = () => {
    const list = ids();
    tbody.replaceChildren(...list.map(row));
    empty.hidden = list.length > 0;
    tool.main.querySelector('[data-sample-table]').hidden = list.length === 0;
  };

  // После записи меняются только отметка времени и галочка (поле заметки не перерисовывается, пока в нём курсор);
  // после импорта (keys === null) строки рисуются заново.
  tool.onChange((keys) => {
    if (!keys) {
      render();
      return;
    }
    new Set(keys.map((k) => k.split('.')[1])).forEach((id) => {
      const tr = tbody.querySelector(`tr[data-row="${CSS.escape(id)}"]`);
      if (!tr) return;
      tr.querySelector('.check').checked = tool.get(`row.${id}.done`) === '1';
      const note = tr.querySelector('.input--cell');
      if (document.activeElement !== note) note.value = tool.get(`row.${id}.note`) ?? '';
      tr.querySelector('.tool-grid__m').textContent = changed(id);
    });
  });

  render();
}
