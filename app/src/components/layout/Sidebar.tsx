import { MAIN_NAV_ITEMS, SETTINGS_NAV_ITEM } from '../../data/mockData'
import type { PageId } from '../../types/agenda'

interface SidebarProps {
  activePage: PageId
  onSelectPage: (page: PageId) => void
}

export function Sidebar({ activePage, onSelectPage }: SidebarProps) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="mark">A</div>
        <span>
          agenda <span className="brand-sub">AGENTX</span>
        </span>
      </div>

      <div className="nav-label">TU ESPACIO</div>
      <nav className="nav" aria-label="Navegación principal">
        {MAIN_NAV_ITEMS.map((item) => {
          const isActive = activePage === item.id
          return (
            <button
              key={item.id}
              type="button"
              className={isActive ? 'active' : undefined}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onSelectPage(item.id)}
            >
              <span className="ico" aria-hidden="true">
                {item.icon}
              </span>
              {item.label}
            </button>
          )
        })}

        <button
          type="button"
          className={`nav-mobile-only${activePage === SETTINGS_NAV_ITEM.id ? ' active' : ''}`}
          aria-current={activePage === SETTINGS_NAV_ITEM.id ? 'page' : undefined}
          onClick={() => onSelectPage(SETTINGS_NAV_ITEM.id)}
        >
          <span className="ico" aria-hidden="true">
            {SETTINGS_NAV_ITEM.icon}
          </span>
          {SETTINGS_NAV_ITEM.label}
        </button>
      </nav>

      <div className="sidebar-bottom">
        <div className="nav-label">PREFERENCIAS</div>
        <nav className="nav" aria-label="Preferencias">
          <button
            type="button"
            className={activePage === SETTINGS_NAV_ITEM.id ? 'active' : undefined}
            aria-current={activePage === SETTINGS_NAV_ITEM.id ? 'page' : undefined}
            onClick={() => onSelectPage(SETTINGS_NAV_ITEM.id)}
          >
            <span className="ico" aria-hidden="true">
              {SETTINGS_NAV_ITEM.icon}
            </span>
            {SETTINGS_NAV_ITEM.label}
          </button>
        </nav>

        <div className="profile">
          <div className="avatar">JV</div>
          <div>
            <strong>Mi espacio</strong>
            <small>Personal</small>
          </div>
        </div>
      </div>
    </aside>
  )
}
