import { el } from './text.js';
import { toast } from './toast.js';
import { importGuide } from './import-guide.js';

// Копирование: буфер обмена, а если браузер не дал (нет HTTPS, запрет) — выделение скрытого поля и копирование командой.
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = el('textarea', 'sr');
    area.value = text;
    area.setAttribute('readonly', '');
    (document.querySelector('dialog[open]') ?? document.body).append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

export function downloadText(text, filename) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const a = el('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Действия пунктов меню. kind — вид файла; fields — функция, отдающая текущие поля «Стены» (читается при нажатии).
export async function runGuide(action, kind, fields) {
  const g = importGuide(kind, { fields: fields?.() });
  if (!g) return;
  if (action === 'copy') {
    if (await copyText(g.prompt)) toast('Промпт скопирован.');
    else toast('Браузер не дал скопировать. Скачай образец и вставь его в чат с ИИ.', 'error');
  } else {
    downloadText(g.sample, g.filename);
    toast(`Образец скачан: ${g.filename}.`);
  }
}
