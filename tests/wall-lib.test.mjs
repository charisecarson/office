import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanPrefs, counts, passes, sortCards, groupCards, effectiveCols, fitCols, readRange, shownFields, filterFields, parseNumber, fmtDate, loadPrefs, savePrefs, emptyPrefs, haystack, splitPinned, nextSort, ariaSort, cellText, colWidth, tableWidth, TITLE_W, TITLE_KEY, CELL_MAX, MANUAL, TYPES, typeOf, nameTaken, countFilters, filledCount, optionUsed, moveItem, freeName, nextColor, checkName } from '../src/js/tools/wall-lib.js';

const opt = (id, name, color = 'accent') => ({ id, name, color });
const fields = [
  { id: 'typ', name: 'Тип', type: 'select', filter: true, card: true, options: [opt('a', 'Соцсеть'), opt('b', 'Каталог'), opt('c', 'Форум'), opt('d', 'Блог')] },
  { id: 'pri', name: 'Приоритет', type: 'select', filter: true, card: true, options: [opt('p1', '1'), opt('p2', '2'), opt('p3', '3')] },
  { id: 'src', name: 'Источник', type: 'tags', filter: true, card: false, options: [opt('s1', 'поиск'), opt('s2', 'реклама')] },
  { id: 'num', name: 'Охват', type: 'number', filter: false, card: true, options: [] },
  { id: 'ok', name: 'Готово', type: 'check', filter: false, card: true, options: [] },
  { id: 'txt', name: 'Описание', type: 'long', filter: false, card: true, options: [] },
];
const cards = [
  { id: 'k1', title: 'Телеграм', fav: true, values: { typ: 'a', pri: 'p1', src: ['s1', 's2'], num: 500, ok: true, txt: '<p>Главный <b>канал</b></p>' } },
  { id: 'k2', title: 'Хабр', fav: false, values: { typ: 'b', pri: 'p2', src: ['s1'], num: 20 } },
  { id: 'k3', title: 'Озон', fav: false, values: { typ: 'a', pri: 'p2' } },
  { id: 'k4', title: 'Блог', fav: true, values: { num: 5, ok: true } },
];
const ctx = (prefs = {}, query = '') => ({ fields, prefs: { ...emptyPrefs(), ...prefs }, query });

test('фильтры: внутри поля ИЛИ, между полями И', () => {
  const both = ctx({ f: { typ: ['a', 'b'] } });
  assert.deepEqual(cards.filter((c) => passes(c, both)).map((c) => c.id), ['k1', 'k2', 'k3']);
  const and = ctx({ f: { typ: ['a', 'b'], pri: ['p2'] } });
  assert.deepEqual(cards.filter((c) => passes(c, and)).map((c) => c.id), ['k2', 'k3']);
  const tags = ctx({ f: { src: ['s2'] } });
  assert.deepEqual(cards.filter((c) => passes(c, tags)).map((c) => c.id), ['k1']);
  assert.deepEqual(cards.filter((c) => passes(c, ctx({ fav: true }))).map((c) => c.id), ['k1', 'k4']);
});

test('счётчики: учитывают остальные фильтры и поиск, но не своё поле', () => {
  const c = counts(cards, ctx({ f: { typ: ['a'], pri: ['p2'] } }));
  assert.deepEqual(c.by.typ, { a: 1, b: 1, c: 0, d: 0 });
  assert.deepEqual(c.by.pri, { p1: 1, p2: 1, p3: 0 });
  assert.equal(c.fav, 0);
  const q = counts(cards, ctx({}, 'хабр'));
  assert.deepEqual(q.by.typ, { a: 0, b: 1, c: 0, d: 0 });
  assert.equal(counts(cards, ctx({})).fav, 2);
});

test('поиск идёт по названию, тексту без разметки и названиям значений', () => {
  assert.ok(haystack(cards[0], fields).includes('главный канал'));
  assert.ok(haystack(cards[0], fields).includes('реклама'));
  assert.ok(!haystack(cards[0], fields).includes('<b>'));
  assert.deepEqual(cards.filter((c) => passes(c, ctx({}, 'реклама'))).map((c) => c.id), ['k1']);
});

