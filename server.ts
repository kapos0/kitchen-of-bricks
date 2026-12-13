import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import { createServer as createHttpServer, type Server } from 'http';
import path from 'path';
import { pipeline } from 'stream';
import { fileURLToPath } from 'url';
import zlib from 'zlib';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { getPalettePromptSummary } from './src/engine/palette.ts';
import { sanitizeAndEnhanceAiRecipe } from './src/engine/aiRecipeSanitizer.ts';
import { SCALE_SPECS, STYLE_SPECS } from './src/engine/types.ts';
import type { DesignStyle, ScalePreset } from './src/engine/types.ts';

function resolveServerDir(): string {
  if (typeof __dirname !== 'undefined') {
    return __dirname;
  }
  return path.dirname(fileURLToPath(import.meta.url));
}

const serverDir = resolveServerDir();

export function loadEnvFromDirs(dirs: string[], overrideExisting = false): void {
  const seen = new Set<string>();
  for (const rawDir of dirs) {
    if (!rawDir) continue;
    const dir = path.resolve(rawDir);
    if (seen.has(dir)) continue;
    seen.add(dir);

    const envPath = path.join(dir, '.env');
    if (fs.existsSync(envPath)) {
      dotenv.config({ path: envPath, override: overrideExisting, quiet: true });
    }
    const envLocalPath = path.join(dir, '.env.local');
    if (fs.existsSync(envLocalPath)) {
      dotenv.config({ path: envLocalPath, override: true, quiet: true });
    }

    // Friendly desktop-app plain text file (Windows Explorer cannot easily create dotfiles like .env)
    const keyTxtPath = path.join(dir, 'gemini-key.txt');
    if (fs.existsSync(keyTxtPath)) {
      try {
        const rawText = fs.readFileSync(keyTxtPath, 'utf8');
        const lines = rawText
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter((line) => line.length > 0 && !line.startsWith('#'));
        for (const line of lines) {
          const kvMatch = line.match(/^GEMINI_API_KEY\s*=\s*(.+)$/i);
          const candidate = (kvMatch ? kvMatch[1] : line)
            .trim()
            .replace(/^["']|["']$/g, '')
            .trim();
          if (candidate && candidate !== 'MY_GEMINI_API_KEY' && candidate.length >= 16) {
            if (overrideExisting || !process.env.GEMINI_API_KEY?.trim()) {
              process.env.GEMINI_API_KEY = candidate;
            }
            break;
          }
        }
      } catch {
        // ignore unreadable optional key file
      }
    }
  }
}

// Load .env, .env.local, and gemini-key.txt cleanly in standard Node CLI runs
if (!process.versions.electron) {
  loadEnvFromDirs([serverDir]);
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});
app.use(express.json({ limit: '12mb' }));

// Lightweight per-IP sliding-window rate limiter for AI generation endpoint
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 20;
const ipRequestTimestamps = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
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

function parseAiJsonSafely(rawText: string): unknown {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

// Ensure malformed JSON or oversized payloads on /api/* always return JSON (never HTML)
app.use(
  (
    err: { status?: number; type?: string } | null,
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    if (!err) {
      next();
      return;
    }
    if (req.path.startsWith('/api/')) {
      const status = err.status === 413 || err.type === 'entity.too.large' ? 413 : 400;
      res.status(status).json({
        error:
          status === 413
            ? 'Yüklenen görsel boyutu çok büyük. Lütfen daha küçük bir görsel seçin veya kırpın.'
            : 'Geçersiz istek verisi gönderildi.',
      });
      return;
    }
    next(err);
  },
);

function getSanitizedApiKey(): string | null {
  const raw = process.env.GEMINI_API_KEY;
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^["']|["']$/g, '').trim();
  if (!cleaned || cleaned === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return cleaned;
}

const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
const FALLBACK_GEMINI_MODELS = ['gemini-3.5-flash-lite'];
const VALID_MODEL_PATTERN = /^(?:models\/)?gemini-[a-z0-9._-]+$/i;

function getSafeModelName(): string {
  const raw = process.env.GEMINI_MODEL?.trim();
  if (raw && VALID_MODEL_PATTERN.test(raw)) {
    return raw.replace(/^models\//i, '');
  }
  return DEFAULT_GEMINI_MODEL;
}

function getModelFallbackChain(): string[] {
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

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = getSanitizedApiKey();
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const RECIPE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: {
      type: Type.STRING,
      description: 'Kısa, akılda kalıcı Türkçe figür adı (örn. "Oturan Turuncu Kedi").',
    },
    description: {
      type: Type.STRING,
      description: 'Figürün 1 cümlelik Türkçe tasarımı ve renk özeti.',
    },
    parts: {
      type: Type.ARRAY,
      description:
        'Anlamlı 3B yapı blokları (ayaklar, bacaklar, gövde, kanat/kol, kafa, kulak/gaga, kuyruk, aksesuar). Her kutu tam sayı koordinatlarla tanımlanır.',
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING, description: 'Parça adı (örn. Gövde, Kafa, Sol Kanat)' },
          x0: { type: Type.INTEGER, description: 'Başlangıç X koordinatı (0..24)' },
          x1: { type: Type.INTEGER, description: 'Bitiş X koordinatı (x1 >= x0)' },
          y0: { type: Type.INTEGER, description: 'Başlangıç Y katmanı (0 taban)' },
          y1: { type: Type.INTEGER, description: 'Bitiş Y katmanı (y1 >= y0)' },
          z0: { type: Type.INTEGER, description: 'Başlangıç Z derinliği (arka = küçük, ön yüz = büyük)' },
          z1: { type: Type.INTEGER, description: 'Bitiş Z derinliği (z1 >= z0)' },
          colorId: { type: Type.STRING, description: 'İzin verilen paletten tam renk ID değeri' },
          operation: {
            type: Type.STRING,
            description: '"add" (blok ekle) veya "carve" (oyuk aç / pah kır)',
          },
        },
        required: ['name', 'x0', 'x1', 'y0', 'y1', 'z0', 'z1', 'colorId', 'operation'],
      },
    },
    details: {
      type: Type.ARRAY,
      description: 'Yüksek kontrastlı yüzey detay noktaları (gözler, burun, gülümseme, düğmeler).',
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

app.get('/api/health', (_req, res) => {
  const chain = getModelFallbackChain();
  res.json({
    status: 'ok',
    aiConfigured: Boolean(getSanitizedApiKey()),
    model: chain[0],
    fallbackModels: chain.slice(1),
    env: process.env.NODE_ENV === 'production' ? 'production' : 'development',
  });
});

app.post('/api/generate-brick-model', async (req, res) => {
  try {
    const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
    if (isRateLimited(clientIp)) {
      res.status(429).json({
        error: 'Çok fazla istek gönderildi. Lütfen kısa bir süre bekleyip tekrar deneyin.',
      });
      return;
    }

    const body =
      req.body && typeof req.body === 'object'
        ? (req.body as {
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
          })
        : {};

    const {
      prompt = '',
      imageBase64,
      imageMimeType = 'image/png',
      style = 'blockfig',
      scale = 'balanced',
      targetStuds,
      maxColors = 6,
      variationSeed,
      language = 'tr',
      refineFromModel,
    } = body;

    const isEn = language === 'en';
    const trimmedPrompt = typeof prompt === 'string' ? prompt.trim().slice(0, 1000) : '';
    const hasImage = typeof imageBase64 === 'string' && imageBase64.length > 32;

    if (!trimmedPrompt && !hasImage) {
      res.status(400).json({
        error: isEn
          ? 'Please enter a text prompt or upload an image.'
          : 'Lütfen bir metin tarifi yazın veya bir görsel yükleyin.',
      });
      return;
    }

    let cleanBase64: string | null = null;
    if (hasImage) {
      const stripped = imageBase64!.includes(',')
        ? imageBase64!.split(',')[1]
        : imageBase64!;
      // Cap at ~10 MB base64 (~7.5 MB binary)
      if (!stripped || stripped.length > 10 * 1024 * 1024) {
        res.status(413).json({
          error: 'Yüklenen görsel boyutu çok büyük. Lütfen daha küçük bir görsel seçin veya kırpın.',
        });
        return;
      }
      cleanBase64 = stripped;
    }

    const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
    const safeMimeType =
      typeof imageMimeType === 'string' && ALLOWED_IMAGE_MIMES.has(imageMimeType.toLowerCase())
        ? imageMimeType.toLowerCase()
        : 'image/png';

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: isEn
          ? 'GEMINI_API_KEY is not configured. Add your key in Settings > Secrets under GEMINI_API_KEY, or use offline local 3D generation.'
          : 'GEMINI_API_KEY tanımlı görünmüyor. Lütfen Ayarlar > Sırlar (Settings > Secrets) menüsünde API anahtarınızın tam olarak GEMINI_API_KEY alanına eklendiğinden emin olun.',
      });
      return;
    }

    const safeScale: ScalePreset =
      typeof scale === 'string' && Object.prototype.hasOwnProperty.call(SCALE_SPECS, scale)
        ? (scale as ScalePreset)
        : 'balanced';
    const normalizeStyle = (rawStyle: unknown): DesignStyle => {
      if (typeof rawStyle === 'string' && Object.prototype.hasOwnProperty.call(STYLE_SPECS, rawStyle)) {
        return rawStyle as DesignStyle;
      }
      return 'blockfig';
    };
    const safeStyle: DesignStyle = normalizeStyle(style);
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

    const systemInstruction = `Sen ödüllü bir 3B modüler blok / voksel heykel tasarımcısısın. Görevin, verilen görselden ve/veya Türkçe tariften ilk bakışta tanınan, orantılı, 360° gerçek hacme sahip, 3B yazıcıda ekonomik basılabilen ve montajı sağlam bir 3B blok model tarifi üretmektir.

KRİTİK 3B TASARIM VE GEOMETRİ KURALLARI:
1. KONUYA ÖZGÜ GERÇEK FORM: Her şeyi insansı figüre zorlama!
   - Karakter/hayvan/yaratık istenirse (örn. zombi, penguen, kedi, robot): dengeli ayaklar/taban (y0=0), gövde, belirgin kol/kanat/kuyruk, orantılı 3B kafa ve öne (+Z) çıkıntılı yüz/burun/gaga katmanları kur.
   - Nesne/mimari/araç istenirse (örn. kalpli kupa, ev, araba, uçak, pasta, kılıç, roket, kale): o nesnenin gerçek 3B formunu yap! Örneğin kupa için "carve" ile içi oyulmuş hazne, +X yanında C-şekilli kulp ve +Z ön yüzünde net piksel motif/kalp oluştur.
2. GERÇEK 3B HACİM VE DENGELİ KOORDİNATLAR: Asla yassı duvar/kabartma yapma (Z derinliği en az genişliğin %55-100'ü). Tüm koordinatlar 0 ile ${resolvedTargetStuds - 1} arasında tamsayı olsun; x0<=x1, y0<=y1, z0<=z1 sağlansın ve model mutlaka y0=0 zeminine geniş ve sağlam bassın.
3. SİMETRİ VE SAĞLAM BAĞLANTI: Figürü X=${centerX} ekseni etrafında simetrik kur (kulp, kılıç, kuyruk gibi kasıtlı asimetrik detaylar hariç). Her "add" parçası ana gövdeye doğrudan temas etsin veya en az 1 stud üst üste binsin; havada kopuk blok bırakma.
4. ÖLÇEK BÜTÇESİ: Ana boyutlar ${minStuds}–${resolvedTargetStuds} stud aralığında kalsın.
5. STİL KİMLİĞİ (${styleSpec.label}): ${styleGuidance[safeStyle]}
6. RENK EKONOMİSİ VE KONTRAST: En fazla ${clampedMaxColors} net, yüksek kontrastlı renk seç (ana gövde + ikincil detay + vurgu + göz/kontrast). Sadece şu geçerli colorId değerlerini kullan:
${getPalettePromptSummary()}
7. ÖN YÜZ (+Z) VE GÖRÜNÜR DETAYLAR: Ön yüz DAİMA en büyük Z (+Z) tarafına baksın. "details" dizisindeki her göz, ağız, yanak, düğme, kalp veya amblem mutlaka bir "add" parçasının EN DIŞTAKİ görünür +Z yüzey koordinatında (z = parçanın z1 değeri) olsun — asla gövde içine gömme veya boşluğa koyma!
8. PARÇA KALİTESİ VE BAŞLIK: 14–36 arası anlamlı yapı parçası (parts) ve 6–22 arası net yüzey detayı (details) üret. ${
      isEn
        ? 'IMPORTANT OUTPUT LANGUAGE: Write the "title", "description", and all part/detail "name" fields in natural, crisp English.'
        : '"title", "description" ve parça/detay "name" alanları yalnızca bu yeni isteği yansıtan kısa, temiz Türkçe olsun.'
    }

ÖRNEK KOORDİNAT MANTIĞI (mini şema):
- Taban ayaklar: x0=2,x1=4,y0=0,y1=1,z0=3,z1=6 (add) + simetrik sağ ayak x0=6,x1=8,y0=0,y1=1,z0=3,z1=6 (add)
- Gövde: x0=2,x1=8,y0=2,y1=6,z0=2,z1=7 (add)
- Baş köşe pahı: x0=1,x1=1,y0=11,y1=11,z0=1,z1=8 (carve)
- Ön yüz sol/sağ göz detayı (z = başın z1 yüzeyi): { name:"${isEn ? 'Left Eye' : 'Sol Göz'}", x:3, y:9, z:8, colorId:"black" }`;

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
        ? 'Görsel analizi: Yüklenen görseldeki ana renkleri, silüeti, baş/gövde oranını, göz/burun/kulak/şapka/kıyafet özelliklerini dikkatle koru ve arka/yan 3B hacmini tutarlı tamamla.'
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

    const contentParts: Array<
      { text: string } | { inlineData: { mimeType: string; data: string } }
    > = [];

    if (cleanBase64) {
      contentParts.push({
        inlineData: {
          mimeType: safeMimeType,
          data: cleanBase64,
        },
      });
    }
    contentParts.push({ text: userText });

    const modelChain = getModelFallbackChain();
    const TOTAL_SERVER_TIMEOUT_MS = 52_000;
    const PER_MODEL_TIMEOUT_MS = [24_000, 18_000, 12_000];
    const requestStartedAt = Date.now();
    const deadline = requestStartedAt + TOTAL_SERVER_TIMEOUT_MS;
    let clientDisconnected = false;
    let activeAbortController: AbortController | null = null;
    const onClientClose = () => {
      clientDisconnected = true;
      activeAbortController?.abort();
    };
    res.on('close', () => {
      if (!res.writableEnded) {
        onClientClose();
      }
    });

    const callGeminiModelWithTimeout = async (
      targetModel: string,
      maxAttemptMs: number,
      thinkingLevel: ThinkingLevel = ThinkingLevel.MEDIUM,
    ) => {
      if (clientDisconnected) {
        throw new Error('CLIENT_ABORTED');
      }
      const remainingMs = deadline - Date.now();
      const attemptBudgetMs = Math.min(remainingMs, maxAttemptMs);
      if (attemptBudgetMs <= 1500) {
        throw new Error('GEMINI_REQUEST_TIMEOUT');
      }
      const controller = new AbortController();
      activeAbortController = controller;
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
          config.thinkingConfig = {
            thinkingLevel,
          };
        }

        return await ai.models.generateContent({
          model: targetModel,
          contents: { parts: contentParts },
          config,
        });
      } catch (err) {
        if (timedOut) {
          throw new Error('GEMINI_REQUEST_TIMEOUT');
        }
        if (clientDisconnected) {
          throw new Error('CLIENT_ABORTED');
        }
        throw err;
      } finally {
        clearTimeout(timeoutHandle);
        if (activeAbortController === controller) {
          activeAbortController = null;
        }
      }
    };

    const isAuthError = (err: unknown): boolean => {
      const s = typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : 0;
      const m = err instanceof Error ? err.message : String(err ?? '');
      return (
        s === 401 ||
        s === 403 ||
        m.includes('UNAUTHENTICATED') ||
        m.includes('API key not valid') ||
        m.includes('API_KEY_INVALID') ||
        m.includes('ACCESS_TOKEN_TYPE_UNSUPPORTED')
      );
    };

    const isRecoverableModelError = (err: unknown): boolean => {
      const s = typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : 0;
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
    };

    let response: Awaited<ReturnType<typeof callGeminiModelWithTimeout>> | undefined;
    let modelUsed = modelChain[0];
    let lastErr: unknown = null;

    const isTransientRetryable = (err: unknown): boolean => {
      const s =
        typeof (err as { status?: number })?.status === 'number'
          ? (err as { status: number }).status
          : 0;
      const m = err instanceof Error ? err.message : String(err ?? '');
      return s === 503 || s === 500 || m.includes('UNAVAILABLE');
    };

    for (let i = 0; i < modelChain.length; i++) {
      const candidate = modelChain[i];
      const attemptCap = PER_MODEL_TIMEOUT_MS[i] ?? 16_000;
      const maxAttemptsForModel = i === 0 ? 2 : 1;

      for (let attempt = 0; attempt < maxAttemptsForModel; attempt++) {
        const attemptStart = Date.now();
        const level = attempt === 0 ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW;
        try {
          response = await callGeminiModelWithTimeout(candidate, attemptCap, level);
          modelUsed = candidate;
          break;
        } catch (err: unknown) {
          if (clientDisconnected) return;
          lastErr = err;
          if (isAuthError(err)) {
            throw err;
          }
          const elapsed = Date.now() - attemptStart;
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
            console.warn(
              `[Brick'kitchen AI] ${candidate} geçici hata (${reason}, ${elapsed}ms) -> kısa bekleme ile tekrar deneniyor`,
            );
            await new Promise((r) => setTimeout(r, 600));
            if (clientDisconnected) return;
            continue;
          }

          const hasNext = i + 1 < modelChain.length && deadline - Date.now() > 2500;
          if (hasNext && isRecoverableModelError(err)) {
            console.warn(
              `[Brick'kitchen AI] ${candidate} başarısız (${reason}, ${elapsed}ms) -> ${modelChain[i + 1]} deneniyor`,
            );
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

    if (clientDisconnected || res.headersSent) return;

    const rawText = response.text?.trim();
    if (!rawText) {
      res.status(502).json({
        error: 'Yapay zeka boş bir tasarım yanıtı döndürdü. Lütfen tekrar deneyin.',
      });
      return;
    }

    let parsed: { title?: string; description?: string; parts?: unknown[]; details?: unknown[] };
    try {
      const result = parseAiJsonSafely(rawText);
      parsed = result && typeof result === 'object' ? (result as typeof parsed) : {};
    } catch {
      res.status(502).json({
        error: 'Yapay zeka yanıtı geçerli bir 3B tasarım formatında okunamadı. Lütfen tekrar deneyin.',
      });
      return;
    }

    const enhanced = sanitizeAndEnhanceAiRecipe(parsed, {
      style: safeStyle,
      scale: safeScale,
      maxCoord: 28,
    });

    if (!enhanced) {
      res.status(502).json({
        error: 'Üretilen 3B modelde geçerli yapı parçaları bulunamadı. Lütfen tarifi biraz daha detaylandırın.',
      });
      return;
    }

    res.json({
      recipe: enhanced.recipe,
      meta: {
        modelUsed,
        durationMs: Date.now() - requestStartedAt,
        repairsApplied: enhanced.repairsApplied,
      },
    });
  } catch (err: unknown) {
    if (err instanceof Error && err.message === 'CLIENT_ABORTED') {
      return;
    }
    const status = typeof (err as { status?: number })?.status === 'number'
      ? (err as { status: number }).status
      : 0;
    const msg = err instanceof Error ? err.message : String(err ?? '');
    console.warn(`[Brick'kitchen AI] İstek tamamlanamadı (${status || msg})`);
    if (res.headersSent) return;

    if (msg === 'GEMINI_REQUEST_TIMEOUT') {
      res.status(504).json({
        error:
          'Yapay zeka yanıt süresi doldu. Model yerel 3B motor ile otomatik üretilebilir veya tekrar deneyebilirsiniz.',
      });
      return;
    }
    if (
      status === 401 ||
      status === 403 ||
      msg.includes('UNAUTHENTICATED') ||
      msg.includes('API key not valid') ||
      msg.includes('API_KEY_INVALID') ||
      msg.includes('ACCESS_TOKEN_TYPE_UNSUPPORTED')
    ) {
      res.status(401).json({
        error:
          'Gemini API anahtarı geçersiz veya yetkisiz görünüyor. Lütfen Ayarlar > Sırlar (Settings > Secrets) bölümündeki API anahtarınızı kontrol edin.',
      });
      return;
    }
    if (status === 404 || msg.includes('NOT_FOUND')) {
      res.status(404).json({
        error:
          'Seçili Gemini modeli bu API anahtarı için bulunamadı. Görsel yükleyerek AI olmadan 2B brick mozaiğe dönüştürebilirsiniz.',
      });
      return;
    }
    if (status === 429 || msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
      res.status(429).json({
        error: 'Yapay zeka istek limiti geçici olarak doldu. Lütfen birkaç saniye sonra tekrar deneyin.',
      });
      return;
    }
    res.status(500).json({
      error:
        '3B model üretilirken beklenmeyen bir sorun oluştu. Lütfen tarifi sadeleştirip tekrar deneyin.',
    });
  }
});

app.all('/api/*', (_req, res) => {
  res.status(404).json({
    error: 'İstenen API uç noktası bulunamadı.',
  });
});

export interface StartServerOptions {
  port?: number;
  host?: string;
  isProd?: boolean;
  distDir?: string;
  envDirs?: string[];
  registerSignalHandlers?: boolean;
}

export interface StartedServer {
  server: Server;
  port: number;
  host: string;
  close: () => Promise<void>;
}

let staticMounted = false;

export async function startServer(options: StartServerOptions = {}): Promise<StartedServer> {
  if (options.envDirs && options.envDirs.length > 0) {
    loadEnvFromDirs(options.envDirs);
  }

  const requestedPort =
    typeof options.port === 'number' ? options.port : Number(process.env.PORT) || 3000;
  const host = options.host ?? '0.0.0.0';
  const isProd = options.isProd ?? process.env.NODE_ENV === 'production';
  const registerSignalHandlers = options.registerSignalHandlers ?? !process.versions.electron;
  const httpServer = createHttpServer(app);
  let viteServer: { close: () => Promise<void> } | null = null;

  if (!staticMounted) {
    staticMounted = true;
    if (!isProd) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          hmr: { server: httpServer },
        },
        appType: 'spa',
      });
      viteServer = vite;
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(options.distDir ?? path.resolve(serverDir, 'dist'));
      const indexPath = path.join(distDir, 'index.html');
      if (!fs.existsSync(indexPath)) {
        const msg = `[Brick'kitchen] Production build bulunamadı (${indexPath}). Önce 'pnpm build' çalıştırın.`;
        console.error(msg);
        if (!process.versions.electron) {
          process.exit(1);
        }
        throw new Error(msg);
      }

      // Serve on-the-fly gzipped static assets & JSON cleanly with async stat and stream error safety
      const COMPRESSIBLE_EXT = /\.(js|css|html|svg|json|xml|txt)$/i;
      app.use((req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          next();
          return;
        }
        const acceptEnc = String(req.headers['accept-encoding'] ?? '');
        if (!acceptEnc.includes('gzip') || !COMPRESSIBLE_EXT.test(req.path)) {
          next();
          return;
        }
        let decodedPath: string;
        try {
          decodedPath = decodeURIComponent(req.path);
        } catch {
          next();
          return;
        }
        const candidatePath = path.resolve(distDir, '.' + decodedPath);
        if (!candidatePath.startsWith(distDir + path.sep)) {
          next();
          return;
        }
        void fs.promises
          .stat(candidatePath)
          .then((stat) => {
            if (!stat.isFile() || stat.size < 1024) {
              next();
              return;
            }
            const ext = path.extname(candidatePath).toLowerCase();
            const mimeMap: Record<string, string> = {
              '.js': 'application/javascript; charset=utf-8',
              '.css': 'text/css; charset=utf-8',
              '.html': 'text/html; charset=utf-8',
              '.svg': 'image/svg+xml',
              '.json': 'application/json; charset=utf-8',
              '.txt': 'text/plain; charset=utf-8',
            };
            res.setHeader('Content-Type', mimeMap[ext] ?? 'application/octet-stream');
            res.setHeader('Content-Encoding', 'gzip');
            res.setHeader('Vary', 'Accept-Encoding');
            if (req.path.startsWith('/assets/')) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            } else if (ext === '.html') {
              res.setHeader('Cache-Control', 'no-cache');
            }
            if (req.method === 'HEAD') {
              res.end();
              return;
            }
            pipeline(
              fs.createReadStream(candidatePath),
              zlib.createGzip({ level: 6 }),
              res,
              (streamErr) => {
                if (streamErr && !res.headersSent) {
                  next(streamErr);
                }
              },
            );
          })
          .catch(() => {
            next();
          });
      });

      app.use(
        express.static(distDir, {
          maxAge: '1h',
          setHeaders: (res, filePath) => {
            if (filePath.includes(`${path.sep}assets${path.sep}`)) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            } else if (filePath.endsWith('.html')) {
              res.setHeader('Cache-Control', 'no-cache');
            }
          },
        }),
      );
      app.get('*', (_req, res) => {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(indexPath);
      });
    }
  }

  const server = await new Promise<Server>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(requestedPort, host, () => resolve(httpServer));
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : requestedPort;
  server.requestTimeout = 70_000;
  server.keepAliveTimeout = 65_000;

  console.log(
    `Brick'kitchen server running on http://${host === '0.0.0.0' ? 'localhost' : host}:${actualPort} (${isProd ? 'production' : 'development'})`,
  );

  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    if (viteServer) {
      try {
        await viteServer.close();
      } catch {
        // ignore close errors during exit
      }
    }
  };

  if (registerSignalHandlers) {
    const shutdown = () => {
      void close().finally(() => process.exit(0));
    };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  }

  return { server, port: actualPort, host, close };
}

if (!process.versions.electron) {
  void startServer();
}
