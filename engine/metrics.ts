import type { FailureReason, MetricsSnapshot, RequestEvent } from './types.ts'

/** Exact nearest ranks, with storage proportional to the distinct latencies. */
export class Metrics {
  generated = 0
  failed = 0
  retries = 0
  dataLoss = 0
  staleReads = 0
  cost = 0
  private succeeded = 0
  private histogram = new Map<number, number>()

  success(latencyMs: number) {
    this.succeeded++
    this.histogram.set(latencyMs, (this.histogram.get(latencyMs) ?? 0) + 1)
  }

  snapshot(timeMs: number, costPerHour: number): MetricsSnapshot {
    const completed = this.succeeded + this.failed
    const latencies = [...this.histogram.keys()].sort((a, b) => a - b)
    const percentile = (p: number) => {
      let remaining = Math.ceil(this.succeeded * p / 100)
      for (const ms of latencies) {
        remaining -= this.histogram.get(ms)!
        if (remaining <= 0) return ms
      }
      return 0
    }

    return {
      generated: this.generated,
      succeeded: this.succeeded,
      failed: this.failed,
      pending: this.generated - completed,
      retries: this.retries,
      throughputRps: timeMs ? this.succeeded * 1000 / timeMs : 0,
      p50Ms: percentile(50),
      p95Ms: percentile(95),
      p99Ms: percentile(99),
      errorRate: completed ? this.failed / completed : 0,
      availability: completed ? this.succeeded / completed : 1,
      costPerHour,
      cost: this.cost,
      dataLoss: this.dataLoss,
      staleReads: this.staleReads,
    }
  }
}

export type Evidence = Omit<FailureReason, 'count' | 'atMs'>

/** UI trace sampling never changes counters or the simulation. */
export class Trace {
  private events: RequestEvent[] = []
  private omittedEvents = 0
  private failures = new Map<string, FailureReason>()

  record(event: RequestEvent) {
    if (this.events.length < 512) this.events.push(event)
    else this.omittedEvents++
  }

  explain(atMs: number, evidence: Evidence, count = 1) {
    const key = evidence.code + ':' + evidence.nodeId
    const previous = this.failures.get(key)
    this.failures.set(key, { ...evidence, atMs, count: (previous?.count ?? 0) + count })
  }

  drain() {
    const result = {
      events: this.events,
      omittedEvents: this.omittedEvents,
      failures: [...this.failures.values()],
    }
    this.events = []
    this.omittedEvents = 0
    this.failures.clear()
    return result
  }
}
