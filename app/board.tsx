'use client'

import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import {
  Background, BackgroundVariant, BaseEdge, getBezierPath, Handle, Position, ReactFlow,
  ReactFlowProvider, getViewportForBounds, useOnViewportChange, useReactFlow, useStore,
} from '@xyflow/react'
import type { Edge, EdgeProps, Node, NodeProps } from '@xyflow/react'
import { Check, CircleAlert, Focus, Minus, Plus, PowerOff, X, Maximize, Minimize } from 'lucide-react'
import type { ComponentKind } from '../engine'
import { Hardware, tint } from './hardware'
import { keyOf, status } from './model'
import type { Machine } from './model'
import { add, link, move, select, update, useLab } from './store'

type Device = Node<{ machine: Machine, vertical: boolean }, 'device'>
type Pipe = Edge<{ count: number, running: boolean, speed: number }, 'pipe'>

const DeviceNode = memo(function DeviceNode({ data, selected }: NodeProps<Device>) {
  const frame = useLab(s => s.history.at(-1))
  const { machine, vertical } = data
  const state = status(machine, frame)
  const node = frame?.nodes.find(n => n.id === machine.id)
  const load = Math.round((node?.utilization ?? 0) * 100)
  const client = machine.id === 'client'
  const StatusIcon = state === 'Healthy' ? Check : state === 'Offline' ? PowerOff : CircleAlert
  return <div className={'device ' + (vertical ? 'vertical ' : '') + state + (selected ? ' chosen' : '')}
    style={{ '--tint': tint(machine.kind) } as React.CSSProperties} data-machine={machine.id}>
    <div className="device-body">
      {!client && <Handle type="target" position={vertical ? Position.Top : Position.Left}/>}
      <Hardware kind={machine.kind}/>
      <span className="health-badge" title={state}><StatusIcon size={11} strokeWidth={3}/><span className="sr-only">{state}</span></span>
      {machine.replicas > 1 && <span className="replicas">×{machine.replicas}</span>}
      <Handle type="source" position={vertical ? Position.Bottom : Position.Right}/>
    </div>
    <div className="device-title" title={machine.label}>{machine.label}</div>
    <div className="device-detail">{state === 'Offline' ? 'Offline' : client ? (frame?.incoming ?? 0) + ' req/s'
      : (state === 'Healthy' ? '' : state + ' · ') + load + '% load'}</div>
  </div>
})

function PipeEdge({ id, data, selected, ...props }: EdgeProps<Pipe>) {
  const [path] = getBezierPath({ ...props, curvature: 0.45 })
  const active = Boolean(data?.count)
  const particles = Math.min(4, 1 + Math.floor((data?.count ?? 0) / 125))
  const duration = 1.7 / Math.sqrt(data?.speed ?? 1)
  return <>
    <BaseEdge id={id} path={path} interactionWidth={22}
      style={{ stroke: selected ? '#fbfcff' : active ? '#83c963' : '#49505c', strokeWidth: selected ? 3 : 1.8,
        strokeDasharray: active ? 'none' : '5 5' }}/>
    {active && Array.from({ length: particles }, (_, i) => <circle key={i} className="packet" r="3.5"
      style={{ offsetPath: 'path("' + path + '")', animationDuration: duration + 's',
        animationDelay: (-duration * (i + .35) / particles) + 's', animationPlayState: data?.running ? 'running' : 'paused' }}/>)}
  </>
}

const nodeTypes = { device: DeviceNode }
const edgeTypes = { pipe: PipeEdge }
const wideFit = { padding: .13, minZoom: .15, maxZoom: 1.22 }
const phoneFit = { ...wideFit, padding: .34 }

function transpose(p: { x: number, y: number }, inverse = false) {
  return inverse ? { x: p.y / .74, y: p.x } : { x: p.y, y: p.x * .74 }
}

