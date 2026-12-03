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
      <div className="mx-auto max-w-2xl rounded-2xl border border-red-900/70 bg-red-950/30 p-6 text-sm text-red-100">
        <div className="flex items-center gap-2 text-base font-semibold">
          <AlertTriangle size={18} /> {this.props.area ?? 'This page'} hit an error
        </div>
        <p className="mt-2 text-red-200/80">The rest of the app still works: use the sidebar to switch features, or try again.</p>
        <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap rounded-lg bg-black/40 p-3 font-mono text-xs text-red-200">{error.message || String(error)}</pre>
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 font-medium text-white hover:bg-red-500" onClick={() => this.setState({ error: null })}>
            <RotateCcw size={14} /> Try again
          </button>
          <button
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-800 px-3 py-1.5 text-red-100 hover:bg-red-900/40"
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
