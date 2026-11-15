// Раскрытые проекты на главной: список номеров в localStorage устройства (DECISIONS № 386). Запись — внешний ввод.

export const OPEN_KEY = 'office-home-open';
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
