import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { RouteConfig } from '../app/routes'
import { BrandLogo } from '../shared/components/BrandLogo'
import {
  AppWindow, ArrowDown, ArrowUp, Bell, Clipboard, FileText, Film, Globe, Grid2X2,
  Image, Keyboard, Palette, Search, Settings, StickyNote, X, type LucideIcon,
} from 'lucide-react'

const icons: Record<string, LucideIcon> = {
  'screen-recorder': AppWindow, 'pdf-tools': FileText, 'color-picker': Palette,
  'website-inspector': Globe, notes: StickyNote, clipboard: Clipboard,
  reminders: Bell, settings: Settings, 'file-studio': Image, 'video-studio': Film, 'resume-builder': FileText,
}
const routeKey = (index: number) => index >= 0 && index < 10 ? (index + 1) % 10 : undefined

type Props = {
  activeRouteId: string
  routes: RouteConfig[]
  onNavigate(routeId: string): void
  onOpenPdf(): void
  children: ReactNode
}

export function DashboardLayout({ activeRouteId, routes, onNavigate, onOpenPdf, children }: Props) {
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [index, setIndex] = useState(0)
  const search = useRef<HTMLInputElement>(null)
  const searchContainer = useRef<HTMLDivElement>(null)
  const catalog = useRef<HTMLDialogElement>(null)
  const help = useRef<HTMLDialogElement>(null)
  const previousFocus = useRef<HTMLElement | null>(null)
  const activeRoute = routes.find((route) => route.id === activeRouteId) ?? routes[0]
  const key = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'
  const matches = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/)
    return routes.filter((route) => {
      const haystack = [route.label, route.description, route.category].join(' ').toLowerCase()
      return terms.every((term) => haystack.includes(term))
    })
  }, [query, routes])
  const selection = matches[Math.min(index, matches.length - 1)]

  const closeSearch = () => { setSearchOpen(false); setQuery(''); setIndex(0) }
  const focusWorkspace = () => document.getElementById('workspace-content')?.focus({ preventScroll: true })
  const openTool = useCallback((id: string) => {
    catalog.current?.close()
    closeSearch()
    onNavigate(id)
    window.scrollTo({ top: 0 })
    focusWorkspace()
  }, [onNavigate])
  const openSearch = useCallback(() => {
    if (document.querySelector('dialog[open]')) return
    if (document.activeElement !== search.current) previousFocus.current = document.activeElement as HTMLElement
    setSearchOpen(true)
    search.current?.focus()
    search.current?.select()
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const dialogOpen = document.querySelector('dialog[open]')
      if (dialogOpen) return
      const command = event.ctrlKey || event.metaKey
      const pressed = event.key.toLowerCase()
      if (event.key === 'F1') {
        event.preventDefault()
        closeSearch()
        help.current?.showModal()
      } else if (command && !event.altKey && !event.shiftKey && pressed === 'k') {
        event.preventDefault()
        openSearch()
      } else if (command && !event.altKey && !event.shiftKey && pressed === 'o' && window.omniTool) {
        event.preventDefault()
        onOpenPdf()
      } else if (command && !event.altKey && !event.shiftKey && /^Digit[0-9]$/.test(event.code)) {
        const route = routes[(Number(event.code.slice(-1)) + 9) % 10]
        if (!route) return
        event.preventDefault()
        openTool(route.id)
      }
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!searchContainer.current?.contains(event.target as Node)) closeSearch()
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    const unsubscribe = window.omniTool?.tools.onOpenToolSearch(openSearch)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
      unsubscribe?.()
    }
  }, [onOpenPdf, openSearch, openTool, routes])

  useEffect(() => {
    if (searchOpen && selection) document.getElementById('tool-' + selection.id)?.scrollIntoView({ block: 'nearest' })
  }, [searchOpen, selection])

  return <div className="compact-shell">
    <a className="skip-link" href="#workspace-content">Skip to workspace</a>
    <header className="compact-bar">
      <div className="compact-bar-inner">
        <button className="compact-brand" aria-label="OmniTool, browse tools" type="button" onClick={() => catalog.current?.showModal()}>
          <BrandLogo size={35} /><span>OmniTool</span>
        </button>
        <nav className="compact-nav" aria-label="Workspace shortcuts">
          <button type="button" aria-current={activeRouteId === 'pdf-tools' ? 'page' : undefined} onClick={() => openTool('pdf-tools')}><FileText size={16} /><span>PDFs</span></button>
          <button type="button" aria-current={activeRouteId === 'file-studio' ? 'page' : undefined} onClick={() => openTool('file-studio')}><Image size={16} /><span>File Studio</span></button>
          <button type="button" aria-label="Video Studio" aria-current={activeRouteId === 'video-studio' ? 'page' : undefined} onClick={() => openTool('video-studio')}><Film size={16} /><span>Video Studio</span></button>
          <button type="button" onClick={() => { closeSearch(); catalog.current?.showModal() }}><Grid2X2 size={16} /><span>All tools</span></button>
        </nav>
        <div className="compact-actions">
          <div className="command-search" ref={searchContainer}>
            <label className="search compact-search">
              <Search size={16} aria-hidden="true" />
              <input
                ref={search} role="combobox" aria-label="Search OmniTool" aria-autocomplete="list"
                aria-controls={searchOpen ? 'tool-search-results' : undefined} aria-expanded={searchOpen}
                aria-activedescendant={searchOpen && selection ? 'tool-' + selection.id : undefined}
                placeholder="Find a tool..." autoComplete="off" value={query}
                onFocus={() => setSearchOpen(true)}
                onBlur={(event) => { if (!searchContainer.current?.contains(event.relatedTarget)) closeSearch() }}
                onChange={(event) => { setQuery(event.target.value); setIndex(0); setSearchOpen(true) }}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.preventDefault()
                    closeSearch()
                    search.current?.blur()
                    previousFocus.current?.focus()
                  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault()
                    const delta = event.key === 'ArrowDown' ? 1 : -1
                    setSearchOpen(true)
                    setIndex((current) => matches.length ? (current + delta + matches.length) % matches.length : 0)
                  } else if (event.key === 'Enter' && searchOpen && selection) {
                    event.preventDefault()
                    openTool(selection.id)
                  }
                }}
              />
              <kbd>{key} K</kbd>
            </label>
            {searchOpen && <div className="command-popover">
              <div className="command-results" id="tool-search-results" role="listbox" aria-label="Search results">
                {matches.map((route, position) => {
                  const Icon = icons[route.id] ?? AppWindow
                  return <button key={route.id} id={'tool-' + route.id} className={'command-result' + (selection === route ? ' is-selected' : '')}
                    type="button" role="option" aria-selected={selection === route} tabIndex={-1}
                    onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setIndex(position)} onClick={() => openTool(route.id)}>
                    <span className="command-result-icon"><Icon size={18} /></span>
                    <span><strong>{route.label}</strong><small>{route.description}</small></span>
                    {routeKey(routes.indexOf(route)) !== undefined && <kbd>{key} {routeKey(routes.indexOf(route))}</kbd>}
                  </button>
                })}
                {!matches.length && <p className="command-empty">No tools match “{query}”.</p>}
              </div>
              <div className="command-footer"><span><ArrowUp size={12} /><ArrowDown size={12} /> Navigate</span><span>Enter to open</span></div>
            </div>}
          </div>
          <button className="icon-button compact-help" title="Keyboard shortcuts (F1)" aria-label="Keyboard shortcuts" type="button" onClick={() => help.current?.showModal()}><Keyboard size={19} /></button>
        </div>
      </div>
    </header>

    <main className="compact-content" id="workspace-content" aria-label={activeRoute.label} tabIndex={-1}>
      {children}
    </main>

    <dialog ref={catalog} className="compact-dialog" aria-labelledby="tool-catalog-title" onClick={(event) => { if (event.target === event.currentTarget) catalog.current?.close() }}>
      <div className="compact-dialog-heading"><h2 id="tool-catalog-title">All tools</h2>
        <button className="icon-button" aria-label="Close tool menu" type="button" onClick={() => catalog.current?.close()} autoFocus><X size={19} /></button>
      </div>
      <nav className="tool-catalog" aria-label="Primary tools">
        {routes.map((route, position) => {
          const Icon = icons[route.id] ?? AppWindow
          return <button className="tool-catalog-card" key={route.id} type="button" aria-current={route.id === activeRouteId ? 'page' : undefined} onClick={() => openTool(route.id)}>
            <span className="tool-card-icon"><Icon size={20} /></span>{routeKey(position) !== undefined && <kbd>{key} {routeKey(position)}</kbd>}
            <strong>{route.label}</strong><small>{route.description}</small>
          </button>
        })}
      </nav>
    </dialog>

    <dialog ref={help} className="compact-dialog compact-shortcuts" aria-labelledby="shortcuts-title" onClick={(event) => { if (event.target === event.currentTarget) help.current?.close() }}>
      <div className="compact-dialog-heading"><h2 id="shortcuts-title">Keyboard shortcuts</h2><button className="icon-button" aria-label="Close shortcuts" type="button" onClick={() => help.current?.close()} autoFocus><X size={19} /></button></div>
      <dl className="shortcut-list">
        <div><dt>Find and open a tool</dt><dd><kbd>{key}</kbd><kbd>K</kbd></dd></div>
        <div><dt>Open PDFs</dt><dd><kbd>{key}</kbd><kbd>O</kbd></dd></div>
        <div><dt>Open tool search from any app</dt><dd><kbd>{key}</kbd><kbd>Shift</kbd><kbd>Space</kbd></dd></div>
        <div><dt>Pick a desktop color</dt><dd><kbd>{key}</kbd><kbd>Shift</kbd><kbd>C</kbd></dd></div>
        <div><dt>Start or stop recording</dt><dd><kbd>{key}</kbd><kbd>Shift</kbd><kbd>R</kbd></dd></div>
        <div><dt>Save current note</dt><dd><kbd>{key}</kbd><kbd>S</kbd></dd></div>
        <div><dt>Show keyboard shortcuts</dt><dd><kbd>F1</kbd></dd></div>
      </dl>
      <h3>Switch tools</h3>
      <dl className="shortcut-list shortcut-tools">{routes.slice(0, 10).map((route, position) => <div key={route.id}><dt>{route.label}</dt><dd><kbd>{key}</kbd><kbd>{routeKey(position)}</kbd></dd></div>)}</dl>
    </dialog>
  </div>
}
