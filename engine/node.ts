import type { LinkConfig, NodeConfig, NodeSnapshot, Operation } from './types.ts'

export interface Request {
  id: number
  operation: Operation
  key: number
  payloadKB: number
  startMs: number
}

export interface Attempt {
  request: Request
  number: number
  deadline: number
  node: ServiceNode
  active: boolean
}

/** A node is a pipeline. Capacity limits starts, latency delays completions.
 * Queued work is FIFO, with O(1) removal on timeout. */
export class ServiceNode {
  config: NodeConfig
  links: LinkConfig[] = []
  queue = new Set<Attempt>()
  inFlight = new Set<Attempt>()
  processed = 0
  rejected = 0
  private cursor = { read: 0, write: 0, connection: 0 }
  private nextStartMs = 0
  private busyMs = 0
  private workByMs = new Float64Array(1000)

  constructor(config: NodeConfig) {
    this.config = config
  }

  get capacity() {
    return this.config.capacityRps * this.config.replicas
  }

  get utilization() {
    return Math.min(1, Math.max(0, this.busyMs / 1000))
  }

  scale(now: number, replicas: number) {
    // The remaining reserved work drains at the new aggregate rate.
    const remaining = Math.max(0, this.nextStartMs - now)
    this.nextStartMs = now + remaining * this.config.replicas / replicas
    this.config.replicas = replicas
  }

  beginTick(now: number) {
    const index = now % 1000
    this.busyMs -= this.workByMs[index]!
    this.workByMs[index] = 0
    // Carry sub-millisecond fractions, never bank capacity from idle ticks.
    this.nextStartMs = Math.max(now, this.nextStartMs)
  }

  canStart(now: number) {
    return this.nextStartMs < now + 1 - 1e-9
  }

  start(attempt: Attempt, now: number): number {
    const { payloadKB, operation } = attempt.request
    const { kind, baseLatencyMs } = this.config
    const storage = kind === 'sql-db' || kind === 'nosql-db' || kind === 'object-storage'
    const work = (1 + Math.max(0, payloadKB - 1) / 64) * (storage && operation === 'write' ? 2 : 1)
    const serviceMs = work * 1000 / this.capacity
    this.nextStartMs += serviceMs
    this.busyMs += serviceMs
    const index = now % 1000
    this.workByMs[index] = this.workByMs[index]! + serviceMs
    this.inFlight.add(attempt)
    this.processed++

    // Keep the curve finite at saturation. Waiting time is added by the queue.
    const u = this.utilization
    const multiplier = 1 + 0.1 * u * u / Math.max(0.02, 1 - u)
    return Math.round(baseLatencyMs * work * multiplier)
  }

  route(request: Request, nodes: Map<string, ServiceNode>) {
    const { operation, key } = request
    const { kind } = this.config
    const balancer = kind === 'load-balancer-l4' || kind === 'load-balancer-l7'
    const choices = this.links.filter(link =>
      (!link.operation || link.operation === operation) &&
      (!balancer || nodes.get(link.to)!.config.healthy),
    )
    if (choices.length === 0) return undefined
    const cursor = kind === 'load-balancer-l4' ? 'connection' : operation
    const index = kind === 'shard-router' ? key : this.cursor[cursor]++
    return choices[index % choices.length]
  }

  crash() {
    this.nextStartMs = 0
    this.busyMs = 0
    this.workByMs.fill(0)
  }

  snapshot(): NodeSnapshot {
    return {
      id: this.config.id,
      healthy: this.config.healthy,
      replicas: this.config.replicas,
      capacityRps: this.capacity,
      utilization: this.utilization,
      queued: this.queue.size,
      inFlight: this.inFlight.size,
      processed: this.processed,
      rejected: this.rejected,
    }
  }
}
