import { api } from './api.js';
import { toast, flash } from './toast.js';
import { confirmDialog } from './dialog.js';
import { count } from './text.js';

const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// Пароль из случайных знаков без похожих (l, 1, O, 0): владелица передаёт его клиенту сама.
function makePassword(length = 16) {
  const buf = new Uint32Array(length);
  crypto.getRandomValues(buf);
  return [...buf].map((n) => ALPHABET[n % ALPHABET.length]).join('');
}

export function initClients() {
  const root = document.querySelector('[data-clients]');
  if (!root) return;
  const counter = root.querySelector('[data-clients-count]');

  const message = (scope, text) => {
    const box = scope.querySelector('[data-client-msg]');
    if (!box) return;
    box.textContent = text;
    box.hidden = !text;
  };
  const checked = (form) => [...form.querySelectorAll('input[name="projects"]:checked')].map((i) => Number(i.value));
  const setCount = (li, n) => {
    li.querySelector('[data-client-count]').textContent = n ? count(n, 'проект', 'проекта', 'проектов') : 'нет проектов';
  };

  // Заметки, которые клиент увидит сразу: у проектов, которых у него ещё не было (в форме создания — у всех отмеченных).
  const opened = (form) => [...form.querySelectorAll('input[name="projects"]:checked')]
    .filter((i) => !i.defaultChecked && Number(i.dataset.notes) > 0)
    .map((i) => ({ title: i.dataset.title, n: Number(i.dataset.notes), hidden: Number(i.dataset.hidden) }));
  const hint = (form) => {
    const box = form.querySelector('[data-client-open]');
    if (!box) return;
    const list = opened(form);
    const total = list.reduce((sum, x) => sum + x.n, 0);
    box.hidden = !total;
    const hidden = list.reduce((sum, x) => sum + x.hidden, 0);
    const tail = hidden ? ` Скрыто от клиентов: ${count(hidden, 'группа или задача', 'группы или задачи', 'групп и задач')}.` : '';
    box.textContent = total ? `Клиент сразу увидит ${count(total, 'пост', 'поста', 'постов')} в новых проектах.${tail} Скрыть лишнее можно до выдачи доступа.` : '';
  };
  const confirmOpen = (form) => {
    const list = opened(form);
    if (!list.length) return true;
    const lines = list.map((x) => `«${x.title}»: ${count(x.n, 'пост', 'поста', 'постов')}${x.hidden ? `, скрыто групп и задач: ${x.hidden}` : ''}`).join('; ');
    return confirmDialog({
      title: 'Открыть посты клиенту?',
      text: `Клиент сразу увидит все посты, не скрытые от клиентов. ${lines}. Проверь их до выдачи доступа.`,
      ok: 'Выдать доступ',
    });
  };
  root.addEventListener('change', async (e) => {
    if (e.target.matches('input[name="projects"]')) hint(e.target.closest('form'));
    if (e.target.matches('[data-client-mail]')) {
      const box = e.target;
      try {
        const saved = await api(`/clients/${box.closest('[data-client]').dataset.client}`, { method: 'PATCH', body: { mail: box.checked } });
        box.checked = saved.mail;
        toast(saved.mail ? 'Письма об ответах включены.' : 'Письма об ответах выключены.');
      } catch (err) {
        box.checked = !box.checked;
        toast(err.message, 'error');
      }
    }
  });

  root.addEventListener('click', async (e) => {
    const generate = e.target.closest('[data-pass-generate]');
    if (generate) {
      const input = generate.closest('form').querySelector('[data-client-pass]');
      input.value = makePassword();
      input.focus();
      input.select();
      return;
    }

    const del = e.target.closest('[data-client-delete]');
    if (!del) return;
    const li = del.closest('[data-client]');
    const ok = await confirmDialog({
      title: 'Удалить клиента?',
      text: `Пользователь «${del.dataset.name}» и его доступ к проектам исчезнут. Проекты и посты останутся. Вернуть клиента можно только создав заново.`,
      ok: 'Удалить',
      danger: true,
    });
    if (!ok) return;
    del.disabled = true;
    try {
      await api(`/clients/${li.dataset.client}`, { method: 'DELETE' });
      li.remove();
      counter.textContent = String(root.querySelectorAll('[data-client]').length);
      toast('Клиент удалён.');
    } catch (err) {
      del.disabled = false;
      message(li, err.message);
    }
  });

  root.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const li = form.closest('[data-client]');
    const submit = form.querySelector('[type="submit"]');

    if (form.matches('[data-client-create]')) {
      const body = {
        login: form.elements.login.value.trim(),
        name: form.elements.name.value.trim(),
        email: form.elements.email.value.trim(),
        password: form.elements.password.value,
        projects: checked(form),
      };
      if (!body.login || !body.email || !body.password) {
        message(form, 'Заполни логин, почту и пароль.');
        return;
      }
      if (!(await confirmOpen(form))) return;
      submit.disabled = true;
      message(form, '');
      try {
        await api('/clients', { method: 'POST', body });
        flash(`Клиент «${body.login}» создан. Передай ему логин и пароль.`);
        location.reload();
      } catch (err) {
        submit.disabled = false;
        message(form, err.message);
      }
      return;
    }

    if (!li) return;
    message(li, '');
    if (form.matches('[data-client-access]') && !(await confirmOpen(form))) return;
    submit.disabled = true;
    try {
      if (form.matches('[data-client-access]')) {
        const saved = await api(`/clients/${li.dataset.client}`, { method: 'PATCH', body: { projects: checked(form) } });
        setCount(li, saved.projects.length);
        form.querySelectorAll('input[name="projects"]').forEach((i) => { i.defaultChecked = i.checked; });
        hint(form);
        toast('Доступ сохранён.');
      } else if (form.matches('[data-client-password]')) {
        const input = form.elements.password;
        if (input.value.length < Number(input.minLength)) {
          message(li, `Пароль: не короче ${input.minLength} знаков.`);
          return;
        }
        await api(`/clients/${li.dataset.client}`, { method: 'PATCH', body: { password: input.value } });
        input.value = '';
        toast('Пароль изменён. Старые входы клиента закрыты.');
      }
    } catch (err) {
      message(li, err.message);
    } finally {
      submit.disabled = false;
    }
  });
}
