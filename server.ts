import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { getPalettePromptSummary } from './src/engine/palette.ts';
import { SCALE_SPECS, STYLE_SPECS } from './src/engine/types.ts';
import type { DesignStyle, ScalePreset } from './src/engine/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env and .env.local cleanly (supports local dev without breaking injected env secrets)
dotenv.config({ path: path.resolve(__dirname, '.env'), quiet: true });
const envLocalPath = path.resolve(__dirname, '.env.local');
if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath, override: true, quiet: true });
}

const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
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
const VALID_MODEL_PATTERN = /^(?:models\/)?gemini-[a-z0-9._-]+$/i;

function getSafeModelName(): string {
  const raw = process.env.GEMINI_MODEL?.trim();
  if (raw && VALID_MODEL_PATTERN.test(raw)) {
    return raw;
  }
  return DEFAULT_GEMINI_MODEL;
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
  res.json({
    status: 'ok',
    aiConfigured: Boolean(getSanitizedApiKey()),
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
            maxColors?: number;
            variationSeed?: number;
          })
        : {};

    const {
      prompt = '',
      imageBase64,
      imageMimeType = 'image/png',
      style = 'brickheadz',
      scale = 'balanced',
      maxColors = 6,
      variationSeed,
    } = body;

    const trimmedPrompt = typeof prompt === 'string' ? prompt.trim().slice(0, 1000) : '';
    const hasImage = typeof imageBase64 === 'string' && imageBase64.length > 32;

    if (!trimmedPrompt && !hasImage) {
      res.status(400).json({
        error: 'Lütfen bir metin tarifi yazın veya bir görsel yükleyin.',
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
        error:
          'GEMINI_API_KEY tanımlı görünmüyor. Lütfen Ayarlar > Sırlar (Settings > Secrets) menüsünde API anahtarınızın tam olarak GEMINI_API_KEY alanına eklendiğinden emin olun.',
      });
      return;
    }

    const safeScale: ScalePreset =
      typeof scale === 'string' && Object.prototype.hasOwnProperty.call(SCALE_SPECS, scale)
        ? (scale as ScalePreset)
        : 'balanced';
    const safeStyle: DesignStyle =
      typeof style === 'string' && Object.prototype.hasOwnProperty.call(STYLE_SPECS, style)
        ? (style as DesignStyle)
        : 'brickheadz';
    const scaleSpec = SCALE_SPECS[safeScale];
    const styleSpec = STYLE_SPECS[safeStyle];
    const clampedMaxColors = Math.max(4, Math.min(12, Math.round(Number(maxColors) || 6)));

    const styleGuidance: Record<DesignStyle, string> = {
      brickheadz:
        'BrickHeadz oranları: Büyük ikonik kare/köşeleri pahlı baş (toplam yüksekliğin ~%45-55i), kompakt gövde, belirgin aksesuar/saç/şapka katmanları ve parlak ifadeli gözler.',
      minecraft:
        'Minecraft Voxel estetiği: Keskin kübik anatomi, temiz blok geçişleri, belirgin kollar/bacaklar ve ikonik piksel yüz detayları.',
      chibi:
        'Sevimli Chibi oranları: Yuvarlatılmış/köşeleri oyulmuş (carve) büyük kafa, tombul gövde, sevimli küçük patiler/eller ve öne çıkan yanak/burun hacmi.',
      mini:
        'Sade Mini Figür: Az parçalı ama ilk bakışta tanınan net silüet, temiz renk blokları ve sağlam masaüstü dengesi.',
    };

    const centerX = Math.floor(scaleSpec.targetMaxStuds / 2);

    const systemInstruction = `Sen ödüllü bir LEGO / Brick 3B heykel ve karakter tasarımcısısın. Görevin, verilen görselden ve/veya Türkçe tariften ilk bakışta tanınan, estetik, 360° derinliğe sahip, 3B yazıcıda ekonomik basılabilen ve montajı sağlam bir 3B brick figür tarifi üretmektir.

KRİTİK 3B HEYKEL TASARIM KURALLARI:
1. GERÇEK 3B HACİM VE SİLÜET: Asla düz duvar veya yassı kabartma yapma. Figür önden (+Z), yandan (±X), arkadan (-Z) ve 3/4 açıdan heykelsi derinliğe sahip olmalı (Z derinliği genelde X genişliğinin %60-%100'ü). Kaba tek bir kutu yerine katmanlı hacimler kur; baş, omuz veya gövde köşelerini yumuşatmak için "carve" (oyma/pah) işlemlerini bilinçli kullan.
2. SİMETRİ VE ANATOMİK KATMANLAMA: Figürü X=${centerX} ekseni etrafında dengeli kur (asimetrik aksesuar/kuyruk hariç):
   - Taban & Ayaklar (y0=0): Geniş ve dengeli basan ayaklar veya sergileme kaidesi.
   - Bacaklar & Alt Gövde: Gövdeye kesintisiz bağlı.
   - Gövde + Ön Göğüs/Karın Yaması (+Z) + Yan Kollar/Kanatlar (±X) + Arka Kuyruk/Pelerin/Çanta (-Z).
   - Belirgin 3B Kafa + Öne 1-2 stud çıkıntılı burun/gaga/ağızlık (+Z) + Üst kulaklar/saç/şapka/taç/antenler.
3. FİZİKSEL SAĞLAMLIK: Her parça mutlaka y0=0 tabanına bağlı ana gövdeye doğrudan temas etmeli (havada kopuk blok bırakma).
4. ÖLÇEK BÜTÇESİ: Toplam boyutlar ${scaleSpec.targetMinStuds} ile ${scaleSpec.targetMaxStuds} stud arasında olsun (X genişlik, Y yükseklik, Z derinlik).
5. STİL KİMLİĞİ (${styleSpec.label}): ${styleGuidance[safeStyle]}
6. RENK EKONOMİSİ VE KONTRAST: En fazla ${clampedMaxColors} uyumlu, yüksek kontrastlı ana renk seç (gövde + ikincil karın/kıyafet + parlak vurgu + göz/detay için siyah/beyaz). Sadece şu geçerli colorId değerlerini kullan:
${getPalettePromptSummary()}
7. YÖN VE YÜZ İFADESİ: Ön yüz DAİMA büyük Z (+Z) tarafına baksın. Gözler (siyah + isteğe bağlı beyaz parıltı), burun, gaga, düğme ve amblemleri tam olarak ön yüzeydeki (+Z) dolu blok koordinatlarına yerleştir ki yüz ifadesi keskin ve canlı görünsün.
8. PARÇA ZENGİNLİĞİ: 14 ile 32 arasında anlamlı 3B yapı parçası (parts) ve 4 ile 12 arasında yüksek kontrastlı yüzey detayı (details) üret.`;

    const userText = [
      trimmedPrompt
        ? `Kullanıcı tarifi: "${trimmedPrompt}"`
        : 'Yüklenen görseldeki karakteri veya objeyi tüm 3B oranları, renkleri, yüz ifadesi ve karakteristik aksesuarlarıyla birlikte tanınabilir bir 3B brick figürüne dönüştür.',
      cleanBase64
        ? 'Görsel analizi: Yüklenen görseldeki ana renkleri, silüeti, baş/gövde oranını, göz/burun/kulak/şapka/kıyafet özelliklerini dikkatle koru ve arka/yan 3B hacmini tutarlı tamamla.'
        : '',
      `Hedef stil: ${styleSpec.label} (${styleSpec.hint})`,
      `Hedef ölçek: ${scaleSpec.label} (${scaleSpec.rangeLabel})`,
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

    const modelName = getSafeModelName();
    const SERVER_TIMEOUT_MS = 45_000;
    const deadline = Date.now() + SERVER_TIMEOUT_MS;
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

    const callGeminiWithTimeout = async () => {
      if (clientDisconnected) {
        throw new Error('CLIENT_ABORTED');
      }
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 1000) {
        throw new Error('GEMINI_REQUEST_TIMEOUT');
      }
      const controller = new AbortController();
      activeAbortController = controller;
      let timedOut = false;
      const timeoutHandle = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, remainingMs);

      try {
        return await ai.models.generateContent({
          model: modelName,
          contents: { parts: contentParts },
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: RECIPE_RESPONSE_SCHEMA,
            abortSignal: controller.signal,
            thinkingConfig: {
              thinkingLevel: ThinkingLevel.MEDIUM,
            },
          },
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

    let response;
    try {
      response = await callGeminiWithTimeout();
    } catch (firstErr: unknown) {
      if (clientDisconnected) return;
      const firstStatus =
        typeof (firstErr as { status?: number })?.status === 'number'
          ? (firstErr as { status: number }).status
          : 0;
      const isTransient = firstStatus === 503 || firstStatus === 500;
      if (isTransient && deadline - Date.now() > 4000) {
        await new Promise((resolve) => setTimeout(resolve, 650));
        if (clientDisconnected) return;
        response = await callGeminiWithTimeout();
      } else {
        throw firstErr;
      }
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

    const toFiniteInt = (val: unknown): number | null => {
      const n = typeof val === 'number' ? val : Number(val);
      return Number.isFinite(n) ? Math.round(n) : null;
    };

    const sanitizedParts = Array.isArray(parsed.parts)
      ? parsed.parts
          .slice(0, 120)
          .map((rawPart) => {
            if (!rawPart || typeof rawPart !== 'object') return null;
            const p = rawPart as Record<string, unknown>;
            const x0 = toFiniteInt(p.x0);
            const x1 = toFiniteInt(p.x1);
            const y0 = toFiniteInt(p.y0);
            const y1 = toFiniteInt(p.y1);
            const z0 = toFiniteInt(p.z0);
            const z1 = toFiniteInt(p.z1);
            if (x0 === null || x1 === null || y0 === null || y1 === null || z0 === null || z1 === null) {
              return null;
            }
            return {
              name: typeof p.name === 'string' ? p.name.trim().slice(0, 80) : undefined,
              x0,
              x1,
              y0,
              y1,
              z0,
              z1,
              colorId: typeof p.colorId === 'string' ? p.colorId.trim() : 'light_gray',
              operation: p.operation === 'carve' ? ('carve' as const) : ('add' as const),
            };
          })
          .filter((p): p is NonNullable<typeof p> => p !== null)
      : [];

    if (sanitizedParts.length === 0) {
      res.status(502).json({
        error: 'Üretilen 3B modelde geçerli yapı parçaları bulunamadı. Lütfen tarifi biraz daha detaylandırın.',
      });
      return;
    }

    const sanitizedDetails = Array.isArray(parsed.details)
      ? parsed.details
          .slice(0, 120)
          .map((rawDetail) => {
            if (!rawDetail || typeof rawDetail !== 'object') return null;
            const d = rawDetail as Record<string, unknown>;
            const x = toFiniteInt(d.x);
            const y = toFiniteInt(d.y);
            const z = toFiniteInt(d.z);
            if (x === null || y === null || z === null) return null;
            return {
              name: typeof d.name === 'string' ? d.name.trim().slice(0, 80) : undefined,
              x,
              y,
              z,
              colorId: typeof d.colorId === 'string' ? d.colorId.trim() : 'black',
            };
          })
          .filter((d): d is NonNullable<typeof d> => d !== null)
      : [];

    res.json({
      recipe: {
        title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim().slice(0, 120) : 'Özel 3B Brick Modeli',
        description:
          typeof parsed.description === 'string' && parsed.description.trim()
            ? parsed.description.trim().slice(0, 320)
            : 'Yapay zeka ile tasarlanan 3B brick modeli.',
        style: safeStyle,
        scale: safeScale,
        parts: sanitizedParts,
        details: sanitizedDetails,
      },
    });
  } catch (err: unknown) {
    if (err instanceof Error && err.message === 'CLIENT_ABORTED') {
      return;
    }
    console.error("[Brick'kitchen AI error]", err);
    if (res.headersSent) return;

    const status = typeof (err as { status?: number })?.status === 'number'
      ? (err as { status: number }).status
      : 0;
    const msg = err instanceof Error ? err.message : String(err ?? '');

    if (msg === 'GEMINI_REQUEST_TIMEOUT') {
      res.status(504).json({
        error:
          'Yapay zeka yanıt süresi doldu. Lütfen tekrar deneyin veya bir görsel yükleyip AI olmadan 2B brick mozaiğe dönüştürün.',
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

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';
  let viteServer: { close: () => Promise<void> } | null = null;

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    viteServer = vite;
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexPath = path.join(distDir, 'index.html');
    if (!fs.existsSync(indexPath)) {
      console.error("[Brick'kitchen] Production build bulunamadı. Önce 'npm run build' çalıştırın.");
      process.exit(1);
    }
    app.use(
      express.static(distDir, {
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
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

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Brick'kitchen server running on http://localhost:${PORT}`);
  });

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    server.close(async () => {
      if (viteServer) {
        try {
          await viteServer.close();
        } catch {
          // ignore close errors during exit
        }
      }
      process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer();
