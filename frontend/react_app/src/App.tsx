import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ReactFlow, { Background, Controls, type Edge, type Node } from 'reactflow'
import 'reactflow/dist/style.css'
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Database,
  FileJson,
  GitBranch,
  Image as ImageIcon,
  Loader2,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Upload,
  WifiOff,
} from 'lucide-react'
import { apiEndpoints, scenarios, systemMetrics, type Scenario, type ViewId, views } from './demoData'
import {
  api,
  ApiError,
  onApiCall,
  renderScenarioImage,
  type AgentStep,
  type ApiCall,
  type CaptionResponse,
  type DagResponse,
  type GameResponse,
  type HealthResponse,
  type RagResult,
  type VqaResponse,
} from './services/api'
import './App.css'

const pipeline = ['caption', 'vqa', 'rag', 'agent', 'adventure', 'history'] as const
type PipelineStep = (typeof pipeline)[number]
type ApiStatus = 'checking' | 'live' | 'offline'

interface LiveResults {
  caption?: CaptionResponse
  vqa?: VqaResponse
  rag?: RagResult[]
  agent?: { content: string; steps: AgentStep[] }
  game?: GameResponse
  dag?: DagResponse
}

interface UserImage {
  blob: Blob
  url: string
  name: string
}

function App() {
  const [activeView, setActiveView] = useState<ViewId>('workspace')
  const [scenarioId, setScenarioId] = useState<Scenario['id']>('museum')
  const [completed, setCompleted] = useState(0)
  const [query, setQuery] = useState('What should the agent inspect before changing state?')
  const [note, setNote] = useState('Reviewer note: amber tags require a humidity and provenance check before handling.')
  const [apiStatus, setApiStatus] = useState<ApiStatus>('checking')
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [live, setLive] = useState<LiveResults>({})
  const [userImage, setUserImage] = useState<UserImage | null>(null)
  const [calls, setCalls] = useState<ApiCall[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const scenario = scenarios.find((item) => item.id === scenarioId) ?? scenarios[0]
  const isLive = apiStatus === 'live'
  const activeStep = pipeline[Math.min(completed, pipeline.length - 1)]
  const imageName = userImage?.name ?? scenario.fileName

  useEffect(() => onApiCall((call) => setCalls((current) => [call, ...current].slice(0, 40))), [])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 6000)
    return () => window.clearTimeout(timer)
  }, [notice])

  const checkHealth = useCallback(async () => {
    setApiStatus((current) => (current === 'live' ? current : 'checking'))
    try {
      setHealth(await api.health())
      setApiStatus('live')
      setError(null)
    } catch {
      setApiStatus('offline')
    }
  }, [])

  useEffect(() => {
    void checkHealth()
  }, [checkHealth])

  const getImage = useCallback(async () => {
    if (userImage) return { blob: userImage.blob, name: userImage.name }
    return { blob: await renderScenarioImage(scenario.palette, scenario.title), name: scenario.fileName }
  }, [scenario, userImage])

  /** Runs an API action with a shared busy/error state. Network failures flip the console to offline mode. */
  const run = useCallback(async <T,>(label: string, action: () => Promise<T>): Promise<T | undefined> => {
    setBusy(label)
    setError(null)
    try {
      return await action()
    } catch (err) {
      if (err instanceof ApiError && err.status === 'network-error') setApiStatus('offline')
      setError(err instanceof Error ? err.message : String(err))
      return undefined
    } finally {
      setBusy(null)
    }
  }, [])

  const executeStep = useCallback(
    async (step: PipelineStep) => {
      switch (step) {
        case 'caption': {
          const image = await getImage()
          const caption = await api.caption(image.blob, image.name)
          setLive((current) => ({ ...current, caption }))
          break
        }
        case 'vqa': {
          const image = await getImage()
          const vqa = await api.vqa(image.blob, image.name, query)
          setLive((current) => ({ ...current, vqa }))
          break
        }
        case 'rag': {
          const { results } = await api.ragQuery(query)
          setLive((current) => ({ ...current, rag: results }))
          break
        }
        case 'agent': {
          const agent = await api.agentChat(query)
          setLive((current) => ({ ...current, agent }))
          break
        }
        case 'adventure': {
          const game = await api.gameStart(scenario.id, 'Reviewer')
          setLive((current) => ({ ...current, game }))
          break
        }
        case 'history': {
          const dag = await api.historyDag()
          setLive((current) => ({ ...current, dag }))
          break
        }
      }
      return true
    },
    [getImage, query, scenario.id],
  )

  const runPipeline = async () => {
    if (completed >= pipeline.length) {
      setCompleted(0)
      setLive({})
      return
    }
    if (!isLive) {
      setCompleted((current) => current + 1)
      return
    }
    const ok = await run(`Running ${pipeline[completed]}`, () => executeStep(pipeline[completed]))
    if (ok) setCompleted((current) => current + 1)
  }

  const selectScenario = (id: Scenario['id']) => {
    setScenarioId(id)
    setCompleted(0)
    setLive({})
    setUserImage(null)
  }

  const uploadImage = async (file: File) => {
    if (userImage) URL.revokeObjectURL(userImage.url)
    setUserImage({ blob: file, url: URL.createObjectURL(file), name: file.name })
    setLive((current) => ({ ...current, caption: undefined, vqa: undefined }))
    if (!isLive) return
    await run('Analyzing image', async () => {
      const caption = await api.caption(file, file.name)
      const vqa = await api.vqa(file, file.name, query)
      setLive((current) => ({ ...current, caption, vqa }))
      setCompleted((current) => Math.max(current, 2))
    })
  }

  const askQuestion = () => run('Asking VQA', () => executeStep('vqa'))

  const queryEvidence = () =>
    run('Querying knowledge base', async () => {
      await executeStep('rag')
      setCompleted((current) => Math.max(current, 3))
    })

  const addNote = () =>
    run('Adding note', async () => {
      const result = await api.ragAddNote(note, `reviewer-note-${new Date().toISOString().slice(11, 19)}`)
      setNotice(`Note added to the knowledge base (${result.num_splits} chunk${result.num_splits === 1 ? '' : 's'}). Query evidence to see it ranked.`)
    })

  const runAgent = () => run('Running agent', () => executeStep('agent'))

  const startGame = () => run('Starting adventure', () => executeStep('adventure'))

  const gameAct = (action: string) =>
    run('Applying action', async () => {
      const game = await api.gameAct(action)
      setLive((current) => ({ ...current, game }))
    })

  const loadDag = useCallback(() => run('Loading history DAG', () => executeStep('history')), [executeStep, run])

  useEffect(() => {
    if (activeView === 'adventure' && isLive && !live.dag) void loadDag()
    if (activeView === 'system' && isLive) void checkHealth()
  }, [activeView, isLive, live.dag, loadDag, checkHealth])

  const ragResults: RagResult[] = live.rag ?? scenario.rag
  const totalLatency = isLive && calls.length
    ? calls.filter((call) => typeof call.status === 'number').reduce((sum, call) => sum + call.ms, 0)
    : scenario.agentSteps.reduce((sum, step) => sum + step.ms, 0) + 184

  const samplePayload = useMemo(
    () => ({
      note: 'Sample payload (backend offline). Start the API to see real requests and responses here.',
      request: { scenario: scenario.id, file: scenario.fileName, question: query },
      response: { caption: scenario.caption, objects: scenario.objects, rag_results: scenario.rag, agent_steps: scenario.agentSteps, game_state: scenario.game },
    }),
    [query, scenario],
  )

  const shared = { scenario, live, isLive, busy }

  return (
    <main className="app-shell">
      <section className="workspace-shell">
        <aside className="rail">
          <div className="brand">
            <div className="brand-mark">
              <Sparkles size={22} />
            </div>
            <div>
              <h1>VisionQuest</h1>
              <p>Multimodal AI operations console</p>
            </div>
          </div>

          <StatusPill status={apiStatus} health={health} onRetry={checkHealth} />

          <nav className="view-nav" aria-label="Demo views">
            {views.map((view) => {
              const Icon = view.icon
              return (
                <button key={view.id} className={activeView === view.id ? 'nav-item is-active' : 'nav-item'} onClick={() => setActiveView(view.id)}>
                  <Icon size={16} />
                  <span>{view.label}</span>
                </button>
              )
            })}
          </nav>

          <div className="side-card">
            <p className="eyebrow">Reviewer path</p>
            <strong>Select a scenario or upload an image, run the pipeline, then inspect every request in the API Inspector.</strong>
          </div>
        </aside>

        <section className="product">
          <header className="topbar">
            <div>
              <p className="eyebrow">{isLive ? 'Live API mode' : 'Sample data mode'}</p>
              <h2>Realistic Multimodal Workflow With Inspectable State</h2>
            </div>
            <button className="primary-action" onClick={runPipeline} disabled={!!busy}>
              {busy ? <Loader2 size={16} className="spin" /> : <Play size={16} />}
              {busy ?? (completed >= pipeline.length ? 'Restart pipeline' : `Run ${pipeline[completed]}`)}
            </button>
          </header>

          {error && (
            <div className="banner banner-error" role="alert">
              <AlertTriangle size={16} />
              <span>{error}</span>
              <button onClick={() => setError(null)}>Dismiss</button>
            </div>
          )}
          {notice && (
            <div className="banner banner-ok" role="status">
              <CheckCircle2 size={16} />
              <span>{notice}</span>
              <button onClick={() => setNotice(null)}>Dismiss</button>
            </div>
          )}

          <section className="scenario-strip">
            {scenarios.map((item) => (
              <button key={item.id} className={item.id === scenario.id ? 'scenario-card is-active' : 'scenario-card'} onClick={() => selectScenario(item.id)}>
                <span>{item.domain}</span>
                <strong>{item.title}</strong>
                <small>{item.fileName}</small>
              </button>
            ))}
          </section>

          <section className="pipeline">
            {pipeline.map((step, index) => (
              <div key={step} className={index < completed ? 'pipe-step done' : index === completed ? 'pipe-step current' : 'pipe-step'}>
                {index < completed ? <CheckCircle2 size={16} /> : <Clock3 size={16} />}
                <span>{step}</span>
              </div>
            ))}
          </section>

          {activeView === 'workspace' && (
            <section className="main-grid">
              <VisualWorkbench {...shared} userImage={userImage} imageName={imageName} activeStep={activeStep} onUpload={uploadImage} />
              <ControlPanel {...shared} query={query} setQuery={setQuery} onAsk={askQuestion} />
              <EvidencePanel results={ragResults} isLiveData={!!live.rag} />
              <TimelinePanel scenario={scenario} live={live} completed={completed} imageName={imageName} />
              <SystemSummary totalLatency={totalLatency} isLive={isLive} callCount={calls.length} />
            </section>
          )}

          {activeView === 'vision' && (
            <VisionLab {...shared} userImage={userImage} imageName={imageName} query={query} setQuery={setQuery} onUpload={uploadImage} onAsk={askQuestion} />
          )}
          {activeView === 'knowledge' && (
            <KnowledgeBase {...shared} note={note} setNote={setNote} query={query} setQuery={setQuery} results={ragResults} onAdd={addNote} onQuery={queryEvidence} />
          )}
          {activeView === 'agent' && <AgentTrace {...shared} query={query} setQuery={setQuery} onRun={runAgent} />}
          {activeView === 'adventure' && <AdventureState {...shared} onStart={startGame} onAct={gameAct} onLoadDag={loadDag} />}
          {activeView === 'api' && <ApiInspector calls={calls} samplePayload={samplePayload} />}
          {activeView === 'system' && <SystemMonitor health={health} isLive={isLive} onRefresh={checkHealth} />}
        </section>
      </section>
    </main>
  )
}

