import { getObjectStore } from '@/features/storage/objectStore'

const signal = AbortSignal.timeout(600_000)
const store = getObjectStore()
if (await store.bucketExists(signal)) {
  for (const key of await store.list('', signal)) await store.delete(key, signal)
  await store.deleteBucket(signal)
}
console.warn(`bucket ${store.bucket} removed`)
