import { createFileRoute, redirect } from '@tanstack/react-router'
import BlogPostForm from '#/components/admin/BlogPostForm'

export const Route = createFileRoute('/admin/content/new')({
  beforeLoad: ({ context }: any) => {
    if (context?.user?.role !== 'super') throw redirect({ to: '/admin' })
  },
  component: () => <BlogPostForm post={null} />,
})
