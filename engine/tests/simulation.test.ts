import { describe, expect, it } from 'vitest'
import { components, createNode, Simulation } from '../index.ts'
import type { ComponentKind, SimulationConfig, SimulationState } from '../index.ts'
import { Metrics } from '../metrics.ts'

function scenario(overrides: Partial<SimulationConfig> = {}): SimulationConfig {
  return {
    seed: 42,
    entryId: 'api',
    nodes: [createNode('api', 'app-server')],
    links: [],
    traffic: [{ startMs: 0, durationMs: 1000, requestsPerSecond: 100 }],
    ...overrides,
  }
}

function checkCounts(state: SimulationState) {
  const { generated, pending, succeeded, failed } = state.metrics
  expect(generated).toBe(pending + succeeded + failed)
  expect(pending).toBeGreaterThanOrEqual(0)
}

describe('configuration and replay', () => {
  it('can service a request on every component type', () => {
    const kinds = Object.keys(components) as ComponentKind[]
    expect(kinds).toHaveLength(22)
    for (const kind of kinds) {
      const nodes = kind === 'read-replica'
        ? [createNode('api', kind, { primaryId: 'db' }), createNode('db', 'sql-db')]
        : [createNode('api', kind)]
      const sim = new Simulation(scenario({
        nodes, traffic: [{ startMs: 0, durationMs: 1, requestsPerSecond: 1, readFraction: 1 }],
      }))
      expect(sim.advance(100).metrics.succeeded, kind).toBe(1)
    }
  })

  it('validates graph, replica references, and physical limits before running', () => {
    const invalid: Partial<SimulationConfig>[] = [
      { entryId: 'missing' },
      { nodes: [createNode('api', 'dns'), createNode('api', 'app-server')] },
      { links: [{ from: 'api', to: 'missing' }] },
      { links: [{ from: 'api', to: 'api' }] },
      { nodes: [createNode('api', 'read-replica')] },
      { nodes: [createNode('api', 'client', { replicas: 0 })] },
      { nodes: [createNode('api', 'dns', { capacityRps: NaN })] },
      { traffic: [{ startMs: 0, durationMs: 10, requestsPerSecond: 1, hotKeyFraction: 1.1 }] },
      { maxRetries: -1 }, { timeoutMs: 0 }, { seed: 2 ** 32 },
    ]
    for (const options of invalid) expect(() => new Simulation(scenario(options))).toThrow()
  })

  it('is independent of caller mutations, timing, and snapshot boundaries', () => {
    const input = scenario()
    const sim = new Simulation(input)
    input.nodes[0]!.healthy = false
    const first = sim.advance(415)
    first.nodes[0]!.replicas = 55
    checkCounts(first)
    const last = sim.advance(685)
    const whole = new Simulation(scenario()).advance(1100)
    expect(last.nodes).toEqual(whole.nodes)
    expect(last.metrics).toEqual(whole.metrics)
    expect([...first.events, ...last.events]).toEqual(whole.events)
    expect(new Simulation(scenario()).advance(1100)).toEqual(whole)
    expect(new Simulation(scenario({ seed: 43 })).advance(1100).events).not.toEqual(whole.events)
    expect(() => sim.advance(-1)).toThrow()
    expect(() => sim.setReplicas('api', 1.5)).toThrow()
  })

  it('honors overlapping windows and fractional arrivals without losing requests', () => {
    const sim = new Simulation(scenario({ traffic: [
      { startMs: 100, durationMs: 2000, requestsPerSecond: 7 },
      { startMs: 200, durationMs: 500, requestsPerSecond: 12 },
    ] }))
    expect(sim.advance(100).metrics.generated).toBe(0)
    expect(sim.advance(2100).metrics).toMatchObject({ generated: 20, succeeded: 20, pending: 0 })
  })
})

