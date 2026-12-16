# Scale or Fail

Phase 1 is a deterministic system design simulator written in strict TypeScript. Run the same traffic against two architectures and compare which requests succeed, how long they take, and what each design costs. This phase includes the engine, a Web Worker entry point, tests, and a command-line demo. The canvas and game UI come later.

## Try it

Use Node.js 22.18 or a newer LTS release with built-in TypeScript support. From the repository root, run

```sh
npm ci
npm run demo
npm test
npm run typecheck
```

[The demo](examples/overload.ts) sends 300 requests per second through a client, an app tier and a SQL database for five seconds. Both runs get another 500 ms for pending requests to finish.

| App replicas | Successful requests | Failed requests | p95 | Cost per hour |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 1,020 | 480 | 179 ms | 0.70 |
| 2 | 1,500 | 0 | 31 ms | 0.90 |

One app server can start 200 requests per second. Once the 20 waiting places fill, new requests fail. A second replica doubles capacity to 400 requests per second. Try changing `queueLimit` alone and watch how the failure count and p95 move.

## Engine API

[engine/index.ts](engine/index.ts) exports `Simulation`, `createNode`, `components`, `validateConfig` and the [public types](engine/types.ts). Start with the demo's configuration. Node IDs must be unique and the directed request graph must be acyclic.

- `new Simulation(config)` validates and copies its input. The 32-bit seed controls operations and keys. Overlapping traffic windows add together.
- `advance(ticks)` processes one millisecond per tick. The interval includes the starting time and excludes the ending time. Calling `advance(0)` returns the current snapshot and drains the trace without moving time forward.
- `setReplicas(id, count)` changes aggregate capacity and cost during a run. `setHealth(id, false)` takes the entire node offline and fails queued and running attempts. Set it to `true` to recover.
- Each snapshot contains cumulative metrics and per-node state. The trace contains the first 512 request events since the last snapshot, plus an omitted count. Failures are counted separately, grouped by node and reason, with the latest explanation, measured value and threshold.

### Worker

[engine/worker.ts](engine/worker.ts) is a dedicated module worker entry point for a TypeScript-aware bundler. The caller controls time by sending commands. Each message returns a state snapshot or an error. Pausing simply means sending no further ticks.

```ts
const worker = new Worker(new URL('./engine/worker.ts', import.meta.url), { type: 'module' })
worker.onmessage = ({ data }) => console.log(data)
worker.postMessage({ type: 'init', config })
worker.postMessage({ type: 'advance', ticks: 1000 })
worker.postMessage({ type: 'scale', nodeId: 'api', replicas: 2 })
worker.postMessage({ type: 'health', nodeId: 'api', healthy: false })
worker.postMessage({ type: 'reset' })
```

The worker test uses a Node worker thread with a small message transport adapter. It compares results with direct engine calls and checks error handling, scaling, failures and replay.

## How to read the model

- **Capacity and latency.** The [22 presets](engine/components.json) share a pipeline model. Capacity limits how much work can start each millisecond. Waiting requests use a bounded FIFO queue. Utilization measures work admitted over the last second. As utilization approaches 100%, processing latency rises to at most six times the payload-adjusted baseline. Queue and network time are additional.
- **Traffic.** Reads default to 80%. A 1 KB request costs one unit of work. Each additional 64 KB adds one unit, with fractional units allowed. Storage writes cost twice as much. Hot requests share key 0. Other keys are uniformly distributed from 1 through `keyCount`.
- **Routing.** Each request follows one path and finishes at a node with no outgoing links. Generic nodes choose eligible links round-robin. A shard router chooses by key modulo destination count. Load balancers skip offline targets. L4 treats each request as a connection. L7 supports separate read and write routes. Links take 1 ms locally or 40 ms across regions unless overridden. Return trips and protocol details are omitted.
- **Retries and outcomes.** Each attempt must complete before its deadline, 1,000 ms by default. Retries restart at the entry node with the original key and operation after a fixed delay. Defaults are zero retries and 20 ms delay. A successful retry counts as one success. Latency percentiles use nearest ranks over successful requests and include retries. Throughput divides successes by total elapsed seconds. Error rate and availability are the failed and successful fractions of completed requests. Before any finish, these default to 0 and 1.
- **Replication.** Use a terminal SQL or NoSQL primary for writes and a terminal read replica with `primaryId` for reads. A replica lags by 100 ms by default. A successful read behind the latest acknowledged version counts as stale. A primary crash loses acknowledged writes that have yet to reach any configured follower. Without an explicit follower, storage is assumed durable. Replica count on a single node only scales capacity and cost.
- **Cost.** Preset prices are illustrative game units per replica-hour. Provisioned replicas cost money even while offline. The engine integrates the hourly rate over simulated time.

The presets share these rules. Detailed policies such as cache eviction, pub/sub fan-out and database consensus belong to later phases.
