type Env = {
  ASSETS: { fetch(request: Request): Promise<Response> };
};

const UPSTREAM = 'https://publish.obsidian.md/serve?url=evanharmon.com';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname !== '/memex' && !pathname.startsWith('/memex/')) {
      return env.ASSETS.fetch(request);
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    }

    // Preserve existing path escapes while keeping query delimiters inside the url value.
    const path = pathname.replaceAll('&', '%26').replaceAll('+', '%2B');
    return fetch(UPSTREAM + path, {
      method: request.method,
      headers: { Accept: request.headers.get('Accept') ?? '*/*' },
    });
  },
};
