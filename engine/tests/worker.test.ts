import { once } from 'node:events'
import { Worker } from 'node:worker_threads'
import { expect, it } from 'vitest'
import { createNode, Simulation } from '../index.ts'
import type { SimulationConfig, WorkerCommand, WorkerResponse } from '../index.ts'

it('runs deterministic worker commands, handles invalid input, and resets to the original state', async () => {
  const thread = new Worker(new URL('./worker-host.ts', import.meta.url), { execArgv: [] })
  const send = async (command: WorkerCommand): Promise<WorkerResponse> => {
    const response = once(thread, 'message')
    thread.postMessage(command)
    return (await response)[0]
  }

  const config: SimulationConfig = {
    seed: 9, entryId: 'api', nodes: [createNode('api', 'app-server')], links: [],
    traffic: [{ startMs: 0, durationMs: 1000, requestsPerSecond: 50 }],
  }
  try {
    expect(await send({ type: 'advance', ticks: 5 })).toMatchObject({ type: 'error' })
    const initial = await send({ type: 'init', config })
    expect(initial).toMatchObject({ type: 'state', state: { timeMs: 0 } })
    const result = await send({ type: 'advance', ticks: 500 })
    expect(result).toEqual({ type: 'state', state: new Simulation(config).advance(500) })
    expect(await send({ type: 'scale', nodeId: 'api', replicas: 0 })).toMatchObject({ type: 'error' })
    expect(await send({ type: 'scale', nodeId: 'api', replicas: 3 })).toMatchObject({
      type: 'state', state: { nodes: [{ replicas: 3, capacityRps: 600 }] },
    })
    await send({ type: 'health', nodeId: 'api', healthy: false })
    expect(await send({ type: 'advance', ticks: 500 })).toMatchObject({
      type: 'state', state: { metrics: { succeeded: 25, failed: 25 } },
    })
    expect(await send({ type: 'reset' })).toEqual(initial)
    expect(await send({ type: 'advance', ticks: 500 })).toEqual(result)
  } finally {
    await thread.terminate()
  }
}, 15000)
