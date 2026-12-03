import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ioItems } from '../src/js/io-menu.js';
import { projectIoItems, taskIoItems } from '../src/js/markdown/exchange.js';

const view = (items) => items.map((i) => (i === '-' ? '-' : `${i.icon}|${i.label}`));

const COPY = 'prompt|Скопировать промпт для ИИ';
const SAMPLE = 'download|Скачать образец структуры';
const PASTE = 'paste|Вставить данные из чата с ИИ';
const MORE = 'info|Подробнее';

test('меню проекта: два копирования, промпт, образец, линия, вставка', () => {
  assert.deepEqual(view(projectIoItems(1)), [PASTE, '-', 'copy|Скопировать проект', 'copy|Скопировать все данные проекта', COPY, SAMPLE, '-', MORE]);
});

test('меню задачи: одно копирование, промпт, образец, линия, вставка', () => {
  assert.deepEqual(view(taskIoItems(1)), [PASTE, '-', 'copy|Скопировать данные задачи', COPY, SAMPLE, '-', MORE]);
});

test('меню «Пути к цели» и «Стены»: копирование всех данных и те же промпт, образец, вставка', () => {
  for (const kind of ['goal-path', 'goal-path-2', 'wall', 'wall-2']) {
    const items = ioItems({ copy: [['copyAll', () => {}]], guide: { kind, fields: () => [] }, paste: () => {} });
    assert.deepEqual(view(items), [PASTE, '-', 'copy|Скопировать все данные', COPY, SAMPLE, '-', MORE], kind);
  }
});

test('страница без образца: без промпта и образца, остальное то же', () => {
  const items = ioItems({ copy: [['copyAll', () => {}]], guide: { kind: 'dev-sample' }, paste: () => {} });
  assert.deepEqual(view(items), [PASTE, '-', 'copy|Скопировать все данные', '-', MORE]);
});

test('«Подробнее» объясняет каждый вариант в порядке меню', () => {
  const more = projectIoItems(1).at(-1).more;
  assert.deepEqual(more.map(([t]) => t), ['Вставить данные из чата с ИИ', 'Скопировать проект', 'Скопировать все данные проекта', 'Скопировать промпт для ИИ', 'Скачать образец структуры']);
  assert.ok(more.every(([, text]) => text.length > 10));
});
