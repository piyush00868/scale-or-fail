import { ChevronDown, ChevronLeft, GripVertical, Minus, Plus, Power, Search, Trash2, Unplug, X } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import type { LinkConfig, Operation } from '../engine'
import type { Machine } from './model'
import { names, status } from './model'
import { groups, icons, tint } from './hardware'
import { add, changeLink, configure, discard, link, live, select, useLab } from './store'

function ComponentList() {
  const [query, setQuery] = useState('')
  const [folded, setFolded] = useState<string[]>([])
  const sections = groups.map(group => ({
    ...group, kinds: group.kinds.filter(kind => (names[kind] + ' ' + kind + ' ' + group.title).toLowerCase().includes(query.trim().toLowerCase())),
  })).filter(g => g.kinds.length)
  return <>
    <div className="pane-title"><h2>Components</h2><button className="mobile" aria-label="Close components" onClick={() => select(null)}><X size={18}/></button></div>
    <label className="search"><Search size={16}/><input type="search" placeholder="Search components" aria-label="Search components"
      value={query} onChange={e => setQuery(e.target.value)}/></label>
    <div className="parts-list scroller">
      {!sections.length && <p className="hint px-5">No matching components</p>}
      {sections.map(group => {
        const open = !!query || !folded.includes(group.title)
        return <section key={group.title}>
          <button className="section-label" aria-expanded={open} onClick={() => {
            setFolded(open ? [...folded, group.title] : folded.filter(t => t !== group.title))
          }}>{group.title}<ChevronDown size={14} className={open ? '' : '-rotate-90'}/></button>
          {open && group.kinds.map(kind => {
            const Icon = icons[kind]
            return <button className="part" draggable key={kind} title={'Drag to the canvas or click to add ' + names[kind]}
              onDragStart={event => {
                event.dataTransfer.setData('application/scale-component', kind)
                event.dataTransfer.effectAllowed = 'copy'
              }} onClick={() => add(kind)}>
              <span className="part-icon" style={{ color: tint(kind) }}><Icon size={17}/></span>
              {names[kind]}<GripVertical size={15} className="grip ml-auto"/>
            </button>
          })}
        </section>
      })}
    </div>
    <div className="shelf-tip"><Plus size={14}/> Drag or click to add</div>
  </>
}