interface SharedProps {
  scenario: Scenario
  live: LiveResults
  isLive: boolean
  busy: string | null
}

const offlineHint = 'Backend offline: start the API to enable this action'

function StatusPill({ status, health, onRetry }: { status: ApiStatus; health: HealthResponse | null; onRetry: () => void }) {
  if (status === 'live') {
    return (
      <div className="mode-pill">
        <ShieldCheck size={16} />
        <span>Live API · {health?.mock_mode ? 'mock-safe models' : 'real models'}</span>
      </div>
    )
  }
  return (
    <div className="mode-pill mode-pill-offline">
      {status === 'checking' ? <Loader2 size={16} className="spin" /> : <WifiOff size={16} />}
      <span>{status === 'checking' ? 'Connecting to API…' : 'Offline · sample data'}</span>
      {status === 'offline' && (
        <button className="pill-retry" onClick={onRetry} title="Retry connection">
          <RefreshCw size={14} />
        </button>
      )}
    </div>
  )
}

function UploadButton({ onUpload, busy }: { onUpload: (file: File) => void; busy: string | null }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/bmp"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) onUpload(file)
          event.target.value = ''
        }}
      />
      <button className="secondary-action" onClick={() => input.current?.click()} disabled={!!busy}>
        <Upload size={16} />
        Upload image
      </button>
    </>
  )
}

