import path from 'node:path'

export const REPO_ROOT = process.cwd()

export const LOCAL_TIME_TESTS_FILE = path.join(REPO_ROOT, '.cache', 'local-time-tests.txt')

export function testFilesFromList(text: string): string[] {
  const files = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
  return [...new Set(files)].sort()
}
