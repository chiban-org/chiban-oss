import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { compareTrees, isExpectedChange } from './compare'

function tree(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'upgrade-check-'))
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel)
    mkdirSync(path.dirname(full), { recursive: true })
    writeFileSync(full, content)
  }
  return dir
}

const PACK_BEFORE = 'id | nh\nversion | 0.10.0\nhash | aaa\n'
const PACK_AFTER = 'id | nh\nversion | 0.11.0\nhash | bbb\n'

describe('compareTrees', () => {
  it('lists only files whose text differs, by relative path', () => {
    const before = tree({ 'a.txt': 'same\n', 'apps/b.txt': 'old\n', 'gone.txt': 'x\n' })
    const after = tree({ 'a.txt': 'same\n', 'apps/b.txt': 'new\n', 'added.txt': 'y\n' })
    expect(compareTrees(before, after)).toEqual([
      { path: 'added.txt', before: null, after: 'y\n' },
      { path: 'apps/b.txt', before: 'old\n', after: 'new\n' },
      { path: 'gone.txt', before: 'x\n', after: null },
    ])
  })
})

describe('isExpectedChange', () => {
  it('expects the pack version and hash to change', () => {
    expect(isExpectedChange({ path: 'pack.txt', before: PACK_BEFORE, after: PACK_AFTER })).toBe(
      true,
    )
  })

  it('does not expect the pack id to change', () => {
    const after = PACK_AFTER.replace('id | nh', 'id | me')
    expect(isExpectedChange({ path: 'pack.txt', before: PACK_BEFORE, after })).toBe(false)
  })

  it('does not expect any other file to change', () => {
    expect(isExpectedChange({ path: 'applications/A-1.txt', before: 'a\n', after: 'b\n' })).toBe(
      false,
    )
  })

  it('does not expect a pack file to appear or vanish', () => {
    expect(isExpectedChange({ path: 'pack.txt', before: null, after: PACK_AFTER })).toBe(false)
  })
})
