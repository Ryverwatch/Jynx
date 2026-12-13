import { createElement, useEffect, useRef, type ButtonHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'

export function Action({ tone = 'default', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'default' | 'danger' | 'primary' }) {
  return createElement('button', {
    type: 'button', ...props,
    className: `rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-accent ${tone === 'danger' ? 'bg-accent text-fg hover:bg-accent-hover' : tone === 'primary' ? 'bg-fg text-bg hover:bg-fg/90' : 'bg-surface-2 text-fg hover:bg-surface-3'} ${className}`,
  })
}

export function Copy({ heading = false, className = '', children }: { heading?: boolean; className?: string; children: ReactNode }) {
  const color = /\btext-(fg(?:-muted|-dim)?|red|green)\b/.test(className) ? '' : heading ? 'text-fg' : 'text-fg-muted'
  return createElement(heading ? 'h2' : 'p', { className: `${heading ? 'text-xl font-semibold' : 'text-sm leading-relaxed'} ${color} ${className}` }, children)
}

export function ReasonField(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return createElement('textarea', { ...props, className: 'w-full min-h-28 rounded-lg border border-border bg-bg p-3 text-sm text-fg placeholder:text-fg-dim focus:outline-none focus:border-accent resize-y' })
}

export function ReasonSelect(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return createElement('select', { ...props, className: 'w-full rounded-lg border border-border bg-bg p-3 text-sm text-fg focus:outline-none focus:border-accent' })
}

export function ReasonOption({ children, value }: { children: ReactNode; value: string }) {
  return createElement('option', { value }, children)
}

export function ModerationModal({ titleId, children, onClose }: { titleId: string; children: ReactNode; onClose?: () => void }) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const focusable = () => Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), textarea, select, [tabindex="0"]') || [])
    ;(focusable()[0] || panel.current)?.focus({ preventScroll: true })
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && onClose) { event.preventDefault(); onClose() }
      if (event.key !== 'Tab') return
      const items = focusable()
      if (!items.length) { event.preventDefault(); return }
      const first = items[0], last = items[items.length - 1]
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); previous?.focus() }
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-5 backdrop-blur-sm">
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className="w-full max-w-md max-h-full overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-2xl space-y-5">
        {children}
      </div>
    </div>
  )
}
