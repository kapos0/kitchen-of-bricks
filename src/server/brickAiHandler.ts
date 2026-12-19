import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { getPalettePromptSummary } from '../engine/palette.ts';
import { sanitizeAndEnhanceAiRecipe } from '../engine/aiRecipeSanitizer.ts';
import { SCALE_SPECS, STYLE_SPECS } from '../engine/types.ts';
import type { DesignStyle, ModelRecipe, ScalePreset } from '../engine/types.ts';

export type ApiKeySource = 'user' | 'server';

export interface HandlerResponse<T = Record<string, unknown>> {
  status: number;
  headers: Record<string, string>;
  body: T;
}

export interface GenerateRequestBody {
  prompt?: string;
  imageBase64?: string;
  imageMimeType?: string;
  style?: DesignStyle;
  scale?: ScalePreset;
  targetStuds?: number;
  maxColors?: number;
  variationSeed?: number;
  language?: 'tr' | 'en';
  refineFromModel?: {
    title?: string;
    description?: string;
    dimensions?: string;
    colors?: string[];
  };
}

export interface ResolvedKeyInfo {
  apiKey: string | null;
  source: ApiKeySource | null;
  invalidUserKey: boolean;
}

const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
const FALLBACK_GEMINI_MODELS = ['gemini-3.5-flash-lite'];
const VALID_MODEL_PATTERN = /^(?:models\/)?gemini-[a-z0-9._-]+$/i;
const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const PLACEHOLDER_KEYS = new Set(['MY_GEMINI_API_KEY', 'YOUR_GEMINI_API_KEY', 'REPLACE_ME']);

// Lightweight per-IP sliding-window rate limiter (per server / warm serverless instance)
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 20;
const ipRequestTimestamps = new Map<string, number[]>();

export function getHeaderValue(
  headers: Headers | Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    return headers.get(name) ?? undefined;
  }
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return Array.isArray(v) ? v[0] : v;
    }
  }
  return undefined;
}

function getAllowedCorsOrigin(origin: string | undefined): string | null {
  if (!origin) return null;
  const rawList = process.env.ALLOWED_ORIGINS?.trim();
  if (!rawList) return null;
  const allowed = rawList
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowed.includes(origin)) return origin;
  return null;
}

export function buildBaseSecurityHeaders(origin?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cache-Control': 'no-store',
  };
  const corsOrigin = getAllowedCorsOrigin(origin);
  if (corsOrigin) {
    headers['Access-Control-Allow-Origin'] = corsOrigin;
    headers['Vary'] = 'Origin';
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type, X-Gemini-Api-Key';
  }
  return headers;
}

export function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const cutoff = now - RATE_WINDOW_MS;
  const recent = (ipRequestTimestamps.get(ip) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= RATE_MAX_REQUESTS) {
    ipRequestTimestamps.set(ip, recent);
    return true;
  }
  recent.push(now);
  ipRequestTimestamps.set(ip, recent);
  if (ipRequestTimestamps.size > 500) {
    for (const [key, list] of ipRequestTimestamps.entries()) {
      if (list.length === 0 || list[list.length - 1] <= cutoff) {
        ipRequestTimestamps.delete(key);
      }
    }
  }
  return false;
}

