import { FLYER_FORMATS, TEMPLATE_PLACEHOLDERS, nomineeVoting, type FlyerFormat, type FlyerKind } from '#/lib/flyers'
import { USSD_SHORTCODE } from '#/lib/utils'

// What a flyer must show and which images it is built from. Pure (no I/O), so
// it is unit tested; the job turns it into a prompt (Claude, or the fallback
// below) and the exact strip (compose.ts).
//
// Flow: a 'template' is designed first (from the inspiration and brand kit,
// with placeholder slots for the nominee). Once the admin approves and locks
// it, nominee flyers recreate it with each nominee's details, and countdown
// flyers reuse its design system, so all of an event's flyers match.

export type BrandItem = { name: string; logoUrl?: string | null }

export type BriefInput = {
  kind: FlyerKind
  format: FlyerFormat
  event: { id: string; title: string }
  kit: { logoUrl?: string | null; theme?: string | null; colors?: string | null; sponsors?: BrandItem[]; organizers?: BrandItem[] } | null
  /** Nominee flyers. `category` is null for events without visible categories. */
  nominee?: { name: string; code: string; imageUrl?: string | null; category?: string | null; tagline?: string | null } | null
  /** Countdown flyers. */
  countdown?: { target: Date; label: string } | null
  /** Templates: the design to follow. */
  inspirationUrl?: string | null
  /** Nominee and countdown flyers: the event's approved, locked template. */
  template?: { url: string; format: FlyerFormat } | null
  /** True: we print the code/USSD/link ourselves, so the AI leaves a band free. */
  exactStrip: boolean
  notes?: string | null
  /** Printed site, e.g. "heravote.com"; `baseUrl` is the full origin for QR codes. */
  host: string
  baseUrl: string
}

export type Reference = { url: string; role: 'template' | 'style' | 'person' | 'logo'; label: string }

export type StripSpec = {
  qrUrl: string
  /** Big line, e.g. "NOMINEE CODE  A123" or "VOTE NOW". */
  title: string
  lines: string[]
}

export type FlyerBrief = {
  references: Reference[]
  /** Text the image model must reproduce letter for letter. */
  texts: string[]
  /** The facts, as Claude reads them. */
  facts: string
  /** Ready-to-use prompt when Claude is not available. */
  prompt: string
  strip: StripSpec | null
}

/** Logos the models get as images; any more are printed as names. */
export const MAX_LOGO_REFERENCES = 6
/** Share of the height kept clear for the exact strip. */
export const STRIP_SHARE = 0.17

const clean = (s: string | null | undefined, max = 160) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('')

export function formatFlyerDate(d: Date): string {
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Accra' })
}

