import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { DRAWER_NAV_ITEMS } from '../../data/mockData'
import type { PageId } from '../../types/agenda'

interface SidebarProps {
  isOpen: boolean
  activePage: PageId
  userEmail?: string | null
  onClose: () => void
  onSelectPage: (page: PageId) => void
}

function NavModuleIcon({ id }: { id: PageId }): ReactNode {
  switch (id) {
    case 'home':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z" />
        </svg>
      )
    case 'today':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="5" width="18" height="16" rx="3" />
          <path d="M16 3v4M8 3v4M3 10h18M8 14h3" />
        </svg>
      )
    case 'inbox':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="3" />
          <path d="M3 13h5l2 3h4l2-3h5" />
        </svg>
      )
    case 'calendar':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="5" width="18" height="16" rx="3" />
          <path d="M16 3v4M8 3v4M3 10h18M7 14h2M12 14h2M17 14h.01" />
        </svg>
      )
    case 'tasks':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2" />
        </svg>
      )
    case 'habits':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 21s-8-4.5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 6.5-8 11-8 11z" />
          <path d="M12 7v8M8 11h8" />
        </svg>
      )
    case 'notes':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 3h10l4 4v14H5z" />
          <path d="M14 3v5h5M8 12h8M8 16h8" />
        </svg>
      )
    case 'finance':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="5" width="18" height="14" rx="3" />
          <path d="M3 9h18M7 15h4" />
        </svg>
      )
    case 'projects':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        </svg>
      )
    case 'agent':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1 2.1" />
          <circle cx="12" cy="12" r="5" />
        </svg>
      )
    case 'settings':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z" />
          <path d="m19.4 15 .1.1a1.7 1.7 0 0 1-2.4 2.4l-.1-.1a1.7 1.7 0 0 0-2.9 1.2v.2a1.7 1.7 0 0 1-3.4 0v-.2A1.7 1.7 0 0 0 7.8 17l-.1.1a1.7 1.7 0 0 1-2.4-2.4l.1-.1a1.7 1.7 0 0 0-1.2-2.9h-.2a1.7 1.7 0 0 1 0-3.4h.2A1.7 1.7 0 0 0 5.4 5.8l-.1-.1a1.7 1.7 0 0 1 2.4-2.4l.1.1a1.7 1.7 0 0 0 2.9-1.2v-.2a1.7 1.7 0 0 1 3.4 0v.2A1.7 1.7 0 0 0 17 3.4l.1-.1a1.7 1.7 0 0 1 2.4 2.4l-.1.1a1.7 1.7 0 0 0 1.2 2.9h.2a1.7 1.7 0 0 1 0 3.4h-.2a1.7 1.7 0 0 0-1.3 2.9z" />
        </svg>
      )
  }
}

export function Sidebar({
  isOpen,
  activePage,
  userEmail,
  onClose,
  onSelectPage,
}: SidebarProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (!isOpen) return

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    // Enfocar el botón de cierre para accesibilidad sin disparar teclado móvil
    const timer = window.setTimeout(() => {
      closeBtnRef.current?.focus({ preventScroll: true })
    }, 40)

    return () => {
      window.clearTimeout(timer)
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, onClose])

  const handleSelect = (page: PageId) => {
    onSelectPage(page)
    onClose()
  }

  return (
    <>
      <div
        className={`drawer-scrim${isOpen ? ' is-open' : ''}`}
        aria-hidden="true"
        onClick={onClose}
      />

      <aside
        id="agentx-drawer"
        className={`drawer${isOpen ? ' is-open' : ''}`}
        role="dialog"
        aria-modal={isOpen ? 'true' : undefined}
        aria-label="Menú principal"
        aria-hidden={!isOpen}
      >
        <div className="drawer-head">
          <div className="drawer-logo" aria-hidden="true">
            A
          </div>
          <div className="drawer-brand-text">
            <div className="drawer-brand-name">AGENTX</div>
            <div className="drawer-brand-caption">Agenda · Tu espacio personal</div>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="drawer-close"
            aria-label="Cerrar menú"
            tabIndex={isOpen ? 0 : -1}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="drawer-nav-label">MENÚ PRINCIPAL</div>

        <nav className="drawer-nav" aria-label="Navegación principal">
          {DRAWER_NAV_ITEMS.map((item) => {
            const isActive = activePage === item.id
            return (
              <button
                key={item.id}
                type="button"
                className={`drawer-nav-item${isActive ? ' active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                tabIndex={isOpen ? 0 : -1}
                onClick={() => handleSelect(item.id)}
              >
                <span className="drawer-nav-icon">
                  <NavModuleIcon id={item.id} />
                </span>
                <span className="drawer-nav-text">{item.label}</span>
                <span className="drawer-nav-arrow" aria-hidden="true">
                  ›
                </span>
              </button>
            )
          })}
        </nav>

        <button
          type="button"
          className="drawer-foot"
          tabIndex={isOpen ? 0 : -1}
          onClick={() => handleSelect('settings')}
          aria-label="Ir a Ajustes de cuenta"
        >
          <div className="drawer-avatar" aria-hidden="true">
            JV
          </div>
          <div className="drawer-user-meta">
            <div className="drawer-user-name">Mi espacio</div>
            <div className="drawer-user-role">{userEmail || 'Cuenta personal'}</div>
          </div>
          <span className="drawer-foot-dots" aria-hidden="true">
            ···
          </span>
        </button>
      </aside>
    </>
  )
}
