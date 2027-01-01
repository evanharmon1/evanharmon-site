import assert from 'node:assert/strict';
import test from 'node:test';
import { createMarkdownProcessor } from '@astrojs/markdown-remark';

test('Astro preserves trailing text after a raw HTML block in Markdown', async () => {
  const markdown = await createMarkdownProcessor();
  const { code } = await markdown.render('<div>Hello</div> world');

  assert.match(code, /<div>Hello<\/div>\s+world\b/);
});
