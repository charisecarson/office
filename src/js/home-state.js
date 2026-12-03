// Раскрытые проекты и свёрнутые направления на главной (списки номеров, одна и та же запись): список номеров в localStorage устройства (DECISIONS № 386). Запись — внешний ввод.

export const OPEN_KEY = 'office-home-open';
export const FOLD_KEY = 'office-home-dirs-folded';
export const OPEN_MAX = 200;

export function parseOpen(raw) {
  let value;
  try {
    value = JSON.parse(raw ?? '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const id of value) {
    if (Number.isSafeInteger(id) && id > 0 && !out.includes(id)) out.push(id);
  }
  return out.slice(-OPEN_MAX);
}

export function setOpen(list, id, open) {
  const rest = list.filter((n) => n !== id);
  if (open) rest.push(id);
  return rest.slice(-OPEN_MAX);
}

// Группы блока «Проекты» на главной: по умолчанию раскрыты «Дедлайн» и «В работе», остальные свёрнуты. Браузер помнит только то,
// что владелица переключила сама: объект «статус → раскрыта». Запись — внешний ввод.
export const GROUPS_KEY = 'office-home-pgroups';
export const GROUP_ORDER = ['deadline', 'in_progress', 'queued', 'paused', 'none'];
export const GROUP_OPEN = { deadline: true, in_progress: true, queued: false, paused: false, none: false };

export function parseGroups(raw) {
  let value;
  try {
    value = JSON.parse(raw ?? '{}');
  } catch {
    return {};
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out = {};
  for (const key of GROUP_ORDER) {
    if (typeof value[key] === 'boolean') out[key] = value[key];
  }
  return out;
}

export const groupOpen = (saved, status) => (Object.hasOwn(saved, status) ? saved[status] : GROUP_OPEN[status]);
