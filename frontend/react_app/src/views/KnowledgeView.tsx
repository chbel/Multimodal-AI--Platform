import { BookOpen, FileText, FileUp, ImagePlus, Library, Plus, Search, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Badge, Button, Card, EmptyState, Input, Markdown, ModeBadge, Spinner, Textarea } from '../components/ui'
import { api, type RagAnswer, type SearchResult } from '../lib/api'
import { errorMessage, useApp } from '../lib/context'
import { prepareImage } from '../lib/image'

const TEXT_TYPES = '.txt,.md,.markdown,.csv,.json,.log,.html,.xml,.yaml,.yml'

function highlight(text: string, terms: string[]): ReactNode {
  if (!terms.length) return text
  const pattern = new RegExp(`\\b(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\w*`, 'gi')
  const parts = text.split(pattern)
  return parts.map((part, i) =>
    terms.some((t) => part.toLowerCase().startsWith(t)) ? (
      <mark key={i} className="rounded bg-brand-500/30 px-0.5 text-white">
        {part}
      </mark>
    ) : (
      part
    ),
  )
}

export function KnowledgeView() {
  const { library, addDocs, removeDoc, notify, models } = useApp()
  const [builtin, setBuiltin] = useState<Array<{ id: string; title: string; chunks: number; source: string }>>([])
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState<RagAnswer | null>(null)
  const [results, setResults] = useState<SearchResult[] | null>(null)
  const [busy, setBusy] = useState<'answer' | 'search' | 'image' | null>(null)
  const files = useRef<HTMLInputElement>(null)
  const images = useRef<HTMLInputElement>(null)

  useEffect(() => {
    api.builtinDocs().then((r) => setBuiltin(r.documents.filter((d) => d.source === 'built-in')), () => setBuiltin([]))
  }, [])

  const addNote = () => {
    if (!text.trim()) return
    addDocs([{ title: title.trim() || text.trim().split('\n')[0].slice(0, 60), text: text.trim() }])
    setTitle('')
    setText('')
    notify('success', 'Note added. It is searchable right away.')
  }

  const importFiles = async (list: FileList | null) => {
    if (!list?.length) return
    const docs = await Promise.all(
      Array.from(list).map(async (file) => {
        if (file.size > 2_000_000) throw new Error(`${file.name} is larger than 2 MB`)
        return { title: file.name, text: await file.text() }
      }),
    ).catch((error) => {
      notify('error', errorMessage(error))
      return []
    })
    if (docs.length) {
      addDocs(docs)
      notify('success', `Imported ${docs.length} file${docs.length > 1 ? 's' : ''}.`)
    }
  }

  const importImage = async (file: File | undefined) => {
    if (!file) return
    setBusy('image')
    try {
      const img = await prepareImage(file)
      const res = await api.imageToDoc(img.blob, img.name)
      addDocs([res.document])
      notify('success', `Described ${file.name} with the vision model and added it as a document.`)
    } catch (error) {
      notify('error', errorMessage(error))
    } finally {
      setBusy(null)
    }
  }

  const ask = async () => {
    if (!question.trim()) return
    setBusy('answer')
    setResults(null)
    try {
      setAnswer(await api.answer(question, library, models.text))
    } catch (error) {
      notify('error', errorMessage(error))
    } finally {
      setBusy(null)
    }
  }

  const search = async () => {
    if (!question.trim()) return
    setBusy('search')
    setAnswer(null)
    try {
      setResults((await api.search(question, library)).results)
    } catch (error) {
      notify('error', errorMessage(error))
    } finally {
      setBusy(null)
    }
  }

  const shown = answer?.sources ?? results

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
      <div className="space-y-5">
        <Card title="Add knowledge" subtitle="Your documents are stored in this browser and sent with each question.">
          <div className="space-y-3">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title (optional)" />
            <Textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste notes, an article, meeting minutes, documentation…" />
            <div className="flex flex-wrap gap-2">
              <Button icon={<Plus size={15} />} onClick={addNote} disabled={!text.trim()}>
                Add note
              </Button>
              <Button variant="secondary" icon={<FileUp size={15} />} onClick={() => files.current?.click()}>
                Import files
              </Button>
              <Button variant="secondary" icon={<ImagePlus size={15} />} loading={busy === 'image'} onClick={() => images.current?.click()}>
                From image
              </Button>
              <input ref={files} type="file" multiple accept={TEXT_TYPES} hidden onChange={(e) => { void importFiles(e.target.files); e.target.value = '' }} />
              <input ref={images} type="file" accept="image/*" hidden onChange={(e) => { void importImage(e.target.files?.[0]); e.target.value = '' }} />
            </div>
          </div>
        </Card>

        <Card title="Library" subtitle={`${library.length} of your documents · ${builtin.length} built-in`}>
          <ul className="max-h-[420px] space-y-2 overflow-y-auto">
            {library.map((doc) => (
              <li key={doc.id} className="group flex items-start gap-3 rounded-lg border border-gray-800 bg-gray-950/50 p-3">
                <FileText size={16} className="mt-0.5 shrink-0 text-brand-300" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-gray-100">{doc.title}</p>
                  <p className="line-clamp-2 text-xs text-gray-400">{doc.text}</p>
                  <p className="mt-1 text-xs text-gray-500">{doc.text.length.toLocaleString()} chars · {new Date(doc.createdAt).toLocaleDateString()}</p>
                </div>
                <button aria-label={`Delete ${doc.title}`} className="text-gray-500 hover:text-red-300" onClick={() => removeDoc(doc.id)}>
                  <Trash2 size={15} />
                </button>
              </li>
            ))}
            {builtin.map((doc) => (
              <li key={doc.id} className="flex items-center gap-3 rounded-lg border border-gray-800/60 p-3 text-sm text-gray-400">
                <Library size={16} className="shrink-0" />
                <span className="flex-1 truncate">{doc.title}</span>
                <Badge>built-in · {doc.chunks} chunks</Badge>
              </li>
            ))}
            {!library.length && !builtin.length && <EmptyState icon={<BookOpen size={28} />} title="No documents yet" />}
          </ul>
        </Card>
      </div>

      <div className="space-y-5">
        <Card title="Ask the knowledge base" subtitle="Retrieves the best passages with BM25, then a model answers with citations.">
          <form
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault()
              void ask()
            }}
          >
            <Input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="e.g. How do I deploy this project to Vercel?" />
            <div className="flex gap-2">
              <Button type="submit" icon={<BookOpen size={15} />} loading={busy === 'answer'} disabled={!question.trim()}>
                Answer
              </Button>
              <Button type="button" variant="secondary" icon={<Search size={15} />} loading={busy === 'search'} disabled={!question.trim()} onClick={search}>
                Search only
              </Button>
            </div>
          </form>
        </Card>

        {busy === 'answer' && (
          <Card>
            <Spinner label="Retrieving passages and writing a cited answer…" />
          </Card>
        )}

        {answer && (
          <Card title="Answer" actions={answer.model_used ? <ModeBadge mode={answer.mode} model={answer.model_used} ms={answer.latency_ms} /> : <Badge>no matches</Badge>}>
            <Markdown>{answer.answer}</Markdown>
          </Card>
        )}

        {shown && (
          <Card title={`Retrieved passages (${shown.length})`} subtitle="Ranked by BM25 relevance; score is relative to the best match.">
            {shown.length === 0 ? (
              <EmptyState icon={<Search size={28} />} title="Nothing matched">Try other words, or add a document that covers this topic.</EmptyState>
            ) : (
              <ol className="space-y-3">
                {shown.map((r, i) => (
                  <li key={`${r.doc_id}-${r.chunk_index}`} className={`rounded-lg border p-3 ${answer?.cited.includes(i + 1) ? 'border-brand-600 bg-brand-900/20' : 'border-gray-800 bg-gray-950/50'}`}>
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <Badge tone="blue">[{i + 1}]</Badge>
                      <span className="min-w-0 truncate text-sm font-medium text-gray-100">{r.source}</span>
                      <Badge tone={r.origin === 'user' ? 'violet' : 'gray'}>{r.origin}</Badge>
                      {answer?.cited.includes(i + 1) && <Badge tone="green">cited</Badge>}
                      <span className="ml-auto font-mono text-xs text-gray-400">
                        {Math.round(r.score * 100)}% · bm25 {r.bm25}
                      </span>
                    </div>
                    <div className="h-1 rounded-full bg-gray-800">
                      <div className="h-full rounded-full bg-brand-500" style={{ width: `${r.score * 100}%` }} />
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-gray-300">{highlight(r.chunk, r.matched_terms)}</p>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        )}
      </div>
    </div>
  )
}
