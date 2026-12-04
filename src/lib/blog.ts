import { markdownToText } from './markdown'

// Pure helpers shared by the blog server functions and pages.

export const BLOG_STATUSES = ['draft', 'published'] as const
export type BlogStatus = (typeof BLOG_STATUSES)[number]

export const BLOG_LIMITS = { title: 160, slug: 100, excerpt: 300, content: 100_000 } as const

/** "Hello, World! 2026" -> "hello-world-2026". */
export function slugify(input: string): string {
  return String(input ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, BLOG_LIMITS.slug)
    .replace(/-+$/g, '')
}

/** The excerpt to show: the author's, or the start of the post. */
export function excerptFor(excerpt: string | null | undefined, content: string, max = 180): string {
  const own = String(excerpt ?? '').trim()
  if (own) return own
  const text = markdownToText(content, { headings: false })
  if (text.length <= max) return text
  return `${text.slice(0, max).replace(/\s+\S*$/, '')}…`
}

/** Minutes to read at ~200 words a minute, at least 1. */
export function readingMinutes(content: string): number {
  const words = markdownToText(content).split(' ').filter(Boolean).length
  return Math.max(1, Math.round(words / 200))
}

export type BlogPostInput = {
  title: string
  slug: string
  excerpt: string | null
  content: string
  status: BlogStatus
}

/** Validates what the editor sent. Throws a message fit to show the admin. */
export function parseBlogPostInput(raw: Record<string, unknown>): BlogPostInput {
  const title = String(raw.title ?? '').trim()
  if (!title) throw new Error('Give the post a title.')
  if (title.length > BLOG_LIMITS.title) throw new Error(`Keep the title under ${BLOG_LIMITS.title} characters.`)

  const slug = slugify(String(raw.slug ?? '').trim() || title)
  if (!slug) throw new Error('The URL needs at least one letter or number.')

  const excerpt = String(raw.excerpt ?? '').trim()
  if (excerpt.length > BLOG_LIMITS.excerpt) throw new Error(`Keep the summary under ${BLOG_LIMITS.excerpt} characters.`)

  const content = String(raw.content ?? '')
  if (content.length > BLOG_LIMITS.content) throw new Error('The post is too long.')

  const status = (BLOG_STATUSES as readonly unknown[]).includes(raw.status) ? (raw.status as BlogStatus) : 'draft'
  if (status === 'published' && !content.trim()) throw new Error('Write some content before publishing.')

  return { title, slug, excerpt: excerpt || null, content, status }
}