function MachineSettings({ node }: { node: Machine }) {
  const { design, history } = useLab()
  const frame = history.at(-1)
  const snapshot = frame?.nodes.find(n => n.id === node.id)
  const Icon = icons[node.kind]
  const [target, setTarget] = useState('')
  const targets = design.machines.filter(n => n.id !== 'client' && n.id !== node.id && !design.links.some(l => l.from === node.id && l.to === n.id))
  const problem = frame?.failures.find(f => f.nodeId === node.id)
  const exitLinks = design.links.filter(l => l.from === node.id)
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = new FormData(e.currentTarget)
    configure({
      ...node, label: String(fields.get('label')).trim(),
      capacityRps: Number(fields.get('capacity')), baseLatencyMs: Number(fields.get('latency')),
      queueLimit: Number(fields.get('queue')), region: String(fields.get('region')).trim(),
      ...(node.kind === 'read-replica' ? { primaryId: String(fields.get('primary')), replicationLagMs: Number(fields.get('lag')) } : {}),
    })
  }
  return <div className="inspector scroller">
    <h3><Icon color={tint(node.kind)} size={19}/>{node.label}</h3>
    <p className="hint">{status(node, frame)} · {snapshot?.queued ?? 0} queued · {snapshot?.inFlight ?? 0} active</p>
    {problem && <p role="status" className="problem">{problem.message} {problem.metric} = {problem.value}, limit {problem.limit}.</p>}
    <div className="replica-step">Replicas <div>
      <button aria-label="Remove replica" disabled={node.replicas === 1} onClick={() => live(node.id, { replicas: node.replicas - 1 })}><Minus size={14}/></button>
      {node.replicas}<button aria-label="Add replica" disabled={node.replicas >= 32} onClick={() => live(node.id, { replicas: node.replicas + 1 })}><Plus size={14}/></button>
    </div></div>
    <p className="hint">{(node.capacityRps * node.replicas).toLocaleString('en-US')} req/s · ${(node.costPerHour * node.replicas).toFixed(2)}/h</p>
    <button className={'soft-button ' + (node.healthy ? 'danger' : 'positive')} onClick={() => live(node.id, { healthy: !node.healthy })}>
      <Power size={15}/>{node.healthy ? 'Take offline' : 'Bring online'}</button>
    <h4>Connections</h4>
    {exitLinks.map(l => <button className="link-item" key={l.to} onClick={() => select({ link: l })}>
      → {design.machines.find(n => n.id === l.to)?.label}<span>{l.operation ?? 'All'}</span></button>)}
    {targets.length > 0 && <div className="flex gap-2 mt-2">
      <select aria-label="Connect to" value={target} onChange={e => setTarget(e.target.value)}>
        <option value="">Connect to…</option>{targets.map(n => <option key={n.id} value={n.id}>{n.label}</option>)}
      </select>
      <button className="icon-btn" disabled={!target} aria-label="Add connection" onClick={() => link(node.id, target)}><Plus/></button>
    </div>}
    {!targets.length && !exitLinks.length && <p className="hint">No destinations available</p>}
    <h4>Configuration</h4>
    <form onSubmit={submit}>
      <label>Name<input required maxLength={32} name="label" defaultValue={node.label}/></label>
      <label>Capacity per replica (req/s)<input type="number" name="capacity" required min="1" max="1000000" defaultValue={node.capacityRps}/></label>
      <label>Base latency (ms)<input type="number" name="latency" required min="1" max="10000" defaultValue={node.baseLatencyMs}/></label>
      <label>Queue limit<input type="number" name="queue" required min="0" max="100000" defaultValue={node.queueLimit}/></label>
      <label>Region<input name="region" required maxLength={24} defaultValue={node.region}/></label>
      {node.kind === 'read-replica' && <>
        <label>Primary<select name="primary" defaultValue={node.primaryId}>{design.machines.filter(n => ['sql-db','nosql-db'].includes(n.kind)).map(n => <option key={n.id} value={n.id}>{n.label}</option>)}</select></label>
        <label>Replication lag (ms)<input type="number" name="lag" required min="0" max="60000" defaultValue={node.replicationLagMs ?? 100}/></label>
      </>}
      <button className="soft-button positive">Apply & restart</button>
    </form>
    {node.id !== 'client' && <button className="soft-button danger" onClick={() => discard()}><Trash2 size={15}/>Remove component</button>}
  </div>
}

function LinkSettings({ connection }: { connection: LinkConfig }) {
  const { machines } = useLab(s => s.design)
  const from = machines.find(n => n.id === connection.from)!
  const to = machines.find(n => n.id === connection.to)!
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = new FormData(e.currentTarget)
    const operation = fields.get('operation') as Operation | ''
    changeLink(connection, { from: from.id, to: to.id,
      ...(operation ? { operation } : {}), ...(fields.get('delay') ? { delayMs: Number(fields.get('delay')) } : {}) })
  }
  return <div className="inspector scroller">
    <h3>{from.label} → {to.label}</h3>
    <form onSubmit={submit}>
      <label>Route<select name="operation" defaultValue={connection.operation ?? ''} disabled={from.kind === 'load-balancer-l4'}>
        <option value="">All requests</option><option value="read">Reads only</option><option value="write">Writes only</option>
      </select></label>
      <label>Network delay (ms)<input name="delay" type="number" min="1" max="10000" placeholder={from.region === to.region ? '1 (local)' : '40 (remote)'} defaultValue={connection.delayMs}/></label>
      <button className="soft-button positive">Apply & restart</button>
    </form>
    <button className="soft-button danger" onClick={() => discard()}><Unplug size={15}/>Remove connection</button>
  </div>
}

export function Shelf() {
  const { selected, panel, design } = useLab()
  return <aside className={'shelf pane ' + (panel === 'parts' ? 'open' : '')} aria-label="Components and configuration">
    {!selected ? <ComponentList/> : <>
      <button className="back" onClick={() => select(null)}><ChevronLeft size={17}/>Components</button>
      {'machine' in selected ? <MachineSettings key={selected.machine} node={design.machines.find(n => n.id === selected.machine)!}/>
        : <LinkSettings key={JSON.stringify(selected.link)} connection={selected.link}/>}
    </>}
  </aside>
}
