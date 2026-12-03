import { describe, expect, it } from 'vitest'
import {
  boardBehaviour,
  boardTypeFor,
  functionOfBoard,
  isPackBoardKind,
} from '@/features/boards/boardFunctions'
import { boardDecidesApplications } from '@/features/boards/townBoards'
import { packById, withPackForTest } from '@/features/packs/registry'
import { PackManifestSchema } from '@/features/packs/schema'
import { functionBoardAbbrev } from '@/features/packs/vocabulary'
import { signerRoleLabels } from '@/features/town/signerRoleLabels'
import { XX_PACK } from '@/test/packs/xx'
import { XX_WITH_CODE_BOARD } from '@/test/packs/xx/citation'

function pick(b: ReturnType<typeof boardBehaviour>) {
  return {
    decidesApplications: b.decidesApplications,
    holdsHearings: b.holdsHearings,
    hasFilingLead: b.hasFilingLead,
    uniquePerTown: b.uniquePerTown,
  }
}

describe('board functions', () => {
  it.each(['nh', 'me'])('gives %s boards the behaviour they have today', (id) =>
    withPackForTest(packById(id), () => {
      expect(pick(boardBehaviour('planning_board'))).toEqual({
        decidesApplications: true,
        holdsHearings: true,
        hasFilingLead: true,
        uniquePerTown: true,
      })
      expect(pick(boardBehaviour('zba'))).toEqual({
        decidesApplications: true,
        holdsHearings: true,
        hasFilingLead: false,
        uniquePerTown: true,
      })
      for (const kind of ['historic_district_commission', 'conservation_commission', 'other']) {
        expect(pick(boardBehaviour(kind))).toEqual({
          decidesApplications: false,
          holdsHearings: false,
          hasFilingLead: false,
          uniquePerTown: false,
        })
      }
    }))

  it('names boards by function from the pack', () => {
    withPackForTest(packById('nh'), () => expect(functionBoardAbbrev('appeals')).toBe('ZBA'))
    withPackForTest(packById('me'), () => expect(functionBoardAbbrev('appeals')).toBe('BOA'))
    withPackForTest(XX_PACK, () => expect(boardTypeFor('planning')).toBe('land_board'))
  })

  it('reads functions and declared keys from the active pack', () =>
    withPackForTest(XX_PACK, () => {
      expect(functionOfBoard('review_panel')).toBe('appeals')
      expect(isPackBoardKind('review_panel')).toBe(true)
      expect(isPackBoardKind('zba')).toBe(false)
      expect(() => boardBehaviour('zba')).toThrow()
    }))

  it('keeps the signer role labels', () =>
    withPackForTest(packById('nh'), () => {
      expect(signerRoleLabels().zba_chair).toBe('Zoning Board of Adjustment chair')
      expect(signerRoleLabels().planning_board_chair).toBe('Planning Board chair')
    }))

  it('refuses a classification decided by an undeclared board type', () => {
    const data = packById('nh').manifest
    const classifications = data.classifications.map((c) =>
      c.key === 'nh.zba_variance' ? { ...c, boardKind: 'zoning_board' } : c,
    )
    expect(
      PackManifestSchema.safeParse({ ...data, classifications }).error?.issues.map(
        (i) => i.message,
      ),
    ).toContain(
      'classification nh.zba_variance boardKind zoning_board is not a declared board type',
    )
  })

  it('refuses a classification decided by an advisory board type', () => {
    const data = XX_PACK.manifest
    const classifications = data.classifications.map((c) =>
      c.key === 'xx.board_variance' ? { ...c, boardKind: 'tree_council' } : c,
    )
    expect(
      PackManifestSchema.safeParse({ ...data, classifications }).error?.issues.map(
        (i) => i.message,
      ),
    ).toContain(
      'classification xx.board_variance names board tree_council, which does not decide applications',
    )
  })
  it('gives the enforcement function its behaviour', () =>
    withPackForTest(XX_WITH_CODE_BOARD, () => {
      expect(boardBehaviour('code_board')).toMatchObject({
        decidesApplications: false,
        holdsHearings: false,
        uniquePerTown: true,
        hearsAppeals: false,
        holdsCitationHearings: true,
      })
      expect(boardBehaviour('land_board').holdsCitationHearings).toBe(false)
      expect(boardDecidesApplications('code_board')).toBe(false)
    }))

  it('refuses a classification decided by an enforcement board type', () => {
    const data = XX_WITH_CODE_BOARD.manifest
    const classifications = data.classifications.map((c) =>
      c.key === 'xx.board_variance' ? { ...c, boardKind: 'code_board' } : c,
    )
    expect(
      PackManifestSchema.safeParse({ ...data, classifications }).error?.issues.map(
        (i) => i.message,
      ),
    ).toContain(
      'classification xx.board_variance names board code_board, which does not decide applications',
    )
  })
})
