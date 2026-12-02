import { randomUUID } from 'node:crypto'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { abutterLists, files } from '@/db/schema'
import type { Recipient } from '@/features/abutters/resolution'
import type { RecipientRole } from '@/features/abutters/roles'
import { saveAnswer } from '@/features/determinations/answers'
import { attachDocument } from '@/features/documents/attach'
import { noticeStatus } from '@/features/notices/noticeStatus'
import { type ProofMethod, referenceRequired } from '@/features/notices/proofMethods'
import { recordProof } from '@/features/notices/proofs'
import { loadPack } from '@/features/packs/loadPack'
import type { BoardWorld } from '@/test/boardFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

export function recipient(index: number, roles: RecipientRole[] = ['abutter_owner']): Recipient {
  return {
    key: `r${index}`,
    roles,
    name: `Recipient ${index}`,
    mailingAddress: `${index} Heron Lane, Alder Pond NH 03999`,
    parcelIds: [],
    channelHint: 'mail',
    status: 'ok',
    provenance: [],
  } as unknown as Recipient
}

export async function issueListWithRecipients(
  db: Db,
  world: BoardWorld,
  applicationId: string,
  recipients: Recipient[],
  drawnOn = '2027-03-24',
): Promise<void> {
  await db.insert(abutterLists).values({
    applicationId,
    version: 1,
    status: 'issued',
    strategyKey: 'nh.abutters.adjacency_projection',
    strategyVersion: 1,
    resolverKey: 'nh.recipients.v1',
    resolverVersion: 1,
    drawnOn,
    layers: {},
    incomplete: { strategy: [], resolver: [] },
    issuedBy: world.staff.userId,
    issuedAt: new Date(`${drawnOn}T16:00:00Z`),
    snapshot: { recipients },
    snapshotSha256: 'fixture',
    createdBy: world.staff.userId,
  })
}

export async function recordDesProximity(
  db: Db,
  world: BoardWorld,
  applicationId: string,
  determination: 'within_500ft' | 'not_within' | 'not_applicable',
  determinedOn = '2027-03-01',
): Promise<void> {
  await db.transaction(async (tx) => {
    await saveAnswer(tx, {
      applicationId,
      determinationKey: 'nh.des_proximity',
      answer: determination,
      suggested: {},
      reason: 'fixture',
      determinedBy: world.staff.userId,
      determinedOn,
    })
  })
}

export async function proofDocument(
  db: Db,
  world: BoardWorld,
  applicationId: string,
): Promise<string> {
  const sha256 = randomUUID().replaceAll('-', '').padEnd(64, '0')
  await db.insert(files).values({
    sha256,
    sizeBytes: 10,
    contentType: 'application/pdf',
    storageKey: `blobs/${sha256}`,
  })
  const attached = await db.transaction((tx) =>
    attachDocument(
      tx,
      world.staff,
      {
        target: { kind: 'application', id: applicationId },
        title: 'Certificate of mailing',
        docKind: 'notice_proof',
        file: { sha256, filename: 'certificate.pdf', contentType: 'application/pdf' },
        audiences: ['reviewers'],
      },
      signal,
    ),
  )
  if (attached.documentId === '') throw new AppError(ErrorIds.DB_INVARIANT, 'no document')
  return attached.documentId
}

export const METHOD_FOR_CHANNEL: Record<string, ProofMethod> = {
  verified_mail: 'certificate_of_mailing',
  certified_mail: 'certified_mail',
  first_class_mail: 'first_class_mail',
  newspaper: 'newspaper_publication',
  public_posting: 'posting',
  bulletin_board: 'posting',
  website: 'website_posting',
  on_property_sign: 'sign_posting',
}

function methodFor(channel: string, requirementKeys: readonly string[]): ProofMethod | undefined {
  const narrowed = loadPack().rules.find(
    (r) =>
      r.kind === 'notice_requirement' &&
      requirementKeys.includes(r.key) &&
      r.proofMethods !== undefined,
  )
  if (narrowed?.kind === 'notice_requirement' && narrowed.proofMethods !== undefined) {
    return narrowed.proofMethods[0]
  }
  return METHOD_FOR_CHANNEL[channel]
}

export async function proveEverything(
  db: Db,
  world: BoardWorld,
  applicationId: string,
  setId: string,
  effectiveOn: CivilDate,
  now: Date,
  lastProofDb: Db = db,
): Promise<void> {
  const status = await noticeStatus(db, setId, signal)
  const channels = [...new Set(status.items.map((i) => i.channel))]
  for (const channel of channels) {
    const inChannel = status.items.filter((i) => i.channel === channel)
    const method = methodFor(
      channel,
      inChannel.map((i) => i.requirementKey),
    )
    if (method === undefined) throw new AppError(ErrorIds.DB_INVARIANT, `no method for ${channel}`)
    const proved = await recordProof(
      channel === channels.at(-1) ? lastProofDb : db,
      world.staff,
      {
        itemIds: status.items.filter((i) => i.channel === channel).map((i) => i.itemId),
        method,
        reference: referenceRequired(method) ? 'RR-0001' : null,
        effectiveOn,
        documentId: await proofDocument(db, world, applicationId),
      },
      signal,
      now,
    )
    if (!proved.ok)
      throw new AppError(ErrorIds.DB_INVARIANT, `proof ${channel}: ${JSON.stringify(proved.error)}`)
  }
}

export async function firstChannelProof(
  db: Db,
  world: BoardWorld,
  applicationId: string,
  setId: string,
): Promise<{ itemIds: string[]; method: ProofMethod; reference: string; documentId: string }> {
  const status = await noticeStatus(db, setId, signal)
  const channel = status.items[0]?.channel ?? ''
  const method = METHOD_FOR_CHANNEL[channel]
  if (method === undefined) throw new AppError(ErrorIds.DB_INVARIANT, `no method for ${channel}`)
  return {
    itemIds: status.items.filter((i) => i.channel === channel).map((i) => i.itemId),
    method,
    reference: 'RR-0001',
    documentId: await proofDocument(db, world, applicationId),
  }
}
