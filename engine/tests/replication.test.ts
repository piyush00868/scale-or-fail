import { describe, expect, it } from 'vitest'
import { createNode, Simulation } from '../index.ts'
import type { TrafficProfile } from '../index.ts'

function requestAt(startMs: number, readFraction: number): TrafficProfile {
  return { startMs, durationMs: 1, requestsPerSecond: 1, readFraction, hotKeyFraction: 1 }
}

function replicated(lag: number, traffic = [requestAt(0, 0), requestAt(40, 1), requestAt(160, 1)]) {
  return new Simulation({
    seed: 7, entryId: 'app',
    nodes: [
      createNode('app', 'app-server'),
      createNode('db', 'sql-db'),
      createNode('copy', 'read-replica', { primaryId: 'db', replicationLagMs: lag }),
    ],
    links: [
      { from: 'app', to: 'db', operation: 'write' },
      { from: 'app', to: 'copy', operation: 'read' },
    ],
    traffic,
  })
}

describe('acknowledged writes and replica lag', () => {
  it('distinguishes an early stale read from a fresh read after replication', () => {
    const sim = replicated(100)
    const before = sim.advance(100)
    expect(before.metrics).toMatchObject({ succeeded: 2, failed: 0, staleReads: 1 })
    expect(before.failures[0]).toMatchObject({
      code: 'stale-read', nodeId: 'copy', metric: 'versionsBehind', value: 1, limit: 0,
    })
    const after = sim.advance(150)
    expect(after.metrics).toMatchObject({ succeeded: 3, staleReads: 1, dataLoss: 0 })
    expect(after.failures).toEqual([])
    expect(replicated(0).advance(250).metrics.staleReads).toBe(0)
  })

  it('loses only unreplicated writes on a crash and cancels old deliveries', () => {
    const sim = replicated(100, [
      requestAt(0, 0), requestAt(140, 0), requestAt(200, 0), requestAt(260, 1), requestAt(350, 1),
    ])
    sim.advance(175)
    sim.setHealth('db', false)
    sim.setHealth('db', true)
    const result = sim.advance(250)
    expect(result.metrics).toMatchObject({ succeeded: 5, dataLoss: 1, staleReads: 1 })
    expect(result.failures).toContainEqual(expect.objectContaining({
      code: 'data-loss', nodeId: 'db', metric: 'unreplicatedWrites', value: 1, limit: 0,
    }))
    sim.setHealth('db', false)
    expect(sim.advance(0).metrics.dataLoss).toBe(1)
  })

  it('resynchronizes a recovered replica after its configured lag', () => {
    const sim = replicated(90)
    sim.setHealth('copy', false)
    sim.advance(30)
    sim.setHealth('copy', true)
    expect(sim.advance(200).metrics).toMatchObject({ succeeded: 3, staleReads: 1, dataLoss: 0 })
  })

  it('rejects writes to replicas with a corrective explanation', () => {
    const sim = new Simulation({
      seed: 0, entryId: 'copy', links: [], traffic: [requestAt(0, 0)],
      nodes: [createNode('db', 'nosql-db'), createNode('copy', 'read-replica', { primaryId: 'db' })],
    })
    const result = sim.advance(10)
    expect(result.metrics).toMatchObject({ failed: 1, dataLoss: 0 })
    expect(result.failures[0]).toMatchObject({ code: 'read-only', message: expect.stringMatching(/primary/) })
  })
})
