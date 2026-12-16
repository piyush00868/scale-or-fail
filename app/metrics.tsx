import { Activity, ArrowUpRight, Check, ChevronDown, ChevronUp, CircleAlert, Clock3, Info, Radio, Server, Terminal, Trash2, TriangleAlert, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts'
import { budget, formatTime } from './model'
import { update, useLab } from './store'

const charts = [
  { name: 'Throughput', key: 'throughput', unit: 'req/s', color: '#b0f673', icon: Activity },
  { name: 'Latency (p95)', key: 'p95', unit: 'ms', color: '#ad99ff', icon: Clock3 },
  { name: 'Error rate', key: 'errors', unit: '%', color: '#ff917c', icon: TriangleAlert },
] as const

function Spark({ chart }: { chart: typeof charts[number] }) {
  const history = useLab(s => s.history)
  const points = history.map(f => ({ t: formatTime(f.timeMs), y: chart.key === 'errors' ? +(f.errors * 100).toFixed(2) : f[chart.key] }))
  const value = points.at(-1)?.y ?? 0
  const error = chart.key === 'errors'
  const color = chart.color
  const gradient = chart.key + '-fill'
  const lo = Math.min(...points.map(p => p.y), value)
  const hi = Math.max(...points.map(p => p.y), value)
  const min = Math.max(0, lo - Math.max(1, (hi - lo) * .45))
  return <section className="spark">
    <h3><chart.icon size={15} color={color}/>{chart.name}</h3>
    <div className="reading" data-testid={chart.key}>{error ? value.toFixed(2) : value.toLocaleString('en-US')}<span>{chart.unit}</span></div>
    <div className="chart" aria-hidden="true">
      {points.length > 0 && <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
        <AreaChart data={points} margin={{ left: 1, right: 4, top: 4, bottom: 3 }} accessibilityLayer={false}>
          <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={.32}/><stop offset="100%" stopColor={color} stopOpacity={.015}/>
          </linearGradient></defs>
          <YAxis hide domain={[min, hi + Math.max(1, (hi - lo) * .12)]} allowDataOverflow/>
          <Tooltip cursor={{ stroke: '#738091', strokeDasharray: '3 3' }} isAnimationActive={false}
            content={({ active, payload }) => active && payload?.length ? <div className="plot-tip">{payload[0]?.payload.t} · {payload[0]?.value} {chart.unit}</div> : null}/>
          <Area type="monotone" dataKey="y" stroke={color} strokeWidth={2} fill={'url(#' + gradient + ')'} isAnimationActive={false}
            dot={props => props.index === points.length - 1 ?
              <circle key={props.index} cx={props.cx} cy={props.cy} r={3} fill={color}/> : <g key={props.index}/>}/>
        </AreaChart>
      </ResponsiveContainer>}
    </div>
  </section>
}

export function Metrics() {
  const { history, totals, running, panel } = useLab()
  const [compact, setCompact] = useState(false)
  useEffect(() => {
    const media = window.matchMedia('(max-width: 980px)')
    const sync = () => setCompact(media.matches)
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])
  if (compact && panel !== 'metrics') return null
  const last = history.at(-1)
  const cost = totals?.costPerHour ?? 0
  const availability = last ? (1 - last.errors) * 100 : 0
  return <aside className={'metrics pane scroller ' + (panel === 'metrics' ? 'open' : '')} aria-label="Live metrics">
    <div className="pane-title"><h2>Live metrics</h2><span className="time-window">Last 30s</span>
      <button className="mobile" aria-label="Close metrics" onClick={() => update({ panel: null })}><X size={18}/></button>
    </div>
    <div className="metric-content">
      {charts.map(chart => <Spark key={chart.key} chart={chart}/>)}
      <div className="availability"><h3><Radio size={16}/>Availability</h3><strong className={availability >= 99 ? 'good' : 'warn'}>{last ? availability.toFixed(2) + '%' : '—'}</strong></div>
      <div className="cost">
        <h3><Server size={15}/>Hourly cost</h3>
        <div className="reading">${cost.toFixed(2)}<span> / ${budget.toFixed(2)} budget</span></div>
        <div className="meter"><div style={{ width: Math.min(cost / budget * 100, 100) + '%', background: cost > budget ? 'var(--warn)' : 'var(--lime)' }}/></div>
      </div>
      <button className="soft-button details" onClick={() => update({ modal: 'details' })}>Session metrics<ArrowUpRight size={16}/></button>
      <span className="sr-only">{running ? 'Measuring' : 'Paused'}</span>
    </div>
  </aside>
}

export function Log() {
  const log = useLab(s => s.log)
  const [collapsed, collapse] = useState(false)
  const [warnings, filter] = useState(false)
  const entries = log.filter(e => !warnings || e.type === 'warn')
  return <section className={'log ' + (collapsed ? 'collapsed' : '')}>
    <div className="log-head">
      <button onClick={() => collapse(!collapsed)} aria-expanded={!collapsed}><Terminal size={17}/>Event log</button>
      <button className="log-filter ml-auto" onClick={() => filter(!warnings)} aria-pressed={warnings} title="Toggle warnings only">
        <CircleAlert size={14}/>{warnings ? 'Warnings only' : 'All events'}</button>
      <button aria-label="Clear event log" title="Clear event log" onClick={() => update({ log: [] })}><Trash2 size={15}/></button>
      <button aria-label={collapsed ? 'Expand log' : 'Collapse log'} onClick={() => collapse(!collapsed)}>{collapsed ? <ChevronUp size={16}/> : <ChevronDown size={16}/>}</button>
    </div>
    {!collapsed && <div className="log-lines scroller" role="log" aria-label="Simulation events">
      {entries.map((entry, index) => {
        const Icon = entry.type === 'good' ? Check : entry.type === 'warn' ? TriangleAlert : Info
        return <div className={'event '+entry.type} key={entry.time + '-' + index}><time>{formatTime(entry.time)}</time>
          <Icon size={14}/><span>{entry.text}</span></div>
      })}
      {!entries.length && <p className="hint">{warnings ? 'No warnings recorded.' : 'No events yet.'}</p>}
    </div>}
  </section>
}
