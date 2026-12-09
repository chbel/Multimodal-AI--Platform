import { BookmarkPlus, MessageSquare, RotateCw, Send, ShieldAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ImageDrop } from '../components/ImageDrop'
import { Alert, Button, Card, EmptyState, Facts, Input, Markdown, ModeBadge, Spinner } from '../components/ui'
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

  const confidenceText = (c: number | null) => (c === null ? '' : `${Math.round(c * 100)}%`)

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
      <div className="space-y-6">
        <Card
          flush
          title="Image"
          actions={
            image && (
              <Button variant="secondary" size="sm" icon={<RotateCw size={14} />} loading={analyzing} onClick={analyze}>
                Analyse again
              </Button>
            )
          }
        >
          <div className="p-5">
            <ImageDrop image={image} onImage={setImage} onError={(m) => notify('error', m)} />
            {!aiReady && (
              <div className="mt-4">
                <Alert tone="warning">No AI key is set on the server, so the analysis only covers size, colour and brightness. Add a key in Settings.</Alert>
              </div>
            )}
          </div>
        </Card>

        {analyzing && (
          <Card>
            <Spinner label="Reading the image. Free models usually take 5 to 20 seconds." />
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
            <p className="text-xl font-semibold leading-snug text-ink">{analysis.caption}</p>
            {analysis.description && <p className="mt-3 max-w-[68ch] font-serif text-[16.5px] leading-[1.6] text-ink-soft">{analysis.description}</p>}

            {!analysis.is_safe && (
              <div className="mt-4">
                <Alert tone="warning">
                  <ShieldAlert size={14} className="mr-1 inline" /> Sensitive content: {analysis.safety_notes}
                </Alert>
              </div>
            )}

            <div className="mt-6">
              <Facts
                rows={[
                  ['Scene', <span className="capitalize">{analysis.scene_type}</span>],
                  analysis.detections.length > 0 && [
                    'Objects',
                    <ul className="space-y-1">
                      {analysis.detections.map((d, i) => (
                        <li key={`${d.name}-${i}`} className="flex items-baseline gap-3">
                          <span className="font-medium">{d.name}</span>
                          {d.location && <span className="text-pencil">{d.location}</span>}
                          <span className="ml-auto tabular-nums text-pencil">{confidenceText(d.confidence)}</span>
                        </li>
                      ))}
                    </ul>,
                  ],
                  analysis.text_in_image && ['Text in image', <p className="whitespace-pre-line border-l-2 border-marker pl-3 text-ink">{analysis.text_in_image}</p>],
                  analysis.tags.length > 0 && ['Keywords', analysis.tags.join(', ')],
                  [
                    'Colours',
                    <span className="flex items-center gap-1.5">
                      {analysis.image.dominant_colors.map((color) => (
                        <span key={color} title={color} className="h-4 w-4 rounded-[3px] ring-1 ring-inset ring-ink/15" style={{ background: color }} />
                      ))}
                    </span>,
                  ],
                  ['File', `${analysis.image.width} × ${analysis.image.height} px ${analysis.image.format}, ${analysis.image.size_kb} KB`],
                ]}
              />
            </div>
            {analysis.warnings.length > 0 && <p className="mt-3 text-sm text-warn">{analysis.warnings[0]}</p>}
          </Card>
        )}
      </div>

      <Card flush title="Questions" subtitle="Follow-up questions keep the context of earlier answers." className="flex min-h-[560px] flex-col xl:sticky xl:top-6 xl:max-h-[calc(100vh-3rem)]">
        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          {!image && <EmptyState icon={<MessageSquare size={28} strokeWidth={1.5} />} title="Add an image to start">Then ask what is in it, what the text says, or what a chart shows.</EmptyState>}
          {image && turns.length === 0 && (
            <div>
              <p className="mb-2 text-sm text-pencil">Suggested questions</p>
              <ul className="divide-y divide-rule border-y border-rule">
                {(analysis?.suggested_questions.length ? analysis.suggested_questions : ['What is the main subject?', 'Is there any text, and what does it say?', 'Describe the colours and mood.']).map((q) => (
                  <li key={q}>
                    <button onClick={() => ask(q)} disabled={asking} className="w-full py-2.5 text-left text-sm text-ink hover:text-ink-soft hover:underline hover:decoration-marker hover:underline-offset-2">
                      {q}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {turns.map((turn, i) => (
            <div key={i} className="space-y-3">
              <p className="ml-auto w-fit max-w-[85%] rounded-panel bg-inset px-3.5 py-2 text-sm font-medium text-ink ring-1 ring-inset ring-rule">{turn.question}</p>
              {turn.result ? (
                <div>
                  <Markdown>{turn.result.answer}</Markdown>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                    <ModeBadge mode={turn.result.mode} model={turn.result.model_used} ms={turn.result.latency_ms} />
                    <span className="text-xs text-pencil">Confidence {Math.round(turn.result.confidence * 100)}%</span>
                    {turn.result.reasoning.length > 0 && (
                      <details className="w-full text-sm text-pencil">
                        <summary className="cursor-pointer select-none hover:text-ink">How it got this answer</summary>
                        <ul className="mt-2 list-disc space-y-1 pl-5">
                          {[...turn.result.reasoning, ...turn.result.evidence].map((r) => (
                            <li key={r}>{r}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                </div>
              ) : turn.error ? (
                <p className="text-sm text-bad">{turn.error}</p>
              ) : (
                <Spinner label="Looking at the image" />
              )}
            </div>
          ))}
          <div ref={threadEnd} />
        </div>
        <form
          className="flex gap-2 border-t border-rule p-4"
          onSubmit={(event) => {
            event.preventDefault()
            void ask(question)
          }}
        >
          <Input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={image ? 'Ask about the image' : 'Add an image first'} disabled={!image} aria-label="Question about the image" />
          <Button type="submit" icon={<Send size={15} />} loading={asking} disabled={!image || !question.trim()}>
            Ask
          </Button>
        </form>
      </Card>
    </div>
  )
}
