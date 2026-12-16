import { create } from 'zustand'
import type { ComponentKind, Frame, LinkConfig, MetricsSnapshot, WorkerCommand, WorkerResponse } from '../engine'
import { addMachine, configuration, connect, names, removeMachine, saveKey, seriesLength, starter, trafficAt, verify } from './model'
import type { Design, Machine, Point } from './model'

type Entry = { time: number, text: string, type: 'info' | 'good' | 'warn' }
type Selection = { machine: string } | { link: LinkConfig } | null
type Panel = 'parts' | 'metrics' | null
interface Store {
  design: Design
  selected: Selection
  panel: Panel
  running: boolean
  speed: number
  ready: boolean
  saved: boolean
  history: Frame[]
  totals: MetricsSnapshot | null
  log: Entry[]
  notice: string
  fit: number
  modal: 'help' | 'details' | 'restore' | null
}

export const useLab = create<Store>(() => ({
  design: starter(), selected: null, panel: null, running: true, speed: 1, ready: false,
  saved: false, history: [], totals: null, log: [], notice: '', fit: 0, modal: null,
}))
const read = useLab.getState
export const update = useLab.setState
let worker: Worker | null = null
let sampling = false
let alertTimer: ReturnType<typeof setTimeout>
const time = () => read().history.at(-1)?.timeMs ?? 0

export function notify(text: string) {
  clearTimeout(alertTimer)
  update({ notice: text })
  alertTimer = setTimeout(() => update({ notice: '' }), 4400)
}

function record(text: string, type: Entry['type'] = 'info', at = time()) {
  update(s => ({ log: [{ time: at, text, type }, ...s.log].slice(0, 80) }))
}

function save(design: Design) {
  try {
    localStorage.setItem(saveKey, JSON.stringify(design))
    update({ design, saved: true })
  } catch {
    update({ design, saved: false })
  }
}

function send(message: WorkerCommand) {
  worker?.postMessage(message)
}

function sample(seconds = 1) {
  if (sampling || !worker) return
  sampling = true
  const start = Math.floor(time() / 1000)
  send({ type: 'sample', rates: Array.from({ length: seconds }, (_, i) => trafficAt(start + i, read().design.rate)) })
}

function onFrames(frames: Frame[]) {
  sampling = false
  for (const frame of frames) {
    const prior = read().history.at(-1)
    for (const failure of frame.failures) {
      const same = prior?.failures.some(f => f.code === failure.code && f.nodeId === failure.nodeId)
      if (same && frame.timeMs % 10000) continue
      const label = read().design.machines.find(n => n.id === failure.nodeId)?.label
      record(`${label} · ${failure.message} ${failure.metric} = ${failure.value}, limit ${failure.limit}.`, 'warn', frame.timeMs)
    }
    if (prior?.failures.length && !frame.failures.length) record('Recovered · No failures in the last second.', 'good', frame.timeMs)
    if (!prior && !frame.failures.length) record('Traffic flowing at ' + frame.incoming + ' req/s.', 'good', frame.timeMs)
    if (frame.timeMs % 15000 === 0 && !frame.failures.length && frame.incoming > 0) {
      record(`${frame.throughput} req/s completed · p95 latency ${frame.p95} ms`, 'good', frame.timeMs)
    }
    update(s => ({ history: [...s.history, frame].slice(-seriesLength), totals: frame.totals, ready: true }))
  }
}

