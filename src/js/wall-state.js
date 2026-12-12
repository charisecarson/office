// Чистая логика фильтрации, сортировки и подсчёта для «Справочника» и «Информации» проекта.

export function normalizeQuery(q) {
  return String(q ?? '').trim().toLowerCase();
}

function matchesSearch(card, q) {
  if (!q) return true;
  const hay = `${card.title ?? ''}\n${card.text ?? ''}`.toLowerCase();
  return hay.includes(q);
}

export function matchesCard(card, state) {
  const sec = String(card.section ?? '0');
  const secKey = sec === '0' || sec === '' ? 'none' : sec;
  if (state.sections.size > 0 && !state.sections.has(secKey)) return false;
  if (state.types.size > 0 && !state.types.has(card.type)) return false;
  if (state.favOnly && !card.fav) return false;
  return matchesSearch(card, normalizeQuery(state.query));
}

export function hasActiveFilters(state) {
  return (
    state.sections.size > 0
    || state.types.size > 0
    || Boolean(state.favOnly)
    || normalizeQuery(state.query) !== ''
  );
}

export function activeFilterCount(state) {
  return (
    state.sections.size
    + state.types.size
    + (state.favOnly ? 1 : 0)
    + (normalizeQuery(state.query) ? 1 : 0)
  );
}

function timeOf(iso) {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

export function compareCards(a, b, sort = 'newest') {
  const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
  if (pinDiff !== 0) return pinDiff;

  if (sort === 'oldest') {
    const t = timeOf(a.created) - timeOf(b.created);
    return t !== 0 ? t : (a.id - b.id);
  }
  if (sort === 'manual') {
    const p = (a.pos ?? 0) - (b.pos ?? 0);
    return p !== 0 ? p : (a.id - b.id);
  }
  if (sort === 'title') {
    const c = String(a.title ?? '').localeCompare(String(b.title ?? ''), 'ru', { sensitivity: 'base' });
    return c !== 0 ? c : (a.id - b.id);
  }
  // По умолчанию: «Сначала новые»
  const t = timeOf(b.created) - timeOf(a.created);
  return t !== 0 ? t : (b.id - a.id);
}

export function sortCards(cards, sort = 'newest') {
  return [...cards].sort((a, b) => compareCards(a, b, sort));
}

// Счётчики для левой колонки: по каждому фильтру учитываются остальные активные фильтры (фасетный подсчёт).
export function computeCounts(cards, state, sectionIds, typeSlugs) {
  const q = normalizeQuery(state.query);
  const sections = Object.fromEntries(sectionIds.map((id) => [String(id), 0]));
  sections.none = 0;
  const types = Object.fromEntries(typeSlugs.map((t) => [t, 0]));
  let fav = 0;
  let visible = 0;

  for (const card of cards) {
    if (!matchesSearch(card, q)) continue;
    const secKey = !card.section || String(card.section) === '0' ? 'none' : String(card.section);
    const okSec = state.sections.size === 0 || state.sections.has(secKey);
    const okType = state.types.size === 0 || state.types.has(card.type);
    const okFav = !state.favOnly || Boolean(card.fav);

    if (okType && okFav) {
      sections[secKey] = (sections[secKey] ?? 0) + 1;
    }
    if (okSec && okFav && card.type in types) {
      types[card.type] += 1;
    }
    if (okSec && okType && card.fav) {
      fav += 1;
    }
    if (okSec && okType && okFav) {
      visible += 1;
    }
  }

  return { sections, types, fav, visible, total: cards.length };
}
