ROLE
You are a senior full-stack engineer and game designer. Build "Scale or Fail", a browser game that teaches system design by playing. The player runs a growing startup, builds its architecture on a canvas, watches live traffic hit it, sees what breaks, and fixes it.

STACK
- Next.js (App Router), TypeScript strict, Tailwind CSS
- React Flow for the canvas, Zustand for state, Recharts for graphs
- Simulation engine in pure TypeScript in /engine, no React imports, run in a Web Worker
- Vitest for unit tests, Playwright for one end-to-end flow
- No backend at first. Save progress in localStorage.

CORE LOOP
1. Read the mission: a short story, traffic pattern, budget, targets
2. Predict: pick which component will fail first
3. Build or change the architecture
4. Run the simulation and watch requests move as dots
5. Inject failures, fix the design, rerun
6. Get 1-3 stars (targets met, under budget, survived failure)
7. Unlock a concept card: what it is, when to use it, the trade-off, one real-world use, one interview question

SIMULATION ENGINE
- Deterministic, tick-based, seeded random numbers
- Each node has capacity, base latency, queue limit, cost, replicas, health
- Latency rises sharply as utilization nears 100%
- Model reads vs writes, payload size, hot keys, retries, timeouts, network delay between regions
- Metrics: throughput, p50/p95/p99 latency, error rate, availability, cost, data loss, stale reads
- Every failure shows a plain-language reason and the metric that proves it

COMPONENTS
Client, DNS, CDN, load balancer (L4/L7), API gateway, app server, cache, SQL DB, NoSQL DB, read replica, shard router, object storage, message queue, pub/sub, stream processor, worker, search index, rate limiter, service registry, coordinator, monitoring.

CAMPAIGN (each level adds one main idea and reuses earlier ones)
World 1, Foundations
1. Client-server, HTTP, DNS
2. Latency vs throughput, percentiles, back-of-envelope estimation
3. Vertical vs horizontal scaling, stateless services
4. Load balancing algorithms, health checks, sticky sessions
World 2, Data
5. SQL vs NoSQL, data modelling
6. Indexes, B-trees vs LSM trees
7. Caching: cache-aside, write-through, write-back, TTL, eviction
8. Cache stampede, hot keys
9. CDN and object storage
10. Leader-follower, multi-leader and leaderless replication, replication lag
11. Sharding, consistent hashing, rebalancing
World 3, Consistency
12. ACID, isolation levels, locking, optimistic concurrency
13. CAP and PACELC, consistency models
14. Quorums, leader election, consensus (Raft)
15. Distributed transactions: two-phase commit, saga, outbox
16. Idempotency and delivery guarantees
World 4, Asynchronous systems
17. Queues, backpressure, dead-letter queues
18. Pub/sub, event-driven design, event sourcing, CQRS
19. Stream vs batch processing
20. Polling, long polling, WebSockets, server-sent events
World 5, Reliability and operations
21. Redundancy, failover, single points of failure
22. Timeouts, retries with jitter, circuit breakers, bulkheads
23. Rate limiting: token bucket, leaky bucket, sliding window
24. Logs, metrics, traces, SLOs, error budgets
25. Authentication, authorization, TLS, DDoS protection
26. Blue-green and canary deploys, feature flags
27. Multi-region, disaster recovery, RPO and RTO
World 6, Architecture and advanced
28. Monolith vs microservices, API gateway, service discovery
29. REST vs gRPC vs GraphQL, pagination, versioning
30. Search, inverted indexes
31. Bloom filters, geospatial indexing, unique ID generation

BOSS LEVELS (one after each world)
URL shortener, social news feed, seat booking with no double-selling, chat app, video streaming, ride hailing.

OTHER MODES
- Sandbox: every component unlocked, custom traffic
- Chaos: random node deaths, network partitions, traffic spikes
- Interview: timed open brief, then a scorecard on requirements, estimates, design and trade-offs
- Glossary: all unlocked concept cards, searchable

UI
Dark, clean, game-like. Canvas in the centre, component shelf on the left, live metrics on the right, mission bar on top. Nodes glow green, yellow or red. Works with keyboard and never relies on colour alone.

CONTENT AS DATA
Define levels, components and concept cards as typed JSON so new levels need no engine changes.

BUILD PHASES (stop after each, run tests, show me how to try it, wait for "continue")
1. Engine with tests
2. Canvas, controls, live metrics
3. Level system, concept cards, levels 1-4
4. Worlds 2 and 3
5. Worlds 4 to 6
6. Boss levels, chaos, sandbox, interview mode
7. Polish, sharing by URL, deploy to Vercel

RULES
- Teach through cause and effect, not walls of text
- Where the model simplifies reality, say so on the concept card
- A concept counts as covered only if the player can change something and see its effect

Start with phase 1. First show the folder structure and engine types, then write the code.

BOUNDARIES (these override everything below)
- Work only inside the current project folder.
- Never read, create, edit, move or delete anything outside it,
  including through symlinks, ".." paths or scripts you run.
- Install packages locally in this project. No global installs, no sudo,
  no changes to system settings, environment variables or shell profiles.
- Do not deploy, push to a remote, or upload code or data anywhere.
  This replaces the deploy step in phase 7: just give me the instructions.
- Use the internet only to download project dependencies, and ask first.
- Ask before deleting files or running any destructive command.
- If something needs access outside this folder, stop and tell me.