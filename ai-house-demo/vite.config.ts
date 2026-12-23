import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import type { IncomingMessage, ServerResponse } from 'node:http';

function readJsonBody(req: IncomingMessage, maxBytes = 1024 * 1024): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function aiServerLogPlugin(): Plugin {
  return {
    name: 'ai-server-log',
    configureServer(server) {
      server.middlewares.use('/api/ai-log', async (req, res, next) => {
        if (req.method !== 'POST') return next();
        try {
          const body = await readJsonBody(req);
          const ts = new Date().toISOString();
          const level = body.level === 'info' ? 'INFO' : 'ERROR';
          const stage = typeof body.stage === 'string' ? body.stage : 'unknown';
          const model = typeof body.model === 'string' ? body.model : '-';
          const status = body.status ?? '-';
          const message = typeof body.message === 'string' ? body.message : '';
          const detail = typeof body.detail === 'string' ? body.detail : '';
          const logFn = level === 'ERROR' ? console.error : console.log;
          logFn(
            `\n[AI-SERVER][${ts}][${level}] stage=${stage} model=${model} status=${status}\n` +
              (message ? `  message: ${message}\n` : '') +
              (detail ? `  detail : ${detail.slice(0, 2000)}\n` : '')
          );
          sendJson(res, 200, { ok: true });
        } catch (err) {
          console.error('[AI-SERVER] Failed to parse /api/ai-log:', err);
          sendJson(res, 400, { ok: false });
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), aiServerLogPlugin()],
  server: {
    port: 5173,
    open: false,
    proxy: {
      '/api/v1': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/static/uploads': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
    watch: {
      usePolling: true,
    },
  },
});
