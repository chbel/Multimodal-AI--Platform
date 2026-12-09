import clsx from 'clsx'
import { Bot, Calculator, Eye, History, StickyNote, Play, Search, Sparkles, Wrench } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, Card, EmptyState, Markdown, ModeBadge, Spinner, Textarea, formatMs, shortModel } from '../components/ui'
import { api, type AgentResponse } from '../lib/api'
import { errorMessage, useApp } from '../lib/context'
import { toDataUrl } from '../lib/image'
import { useStoredState } from '../lib/storage'

const TOOL_ICONS: Record<string, typeof Bot> = {
  search_knowledge: Search,
  analyze_image: Eye,
  calculate: Calculator,
  save_note: StickyNote,
  final_answer: Sparkles,
}

const EXAMPLES = [
  'Using the knowledge base, explain how VisionQuest deploys to Vercel, then save a short checklist as a note.',
  'Look at the attached image, list what you see, and estimate the total of any numbers shown.',
  'If revenue grows from 120k to 210k over four quarters, what is the average growth per quarter in percent? Show the math.',
  'Search the docs for the API endpoints and summarize which ones accept images.',
]

interface Run {
  task: string
  at: string
  result: AgentResponse
  withImage: boolean
}

export function AgentView() {
  const { image, library, addDocs, notify, models, goTo } = useApp()
  const [task, setTask] = useState(EXAMPLES[0])
  const [attach, setAttach] = useState(true)
  const [running, setRunning] = useState(false)
  const [runs, setRuns] = useStoredState<Run[]>('agent-runs', [], (v: any) => Array.isArray(v) && v.every((r: any) => Array.isArray(r?.result?.steps) && typeof r?.result?.final_answer === 'string'))
  const [selected, setSelected] = useState(0)

  const run = async () => {
    if (!task.trim()) return
    setRunning(true)
    try {
      const withImage = attach && !!image
      const result = await api.agent(task, library, withImage ? await toDataUrl(image!.blob) : undefined, models.text)
      if (result.notes_created.length) {
        addDocs(result.notes_created)
        notify('success', `The agent saved ${result.notes_created.length} note(s) to your knowledge base.`)
      }
      setRuns((all) => [{ task, at: new Date().toISOString(), result, withImage }, ...all].slice(0, 12))
      setSelected(0)
    } catch (error) {
      notify('error', errorMessage(error))
    } finally {
      setRunning(false)
    }
  }

  const current = runs[selected]

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
      <div className="space-y-5">
        <Card title="Task" subtitle="The agent decides which tools to use, sees their results, and iterates (up to 6 tool calls).">
          <Textarea rows={5} value={task} onChange={(e) => setTask(e.target.value)} placeholder="Describe what you want the agent to do…" />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button icon={<Play size={15} />} loading={running} onClick={run} disabled={!task.trim()}>
              Run agent
            </Button>
            <label className={clsx('flex items-center gap-2 text-sm', image ? 'text-ink' : 'text-pencil')}>
              <input type="checkbox" checked={attach && !!image} disabled={!image} onChange={(e) => setAttach(e.target.checked)} />
              Attach current image
              {image ? <img src={image.url} alt="" className="h-7 w-7 rounded object-cover" /> : <button className="text-ink underline decoration-marker decoration-[1.5px] underline-offset-2" onClick={() => goTo('studio')}>(add one in Vision)</button>}
            </label>
          </div>
          <div className="mt-5">
            <p className="text-sm text-pencil">Examples</p>
            {EXAMPLES.map((example) => (
              <button key={example} onClick={() => setTask(example)} className="block w-full border-b border-rule py-2 text-left text-sm text-ink-soft first:border-t hover:text-ink">
                {example}
              </button>
            ))}
          </div>
        </Card>

        <Card title="Tools available" subtitle="The model calls these by name with JSON arguments.">
          <ul className="grid gap-2 text-sm sm:grid-cols-2">
            {[
              ['search_knowledge', 'BM25 search over docs + your library'],
              ['analyze_image', 'Ask a vision model about the attached image'],
              ['calculate', 'Safe arithmetic (sqrt, log, ^, …)'],
              ['save_note', 'Write findings into your knowledge base'],
            ].map(([name, desc]) => {
              const Icon = TOOL_ICONS[name]
              return (
                <li key={name} className="flex gap-2 rounded-control border border-rule p-2.5">
                  <Icon size={16} className="mt-0.5 shrink-0 text-pencil" />
                  <div>
                    <code className="text-xs text-ink">{name}</code>
                    <p className="text-xs text-pencil">{desc}</p>
                  </div>
                </li>
              )
            })}
          </ul>
        </Card>

        {runs.length > 0 && (
          <Card title="Run history" actions={<Button size="sm" variant="ghost" onClick={() => setRuns([])}>Clear</Button>}>
            <ul className="space-y-1">
              {runs.map((r, i) => (
                <li key={r.at}>
                  <button onClick={() => setSelected(i)} className={clsx('flex w-full items-center gap-2 rounded-control px-3 py-2 text-left text-sm', i === selected ? 'bg-inset text-ink' : 'text-ink-soft hover:bg-inset')}>
                    <History size={14} className="shrink-0" />
                    <span className="flex-1 truncate">{r.task}</span>
                    <span className="text-xs text-pencil">{r.result.steps.length} steps</span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      <div className="space-y-5">
        {running && (
          <Card>
            <Spinner label="The agent is working: planning, calling tools, reading results… (can take up to a minute on free models)" />
          </Card>
        )}
        {!current && !running && (
          <Card>
            <EmptyState icon={<Bot size={34} />} title="No runs yet">Run a task to see the agent's reasoning trace here.</EmptyState>
          </Card>
        )}
        {current && (
          <>
            <Card
              title="Final answer"
              subtitle={current.task}
              actions={
                <>
                  <ModeBadge mode={current.result.mode} model={current.result.models_used[0]} ms={current.result.duration_ms} />
                  {current.withImage && <Badge tone="violet">with image</Badge>}
                </>
              }
            >
              <Markdown>{current.result.final_answer}</Markdown>
            </Card>
            <Card title="Reasoning trace" subtitle={`${current.result.tools_used.length} tool calls, ${current.result.models_used.join(', ') || 'rules'}`}>
              <ol className="relative space-y-4 border-l border-rule pl-6">
                {current.result.steps.map((step, i) => {
                  const Icon = TOOL_ICONS[step.tool] ?? Wrench
                  return (
                    <li key={i} className="relative">
                      <span className="absolute -left-[37px] flex h-7 w-7 items-center justify-center rounded-full border border-rule-strong bg-sheet text-ink-soft">
                        <Icon size={14} />
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="text-sm font-semibold text-ink">{step.tool}</code>
                        <span className="text-xs tabular-nums text-pencil">{formatMs(step.ms)}</span>
                        {step.model && step.model !== 'rules' && current.result.models_used.length > 1 && <span className="text-xs text-pencil">{shortModel(step.model)}</span>}
                      </div>
                      {step.thought && <p className="mt-1 text-sm italic text-pencil">“{step.thought}”</p>}
                      {step.input && <pre className="mt-2 overflow-x-auto rounded-control bg-inset p-2 text-xs text-warn">{step.input}</pre>}
                      {step.tool !== 'final_answer' && (
                        <details className="mt-2">
                          <summary className="cursor-pointer select-none text-xs text-pencil hover:text-ink">Result ({step.output.length} chars)</summary>
                          <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap rounded-control bg-inset p-2 text-xs text-ink-soft">{step.output}</pre>
                        </details>
                      )}
                    </li>
                  )
                })}
              </ol>
            </Card>
          </>
        )}
      </div>
    </div>
  )
}
