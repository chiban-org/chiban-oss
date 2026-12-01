import { describe, expect, it } from 'vitest'
import { labelPin } from '@/test/packSuite/labelPin'
import { expectPin } from '@/test/packSuite/pins'
import { suiteCases } from '@/test/packSuite/suitePacks'

const RECORDS_TITLE: Readonly<Record<string, string>> = {
  nh: 'Right-to-Know requests',
  me: 'FOAA requests',
  xx: 'Open Records inquiries',
}

describe.each(suiteCases())('labels under %s', (id, suite) => {
  it('pins the pack words and the staff and portal strings built from them', async () => {
    const text = labelPin(suite.pack)
    expect(text).toContain(RECORDS_TITLE[suite.scenarios.packId])
    await expectPin(id, 'labels', text)
  })
})
