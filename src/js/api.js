function readConfig() {
  try {
    return JSON.parse(document.getElementById('office-config')?.textContent || '{}');
  } catch {
    return {};
  }
}

export const config = readConfig();

// Блоки календаря поменялись на этой странице: слушают блок «Сегодня» и строка «В календаре» на экране задачи.
// detail.source — кто сообщил; свой сигнал слушатель пропускает.
export const BLOCKS_EVENT = 'office:blocks';

// Фокус-сессия записана на сервер: слушает блок «План и факт» на экране задачи. detail.node_id — задача.
export const FOCUS_EVENT = 'office:focus-log';

// Смена статуса задачи: «Готово» отмечает и убирает её блоки (ТЗ, 11.3), поэтому «Сегодня» перечитывает день.
const touchesBlocks = (path, method, body) => (method === 'PATCH' && /^\/nodes\/\d+$/.test(path) && body?.status !== undefined) || path === '/board/move';

export class ApiError extends Error {
  constructor(message, status, code, data = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export async function api(path, { method = 'GET', body, form, signal } = {}) {
  const headers = { 'X-WP-Nonce': config.nonce, Accept: 'application/json' };
  const init = { method, headers, credentials: 'same-origin' };
  if (signal) init.signal = signal;
  if (form) {
    init.body = form;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(config.rest + path, init);
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError('Нет связи с сервером.', 0, 'network');
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const code = data?.code ?? '';
    const message = code === 'rest_cookie_invalid_nonce'
      ? 'Сессия устарела. Обнови страницу.'
      : data?.message || `Ошибка сервера (${res.status}).`;
    throw new ApiError(message, res.status, code, data?.data ?? null);
  }
  if (touchesBlocks(path, method, body)) document.dispatchEvent(new CustomEvent(BLOCKS_EVENT, { detail: { source: 'status' } }));
  return data;
}
