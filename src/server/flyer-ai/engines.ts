import sharp from 'sharp'
import { GoogleGenAI } from '@google/genai'
import { FLYER_FORMATS, FLYER_ENGINES, type FlyerEngine, type FlyerFormat } from '#/lib/flyers'
import { engineModel } from './config'
import type { Reference } from './brief'

// The image models. Each takes the prompt plus the reference images (in the
// brief's order, so "Image 1" means the same picture everywhere) and returns
// the raw image; compose.ts finishes it.

export type RenderInput = { prompt: string; references: Reference[]; format: FlyerFormat; idempotencyKey: string }
export type RenderResult = { image: Buffer; model: string }

/** A failure worth showing to the admin as is. */
export class FlyerEngineError extends Error {}

const RENDER_TIMEOUT_MS = 5 * 60 * 1000
const MAX_REFERENCE_BYTES = 15 * 1024 * 1024

async function providerError(engine: FlyerEngine, res: Response): Promise<FlyerEngineError> {
  let detail = ''
  try {
    const body: any = await res.json()
    detail = body?.error?.message ?? body?.detail ?? body?.message ?? ''
    if (typeof detail !== 'string') detail = JSON.stringify(detail)
  } catch { /* not JSON */ }
  const who = FLYER_ENGINES[engine].label
  if (res.status === 401 || res.status === 403) return new FlyerEngineError(`${who} rejected the API key. A super admin needs to check it.`)
  if (res.status === 429) return new FlyerEngineError(`${who} is busy or out of credit right now. Try again in a few minutes, or pick another AI.`)
  if (res.status === 400 && /safety|moderation|policy/i.test(detail)) return new FlyerEngineError(`${who} declined this design (content rules). Try a different photo or inspiration.`)
  return new FlyerEngineError(`${who} couldn't make this flyer (${res.status}${detail ? `: ${detail.slice(0, 200)}` : ''}).`)
}

/** Downloads a reference image as PNG (logos keep their transparency). */
export async function fetchReference(url: string): Promise<{ data: string; mime: 'image/png' }> {
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) })
  if (!res.ok) throw new FlyerEngineError(`Couldn't load a reference image (${res.status}). It may have been deleted.`)
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length > MAX_REFERENCE_BYTES) throw new FlyerEngineError('A reference image is too large.')
  const png = await sharp(buf).resize(1536, 1536, { fit: 'inside', withoutEnlargement: true }).png().toBuffer()
  return { data: png.toString('base64'), mime: 'image/png' }
}

async function download(url: string): Promise<Buffer> {
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) })
  if (!res.ok) throw new FlyerEngineError(`Couldn't download the finished image (${res.status}).`)
  return Buffer.from(await res.arrayBuffer())
}

// --- OpenAI (ChatGPT Images) -------------------------------------------------

// gpt-image-2 and 2.5 take any WIDTHxHEIGHT (multiples of 16); others take the standard three.
const flexibleSizes = (model: string) => /^gpt-image-2(?:$|-\d{4}|\.5-)/.test(model)
const OPENAI_SIZES: Record<FlyerFormat, [string, string]> = {
  post: ['1280x1600', '1024x1536'],
  story: ['1152x2048', '1024x1536'],
  square: ['1536x1536', '1024x1024'],
}