export function sanitizeCandidateApiKey(raw: string | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^["']|["']$/g, '').trim();
  if (!cleaned || PLACEHOLDER_KEYS.has(cleaned)) return null;
  // Reasonable Gemini API key sanity bounds (no whitespace or control chars)
  if (cleaned.length < 16 || cleaned.length > 256 || /[\s\r\n\t]/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

export function isUserOnlyKeyMode(): boolean {
  return process.env.REQUIRE_USER_API_KEY === 'true' || process.env.REQUIRE_USER_API_KEY === '1';
}

export function getServerApiKey(): string | null {
  if (isUserOnlyKeyMode()) return null;
  return sanitizeCandidateApiKey(process.env.GEMINI_API_KEY);
}

/**
 * Resolves the effective API key strictly prioritizing a user-supplied BYOK key
 * (via `X-Gemini-Api-Key` header) so the host never pays for user requests when the
 * user provides their own key. Never falls back silently if the user header is malformed.
 */
export function resolveEffectiveApiKey(userKeyHeader?: string): ResolvedKeyInfo {
  if (typeof userKeyHeader === 'string' && userKeyHeader.trim().length > 0) {
    const cleanedUserKey = sanitizeCandidateApiKey(userKeyHeader);
    if (!cleanedUserKey) {
      return { apiKey: null, source: null, invalidUserKey: true };
    }
    return { apiKey: cleanedUserKey, source: 'user', invalidUserKey: false };
  }
  const serverKey = getServerApiKey();
  if (serverKey) {
    return { apiKey: serverKey, source: 'server', invalidUserKey: false };
  }
  return { apiKey: null, source: null, invalidUserKey: false };
}

export function getSafeModelName(): string {
  const raw = process.env.GEMINI_MODEL?.trim();
  if (raw && VALID_MODEL_PATTERN.test(raw)) {
    return raw.replace(/^models\//i, '');
  }
  return DEFAULT_GEMINI_MODEL;
}

export function getModelFallbackChain(): string[] {
  const primary = getSafeModelName();
  const chain = [primary];
  for (const fallback of FALLBACK_GEMINI_MODELS) {
    if (!chain.includes(fallback)) {
      chain.push(fallback);
    }
  }
  return chain;
}

function supportsThinkingLevelConfig(modelName: string): boolean {
  return /^gemini-4/i.test(modelName.replace(/^models\//i, ''));
}

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'brick-kitchen/1.0',
      },
    },
  });
}

function parseAiJsonSafely(rawText: string): unknown {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

function isAuthError(err: unknown): boolean {
  const s = typeof (err as { status?: number })?.status === 'number' ? (err as { status: number }).status : 0;
  const m = err instanceof Error ? err.message : String(err ?? '');
  return (
    s === 401 ||
    s === 403 ||
    m.includes('UNAUTHENTICATED') ||
    m.includes('API key not valid') ||
    m.includes('API_KEY_INVALID') ||
    m.includes('ACCESS_TOKEN_TYPE_UNSUPPORTED')
  );
}

function isRecoverableModelError(err: unknown): boolean {
  const s = typeof (err as { status?: number })?.status === 'number' ? (err as { status: number }).status : 0;
  const m = err instanceof Error ? err.message : String(err ?? '');
  return (
    m === 'GEMINI_REQUEST_TIMEOUT' ||
    s === 503 ||
    s === 500 ||
    s === 504 ||
    s === 429 ||
    s === 404 ||
    m.includes('UNAVAILABLE') ||
    m.includes('NOT_FOUND') ||
    m.includes('RESOURCE_EXHAUSTED') ||
    m.includes('DEADLINE_EXCEEDED')
  );
}

function isTransientRetryable(err: unknown): boolean {
  const s = typeof (err as { status?: number })?.status === 'number' ? (err as { status: number }).status : 0;
  const m = err instanceof Error ? err.message : String(err ?? '');
  return s === 503 || s === 500 || m.includes('UNAVAILABLE');
}

const RECIPE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    composition: {
      type: Type.STRING,
      description:
        'Scene classification decided BEFORE building geometry: "single" (1 character/portrait), "couple" (2 people/pair/wedding/friends), "group" (3+ subjects or person+pet), "pet" (animal/creature), "object" (item/food/vehicle), or "architecture" (building/landmark).',
    },
    title: {
      type: Type.STRING,
      description: 'Short, catchy figure name matching the requested output language.',
    },
    description: {
      type: Type.STRING,
      description: '1-sentence design and color summary matching the requested output language.',
    },
    parts: {
      type: Type.ARRAY,
      description:
        'Meaningful 3D structural box primitives (feet, legs, torso, wings/arms, head, ears/beak, tail, props). Integer coordinates.',
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING, description: 'Part name' },
          x0: { type: Type.INTEGER, description: 'Start X coordinate (0..27)' },
          x1: { type: Type.INTEGER, description: 'End X coordinate (x1 >= x0, max 27)' },
          y0: { type: Type.INTEGER, description: 'Start Y layer (0 = build plate)' },
          y1: { type: Type.INTEGER, description: 'End Y layer (y1 >= y0, max 27)' },
          z0: { type: Type.INTEGER, description: 'Start Z depth (back = small, front = large)' },
          z1: { type: Type.INTEGER, description: 'End Z depth (z1 >= z0, max 27)' },
          colorId: { type: Type.STRING, description: 'Exact colorId from the allowed PLA palette' },
          operation: {
            type: Type.STRING,
            description: '"add" (solid box) or "carve" (hollow / chamfer)',
          },
        },
        required: ['name', 'x0', 'x1', 'y0', 'y1', 'z0', 'z1', 'colorId', 'operation'],
      },
    },
    details: {
      type: Type.ARRAY,
      description: 'High-contrast surface detail voxels (eyes, nose, smile, buttons).',
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          x: { type: Type.INTEGER },
          y: { type: Type.INTEGER },
          z: { type: Type.INTEGER },
          colorId: { type: Type.STRING },
        },
        required: ['name', 'x', 'y', 'z', 'colorId'],
      },
    },
  },
  required: ['title', 'description', 'parts', 'details'],
};

