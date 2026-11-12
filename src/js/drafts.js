import { config } from './api.js';

const PREFIX = 'office-draft';

export function draftKey(note, nodeId) {
  return `${PREFIX}:${config.user ?? 0}:${note ? `n${note.id}` : `new${nodeId}`}`;
}

export function loadDraft(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const draft = JSON.parse(raw);
    return draft && typeof draft.html === 'string' ? draft : null;
  } catch {
    return null;
  }
}

export function saveDraft(key, draft) {
  try {
    localStorage.setItem(key, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Хранилище недоступно.
  }
}
