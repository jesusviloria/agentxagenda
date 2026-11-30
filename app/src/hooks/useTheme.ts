import { useCallback, useEffect, useState } from 'react'
import { applyTheme, loadTheme, saveTheme } from '../services/theme'
import type { ThemeMode } from '../services/theme'

export function useTheme() {
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme())

  useEffect(() => {
    applyTheme(theme)
  }, [theme])

  const toggleTheme = useCallback(() => {
    setTheme((current) => {
      const next: ThemeMode = current === 'light' ? 'dark' : 'light'
      applyTheme(next)
      saveTheme(next)
      return next
    })
  }, [])

  const setThemeMode = useCallback((next: ThemeMode) => {
    applyTheme(next)
    saveTheme(next)
    setTheme(next)
  }, [])

  return { theme, toggleTheme, setThemeMode }
}
