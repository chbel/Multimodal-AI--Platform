import clsx from 'clsx'
import { BookOpen, Copy, MessageSquarePlus, Send, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Badge, Button, Card, EmptyState, Markdown, ModeBadge, Spinner, Textarea } from '../components/ui'
import { api, type ChatMessage, type Mode, type SearchResult } from '../lib/api'
import { errorMessage, useApp } from '../lib/context'
import { uid, useStoredState } from '../lib/storage'

interface StoredMessage extends ChatMessage {
  id: string
  mode?: Mode
  model?: string
  ms?: number
  sources?: SearchResult[]
  error?: boolean
}

interface Session {
  id: string
  title: string
  persona: string
  useKnowledge: boolean
  messages: StoredMessage[]
  updatedAt: number
}

const PERSONAS: Record<string, { label: string; prompt: string }> = {
  assistant: { label: 'General assistant', prompt: '' },
  engineer: { label: 'Senior engineer', prompt: 'You are a senior software engineer. Give precise, practical answers with code examples in fenced blocks when useful. Point out trade-offs.' },
  teacher: { label: 'Patient teacher', prompt: 'You are a patient teacher. Explain step by step with simple language and one concrete example. End with a one-line summary.' },
  critic: { label: 'Critical reviewer', prompt: 'You are a sharp critical reviewer. Find weaknesses, risks and missing pieces in what the user proposes, then suggest improvements.' },
}

const newSession = (): Session => ({ id: uid(), title: 'New chat', persona: 'assistant', useKnowledge: true, messages: [], updatedAt: Date.now() })

