import { type SQL, type SQLWrapper, sql } from 'drizzle-orm'
import { loadPack, type Pack } from '@/features/packs/loadPack'
import { stateInVersion } from './recordedMoves'

interface MappedEntry {
  lifecycleKey: string
  recordedVersion: number
  recordedState: string
  currentVersion: number
  currentState: string
}

const byPack = new WeakMap<Pack, MappedEntry[]>()

function mappedEntriesOf(pack: Pack): MappedEntry[] {
  const lifecycles = pack.lifecycles ?? []
  return lifecycles.flatMap((recorded) =>
    lifecycles
      .filter((later) => later.key === recorded.key && later.version > recorded.version)
      .flatMap((later) =>
        recorded.states.map((s) => ({
          lifecycleKey: recorded.key,
          recordedVersion: recorded.version,
          recordedState: s.key,
          currentVersion: later.version,
          currentState: stateInVersion(
            pack,
            { lifecycleKey: recorded.key, lifecycleVersion: recorded.version },
            s.key,
            later.version,
          ),
        })),
      ),
  )
}

function mappedEntries(): MappedEntry[] {
  const pack = loadPack()
  const cached = byPack.get(pack) ?? mappedEntriesOf(pack)
  byPack.set(pack, cached)
  return cached
}

export interface CurrentState {
  state: SQLWrapper
  lifecycleVersion: SQLWrapper
}

export function enteredCurrentState(transition: SQL, current: CurrentState): SQL {
  const sameVersion = sql`(${transition}.lifecycle_version = ${current.lifecycleVersion}
    and ${transition}.to_state = ${current.state})`
  const mapped = mappedEntries()
  if (mapped.length === 0) return sameVersion
  const tuples = mapped.map(
    (m) =>
      sql`(${m.lifecycleKey}, ${m.recordedVersion}::int, ${m.recordedState}, ${m.currentVersion}::int, ${m.currentState})`,
  )
  return sql`(${sameVersion} or (${transition}.lifecycle_key, ${transition}.lifecycle_version,
    ${transition}.to_state, ${current.lifecycleVersion}, ${current.state})
    in (${sql.join(tuples, sql`, `)}))`
}
