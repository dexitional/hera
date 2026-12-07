import { FLYER_ENGINES, FLYER_ENGINE_KEYS, type FlyerEngine } from '#/lib/flyers'

// Which AI services are switched on, from environment variables. Server only.
//
//   ANTHROPIC_API_KEY        Claude: writes each design brief and proofreads
//                            the finished flyer (optional but recommended)
//   OPENAI_API_KEY           ChatGPT Images     (OPENAI_IMAGE_MODEL)
//   GEMINI_API_KEY           Nano Banana Pro    (GEMINI_IMAGE_MODEL)
//   HIGGSFIELD_API_KEY_ID +  Higgsfield         (HIGGSFIELD_IMAGE_MODEL, the
//   HIGGSFIELD_API_KEY_SECRET                    endpoint path)
//   FLYER_DAILY_LIMIT        flyers per event per day for tenant admins (30)

const env = (k: string) => process.env[k]?.trim() || undefined

export const engineModel = (engine: FlyerEngine): string => {
  switch (engine) {
    case 'openai': return env('OPENAI_IMAGE_MODEL') ?? 'gpt-image-2.5-sunburst'
    case 'gemini': return env('GEMINI_IMAGE_MODEL') ?? 'gemini-3-pro-image'
    case 'higgsfield': return env('HIGGSFIELD_IMAGE_MODEL') ?? 'marketing-studio/image/sunburst'
  }
}

export function engineAvailable(engine: FlyerEngine): boolean {
  switch (engine) {
    case 'openai': return Boolean(env('OPENAI_API_KEY'))
    case 'gemini': return Boolean(env('GEMINI_API_KEY') ?? env('GOOGLE_API_KEY'))
    case 'higgsfield': return Boolean(env('HIGGSFIELD_API_KEY_ID') && env('HIGGSFIELD_API_KEY_SECRET'))
  }
}

export const claudeAvailable = () => Boolean(env('ANTHROPIC_API_KEY') ?? env('ANTHROPIC_AUTH_TOKEN'))
export const CLAUDE_MODEL = 'claude-opus-5-5'

export const flyerDailyLimit = () => Math.max(1, Number(env('FLYER_DAILY_LIMIT')) || 30)

export function engineStatus() {
  return FLYER_ENGINE_KEYS.map((id) => ({ id, ...FLYER_ENGINES[id], model: engineModel(id), available: engineAvailable(id) }))
}

export const ENV_HELP = {
  claude: 'ANTHROPIC_API_KEY',
  openai: 'OPENAI_API_KEY',
  gemini: 'GEMINI_API_KEY',
  higgsfield: 'HIGGSFIELD_API_KEY_ID and HIGGSFIELD_API_KEY_SECRET',
} as const
