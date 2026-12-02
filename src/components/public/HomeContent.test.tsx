import { describe, expect, it } from 'vitest'
import { packById, withPackForTest } from '@/features/packs/registry'
import { XX_PACK } from '@/test/packs/xx'
import { meetingsTaskText } from './HomeContent'

describe('meetingsTaskText', () => {
  it('names the meetings task from the fictional pack board types', () =>
    withPackForTest(XX_PACK, () => {
      expect(meetingsTaskText()).toBe(
        'Upcoming Land Board and Review Panel meetings, their agendas, minutes, and decisions.',
      )
    }))

  it('keeps the NH meetings wording', () =>
    withPackForTest(packById('nh'), () => {
      expect(meetingsTaskText()).toBe(
        'Upcoming Planning Board and Zoning Board meetings, their agendas, minutes, and decisions.',
      )
    }))
})
