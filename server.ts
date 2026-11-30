import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_STYLES: Record<string, string> = {
  minecraft_voxel:
    'Isolate ONLY the single main subject of this photo and redraw it as a clean, adorable Minecraft-style blocky voxel figurine centered on a 100% pure flat solid white (#FFFFFF) background. Zero background objects, zero floor shadows, zero gradients, zero messy outlines or floating specks. Use 6 to 8 crisp flat solid colors with clear bold silhouette and readable face, straight front orthographic view ready for 3D brick building.',
  lego_style:
    'Isolate ONLY the single main subject of this photo and redraw it as a cute, simplified LEGO brick toy figurine centered on a 100% pure flat solid white (#FFFFFF) background. Remove all clutter, scenery, and cast shadows completely. Simplify textures and faces into 6 to 8 bold flat solid plastic colors with a cohesive chunky silhouette and clean edges, straight front view.',
  cute_voxel:
    'Isolate ONLY the single main subject of this photo and redraw it as a charming chibi voxel collectible figurine centered on a 100% pure flat solid white (#FFFFFF) background. Zero background scenery, zero ground shadows, zero wispy thin hairs or floating pieces. Use chunky cute proportions, crisp thick silhouette, and 6 to 7 flat unshaded solid colors, straight front view.',
};

const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function collectSafeFiles(baseDir: string, currentDir: string, out: { rel: string; full: string }[]) {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === '__pycache__' || entry.name.endsWith('.pyc')) {
      continue;
    }
    const resolved = path.resolve(currentDir, entry.name);
    if (!resolved.startsWith(baseDir + path.sep)) {
      continue;
    }
    if (entry.isDirectory()) {
      collectSafeFiles(baseDir, resolved, out);
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, resolved).split(path.sep).join('/');
      out.push({ rel, full: resolved });
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // Gemini AI image enhancement route (server-side proxy using GEMINI_API_KEY)
  app.post('/api/ai-enhance', async (req, res) => {
    try {
      const { imageBase64, mimeType, style } = req.body ?? {};
      if (typeof style !== 'string' || !Object.prototype.hasOwnProperty.call(ALLOWED_STYLES, style)) {
        res.status(400).json({ error: 'Geçersiz AI iyileştirme stili seçildi.' });
        return;
      }
      if (typeof mimeType !== 'string' || !ALLOWED_MIME_TYPES.has(mimeType)) {
        res.status(400).json({ error: 'Yalnızca PNG, JPG veya WEBP görseller desteklenir.' });
        return;
      }
      if (typeof imageBase64 !== 'string' || imageBase64.length < 16 || imageBase64.length > 9_000_000) {
        res.status(400).json({ error: 'Geçersiz veya çok büyük görsel verisi.' });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'Gemini API anahtarı yapılandırılmamış. Ayarlar > Secrets panelinden API anahtarınızı ekleyin.',
        });
        return;
      }

      const prompt = ALLOWED_STYLES[style];
      let timedOut = false;

      const timeoutPromise = new Promise<never>((_, reject) => {
        setTimeout(() => {
          timedOut = true;
          reject(new Error('TIMEOUT'));
        }, 45_000);
      });

      const apiPromise = ai.models.generateContent({
        model: 'gemini-3.1-flash-lite-image',
        contents: {
          parts: [
            {
              inlineData: {
                data: imageBase64,
                mimeType,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          imageConfig: {
            aspectRatio: '1:1',
          },
        },
      });

      const response = await Promise.race([apiPromise, timeoutPromise]);
      if (res.headersSent) return;

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      for (const part of parts) {
        if (part.inlineData?.data) {
          const outMime = part.inlineData.mimeType ?? 'image/png';
          res.json({
            imageDataUrl: `data:${outMime};base64,${part.inlineData.data}`,
            style,
          });
          return;
        }
      }

      res.status(502).json({
        error: 'Gemini API yanıtında görsel üretilemedi. Farklı bir fotoğraf veya stil deneyin.',
      });
    } catch (err: unknown) {
      if (res.headersSent) return;
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === 'TIMEOUT') {
        res.status(504).json({ error: 'AI görsel iyileştirme zaman aşımına uğradı. Lütfen tekrar deneyin.' });
        return;
      }
      if (/403|PERMISSION_DENIED|API_KEY_INVALID/i.test(msg)) {
        res.status(403).json({
          error: 'Gemini API anahtarı doğrulanamadı. Settings > Secrets panelinden anahtarınızı kontrol edin.',
        });
        return;
      }
      if (/429|RESOURCE_EXHAUSTED/i.test(msg)) {
        res.status(429).json({
          error: 'Gemini API kota sınırına ulaşıldı. Bir süre bekleyin veya faturalandırmalı anahtar seçin.',
        });
        return;
      }
      res.status(500).json({ error: 'AI iyileştirme sırasında bir hata oluştu. Lütfen tekrar deneyin.' });
    }
  });

  // Downloadable cross-platform Python desktop package (.zip)
  app.get('/api/download-desktop', async (_req, res) => {
    try {
      const baseDir = path.resolve(__dirname, 'python_desktop');
      if (!fs.existsSync(baseDir)) {
        res.status(404).json({ error: 'Masaüstü paketi bulunamadı.' });
        return;
      }
      const files: { rel: string; full: string }[] = [];
      collectSafeFiles(baseDir, baseDir, files);

      const zip = new JSZip();
      const rootFolder = zip.folder('brick-kitchen-python')!;
      for (const f of files) {
        rootFolder.file(f.rel, fs.readFileSync(f.full));
      }

      const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="brick-kitchen-python.zip"');
      res.send(buf);
    } catch {
      res.status(500).json({ error: 'Masaüstü paketi hazırlanırken hata oluştu.' });
    }
  });

  // Vite middleware in dev, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Brick'kitchen server listening on http://localhost:${port}`);
  });
}

startServer();
