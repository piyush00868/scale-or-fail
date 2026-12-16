// Use a real thread in Node, bridging just the browser's message transport.
import { parentPort } from 'node:worker_threads'
import type { WorkerCommand, WorkerResponse } from '../types.ts'

if (!parentPort) throw new Error('Run in a worker thread')
const port = parentPort
const scope = {
  postMessage: (response: WorkerResponse) => port.postMessage(response),
  onmessage: (_event: { data: WorkerCommand }) => {},
}

Object.assign(globalThis, { self: scope })
await import('../worker.ts')
port.on('message', (data: WorkerCommand) => scope.onmessage({ data }))
