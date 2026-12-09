import { useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Bold, Eye, Heading2, Heading3, ImagePlus, Italic, Link2, List, ListOrdered, Loader2, Pencil, Quote, UploadCloud, X,
} from 'lucide-react'
import { FormCancelButton } from '#/components/admin/FormCancelButton'
import BlogProse from '#/components/blog/BlogProse'
import { BLOG_LIMITS, readingMinutes, slugify, type BlogStatus } from '#/lib/blog'
import { saveBlogPostFn, uploadBlogImageFn } from '#/server/blog'

type Post = {
  id: string
  title: string
  slug: string
  excerpt: string | null
  content: string
  coverImageUrl: string | null
  status: string
  publishedAt: string | null
} | null

const inputClass = 'w-full rounded-md border border-zinc-700 bg-[#0a192a]/50 px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-purple-500 disabled:opacity-50'
const labelClass = 'text-xs font-semibold uppercase tracking-wider text-zinc-400'

export default function BlogPostForm({ post }: { post: Post }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const editorRef = useRef<HTMLTextAreaElement>(null)
  const inlineImageRef = useRef<HTMLInputElement>(null)

  const [title, setTitle] = useState(post?.title ?? '')
  const [slug, setSlug] = useState(post?.slug ?? '')
  // A new post's URL follows its title until the admin edits the URL.
  const [slugTouched, setSlugTouched] = useState(Boolean(post))
  const [excerpt, setExcerpt] = useState(post?.excerpt ?? '')
  const [content, setContent] = useState(post?.content ?? '')
  const [status, setStatus] = useState<BlogStatus>(post?.status === 'published' ? 'published' : 'draft')
  const [cover, setCover] = useState<File | null>(null)
  const [coverPreview, setCoverPreview] = useState<string | null>(post?.coverImageUrl ?? null)
  const [removeCover, setRemoveCover] = useState(false)
  const [tab, setTab] = useState<'write' | 'preview'>('write')
  const [error, setError] = useState<string | null>(null)
  const [uploadingInline, setUploadingInline] = useState(false)

  const save = useMutation({
    mutationFn: (form: FormData) => saveBlogPostFn({ data: form } as any),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-blog-posts'] })
      if (post) queryClient.invalidateQueries({ queryKey: ['admin-blog-post', post.id] })
      navigate({ to: '/admin/content' })
    },
    onError: (e: any) => setError(e?.message ?? 'Could not save the post.'),
  })

  const onTitle = (value: string) => {
    setTitle(value)
    if (!slugTouched) setSlug(slugify(value))
  }

  const pickCover = (file: File | undefined) => {
    if (!file) return
    if (!file.type.startsWith('image/')) return setError('The cover must be an image.')
    setError(null)
    setCover(file)
    setRemoveCover(false)
    setCoverPreview(URL.createObjectURL(file))
  }

  /** Wraps the selection (or a placeholder) in Markdown, keeping it selected. */
  const wrap = (before: string, after = before, placeholder = 'text') => {
    const el = editorRef.current
    if (!el) return
    const { selectionStart: s, selectionEnd: e } = el
    const selected = content.slice(s, e) || placeholder
    setContent(content.slice(0, s) + before + selected + after + content.slice(e))
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(s + before.length, s + before.length + selected.length) })
  }

  /** Prefixes each selected line (or the current one) with a block marker. */
  const prefixLines = (marker: (i: number) => string) => {
    const el = editorRef.current
    if (!el) return
    const start = content.lastIndexOf('\n', el.selectionStart - 1) + 1
    const endIdx = content.indexOf('\n', el.selectionEnd)
    const end = endIdx === -1 ? content.length : endIdx
    const block = content.slice(start, end).split('\n').map((line, i) => marker(i) + line.replace(/^(#{1,4}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/, '')).join('\n')
    setContent(content.slice(0, start) + block + content.slice(end))
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start, start + block.length) })
  }

  const insertAtCursor = (text: string) => {
    const el = editorRef.current
    const at = el ? el.selectionStart : content.length
    setContent(content.slice(0, at) + text + content.slice(at))
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + text.length, at + text.length) })
  }

  const uploadInline = async (file: File | undefined) => {
    if (!file) return
    setUploadingInline(true)
    setError(null)
    try {
      const form = new FormData()
      form.append('image', file)
      const { url } = await uploadBlogImageFn({ data: form } as any)
      const alt = file.name.replace(/\.[^.]+$/, '').replace(/[[\]]/g, '')
      insertAtCursor(`\n\n![${alt}](${url})\n\n`)
    } catch (e: any) {
      setError(e?.message ?? 'Could not upload the image.')
    } finally {
      setUploadingInline(false)
      if (inlineImageRef.current) inlineImageRef.current.value = ''
    }
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const form = new FormData()
    if (post) form.append('id', post.id)
    form.append('title', title)
    form.append('slug', slug)
    form.append('excerpt', excerpt)
    form.append('content', content)
    form.append('status', status)
    if (cover) form.append('cover', cover)
    if (removeCover) form.append('removeCover', '1')
    save.mutate(form)
  }

  const busy = save.isPending
  const tools: { label: string; icon: any; run: () => void }[] = [
    { label: 'Heading', icon: Heading2, run: () => prefixLines(() => '## ') },
    { label: 'Subheading', icon: Heading3, run: () => prefixLines(() => '### ') },
    { label: 'Bold', icon: Bold, run: () => wrap('**') },
    { label: 'Italic', icon: Italic, run: () => wrap('*') },
    { label: 'Link', icon: Link2, run: () => wrap('[', '](https://)', 'link text') },
    { label: 'Bulleted list', icon: List, run: () => prefixLines(() => '- ') },
    { label: 'Numbered list', icon: ListOrdered, run: () => prefixLines((i) => `${i + 1}. `) },
    { label: 'Quote', icon: Quote, run: () => prefixLines(() => '> ') },
  ]

  return (
    <form onSubmit={submit} className="mx-auto w-full max-w-5xl px-4 py-8 lg:px-6 text-zinc-200">
      <div className="mb-6 flex flex-col gap-1">
        <h1 className="text-2xl font-bold text-white">{post ? 'Edit post' : 'New post'}</h1>
        <p className="text-sm text-zinc-400">
          {post?.publishedAt ? `First published ${new Date(post.publishedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}. ` : ''}
          Posts are written in Markdown; use the toolbar if you're not sure how.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        {/* Main column */}
        <div className="min-w-0 space-y-5">
          <div className="space-y-2">
            <label className={labelClass} htmlFor="post-title">Title</label>
            <input id="post-title" required maxLength={BLOG_LIMITS.title} disabled={busy} value={title} onChange={(e) => onTitle(e.target.value)} placeholder="e.g. How USSD voting works" className={`${inputClass} h-11 text-base font-semibold`} />
          </div>

          <div className="space-y-2">
            <label className={labelClass} htmlFor="post-slug">URL</label>
            <div className="flex items-center overflow-hidden rounded-md border border-zinc-700 bg-[#0a192a]/50 focus-within:ring-2 focus-within:ring-purple-500">
              <span className="shrink-0 pl-3 font-mono text-sm text-zinc-500">/blog/</span>
              <input
                id="post-slug"
                disabled={busy}
                value={slug}
                maxLength={BLOG_LIMITS.slug}
                onChange={(e) => { setSlugTouched(true); setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-')) }}
                onBlur={() => setSlug(slugify(slug || title))}
                placeholder="how-ussd-voting-works"
                className="min-w-0 flex-1 bg-transparent py-2 pr-3 font-mono text-sm text-white placeholder:text-zinc-600 focus:outline-none"
              />
            </div>
            {post?.publishedAt && slug !== post.slug && <p className="text-xs text-amber-400">Changing the URL of a published post breaks links already shared.</p>}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className={labelClass}>Content</label>
              <div className="inline-flex rounded-md border border-zinc-800 bg-zinc-900 p-0.5 text-xs">
                <button type="button" onClick={() => setTab('write')} className={`inline-flex items-center gap-1 rounded px-2.5 py-1 ${tab === 'write' ? 'bg-zinc-800 text-white' : 'text-zinc-400'}`}><Pencil className="h-3 w-3" /> Write</button>
                <button type="button" onClick={() => setTab('preview')} className={`inline-flex items-center gap-1 rounded px-2.5 py-1 ${tab === 'preview' ? 'bg-zinc-800 text-white' : 'text-zinc-400'}`}><Eye className="h-3 w-3" /> Preview</button>
              </div>
            </div>
            <div className="overflow-hidden rounded-md border border-zinc-700 bg-[#0a192a]/50">
              {tab === 'write' ? (
                <>
                  <div className="flex flex-wrap items-center gap-0.5 border-b border-zinc-800 px-1.5 py-1">
                    {tools.map((t) => (
                      <button key={t.label} type="button" title={t.label} aria-label={t.label} disabled={busy} onClick={t.run} className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white">
                        <t.icon className="h-4 w-4" />
                      </button>
                    ))}
                    <span className="mx-1 h-5 w-px bg-zinc-800" />
                    <button type="button" title="Insert image" aria-label="Insert image" disabled={busy || uploadingInline} onClick={() => inlineImageRef.current?.click()} className="inline-flex items-center gap-1 rounded px-1.5 py-1.5 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-white">
                      {uploadingInline ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />} Image
                    </button>
                    <input ref={inlineImageRef} type="file" accept="image/*" className="hidden" onChange={(e) => uploadInline(e.target.files?.[0])} />
                  </div>
                  <textarea
                    ref={editorRef}
                    disabled={busy}
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    rows={22}
                    placeholder={'Write your post here.\n\n## A section heading\n\nA paragraph with **bold** text and a [link](https://heravote.com).\n\n- A list item'}
                    className="block w-full resize-y bg-transparent p-4 font-mono text-sm leading-relaxed text-white placeholder:text-zinc-600 focus:outline-none"
                  />
                </>
              ) : (
                <div className="min-h-[28rem] bg-[#0d1f36] p-5 sm:p-8">
                  {content.trim() ? <BlogProse content={content} /> : <p className="text-sm text-zinc-500">Nothing to preview yet.</p>}
                </div>
              )}
            </div>
            <p className="text-xs text-zinc-500">About {readingMinutes(content)} min read.</p>
          </div>
        </div>

        {/* Side column */}
        <aside className="space-y-5">
          <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900 p-4">
            <span className={labelClass}>Status</span>
            {(['draft', 'published'] as BlogStatus[]).map((s) => (
              <label key={s} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${status === s ? 'border-purple-500/60 bg-purple-500/10' : 'border-zinc-800'}`}>
                <input type="radio" name="status" value={s} checked={status === s} onChange={() => setStatus(s)} disabled={busy} className="mt-0.5 accent-purple-500" />
                <span>
                  <span className="block text-sm font-semibold text-white">{s === 'draft' ? 'Draft' : 'Published'}</span>
                  <span className="block text-xs text-zinc-400">{s === 'draft' ? 'Only super admins can see it.' : 'Live on the public blog.'}</span>
                </span>
              </label>
            ))}
          </div>

          <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900 p-4">
            <span className={labelClass}>Cover image</span>
            {coverPreview ? (
              <div className="relative overflow-hidden rounded-lg">
                <img src={coverPreview} alt="" className="aspect-[16/10] w-full object-cover" />
                <button type="button" aria-label="Remove cover" disabled={busy} onClick={() => { setCover(null); setCoverPreview(null); setRemoveCover(true) }} className="absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white hover:bg-black/80">
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <label className="flex aspect-[16/10] cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-700 text-xs text-zinc-400 hover:border-purple-500/60 hover:text-white">
                <UploadCloud className="h-6 w-6" /> Upload an image
                <input type="file" accept="image/*" className="hidden" disabled={busy} onChange={(e) => pickCover(e.target.files?.[0])} />
              </label>
            )}
            <p className="text-xs text-zinc-500">Shown on the blog listing and at the top of the post. Wide images work best.</p>
          </div>

          <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900 p-4">
            <label className={labelClass} htmlFor="post-excerpt">Summary</label>
            <textarea id="post-excerpt" rows={4} maxLength={BLOG_LIMITS.excerpt} disabled={busy} value={excerpt} onChange={(e) => setExcerpt(e.target.value)} placeholder="Optional. Leave blank to use the start of the post." className={`${inputClass} resize-none`} />
            <p className="text-right text-xs text-zinc-500">{excerpt.length}/{BLOG_LIMITS.excerpt}</p>
          </div>
        </aside>
      </div>

      {error && <div className="mt-6 rounded-lg border border-red-900/40 bg-red-950/20 px-4 py-2 text-sm text-red-400">{error}</div>}

      <div className="mt-6 flex items-center justify-end gap-3 border-t border-zinc-800 pt-5">
        <FormCancelButton fallback="/admin/content" disabled={busy} />
        <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-purple-600 px-5 py-2 text-sm font-semibold text-white hover:bg-purple-500 disabled:opacity-50">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {status === 'published' ? (post?.status === 'published' ? 'Update post' : 'Publish') : 'Save draft'}
        </button>
      </div>
    </form>
  )
}
