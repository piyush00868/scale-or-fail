import { describe, expect, it } from 'vitest'
import { Simulation } from '../index.ts'
import { addMachine, configuration, connect, keyOf, removeMachine, starter, trafficAt, verify } from '../../app/model.ts'

describe('lab runtime', () => {
  it('counts hops beyond the trace limit and keeps rate, errors and latency per second', () => {
    const sim = new Simulation(configuration(starter()))
    const [normal, spike, drain, recovered] = sim.sample([300, 1000, 0, 150])
    expect(normal!.hops[keyOf('client','lb')]).toBeGreaterThan(290)
    expect(normal!.hops[keyOf('a','db')]! + normal!.hops[keyOf('b','db')]!).toBeGreaterThan(275)
    expect(normal!.errors).toBe(0)
    expect(spike!.errors).toBeGreaterThan(.4)
    expect(spike!.p95).toBeGreaterThan(normal!.p95)
    expect(spike!.failures[0]?.code).toBe('queue-full')
    expect(drain!.incoming).toBe(0)
    expect(recovered!.errors).toBe(0)
    expect(recovered!.totals.failed).toBeGreaterThan(0)
    expect(recovered!.totals.generated).toBe(1450)
    expect(recovered!.totals.generated).toBe(recovered!.totals.failed + recovered!.totals.pending + recovered!.totals.succeeded)
  })

  it('matches the warm start to individual steps and rejects malformed batches atomically', () => {
    const rates = Array.from({ length: 30 }, (_, i) => trafficAt(i, 300))
    const initial = configuration(starter())
    const batch = new Simulation(initial)
    const steps = new Simulation(initial)
    expect(() => batch.sample([100, -1])).toThrow()
    expect(batch.sample(rates)).toEqual(rates.flatMap(r => steps.sample([r])))
    expect(initial.traffic[0]?.requestsPerSecond).toBe(300)
  })

  it('rejects invalid wiring and preserves the source and replica references', () => {
    const design = starter()
    expect(() => connect(design, 'db', 'lb')).toThrow(/cycle/)
    expect(() => connect(design, 'b', 'db')).toThrow(/already/)
    expect(() => connect(design, 'db', 'client')).toThrow(/source/)
    expect(() => removeMachine(design, 'client')).toThrow(/source/)
    const replica = addMachine(design, 'read-replica')
    expect(() => removeMachine(replica, 'db')).toThrow(/read replica/)
    const changed = removeMachine(design, 'a')
    expect(changed.links).toHaveLength(3)
    expect(verify(JSON.parse(JSON.stringify(changed)))).toEqual(changed)
  })
})
