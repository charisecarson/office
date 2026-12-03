import { api } from './api.js';
import { toast } from './toast.js';
import { infoDialog } from './dialog.js';
import { el, count } from './text.js';

// Запись в буфер идёт из обработчика клика: Safari не разрешает её после ожидания ответа, поэтому в буфер кладётся обещание текста,
// а не готовая строка. path — маршрут REST, который отдаёт { markdown, lines?, warnings? }; before — что сделать до запроса (например, дописать несохранённое).
export async function copyFromApi(path, { before } = {}) {
  let result = null;
  const request = (async () => {
    await before?.();
    result = await api(path);
    return result.markdown;
  })();
  try {
    if (window.ClipboardItem && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': request.then((t) => new Blob([t], { type: 'text/plain' })) })]);
    } else {
      await navigator.clipboard.writeText(await request);
    }
  } catch {
    try {
      await request;
    } catch (apiErr) {
      toast(apiErr.message, 'error');
      return;
    }
    showManualCopy(result.markdown);
    return;
  }
  const lines = result.lines ?? result.markdown.split('\n').length;
  toast(`Скопировано: ${count(lines, 'строка', 'строки', 'строк')}.`);
  (result.warnings ?? []).slice(0, 3).forEach((w) => toast(w, 'info'));
}

// Буфер недоступен (нет HTTPS, запрет браузера): текст остаётся в окне, его можно выделить и скопировать.
function showManualCopy(markdown) {
  infoDialog({
    title: 'Скопируй текст вручную',
    wide: true,
    build: (body) => {
      body.append(el('p', 'dialog__text', 'Браузер не дал записать в буфер обмена. Текст выделен: нажми Ctrl+C.'));
      const area = el('textarea', 'input import__text');
      area.readOnly = true;
      area.rows = 14;
      area.value = markdown;
      area.spellcheck = false;
      body.append(area);
      setTimeout(() => {
        area.focus();
        area.select();
      }, 0);
    },
  });
}