test('сортировка: вручную, по числу в обе стороны, пустое в конце', () => {
  assert.deepEqual(sortCards(cards, fields, { id: MANUAL, dir: 1 }).map((c) => c.id), ['k1', 'k2', 'k3', 'k4']);
  assert.deepEqual(sortCards(cards, fields, { id: 'num', dir: 1 }).map((c) => c.id), ['k4', 'k2', 'k1', 'k3']);
  assert.deepEqual(sortCards(cards, fields, { id: 'num', dir: -1 }).map((c) => c.id), ['k1', 'k2', 'k4', 'k3']);
  assert.deepEqual(sortCards(cards, fields, { id: 'typ', dir: 1 }).map((c) => c.id), ['k1', 'k3', 'k2', 'k4']);
  assert.deepEqual(sortCards(cards, fields, { id: 'title', dir: 1 }).map((c) => c.id), ['k4', 'k3', 'k1', 'k2']);
});

test('группировка: порядок значений, теги в каждой группе, «Без значения» в конце, галочка', () => {
  const g = groupCards(cards, fields[2]);
  assert.deepEqual(g.map((x) => [x.name, x.cards.map((c) => c.id)]), [['поиск', ['k1', 'k2']], ['реклама', ['k1']], ['Без значения', ['k3', 'k4']]]);
  const t = groupCards(cards, fields[0]);
  assert.deepEqual(t.map((x) => x.name), ['Соцсеть', 'Каталог', 'Без значения']);
  assert.deepEqual(groupCards(cards, fields[4]).map((x) => [x.name, x.cards.length]), [['Да', 2], ['Нет', 2]]);
});

test('выбор из памяти: мусор и чужие значения отбрасываются', () => {
  assert.deepEqual(cleanPrefs(null, fields), emptyPrefs());
  assert.deepEqual(cleanPrefs('мусор', fields), emptyPrefs());
  const p = cleanPrefs({ f: { typ: ['a', 'zzz', 5], gone: ['x'], num: ['x'] }, fav: 'да', sort: { id: 'нет такого', dir: -1 }, group: 'num', cols: 9 }, fields);
  assert.deepEqual(p, { ...emptyPrefs(), f: { typ: ['a'] } });
  const ok = cleanPrefs({ f: { src: ['s1'] }, fav: true, sort: { id: 'num', dir: -1 }, group: 'src', cols: 2, view: 'table', side: false, hidden: ['num', 'gone', 5, 'num'] }, fields);
  assert.deepEqual(ok, { ...emptyPrefs(), f: { src: ['s1'] }, fav: true, sort: { id: 'num', dir: -1 }, group: 'src', cols: 2, view: 'table', side: false, hidden: ['num'] });
  assert.equal(cleanPrefs({ group: '' }, fields).group, '');
});

test('запоминание: ключ по странице, закрытая память не мешает', () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  savePrefs(storage, 7, 'wall', { ...emptyPrefs(), fav: true });
  assert.equal(loadPrefs(storage, 7, 'wall', fields).fav, true);
  assert.equal(loadPrefs(storage, 7, 'wall-2', fields).fav, false);
  assert.equal(loadPrefs(storage, 8, 'wall', fields).fav, false);
  mem.set('office.wall.v1.7.wall', '{сломано');
  assert.deepEqual(loadPrefs(storage, 7, 'wall', fields), emptyPrefs());
  const closed = { getItem: () => { throw new Error('закрыто'); }, setItem: () => { throw new Error('закрыто'); } };
  assert.deepEqual(loadPrefs(closed, 7, 'wall', fields), emptyPrefs());
  savePrefs(closed, 7, 'wall', emptyPrefs());
});

test('колонки: не уже 280, на телефоне одна', () => {
  assert.equal(fitCols(1100), 3);
  assert.equal(fitCols(700), 2);
  assert.equal(fitCols(300), 1);
  assert.equal(effectiveCols(3, 700), 2);
  assert.equal(effectiveCols(1, 1100), 1);
  assert.equal(effectiveCols(3, 1100, true), 1);
});

test('числа и даты', () => {
  assert.equal(parseNumber('1 234,5'), '1234.5');
  assert.equal(parseNumber('abc'), null);
  assert.equal(parseNumber('1.23456'), null);
  assert.equal(fmtDate('2026-11-24'), '24 ноября 2026');
});

test('окно «Поля и фильтры»: восемь видов полей с названиями, значками и пояснениями', () => {
  assert.deepEqual(TYPES.map((t) => t.id), ['text', 'long', 'prompt', 'select', 'tags', 'link', 'date', 'number', 'check']);
  assert.ok(TYPES.every((t) => t.name && t.icon && t.note));
  assert.equal(typeOf('tags').name, 'Теги');
  assert.equal(typeOf('нет-такого').id, 'text');
});

