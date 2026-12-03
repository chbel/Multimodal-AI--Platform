import { BookmarkPlus, Eye, MessageSquare, ScanText, Send, ShieldAlert, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ImageDrop } from '../components/ImageDrop'
import { Alert, Badge, Button, Card, EmptyState, Input, Markdown, ModeBadge, Spinner } from '../components/ui'
import { api, type CaptionResponse, type ChatMessage, type VqaResponse } from '../lib/api'
import { errorMessage, useApp } from '../lib/context'

interface Turn {
  question: string
  result?: VqaResponse
  error?: string
}

export function StudioView() {
  const { image, setImage, notify, addDocs, models, aiReady } = useApp()
  const [analysis, setAnalysis] = useState<CaptionResponse | null>(null)
  const [analyzing, setAnalyzing] = useState(false)
  const [turns, setTurns] = useState<Turn[]>([])
  const [question, setQuestion] = useState('')
  const [asking, setAsking] = useState(false)
  const threadEnd = useRef<HTMLDivElement>(null)
  const analyzedFor = useRef<string | null>(null)

  const analyze = async () => {
    if (!image) return
    setAnalyzing(true)
    try {
      setAnalysis(await api.caption(image.blob, image.name, models.vision))
    } catch (error) {
      notify('error', errorMessage(error))
    } finally {
      setAnalyzing(false)
    }
  }

  // New image: clear old results and analyze automatically.
  useEffect(() => {
    if (!image || analyzedFor.current === image.url) return
    analyzedFor.current = image.url
    setAnalysis(null)
    setTurns([])
    void analyze()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [image])

  useEffect(() => threadEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), [turns])

  const ask = async (q: string) => {
    const text = q.trim()
    if (!image || !text || asking) return
    const history: ChatMessage[] = turns.flatMap((t) => (t.result ? [{ role: 'user' as const, content: t.question }, { role: 'assistant' as const, content: t.result.answer }] : []))
    setTurns((current) => [...current, { question: text }])
    setQuestion('')
    setAsking(true)
    try {
      const result = await api.vqa(image.blob, image.name, text, history, models.vision)
      setTurns((current) => current.map((t, i) => (i === current.length - 1 ? { ...t, result } : t)))
    } catch (error) {
      setTurns((current) => current.map((t, i) => (i === current.length - 1 ? { ...t, error: errorMessage(error) } : t)))
    } finally {
      setAsking(false)
    }
  }

  const saveToKnowledge = () => {
    if (!analysis || !image) return
    const text = [
      `# Image analysis: ${image.name}`,
      analysis.caption,
      analysis.description,
      analysis.objects.length ? `Objects: ${analysis.objects.join(', ')}` : '',
      analysis.tags.length ? `Tags: ${analysis.tags.join(', ')}` : '',
      analysis.text_in_image ? `Text in image: ${analysis.text_in_image}` : '',
      ...turns.filter((t) => t.result).map((t) => `Q: ${t.question}\nA: ${t.result!.answer}`),
    ]
      .filter(Boolean)
      .join('\n\n')
    addDocs([{ title: `Image: ${image.name}`, text }])
    notify('success', 'Saved the analysis to your knowledge base.')
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
      <div className="space-y-5">
        <Card
          title="Image"
          subtitle="Everything below is produced by a vision model reading this image."
          actions={
            image && (
              <Button variant="secondary" size="sm" icon={<Sparkles size={14} />} loading={analyzing} onClick={analyze}>
                Re-analyze
              </Button>
            )
          }
        >
          <ImageDrop image={image} onImage={setImage} onError={(m) => notify('error', m)} />
          {!aiReady && (
            <div className="mt-3">
              <Alert tone="warning">No AI key is configured on the backend, so results come from pixel statistics only. See System to set one up.</Alert>
            </div>
          )}
        </Card>

        {analyzing && (
          <Card>
            <Spinner label="The vision model is looking at your image… (free models can take 5–20 s)" />
          </Card>
        )}

        {analysis && !analyzing && (
          <Card
            title="Analysis"
            actions={
              <>
                <ModeBadge mode={analysis.mode} model={analysis.model_used} ms={analysis.processing_time_ms} />
                <Button variant="secondary" size="sm" icon={<BookmarkPlus size={14} />} onClick={saveToKnowledge}>
                  Save to knowledge
                </Button>
              </>
            }
          >
            <p className="text-lg font-medium leading-snug text-white">{analysis.caption}</p>
            {analysis.description && <p className="mt-2 text-sm leading-relaxed text-gray-300">{analysis.description}</p>}

            <div className="mt-4 flex flex-wrap gap-1.5">
              <Badge tone="violet">{analysis.scene_type}</Badge>
              {analysis.tags.map((tag) => (
                <Badge key={tag}>{tag}</Badge>
              ))}
            </div>

            {analysis.detections.length > 0 && (
              <div className="mt-5">
                <h4 className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-200">
                  <Eye size={15} /> Detected objects
                </h4>
                <ul className="grid gap-2 sm:grid-cols-2">
                  {analysis.detections.map((d, i) => (
                    <li key={`${d.name}-${i}`} className="rounded-lg border border-gray-800 bg-gray-950/50 px-3 py-2">
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="truncate font-medium text-gray-100">{d.name}</span>
                        {d.confidence !== null && <span className="font-mono text-xs text-gray-400">{Math.round(d.confidence * 100)}%</span>}
                      </div>
                      {d.confidence !== null && (
                        <div className="mt-1.5 h-1 rounded-full bg-gray-800">
                          <div className="h-full rounded-full bg-brand-500" style={{ width: `${d.confidence * 100}%` }} />
                        </div>
                      )}
                      {d.location && <p className="mt-1 text-xs text-gray-500">{d.location}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {analysis.text_in_image && (
              <div className="mt-5">
                <h4 className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-200">
                  <ScanText size={15} /> Text found in the image
                </h4>
                <pre className="whitespace-pre-wrap rounded-lg border border-gray-800 bg-gray-950/70 p-3 font-mono text-xs text-gray-200">{analysis.text_in_image}</pre>
              </div>
            )}

            {!analysis.is_safe && (
              <div className="mt-4">
                <Alert tone="warning">
                  <ShieldAlert size={14} className="mr-1 inline" /> Sensitive content: {analysis.safety_notes}
                </Alert>
              </div>
            )}

            <div className="mt-5 grid gap-3 border-t border-gray-800 pt-4 text-xs text-gray-400 sm:grid-cols-2">
              <div>
                {analysis.image.width}×{analysis.image.height} · {analysis.image.format} · {analysis.image.size_kb} KB · brightness {analysis.image.brightness}
              </div>
              <div className="flex items-center gap-1.5 sm:justify-end">
                {analysis.image.dominant_colors.map((color) => (
                  <span key={color} title={color} className="h-5 w-5 rounded border border-gray-700" style={{ background: color }} />
                ))}
              </div>
            </div>
            {analysis.warnings.length > 0 && <p className="mt-3 text-xs text-amber-300/80">{analysis.warnings[0]}</p>}
          </Card>
        )}
      </div>

      <Card title="Ask about this image" subtitle="Multi-turn: follow-up questions remember the conversation." className="flex min-h-[560px] flex-col">
        <div className="flex-1 space-y-4 overflow-y-auto pr-1" style={{ maxHeight: 620 }}>
          {!image && <EmptyState icon={<MessageSquare size={32} />} title="Add an image first">Then ask anything: what's in it, what the text says, what the chart shows…</EmptyState>}
          {image && turns.length === 0 && (
            <div className="space-y-2">
              <p className="text-sm text-gray-400">Try one of these:</p>
              {(analysis?.suggested_questions.length ? analysis.suggested_questions : ['What is the main subject?', 'Is there any text? What does it say?', 'Describe the colors and mood.']).map((q) => (
                <button key={q} onClick={() => ask(q)} disabled={asking} className="block w-full rounded-lg border border-gray-800 bg-gray-950/50 px-3 py-2 text-left text-sm text-gray-200 hover:border-brand-500">
                  {q}
                </button>
              ))}
            </div>
          )}
          {turns.map((turn, i) => (
            <div key={i} className="space-y-2">
              <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-brand-600 px-4 py-2 text-sm text-white">{turn.question}</div>
              <div className="max-w-[95%] rounded-2xl rounded-bl-sm border border-gray-800 bg-gray-950/60 px-4 py-3">
                {turn.result ? (
                  <>
                    <Markdown>{turn.result.answer}</Markdown>
                    {turn.result.reasoning.length > 0 && (
                      <details className="mt-2 text-xs text-gray-400">
                        <summary className="cursor-pointer select-none hover:text-gray-200">Reasoning & evidence</summary>
                        <ul className="mt-2 list-disc space-y-1 pl-5">
                          {turn.result.reasoning.map((r) => (
                            <li key={r}>{r}</li>
                          ))}
                          {turn.result.evidence.map((e) => (
                            <li key={e} className="text-gray-500">
                              {e}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <ModeBadge mode={turn.result.mode} model={turn.result.model_used} ms={turn.result.latency_ms} />
                      <Badge>confidence {Math.round(turn.result.confidence * 100)}%</Badge>
                    </div>
                  </>
                ) : turn.error ? (
                  <p className="text-sm text-red-300">{turn.error}</p>
                ) : (
                  <Spinner label="Thinking…" />
                )}
              </div>
            </div>
          ))}
          <div ref={threadEnd} />
        </div>
        <form
          className="mt-4 flex gap-2 border-t border-gray-800 pt-4"
          onSubmit={(event) => {
            event.preventDefault()
            void ask(question)
          }}
        >
          <Input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={image ? 'Ask a question about the image…' : 'Add an image first'} disabled={!image} />
          <Button type="submit" icon={<Send size={15} />} loading={asking} disabled={!image || !question.trim()}>
            Ask
          </Button>
        </form>
      </Card>
    </div>
  )
}
