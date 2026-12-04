// A small Markdown renderer for blog posts. Everything the author types is
// HTML-escaped first, so a post can never inject markup or scripts; only the
// Markdown below becomes HTML, and links/images accept only http(s), mailto,
// site-relative and #anchor URLs.
//
// Supported: # headings, paragraphs, **bold**, *italic* / _italic_, `code`,
// ``` code blocks ```, [links](url), ![images](url), - / * lists, 1. lists,
// > quotes, --- rules.

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

/** The URL if it is safe to put in href/src, else null. Works on escaped text. */
function safeUrl(raw: string): string | null {
  const url = raw.trim()
  if (/^(https?:\/\/|mailto:|#)/i.test(url)) return url
  if (/^\/(?!\/)/.test(url)) return url // site-relative, but not protocol-relative "//host"
  return null
}

// Emphasis never starts on a digit or touches a word/"#" on its outside, so
// USSD codes like *928*330# or *928*330*1*3243# stay as typed.
const emphasis = (s: string) =>
  s
    .replace(/(^|[^*\w])\*\*(?![\s\d])([^*]+?)(?<!\s)\*\*(?![\w*#])/g, '$1<strong>$2</strong>')
    .replace(/(^|[^*\w])\*(?![\s\d*])([^*]+?)(?<!\s)\*(?![\w*#])/g, '$1<em>$2</em>')
    .replace(/(^|[^\w])_(?![\s_])([^_]+?)(?<!\s)_(?!\w)/g, '$1<em>$2</em>')

function inline(text: string): string {
  // Finished HTML (code spans, links, images) is set aside as placeholders so
  // later rules never rewrite inside it, e.g. "_" in a URL.
  const done: string[] = []
  const hold = (html: string) => `\u0000${done.push(html) - 1}\u0000`

  let out = text.replace(/`([^`]+)`/g, (_, code) => hold(`<code>${escapeHtml(code)}</code>`))
  out = escapeHtml(out)
  out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_m, alt, url) => {
    const src = safeUrl(url)
    return src ? hold(`<img src="${src}" alt="${alt}" loading="lazy" />`) : alt
  })
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, url) => {
    const href = safeUrl(url)
    if (!href) return label
    const external = /^https?:\/\//i.test(href)
    return hold(`<a href="${href}"${external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${emphasis(label)}</a>`)
  })
  out = emphasis(out)
  // Placeholders can nest (a code span inside a link label), so restore until none are left.
  while (/\u0000\d+\u0000/.test(out)) out = out.replace(/\u0000(\d+)\u0000/g, (_, i) => done[Number(i)])
  return out
}

export function renderMarkdown(source: string): string {
  const lines = String(source ?? '').replace(/\r\n?/g, '\n').split('\n')
  const html: string[] = []
  let paragraph: string[] = []

  const flush = () => {
    if (paragraph.length) html.push(`<p>${inline(paragraph.join(' '))}</p>`)
    paragraph = []
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]

    if (/^```/.test(line.trim())) {
      flush()
      const code: string[] = []
      while (++i < lines.length && !/^```/.test(lines[i].trim())) code.push(lines[i])
      html.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`)
      continue
    }
    if (!line.trim()) { flush(); continue }

    const heading = /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(line)
    if (heading) {
      flush()
      // The post title is the page's h1, so "#" and "##" both become h2.
      const level = Math.min(Math.max(heading[1].length, 2), 4)
      html.push(`<h${level}>${inline(heading[2])}</h${level}>`)
      continue
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); html.push('<hr />'); continue }

    if (/^\s*>/.test(line)) {
      flush()
      const quote: string[] = []
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) quote.push(lines[i].replace(/^\s*>\s?/, ''))
      i--
      const paras = quote.join('\n').split(/\n\s*\n/).map((p) => `<p>${inline(p.replace(/\n/g, ' '))}</p>`)
      html.push(`<blockquote>${paras.join('')}</blockquote>`)
      continue
    }

    const bullet = /^\s*[-*+]\s+/
    const numbered = /^\s*\d+[.)]\s+/
    if (bullet.test(line) || numbered.test(line)) {
      flush()
      const marker = bullet.test(line) ? bullet : numbered
      const items: string[] = []
      for (; i < lines.length; i++) {
        if (marker.test(lines[i])) items.push(lines[i].replace(marker, ''))
        else if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && items.length) items[items.length - 1] += ` ${lines[i].trim()}`
        else break
      }
      i--
      const tag = marker === bullet ? 'ul' : 'ol'
      html.push(`<${tag}>${items.map((it) => `<li>${inline(it)}</li>`).join('')}</${tag}>`)
      continue
    }

    paragraph.push(line.trim())
  }
  flush()
  return html.join('\n')
}

/**
 * Plain text of a Markdown post, for excerpts and reading time. With
 * `headings: false` heading lines are left out (excerpts read as prose).
 */
export function markdownToText(source: string, { headings = true }: { headings?: boolean } = {}): string {
  let text = String(source ?? '').replace(/\r\n?/g, '\n').replace(/```[\s\S]*?```/g, ' ')
  if (!headings) text = text.replace(/^\s{0,3}#{1,6}\s+.*$/gm, ' ')
  text = text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, '')
    .replace(/^\s*([-*_])(\s*\1){2,}\s*$/gm, ' ')
    .replace(/`([^`]+)`/g, '$1')
  // Unwrap emphasis with the same rules as the renderer, so *928*330# survives.
  text = emphasis(text).replace(/<\/?(strong|em)>/g, '')
  return text.replace(/\s+/g, ' ').trim()
}
