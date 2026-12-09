import clsx from 'clsx'
import { ExternalLink, FileJson, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button, Card, EmptyState, Input, formatMs } from '../components/ui'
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
            <a href="/api/v1/docs" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-ink underline decoration-marker decoration-[1.5px] underline-offset-2 hover:text-ink">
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
              <thead className="text-sm text-pencil">
                <tr>
                  <th className="py-2 pr-4">Endpoint</th>
                  <th className="py-2 pr-4">Calls</th>
                  <th className="py-2 pr-4">Avg latency</th>
                  <th className="py-2">Errors</th>
                </tr>
              </thead>
              <tbody>
                {stats.map(([key, g]) => (
                  <tr key={key} className="border-t border-rule">
                    <td className="py-2 pr-4 text-xs text-ink">{key}</td>
                    <td className="py-2 pr-4">{g.count}</td>
                    <td className="py-2 pr-4">{(g.total / g.count / 1000).toFixed(2)}s</td>
                    <td className={clsx('py-2', g.errors ? 'text-bad' : 'text-pencil')}>{g.errors}</td>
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
                    className={clsx('grid w-full grid-cols-[52px_1fr_auto_auto] items-center gap-2 rounded-control border px-3 py-2 text-left text-sm', c.id === selected?.id ? 'border-ink bg-inset' : 'border-rule hover:border-rule-strong')}
                  >
                    <span className={clsx('text-xs font-semibold', c.method === 'DELETE' ? 'text-bad' : 'text-ink-soft')}>{c.method}</span>
                    <code className="truncate text-xs text-ink">{c.path.split('?')[0]}</code>
                    <span className={clsx('text-xs tabular-nums', typeof c.status === 'number' && c.status < 400 ? 'text-pencil' : 'font-semibold text-bad')}>{c.status}</span>
                    <span className="w-14 text-right text-xs tabular-nums text-pencil">{formatMs(c.ms)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
          <Card title={selected ? `${selected.method} ${selected.path}` : 'Details'} subtitle={selected?.at}>
            {selected && (
              <div className="space-y-4">
                <div>
                  <p className="mb-1 text-sm text-pencil">Request</p>
                  <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-control bg-inset p-3 text-xs text-ink-soft">{JSON.stringify(selected.request ?? null, null, 2)}</pre>
                </div>
                <div>
                  <p className="mb-1 text-sm text-pencil">Response</p>
                  <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap break-words rounded-control bg-inset p-3 text-xs text-ink">{JSON.stringify(selected.response, null, 2)}</pre>
                </div>
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  )
}
