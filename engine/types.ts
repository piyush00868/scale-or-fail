import type components from './components.json'

export type ComponentKind = keyof typeof components
export type Operation = 'read' | 'write'

export interface ComponentDefaults {
  capacityRps: number
  baseLatencyMs: number
  queueLimit: number
  costPerHour: number
}

export interface NodeConfig extends ComponentDefaults {
  id: string
  kind: ComponentKind
  region: string
  replicas: number
  healthy: boolean
  /** Only read-replica nodes use these fields. */
  primaryId?: string
  replicationLagMs?: number
}

export interface LinkConfig {
  from: string
  to: string
  operation?: Operation
  /** Override the default one-way delay, including any regional delay. */
  delayMs?: number
}

export interface TrafficProfile {
  startMs: number
  durationMs: number
  requestsPerSecond: number
  readFraction?: number
  payloadKB?: number
  hotKeyFraction?: number
  keyCount?: number
}

export interface SimulationConfig {
  seed: number
  entryId: string
  nodes: NodeConfig[]
  links: LinkConfig[]
  traffic: TrafficProfile[]
  timeoutMs?: number
  maxRetries?: number
  retryDelayMs?: number
}

export interface NodeSnapshot {
  id: string
  healthy: boolean
  replicas: number
  capacityRps: number
  utilization: number
  queued: number
  inFlight: number
  processed: number
  rejected: number
}

export interface MetricsSnapshot {
  generated: number
  succeeded: number
  failed: number
  pending: number
  retries: number
  throughputRps: number
  p50Ms: number
  p95Ms: number
  p99Ms: number
  errorRate: number
  availability: number
  costPerHour: number
  cost: number
  dataLoss: number
  staleReads: number
}

export interface FailureReason {
  code: 'offline' | 'queue-full' | 'timeout' | 'no-route' | 'read-only' | 'stale-read' | 'data-loss'
  nodeId: string
  message: string
  metric: string
  value: number
  limit: number
  count: number
  atMs: number
}

export interface RequestEvent {
  type: 'start' | 'hop' | 'success' | 'failure' | 'retry'
  requestId: number
  attempt: number
  operation: Operation
  key: number
  atMs: number
  nodeId: string
  to?: string
  delayMs?: number
  reason?: FailureReason['code']
}

export interface SimulationState {
  timeMs: number
  nodes: NodeSnapshot[]
  metrics: MetricsSnapshot
  /** Events and grouped evidence since the previous advance, including any interventions. */
  events: RequestEvent[]
  omittedEvents: number
  failures: FailureReason[]
}

/** One second of unsampled traffic, plus the cumulative counters at its end. */
export interface Frame {
  timeMs: number
  incoming: number
  throughput: number
  p95: number
  errors: number
  hops: Record<string, number>
  nodes: NodeSnapshot[]
  totals: MetricsSnapshot
  failures: FailureReason[]
}

export type WorkerCommand =
  | { type: 'init', config: SimulationConfig }
  | { type: 'advance', ticks: number }
  | { type: 'sample', rates: number[] }
  | { type: 'health', nodeId: string, healthy: boolean }
  | { type: 'scale', nodeId: string, replicas: number }
  | { type: 'reset' }

export type WorkerResponse =
  | { type: 'state', state: SimulationState }
  | { type: 'frames', frames: Frame[] }
  | { type: 'error', message: string }