export function buildFlyerBrief(input: BriefInput): FlyerBrief {
  const fmt = FLYER_FORMATS[input.format]
  const kit = input.kit ?? {}
  const title = clean(input.event.title)
  const theme = clean(kit.theme)
  const colors = clean(kit.colors, 120)
  const notes = clean(input.notes, 600)
  const base = input.baseUrl.replace(/\/+$/, '')
  const template = input.kind === 'template' ? null : input.template ?? null

  // Reference images, in the order every engine receives them.
  const references: Reference[] = []
  if (template) references.push({ url: template.url, role: 'template', label: 'the approved event template' })
  else if (input.inspirationUrl) references.push({ url: input.inspirationUrl, role: 'style', label: 'design inspiration' })
  if (input.kind === 'nominee' && input.nominee?.imageUrl) references.push({ url: input.nominee.imageUrl, role: 'person', label: `photo of ${clean(input.nominee.name)}` })
  const brands: (BrandItem & { as: string })[] = [
    ...(kit.logoUrl ? [{ name: title, logoUrl: kit.logoUrl, as: 'event logo' }] : []),
    ...(input.kind === 'countdown' ? (kit.organizers ?? []).map((o) => ({ ...o, as: 'organiser logo' })) : []),
    ...(input.kind === 'countdown' ? (kit.sponsors ?? []).map((s) => ({ ...s, as: 'sponsor logo' })) : []),
  ].filter((b) => clean(b.name) || b.logoUrl)
  const asNames: string[] = []
  for (const b of brands) {
    if (b.logoUrl && references.filter((r) => r.role === 'logo').length < MAX_LOGO_REFERENCES) {
      references.push({ url: b.logoUrl, role: 'logo', label: b.as === 'event logo' ? 'event logo' : `${b.as}: ${clean(b.name)}` })
    } else if (b.as !== 'event logo') {
      asNames.push(clean(b.name))
    }
  }
  const imageNo = (r: Reference) => references.indexOf(r) + 1
  const refLines = references.map((r) => `Image ${imageNo(r)}: ${r.label}`)
  const templateRef = references.find((r) => r.role === 'template')
  const person = references.find((r) => r.role === 'person')
  const logoRefs = references.filter((r) => r.role === 'logo')
  const eventLogo = logoRefs.find((r) => r.label === 'event logo')

  const texts: string[] = []
  const factLines: string[] = [`Event: ${title}`]
  if (theme) factLines.push(`Theme: ${theme}`)
  if (colors) factLines.push(`Brand colours: ${colors}`)
  let strip: StripSpec | null = null
  let subject: string

  if (input.kind === 'template') {
    const P = TEMPLATE_PLACEHOLDERS
    texts.push(`VOTE ${P.name}`, P.category, title)
    if (theme) texts.push(theme)
    factLines.push(`This is the event's master flyer template. "${P.name}" and "${P.category}" are placeholders that each nominee's flyer will replace.`)
    if (input.exactStrip) {
      strip = { qrUrl: `${base}/events/${input.event.id}`, title: `NOMINEE CODE  ${P.code}`, lines: [`Dial ${USSD_SHORTCODE.replace(/#$/, '')}*1*${P.code}#`, `or ${USSD_SHORTCODE} · ${input.host}/nominee/${P.code}`] }
    } else {
      texts.push(`NOMINEE CODE: ${P.code}`, `DIAL ${USSD_SHORTCODE.replace(/#$/, '')}*1*${P.code}#`, `VOTE ONLINE: ${input.host}/nominee/${P.code}`)
    }
    subject = [
      `This is the master template for every nominee's campaign flyer for ${title}: once approved, each nominee gets this exact design with their own photo and name, and countdown flyers reuse its look.`,
      `Include a clear portrait photo area holding a neutral grey placeholder silhouette (each nominee's photo replaces it).`,
      `Make "VOTE ${P.name}" the headline and "${P.category}" a smaller line: they are placeholder text slots, so give them clean, generous space for longer names.`,
      eventLogo ? `Place the event logo (Image ${imageNo(eventLogo)}) faithfully near the top; never redraw or recolour it.` : '',
      `Make it distinctive and premium, but simple enough to repeat identically for every nominee.`,
    ].filter(Boolean).join(' ')
  } else if (input.kind === 'nominee') {
    const n = input.nominee
    if (!n) throw new Error('Choose the nominee this flyer is for.')
    const name = clean(n.name)
    const category = clean(n.category)
    const vote = nomineeVoting(n.code, input.host)
    texts.push(`VOTE ${name.toUpperCase()}`)
    if (category) texts.push(category)
    texts.push(title)
    if (theme && template) texts.push(theme)
    factLines.push(`Nominee: ${name}`)
    if (category) factLines.push(`Category: ${category}`)
    if (clean(n.tagline)) factLines.push(`Nominee tagline (optional to use): ${clean(n.tagline)}`)
    factLines.push(`Nominee code: ${vote.code}`, `Vote by USSD: dial ${vote.dial} (or ${vote.shortcode} and enter code ${vote.code})`, `Vote online: ${vote.url}`)
    if (input.exactStrip) {
      strip = {
        qrUrl: `${base}/nominee/${encodeURIComponent(vote.code)}`,
        title: `NOMINEE CODE  ${vote.code}`,
        lines: [`Dial ${vote.dial}`, `or ${vote.shortcode} · ${vote.url}`],
      }
    } else {
      texts.push(`NOMINEE CODE: ${vote.code}`, `DIAL ${vote.dial}`, `VOTE ONLINE: ${vote.url}`)
    }
    const photoLine = person
      ? `keep their face, skin tone, hairstyle and likeness exactly as in the photo (no beautifying or changing ethnicity or age); cut them out cleanly and light them to suit the design`
      : ''
    if (templateRef) {
      const P = TEMPLATE_PLACEHOLDERS
      subject = [
        `Recreate Image ${imageNo(templateRef)}, the event's approved flyer template, as faithfully as possible: identical background, layout, colour palette, typography, frames, lighting and decorative elements. This flyer must look like part of the same series.`,
        `Change only the content: replace "VOTE ${P.name}" with "VOTE ${name.toUpperCase()}"; ${category ? `replace "${P.category}" with "${category}"` : `remove the "${P.category}" line and close the gap`}; ${person ? `replace the placeholder silhouette with the person in Image ${imageNo(person)} and ${photoLine}.` : `there is no photo, so fill the photo area with an elegant monogram of the initials "${initials(name)}" in the template's style; do not invent a person.`}`,
        template!.format !== input.format ? `Adapt the template's composition to this ${fmt.ratio} canvas without changing its look.` : '',
      ].filter(Boolean).join(' ')
    } else {
      subject = [
        `A campaign flyer asking the public to vote for nominee ${name}${category ? ` in the "${category}" category` : ''} of ${title}.`,
        person ? `The hero is the person in Image ${imageNo(person)}: ${photoLine}.` : `There is no photo of the nominee: build the design around bold typography of their name instead; do not invent a person.`,
        `Make "VOTE ${name.toUpperCase()}" the headline, with the name as the most prominent text.`,
      ].join(' ')
    }
  } else {
    const cd = input.countdown
    if (!cd) throw new Error('Choose the date this flyer counts down to.')
    const label = clean(cd.label, 40).toUpperCase()
    const when = formatFlyerDate(cd.target)
    texts.push(label, title, when)
    if (theme) texts.push(theme)
    factLines.push(`Countdown line: ${label}`, `Date: ${when}`)
    const sponsors = (kit.sponsors ?? []).map((s) => clean(s.name)).filter(Boolean)
    const organizers = (kit.organizers ?? []).map((o) => clean(o.name)).filter(Boolean)
    if (organizers.length) factLines.push(`Organised by: ${organizers.join(', ')}`)
    if (sponsors.length) factLines.push(`Sponsors: ${sponsors.join(', ')}`)
    if (asNames.length) texts.push(...asNames)
    if (input.exactStrip) {
      strip = { qrUrl: `${base}/events/${input.event.id}`, title: 'VOTE NOW', lines: [`Dial ${USSD_SHORTCODE}`, `or visit ${input.host}`] }
    } else {
      texts.push(`VOTE NOW: DIAL ${USSD_SHORTCODE} OR VISIT ${input.host.toUpperCase()}`)
    }
    subject = [
      templateRef
        ? `Use Image ${imageNo(templateRef)}, the event's approved flyer template, as the design system: the same background, colour palette, typography, frames, textures and decorative devices, so this flyer is clearly part of the same series. Leave out its nominee photo area and nominee text; this is a countdown flyer for ${title}${theme ? `, themed "${theme}"` : ''}.`
        : `A countdown flyer building excitement for ${title}${theme ? `, themed "${theme}"` : ''}.`,
      `Make "${label}" the dominant element (huge, celebratory numerals), with the date "${when}" clearly below it.`,
      logoRefs.length
        ? `Place the logos (${logoRefs.map((r) => `Image ${imageNo(r)}`).join(', ')}) faithfully: the event logo near the top, organiser and sponsor logos in a neat, evenly spaced row near the bottom${asNames.length ? `, plus these names as text: ${asNames.join(', ')}` : ''}. Never redraw, recolour or misspell a logo.`
        : asNames.length ? `Show the organisers and sponsors as a tidy text row near the bottom: ${asNames.join(', ')}.` : '',
    ].filter(Boolean).join(' ')
  }

  const style = references.find((r) => r.role === 'style')
  const prompt = [
    `Design a professional, print-quality ${fmt.ratio} portrait event flyer for social media (${fmt.label.toLowerCase()} format).`,
    refLines.length ? `Reference images: ${refLines.join('; ')}.` : '',
    subject,
    templateRef ? '' : style
      ? `Use Image ${imageNo(style)} as the main inspiration: match its layout, typography style, colour mood, lighting and graphic devices, but do not copy its words, people or logos.`
      : `Style: premium Ghanaian awards-night aesthetic, rich gradients, tasteful glow, clean modern sans-serif type.`,
    colors && !templateRef ? `Use the brand colours: ${colors}.` : '',
    `Keep all text, faces and logos well inside the edges (at least a 5% safe margin all round).`,
    `Reproduce these texts exactly, letter for letter, spelled as given: ${texts.map((t) => `"${t}"`).join(', ')}. Add no other words, no fake URLs, no phone numbers, no dates other than those given, and no watermark.`,
    strip ? `Keep the bottom ${Math.round(STRIP_SHARE * 100)}% of the canvas as a calm, dark, uncluttered band with no text or faces in it: voting details are added there afterwards.` : '',
    notes ? `Organiser's notes: ${notes}` : '',
  ].filter(Boolean).join('\n\n')

  return { references, texts, facts: [...factLines, ...(notes ? [`Organiser's notes: ${notes}`] : [])].join('\n'), prompt, strip }
}
