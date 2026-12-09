// Typed client for the VisionQuest FastAPI backend.
// Same-origin `/api/v1` on Vercel; Vite proxies `/api` to localhost:8000 in dev and preview.
const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, '') || '/api/v1'

export interface ApiCall {
  id: number
  method: 'GET' | 'POST' | 'DELETE'
  path: string
  status: number | 'network-error'
  ms: number
  request?: unknown
  response: unknown
  at: string
}

type Listener = (call: ApiCall) => void
const listeners = new Set<Listener>()
let callId = 0

export const onApiCall = (listener: Listener) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number | 'network-error') {
    super(message)
  }
}

const describeBody = (body?: BodyInit | null): unknown => {
  if (!body) return undefined
  if (body instanceof FormData) {
    return Object.fromEntries(
      Array.from(body.entries()).map(([key, value]) => [key, value instanceof File ? `<image ${value.name}, ${Math.round(value.size / 1024)} KB>` : value]),
    )
  }
  if (typeof body === 'string') {
    try {
      return JSON.parse(body, (key, value) => (key === 'image_data_url' && typeof value === 'string' ? `<data URL, ${Math.round(value.length / 1024)} KB>` : value))
    } catch {
      return body
    }
  }
  return String(body)
}

async function request<T>(method: ApiCall['method'], path: string, init: RequestInit = {}): Promise<T> {
  const started = performance.now()
  const id = ++callId
  const emit = (status: ApiCall['status'], response: unknown) => {
    const call: ApiCall = { id, method, path, status, ms: Math.round(performance.now() - started), request: describeBody(init.body), response, at: new Date().toLocaleTimeString() }
    listeners.forEach((listener) => listener(call))
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE}${path}`, { method, ...init })
  } catch (error) {
    emit('network-error', { error: String(error) })
    throw new ApiError('Cannot reach the backend. Is it running?', 'network-error')
  }

  const contentType = response.headers.get('content-type') || ''
  if (!contentType.includes('application/json')) {
    // Keep the real HTTP status for errors (e.g. Vercel's plain-text 413/504) so the inspector and callers see it.
    const status: ApiCall['status'] = response.ok ? 'network-error' : response.status
    emit(status, { error: `Expected JSON from ${path}, got ${contentType || 'nothing'} (HTTP ${response.status})` })
    throw new ApiError(STATUS_MESSAGES[response.status] ?? 'Backend unreachable (non-JSON response)', status)
  }
  const data = await response.json().catch((error: unknown) => {
    emit(response.status, { error: `Invalid JSON from ${path}: ${String(error)}` })
    throw new ApiError(`The backend sent an invalid response (HTTP ${response.status}).`, response.status)
  })
  emit(response.status, data)
  if (!response.ok) throw new ApiError(data?.message || data?.detail || STATUS_MESSAGES[response.status] || `Request failed (${response.status})`, response.status)
  return data as T
}

/** Friendly wording for statuses the user can act on; a message from the backend itself takes precedence. */
const STATUS_MESSAGES: Partial<Record<number, string>> = {
  413: 'The request is too large for the server. Try a smaller image or fewer documents.',
  429: 'Too many requests right now. Wait a moment and try again.',
  504: 'The request timed out. Free models can be slow; try again.',
}

const postJson = <T>(path: string, body: unknown) => request<T>('POST', path, { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })

const postForm = <T>(path: string, fields: Record<string, string | Blob | undefined>, fileName = 'image.jpg') => {
  const form = new FormData()
  Object.entries(fields).forEach(([key, value]) => {
    if (value === undefined) return
    if (value instanceof Blob) form.append(key, value, fileName)
    else form.append(key, value)
  })
  return request<T>('POST', path, { body: form })
}

// ---------- types ----------
export type Mode = 'ai' | 'rules' | 'extractive' | 'retrieval'

export interface Attempt {
  model: string
  status?: number
  ms?: number
  error?: string
}

export interface HealthResponse {
  status: string
  app: string
  version: string
  timestamp: string
  runtime: 'vercel' | 'local'
  ai: { provider: string; configured: boolean; mode: Mode; vision_chain: string[]; text_chain: string[]; free_models_available: number; catalog_error: string | null }
  knowledge: { documents: number; chunks: number }
  system: { cpu_percent: number; memory_percent: number; memory_available_gb: number; python: string }
}

export interface ModelInfo {
  id: string
  name: string
  context_length: number
  vision: boolean
  tools: boolean
  json_mode: boolean
}

export interface ModelsResponse {
  configured: boolean
  models: ModelInfo[]
  vision_chain: string[]
  text_chain: string[]
  error: string | null
}

export interface ImageMeta {
  width: number
  height: number
  format: string
  size_kb: number
  average_color: string
  dominant_colors: string[]
  brightness: number
}

export interface CaptionResponse {
  caption: string
  description: string
  objects: string[]
  detections: Array<{ name: string; confidence: number | null; location: string }>
  tags: string[]
  scene_type: string
  text_in_image: string
  suggested_questions: string[]
  is_safe: boolean
  safety_notes: string
  confidence: number
  image: ImageMeta
  mode: Mode
  model_used: string
  attempts: Attempt[]
  processing_time_ms: number
  warnings: string[]
}

export interface VqaResponse {
  answer: string
  question: string
  reasoning: string[]
  evidence: string[]
  confidence: number
  mode: Mode
  model_used: string
  latency_ms: number
  warnings: string[]
}

export interface SearchResult {
  doc_id: string
  source: string
  origin: 'built-in' | 'user'
  chunk_index: number
  chunk: string
  score: number
  bm25: number
  matched_terms: string[]
  reason: string
}

export interface RagAnswer {
  answer: string
  sources: SearchResult[]
  cited: number[]
  mode: Mode
  model_used: string | null
  latency_ms: number
}

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface ChatResponse {
  message: ChatMessage
  model_used: string
  mode: Mode
  sources: SearchResult[]
  processing_time_ms: number
  tokens_used: number
}

export interface AgentStep {
  tool: string
  thought?: string
  input: string
  output: string
  ms: number
  model?: string
}

export interface AgentResponse {
  final_answer: string
  steps: AgentStep[]
  tools_used: string[]
  notes_created: Array<{ title: string; text: string }>
  models_used: string[]
  mode: Mode
  duration_ms: number
}

export interface TimelineNode {
  id: string
  label: string
  parent: string | null
  action: string | null
  location: string
  stats: { health: number; mana: number; gold: number }
}

export interface GameState {
  setting_key: string
  setting: string
  persona: { name: string; role: string }
  turn: number
  stats: { health: number; mana: number; gold: number }
  inventory: string[]
  location: string
  status: 'playing' | 'won' | 'lost'
  branch_id: string
  history: Array<{ role: 'ai' | 'player'; text: string }>
  timeline: TimelineNode[]
  choices: string[]
}

export interface GameResponse {
  narrative: string
  choices: string[]
  game_state: GameState
  mode: Mode
  model_used: string | null
}

export interface LibraryDoc {
  id: string
  title: string
  text: string
  createdAt: string
}

const docsPayload = (docs: LibraryDoc[]) => docs.map(({ id, title, text }) => ({ id, title, text }))
const modelParam = (model?: string) => (model && model !== 'auto' ? model : undefined)

// Model output is untrusted: make sure every list the UI maps over really is a list of strings.
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => x !== null && x !== undefined).map((x) => (typeof x === 'string' ? x : JSON.stringify(x))) : [])
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : v === null || v === undefined ? fallback : JSON.stringify(v))

function normalizeCaption(r: CaptionResponse): CaptionResponse {
  const image = (r.image ?? {}) as CaptionResponse['image']
  return {
    ...r,
    caption: str(r.caption),
    description: str(r.description),
    scene_type: str(r.scene_type, 'other'),
    text_in_image: str(r.text_in_image),
    safety_notes: str(r.safety_notes),
    objects: strList(r.objects),
    tags: [...new Set(strList(r.tags))],
    suggested_questions: [...new Set(strList(r.suggested_questions))],
    warnings: strList(r.warnings),
    detections: (Array.isArray(r.detections) ? r.detections : []).map((d) => ({
      name: str(d?.name, 'object'),
      location: str(d?.location),
      confidence: typeof d?.confidence === 'number' && Number.isFinite(d.confidence) ? Math.max(0, Math.min(1, d.confidence > 1 ? d.confidence / 100 : d.confidence)) : null,
    })),
    image: { ...image, dominant_colors: [...new Set(strList(image?.dominant_colors))] },
  }
}

function normalizeVqa(r: VqaResponse): VqaResponse {
  return { ...r, answer: str(r.answer), reasoning: strList(r.reasoning), evidence: strList(r.evidence), warnings: strList(r.warnings) }
}

function normalizeAgent(r: AgentResponse): AgentResponse {
  return {
    ...r,
    final_answer: str(r.final_answer),
    steps: (Array.isArray(r.steps) ? r.steps : []).map((s) => ({ ...s, tool: str(s?.tool, 'step'), thought: str(s?.thought), input: str(s?.input), output: str(s?.output) })),
    tools_used: strList(r.tools_used),
    models_used: strList(r.models_used),
    notes_created: Array.isArray(r.notes_created) ? r.notes_created.filter((n) => n && typeof n.text === 'string') : [],
  }
}

function normalizeGame(r: GameResponse): GameResponse {
  const g = r.game_state
  return {
    ...r,
    narrative: str(r.narrative),
    game_state: { ...g, choices: strList(g?.choices), inventory: [...new Set(strList(g?.inventory))], history: Array.isArray(g?.history) ? g.history : [], timeline: Array.isArray(g?.timeline) ? g.timeline : [] },
  }
}

export const api = {
  health: () => request<HealthResponse>('GET', '/health/'),
  models: (refresh = false) => request<ModelsResponse>('GET', `/models/ai${refresh ? '?refresh=true' : ''}`),
  caption: (image: Blob, name: string, model?: string) => postForm<CaptionResponse>('/caption/', { file: image, model: modelParam(model) }, name).then(normalizeCaption),
  vqa: (image: Blob, name: string, question: string, history: ChatMessage[], model?: string) =>
    postForm<VqaResponse>('/vqa/', { file: image, question, history_json: history.length ? JSON.stringify(history) : undefined, model: modelParam(model) }, name).then(normalizeVqa),
  chat: (messages: ChatMessage[], opts: { useKnowledge: boolean; docs: LibraryDoc[]; model?: string; systemPrompt?: string }) =>
    postJson<ChatResponse>('/chat/', { messages, use_knowledge: opts.useKnowledge, documents: opts.useKnowledge ? docsPayload(opts.docs) : [], model: modelParam(opts.model), system_prompt: opts.systemPrompt || undefined }),
  search: (query: string, docs: LibraryDoc[], k = 6) => postJson<{ results: SearchResult[] }>('/rag/search', { query, k, documents: docsPayload(docs) }),
  answer: (query: string, docs: LibraryDoc[], model?: string) => postJson<RagAnswer>('/rag/answer', { query, k: 5, documents: docsPayload(docs), model: modelParam(model) }),
  builtinDocs: () => request<{ documents: Array<{ id: string; title: string; source: string; chunks: number; chars: number }> }>('GET', '/rag/documents'),
  imageToDoc: (image: Blob, name: string) => postForm<{ document: { title: string; text: string }; analysis: CaptionResponse }>('/rag/ingest/vlm', { file: image }, name).then((r) => ({ ...r, analysis: normalizeCaption(r.analysis) })),
  agent: (task: string, docs: LibraryDoc[], imageDataUrl?: string, model?: string) =>
    postJson<AgentResponse>('/agent/run', { task, documents: docsPayload(docs), image_data_url: imageDataUrl, model: modelParam(model) }).then(normalizeAgent),
  gameSettings: () => request<{ settings: Array<{ id: string; description: string }> }>('GET', '/game/settings'),
  gameStart: (scenario: string, persona: { name: string; role: string }, model?: string) => postJson<GameResponse>('/game/start', { scenario, persona, model: modelParam(model) }).then(normalizeGame),
  gameAct: (action: string, state: GameState, model?: string) => postJson<GameResponse>('/game/act', { action, state, model: modelParam(model) }).then(normalizeGame),
}
