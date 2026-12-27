// Unit tests for tag slugging, URL encoding, and archive collision detection.
import assert from 'node:assert/strict';
import test from 'node:test';
import { groupTags, tagHref, tagSlug } from '../src/utils/tags.ts';

test('C++, C#, and C get distinct addresses and stay three archives', () => {
  assert.equal(tagSlug('C++'), 'c-plus-plus');
  assert.equal(tagSlug('C#'), 'c-sharp');
  assert.equal(tagSlug('C'), 'c');

  const hrefs = ['C++', 'C#', 'C'].map(tagHref);
  assert.equal(new Set(hrefs).size, 3);
  assert.deepEqual(hrefs, ['/blog/tag/c-plus-plus', '/blog/tag/c-sharp', '/blog/tag/c']);

  assert.deepEqual(groupTags(['C++', 'C#', 'C']), [
    { tag: 'C', slug: 'c', count: 1 },
    { tag: 'C++', slug: 'c-plus-plus', count: 1 },
    { tag: 'C#', slug: 'c-sharp', count: 1 },
  ]);
});

test('Japanese and accented tags produce non-empty hrefs that decode back to the slug', () => {
  for (const tag of ['日本語', 'café', 'cafe\u0301']) {
    const slug = tagSlug(tag);
    assert.ok(slug.length > 0, `expected non-empty slug for ${tag}`);

    const href = tagHref(tag);
    assert.ok(href.startsWith('/blog/tag/'));
    const encodedSlug = href.slice('/blog/tag/'.length);
    assert.ok(encodedSlug.length > 0);
    assert.equal(decodeURIComponent(encodedSlug), slug);
  }

  assert.equal(tagSlug('日本語'), '日本語');
  assert.equal(tagSlug('café'), 'café');
  assert.equal(tagSlug('cafe\u0301'), 'café');
});

test('existing tags keep their present slugs', () => {
  assert.equal(tagSlug('agentic-ai'), 'agentic-ai');
  assert.equal(tagSlug('how-to'), 'how-to');
  assert.equal(tagSlug('CI/CD'), 'ci-cd');
});

test('tags differing only in case, surrounding space, or Unicode normalization share one archive', () => {
  assert.deepEqual(groupTags(['AI', 'ai']), [{ tag: 'AI', slug: 'ai', count: 2 }]);
  assert.deepEqual(groupTags(['AI', ' ai ']), [{ tag: 'AI', slug: 'ai', count: 2 }]);
  assert.deepEqual(groupTags(['café', 'cafe\u0301']), [{ tag: 'café', slug: 'café', count: 2 }]);
});

test('distinct tags that collide on the same slug throw naming both tags and the address', () => {
  assert.throws(
    () => groupTags(['.NET', 'NET']),
    (err) =>
      err instanceof Error &&
      err.message.includes('.NET') &&
      err.message.includes('NET') &&
      err.message.includes('/blog/tag/net')
  );
});

test('a tag made only of punctuation throws naming the tag', () => {
  assert.throws(
    () => groupTags(['!!!']),
    (err) => err instanceof Error && err.message.includes('!!!')
  );
});

test('NFC normalization runs after lowercasing so composed lowercase forms match and clash accurately', () => {
  assert.equal(tagSlug('J\u030C'), '\u01F0');
  assert.deepEqual(groupTags(['J\u030C', '\u01F0']), [{ tag: 'J\u030C', slug: '\u01F0', count: 2 }]);
  assert.throws(
    () => groupTags(['J\u030C', '.\u01F0']),
    (err) =>
      err instanceof Error &&
      err.message.includes('J\u030C') &&
      err.message.includes('.\u01F0') &&
      err.message.includes(tagHref('\u01F0'))
  );
});
