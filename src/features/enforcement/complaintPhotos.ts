import type { Tx } from '@/db/client'
import { attachDocument } from '@/features/documents/attach'
import type { DocumentActor } from '@/features/documents/types'
import { storeGeneratedBytes } from '@/features/files/ingest'
import type { ObjectStore } from '@/features/storage/objectStore'

export interface CleanPhoto {
  bytes: Uint8Array
  type: 'image/jpeg' | 'image/png'
}

export interface StoredPhoto {
  sha256: string
  contentType: string
}

const EXTENSIONS: Readonly<Record<string, string>> = { 'image/jpeg': 'jpg', 'image/png': 'png' }

export async function storeComplaintPhotos(
  tx: Tx,
  store: ObjectStore,
  photos: readonly CleanPhoto[],
  signal: AbortSignal,
): Promise<StoredPhoto[]> {
  const stored: StoredPhoto[] = []
  for (const photo of photos) {
    const { sha256 } = await storeGeneratedBytes(tx, store, photo.bytes, photo.type, signal)
    stored.push({ sha256, contentType: photo.type })
  }
  return stored
}

export async function attachStoredComplaintPhotos(
  tx: Tx,
  input: { caseId: string; photos: readonly StoredPhoto[]; actor: DocumentActor },
  signal: AbortSignal,
): Promise<void> {
  for (const [index, photo] of input.photos.entries()) {
    const extension = EXTENSIONS[photo.contentType] ?? 'jpg'
    await attachDocument(
      tx,
      input.actor,
      {
        target: { kind: 'enforcement_case', id: input.caseId },
        title: `Complaint photo ${index + 1}`,
        docKind: 'enforcement_photo',
        file: {
          sha256: photo.sha256,
          filename: `photo-${index + 1}.${extension}`,
          contentType: photo.contentType,
        },
      },
      signal,
    )
  }
}

export async function attachComplaintPhotos(
  tx: Tx,
  store: ObjectStore,
  input: { caseId: string; photos: CleanPhoto[]; actor: DocumentActor },
  signal: AbortSignal,
): Promise<void> {
  const photos = await storeComplaintPhotos(tx, store, input.photos, signal)
  await attachStoredComplaintPhotos(
    tx,
    { caseId: input.caseId, photos, actor: input.actor },
    signal,
  )
}
