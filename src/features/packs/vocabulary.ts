import { boardType, packBoardTypes } from '@/features/boards/boardFunctions'
import {
  functionBoardArticleIn,
  functionBoardWordIn,
  type UniqueFunction,
} from '@/features/boards/boardWords'
import { activePack } from '@/features/packs/registry'
import type { BoardType, LabelForms } from '@/features/packs/schema'

export function recordsLaw(): string {
  return activePack().labels.recordsLaw
}

export function recordsRequestForms(): LabelForms {
  return activePack().labels.recordsRequest
}

export function recordsRequest(): string {
  return recordsRequestForms().singular
}

export function recordsRequests(): string {
  return recordsRequestForms().plural
}

export function acknowledgementEnabled(): boolean {
  return activePack().recordsRequests.acknowledgement
}

export function governingBody(): string {
  return activePack().labels.governingBody
}

export function rehearingWords(): { noun: string; capitalised: string; article: 'a' | 'an' } {
  return activePack().labels.rehearing
}

export function boardLabel(kind: string): string {
  return boardType(kind).label
}

export function boardShort(kind: string): string {
  return boardType(kind).shortLabel
}

export function boardAbbrev(kind: string): string {
  return boardType(kind).abbreviation
}

function ofFunction(fn: UniqueFunction, pick: (type: BoardType) => string): string {
  return functionBoardWordIn(packBoardTypes(), fn, pick)
}

export function functionBoardLabel(fn: UniqueFunction): string {
  return ofFunction(fn, (t) => t.label)
}

export function legislativeBoardShort(): string {
  return (
    packBoardTypes().find((t) => t.function === 'legislative')?.shortLabel ?? 'Legislative body'
  )
}

export function functionBoardShort(fn: UniqueFunction): string {
  return ofFunction(fn, (t) => t.shortLabel)
}

export function functionBoardArticle(fn: UniqueFunction): 'a' | 'an' {
  return functionBoardArticleIn(packBoardTypes(), fn)
}

export function functionBoardAbbrev(fn: UniqueFunction): string {
  return ofFunction(fn, (t) => t.abbreviation)
}

export interface Vocabulary {
  recordsLaw: string
  recordsRequest: string
  governingBody: string
  appealsBoardLabel: string
  planningBoardLabel: string
  boardLabel: Readonly<Record<string, string>>
  boardShort: Readonly<Record<string, string>>
  boardAbbrev: Readonly<Record<string, string>>
}

function byBoard(pick: (type: BoardType) => string): Record<string, string> {
  return Object.fromEntries(packBoardTypes().map((type) => [type.key, pick(type)]))
}

export function packVocabulary(): Vocabulary {
  return {
    recordsLaw: recordsLaw(),
    recordsRequest: recordsRequest(),
    governingBody: governingBody(),
    appealsBoardLabel: functionBoardLabel('appeals'),
    planningBoardLabel: functionBoardLabel('planning'),
    boardLabel: byBoard((t) => t.label),
    boardShort: byBoard((t) => t.shortLabel),
    boardAbbrev: byBoard((t) => t.abbreviation),
  }
}
