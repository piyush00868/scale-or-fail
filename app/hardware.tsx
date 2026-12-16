import { useId } from 'react'
import { Activity, Box, Boxes, CircuitBoard, Cloud, Cpu, Database, Files, Gauge, Globe, HardDrive, Layers, ListTree, MessagesSquare, Monitor, Network, Radio, Route, Search, Server, Shield, Split, Workflow, Zap } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ComponentKind } from '../engine'

export const icons: Record<ComponentKind, LucideIcon> = {
  client: Monitor, dns: Globe, cdn: Cloud, 'load-balancer-l4': Network,
  'load-balancer-l7': Split, 'api-gateway': Route, 'app-server': Server, worker: Cpu,
  'stream-processor': Activity, 'message-queue': ListTree, 'pub-sub': Radio,
  'shard-router': Workflow, cache: Zap, 'sql-db': Database, 'nosql-db': Boxes,
  'object-storage': HardDrive, 'read-replica': Files, 'search-index': Search,
  'rate-limiter': Gauge, 'service-registry': Layers, coordinator: CircuitBoard, monitoring: MessagesSquare,
}

export const groups: { title: string, color: string, kinds: ComponentKind[] }[] = [
  { title: 'Networking', color: '#70baff', kinds: ['client', 'dns', 'cdn', 'load-balancer-l7', 'load-balancer-l4', 'api-gateway'] },
  { title: 'Compute', color: '#b29aff', kinds: ['app-server', 'worker', 'stream-processor'] },
  { title: 'Data & storage', color: '#52dfc2', kinds: ['sql-db', 'nosql-db', 'cache', 'read-replica', 'shard-router', 'object-storage', 'search-index'] },
  { title: 'Messaging', color: '#ffc979', kinds: ['message-queue', 'pub-sub'] },
  { title: 'Operations', color: '#fa96b1', kinds: ['rate-limiter', 'service-registry', 'coordinator', 'monitoring'] },
]

export function tint(kind: ComponentKind) {
  if (kind.startsWith('load-balancer')) return '#ffb765'
  return groups.find(group => group.kinds.includes(kind))!.color
}

