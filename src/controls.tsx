import { useEffect, useRef, type ReactNode } from 'react'
import { ChevronDown, X } from 'lucide-react'

export function Select({
  label,
  value,
  options,
  onChange,
  icon,
  unavailable = [],
  placeholder,
}: {
  label: string
  value: string
  options: string[]
  onChange: (v: string) => void
  unavailable?: string[]
  placeholder?: string
  icon?: ReactNode
}) {
  return (
    <span className={'select-wrap' + (icon ? ' has-icon' : '')}>
      {icon}
      <select
        aria-label={label}
        value={value}
        disabled={!options.length}
        onChange={(e) => onChange(e.target.value)}
      >
        {!options.length && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o} value={o} disabled={unavailable.includes(o)}>
            {o}
            {unavailable.includes(o) && ' (no text generation)'}
          </option>
        ))}
      </select>
      <ChevronDown size={14} className="chevron" />
    </span>
  )
}

export function Dialog({
  title,
  close,
  children,
  wide = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'modal wide' : 'modal'}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
      aria-label={title}
    >
      <div className="modal-inner">
        <div className="modal-heading">
          <h2>{title}</h2>
          <button
            aria-label="Close dialog"
            className="icon-button"
            onClick={close}
          >
            <X size={19} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
