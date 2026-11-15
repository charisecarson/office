// Флажок архива сразу повторяет поиск: отдельной кнопки не нужно.
export function initSearch() {
  const form = document.querySelector('[data-search-form]');
  const archive = form?.querySelector('[data-search-archive]');
  if (!form || !archive) return;
  archive.addEventListener('change', () => {
    if (form.elements.q.value.trim()) form.requestSubmit();
  });
}
