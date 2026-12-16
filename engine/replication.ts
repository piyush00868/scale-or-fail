import type { NodeConfig } from './types.ts'

interface Follower {
  node: NodeConfig
  versions: Map<number, number>
  epoch: number
}

interface Store {
  latest: Map<number, number>
  durable: Map<number, number>
  followers: Follower[]
  epoch: number
}

/** Each key has a version counter. A copy of version N protects all writes
 * through N. An epoch change cancels deliveries scheduled before a crash. */
export class Replication {
  private stores = new Map<string, Store>()
  private followers = new Map<string, Follower>()
  private schedule: (delayMs: number, action: () => void) => void

  constructor(nodes: NodeConfig[], schedule: (delayMs: number, action: () => void) => void) {
    this.schedule = schedule
    for (const node of nodes) {
      if (node.kind !== 'read-replica') continue
      const primary = node.primaryId!
      let store = this.stores.get(primary)
      if (!store) {
        store = { latest: new Map(), durable: new Map(), followers: [], epoch: 0 }
        this.stores.set(primary, store)
      }
      const follower = { node, versions: new Map<number, number>(), epoch: 0 }
      store.followers.push(follower)
      this.followers.set(node.id, follower)
    }
  }

  acknowledge(primary: string, key: number) {
    const store = this.stores.get(primary)
    if (!store) return
    const version = (store.latest.get(key) ?? 0) + 1
    store.latest.set(key, version)
    for (const follower of store.followers) this.copy(store, follower, key, version)
  }

  private copy(store: Store, follower: Follower, key: number, version: number) {
    if (!follower.node.healthy) return
    const sourceEpoch = store.epoch
    const targetEpoch = follower.epoch
    const deliver = () => {
      if (sourceEpoch !== store.epoch || targetEpoch !== follower.epoch) return
      follower.versions.set(key, Math.max(version, follower.versions.get(key) ?? 0))
      store.durable.set(key, Math.max(version, store.durable.get(key) ?? 0))
    }
    const delay = follower.node.replicationLagMs ?? 100
    if (delay === 0) deliver()
    else this.schedule(delay, deliver)
  }

  versionsBehind(node: NodeConfig, key: number): number {
    const follower = this.followers.get(node.id)
    if (!follower) return 0
    const latest = this.stores.get(node.primaryId!)!.latest.get(key) ?? 0
    return latest - (follower.versions.get(key) ?? 0)
  }

  /** Returns the number of acknowledged writes lost on a primary crash. */
  healthChanged(node: NodeConfig): number {
    const follower = this.followers.get(node.id)
    if (follower) {
      follower.epoch++
      if (node.healthy) this.catchUp(this.stores.get(node.primaryId!)!, follower)
    }
    const store = this.stores.get(node.id)
    if (!store) return 0
    if (node.healthy) {
      for (const target of store.followers) this.catchUp(store, target)
      return 0
    }
    store.epoch++
    let lost = 0
    for (const [key, version] of store.latest) {
      lost += version - (store.durable.get(key) ?? 0)
    }
    store.latest = new Map(store.durable)
    return lost
  }

  private catchUp(store: Store, follower: Follower) {
    for (const [key, version] of store.latest) {
      if (version > (follower.versions.get(key) ?? 0)) this.copy(store, follower, key, version)
    }
  }
}
