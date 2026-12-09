// The campaign message is written in a rich-text editor (HTML). The same text
// goes out by email (cleaned, with inline styles email clients understand) and
// by SMS (plain text). Shared by the composer's previews and the server, so
// what the admin sees is what is sent.
import sanitizeHtml from 'sanitize-html'

/** Editor output starts with a block tag; older campaigns stored plain text. */
export const isRichText = (body: string) => /^\s*<(p|h[1-6]|ul|ol|blockquote)[\s>]/i.test(body)

const ALLOWED_TAGS = ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'a', 'ul', 'ol', 'li', 'h2', 'h3', 'blockquote']

/** Only the formatting the editor offers; links only to http(s) and mailto. */
export function cleanRichText(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: { a: ['href'] },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowProtocolRelative: false,
    // h1 from a paste becomes the editor's larger heading.
    transformTags: { h1: 'h2', h4: 'h3', h5: 'h3', h6: 'h3' },
  })
    .replace(/<p>\s*<\/p>/g, '<p><br /></p>')
    .trim()
}

const FONT = 'font-family:Arial, Helvetica, sans-serif;'
const TEXT = `${FONT} font-size:15px; line-height:1.6; color:#18181b;`

/** Cleaned HTML with inline styles, since many email clients drop <style>. */
export function emailRichText(html: string, linkColor: string): string {
  const style: Record<string, string> = {
    p: `margin:0 0 14px; ${TEXT}`,
    h2: `margin:20px 0 10px; ${FONT} font-size:19px; font-weight:bold; line-height:1.3; color:#18181b;`,
    h3: `margin:18px 0 8px; ${FONT} font-size:16px; font-weight:bold; line-height:1.3; color:#18181b;`,
    ul: `margin:0 0 14px; padding-left:22px; list-style-type:disc; ${TEXT}`,
    ol: `margin:0 0 14px; padding-left:22px; list-style-type:decimal; ${TEXT}`,
    li: `margin:0 0 6px; display:list-item; ${TEXT}`,
    blockquote: `margin:0 0 14px; padding:4px 0 4px 14px; border-left:3px solid ${linkColor}; color:#52525b;`,
  }
  return cleanRichText(html)
    // List items wrap their text in <p>: no gap there, so bullets sit tight.
    .replace(/<li><p>/g, `<li><p style="margin:0; ${TEXT}">`)
    .replace(/<(p|h2|h3|ul|ol|li|blockquote)>/g, (_m, tag: string) => `<${tag} style="${style[tag]}">`)
    .replace(/<a href="/g, `<a style="color:${linkColor}; text-decoration:underline;" href="`)
}

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'" }

/**
 * Plain text for SMS (and the email preheader): one line per paragraph,
 * "- " for list items, and links as "text (url)" when the text isn't the url.
 */
export function richTextToPlain(body: string): string {
  if (!isRichText(body)) return body.replace(/\r\n/g, '\n').trim()
  return cleanRichText(body)
    .replace(/<a href="([^"]+)">([\s\S]*?)<\/a>/g, (_m, href: string, label: string) => {
      const text = label.replace(/<[^>]+>/g, '').trim()
      const url = href.replace(/&amp;/g, '&')
      const bare = url.replace(/^mailto:/, '')
      return !text || text === url || text === bare ? bare : `${text} (${bare})`
    })
    .replace(/<li>\s*<p>/g, '<li>')
    .replace(/<\/p>\s*<\/li>/g, '</li>')
    .replace(/<ol>([\s\S]*?)<\/ol>/g, (_m, inner: string) => {
      let i = 0
      return inner.replace(/<li>/g, () => `<li>${++i}. `)
    })
    .replace(/<li>(?!\d+\. )/g, '<li>- ')
    .replace(/<br\s*\/?>/g, '\n')
    .replace(/<\/(p|h2|h3|li|blockquote)>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#39|nbsp|amp|lt|gt|quot|apos);/g, (_m, e: string) => ENTITIES[e])
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter((l, i, all) => l || (i > 0 && all[i - 1]))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const escapeHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Plain text (an SMS, an older plain email) as editor content: one paragraph per line. */
export function plainToRichText(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').trim().split('\n')
  if (!lines.join('').trim()) return ''
  return lines.map((l) => (l.trim() ? `<p>${escapeHtml(l)}</p>` : '<p></p>')).join('')
}
