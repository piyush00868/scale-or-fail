'use client'

import { useEffect, useRef } from 'react'
import { Activity, Check, ChevronDown, CircleHelp, CloudCheck, Crosshair, Gauge, Layers3, Pause, Play, RotateCcw, StepForward, X } from 'lucide-react'
import { Board } from './board'
import { Log, Metrics } from './metrics'
import { budget, formatTime } from './model'
import { Shelf } from './shelf'
import { discard, mount, reset, select, setRate, step, tick, toggle, update, useLab } from './store'

function Header() {
  const { history, ready, running, speed, saved } = useLab()
  return <header className="header">
    <div className="brand"><svg viewBox="0 0 40 40" width="34" height="34" fill="currentColor" aria-hidden="true">
      <path d="m20 2 19 10-19 10L1 12zM1 20l4-2 15 8 15-8 4 2-19 10zM1 28l4-2 15 8 15-8 4 2-19 10z"/>
    </svg><h1>Scale or Fail</h1></div>
    <div className="controls">
      <button className="primary" disabled={!ready} onClick={toggle} title="Play or pause (Space)">
        {running ? <Pause fill="currentColor" size={15}/> : <Play fill="currentColor" size={15}/>}{running ? 'Pause' : 'Run'}</button>
      <button className="icon-btn" disabled={running || !ready} title="Advance one second (S)" aria-label="Step one second" onClick={step}><StepForward/></button>
      <button className="icon-btn" title="Reset simulation" aria-label="Reset simulation" onClick={() => reset()}><RotateCcw/></button>
      <label className="speed"><select aria-label="Simulation speed" value={speed} onChange={e => update({ speed: Number(e.target.value) })}>
        {[.5, 1, 2, 4].map(n => <option key={n} value={n}>{n}×</option>)}
      </select><ChevronDown size={14}/></label>
      <time className="clock" data-testid="clock">{formatTime(history.at(-1)?.timeMs ?? 0)}</time>
    </div>
    <div className="header-right">
      <span title="Your architecture and traffic rate are saved in this browser"><CloudCheck size={17}/>{saved ? 'Saved locally' : 'Unsaved'}</span>
      <button className="help" aria-label="Help and keyboard shortcuts" title="Help and keyboard shortcuts (?)" onClick={() => update({ modal: 'help' })}><CircleHelp size={20}/></button>
    </div>
  </header>
}

function Mission() {
  const { design, history, totals } = useLab()
  const frame = history.at(-1)
  const goals = [
    ['p95 < 100 ms', frame && frame.throughput > 0 && frame.p95 < 100],
    ['Errors < 1%', frame && frame.throughput > 0 && frame.errors < .01],
    ['Cost ≤ $1.50/h', totals && totals.costPerHour <= budget],
  ] as const
  return <section className="mission" aria-label="Mission and traffic">
    <div className="brief"><div className="reticle"><Crosshair size={21}/></div><div><span>Mission</span><h2>Handle the rush</h2></div></div>
    <div className="goals">
      {goals.map(([label, pass]) => <div className={pass ? 'pass' : ''} key={label}>
        <i>{pass && <Check size={11} strokeWidth={3}/>}</i><span className="sr-only">{pass ? 'Met' : 'Pending'}</span>{label}</div>)}
    </div>
    <label className="traffic">
      <span><Gauge size={16}/>Traffic</span>
      <input type="range" aria-label="Traffic" min={0} max={1200} step={25} value={design.rate}
        onChange={e => setRate(+e.target.value)} style={{ '--level': design.rate / 12 + '%' } as React.CSSProperties}/>
      <strong>{design.rate} <span>req/s</span></strong>
    </label>
  </section>
}

