// Validate Worker routing and proxy requests without a network or server.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import worker from '../src/worker/index.ts';

const config = ts.parseConfigFileTextToJson('wrangler.jsonc', readFileSync('wrangler.jsonc', 'utf8'));
assert.equal(config.error, undefined, 'wrangler.jsonc must parse');
assert.equal(config.config.main, 'src/worker/index.ts');
assert.equal(config.config.assets.binding, 'ASSETS');
assert.deepEqual(config.config.assets.run_worker_first, ['/memex', '/memex/*']);

const originalFetch = globalThis.fetch;
let upstream;
let assetRequest;
const env = {
  ASSETS: {
    async fetch(request) {
      assetRequest = request;
      return new Response('asset');
    },
  },
};
globalThis.fetch = async (url, init) => {
  upstream = { url, init };
  if (url.includes('redirect')) {
    return new Response(null, { status: 302, headers: { Location: 'https://example.com/memex/target' } });
  }
  return new Response('upstream', { status: url.includes('missing') ? 404 : 200 });
};

try {
  for (const [path, expected] of [
    ['/memex', '/memex'],
    ['/memex/', '/memex/'],
    ['/memex/folder/note', '/memex/folder/note'],
    ['/memex/space%20and%2C%20comma', '/memex/space%20and%2C%20comma'],
    ['/memex/a&b+c', '/memex/a&b+c'],
    ['/memex/Paramount%2B', '/memex/Paramount%2B'],
    ['/memex/a%2Fb', '/memex/a%2Fb'],
    ['/memex/percent%25', '/memex/percent%25'],
    ['/memex/note?x=1', '/memex/note'],
  ]) {
    upstream = undefined;
    const response = await worker.fetch(
      new Request(`https://example.com${path}`, { headers: { Accept: 'text/html', Cookie: 'secret=value' } }),
      env
    );
    assert.equal(response.status, 200);
    assert.equal(
      upstream.url,
      `https://publish.obsidian.md/serve?url=${encodeURIComponent(`evanharmon.com${expected}`)}`
    );
    assert.equal(new URL(upstream.url).searchParams.get('url'), `evanharmon.com${expected}`);
    assert.equal(await response.text(), 'upstream');
    assert.equal(upstream.init.method, 'GET');
    assert.equal(upstream.init.redirect, 'manual');
    assert.deepEqual(upstream.init.headers, { Accept: 'text/html' });
  }

  await worker.fetch(new Request('https://example.com/memex', { method: 'HEAD' }), env);
  assert.equal(upstream.init.method, 'HEAD');
  assert.deepEqual(upstream.init.headers, { Accept: '*/*' });

  upstream = undefined;
  const post = await worker.fetch(new Request('https://example.com/memex', { method: 'POST' }), env);
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('Allow'), 'GET, HEAD');
  assert.equal(upstream, undefined);

  for (const path of ['/memexfoo', '/']) {
    const request = new Request(`https://example.com${path}`);
    assetRequest = undefined;
    const response = await worker.fetch(request, env);
    assert.equal(assetRequest, request);
    assert.equal(await response.text(), 'asset');
  }

  const redirect = await worker.fetch(new Request('https://example.com/memex/redirect'), env);
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get('Location'), 'https://example.com/memex/target');

  const missing = await worker.fetch(new Request('https://example.com/memex/missing'), env);
  assert.equal(missing.status, 404);
  assert.equal(await missing.text(), 'upstream');
} finally {
  globalThis.fetch = originalFetch;
}
console.log('Worker OK: configuration, routing and Memex proxy');