test('окно «Поля и фильтры»: названия не повторяются без учёта регистра и пробелов', () => {
  const list = [{ id: 'a', name: 'Тип' }, { id: 'b', name: 'Ссылка  на сайт' }];
  assert.equal(nameTaken(list, ' тип '), true);
  assert.equal(nameTaken(list, 'ссылка на САЙТ'), true);
  assert.equal(nameTaken(list, 'Тип', 'a'), false);
  assert.equal(nameTaken(list, 'Новое'), false);
  assert.match(checkName(list, '   ', '', 40, 'Поле'), /от 1 до 40/);
  assert.match(checkName(list, 'я'.repeat(41), '', 40, 'Поле'), /не длиннее 40/);
  assert.match(checkName(list, 'ТИП', '', 40, 'Поле'), /уже есть/);
  assert.equal(checkName(list, 'Новое', '', 40, 'Поле'), '');
});

test('окно «Поля и фильтры»: счётчики фильтров, значений у карточек и порядок', () => {
  const cards = [
    { id: '1', title: 'А', values: { typ: 'a', src: ['s1', 's2'], chk: true, txt: '' } },
    { id: '2', title: 'Б', values: { typ: 'b', src: [], chk: false } },
    { id: '3', title: 'В', values: {} },
  ];
  assert.equal(countFilters(fields), 3);
  assert.equal(filledCount(cards, { id: 'typ' }), 2);
  assert.equal(filledCount(cards, { id: 'src' }), 1);
  assert.equal(filledCount(cards, { id: 'chk' }), 1);
  assert.equal(filledCount(cards, { id: 'txt' }), 0);
  assert.equal(optionUsed(cards, fields[2], 's1'), 1);
  assert.equal(optionUsed(cards, fields[0], 'a'), 1);
  assert.deepEqual(moveItem([1, 2, 3], 0, 1), [2, 1, 3]);
  assert.deepEqual(moveItem([1, 2, 3], 2, -1), [1, 3, 2]);
  assert.deepEqual(moveItem([1, 2, 3], 0, -1), [1, 2, 3]);
  assert.deepEqual(moveItem([1, 2, 3], 2, 1), [1, 2, 3]);
});

test('окно «Поля и фильтры»: имя и цвет нового значения списка', () => {
  assert.equal(freeName([]), 'Значение 1');
  assert.equal(freeName([{ id: 'x', name: 'Значение 2' }]), 'Значение 3');
  assert.equal(nextColor(['a', 'b', 'c'], 0), 'a');
  assert.equal(nextColor(['a', 'b', 'c'], 4), 'b');
});

test('закреп: закреплённые сверху при любой сортировке, порядок внутри блоков прежний', () => {
  const list = [{ id: 'a' }, { id: 'b', pin: true }, { id: 'c' }, { id: 'd', pin: true }];
  const { pinned, rest } = splitPinned(list);
  assert.deepEqual(pinned.map((c) => c.id), ['b', 'd']);
  assert.deepEqual(rest.map((c) => c.id), ['a', 'c']);
  const pinCards = cards.map((c) => (c.id === 'k3' ? { ...c, pin: true } : c));
  const sorted = splitPinned(sortCards(pinCards, fields, { id: 'num', dir: 1 }));
  assert.deepEqual([...sorted.pinned, ...sorted.rest].map((c) => c.id), ['k3', 'k4', 'k2', 'k1']);
  const g = groupCards(splitPinned(pinCards).rest, fields[0]);
  assert.ok(g.every((x) => !x.cards.some((c) => c.id === 'k3')));
});

test('вид «Карточки / Таблица»: по умолчанию карточки, чужое значение отбрасывается, выбор помнится по странице', () => {
  assert.equal(emptyPrefs().view, 'cards');
  assert.equal(cleanPrefs({ view: 'table' }, fields).view, 'table');
  for (const bad of ['list', 'Table', 1, null, ['table'], {}]) assert.equal(cleanPrefs({ view: bad }, fields).view, 'cards', String(bad));
  const storage = new Map();
  const mem = { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) };
  savePrefs(mem, 7, 'wall', { ...emptyPrefs(), view: 'table' });
  assert.equal(loadPrefs(mem, 7, 'wall', fields).view, 'table');
  assert.equal(loadPrefs(mem, 7, 'wall-2', fields).view, 'cards');
  assert.equal(loadPrefs(mem, 8, 'wall', fields).view, 'cards');
});

