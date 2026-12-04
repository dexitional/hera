import { createFileRoute, Link } from '@tanstack/react-router'
import { useSuspenseQuery } from '@tanstack/react-query'
import { ArrowRight, CalendarDays, Clock, Newspaper } from 'lucide-react'
import { listPublishedPostsFn } from '#/server/blog'
import { formatPostDate } from '#/components/blog/format'

const postsQuery = {
  queryKey: ['blog-posts'],
  queryFn: () => listPublishedPostsFn(),
}

export const Route = createFileRoute('/blog/')({
  loader: ({ context }: any) => context.queryClient.ensureQueryData(postsQuery),
  head: () => ({
    meta: [
      { title: 'Blog | Heravote' },
      { name: 'description', content: 'News, guides and tips on online and USSD voting for elections, awards and events from the Heravote team.' },
    ],
  }),
  component: BlogIndex,
})

type PostSummary = Awaited<ReturnType<typeof listPublishedPostsFn>>[number]

function Meta({ post }: { post: PostSummary }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
      <span className="flex items-center gap-1.5"><CalendarDays className="h-3.5 w-3.5" />{formatPostDate(post.publishedAt)}</span>
      <span className="flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" />{post.minutes} min read</span>
    </div>
  )
}

function Cover({ post, className }: { post: PostSummary; className: string }) {
  return post.coverImageUrl ? (
    <img src={post.coverImageUrl} alt="" loading="lazy" className={`${className} object-cover transition-transform duration-500 group-hover:scale-[1.03]`} />
  ) : (
    <div className={`${className} flex items-center justify-center bg-gradient-to-br from-purple-800/40 to-[#0a192a]`}>
      <Newspaper className="h-10 w-10 text-purple-300/60" />
    </div>
  )
}

function BlogIndex() {
  const { data: posts } = useSuspenseQuery(postsQuery)
  const [featured, ...rest] = posts

  return (
    <div className="min-h-screen bg-[#0d1f36] text-white antialiased">
      <main className="mx-auto w-full max-w-7xl px-4 pb-24 pt-8 sm:px-10 sm:pt-12 lg:px-12 lg:pt-16">
        <header className="mb-10 max-w-3xl">
          <span className="inline-flex items-center gap-2 rounded-full bg-purple-600/20 px-3 py-1 text-xs font-semibold text-purple-300">
            <Newspaper className="h-3.5 w-3.5" /> Heravote Blog
          </span>
          <h1 className="mt-4 text-4xl font-extrabold tracking-tight sm:text-5xl">News, guides and voting tips</h1>
          <p className="mt-4 text-lg text-zinc-300">How to run smooth elections and award votes, online and by USSD, from the team behind Heravote.</p>
        </header>

        {!featured ? (
          <div className="rounded-3xl border border-dashed border-white/15 px-6 py-20 text-center">
            <Newspaper className="mx-auto mb-4 h-12 w-12 text-zinc-500" />
            <p className="text-lg font-semibold">No posts yet</p>
            <p className="mt-1 text-sm text-zinc-400">Check back soon for news and guides.</p>
          </div>
        ) : (
          <>
            <Link to="/blog/$slug" params={{ slug: featured.slug }} className="group mb-12 grid overflow-hidden rounded-3xl border border-white/10 bg-[#0a192a]/60 transition-colors hover:border-purple-500/40 md:grid-cols-2">
              <div className="overflow-hidden"><Cover post={featured} className="aspect-[16/10] h-full w-full" /></div>
              <div className="flex flex-col justify-center gap-4 p-6 sm:p-10">
                <span className="text-xs font-semibold uppercase tracking-wider text-purple-300">Latest</span>
                <h2 className="text-2xl font-extrabold leading-tight group-hover:text-purple-200 sm:text-3xl">{featured.title}</h2>
                <p className="text-zinc-300">{featured.excerpt}</p>
                <Meta post={featured} />
                <span className="inline-flex items-center gap-2 text-sm font-semibold text-purple-300">Read the post <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></span>
              </div>
            </Link>

            {rest.length > 0 && (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {rest.map((post) => (
                  <Link key={post.slug} to="/blog/$slug" params={{ slug: post.slug }} className="group flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0a192a]/60 transition-colors hover:border-purple-500/40">
                    <div className="overflow-hidden"><Cover post={post} className="aspect-[16/10] w-full" /></div>
                    <div className="flex flex-1 flex-col gap-3 p-5">
                      <h3 className="text-lg font-bold leading-snug group-hover:text-purple-200">{post.title}</h3>
                      <p className="line-clamp-3 flex-1 text-sm text-zinc-300">{post.excerpt}</p>
                      <Meta post={post} />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  )
}
