import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { labelPin } from '@/test/packSuite/labelPin'
import { RECORDS_TITLE } from '@/test/packSuite/packExpectations'
import { requiredPackEntry } from '@/test/packSuite/perPack'
import { expectPin } from '@/test/packSuite/pins'
import { suiteCases } from '@/test/packSuite/suitePacks'

describe.each(suiteCases())('labels under %s', (id, suite) => {
  it('pins the pack words and the staff and portal strings built from them', async () => {
    const text = labelPin(suite.pack)
    expect(text).toContain(requiredPackEntry(RECORDS_TITLE, suite.scenarios.packId))
    await expectPin(id, 'labels', text)
  })
})

describe('the labels pin after the legacy event list emptied (Option A)', () => {
  const pinOf = (id: string) =>
    readFileSync(new URL(`./pins/${id}/labels.txt`, import.meta.url), 'utf8').split('\n')

  it('drops the unemitted map amendment events and lists the states nh declares', () => {
    const nh = pinOf('nh')
    expect(nh).not.toContain('start event | Recommendation made')
    expect(nh).toContain('state | Under investigation')
    expect(nh).toContain('state | Ready to issue')
  })

  it('keeps the recommendation event kentucky declares', () =>
    expect(pinOf('ky')).toContain('start event | Recommendation made'))
})