test('шапка таблицы: по возрастанию, по убыванию, снять; другой столбец начинается сначала', () => {
  let sort = { id: MANUAL, dir: 1 };
  sort = nextSort(sort, 'num');
  assert.deepEqual(sort, { id: 'num', dir: 1 });
  sort = nextSort(sort, 'num');
  assert.deepEqual(sort, { id: 'num', dir: -1 });
  sort = nextSort(sort, 'num');
  assert.deepEqual(sort, { id: MANUAL, dir: 1 });
  assert.deepEqual(nextSort({ id: 'num', dir: -1 }, 'typ'), { id: 'typ', dir: 1 });
  assert.deepEqual(nextSort({ id: 'num', dir: 1 }, 'title'), { id: 'title', dir: 1 });
  assert.equal(ariaSort({ id: 'num', dir: 1 }, 'num'), 'ascending');
  assert.equal(ariaSort({ id: 'num', dir: -1 }, 'num'), 'descending');
  assert.equal(ariaSort({ id: 'num', dir: 1 }, 'typ'), 'none');
  assert.equal(ariaSort({ id: MANUAL, dir: 1 }, 'num'), 'none');
});

test('сортировка по галочке: «Да» и «Нет» меняются местами при смене направления, пустое остальных типов в конце', () => {
  const yes = sortCards(cards, fields, { id: 'ok', dir: 1 }).map((c) => c.id);
  assert.deepEqual(yes, ['k2', 'k3', 'k1', 'k4']);
  assert.deepEqual(sortCards(cards, fields, { id: 'ok', dir: -1 }).map((c) => c.id), ['k1', 'k4', 'k2', 'k3']);
  assert.deepEqual(sortCards(cards, fields, { id: 'num', dir: -1 }).map((c) => c.id).at(-1), 'k3');
});

test('сортировка по тегам, выбору и дате: по порядку значений списка и по календарю', () => {
  const dated = [{ id: 'a', title: 'А', values: { d: '2026-12-01' } }, { id: 'b', title: 'Б', values: { d: '2026-02-10' } }, { id: 'c', title: 'В', values: {} }];
  const dateField = { id: 'd', name: 'Срок', type: 'date', options: [] };
  assert.deepEqual(sortCards(dated, [dateField], { id: 'd', dir: 1 }).map((c) => c.id), ['b', 'a', 'c']);
  assert.deepEqual(sortCards(dated, [dateField], { id: 'd', dir: -1 }).map((c) => c.id), ['a', 'b', 'c']);
  assert.deepEqual(sortCards(cards, fields, { id: 'src', dir: 1 }).map((c) => c.id), ['k1', 'k2', 'k3', 'k4']);
  assert.deepEqual(sortCards(cards, fields, { id: 'pri', dir: -1 }).map((c) => c.id), ['k2', 'k3', 'k1', 'k4']);
});

test('ячейка таблицы: простой текст значения по типу поля, длинный текст без разметки и не длиннее предела', () => {
  const by = (id) => fields.find((f) => f.id === id);
  assert.equal(cellText(cards[0], by('typ')), 'Соцсеть');
  assert.equal(cellText(cards[0], by('src')), 'поиск, реклама');
  assert.equal(cellText(cards[0], by('ok')), 'Да');
  assert.equal(cellText(cards[2], by('ok')), '');
  assert.equal(cellText(cards[0], by('txt')), 'Главный канал');
  assert.equal(cellText(cards[3], by('typ')), '');
  assert.equal(cellText({ values: { n: 5 } }, { id: 'n', type: 'number', options: [] }), '5');
  assert.equal(cellText({ values: { d: '2026-03-05' } }, { id: 'd', type: 'date', options: [] }), '5 марта 2026');
  const long = { values: { t: `<p>${'я'.repeat(900)}</p><script>x</script>` } };
  const text = cellText(long, { id: 't', type: 'long', options: [] });
  assert.equal(text.length, CELL_MAX);
  assert.ok(!text.includes('<'));
  assert.equal(cellText({ values: { x: 'ссылка' } }, { id: 'x', type: 'link', options: [] }), 'ссылка');
});

test('ширина таблицы: название и по колонке на поле', () => {
  assert.equal(colWidth({ type: 'check' }) < colWidth({ type: 'long' }), true);
  assert.equal(tableWidth([]), TITLE_W);
  assert.equal(tableWidth(fields), TITLE_W + fields.reduce((n, f) => n + colWidth(f), 0));
});

const numFilters = fields.map((f) => (f.id === 'num' || f.id === 'ok' ? { ...f, filter: true } : f));
const ctxN = (prefs, query = '') => ({ fields: numFilters, prefs: { ...emptyPrefs(), ...prefs }, query });
const ids = (c) => cards.filter((x) => passes(x, c)).map((x) => x.id);

