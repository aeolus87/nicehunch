import { Brand } from './Brand'
import { useState, useRef } from 'react'
import { NavIcon } from '../features/NavIcon'

export const pages = [
  ['overview', 'Overview'],
  ['chat', 'Research'],
  ['conversation', 'Chat'],
  ['leads', 'Leads'],
  ['watchlists', 'Watchlists'],
  ['reports', 'Reports'],
  ['templates', 'Templates'],
  ['connections', 'Connections'],
  ['billing', 'Usage & Billing'],
]
type Props = {
  active: string
  menuOpen: boolean
  setMenuOpen: (open: boolean) => void
  collapsed: boolean
  onToggle: () => void
  sample: boolean
  switchWorkspace: () => void
}

export function Sidebar({
  active,
  menuOpen,
  setMenuOpen,
  collapsed,
  onToggle,
  sample,
  switchWorkspace,
}: Props) {
  const mobileToggle = useRef<HTMLButtonElement>(null)
  const [hint, setHint] = useState<{ label: string; top: number } | null>(null)
  const show = (el: HTMLElement, label: string) => {
    if (collapsed) {
      const rect = el.getBoundingClientRect()
      setHint({ label, top: rect.top + rect.height / 2 })
    }
  }
  const dismiss = () => setHint(null)
  return (
    <>
      <nav
        className={'rail workspace-rail' + (menuOpen ? ' menu-open' : '')}
        aria-label="Main navigation"
        onScroll={dismiss}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            dismiss()
            if (menuOpen) {
              setMenuOpen(false)
              mobileToggle.current?.focus()
            }
          }
        }}
      >
        <div className="brand-row">
          <a
            className="brand"
            href="#chat"
            aria-label="NiceHunch"
            onClick={() => setMenuOpen(false)}
          >
            <Brand variant="cream" className="rail-wordmark" decorative />
            <Brand variant="icon" className="rail-icon" decorative />
          </a>
        </div>
        <button
          ref={mobileToggle}
          type="button"
          className="mobile-menu"
          aria-expanded={menuOpen}
          aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
          onClick={() => setMenuOpen(!menuOpen)}
        >
          {pages.find(([id]) => id === active)?.[1] || 'Research'} <span aria-hidden="true">⌄</span>
        </button>
        {pages.map(([id, label]) => (
          <a
            key={id}
            href={'#' + id}
            title={label}
            aria-label={label}
            aria-current={id === active ? 'page' : undefined}
            className={id === active ? 'selected' : ''}
            onClick={() => {
              setMenuOpen(false)
              dismiss()
            }}
            onPointerEnter={(e) => show(e.currentTarget, label)}
            onPointerLeave={dismiss}
            onFocus={(e) => show(e.currentTarget, label)}
            onBlur={dismiss}
          >
            <span className="nav-mark">
              <NavIcon id={id} />
            </span>
            <span className="nav-label">{label}</span>
          </a>
        ))}
        <button
          className="rail-toggle"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          onClick={() => {
            dismiss()
            onToggle()
          }}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          >
            <rect x="3" y="4" width="18" height="16" rx="3" />
            <path d="M9 4v16" />
            <path className="toggle-arrow" d="m16 9-3 3 3 3" />
          </svg>
          <span className="nav-label">Collapse sidebar</span>
        </button>
        <button
          className="rail-bottom workspace-switch"
          title="Switch between sample reports and workspace reports"
          aria-label={
            'Switch workspace report mode. Current mode: ' +
            (sample ? 'Sample reports' : 'Workspace reports')
          }
          onClick={switchWorkspace}
        >
          <b aria-hidden="true">{sample ? 'A' : 'W'}</b>
          <span className="workspace-name">
            {sample ? 'Acme Growth' : 'My workspace'}
            <small>{sample ? 'Sample reports' : 'Workspace reports'}</small>
          </span>
        </button>
      </nav>
      {collapsed && hint && (
        <span className="rail-hint" aria-hidden="true" style={{ top: hint.top }}>
          {hint.label}
        </span>
      )}
    </>
  )
}