describe('capacity and metrics', () => {
  it('reports exact nearest-rank percentiles for successful end-to-end latencies', () => {
    const metrics = new Metrics()
    expect(metrics.snapshot(0, 0)).toMatchObject({ p50Ms: 0, p99Ms: 0, availability: 1 })
    for (let ms = 100; ms > 0; ms--) metrics.success(ms)
    expect(metrics.snapshot(2000, 0)).toMatchObject({ p50Ms: 50, p95Ms: 95, p99Ms: 99, throughputRps: 50 })
  })

  it('permits multiple starts per tick at high capacity and no queue', () => {
    const result = new Simulation(scenario({
      nodes: [createNode('api', 'app-server', { capacityRps: 2500, queueLimit: 0 })],
      traffic: [{ startMs: 0, durationMs: 1000, requestsPerSecond: 2500 }],
    })).advance(1100)
    expect(result.metrics).toMatchObject({ succeeded: 2500, failed: 0 })
    expect(result.events.length + result.omittedEvents).toBe(5000)
  })

  it('raises latency near saturation even with no queue', () => {
    const load = (requestsPerSecond: number) => new Simulation(scenario({
      traffic: [{ startMs: 0, durationMs: 3000, requestsPerSecond }],
    })).advance(3200).metrics
    const light = load(50)
    const heavy = load(196)
    expect(heavy.failed).toBe(0)
    expect(heavy.p95Ms).toBeGreaterThan(light.p95Ms * 3)
  })

  it('explains overload, counts every rejected request, and recovers with capacity', () => {
    const run = (replicas: number) => new Simulation(scenario({
      nodes: [createNode('api', 'app-server', { capacityRps: 100, queueLimit: 10, replicas })],
      traffic: [{ startMs: 0, durationMs: 1000, requestsPerSecond: 200 }],
    })).advance(1500)
    const small = run(1)
    expect(small.metrics).toMatchObject({
      succeeded: 110, failed: 90, pending: 0, availability: 0.55, errorRate: 0.45,
    })
    expect(small.failures).toEqual([expect.objectContaining({
      nodeId: 'api', code: 'queue-full', count: 90, metric: 'queued', value: 10, limit: 10,
      message: expect.stringMatching(/queue/),
    })])
    const large = run(3)
    expect(large.metrics).toMatchObject({ succeeded: 200, failed: 0 })
    expect(large.metrics.p95Ms).toBeLessThan(small.metrics.p95Ms)
    expect(large.failures).toHaveLength(0)
  })

  it('charges for provisioned replicas over simulated time, including downtime', () => {
    const sim = new Simulation(scenario({ traffic: [] }))
    sim.advance(1000)
    sim.setReplicas('api', 3)
    sim.setHealth('api', false)
    const { metrics } = sim.advance(2000)
    expect(metrics.costPerHour).toBeCloseTo(0.6)
    expect(metrics.cost).toBeCloseTo((0.2 + 1.2) / 3600, 10)
  })

  it('applies a live capacity change to the existing queue without resetting the run', () => {
    const sim = new Simulation(scenario({
      nodes: [createNode('api', 'app-server', { capacityRps: 10 })],
      traffic: [{ startMs: 0, durationMs: 1, requestsPerSecond: 3000 }],
    }))
    expect(sim.advance(10).nodes[0]).toMatchObject({ processed: 1, queued: 2 })
    sim.setReplicas('api', 10)
    const state = sim.advance(50)
    expect(state.nodes[0]).toMatchObject({ processed: 3, queued: 0, capacityRps: 100 })
    expect(state.metrics).toMatchObject({ generated: 3, succeeded: 3 })
  })

  it('charges more work for larger payloads and storage writes', () => {
    const run = (payloadKB: number, readFraction: number) => new Simulation(scenario({
      nodes: [createNode('api', 'sql-db', { capacityRps: 100, queueLimit: 0 })],
      traffic: [{ startMs: 0, durationMs: 1000, requestsPerSecond: 100, payloadKB, readFraction }],
    })).advance(1300).metrics.succeeded
    expect(run(1, 1)).toBe(100)
    expect(run(65, 1)).toBe(50)
    expect(run(1, 0)).toBe(50)
  })
})

