import {
  Children,
  isValidElement,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import './select.css'

type Props = {
  'aria-label': string
  value?: string
  disabled?: boolean
  children: ReactNode
  onValueChange: (value: string) => void
}

export function Select({ value, disabled, children, onValueChange, 'aria-label': label }: Props) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const prefix = useRef({ text: '', time: 0 })
  const options = Children.toArray(children).flatMap((child) => {
    if (!isValidElement<{ value?: string; children: string }>(child)) return []
    return [{ label: child.props.children, value: child.props.value ?? child.props.children }]
  })
  const selected = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  )
  const [active, setActive] = useState<number | null>(null)
  const open = active !== null && !disabled
  function choose(index: number) {
    setActive(null)
    if (options[index] && options[index].value !== value) onValueChange(options[index].value)
    trigger.current?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    if (!open) return
    const anchor = trigger.current!,
      popup = menu.current!
    function position() {
      const rect = anchor.getBoundingClientRect()
      const above = rect.top - 10,
        below = window.innerHeight - rect.bottom - 10
      const flip = below < Math.min(240, popup.scrollHeight) && above > below
      popup.style.maxHeight = Math.min(252, Math.max(36, flip ? above : below)) + 'px'
      popup.style.minWidth = Math.min(rect.width, innerWidth - 16) + 'px'
      popup.style.left = Math.max(8, Math.min(rect.left, innerWidth - popup.offsetWidth - 8)) + 'px'
      popup.style.top = (flip ? rect.top - popup.offsetHeight - 4 : rect.bottom + 4) + 'px'
    }
    function outside(event: PointerEvent) {
      if (!anchor.contains(event.target as Node) && !popup.contains(event.target as Node))
        setActive(null)
    }
    position()
    window.addEventListener('resize', position)
    document.addEventListener('scroll', position, true)
    document.addEventListener('pointerdown', outside, true)
    return () => {
      window.removeEventListener('resize', position)
      document.removeEventListener('scroll', position, true)
      document.removeEventListener('pointerdown', outside, true)
    }
  }, [open])
  useLayoutEffect(() => {
    const popup = menu.current,
      item = active === null ? null : (popup?.children[active] as HTMLElement | undefined)
    if (!popup || !item) return
    if (item.offsetTop < popup.scrollTop) popup.scrollTop = item.offsetTop
    else if (item.offsetTop + item.offsetHeight > popup.scrollTop + popup.clientHeight)
      popup.scrollTop = item.offsetTop + item.offsetHeight - popup.clientHeight
  }, [active])
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="picker-trigger"
        role="combobox"
        aria-label={label}
        aria-controls={open ? id : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-activedescendant={open ? id + '-' + active : undefined}
        disabled={disabled}
        onClick={() => setActive(open ? null : selected)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && open) {
            e.preventDefault()
            e.stopPropagation()
            setActive(null)
            return
          }
          if (e.key === 'Tab') {
            setActive(null)
            return
          }
          if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault()
            if (open) choose(active!)
            else setActive(selected)
            return
          }
          if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
            e.preventDefault()
            if (e.key === 'Home') setActive(0)
            else if (e.key === 'End') setActive(options.length - 1)
            else
              setActive(
                open
                  ? Math.min(
                      options.length - 1,
                      Math.max(0, active! + (e.key === 'ArrowDown' ? 1 : -1)),
                    )
                  : selected,
              )
            return
          }
          if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
            const now = Date.now()
            prefix.current = {
              text:
                (now - prefix.current.time < 600 ? prefix.current.text : '') + e.key.toLowerCase(),
              time: now,
            }
            const index = options.findIndex((o) =>
              o.label.toLowerCase().startsWith(prefix.current.text),
            )
            if (index >= 0) setActive(index)
          }
        }}
      >
        <span>{options[selected]?.label}</span>
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12">
          <path d="m3 4.5 3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </button>
      {open &&
        createPortal(
          <div ref={menu} className="picker-menu" id={id} role="listbox" aria-label={label}>
            {options.map((option, i) => (
              <div
                key={option.value}
                id={id + '-' + i}
                role="option"
                aria-selected={i === selected}
                data-active={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  choose(i)
                }}
              >
                <span>{option.label}</span>
                {i === selected && <span aria-hidden="true">✓</span>}
              </div>
            ))}
          </div>,
          trigger.current?.closest('dialog') ?? document.body,
        )}
    </>
  )
}
