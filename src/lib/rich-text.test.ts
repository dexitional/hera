import { describe, expect, it } from 'vitest'
import { cleanRichText, emailRichText, isRichText, richTextToPlain } from './rich-text'

describe('isRichText', () => {
  it('tells editor HTML from older plain-text campaigns', () => {
    expect(isRichText('<p>Hello</p>')).toBe(true)
    expect(isRichText('<h2>Hi</h2><p>x</p>')).toBe(true)
    expect(isRichText('Hello <b>there</b>')).toBe(false)
    expect(isRichText('Plain text\n\nSecond paragraph')).toBe(false)
  })
})

describe('cleanRichText', () => {
  it('keeps the editor formatting', () => {
    const html = '<p><strong>Bold</strong> <em>it</em> <u>u</u> <s>s</s> <a href="https://heravote.com">link</a></p><ul><li><p>a</p></li></ul>'
    expect(cleanRichText(html)).toBe(html)
  })
  it('drops scripts, handlers, styles and unsafe links', () => {
    const out = cleanRichText('<p onclick="x()" style="color:red">Hi<script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">bad</a><a href="//evil.com">pr</a></p><iframe src="https://x"></iframe>')
    expect(out).toBe('<p>Hi<a>bad</a><a>pr</a></p>')
  })
  it('maps pasted headings onto the two the editor has', () => {
    expect(cleanRichText('<h1>A</h1><h4>B</h4>')).toBe('<h2>A</h2><h3>B</h3>')
  })
  it('keeps empty paragraphs as blank lines', () => {
    expect(cleanRichText('<p>a</p><p></p><p>b</p>')).toBe('<p>a</p><p><br /></p><p>b</p>')
  })
})

describe('emailRichText', () => {
  it('adds inline styles for email clients', () => {
    const out = emailRichText('<p>Hi <a href="https://heravote.com">here</a></p><ul><li><p>one</p></li></ul>', '#6d28d9')
    expect(out).toMatch(/^<p style="margin:0 0 14px;/)
    expect(out).toContain('<a style="color:#6d28d9; text-decoration:underline;" href="https://heravote.com">here</a>')
    expect(out).toMatch(/<ul style="[^"]+"><li style="[^"]+"><p style="margin:0;/)
  })
  it('never lets user styles or attributes through', () => {
    expect(emailRichText('<p style="position:fixed" class="x">a</p>', '#000')).not.toMatch(/fixed|class=/)
  })
})

describe('richTextToPlain', () => {
  it('turns paragraphs, headings and line breaks into lines', () => {
    expect(richTextToPlain('<h2>Big news</h2><p>Line one<br>line two</p><p>Next</p>')).toBe('Big news\nLine one\nline two\nNext')
  })
  it('keeps one blank line where the admin left an empty paragraph', () => {
    expect(richTextToPlain('<p>a</p><p></p><p></p><p>b</p>')).toBe('a\n\nb')
  })
  it('writes links so they still work in an SMS', () => {
    expect(richTextToPlain('<p>Visit <a href="https://heravote.com">our site</a> or <a href="https://heravote.com">https://heravote.com</a></p>'))
      .toBe('Visit our site (https://heravote.com) or https://heravote.com')
    expect(richTextToPlain('<p><a href="mailto:hi@heravote.com">hi@heravote.com</a></p>')).toBe('hi@heravote.com')
    expect(richTextToPlain('<p><a href="https://x.com/?a=1&amp;b=2">go</a></p>')).toBe('go (https://x.com/?a=1&b=2)')
  })
  it('bullets and numbers lists', () => {
    expect(richTextToPlain('<ul><li><p>one</p></li><li><p>two</p></li></ul><ol><li><p>first</p></li><li><p>second</p></li></ol>'))
      .toBe('- one\n- two\n1. first\n2. second')
  })
  it('drops formatting and decodes entities', () => {
    expect(richTextToPlain('<p><strong>Free</strong> &amp; <em>easy</em> &lt;3 it&#39;s</p>')).toBe("Free & easy <3 it's")
  })
  it('leaves older plain-text bodies alone', () => {
    expect(richTextToPlain('Hello\n\nWorld ')).toBe('Hello\n\nWorld')
  })
  it('is empty for an empty editor', () => {
    expect(richTextToPlain('<p></p>')).toBe('')
  })
})
