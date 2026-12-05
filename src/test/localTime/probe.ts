const PROBE_STATE = Symbol.for('chiban.localTimeProbe')

interface ProbeState {
  calls: Set<string>
  installed: boolean
}

function probeState(): ProbeState {
  const existing = Reflect.get(globalThis, PROBE_STATE) as ProbeState | undefined
  if (existing !== undefined) return existing
  const created: ProbeState = { calls: new Set(), installed: false }
  Reflect.set(globalThis, PROBE_STATE, created)
  return created
}

const state = probeState()
const calls = state.calls

export function localTimeCalls(): readonly string[] {
  return [...calls].sort()
}

export function resetLocalTimeCalls(): void {
  calls.clear()
}

const LOCAL_READERS = [
  'getFullYear',
  'getMonth',
  'getDate',
  'getDay',
  'getHours',
  'getMinutes',
  'getSeconds',
  'getMilliseconds',
  'getTimezoneOffset',
  'setFullYear',
  'setMonth',
  'setDate',
  'setHours',
  'setMinutes',
  'setSeconds',
  'setMilliseconds',
  'toString',
  'toDateString',
  'toTimeString',
] as const

const LOCALE_FORMATTERS = ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'] as const

const DATE_TIME_START = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/
const ZONE_SUFFIX = /(Z|[+-]\d{2}:?\d{2})$/i

function isLocalDateTimeText(text: string): boolean {
  return DATE_TIME_START.test(text) && !ZONE_SUFFIX.test(text)
}

type DateMethod = (this: Date, ...args: unknown[]) => unknown

function wrapMethod(name: string, record: (args: unknown[]) => boolean): void {
  const original = Object.getOwnPropertyDescriptor(Date.prototype, name)?.value as DateMethod
  Object.defineProperty(Date.prototype, name, {
    configurable: true,
    writable: true,
    value: function wrapped(this: Date, ...args: unknown[]): unknown {
      if (record(args)) calls.add(`Date.${name}`)
      return original.apply(this, args)
    },
  })
}

function lacksTimeZone(options: unknown): boolean {
  return (options as { timeZone?: string } | undefined)?.timeZone === undefined
}

function readsLocalTime(args: readonly unknown[]): boolean {
  if (args.length > 1) return true
  const [first] = args
  return typeof first === 'string' && isLocalDateTimeText(first)
}

function installDateConstructor(): void {
  const NativeDate = Date
  class LocalTimeProbeDate extends NativeDate {
    constructor(...args: unknown[]) {
      if (readsLocalTime(args)) calls.add('new Date(local time)')
      super(...(args as []))
    }

    static override parse(text: string): number {
      if (isLocalDateTimeText(text)) calls.add('Date.parse(local time)')
      return NativeDate.parse(text)
    }
  }
  globalThis.Date = LocalTimeProbeDate as DateConstructor
}

function installDateTimeFormat(): void {
  const NativeFormat = Intl.DateTimeFormat
  function ProbeFormat(locales?: string | string[], options?: Intl.DateTimeFormatOptions) {
    if (lacksTimeZone(options)) calls.add('Intl.DateTimeFormat')
    return new NativeFormat(locales, options)
  }
  Object.assign(ProbeFormat, NativeFormat)
  ProbeFormat.prototype = NativeFormat.prototype
  Intl.DateTimeFormat = ProbeFormat as unknown as typeof Intl.DateTimeFormat
}

export function installLocalTimeProbe(): void {
  if (state.installed) return
  state.installed = true
  for (const name of LOCAL_READERS) wrapMethod(name, () => true)
  for (const name of LOCALE_FORMATTERS) wrapMethod(name, (args) => lacksTimeZone(args[1]))
  installDateConstructor()
  installDateTimeFormat()
}
