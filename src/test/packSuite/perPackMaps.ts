import { APPEAL_FILING_CASES } from '@/test/packSuite/appealCases'
import { CERTIFICATION_PLANS } from '@/test/packSuite/certificationCases'
import { ENFORCEMENT_APPEAL_CASES } from '@/test/packSuite/enforcementAppealCases'
import { HOLIDAY_PROBES } from '@/test/packSuite/holidayProbes'
import { INTAKE_BRANCHES } from '@/test/packSuite/intakeBranchCases'
import { LOCAL_OPTIONS } from '@/test/packSuite/localOptionsCases'
import { MAP_AMENDMENT_PLANS } from '@/test/packSuite/mapAmendmentCases'
import { OPERATION_OF_LAW_PLANS } from '@/test/packSuite/operationOfLawCases'
import {
  DECISION_MUST_SHOW,
  DUE_DATE_MUST_SHOW,
  ENFORCEMENT_MUST_SHOW,
  NOTICE_ACTIVITY,
  PENDING_COPY,
  RECORDS_MUST_SHOW,
  RECORDS_TITLE,
  RUN_OUT_MUST_SHOW,
} from '@/test/packSuite/packExpectations'
import { PENDING_SCENARIOS } from '@/test/packSuite/pendingScenarios'
import type { PerPack } from '@/test/packSuite/perPack'
import { RESOLVED_NOTICE_CASES } from '@/test/packSuite/resolvedNoticeCases'

export const PER_PACK_MAPS: readonly PerPack<unknown>[] = [
  APPEAL_FILING_CASES,
  CERTIFICATION_PLANS,
  ENFORCEMENT_APPEAL_CASES,
  HOLIDAY_PROBES,
  INTAKE_BRANCHES,
  LOCAL_OPTIONS,
  MAP_AMENDMENT_PLANS,
  OPERATION_OF_LAW_PLANS,
  RESOLVED_NOTICE_CASES,
  RECORDS_TITLE,
  PENDING_COPY,
  DUE_DATE_MUST_SHOW,
  DECISION_MUST_SHOW,
  RUN_OUT_MUST_SHOW,
  ENFORCEMENT_MUST_SHOW,
  RECORDS_MUST_SHOW,
  NOTICE_ACTIVITY,
  PENDING_SCENARIOS,
]
