import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  matchesCard,
  sortCards,
  computeCounts,
  hasActiveFilters,
  activeFilterCount,
} from '../src/js/wall-state.js';

const sample = [
  { id: 1, title: 'Онбординг клиента', text: 'Чек-лист запуска проекта', type: 'article', section: '10', fav: true, pinned: false, created: '2026-03-01T10:00:00Z', pos: 2 },
  { id: 2, title: 'Промт для брифа', text: 'Собери вопросы клиенту', type: 'prompt', section: '10', fav: false, pinned: true, created: '2026-01-15T10:00:00Z', pos: 3 },
  { id: 3, title: 'Доступы к серверу', text: 'SSH и хостинг', type: 'data', section: '20', fav: true, pinned: false, created: '2026-04-10T10:00:00Z', pos: 1 },
  { id: 4, title: 'Без раздела запись', text: 'Контакт дизайнера', type: 'contact', section: '0', fav: false, pinned: false, created: '2026-02-20T10:00:00Z', pos: 4 },
];

const emptyState = () => ({ sections: new Set(), types: new Set(), favOnly: false, query: '' });

describe('wall-state: сортировка и закрепление', () => {
  it('закреплённые всегда наверху при любой сортировке', () => {
    for (const mode of ['newest', 'oldest', 'manual', 'title']) {
      const ids = sortCards(sample, mode).map((c) => c.id);
      assert.equal(ids[0], 2, `режим ${mode}: закреплённая карточка #2 должна быть первой`);
    }
  });

  it('сортирует «Сначала новые» и «Сначала старые» по дате создания', () => {
    assert.deepEqual(sortCards(sample, 'newest').map((c) => c.id), [2, 3, 1, 4]);
    assert.deepEqual(sortCards(sample, 'oldest').map((c) => c.id), [2, 4, 1, 3]);
  });

  it('сортирует «Вручную» по pos и «По названию» по алфавиту', () => {
    assert.deepEqual(sortCards(sample, 'manual').map((c) => c.id), [2, 3, 1, 4]);
    assert.deepEqual(sortCards(sample, 'title').map((c) => c.id), [2, 4, 3, 1]);
  });
});

describe('wall-state: множественные фильтры и поиск', () => {
  it('фильтрует по нескольким разделам, включая «Без раздела»', () => {
    const st = { ...emptyState(), sections: new Set(['20', 'none']) };
    const matched = sample.filter((c) => matchesCard(c, st)).map((c) => c.id);
    assert.deepEqual(matched, [3, 4]);
  });

  it('фильтрует по нескольким типам и избранному', () => {
    const st = { ...emptyState(), types: new Set(['article', 'data']), favOnly: true };
    const matched = sample.filter((c) => matchesCard(c, st)).map((c) => c.id);
    assert.deepEqual(matched, [1, 3]);
  });

  it('ищет по заголовку и тексту без учёта регистра', () => {
    const st = { ...emptyState(), query: '  ДИЗАЙНЕРА ' };
    const matched = sample.filter((c) => matchesCard(c, st)).map((c) => c.id);
    assert.deepEqual(matched, [4]);
  });

  it('считает фасетные счётчики и активность фильтров', () => {
    const st = { ...emptyState(), sections: new Set(['10']) };
    assert.equal(hasActiveFilters(st), true);
    assert.equal(activeFilterCount(st), 1);
    const counts = computeCounts(sample, st, ['10', '20'], ['article', 'prompt', 'data', 'contact']);
    assert.equal(counts.visible, 2);
    assert.equal(counts.fav, 1);
    assert.equal(counts.types.article, 1);
    assert.equal(counts.types.prompt, 1);
    assert.equal(counts.types.data, 0);
    // В разделах счётчики показывают, сколько в других разделах без учёта самого фильтра разделов
    assert.equal(counts.sections['10'], 2);
    assert.equal(counts.sections['20'], 1);
    assert.equal(counts.sections.none, 1);
  });
});
