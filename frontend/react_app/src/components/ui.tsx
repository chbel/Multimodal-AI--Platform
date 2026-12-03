import clsx from 'clsx'
import { AlertTriangle, CheckCircle2, Cpu, Loader2, Sparkles, X } from 'lucide-react'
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
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400',
        size === 'sm' ? 'px-3 py-1.5 text-sm' : 'px-4 py-2 text-sm',
        variant === 'primary' && 'bg-brand-600 text-white hover:bg-brand-500',
        variant === 'secondary' && 'border border-gray-700 bg-gray-800 text-gray-100 hover:bg-gray-700',
        variant === 'ghost' && 'text-gray-300 hover:bg-gray-800 hover:text-white',
        variant === 'danger' && 'border border-red-900 bg-red-950/60 text-red-200 hover:bg-red-900/60',
        className,
      )}
    >
      {loading ? <Loader2 size={16} className="animate-spin" /> : icon}
      {children}
    </button>
  )
}

export function Card({ title, subtitle, actions, className, children }: { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={clsx('rounded-2xl border border-gray-800 bg-gray-900/60 p-5 shadow-xl backdrop-blur', className)}>
      {(title || actions) && (
        <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            {title && <h3 className="text-base font-semibold text-white">{title}</h3>}
            {subtitle && <p className="mt-0.5 text-sm text-gray-400">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

export function Badge({ tone = 'gray', children, title }: { tone?: 'gray' | 'green' | 'amber' | 'blue' | 'red' | 'violet'; children: ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className={clsx(
        'inline-flex max-w-full items-center gap-1 truncate rounded-full border px-2 py-0.5 text-xs font-medium',
        tone === 'gray' && 'border-gray-700 bg-gray-800 text-gray-300',
        tone === 'green' && 'border-emerald-800 bg-emerald-950/60 text-emerald-300',
        tone === 'amber' && 'border-amber-800 bg-amber-950/60 text-amber-300',
        tone === 'blue' && 'border-brand-800 bg-brand-900/40 text-brand-200',
        tone === 'red' && 'border-red-800 bg-red-950/60 text-red-300',
        tone === 'violet' && 'border-violet-800 bg-violet-950/60 text-violet-300',
      )}
    >
      {children}
    </span>
  )
}

/** Shows who produced an answer: a real model or the rule-based fallback. */
export function ModeBadge({ mode, model, ms }: { mode: Mode; model?: string | null; ms?: number }) {
  const ai = mode === 'ai'
  const short = model?.replace(/:free$/, '').split('/').pop()
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge tone={ai ? 'green' : 'amber'} title={ai ? `Answered by ${model}` : 'No AI model was reachable: rule-based fallback'}>
        {ai ? <Sparkles size={12} /> : <Cpu size={12} />}
        {ai ? short : mode === 'extractive' ? 'extractive fallback' : 'rule-based fallback'}
      </Badge>
      {ms !== undefined && <Badge>{ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`}</Badge>}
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
    <div className="flex items-center gap-2 text-sm text-gray-400">
      <Loader2 size={16} className="animate-spin text-brand-400" />
      {label}
    </div>
  )
}

export function EmptyState({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-gray-800 px-6 py-10 text-center">
      <div className="mb-3 text-gray-500">{icon}</div>
      <p className="font-medium text-gray-200">{title}</p>
      {children && <div className="mt-1 max-w-md text-sm text-gray-400">{children}</div>}
    </div>
  )
}

export function Alert({ tone, children, onClose }: { tone: 'error' | 'success' | 'warning'; children: ReactNode; onClose?: () => void }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={clsx(
        'flex items-start gap-2 rounded-lg border px-3 py-2 text-sm',
        tone === 'error' && 'border-red-900 bg-red-950/50 text-red-200',
        tone === 'success' && 'border-emerald-900 bg-emerald-950/50 text-emerald-200',
        tone === 'warning' && 'border-amber-900 bg-amber-950/40 text-amber-200',
      )}
    >
      {tone === 'success' ? <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> : <AlertTriangle size={16} className="mt-0.5 shrink-0" />}
      <div className="min-w-0 flex-1 break-words">{children}</div>
      {onClose && (
        <button onClick={onClose} className="shrink-0 opacity-70 hover:opacity-100" aria-label="Dismiss">
          <X size={16} />
        </button>
      )}
    </div>
  )
}

export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={clsx(
        'w-full resize-y rounded-lg border border-gray-700 bg-gray-950/60 px-3 py-2 text-sm text-gray-100 placeholder:text-gray-500 focus:border-brand-500 focus:outline-none',
        props.className,
      )}
    />
  )
}

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={clsx(
        'w-full rounded-lg border border-gray-700 bg-gray-950/60 px-3 py-2 text-sm text-gray-100 placeholder:text-gray-500 focus:border-brand-500 focus:outline-none',
        props.className,
      )}
    />
  )
}

export function Meter({ label, value, max = 100, tone }: { label: string; value: number; max?: number; tone: string }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100))
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs text-gray-400">
        <span>{label}</span>
        <span className="font-mono text-gray-200">
          {value}
          {max === 100 ? '' : ` / ${max}`}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-gray-800">
        <div className={clsx('h-full rounded-full transition-all duration-500', tone)} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}
