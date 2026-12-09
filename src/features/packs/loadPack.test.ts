import { describe, expect, it } from 'vitest'
import { ErrorIds } from '@/constants/errorIds'
import { loadPack } from '@/features/packs/loadPack'
import { packById, withPackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'

const MALFORMED: [string, Record<string, unknown>, string][] = [
  [
    'counting',
    { counting: { ...XX_PACK.counting, rollForward: { scope: 'sometimes', citation: 'x' } } },
    'counting.rollForward.scope',
  ],
  [
    'labels',
    {
      labels: {
        ...XX_PACK.labels,
        recordsRequest: { ...XX_PACK.labels.recordsRequest, article: 'the' },
      },
    },
    'labels.recordsRequest.article',
  ],
  [
    'portal',
    { portal: { ...XX_PACK.portal, officeClassifications: [7] } },
    'portal.officeClassifications.0',
  ],
  [
    'parcelIdFormats',
    { parcelIdFormats: [{ ...XX_PACK.parcelIdFormats[0], width: null }] },
    'parcelIdFormats.0',
  ],
  [
    'spatial',
    { spatial: { projectedSrid: 'NAD83', label: 'Vellmora grid' } },
    'spatial.projectedSrid',
  ],
]

describe('loadPack', () => {
  it.each(['nh', 'me', 'ky'])('loads the %s pack', (id) => {
    withPackForTest(packById(id), () => expect(loadPack().id).toBe(id))
  })

  it.each(
    MALFORMED,
  )('fails at load on a malformed %s value, naming the field', (_part, o, field) => {
    withPackForTest(XX_PACK, () => expect(loadPack().id).toBe('xx'))
    const broken = { ...XX_PACK, ...o }
    withPackForTest(broken, () => {
      expect(() => loadPack()).toThrowError(
        expect.objectContaining({
          id: ErrorIds.PACK_INVALID,
          context: { issues: [expect.stringContaining(field)] },
        }),
      )
    })
  })

  it('reports issues from every malformed part together', () => {
    const broken = { ...XX_PACK, ...MALFORMED[0]?.[1], ...MALFORMED[2]?.[1] }
    withPackForTest(broken, () => {
      expect(() => loadPack()).toThrowError(
        expect.objectContaining({
          context: {
            issues: [
              expect.stringContaining('counting.rollForward.scope'),
              expect.stringContaining('portal.officeClassifications.0'),
            ],
          },
        }),
      )
    })
  })
})
