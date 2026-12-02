import type { CitationStatus, FinalNoticeMethod, FinalOrderKind } from '@/db/schema'
import type { CitationServiceMethod } from '@/features/packs/schema'

export const CITATION_STATUS_LABELS: Readonly<Record<CitationStatus, string>> = {
  issued: 'Issued, waiting for payment or a hearing request',
  paid: 'Paid',
  hearing_requested: 'Hearing requested',
  final_order: 'Final order entered',
  withdrawn: 'Withdrawn',
}

export const FINAL_ORDER_KIND_LABELS: Readonly<Record<FinalOrderKind, string>> = {
  default_no_response: 'Final by default: no payment or hearing request in time',
  default_no_appearance: 'Final by default: the person did not appear at the hearing',
  hearing_upheld: 'Upheld at the hearing',
  hearing_dismissed: 'Dismissed at the hearing',
}

export const CITATION_SERVICE_METHOD_LABELS: Readonly<Record<CitationServiceMethod, string>> = {
  personal: 'Handed to the person cited',
  adult_on_premises: 'Left with an adult on the premises',
  first_class_mail: 'First-class mail',
  posting: 'Posted on the premises',
}

export const FINAL_NOTICE_METHOD_LABELS: Readonly<Record<FinalNoticeMethod, string>> = {
  first_class_mail: 'First-class mail',
  certified_mail: 'Certified mail, return receipt requested',
  personal_delivery: 'Personal delivery',
  left_at_residence:
    "Left at the person's home with a resident 18 or older who was told what it says",
}
