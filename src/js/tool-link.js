import { el } from './text.js';

// Ссылки страниц-инструментов. Значения полей приходят от пользователя и из импорта, поэтому ссылку на экран ставит только этот
// помощник: разбор через URL, разрешены https:, http: и mailto:, остальное (javascript:, data:, vbscript:, tg: и ссылка
// без схемы) отбрасывается. Ссылки t.me проходят как https. innerHTML для значений не применять. Правило то же,
// что у сервера (Tools::safe_url); сервер проверяет при записи, экран — при показе.
const ALLOWED = new Set(['https:', 'http:', 'mailto:']);
const FORBIDDEN = /[\s\p{C}<>"'`\\]/u;

export function safeUrl(value) {
  const raw = typeof value === 'string' ? value : '';
  if (!raw || raw.length > 2000 || FORBIDDEN.test(raw)) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (!ALLOWED.has(url.protocol)) return null;
  // Как на сервере: у http(s) сразу после «//» идёт хост (URL молча чинит «https:///x»), логина и пароля нет.
  if (url.protocol !== 'mailto:' && (!/^https?:\/\/[^/?#@]/i.test(raw) || !url.hostname || url.username || url.password)) return null;
  return url.href;
}

// Ссылка с текстом; если адрес не годится, вместо неё обычный текст. Адрес берётся из разобранного URL, не из строки.
export function linkEl(text, value, className = '') {
  const href = safeUrl(value);
  if (!href) return el('span', className, text);
  const a = el('a', className, text);
  a.href = href;
  a.rel = 'noopener noreferrer';
  if (!href.startsWith('mailto:')) a.target = '_blank';
  return a;
}
