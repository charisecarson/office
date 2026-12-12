import { config } from './api.js';
import { CARD_WORDS } from './markdown/parse.js';

// Теги карточек: код в базе, подпись, значок, подпись в фильтре. Список приходит со страницы (встроенные и свои).
export const CARD_TYPES = {
  article: { label: 'Статья', icon: 'file-text', plural: 'Статьи' },
  prompt: { label: 'Промт', icon: 'prompt', plural: 'Промты' },
  data: { label: 'Данные', icon: 'database', plural: 'Данные' },
  link: { label: 'Ссылка', icon: 'link', plural: 'Ссылки' },
  contact: { label: 'Контакт', icon: 'user', plural: 'Контакты' },
};

export function applyTags(tags) {
  for (const tag of tags ?? []) {
    CARD_TYPES[tag.slug] = { label: tag.label, icon: tag.icon, plural: tag.plural };
    CARD_WORDS[tag.label.toLowerCase()] = tag.slug;
  }
}

applyTags(config.tags);