function VisualWorkbench({
  scenario,
  live,
  busy,
  userImage,
  imageName,
  activeStep,
  onUpload,
}: SharedProps & { userImage: UserImage | null; imageName: string; activeStep: string; onUpload: (file: File) => void }) {
  const objects = live.caption?.objects ?? scenario.objects
  return (
    <div className="panel visual-workbench">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Image workspace</p>
          <h3>{imageName}</h3>
        </div>
        <div className="head-actions">
          <UploadButton onUpload={onUpload} busy={busy} />
          <span className="status-chip">{activeStep}</span>
        </div>
      </div>
      <div className="image-stage">
        <div className="scan-line" />
        {userImage ? (
          <img className="mock-image user-image" src={userImage.url} alt={userImage.name} />
        ) : (
          <div className="mock-image" style={{ background: `linear-gradient(135deg, ${scenario.palette.join(', ')})` }}>
            <ImageIcon size={34} />
            <strong>{scenario.title}</strong>
            <span>{scenario.domain}</span>
          </div>
        )}
        {objects.slice(0, 3).map((object, index) => (
          <span key={object} className={`hotspot hotspot-${index + 1}`}>
            {object}
          </span>
        ))}
      </div>
      <div className="caption-strip">
        <ImageIcon size={16} />
        <span>{live.caption?.caption ?? (userImage ? 'Run the caption step to analyze your image.' : scenario.caption)}</span>
      </div>
      {live.caption && (
        <div className="swatches">
          {live.caption.dominant_colors.map((color) => (
            <span key={color} style={{ background: color }} title={color} />
          ))}
          <small>{live.caption.model_used} · {live.caption.processing_time_ms}ms</small>
        </div>
      )}
    </div>
  )
}

