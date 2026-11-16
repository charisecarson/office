const COOKIE = 'office_theme';
const DARK_COLOR = '#16130E';
const LIGHT_COLOR = '#F4EFE6';

const systemDark = () => matchMedia('(prefers-color-scheme: dark)');

function current() {
  const set = document.documentElement.dataset.theme;
  if (set === 'dark' || set === 'light') return set;
  return systemDark().matches ? 'dark' : 'light';
}

function paint(buttons) {
  const dark = current() === 'dark';
  buttons.forEach((b) => b.setAttribute('aria-pressed', String(dark)));
}

function setMeta(theme) {
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
  const meta = document.createElement('meta');
  meta.name = 'theme-color';
  meta.content = theme === 'dark' ? DARK_COLOR : LIGHT_COLOR;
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
    const next = current() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    save(next);
    setMeta(next);
    paint(buttons);
  }));

  systemDark().addEventListener('change', () => paint(buttons));
}
