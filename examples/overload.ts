import { createNode, Simulation } from '../engine/index.ts'

function run(replicas: number) {
  const simulation = new Simulation({
    seed: 42,
    entryId: 'browser',
    nodes: [
      createNode('browser', 'client'),
      createNode('api', 'app-server', { replicas, capacityRps: 200, queueLimit: 20 }),
      createNode('database', 'sql-db', { capacityRps: 1000 }),
    ],
    links: [{ from: 'browser', to: 'api' }, { from: 'api', to: 'database' }],
    traffic: [{ startMs: 0, durationMs: 5000, requestsPerSecond: 300, readFraction: 0.8 }],
  })
  const result = simulation.advance(5500) // Include a half-second drain in both measurements.
  const { succeeded, failed, p95Ms, throughputRps, costPerHour } = result.metrics
  return {
    summary: { replicas, succeeded, failed, p95Ms, throughputRps: throughputRps.toFixed(1), costPerHour },
    failures: result.failures,
  }
}

const before = run(1)
const after = run(2)
console.log('1,500 requests over 5 seconds, followed by 500 ms to finish pending requests.')
console.table([before.summary, after.summary])
for (const f of before.failures) {
  console.log(`${f.nodeId} — ${f.message} ${f.metric} = ${f.value} (limit ${f.limit}), ${f.count} occurrences.`)
}