function ControlPanel({
  scenario,
  live,
  isLive,
  busy,
  query,
  setQuery,
  onAsk,
}: SharedProps & { query: string; setQuery: (value: string) => void; onAsk: () => void }) {
  const sample = scenario.vqa[0]
  const answer = live.vqa?.answer ?? (query.toLowerCase().includes('before') ? sample.answer : scenario.prompt)
  const confidence = live.vqa?.confidence ?? sample.confidence
  return (
    <div className="panel control-panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Task input</p>
          <h3>Natural language control</h3>
        </div>
        <Radio size={18} />
      </div>
      <label htmlFor="query">Reviewer prompt</label>
      <textarea id="query" value={query} onChange={(event) => setQuery(event.target.value)} />
      <button className="secondary-action" onClick={onAsk} disabled={!isLive || !!busy || !query.trim()} title={isLive ? undefined : offlineHint}>
        <Sparkles size={16} />
        Ask about this image
      </button>
      <div className="answer-box">
        <Sparkles size={18} />
        <p>{answer}</p>
      </div>
      <div className="metric-row">
        <div>
          <span>Confidence</span>
          <strong>{Math.round(confidence * 100)}%</strong>
        </div>
        <div>
          <span>Objects</span>
          <strong>{(live.caption?.objects ?? scenario.objects).length}</strong>
        </div>
        <div>
          <span>Branch</span>
          <strong>{live.game?.game_state.branch_id ?? scenario.game.branch}</strong>
        </div>
      </div>
    </div>
  )
}