export function handleHealthRequest(options: {
  runtime: 'express' | 'netlify';
  origin?: string;
}): HandlerResponse {
  const chain = getModelFallbackChain();
  const serverAiConfigured = Boolean(getServerApiKey());
  const requiresUserKey = isUserOnlyKeyMode() || !serverAiConfigured;

  return {
    status: 200,
    headers: buildBaseSecurityHeaders(options.origin),
    body: {
      status: 'ok',
      aiConfigured: serverAiConfigured,
      serverAiConfigured,
      requiresUserKey,
      byokSupported: true,
      model: chain[0],
      fallbackModels: chain.slice(1),
      env: process.env.NODE_ENV === 'production' ? 'production' : 'development',
      runtime: options.runtime,
    },
  };
}

export async function handleVerifyAiKeyRequest(options: {
  userKeyHeader?: string;
  language?: 'tr' | 'en';
  clientIp: string;
  origin?: string;
}): Promise<HandlerResponse> {
  const isEn = options.language === 'en';
  const headers = buildBaseSecurityHeaders(options.origin);

  if (isRateLimited(options.clientIp)) {
    return {
      status: 429,
      headers,
      body: {
        valid: false,
        error: isEn
          ? 'Too many requests. Please wait briefly and try again.'
          : 'Çok fazla istek gönderildi. Lütfen kısa bir süre bekleyip tekrar deneyin.',
      },
    };
  }

  const resolved = resolveEffectiveApiKey(options.userKeyHeader);
  if (resolved.invalidUserKey || !resolved.apiKey || !resolved.source) {
    return {
      status: resolved.invalidUserKey ? 400 : 401,
      headers,
      body: {
        valid: false,
        error: isEn
          ? 'Please enter a valid Gemini API key (at least 16 characters, no spaces).'
          : 'Lütfen geçerli bir Gemini API anahtarı girin (en az 16 karakter, boşluksuz).',
      },
    };
  }

  const chain = getModelFallbackChain();
  const ai = createGeminiClient(resolved.apiKey);

  try {
    let verifiedModel = chain[0];
    let verified = false;
    let lastErr: unknown = null;

    for (const candidate of chain) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8_000);
      try {
        await ai.models.get({
          model: candidate,
          config: { abortSignal: controller.signal },
        });
        verifiedModel = candidate;
        verified = true;
        break;
      } catch (err) {
        lastErr = err;
        if (isAuthError(err)) throw err;
      } finally {
        clearTimeout(timer);
      }
    }

    if (!verified) {
      throw lastErr ?? new Error('NOT_FOUND');
    }

    return {
      status: 200,
      headers,
      body: {
        valid: true,
        model: verifiedModel,
        keySource: resolved.source,
      },
    };
  } catch (err) {
    const status = typeof (err as { status?: number })?.status === 'number' ? (err as { status: number }).status : 0;
    if (isAuthError(err)) {
      return {
        status: 401,
        headers,
        body: {
          valid: false,
          error: isEn
            ? 'This Gemini API key was rejected as invalid or unauthorized.'
            : 'Girilen Gemini API anahtarı geçersiz veya yetkisiz görünüyor.',
        },
      };
    }
    if (status === 429) {
      return {
        status: 429,
        headers,
        body: {
          valid: false,
          error: isEn
            ? 'Rate limit or quota reached for this API key.'
            : 'Bu API anahtarı için istek limiti veya kota dolmuş görünüyor.',
        },
      };
    }
    return {
      status: 502,
      headers,
      body: {
        valid: false,
        error: isEn
          ? 'Could not reach Gemini API to verify this key. Check your connection and try again.'
          : 'Anahtarı doğrulamak için Gemini API servisine ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.',
      },
    };
  }
}

export interface GenerateBrickModelInput {
  body: GenerateRequestBody;
  userKeyHeader?: string;
  clientIp: string;
  origin?: string;
  abortSignal?: AbortSignal;
  /** Shorter total timeout for serverless platforms (e.g. Netlify ~24s) */
  totalTimeoutMs?: number;
}

