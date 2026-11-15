import { toast } from './toast.js';

export async function copy(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  try {
    if (!document.execCommand('copy')) throw new Error('copy');
  } finally {
    area.remove();
  }
}

// Копирует только текст промта, без заголовка блока.
export function initPromptCopy() {
  document.addEventListener('click', async (e) => {
    const button = e.target.closest('.prompt__copy');
    if (!button) return;
    const text = button.closest('.prompt')?.querySelector('pre')?.textContent ?? '';
    try {
      await copy(text);
      toast('Промт скопирован.');
    } catch {
      toast('Не удалось скопировать. Выдели текст и скопируй вручную.', 'error');
    }
  });
}