function EvidencePanel({ results, isLiveData }: { results: RagResult[]; isLiveData: boolean }) {
  return (
    <div className="panel">
      <div className="panel-head compact">
        <Database size={18} />
        <h3>RAG Evidence</h3>
        <span className={isLiveData ? 'source-tag live' : 'source-tag'}>{isLiveData ? 'live' : 'sample'}</span>
      </div>
      <div className="evidence-list">
        {results.map((item, index) => (
          <article key={`${item.source}-${index}`}>
            <div>
              <strong>{item.source}</strong>
              <span>{Math.round(item.score * 100)}%</span>
            </div>
            <p>{item.chunk}</p>
            <small>{item.reason}</small>
          </article>
        ))}
      </div>
    </div>
  )
}

function TimelinePanel({ scenario, live, completed, imageName }: { scenario: Scenario; live: LiveResults; completed: number; imageName: string }) {
  const events = [
    `Loaded ${imageName}`,
    `Caption extracted ${(live.caption?.objects ?? scenario.objects).length} objects`,
    `VQA answered: ${live.vqa?.answer ?? scenario.vqa[0].answer}`,
    `RAG matched ${(live.rag ?? scenario.rag)[0]?.source ?? 'no source'}`,
    `Agent ran ${(live.agent?.steps ?? scenario.agentSteps).length} tool steps`,
    `Adventure branch ${live.game?.game_state.branch_id ?? scenario.game.branch} opened`,
    `History DAG recorded ${live.dag?.nodes.length ?? 7} nodes`,
  ].slice(0, completed + 1)

  return (
    <div className="panel">
      <div className="panel-head compact">
        <GitBranch size={18} />
        <h3>Operation Timeline</h3>
      </div>
      <ol className="timeline">
        {events.map((entry, index) => (
          <li key={index}>{entry}</li>
        ))}
      </ol>
    </div>
  )
}

function SystemSummary({ totalLatency, isLive, callCount }: { totalLatency: number; isLive: boolean; callCount: number }) {
  return (
    <div className="panel telemetry">
      <div className="panel-head compact">
        <Activity size={18} />
        <h3>Run Summary</h3>
      </div>
      <div className="summary-grid">
        <div><span>Latency</span><strong>{totalLatency}ms</strong></div>
        <div><span>Mode</span><strong>{isLive ? 'live API' : 'sample'}</strong></div>
        <div><span>API calls</span><strong>{callCount}</strong></div>
        <div><span>Tests</span><strong>11 passing</strong></div>
      </div>
    </div>
  )
}

