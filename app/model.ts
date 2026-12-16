import { components, createNode, validateConfig } from '../engine'
import type { ComponentKind, Frame, LinkConfig, NodeConfig, SimulationConfig } from '../engine'

export const names: Record<ComponentKind, string> = {
  client: 'Client', dns: 'DNS', cdn: 'CDN', 'load-balancer-l4': 'L4 Balancer',
  'load-balancer-l7': 'Load Balancer', 'api-gateway': 'API Gateway',
  'app-server': 'App Server', worker: 'Worker', 'stream-processor': 'Stream Processor',
  cache: 'Cache', 'sql-db': 'SQL Database', 'nosql-db': 'NoSQL Database',
  'read-replica': 'Read Replica', 'shard-router': 'Shard Router', 'object-storage': 'Object Storage',
  'message-queue': 'Message Queue', 'pub-sub': 'Pub/Sub', 'search-index': 'Search Index',
  'rate-limiter': 'Rate Limiter', 'service-registry': 'Service Registry', coordinator: 'Coordinator',
  monitoring: 'Monitoring',
}

export type Point = { x: number, y: number }
export type Machine = NodeConfig & { label: string, position: Point }
export interface Design { machines: Machine[], links: LinkConfig[], rate: number }
export const keyOf = (from: string, to: string) => JSON.stringify([from, to])
export const saveKey = 'scale-or-fail:lab:v1'
export const budget = 1.5
export const seriesLength = 30

export function starter(): Design {
  return {
    machines: [
      { ...createNode('client', 'client'), label: 'Client', position: { x: 0, y: 126 } },
      { ...createNode('lb', 'load-balancer-l7'), label: 'Load Balancer', position: { x: 204, y: 126 } },
      { ...createNode('a', 'app-server'), label: 'App Server 1', position: { x: 426, y: 0 } },
      { ...createNode('b', 'app-server'), label: 'App Server 2', position: { x: 426, y: 252 } },
      { ...createNode('db', 'sql-db'), label: 'SQL Database', position: { x: 650, y: 126 } },
    ],
    links: [
      { from: 'client', to: 'lb' }, { from: 'lb', to: 'a' }, { from: 'lb', to: 'b' },
      { from: 'a', to: 'db' }, { from: 'b', to: 'db' },
    ],
    rate: 300,
  }
}

export function configuration(design: Design): SimulationConfig {
  return {
    seed: 42, entryId: 'client', nodes: design.machines, links: design.links,
    traffic: [{ startMs: 0, durationMs: Number.MAX_SAFE_INTEGER, requestsPerSecond: design.rate, readFraction: 0.8 }],
  }
}

export function verify(design: Design) {
  if (!Number.isInteger(design.rate) || design.rate < 0 || design.rate > 1200) throw new Error('Invalid traffic rate')
  if (!design.machines.some(n => n.id === 'client' && n.kind === 'client')) throw new Error('Missing traffic source')
  for (const node of design.machines) {
    if (!node.label.trim() || !Number.isFinite(node.position.x) || !Number.isFinite(node.position.y)) {
      throw new Error('Invalid component label or position')
    }
  }
  validateConfig(configuration(design))
  return design
}

export function addMachine(design: Design, kind: ComponentKind, position?: Point): Design {
  const id = crypto.randomUUID()
  if (!Object.hasOwn(components, kind)) throw new Error('Unknown component.')
  const primary = design.machines.find(n => n.kind === 'sql-db' || n.kind === 'nosql-db')
  if (kind === 'read-replica' && !primary) throw new Error('Add a SQL or NoSQL database first.')
  let label = names[kind]
  let suffix = 1
  while (design.machines.some(n => n.label === label)) label = names[kind] + ' ' + ++suffix
  let place = position ?? { x: 650, y: 330 }
  if (!position) {
    while (design.machines.some(n => Math.abs(n.position.x - place.x) < 165 && Math.abs(n.position.y - place.y) < 170)) {
      place = place.x >= 640 ? { x: 0, y: place.y + 190 } : { x: place.x + 170, y: place.y }
    }
  }
  const machine = createNode(id, kind, kind === 'read-replica' ? { primaryId: primary!.id } : {})
  return { ...design, machines: [...design.machines, { ...machine, label, position: place }] }
}

export function connect(design: Design, from: string, to: string): Design {
  if (to === 'client') throw new Error('The traffic source only sends requests.')
  if (design.links.some(link => link.from === from && link.to === to)) throw new Error('These nodes are already connected.')
  return verify({ ...design, links: [...design.links, { from, to }] })
}

export function removeMachine(design: Design, id: string): Design {
  if (id === 'client') throw new Error('The client is the traffic source.')
  if (design.machines.some(n => n.primaryId === id)) throw new Error('Remove or reassign the read replica first.')
  return { ...design, machines: design.machines.filter(n => n.id !== id), links: design.links.filter(l => l.from !== id && l.to !== id) }
}

// Repeatable short-term variation around the traffic slider's set point.
export function trafficAt(second: number, rate: number) {
  const wave = 0.07 * Math.sin(second * 0.74) + 0.045 * Math.sin(second * 2.7) + 0.03 * Math.cos(second * 1.3)
  return Math.round(rate * (1 + wave))
}

export function formatTime(ms: number) {
  return [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60]
    .map(part => String(part).padStart(2, '0')).join(':')
}

export function status(machine: Machine, frame?: Frame) {
  const live = frame?.nodes.find(n => n.id === machine.id)
  if (!machine.healthy) return 'Offline'
  if (frame?.failures.some(f => f.nodeId === machine.id)) return 'Failing'
  if (live && live.utilization >= 0.9) return 'Busy'
  return 'Healthy'
}
