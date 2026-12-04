import { createServerFn } from '@tanstack/react-start';
import { and, desc, eq, isNotNull, lte, ne, sql } from 'drizzle-orm';
import { db } from '../db';
import { blogPosts, user } from '../db/schema';
import { authMiddleware } from '#/middleware/authMiddleware';
import { arcjetMiddleware } from '#/middleware/arcjetMiddleware';
import { excerptFor, parseBlogPostInput, readingMinutes } from '#/lib/blog';
import { processImageUpload } from './image-upload';
import { assertSuperAdmin } from './access-control';

// The public blog (/blog) and its management under Content in the admin.
// Reading is public and only ever returns published posts; every change
// requires a super admin. Every export here is a createServerFn (see the
// client-bundle note in paystack-credit.ts).

const isLive = and(eq(blogPosts.status, 'published'), isNotNull(blogPosts.publishedAt), lte(blogPosts.publishedAt, sql`now()`));

const COVER_UPLOAD = { folder: 'blog', maxWidth: 1600, maxHeight: 1000, quality: 80 } as const;
const INLINE_UPLOAD = { folder: 'blog', maxWidth: 1400, maxHeight: 1400, quality: 80 } as const;

/** Published posts, newest first, for the /blog listing. */
export const listPublishedPostsFn = createServerFn({ method: 'GET' })
  .middleware([arcjetMiddleware])
  .handler(async () => {
    const rows = await db
      .select({
        slug: blogPosts.slug,
        title: blogPosts.title,
        excerpt: blogPosts.excerpt,
        content: blogPosts.content,
        coverImageUrl: blogPosts.coverImageUrl,
        publishedAt: blogPosts.publishedAt,
      })
      .from(blogPosts)
      .where(isLive)
      .orderBy(desc(blogPosts.publishedAt))
      .limit(200);
    // The listing needs a summary, not the whole post.
    return rows.map(({ content, ...post }) => ({
      ...post,
      excerpt: excerptFor(post.excerpt, content),
      minutes: readingMinutes(content),
      publishedAt: post.publishedAt!.toISOString(),
    }));
  });

/** One published post by its URL slug, or null. */
export const getPublishedPostFn = createServerFn({ method: 'GET' })
  .middleware([arcjetMiddleware])
  .handler(async ({ data: slug }: any) => {
    const [post] = await db
      .select({
        slug: blogPosts.slug,
        title: blogPosts.title,
        excerpt: blogPosts.excerpt,
        content: blogPosts.content,
        coverImageUrl: blogPosts.coverImageUrl,
        publishedAt: blogPosts.publishedAt,
        updatedAt: blogPosts.updatedAt,
      })
      .from(blogPosts)
      .where(and(eq(blogPosts.slug, String(slug ?? '').toLowerCase()), isLive));
    if (!post) return null;
    return {
      ...post,
      // `lead` is the author's own summary (shown under the title); `excerpt`
      // falls back to the start of the post (for link previews).
      lead: post.excerpt?.trim() || null,
      excerpt: excerptFor(post.excerpt, post.content),
      minutes: readingMinutes(post.content),
      publishedAt: post.publishedAt!.toISOString(),
      updatedAt: post.updatedAt.toISOString(),
    };
  });

/** Every post, drafts included, for the admin's Content list. */
export const adminListPostsFn = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .handler(async ({ context }: any) => {
    assertSuperAdmin(context?.user);
    const rows = await db
      .select({
        id: blogPosts.id,
        slug: blogPosts.slug,
        title: blogPosts.title,
        status: blogPosts.status,
        coverImageUrl: blogPosts.coverImageUrl,
        publishedAt: blogPosts.publishedAt,
        updatedAt: blogPosts.updatedAt,
        authorName: user.name,
      })
      .from(blogPosts)
      .leftJoin(user, eq(blogPosts.authorId, user.id))
      .orderBy(desc(blogPosts.updatedAt));
    return rows.map((r) => ({
      ...r,
      publishedAt: r.publishedAt?.toISOString() ?? null,
      updatedAt: r.updatedAt.toISOString(),
    }));
  });

/** One post for the editor. */
export const adminGetPostFn = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .handler(async ({ context, data: id }: any) => {
    assertSuperAdmin(context?.user);
    const [post] = await db.select().from(blogPosts).where(eq(blogPosts.id, String(id)));
    if (!post) throw new Error('That post no longer exists.');
    return {
      ...post,
      publishedAt: post.publishedAt?.toISOString() ?? null,
      createdAt: post.createdAt.toISOString(),
      updatedAt: post.updatedAt.toISOString(),
    };
  });

/**
 * Creates (no id) or updates a post. FormData fields: id?, title, slug,
 * excerpt, content, status, cover (file), removeCover ("1").
 */
export const saveBlogPostFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin = assertSuperAdmin(context?.user);
    const form = data as FormData;
    const id = String(form.get('id') ?? '').trim() || null;
    const input = parseBlogPostInput({
      title: form.get('title'),
      slug: form.get('slug'),
      excerpt: form.get('excerpt'),
      content: form.get('content'),
      status: form.get('status'),
    });

    const [clash] = await db
      .select({ id: blogPosts.id })
      .from(blogPosts)
      .where(id ? and(eq(blogPosts.slug, input.slug), ne(blogPosts.id, id)) : eq(blogPosts.slug, input.slug));
    if (clash) throw new Error(`Another post already uses the URL /blog/${input.slug}. Change the URL.`);

    const existing = id ? (await db.select().from(blogPosts).where(eq(blogPosts.id, id)))[0] : null;
    if (id && !existing) throw new Error('That post no longer exists.');

    const uploaded = await processImageUpload(form.get('cover') as File | null, COVER_UPLOAD);
    const coverImageUrl = uploaded ?? (form.get('removeCover') === '1' ? null : existing?.coverImageUrl ?? null);
    // First publish stamps the date; later edits (or unpublishing) keep it.
    const publishedAt = existing?.publishedAt ?? (input.status === 'published' ? new Date() : null);

    const values = { ...input, coverImageUrl, publishedAt, updatedAt: new Date() };
    try {
      if (existing) {
        const [post] = await db.update(blogPosts).set(values).where(eq(blogPosts.id, existing.id)).returning({ id: blogPosts.id, slug: blogPosts.slug, status: blogPosts.status });
        return post;
      }
      const [post] = await db.insert(blogPosts).values({ ...values, authorId: admin.id }).returning({ id: blogPosts.id, slug: blogPosts.slug, status: blogPosts.status });
      return post;
    } catch (error: any) {
      if (error?.code === '23505') throw new Error(`Another post already uses the URL /blog/${input.slug}. Change the URL.`);
      throw error;
    }
  });

export const deleteBlogPostFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    assertSuperAdmin(context?.user);
    const [gone] = await db.delete(blogPosts).where(eq(blogPosts.id, String(data?.id))).returning({ id: blogPosts.id });
    if (!gone) throw new Error('That post no longer exists.');
    return { id: gone.id };
  });

/** Uploads an image for use inside a post's text; returns its URL. */
export const uploadBlogImageFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    assertSuperAdmin(context?.user);
    const url = await processImageUpload((data as FormData).get('image') as File | null, INLINE_UPLOAD);
    if (!url) throw new Error('Choose an image to upload.');
    return { url };
  });