function VisionLab({
  scenario,
  live,
  isLive,
  busy,
  userImage,
  imageName,
  query,
  setQuery,
  onUpload,
  onAsk,
}: SharedProps & {
  userImage: UserImage | null
  imageName: string
  query: string
  setQuery: (value: string) => void
  onUpload: (file: File) => void
  onAsk: () => void
}) {
  return (
    <section className="detail-grid">
      <VisualWorkbench scenario={scenario} live={live} isLive={isLive} busy={busy} userImage={userImage} imageName={imageName} activeStep="vision-lab" onUpload={onUpload} />
      <div className="panel">
        <div className="panel-head compact">
          <ImageIcon size={18} />
          <h3>Detected Objects</h3>
        </div>
        <div className="tag-cloud">
          {(live.caption?.objects ?? scenario.objects).map((object) => <span key={object}>{object}</span>)}
        </div>
        <h4>Visual Q&A</h4>
        <div className="inline-form">
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Ask about color, size, safety…" />
          <button className="secondary-action" onClick={onAsk} disabled={!isLive || !!busy || !query.trim()} title={isLive ? undefined : offlineHint}>
            Ask
          </button>
        </div>
        {live.vqa ? (
          <article className="qa-card">
            <strong>{live.vqa.question}</strong>
            <p>{live.vqa.answer}</p>
            <ul className="reasoning">
              {live.vqa.reasoning.map((step) => <li key={step}>{step}</li>)}
            </ul>
            <small>{live.vqa.evidence.join(' · ')} · {live.vqa.latency_ms}ms</small>
          </article>
        ) : (
          scenario.vqa.map((item) => (
            <article className="qa-card" key={item.question}>
              <strong>{item.question}</strong>
              <p>{item.answer}</p>
              <small>{Math.round(item.confidence * 100)}% confidence · sample</small>
            </article>
          ))
        )}
      </div>
    </section>
  )
}

function KnowledgeBase({
  isLive,
  busy,
  note,
  setNote,
  query,
  setQuery,
  results,
  live,
  onAdd,
  onQuery,
}: SharedProps & {
  note: string
  setNote: (value: string) => void
  query: string
  setQuery: (value: string) => void
  results: RagResult[]
  onAdd: () => void
  onQuery: () => void
}) {
  return (
    <section className="detail-grid">
      <div className="panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Knowledge entry</p>
            <h3>Add reviewer note</h3>
          </div>
          <Plus size={18} />
        </div>
        <textarea value={note} onChange={(event) => setNote(event.target.value)} />
        <button className="secondary-action" onClick={onAdd} disabled={!isLive || !!busy || !note.trim()} title={isLive ? undefined : offlineHint}>
          <Plus size={16} />
          Add to knowledge base
        </button>
        <label htmlFor="kb-query">Search question</label>
        <div className="inline-form">
          <input id="kb-query" value={query} onChange={(event) => setQuery(event.target.value)} />
          <button className="secondary-action" onClick={onQuery} disabled={!isLive || !!busy || !query.trim()} title={isLive ? undefined : offlineHint}>
            <Search size={16} />
            Query evidence
          </button>
        </div>
      </div>
      <EvidencePanel results={results} isLiveData={!!live.rag} />
    </section>
  )
}

function AgentTrace({ scenario, live, isLive, busy, query, setQuery, onRun }: SharedProps & { query: string; setQuery: (value: string) => void; onRun: () => void }) {
  const steps = live.agent?.steps ?? scenario.agentSteps
  return (
    <section className="panel full">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Tool execution</p>
          <h3>Agent Reasoning Trace</h3>
        </div>
        <Bot size={20} />
      </div>
      <div className="inline-form">
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Ask the agent…" />
        <button className="secondary-action" onClick={onRun} disabled={!isLive || !!busy || !query.trim()} title={isLive ? undefined : offlineHint}>
          <Play size={16} />
          Run agent
        </button>
      </div>
      {live.agent && (
        <div className="answer-box">
          <Bot size={18} />
          <p>{live.agent.content}</p>
        </div>
      )}
      <div className="agent-steps">
        {steps.map((step, index) => (
          <article key={`${step.tool}-${index}`}>
            <span>{index + 1}</span>
            <div>
              <strong>{step.tool}</strong>
              <p>Input: {step.input}</p>
              <p>Output: {step.output}</p>
            </div>
            <small>{step.ms}ms</small>
          </article>
        ))}
      </div>
    </section>
  )
}

