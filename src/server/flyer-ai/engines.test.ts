import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const create = vi.fn()
vi.mock('@google/genai', () => ({ GoogleGenAI: class { interactions = { create } } }))

const { renderFlyer, FlyerEngineError } = await import('./engines')

const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#fff' } }).png().toBuffer()
const refs = [
  { url: 'https://cdn.test/insp.webp', role: 'style' as const, label: 'design inspiration' },
  { url: 'https://cdn.test/ama.webp', role: 'person' as const, label: 'photo of Ama' },
]
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('image engines', () => {
  beforeEach(() => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test')
    vi.stubEnv('GEMINI_API_KEY', 'g-test')
    vi.stubEnv('HIGGSFIELD_API_KEY_ID', 'kid')
    vi.stubEnv('HIGGSFIELD_API_KEY_SECRET', 'ksecret')
  })
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers(); create.mockReset() })

  it('OpenAI: sends references as image URLs to the edits endpoint at an exact 4:5 size', async () => {
    const fetchMock = vi.fn(async () => json({ data: [{ b64_json: png.toString('base64') }] }))
    vi.stubGlobal('fetch', fetchMock)
    const out = await renderFlyer('openai', { prompt: 'P', references: refs, format: 'post', idempotencyKey: 'f1' })
    expect(out.model).toBe('gpt-image-2.5-sunburst')
    expect(out.image.equals(png)).toBe(true)
    const [url, init] = fetchMock.mock.calls[0] as any
    expect(url).toBe('https://api.openai.com/v1/images/edits')
    expect(init.headers.Authorization).toBe('Bearer sk-test')
    expect(JSON.parse(init.body)).toEqual({
      model: 'gpt-image-2.5-sunburst', prompt: 'P', size: '1280x1600', quality: 'high', output_format: 'png', n: 1,
      images: [{ image_url: 'https://cdn.test/insp.webp' }, { image_url: 'https://cdn.test/ama.webp' }],
    })
  })

  it('OpenAI: uses generations without references, standard sizes for other models, and explains key errors', async () => {
    vi.stubEnv('OPENAI_IMAGE_MODEL', 'gpt-image-2.6-sunburst')
    const fetchMock = vi.fn(async () => json({ data: [{ b64_json: png.toString('base64') }] }))
    vi.stubGlobal('fetch', fetchMock)
    await renderFlyer('openai', { prompt: 'P', references: [], format: 'story', idempotencyKey: 'f1' })
    const [url, init] = fetchMock.mock.calls[0] as any
    expect(url).toBe('https://api.openai.com/v1/images/generations')
    expect(JSON.parse(init.body)).toMatchObject({ size: '1024x1536' })
    expect(JSON.parse(init.body).images).toBeUndefined()

    vi.stubGlobal('fetch', vi.fn(async () => json({ error: { message: 'bad key' } }, 401)))
    await expect(renderFlyer('openai', { prompt: 'P', references: [], format: 'post', idempotencyKey: 'f1' })).rejects.toThrow(/rejected the API key/)
  })

  it('Gemini: sends base64 references then the prompt, with the aspect ratio', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } })))
    create.mockResolvedValue({ output_image: { data: png.toString('base64') } })
    const out = await renderFlyer('gemini', { prompt: 'P', references: refs, format: 'story', idempotencyKey: 'f1' })
    expect(out.model).toBe('gemini-3-pro-image')
    const args = create.mock.calls[0][0]
    expect(args.model).toBe('gemini-3-pro-image')
    expect(args.input.map((i: any) => i.type)).toEqual(['image', 'image', 'text'])
    expect(args.input[0].mime_type).toBe('image/png')
    expect(args.input[2]).toEqual({ type: 'text', text: 'P' })
    expect(args.response_format).toEqual({ type: 'image', mime_type: 'image/png', aspect_ratio: '9:16', image_size: '2K' })

    create.mockResolvedValue({})
    await expect(renderFlyer('gemini', { prompt: 'P', references: [], format: 'post', idempotencyKey: 'f1' })).rejects.toBeInstanceOf(FlyerEngineError)
  })

  it('Higgsfield: submits with an idempotency key, polls the status URL and downloads the image', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn(async (url: string) => {
      if (url === 'https://api.higgsfield.ai/marketing-studio/image/sunburst') return json({ status: 'queued', request_id: 'r1', status_url: 'https://api.higgsfield.ai/requests/r1/status' })
      if (url.endsWith('/status')) return fetchMock.mock.calls.filter((c) => String(c[0]).endsWith('/status')).length < 2
        ? json({ status: 'in_progress' })
        : json({ status: 'completed', images: [{ url: 'https://cdn.higgsfield.test/out.png' }] })
      return new Response(new Uint8Array(png))
    })
    vi.stubGlobal('fetch', fetchMock)
    const pending = renderFlyer('higgsfield', { prompt: 'P', references: refs, format: 'post', idempotencyKey: 'flyer-123' })
    await vi.advanceTimersByTimeAsync(10_000)
    const out = await pending
    expect(out.image.equals(png)).toBe(true)
    const [, init] = fetchMock.mock.calls[0] as any
    expect(init.headers.Authorization).toBe('Key kid:ksecret')
    expect(init.headers['Idempotency-Key']).toBe('flyer-123')
    expect(JSON.parse(init.body)).toEqual({ prompt: 'P', image_urls: refs.map((r) => r.url), aspect_ratio: '3:4', resolution: '2k', quality: 'high' })
    expect(fetchMock.mock.calls.at(-1)![0]).toBe('https://cdn.higgsfield.test/out.png')
  })

  it('Higgsfield: reports content refusals plainly', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.endsWith('/status') ? json({ status: 'nsfw' }) : json({ request_id: 'r2' }))))
    const pending = renderFlyer('higgsfield', { prompt: 'P', references: [], format: 'square', idempotencyKey: 'f2' })
    const check = expect(pending).rejects.toThrow(/declined this design/)
    await vi.advanceTimersByTimeAsync(5_000)
    await check
  })
})
