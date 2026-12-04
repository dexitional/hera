import { useMemo } from 'react'
import { renderMarkdown } from '#/lib/markdown'
import { cn } from '#/lib/utils'

/**
 * A blog post's Markdown as styled article text. Safe to render: the
 * renderer escapes all HTML the author typed (see src/lib/markdown.ts).
 */
export default function BlogProse({ content, className }: { content: string; className?: string }) {
  const html = useMemo(() => renderMarkdown(content), [content])
  return (
    <div
      className={cn(
        'prose prose-invert max-w-none prose-lg',
        'prose-headings:font-extrabold prose-headings:tracking-tight prose-headings:text-white',
        'prose-p:text-zinc-300 prose-li:text-zinc-300 prose-strong:text-white',
        'prose-a:text-purple-400 prose-a:no-underline hover:prose-a:underline',
        'prose-blockquote:border-l-purple-500 prose-blockquote:text-zinc-200 prose-blockquote:font-normal prose-blockquote:not-italic',
        // No typographic quote marks added around quotes or code.
        '[&_blockquote_p]:before:content-none [&_blockquote_p]:after:content-none',
        'prose-img:rounded-2xl prose-img:mx-auto prose-hr:border-white/10',
        'prose-code:rounded prose-code:bg-white/10 prose-code:px-1.5 prose-code:py-0.5 prose-code:font-normal prose-code:before:content-none prose-code:after:content-none',
        'prose-pre:bg-black/40 prose-pre:border prose-pre:border-white/10',
        className,
      )}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
