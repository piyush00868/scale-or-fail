import { requireInteger, validateConfig } from './config.ts'
import { Metrics, Trace } from './metrics.ts'
import type { Evidence } from './metrics.ts'
import { ServiceNode } from './node.ts'
import type { Attempt, Request } from './node.ts'
import { seededRandom } from './random.ts'
import { Replication } from './replication.ts'
import type { Frame, RequestEvent, SimulationConfig, SimulationState } from './types.ts'

export class Simulation {
  private config: SimulationConfig
  private nodes = new Map<string, ServiceNode>()
  private random: () => number
  private now = 0
  private scheduled = new Map<number, Array<() => void>>()
  private deadlines = new Map<number, Set<Attempt>>()
  private metrics = new Metrics()
  private window: { metrics: Metrics, hops: Record<string, number> } | undefined
  private trace = new Trace()
  private replication: Replication
  private hourlyCost = 0

  constructor(input: SimulationConfig) {
    validateConfig(input)
    this.config = structuredClone(input)
    this.random = seededRandom(input.seed)
    for (const node of this.config.nodes) {
      this.nodes.set(node.id, new ServiceNode(node))
      this.hourlyCost += node.costPerHour * node.replicas
    }
    for (const link of this.config.links) this.node(link.from).links.push(link)
    this.replication = new Replication(this.config.nodes, (delay, action) => this.schedule(delay, action))
  }

  private node(id: string) {
    const node = this.nodes.get(id)
    if (!node) throw new Error('Unknown node: ' + id)
    return node
  }

  setReplicas(id: string, replicas: number) {
    requireInteger('replicas', replicas)
    const node = this.node(id)
    this.hourlyCost += (replicas - node.config.replicas) * node.config.costPerHour
    node.scale(this.now, replicas)
  }

  /** The interactive lab uses one continuous traffic profile. Collect every
   * hop and completion here, before the UI trace is capped for transport. */
  sample(rates: number[]): Frame[] {
    const [traffic] = this.config.traffic
    if (this.config.traffic.length !== 1 || !traffic) throw new Error('Expected one traffic profile')
    if (rates.length > 60) throw new Error('Sample at most one minute at a time')
    for (const rate of rates) requireInteger('rate', rate, 0)
    return rates.map(rate => {
      traffic.requestsPerSecond = rate
      this.window = { metrics: new Metrics(), hops: {} }
      const previous = this.metrics.generated
      const { timeMs, nodes, metrics: totals, failures } = this.advance(1000)
      const { metrics, hops } = this.window
      this.window = undefined
      const result = metrics.snapshot(1000, 0)
      return {
        timeMs, nodes, failures, totals, hops, incoming: totals.generated - previous,
        throughput: result.succeeded, p95: result.p95Ms, errors: result.errorRate,
      }
    })
  }

  setHealth(id: string, healthy: boolean) {
    if (typeof healthy !== 'boolean') throw new Error('healthy must be boolean')
    const node = this.node(id)
    if (node.config.healthy === healthy) return
    node.config.healthy = healthy
    const lost = this.replication.healthChanged(node.config)
    if (lost > 0) {
      this.metrics.dataLoss += lost
      this.trace.explain(this.now, {
        code: 'data-loss', nodeId: id, message: 'The primary failed before a replica saved these writes.',
        metric: 'unreplicatedWrites', value: lost, limit: 0,
      }, lost)
    }
    if (!healthy) {
      node.crash()
      for (const attempt of node.queue) this.offline(attempt)
      for (const attempt of node.inFlight) this.offline(attempt)
    }
  }

  /** Execute a half-open interval [timeMs, timeMs + ticks). Zero just drains the trace. */
  advance(ticks = 1): SimulationState {
    requireInteger('ticks', ticks, 0)
    const end = this.now + ticks
    for (; this.now < end; this.now++) this.tick()
    return {
      timeMs: this.now,
      nodes: Array.from(this.nodes.values(), node => node.snapshot()),
      metrics: this.metrics.snapshot(this.now, this.hourlyCost),
      ...this.trace.drain(),
    }
  }

  private tick() {
    this.metrics.cost += this.hourlyCost / 3_600_000
    for (const node of this.nodes.values()) node.beginTick(this.now)

    // An attempt must finish strictly before its deadline.
    const expiring = this.deadlines.get(this.now)
    if (expiring) {
      this.deadlines.delete(this.now)
      const timeout = this.config.timeoutMs ?? 1000
      for (const attempt of expiring) {
        this.fail(attempt, {
          code: 'timeout', message: 'The request ran out of time before this step finished.',
          metric: 'attemptAgeMs', value: timeout, limit: timeout,
        })
      }
    }
    for (const node of this.nodes.values()) {
      for (const attempt of node.queue) {
        if (!node.canStart(this.now)) break
        node.queue.delete(attempt)
        this.start(attempt)
      }
    }
    const due = this.scheduled.get(this.now)
    if (due) {
      this.scheduled.delete(this.now)
      for (const action of due) action()
    }
    this.generateTraffic()
  }

  private schedule(delayMs: number, action: () => void) {
    const time = this.now + delayMs
    const actions = this.scheduled.get(time) ?? []
    actions.push(action)
    this.scheduled.set(time, actions)
  }