// The four starter machines have distinct silhouettes even without their colors.
export function Hardware({ kind }: { kind: ComponentKind }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const color = tint(kind)
  const fill = (name: string) => 'url(#' + id + name + ')'
  const Symbol = icons[kind] ?? Box
  const server = kind === 'app-server'
  const balancer = kind.startsWith('load-balancer')
  return <svg className="hardware" viewBox="0 0 100 94" fill="none" aria-hidden="true" strokeLinejoin="round">
    <defs>
      <linearGradient id={id+'top'} x2="1" y2="1">
        <stop stopColor="#fff" stopOpacity=".8"/><stop offset=".45" stopColor={color}/><stop offset="1" stopColor={color} stopOpacity=".6"/>
      </linearGradient>
      <linearGradient id={id+'face'} x2="0" y2="1">
        <stop stopColor={color}/><stop offset="1" stopColor={color} stopOpacity=".44"/>
      </linearGradient>
      <linearGradient id={id+'side'}>
        <stop stopColor={color} stopOpacity=".24"/><stop offset="1" stopColor={color} stopOpacity=".54"/>
      </linearGradient>
      <linearGradient id={id+'drum'}>
        <stop stopColor={color} stopOpacity=".35"/><stop offset=".26" stopColor={color}/><stop offset=".8" stopColor={color} stopOpacity=".29"/><stop offset="1" stopColor={color} stopOpacity=".5"/>
      </linearGradient>
      <linearGradient id={id+'screen'} x2="1" y2="1">
        <stop stopColor="#346997"/><stop offset=".65" stopColor="#102039"/><stop offset="1" stopColor="#15375a"/>
      </linearGradient>
    </defs>
    {kind === 'client' ? <g>
      <path d="M7 65 44 47 92 68V73L58 90 7 70Z" fill={fill('side')} stroke={color}/>
      <path d="M7 65 41 48 92 68 58 85Z" fill={fill('top')} stroke="#b1e0ff"/>
      <path d="M10 62V9L17 6 68 26V77L62 81Z" fill={fill('face')} stroke={color}/>
      <path d="M7 64V13Q7 8 12 10L59 29Q63 31 63 35V80Z" transform="translate(0 -1)" fill={fill('side')} stroke="#c3e5ff"/>
      <path d="M7 65V14Q7 9 12 11L60 30Q62 31 62 35V84Z" transform="translate(0 -1)" fill="#142741" stroke={color}/>
      <path d="M12 16 57 34V75L12 59Z" fill={fill('screen')} stroke="#36649a"/>
      <path d="m19 32 6 8-6 4m10 4 10 4" stroke="#9ddfff" strokeWidth="3" strokeLinecap="round"/>
      <path d="m18 52 31 12" stroke={color} strokeOpacity=".5" strokeWidth="2"/>
      <path d="m70 64 12 5-13 7" fill="#182d4b"/>
    </g> : kind === 'sql-db' || kind === 'nosql-db' || kind === 'read-replica' ? <g>
      {[55,35,15].map(y => <g key={y} transform={'translate(0 '+y+')'}>
        <path d="M17 3V20a33 12 0 0 0 66 0V3" fill="#082b30"/>
        <path d="M17 3V20a33 12 0 0 0 66 0V3" fill={fill('drum')} stroke={color} strokeWidth="1.1"/>
        <ellipse cx="50" cy="3" rx="33" ry="12" fill={fill('top')} stroke="#a6ffec" strokeWidth="1.2"/>
        <path d="M20 16q29 18 60 0" stroke="#b3ffe7" opacity=".24"/>
        <circle cx="70" cy="18" r="2" fill="#d4fff3"/><circle cx="76" cy="15.5" r="1.6" fill="#7affe0"/>
      </g>)}
      <ellipse cx="50" cy="18" rx="24" ry="7" fill="#145758" opacity=".35" stroke="#d8fff5"/>
    </g> : (server || balancer) ? <g>
      {(server ? [44,25,6] : [41,24]).map((y,i) => <g key={y} transform={'translate(0 '+y+')'}>
        <path d="M10 17 50 0 90 17V33L50 51 10 33Z" fill="#16182a" stroke={color}/>
        <path d="M10 17 50 34V51L10 33Z" fill={fill('face')} stroke={color}/>
        <path d="M50 34 90 17V33L50 51Z" fill={fill('side')} stroke={color}/>
        <path d="M10 17 50 0 90 17 50 34Z" fill={fill('top')} stroke="#ffffff" strokeOpacity=".65"/>
        <path d="m16 26 16 7" stroke="#191633" strokeWidth="3.8" strokeLinecap="round"/>
        <path d="m17 26 7 3" stroke="#cdffe0" strokeWidth="1.4" strokeLinecap="round"/>
        <circle cx="42" cy="37" r="2" fill="#f7ffff"/>
        {Array.from({length:7},(_,j)=><path key={j} d={`M${58+j*4} ${35-j*1.8}v7`} stroke="#10111e" opacity=".6" strokeWidth="1.8"/>)}
        {server && i === 2 && <path d="m32 16 18-8 18 8-18 8Z" stroke="#fff" opacity=".36" strokeWidth="1.4"/>}
      </g>)}
      {balancer && <g stroke="#583216" strokeWidth="3.4" strokeLinecap="round">
        <path d="m35 47 30-13m-31 2 30 12m-8-15 10 1-3 5m-26 2-4-5 11-1"/>
      </g>}
    </g> : <g>
      <path d="M12 27 50 6 88 27V68L50 89 12 68Z" stroke={color} fill={fill('side')} strokeWidth="2"/>
      <Symbol x={28} y={26} width={44} height={44} stroke={color} strokeWidth={1.7}/>
    </g>}
  </svg>
}
