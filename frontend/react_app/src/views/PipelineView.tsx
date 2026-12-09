import clsx from 'clsx'
import { BookmarkPlus, CheckCircle2, Circle, Loader2, Play, XCircle } from 'lucide-react'
import { useState } from 'react'
import { ImageDrop } from '../components/ImageDrop'
import { Badge, Button, Card, Input, Markdown, ModeBadge } from '../components/ui'
import { api, type AgentResponse, type CaptionResponse, type RagAnswer, type VqaResponse } from '../lib/api'
import { errorMessage, useApp } from '../lib/context'
import { toDataUrl } from '../lib/image'

const AGENT_TASK_LIMIT = 4000 // matches AgentRequest.task max_length in backend/app/api/v1/agent.py

type StepId ='caption' | 'vqa' | 'rag' | 'agent'
type Status = 'idle' | 'running' | 'done' | 'error'

const STEPS: Array<{ id: StepId; title: string; detail: string }> = [
  { id: 'caption', title: 'Vision analysis', detail: 'Caption, objects, tags and text in the image' },
  { id: 'vqa', title: 'Visual question', detail: 'Answer your goal directly from the image' },
  { id: 'rag', title: 'Knowledge retrieval', detail: 'Find related passages and answer with citations' },
  { id: 'agent', title: 'Agent report', detail: 'Combine everything into a final report' },
]

interface Results {
  caption?: CaptionResponse
  vqa?: VqaResponse
  rag?: RagAnswer
  agent?: AgentResponse
}

