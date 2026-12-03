import clsx from 'clsx'
import { ExternalLink, FileJson, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge, Button, Card, EmptyState, Input } from '../components/ui'
import type { ApiCall } from '../lib/api'

export function InspectorView({ calls, onClear }: { calls: ApiCall[]; onClear: () => void }) {
  const [filter, setFilter] = useState('')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const visible = calls.filter((c) => c.path.toLowerCase().includes(filter.toLowerCase()))
  const selected = calls.find((c) => c.id === selectedId) ?? visible[0]

  const stats = useMemo(() => {
    const groups = new Map<string, { count: number; total: number; errors: number }>()
    calls.forEach((c) => {
      const key = `${c.method} ${c.path.split('?')[0]}`
      const g = groups.get(key) ?? { count: 0, total: 0, errors: 0 }
      g.count += 1
      g.total += c.ms
      if (typeof c.status !== 'number' || c.status >= 400) g.errors += 1
      groups.set(key, g)
    })
    return Array.from(groups.entries()).sort((a, b) => b[1].count - a[1].count)
  }, [calls])

  return (
    <div className="space-y-5">
      <Card
        title="Endpoint statistics"
        subtitle="Measured in your browser for this session."
        actions={
          <>
            <a href="/api/v1/docs" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-brand-300 hover:text-brand-200">
              Swagger docs <ExternalLink size={13} />
            </a>
            <Button size="sm" variant="ghost" icon={<Trash2 size={14} />} onClick={onClear} disabled={!calls.length}>
              Clear
            </Button>
          </>
        }
      >
        {stats.length === 0 ? (
          <EmptyState icon={<FileJson size={30} />} title="No requests yet">Use any feature and every API call will appear here with its payloads.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-gray-500">
                <tr>
                  <th className="py-2 pr-4">Endpoint</th>
                  <th className="py-2 pr-4">Calls</th>
                  <th className="py-2 pr-4">Avg latency</th>
                  <th className="py-2">Errors</th>
                </tr>
              </thead>
              <tbody>
                {stats.map(([key, g]) => (
                  <tr key={key} className="border-t border-gray-800">
                    <td className="py-2 pr-4 font-mono text-xs text-gray-200">{key}</td>
                    <td className="py-2 pr-4">{g.count}</td>
                    <td className="py-2 pr-4">{(g.total / g.count / 1000).toFixed(2)}s</td>
                    <td className={clsx('py-2', g.errors ? 'text-red-300' : 'text-gray-500')}>{g.errors}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {calls.length > 0 && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <Card title="Request log">
            <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by path…" className="mb-3" />
            <ul className="max-h-[560px] space-y-1.5 overflow-y-auto">
              {visible.map((c) => (
                <li key={c.id}>
                  <button
                    onClick={() => setSelectedId(c.id)}
                    className={clsx('grid w-full grid-cols-[52px_1fr_auto_auto] items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm', c.id === selected?.id ? 'border-brand-600 bg-brand-900/20' : 'border-gray-800 hover:border-gray-600')}
                  >
                    <span className={clsx('text-xs font-bold', c.method === 'GET' ? 'text-emerald-400' : c.method === 'DELETE' ? 'text-red-400' : 'text-amber-400')}>{c.method}</span>
                    <code className="truncate text-xs text-gray-200">{c.path.split('?')[0]}</code>
                    <Badge tone={typeof c.status === 'number' && c.status < 400 ? 'green' : 'red'}>{c.status}</Badge>
                    <span className="text-xs text-gray-500">{c.ms >= 1000 ? `${(c.ms / 1000).toFixed(1)}s` : `${c.ms}ms`}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
          <Card title={selected ? `${selected.method} ${selected.path}` : 'Details'} subtitle={selected?.at}>
            {selected && (
              <div className="space-y-4">
                <div>
                  <p className="mb-1 text-xs uppercase tracking-wide text-gray-500">Request</p>
                  <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-gray-950 p-3 font-mono text-xs text-amber-100">{JSON.stringify(selected.request ?? null, null, 2)}</pre>
                </div>
                <div>
                  <p className="mb-1 text-xs uppercase tracking-wide text-gray-500">Response</p>
                  <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap break-words rounded-lg bg-gray-950 p-3 font-mono text-xs text-gray-200">{JSON.stringify(selected.response, null, 2)}</pre>
                </div>
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  )
}
