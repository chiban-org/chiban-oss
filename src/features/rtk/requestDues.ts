import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx } from '@/db/client'
import type { ClockRow } from '@/features/clocks/adjustClock'
import type { SubjectDue } from '@/features/clocks/subjectDue'
import { subjectDueOfClock } from '@/features/clocks/subjectDueOfClock'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { requestRef } from '@/features/rtk/recordsMove'
import { TIME_STATEMENT_EVENT } from '@/features/rtk/recordsMoveEffects'
import type { CivilDate } from '@/types/civilDate'

export interface RequestDues {
  responseDue: SubjectDue | null
  responseTargetDue: CivilDate | null
  statedDue: SubjectDue | null
  runningDue: CivilDate | null
  runningIsStated: boolean
}

const RUNNING: readonly string[] = ['running', 'overdue']

function dueOfClock(clock: ClockRow): SubjectDue {
  const rule = ruleByKey(loadPack(), clock.ruleKey, clock.ruleVersion)
  if (rule.kind !== 'clock') {
    throw new AppError(ErrorIds.RTK_INVARIANT, 'A records request clock names no clock rule', {
      ruleKey: clock.ruleKey,
    })
  }
  return subjectDueOfClock(clock, rule)
}

function byStart(a: ClockRow, b: ClockRow): number {
  return (a.startedByEventSeq ?? 0) - (b.startedByEventSeq ?? 0)
}

function responseClock(all: readonly ClockRow[]): ClockRow | undefined {
  const responses = all.filter((c) => c.startEvent !== TIME_STATEMENT_EVENT)
  return responses.find((c) => c.currentDue !== null) ?? responses[0]
}

export async function requestDues(db: DbOrTx, requestId: string): Promise<RequestDues> {
  const all = [...(await clocksForCase(db, requestRef(requestId)))].sort(byStart)
  const dated = all.filter((c) => c.currentDue !== null)
  const response = responseClock(all)
  if (response === undefined) {
    throw new AppError(ErrorIds.RTK_INVARIANT, 'A records request has no response clock', {
      requestId,
    })
  }
  const stated = dated.filter((c) => c.startEvent === TIME_STATEMENT_EVENT).at(-1) ?? null
  const running = [response, ...(stated === null ? [] : [stated])]
    .filter((c) => RUNNING.includes(c.status))
    .at(-1)
  return {
    responseDue: response.currentDue === null ? null : dueOfClock(response),
    responseTargetDue: (response.targetDue as CivilDate | null) ?? null,
    statedDue: stated === null ? null : dueOfClock(stated),
    runningDue: (running?.currentDue as CivilDate | null | undefined) ?? null,
    runningIsStated: running !== undefined && running === stated,
  }
}