export function PipelineView() {
  const { image, setImage, library, addDocs, models, notify } = useApp()
  const [goal, setGoal] = useState('What does this image show, and what should someone do next?')
  const [status, setStatus] = useState<Record<StepId, Status>>({ caption: 'idle', vqa: 'idle', rag: 'idle', agent: 'idle' })
  const [timing, setTiming] = useState<Partial<Record<StepId, number>>>({})
  const [errors, setErrors] = useState<Partial<Record<StepId, string>>>({})
  const [results, setResults] = useState<Results>({})
  const [running, setRunning] = useState(false)

  const step = async <T,>(id: StepId, fn: () => Promise<T>): Promise<T | undefined> => {
    setStatus((s) => ({ ...s, [id]: 'running' }))
    const t0 = performance.now()
    try {
      const value = await fn()
      setStatus((s) => ({ ...s, [id]: 'done' }))
      return value
    } catch (error) {
      setStatus((s) => ({ ...s, [id]: 'error' }))
      setErrors((e) => ({ ...e, [id]: errorMessage(error) }))
      return undefined
    } finally {
      setTiming((t) => ({ ...t, [id]: Math.round(performance.now() - t0) }))
    }
  }

  const run = async () => {
    if (!image || !goal.trim()) return
    setRunning(true)
    setResults({})
    setErrors({})
    setTiming({})
    setStatus({ caption: 'idle', vqa: 'idle', rag: 'idle', agent: 'idle' })

    const caption = await step('caption', () => api.caption(image.blob, image.name, models.vision))
    setResults((r) => ({ ...r, caption }))
    const vqa = await step('vqa', () => api.vqa(image.blob, image.name, goal, [], models.vision))
    setResults((r) => ({ ...r, vqa }))
    const query = [goal, caption?.caption, caption?.tags.join(' ')].filter(Boolean).join(' ')
    const rag = await step('rag', () => api.answer(query, library, models.text))
    setResults((r) => ({ ...r, rag }))

    // The agent accepts at most AGENT_TASK_LIMIT characters, and real model answers can be long: give each finding a fair share.
    const findings = [
      caption && `Image analysis: ${caption.caption} ${caption.description} Objects: ${caption.objects.join(', ')}. Text in image: ${caption.text_in_image || 'none'}.`,
      vqa && `Direct visual answer to the goal: ${vqa.answer}`,
      rag && rag.sources.length ? `Knowledge-base findings: ${rag.answer}` : 'Knowledge base had no related passages.',
    ].filter((f): f is string => Boolean(f))
    const header = `Goal: ${goal.slice(0, 500)}\n\nUse the findings below (you may also use tools) and write a structured markdown report with sections: Summary, Key observations, Recommended next steps.\n\n`
    const share = Math.floor((AGENT_TASK_LIMIT - header.length) / findings.length) - 2
    const task = header + findings.map((f) => (f.length > share ? `${f.slice(0, share - 1)}…` : f)).join('\n\n')
    const agent = await step('agent', async () => api.agent(task, library, await toDataUrl(image.blob), models.text))
    setResults((r) => ({ ...r, agent }))
    setRunning(false)
  }

  const save = () => {
    if (!results.agent || !image) return
    addDocs([{ title: `Pipeline report: ${image.name}`, text: `Goal: ${goal}\n\n${results.agent.final_answer}` }])
    notify('success', 'Report saved to your knowledge base.')
  }

  const icon = (s: Status) =>
    s === 'running' ? <Loader2 size={18} className="animate-spin text-brand-300" /> : s === 'done' ? <CheckCircle2 size={18} className="text-emerald-400" /> : s === 'error' ? <XCircle size={18} className="text-red-400" /> : <Circle size={18} className="text-gray-600" />

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
      <div className="space-y-5">
        <Card title="Input" subtitle="One image + one goal → four chained AI steps.">
          <ImageDrop image={image} onImage={setImage} onError={(m) => notify('error', m)} compact />
          <label className="mt-4 block text-sm text-gray-300">
            Goal
            <Input className="mt-1" value={goal} onChange={(e) => setGoal(e.target.value)} />
          </label>
          <Button className="mt-4 w-full" icon={<Play size={16} />} loading={running} disabled={!image || !goal.trim()} onClick={run}>
            Run full pipeline
          </Button>
        </Card>
        <Card title="Progress">
          <ol className="space-y-3">
            {STEPS.map((s) => (
              <li key={s.id} className={clsx('flex items-start gap-3 rounded-lg border p-3', status[s.id] === 'running' ? 'border-brand-600 bg-brand-900/20' : 'border-gray-800')}>
                {icon(status[s.id])}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-gray-100">{s.title}</p>
                  <p className="text-xs text-gray-400">{errors[s.id] ?? s.detail}</p>
                </div>
                {timing[s.id] !== undefined && <Badge>{(timing[s.id]! / 1000).toFixed(1)}s</Badge>}
              </li>
            ))}
          </ol>
        </Card>
      </div>

      <div className="space-y-5">
        {results.agent && (
          <Card title="Final report" actions={<><ModeBadge mode={results.agent.mode} model={results.agent.models_used[0]} ms={results.agent.duration_ms} /><Button size="sm" variant="secondary" icon={<BookmarkPlus size={14} />} onClick={save}>Save</Button></>}>
            <Markdown>{results.agent.final_answer}</Markdown>
          </Card>
        )}
        {results.caption && (
          <Card title="1 · Vision analysis" actions={<ModeBadge mode={results.caption.mode} model={results.caption.model_used} ms={results.caption.processing_time_ms} />}>
            <p className="font-medium text-white">{results.caption.caption}</p>
            <p className="mt-1 text-sm text-gray-300">{results.caption.description}</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {results.caption.objects.map((o) => (
                <Badge key={o}>{o}</Badge>
              ))}
            </div>
          </Card>
        )}
        {results.vqa && (
          <Card title="2 · Visual answer" actions={<ModeBadge mode={results.vqa.mode} model={results.vqa.model_used} ms={results.vqa.latency_ms} />}>
            <Markdown>{results.vqa.answer}</Markdown>
          </Card>
        )}
        {results.rag && (
          <Card title="3 · Knowledge" subtitle={`${results.rag.sources.length} passages retrieved`} actions={results.rag.model_used && <ModeBadge mode={results.rag.mode} model={results.rag.model_used} ms={results.rag.latency_ms} />}>
            <Markdown>{results.rag.answer}</Markdown>
            {results.rag.sources.length > 0 && (
              <ol className="mt-3 space-y-1 text-xs text-gray-400">
                {results.rag.sources.map((s, i) => (
                  <li key={`${s.doc_id}-${s.chunk_index}`}>
                    [{i + 1}] {s.source} · {Math.round(s.score * 100)}%
                  </li>
                ))}
              </ol>
            )}
          </Card>
        )}
        {!running && !results.caption && (
          <Card>
            <p className="text-sm text-gray-400">Add an image (or pick a sample), set a goal and run the pipeline. Each step's real output appears here as it finishes.</p>
          </Card>
        )}
      </div>
    </div>
  )
}
