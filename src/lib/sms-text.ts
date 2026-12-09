// Plain SMS text. A message using only the GSM 03.38 alphabet fits 160
// characters per page; a single character outside it (emoji, curly quote,
// "₵", most accents) turns the whole message into Unicode at 70 per page, so
// it costs more and some phones show boxes. Every SMS the system sends goes
// through toPlainSms (see sendSmsMessage).

export const GSM_BASIC = new Set(
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà',
)
/** These count as two characters (an escape plus the character). */
export const GSM_EXTENDED = new Set('^{}\\[~]|€\f')

export const isGsm = (c: string) => GSM_BASIC.has(c) || GSM_EXTENDED.has(c)

// Look-alikes with a plain spelling. Longer keys first ("GH₵" before "₵").
const REPLACEMENTS: [RegExp, string][] = [
  [/GH[₵¢]\s?/g, 'GHS '],
  [/[₵¢]\s?/g, 'GHS '],
  [/[‘’‚‛′`´]/g, "'"],
  [/[“”„‟″«»]/g, '"'],
  [/[‐‑‒–—―−]/g, '-'],
  [/…/g, '...'],
  [/[•·●▪◦‣]/g, '-'],
  [/[→⇒➔➜]/g, '->'],
  [/[←⇐]/g, '<-'],
  [/×/g, 'x'],
  [/÷/g, '/'],
  [/©/g, '(c)'],
  [/®/g, '(R)'],
  [/™/g, 'TM'],
  [/½/g, '1/2'],
  [/¼/g, '1/4'],
  [/¾/g, '3/4'],
  [/№/g, 'No.'],
  [/\t/g, ' '],
  // Non-breaking, thin and other odd spaces.
  [/[\u00a0\u2000-\u200a\u202f\u205f\u3000]/g, ' '],
]

/**
 * The message in plain SMS characters: look-alikes swapped ("’" -> "'",
 * "₵" -> "GHS", "–" -> "-"), accents dropped where the plain alphabet lacks
 * them ("ê" -> "e"), and anything else (emoji, symbols) removed.
 */
export function toPlainSms(text: string): string {
  let s = String(text ?? '')
  for (const [re, to] of REPLACEMENTS) s = s.replace(re, to)
  let out = ''
  for (const c of s) {
    if (isGsm(c)) { out += c; continue }
    // "ê" -> "e" + combining mark: keep the base letter when it's plain.
    const base = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    if (base && [...base].every(isGsm)) out += base
    // Otherwise (emoji, joiners, variation selectors, other scripts) drop it.
  }
  return out
    // Removed characters can leave double spaces behind.
    .replace(/ {2,}/g, ' ')
    .replace(/[ ]+\n/g, '\n')
    .replace(/\n[ ]+/g, '\n')
    .trim()
}
