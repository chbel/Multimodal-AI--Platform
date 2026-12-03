// Typed client for the VisionQuest FastAPI backend.
// Same-origin `/api/v1` on Vercel; Vite proxies `/api` to localhost:8000 in dev/preview.
const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, '') || '/api/v1'

export interface ApiCall {
  id: number
  method: 'GET' | 'POST'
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
      Array.from(body.entries()).map(([key, value]) => [key, value instanceof File ? `<file ${value.name}, ${value.size} bytes>` : value]),
    )
  }
  if (typeof body === 'string') {
    try {
      return JSON.parse(body)
    } catch {
      return body
    }
  }
  return String(body)
}

async function request<T>(method: 'GET' | 'POST', path: string, init: RequestInit = {}): Promise<T> {
  const started = performance.now()
  const id = ++callId
  const emit = (status: ApiCall['status'], response: unknown) => {
    const call: ApiCall = {
      id,
      method,
      path,
      status,
      ms: Math.round(performance.now() - started),
      request: describeBody(init.body),
      response,
      at: new Date().toLocaleTimeString(),
    }
    listeners.forEach((listener) => listener(call))
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE}${path}`, { method, ...init })
  } catch (error) {
    emit('network-error', { error: String(error) })
    throw new ApiError('Backend unreachable', 'network-error')
  }

  const isJson = (response.headers.get('content-type') || '').includes('application/json')
  if (!isJson) {
    // e.g. a static host answering /api with index.html: the backend is not actually there.
    emit('network-error', { error: `Expected JSON from ${path}, got ${response.headers.get('content-type') || 'no content type'}` })
    throw new ApiError('Backend unreachable (non-JSON response)', 'network-error')
  }
  const data = await response.json()
  emit(response.status, data)
  if (!response.ok) {
    throw new ApiError(data?.message || data?.detail || `Request failed (${response.status})`, response.status)
  }
  return data as T
}

const postJson = <T>(path: string, body: unknown) =>
  request<T>('POST', path, { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })

const postForm = <T>(path: string, fields: Record<string, string | Blob>, fileName?: string) => {
  const form = new FormData()
  Object.entries(fields).forEach(([key, value]) =>
    value instanceof Blob ? form.append(key, value, fileName ?? 'image.png') : form.append(key, value),
  )
  return request<T>('POST', path, { body: form })
}

export interface HealthResponse {
  status: string
  app: string
  version: string
  mock_mode: boolean
  timestamp: string
  models: Record<string, string>
  system: { cpu_percent: number; memory_percent: number; memory_available_gb: number }
  gpu: { available: boolean; device: string }
}

export interface CaptionResponse {
  caption: string
  confidence: number
  model_used: string
  processing_time_ms: number
  objects: string[]
  dominant_colors: string[]
  warnings: string[]
}

export interface VqaResponse {
  answer: string
  question: string
  confidence: number
  model_used: string
  evidence: string[]
  reasoning: string[]
  latency_ms: number
}

export interface RagResult {
  source: string
  chunk: string
  score: number
  reason: string
}

export interface AgentStep {
  tool: string
  input: string
  output: string
  ms: number
}

export interface AgentResponse {
  content: string
  steps: AgentStep[]
  next_actions: string[]
}

export interface GameResponse {
  narrative: string
  choices: string[]
  branch_id?: string
  game_state: {
    branch_id: string
    inventory: string[]
    stats: { health: number; mana: number }
    history: Array<{ role: 'ai' | 'player'; text: string }>
  }
}

export interface DagResponse {
  nodes: Array<{ id: string; data: { label: string; kind: string }; position: { x: number; y: number } }>
  edges: Array<{ id: string; source: string; target: string }>
  summary: string
}

export const api = {
  health: () => request<HealthResponse>('GET', '/health/'),
  caption: (image: Blob, fileName: string) => postForm<CaptionResponse>('/caption/', { file: image }, fileName),
  vqa: (image: Blob, fileName: string, question: string) =>
    postForm<VqaResponse>('/vqa/', { file: image, question, lang: 'en' }, fileName),
  ragQuery: (q: string, k = 3) => request<{ results: RagResult[] }>('GET', `/rag/query?q=${encodeURIComponent(q)}&k=${k}`),
  ragAddNote: (text: string, source: string) =>
    postForm<{ status: string; num_splits: number }>('/rag/ingest/markdown', {
      text,
      metadata_json: JSON.stringify({ source: 'reviewer_note', name: source }),
    }),
  agentChat: (prompt: string) => postForm<AgentResponse>('/agent/chat', { prompt }),
  gameStart: (scenario: string, name: string) => postJson<GameResponse>('/game/start', { scenario, persona: { name } }),
  gameAct: (action: string) => postJson<GameResponse>('/game/act', { action }),
  historyDag: () => request<DagResponse>('GET', '/history/dag'),
}

/** Renders a scenario's palette into a real PNG so the vision endpoints receive an actual image. */
export const renderScenarioImage = (palette: string[], label: string): Promise<Blob> =>
  new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 400
    const ctx = canvas.getContext('2d')
    if (!ctx) return reject(new Error('Canvas unavailable'))
    const gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height)
    palette.forEach((color, index) => gradient.addColorStop(index / Math.max(1, palette.length - 1), color))
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = 'rgba(255,255,255,0.9)'
    ctx.font = 'bold 28px sans-serif'
    ctx.fillText(label, 32, canvas.height - 40)
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG encoding failed'))), 'image/png')
  })
