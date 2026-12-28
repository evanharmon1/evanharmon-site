type Env = {
  ASSETS: { fetch(request: Request): Promise<Response> };
};

const UPSTREAM = 'https://publish.obsidian.md/serve?url=';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname !== '/memex' && !pathname.startsWith('/memex/')) {
      return env.ASSETS.fetch(request);
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    }

    // Encode the nested address so its path escapes survive query decoding.
    const address = encodeURIComponent('evanharmon.com' + pathname);
    return fetch(UPSTREAM + address, {
      method: request.method,
      redirect: 'manual',
      headers: { Accept: request.headers.get('Accept') ?? '*/*' },
    });
  },
};
