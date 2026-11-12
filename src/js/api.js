function readConfig() {
  try {
    return JSON.parse(document.getElementById('office-config')?.textContent || '{}');
  } catch {
    return {};
  }
}

export const config = readConfig();

export class ApiError extends Error {
  constructor(message, status, code, data = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export async function api(path, { method = 'GET', body, form } = {}) {
  const headers = { 'X-WP-Nonce': config.nonce, Accept: 'application/json' };
  const init = { method, headers, credentials: 'same-origin' };
  if (form) {
    init.body = form;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(config.rest + path, init);
  } catch {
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
  return data;
}