export function ChatView() {
  const { library, models, notify } = useApp()
  const [sessions, setSessions] = useStoredState<Session[]>('chat-sessions', [newSession()])
  const [activeId, setActiveId] = useStoredState<string>('chat-active', sessions[0]?.id ?? '')
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const end = useRef<HTMLDivElement>(null)

  const session = sessions.find((s) => s.id === activeId) ?? sessions[0]
  const update = (id: string, change: (s: Session) => Session) => setSessions((all) => all.map((s) => (s.id === id ? change(s) : s)))

  useEffect(() => end.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), [session?.messages.length, sending])

  useEffect(() => {
    if (sessions.length) return
    const fresh = newSession()
    setSessions([fresh])
    setActiveId(fresh.id)
  }, [sessions.length, setSessions, setActiveId])

  if (!session) return null

  const send = async () => {
    const text = draft.trim()
    if (!text || sending) return
    const id = session.id
    const userMessage: StoredMessage = { id: uid(), role: 'user', content: text }
    const history = [...session.messages.filter((m) => !m.error), userMessage]
    update(id, (s) => ({ ...s, messages: [...s.messages, userMessage], title: s.messages.length ? s.title : text.slice(0, 48), updatedAt: Date.now() }))
    setDraft('')
    setSending(true)
    try {
      const res = await api.chat(
        history.map(({ role, content }) => ({ role, content })),
        { useKnowledge: session.useKnowledge, docs: library, model: models.text, systemPrompt: PERSONAS[session.persona]?.prompt },
      )
      update(id, (s) => ({ ...s, messages: [...s.messages, { id: uid(), role: 'assistant', content: res.message.content, mode: res.mode, model: res.model_used, ms: res.processing_time_ms, sources: res.sources }], updatedAt: Date.now() }))
    } catch (error) {
      update(id, (s) => ({ ...s, messages: [...s.messages, { id: uid(), role: 'assistant', content: errorMessage(error), error: true }] }))
    } finally {
      setSending(false)
    }
  }

  const sorted = [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)

  return (
    <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
      <Card title="Conversations" className="h-fit" actions={<Button size="sm" variant="secondary" icon={<MessageSquarePlus size={14} />} onClick={() => { const s = newSession(); setSessions((all) => [s, ...all]); setActiveId(s.id) }}>New</Button>}>
        <ul className="max-h-[520px] space-y-1 overflow-y-auto">
          {sorted.map((s) => (
            <li key={s.id} className="group flex items-center gap-1">
              <button onClick={() => setActiveId(s.id)} className={clsx('min-w-0 flex-1 truncate rounded-lg px-3 py-2 text-left text-sm', s.id === session.id ? 'bg-brand-900/50 text-white' : 'text-gray-300 hover:bg-gray-800')}>
                {s.title}
                <span className="block text-xs text-gray-500">{s.messages.length} messages</span>
              </button>
              <button
                aria-label="Delete conversation"
                className="rounded p-1 text-gray-500 opacity-0 hover:text-red-300 group-hover:opacity-100"
                onClick={() => {
                  const rest = sessions.filter((x) => x.id !== s.id)
                  const next = rest.length ? rest : [newSession()]
                  setSessions(next)
                  if (s.id === session.id) setActiveId(next[0].id)
                }}
              >
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      </Card>

      <Card
        className="flex min-h-[640px] flex-col"
        title={session.title}
        actions={
          <>
            <select value={session.persona} onChange={(e) => update(session.id, (s) => ({ ...s, persona: e.target.value }))} className="rounded-lg border border-gray-700 bg-gray-950 px-2 py-1.5 text-sm text-gray-200">
              {Object.entries(PERSONAS).map(([key, p]) => (
                <option key={key} value={key}>
                  {p.label}
                </option>
              ))}
            </select>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-gray-700 px-2 py-1.5 text-sm text-gray-200" title="Retrieve passages from the knowledge base and cite them">
              <input type="checkbox" checked={session.useKnowledge} onChange={(e) => update(session.id, (s) => ({ ...s, useKnowledge: e.target.checked }))} />
              <BookOpen size={14} /> Use knowledge
            </label>
          </>
        }
      >
        <div className="flex-1 space-y-4 overflow-y-auto pr-1" style={{ maxHeight: 600 }}>
          {session.messages.length === 0 && (
            <EmptyState icon={<MessageSquarePlus size={32} />} title="Start a conversation">
              With “Use knowledge” on, answers are grounded in the project docs and your own documents, with numbered sources.
            </EmptyState>
          )}
          {session.messages.map((m) =>
            m.role === 'user' ? (
              <div key={m.id} className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-brand-600 px-4 py-2 text-sm text-white">
                {m.content}
              </div>
            ) : (
              <div key={m.id} className={clsx('max-w-[95%] rounded-2xl rounded-bl-sm border px-4 py-3', m.error ? 'border-red-900 bg-red-950/40 text-red-200' : 'border-gray-800 bg-gray-950/60')}>
                {m.error ? <p className="text-sm">{m.content}</p> : <Markdown>{m.content}</Markdown>}
                {!m.error && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {m.mode && <ModeBadge mode={m.mode} model={m.model} ms={m.ms} />}
                    <button className="rounded p-1 text-gray-500 hover:text-gray-200" aria-label="Copy" onClick={() => navigator.clipboard.writeText(m.content).then(() => notify('success', 'Copied'))}>
                      <Copy size={13} />
                    </button>
                  </div>
                )}
                {m.sources && m.sources.length > 0 && (
                  <details className="mt-2 text-xs text-gray-400">
                    <summary className="cursor-pointer select-none hover:text-gray-200">{m.sources.length} sources</summary>
                    <ol className="mt-2 space-y-2">
                      {m.sources.map((s, i) => (
                        <li key={`${s.doc_id}-${s.chunk_index}`} className="rounded border border-gray-800 p-2">
                          <div className="mb-1 flex items-center gap-2">
                            <Badge tone="blue">[{i + 1}]</Badge>
                            <span className="truncate font-medium text-gray-200">{s.source}</span>
                            <span className="ml-auto font-mono">{Math.round(s.score * 100)}%</span>
                          </div>
                          <p className="line-clamp-3 text-gray-400">{s.chunk}</p>
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </div>
            ),
          )}
          {sending && (
            <div className="w-fit rounded-2xl border border-gray-800 bg-gray-950/60 px-4 py-3">
              <Spinner label="Thinking…" />
            </div>
          )}
          <div ref={end} />
        </div>
        <form
          className="mt-4 flex items-end gap-2 border-t border-gray-800 pt-4"
          onSubmit={(e) => {
            e.preventDefault()
            void send()
          }}
        >
          <Textarea
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void send()
              }
            }}
            placeholder="Message VisionQuest… (Enter to send, Shift+Enter for a new line)"
          />
          <Button type="submit" icon={<Send size={15} />} loading={sending} disabled={!draft.trim()}>
            Send
          </Button>
        </form>
      </Card>
    </div>
  )
}
