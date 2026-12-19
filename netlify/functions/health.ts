import {
  buildBaseSecurityHeaders,
  handleHealthRequest,
  toWebResponse,
} from '../../src/server/brickAiHandler.ts';

export default async function handler(req: Request): Promise<Response> {
  const origin = req.headers.get('origin') ?? undefined;
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildBaseSecurityHeaders(origin) });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return toWebResponse({
      status: 405,
      headers: buildBaseSecurityHeaders(origin),
      body: { error: 'Method not allowed' },
    });
  }
  return toWebResponse(handleHealthRequest({ runtime: 'netlify', origin }));
}
