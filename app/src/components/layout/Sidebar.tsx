import { useEffect, useRef, useState } from 'react'
import { MORE_NAV_ITEMS, PRIMARY_NAV_ITEMS } from '../../data/mockData'
import type { PageId } from '../../types/agenda'

interface SidebarProps {
  activePage: PageId
  onSelectPage: (page: PageId) => void
}

export function Sidebar({ activePage, onSelectPage }: SidebarProps) {
  const [isMoreOpen, setIsMoreOpen] = useState(false)
  const moreMenuRef = useRef<HTMLDivElement | null>(null)
  const moreTriggerRef = useRef<HTMLButtonElement | null>(null)

  const isSecondaryActive = MORE_NAV_ITEMS.some((item) => item.id === activePage)

  useEffect(() => {
    if (!isMoreOpen) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMoreOpen(false)
      }
    }

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (
        moreMenuRef.current?.contains(target) ||
        moreTriggerRef.current?.contains(target)
      ) {
        return
      }
      setIsMoreOpen(false)
    }

    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('pointerdown', handlePointerDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('pointerdown', handlePointerDown)
    }
  }, [isMoreOpen])

  const handleSelect = (page: PageId) => {
    setIsMoreOpen(false)
    onSelectPage(page)
  }

  return (
    <>
      <aside className="sidebar">
        <div className="brand">
          <div className="mark">A</div>
          <span>
            agenda <span className="brand-sub">AGENTX</span>
          </span>
        </div>

        <div className="nav-label">TU ESPACIO</div>
        <nav className="nav nav--primary" aria-label="Navegación principal">
          {PRIMARY_NAV_ITEMS.map((item) => {
            const isActive = activePage === item.id
            return (
              <button
                key={item.id}
                type="button"
                className={isActive ? 'active' : undefined}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => handleSelect(item.id)}
              >
                <span className="ico" aria-hidden="true">
                  {item.icon}
                </span>
                <span className="nav-item-label">{item.label}</span>
              </button>
            )
          })}

          <div className="nav-more-anchor">
            <button
              ref={moreTriggerRef}
              type="button"
              className={`nav-more-trigger${isSecondaryActive || isMoreOpen ? ' active' : ''}`}
              aria-expanded={isMoreOpen}
              aria-haspopup="menu"
              aria-label="Más secciones"
              onClick={() => setIsMoreOpen((open) => !open)}
            >
              <span className="ico" aria-hidden="true">
                ⋯
              </span>
              <span className="nav-item-label">Más</span>
              {isSecondaryActive && <span className="nav-more-active-dot" aria-hidden="true" />}
            </button>
          </div>
        </nav>

        <div className="sidebar-bottom">
          <div className="profile">
            <div className="avatar">JV</div>
            <div>
              <strong>Mi espacio</strong>
              <small>Personal</small>
            </div>
          </div>
        </div>
      </aside>

      {isMoreOpen && (
        <div
          className="more-nav-backdrop"
          role="presentation"
          onClick={() => setIsMoreOpen(false)}
        >
          <div
            ref={moreMenuRef}
            className="more-nav-panel"
            role="menu"
            aria-label="Más secciones de AGENTX Agenda"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="more-nav-handle" aria-hidden="true" />
            <div className="more-nav-head">
              <span className="more-nav-title">Más secciones</span>
              <button
                type="button"
                className="more-nav-close"
                aria-label="Cerrar menú Más"
                onClick={() => setIsMoreOpen(false)}
              >
                ×
              </button>
            </div>

            <div className="more-nav-list">
              {MORE_NAV_ITEMS.map((item) => {
                const isActive = activePage === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    className={`more-nav-item${isActive ? ' active' : ''}`}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => handleSelect(item.id)}
                  >
                    <span className="more-nav-ico" aria-hidden="true">
                      {item.icon}
                    </span>
                    <span className="more-nav-label">{item.label}</span>
                    {isActive && <span className="more-nav-check" aria-hidden="true">●</span>}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
