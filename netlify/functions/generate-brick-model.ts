import {
  buildBaseSecurityHeaders,
  extractClientIpFromWebHeaders,
  handleGenerateBrickModelRequest,
  toWebResponse,
} from '../../src/server/brickAiHandler.ts';
import type { GenerateRequestBody } from '../../src/server/brickAiHandler.ts';

const MAX_BODY_BYTES = 12 * 1024 * 1024;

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

  const contentLen = Number(req.headers.get('content-length') ?? 0);
  if (Number.isFinite(contentLen) && contentLen > MAX_BODY_BYTES) {
    return toWebResponse({
      status: 413,
      headers: baseHeaders,
      body: { error: 'Request payload is too large (max 12 MB).' },
    });
  }

  let body: GenerateRequestBody;
  try {
    const rawText = await req.text();
    if (rawText.length > MAX_BODY_BYTES) {
      return toWebResponse({
        status: 413,
        headers: baseHeaders,
        body: { error: 'Request payload is too large (max 12 MB).' },
      });
    }
    const parsed: unknown = JSON.parse(rawText);
    body = parsed && typeof parsed === 'object' ? (parsed as GenerateRequestBody) : {};
  } catch {
    return toWebResponse({
      status: 400,
      headers: baseHeaders,
      body: { error: 'Invalid JSON request payload.' },
    });
  }

  const result = await handleGenerateBrickModelRequest({
    body,
    userKeyHeader: req.headers.get('x-gemini-api-key') ?? undefined,
    clientIp: extractClientIpFromWebHeaders(req.headers),
    origin,
    abortSignal: req.signal,
    totalTimeoutMs: 24_000,
  });
  return toWebResponse(result);
}