function startWorker(reason: string, warm = false) {
  worker?.terminate()
  sampling = false
  update({ history: [], totals: null, log: [], ready: false })
  record(reason)
  const current = new Worker(new URL('../engine/worker.ts', import.meta.url), { type: 'module' })
  worker = current
  current.onerror = () => {
    if (current !== worker) return
    update({ running: false, ready: false })
    record('Simulation worker could not start. Reset to retry.', 'warn')
  }
  current.onmessage = (event: MessageEvent<WorkerResponse>) => {
    if (current !== worker) return
    const reply = event.data
    if (reply.type === 'error') {
      sampling = false
      update({ running: false })
      notify(reply.message)
      record(reply.message, 'warn')
    } else if (reply.type === 'frames') {
      onFrames(reply.frames)
    } else {
      const { state } = reply
      update({ totals: state.metrics, ready: true })
      for (const problem of state.failures) {
        record(`${problem.message} ${problem.metric} = ${problem.value}, limit ${problem.limit}.`, 'warn')
      }
    }
  }
  send({ type: 'init', config: configuration(read().design) })
  if (warm) sample(seriesLength)
}

export function mount() {
  let design = starter()
  try {
    const raw = localStorage.getItem(saveKey)
    if (raw) design = verify(JSON.parse(raw) as Design)
  } catch {
    notify('Could not load the saved network. Using the starter layout.')
  }
  save(design)
  startWorker('Simulation started · ' + design.machines.length + ' components', true)
  return () => {
    worker?.terminate()
    worker = null
    clearTimeout(alertTimer)
  }
}

export function tick() {
  if (read().ready && read().running) sample()
}

export function toggle() {
  update(s => ({ running: !s.running }))
  record(read().running ? 'Simulation resumed.' : 'Simulation paused.')
}

export function step() {
  if (read().ready && !read().running) sample()
}

export function reset(restore = false) {
  if (restore) save(starter())
  update(s => ({ running: false, selected: null, panel: null, modal: null, fit: s.fit + 1 }))
  startWorker(restore ? 'Starter architecture restored.' : 'Simulation reset · Press Run to start.')
}

export function setRate(rate: number) {
  save({ ...read().design, rate })
}

export function select(selected: Selection) {
  update({ selected, panel: selected ? 'parts' : null })
}

export function move(id: string, position: Point) {
  const design = read().design
  save({ ...design, machines: design.machines.map(n => n.id === id ? { ...n, position } : n) })
}

export function live(id: string, change: { replicas: number } | { healthy: boolean }) {
  const design = read().design
  const node = design.machines.find(n => n.id === id)!
  save({ ...design, machines: design.machines.map(n => n.id === id ? { ...n, ...change } : n) })
  if ('replicas' in change) {
    send({ type: 'scale', nodeId: id, replicas: change.replicas })
    record(`${node.label} scaled to ${change.replicas}× capacity.`)
  } else {
    send({ type: 'health', nodeId: id, healthy: change.healthy })
    record(node.label + (change.healthy ? ' is back online.' : ' taken offline.'), change.healthy ? 'good' : 'warn')
  }
}

function edit(make: (design: Design) => Design, description: string, fit = false) {
  try {
    const design = verify(make(read().design))
    save(design)
    update(s => ({ selected: null, panel: null, fit: s.fit + Number(fit) }))
    startWorker(description + ' · New run')
    return true
  } catch (error) {
    notify(error instanceof Error ? error.message : 'Unable to change the network.')
    return false
  }
}

export function add(kind: ComponentKind, position?: Point) {
  edit(d => addMachine(d, kind, position), names[kind] + ' added', !position)
}

export function link(from: string, to: string) {
  edit(d => connect(d, from, to), 'Connection added')
}

export function changeLink(original: LinkConfig, replacement?: LinkConfig) {
  edit(d => ({ ...d, links: d.links.flatMap(l => l !== original ? [l] : replacement ? [replacement] : []) }),
    replacement ? 'Connection updated' : 'Connection removed')
}

export function configure(machine: Machine) {
  edit(d => ({ ...d, machines: d.machines.map(n => n.id === machine.id ? machine : n) }), machine.label + ' updated')
}

export function discard(selection = read().selected) {
  if (!selection) return
  if ('machine' in selection) edit(d => removeMachine(d, selection.machine), 'Component removed', true)
  else changeLink(selection.link)
}
