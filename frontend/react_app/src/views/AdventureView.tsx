import clsx from 'clsx'
import { Backpack, Coins, Flag, MapPin, RotateCcw, Send, Skull, Swords, Trophy } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import ReactFlow, { Background, Controls, type Edge, type Node } from 'reactflow'
import 'reactflow/dist/style.css'
import { Badge, Button, Card, Input, Meter, ModeBadge, Spinner } from '../components/ui'
import { api, type GameResponse } from '../lib/api'
import { errorMessage, useApp } from '../lib/context'
import { useStoredState } from '../lib/storage'

const FALLBACK_SETTINGS = [
  { id: 'archive', description: 'a flooded underground archive of forbidden knowledge' },
  { id: 'cyberpunk', description: 'a rain-soaked neon megacity' },
  { id: 'fantasy', description: 'a high-fantasy kingdom on the edge of war' },
  { id: 'space', description: 'a derelict research starship near a black hole' },
  { id: 'mystery', description: 'a 1920s seaside hotel during a storm' },
]

export function AdventureView() {
  const { models, notify } = useApp()
  const [game, setGame] = useStoredState<GameResponse | null>('adventure-game', null, (g: any) => !!g?.game_state?.stats && Array.isArray(g.game_state.history) && Array.isArray(g.game_state.timeline) && Array.isArray(g.game_state.choices))
  const [settings, setSettings] = useState(FALLBACK_SETTINGS)
  const [name, setName] = useState('Ada')
  const [role, setRole] = useState('archivist')
  const [setting, setSetting] = useState('archive')
  const [custom, setCustom] = useState('')
  const [action, setAction] = useState('')
  const [busy, setBusy] = useState(false)
  const logEnd = useRef<HTMLDivElement>(null)

  useEffect(() => {
    api.gameSettings().then((r) => setSettings(r.settings), () => undefined)
  }, [])
  useEffect(() => logEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), [game?.game_state.history.length, busy])

  const start = async () => {
    setBusy(true)
    try {
      setGame(await api.gameStart(custom.trim() || setting, { name: name.trim() || 'Ada', role: role.trim() || 'explorer' }, models.text))
    } catch (error) {
      notify('error', errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const act = async (text: string) => {
    if (!game || !text.trim() || busy) return
    setBusy(true)
    setAction('')
    try {
      setGame(await api.gameAct(text.trim(), game.game_state, models.text))
    } catch (error) {
      notify('error', errorMessage(error))
      setAction(text)
    } finally {
      setBusy(false)
    }
  }

  const { nodes, edges } = useMemo(() => {
    const timeline = game?.game_state.timeline ?? []
    return {
      nodes: timeline.map<Node>((t, i) => ({
        id: t.id,
        position: { x: (i % 2) * 70, y: i * 90 },
        data: { label: `${i + 1}. ${t.label}` },
        style: {
          background: i === timeline.length - 1 ? '#FBE9E5' : '#FFFFFF',
          color: '#1C2127',
          border: `1px solid ${t.stats.health < 40 ? '#B3261E' : '#B9C0C8'}`,
          borderRadius: 10,
          fontSize: 12,
          width: 190,
        },
      })),
      edges: timeline.filter((t) => t.parent).map<Edge>((t) => ({ id: `${t.parent}-${t.id}`, source: t.parent!, target: t.id, animated: true, label: t.action?.slice(0, 28), labelStyle: { fill: '#5D6672', fontSize: 10 }, labelBgStyle: { fill: '#F7F9FB' } })),
    }
  }, [game?.game_state.timeline])

  if (!game) {
    return (
      <div className="mx-auto max-w-3xl">
        <Card title="New adventure" subtitle="An AI game master writes the story, tracks your stats and reacts to anything you type.">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm text-ink-soft">
              Character name
              <Input className="mt-1" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
            </label>
            <label className="text-sm text-ink-soft">
              Role
              <Input className="mt-1" value={role} onChange={(e) => setRole(e.target.value)} maxLength={40} placeholder="archivist, hacker, knight…" />
            </label>
          </div>
          <p className="mt-5 text-sm text-ink-soft">World</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {settings.map((s) => (
              <button key={s.id} onClick={() => { setSetting(s.id); setCustom('') }} className={clsx('rounded-panel border p-3 text-left', setting === s.id && !custom ? 'border-ink bg-inset' : 'border-rule hover:border-rule-strong')}>
                <p className="font-medium capitalize text-ink">{s.id}</p>
                <p className="text-xs text-pencil">{s.description}</p>
              </button>
            ))}
          </div>
          <label className="mt-4 block text-sm text-ink-soft">
            …or describe your own world
            <Input className="mt-1" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="e.g. a floating city of glass ruled by clockwork owls" />
          </label>
          <Button className="mt-5 w-full" icon={<Swords size={16} />} loading={busy} onClick={start}>
            Begin the adventure
          </Button>
        </Card>
      </div>
    )
  }

  const state = game.game_state
  const over = state.status !== 'playing'

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(320px,0.75fr)]">
      <Card
        className="flex min-h-[640px] flex-col"
        title={
          <span className="flex items-center gap-2">
            <MapPin size={16} className="text-pencil" /> {state.location}
          </span>
        }
        subtitle={`${state.persona.name} the ${state.persona.role}, turn ${state.turn}`}
        actions={
          <>
            {game.mode && <ModeBadge mode={game.mode} model={game.model_used} />}
            <Button size="sm" variant="secondary" icon={<RotateCcw size={14} />} onClick={() => setGame(null)}>
              New game
            </Button>
          </>
        }
      >
        <div className="flex-1 space-y-4 overflow-y-auto pr-1" style={{ maxHeight: 560 }}>
          {state.history.map((entry, i) =>
            entry.role === 'player' ? (
              <p key={i} className="ml-auto w-fit max-w-[80%] rounded-panel bg-inset px-3.5 py-2 text-sm font-medium text-ink ring-1 ring-inset ring-rule">
                {entry.text}
              </p>
            ) : (
              <p key={i} className="font-serif text-[15px] leading-relaxed text-ink">
                {entry.text}
              </p>
            ),
          )}
          {busy && <Spinner label="The game master is writing…" />}
          {over && (
            <div className={clsx('flex items-center gap-3 rounded-panel border p-4', state.status === 'won' ? 'border-ok/40 bg-ok-soft text-ok' : 'border-bad/40 bg-bad-soft text-bad')}>
              {state.status === 'won' ? <Trophy size={22} /> : <Skull size={22} />}
              <div>
                <p className="font-semibold">{state.status === 'won' ? 'Victory!' : 'Your journey ends here.'}</p>
                <p className="text-sm opacity-80">Start a new game to play again.</p>
              </div>
            </div>
          )}
          <div ref={logEnd} />
        </div>
        {!over && (
          <div className="mt-4 space-y-3 border-t border-rule pt-4">
            <div className="grid gap-2 sm:grid-cols-3">
              {state.choices.map((choice) => (
                <button key={choice} data-choice disabled={busy} onClick={() => act(choice)} className="rounded-control border border-rule-strong bg-inset px-3 py-2 text-left text-sm text-ink hover:border-ink disabled:opacity-50">
                  {choice}
                </button>
              ))}
            </div>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                void act(action)
              }}
            >
              <Input value={action} onChange={(e) => setAction(e.target.value)} placeholder="…or type anything you want to do" maxLength={300} disabled={busy} />
              <Button type="submit" icon={<Send size={15} />} disabled={busy || !action.trim()}>
                Act
              </Button>
            </form>
          </div>
        )}
      </Card>

      <div className="space-y-5">
        <Card title="Character">
          <div className="space-y-3">
            <Meter label="Health" value={state.stats.health} tone={state.stats.health < 35 ? 'bg-bad' : 'bg-ok'} />
            <Meter label="Mana" value={state.stats.mana} tone="bg-ink" />
            <div className="flex items-center gap-2 text-sm text-warn">
              <Coins size={15} /> {state.stats.gold} gold
            </div>
          </div>
          <h4 className="mb-2 mt-5 flex items-center gap-2 text-sm font-semibold text-ink">
            <Backpack size={15} /> Inventory
          </h4>
          <div className="flex flex-wrap gap-1.5">
            {state.inventory.length ? state.inventory.map((item) => <Badge key={item}>{item}</Badge>) : <span className="text-sm text-pencil">empty</span>}
          </div>
        </Card>
        <Card title={<span className="flex items-center gap-2"><Flag size={15} /> Story map</span>} subtitle="Each node is a story beat; edges are your actions.">
          <div className="h-[380px] overflow-hidden rounded-panel border border-rule bg-sheet">
            <ReactFlow nodes={nodes} edges={edges} fitView fitViewOptions={{ maxZoom: 0.9, padding: 0.25 }} proOptions={{ hideAttribution: true }} nodesConnectable={false} minZoom={0.3}>
              <Background color="#1e293b" gap={18} />
              <Controls showInteractive={false} />
            </ReactFlow>
          </div>
        </Card>
      </div>
    </div>
  )
}