describe('routing and service interruptions', () => {
  it('adds region and explicit network delays to the full request latency', () => {
    const latency = (region: string, delayMs?: number) => new Simulation(scenario({
      nodes: [createNode('api', 'app-server'), createNode('store', 'cache', { region })],
      links: [{ from: 'api', to: 'store', ...(delayMs === undefined ? {} : { delayMs }) }],
      traffic: [{ startMs: 0, durationMs: 1, requestsPerSecond: 1 }],
    })).advance(100).metrics.p50Ms
    expect(latency('local')).toBe(12)
    expect(latency('remote')).toBe(51)
    expect(latency('remote', 15)).toBe(26)
  })

  it('makes hot keys saturate one shard under otherwise identical traffic', () => {
    const run = (hotKeyFraction: number) => new Simulation(scenario({
      nodes: [
        createNode('api', 'shard-router'),
        ...['a', 'b'].map(id => createNode(id, 'sql-db', { capacityRps: 120, queueLimit: 10 })),
      ],
      links: [{ from: 'api', to: 'a' }, { from: 'api', to: 'b' }],
      traffic: [{ startMs: 0, durationMs: 2000, requestsPerSecond: 160, hotKeyFraction, readFraction: 1 }],
    })).advance(2500)
    expect(run(0).metrics.failed).toBe(0)
    const hot = run(1)
    expect(hot.metrics.failed).toBeGreaterThan(50)
    expect(hot.failures[0]).toMatchObject({ nodeId: 'a', code: 'queue-full' })
    expect(hot.nodes[2]!.processed).toBe(0)
  })

  it('requires L7 for operation-aware balancing', () => {
    const config = scenario({
      nodes: [createNode('api', 'load-balancer-l4'), createNode('db', 'sql-db')],
      links: [{ from: 'api', to: 'db', operation: 'read' }],
      traffic: [{ startMs: 0, durationMs: 1, requestsPerSecond: 1, readFraction: 1 }],
    })
    expect(() => new Simulation(config)).toThrow(/L4/)
    config.nodes[0] = createNode('api', 'load-balancer-l7')
    expect(new Simulation(config).advance(100).metrics.succeeded).toBe(1)
  })

  it('skips offline load balancer targets and explains exhaustion', () => {
    const sim = new Simulation(scenario({
      nodes: [
        createNode('api', 'load-balancer-l4'), createNode('a', 'app-server', { healthy: false }),
        createNode('b', 'app-server'),
      ],
      links: [{ from: 'api', to: 'a' }, { from: 'api', to: 'b' }],
    }))
    expect(sim.advance(100).nodes[2]!.processed).toBe(10)
    sim.setHealth('b', false)
    const result = sim.advance(100)
    expect(result.failures).toContainEqual(expect.objectContaining({
      code: 'no-route', value: 0, limit: 1, nodeId: 'api',
    }))
    checkCounts(result)
  })

  it('cancels queued and running requests on crash and counts recovered retries once', () => {
    const sim = new Simulation(scenario({
      maxRetries: 1, retryDelayMs: 5,
      traffic: [{ startMs: 0, durationMs: 1, requestsPerSecond: 2000 }],
    }))
    expect(sim.advance().nodes[0]).toMatchObject({ inFlight: 1, queued: 1 })
    sim.setHealth('api', false)
    const down = sim.advance(4)
    expect(down.failures[0]).toMatchObject({ code: 'offline', count: 2 })
    expect(down.nodes[0]).toMatchObject({ inFlight: 0, queued: 0 })
    sim.setHealth('api', true)
    expect(sim.advance(1500).metrics).toMatchObject({
      generated: 2, succeeded: 2, failed: 0, pending: 0, retries: 2, p50Ms: 16, p99Ms: 21,
    })
  })

  it('expires queued, processing and in-transit work without ghost completions', () => {
    const sim = new Simulation(scenario({
      nodes: [createNode('api', 'client', { capacityRps: 100 }), createNode('end', 'cache')],
      links: [{ from: 'api', to: 'end', delayMs: 15 }],
      timeoutMs: 5, maxRetries: 1, retryDelayMs: 5,
      traffic: [{ startMs: 0, durationMs: 1, requestsPerSecond: 2000 }],
    }))
    const result = sim.advance(1000)
    expect(result.metrics).toMatchObject({ generated: 2, pending: 0, failed: 2, succeeded: 0, retries: 2 })
    expect(result.failures.map(f => f.count)).toEqual([2, 2])
    expect(result.failures.every(f => f.code === 'timeout' && f.value === 5)).toBe(true)
    expect(result.nodes[1]!.processed).toBe(0)
    const exact = new Simulation(scenario({ timeoutMs: 10 })).advance(1100)
    expect(exact.metrics).toMatchObject({ failed: 100, succeeded: 0, pending: 0 })
  })
})
