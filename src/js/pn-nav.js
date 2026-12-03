// Общий навигатор колонки справа от постов: список ссылок (`.pn__nav`). Им пользуются навигатор по заметкам проекта
// (project-notes.js) и по постам задачи (notes.js).
// items: [{ id, href, label, title }]. Ссылка получает data-pn-go = id.
export function navList(items) {
  const ul = document.createElement('ul');
  items.forEach(({ id, href, label, title }) => {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = href;
    a.dataset.pnGo = String(id);
    a.textContent = label;
    a.title = title ?? label;
    li.append(a);
    ul.append(li);
  });
  return ul;
}
