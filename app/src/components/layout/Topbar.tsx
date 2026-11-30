import type { ThemeMode } from '../../services/theme'

interface TopbarProps {
  sectionTitle: string
  searchQuery: string
  theme: ThemeMode
  isOnline: boolean
  onSearchChange: (value: string) => void
  onToggleTheme: () => void
  onQuickCapture: () => void
}

export function Topbar({
  sectionTitle,
  searchQuery,
  theme,
  isOnline,
  onSearchChange,
  onToggleTheme,
  onQuickCapture,
}: TopbarProps) {
  const isDark = theme === 'dark'
  const themeLabel = isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'

  return (
    <header className="topbar">
      <div className="crumb-group">
        <div className="crumb">
          Agenda <span className="crumb-sep">/</span> <span>{sectionTitle}</span>
        </div>

        <span
          className={`status-pill${isOnline ? '' : ' status-pill--offline'}`}
          role="status"
          aria-live="polite"
        >
          <span className="status-dot" aria-hidden="true" />
          {isOnline ? 'En línea' : 'Modo offline'}
        </span>
      </div>

      <div className="top-actions">
        <input
          className="search"
          type="search"
          value={searchQuery}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Buscar en tu agenda…"
          aria-label="Buscar en tu agenda"
        />
        <button
          type="button"
          className="iconbtn theme-toggle"
          onClick={onToggleTheme}
          title={themeLabel}
          aria-label={themeLabel}
          aria-pressed={isDark}
        >
          {isDark ? (
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2" />
              <path d="M12 20v2" />
              <path d="m4.93 4.93 1.41 1.41" />
              <path d="m17.66 17.66 1.41 1.41" />
              <path d="M2 12h2" />
              <path d="M20 12h2" />
              <path d="m6.34 17.66-1.41 1.41" />
              <path d="m19.07 4.93-1.41 1.41" />
            </svg>
          ) : (
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
            </svg>
          )}
        </button>
        <button type="button" className="iconbtn" title="Notificaciones" aria-label="Notificaciones">
          ♧
        </button>
        <button type="button" className="primary" onClick={onQuickCapture}>
          ＋ Capturar
        </button>
      </div>
    </header>
  )
}
