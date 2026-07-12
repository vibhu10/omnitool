import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import type { RouteConfig } from '../app/routes'

type DashboardLayoutProps = {
  activeRouteId: string
  routes: RouteConfig[]
  onNavigate: (routeId: string) => void
  children: ReactNode
}

export function DashboardLayout({
  activeRouteId,
  routes,
  onNavigate,
  children,
}: DashboardLayoutProps) {
  const [query, setQuery] = useState('')
  const activeRoute = routes.find((route) => route.id === activeRouteId) ?? routes[0]
  const filteredRoutes = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()

    if (!normalizedQuery) {
      return routes
    }

    return routes.filter((route) =>
      [route.label, route.description, route.category]
        .join(' ')
        .toLowerCase()
        .includes(normalizedQuery),
    )
  }, [query, routes])

  return (
    <div className="app-shell">
      <div className="ambient-grid" aria-hidden="true" />
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">OT</div>
          <div>
            <p className="eyebrow">OmniTool</p>
            <h1>Command Center</h1>
          </div>
        </div>

        <nav className="nav-list" aria-label="Primary tools">
          {routes.map((route) => (
            <button
              className={`nav-item ${route.id === activeRouteId ? 'is-active' : ''}`}
              key={route.id}
              onClick={() => onNavigate(route.id)}
              style={{ '--route-accent': route.accent } as CSSProperties}
              type="button"
            >
              <span className="nav-icon" aria-hidden="true">
                {route.icon}
              </span>
              <span>
                <span className="nav-label">{route.label}</span>
                <span className="nav-description">{route.description}</span>
              </span>
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div>
            <span className="status-dot" aria-hidden="true" />
            <span>Local workspace ready</span>
          </div>
          <strong>{routes.length} tools</strong>
        </div>
      </aside>

      <main className="workspace">
        <header className="topbar">
          <div>
            <p className="eyebrow">Active Tool</p>
            <h2>{activeRoute.label}</h2>
          </div>

          <label className="search">
            <span className="search-glyph" aria-hidden="true">
              //
            </span>
            <input
              aria-label="Search OmniTool"
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search tools, actions, files..."
              type="search"
              value={query}
            />
          </label>
        </header>

        <div className="content">
          <section className="tool-strip" aria-label="Tool shortcuts">
            {filteredRoutes.map((route) => (
              <button
                className={`tool-tile ${route.id === activeRouteId ? 'is-active' : ''}`}
                key={route.id}
                onClick={() => onNavigate(route.id)}
                style={{ '--route-accent': route.accent } as CSSProperties}
                type="button"
              >
                <span className="tool-tile-topline">
                  <span>{route.category}</span>
                  <kbd>{route.shortcut}</kbd>
                </span>
                <strong>{route.label}</strong>
                <span>{route.description}</span>
              </button>
            ))}
          </section>

          {filteredRoutes.length === 0 ? (
            <section className="empty-state">
              <h3>No tools found</h3>
              <p>Try a different search term or clear the search field.</p>
            </section>
          ) : (
            children
          )}
        </div>
      </main>
    </div>
  )
}
