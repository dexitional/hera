import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import * as z from 'zod/v4'
import { FLYER_ENGINES, FLYER_FORMATS, type FlyerEngine, type FlyerFormat, type FlyerKind, type FlyerProof } from '#/lib/flyers'
import { CLAUDE_MODEL } from './config'
import type { FlyerBrief } from './brief'

// Claude is the art director: it looks at the inspiration, the nominee's
// photo and the logos, and writes the brief the image model follows. After
// rendering it proofreads the flyer against the exact texts.
//
// Both are best-effort: on any failure the job falls back to the brief's own
// prompt, or skips the proofread, rather than failing the flyer.

let client: Anthropic | null = null
const anthropic = () => (client ??= new Anthropic())

// Server-side fallbacks: if a request is declined by a safety classifier, the
// API retries it on a fallback model within the same call.
const FALLBACK: { betas: Anthropic.Beta.AnthropicBeta[]; fallbacks: 'default' } = { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }

const ART_DIRECTOR = `You are the senior art director at Heravote, a Ghanaian platform for award shows, pageants and reality-show voting. Organisers use you to make campaign flyers that look like they came from a top design studio, and that voters can act on.

You write one prompt for an AI image model. The model receives the same reference images you see, in the same order, so refer to them only as "Image 1", "Image 2" and so on.

Write the prompt as plain prose paragraphs a designer would follow:
- Composition and hierarchy: where every element sits, what is biggest, how the eye travels.
- Typography: style, weight, case, effects (for example metallic, glow, outline), never a font brand name.
- Colour palette (with hex codes), lighting, background and graphic devices.
- If there is a design inspiration, describe its look concretely (layout, type treatment, colour mood, textures, devices) and say to follow it, but never to copy its words, people or logos.
- If there is a person, say to keep their face, skin tone, hairstyle and likeness exactly as in their photo.
- If there are logos, say exactly where each goes and that it must be reproduced faithfully, never redrawn.

Every event's flyers are a series built on one approved template:
- When you are designing the template itself, design a strong, repeatable master layout with a placeholder photo area and the placeholder text slots exactly as given; every nominee's flyer will copy it.
- When an approved event template is among the images, the new flyer must be recreated from it: describe its background, layout, palette, typography and devices precisely and say to keep them identical, changing only the content you are told to change. Do not restyle it or add new elements.

Text rules, which matter most: every required text must appear exactly as given, inside double quotes, spelled letter for letter. Add no other words, no URLs, no phone numbers, no dates, no prices, no hashtags and no watermark. If the facts say a band at the bottom is kept clear, keep that instruction.

Keep the prompt under 3,500 characters.`

const KIND_TEXT: Record<FlyerKind, string> = {
  template: "the event's master template for all nominee flyers (with placeholder slots)",
  nominee: "an individual nominee's campaign flyer, made from the approved event template",
  countdown: "an event countdown flyer, in the style of the approved event template",
}

const Direction = z.object({
  prompt: z.string().describe('The full prompt for the image model.'),
  concept: z.string().describe('One short sentence describing the design idea, for the organiser.'),
})

function referenceBlocks(brief: FlyerBrief): Anthropic.Beta.BetaContentBlockParam[] {
  return brief.references.flatMap((r, i) => [
    { type: 'text' as const, text: `Image ${i + 1}: ${r.label}` },
    { type: 'image' as const, source: { type: 'url' as const, url: r.url } },
  ])
}

export async function directFlyer(o: { brief: FlyerBrief; engine: FlyerEngine; kind: FlyerKind; format: FlyerFormat }): Promise<{ prompt: string; concept: string } | null> {
  const fmt = FLYER_FORMATS[o.format]
  const res = await anthropic().beta.messages.parse({
    model: CLAUDE_MODEL,
    max_tokens: 16000,
    ...FALLBACK,
    output_config: { effort: 'medium', format: betaZodOutputFormat(Direction) },
    system: ART_DIRECTOR,
    messages: [{
      role: 'user',
      content: [
        ...referenceBlocks(o.brief),
        {
          type: 'text',
          text: [
            `Image model: ${FLYER_ENGINES[o.engine].label} by ${FLYER_ENGINES[o.engine].maker}.`,
            `Flyer: ${KIND_TEXT[o.kind]}, ${fmt.ratio} portrait (${fmt.hint}).`,
            `Facts:\n${o.brief.facts}`,
            `Required texts (exactly these, nothing else): ${o.brief.texts.map((t) => `"${t}"`).join(', ')}`,
            `A basic prompt to improve on:\n${o.brief.prompt}`,
          ].join('\n\n'),
        },
      ],
    }],
  })
  if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens') return null
  const out = res.parsed_output
  if (!out?.prompt?.trim()) return null
  return { prompt: out.prompt.trim().slice(0, 4800), concept: out.concept.trim().slice(0, 300) }
}

const Proof = z.object({
  checks: z.array(z.object({
    text: z.string().describe('The required text, as given.'),
    found: z.boolean().describe('True if it appears on the flyer exactly (capitalisation may differ).'),
    seen: z.string().describe('What is actually written there if it differs or is garbled, otherwise an empty string.'),
  })),
  issues: z.array(z.string()).describe('Other problems a voter would notice, in plain words. Empty if none.'),
})


export async function proofreadFlyer(image: Buffer, texts: string[]): Promise<FlyerProof | null> {
  const res = await anthropic().beta.messages.parse({
    model: CLAUDE_MODEL,
    max_tokens: 8000,
    ...FALLBACK,
    output_config: { effort: 'low', format: betaZodOutputFormat(Proof) },
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image.toString('base64') } },
        {
          type: 'text',
          text: `Proofread this event flyer before it is posted. For each required text, say whether it appears exactly:\n${texts.map((t) => `- "${t}"`).join('\n')}\n\nThen list other problems a voter would notice: misspelt or garbled words, invented phone numbers, URLs or dates, distorted faces or hands, cut-off or warped logos. Ignore the voting strip with the QR code at the bottom if there is one; it is added by us and is correct.`,
        },
      ],
    }],
  })
  if (res.stop_reason === 'refusal' || !res.parsed_output) return null
  const { checks, issues } = res.parsed_output
  return { ok: checks.every((c) => c.found) && issues.length === 0, checks, issues: issues.slice(0, 8) }
}