async function renderOpenAI({ prompt, references, format }: RenderInput): Promise<RenderResult> {
  const model = engineModel('openai')
  const size = OPENAI_SIZES[format][flexibleSizes(model) ? 0 : 1]
  const edit = references.length > 0
  // OPENAI_BASE_URL: optional, e.g. a proxy or a local mock for testing.
  const base = (process.env.OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1').replace(/\/+$/, '')
  const res = await fetch(`${base}/images/${edit ? 'edits' : 'generations'}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      prompt,
      size,
      quality: 'high',
      output_format: 'png',
      n: 1,
      ...(edit && { images: references.map((r) => ({ image_url: r.url })) }),
    }),
    signal: AbortSignal.timeout(RENDER_TIMEOUT_MS),
  })
  if (!res.ok) throw await providerError('openai', res)
  const body: any = await res.json()
  const b64 = body?.data?.[0]?.b64_json
  if (!b64) throw new FlyerEngineError('ChatGPT Images returned no picture. Try again.')
  return { image: Buffer.from(b64, 'base64'), model }
}

// --- Google (Nano Banana / Gemini image models) ------------------------------

async function renderGemini({ prompt, references, format }: RenderInput): Promise<RenderResult> {
  const model = engineModel('gemini')
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY })
  const images = await Promise.all(references.map((r) => fetchReference(r.url)))
  let interaction
  try {
    interaction = await ai.interactions.create({
      model,
      input: [
        ...images.map((img) => ({ type: 'image' as const, mime_type: img.mime, data: img.data })),
        { type: 'text' as const, text: prompt },
      ],
      response_format: { type: 'image', mime_type: 'image/png', aspect_ratio: FLYER_FORMATS[format].ratio, image_size: '2K' },
    })
  } catch (err: any) {
    const status = Number(err?.status ?? err?.code)
    const msg = String(err?.message ?? '')
    if (status === 401 || status === 403 || /api key/i.test(msg)) throw new FlyerEngineError('Nano Banana Pro rejected the API key. A super admin needs to check it.')
    if (status === 429) throw new FlyerEngineError('Nano Banana Pro is busy or out of quota right now. Try again in a few minutes, or pick another AI.')
    throw new FlyerEngineError(`Nano Banana Pro couldn't make this flyer${msg ? ` (${msg.slice(0, 200)})` : ''}.`)
  }
  const data = (interaction as any)?.output_image?.data
  if (!data) throw new FlyerEngineError('Nano Banana Pro returned no picture (it may have declined the design). Try a different photo or inspiration.')
  return { image: Buffer.from(data, 'base64'), model }
}

// --- Higgsfield ----------------------------------------------------------------

// Marketing Studio has no 4:5; 3:4 is closest and compose.ts fits it.
const HIGGSFIELD_RATIOS: Record<FlyerFormat, string> = { post: '3:4', story: '9:16', square: '1:1' }
const HIGGSFIELD_BASE = 'https://api.higgsfield.ai'
const POLL_EVERY_MS = 4000

async function renderHiggsfield({ prompt, references, format, idempotencyKey }: RenderInput): Promise<RenderResult> {
  const model = engineModel('higgsfield')
  const headers = {
    Authorization: `Key ${process.env.HIGGSFIELD_API_KEY_ID}:${process.env.HIGGSFIELD_API_KEY_SECRET}`,
    'Content-Type': 'application/json',
  }
  const submit = await fetch(`${HIGGSFIELD_BASE}/${model.replace(/^\/+/, '')}`, {
    method: 'POST',
    headers: { ...headers, 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({
      prompt: prompt.slice(0, 5000),
      image_urls: references.map((r) => r.url),
      aspect_ratio: HIGGSFIELD_RATIOS[format],
      resolution: '2k',
      quality: 'high',
    }),
    signal: AbortSignal.timeout(60_000),
  })
  if (!submit.ok) throw await providerError('higgsfield', submit)
  const queued: any = await submit.json()
  const statusUrl: string = queued?.status_url ?? (queued?.request_id ? `${HIGGSFIELD_BASE}/requests/${queued.request_id}/status` : '')
  if (!statusUrl) throw new FlyerEngineError('Higgsfield did not accept the job. Try again.')

  const deadline = Date.now() + RENDER_TIMEOUT_MS + 3 * 60 * 1000
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, POLL_EVERY_MS))
    const res = await fetch(statusUrl, { headers, signal: AbortSignal.timeout(30_000) })
    if (!res.ok) {
      if (res.status >= 500 || res.status === 429) continue
      throw await providerError('higgsfield', res)
    }
    const body: any = await res.json()
    switch (body?.status) {
      case 'completed': {
        const url = body?.images?.[0]?.url
        if (!url) throw new FlyerEngineError('Higgsfield finished but returned no picture. Try again.')
        return { image: await download(url), model }
      }
      case 'nsfw': throw new FlyerEngineError('Higgsfield declined this design (content rules). Try a different photo or inspiration.')
      case 'failed': throw new FlyerEngineError('Higgsfield could not make this flyer. Try again, or pick another AI.')
      case 'canceled': throw new FlyerEngineError('The Higgsfield job was cancelled.')
    }
  }
  throw new FlyerEngineError('Higgsfield took too long. Try again, or pick another AI.')
}

export function renderFlyer(engine: FlyerEngine, input: RenderInput): Promise<RenderResult> {
  switch (engine) {
    case 'openai': return renderOpenAI(input)
    case 'gemini': return renderGemini(input)
    case 'higgsfield': return renderHiggsfield(input)
  }
}