  private generateTraffic() {
    for (const profile of this.config.traffic) {
      const t = this.now - profile.startMs
      if (t < 0 || t >= profile.durationMs) continue
      // Place the first request at the start of the profile, then spread the rest evenly.
      const rate = profile.requestsPerSecond
      const count = Math.ceil((t + 1) * rate / 1000) - Math.ceil(t * rate / 1000)
      for (let i = 0; i < count; i++) {
        const read = this.random() < (profile.readFraction ?? 0.8)
        const hot = this.random() < (profile.hotKeyFraction ?? 0)
        const key = 1 + Math.floor(this.random() * (profile.keyCount ?? 100))
        this.begin({
          id: ++this.metrics.generated,
          operation: read ? 'read' : 'write',
          key: hot ? 0 : key,
          payloadKB: profile.payloadKB ?? 1,
          startMs: this.now,
        }, 1)
      }
    }
  }

  private event(attempt: Attempt, type: RequestEvent['type'], details: Partial<RequestEvent> = {}) {
    const { request, node, number } = attempt
    this.trace.record({
      type, requestId: request.id, operation: request.operation, key: request.key,
      nodeId: node.config.id, attempt: number, atMs: this.now, ...details,
    })
  }

  private begin(request: Request, number: number) {
    const node = this.node(this.config.entryId)
    const deadline = this.now + (this.config.timeoutMs ?? 1000)
    const attempt: Attempt = { request, node, number, active: true, deadline }
    const expiring = this.deadlines.get(deadline) ?? new Set<Attempt>()
    this.deadlines.set(deadline, expiring)
    expiring.add(attempt)
    if (number > 1) this.metrics.retries++
    this.event(attempt, number === 1 ? 'start' : 'retry')
    this.arrive(attempt)
  }

  private arrive(attempt: Attempt) {
    if (!attempt.active) return
    const { node, request } = attempt
    const { healthy, kind, queueLimit } = node.config
    if (!healthy) return this.offline(attempt)
    if (kind === 'read-replica' && request.operation === 'write') {
      return this.fail(attempt, {
        code: 'read-only', message: 'A write reached a read-only replica. Route writes to the primary.',
        metric: 'writeCapacityRps', value: 0, limit: 1,
      })
    }
    if (node.canStart(this.now)) return this.start(attempt)
    if (node.queue.size < queueLimit) {
      node.queue.add(attempt)
      return
    }
    this.fail(attempt, {
      code: 'queue-full', message: 'All processing capacity was busy and the waiting queue was full.',
      metric: 'queued', value: node.queue.size, limit: queueLimit,
    })
  }

  private start(attempt: Attempt) {
    const latency = attempt.node.start(attempt, this.now)
    if (this.now + latency < attempt.deadline) {
      this.schedule(latency, () => this.completeStep(attempt))
    }
  }

  private completeStep(attempt: Attempt) {
    if (!attempt.active) return
    const { node, request } = attempt
    node.inFlight.delete(attempt)
    if (!node.links.length) return this.succeed(attempt)
    const link = node.route(request, this.nodes)
    if (!link) {
      return this.fail(attempt, {
        code: 'no-route', message: 'No eligible destination could accept this ' + request.operation + '.',
        metric: 'eligibleDestinations', value: 0, limit: 1,
      })
    }
    const next = this.node(link.to)
    if (this.window) {
      const key = JSON.stringify([link.from, link.to])
      this.window.hops[key] = (this.window.hops[key] ?? 0) + 1
    }
    const delayMs = link.delayMs ?? (next.config.region === node.config.region ? 1 : 40)
    this.event(attempt, 'hop', { to: link.to, delayMs })
    attempt.node = next
    if (this.now + delayMs < attempt.deadline) {
      this.schedule(delayMs, () => this.arrive(attempt))
    }
  }

  private retire(attempt: Attempt) {
    attempt.active = false
    const expiring = this.deadlines.get(attempt.deadline)
    expiring?.delete(attempt)
    if (expiring?.size === 0) this.deadlines.delete(attempt.deadline)
    attempt.node.queue.delete(attempt)
    attempt.node.inFlight.delete(attempt)
  }

  private succeed(attempt: Attempt) {
    this.retire(attempt)
    const { request, node } = attempt
    if (request.operation === 'write') {
      this.replication.acknowledge(node.config.id, request.key)
    } else {
      const behind = this.replication.versionsBehind(node.config, request.key)
      if (behind > 0) {
        this.metrics.staleReads++
        this.trace.explain(this.now, {
          code: 'stale-read', nodeId: node.config.id,
          message: 'The replica returned an older version because replication had not caught up.',
          metric: 'versionsBehind', value: behind, limit: 0,
        })
      }
    }
    this.metrics.success(this.now - request.startMs)
    this.window?.metrics.success(this.now - request.startMs)
    this.event(attempt, 'success')
  }

  private offline(attempt: Attempt) {
    this.fail(attempt, {
      code: 'offline', message: 'The component was offline and could not finish the request.',
      metric: 'healthyReplicas', value: 0, limit: 1,
    })
  }

  private fail(attempt: Attempt, reason: Omit<Evidence, 'nodeId'>) {
    this.retire(attempt)
    attempt.node.rejected++
    this.trace.explain(this.now, { ...reason, nodeId: attempt.node.config.id })
    this.event(attempt, 'failure', { reason: reason.code })
    if (attempt.number <= (this.config.maxRetries ?? 0)) {
      this.schedule(this.config.retryDelayMs ?? 20, () => this.begin(attempt.request, attempt.number + 1))
    } else {
      this.metrics.failed++
      if (this.window) this.window.metrics.failed++
    }
  }
}
