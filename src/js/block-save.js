// Сохранение блока «Когда» (окно дела и окно «Изменить дело»): серия повтора спрашивает «Только этот день» или «Вся серия».
// Возвращает null, если менять нечего, false, если выбор отменён, иначе результат patch(body).
import { seriesChange } from './calendar-text.js';

const KEYS = ['day', 'day_end', 'start_min', 'duration_min', 'day_times', 'repeat_kind', 'repeat_n', 'repeat_days', 'repeat_until'];

const sameField = (k, a, b) => (k === 'day_times' ? JSON.stringify(a ?? null) === JSON.stringify(b ?? null) : (a ?? null) === (b ?? null));

export function hasWhenChanges(b, f) {
  if (!b.repeat_kind) return !KEYS.every((k) => sameField(k, f[k], b[k]));
  const changed = seriesChange(b, b.date, f);
  return Boolean(changed.rule || changed.when);
}

export async function saveWhen({ block: b, fields: f, patch, askScope, dayLabel }) {
  if (!b.repeat_kind) return hasWhenChanges(b, f) ? patch(f) : null;
  const date = b.date;
  const changed = seriesChange(b, date, f);
  if (!changed.rule && !changed.when) return null;
  const moved = f.day !== date;
  const { day: newDay, ...rest } = f;
  const whole = () => patch({ ...rest, ...(moved || !f.repeat_kind ? { day: newDay } : {}), scope: 'series' });
  if (changed.rule) return whole();
  const pick = await askScope('Изменить повтор', [
    `«Только этот день» — изменится один повтор, ${dayLabel(date)}${moved ? `: он переедет на ${dayLabel(newDay)}` : ''}; остальные останутся как есть.`,
    `«Вся серия» — изменятся все повторы${moved ? `, серия начнётся с ${dayLabel(newDay)}` : ''}.`,
  ].join(' '));
  if (pick === 'series') return whole();
  if (pick === 'one') return patch({ day: newDay, start_min: f.start_min, duration_min: f.duration_min, scope: 'one', date });
  return false;
}
