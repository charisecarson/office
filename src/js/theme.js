const COOKIE = 'office_theme';
const THEMES = ['light', 'dark', 'cold'];
const COLORS = { light: '#F4EFE6', dark: '#242529', cold: '#F3F4F6' };
const LABELS = { light: 'Светлая тема', dark: 'Тёмная тема', cold: 'Холодная тема' };

const systemDark = () => matchMedia('(prefers-color-scheme: dark)');

export function currentTheme() {
  const set = document.documentElement.dataset.theme;
  if (THEMES.includes(set)) return set;
  return systemDark().matches ? 'dark' : 'light';
}

export function nextTheme(theme) {
  return THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
}

// Кнопка показывает значок и название темы, на которую переключит.
function paint(buttons) {
  const next = nextTheme(currentTheme());
  buttons.forEach((b) => {
    b.dataset.next = next;
    b.setAttribute('aria-label', LABELS[next]);
    const tip = b.querySelector('.rail__t');
    if (tip) tip.textContent = LABELS[next];
  });
}

function setMeta(theme) {
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
  const meta = document.createElement('meta');
  meta.name = 'theme-color';
  meta.content = COLORS[theme];
  document.head.append(meta);
}

function save(theme) {
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${COOKIE}=${theme}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}

export function initTheme() {
  const buttons = [...document.querySelectorAll('[data-theme-toggle]')];
  if (!buttons.length) return;

  paint(buttons);

  buttons.forEach((b) => b.addEventListener('click', () => {
    const next = nextTheme(currentTheme());
    document.documentElement.dataset.theme = next;
    save(next);
    setMeta(next);
    paint(buttons);
  }));

  systemDark().addEventListener('change', () => paint(buttons));
}
