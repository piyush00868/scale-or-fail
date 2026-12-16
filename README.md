# Scale or Fail

Phase 2 adds an interactive architecture lab to the deterministic TypeScript simulator. Build a network, watch requests move through it and see how outages and scaling affect latency, throughput, failure rate and cost.

## Try it

Use Node.js 22.18 or a newer LTS release. With dependencies installed, run `npm run dev` and open [the local lab](http://127.0.0.1:3000). To choose a different port, run `npm run dev -- -p 3030`. On a fresh checkout, install the locked packages first with `npm ci --cache=.npm-cache --no-fund --no-audit`.

1. The starter network runs automatically. The traffic slider sets a baseline of 300 requests per second with repeatable short-term variations. The first 30 seconds are simulated immediately.
2. Select **App Server 1** and choose **Take offline**. The remaining server has capacity for 200 requests per second. Observe the queue, the error rate and the explanation in the event log.
3. Select **App Server 2** and add a replica, or bring the original server back online. Watch throughput recover. **Session metrics** keeps the earlier failures in the totals.
4. Pause and step through a second at a time. Reset clears the results and keeps the architecture. Open **Help** to restore the starter network.

Click or drag components from the shelf. Drag from a sending port to a receiving port or select a node and use **Connect to**. Select a connection to configure read/write routing and delay. Rewiring or applying static settings starts a fresh run. Moving a node, scaling, changing load and injecting outages keep the current run.

The game saves architecture and traffic settings in localStorage per browser and origin. Reloading starts a fresh simulation with those settings. The single mission is an interactive practice scenario. Campaign progression and concept cards are planned for Phase 3.

### Keyboard controls

Use Tab and Enter to add or inspect components and links. Use arrow keys to move selected nodes. Space runs or pauses when focus is on the workspace. S steps a paused run, F fits the network, Delete removes a selection, Escape closes a panel and ? opens help. Native controls retain their keyboard behavior.

## Development checks

```sh
npm run typecheck
npm test
npm run test:e2e
npm run build
```

The Playwright flow uses a local Chromium headless shell. On a new checkout, download that test dependency once with `node local-tool.mjs playwright install chromium --only-shell`. The tests run on the loopback interface at port 3030. The project launcher confines browser binaries, test artifacts, temporary profiles and tool caches to the checkout and disables Next.js telemetry for its child processes.

[app/board.tsx](app/board.tsx) uses React Flow. [app/store.ts](app/store.ts) coordinates the worker and Zustand state. [app/metrics.tsx](app/metrics.tsx) draws Recharts graphs from the latest 30 one-second samples. The display animates representative dots on active links. All request counts come from the engine, including requests beyond the trace limit.

## Command-line demo

Run `npm run demo` to compare one and two replicas without starting a browser.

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
- `sample(rates)` takes up to 60 consecutive one-second rates on a single traffic profile. Each frame includes the interval throughput, p95, error fraction and hop counts, plus the cumulative totals.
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

The worker unit test uses a Node worker thread with a small message transport adapter. Playwright exercises the actual Web Worker in Chromium.

## How to read the model

- **Capacity and latency.** The [22 presets](engine/components.json) share a pipeline model. Capacity limits how much work can start each millisecond. Waiting requests use a bounded FIFO queue. Utilization measures work admitted over the last second. As utilization approaches 100%, processing latency rises to at most six times the payload-adjusted baseline. Queue and network time are additional.
- **Traffic.** Reads default to 80%. A 1 KB request costs one unit of work. Each additional 64 KB adds one unit, with fractional units allowed. Storage writes cost twice as much. Hot requests share key 0. Other keys are uniformly distributed from 1 through `keyCount`.
- **Routing.** Each request follows one path and finishes at a node with no outgoing links. Generic nodes choose eligible links round-robin. A shard router chooses by key modulo destination count. Load balancers skip offline targets. L4 treats each request as a connection. L7 supports separate read and write routes. Links take 1 ms locally or 40 ms across regions unless overridden. Return trips and protocol details are omitted.
- **Retries and outcomes.** Each attempt must complete before its deadline, 1,000 ms by default. Retries restart at the entry node with the original key and operation after a fixed delay. Defaults are zero retries and 20 ms delay. A successful retry counts as one success. Latency percentiles use nearest ranks over successful requests and include retries. Throughput divides successes by total elapsed seconds. Error rate and availability are the failed and successful fractions of completed requests. Before any finish, these default to 0 and 1.
- **Replication.** Use a terminal SQL or NoSQL primary for writes and a terminal read replica with `primaryId` for reads. A replica lags by 100 ms by default. A successful read behind the latest acknowledged version counts as stale. A primary crash loses acknowledged writes that have yet to reach any configured follower. Without an explicit follower, storage is assumed durable. Replica count on a single node only scales capacity and cost.
- **Cost.** Preset prices are illustrative game units per replica-hour. Provisioned replicas cost money even while offline. The engine integrates the hourly rate over simulated time.

The presets share these rules. Detailed policies such as cache eviction, pub/sub fan-out and database consensus belong to later phases.