function Dialog() {
  const { modal, totals, history } = useLab()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  const close = () => update({ modal: null })
  const info = modal === 'help'
  const restore = modal === 'restore'
  return <dialog ref={ref} className="modal" onCancel={close} aria-labelledby="dialog-title" onClick={event => {
    if (event.target === ref.current) close()
  }}>
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 id="dialog-title">{info ? 'Architecture lab' : restore ? 'Restore starter network?' : 'Session metrics'}</h2>
        <button onClick={close} aria-label="Close dialog"><X size={19}/></button>
      </div>
      {info ? <>
        <p>Keep the launch traffic moving within all three targets. Try raising traffic to 600 req/s, then select an app server and add a replica.</p>
        <p>Drag a component onto the canvas or click to add. Drag from a right port to a left port, or select a node and choose a destination. Select a link to change routing or remove it.</p>
        <p>Moving nodes, changing traffic, scaling and outages keep the clock running. Adding or rewiring components starts a fresh run. The layout and settings save in this browser.</p>
        <p>A new visit starts with 30 simulated seconds. Each chart shows one-second samples. Dots represent groups of requests. Traffic varies around the slider value.</p>
        <dl>{[['Space','Run or pause'],['S','Step one second while paused'],['F','Fit the network'],['Enter','Inspect a focused component or link'],['Delete','Remove selected component or link'],['Esc','Close panel or exit full canvas']].map(([key,action]) =>
          <div key={key}><dt>{action}</dt><dd><kbd>{key}</kbd></dd></div>)}</dl>
        <button className="soft-button" onClick={() => update({ modal: 'restore' })}>Restore starter network</button>
      </> : restore ? <>
        <p>This replaces your saved layout, connections and settings with the original five components.</p>
        <div className="flex justify-end gap-4 mt-5"><button onClick={close}>Cancel</button><button className="primary" onClick={() => reset(true)}>Restore</button></div>
      </> : totals && <>
        <p>Cumulative results since the last restart · {formatTime(history.at(-1)?.timeMs ?? 0)}</p>
        <dl>{Object.entries({
          Requests: totals.generated, Successful: totals.succeeded, Failed: totals.failed, Pending: totals.pending, Retries: totals.retries,
          'Throughput': totals.throughputRps.toFixed(1) + ' req/s',
          'Latency p50 / p95 / p99': [totals.p50Ms, totals.p95Ms, totals.p99Ms].join(' / ') + ' ms',
          'Error rate': (totals.errorRate*100).toFixed(2) + '%', Availability: (totals.availability*100).toFixed(2) + '%',
          'Writes lost': totals.dataLoss, 'Stale reads': totals.staleReads, 'Accrued cost': '$' + totals.cost.toFixed(5),
        }).map(([key,value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
      </>}
    </div>
  </dialog>
}

export function Lab() {
  const { running, speed, modal, panel } = useLab()
  useEffect(mount, [])
  useEffect(() => {
    if (!running) return
    const timer = setInterval(tick, 1000 / speed)
    return () => clearInterval(timer)
  }, [running, speed])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || useLab.getState().modal) return
      const target = e.target as HTMLElement
      if (e.key === 'Escape') { select(null); return }
      if (target.closest('input,select,textarea,[contenteditable=true]')) return
      const k = e.key.toLowerCase()
      if (k === ' ' && !target.closest('button,.react-flow__node,.react-flow__edge')) { e.preventDefault(); toggle() }
      if (k === 's') step()
      if (k === 'f') update(s => ({ fit: s.fit + 1 }))
      if (k === 'delete' && !target.closest('button')) discard()
      if (k === '?') update({ modal: 'help' })
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  return <main className="lab">
    <Header/><Mission/>
    <div className="workspace">
      {panel && <button aria-label="Dismiss panel" className="scrim mobile" onClick={() => select(null)}/>}
      <Shelf/>
      <div className="center">
        <nav className="mobile mobile-nav">
          <button onClick={() => update({ panel: 'parts', selected: null })}><Layers3 size={16}/>Components</button>
          <button onClick={() => update({ panel: 'metrics', selected: null })}><Activity size={16}/>Live metrics</button>
        </nav>
        <Board/><Log/>
      </div>
      <Metrics/>
    </div>
    {modal && <Dialog/>}
  </main>
}
