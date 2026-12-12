import { readJsonBody } from '../../../_lib/requestBody.js';

const endpoint = 'https://integrate.api.nvidia.com/v1/chat/completions';

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'POST, OPTIONS' } });
    if (request.method !== 'POST') return Response.json({ error: 'Method not allowed.' }, { status: 405 });

    const authorization = request.headers.get('authorization');
    if (!authorization || !/^Bearer [!-~]{1,1024}$/i.test(authorization)) {
      return Response.json({ error: 'A NVIDIA API key is required.' }, { status: 401 });
    }

    const body = await readJsonBody(request, 64 * 1024);
    if ('error' in body) {
      return body.error === 'too-large'
        ? Response.json({ error: 'Request too large.' }, { status: 413 })
        : Response.json({ error: 'Invalid JSON request.' }, { status: 400 });
    }

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: authorization },
        body: JSON.stringify(body.value),
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(25_000)]),
        redirect: 'error',
      });
      if (!response.ok) {
        void response.body?.cancel().catch(() => {});
        return Response.json({ error: 'NVIDIA rejected the request.' }, { status: response.status });
      }
      return new Response(response.body, {
        headers: {
          'Content-Type': response.headers.get('content-type') ?? 'application/json',
          'Cache-Control': 'no-store',
        },
      });
    } catch {
      return Response.json({ error: 'NVIDIA is temporarily unavailable.' }, { status: 502 });
    }
  },
};
