import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ExternalLink, FileText, ImageIcon, Newspaper, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import moment from 'moment'
import { adminListPostsFn, deleteBlogPostFn } from '#/server/blog'
import { TableSkeleton } from '#/components/ui/skeleton'

const adminPostsQuery = {
  queryKey: ['admin-blog-posts'],
  queryFn: () => adminListPostsFn(),
}

export const Route = createFileRoute('/admin/content/')({
  beforeLoad: ({ context }: any) => {
    if (context?.user?.role !== 'super') throw redirect({ to: '/admin' })
  },
  loader: ({ context }: any) => context.queryClient.ensureQueryData(adminPostsQuery),
  pendingComponent: () => <TableSkeleton />,
  component: ContentPage,
})

type Filter = 'all' | 'published' | 'draft'

function ContentPage() {
  const queryClient = useQueryClient()
  const { data: posts = [] } = useQuery(adminPostsQuery)
  const [filter, setFilter] = useState<Filter>('all')
  const [search, setSearch] = useState('')
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const remove = useMutation({
    mutationFn: (id: string) => deleteBlogPostFn({ data: { id } } as any),
    onSuccess: () => { setConfirmId(null); queryClient.invalidateQueries({ queryKey: adminPostsQuery.queryKey }) },
    onError: (e: any) => setError(e?.message ?? 'Could not delete the post.'),
  })

  const q = search.trim().toLowerCase()
  const shown = posts.filter((p) => (filter === 'all' || p.status === filter) && (!q || p.title.toLowerCase().includes(q) || p.slug.includes(q)))
  const counts = { all: posts.length, published: posts.filter((p) => p.status === 'published').length, draft: posts.filter((p) => p.status === 'draft').length }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 lg:px-6 text-zinc-200">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-white"><Newspaper className="h-6 w-6 text-purple-400" /> Content</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Blog posts shown on the public <a href="/blog" target="_blank" rel="noreferrer" className="text-purple-400 hover:underline">Blog</a>. Drafts are only visible here.
          </p>
        </div>
        <Link to="/admin/content/new" className="inline-flex items-center justify-center gap-2 rounded-lg bg-purple-600 px-4 py-2 text-sm font-semibold text-white hover:bg-purple-500">
          <Plus className="h-4 w-4" /> New post
        </Link>
      </div>

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-900 p-1 text-xs font-medium">
          {(['all', 'published', 'draft'] as Filter[]).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`rounded-md px-3 py-1.5 capitalize ${filter === f ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'}`}
            >
              {f === 'draft' ? 'Drafts' : f} <span className="text-zinc-500">{counts[f]}</span>
            </button>
          ))}
        </div>
        <div className="relative sm:w-72">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search posts"
            className="h-9 w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-9 pr-3 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-purple-500"
          />
        </div>
      </div>

      {error && <div className="mb-4 rounded-lg border border-red-900/40 bg-red-950/20 px-4 py-2 text-sm text-red-400">{error}</div>}

      {shown.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-800 px-6 py-16 text-center">
          <FileText className="mx-auto mb-3 h-10 w-10 text-zinc-600" />
          <p className="font-semibold text-white">{posts.length ? 'No posts match.' : 'No posts yet.'}</p>
          {!posts.length && <p className="mt-1 text-sm text-zinc-400">Write the first post for the Heravote blog.</p>}
        </div>
      ) : (
        <ul className="divide-y divide-zinc-800 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900">
          {shown.map((post) => (
            <li key={post.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-center gap-4">
                <div className="flex h-14 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-800">
                  {post.coverImageUrl ? <img src={post.coverImageUrl} alt="" className="h-full w-full object-cover" /> : <ImageIcon className="h-5 w-5 text-zinc-600" />}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link to="/admin/content/$postId/edit" params={{ postId: post.id }} className="truncate font-semibold text-white hover:text-purple-300">{post.title}</Link>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${post.status === 'published' ? 'bg-green-500/15 text-green-400' : 'bg-zinc-700/50 text-zinc-300'}`}>
                      {post.status === 'published' ? 'Published' : 'Draft'}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate font-mono text-xs text-zinc-500">/blog/{post.slug}</p>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    {post.publishedAt ? `Published ${moment.utc(post.publishedAt).format('D MMM YYYY')} · ` : ''}Updated {moment.utc(post.updatedAt).fromNow()}
                    {post.authorName ? ` · ${post.authorName}` : ''}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1 self-end sm:self-auto">
                {confirmId === post.id ? (
                  <>
                    <span className="mr-1 text-xs text-zinc-400">Delete for good?</span>
                    <button type="button" disabled={remove.isPending} onClick={() => remove.mutate(post.id)} className="rounded-md bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50">Delete</button>
                    <button type="button" onClick={() => setConfirmId(null)} className="rounded-md px-3 py-1.5 text-xs text-zinc-400 hover:text-white">Keep</button>
                  </>
                ) : (
                  <>
                    {post.status === 'published' && (
                      <a href={`/blog/${post.slug}`} target="_blank" rel="noreferrer" title="View on the blog" className="rounded-md p-2 text-zinc-400 hover:bg-zinc-800 hover:text-white"><ExternalLink className="h-4 w-4" /></a>
                    )}
                    <Link to="/admin/content/$postId/edit" params={{ postId: post.id }} title="Edit" className="rounded-md p-2 text-zinc-400 hover:bg-zinc-800 hover:text-white"><Pencil className="h-4 w-4" /></Link>
                    <button type="button" title="Delete" onClick={() => { setError(null); setConfirmId(post.id) }} className="rounded-md p-2 text-zinc-400 hover:bg-red-950/40 hover:text-red-400"><Trash2 className="h-4 w-4" /></button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
