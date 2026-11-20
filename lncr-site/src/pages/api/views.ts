import type { APIRoute } from 'astro';

// Calculator page-view counter, backed by a free third-party counter service.
// The old `?reset=1` switch let any visitor reset the public counter, so it's gone;
// reset it from the counter service directly if you ever need to.
// Same-origin only: the calculator is served from this site, so no CORS headers.
const COUNTER_URL = 'https://countapi.mileshilliard.com/api/v1/hit/lncr_combat_robotics_calculator_v1';

export const GET: APIRoute = async () => {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    const remoteRes = await fetch(COUNTER_URL, {
      headers: { 'User-Agent': 'LNCR-Calculator/1.0' },
      signal: controller.signal,
    }).finally(() => clearTimeout(timeout));

    if (remoteRes.ok) {
      const data = (await remoteRes.json()) as { value?: number };
      if (data && typeof data.value === 'number') {
        return new Response(JSON.stringify({ count: data.value, source: 'global-shared' }), {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        });
      }
    }
  } catch {
    // fall through
  }

  // Tells the client to use its local fallback instead of showing a made-up number.
  return new Response(JSON.stringify({ count: null, source: 'unavailable' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
};
