import { Simulation } from './simulation.ts'
import type { SimulationConfig, WorkerCommand, WorkerResponse } from './types.ts'

const scope = self as DedicatedWorkerGlobalScope
let initial: SimulationConfig | undefined
let simulation: Simulation | undefined

function execute(command: WorkerCommand): WorkerResponse {
  if (command.type === 'init') {
    simulation = new Simulation(command.config)
    initial = command.config
  } else {
    if (!simulation || !initial) throw new Error('Initialize the simulation first')
    switch (command.type) {
      case 'sample':
        return { type: 'frames', frames: simulation.sample(command.rates) }
      case 'advance':
        return { type: 'state', state: simulation.advance(command.ticks) }
      case 'health':
        simulation.setHealth(command.nodeId, command.healthy)
        break
      case 'scale':
        simulation.setReplicas(command.nodeId, command.replicas)
        break
      case 'reset':
        simulation = new Simulation(initial)
        break
      default:
        throw new Error('Unknown simulation command')
    }
  }
  return { type: 'state', state: simulation.advance(0) }
}

scope.onmessage = (event: MessageEvent<WorkerCommand>) => {
  try {
    scope.postMessage(execute(event.data))
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Simulation error'
    scope.postMessage({ type: 'error', message } satisfies WorkerResponse)
  }
}
