import { createFileRoute, redirect } from '@tanstack/react-router'
import { useSuspenseQuery } from '@tanstack/react-query'
import BlogPostForm from '#/components/admin/BlogPostForm'
import { FormSkeleton } from '#/components/ui/skeleton'
import { adminGetPostFn } from '#/server/blog'

const postQuery = (id: string) => ({
  queryKey: ['admin-blog-post', id],
  queryFn: () => adminGetPostFn({ data: id } as any),
})

export const Route = createFileRoute('/admin/content/$postId/edit')({
  beforeLoad: ({ context }: any) => {
    if (context?.user?.role !== 'super') throw redirect({ to: '/admin' })
  },
  loader: ({ context, params }: any) => context.queryClient.ensureQueryData(postQuery(params.postId)),
  pendingComponent: () => <FormSkeleton />,
  component: EditPost,
})

function EditPost() {
  const { postId } = Route.useParams()
  const { data: post } = useSuspenseQuery(postQuery(postId))
  return <BlogPostForm key={post.id} post={post} />
}
