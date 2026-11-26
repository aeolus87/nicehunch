import { useEffect, useRef, type ReactNode } from 'react'
import './controls.css'

export { Select } from './Select'

export function Modal({
  title,
  subtitle,
  closeLabel,
  onClose,
  children,
}: {
  subtitle?: string
  title: string
  closeLabel: string
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog.showModal()
    return () => {
      dialog.close()
      opener?.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className="ui-modal"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const box = e.currentTarget.getBoundingClientRect()
          if (
            e.clientX < box.left ||
            e.clientX > box.right ||
            e.clientY < box.top ||
            e.clientY > box.bottom
          )
            onClose()
        }
      }}
    >
      <header>
        <div>
          <h2>{title}</h2>
          {subtitle && <p className="modal-subtitle">{subtitle}</p>}
        </div>
        <button
          autoFocus
          type="button"
          className="modal-close"
          aria-label={closeLabel}
          onClick={onClose}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="m6 6 12 12 M18 6 6 18" />
          </svg>
        </button>
      </header>
      <div className="modal-content">{children}</div>
    </dialog>
  )
}

export function SelectionBox({
  label,
  checked,
  mixed = false,
  disabled = false,
  onChange,
}: {
  label: string
  checked: boolean
  mixed?: boolean
  disabled?: boolean
  onChange: () => void
}) {
  return (
    <label className="selection-box">
      <input
        type="checkbox"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        ref={(input) => {
          if (input) input.indeterminate = mixed
        }}
        onChange={onChange}
      />
    </label>
  )
}

export function PublicContact({
  forumPost,
  email,
  phone,
  compact = false,
}: {
  forumPost?: { url: string; forum: string; author: string }
  email?: string
  phone?: string
  compact?: boolean
}) {
  return (
    <span className={compact ? 'contact-shortcuts' : 'contact-list'}>
      {email && (
        <a
          href={'mailto:' + encodeURIComponent(email)}
          title={compact ? email : undefined}
          aria-label={compact ? 'Email ' + email : undefined}
        >
          {compact && (
            <svg aria-hidden="true" viewBox="0 0 20 20">
              <rect x="2" y="4" width="16" height="12" rx="2" />
              <path d="m3 5 7 5 7-5" />
            </svg>
          )}
          {!compact && email}
        </a>
      )}
      {phone &&
        (/^[+\d ().-]+$/.test(phone) ? (
          <a
            href={'tel:' + phone.replace(/[^+\d]/g, '')}
            title={compact ? phone : undefined}
            aria-label={compact ? 'Call ' + phone : undefined}
          >
            {compact && (
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="M4 3h4l2 5-3 2a16 16 0 0 0 7 7l2-3 5 2v4c0 1-1 2-2 2C10 21 3 14 2 5c0-1 1-2 2-2Z" />
              </svg>
            )}
            {!compact && phone}
          </a>
        ) : (
          <span>{phone}</span>
        ))}
      {forumPost && (
        <a
          href={forumPost.url}
          target="_blank"
          rel="noreferrer"
          title={'Open ' + forumPost.author + '’s post on ' + forumPost.forum}
          aria-label={'Open ' + forumPost.author + '’s post on ' + forumPost.forum}
        >
          {compact ? (
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="M20 15a3 3 0 0 1-3 3H9l-5 3V6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3z" />
            </svg>
          ) : (
            'Open post on ' + forumPost.forum
          )}
        </a>
      )}
      {!email && !phone && !forumPost && <span>No listed email or phone</span>}
    </span>
  )
}
