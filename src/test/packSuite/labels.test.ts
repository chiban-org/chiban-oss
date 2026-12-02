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