const dagColors: Record<string, string> = {
  input: '#3b82f6',
  vision: '#22d3ee',
  knowledge: '#34d399',
  agent: '#a78bfa',
  state: '#f59e0b',
  history: '#fb7185',
}

function AdventureState({
  scenario,
  live,
  isLive,
  busy,
  onStart,
  onAct,
  onLoadDag,
}: SharedProps & { onStart: () => void; onAct: (action: string) => void; onLoadDag: () => void }) {
  const game = live.game
  const stats = game?.game_state.stats ?? { health: scenario.game.health, mana: scenario.game.mana }
  const inventory = game?.game_state.inventory ?? scenario.game.inventory
  const choices = game?.choices ?? scenario.game.choices
  const history = game?.game_state.history ?? []

  const { nodes, edges } = useMemo(() => {
    const dag = live.dag
    if (!dag) return { nodes: [] as Node[], edges: [] as Edge[] }
    return {
      nodes: dag.nodes.map<Node>((node) => ({
        id: node.id,
        position: node.position,
        data: { label: node.data.label },
        style: {
          background: '#0b1120',
          color: '#eef2ff',
          border: `1px solid ${dagColors[node.data.kind] ?? '#64748b'}`,
          borderRadius: 8,
          fontSize: 12,
          width: 150,
        },
      })),
      edges: dag.edges.map<Edge>((edge) => ({ ...edge, animated: true, style: { stroke: '#22d3ee' } })),
    }
  }, [live.dag])

  return (
    <>
      <section className="detail-grid">
        <div className="panel adventure-card">
          <div className="panel-head">
            <div>
              <p className="eyebrow">Branch {game?.game_state.branch_id ?? scenario.game.branch}</p>
              <h3>Adventure State</h3>
            </div>
            <button className="secondary-action" onClick={onStart} disabled={!isLive || !!busy} title={isLive ? undefined : offlineHint}>
              <Play size={16} />
              {game ? 'Restart' : 'Start adventure'}
            </button>
          </div>
          <p className="narrative">{game?.narrative ?? scenario.game.narrative}</p>
          <div className="metric-row">
            <div><span>Health</span><strong>{stats.health}</strong></div>
            <div><span>Mana</span><strong>{stats.mana}</strong></div>
            <div><span>Inventory</span><strong>{inventory.length}</strong></div>
          </div>
          <div className="tag-cloud">
            {inventory.map((item, index) => <span key={`${item}-${index}`}>{item}</span>)}
          </div>
          {history.length > 0 && (
            <ol className="game-log">
              {history.slice(-6).map((entry, index) => (
                <li key={index} className={entry.role}>
                  <strong>{entry.role === 'player' ? 'You' : 'Narrator'}</strong> {entry.text}
                </li>
              ))}
            </ol>
          )}
        </div>
        <div className="panel">
          <div className="panel-head compact">
            <ChevronRight size={18} />
            <h3>Next Choices</h3>
          </div>
          <div className="choice-list">
            {choices.map((choice) => (
              <button
                key={choice}
                onClick={() => (game ? onAct(choice) : onStart())}
                disabled={!isLive || !!busy}
                title={isLive ? (game ? undefined : 'Starts the adventure first') : offlineHint}
              >
                {choice}
              </button>
            ))}
          </div>
        </div>
      </section>
      <section className="panel full dag-panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">GET /api/v1/history/dag</p>
            <h3>Journey History DAG</h3>
          </div>
          <button className="secondary-action" onClick={onLoadDag} disabled={!isLive || !!busy} title={isLive ? undefined : offlineHint}>
            <RefreshCw size={16} />
            Reload
          </button>
        </div>
        {live.dag ? (
          <>
            <div className="dag-canvas">
              <ReactFlow nodes={nodes} edges={edges} fitView proOptions={{ hideAttribution: true }} nodesConnectable={false}>
                <Background color="#1e293b" gap={18} />
                <Controls showInteractive={false} />
              </ReactFlow>
            </div>
            <small className="muted">{live.dag.summary}</small>
          </>
        ) : (
          <p className="muted">{isLive ? 'Loading DAG…' : 'Start the backend to render the live history DAG.'}</p>
        )}
      </section>
    </>
  )
}

