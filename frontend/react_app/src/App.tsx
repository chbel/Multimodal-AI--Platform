import clsx from 'clsx'
import { Menu, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ErrorBoundary } from './components/ErrorBoundary'
import { Alert, StatusDot } from './components/ui'
import { api, onApiCall, type ApiCall, type HealthResponse, type LibraryDoc } from './lib/api'
import { AppContext, type AppContextValue, type ModelPrefs, type ViewId } from './lib/context'
import type { WorkingImage } from './lib/image'
import { uid, useStoredState } from './lib/storage'
import { AdventureView } from './views/AdventureView'
import { AgentView } from './views/AgentView'
import { ChatView } from './views/ChatView'
import { InspectorView } from './views/InspectorView'
import { KnowledgeView } from './views/KnowledgeView'
import { PipelineView } from './views/PipelineView'
import { StudioView } from './views/StudioView'
import { SystemView } from './views/SystemView'

const VIEWS: Array<{ id: ViewId; label: string; title: string; blurb: string; group: 'work' | 'tools' }> = [
  { id: 'studio', label: 'Vision', title: 'Vision', blurb: 'Describe an image, read its text and ask questions about it.', group: 'work' },
  { id: 'chat', label: 'Chat', title: 'Chat', blurb: 'Talk to an assistant that can answer from your documents.', group: 'work' },
  { id: 'knowledge', label: 'Knowledge', title: 'Knowledge', blurb: 'Your documents. Ask a question and get an answer with its sources.', group: 'work' },
  { id: 'agent', label: 'Agent', title: 'Agent', blurb: 'Give it a task: it chooses tools, checks the results and reports back.', group: 'work' },
  { id: 'pipeline', label: 'Pipeline', title: 'Pipeline', blurb: 'Run one image through every step and get a written report.', group: 'work' },
  { id: 'adventure', label: 'Adventure', title: 'Adventure', blurb: 'A story that responds to whatever you decide to do.', group: 'work' },
  { id: 'inspector', label: 'Requests', title: 'Requests', blurb: 'Every call this page made to the server, with timings.', group: 'tools' },
  { id: 'system', label: 'Settings', title: 'Settings', blurb: 'Server status, the AI connection and which models answer.', group: 'tools' },
]

const viewFromHash = (): ViewId => {
  const id = window.location.hash.replace('#', '') as ViewId
  return VIEWS.some((v) => v.id === id) ? id : 'studio'
}

