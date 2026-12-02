export function installFixedClock(at: Date): void {
  const fixed = at.getTime()
  const RealDate = globalThis.Date
  class FixedDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) {
        super(fixed)
        return
      }
      super(...(args as [number]))
    }

    static override now(): number {
      return fixed
    }
  }
  globalThis.Date = FixedDate as DateConstructor
}
