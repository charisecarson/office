// Разбор и нормализация ссылок Google Docs / Sheets / Slides (зеркало Sanitizer::parse_google_url).

const GOOGLE_RE = /^https:\/\/docs\.google\.com\/(document|spreadsheets|presentation)\/(?:u\/\d+\/)?d\/(e\/)?([A-Za-z0-9_-]{10,160})(?:\/[^?#]*)?(\?[^#]*)?(#.*)?$/i;
const BAD_CHARS = /[\s<>"'`\\]/;

export const GOOGLE_KIND_META = {
  document: { label: 'Google Документ', icon: 'doc' },
  spreadsheets: { label: 'Google Таблица', icon: 'table' },
  presentation: { label: 'Google Презентация', icon: 'kanban' },
};

export function googleKindMeta(kind) {
  return GOOGLE_KIND_META[kind] ?? GOOGLE_KIND_META.document;
}

export function parseGoogleUrl(raw) {
  const value = String(raw ?? '').trim();
  if (!value || value.length > 2000 || BAD_CHARS.test(value)) return null;
  const m = GOOGLE_RE.exec(value);
  if (!m) return null;

  const kind = m[1].toLowerCase();
  const published = Boolean(m[2]);
  const id = m[3];
  const query = m[4] || '';
  const hash = m[5] || '';
  let gid = '';
  if (kind === 'spreadsheets') {
    const gm = /[?&#]gid=(\d{1,20})/.exec(query + hash);
    if (gm) gid = `#gid=${gm[1]}`;
  }

  if (published) {
    const base = `https://docs.google.com/${kind}/d/e/${id}`;
    if (kind === 'document') {
      return {
        kind,
        id,
        published: true,
        url: `${base}/pub`,
        embedPreview: `${base}/pub?embedded=true`,
        embedEdit: `${base}/pub?embedded=true`,
      };
    }
    if (kind === 'spreadsheets') {
      return {
        kind,
        id,
        published: true,
        url: `${base}/pubhtml${gid}`,
        embedPreview: `${base}/pubhtml?widget=true&headers=false${gid}`,
        embedEdit: `${base}/pubhtml?widget=true&headers=false${gid}`,
      };
    }
    return {
      kind,
      id,
      published: true,
      url: `${base}/pub`,
      embedPreview: `${base}/embed?start=false&loop=false`,
      embedEdit: `${base}/embed?start=false&loop=false`,
    };
  }

  const base = `https://docs.google.com/${kind}/d/${id}`;
  const url = `${base}/edit${gid}`;
  if (kind === 'document') {
    return {
      kind,
      id,
      published: false,
      url,
      embedPreview: `${base}/preview`,
      embedEdit: `${base}/edit?embedded=true`,
    };
  }
  if (kind === 'spreadsheets') {
    return {
      kind,
      id,
      published: false,
      url,
      embedPreview: `${base}/preview${gid}`,
      embedEdit: `${base}/edit?rm=minimal${gid}`,
    };
  }
  return {
    kind,
    id,
    published: false,
    url,
    embedPreview: `${base}/embed?start=false&loop=false`,
    embedEdit: `${base}/edit?rm=minimal`,
  };
}