export default function App() {
  const [view, setView] = useState<ViewId>(viewFromHash)
  const [menuOpen, setMenuOpen] = useState(false)
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [online, setOnline] = useState(true)
  const [image, setImageState] = useState<WorkingImage | null>(null)
  const [library, setLibrary] = useStoredState<LibraryDoc[]>('library', [])
  const [models, setModels] = useStoredState<ModelPrefs>('models', { text: 'auto', vision: 'auto' })
  const [calls, setCalls] = useState<ApiCall[]>([])
  const [toast, setToast] = useState<{ tone: 'error' | 'success'; message: string; id: number } | null>(null)

  useEffect(() => onApiCall((call) => setCalls((all) => [call, ...all].slice(0, 200))), [])

  const refreshHealth = useCallback(async () => {
    try {
      setHealth(await api.health())
      setOnline(true)
    } catch {
      setOnline(false)
    }
  }, [])

  useEffect(() => {
    void refreshHealth()
    const timer = window.setInterval(refreshHealth, 60_000)
    return () => window.clearInterval(timer)
  }, [refreshHealth])

  useEffect(() => {
    const onHash = () => setView(viewFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), toast.tone === 'error' ? 9000 : 4000)
    return () => window.clearTimeout(timer)
  }, [toast])

  const goTo = useCallback((id: ViewId) => {
    window.location.hash = id
    setView(id)
    setMenuOpen(false)
  }, [])

  // Stable callbacks: views use them in effect dependencies, so they must not change on every render.
  const setImage = useCallback((next: WorkingImage | null) => {
    setImageState((previous) => {
      if (previous && previous.url !== next?.url) URL.revokeObjectURL(previous.url)
      return next
    })
  }, [])
  const addDocs = useCallback(
    (docs: Array<{ title: string; text: string }>) =>
      setLibrary((all) => [...docs.map((d) => ({ id: uid(), title: d.title, text: d.text, createdAt: new Date().toISOString() })), ...all]),
    [setLibrary],
  )
  const removeDoc = useCallback((id: string) => setLibrary((all) => all.filter((d) => d.id !== id)), [setLibrary])
  const notify = useCallback((tone: 'error' | 'success', message: string) => setToast({ tone, message, id: Date.now() }), [])

  const context: AppContextValue = useMemo(
    () => ({ health, online, aiReady: !!health?.ai.configured, image, setImage, library, addDocs, removeDoc, models, setModels, notify, goTo }),
    [health, online, image, setImage, library, addDocs, removeDoc, models, setModels, notify, goTo],
  )

  const current = VIEWS.find((v) => v.id === view)!
  const status: { label: string; tone: 'ok' | 'warn' | 'bad' | 'idle' } = !online
    ? { label: 'Server not reachable', tone: 'bad' }
    : !health
      ? { label: 'Connecting', tone: 'idle' }
      : health.ai.configured
        ? { label: 'AI connected', tone: 'ok' }
        : { label: 'No AI key: basic answers', tone: 'warn' }
  const counts: Partial<Record<ViewId, number>> = { knowledge: library.length, inspector: calls.length }

  const navItem = (v: (typeof VIEWS)[number]) => (
    <button
      key={v.id}
      onClick={() => goTo(v.id)}
      aria-current={v.id === view ? 'page' : undefined}
      className={clsx(
        'relative flex w-full items-center rounded-control py-1.5 pl-4 pr-2 text-left text-[15px] transition-colors',
        v.id === view ? 'font-semibold text-ink' : 'text-pencil hover:text-ink',
      )}
    >
      {v.id === view && <span aria-hidden className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 -rotate-6 rounded-full bg-marker" />}
      {v.label}
      {!!counts[v.id] && <span className="ml-auto text-xs tabular-nums text-pencil">{counts[v.id]}</span>}
    </button>
  )

  return (
    <AppContext.Provider value={context}>
      <div className="min-h-screen">
        <aside
          className={clsx(
            'fixed inset-y-0 left-0 z-40 flex w-56 flex-col border-r border-rule bg-table px-4 pb-4 pt-6 transition-transform lg:translate-x-0',
            menuOpen ? 'translate-x-0 shadow-slide' : '-translate-x-full',
          )}
        >
          <div className="mb-8 flex items-center gap-2.5 pl-1">
            <Wordmark />
            <button className="ml-auto text-pencil lg:hidden" onClick={() => setMenuOpen(false)} aria-label="Close menu">
              <X size={20} />
            </button>
          </div>
          <nav className="flex-1 overflow-y-auto" aria-label="Main">
            <div className="space-y-0.5">{VIEWS.filter((v) => v.group === 'work').map(navItem)}</div>
            <div className="mt-6 space-y-0.5 border-t border-rule pt-4">{VIEWS.filter((v) => v.group === 'tools').map(navItem)}</div>
          </nav>
          <button onClick={() => goTo('system')} className="flex items-center gap-2 rounded-control px-1 py-1 text-left text-sm text-pencil hover:text-ink">
            <StatusDot tone={status.tone} />
            {status.label}
          </button>
        </aside>
        {menuOpen && <div className="fixed inset-0 z-30 bg-ink/30 lg:hidden" onClick={() => setMenuOpen(false)} />}

        <main className="lg:pl-56">
          <div className="flex items-center gap-3 border-b border-rule px-4 py-3 lg:hidden">
            <button className="text-ink" onClick={() => setMenuOpen(true)} aria-label="Open menu">
              <Menu size={22} />
            </button>
            <Wordmark />
          </div>

          <div className="mx-auto max-w-[1440px] px-4 pb-16 pt-6 sm:px-8 sm:pt-9">
            <header className="mb-7">
              <h1 className="display text-3xl font-semibold text-ink">{current.title}</h1>
              <p className="mt-1.5 max-w-[62ch] text-pencil">{current.blurb}</p>
            </header>
            {!online && (
              <div className="mb-5">
                <Alert tone="error">
                  The server is not reachable. To run it locally: <code className="rounded-[3px] bg-inset px-1">cd backend &amp;&amp; python -m uvicorn app.main:app --port 8000</code>
                </Alert>
              </div>
            )}
            <ErrorBoundary key={view} area={current.title}>
              {view === 'studio' && <StudioView />}
              {view === 'chat' && <ChatView />}
              {view === 'knowledge' && <KnowledgeView />}
              {view === 'agent' && <AgentView />}
              {view === 'pipeline' && <PipelineView />}
              {view === 'adventure' && <AdventureView />}
              {view === 'inspector' && <InspectorView calls={calls} onClear={() => setCalls([])} />}
              {view === 'system' && <SystemView onRefreshHealth={refreshHealth} />}
            </ErrorBoundary>
          </div>
        </main>

        {toast && (
          <div key={toast.id} className="fixed bottom-5 right-5 z-50 w-[min(420px,calc(100vw-2.5rem))] shadow-slide">
            <Alert tone={toast.tone} onClose={() => setToast(null)}>
              {toast.message}
            </Alert>
          </div>
        )}
      </div>
    </AppContext.Provider>
  )
}

/** Product mark: a frame with one red crop mark, the way an image is marked up on a light table. */
function Wordmark() {
  return (
    <span className="flex items-center gap-2">
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden>
        <rect x="3.5" y="3.5" width="13" height="13" rx="1.5" fill="none" stroke="#1C2127" strokeWidth="1.6" />
        <path d="M1 6V1h5" fill="none" stroke="#D23A1E" strokeWidth="1.8" />
        <circle cx="10" cy="10" r="2.6" fill="#1C2127" />
      </svg>
      <span className="display text-lg font-semibold text-ink">VisionQuest</span>
    </span>
  )
}
