import { pnpmScript, runStreaming, runTogether, type Step } from './steps'

type GateMode = 'full' | 'push'

function modeFrom(arg: string | undefined): GateMode {
  return arg === 'push' ? 'push' : 'full'
}

function firstStage(mode: GateMode): Step[] {
  return [
    pnpmScript(mode === 'push' ? 'lint:cached' : 'lint'),
    pnpmScript('typecheck'),
    pnpmScript('test:unit'),
    pnpmScript('term-gate'),
  ]
}

function laterStages(mode: GateMode): Step[] {
  return [
    pnpmScript('test:unit:west'),
    pnpmScript(mode === 'push' ? 'test:integration:changed' : 'test:integration'),
  ]
}

async function main(): Promise<number> {
  const mode = modeFrom(process.argv[2])
  if (!(await runTogether(firstStage(mode)))) return 1
  for (const step of laterStages(mode)) {
    if (!(await runStreaming(step))) return 1
  }
  process.stdout.write(`\n[gate] ${mode} gate passed\n`)
  return 0
}

process.exit(await main())
