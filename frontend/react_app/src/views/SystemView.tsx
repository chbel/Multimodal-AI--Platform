import { Eye, KeyRound, RefreshCw, Server, Trash2, Wrench } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Alert, Badge, Button, Card, Meter } from '../components/ui'
import { api, type ModelsResponse } from '../lib/api'
import { errorMessage, useApp } from '../lib/context'
import { clearAllStored } from '../lib/storage'

export function SystemView({ onRefreshHealth }: { onRefreshHealth: () => Promise<void> }) {
  const { health, online, aiReady, models, setModels, notify, library } = useApp()
  const [catalog, setCatalog] = useState<ModelsResponse | null>(null)
  const [loading, setLoading] = useState(false)

  const load = useCallback(
    async (refresh = false) => {
      setLoading(true)
      try {
        setCatalog(await api.models(refresh))
        await onRefreshHealth()
      } catch (error) {
        notify('error', errorMessage(error))
      } finally {
        setLoading(false)
      }
    },
    [notify, onRefreshHealth],
  )

  useEffect(() => {
    if (online) void load()
  }, [online, load])

  const visionModels = catalog?.models.filter((m) => m.vision) ?? []
  const short = (id: string) => id.replace(/:free$/, '')

  return (
    <div className="space-y-5">
      {!online && <Alert tone="error">The backend is not reachable. Start it with: cd backend &amp;&amp; python -m uvicorn app.main:app --port 8000</Alert>}

      {online && !aiReady && (
        <Card title={<span className="flex items-center gap-2"><KeyRound size={16} /> Connect real AI (free)</span>} subtitle="Without a key every feature still works, but answers come from simple rules.">
          <ol className="list-decimal space-y-2 pl-5 text-sm text-gray-300">
            <li>
              Create a free key at <a className="text-brand-300 underline" href="https://openrouter.ai/keys" target="_blank" rel="noreferrer">openrouter.ai/keys</a>.
            </li>
            <li>
              <b>Locally:</b> create <code className="rounded bg-gray-800 px-1">backend/.env</code> containing <code className="rounded bg-gray-800 px-1">OPENROUTER_API_KEY=sk-or-…</code> and restart the backend.
            </li>
            <li>
              <b>On Vercel:</b> Project → Settings → Environment Variables → add <code className="rounded bg-gray-800 px-1">OPENROUTER_API_KEY</code>, then redeploy.
            </li>
          </ol>
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title={<span className="flex items-center gap-2"><Server size={16} /> Backend</span>} actions={<Button size="sm" variant="secondary" icon={<RefreshCw size={14} />} loading={loading} onClick={() => load(true)}>Refresh</Button>}>
          {health ? (
            <div className="space-y-4 text-sm">
              <div className="flex flex-wrap gap-2">
                <Badge tone="green">{health.status}</Badge>
                <Badge>v{health.version}</Badge>
                <Badge tone="blue">{health.runtime}</Badge>
                <Badge>Python {health.system.python}</Badge>
                <Badge tone={aiReady ? 'green' : 'amber'}>{aiReady ? 'AI: OpenRouter' : 'AI: rules only'}</Badge>
              </div>
              <Meter label="CPU" value={Math.round(health.system.cpu_percent)} tone="bg-brand-500" />
              <Meter label="Memory" value={Math.round(health.system.memory_percent)} tone={health.system.memory_percent > 85 ? 'bg-amber-500' : 'bg-emerald-500'} />
              <p className="text-gray-400">
                Knowledge index: {health.knowledge.documents} built-in docs, {health.knowledge.chunks} chunks · your library: {library.length} docs · checked {new Date(health.timestamp).toLocaleTimeString()}
              </p>
            </div>
          ) : (
            <p className="text-sm text-gray-400">No health data.</p>
          )}
        </Card>

        <Card title={<span className="flex items-center gap-2"><Wrench size={16} /> Model selection</span>} subtitle="Auto tries the best free model and falls back to the next one if it is busy.">
          <div className="space-y-4 text-sm">
            <label className="block text-gray-300">
              Text / reasoning model
              <select value={models.text} onChange={(e) => setModels({ ...models, text: e.target.value })} className="mt-1 w-full rounded-lg border border-gray-700 bg-gray-950 px-3 py-2 text-gray-100">
                <option value="auto">Auto ({catalog?.text_chain.map(short).slice(0, 2).join(' → ') || 'best available'})</option>
                {catalog?.models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} · {Math.round(m.context_length / 1000)}k ctx
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-gray-300">
              Vision model
              <select value={models.vision} onChange={(e) => setModels({ ...models, vision: e.target.value })} className="mt-1 w-full rounded-lg border border-gray-700 bg-gray-950 px-3 py-2 text-gray-100">
                <option value="auto">Auto ({catalog?.vision_chain.map(short).slice(0, 2).join(' → ') || 'best available'})</option>
                {visionModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            {catalog?.error && <Alert tone="warning">{catalog.error}</Alert>}
          </div>
        </Card>
      </div>

      {catalog && catalog.models.length > 0 && (
        <Card title="Free models available on OpenRouter right now" subtitle={`${catalog.models.length} models · refreshed hourly`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-gray-500">
                <tr>
                  <th className="py-2 pr-4">Model</th>
                  <th className="py-2 pr-4">Context</th>
                  <th className="py-2 pr-4">Capabilities</th>
                </tr>
              </thead>
              <tbody>
                {catalog.models.map((m) => (
                  <tr key={m.id} className="border-t border-gray-800">
                    <td className="py-2 pr-4">
                      <p className="text-gray-100">{m.name}</p>
                      <code className="text-xs text-gray-500">{m.id}</code>
                    </td>
                    <td className="py-2 pr-4 font-mono text-xs">{Math.round(m.context_length / 1000)}k</td>
                    <td className="py-2 pr-4">
                      <div className="flex flex-wrap gap-1">
                        {m.vision && <Badge tone="violet"><Eye size={11} /> vision</Badge>}
                        {m.tools && <Badge>tools</Badge>}
                        {m.json_mode && <Badge>json</Badge>}
                        {catalog.text_chain[0] === m.id && <Badge tone="green">default text</Badge>}
                        {catalog.vision_chain[0] === m.id && <Badge tone="green">default vision</Badge>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card title="Local data" subtitle="Your library, chats, agent runs and saved game live in this browser (localStorage).">
        <Button
          variant="danger"
          icon={<Trash2 size={15} />}
          onClick={() => {
            if (window.confirm('Delete all VisionQuest data stored in this browser (library, chats, game, agent runs)?')) {
              clearAllStored()
              window.location.reload()
            }
          }}
        >
          Clear all local data
        </Button>
      </Card>
    </div>
  )
}
