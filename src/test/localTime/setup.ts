import { appendFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, expect } from 'vitest'
import { LOCAL_TIME_TESTS_FILE, REPO_ROOT } from './listFile'
import { installLocalTimeProbe, localTimeCalls, resetLocalTimeCalls } from './probe'

installLocalTimeProbe()
resetLocalTimeCalls()

afterAll(() => {
  const testPath = expect.getState().testPath
  if (localTimeCalls().length === 0 || testPath === undefined) return
  appendFileSync(LOCAL_TIME_TESTS_FILE, `${path.relative(REPO_ROOT, testPath)}\n`)
})
