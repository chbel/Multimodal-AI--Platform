import { AlertTriangle, RotateCcw, Trash2 } from 'lucide-react'
import { Component, type ErrorInfo, type ReactNode } from 'react'
import { clearAllStored } from '../lib/storage'

interface Props {
  children: ReactNode
  /** Shown in the message, e.g. "Vision Studio". */
  area?: string
}

interface State {
  error: Error | null
}

/**
 * Catches render errors so one broken view never blanks the whole app.
 * App.tsx gives each view its own boundary keyed by the view id, so switching views always recovers.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('VisionQuest view crashed:', error, info.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="max-w-2xl rounded-panel border border-rule border-l-[3px] border-l-bad bg-sheet p-6 text-sm text-ink">
        <div className="flex items-center gap-2 text-base font-semibold">
          <AlertTriangle size={18} className="text-bad" /> {this.props.area ?? 'This page'} stopped working
        </div>
        <p className="mt-2 text-pencil">The rest of the app still works. Try again, or switch to another page from the menu.</p>
        <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap rounded-control bg-inset p-3 text-xs text-bad">{error.message || String(error)}</pre>
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="inline-flex items-center gap-1.5 h-8 rounded-control bg-ink px-3 font-medium text-white hover:bg-ink-soft" onClick={() => this.setState({ error: null })}>
            <RotateCcw size={14} /> Try again
          </button>
          <button
            className="inline-flex items-center gap-1.5 h-8 rounded-control border border-rule-strong px-3 text-ink hover:bg-inset"
            onClick={() => {
              clearAllStored()
              window.location.reload()
            }}
          >
            <Trash2 size={14} /> Reset saved data and reload
          </button>
        </div>
      </div>
    )
  }
}