function Network({ vertical }: { vertical: boolean }) {
  const design = useLab(s => s.design)
  const selected = useLab(s => s.selected)
  const frame = useLab(s => s.history.at(-1))
  const running = useLab(s => s.running)
  const speed = useLab(s => s.speed)
  const fit = useLab(s => s.fit)
  const notice = useLab(s => s.notice)
  const [zoom, setZoom] = useState(1)
  const [expanded, setExpanded] = useState(false)
  const { zoomIn, zoomOut, getNodes, getNodesBounds, setViewport, screenToFlowPosition, zoomTo } = useReactFlow<Device, Pipe>()
  const fitOptions = vertical ? phoneFit : wideFit
  const width = useStore(s => s.width)
  const height = useStore(s => s.height)
  useOnViewportChange({ onChange: ({ zoom }) => setZoom(zoom) })
  // A resize can change the available canvas without changing the graph.
  // Use the measured viewport directly, independent of queued node updates.
  const centerGraph = useCallback((duration = 0) => {
    const current = getNodes()
    if (!width || !height || !current.length) return
    const bounds = getNodesBounds(current)
    const view = getViewportForBounds(bounds, width, height, fitOptions.minZoom, fitOptions.maxZoom, fitOptions.padding)
    void setViewport(view, { duration })
  }, [width, height, getNodes, getNodesBounds, setViewport, fitOptions])

  useEffect(() => {
    const id = requestAnimationFrame(() => centerGraph())
    return () => cancelAnimationFrame(id)
  }, [centerGraph, fit, design.machines.length])

  useEffect(() => {
    function close(e: KeyboardEvent) { if (e.key === 'Escape') setExpanded(false) }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [])

  const nodes = useMemo<Device[]>(() => design.machines.map(machine => ({
    id: machine.id, position: vertical ? transpose(machine.position) : machine.position, data: { machine, vertical },
    initialWidth: vertical ? 210 : 120, initialHeight: vertical ? 102 : 156, type: 'device',
    selected: selected !== null && 'machine' in selected && selected.machine === machine.id,
    ariaLabel: machine.label + ', configure component', ariaRole: 'button',
  })), [design.machines, selected, vertical])
  const edges = useMemo<Pipe[]>(() => design.links.map(l => {
    const id = keyOf(l.from, l.to)
    return {
      id, source: l.from, target: l.to, type: 'pipe',
      ariaLabel: 'Connection from ' + design.machines.find(n => n.id === l.from)?.label + ' to ' + design.machines.find(n => n.id === l.to)?.label,
      selected: selected !== null && 'link' in selected && selected.link === l,
      data: { count: frame?.hops[id] ?? 0, running, speed },
    }
  }), [design, selected, frame, running, speed])
  const inspect = (id: string) => { setExpanded(false); select({ machine: id }) }
  const inspectLink = (id: string) => {
    const connection = design.links.find(l => keyOf(l.from, l.to) === id)
    if (connection) { setExpanded(false); select({ link: connection }) }
  }

  return <div className={'network' + (expanded ? ' expanded' : '')} data-testid="network"
    onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy' }}
    onDrop={event => {
      event.preventDefault()
      const kind = event.dataTransfer.getData('application/scale-component') as ComponentKind
      if (!kind) return
      const { x, y } = screenToFlowPosition({ x: event.clientX, y: event.clientY })
      add(kind, vertical ? transpose({ x: x - 105, y: y - 51 }, true) : { x: x - 60, y: y - 55 })
    }}>
    <ReactFlow<Device, Pipe> nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
      fitView fitViewOptions={fitOptions} minZoom={.15} maxZoom={2.2} deleteKeyCode={null}
      attributionPosition="top-right" colorMode="dark" multiSelectionKeyCode={null}
      panActivationKeyCode={null} zoomOnDoubleClick={false} connectOnClick
      onPaneClick={() => select(null)}
      onNodeClick={(_, node) => inspect(node.id)}
      onEdgeClick={(_, edge) => inspectLink(edge.id)}
      onNodesChange={changes => {
        for (const change of changes) {
          if (change.type === 'position' && change.position) move(change.id, vertical ? transpose(change.position, true) : change.position)
          if (change.type === 'select' && change.selected) inspect(change.id)
        }
      }}
      onEdgesChange={changes => {
        for (const change of changes) if (change.type === 'select' && change.selected) inspectLink(change.id)
      }}
      onConnect={({ source, target }) => link(source, target)}>
      <Background variant={BackgroundVariant.Dots} color="#303743" size={1.35} gap={21}/>
    </ReactFlow>
    <div className="canvas-hud">
      <span className={'run-state ' + (running ? 'running' : '')}><i/>{running ? 'Running' : 'Paused'}</span>
      <span>{design.machines.length} nodes</span><b>·</b><span>{edges.length} links</span>
    </div>
    <div className="zoom-controls toolbar">
      <button title="Zoom out" aria-label="Zoom out" onClick={() => void zoomOut()}><Minus/></button>
      <button className="zoom-number" title="Reset zoom" onClick={() => {
        void zoomTo(1, { duration: 200 })
      }}>{Math.round(zoom*100)}%</button>
      <button title="Zoom in" aria-label="Zoom in" onClick={() => void zoomIn()}><Plus/></button>
      <button title="Fit network (F)" aria-label="Fit network" onClick={() => centerGraph(200)}><Focus/></button>
    </div>
    <button className="expand icon-btn" aria-label={expanded ? 'Exit full canvas' : 'Full canvas'}
      title="Toggle full canvas" onClick={() => setExpanded(!expanded)}>{expanded ? <Minimize/> : <Maximize/>}</button>
    {notice && <div className="notice" role="alert">{notice}<button aria-label="Dismiss notice" onClick={() => update({ notice: '' })}><X size={16}/></button></div>}
  </div>
}

export function Board() {
  const [vertical, setVertical] = useState(false)
  useEffect(() => {
    const query = window.matchMedia('(max-width: 600px)')
    const sync = () => setVertical(query.matches)
    sync()
    query.addEventListener('change', sync)
    return () => query.removeEventListener('change', sync)
  }, [])
  return <ReactFlowProvider key={vertical ? 'phone' : 'wide'}><Network vertical={vertical}/></ReactFlowProvider>
}
