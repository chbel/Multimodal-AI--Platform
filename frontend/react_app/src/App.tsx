import clsx from 'clsx'
import { Activity, BookOpen, Bot, Eye, FileJson, Map, Menu, MessageSquare, Settings2, Sparkles, Workflow, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ErrorBoundary } from './components/ErrorBoundary'
import { Alert } from './components/ui'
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

const VIEWS: Array<{ id: ViewId; label: string; icon: typeof Eye; title: string; blurb: string }> = [
  { id: 'studio', label: 'Vision Studio', icon: Eye, title: 'Vision Studio', blurb: 'Caption, detect objects, read text and chat about any image.' },
  { id: 'chat', label: 'Chat', icon: MessageSquare, title: 'Assistant', blurb: 'Multi-turn chat, optionally grounded in your knowledge base.' },
  { id: 'knowledge', label: 'Knowledge Base', icon: BookOpen, title: 'Knowledge Base', blurb: 'Add documents, search them with BM25 and get cited answers.' },
  { id: 'agent', label: 'Agent', icon: Bot, title: 'Tool-using Agent', blurb: 'An agent that plans, calls tools and shows every step.' },
  { id: 'pipeline', label: 'Pipeline', icon: Workflow, title: 'Multimodal Pipeline', blurb: 'Chain vision, Q&A, retrieval and the agent on one image.' },
  { id: 'adventure', label: 'Adventure', icon: Map, title: 'AI Adventure', blurb: 'An interactive story run by an AI game master.' },
  { id: 'inspector', label: 'API Inspector', icon: FileJson, title: 'API Inspector', blurb: 'Every request and response, with latency statistics.' },
  { id: 'system', label: 'System', icon: Settings2, title: 'System & Models', blurb: 'Backend health, AI setup and model selection.' },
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
  const status = !online
    ? { label: 'Backend offline', tone: 'bg-red-500', text: 'text-red-300' }
    : !health
      ? { label: 'Connecting…', tone: 'bg-gray-500', text: 'text-gray-300' }
      : health.ai.configured
        ? { label: 'AI online · OpenRouter', tone: 'bg-emerald-400', text: 'text-emerald-300' }
        : { label: 'Rules only · add API key', tone: 'bg-amber-400', text: 'text-amber-300' }

  return (
    <AppContext.Provider value={context}>
      <div className="min-h-screen bg-[radial-gradient(ellipse_at_top_left,rgba(59,102,248,0.18),transparent_45%),radial-gradient(ellipse_at_bottom_right,rgba(16,185,129,0.08),transparent_40%)]">
        <aside
          className={clsx(
            'fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-gray-800 bg-gray-950/95 backdrop-blur transition-transform lg:translate-x-0',
            menuOpen ? 'translate-x-0' : '-translate-x-full',
          )}
        >
          <div className="flex items-center gap-3 px-5 py-5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-emerald-500 shadow-lg shadow-brand-900/50">
              <Sparkles size={20} className="text-white" />
            </div>
            <div>
              <p className="font-semibold text-white">VisionQuest</p>
              <p className="text-xs text-gray-400">Multimodal AI platform</p>
            </div>
            <button className="ml-auto text-gray-400 lg:hidden" onClick={() => setMenuOpen(false)} aria-label="Close menu">
              <X size={20} />
            </button>
          </div>
          <nav className="flex-1 space-y-1 overflow-y-auto px-3" aria-label="Main">
            {VIEWS.map((v) => {
              const Icon = v.icon
              return (
                <button
                  key={v.id}
                  onClick={() => goTo(v.id)}
                  className={clsx('flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors', v.id === view ? 'bg-brand-600/20 text-white ring-1 ring-brand-600/50' : 'text-gray-400 hover:bg-gray-800/70 hover:text-gray-100')}
                >
                  <Icon size={17} />
                  {v.label}
                  {v.id === 'knowledge' && library.length > 0 && <span className="ml-auto rounded-full bg-gray-800 px-2 text-xs text-gray-300">{library.length}</span>}
                  {v.id === 'inspector' && calls.length > 0 && <span className="ml-auto rounded-full bg-gray-800 px-2 text-xs text-gray-300">{calls.length}</span>}
                </button>
              )
            })}
          </nav>
          <button onClick={() => goTo('system')} className="m-3 flex items-center gap-2 rounded-lg border border-gray-800 px-3 py-2.5 text-left text-xs hover:border-gray-600">
            <span className={clsx('h-2 w-2 shrink-0 rounded-full', status.tone, online && health?.ai.configured && 'animate-pulse')} />
            <span className={status.text}>{status.label}</span>
            <Activity size={13} className="ml-auto text-gray-500" />
          </button>
        </aside>
        {menuOpen && <div className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={() => setMenuOpen(false)} />}

        <main className="lg:pl-64">
          <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-gray-800/80 bg-gray-950/80 px-4 py-3 backdrop-blur sm:px-6">
            <button className="text-gray-300 lg:hidden" onClick={() => setMenuOpen(true)} aria-label="Open menu">
              <Menu size={22} />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-semibold text-white">{current.title}</h1>
              <p className="hidden truncate text-sm text-gray-400 sm:block">{current.blurb}</p>
            </div>
          </header>

          <div className="mx-auto max-w-[1500px] space-y-4 p-4 sm:p-6">
            {!online && (
              <Alert tone="error">
                Cannot reach the backend API. Locally, start it with <code>cd backend &amp;&amp; python -m uvicorn app.main:app --port 8000</code>.
              </Alert>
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
          <div key={toast.id} className="fixed bottom-4 right-4 z-50 w-[min(420px,calc(100vw-2rem))] shadow-2xl">
            <Alert tone={toast.tone} onClose={() => setToast(null)}>
              {toast.message}
            </Alert>
          </div>
        )}
      </div>
    </AppContext.Provider>
  )
}
