import { createFileRoute, Link, notFound } from '@tanstack/react-router'
import { useSuspenseQuery } from '@tanstack/react-query'
import { ArrowLeft, CalendarDays, Clock, Newspaper } from 'lucide-react'
import { getPublishedPostFn } from '#/server/blog'
import BlogProse from '#/components/blog/BlogProse'
import ShareMenu from '#/components/ShareMenu'
import { formatPostDate } from '#/components/blog/format'

const postQuery = (slug: string) => ({
  queryKey: ['blog-post', slug],
  queryFn: () => getPublishedPostFn({ data: slug } as any),
})

export const Route = createFileRoute('/blog/$slug')({
  loader: async ({ context, params }: any) => {
    const post = await context.queryClient.ensureQueryData(postQuery(params.slug))
    if (!post) throw notFound()
    return post
  },
  head: ({ loaderData: post }: any) => ({
    meta: post
      ? [
          { title: `${post.title} | Heravote Blog` },
          { name: 'description', content: post.excerpt },
          { property: 'og:title', content: post.title },
          { property: 'og:description', content: post.excerpt },
          { property: 'og:type', content: 'article' },
          ...(post.coverImageUrl ? [{ property: 'og:image', content: post.coverImageUrl }] : []),
        ]
      : [{ title: 'Post not found | Heravote Blog' }],
  }),
  notFoundComponent: PostNotFound,
  component: BlogPost,
})

function BlogPost() {
  const { slug } = Route.useParams()
  const { data: post } = useSuspenseQuery(postQuery(slug))
  if (!post) return <PostNotFound />

  return (
    <div className="min-h-screen bg-[#0d1f36] text-white antialiased">
      <main className="mx-auto w-full max-w-7xl px-4 pb-24 pt-8 sm:px-10 sm:pt-12 lg:px-12 lg:pt-16">
        <Link to="/blog" className="mb-8 inline-flex items-center gap-2 text-sm text-zinc-400 hover:text-white">
          <ArrowLeft className="h-4 w-4" /> All posts
        </Link>
        <header className="mb-8">
          <h1 className="text-3xl font-extrabold leading-tight tracking-tight sm:text-5xl">{post.title}</h1>
          {post.lead && <p className="mt-4 text-lg text-zinc-300 sm:text-xl">{post.lead}</p>}
          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-white/10 pb-6 text-sm text-zinc-400">
            <span className="flex items-center gap-1.5"><CalendarDays className="h-4 w-4" />{formatPostDate(post.publishedAt)}</span>
            <span className="flex items-center gap-1.5"><Clock className="h-4 w-4" />{post.minutes} min read</span>
            <span className="sm:ml-auto">
              <ShareMenu title={post.title} text={post.excerpt} heading="Share this post" />
            </span>
          </div>
        </header>
        {post.coverImageUrl && <img src={post.coverImageUrl} alt="" className="mb-10 w-full rounded-3xl object-cover" />}
        <BlogProse content={post.content} />
        <div className="mt-16 border-t border-white/10 pt-8">
          <Link to="/blog" className="inline-flex items-center gap-2 font-semibold text-purple-300 hover:text-purple-200">
            <ArrowLeft className="h-4 w-4" /> More from the blog
          </Link>
        </div>
      </main>
    </div>
  )
}

function PostNotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center bg-[#0d1f36] px-4 text-center text-white">
      <Newspaper className="mb-4 h-12 w-12 text-zinc-500" />
      <h1 className="text-2xl font-bold">Post not found</h1>
      <p className="mt-2 text-zinc-400">It may have been moved or unpublished.</p>
      <Link to="/blog" className="mt-6 inline-flex items-center gap-2 rounded-xl bg-purple-600 px-5 py-2.5 text-sm font-semibold hover:bg-purple-500">
        <ArrowLeft className="h-4 w-4" /> Back to the blog
      </Link>
    </div>
  )
}
