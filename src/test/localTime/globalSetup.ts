import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { LOCAL_TIME_TESTS_FILE } from './listFile'

export default function setup(): void {
  mkdirSync(path.dirname(LOCAL_TIME_TESTS_FILE), { recursive: true })
  writeFileSync(LOCAL_TIME_TESTS_FILE, '')
}
