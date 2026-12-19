import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import { createServer as createHttpServer, type Server } from 'http';
import path from 'path';
import { pipeline } from 'stream';
import { fileURLToPath } from 'url';
import zlib from 'zlib';
import {
  buildBaseSecurityHeaders,
  getHeaderValue,
  handleGenerateBrickModelRequest,
  handleHealthRequest,
  handleVerifyAiKeyRequest,
  sanitizeCandidateApiKey,
} from './src/server/brickAiHandler.ts';
import type { GenerateRequestBody } from './src/server/brickAiHandler.ts';

function resolveServerDir(): string {
  if (typeof __dirname !== 'undefined') {
    return __dirname;
  }
  return path.dirname(fileURLToPath(import.meta.url));
}

const serverDir = resolveServerDir();

function readKeyFromTxtFile(keyTxtPath: string): string | null {
  try {
    const rawText = fs.readFileSync(keyTxtPath, 'utf8');
    const lines = rawText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('#'));
    for (const line of lines) {
      const kvMatch = line.match(/^GEMINI_API_KEY\s*=\s*(.+)$/i);
      const candidate = sanitizeCandidateApiKey(kvMatch ? kvMatch[1] : line);
      if (candidate) return candidate;
    }
  } catch {
    // ignore unreadable optional key file
  }
  return null;
}

/**
 * Loads `.env`, `.env.local`, and plain-text `gemini-key.txt` from candidate directories
 * ordered highest-priority first (`dirs[0]` takes precedence over `dirs[1]`, etc.).
 */
export function loadEnvFromDirs(dirs: string[], overrideExisting = false): void {
  const uniqueDirs: string[] = [];
  const seen = new Set<string>();
  for (const rawDir of dirs) {
    if (!rawDir) continue;
    const dir = path.resolve(rawDir);
    if (seen.has(dir)) continue;
    seen.add(dir);
    uniqueDirs.push(dir);
  }

  // When overriding, apply lowest-priority directories first so dirs[0] always wins
  const orderedDirs = overrideExisting ? [...uniqueDirs].reverse() : uniqueDirs;

  for (const dir of orderedDirs) {
    const envPath = path.join(dir, '.env');
    if (fs.existsSync(envPath)) {
      dotenv.config({ path: envPath, override: overrideExisting, quiet: true });
    }
    const envLocalPath = path.join(dir, '.env.local');
    if (fs.existsSync(envLocalPath)) {
      dotenv.config({ path: envLocalPath, override: overrideExisting || !process.env.GEMINI_API_KEY?.trim(), quiet: true });
    }

    const keyTxtPath = path.join(dir, 'gemini-key.txt');
    if (fs.existsSync(keyTxtPath)) {
      const candidate = readKeyFromTxtFile(keyTxtPath);
      if (candidate && (overrideExisting || !process.env.GEMINI_API_KEY?.trim())) {
        process.env.GEMINI_API_KEY = candidate;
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
if (process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true') {
  app.set('trust proxy', 1);
}
app.use((req, res, next) => {
  const secHeaders = buildBaseSecurityHeaders(req.headers.origin);
  for (const [k, v] of Object.entries(secHeaders)) {
    res.setHeader(k, v);
  }
  if (req.path.startsWith('/api/') && req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});
app.use(express.json({ limit: '12mb' }));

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
            ? 'Uploaded image is too large. Please choose a smaller image or crop it.'
            : 'Invalid JSON request payload.',
      });
      return;
    }
    next(err);
  },
);

function getClientIp(req: express.Request): string {
  const netlifyIp = getHeaderValue(req.headers, 'x-nf-client-connection-ip')?.trim();
  if (netlifyIp) return netlifyIp;
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function sendHandlerResponse(res: express.Response, result: { status: number; headers: Record<string, string>; body: unknown }): void {
  for (const [k, v] of Object.entries(result.headers)) {
    res.setHeader(k, v);
  }
  res.status(result.status).json(result.body);
}

app.get('/api/health', (req, res) => {
  sendHandlerResponse(
    res,
    handleHealthRequest({ runtime: 'express', origin: req.headers.origin }),
  );
});

app.post('/api/verify-ai-key', async (req, res) => {
  const lang = req.body && typeof req.body === 'object' && (req.body as { language?: string }).language === 'en'
    ? 'en'
    : 'tr';
  const result = await handleVerifyAiKeyRequest({
    userKeyHeader: getHeaderValue(req.headers, 'x-gemini-api-key'),
    language: lang,
    clientIp: getClientIp(req),
    origin: req.headers.origin,
  });
  sendHandlerResponse(res, result);
});

app.post('/api/generate-brick-model', async (req, res) => {
  const controller = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  };
  res.on('close', onClose);

  try {
    const body = req.body && typeof req.body === 'object' ? (req.body as GenerateRequestBody) : {};
    const result = await handleGenerateBrickModelRequest({
      body,
      userKeyHeader: getHeaderValue(req.headers, 'x-gemini-api-key'),
      clientIp: getClientIp(req),
      origin: req.headers.origin,
      abortSignal: controller.signal,
      totalTimeoutMs: 52_000,
    });
    if (!controller.signal.aborted && !res.headersSent) {
      sendHandlerResponse(res, result);
    }
  } finally {
    res.removeListener('close', onClose);
  }
});

app.all('/api/*', (_req, res) => {
  res.status(404).json({
    error: 'API endpoint not found.',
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

      const COMPRESSIBLE_EXT = /\.(js|css|html|svg|json|xml|txt)$/i;
      const mimeMap: Record<string, string> = {
        '.js': 'application/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.html': 'text/html; charset=utf-8',
        '.svg': 'image/svg+xml',
        '.json': 'application/json; charset=utf-8',
        '.xml': 'application/xml; charset=utf-8',
        '.txt': 'text/plain; charset=utf-8',
      };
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