function ApiInspector({ calls, samplePayload }: { calls: ApiCall[]; samplePayload: object }) {
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const selected = calls.find((call) => call.id === selectedId) ?? calls[0]
  return (
    <section className="detail-grid api-grid">
      <div className="panel">
        <div className="panel-head compact">
          <FileJson size={18} />
          <h3>Request Log</h3>
        </div>
        {calls.length ? (
          <div className="call-list">
            {calls.map((call) => (
              <button key={call.id} className={call.id === selected?.id ? 'call-item is-active' : 'call-item'} onClick={() => setSelectedId(call.id)}>
                <span className={`method ${call.method.toLowerCase()}`}>{call.method}</span>
                <code>{call.path.split('?')[0]}</code>
                <span className={typeof call.status === 'number' && call.status < 400 ? 'status ok' : 'status bad'}>{call.status}</span>
                <small>{call.ms}ms</small>
              </button>
            ))}
          </div>
        ) : (
          <>
            <p className="muted">No requests yet. Available endpoints:</p>
            <div className="endpoint-list">
              {apiEndpoints.map((endpoint) => <code key={endpoint}>{endpoint}</code>)}
            </div>
          </>
        )}
        <a className="docs-link" href="/api/v1/docs" target="_blank" rel="noreferrer">
          Open interactive API docs (Swagger) →
        </a>
      </div>
      <div className="panel">
        <div className="panel-head compact">
          <FileJson size={18} />
          <h3>{selected ? `${selected.method} ${selected.path.split('?')[0]} · ${selected.at}` : 'Current Payload'}</h3>
        </div>
        <pre>{JSON.stringify(selected ? { request: selected.request ?? selected.path, response: selected.response } : samplePayload, null, 2)}</pre>
      </div>
    </section>
  )
}

function SystemMonitor({ health, isLive, onRefresh }: { health: HealthResponse | null; isLive: boolean; onRefresh: () => void }) {
  const liveMetrics = health && isLive
    ? [
        { label: 'API status', value: 100, detail: `${health.app} ${health.version} · ${health.status}` },
        { label: 'CPU load', value: Math.round(health.system.cpu_percent), detail: 'server process host' },
        { label: 'Memory used', value: Math.round(health.system.memory_percent), detail: `${health.system.memory_available_gb} GB available` },
        { label: 'Model mode', value: health.mock_mode ? 100 : 0, detail: health.mock_mode ? `mock-safe · ${health.gpu.device}` : health.gpu.device },
      ]
    : []
  return (
    <section className="panel full">
      <div className="panel-head">
        <div>
          <p className="eyebrow">{isLive && health ? `Last check ${new Date(health.timestamp).toLocaleTimeString()}` : 'Backend offline'}</p>
          <h3>System Monitor</h3>
        </div>
        <button className="secondary-action" onClick={onRefresh}>
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>
      <div className="monitor-grid">
        {[...liveMetrics, ...systemMetrics].map((metric) => (
          <article key={metric.label}>
            <div>
              <strong>{metric.label}</strong>
              <span>{metric.detail}</span>
            </div>
            <div className="bar"><span style={{ width: `${metric.value}%` }} /></div>
            <small>{metric.value}%</small>
          </article>
        ))}
      </div>
    </section>
  )
}

export default App
