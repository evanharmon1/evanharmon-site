// blog.ts — tiny, self-contained content helpers.
import { getCollection, type CollectionEntry } from 'astro:content';
import type { LedgerPost } from '~/components/almanac/Ledger.astro';
import { groupTags, tagSlug, type TagSummary } from './tags';

export type Post = CollectionEntry<'post'>;

/** Published posts, newest first. */
export async function getPosts(): Promise<Post[]> {
  const posts = await getCollection('post', ({ data }) => !data.draft);
  return posts.sort((a, b) => (b.data.publishDate?.getTime() ?? 0) - (a.data.publishDate?.getTime() ?? 0));
}

/** The post's URL: /blog/<slug>. */
export function postHref(post: Post): string {
  return `/blog/${post.id}`;
}

// Posts store publishDate as midnight UTC; pin formatting to UTC so the build timezone cannot shift the day.
export const EDITORIAL_TIME_ZONE = 'UTC';

const MONTH_YEAR = new Intl.DateTimeFormat('en', {
  month: 'short',
  year: 'numeric',
  timeZone: EDITORIAL_TIME_ZONE,
});
// day-month-year, e.g. "12 Dec 2025" — suits the almanac's ledger
const DAY_MONTH_YEAR = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: EDITORIAL_TIME_ZONE,
});

/** Map a post to the ledger row shape used by <Ledger>. `withDay` includes the day. */
export function toLedger(post: Post, opts: { withDay?: boolean } = {}): LedgerPost {
  const cat = post.data.category ?? post.data.tags?.[0] ?? 'Note';
  const fmt = opts.withDay ? DAY_MONTH_YEAR : MONTH_YEAR;
  return {
    date: post.data.publishDate ? fmt.format(post.data.publishDate) : '',
    cat,
    href: postHref(post),
    title: post.data.title,
    excerpt: post.data.excerpt ?? '',
    image: post.data.image,
  };
}

/** Long-form date, e.g. "12 December 2025". */
export function formatLongDate(date?: Date): string {
  if (!date) return '';
  return new Intl.DateTimeFormat('en', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: EDITORIAL_TIME_ZONE,
  }).format(date);
}

/** Every distinct tag, with a representative display label, sorted by slug. */
export async function getAllTags(): Promise<TagSummary[]> {
  const posts = await getPosts();
  return groupTags(posts.flatMap((post) => post.data.tags ?? []));
}

/** Published posts carrying the given tag (matched by slug), newest first. */
export async function getPostsByTag(tag: string): Promise<Post[]> {
  const slug = tagSlug(tag);
  return (await getPosts()).filter((post) => (post.data.tags ?? []).some((t) => tagSlug(t) === slug));
}
