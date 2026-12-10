// Безопасная обёртка над localStorage: приватный режим или переполнение квоты не роняют экран.

export function readStore(key, fallback = null) {
  try {
    const val = localStorage.getItem(key);
    return val === null ? fallback : val;
  } catch {
    return fallback;
  }
}

export function writeStore(key, value) {
  try {
    localStorage.setItem(key, String(value));
    return true;
  } catch {
    return false;
  }
}

export function removeStore(key) {
  try {
    localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
