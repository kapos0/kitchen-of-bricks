import {
  buildBaseSecurityHeaders,
  extractClientIpFromWebHeaders,
  handleVerifyAiKeyRequest,
  toWebResponse,
} from '../../src/server/brickAiHandler.ts';

export default async function handler(req: Request): Promise<Response> {
  const origin = req.headers.get('origin') ?? undefined;
  const baseHeaders = buildBaseSecurityHeaders(origin);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: baseHeaders });
  }
  if (req.method !== 'POST') {
    return toWebResponse({
      status: 405,
      headers: baseHeaders,
      body: { error: 'Method not allowed' },
    });
  }

  let language: 'tr' | 'en' = 'tr';
  try {
    const raw = await req.text();
    if (raw) {
      const parsed = JSON.parse(raw) as { language?: string };
      if (parsed.language === 'en') language = 'en';
    }
  } catch {
    // ignore optional body parse failure
  }

  const result = await handleVerifyAiKeyRequest({
    userKeyHeader: req.headers.get('x-gemini-api-key') ?? undefined,
    language,
    clientIp: extractClientIpFromWebHeaders(req.headers),
    origin,
  });
  return toWebResponse(result);
}
