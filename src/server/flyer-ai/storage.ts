import { DeleteObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { BUCKET_NAME, s3Client } from '#/lib/s3'

// Where AI flyers live in the bucket. Deletes only ever touch keys under the
// flyer studio's own prefixes, one exact key at a time.

export const AI_FLYER_PREFIX = 'ai-flyers/'
export const INSPIRATION_PREFIX = 'flyer-inspirations/'

const publicBase = () => String(process.env.R2_PUBLIC_DOMAIN ?? '').replace(/\/+$/, '')

export async function uploadFlyerImage(image: Buffer, eventId: string): Promise<string> {
  const key = `${AI_FLYER_PREFIX}${eventId}/${crypto.randomUUID()}.jpg`
  await s3Client.send(new PutObjectCommand({
    Bucket: BUCKET_NAME,
    Key: key,
    Body: image,
    ContentType: 'image/jpeg',
    CacheControl: 'public, max-age=31536000, immutable',
  }))
  return `${publicBase()}/${key}`
}

/** The bucket key of one of our public URLs, if it is under `prefix`. */
export function keyFromUrl(url: string | null | undefined, prefix: string): string | null {
  const base = publicBase()
  if (!url || !base || !url.startsWith(`${base}/`)) return null
  const key = url.slice(base.length + 1)
  return key.startsWith(prefix) && !key.includes('..') ? key : null
}

/** Deletes one object (best effort). Callers check nothing else uses it first. */
export async function deleteStudioObject(url: string | null | undefined, prefix: string): Promise<void> {
  const key = keyFromUrl(url, prefix)
  if (!key) return
  try {
    await s3Client.send(new DeleteObjectCommand({ Bucket: BUCKET_NAME, Key: key }))
  } catch (err: any) {
    console.error('[FLYERS] could not delete', key, err?.message)
  }
}
