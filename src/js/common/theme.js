const THEME_KEY = 'site-theme';
const THEME_CLASSES = ['theme-default', 'theme-light', 'theme-dark'];

export function applyTheme(theme) {
  document.body.classList.remove(...THEME_CLASSES);
  document.body.classList.add(`theme-${theme}`);
}

export function clearTheme() {
  document.body.classList.remove(...THEME_CLASSES);
}

// Swaps the theme class and remembers the choice
export function setTheme(theme) {
  applyTheme(theme);
  localStorage.setItem(THEME_KEY, theme);
}

export function getSavedTheme() {
  return localStorage.getItem(THEME_KEY);
}

// Falls back to the OS-level light/dark preference if the user never picked a theme themselves
export function getSystemPreferredTheme() {
  if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
    return 'light';
  }
  return 'default';
}
