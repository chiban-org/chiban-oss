import { z } from 'zod'
import { isPackBoardKind } from '@/features/boards/boardFunctions'
import { inputField, recordId, requiredText } from '@/features/input/schemas'
import { err, ok } from '@/types/result'

const NAME_MAX = 120

const packBoardKind = inputField((raw) => {
  const value = typeof raw === 'string' ? raw.trim() : ''
  return isPackBoardKind(value) ? ok(value) : err('Choose a kind of board.')
})

export const ADD_BOARD_FORM = z.object({
  name: requiredText('the board name', { max: NAME_MAX }),
  shortName: requiredText('the short name', { max: NAME_MAX }),
  kind: packBoardKind,
})

export const RENAME_BOARD_FORM = z.object({
  boardId: recordId('a board'),
  name: requiredText('the board name', { max: NAME_MAX }),
  shortName: requiredText('the short name', { max: NAME_MAX }),
})

export const ARCHIVE_BOARD_FORM = z.object({ boardId: recordId('a board') })
