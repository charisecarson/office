// Поиск Playwright: в окружении он стоит глобально, путь зависит от образа.
import { createRequire } from 'node:module';

const roots = [process.env.PW_ROOT, '/opt/node-tools/node_modules/', '/opt/npm-tools/node_modules/', '/usr/lib/node_modules/'].filter(Boolean);

export function loadPlaywright() {
  for (const root of roots) {
    try {
      return createRequire(root)('playwright');
    } catch {
      // следующий каталог
    }
  }
  return createRequire(import.meta.url)('playwright');
}
