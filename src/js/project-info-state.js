// Сбор материалов и оплаты по этапам: подписи и разбор ввода без обращения к странице (шаг 9.5).

export const MATERIAL_STATES = { waiting: 'Ждём', received: 'Получено', replace: 'Нужна замена' };
export const PAYMENT_STATES = { planned: 'Запланировано', invoiced: 'Счёт выставлен', paid: 'Оплачено' };
export const AMOUNT_MAX = 999999999;

// «150 000», «150000 ₽», «150 000 руб.» → 150000; дробей, букв и нуля нет — null.
export function parseAmount(text) {
  const clean = String(text ?? '').replace(/[\s  ]/g, '').replace(/(₽|руб\.?|р\.?)$/i, '');
  if (!/^\d{1,9}$/.test(clean)) return null;
  const n = Number(clean);
  return n >= 1 && n <= AMOUNT_MAX ? n : null;
}

export function formatRub(amount) {
  return `${new Intl.NumberFormat('ru-RU').format(Number(amount) || 0).replace(/ | /g, ' ')} ₽`;
}

// «2 из 5 получено»; пустой список — пустая строка.
export function receivedText(state) {
  const total = state?.total ?? 0;
  return total ? `${state.received ?? 0} из ${total} получено` : '';
}

export function parseState(raw, fallback) {
  try {
    const value = JSON.parse(raw || '');
    return value && typeof value === 'object' && Array.isArray(value.items) ? value : fallback;
  } catch {
    return fallback;
  }
}