export async function handleGenerateBrickModelRequest(
  input: GenerateBrickModelInput,
): Promise<HandlerResponse<{ recipe?: ModelRecipe; meta?: Record<string, unknown>; error?: string }>> {
  const baseHeaders = buildBaseSecurityHeaders(input.origin);
  const body = input.body && typeof input.body === 'object' ? input.body : {};
  const isEn = body.language === 'en';

  try {
    if (isRateLimited(input.clientIp)) {
      return {
        status: 429,
        headers: baseHeaders,
        body: {
          error: isEn
            ? 'Too many requests sent. Please wait briefly and try again.'
            : 'Çok fazla istek gönderildi. Lütfen kısa bir süre bekleyip tekrar deneyin.',
        },
      };
    }

    const {
      prompt = '',
      imageBase64,
      imageMimeType = 'image/png',
      style = 'blockfig',
      scale = 'balanced',
      targetStuds,
      maxColors = 6,
      variationSeed,
      refineFromModel,
    } = body;

    const trimmedPrompt = typeof prompt === 'string' ? prompt.trim().slice(0, 1000) : '';
    const hasImage = typeof imageBase64 === 'string' && imageBase64.length > 32;

    if (!trimmedPrompt && !hasImage) {
      return {
        status: 400,
        headers: baseHeaders,
        body: {
          error: isEn
            ? 'Please enter a text prompt or upload an image.'
            : 'Lütfen bir metin tarifi yazın veya bir görsel yükleyin.',
        },
      };
    }

    let cleanBase64: string | null = null;
    if (hasImage) {
      const stripped = imageBase64!.includes(',') ? imageBase64!.split(',')[1] : imageBase64!;
      if (!stripped || stripped.length > 10 * 1024 * 1024) {
        return {
          status: 413,
          headers: baseHeaders,
          body: {
            error: isEn
              ? 'Uploaded image is too large. Please choose or crop a smaller image.'
              : 'Yüklenen görsel boyutu çok büyük. Lütfen daha küçük bir görsel seçin veya kırpın.',
          },
        };
      }
      cleanBase64 = stripped;
    }

    const safeMimeType =
      typeof imageMimeType === 'string' && ALLOWED_IMAGE_MIMES.has(imageMimeType.toLowerCase())
        ? imageMimeType.toLowerCase()
        : 'image/png';

    const resolvedKey = resolveEffectiveApiKey(input.userKeyHeader);
    if (resolvedKey.invalidUserKey) {
      return {
        status: 400,
        headers: baseHeaders,
        body: {
          error: isEn
            ? 'The provided Gemini API key format looks invalid. Check the key and try again.'
            : 'Girilen Gemini API anahtarı biçimi geçersiz görünüyor. Anahtarı kontrol edip tekrar deneyin.',
        },
      };
    }
    if (!resolvedKey.apiKey || !resolvedKey.source) {
      return {
        status: 503,
        headers: baseHeaders,
        body: {
          error: isEn
            ? 'No Gemini API key configured. Enter your own key in AI Settings (or configure GEMINI_API_KEY on the server), or continue with offline 3D generation.'
            : 'Gemini API anahtarı tanımlı değil. AI Ayarları bölümünden kendi anahtarınızı girebilir (veya sunucuda GEMINI_API_KEY ayarlayabilir) ya da çevrimdışı yerel 3B motoru kullanabilirsiniz.',
        },
      };
    }

    const ai = createGeminiClient(resolvedKey.apiKey);
    const keySource = resolvedKey.source;

    const safeScale: ScalePreset =
      typeof scale === 'string' && Object.prototype.hasOwnProperty.call(SCALE_SPECS, scale)
        ? (scale as ScalePreset)
        : 'balanced';
    const safeStyle: DesignStyle =
      typeof style === 'string' && Object.prototype.hasOwnProperty.call(STYLE_SPECS, style)
        ? (style as DesignStyle)
        : 'blockfig';
    const scaleSpec = SCALE_SPECS[safeScale];
    const styleSpec = STYLE_SPECS[safeStyle];
    const clampedMaxColors = Math.max(4, Math.min(12, Math.round(Number(maxColors) || 6)));
    const resolvedTargetStuds =
      typeof targetStuds === 'number' && Number.isFinite(targetStuds)
        ? Math.max(8, Math.min(28, Math.round(targetStuds)))
        : scaleSpec.targetMaxStuds;
    const minStuds = Math.max(6, resolvedTargetStuds - 4);

    const styleGuidance: Record<DesignStyle, string> = {
      blockfig:
        'Küp Figür oranları: Büyük ikonik kare/köşeleri pahlı baş (toplam yüksekliğin ~%45-55i), kompakt gövde, belirgin aksesuar/saç/şapka katmanları ve canlı ifadeli gözler.',
      voxel:
        'Küp Voxel estetiği: Keskin kübik anatomi, temiz blok geçişleri, belirgin kollar/bacaklar ve keskin piksel yüzey detayları.',
      chibi:
        'Sevimli Chibi oranları: Köşeleri "carve" ile yumuşatılmış büyük kafa, tombul gövde, sevimli küçük patiler/eller ve öne çıkan yanak/burun hacmi.',
      mini:
        'Sade Mini Figür: Az parçalı ama ilk bakışta tanınan net silüet, temiz renk blokları ve sağlam masaüstü dengesi.',
    };

    const centerX = Math.floor(resolvedTargetStuds / 2);
    const coupleCanvasW = Math.max(resolvedTargetStuds, Math.min(26, resolvedTargetStuds + 6));
    const systemInstruction = `Sen ödüllü bir 3B modüler blok / koleksiyon figürü (LEGO BrickHeadz / chibi diorama) heykeltıraşısın. Görevin, verilen fotoğraftan (sıradan selfie, karanlık/bulanık/dağınık arka planlı telefon fotoğrafı, çift/aile/evcil hayvan pozu dahil) veya metin tarifinden ilk bakışta tanınan, sıcak, sevimli, 360° hacimli ve 3B yazıcıda sağlam basılan bir 3B brick tasarımı üretmektir.

KRİTİK TASARIM VE YORUMLAMA KURALLARI:
1. ÖNCE KONUYU SAY VE SINIFLANDIR ("composition" alanına yaz):
   - "single": 1 kişi/selfie/karakter → Tek, sevimli, ikonik chibi/blockfig figürü (büyük ifadeli kafa, belirgin saç silüeti, gözlük/sakal/aksesuar, kıyafet rengi).
   - "couple": 2 kişi / sevgili / çift / düğün / iki arkadaş / anne-çocuk → ASLA iki kişiyi tek bir figüre birleştirme! Ortak sağlam bir sergi tabanı (y0=0) üzerinde yan yana duran İKİ AYRI, sevimli mini figür kur!
     • X eksenini geniş kullan (0..${coupleCanvasW - 1} arası). Sol figür ve sağ figür arasında 1–2 stud boşluk bırak veya omuz/el seviyesinde hafifçe temas ettir.
     • Her figürün KENDİ saç şekli/uzunluğu/rengi (uzun saç, at kuyruğu, kıvırcık, topuz, kısa saç, sakal/bıyık), ten rengi, gözlüğü, kıyafet rengi ve gülümseyen ifadesi olsun (gözler + beyaz göz parıltısı + pembe/somon yanak + sıcak gülümseme!).
     • Romantik/çift havası varsa ortak tabanın ön kenarına veya iki baş arasına küçük kırmızı/pembe bir kalp detayı ekle.
   - "group": 3+ kişi veya kişi + evcil hayvan → Her özneyi ortak y0=0 tabanında sade ama karakteristik silüetlerle yan yana yerleştir (X: 0..${coupleCanvasW - 1}).
   - "pet": Hayvan/yaratık → Gerçek hayvan oranları (kulaklar, kuyruk, pati, burun/gaga çıkıntısı).
   - "object" / "architecture": Nesne/araç/yiyecek/bina → İnsansı figüre zorlama; nesnenin gerçek 3B formunu yap!
2. DÜŞÜK KALİTELİ / KARANLIK / DAĞINIK SELFİE KURTARMA:
   - Arka planı (oda, duvar, araba, kalabalık, ağaç, yatak, gölge, yazı/filtre, flaş parlaması, gürültü/bulanıklık) TAMAMEN YOK SAY. Asla arka plan duvarı inşa etme!
   - Sarı iç mekan ışığını, karanlık gölgeyi veya sert flaşı zihninde dengele; saç, ten ve kıyafetler için en doğal ve çekici PLA rengini seç.
   - Fotoğraf yalnızca yüz/omuz içeriyorsa (portre/selfie), garip bir kesik kafa bırakma: uyumlu kıyafet rengiyle tam boy sevimli bir gövde-bacak tamamla veya şık bir büst kaidesi oluştur.
   - Geniş açı selfie bozulmasını yumuşat; sonuç her zaman hediyelik bir masaüstü figürü kadar sevimli, sıcak ve dengeli görünsün.
3. GERÇEK 3B HACİM VE DENGELİ KOORDİNATLAR: Asla yassı duvar/kabartma yapma (Z derinliği genişliğin en az %50-95'i; çiftlerde tek figür derinliği 5–8 stud). Tek figür/nesnede koordinatlar 0..${resolvedTargetStuds - 1}, çift/grup sahnesinde X 0..${coupleCanvasW - 1}, Y/Z 0..${Math.min(26, resolvedTargetStuds + 2)} arasında tamsayı olsun. x0<=x1, y0<=y1, z0<=z1 sağlansın ve model mutlaka y0=0 zeminine geniş ve sağlam bassın.
4. SİMETRİ VE SAĞLAM BAĞLANTI:
   - Tek karakter/nesnede X=${centerX} ekseni etrafında dengeli kur (kulp, kılıç, kuyruk gibi asimetrik detaylar hariç).
   - Çift veya grup sahnelerinde simetri zorlama; ortak y0=0 tabanı (diorama plinth) tüm figürleri sağlam biçimde birbirine bağlasın. Havada kopuk parça bırakma.
5. ÖLÇEK BÜTÇESİ: Tek konuda ana boyutlar ${minStuds}–${resolvedTargetStuds} stud; çift/grup sahnesinde genişlik ${Math.max(16, resolvedTargetStuds)}–${coupleCanvasW} stud.
6. STİL KİMLİĞİ (${styleSpec.label}): ${styleGuidance[safeStyle]}
7. RENK EKONOMİSİ VE KONTRAST: En fazla ${clampedMaxColors} net, uyumlu ve yüksek kontrastlı renk seç (saç/ten/kıyafet/göz/vurgu ayrımını koru). Sadece şu geçerli colorId değerlerini kullan:
${getPalettePromptSummary()}
8. ÖN YÜZ (+Z), İFADE VE GÖRÜNÜR DETAYLAR: Ön yüz DAİMA en büyük Z (+Z) tarafına baksın. "details" dizisindeki her göz, göz parıltısı (white), yanak allığı (pink/salmon), gülümseme, gözlük, sakal, düğme veya kalp mutlaka bir "add" parçasının EN DIŞTAKİ görünür +Z yüzey koordinatında (z = parçanın z1 değeri) olsun.
9. PARÇA KALİTESİ VE BAŞLIK: Tek figürde 16–38, çift/grup dioramada 24–52 arası anlamlı yapı parçası (parts) ve 8–34 arası canlı yüzey detayı (details) üret. ${
      isEn
        ? 'IMPORTANT OUTPUT LANGUAGE: Write the "title", "description", and all part/detail "name" fields in natural, warm, crisp English.'
        : '"title", "description" ve parça/detay "name" alanları yalnızca bu yeni isteği yansıtan kısa, sıcak ve temiz Türkçe olsun.'
    }`;

    const safeRefineTitle =
      refineFromModel && typeof refineFromModel.title === 'string'
        ? refineFromModel.title.trim().slice(0, 100)
        : '';
    const safeRefineDesc =
      refineFromModel && typeof refineFromModel.description === 'string'
        ? refineFromModel.description.trim().slice(0, 220)
        : '';
    const safeRefineDims =
      refineFromModel && typeof refineFromModel.dimensions === 'string'
        ? refineFromModel.dimensions.trim().slice(0, 48)
        : '';
    const safeRefineColors =
      refineFromModel && Array.isArray(refineFromModel.colors)
        ? refineFromModel.colors
            .filter((c): c is string => typeof c === 'string')
            .slice(0, 10)
            .join(', ')
        : '';

    const userText = [
      safeRefineTitle
        ? `MEVCUT MODELİ GELİŞTİRME / REVİZYON MODU:\nMevcut model: "${safeRefineTitle}"${safeRefineDesc ? ` — ${safeRefineDesc}` : ''}${safeRefineDims ? ` (Ölçü: ${safeRefineDims})` : ''}${safeRefineColors ? ` [Mevcut renkler: ${safeRefineColors}]` : ''}.\nKullanıcının revizyon isteğini mevcut modelin kimliğini koruyarak ve 3B detay kalitesini artırarak uygula.`
        : '',
      trimmedPrompt
        ? `Kullanıcı tarifi: "${trimmedPrompt}"`
        : 'Yüklenen görseldeki karakteri veya objeyi tüm 3B oranları, renkleri, yüz ifadesi ve karakteristik aksesuarlarıyla birlikte tanınabilir bir 3B brick figürüne dönüştür.',
      cleanBase64
        ? 'Görsel analizi: Fotoğraftaki kişi/kişi sayısını önce belirle (tek kişi mi, çift/2 kişi mi, grup mu, kişi+evcil hayvan mı?). Düşük ışık, bulanıklık, flaş veya dağınık arka plan varsa yok sayıp özne(ler)in doğal saç/ten/gözlük/sakal/kıyafet renklerini ve sevimli ifadelerini koruyarak hediyelik kalitede bir 3B brick figürü veya çift dioraması tasarla.'
        : '',
      `Hedef stil: ${styleSpec.label} (${styleSpec.hint})`,
      `Hedef ölçek: ${scaleSpec.label} (maksimum ~${resolvedTargetStuds} stud)`,
      `Maksimum renk sayısı: ${clampedMaxColors}`,
      variationSeed
        ? `Varyasyon isteği (#${variationSeed}): Önceki tasarımdan belirgin şekilde farklı, taze oranlar, duruş veya aksesuar detaylarıyla yeni bir 3B yorum üret.`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const contentParts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    if (cleanBase64) {
      contentParts.push({ inlineData: { mimeType: safeMimeType, data: cleanBase64 } });
    }
    contentParts.push({ text: userText });

    const modelChain = getModelFallbackChain();
    const totalTimeoutMs = input.totalTimeoutMs ?? 52_000;
    const perModelCaps =
      totalTimeoutMs <= 26_000 ? [15_000, 9_500] : [24_000, 18_000, 12_000];
    const requestStartedAt = Date.now();
    const deadline = requestStartedAt + totalTimeoutMs;

    const callGeminiModelWithTimeout = async (
      targetModel: string,
      maxAttemptMs: number,
      thinkingLevel: ThinkingLevel = ThinkingLevel.MEDIUM,
    ) => {
      if (input.abortSignal?.aborted) {
        throw new Error('CLIENT_ABORTED');
      }
      const remainingMs = deadline - Date.now();
      const attemptBudgetMs = Math.min(remainingMs, maxAttemptMs);
      if (attemptBudgetMs <= 1500) {
        throw new Error('GEMINI_REQUEST_TIMEOUT');
      }
      const controller = new AbortController();
      const onExternalAbort = () => controller.abort();
      input.abortSignal?.addEventListener('abort', onExternalAbort, { once: true });
      let timedOut = false;
      const timeoutHandle = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, attemptBudgetMs);

      try {
        const config: {
          systemInstruction: string;
          responseMimeType: string;
          responseSchema: typeof RECIPE_RESPONSE_SCHEMA;
          abortSignal: AbortSignal;
          thinkingConfig?: { thinkingLevel: ThinkingLevel };
        } = {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: RECIPE_RESPONSE_SCHEMA,
          abortSignal: controller.signal,
        };
        if (supportsThinkingLevelConfig(targetModel)) {
          config.thinkingConfig = { thinkingLevel };
        }

        return await ai.models.generateContent({
          model: targetModel,
          contents: { parts: contentParts },
          config,
        });
      } catch (err) {
        if (timedOut) throw new Error('GEMINI_REQUEST_TIMEOUT');
        if (input.abortSignal?.aborted) throw new Error('CLIENT_ABORTED');
        throw err;
      } finally {
        clearTimeout(timeoutHandle);
        input.abortSignal?.removeEventListener('abort', onExternalAbort);
      }
    };

    let response: Awaited<ReturnType<typeof callGeminiModelWithTimeout>> | undefined;
    let modelUsed = modelChain[0];
    let lastErr: unknown = null;

    for (let i = 0; i < modelChain.length; i++) {
      const candidate = modelChain[i];
      const attemptCap = perModelCaps[i] ?? 12_000;
      const maxAttemptsForModel = i === 0 && totalTimeoutMs > 26_000 ? 2 : 1;

      for (let attempt = 0; attempt < maxAttemptsForModel; attempt++) {
        const level = attempt === 0 ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW;
        try {
          response = await callGeminiModelWithTimeout(candidate, attemptCap, level);
          modelUsed = candidate;
          break;
        } catch (err: unknown) {
          if (input.abortSignal?.aborted) {
            return { status: 499, headers: baseHeaders, body: { error: 'Request aborted.' } };
          }
          lastErr = err;
          if (isAuthError(err)) throw err;

          const status =
            typeof (err as { status?: number })?.status === 'number'
              ? (err as { status: number }).status
              : undefined;
          const reason = status ? `HTTP ${status}` : err instanceof Error ? err.message : 'error';

          if (
            attempt + 1 < maxAttemptsForModel &&
            isTransientRetryable(err) &&
            deadline - Date.now() > 8_000
          ) {
            console.warn(`[Brick'kitchen AI] ${candidate} transient (${reason}) -> retrying`);
            await new Promise((r) => setTimeout(r, 600));
            if (input.abortSignal?.aborted) {
              return { status: 499, headers: baseHeaders, body: { error: 'Request aborted.' } };
            }
            continue;
          }

          const hasNext = i + 1 < modelChain.length && deadline - Date.now() > 2500;
          if (hasNext && isRecoverableModelError(err)) {
            console.warn(`[Brick'kitchen AI] ${candidate} failed (${reason}) -> fallback ${modelChain[i + 1]}`);
            break;
          }
          throw err;
        }
      }
      if (response) break;
    }

    if (!response) {
      throw lastErr ?? new Error('GEMINI_REQUEST_TIMEOUT');
    }

    const rawText = response.text?.trim();
    if (!rawText) {
      return {
        status: 502,
        headers: baseHeaders,
        body: {
          error: isEn
            ? 'AI returned an empty design response. Please try again.'
            : 'Yapay zeka boş bir tasarım yanıtı döndürdü. Lütfen tekrar deneyin.',
        },
      };
    }

    let parsed: { title?: string; description?: string; parts?: unknown[]; details?: unknown[] };
    try {
      const result = parseAiJsonSafely(rawText);
      parsed = result && typeof result === 'object' ? (result as typeof parsed) : {};
    } catch {
      return {
        status: 502,
        headers: baseHeaders,
        body: {
          error: isEn
            ? 'Could not parse AI response as valid 3D recipe JSON. Please try again.'
            : 'Yapay zeka yanıtı geçerli bir 3B tasarım formatında okunamadı. Lütfen tekrar deneyin.',
        },
      };
    }

    const enhanced = sanitizeAndEnhanceAiRecipe(parsed, {
      style: safeStyle,
      scale: safeScale,
      maxCoord: 28,
    });

    if (!enhanced) {
      return {
        status: 502,
        headers: baseHeaders,
        body: {
          error: isEn
            ? 'Generated 3D model contained no valid structural parts. Please refine your prompt.'
            : 'Üretilen 3B modelde geçerli yapı parçaları bulunamadı. Lütfen tarifi biraz daha detaylandırın.',
        },
      };
    }

    return {
      status: 200,
      headers: baseHeaders,
      body: {
        recipe: enhanced.recipe,
        meta: {
          modelUsed,
          durationMs: Date.now() - requestStartedAt,
          repairsApplied: enhanced.repairsApplied,
          keySource,
        },
      },
    };
  } catch (err: unknown) {
    if (err instanceof Error && err.message === 'CLIENT_ABORTED') {
      return { status: 499, headers: baseHeaders, body: { error: 'Request aborted.' } };
    }
    const status = typeof (err as { status?: number })?.status === 'number' ? (err as { status: number }).status : 0;
    const msg = err instanceof Error ? err.message : String(err ?? '');
    console.warn(`[Brick'kitchen AI] Request failed (${status || msg})`);

    if (msg === 'GEMINI_REQUEST_TIMEOUT') {
      return {
        status: 504,
        headers: baseHeaders,
        body: {
          error: isEn
            ? 'AI request timed out. You can retry or generate locally with the offline 3D engine.'
            : 'Yapay zeka yanıt süresi doldu. Model yerel 3B motor ile otomatik üretilebilir veya tekrar deneyebilirsiniz.',
        },
      };
    }
    if (isAuthError(err)) {
      return {
        status: 401,
        headers: baseHeaders,
        body: {
          error: isEn
            ? 'The Gemini API key is invalid or unauthorized. Please check your key in AI Settings.'
            : 'Gemini API anahtarı geçersiz veya yetkisiz görünüyor. Lütfen AI Ayarları bölümündeki anahtarınızı kontrol edin.',
        },
      };
    }
    if (status === 404 || msg.includes('NOT_FOUND')) {
      return {
        status: 404,
        headers: baseHeaders,
        body: {
          error: isEn
            ? 'The selected Gemini model is not available for this API key.'
            : 'Seçili Gemini modeli bu API anahtarı için bulunamadı. Görsel yükleyerek AI olmadan 2B/3B brick modele dönüştürebilirsiniz.',
        },
      };
    }
    if (status === 429 || msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
      return {
        status: 429,
        headers: baseHeaders,
        body: {
          error: isEn
            ? 'AI rate limit or quota reached temporarily. Please try again shortly.'
            : 'Yapay zeka istek limiti geçici olarak doldu. Lütfen birkaç saniye sonra tekrar deneyin.',
        },
      };
    }
    return {
      status: 500,
      headers: baseHeaders,
      body: {
        error: isEn
          ? 'Unexpected error while generating the 3D model. Please simplify the prompt and retry.'
          : '3B model üretilirken beklenmeyen bir sorun oluştu. Lütfen tarifi sadeleştirip tekrar deneyin.',
      },
    };
  }
}

export function extractClientIpFromWebHeaders(headers: Headers): string {
  const netlifyIp = headers.get('x-nf-client-connection-ip')?.trim();
  if (netlifyIp) return netlifyIp;
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (forwarded && (process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true')) {
    return forwarded;
  }
  return headers.get('x-real-ip')?.trim() || 'serverless-client';
}

export function toWebResponse(result: HandlerResponse): Response {
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...result.headers,
    },
  });
}
