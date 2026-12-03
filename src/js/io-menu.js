import { openMenu } from './action-menu.js';
import { importGuide } from './import-guide.js';
import { runGuide } from './import-guide-ui.js';

// Меню «Импорт и экспорт»: единый источник подписей, значков и порядка пунктов для всех страниц. Страницы отличаются только набором
// пунктов (ioItems принимает, что у страницы есть); название, значок и место одинакового пункта везде одни.
export const IO_LABEL = 'Импорт и экспорт';

// about — что делает пункт; показывается в раскрывающемся пояснении «Подробнее».
const ITEM = {
  copyProject: { icon: 'copy', label: 'Скопировать проект', about: 'направления с задачами и подзадачами, посты и заметки. Без статусов, меток, чек-листов и карточек «Информации».' },
  copyProjectAll: { icon: 'copy', label: 'Скопировать все данные проекта', about: 'то же, что в «Скопировать проект», плюс статусы, метки, чек-листы и карточки «Информации». Данных «Пути к цели» и «Стены» нет в обоих вариантах.' },
  copyTask: { icon: 'copy', label: 'Скопировать данные задачи', about: 'задача с подзадачами, статусами, метками, чек-листами и постами.' },
  copyDirection: { icon: 'copy', label: 'Скопировать направление', about: 'задачи и подзадачи направления, посты и заметки. Без статусов, меток и чек-листов.' },
  copyDirectionAll: { icon: 'copy', label: 'Скопировать все данные направления', about: 'то же плюс статусы, метки и чек-листы.' },
  copyAll: { icon: 'copy', label: 'Скопировать все данные', about: 'все данные этой страницы одним текстом.' },
  prompt: { icon: 'prompt', label: 'Скопировать промпт для ИИ', about: 'инструкция для ИИ с описанием формата файла. Вставь её в чат и приложи свои материалы.' },
  sample: { icon: 'download', label: 'Скачать образец структуры', about: 'файл-пример того, как должны выглядеть данные для вставки.' },
  paste: { icon: 'paste', label: 'Вставить данные из чата с ИИ', about: 'добавляет в офис данные, которые ИИ подготовил по образцу. Сначала будет предпросмотр, существующее не пропадёт.' },
  more: { icon: 'info', label: 'Подробнее' },
};

/**
 * Пункты меню по порядку: вставка (paste), линия, копирование данных (copy: [[ключ, действие]…]), промпт и образец
 * (guide: { kind, fields }, если у вида есть образец), линия, раскрывающееся «Подробнее».
 */
export function ioItems({ copy = [], guide = null, paste }) {
  const items = [{ ...ITEM.paste, run: paste }, '-', ...copy.map(([key, run]) => ({ ...ITEM[key], run }))];
  const keys = ['paste', ...copy.map(([key]) => key)];
  if (guide && importGuide(guide.kind, { fields: guide.fields?.() })) {
    items.push({ ...ITEM.prompt, run: () => runGuide('copy', guide.kind, guide.fields) });
    items.push({ ...ITEM.sample, run: () => runGuide('sample', guide.kind, guide.fields) });
    keys.push('prompt', 'sample');
  }
  items.push('-', { ...ITEM.more, more: keys.map((k) => [ITEM[k].label, ITEM[k].about]) });
  return items;
}

// Меню открывает кнопка «Импорт и экспорт» (office_io_button) в строке под вкладками; items — функция: список строится при нажатии.
export function openIo(opener, items) {
  openMenu(opener, items(), { label: IO_LABEL, cls: 'amenu--io' });
}

export function bindIo(button, items) {
  button.addEventListener('click', () => openIo(button, items));
}
