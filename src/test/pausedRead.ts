import type { Db, Tx } from '@/db/client'

type Builder = Record<string | symbol, unknown>
type Pause = { fired: boolean; table: unknown; whilePaused: () => Promise<void> }

function wrapBuilder(builder: Builder, pause: Pause, reading: boolean): Builder {
  return new Proxy(builder, {
    get(target, prop) {
      const value: unknown = Reflect.get(target, prop)
      if (typeof value !== 'function') return value
      if (prop === 'then' && reading && !pause.fired) {
        return (resolve: (rows: unknown) => unknown, reject: (e: unknown) => unknown) => {
          pause.fired = true
          const rows = new Promise((done, fail) => {
            ;(value as (a: unknown, b: unknown) => unknown).call(target, done, fail)
          })
          return rows
            .then(async (read) => {
              await pause.whilePaused()
              return read
            })
            .then(resolve, reject)
        }
      }
      return (...args: unknown[]) => {
        const next = (value as (...a: unknown[]) => unknown).apply(target, args)
        if (next === null || typeof next !== 'object') return next
        const nowReading = reading || (prop === 'from' && args[0] === pause.table)
        return wrapBuilder(next as Builder, pause, nowReading)
      }
    },
  })
}

function wrapTx(tx: Tx, pause: Pause): Tx {
  return new Proxy(tx, {
    get(target, prop, receiver) {
      if (prop !== 'select') return Reflect.get(target, prop, receiver) as unknown
      return (...args: unknown[]) => {
        const builder = (target.select as unknown as (...a: unknown[]) => Builder)(...args)
        return wrapBuilder(builder, pause, false)
      }
    },
  })
}

export function pausedAfterFirstRead(db: Db, table: unknown, whilePaused: () => Promise<void>): Db {
  const pause: Pause = { fired: false, table, whilePaused }
  return new Proxy(db, {
    get(target, prop, receiver) {
      if (prop !== 'transaction') return Reflect.get(target, prop, receiver) as unknown
      return (work: (tx: Tx) => Promise<unknown>) =>
        target.transaction((tx) => work(wrapTx(tx, pause)))
    },
  })
}
