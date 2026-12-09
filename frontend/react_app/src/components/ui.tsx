import clsx from 'clsx'
import { AlertTriangle, CheckCircle2, Loader2, X } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Mode } from '../lib/api'

export function Button({
  variant = 'primary',
  size = 'md',
  loading,
  icon,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; size?: 'sm' | 'md'; loading?: boolean; icon?: ReactNode }) {
  return (
    <button
      {...props}
      disabled={props.disabled || loading}
      className={clsx(
        'inline-flex items-center justify-center gap-2 rounded-control font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45',
        size === 'sm' ? 'h-8 px-3 text-sm' : 'h-10 px-4 text-sm',
        variant === 'primary' && 'bg-ink text-white hover:bg-ink-soft',
        variant === 'secondary' && 'border border-rule-strong bg-sheet text-ink hover:bg-inset',
        variant === 'ghost' && 'text-pencil hover:bg-inset hover:text-ink',
        variant === 'danger' && 'border border-bad/40 bg-sheet text-bad hover:bg-bad-soft',
        className,
      )}
    >
      {loading ? <Loader2 size={15} className="animate-spin" /> : icon}
      {children}
    </button>
  )
}

/** A sheet on the table. `flush` removes the inner padding for edge-to-edge content (images, tables). */
export function Card({ title, subtitle, actions, className, children, flush }: { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; className?: string; children: ReactNode; flush?: boolean }) {
  return (
    <section className={clsx('rounded-panel border border-rule bg-sheet', flush ? '' : 'p-5', className)}>
      {(title || actions) && (
        <header className={clsx('flex flex-wrap items-start justify-between gap-x-4 gap-y-2', flush ? 'border-b border-rule px-5 py-4' : 'mb-4')}>
          <div className="min-w-0">
            {title && <h3 className="text-base font-semibold text-ink">{title}</h3>}
            {subtitle && <p className="mt-0.5 text-sm text-pencil">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

/** Small factual label. Colour only when it carries a state; everything else stays neutral. */
export function Badge({ tone = 'gray', children, title }: { tone?: 'gray' | 'green' | 'amber' | 'blue' | 'red' | 'violet'; children: ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className={clsx(
        'inline-flex max-w-full items-center gap-1 truncate rounded-[3px] px-1.5 py-px text-xs font-medium',
        (tone === 'gray' || tone === 'blue' || tone === 'violet') && 'bg-inset text-ink-soft ring-1 ring-inset ring-rule',
        tone === 'green' && 'bg-ok-soft text-ok',
        tone === 'amber' && 'bg-warn-soft text-warn',
        tone === 'red' && 'bg-bad-soft text-bad',
      )}
    >
      {children}
    </span>
  )
}

export function StatusDot({ tone }: { tone: 'ok' | 'warn' | 'bad' | 'idle' }) {
  return (
    <span
      aria-hidden
      className={clsx('inline-block h-1.5 w-1.5 shrink-0 rounded-full', tone === 'ok' && 'bg-ok', tone === 'warn' && 'bg-warn', tone === 'bad' && 'bg-bad', tone === 'idle' && 'bg-rule-strong')}
    />
  )
}

export const formatMs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`)
export const shortModel = (model?: string | null) => model?.replace(/:free$/, '').split('/').pop() ?? ''

/** Who produced an answer: the model that answered, or a plain note that no model was reachable. */
export function ModeBadge({ mode, model, ms }: { mode: Mode; model?: string | null; ms?: number }) {
  const ai = mode === 'ai'
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-pencil" title={ai ? `Answered by ${model}` : 'No AI model was reachable, so this answer was computed without one'}>
      <StatusDot tone={ai ? 'ok' : 'warn'} />
      <span className={ai ? 'text-ink-soft' : 'text-warn'}>{ai ? shortModel(model) : 'Answered without AI'}</span>
      {ms !== undefined && <span className="tabular-nums">{formatMs(ms)}</span>}
    </span>
  )
}

export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={clsx('prose-vq', className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: ({ ...props }) => <a {...props} target="_blank" rel="noreferrer" /> }}>
        {children}
      </ReactMarkdown>
    </div>
  )
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 text-sm text-pencil" role="status">
      <Loader2 size={15} className="animate-spin text-ink" />
      {label}
    </div>
  )
}

export function EmptyState({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-start px-1 py-8">
      <div className="mb-3 text-rule-strong">{icon}</div>
      <p className="font-semibold text-ink">{title}</p>
      {children && <div className="mt-1 max-w-md text-sm text-pencil">{children}</div>}
    </div>
  )
}

export function Alert({ tone, children, onClose }: { tone: 'error' | 'success' | 'warning'; children: ReactNode; onClose?: () => void }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={clsx(
        'flex items-start gap-2.5 rounded-control border-l-[3px] bg-sheet px-3 py-2.5 text-sm text-ink ring-1 ring-inset ring-rule',
        tone === 'error' && 'border-l-bad',
        tone === 'success' && 'border-l-ok',
        tone === 'warning' && 'border-l-warn',
      )}
    >
      {tone === 'success' ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-ok" /> : <AlertTriangle size={16} className={clsx('mt-0.5 shrink-0', tone === 'error' ? 'text-bad' : 'text-warn')} />}
      <div className="min-w-0 flex-1 break-words">{children}</div>
      {onClose && (
        <button onClick={onClose} className="shrink-0 text-pencil hover:text-ink" aria-label="Dismiss">
          <X size={16} />
        </button>
      )}
    </div>
  )
}

const field = 'w-full rounded-control border border-rule-strong bg-sheet px-3 text-sm text-ink placeholder:text-pencil/70 hover:border-pencil/60 focus:border-ink focus:outline-none focus:ring-1 focus:ring-ink disabled:bg-inset'

export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={clsx(field, 'resize-y py-2', props.className)} />
}

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={clsx(field, 'h-10', props.className)} />
}

export function Meter({ label, value, max = 100, tone }: { label: string; value: number; max?: number; tone: string }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100))
  return (
    <div>
      <div className="mb-1 flex justify-between text-sm">
        <span className="text-pencil">{label}</span>
        <span className="tabular-nums text-ink">
          {value}
          {max === 100 ? '' : ` / ${max}`}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-inset ring-1 ring-inset ring-rule">
        <div className={clsx('h-full rounded-full transition-[width] duration-500', tone)} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

/** Label / value rows separated by hairlines: how results read on a lab report. */
export function Facts({ rows }: { rows: Array<[ReactNode, ReactNode] | false | null | undefined | ''> }) {
  const shown = rows.filter(Boolean) as Array<[ReactNode, ReactNode]>
  return (
    <dl className="divide-y divide-rule border-y border-rule">
      {shown.map(([label, value], i) => (
        <div key={i} className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-4 py-2.5 text-sm">
          <dt className="text-pencil">{label}</dt>
          <dd className="min-w-0 text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
