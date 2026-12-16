import defaults from './components.json' with { type: 'json' }
import type { ComponentDefaults, ComponentKind, NodeConfig, SimulationConfig } from './types.ts'

export const components: Readonly<Record<ComponentKind, Readonly<ComponentDefaults>>> = defaults

export function createNode(
  id: string,
  kind: ComponentKind,
  overrides: Partial<Omit<NodeConfig, 'id' | 'kind'>> = {},
): NodeConfig {
  return { region: 'local', replicas: 1, healthy: true, ...components[kind], ...overrides, id, kind }
}

export function requireInteger(name: string, value: number, min = 1): void {
  if (!Number.isSafeInteger(value) || value < min) {
    throw new RangeError(`${name} must be an integer >= ${min}`)
  }
}

function fraction(name: string, value: number) {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError(`${name} must be between 0 and 1`)
  }
}

export function validateConfig(config: SimulationConfig): void {
  requireInteger('seed', config.seed, 0)
  if (config.seed > 0xffffffff) throw new RangeError('seed must fit in 32 bits')
  requireInteger('timeoutMs', config.timeoutMs ?? 1000)
  requireInteger('maxRetries', config.maxRetries ?? 0, 0)
  requireInteger('retryDelayMs', config.retryDelayMs ?? 20)

  const nodes = new Map(config.nodes.map(n => [n.id, n]))
  if (nodes.size !== config.nodes.length) throw new Error('Duplicate node ID')
  if (!nodes.has(config.entryId)) throw new Error('Unknown entryId')
  for (const node of config.nodes) {
    if (!node.id.trim() || !node.region.trim() || !Object.hasOwn(components, node.kind)) {
      throw new Error('Invalid node ID, region or component kind')
    }
    if (typeof node.healthy !== 'boolean') throw new Error('healthy must be boolean')
    requireInteger('replicas', node.replicas)
    requireInteger('capacityRps', node.capacityRps)
    requireInteger('baseLatencyMs', node.baseLatencyMs)
    requireInteger('queueLimit', node.queueLimit, 0)
    if (!Number.isFinite(node.costPerHour) || node.costPerHour < 0) {
      throw new RangeError('costPerHour must be finite and nonnegative')
    }
    if (node.kind === 'read-replica') {
      const primary = nodes.get(node.primaryId ?? '')
      if (primary?.kind !== 'sql-db' && primary?.kind !== 'nosql-db') {
        throw new Error(`${node.id} needs a SQL or NoSQL primaryId`)
      }
      requireInteger('replicationLagMs', node.replicationLagMs ?? 100, 0)
    }
  }

  const outgoing = new Map<string, string[]>()
  for (const link of config.links) {
    if (!nodes.has(link.from) || !nodes.has(link.to)) throw new Error('Unknown link endpoint')
    if (link.operation !== undefined && link.operation !== 'read' && link.operation !== 'write') {
      throw new Error('Invalid link operation')
    }
    if (link.operation && nodes.get(link.from)?.kind === 'load-balancer-l4') {
      throw new Error('An L4 balancer cannot inspect operations. Use L7 for read/write routing.')
    }
    if (link.delayMs !== undefined) requireInteger('delayMs', link.delayMs)
    const targets = outgoing.get(link.from) ?? []
    targets.push(link.to)
    outgoing.set(link.from, targets)
  }
  const visiting = new Set<string>()
  const visited = new Set<string>()
  function visit(id: string) {
    if (visiting.has(id)) throw new Error('Request links must not contain a cycle')
    if (visited.has(id)) return
    visiting.add(id)
    for (const to of outgoing.get(id) ?? []) visit(to)
    visiting.delete(id)
    visited.add(id)
  }
  for (const id of nodes.keys()) visit(id)

  for (const profile of config.traffic) {
    requireInteger('startMs', profile.startMs, 0)
    requireInteger('durationMs', profile.durationMs)
    requireInteger('requestsPerSecond', profile.requestsPerSecond, 0)
    requireInteger('keyCount', profile.keyCount ?? 100)
    const payload = profile.payloadKB ?? 1
    if (!Number.isFinite(payload) || payload <= 0) throw new RangeError('payloadKB must be positive')
    fraction('readFraction', profile.readFraction ?? 0.8)
    fraction('hotKeyFraction', profile.hotKeyFraction ?? 0)
  }
}
