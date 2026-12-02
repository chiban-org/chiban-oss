import { installFixedClock } from './fixedClock'

const [outDir = '', nowText = ''] = process.argv.slice(2)
if (outDir === '' || Number.isNaN(Date.parse(nowText))) {
  console.error('usage: render.ts <out dir> <ISO instant>')
  process.exit(1)
}
installFixedClock(new Date(nowText))
const { renderDemo } = await import('./renderDemo')
process.exit(await renderDemo(outDir, new Date(nowText)))