test('фильтр «Число»: от и до включительно, пустая граница — без границы, строки без значения не проходят', () => {
  assert.deepEqual(ids(ctxN({ num: { num: { min: '20', max: null } } })), ['k1', 'k2']);
  assert.deepEqual(ids(ctxN({ num: { num: { min: null, max: '20' } } })), ['k2', 'k4']);
  assert.deepEqual(ids(ctxN({ num: { num: { min: '5', max: '20' } } })), ['k2', 'k4']);
  assert.deepEqual(ids(ctxN({ num: { num: { min: '0', max: '0' } } })), []);
  assert.deepEqual(ids(ctxN({})), ['k1', 'k2', 'k3', 'k4']);
  assert.deepEqual(ids(ctxN({ num: { num: { min: '20', max: '20' } } })), ['k2']);
});

test('фильтр «Галочка»: все, да, нет; вместе с остальными (И)', () => {
  assert.deepEqual(ids(ctxN({ chk: { ok: 'yes' } })), ['k1', 'k4']);
  assert.deepEqual(ids(ctxN({ chk: { ok: 'no' } })), ['k2', 'k3']);
  assert.deepEqual(ids(ctxN({ chk: { ok: 'yes' }, num: { num: { min: '100', max: null } }, fav: true })), ['k1']);
  assert.deepEqual(ids(ctxN({ chk: { ok: 'yes' } }, 'блог')), ['k4']);
});

test('фильтр «Число» и «Галочка» не ломают счётчики списков и не работают без флажка', () => {
  const c = counts(cards, ctxN({ chk: { ok: 'yes' } }));
  assert.equal(c.by.typ.a, 1);
  assert.deepEqual(ids(ctx({ num: { num: { min: '100', max: null } } })), ['k1', 'k2', 'k3', 'k4']);
  assert.deepEqual(filterFields(numFilters).map((f) => f.id), ['typ', 'pri', 'src', 'num', 'ok']);
});

test('выбор из памяти: диапазон и «Галочка» чистятся, «от» больше «до» и чужие поля отбрасываются', () => {
  const p = cleanPrefs({ num: { num: { min: '1 000,5', max: '2000' }, typ: { min: '1' }, pri: 5 }, chk: { ok: 'yes', typ: 'no' } }, numFilters);
  assert.deepEqual(p.num, { num: { min: '1000.5', max: '2000' } });
  assert.deepEqual(p.chk, { ok: 'yes' });
  assert.deepEqual(cleanPrefs({ num: { num: { min: '5', max: '1' } } }, numFilters).num, {});
  assert.deepEqual(cleanPrefs({ num: { num: { min: 'abc', max: '' } }, chk: { ok: 'maybe' } }, numFilters).num, {});
  assert.deepEqual(cleanPrefs({ chk: { ok: 'maybe' } }, numFilters).chk, {});
  assert.deepEqual(cleanPrefs({ num: { num: { min: '5' } }, chk: { ok: 'yes' } }, fields).num, {});
  assert.deepEqual(cleanPrefs({ chk: { ok: 'yes' } }, fields).chk, {});
});

test('границы диапазона из полей ввода', () => {
  assert.deepEqual(readRange('', ''), { min: null, max: null });
  assert.deepEqual(readRange(' 5,5 ', '10'), { min: '5.5', max: '10' });
  assert.deepEqual(readRange('', '7'), { min: null, max: '7' });
  assert.ok(readRange('9', '3').error);
  assert.ok(readRange('abc', '').error);
  assert.deepEqual(readRange('3', '3'), { min: '3', max: '3' });
});

test('скрытые поля: список видимых, название не поле', () => {
  assert.deepEqual(shownFields(fields, { hidden: ['num', 'ok'] }).map((f) => f.id), ['typ', 'pri', 'src', 'txt']);
  assert.equal(shownFields(fields, { hidden: [] }).length, fields.length);
  assert.deepEqual(shownFields(fields, { hidden: fields.map((f) => f.id) }), []);
});

test('свёрнутые фильтры: хранятся только существующие фильтры без повторов', () => {
  const p = cleanPrefs({ folded: ['typ', 'src', 'typ', 'txt', 'gone', 5] }, fields);
  assert.deepEqual(p.folded, ['typ', 'src']);
});

test('скрытие названия: сохраняется в hidden и убирает ширину колонки из таблицы', () => {
  const p = cleanPrefs({ hidden: [TITLE_KEY, 'num', TITLE_KEY, 'gone'] }, fields);
  assert.deepEqual(p.hidden, [TITLE_KEY, 'num']);
  assert.equal(tableWidth(fields, false), fields.reduce((n, f) => n + colWidth(f), 0));
});
