import type { RefObject } from 'react'
import type { ThemeMode } from '../../services/theme'

interface TopbarProps {
  sectionTitle: string
  searchQuery: string
  theme: ThemeMode
  isOnline: boolean
  isMenuOpen: boolean
  menuTriggerRef: RefObject<HTMLButtonElement | null>
  onOpenMenu: () => void
  onSearchChange: (value: string) => void
  onToggleTheme: () => void
  onQuickCapture: () => void
  onOpenSettings: () => void
}

export function Topbar({
  sectionTitle,
  searchQuery,
  theme,
  isOnline,
  isMenuOpen,
  menuTriggerRef,
  onOpenMenu,
  onSearchChange,
  onToggleTheme,
  onQuickCapture,
  onOpenSettings,
}: TopbarProps) {
  const isDark = theme === 'dark'
  const themeLabel = isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          ref={menuTriggerRef}
          type="button"
          className="menu-trigger"
          aria-label="Abrir menú"
          aria-expanded={isMenuOpen}
          aria-controls="agentx-drawer"
          onClick={onOpenMenu}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>

        <div className="topbar-brandmark" aria-hidden="true">
          A
        </div>

        <div className="topbar-identity">
          <div className="topbar-title-row">
            <span className="topbar-title">AGENTX Agenda</span>
            <span
              className={`status-dot-badge${isOnline ? '' : ' is-offline'}`}
              role="status"
              aria-live="polite"
              title={isOnline ? 'En línea' : 'Modo offline'}
            >
              <span className="status-dot" aria-hidden="true" />
              <span className="status-dot-text">{isOnline ? 'En línea' : 'Offline'}</span>
            </span>
          </div>
          <div className="topbar-sub">{sectionTitle}</div>
        </div>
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
              width="17"
              height="17"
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
              width="17"
              height="17"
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

        <button
          type="button"
          className="primary topbar-capture-btn"
          onClick={onQuickCapture}
          aria-label="Capturar rápido"
        >
          <span aria-hidden="true">＋</span>
          <span className="topbar-capture-label">Capturar</span>
        </button>

        <button
          type="button"
          className="topbar-profile"
          onClick={onOpenSettings}
          title="Ajustes y cuenta"
          aria-label="Abrir Ajustes y cuenta"
        >
          JV
        </button>
      </div>
    </header>
  )
}
