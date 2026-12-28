// tags.ts — pure tag slugging, URL encoding, and collision detection (no Astro imports so Node can run tests directly).

export interface TagSummary {
  tag: string;
  slug: string;
  count: number;
}

function canonicalTag(tag: string): string {
  // Normalize to NFC after lowercasing: case folding can produce sequences that compose in NFC (e.g. J+U+030C → U+01F0).
  return tag.trim().toLowerCase().normalize('NFC');
}

/** URL-safe slug for a tag. */
export function tagSlug(tag: string): string {
  return (
    canonicalTag(tag)
      // Spell out '+' and '#' as words so tags like C++, C#, and C keep distinct slugs.
      .replace(/\+/g, ' plus ')
      .replace(/#/g, ' sharp ')
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
  );
}

/** A tag's archive URL: /blog/tag/<encoded-slug>. */
export function tagHref(tag: string): string {
  return `/blog/tag/${encodeURIComponent(tagSlug(tag))}`;
}

/** Group tags by slug, sorted by slug. Throws on empty slugs or distinct tags sharing an archive. */
export function groupTags(tags: readonly string[]): TagSummary[] {
  const bySlug = new Map<string, { summary: TagSummary; canonical: string }>();

  for (const tag of tags) {
    const slug = tagSlug(tag);
    if (!slug) {
      throw new Error(`Tag ${JSON.stringify(tag)} produces an empty slug and cannot have an archive page.`);
    }

    const canonical = canonicalTag(tag);
    const existing = bySlug.get(slug);
    if (existing) {
      if (existing.canonical !== canonical) {
        throw new Error(
          `Tags ${JSON.stringify(existing.summary.tag)} and ${JSON.stringify(tag)} both resolve to ${tagHref(tag)}.`
        );
      }
      existing.summary.count += 1;
    } else {
      bySlug.set(slug, { summary: { tag, slug, count: 1 }, canonical });
    }
  }

  return [...bySlug.values()].map((entry) => entry.summary).sort((a, b) => a.slug.localeCompare(b.slug));
}
