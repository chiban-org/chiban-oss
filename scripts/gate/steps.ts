import { spawn } from 'node:child_process'

export interface Step {
  name: string
  command: string
  args: readonly string[]
}

export interface StepResult {
  name: string
  code: number
  seconds: number
  output: string
}

export function pnpmScript(name: string): Step {
  return { name, command: 'pnpm', args: ['run', '--silent', name] }
}

function runCaptured(step: Step): Promise<StepResult> {
  const started = Date.now()
  return new Promise((resolve) => {
    const child = spawn(step.command, [...step.args], { stdio: ['ignore', 'pipe', 'pipe'] })
    const chunks: Buffer[] = []
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk))
    child.stderr.on('data', (chunk: Buffer) => chunks.push(chunk))
    child.on('close', (code) => {
      resolve({
        name: step.name,
        code: code ?? 1,
        seconds: Math.round((Date.now() - started) / 1000),
        output: Buffer.concat(chunks).toString('utf8'),
      })
    })
  })
}

export function reportLine(result: Pick<StepResult, 'name' | 'code' | 'seconds'>): string {
  const verdict = result.code === 0 ? 'passed' : `failed with exit code ${result.code}`
  return `[gate] ${result.name} ${verdict} in ${result.seconds}s\n`
}

export async function runTogether(steps: readonly Step[]): Promise<boolean> {
  const results = await Promise.all(steps.map(runCaptured))
  for (const result of results) {
    process.stdout.write(`\n[gate] ${result.name}\n${result.output}`)
    process.stdout.write(reportLine(result))
  }
  return results.every((result) => result.code === 0)
}

export function runStreaming(step: Step): Promise<boolean> {
  const started = Date.now()
  process.stdout.write(`\n[gate] ${step.name}\n`)
  return new Promise((resolve) => {
    const child = spawn(step.command, [...step.args], { stdio: 'inherit' })
    child.on('close', (code) => {
      const seconds = Math.round((Date.now() - started) / 1000)
      process.stdout.write(reportLine({ name: step.name, code: code ?? 1, seconds }))
      resolve(code === 0)
    })
  })
}
