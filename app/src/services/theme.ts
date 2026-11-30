export type ThemeMode = 'light' | 'dark'

const THEME_STORAGE_KEY = 'agenda_agentx_theme_v1'

export function loadTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY)
    return saved === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

export function saveTheme(theme: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // Ignorar errores de almacenamiento sin interrumpir el cambio visual
  }
}

export function applyTheme(theme: ThemeMode): void {
  document.documentElement.dataset.theme = theme
  const themeColorMeta = document.getElementById('app-theme-color')
  if (themeColorMeta) {
    themeColorMeta.setAttribute('content', theme === 'dark' ? '#161715' : '#f7f7f5')
  }
}
