import { describe, expect, it } from 'vitest'
import { markdownToText, renderMarkdown } from './markdown'
import { excerptFor, parseBlogPostInput, readingMinutes, slugify } from './blog'

describe('renderMarkdown', () => {
  it('renders the supported blocks', () => {
    const html = renderMarkdown('# Title\n\nHello **bold** and *italic* and `x<y`.\n\n- one\n- two\n\n1. first\n2. second\n\n> quoted\n\n---\n\n```\n<b>raw</b>\n```')
    expect(html).toContain('<h2>Title</h2>')
    expect(html).toContain('<p>Hello <strong>bold</strong> and <em>italic</em> and <code>x&lt;y</code>.</p>')
    expect(html).toContain('<ul><li>one</li><li>two</li></ul>')
    expect(html).toContain('<ol><li>first</li><li>second</li></ol>')
    expect(html).toContain('<blockquote><p>quoted</p></blockquote>')
    expect(html).toContain('<hr />')
    expect(html).toContain('<pre><code>&lt;b&gt;raw&lt;/b&gt;</code></pre>')
  })

  it('makes links and images, opening external links in a new tab', () => {
    expect(renderMarkdown('[Vote](/events) [Site](https://heravote.com)')).toBe(
      '<p><a href="/events">Vote</a> <a href="https://heravote.com" target="_blank" rel="noopener noreferrer">Site</a></p>',
    )
    expect(renderMarkdown('![Crowd](https://cdn.example.com/a.webp)')).toBe(
      '<p><img src="https://cdn.example.com/a.webp" alt="Crowd" loading="lazy" /></p>',
    )
  })

  it('leaves underscores and asterisks in URLs alone', () => {
    expect(renderMarkdown('[**My** file](https://a.com/my_file_name*x*) and _this_')).toBe(
      '<p><a href="https://a.com/my_file_name*x*" target="_blank" rel="noopener noreferrer"><strong>My</strong> file</a> and <em>this</em></p>',
    )
  })

  it('keeps USSD codes as typed', () => {
    expect(renderMarkdown('Dial *928*330# or *928*330*1*3243# now, **then** *wait*.')).toBe(
      '<p>Dial *928*330# or *928*330*1*3243# now, <strong>then</strong> <em>wait</em>.</p>',
    )
    expect(renderMarkdown('1. Dial *928*330#')).toBe('<ol><li>Dial *928*330#</li></ol>')
  })

  it('never lets the author inject HTML or script URLs', () => {
    const html = renderMarkdown('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[x](javascript:alert(1)) [y](//evil.com) ![z](data:text/html,hi)\n\n[q](https://a.com/"onmouseover="alert(1))')
    expect(html).not.toMatch(/<script|<img src=x|javascript:|href="\/\/|data:text/)
    expect(html).not.toMatch(/"\s*onmouseover=/)
    expect(html).toContain('&lt;script&gt;')
  })
})

describe('blog helpers', () => {
  it('slugifies titles', () => {
    expect(slugify('Hello, World! 2026')).toBe('hello-world-2026')
    expect(slugify('  Café & Awards  ')).toBe('cafe-and-awards')
    expect(slugify('!!!')).toBe('')
  })

  it('derives excerpts and reading time from the content', () => {
    expect(excerptFor('  Own summary ', 'ignored')).toBe('Own summary')
    expect(excerptFor('', '## Heading\n\nSome **bold** [link](/x) text.')).toBe('Some bold link text.')
    expect(excerptFor('', 'Dial *928*330# then *wait*.\n\n1. Step `one`')).toBe('Dial *928*330# then wait. Step one')
    expect(excerptFor(null, 'word '.repeat(100), 20)).toBe('word word word word…')
    expect(readingMinutes('word '.repeat(1000))).toBe(5)
    expect(readingMinutes('')).toBe(1)
    expect(markdownToText('![img](/a.png) > quote')).toBe('quote')
  })

  it('validates editor input', () => {
    expect(parseBlogPostInput({ title: ' My Post ', content: 'Hi', status: 'published' })).toEqual({
      title: 'My Post', slug: 'my-post', excerpt: null, content: 'Hi', status: 'published',
    })
    expect(parseBlogPostInput({ title: 'T', slug: 'Custom URL!', status: 'weird' })).toMatchObject({ slug: 'custom-url', status: 'draft' })
    expect(() => parseBlogPostInput({ title: '' })).toThrow(/title/)
    expect(() => parseBlogPostInput({ title: 'T', content: ' ', status: 'published' })).toThrow(/content/)
  })
})
