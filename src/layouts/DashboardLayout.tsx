import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { RouteConfig } from '../app/routes'
import { BrandLogo } from '../shared/components/BrandLogo'
import {
  AppWindow, ArrowDown, ArrowRight, ArrowUp, Bell, Clipboard, FileText,
  Globe, Keyboard, Palette, Search, Settings, ShieldCheck, StickyNote, X,
} from 'lucide-react'

const toolIcons = [AppWindow, FileText, Palette, Globe, StickyNote, Clipboard, Bell, Settings]
const shortDescriptions: Record<string, string> = {
  'screen-recorder': 'Screen, window & audio',
  'pdf-tools': 'Read, edit & create',
  'color-picker': 'Pick, convert & save',
  'website-inspector': 'Technology & security',
  notes: 'Your ideas, always saved',
  clipboard: 'Useful text, within reach',
  reminders: 'Make time for what matters',
  settings: 'Make OmniTool yours',
}

type DashboardLayoutProps = {
  activeRouteId: string
  routes: RouteConfig[]
  onNavigate: (routeId: string) => void
  children: ReactNode
}

export function DashboardLayout({ activeRouteId, routes, onNavigate, children }: DashboardLayoutProps) {
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [helpOpen, setHelpOpen] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const searchContainer = useRef<HTMLDivElement>(null)
  const workspaceRef = useRef<HTMLElement>(null)
  const helpRef = useRef<HTMLDialogElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const activeRoute = routes.find((route) => route.id === activeRouteId) ?? routes[0]
  const platformKey = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'
  const filteredRoutes = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/)
    return routes.filter((route) => terms.every((term) =>
      [route.label, route.description, route.category].join(' ').toLowerCase().includes(term),
    ))
  }, [query, routes])
  const selectedRoute = filteredRoutes[Math.min(selectedIndex, filteredRoutes.length - 1)]

  const navigate = (routeId: string) => {
    workspaceRef.current?.scrollTo({ top: 0 })
    window.scrollTo({ top: 0 })
    onNavigate(routeId)
    setSearchOpen(false)
    setQuery('')
    setSelectedIndex(0)
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !helpRef.current?.open) {
        event.preventDefault()
        if (document.activeElement !== searchRef.current) returnFocus.current = document.activeElement as HTMLElement | null
        setSearchOpen(true)
        searchRef.current?.focus()
        searchRef.current?.select()
      }
      if (event.key === 'F1') {
        event.preventDefault()
        setSearchOpen(false)
        setHelpOpen(true)
      }
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && /^Digit[1-8]$/.test(event.code)) {
        const route = routes[Number(event.code.slice(-1)) - 1]
        if (route && !helpRef.current?.open) {
          event.preventDefault()
          workspaceRef.current?.scrollTo({ top: 0 })
          window.scrollTo({ top: 0 })
          onNavigate(route.id)
          setSearchOpen(false)
          setQuery('')
        }
      }
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!searchContainer.current?.contains(event.target as Node)) setSearchOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [onNavigate, routes])

  useEffect(() => {
    if (helpOpen) helpRef.current?.showModal()
    else helpRef.current?.close()
  }, [helpOpen])

  useEffect(() => {
    workspaceRef.current?.scrollTo({ top: 0 })
    window.scrollTo({ top: 0 })
  }, [activeRouteId])

  useEffect(() => {
    if (searchOpen && selectedRoute) document.getElementById(`tool-result-${selectedRoute.id}`)?.scrollIntoView({ block: 'nearest' })
  }, [searchOpen, selectedRoute])

  return (
    <div className="app-shell">
      <a className="skip-link" href="#workspace-content">Skip to workspace</a>
      <aside className="sidebar" aria-label="Workspace sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true"><BrandLogo size={42} /></span>
          <div><h1>OmniTool<span className="brand-period">.</span></h1><p>Local workspace</p></div>
        </div>
        <p className="nav-section-label">Workspace <span>{routes.length} tools</span></p>
        <nav className="nav-list" aria-label="Primary tools">
          {routes.map((route, index) => {
            const Icon = toolIcons[index] ?? AppWindow
            return (
              <button
                className={`nav-item ${route.id === activeRouteId ? 'is-active' : ''}`}
                key={route.id}
                aria-current={route.id === activeRouteId ? 'page' : undefined}
                aria-keyshortcuts={`Control+${index + 1} Meta+${index + 1}`}
                title={`${route.label} · ${platformKey}+${index + 1}\n${route.description}`}
                onClick={() => navigate(route.id)} type="button"
              >
                <span className="nav-icon" aria-hidden="true"><Icon size={19} /></span>
                <span className="nav-copy"><span className="nav-label">{route.label}</span>
                  <span className="nav-description">{shortDescriptions[route.id] ?? route.description}</span>
                </span>
              </button>
            )
          })}
        </nav>
        <div className="sidebar-bottom">
          <button className="shortcut-help" onClick={() => setHelpOpen(true)} type="button">
            <Keyboard size={17} aria-hidden="true" /><span>Keyboard shortcuts</span><kbd>F1</kbd>
          </button>
          <div className="sidebar-footer"><ShieldCheck size={19} aria-hidden="true" />
            <div><strong>Made for your desktop</strong><span>Your workspace stays local</span></div>
          </div>
        </div>
      </aside>
      <main className="workspace" ref={workspaceRef}>
        <header className="topbar">
          <div className="breadcrumb"><span>Workspace</span><span aria-hidden="true">/</span><h2>{activeRoute.label}</h2></div>
          <div className="topbar-actions">
            <div className="command-search" ref={searchContainer}>
              <label className="search">
                <Search size={17} aria-hidden="true" />
                <input ref={searchRef} aria-label="Search OmniTool" role="combobox" aria-autocomplete="list"
                  aria-expanded={searchOpen} aria-controls="tool-search-results"
                  aria-activedescendant={searchOpen && selectedRoute ? `tool-result-${selectedRoute.id}` : undefined}
                  autoComplete="off"
                  onFocus={(event) => {
                    if (event.relatedTarget instanceof HTMLElement) returnFocus.current = event.relatedTarget
                    setSearchOpen(true)
                  }}
                  onBlur={(event) => { if (!searchContainer.current?.contains(event.relatedTarget)) setSearchOpen(false) }}
                  onChange={(event) => { setQuery(event.target.value); setSelectedIndex(0); setSearchOpen(true) }}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') {
                      event.preventDefault()
                      setSearchOpen(false)
                      setQuery('')
                      searchRef.current?.blur()
                      returnFocus.current?.focus()
                    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                      event.preventDefault()
                      setSearchOpen(true)
                      const delta = event.key === 'ArrowDown' ? 1 : -1
                      setSelectedIndex((current) => filteredRoutes.length ? (current + delta + filteredRoutes.length) % filteredRoutes.length : 0)
                    } else if (event.key === 'Enter' && searchOpen && selectedRoute) {
                      event.preventDefault()
                      navigate(selectedRoute.id)
                      searchRef.current?.blur()
                      document.getElementById('workspace-content')?.focus({ preventScroll: true })
                    }
                  }}
                  placeholder="Find a tool…" type="text" value={query}
                />
                <kbd>{platformKey} K</kbd>
              </label>
              {searchOpen && (
                <div className="command-popover">
                  <div className="command-heading">{query ? 'Search results' : 'Jump to a tool'}<span>{filteredRoutes.length} results</span></div>
                  <div id="tool-search-results" className="command-results" role="listbox" aria-label="Search results">
                    {filteredRoutes.map((route, index) => {
                      const routeIndex = routes.findIndex((item) => item.id === route.id)
                      const Icon = toolIcons[routeIndex] ?? AppWindow
                      return (
                        <button key={route.id} id={`tool-result-${route.id}`} role="option"
                          aria-selected={selectedRoute?.id === route.id}
                          className={`command-result ${selectedRoute?.id === route.id ? 'is-selected' : ''}`}
                          onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setSelectedIndex(index)}
                          onClick={() => { navigate(route.id); searchRef.current?.blur(); document.getElementById('workspace-content')?.focus({ preventScroll: true }) }}
                          tabIndex={-1} type="button"
                        >
                          <span className="command-result-icon"><Icon size={19} aria-hidden="true" /></span>
                          <span><strong>{route.label}</strong><small>{route.description}</small></span><kbd>{platformKey} {routeIndex + 1}</kbd>
                        </button>
                      )
                    })}
                    {!filteredRoutes.length && <p className="command-empty">No tools found for “{query}”.<br /><span>Try “notes”, “PDF”, or “capture”.</span></p>}
                  </div>
                  <div className="command-footer"><span><ArrowUp size={12} /><ArrowDown size={12} /> navigate</span><span>↵ open</span><span>esc close</span></div>
                </div>
              )}
            </div>
            <button className="topbar-help" title="Keyboard shortcuts (F1)" aria-label="Keyboard shortcuts" onClick={() => setHelpOpen(true)} type="button"><Keyboard size={19} /></button>
          </div>
        </header>
        <div className="content" id="workspace-content" tabIndex={-1}>
          <div className="workspace-intro"><span className="workspace-category">{activeRoute.category}</span><span>{activeRoute.description}</span></div>
          {children}
          <footer className="workspace-footer"><span>OmniTool <span aria-hidden="true">·</span> A little less busywork.</span><button onClick={() => { setSearchOpen(true); searchRef.current?.focus() }} type="button">Explore tools <ArrowRight size={13} aria-hidden="true" /></button></footer>
        </div>
      </main>
      <dialog ref={helpRef} className="shortcuts-dialog" aria-labelledby="shortcuts-title" onClose={() => setHelpOpen(false)} onCancel={() => setHelpOpen(false)} onClick={(event) => { if (event.target === event.currentTarget) setHelpOpen(false) }}>
        <div className="shortcuts-heading"><div><span className="workspace-category">WORK SMARTER</span><h2 id="shortcuts-title">Keyboard shortcuts</h2></div><button className="icon-button" aria-label="Close shortcuts" onClick={() => setHelpOpen(false)} autoFocus type="button"><X size={19} /></button></div>
        <p className="shortcuts-description">Keep your hands on the keyboard.</p>
        <dl className="shortcut-list">
          <div><dt>Find and open a tool</dt><dd><kbd>{platformKey}</kbd><kbd>K</kbd></dd></div>
          <div><dt>Show keyboard shortcuts</dt><dd><kbd>F1</kbd></dd></div>
          <div><dt>Start or stop recording</dt><dd><kbd>{platformKey}</kbd><kbd>Shift</kbd><kbd>R</kbd></dd></div>
          <div><dt>Save current note</dt><dd><kbd>{platformKey}</kbd><kbd>S</kbd></dd></div>
          <div><dt>Close search or a dialog</dt><dd><kbd>Esc</kbd></dd></div>
        </dl>
        <h3>Switch tools</h3>
        <dl className="shortcut-list shortcut-tools">{routes.map((route, index) => <div key={route.id}><dt>{route.label}</dt><dd><kbd>{platformKey}</kbd><kbd>{index + 1}</kbd></dd></div>)}</dl>
        <p className="shortcuts-note">The recording shortcut works while OmniTool is running, including from other apps.</p>
      </dialog>
    </div>
  )
}
