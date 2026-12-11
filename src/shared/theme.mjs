/** Classroom theme persistence and brand logo resolution for Show of Hands. */
export const CLASSROOM_THEMES = [
  { id: 'chalkboard', label: '🎨 Chalkboard Dark' },
  { id: 'risograph', label: '🎨 Risograph Paper' },
  { id: 'bauhaus', label: '🎨 Bauhaus Daylight' }
];

export const DEFAULT_CLASSROOM_THEME = 'chalkboard';
export const THEME_STORAGE_KEY = 'soh_theme';
export const DEFAULT_BRAND_LOGO_URL = '/brand/show-of-hands.webp';

const VALID_THEMES = new Set(CLASSROOM_THEMES.map((t) => t.id));

export function getBrandLogoUrl(explicitUrl) {
  if (explicitUrl) return explicitUrl;
  return globalThis.APP_CONFIG?.logoUrl || DEFAULT_BRAND_LOGO_URL;
}

export function applyClassroomTheme(themeId) {
  const next = VALID_THEMES.has(themeId) ? themeId : DEFAULT_CLASSROOM_THEME;
  if (globalThis.document?.documentElement?.dataset) {
    globalThis.document.documentElement.dataset.classroomTheme = next;
  }
  return next;
}

export function initClassroomTheme(selectEl) {
  let saved = null;
  try {
    saved = globalThis.localStorage?.getItem?.(THEME_STORAGE_KEY) || null;
  } catch {}
  const active = applyClassroomTheme(saved);
  if (selectEl) {
    selectEl.value = active;
    selectEl.addEventListener('change', () => {
      const chosen = applyClassroomTheme(selectEl.value);
      try {
        globalThis.localStorage?.setItem?.(THEME_STORAGE_KEY, chosen);
      } catch {}
    });
  }
  return active;
}
